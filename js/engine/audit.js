// 處方審核（公衛人員用）：比對醫師開立處方與指引建議
import { DRUGS, FDC_PRODUCTS, FREQ_LABEL, lookup } from './drugs.js';
import { calcDose, checkDoseAgainstRange, RENAL_ADJUSTED } from './dosing.js';
import { fdcDose } from './fdc.js';
import { recommendTbRegimen, normalizeDisease, MIN_CORE_DRUGS, fqPrecondition, pyridoxineAdjunct } from './regimen.js';
import { recommendLtbi, LTBI_REGIMENS, ltbiPyridoxine, ltbiSwitch } from './ltbi.js';
import { RULES, ALERT_RULE } from './rules.js';
import { normalizePatient, failure, fire, cite, isNum, round1, echo, artRifamycin, ART_LABEL, comedications, rmpResistant } from './util.js';

const VERDICT_LABEL = { pass: '符合指引', caution: '需注意', fail: '不符合指引' };
const FREQ_OK = ['daily', 'tiw', 'biw', 'biw_tiw', 'weekly', 'bid', 'bid_tid', 'bid_qid'];
const DRUG_CLASSES = { rifamycin: ['RMP', 'RFB', 'RPT'], fluoroquinolone: ['LFX', 'MFX'], injectable: ['SM', 'KM', 'AMK'] };
const CLASS_LABEL = { rifamycin: 'rifamycin 類（rifampin／rifabutin／rifapentine）', fluoroquinolone: 'fluoroquinolone 類', injectable: '針劑（aminoglycoside）' };
/** 同類藥物重複、同一藥物多重來源之檢核（兩種審核共用） */
function duplicateFindings(F, T, drugsRx) {
  const names = Object.keys(drugsRx);
  for (const [cls, list] of Object.entries(DRUG_CLASSES)) {
    const hit = names.filter((x) => list.includes(x));
    if (hit.length > 1) {
      fire(T, 'AUD-DUPLICATE-CLASS', { class: cls, drugs: hit }, '同類藥物重複');
      F.push(finding('danger', 'DUPLICATE_CLASS', `同時開立兩種以上${CLASS_LABEL[cls]}：${hit.join(' + ')}`, `${CLASS_LABEL[cls]}不應併用（交叉抗藥、毒性相加且不增加有效藥物數）；請確認是否重複開立（含複方製劑內之成分）。`, '同類僅一種', hit.join('+'), cite('第六章', '6.1.6、6.2.1、6.2.2'), 'TW', { drug: hit[1] }));
    }
  }
  for (const e of Object.values(drugsRx)) if (e.sources.length > 1) {
    fire(T, 'AUD-DUPLICATE-CLASS', { drug: e.drug, sources: e.sources }, '同一藥物來自多個處方項目：已加總檢核');
    F.push(finding('warning', 'DUPLICATE_SOURCE', `${DRUGS[e.drug].name} 來自多個處方項目（${e.sources.join(' + ')}）`, `合計每次 ${e.mg} mg；已以加總劑量檢核，請確認非重複開立（單方與複方內成分重複）。`, '單一來源', e.sources.join(' + '), cite('第六章', '6.1.7'), 'TW', { drug: e.drug }));
  }
}
const fLabel = (f) => FREQ_LABEL[f] || (f === 'biw' ? '每週 2 次' : f);

function finding(level, code, title, detail, expected, actual, citation, source = 'TW', meta) {
  const m = meta && typeof meta === 'object' ? meta : {};
  return { level, code, title, detail, expected: expected ?? null, actual: actual ?? null, cite: citation || null, source: source || 'TW', drug: m.drug || null, product: m.product || null };
}
/** 發現代碼 → 產生該發現之規則（供逐項查詢決策邏輯；source 與 cite 以規則為準） */
export const FINDING_RULE = Object.freeze({
  INH_TABLE_DISCONTINUITY: 'AUD-INH-30KG', INH_ANTIEPILEPTIC: 'AUD-INH-ANTIEPILEPTIC', B6_CHECK: 'AUD-B6-MISSING',
  DUPLICATE_CLASS: 'AUD-DUPLICATE-CLASS', DUPLICATE_SOURCE: 'AUD-DUPLICATE-CLASS', CONTRAINDICATED: 'AUD-CONTRA', RPT_IN_TB: 'AUD-CONTRA',
  DOSE_OVER_MAX: 'AUD-DOSE-OVERMAX', DOSE_VERY_HIGH: 'AUD-DOSE-VERYHIGH', DOSE_HIGH: 'AUD-DOSE-HIGH', DOSE_SLIGHTLY_LOW: 'AUD-DOSE-SLIGHTLY-LOW', DOSE_LOW: 'AUD-DOSE-LOW',
  TABLE_CONFORMANT_NOTE: 'AUD-DOSE-OK', DOSE_DIFF: 'AUD-DOSE-OK', EMB_LT4: 'AUD-EMB-LT4',
  FREQ_CONFLICT: 'AUD-FREQ', FREQ_SHOULD_DIVIDE: 'AUD-FREQ', FREQ_SPLIT: 'AUD-FREQ', FREQ_MISMATCH: 'AUD-FREQ',
  FDC_UNSUITABLE: 'AUD-FDC-UNSUITABLE', HP_FDC_MISUSE: 'AUD-FDC-UNSUITABLE', FDC_BAND_NOTE: 'AUD-FDC-BAND-OK', FDC_COMPONENT_LOW: 'AUD-FDC-COMPONENT-LOW', FDC_BAND_MISMATCH: 'AUD-FDC-BAND-MISMATCH',
  INTOLERANT_DRUG_PRESCRIBED: 'AUD-UNUSABLE-DRUG', RESISTANT_DRUG_PRESCRIBED: 'AUD-UNUSABLE-DRUG',
  NEEDS_EXPERT_REVIEW: 'AUD-REFERRAL', PHASE_NOT_DEFINED: 'AUD-REFERRAL', FIRST_LINE_IN_RR: 'AUD-RMP-IN-RR',
  INSUFFICIENT_DR_REGIMEN: 'AUD-DR-MIN-DRUGS', DR_AUDIT_SCOPE: 'AUD-DR-MIN-DRUGS', SINGLE_SECOND_LINE_IN_RR: 'AUD-SINGLE-ADD', SINGLE_DRUG_ADDITION: 'AUD-SINGLE-ADD',
  INSUFFICIENT_REGIMEN: 'AUD-REFERRAL-MIN-DRUGS', MISSING_CHOICE_DRUG: 'AUD-CHOICE-GROUP', MULTIPLE_CHOICE_DRUGS: 'AUD-CHOICE-GROUP',
  RFB_FOR_RMP: 'AUD-RIF-SUBST', RMP_WITH_PI: 'AUD-RMP-ART', RMP_ART_CONTRA: 'AUD-RMP-ART', RFB_ART_CONTRA: 'AUD-RMP-ART', DRUG_PENDING_GATE: 'AUD-GATED-PENDING', NOT_RECOMMENDED_RENAL: 'DOSE-PAS-RENAL', RENAL_INDIVIDUALIZE: 'DOSE-PEDS-RENAL', LTBI_LFX_RENAL: 'LTBI-FQ-RENAL', RMP_FOR_RFB: 'AUD-RIF-SUBST', MISSING_DRUG: 'AUD-MISSING-DRUG', PZA_PROLONGED: 'AUD-PZA-PROLONGED', EXTRA_DRUG: 'AUD-EXTRA-DRUG',
  FQ_BEFORE_RR_EXCLUDED: 'AUD-HR-FQ-UNCONFIRMED', DURATION_NOT_CHECKED: 'AUD-DURATION-UNCHECKED', DURATION_SHORT: 'AUD-DURATION-SHORT', DURATION_LONG: 'AUD-DURATION-LONG',
  HIGH_DOSE_INH_HR: 'AUD-HR-HIGH-INH', AG_CUMULATIVE: 'AUD-AG-CUMULATIVE', EMB_AFTER_2_MONTHS: 'AUD-PEDS-EMB-2M', BREASTFEEDING_FQ: 'AUD-BREASTFEED-FQ',
  RENAL_UNKNOWN: 'AUD-RENAL-UNKNOWN', MONOTHERAPY: 'AUD-MONO', B6_MISSING: 'AUD-B6-MISSING', PHASE_NOT_SPECIFIED: 'AUD-PHASE-ASSUMED', EXPERT_CONSULT: 'AUD-REC-ALERT', ART_DOSE_ADJUST: 'AUD-COMEDICATION', ART_INTERACTION: 'AUD-COMEDICATION', COMED_ANTICOAGULANT: 'AUD-COMEDICATION', COMED_TRANSPLANT: 'AUD-COMEDICATION', COMED_INTERACTING: 'AUD-COMEDICATION', COMED_ANTIEPILEPTIC: 'AUD-COMEDICATION', COMED_METHADONE: 'AUD-COMEDICATION', COMED_OCP: 'AUD-COMEDICATION', INH_IN_HR: 'AUD-HR-INH', LTBI_ART_UNLISTED: 'AUD-COMEDICATION',
  LTBI_INELIGIBLE: 'AUD-LTBI-INELIGIBLE', ACTIVE_TB_NOT_EXCLUDED: 'AUD-LTBI-ACTIVE-TB', LTBI_MISSING: 'AUD-LTBI-DRUGSET', LTBI_EXTRA: 'AUD-LTBI-DRUGSET', LTBI_FQ: 'AUD-LTBI-DRUGSET', LTBI_FQ_COMPANION: 'AUD-LTBI-DRUGSET',
  ITEM_NOT_CHECKED: 'AUD-LTBI-COMPANION', LTBI_FDC_BAND: 'AUD-LTBI-DOSE', LTBI_DOSE_HIGH: 'AUD-LTBI-DOSE', LTBI_DOSE_LOW: 'AUD-LTBI-DOSE', LTBI_DOSE_SLIGHTLY_LOW: 'AUD-LTBI-DOSE', LTBI_DOSE_VERY_HIGH: 'AUD-LTBI-DOSE', LTBI_DOSE_OVER_MAX: 'AUD-LTBI-DOSE',
  LTBI_DOSE_INDIVIDUALIZE: 'AUD-LTBI-DOSE', LTBI_DOSE_DIFF: 'AUD-LTBI-DOSE', LTBI_FREQ: 'AUD-LTBI-FREQ', LTBI_COUNT_SHORT: 'AUD-LTBI-COUNT', LTBI_COUNT_LONG: 'AUD-LTBI-COUNT', LTBI_COUNT_REMAINDER: 'AUD-LTBI-COUNT', RIFAMYCIN_ART_UNSPECIFIED: 'AUD-RMP-ART', LTBI_ART_UNSPECIFIED: 'AUD-RMP-ART', DOSES_NOT_CHECKED: 'AUD-LTBI-COUNT', LTBI_DOT: 'AUD-LTBI-DOT',
});
/**
 * 併用藥物之交互作用提醒（F2）：依「病人＋所開之 rifamycin」之事實產生，TB 與 LTBI 審核共用。
 * 本工具看不到 ART／抗凝血劑／避孕藥等之處方，故一律以需注意（或提示）呈現並加註限定語。
 */
function comedicationFindings(F, T, p, rif, ctx) {
  const notes = [];
  // m8：6.1.1 6-1——INH 使 phenytoin／carbamazepine 血中濃度增高（與 rifamycin 無關；依實際開立之藥物判定）
  if (rif.INH && p.conditions.epilepsy) {
    fire(T, 'AUD-INH-ANTIEPILEPTIC', { inh: true }, 'INH 併用抗癲癇藥：需注意');
    F.push(finding('warning', 'INH_ANTIEPILEPTIC', '併用抗癲癇藥與 INH', 'INH 會抑制併用藥品之代謝：與 phenytoin 或 carbamazepine 併用時，後兩者的血中濃度都會增高，應監測其血中濃度以調整劑量（6.1.1 6-1）。', null, null, cite('第六章', '6.1.1 6-1'), 'TW', { drug: 'INH' }));
    notes.push('本工具無法得知抗癲癇藥之處方');
  }
  const any = rif.RMP || rif.RFB || rif.RPT;
  if (!any) return [...new Set(notes)];
  const names = [rif.RMP ? 'rifampin' : null, rif.RFB ? 'rifabutin' : null, rif.RPT ? 'rifapentine' : null].filter(Boolean).join('、');
  const push = (level, code, title, detail, c, drug) => { fire(T, 'AUD-COMEDICATION', { code, rifamycin: names }, title); F.push(finding(level, code, title, detail, null, null, c, 'TW', { drug })); };
  const first = rif.RMP ? 'RMP' : rif.RFB ? 'RFB' : 'RPT';
  if (p.hiv.positive && p.hiv.art !== 'none') {
    const art = p.hiv.art, label = ART_LABEL[art] || 'ART';
    const rows = [rif.RMP ? ['rifampin', artRifamycin(art, 'rmp'), 'RMP'] : null, rif.RFB ? ['rifabutin', artRifamycin(art, 'rfb'), 'RFB'] : null, rif.RPT ? ['rifapentine', artRifamycin(art, ctx && ctx.rptDaily ? 'hp1' : 'hp3'), 'RPT'] : null].filter(Boolean);
    for (const [nm, st, drug] of rows) {
      if (st.status === 'adjust') push('warning', 'ART_DOSE_ADJUST', `${label} 併用 ${nm}：ART 劑量需調整`, `表 9-1／9-2：${st.note}。本工具無法得知 ART 之實際處方，請確認愛滋病專科醫師已依此調整 ART 劑量並追蹤病毒量。`, cite('第九章', '9.3.1、表 9-1、表 9-2'), drug);
      else if (st.status === 'caution') push('warning', 'ART_INTERACTION', `${label} 併用 ${nm}：需注意交互作用`, `表 9-1：${st.note}。請與愛滋病專科醫師確認併用方式並追蹤病毒量。`, cite('第九章', '表 9-1、9.6'), drug);
      else if (st.status === 'unknown' || st.status === 'unspecified') push('warning', 'ART_INTERACTION', `${label} 併用 ${nm}：交互作用需由愛滋病專科確認`, `${st.note}。本工具無法判定此組合是否適當。`, cite('第九章', '表 9-1'), drug);
    }
    notes.push('本工具無法得知抗愛滋病毒藥物之實際處方與劑量');
  }
  // 病人確有使用之交互作用藥物：與處方建議共用 comedications()
  const CODE = { anticoagulant: 'COMED_ANTICOAGULANT', transplant: 'COMED_TRANSPLANT', antiepileptic: 'COMED_ANTIEPILEPTIC', methadone: 'COMED_METHADONE', other: 'COMED_INTERACTING' };
  for (const cm of comedications(p, ctx)) {
    push('warning', CODE[cm.key], `併用${cm.label}與 ${names}`, `${cm.note}請確認已評估並調整／監測。`, cm.key === 'anticoagulant' || cm.key === 'transplant' ? cite('第四章', '4.2-5、4.2-6') : cite('第十章', '10.2.4；第六章 6.1.2'), first);
    notes.push(`本工具無法得知${cm.label}之處方`);
  }
  if (p.sex === 'F' && !p.pregnant && p.ageYears >= 12 && p.ageYears <= 50) { push('info', 'COMED_OCP', '生育年齡婦女使用 rifamycin：口服避孕藥易失敗', '開立 RMP 時提醒：口服避孕藥容易失敗，建議改採其他方法避孕（4.6.1）。年齡範圍 12–50 歲為本工具之提示慣例。', cite('第四章', '4.6.1'), first); } // 僅為提示：不加 verdictQualifier（限定語保留給病人確有使用之交互作用藥物）
  return [...new Set(notes)];
}
/** 審核共同收尾：每個發現標上 ruleId，且 source／cite 與該規則一致（規則為本工具慣例者，原指引出處保留於 guidelineCite） */
/**
 * m4（通則）：所開立之每一藥物，於 calcDose() 帶有警告／危險等級之警示者，審核須有對應之發現；尚無者以需注意補上（不逐一列舉警示代碼）。
 * 已由專屬發現涵蓋者不重複：禁忌（CONTRAINDICATED）、未滿 4 歲 EMB（EMB_LT4）、腎功能個別化（RENAL_INDIVIDUALIZE／NOT_RECOMMENDED_RENAL）。
 */
const DRUG_ALERT_COVERED = { EMB_LT4: ['EMB_LT4'], PEDS_RENAL: ['RENAL_INDIVIDUALIZE'], PEDS_AG_RENAL: ['RENAL_INDIVIDUALIZE'], LTBI_FQ_RENAL: ['RENAL_INDIVIDUALIZE', 'LTBI_LFX_RENAL'], PAS_RENAL: ['NOT_RECOMMENDED_RENAL'], FQ_PREGNANCY: ['LTBI_FQ_PREG'] };
export function drugAlertFindings(F, T, drugs, p, ctx) {
  const perDrug = new Map(), patientLevel = new Map();
  for (const x of drugs) {
    if (!DRUGS[x] || x === 'RPT') continue;
    const c0 = calcDose(x, p, ctx || {});
    if (!c0.ok) continue;
    for (const a of c0.alerts || []) {
      if (a.level !== 'warning' && a.level !== 'danger') continue;
      const mine = F.filter((f) => f.drug === x);
      if (mine.some((f) => f.code === 'CONTRAINDICATED' || (Array.isArray(f.alertCodes) && f.alertCodes.includes(a.code))) || F.some((f) => ((DRUG_ALERT_COVERED[a.code] || []).includes(f.code) && (f.drug === x || !f.drug)) || f.code === a.code || f.code === `REC_ALERT_${a.code}`)) continue;
      fire(T, 'AUD-DRUG-ALERT', { drug: x, alert: a.code }, '處方建議端對此藥之警示：列為需注意');
      // 追加(1)：與藥物無關（屬病人層級）之警示——例如年齡別體重——整張處方只列一次
      if (PATIENT_LEVEL_ALERTS.includes(a.code)) { if (!patientLevel.has(a.code)) patientLevel.set(a.code, { a, drugs: [] }); patientLevel.get(a.code).drugs.push(x); continue; }
      if (!perDrug.has(x)) perDrug.set(x, []);
      perDrug.get(x).push(a);
    }
  }
  // 同一藥物之多項警示合併為一項發現（每一藥物、每一規則至多一項）
  for (const [x, list] of perDrug) F.push({ ...finding('warning', `DRUG_ALERT_${list[0].code}`, `${DRUGS[x].name}：${list.map((a) => a.title).join('；')}`, list.map((a) => a.detail).join(' '), null, null, list[0].cite, list[0].source, { drug: x }), alertCodes: list.map((a) => a.code) });
  for (const [code, v] of patientLevel) F.push({ ...finding('warning', `DRUG_ALERT_${code}`, v.a.title, `${v.a.detail}（適用於本處方之所有依體重計算之藥物：${v.drugs.join('、')}）`, null, null, v.a.cite, v.a.source), alertCodes: [code] });
}
const PATIENT_LEVEL_ALERTS = ['WEIGHT_EXTREME_FOR_AGE'];
/** 令人安心之發現代碼：不得與任何危險等級之發現並存於同一審核 */
export const REASSURING_FINDING_CODES = Object.freeze(['LTBI_COUNT_REMAINDER']);
/** 追加(2)：REC_ALERT_／DRUG_ALERT_ 類之轉述發現，於已有專屬發現（相同之警示代碼、其涵蓋之發現、或同一規則）時不重複列出 */
function dedupeFindings(F) {
  const under = (f) => (typeof f.code === 'string' && /^(REC_ALERT_|DRUG_ALERT_)/.test(f.code) ? f.code.replace(/^(REC_ALERT_|DRUG_ALERT_)/, '') : null);
  for (let k = F.length - 1; k >= 0; k--) {
    const g = F[k], u = under(g); if (!u) continue;
    const codesU = Array.isArray(g.alertCodes) ? g.alertCodes : [u];
    const dup = F.some((f, j) => { if (j === k) return false; const uf = under(f);
      if (!uf) return f.level !== 'info' && codesU.every((c) => f.code === c || ((DRUG_ALERT_COVERED[c] || []).includes(f.code) && (!g.drug || !f.drug || f.drug === g.drug)) || (ALERT_RULE[c] && f.ruleId === ALERT_RULE[c] && (!g.drug || !f.drug || f.drug === g.drug)));
      // 同一警示同時有 REC_ALERT 與 DRUG_ALERT：保留指名藥物之 DRUG_ALERT
      return g.code.startsWith('REC_ALERT_') && f.code.startsWith('DRUG_ALERT_') && Array.isArray(f.alertCodes) && f.alertCodes.includes(u); });
    if (dup) F.splice(k, 1);
  }
  return F;
}
function stampFindings(F) {
  // 同一藥物已有「不符合」之發現時，不得再附「符合指引表列用法」之註記
  const bad = new Set(F.filter((f) => f.level === 'danger' && f.drug).map((f) => f.drug));
  for (let k = F.length - 1; k >= 0; k--) if (F[k].code === 'TABLE_CONFORMANT_NOTE' && bad.has(F[k].drug)) F.splice(k, 1);
  for (const f of F) {
    const dyn = typeof f.code === 'string' && f.code.startsWith('DRUG_ALERT_');
    const id = dyn ? 'AUD-DRUG-ALERT' : FINDING_RULE[f.code];
    const rule = id ? RULES[id] : null;
    f.ruleId = rule ? id : null;
    if (!rule) continue;
    if (f.source !== rule.source) { f.guidelineCite = f.cite; f.cite = rule.cite; f.source = rule.source; }
    else if (!f.cite) f.cite = rule.cite;
  }
  dedupeFindings(F);
  // m-B（I5）：同一審核有任何「不符合」之發現時，不列令人安心之發現（通則，單一處所）
  if (F.some((f) => f.level === 'danger')) for (let k = F.length - 1; k >= 0; k--) if (REASSURING_FINDING_CODES.includes(F[k].code)) F.splice(k, 1);
  // m6：複方不適用之發現，其嚴重度不得低於其成分之發現
  for (const f of F) if (f.code === 'FDC_UNSUITABLE' && f.level !== 'danger' && f.product && FDC_PRODUCTS[f.product] && F.some((q) => q.level === 'danger' && q.drug && Object.prototype.hasOwnProperty.call(FDC_PRODUCTS[f.product].components, q.drug))) { f.level = 'danger'; f.detail = `${f.detail} 此複方之成分另有「不符合」之發現（見各成分），故本項同列為不符合。`; }
  return F;
}
function verdictOf(findings) {
  if (findings.some((f) => f.level === 'danger')) return 'fail';
  if (findings.some((f) => f.level === 'warning')) return 'caution';
  return 'pass';
}

/** 將處方項目（單方 mg 與複方顆數）展開為各成分每次劑量 */
export function normalizeRxItems(items) {
  const errors = [], drugs = {}, fdcs = [];
  if (!Array.isArray(items) || !items.length) {
    return { ok: false, errors: [{ field: 'items', code: 'INVALID_INPUT', message: '請輸入至少一項處方藥物' }], drugs, fdcs };
  }
  items.forEach((it, k) => {
    const code = it && it.code;
    const freq = (it && it.frequency) || (code === 'HP-FDC' ? 'weekly' : 'daily');
    if (typeof freq !== 'string' || !FREQ_OK.includes(freq)) { errors.push({ field: `items[${k}].frequency`, code: 'INVALID_INPUT', message: `頻率需為 ${FREQ_OK.join(' / ')}` }); return; }
    const addDrug = (d, mg, src) => {
      if (!drugs[d]) drugs[d] = { drug: d, mg: 0, frequency: freq, sources: [], freqConflict: false };
      if (drugs[d].frequency !== freq) drugs[d].freqConflict = true;
      drugs[d].mg += mg; drugs[d].sources.push(src);
    };
    if (lookup(FDC_PRODUCTS, code)) {
      const t = it.tablets;
      if (!isNum(t) || t <= 0 || t > 12 || Math.abs(t * 2 - Math.round(t * 2)) > 1e-9) { errors.push({ field: `items[${k}].tablets`, code: 'INVALID_INPUT', message: `${echo(code)} 需輸入每次顆數（0.5 的倍數）` }); return; }
      fdcs.push({ code, tablets: t, frequency: freq });
      for (const [d, mg] of Object.entries(FDC_PRODUCTS[code].components)) addDrug(d, mg * t, `${code}×${t}`);
    } else if (lookup(DRUGS, code)) {
      if (!isNum(it.doseMg) || it.doseMg <= 0 || it.doseMg > 20000) { errors.push({ field: `items[${k}].doseMg`, code: 'INVALID_INPUT', message: `${echo(code)} 需輸入每次劑量（mg）` }); return; }
      addDrug(code, it.doseMg, `${code} ${it.doseMg} mg`);
    } else errors.push({ field: `items[${k}].code`, code: 'INVALID_INPUT', message: `不支援的藥物/複方代碼：${echo(code)}` });
  });
  return { ok: errors.length === 0, errors, drugs, fdcs };
}

const DIVIDED_OK = ['CS', 'PAS', 'TBN']; // 指引允許分次服用者
function freqVerdict(drug, ref, actual, p) {
  const exp = ref.frequency;
  if (ref.perDose) return actual === 'bid' ? 'ok' : actual === 'daily' ? 'should_divide' : 'mismatch';
  if (DIVIDED_OK.includes(drug)) {
    if (['daily', 'bid', 'bid_tid', 'bid_qid'].includes(actual)) return 'ok';
    if (drug === 'CS' && p.renalImpaired && actual === 'tiw') return 'ok';
    return 'mismatch';
  }
  if (exp === actual) return 'ok';
  if (exp === 'biw_tiw') return actual === 'tiw' || actual === 'biw' ? 'ok' : 'mismatch';
  if (exp === 'daily' && (actual === 'bid' || actual === 'bid_tid')) return 'split';
  return 'mismatch';
}
const SECOND_LINE = ['LFX', 'MFX', 'LZD', 'CS', 'TBN', 'KM', 'AMK', 'SM', 'PAS'];
const INTOL = { H: 'INH', R: 'RMP', E: 'EMB', Z: 'PZA', B: 'RFB' };
const fqEq = (a) => (a === 'LFX' || a === 'MFX' ? ['LFX', 'MFX'] : [a]);
const perMonthDoses = (f) => (f === 'daily' ? 30 : f === 'tiw' ? 90 / 7 : f === 'biw' ? 60 / 7 : f === 'biw_tiw' ? 75 / 7 : f === 'weekly' ? 30 / 7 : 30);

/** 將引擎輸出的 DoseResult 轉為審核用 RxItem（處理「每日總量分次」與「每次劑量」之差異） */
export function rxItemFromDose(line) {
  if (!line || typeof line !== 'object' || typeof line.drug !== 'string' || !Number.isFinite(line.doseMg) || line.doseMg <= 0) return null;
  if (!line.perDose && (line.frequency === 'bid' || line.frequency === 'bid_tid')) return { code: line.drug, doseMg: line.doseMg, frequency: 'bid_tid' };
  return { code: line.drug, doseMg: line.doseMg, frequency: line.frequency };
}

const mainCiteOf = (rec) => (rec.trace.find((t) => t.ruleId.startsWith('TB-')) || {}).cite || null;
function doseFindings(F0, T, drug, entry, p, ctx, opts = {}) {
  const F = { push: (x) => F0.push({ ...x, drug }) };
  const chk = checkDoseAgainstRange(drug, entry.mg, p, ctx, entry.frequency);
  const d = DRUGS[drug], ref = chk.ref;
  if (chk.status === 'error') return;
  const rangeTxt = chk.range ? `${chk.range[0]}–${chk.range[1]} mg/kg${ref.perDose ? '/日' : ''}` : '固定劑量';
  const expected = ref && isNum(ref.doseMg) ? `${ref.doseMg} mg（${ref.frequencyLabel}；容許 ${rangeTxt}${isNum(chk.maxMg) ? `，每日最大 ${chk.maxMg} mg` : ''}）` : '不建議使用';
  const dailyTxt = chk.dailyTotalMg !== entry.mg ? `；每日總量 ${chk.dailyTotalMg} mg` : '';
  const actual = `${entry.mg} mg ${fLabel(entry.frequency)}${dailyTxt}（${chk.mgPerKg} mg/kg）`;
  const inputs = { drug, prescribedMg: entry.mg, frequency: entry.frequency, dailyTotalMg: chk.dailyTotalMg, mgPerKg: chk.mgPerKg, weightKg: p.weightKg };
  if (chk.status === 'contraindicated') {
    fire(T, 'AUD-CONTRA', inputs, '禁忌/不建議');
    F.push(finding('danger', 'CONTRAINDICATED', `${d.name} 對此病人為禁忌或不建議使用`, ref.alerts.filter((a) => a.level === 'danger').map((a) => a.detail).join(' '), '不使用', actual, ref.alerts[0] ? ref.alerts[0].cite : d.cite));
    return;
  }
  // m9：表 8-2 兒童 INH 於 30 kg 之不連續——25–35 kg 區間內，劑量落在「另一側規則」之範圍者列為需注意（附不連續之說明），不判為不符合
  const disc = drug === 'INH' && p.isChild && ref && ref.tableDiscontinuity === true && ['very_high', 'high', 'low', 'slightly_low'].includes(chk.status) && entry.frequency === 'daily';
  const otherRange = disc ? (p.weightKg < 30 ? DRUGS.INH.peds.ge30.range : DRUGS.INH.peds.lt30.range) : null;
  const inOther = disc && chk.dailyTotalMg <= 300 && chk.dailyTotalMg / p.weightKg >= otherRange[0] - 0.05 && chk.dailyTotalMg / p.weightKg <= otherRange[1] + 0.05;
  if (inOther) {
    fire(T, 'AUD-INH-30KG', { ...inputs, otherRange }, '表 8-2 於 30 kg 不連續：落在另一側規則之範圍，列為需注意');
    F.push(finding('warning', 'INH_TABLE_DISCONTINUITY', 'isoniazid：劑量落在表 8-2 於 30 kg 另一側之範圍', `表 8-2 之兒童 INH 劑量於 30 kg 處不連續：體重 <30 kg 為 10（7–15）mg/kg，≥30 kg 為 4–6 mg/kg。此病人 ${p.weightKg} kg 適用之範圍為 ${rangeTxt}，所開 ${chk.dailyTotalMg} mg（${chk.mgPerKg} mg/kg）落在另一側規則之範圍（${otherRange[0]}–${otherRange[1]} mg/kg）。體重接近 30 kg（25–35 kg）時兩者皆可見於臨床，本工具列為需注意而非不符合；請確認體重並由醫師決定。`, expected, actual, cite('第八章', '表 8-2')));
  } else if (opts.bandOk) {
    fire(T, 'AUD-DOSE-OK', inputs, '複方顆數符合體重分級');
  } else if (chk.status === 'over_max') {
    fire(T, 'AUD-DOSE-OVERMAX', inputs, '超過最大劑量');
    const rfbCtx = drug === 'RFB' && (p.hiv.boosted || p.renalImpaired);
    F.push(finding('danger', 'DOSE_OVER_MAX', rfbCtx ? 'rifabutin 未依規定減量' : `${d.name} 超過每日最大劑量`, rfbCtx
      ? `併用 ritonavir/cobicistat 或嚴重腎功能不全（CCr <30 mL/min）時 rifabutin 劑量須減半（此病人上限 ${chk.maxMg} mg）；開立 ${chk.dailyTotalMg} mg 會使血中濃度過高，增加白血球減少、葡萄膜炎風險。`
      : chk.renalRule ? `${chk.note}開立 ${entry.mg} mg ${fLabel(entry.frequency)} 已超過此上限，腎功能不全時 cycloserine 蓄積會造成中樞神經毒性。` : `每日 ${chk.dailyTotalMg} mg，超過指引最大劑量 ${chk.maxMg} mg。`, expected, actual, rfbCtx ? cite('第九章', '9.3.1、表 9-2；第六章 6.1.6 2-3') : d.cite));
  } else if (chk.status === 'very_high') {
    fire(T, 'AUD-DOSE-VERYHIGH', inputs, '明顯高於容許範圍');
    F.push(finding('danger', 'DOSE_VERY_HIGH', `${d.name} 劑量明顯過高`, chk.bandDoubled ? `${chk.note}（依體重分級給藥之藥物，達分級劑量 2 倍即列為明顯過量；此門檻為本工具自訂。）` : `換算 ${chk.mgPerKg} mg/kg，高於指引容許範圍上限（${rangeTxt}）達 25% 以上（此分級門檻為本工具自訂，非指引文字）；雖未超過絕對最大劑量，對此體重已屬明顯過量，請確認體重與劑量。`, expected, actual, d.cite));
  } else if (chk.status === 'high') {
    fire(T, 'AUD-DOSE-HIGH', inputs, '高於容許範圍');
    F.push(finding('warning', 'DOSE_HIGH', `${d.name} 劑量高於建議範圍`, `換算 ${chk.mgPerKg} mg/kg，高於指引容許範圍（${rangeTxt}）；請確認體重或是否有特殊考量。`, expected, actual, d.cite));
  } else if (chk.status === 'slightly_low') {
    fire(T, 'AUD-DOSE-SLIGHTLY-LOW', inputs, '略低於容許範圍（5% 以內）');
    F.push(finding('warning', 'DOSE_SLIGHTLY_LOW', `${d.name} 劑量略低於建議範圍`, `換算 ${chk.mgPerKg} mg/kg，略低於指引容許範圍下限（${rangeTxt}；差距在 5% 以內，此分級為本工具自訂）；請確認體重並考慮調整。`, expected, actual, d.cite));
  } else if (chk.status === 'low') {
    fire(T, 'AUD-DOSE-LOW', inputs, '低於容許範圍');
    F.push(finding('danger', 'DOSE_LOW', `${d.name} 劑量不足`, `換算 ${chk.mgPerKg} mg/kg，低於指引容許範圍（${rangeTxt}）；劑量不足會增加治療失敗與抗藥性風險。`, expected, actual, d.cite));
  } else {
    fire(T, 'AUD-DOSE-OK', inputs, chk.tableConformant ? '符合指引表列一般用法' : '劑量在容許範圍內');
    if (chk.note) F.push(finding('info', 'TABLE_CONFORMANT_NOTE', `${d.name}：符合指引表列用法`, chk.note, expected, actual, d.cite));
    else if (ref && isNum(chk.recommendedDailyMg) && chk.recommendedDailyMg !== chk.dailyTotalMg) F.push(finding('info', 'DOSE_DIFF', `${d.name} 劑量在容許範圍內`, `與本工具建議劑量（每日 ${chk.recommendedDailyMg} mg）不同，但換算 ${chk.mgPerKg} mg/kg 仍在容許範圍內。`, expected, actual, d.cite));
  }
  if (ref && ref.notRecommended) {
    fire(T, 'AUD-EMB-LT4', { ageYears: round1(p.ageYears) }, '未滿 4 歲不建議使用 EMB');
    F.push(finding('warning', 'EMB_LT4', '未滿 4 歲使用 EMB', '指引表 8-1：未滿四歲不建議使用 EMB（無法配合視力檢查）；如因病灶嚴重或抗藥考量使用，請確認已評估並記錄。', '不含 EMB', actual, cite('第八章', '表 8-1 註**')));
  }
  if (ref && ref.notRecommendedRenal) { // 6.2.4 2-4：PAS 不建議用於嚴重腎功能不全（任何年齡、任何情境）
    F.push(finding('danger', 'NOT_RECOMMENDED_RENAL', `${d.name} 不建議用於嚴重腎功能不全`, '6.2.4 2-4：腎功能不全者劑量不變，但不建議使用在嚴重腎功能不全者（CCr <30 mL/min 或透析）；請改用其他藥物，如無替代藥物須由專家決定。', '不使用', actual, cite('第六章', '6.2.4 2-4')));
  }
  const renalGate = p.renalImpaired && RENAL_ADJUSTED.includes(drug) && ref && ref.individualize === true && !ref.notRecommendedRenal && (ref.alerts || []).some((a) => a.level === 'danger' && ['PEDS_RENAL', 'PEDS_AG_RENAL', 'LTBI_FQ_RENAL'].includes(a.code));
  if (renalGate) { // 指引未提供此族群之腎功能調整：任何劑量/頻率皆須專家個別化（I4′）
    fire(T, 'DOSE-PEDS-RENAL', { drug, renal: p.renal, frequency: entry.frequency }, '腎功能不全：需專家個別化');
    F.push(finding('warning', 'RENAL_INDIVIDUALIZE', `${d.name}：腎功能不全，劑量與頻率需專家個別化`, `${d.name} 於成人 CCr <30 mL/min 需調整劑量或頻率（第六章），指引未提供此病人（兒童）之調整方式；本工具無法判定所開之劑量與頻率是否適當${['tiw', 'biw', 'biw_tiw'].includes(entry.frequency) ? '（間歇給藥符合腎功能不全之調整原則，不列為頻率不符）' : ''}，請確認已會診兒童感染科/腎臟科。`, '專家個別化（可考慮血中濃度監測）', actual, cite('第六章', '各藥物腎功能調整；第四章 4.7')));
  }
  if (ref && isNum(ref.doseMg)) {
    if (entry.freqConflict) {
      fire(T, 'AUD-FREQ', { drug, conflict: true }, '同一藥物頻率不一致');
      F.push(finding('danger', 'FREQ_CONFLICT', `${d.name} 於多個處方項目中頻率不一致`, '同一成分來自不同項目且頻率不同，請釐清。', ref.frequencyLabel, entry.sources.join(' + '), d.cite));
      return;
    }
    const fv = freqVerdict(drug, ref, entry.frequency, p);
    if (fv === 'ok') return;
    if (renalGate && ['tiw', 'biw', 'biw_tiw'].includes(entry.frequency)) return; // 腎功能不全之間歇給藥：已列為需專家個別化，不稱「頻率不符」
    fire(T, 'AUD-FREQ', { drug, expected: ref.frequency, actual: entry.frequency, renal: p.renal, verdict: fv }, '頻率不符');
    if (fv === 'should_divide') {
      F.push(finding('warning', 'FREQ_SHOULD_DIVIDE', `${d.name} 應分 2 次給藥`, `表 8-2：此年齡層 ${d.name} 為每次劑量、每日 2 次；開立為每日 1 次，請確認每日總量與給藥次數。`, ref.frequencyLabel, fLabel(entry.frequency), cite('第八章', '表 8-2')));
    } else if (fv === 'split') {
      F.push(finding('danger', 'FREQ_SPLIT', `${d.name} 不宜分次服用`, '指引指示病人一天吃 1 次藥，不宜把同一種藥打散在一天的不同時間吃。', '每日 1 次', fLabel(entry.frequency), cite('第四章', '4.2-2')));
    } else {
      const renal = p.renalImpaired && ref.frequency !== 'daily';
      F.push(finding('danger', 'FREQ_MISMATCH', `${d.name} 給藥頻率不符`, renal
        ? `CCr <30 mL/min 或透析病人，${d.name} 每次劑量不變但頻率須改為${fLabel(ref.frequency)}；每日給藥有蓄積中毒風險。`
        : `指引建議${ref.frequencyLabel}；開立為${fLabel(entry.frequency)}。${ref.frequency === 'daily' ? '指引指示一天吃 1 次藥，不採間歇給藥。' : ''}`,
      ref.frequencyLabel, fLabel(entry.frequency), renal ? cite('第四章', '4.7') : cite('第四章', '4.2-2')));
    }
  }
}

function fdcFindings(F0, T, fdcs, p) {
  const bandOk = new Set();
  for (const f of fdcs) {
    const F = { push: (x) => F0.push({ ...x, product: f.code }) };
    const prod = FDC_PRODUCTS[f.code];
    const ref = fdcDose(f.code, p);
    const daily = f.tablets * (f.frequency === 'bid' ? 2 : 1);
    const inputs = { product: f.code, tablets: f.tablets, frequency: f.frequency, weightKg: p.weightKg };
    if (!ref.suitable) {
      const renalIssue = p.renalImpaired && !prod.renalOk;
      fire(T, 'AUD-FDC-UNSUITABLE', { ...inputs, renal: p.renal }, ref.reasons.join('；'));
      F.push(finding(renalIssue ? 'danger' : 'warning', 'FDC_UNSUITABLE', `${prod.label} 不適用於此病人`, ref.reasons.join(' '), '改以單方依體重/腎功能開立', `${f.code} × ${f.tablets} 錠`, renalIssue ? cite('第六章', '6.1.7；第四章 4.7') : prod.cite));
      continue;
    }
    if (ref.bandGap) F.push(finding('warning', 'FDC_BAND_GAP', `${prod.label}：體重落在表 8-3 分級之間`, `表 8-3 以整數公斤分級；體重 ${round1(p.weightKg)} kg 介於兩級之間，請對照下列各成分 mg/kg（表 8-2）確認顆數：` + ref.components.map((c) => `${c.name} ${c.mg} mg（${c.mgPerKg} mg/kg${c.rangeMgPerKg ? `；範圍 ${c.rangeMgPerKg[0]}–${c.rangeMgPerKg[1]}` : ''}）`).join('、') + '。', `${ref.tablets} 顆（或上一級）`, `${daily} 顆`, prod.cite));
    if (ref.tablets === daily || (ref.altTablets && ref.altTablets === daily)) {
      fire(T, 'AUD-FDC-BAND-OK', inputs, '顆數符合體重分級');
      if (f.frequency !== 'bid') for (const d of Object.keys(prod.components)) bandOk.add(d);
      const off = ref.tablets === daily ? ref.components.filter((c) => (!c.inRange || c.overMax) && c.grade !== 'low') : [];
      // 追加(3)：文字須與分級一致——逐一說明各成分為何可接受或偏低
      const why = (c) => (c.overMax ? `高於單方最大劑量 ${c.maxMg} mg（表列顆數，屬指引複方與單方之差異）` : c.belowRange && c.maxMg != null && c.mg >= c.maxMg ? `換算低於 mg/kg 範圍，但已達單方每日上限 ${c.maxMg} mg，故可接受` : c.grade === 'slightly_low' ? '略低於範圍（5% 以內）' : c.aboveRange ? '高於 mg/kg 範圍但未超過單方最大劑量' : c.belowRange ? '低於範圍' : '在範圍內');
      if (ref.tablets !== daily && ref.altNote) F.push(finding(ref.altOverMax ? 'warning' : 'info', 'FDC_BAND_NOTE', `${prod.label}：採表 6-2「可考慮」之顆數`, ref.altNote + '請確認已評估肝腎功能與耐受性。', `${ref.tablets} 錠（可考慮 ${ref.altTablets} 錠）`, `${daily} 錠`, prod.cite));
      // Maj4：複方成分與單方採同一分級。表列顆數而成分高於單方最大劑量（指引自身之差異，如 Rifater 之 INH）→ 提示；成分明顯低於範圍 → 需注意並指名成分
      const comps = ref.tablets === daily ? ref.components : (ref.altComponents || []);
      const lowC = comps.filter((c) => c.grade === 'low');
      if (lowC.length) { fire(T, 'AUD-FDC-COMPONENT-LOW', { ...inputs, low: lowC.map((c) => c.drug) }, '複方顆數符合分級，但成分明顯低於單方範圍'); F.push(finding('warning', 'FDC_COMPONENT_LOW', `${prod.label}：${lowC.map((c) => c.name).join('、')} 明顯低於劑量範圍`, `每日 ${daily} 錠符合表列體重分級，但 ${lowC.map((c) => `${c.name} ${c.mg} mg（${c.mgPerKg} mg/kg；範圍 ${c.rangeMgPerKg[0]}–${c.rangeMgPerKg[1]} mg/kg）低於範圍${c.maxMg != null ? `且未達單方每日上限 ${c.maxMg} mg` : ''}`).join('、')}；此為指引複方分級與單方劑量之差異，劑量不足會增加治療失敗與抗藥風險——請考慮改以單方依體重開立，或另補該成分之單方。`, '各成分落在單方 mg/kg 範圍', `${daily} 錠`, prod.cite)); }
      if (off.length) F.push(finding('info', 'FDC_BAND_NOTE', `${prod.label}：顆數符合指引體重分級`, '此顆數符合表列體重分級；下列成分之換算劑量不在單方之 mg/kg 範圍內，逐項說明如下（指引複方分級與單方劑量之差異，請依臨床判斷）：' + off.map((c) => `${c.name} ${c.mg} mg（${c.mgPerKg} mg/kg）——${why(c)}`).join('；') + '。', `${ref.tablets} 錠`, `${daily} 錠`, prod.cite));
    } else {
      fire(T, 'AUD-FDC-BAND-MISMATCH', { ...inputs, expectedTablets: ref.tablets }, '顆數與體重分級不符');
      F.push(finding('warning', 'FDC_BAND_MISMATCH', `${prod.label} 顆數與體重分級不符`, `體重 ${round1(p.weightKg)} kg 依指引應為每日 ${ref.tablets} 錠${ref.altTablets ? `（${ref.altTablets} 錠亦可）` : ''}；各成分是否仍在容許範圍另見下列逐項檢查。`, `${ref.tablets} 錠`, `${daily} 錠`, prod.cite));
    }
  }
  return bandOk;
}

const ALERT_SKIP = new Set(['AG_CONTRAINDICATED', 'TBN_PREG', 'CS_CONTRA', 'DR_REFERRAL', 'INVALID_INPUT']);

/**
 * 活動性結核病處方審核。
 * @param {object} patientInput
 * @param {object} diseaseInput
 * @param {{phaseId?:string, monthOfTreatment?:number, plannedTotalMonths?:number, injectableMonths?:number, items:Array, pyridoxine?:boolean, addedDrugs?:string[], poorResponse?:boolean}} rx
 */
export function auditTbPrescription(patientInput, diseaseInput, rx) {
  const n = normalizePatient(patientInput);
  const dn = normalizeDisease(diseaseInput);
  const r = rx && typeof rx === 'object' ? rx : {};
  const norm = normalizeRxItems(r.items);
  const errors = [...n.errors, ...dn.errors, ...norm.errors];
  if (r.monthOfTreatment != null && (!isNum(r.monthOfTreatment) || r.monthOfTreatment < 1 || r.monthOfTreatment > 36)) errors.push({ field: 'monthOfTreatment', code: 'INVALID_INPUT', message: '治療月份需為 1–36' });
  if (r.plannedTotalMonths != null && (!isNum(r.plannedTotalMonths) || r.plannedTotalMonths <= 0 || r.plannedTotalMonths > 36)) errors.push({ field: 'plannedTotalMonths', code: 'INVALID_INPUT', message: '預計總療程需為 0–36 個月' });
  if (r.injectableMonths != null && (!isNum(r.injectableMonths) || r.injectableMonths <= 0 || r.injectableMonths > 36)) errors.push({ field: 'injectableMonths', code: 'INVALID_INPUT', message: '針劑預計使用月數需為 0–36' });
  if (errors.length) return failure(errors, { verdict: null, findings: [] });
  const p = n.patient, d = dn.disease;
  const rec = recommendTbRegimen(p, d);
  const F = [], T = [];
  const month = r.monthOfTreatment || null;
  const drugsRx = norm.drugs;
  fire(T, 'AUD-NORMALIZE', { items: r.items.map((x) => x.code), drugs: Object.keys(drugsRx) }, Object.values(drugsRx).map((x) => `${x.drug} ${x.mg} mg`).join('、'));

  let phase = null, phaseAssumed = false;
  if (rec.phases.length) {
    phase = rec.phases.find((ph) => ph.id === r.phaseId) || null;
    if (!phase && month != null) {
      let acc = 0;
      for (const ph of rec.phases) { acc += ph.months.max; if (month <= acc) { phase = ph; break; } }
      if (!phase) phase = rec.phases[rec.phases.length - 1];
    }
    if (!phase) { phase = rec.phases[0]; phaseAssumed = rec.phases.length > 1; }
  }
  const ctx = { embMoreThan2Months: month != null && month > 2 };
  const antiTb = Object.keys(drugsRx);
  const flagged = new Set();

  // 病人不可使用／菌株抗藥之藥物
  for (const x of antiTb) {
    const L = Object.keys(INTOL).find((k) => INTOL[k] === x);
    if (L && d.intolerant.includes(L)) {
      flagged.add(x);
      fire(T, 'AUD-UNUSABLE-DRUG', { drug: x, reason: 'intolerant', intolerant: d.intolerant }, '開立病人無法使用之藥物');
      F.push(finding('danger', 'INTOLERANT_DRUG_PRESCRIBED', `開立了病人已註記無法使用的藥物：${DRUGS[x].name}（${x}）`, '此藥已註記為因不良反應無法使用；再次使用可能重現嚴重不良反應。如為計畫性重新給藥（rechallenge/減敏），請確認並更新紀錄。', `不含 ${x}`, x, cite('第五章', '5.2.1-2、5.3.2'), 'TW', { drug: x }));
    }
    const res = { INH: d.dst.inh, RMP: rmpResistant(d) ? 'R' : d.dst.rmp, EMB: d.dst.emb, PZA: d.dst.pza, LFX: d.dst.fq, MFX: d.dst.fq, LZD: d.dst.lzd }[x];
    const inhHr = x === 'INH' && d.dst.inh === 'R' && !rmpResistant(d);
    const inhCore = rec.phases.some((ph) => ph.drugs.some((q) => q.drug === 'INH' && q.role === 'core')); // 13.3.1：兒童 Hr-TB 之處方本即含 INH
    if (inhHr && !inhCore) { // 12.3.1：INH 抗藥（RMP 未抗藥）是否續用 INH 無定論——任何路徑皆為需注意（不是無條件符合，也不是不符合）
      fire(T, 'AUD-HR-INH', { category: rec.category, prescribedMg: drugsRx.INH.mg }, 'INH 抗藥仍開立 INH：需注意');
      F.push(finding(rec.hrPath === 'late_low_risk' ? 'info' : 'warning', 'INH_IN_HR', 'INH 抗藥仍開立 INH：是否續用無定論', '12.3.1：這類病人是否繼續使用 INH 治療目前並無定論；若使用 INH 沒有副作用，為服藥便利性可考慮繼續使用含 INH 之複方。INH 不可計為有效藥物；針對 inhA mutation 使用高劑量 INH（10–15 mg/kg）可能仍有效，katG mutation 則效果有限，調高劑量需監測肝毒性。', '(H)：可用可不用；不計為有效藥物', x, cite('第十二章', '12.3.1'), 'TW', { drug: 'INH' }));
    }
    if (res === 'R' && !inhHr) {
      flagged.add(x);
      fire(T, 'AUD-UNUSABLE-DRUG', { drug: x, reason: 'resistant', dst: d.dst, rmpMolecular: d.rmpMolecular }, '開立藥敏顯示抗藥之藥物');
      F.push(finding('danger', 'RESISTANT_DRUG_PRESCRIBED', `開立了藥敏顯示抗藥的藥物：${DRUGS[x].name}（${x}）`, '藥物感受性試驗（或分子檢測）顯示抗藥，此藥不可計為有效藥物；請依第十二章並與專家討論處方。', `不含 ${x}`, x, cite('第四章', '4.5；第十二章 12.3'), 'TW', { drug: x }));
    }
  }

  duplicateFindings(F, T, drugsRx);

  // ---- I3′：以下規則僅取決於「病人與處方之事實」，與處方建議走哪一條路徑無關 ----
  // (a) INH 抗藥而 RMP 敏感性未確認：任何情境下加入 FQ 皆不符合（12.3.1）
  // C1：與處方建議共用同一判定函式 fqPrecondition()
  const fqPre = fqPrecondition(p, d);
  const fqPreconditionUnmet = fqPre.required && !fqPre.satisfied;
  if (fqPreconditionUnmet && (antiTb.includes('LFX') || antiTb.includes('MFX'))) {
    fire(T, 'AUD-HR-FQ-UNCONFIRMED', { dstRmp: d.dst.rmp, rmpMolecular: d.rmpMolecular, category: rec.category }, 'RMP 敏感性未確認即加入 FQ');
    F.push(finding('danger', 'FQ_BEFORE_RR_EXCLUDED', 'INH 抗藥且 RMP 敏感性尚未確認，卻已加入 fluoroquinolone', '加上 fluoroquinolone 前最重要的是排除 RIF 抗藥；若病人其實為 MDR-TB，單獨加上 LFX 很可能產生續發性 LFX 抗藥（pre-XDR-TB）。請先以快速分子檢測排除 RMP 抗藥' + (d.hrIdentifiedAfterStart ? '——治療一段時間後才得知 INH 抗藥者，須以「最新的痰檢體」檢測以排除續發 RIF 抗藥（12.3.1(2)），治療起始時之敏感結果不足。' : p.isChild ? '（13.3.1：建議以 GeneXpert 檢驗是否已有 RMP 抗藥）。' : '。'), '確認 RMP 敏感後才加入 FQ', antiTb.join('+'), cite('第十二章', '12.3.1'), 'TW', { drug: antiTb.includes('LFX') ? 'LFX' : 'MFX' }));
  }
  // (b) rifampin 與 ART 之禁忌併用（表 9-1、9.3.1）：不論建議處方為何皆為不符合
  if (p.hiv.positive && antiTb.includes('RMP')) {
    const st = artRifamycin(p.hiv.art, 'rmp');
    if (p.hiv.boosted) {
      fire(T, 'AUD-RMP-ART', { art: p.hiv.art, boosted: true }, 'ritonavir/cobicistat 併用 RMP：不符合');
      F.push(finding('danger', 'RMP_WITH_PI', '使用 ritonavir/cobicistat 增強之 ART 卻開立 RMP', 'rifampin 會大幅度降低蛋白酶抑制劑（及 cobicistat 增強藥物）濃度，所有蛋白酶抑制劑都不建議和 rifampin 併用；須調整 ART 或改用 rifabutin（並注意表 9-1 之限制），並與愛滋病專科醫師討論。', 'rifabutin 150 mg qd（或更換 ART）', 'RMP', cite('第九章', '9.3.1、表 9-1'), 'TW', { drug: 'RMP' }));
    } else if (st.status === 'no') {
      fire(T, 'AUD-RMP-ART', { art: p.hiv.art, status: st.status }, '表 9-1：不能／不建議與 rifampin 併用');
      F.push(finding('danger', 'RMP_ART_CONTRA', `rifampin 與 ${ART_LABEL[p.hiv.art] || 'ART'} 不可併用`, `表 9-1：${st.note}。請與愛滋病專科醫師討論更換 ART，或依表 9-1 改用可併用之 rifamycin。`, '更換 ART 或改用表 9-1 可併用之 rifamycin', 'RMP', cite('第九章', '表 9-1'), 'TW', { drug: 'RMP' }));
    }
  }


  if (p.hiv.positive && antiTb.includes('RFB') && artRifamycin(p.hiv.art, 'rfb').status === 'no') { // 表 9-1、表 9-2 註二：rifabutin 亦不建議併用
    const st = artRifamycin(p.hiv.art, 'rfb');
    fire(T, 'AUD-RMP-ART', { art: p.hiv.art, drug: 'RFB', status: st.status }, '表 9-1：rifabutin 不建議與此 ART 併用');
    F.push(finding('danger', 'RFB_ART_CONTRA', `rifabutin 與 ${ART_LABEL[p.hiv.art] || 'ART'} 不建議併用`, `表 9-1：${st.note}。此 ART 與 rifampin、rifabutin 皆不建議併用，請先與愛滋病專科醫師檢視並調整 ART（9.3.1）。`, '先調整 ART（如表 9-2 之 DTG 或 RAL 組合）', 'rifabutin', cite('第九章', '9.3.1、表 9-1、表 9-2 註二'), 'TW', { drug: 'RFB' }));
  }
  // m6：僅輸入 ART 類別（建議處方待指定藥物）→ 處方中之 rifamycin 於指定藥物前一律為不符合（與處方建議、排程一致）
  if (rec.pendingPrecondition && rec.pendingPrecondition.kind === 'art_agent_specified') for (const x of ['RMP', 'RFB']) if (antiTb.includes(x) && !F.some((f) => f.drug === x && ['RMP_WITH_PI', 'RMP_ART_CONTRA', 'RFB_ART_CONTRA'].includes(f.code))) {
    fire(T, 'AUD-RMP-ART', { art: p.hiv.art, drug: x, classOnly: true }, '僅輸入 ART 類別：rifamycin 是否可併用無法判定');
    F.push(finding('danger', 'RIFAMYCIN_ART_UNSPECIFIED', `未指定抗愛滋病毒藥物卻開立 ${DRUGS[x].name}`, `僅輸入抗愛滋病毒藥物之類別（${ART_LABEL[p.hiv.art] || 'ART'}）：同類藥物與 rifampin、rifabutin 之相容性差異很大（表 9-1），指定確切藥物前無法判定此 rifamycin 是否可用；請輸入確切之抗愛滋病毒藥物後重新審核，並與愛滋病專科醫師確認。`, '先指定抗愛滋病毒藥物', x, cite('第九章', '9.3.1、表 9-1'), 'TW', { drug: x }));
  }
  if (rec.referral) {
    fire(T, 'AUD-REFERRAL', { category: rec.category, classification: rec.classification || null }, '需由 TMTC/專家審核');
    F.push(finding('warning', 'NEEDS_EXPERT_REVIEW', rec.title, '此情境指引要求轉介 TMTC 團隊或由專家個別化設計處方，本工具無法判定處方組成是否適當，僅檢核各藥劑量與禁忌。', 'TMTC/專家設計之處方', antiTb.join('+'), rec.alerts[0] ? rec.alerts[0].cite : null));
    if (rec.category === 'mdr_rr_referral') {
      const second = antiTb.filter((x) => SECOND_LINE.includes(x));
      if (antiTb.includes('RMP') || antiTb.includes('RFB')) {
        fire(T, 'AUD-RMP-IN-RR', { drugs: antiTb }, 'RR/MDR-TB 仍使用含 rifamycin 之一線處方');
        F.push(finding('danger', 'FIRST_LINE_IN_RR', 'RMP 抗藥仍開立含 rifamycin 之一線處方', 'RR/MDR-TB 單純以第一線藥物治療失敗率高，指引不再建議以一線藥治療；應立即轉介 TMTC 採用 MDR-TB 處方。', 'MDR-TB 處方（TMTC）', antiTb.join('+'), cite('第十二章', '12.3.2')));
      }
      // 有效藥物之計數（12.3.2）：僅計「藥敏證實敏感」之藥物，或未知抗藥之 Group A/B 藥物（FQ、linezolid、cycloserine；bedaquiline、clofazimine 本工具無法輸入）。
      // 一線藥（INH、EMB、PZA）與 Group C（針劑、prothionamide、PAS）須有藥敏證實敏感才計入；同類 FQ 合計一種。
      const resMap = { INH: d.dst.inh, EMB: d.dst.emb, PZA: d.dst.pza, LFX: d.dst.fq, MFX: d.dst.fq, LZD: d.dst.lzd };
      const GROUP_AB = ['LFX', 'MFX', 'LZD', 'CS'];
      const usable = antiTb.filter((x) => !['RMP', 'RFB', 'RPT'].includes(x) && resMap[x] !== 'R' && !flagged.has(x));
      const eff = usable.filter((x) => resMap[x] === 'S' || GROUP_AB.includes(x)).filter((x, _, arr) => !(x === 'MFX' && arr.includes('LFX')));
      const notCounted = usable.filter((x) => !eff.includes(x) && !(x === 'MFX' && usable.includes('LFX')));
      const effCount = eff.length;
      const countedTxt = `計入：${eff.join('、') || '無'}${notCounted.length ? `；未計入（無藥敏證實敏感）：${notCounted.join('、')}` : ''}`;
      fire(T, 'AUD-DR-MIN-DRUGS', { drugs: antiTb, effective: eff, notCounted, count: effCount }, effCount < 4 ? '有效藥物不足 4 種' : '基本數量檢核通過（不代表處方適當）');
      if (effCount < 4) F.push(finding('danger', 'INSUFFICIENT_DR_REGIMEN', `RR/MDR-TB 處方中可計為有效之藥物僅 ${effCount} 種`, `12.3.2：MDR/RR-TB 處方治療初始至少需有 4 種有效用藥（Group A 三種加上至少一種 Group B；不足時由 Group B、C 補足）。本工具僅將「藥敏證實敏感」之藥物與未知抗藥之 Group A/B 藥物計為有效，同類 fluoroquinolone 合計一種。${countedTxt}。若未計入之藥物已有藥敏證實敏感，請補登藥敏結果後重新審核。`, '至少 4 種有效藥物', countedTxt, cite('第十二章', '12.3.2-1')));
      F.push(finding('info', 'DR_AUDIT_SCOPE', '抗藥性結核病處方之設計屬 TMTC 團隊權責', '本工具不驗證抗藥性結核病處方是否適當，僅做基本檢核（是否仍含 rifamycin、同類重複、有效藥物數、各藥劑量與禁忌）；即使未出現「不符合」亦不代表處方適當。', null, null, cite('第十二章', '12.3.2')));
      if (second.length === 1) {
        fire(T, 'AUD-SINGLE-ADD', { secondLine: second, context: 'RR/MDR' }, 'RR/MDR-TB 僅加入一種二線藥');
        F.push(finding('danger', 'SINGLE_SECOND_LINE_IN_RR', `RR/MDR-TB 僅加入單一二線藥（${second[0]}）`, '只加入一種新藥物補強處方是常見錯誤，會使新藥也暴露於產生抗藥的風險（例如製造 pre-XDR-TB）；MDR/RR-TB 處方初始至少需 4 種有效藥物，請轉介 TMTC。', '至少 4 種有效藥物（TMTC）', antiTb.join('+'), cite('第四章', '4.4-4；第十二章 12.3.2'), 'TW', { drug: second[0] }));
      }
    }
    if (rec.category !== 'mdr_rr_referral') {
      // M6：本工具雖不輸出處方，仍須檢核最低有效藥物數（MIN_CORE_DRUGS），不得僅以「需專家」帶過
      const laterPhase = r.phaseId === 'continuation' || (month != null && month > 2);
      const pedsCns = p.isChild && d.site === 'cns' && !laterPhase;
      const need = pedsCns && !rec.noChoiceAvailable ? 4 : laterPhase ? MIN_CORE_DRUGS.laterPhase : MIN_CORE_DRUGS.firstPhase;
      // M1：前提未滿足之 fluoroquinolone、INH 抗藥時之 INH 不計為有效藥物（與處方建議之 prescribableCoreCount() 同一門檻 MIN_CORE_DRUGS）
      const eff = antiTb.filter((x) => x !== 'RPT' && !flagged.has(x) && !(fqPreconditionUnmet && ['LFX', 'MFX'].includes(x)) && !(x === 'INH' && d.dst.inh === 'R'));
      const effCount = eff.filter((x) => !(x === 'MFX' && eff.includes('LFX')) && !(x === 'RFB' && eff.includes('RMP'))).length;
      fire(T, 'AUD-REFERRAL-MIN-DRUGS', { drugs: antiTb, effective: eff, count: effCount, required: need, laterPhase, pedsCns }, effCount < need ? `有效藥物不足 ${need} 種` : '基本數量檢核通過（不代表處方適當）');
      if (effCount < need) F.push(finding('danger', 'INSUFFICIENT_REGIMEN', `處方之有效藥物僅 ${effCount} 種（此情境至少需 ${need} 種）`, `此情境指引處方無法直接套用，須由結核病專家${p.isChild ? '（兒童感染科）' : ''}或 TMTC 設計處方；所開處方扣除病人無法使用／抗藥之藥物後僅 ${effCount} 種有效藥物，低於${pedsCns && !rec.noChoiceAvailable ? '表 8-1 兒童結核性腦膜炎加強期之 4 種' : `本工具之最低藥物數（${laterPhase ? '後續階段 2 種' : '第一階段 3 種'}）`}，會增加治療失敗及抗藥性風險。`, `至少 ${need} 種有效藥物（由專家/TMTC 設計）`, eff.join('+') || '無', pedsCns ? cite('第八章', '表 8-1') : cite('第四章', '4.1；第五章 表 5-3')));
    }
  } else if (phase && phase.pending) {
    fire(T, 'AUD-REFERRAL', { category: rec.category, phase: phase.id }, '此階段處方依藥敏與專家建議：無法檢核組成');
    F.push(finding('warning', 'PHASE_NOT_DEFINED', `${phase.label}：未能檢核處方組成`, `${phase.note || ''} 本工具僅檢核各藥劑量、頻率與禁忌。`, '依藥敏結果與專家建議', antiTb.join('+'), cite('第四章', '4.3、4.5')));
  } else if (phase) {
    const core = phase.drugs.filter((x) => x.role === 'core' && !x.contraindicated).map((x) => x.drug);
    const optional = [...phase.drugs.filter((x) => x.role === 'optional').map((x) => x.drug), ...phase.choices.flatMap((c) => c.options.map((o) => o.drug))];
    const has = (x) => fqEq(x).some((y) => antiTb.includes(y));
    for (const ch of phase.choices) { // 「擇一」藥物組：必須恰有一種
      const opts = ch.options.map((o) => o.drug);
      const hit = antiTb.filter((x) => opts.includes(x));
      fire(T, 'AUD-CHOICE-GROUP', { group: ch.label, options: opts, prescribed: hit }, hit.length === 1 ? '符合' : hit.length === 0 ? '未開立擇一藥物' : '開立超過一種');
      if (hit.length === 0) F.push(finding('danger', 'MISSING_CHOICE_DRUG', `缺少「${ch.label}」`, `指引此階段處方需再加上下列藥物之一：${opts.join('、')}（${ch.note}）。`, `${opts.join(' 或 ')} 擇一`, antiTb.join('+'), mainCiteOf(rec)));
      else if (hit.length > 1) F.push(finding('warning', 'MULTIPLE_CHOICE_DRUGS', `「${ch.label}」開立超過一種：${hit.join('、')}`, `指引為擇一使用（${ch.note}）；請確認是否有意合併使用。`, '擇一', hit.join('+'), mainCiteOf(rec)));
    }
    const mainCite = (rec.trace.find((t) => t.ruleId.startsWith('TB-')) || {}).cite || null;
    for (const c of core) {
      if (has(c)) continue;
      if (c === 'RMP' && antiTb.includes('RFB')) {
        const ok = p.conditions.anticoagulant || p.hiv.positive;
        fire(T, 'AUD-RIF-SUBST', { expected: 'RMP', actual: 'RFB', anticoagulant: p.conditions.anticoagulant, hiv: p.hiv.positive }, ok ? '以 rifabutin 取代，符合適用情形' : '以 rifabutin 取代，需確認適應情形');
        F.push(finding(ok ? 'info' : 'warning', 'RFB_FOR_RMP', '以 rifabutin 取代 RMP', 'rifabutin 較易引起白血球低下且與 RMP 交叉抗藥性高，指引建議僅用於：併用蛋白酶抑制劑/NNRTI 之 HIV 病人、口服抗凝血劑、RMP 副作用且確認 rifabutin 可避免、或 RMP 抗藥但 DST 證實 rifabutin 有效。', 'RMP', 'rifabutin', cite('第四章', '4.2-5'), 'TW', { drug: 'RFB' }));
        continue;
      }
      if (c === 'RFB' && antiTb.includes('RMP')) {
        if (p.hiv.boosted) {
          fire(T, 'AUD-RIF-SUBST', { expected: 'RFB', actual: 'RMP', art: p.hiv.art }, 'ritonavir/cobicistat 併用 RMP：不符');
          if (!F.some((f) => f.code === 'RMP_WITH_PI')) F.push(finding('danger', 'RMP_WITH_PI', '使用 ritonavir/cobicistat 增強之 ART 卻開立 RMP', 'rifampin 會大幅度降低蛋白酶抑制劑（及 cobicistat 增強藥物）濃度，所有蛋白酶抑制劑都不建議和 rifampin 併用；須調整 ART 或改用 rifabutin，並與愛滋病專科醫師討論。', 'rifabutin 150 mg qd（或更換 ART）', 'RMP', cite('第九章', '9.3.1、表 9-1'), 'TW', { drug: 'RMP' }));
        } else if (!flagged.has('RMP')) {
          fire(T, 'AUD-RIF-SUBST', { expected: 'RFB', actual: 'RMP' }, '建議處方為 rifabutin，卻開立 RMP');
          F.push(finding('warning', 'RMP_FOR_RFB', '建議處方使用 rifabutin，但開立 RMP', '此情境之指引處方以 rifabutin 取代 RMP；請確認 RMP 是否可用。', 'rifabutin', 'RMP', mainCite, 'TW', { drug: 'RMP' }));
        }
        continue;
      }
      const gl = phase.drugs.find((x) => x.drug === c && x.role === 'core');
      if (gl && gl.gatedBy) { // 帶危險警示而尚不可使用之藥物：未開立不得判為「缺少」
        fire(T, 'AUD-GATED-PENDING', { drug: c, gatedBy: gl.gatedBy, phase: phase.id }, '該藥尚待確認：未開立不列為缺少');
        F.push(finding('warning', 'DRUG_PENDING_GATE', `${DRUGS[c].name}（${c}）尚不可加入：待處理「${gl.gatedBy}」`, gl.gateKind === 'precondition' ? `表 5-3 該列處方含 fluoroquinolone，但 INH 抗藥而 RMP 敏感性尚未確認：須先以快速分子檢測排除 RMP 抗藥後才可加入（12.3.1）。目前未開立 ${c} 為正確作法；確認 RMP 敏感後請補上並重新審核，期間請照會專家維持足夠之有效用藥。` : `建議處方中之 ${DRUGS[c].name} 帶有危險警示（${gl.gatedBy}），須先處理或經專家確認後才可使用；目前未開立不列為缺少藥物。`, `待確認後加入 ${c}`, antiTb.join('+'), mainCite, 'TW', { drug: c }));
        continue;
      }
      const soft = c === 'EMB' && phase.id === 'continuation';
      fire(T, 'AUD-MISSING-DRUG', { drug: c, phase: phase.id }, '缺少建議藥物');
      F.push(finding(soft ? 'warning' : 'danger', 'MISSING_DRUG', `缺少 ${DRUGS[c].name}（${c}）`, soft
        ? '持續期在 INH、RMP 藥敏均確認敏感前應保留 EMB；若已確認全敏感請更新藥敏資料。'
        : `指引建議之「${phase.label}」處方（${rec.regimenCode}）應包含 ${DRUGS[c].name}；藥物種類不足會增加治療失敗及抗藥性風險。`, core.join('+'), antiTb.join('+'), mainCite, 'TW', { drug: c }));
    }
    for (const x of antiTb) {
      if (flagged.has(x)) continue;
      if (core.some((c) => fqEq(c).includes(x)) || optional.some((c) => fqEq(c).includes(x))) continue;
      if (x === 'RFB' && core.includes('RMP')) continue;
      if (x === 'RMP' && core.includes('RFB')) continue;
      if (x === 'RPT') continue;
      if (x === 'INH' && F.some((f) => f.code === 'INH_IN_HR')) continue; // 已由 INH_IN_HR 呈現
      if (x === 'EMB' && p.ageYears < 4) continue; // 由專屬之 EMB_LT4 發現呈現，避免重複
      if (x === 'PZA' && rec.phases.some((ph) => ph.drugs.some((dd) => dd.drug === 'PZA' && dd.role !== 'omitted'))) {
        fire(T, 'AUD-PZA-PROLONGED', { phase: phase.id, month }, 'PZA 使用超過建議階段');
        F.push(finding('warning', 'PZA_PROLONGED', '持續期仍使用 PZA', '標準處方 PZA 僅用於加強期 2 個月；延長 PZA 需有理由（如滿 2 個月痰塗片仍陽性但臨床改善，4.4-2），請確認並注意肝毒性與高尿酸。', `${phase.label}：${core.join('+')}`, antiTb.join('+'), cite('第四章', '4.2、4.4-2'), 'TW', { drug: 'PZA' }));
        continue;
      }
      fire(T, 'AUD-EXTRA-DRUG', { drug: x, phase: phase.id }, '非建議處方內之藥物');
      F.push(finding('warning', 'EXTRA_DRUG', `處方含建議以外的藥物：${DRUGS[x].name}（${x}）`, `指引建議之「${phase.label}」處方為 ${core.join('+')}${optional.length ? `（可選 ${[...new Set(optional)].join('/')}）` : ''}；額外藥物請確認適應症（二線藥須向疾管署申請）。`, core.join('+'), antiTb.join('+'), cite('第六章', '6.2'), 'TW', { drug: x }));
    }
  }
  // 療程
  if (!rec.referral && rec.phases.length) {
    const { min, max } = rec.totalMonths;
    const reqTxt = `${min === max ? min : `${min}–${max}`} 個月`;
    if (r.plannedTotalMonths == null) {
      fire(T, 'AUD-DURATION-UNCHECKED', { min, max }, '未提供預計療程：未檢核');
      F.push(finding('info', 'DURATION_NOT_CHECKED', '未提供預計總療程：療程長度未檢核', `此情境指引建議總療程 ${reqTxt}（1 個月以 30 天計）；請輸入預計總療程以完成檢核。`, reqTxt, '未提供', cite('第四章', '4.2、4.9.1')));
    } else if (r.plannedTotalMonths < min) {
      fire(T, 'AUD-DURATION-SHORT', { planned: r.plannedTotalMonths, min, max }, '療程不足');
      const why = rec.durationFloor && rec.durationFloor.reasons.length ? `適用之最短療程依據：${rec.durationFloor.reasons.map((x) => x.reason).join('；')}。` : '';
      F.push(finding('danger', 'DURATION_SHORT', '預計療程短於指引建議', `此情境建議總療程 ${reqTxt}（1 個月以 30 天計）；預計 ${r.plannedTotalMonths} 個月不足。${why}`, reqTxt, `${r.plannedTotalMonths} 個月`, cite('第四章', '4.2、4.9.1；第七章 表 7-1；第九章 9.3.2')));
    } else if (r.plannedTotalMonths > max) {
      fire(T, 'AUD-DURATION-LONG', { planned: r.plannedTotalMonths, min, max }, '療程長於建議（提示）');
      F.push(finding('info', 'DURATION_LONG', '預計療程長於指引建議', `此情境建議總療程 ${reqTxt}；延長治療可由主治醫師視臨床狀況決定，請確認理由已記錄。`, reqTxt, `${r.plannedTotalMonths} 個月`, cite('第四章', '4.2')));
    } else fire(T, 'AUD-DURATION-OK', { planned: r.plannedTotalMonths, min, max }, '療程符合');
  }

  // 複方與劑量
  const bandOk = fdcFindings(F, T, norm.fdcs, p);
  for (const [drug, entry] of Object.entries(drugsRx)) {
    if (drug === 'RPT') {
      F.push(finding('danger', 'RPT_IN_TB', 'rifapentine 不用於活動性結核病治療', '指引中 rifapentine（及 INH 300 mg 劑型、HP 複方）僅限潛伏結核感染治療使用。', '不使用', `${entry.mg} mg`, cite('第六章', '6.1.1 3-3'), 'TW', { drug: 'RPT' }));
      fire(T, 'AUD-CONTRA', { drug }, 'rifapentine 僅限 LTBI');
      continue;
    }
    const onlyFromBandFdc = bandOk.has(drug) && entry.sources.length === 1;
    const inhV = drug === 'INH' ? entry.mg * (entry.frequency === 'bid' ? 2 : 1) / p.weightKg : null;
    if (drug === 'INH' && d.dst.inh === 'R' && !p.isChild && entry.frequency === 'daily' && inhV >= 10 - 0.05 && inhV <= 15 + 0.05 && !flagged.has('INH')) {
      // 12.3.1：inhA 突變之低度抗藥可考慮高劑量 INH（10–15 mg/kg），但需注意肝毒性之監測
      fire(T, 'AUD-HR-HIGH-INH', { prescribedMg: entry.mg, mgPerKg: round1(inhV) }, '高劑量 INH（10–15 mg/kg）：列為需注意');
      F.push(finding('warning', 'HIGH_DOSE_INH_HR', 'INH 抗藥使用高劑量 INH（10–15 mg/kg）', `12.3.1：針對 inhA mutation（INH 最低抑菌濃度通常低度增加），使用高劑量 INH（10–15 mg/kg）可能仍有不錯的效果；若為 katG mutation 則效果有限。調高 INH 劑量仍需注意肝毒性的監測。本處方 ${entry.mg} mg（${round1(inhV)} mg/kg）；請確認突變型別並加強肝功能追蹤。`, '10–15 mg/kg（限 inhA 突變；需監測肝毒性）', `${entry.mg} mg（${round1(inhV)} mg/kg）`, cite('第十二章', '12.3.1'), 'TW', { drug: 'INH' }));
      continue;
    }
    doseFindings(F, T, drug, entry, p, ctx, { bandOk: onlyFromBandFdc });
    // 針劑累積劑量
    if (DRUGS[drug].injectable) {
      const choiceGrp = phase && phase.choices.find((c) => c.options.some((o) => o.drug === drug));
      const line = phase && (phase.drugs.find((x) => x.drug === drug) || (choiceGrp && choiceGrp.options.find((o) => o.drug === drug)));
      const months = r.injectableMonths || (line ? (line.onlyFirstMonths || (choiceGrp && choiceGrp.months) || phase.months.max) : null) || r.plannedTotalMonths || null;
      const perM = perMonthDoses(entry.frequency);
      const cum = months ? round1(entry.mg * perM * months / 1000) : null;
      const maxM = Math.floor((120000 / (entry.mg * perM)) * 10) / 10;
      const over = cum != null && cum > 120;
      fire(T, 'AUD-AG-CUMULATIVE', { drug, doseMg: entry.mg, frequency: entry.frequency, months, assumed: !r.injectableMonths }, over ? `累積約 ${cum} g，超過 120 g` : '提示針劑期間需限制');
      F.push(finding(over ? 'danger' : 'info', 'AG_CUMULATIVE', over ? `${DRUGS[drug].name} 預計累積劑量約 ${cum} g，超過 120 g` : `${DRUGS[drug].name}：針劑使用期間需限制`,
        `指引建議針劑累積總劑量不超過 120 g；以 ${entry.mg} mg ${fLabel(entry.frequency)}計最長約 ${maxM} 個月${months ? `（本次以${r.injectableMonths ? '輸入之' : '推定之'} ${months} 個月估算）` : ''}。針劑應於痰塗片陰轉或影像改善後停用，並追蹤聽力、平衡及腎功能。`, `累積 ≤120 g（約 ≤${maxM} 個月）`, cum != null ? `約 ${cum} g／${months} 個月` : '未提供針劑月數', cite('第六章', '6.1.5 2-1；第五章 表 5-3 註'), 'TW', { drug }));
    }
  }
  if (p.isChild && drugsRx.EMB && p.ageYears >= 4 && ((month != null && month > 2) || (phase && rec.phases.indexOf(phase) > 0))) {
    const v = drugsRx.EMB.mg / p.weightKg;
    if (v > 17.5) {
      fire(T, 'AUD-PEDS-EMB-2M', { month, mgPerKg: round1(v) }, 'EMB 使用超過 2 個月仍高於 15 mg/kg');
      F.push(finding('warning', 'EMB_AFTER_2_MONTHS', '兒童 EMB 使用超過 2 個月：建議降為 15 mg/kg', `表 8-2：ethambutol 20（15–25）mg/kg，如果使用時間超過 2 個月建議使用 15 mg/kg；目前 ${round1(v)} mg/kg。`, '15 mg/kg', `${drugsRx.EMB.mg} mg（${round1(v)} mg/kg）`, cite('第八章', '表 8-2'), 'TW', { drug: 'EMB' }));
    }
  }
  if (p.breastfeeding && (drugsRx.LFX || drugsRx.MFX)) {
    fire(T, 'AUD-BREASTFEED-FQ', { breastfeeding: true }, '哺乳婦女使用 FQ');
    F.push(finding('warning', 'BREASTFEEDING_FQ', '哺乳婦女使用 fluoroquinolone', '6.2.1 3-3：哺乳婦女因考慮幼兒可能會有關節病變，除非必要否則不建議使用；請確認必要性。', '除非必要不使用', drugsRx.LFX ? 'LFX' : 'MFX', cite('第六章', '6.2.1 3-3'), 'TW', { drug: drugsRx.LFX ? 'LFX' : 'MFX' }));
  }
  if (p.renalUnknown) {
    fire(T, 'AUD-RENAL-UNKNOWN', { renal: p.renal }, '以腎功能正常之劑量檢核');
    F.push(finding('warning', 'RENAL_UNKNOWN', '腎功能不明：本次以腎功能正常之劑量與頻率檢核', 'CCr <30 mL/min 或透析時，EMB、PZA、levofloxacin 須改每週 3 次，針劑改每週 2–3 次，rifabutin 減半、cycloserine 減量，且不可使用含 PZA/EMB 之複方；請確認病人腎功能後重新審核。', 'CCr 已知', '未知', cite('第四章', '4.7')));
  }
  if (antiTb.filter((x) => x !== 'RPT').length < 2) {
    fire(T, 'AUD-MONO', { drugs: antiTb }, '有效藥物不足 2 種');
    F.push(finding('danger', 'MONOTHERAPY', '活動性結核病僅開立單一抗結核藥物', '活動性結核病不可單一藥物治療，會篩選出抗藥性結核菌；若為潛伏結核感染治療請改用 LTBI 審核。', '多種有效藥物合併治療', antiTb.join('+'), cite('第四章', '4.1')));
  }
  if (r.poorResponse && Array.isArray(r.addedDrugs) && r.addedDrugs.length === 1) {
    fire(T, 'AUD-SINGLE-ADD', { addedDrugs: r.addedDrugs, poorResponse: true }, '治療反應不佳時只加一種藥');
    F.push(finding('danger', 'SINGLE_DRUG_ADDITION', '治療反應不佳卻只加入一種新藥', '只加入一種新藥物企圖補強處方是常見的錯誤，會使新藥也暴露在產生抗藥的風險中；應先送驗 RMP 抗藥基因，如需補強通常需同時加入 3 種預期有感受性且未使用過的藥物，並提出病例審查與專家討論。', '同時加入 ≥3 種有效新藥（經專家討論）', `僅加入 ${r.addedDrugs[0]}`, cite('第四章', '4.4-4')));
  }
  // m3：pyridoxine 之需求依「所開立之藥物」計算（與處方建議共用 pyridoxineAdjunct()），例如兒童腦膜炎選用 prothionamide
  const b6 = pyridoxineAdjunct(p, antiTb, drugsRx.CS ? drugsRx.CS.mg * (drugsRx.CS.frequency === 'bid' ? 2 : 1) : null);
  let b6QualifierTb = null;
  if (b6 && r.pyridoxine == null && b6.strength !== 'consider' && !(antiTb.includes('TBN') || antiTb.includes('CS'))) { // m5：與 LTBI 審核一致——建議等級以上而未註明 → 提示；限定語僅用於最強之適應症（孕婦使用 INH：4.6.2-1；cycloserine：6.2.5 2-6）
    if (p.pregnant && antiTb.includes('INH')) b6QualifierTb = 'pyridoxine 是否併用未註明';
    fire(T, 'AUD-B6-MISSING', { reasons: b6.reasons, strength: b6.strength, stated: false }, '未註明是否併用 pyridoxine');
    F.push(finding('info', 'B6_CHECK', '請確認是否併用 pyridoxine', `病人有下列情形：${b6.reasons.join('、')}；指引建議${b6.strength === 'should' ? '應' : '最好'}同時給予 pyridoxine（${b6.dose}）。本次審核未註明是否已開立。`, b6.dose, '未註明', b6.cite));
  }
  if (b6 && r.pyridoxine == null && (antiTb.includes('TBN') || antiTb.includes('CS'))) {
    if (antiTb.includes('CS') || (p.pregnant && antiTb.includes('INH'))) b6QualifierTb = 'pyridoxine 是否併用未註明';
    fire(T, 'AUD-B6-MISSING', { reasons: b6.reasons, strength: b6.strength, stated: false }, '未註明是否併用 pyridoxine');
    F.push(finding('info', 'B6_CHECK', `使用 ${antiTb.includes('CS') ? 'cycloserine' : 'prothionamide'}：請確認已併用 pyridoxine`, `指引建議${b6.strength === 'should' ? '必須' : ''}同時補充 pyridoxine（${b6.dose}）；本次審核未註明是否已開立。`, b6.dose, '未註明', b6.cite));
  }
  if (b6 && r.pyridoxine === false) {
    fire(T, 'AUD-B6-MISSING', { reasons: b6.reasons, strength: b6.strength }, '未開立 pyridoxine');
    F.push(finding(b6.strength !== 'consider' ? 'warning' : 'info', 'B6_MISSING', '未併用 pyridoxine', `病人有下列情形：${b6.reasons.join('、')}；指引建議${b6.strength === 'should' ? '應' : b6.strength === 'recommended' ? '建議' : '可考慮'}給予 pyridoxine（${b6.dose}）。`, `pyridoxine ${b6.dose}`, '未開立', b6.cite));
  }
  // 處方端之重大警示一律呈現於審核結果（審核不得比處方建議更寬鬆）
  const surfaced = [];
  for (const a of rec.alerts) {
    if (a.level !== 'danger' || ALERT_SKIP.has(a.code)) continue;
    if (a.code === 'RENAL_UNKNOWN' || a.code === 'REGIMEN_NOT_APPLICABLE' || a.code === 'BREASTFEEDING_FQ') continue;
    surfaced.push(a.code);
    F.push(finding('warning', `REC_ALERT_${a.code}`, `處方建議端之重大警示：${a.title}`, a.detail, null, null, a.cite, a.source));
  }
  if (rec.expertConsult && !rec.referral && !surfaced.length) {
    surfaced.push('EXPERT_CONSULT');
    F.push(finding('warning', 'EXPERT_CONSULT', '此情境指引未完全涵蓋：處方需經專家討論', `${rec.title}。本工具之建議含工具推論或跨章節合併，請確認此處方已與結核病專家（兒童為兒童感染科）討論。`, null, null, null));
  }
  if (surfaced.length) fire(T, 'AUD-REC-ALERT', { alerts: surfaced }, '列為需注意');
  drugAlertFindings(F, T, antiTb, p, ctx);
  const comedNotes = comedicationFindings(F, T, p, { RMP: antiTb.includes('RMP'), RFB: antiTb.includes('RFB'), RPT: false, INH: antiTb.includes('INH') }, {});
  // n3：處方建議端標示需個別化之劑量（如成人 <30 kg、腎功能不全之兒童）→ 審核須帶限定語
  const individualized = antiTb.some((x) => { if (x === 'RPT' || !DRUGS[x]) return false; const c0 = calcDose(x, p, ctx); return c0.individualize === true || (c0.alerts || []).some((q) => ['PEDS_RENAL', 'PEDS_AG_RENAL'].includes(q.code)); }); // 含兒童腎功能不全（指引之調整以成人為對象）
  if (phaseAssumed) {
    fire(T, 'AUD-PHASE-ASSUMED', { phaseId: r.phaseId ?? null, monthOfTreatment: month }, `未指定治療階段：以「${phase.label}」審核`);
    F.push(finding('info', 'PHASE_NOT_SPECIFIED', '未指定治療階段或治療月份', `本次以「${phase.label}」之處方審核；若病人已進入後續階段，藥物組成之判定可能不同（例如持續期仍用四種藥）。請指定治療階段或治療第幾個月後重新審核。`, '指定治療階段／月份', '未指定', cite('第四章', '4.2')));
  }
  stampFindings(F);
  const verdict = verdictOf(F);
  fire(T, 'AUD-VERDICT', { danger: F.filter((f) => f.level === 'danger').length, warning: F.filter((f) => f.level === 'warning').length, info: F.filter((f) => f.level === 'info').length }, VERDICT_LABEL[verdict]);
  const order = { danger: 0, warning: 1, info: 2, success: 3 };
  F.sort((a, b) => order[a.level] - order[b.level]);
  const normalized = {};
  for (const [k, v] of Object.entries(drugsRx)) normalized[k] = { mg: v.mg, mgPerKg: round1(v.mg / p.weightKg), frequency: v.frequency, sources: v.sources };
  return {
    ok: true, verdict, verdictLabel: VERDICT_LABEL[verdict], findings: F, normalized,
    durationChecked: r.plannedTotalMonths != null && !rec.referral,
    phaseAssumed,
    verdictQualifier: [rec.pendingPrecondition ? `建議處方待定：尚待「${rec.pendingPrecondition.neededTest}」，處方組成未能檢核` : rec.referral ? '處方組成未能檢核（需專家/TMTC）' : null, b6QualifierTb, phaseAssumed ? `治療階段未指定，以${rec.phases.length > 1 ? '加強期（第一階段）' : '第一階段'}審核` : null, !rec.referral && r.plannedTotalMonths == null ? '療程長度未檢核' : null, individualized ? '個別化劑量，未能完整檢核' : null, !rec.referral && rec.expertConsult ? '此情境需專家討論，本工具未能完整檢核' : null, ...comedNotes].filter(Boolean).join('；') || null,
    comedicationNotes: comedNotes, individualized,
    expected: {
      regimenCode: rec.regimenCode, referenceCode: rec.referenceCode || null, title: rec.title, phaseId: phase ? phase.id : null, phaseLabel: phase ? phase.label : null, totalMonths: rec.totalMonths,
      drugs: phase ? phase.drugs.filter((x) => x.role !== 'omitted').map((x) => ({ drug: x.drug, name: x.name, role: x.role, doseMg: x.doseMg, frequency: x.frequency, frequencyLabel: x.frequencyLabel, contraindicated: x.contraindicated })) : [],
    },
    recommendation: rec, alerts: rec.alerts, trace: [...T, ...rec.trace], errors: [],
  };
}

/**
 * LTBI 處方審核。
 * @param {object} patientInput
 * @param {object} ctx  同 recommendLtbi
 * @param {{regimenId:string, items:Array, plannedDoses?:number, dot?:boolean}} rx
 */
export function auditLtbiPrescription(patientInput, ctx, rx) {
  const n = normalizePatient(patientInput);
  const r = rx && typeof rx === 'object' ? rx : {};
  const info = lookup(LTBI_REGIMENS, r.regimenId);
  // HP 複方未指定頻率時：依處方（1HP 每日；3HP 每週）
  const itemsIn = Array.isArray(r.items) ? r.items.map((it) => (it && it.code === 'HP-FDC' && !it.frequency && info ? { ...it, frequency: info.frequency } : it)) : r.items;
  const norm = normalizeRxItems(itemsIn);
  const errors = [...n.errors, ...norm.errors];
  if (!info) errors.push({ field: 'regimenId', code: 'INVALID_INPUT', message: `LTBI 處方需為 ${Object.keys(LTBI_REGIMENS).join(' / ')}` });
  if (r.plannedDoses != null && (!Number.isInteger(r.plannedDoses) || r.plannedDoses < 1)) errors.push({ field: 'plannedDoses', code: 'INVALID_INPUT', message: '預計劑次需為正整數' });
  if (errors.length) return failure(errors, { verdict: null, findings: [] });
  const p = n.patient, w = p.weightKg;
  const rec = recommendLtbi(p, ctx);
  if (!rec.ok) return failure(rec.errors, { verdict: null, findings: [] });
  const reg = rec.regimens.find((x) => x.id === info.id);
  const F = [], T = []; let countQualifier = null, b6Qualifier = null;
  const C10 = cite('第十章', '10.4.3、表 10-5');
  const rxDrugs = norm.drugs, names = Object.keys(rxDrugs);
  fire(T, 'AUD-NORMALIZE', { items: r.items.map((x) => x.code), drugs: names }, Object.values(rxDrugs).map((x) => `${x.drug} ${x.mg} mg`).join('、'));
  const alternatives = rec.regimens.filter((x) => x.eligible).map((x) => ({ id: x.id, name: x.name, preferred: x.preferred, doses: x.doses, drugs: x.drugs.map((d) => ({ drug: d.drug, doseMg: d.doseMg, frequency: d.frequency })) }));
  if (!reg.eligible && !reg.needsArtSpecification) {
    fire(T, 'AUD-LTBI-INELIGIBLE', { regimenId: info.id, reasons: reg.reasons }, '此處方不適用於此病人');
    F.push(finding('danger', 'LTBI_INELIGIBLE', `${info.id} 不適用於此病人`, reg.reasons.join('；') + `。${alternatives.length ? `依指引此病人可用之處方：${alternatives.map((x) => x.id).join('、')}${rec.recommendedIds.length ? `（優先：${rec.recommendedIds.join('、')}）` : ''}。` : '指引所列處方皆不適用，請轉介專家/TMTC。'}`, alternatives.length ? `可用處方：${alternatives.map((x) => x.id).join('、')}` : '轉介專家/TMTC', info.id, C10));
  }
  const active = rec.alerts.find((a) => a.code === 'EXCLUDE_ACTIVE_TB');
  if (active) {
    fire(T, 'AUD-LTBI-ACTIVE-TB', { activeTbExcluded: !!(ctx && ctx.activeTbExcluded), cxrWithinMonth: !!(ctx && ctx.cxrWithinMonth) }, '未確認已排除活動性結核病');
    F.push(finding('danger', 'ACTIVE_TB_NOT_EXCLUDED', active.title, active.detail, '已排除活動性結核病（含 1 個月內胸部 X 光）', '未確認', active.cite));
  }
  // 藥物組成
  const expSet = info.drugs.includes('FQ') ? null : info.drugs;
  let setOk = true;
  if (expSet) {
    for (const d of expSet) if (!names.includes(d)) { setOk = false; F.push(finding('danger', 'LTBI_MISSING', `${info.id} 缺少 ${d}`, `${info.name} 應包含 ${expSet.join(' + ')}。`, expSet.join('+'), names.join('+'), C10, 'TW', { drug: d })); }
    for (const d of names) if (!expSet.includes(d)) { setOk = false; F.push(finding('danger', 'LTBI_EXTRA', `${info.id} 含非此處方之藥物 ${d}`, `${info.name} 應僅包含 ${expSet.join(' + ')}；若為活動性結核病治療請改用結核病處方審核。`, expSet.join('+'), names.join('+'), C10, 'TW', { drug: d })); }
  } else {
    const fq = names.filter((d) => d === 'LFX' || d === 'MFX');
    if (fq.length !== 1) { setOk = false; F.push(finding('danger', 'LTBI_FQ', `${info.id} 應以 LFX 或 MFX 擇一為主`, '處方以 FQ（LFX 或 MFX）單方或合併其他一種藥物（EMB、PTO 或 CS）治療。', 'LFX 或 MFX（± EMB/PTO/CS）', names.join('+'), C10)); }
    const others = names.filter((d) => d !== 'LFX' && d !== 'MFX');
    const notAllowed = others.filter((d) => !['EMB', 'TBN', 'CS'].includes(d));
    for (const d of notAllowed) { setOk = false; F.push(finding('danger', 'LTBI_EXTRA', `${info.id} 含非此處方之藥物 ${d}`, '6FQ/9FQ 僅可選擇性合併一種藥物：EMB、prothionamide 或 cycloserine（10.4.3 6-2）。', 'FQ ± 一種（EMB/PTO/CS）', names.join('+'), C10, 'TW', { drug: d })); }
    if (others.length - notAllowed.length > 1) { setOk = false; F.push(finding('warning', 'LTBI_FQ_COMPANION', '合併藥物超過一種', '10.4.3 6-2：處方以 FQ 單方或「合併其他一種藥物」（EMB、PTO 或 CS）治療；合併兩種以上請確認由 TMTC 團隊決定。', 'FQ ± 一種（EMB/PTO/CS）', names.join('+'), C10)); }
  }
  fire(T, 'AUD-LTBI-DRUGSET', { regimenId: info.id, drugs: names }, setOk ? '藥物組成符合' : '藥物組成不符');
  // 劑量：以表 10-5 之 mg/kg 範圍與最大劑量檢核（非與本工具建議值逐一相等）
  const expDose = {};
  let individualized = false, lfxRenal = false, fdcBand = false;
  if (reg.eligible) { for (const d of reg.drugs) expDose[d.drug] = d; if (reg.altDrug) expDose[reg.altDrug.drug] = reg.altDrug; }
  duplicateFindings(F, T, rxDrugs);
  for (const [drug, e] of Object.entries(rxDrugs)) {
    const exp = expDose[drug];
    if (!exp) {
      // 每一項處方藥物都必須被檢核：6FQ/9FQ 之合併藥物依第六/八章劑量、腎功能頻率、年齡與禁忌檢核；其餘無法評估者明列「未能檢核」
      if (!expSet && ['EMB', 'TBN', 'CS'].includes(drug)) {
        fire(T, 'AUD-LTBI-COMPANION', { drug, prescribedMg: e.mg, frequency: e.frequency }, '合併藥物依第六/八章劑量、頻率、年齡與禁忌檢核');
        doseFindings(F, T, drug, e, p, {});
      } else if (DRUGS[drug] && drug !== 'RPT' && reg.eligible && expSet === null) {
        fire(T, 'AUD-LTBI-COMPANION', { drug, prescribedMg: e.mg, note: '非此處方之藥物' }, '以第六/八章單方劑量檢核');
        doseFindings(F, T, drug, e, p, ['LFX', 'MFX'].includes(drug) ? { indication: 'ltbi' } : {});
      } else {
        fire(T, 'AUD-LTBI-COMPANION', { drug, prescribedMg: e.mg }, '未能檢核');
        F.push(finding('warning', 'ITEM_NOT_CHECKED', `${drug}：未能檢核劑量`, reg.eligible ? `本工具無法就此情境檢核 ${drug} 之劑量與頻率（非此處方之藥物）；請人工確認。` : `所選處方（${info.id}）不適用於此病人，故未以該處方之劑量檢核 ${drug}（亦不以其他處方之劑量比對，以免誤導）；請先改用適用之處方後重新審核。`, null, `${e.mg} mg ${fLabel(e.frequency)}`, C10, 'TW', { drug }));
      }
      continue;
    }
    const v = e.mg / w;
    const actual = `${e.mg} mg（${round1(v)} mg/kg，${fLabel(e.frequency)}）`;
    let expected = `${exp.doseMg} mg（${fLabel(exp.frequency)}）`;
    let status = 'ok', why = '';
    if (exp.individualize) individualized = true;
    const hpFdc = info.id === '3HP' && w >= 50 && e.sources.length === 1 && e.sources[0] === 'HP-FDC×3';
    const sugFdc = reg.fdc && Number.isFinite(reg.fdc.tablets) && reg.fdc.product !== 'HP-FDC' && e.sources.length === 1 && e.sources[0] === `${reg.fdc.product}×${reg.fdc.tablets}`; // 表 10-5 註**：3HR 可依體重使用 INH+RMP 二合一劑型
    if (hpFdc) status = 'ok';
    else if (sugFdc) { status = 'ok'; fdcBand = true; }
    else if (drug === 'RPT' && exp.bandOverlap && [450, 600].includes(e.mg)) { status = 'ok'; why = '（表 10-5 之 1HP 分級於 45 kg 重疊：450 mg 與 600 mg 皆符合）'; }
    else if (drug === 'RPT') { status = e.mg === exp.doseMg ? 'ok' : e.mg > exp.maxMg ? 'over_max' : e.mg < exp.doseMg ? 'low' : 'band_high'; why = '（rifapentine 依表 10-5 體重分級，須與分級相同）'; }
    else if (drug === 'INH' && info.id === '1HP') { status = e.mg === 300 ? 'ok' : e.mg > 300 ? 'over_max' : 'low'; why = '（1HP 之 INH 固定每次 300 mg）'; }
    else if (drug === 'INH' && info.id === '3HP') {
      // 10.4.3 1-2：「給藥時，計算至最靠近的 50mg」→ 僅計算值上下兩個 50 mg 級距（且不超過 900 mg）視為符合
      const raw = Math.min(900, (p.ageYears >= 12 ? 15 : 25) * w);
      const lo = Math.max(50, Math.floor(raw / 50 + 1e-9) * 50), hi = Math.min(900, Math.ceil(raw / 50 - 1e-9) * 50);
      expected = `${lo === hi ? lo : `${lo} 或 ${hi}`} mg（每週 1 次；${p.ageYears >= 12 ? 15 : 25} mg/kg＝${round1(raw)} mg，計算至最靠近的 50 mg，最大 900 mg）`;
      status = e.mg > 900 ? 'over_max' : e.mg === lo || e.mg === hi ? 'ok' : e.mg < lo ? 'low' : 'band_high';
      why = '（容許值依 10.4.3 1-2「計算至最靠近的 50 mg」之進位規則）';
    } else if (drug === 'LFX' && p.renalImpaired) {
      // 第十章無腎功能規則；依 6.2.1 3-4 之通則（成人 CCr <30：每週 3 次、每次 750–1000 mg）。符合通則者為需注意（需 TMTC 個別化），不得判為不符合；低於範圍或超過最大劑量者不符合
      const daily = e.mg * (e.frequency === 'bid' ? 2 : 1);
      const inter = ['tiw', 'biw', 'biw_tiw'].includes(e.frequency);
      lfxRenal = true;
      if (p.isChild) {
        const pr = calcDose('LFX', { ...p, renal: 'normal' }, { indication: 'ltbi' });
        const hi = pr.rangeMgPerKg ? pr.rangeMgPerKg[1] : 20, lo = pr.rangeMgPerKg ? pr.rangeMgPerKg[0] : 15;
        expected = `${lo}–${hi} mg/kg，最大 750 mg（腎功能正常兒童之劑量；腎功能不全需由 TMTC 個別化）`;
        if (daily > 750) status = 'over_max';
        else if (daily / w > hi * 1.25 + 1e-9) status = 'very_high';
        else if (e.mg !== exp.doseMg && !inter && daily / w < lo * 0.95 - 1e-9 && daily < 750) status = 'low';
        else status = 'individualize';
      } else if (inter) {
        expected = '每次 750–1000 mg，每週 3 次（6.2.1 3-4；需 TMTC 個別化）';
        status = e.mg > 1000 ? 'over_max' : e.mg < 750 ? 'low' : 'renal_tiw';
      } else {
        expected = '每次 750–1000 mg，每週 3 次（6.2.1 3-4）；或由 TMTC 個別化';
        status = daily > 750 ? 'over_max' : daily / w < 10 * 0.95 - 1e-9 && daily < 750 ? 'low' : 'renal_daily';
      }
    }
    else if (isNum(exp.maxMg) && e.mg > exp.maxMg) status = 'over_max';
    else if (e.mg === exp.doseMg) status = 'ok';
    else if (!p.isChild && w >= 30 && w < 50 && ((drug === 'INH' && [200, 250, 300].includes(e.mg)) || (drug === 'RMP' && e.mg === 450))) {
      // 表 10-5：成人 INH 5 mg/kg（最大 300 mg）、RMP 10 mg/kg；本工具另接受表 6-1 之錠數慣例（50 kg 以下 INH 2–3 顆、RMP 450 mg）
      const hi = exp.rangeMgPerKg ? exp.rangeMgPerKg[1] : (drug === 'INH' ? 6 : 12);
      status = v > hi + 0.05 ? 'table61_high' : 'ok';
    }
    else if (exp.rangeMgPerKg && exp.rangeMgPerKg[0] != null) {
      const [lo, hi] = exp.rangeMgPerKg;
      expected = `${lo}–${hi} mg/kg，最大 ${exp.maxMg} mg（本工具建議 ${exp.doseMg} mg，${fLabel(exp.frequency)}）`;
      if (v > hi * 1.25 + 1e-9) status = 'very_high';
      else if (v > hi + 0.05) status = 'high';
      else if (v < lo * 0.95 - 1e-9 && e.mg < exp.maxMg) status = 'low';
      else if (v < lo - 0.05 && e.mg < exp.maxMg) status = 'slightly_low';
    } else status = e.mg < exp.doseMg ? 'low' : 'high';
    fire(T, 'AUD-LTBI-DOSE', { drug, prescribedMg: e.mg, mgPerKg: round1(v), expected, weightKg: w }, { ok: '劑量符合', low: '劑量不足', slightly_low: '劑量略低', high: '劑量偏高', table61_high: '僅符合表 6-1 錠數慣例，高於表 10-5 mg/kg', very_high: '明顯過量', renal_tiw: '腎功能不全：每週 3 次符合 6.2.1 3-4，需個別化', renal_daily: '腎功能不全仍每日給藥：需注意', band_high: '高於表 10-5 之分級/進位值', over_max: '超過最大劑量', individualize: '需個別化' }[status] + why);
    const m = { drug };
    if (status === 'renal_tiw') F.push(finding('warning', 'LTBI_LFX_RENAL', 'levofloxacin 每週 3 次（腎功能不全）：符合第六章通則，療程需 TMTC 個別化', `6.2.1 3-4：CCr <30 mL/min 時 LFX 改為每週 3 次、每次 750–1000 mg；開立 ${e.mg} mg ${fLabel(e.frequency)}符合此通則。惟第十章 ${info.id} 以每日給藥 ${info.doses} 劑次計算，未提供腎功能不全之算法，療程與劑次須由 TMTC 團隊個別化（可考慮改用 moxifloxacin，其不需因腎功能調整）。`, expected, actual, cite('第六章', '6.2.1 3-4；第十章 表 10-5'), 'TW', m));
    else if (status === 'renal_daily') F.push(finding('warning', 'LTBI_LFX_RENAL', 'levofloxacin 每日給藥於 CCr <30 mL/min：請依 6.2.1 3-4 調整', `6.2.1 3-4：CCr <30 mL/min 時 LFX 應改為每週 3 次、每次 750–1000 mg；每日給藥有蓄積風險。第十章未提供腎功能不全之 ${info.id} 給藥方式，請由 TMTC 團隊個別化（可考慮改用 moxifloxacin）。`, expected, actual, cite('第六章', '6.2.1 3-4；第十章 表 10-5'), 'TW', m));
    if (status === 'table61_high') F.push(finding('warning', 'LTBI_DOSE_HIGH', `${drug} 劑量高於表 10-5 之成人 mg/kg`, `表 10-5 成人劑量為 ${drug === 'INH' ? '5 mg/kg（每日最大 300 mg）' : '10 mg/kg（每日最大 600 mg）'}；${e.mg} mg 於 ${round1(w)} kg 為 ${round1(v)} mg/kg。此劑量僅符合表 6-1 之錠數慣例（50 kg 以下 ${drug === 'INH' ? 'INH 100 mg 2–3 顆' : 'RMP 450 mg'}），並不在表 10-5 之 mg/kg 範圍內；本工具對同一病人之建議劑量為 ${exp.doseMg} mg，請確認。`, expected, actual, C10, 'TW', m));
    else if (status === 'low') F.push(finding('danger', 'LTBI_DOSE_LOW', `${drug} 劑量不足`, `${info.id}：依表 10-5 應為 ${expected}${why}；劑量不足影響保護效果。`, expected, actual, C10, 'TW', m));
    else if (status === 'slightly_low') F.push(finding('warning', 'LTBI_DOSE_SLIGHTLY_LOW', `${drug} 劑量略低`, `${info.id}：依表 10-5 應為 ${expected}（差距在 5% 以內，分級為本工具自訂）。`, expected, actual, C10, 'TW', m));
    else if (status === 'high') F.push(finding('warning', 'LTBI_DOSE_HIGH', `${drug} 劑量高於建議`, `${info.id}：依表 10-5 應為 ${expected}${why}。`, expected, actual, C10, 'TW', m));
    else if (status === 'band_high') F.push(finding('danger', 'LTBI_DOSE_VERY_HIGH', `${drug} 劑量高於表 10-5 之規定值`, `${info.id}：依表 10-5 應為 ${expected}${why}；${drug === 'RPT' ? 'rifapentine 為依體重分級之固定劑量' : '3HP 之 INH 僅容許計算值上下最接近之 50 mg'}，高於此值即屬過量。`, expected, actual, C10, 'TW', m));
    else if (status === 'very_high') F.push(finding('danger', 'LTBI_DOSE_VERY_HIGH', `${drug} 劑量明顯過高`, `${info.id}：換算 ${round1(v)} mg/kg，高於表 10-5 上限 25% 以上（分級為本工具自訂）；應為 ${expected}。`, expected, actual, C10, 'TW', m));
    else if (status === 'over_max') F.push(finding('danger', 'LTBI_DOSE_OVER_MAX', `${drug} 超過最大劑量`, `${info.id} 之 ${drug} 最大劑量為 ${drug === 'INH' && info.id === '3HP' ? 900 : exp.maxMg} mg。`, expected, actual, C10, 'TW', m));
    else if (status === 'individualize') F.push(finding('warning', 'LTBI_DOSE_INDIVIDUALIZE', `${drug} 劑量需個別化`, exp.alerts.map((a) => a.detail).join(' ') || '指引未提供此情境之劑量調整，請由 TMTC 個別化決定。', '由 TMTC 個別化', actual, C10, 'TW', m));
    else if (e.mg !== exp.doseMg && !hpFdc) F.push(finding('info', 'LTBI_DOSE_DIFF', `${drug} 劑量在容許範圍內`, `與本工具建議劑量（${exp.doseMg} mg）不同，但仍在容許範圍內${why || (!p.isChild && w < 50 && ['INH', 'RMP'].includes(drug) ? '（表 6-1 錠數慣例且 mg/kg 仍在表 10-5 範圍內）' : '（表 10-5 之 mg/kg 範圍與最大劑量）')}。`, expected, actual, C10, 'TW', m));
    if (e.freqConflict || (e.frequency !== exp.frequency && !(drug === 'LFX' && p.renalImpaired && ['daily', 'tiw', 'biw', 'biw_tiw'].includes(e.frequency)))) {
      fire(T, 'AUD-LTBI-FREQ', { drug, expected: exp.frequency, actual: e.frequency }, '頻率不符');
      F.push(finding('danger', 'LTBI_FREQ', `${drug} 給藥頻率不符`, `${info.name}：應為${fLabel(exp.frequency)}。`, fLabel(exp.frequency), fLabel(e.frequency), C10, 'TW', m));
    }
  }
  for (const f of norm.fdcs) {
    if (f.code === 'HP-FDC' && (w < 50 || (info.id === '3HP' && f.tablets !== 3))) {
      fire(T, 'AUD-FDC-UNSUITABLE', { product: f.code, tablets: f.tablets, weightKg: w }, 'HP 複方限 ≥50 kg，3HP 固定每次 3 顆');
      F.push(finding('danger', 'HP_FDC_MISUSE', 'HP 複方使用不符', 'HP 複方（INH 300 mg/RPT 300 mg）限體重 50 公斤（含）以上使用；3HP 固定每次 3 顆，不依體重或年齡調整。', '≥50 kg：每次 3 顆', `${round1(w)} kg：${f.tablets} 顆`, C10, 'TW', { product: f.code }));
    }
  }
  // m3：療程類型——接續（已服劑次）或轉換處方（原處方＋已服劑次）之剩餘劑次，以與排程相同之函式計算（ltbiSwitch／總劑次−已服劑次）
  let expectedDoses = info.doses, courseNote = null, courseUnknown = false;
  const courseType = r.courseType === 'restart' ? 'new' : ['new', 'resume', 'switch'].includes(r.courseType) ? r.courseType : null; // m5：重啟＝完整療程
  if (courseType === 'resume' && Number.isInteger(r.dosesAlreadyTaken) && r.dosesAlreadyTaken >= 0 && r.dosesAlreadyTaken <= info.doses) { expectedDoses = info.doses - r.dosesAlreadyTaken; courseNote = `接續：已服 ${r.dosesAlreadyTaken}/${info.doses} 劑次，剩餘 ${expectedDoses} 劑次`; }
  else if (courseType === 'switch' && r.switchFrom && typeof r.switchFrom === 'object') {
    const sw = ltbiSwitch({ fromId: r.switchFrom.regimenId, toId: info.id, dosesTaken: r.switchFrom.dosesTaken, indexResistantToOriginal: r.switchFrom.indexResistantToOriginal === true, ctx: { indexDst: rec.indexDst } });
    if (sw.ok) { expectedDoses = sw.remainingDoses; courseNote = `轉換處方：原 ${sw.fromId} 已服 ${r.switchFrom.dosesTaken} 劑次，${info.id} 需再服 ${expectedDoses}/${info.doses} 劑次（10.4.4-3）`; }
    else courseUnknown = true;
  } else if (courseType === 'resume' || courseType === 'switch') courseUnknown = true;
  if (r.plannedDoses != null) {
    const st = r.plannedDoses === expectedDoses ? 'ok' : r.plannedDoses < expectedDoses ? 'short' : 'long';
    if (r.courseType === 'restart') countQualifier = '重啟之療程：中斷後重新評估未檢核'; // m-G
    if (courseNote) countQualifier = reg.eligible ? '接續／轉換之剩餘劑次：完治期限與中斷後重新評估未檢核' : '處方對此病人不適用：已服劑次不採計（表 10-3）'; // m1、m2
    const unknownRemainder = st === 'short' && (courseType == null || courseUnknown); // 未提供療程類型／原療程資料：可能為接續或轉換後之剩餘劑次
    fire(T, 'AUD-LTBI-COUNT', { plannedDoses: r.plannedDoses, required: expectedDoses, total: info.doses, courseType }, { ok: '劑次符合', short: unknownRemainder ? '少於完整療程：可能為剩餘劑次，需原療程資料' : '劑次不足', long: '劑次超過' }[st]);
    if (st === 'short' && unknownRemainder) { countQualifier = '療程劑次少於完整療程，未提供原療程資料而未能檢核；完治期限與中斷後重新評估未檢核'; F.push(finding('warning', 'LTBI_COUNT_SHORT', '預計劑次少於完整療程', `${info.id} 完整療程為 ${info.doses} 劑次（完治期限 ${info.deadlineDays} 天），本處方為 ${r.plannedDoses} 劑次。若為接續或轉換後之剩餘劑次，請提供原療程資料（療程類型、已服劑次；轉換者另需原處方），本工具即以相同之計算方式檢核；若為新療程則劑次不足。`, `${info.doses} 劑次（新療程）`, `${r.plannedDoses} 劑次`, cite('第十章', '表 10-5、10.4.4-3、10.4.4-5'))); }
    else if (st === 'short') F.push(finding('danger', 'LTBI_COUNT_SHORT', '預計劑次不足', `${courseNote ? `${courseNote}；` : `${info.id} 應服滿 ${info.doses} 劑次（完治期限 ${info.deadlineDays} 天）；`}本處方僅 ${r.plannedDoses} 劑次。`, `${expectedDoses} 劑次`, `${r.plannedDoses} 劑次`, cite('第十章', '表 10-5、10.4.4-3、10.4.4-5')));
    else if (st === 'long') F.push(finding('warning', 'LTBI_COUNT_LONG', '預計劑次超過療程', `${courseNote || `${info.id} 療程為 ${info.doses} 劑次`}。`, `${expectedDoses} 劑次`, `${r.plannedDoses} 劑次`, cite('第十章', '表 10-5')));
    else if (courseNote && reg.eligible) F.push(finding('info', 'LTBI_COUNT_REMAINDER', '劑次符合剩餘療程', `${courseNote}。完治期限與中斷後是否需重新評估，本審核未檢核。`, `${expectedDoses} 劑次`, `${r.plannedDoses} 劑次`, cite('第十章', '10.4.4-3、10.4.4-5')));
  }
  if (r.plannedDoses == null) {
    fire(T, 'AUD-LTBI-COUNT', { plannedDoses: null, required: info.doses }, '未提供預計劑次：未檢核');
    F.push(finding('info', 'DOSES_NOT_CHECKED', '未提供預計劑次：療程劑次未檢核', `${info.id} 應服滿 ${info.doses} 劑次（完治期限 ${info.deadlineDays} 天）；請輸入預計劑次以完成檢核。`, `${info.doses} 劑次`, '未提供', cite('第十章', '表 10-5')));
  }
  if (r.dot === false && info.dot === 'required') {
    fire(T, 'AUD-LTBI-DOT', { regimenId: info.id, dot: false }, '未加入都治');
    F.push(finding('warning', 'LTBI_DOT', '此處方必須接受都治', `${info.id} 個案必須接受直接觀察預防治療（都治），以確保治療成功率。`, '加入都治', '未加入', C10));
  }
  if (p.renalUnknown && names.some((d) => d === 'LFX')) F.push(finding('warning', 'RENAL_UNKNOWN', '腎功能不明', 'levofloxacin 之劑量與腎功能有關，請確認 CCr。', 'CCr 已知', '未知', cite('第六章', '6.2.1 3-4'), 'TW', { drug: 'LFX' }));
  // 處方端之重大警示／需個別化／需指定 ART 一律呈現
  const surfaced = [];
  for (const a of rec.alerts) {
    if (a.level !== 'danger' || ['EXCLUDE_ACTIVE_TB', 'LTBI_NO_REGIMEN'].includes(a.code)) continue;
    if (a.regimenIds && !a.regimenIds.includes(info.id)) continue;
    if (a.drug && !names.includes(a.drug)) continue; // 僅呈現與所開藥物相關之藥物層級警示
    surfaced.push(a.code);
    F.push(finding('warning', `REC_ALERT_${a.code}`, `處方建議端之重大警示：${a.title}`, a.detail, null, null, a.cite, a.source));
  }
  if (reg.eligible) for (const a of [...reg.alerts, ...rec.alerts.filter((x) => !x.regimenIds && x.level === 'warning' && ['RENAL_UNKNOWN', 'LTBI_INTERACTION', 'TNF'].includes(x.code))]) {
    if (a.level !== 'warning' || F.some((f) => f.code === `REC_ALERT_${a.code}` || f.code === a.code)) continue;
    surfaced.push(a.code);
    F.push(finding('warning', `REC_ALERT_${a.code}`, `處方建議端之警示：${a.title}`, a.detail, null, null, a.cite, a.source));
  }
  // m7：僅輸入 ART 類別而處方含 rifamycin → 與 TB 審核相同為不符合（指定藥物前無法判定可否併用）
  if (reg.needsArtSpecification) { const rifs = names.filter((x) => ['RMP', 'RPT', 'RFB'].includes(x)); surfaced.push('ART'); fire(T, 'AUD-RMP-ART', { art: p.hiv.art, classOnly: true, context: 'ltbi' }, '僅輸入 ART 類別：rifamycin 是否可併用無法判定'); F.push(finding(rifs.length ? 'danger' : 'warning', 'LTBI_ART_UNSPECIFIED', rifs.length ? `未指定抗愛滋病毒藥物卻開立 ${rifs.map((x) => DRUGS[x].name).join('、')}` : '未指定抗愛滋病毒藥物', `僅輸入抗愛滋病毒藥物之類別（${ART_LABEL[p.hiv.art] || 'ART'}）：同類藥物與 rifampin、rifapentine 之相容性差異很大（表 9-1、9.6），指定確切藥物前無法判定是否可併用；請輸入確切之抗愛滋病毒藥物後重新審核。${reg.cautions.join('；')}`, '先指定抗愛滋病毒藥物', rifs.join('+') || null, cite('第九章', '表 9-1、9.6'), 'TW', { drug: rifs[0] })); }
  if (reg.eligible && (p.pregnant || p.breastfeeding) && info.tmtcOnly) { surfaced.push('FQ_PREG'); F.push(finding('warning', 'LTBI_FQ_PREG', '懷孕/哺乳婦女使用 6FQ/9FQ：需 TMTC 個別評估', reg.cautions.filter((x) => /懷孕|哺乳/.test(x)).join('；'), null, null, cite('第十章', '10.2.4；第六章 6.2.1 3-3'))); }
  if (fdcBand) F.push(finding('info', 'LTBI_FDC_BAND', '以二合一複方依體重給藥（表 10-5 註**）', `${reg.fdc.label} 每日 ${reg.fdc.tablets} 錠符合複方之體重分級（${reg.fdc.note}）；各成分換算之 mg/kg 可能與表 10-5 單方之數值略有差異，屬指引表間之差異。`, null, null, cite('第十章', '表 10-5 註**；第六章 表 6-2'), 'TW', { product: reg.fdc.product }));
  if (reg.eligible && reg.artUnlisted) { surfaced.push('ART_UNLISTED'); F.push(finding('warning', 'LTBI_ART_UNLISTED', `${ART_LABEL[p.hiv.art] || 'ART'} 與 rifampin 之併用未列於表 9-1`, reg.cautions.join('；') || '表 9-1 未列此藥物與 rifampin 之交互作用，請與愛滋病專科醫師確認。', null, null, cite('第九章', '表 9-1、9.6'))); }
  { // n7：pyridoxine（rx.pyridoxine：true 已開立／false 未開立／未提供）
    const b6 = names.includes('INH') ? ltbiPyridoxine(p) : null;
    if (b6 && r.pyridoxine === false) { fire(T, 'AUD-B6-MISSING', { reasons: b6.reasons, strength: b6.strength, context: 'ltbi' }, '未開立 pyridoxine'); F.push(finding(b6.strength === 'recommended' ? 'warning' : 'info', 'B6_MISSING', '含 INH 之處方未併用 pyridoxine', `${b6.reasons.join('；')}。`, 'pyridoxine（劑量依臨床）', '未開立', b6.cite)); }
    else if (b6 && r.pyridoxine == null) { if (p.pregnant) b6Qualifier = 'pyridoxine 是否併用未註明'; // 僅最強之適應症（孕婦使用 INH）帶限定語
      fire(T, 'AUD-B6-MISSING', { reasons: b6.reasons, stated: false, context: 'ltbi' }, '未註明是否併用 pyridoxine'); F.push(finding('info', 'B6_CHECK', '含 INH 之處方：請確認是否併用 pyridoxine', `${b6.reasons.join('；')}。本次審核未註明是否已開立。`, 'pyridoxine（劑量依臨床）', '未註明', b6.cite)); }
  }
  drugAlertFindings(F, T, names, p, { indication: 'ltbi' });
  const comedNotes = comedicationFindings(F, T, p, { RMP: names.includes('RMP'), RFB: false, RPT: names.includes('RPT'), INH: names.includes('INH') }, { rptDaily: info.id === '1HP', interactingDrugs: !!(ctx && ctx.interactingDrugs) });
  if (surfaced.length) fire(T, 'AUD-REC-ALERT', { alerts: surfaced }, '列為需注意');
  stampFindings(F);
  const verdict = verdictOf(F);
  fire(T, 'AUD-VERDICT', { danger: F.filter((f) => f.level === 'danger').length, warning: F.filter((f) => f.level === 'warning').length, info: F.filter((f) => f.level === 'info').length }, VERDICT_LABEL[verdict]);
  const order = { danger: 0, warning: 1, info: 2, success: 3 };
  F.sort((a, b) => order[a.level] - order[b.level]);
  const normalized = {};
  for (const [k, v] of Object.entries(rxDrugs)) normalized[k] = { mg: v.mg, mgPerKg: round1(v.mg / w), frequency: v.frequency, sources: v.sources };
  return {
    ok: true, verdict, verdictLabel: VERDICT_LABEL[verdict], findings: F, normalized,
    dosesChecked: r.plannedDoses != null, individualized: individualized || lfxRenal,
    verdictQualifier: [individualized || lfxRenal ? '個別化劑量，未能完整檢核' : null, r.plannedDoses == null ? '療程劑次未檢核' : null, countQualifier, b6Qualifier, ...comedNotes].filter(Boolean).join('；') || null,
    comedicationNotes: comedNotes,
    expected: { regimenId: info.id, name: info.name, doses: info.doses, deadlineDays: info.deadlineDays, frequency: info.frequency, eligible: reg.eligible, ineligibleReasons: reg.eligible ? [] : reg.reasons, eligibleAlternatives: alternatives, recommendedIds: rec.recommendedIds, drugs: reg.drugs, fdc: reg.fdc },
    recommendation: rec, alerts: rec.alerts.filter((a) => !Array.isArray(a.regimenIds) || a.regimenIds.includes(info.id)), trace: [...T, ...rec.trace], errors: [],
  };
}

void calcDose;
