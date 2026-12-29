#!/usr/bin/env node
// 由 service/operations.mjs 與引擎常數產生 service/openapi.json（OpenAPI 3.1）。
//   node tools/gen-openapi.mjs          寫入檔案
//   node tools/gen-openapi.mjs --check  只檢查檔案是否與產生結果一致（單元測試也會比對）
// 列舉值（藥物代碼、部位、ART 等）直接取自引擎，因此不會與程式脫節。
// 輸入結構中，Patient、Disease、處方項目與抗藥性結核的輸入有逐欄定義；其餘單一 input 物件的功能以範例與 API.md 的章節說明。
// 輸出結構只定義共通部分（ok、alerts、trace、errors），各功能的完整輸出欄位見 js/engine/API.md。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as E from '../js/engine/index.js';
import { OPERATIONS } from '../service/operations.mjs';
import { META, DISCLAIMER } from '../service/core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'service/openapi.json');
const bool = (description) => ({ type: 'boolean', ...(description ? { description } : {}) });
const num = (description, extra = {}) => ({ type: 'number', description, ...extra });
const str = (description, values) => ({ type: 'string', ...(description ? { description } : {}), ...(values ? { enum: values } : {}) });
const dstValue = str('R＝抗藥、S＝敏感、U＝未知（預設）', ['R', 'S', 'U']);
const ref = (n) => ({ $ref: `#/components/schemas/${n}` });
const B = E.DR_INPUT_BOUNDS;

const schemas = {
  Patient: { type: 'object', description: '所有功能共用的病人條件。請勿傳入姓名、身分證字號、病歷號等可識別個人的資料；引擎不需要也不使用。', required: ['weightKg'],
    properties: {
      ageYears: num('年齡（歲），可為小數。未滿 18 歲＝兒童。ageYears 與 ageMonths 至少給一個', { minimum: 0, maximum: 120 }),
      ageMonths: num('總月齡；未滿 2 歲以此為準。兩者皆給時須一致', { minimum: 0 }),
      weightKg: num('體重（公斤），必填', { minimum: 1, maximum: 300 }),
      heightCm: num('身高（公分）；僅抗藥性結核病功能用於計算 BMI', { minimum: B.heightCm?.min ?? 30, maximum: B.heightCm?.max ?? 250 }),
      sex: str('性別', ['M', 'F']),
      pregnant: bool('懷孕。未提供＝未懷孕（抗藥性結核病功能中未提供＝未知）'),
      breastfeeding: bool('哺乳'),
      renal: str('腎功能。unknown＝以正常腎功能計算並加警示', ['normal', 'ccr_lt30', 'hemodialysis', 'unknown']),
      hiv: { type: 'object', properties: { positive: bool(), cd4: num('CD4（cells/μL）', { minimum: 0 }), art: str('目前的抗病毒藥物；請盡量傳個別藥物而非類別。只能傳一個值（複方請傳與 rifamycin 交互作用最需注意的成分）', [...E.ART_VALUES]) } },
      conditions: { type: 'object', description: '共病，皆為 boolean，預設 false',
        properties: Object.fromEntries(['diabetes', 'malnutrition', 'alcoholism', 'chronicLiverDisease', 'peripheralNeuropathy', 'gout', 'visualImpairment', 'anticoagulant', 'transplant', 'epilepsy', 'psychiatric', 'hearingImpairment', 'myastheniaGravis'].map((k) => [k, bool()])) },
    } },
  Disease: { type: 'object', description: '活動性結核病的疾病條件（全部選填）',
    properties: {
      history: str('治療史', Object.keys(E.HISTORIES)), site: str('部位', Object.keys(E.SITES)),
      cavitaryOrExtensive: bool('胸部 X 光廣泛或開洞'), month2CulturePositive: bool('治療滿 2 個月培養仍陽性'),
      pzaFullIntensive: bool('加強期是否全程使用 PZA（預設 true）'), severe: bool('兒童：醫師判定為嚴重肺外結核'), bilateralCavities: bool(),
      dst: { type: 'object', description: '藥敏結果', properties: Object.fromEntries(['inh', 'rmp', 'emb', 'pza', 'fq', 'lzd', 'bdq'].map((k) => [k, dstValue])) },
      rmpMolecular: str('RMP 快速分子檢測', ['not_done', 'sensitive', 'resistant']),
      intolerant: { type: 'array', description: '因不良反應無法使用的藥物（B＝rifabutin）', items: str(null, ['H', 'R', 'E', 'Z', 'B']) },
      hrIdentifiedAfterStart: bool(), hrHighRisk: bool(),
    } },
  RxItem: { type: 'object', description: '處方的一個品項。單方給 doseMg（單次劑量）；複方給 tablets（0.5 的倍數）', required: ['code'],
    properties: { code: str(`單方代碼（${Object.keys(E.DRUGS).join('、')}）或複方代碼（${Object.keys(E.FDC_PRODUCTS).join('、')}）`), doseMg: num('單次劑量（mg）'), tablets: num('複方顆數'),
      frequency: str('頻率，預設 daily（HP-FDC 預設 weekly）', ['daily', 'tiw', 'biw', 'biw_tiw', 'weekly', 'bid', 'bid_tid']) } },
  TbRx: { type: 'object', required: ['items'], properties: { items: { type: 'array', items: ref('RxItem') }, phaseId: str('階段代碼；未給時以 monthOfTreatment 推定'), monthOfTreatment: num('目前為療程第幾個月'),
    plannedTotalMonths: num('預定總療程月數；未給則不檢核療程長度'), pyridoxine: bool('是否併用 B6；明確為 false 才會檢核'), addedDrugs: { type: 'array', items: str() }, poorResponse: bool() } },
  LtbiCtx: { type: 'object', properties: { indexDst: str('指標個案藥敏', Object.keys(E.INDEX_DST)), activeTbExcluded: bool('已排除活動性結核病'), cxrWithinMonth: bool('1 個月內有胸部 X 光'),
    interactingDrugs: bool(), tnfBlocker: bool(), hivPoorControl: bool(), fqAlternative: bool(), isContact: bool('預設 true') } },
  LtbiRx: { type: 'object', required: ['regimenId', 'items'], properties: { regimenId: str('處方代碼', Object.keys(E.LTBI_REGIMENS)), items: { type: 'array', items: ref('RxItem') }, plannedDoses: num('預定總劑次'), dot: bool('是否都治'), courseType: str('new｜resume｜restart 等，見 API.md') } },
  DrInput: { type: 'object', description: '抗藥性結核病的條件。全部選填；未提供＝未知，不會被當成正常。dst.rmp 須為 R，或 rmpMolecular 為 resistant',
    properties: {
      dst: { type: 'object', properties: Object.fromEntries(E.DR_DST_KEYS.map((k) => [k, dstValue])) },
      rmpMolecular: str(null, ['resistant', 'sensitive', 'not_done']), inhMutation: str(null, ['inhA', 'katG', 'both', 'none', 'unknown']),
      site: str('部位，預設 pulmonary', Object.keys(E.DR_SITE_LABEL)), cavity: bool(), bilateralCavities: bool(), extensive: bool(),
      smearGrade: str('痰塗片分級', Array.isArray(E.DR_SMEAR_GRADES) ? E.DR_SMEAR_GRADES.map((g) => (typeof g === 'string' ? g : g.id ?? g.key ?? g.value)) : Object.keys(E.DR_SMEAR_GRADES)),
      priorExposure: { type: 'object', description: '曾使用 1 個月以上的藥物：{ 藥物代碼或 fq: boolean }', additionalProperties: bool() }, priorFailure: bool(),
      intolerant: { type: 'array', items: str('藥物代碼') },
      labs: { type: 'object', properties: { hb: num('血色素 g/dL'), plt: num('血小板 ×10³/µL'), anc: num('嗜中性球 cells/µL'), qtcMs: num('QTcF（ms）'), altUln: num('ALT，正常上限之倍數') } },
      neuropathyGrade: num('周邊神經病變分級', { minimum: 0, maximum: 4 }), cardiacRisk: bool(),
      comeds: { type: 'object', description: '併用藥物', properties: Object.fromEntries(Object.keys(E.DR_COMED_LABELS).map((k) => [k, bool(E.DR_COMED_LABELS[k]?.label ?? E.DR_COMED_LABELS[k])])) },
    } },
  DrRx: { type: 'object', required: ['items'], properties: {
    regimenId: str('auto 或處方代碼', ['auto', ...E.DR_REGIMEN_LIST.map((r) => r.id ?? r)]),
    items: { type: 'array', maxItems: B.rx?.maxItems, items: { type: 'object', properties: { drug: str(`藥物代碼：${E.DR_DRUG_CODES.join('、')}（亦可用 code）`), code: str(), doseMg: num('單次劑量（mg）'), pmDoseMg: num('frequency 為 am_pm 時的晚上劑量'), frequency: str('預設 daily', Object.keys(E.DR_FREQ_LABEL)) } } },
    weekOfTreatment: num('目前為療程第幾週'), plannedTotalWeeks: num('預定總療程週數'), bdqScheme: str('bedaquiline 給法', ['loading_tiw', 'daily']), events: { type: 'array', items: ref('DrEvent') } } },
  DrEvent: { type: 'object', required: ['type'], description: '療程事件；各 type 所需的參數見 GET /v1/meta 或 API.md',
    properties: { regimenId: str('處方代碼'), type: str('事件類型', [...E.DR_EVENT_TYPES]), days: num(), week: num(), month: num(), doseMg: num(), drug: str(), duringLoading: bool() } },
  DrugCode: str('單方藥物代碼', Object.keys(E.DRUGS)),
  FdcCode: str('複方製劑代碼', Object.keys(E.FDC_PRODUCTS)),
  DrugCodeList: { type: 'array', items: ref('DrugCode') },
  Object: { type: 'object', description: '欄位見對應的 API.md 章節與本功能的範例' },
  Cite: { type: ['object', 'null'], description: '指引出處', properties: { source: str(), chapter: str(), ref: str(), quote: str() } },
  Alert: { type: 'object', properties: { level: str(null, ['danger', 'warning', 'info', 'success']), code: str(), title: str(), detail: str(), cite: ref('Cite'), source: str('TW＝台灣指引；WHO、ATS＝補充來源；TOOL＝本工具的處理') } },
  Trace: { type: 'object', description: '觸發的規則（決策過程）', properties: { ruleId: str('規則代碼，可用 GET /v1/rules/{id} 查詢'), title: str(), when: str(), inputs: { type: 'object' }, outcome: str(), cite: ref('Cite'), source: str() } },
  Meta: { type: 'object', description: '請連同呼叫端自己的紀錄一併保存，以便日後追查當時使用的規則版本',
    properties: { service: str(), engineVersion: str(), guidelineEdition: str(), guidelineLabel: str(), guidelineNote: { type: ['string', 'null'] }, rulesCheckedOn: str(), ruleCount: { type: 'integer' }, engineHash: str('引擎原始碼雜湊；規則或邏輯有任何改動即不同'), disclaimer: str() } },
  Result: { type: 'object', description: '引擎結果。共通欄位如下，其餘欄位依功能而異（見 API.md）', additionalProperties: true,
    properties: { ok: bool('false＝輸入無效或不適用；此時不含任何劑量或處方，errors 有說明'), errors: { type: 'array', items: { type: 'object', properties: { field: str(), code: str(), message: str() } } },
      alerts: { type: 'array', description: '已依嚴重度排序（danger 在前）', items: ref('Alert') }, trace: { type: 'array', items: ref('Trace') },
      referral: bool('true＝指引要求轉介，本工具不輸出處方'), expertConsult: bool('true＝需與專家討論') } },
  Success: { type: 'object', required: ['meta', 'operation', 'ok', 'result'], properties: { meta: ref('Meta'), operation: str(), ok: bool('同 result.ok'), result: ref('Result'),
    warnings: { type: 'array', description: '僅在關閉嚴格模式時出現', items: { type: 'object' } } } },
  Error: { type: 'object', required: ['meta', 'error'], properties: { meta: ref('Meta'), error: { type: 'object', required: ['code', 'message'], properties: { code: str(), message: str(), fields: { type: 'array', items: str() }, params: { type: 'array', items: str() } } } } },
};

const errorResponse = (description) => ({ description, content: { 'application/json': { schema: ref('Error') } } });
const paths = {
  '/healthz': { get: { summary: '健康檢查', security: [], responses: { 200: { description: 'ok' } } } },
  '/v1/meta': { get: { summary: '版本資訊與功能清單（含各功能的範例）', responses: { 200: { description: '版本資訊' } } } },
  '/v1/rules': { get: { summary: '查詢規則目錄', parameters: [{ name: 'q', in: 'query', schema: str('關鍵字') }, { name: 'domain', in: 'query', schema: str(null, Object.keys(E.RULE_DOMAINS)) }, { name: 'source', in: 'query', schema: str() }], responses: { 200: { description: '規則清單' } } } },
  '/v1/rules/{id}': { get: { summary: '單一規則（條件、結論、指引出處、核對狀態）', parameters: [{ name: 'id', in: 'path', required: true, schema: str() }], responses: { 200: { description: '規則' }, 404: errorResponse('沒有這個規則代碼') } } },
  '/v1/batch': { post: { summary: '批次執行（每筆各自成功或失敗）', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['requests'], properties: { requests: { type: 'array', items: { type: 'object', required: ['operation', 'params'], properties: { id: { description: '呼叫端自訂的對照代碼；請勿使用病歷號' }, operation: str(null, OPERATIONS.map((o) => o.name)), params: { type: 'object' } } } } } } } } },
    responses: { 200: { description: '{ meta, responses:[{ id, index, status, ok?, result?, error? }] }' }, 400: errorResponse('格式錯誤'), 413: errorResponse('筆數或大小超過上限') } } },
};
for (const o of OPERATIONS) {
  paths[`/v1/${o.name}`] = { post: { operationId: o.name, tags: [o.tag], summary: o.summary, description: `對應引擎函式 \`${o.name}(${o.params.map((p) => p.name + (p.required ? '' : '?')).join(', ')})\`；欄位與輸出詳見 js/engine/${o.doc}。`,
    requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: o.params.filter((p) => p.required).map((p) => p.name),
      properties: Object.fromEntries(o.params.map((p) => [p.name, p.description ? { allOf: [ref(p.schema)], description: p.description } : ref(p.schema)])) }, example: o.example } } },
    responses: { 200: { description: '引擎結果（ok:false 也是 200：代表輸入無效或不適用，result.errors 有說明）', content: { 'application/json': { schema: ref('Success') } } },
      400: errorResponse('參數缺漏、不認得的參數或欄位名稱（可能拼錯）、JSON 格式錯誤'), 401: errorResponse('金鑰錯誤（僅在服務設定了金鑰時）') } } };
}

const doc = {
  openapi: '3.1.0',
  info: { title: '結核病診治輔助引擎服務', version: META.engineVersion,
    description: `把 js/engine 的規則引擎以 HTTP 提供給醫令系統或公衛管理系統呼叫。指引版次：${META.guidelineLabel}（${META.guidelineNote ?? ''}）。\n\n${DISCLAIMER}\n\n服務不保存也不記錄任何請求內容；請自行部署在內部網路。每個回應的 meta 請連同呼叫端的紀錄一併保存。` },
  servers: [{ url: 'http://localhost:8787', description: '自架服務（預設埠）' }],
  security: [{ bearer: [] }],
  tags: [...new Set(OPERATIONS.map((o) => o.tag))].map((name) => ({ name })),
  paths,
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: '僅在服務設定 TBDRUG_API_KEY 時需要' } }, schemas },
};

export const OPENAPI_TEXT = JSON.stringify(doc, null, 2) + '\n';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== OPENAPI_TEXT) { console.error('service/openapi.json 與產生結果不一致：請執行 node tools/gen-openapi.mjs'); process.exit(1); }
    console.log('service/openapi.json 為最新');
  } else { writeFileSync(file, OPENAPI_TEXT); console.log(`已寫入 service/openapi.json（${OPERATIONS.length} 個功能）`); }
}
