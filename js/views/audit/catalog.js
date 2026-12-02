// 處方審核：藥品目錄、選項標籤與練習範例。
// 藥名、規格與複方成分一律取自 js/engine（drugs.js），本檔不寫死任何劑量資料。
import { DRUGS, FDC_PRODUCTS, FREQ_LABEL, LTBI_REGIMENS, INDEX_DST, HISTORIES, SITES } from '../../engine/index.js';

/* ───────── 頻率（audit 接受的代碼；biw 不在 FREQ_LABEL 內） ───────── */
export const FREQ_OPTIONS = [
  { value: 'daily', label: FREQ_LABEL.daily },
  { value: 'tiw', label: FREQ_LABEL.tiw },
  { value: 'biw', label: '每週 2 次' },
  { value: 'weekly', label: FREQ_LABEL.weekly },
  { value: 'bid', label: '每日 2 次（填每次劑量）' },
  { value: 'bid_tid', label: '每日分 2–3 次（填每日總量）' },
];
/** 每日總量（與 engine 語意一致：bid＝每次劑量×2；bid_tid＝所填即每日總量） */
export const dailyFactor = (f) => (f === 'bid' ? 2 : 1);
export const freqLabel = (f) => FREQ_LABEL[f] || FREQ_OPTIONS.find((o) => o.value === f)?.label || f || '—';

/* ───────── 藥品 ───────── */
const comp = (p) => Object.entries(p.components).map(([d, mg]) => `${d} ${mg}`).join('／');
export const isFdc = (code) => !!FDC_PRODUCTS[code];
export const isDrug = (code) => !!DRUGS[code];

/** 單方顯示名稱 */
export function drugName(code) {
  const d = DRUGS[code];
  if (d) return `${code} ${d.name}`;
  const p = FDC_PRODUCTS[code];
  return p ? p.label : code;
}
/** 單方的可得規格（mg） */
export const strengthsOf = (code) => (DRUGS[code]?.strengths || []).slice();
/** 單方的劑量單位（口服：顆；注射：支） */
export const unitOf = (code) => (DRUGS[code]?.injectable ? '支' : '顆');
/** 複方每錠成分（mg） */
export const componentsOf = (code) => ({ ...(FDC_PRODUCTS[code]?.components || {}) });

/** 選單分組（<optgroup>） */
export function productGroups(mode) {
  const drugs = Object.values(DRUGS);
  const fdcs = Object.values(FDC_PRODUCTS);
  const single = (d) => ({ value: d.code, label: `${d.code}｜${d.name}${d.strengths.length ? `（${d.strengths.join('／')} mg）` : ''}${d.injectable ? '・注射' : ''}` });
  const fdc = (p) => ({ value: p.code, label: `${p.label}：${comp(p)} mg` });
  const groups = [
    { label: '第一線單方', options: drugs.filter((d) => d.line === 1 && d.code !== 'RPT').map(single) },
    { label: '成人複方（固定成分）', options: fdcs.filter((p) => p.population === 'adult').map(fdc) },
    { label: '兒童複方可溶錠', options: fdcs.filter((p) => p.population === 'child').map(fdc) },
    { label: '潛伏結核感染用', options: [...drugs.filter((d) => d.code === 'RPT').map(single), ...fdcs.filter((p) => p.population === 'ltbi').map(fdc)] },
    { label: '第二線單方', options: drugs.filter((d) => d.line === 2).map(single) },
  ];
  if (mode === 'ltbi') { const l = groups.splice(3, 1)[0]; groups.splice(1, 0, l); }
  return groups;
}

/* ───────── 列舉值的白話標籤 ───────── */
const opts = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));
export const HISTORY_OPTIONS = opts(HISTORIES).map((o) => (o.value === 'unknown' ? { ...o, label: '不清楚／治療史不明' } : o));
export const SITE_OPTIONS = opts(SITES);
export const INDEX_DST_OPTIONS = opts(INDEX_DST);
export const LTBI_OPTIONS = Object.values(LTBI_REGIMENS).map((r) => ({ value: r.id, label: r.name }));
export const DST_OPTIONS = [{ value: 'U', label: '不清楚／未驗' }, { value: 'S', label: '敏感' }, { value: 'R', label: '抗藥' }];
export const RENAL_OPTIONS = [
  { value: 'unknown', label: '不清楚' },
  { value: 'normal', label: '正常' },
  { value: 'ccr_lt30', label: '腎功能不全：CCr < 30 mL/min' },
  { value: 'hemodialysis', label: '接受血液透析' },
];
export const ART_OPTIONS = [
  { value: 'none', label: '未使用' },
  { value: 'dtg', label: 'dolutegravir（DTG）' }, { value: 'ral', label: 'raltegravir（RAL）' }, { value: 'bic', label: 'bictegravir（BIC）' },
  { value: 'efv', label: 'efavirenz（EFV）' }, { value: 'rpv', label: 'rilpivirine（RPV）' }, { value: 'dor', label: 'doravirine（DOR）' }, { value: 'etr', label: 'etravirine（ETR）' },
  { value: 'pi_ritonavir', label: 'ritonavir 增強之蛋白酶抑制劑' }, { value: 'drv_cobi', label: 'darunavir／cobicistat' }, { value: 'evg_cobi', label: 'elvitegravir／cobicistat' },
  { value: 'insti', label: '不確定藥名：integrase 抑制劑類' }, { value: 'nnrti', label: '不確定藥名：NNRTI 類' }, { value: 'pi_or_cobi', label: '不確定藥名：蛋白酶抑制劑或 cobicistat 類' },
  { value: 'other', label: '其他／不清楚' },
];
export const CONDITION_OPTIONS = [
  { value: 'diabetes', label: '糖尿病' }, { value: 'malnutrition', label: '營養不良' }, { value: 'alcoholism', label: '酒癮' },
  { value: 'chronicLiverDisease', label: '慢性肝病' }, { value: 'peripheralNeuropathy', label: '周邊神經病變' },
  { value: 'gout', label: '痛風' }, { value: 'visualImpairment', label: '視力障礙' }, { value: 'anticoagulant', label: '使用口服抗凝血劑' },
  { value: 'transplant', label: '器官移植' }, { value: 'epilepsy', label: '癲癇' }, { value: 'psychiatric', label: '精神疾病' },
  { value: 'hearingImpairment', label: '聽力障礙' }, { value: 'myastheniaGravis', label: '重症肌無力' }, { value: 'uremia', label: '尿毒症' }, { value: 'methadone', label: '使用 methadone（美沙冬）' },
];
export const INTOLERANT_OPTIONS = [
  { value: 'H', label: 'INH' }, { value: 'R', label: 'RMP' }, { value: 'E', label: 'EMB' }, { value: 'Z', label: 'PZA' }, { value: 'B', label: 'rifabutin' },
];
export const MOLECULAR_RECENT_OPTIONS = [{ value: 'not_done', label: '未做或不清楚' }, { value: 'sensitive', label: '最新檢體：未測到 RMP 抗藥' }, { value: 'resistant', label: '最新檢體：測到 RMP 抗藥' }];
export const MOLECULAR_OPTIONS = [{ value: 'not_done', label: '未做或不清楚' }, { value: 'sensitive', label: '未測到抗藥（敏感）' }, { value: 'resistant', label: '測到 RMP 抗藥' }];
export const ROLE_LABEL = { core: '建議使用', optional: '選用', choice: '擇一', omitted: '不使用' };

/* ───────── 練習範例（訓練用；非真實個案） ───────── */
const row = (code, qty, extra = {}) => ({ code, qty, strength: extra.strength ?? (isFdc(code) ? null : (strengthsOf(code)[0] ?? 'mg')), freq: extra.freq || (code === 'HP-FDC' ? 'weekly' : 'daily') });
const adult = (o = {}) => ({ age: 45, ageUnit: 'y', weightKg: 60, sex: 'M', pregnant: false, breastfeeding: false, renal: 'normal', hiv: 'neg', art: 'none', conditions: [], ...o });

export const EXAMPLES = [
  {
    id: 'pass', label: '符合指引：成人標準處方', tone: 'success',
    desc: '60 kg 新病人，加強期 AKuriT-4 每日 4 錠，預計 6 個月。',
    state: { mode: 'tb', patient: adult(), disease: {}, tbRx: { rows: [row('AKT-4', 4)], phaseId: '__month', month: 1, planned: 6, pyridoxine: 'unknown' } },
  },
  {
    id: 'low', label: '劑量不足', tone: 'danger',
    desc: '70 kg 新病人，INH 與 RMP 單方劑量低於依體重之容許範圍。',
    state: { mode: 'tb', patient: adult({ weightKg: 70 }), disease: {}, tbRx: { rows: [row('INH', 1, { strength: 100 }), row('RMP', 2, { strength: 150 }), row('PZA', 3), row('EMB', 3)], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'band', label: '複方顆數與體重分級不符', tone: 'danger',
    desc: '60 kg，AKuriT-4 每日僅 2 錠（體重分級應為 4 錠）。',
    state: { mode: 'tb', patient: adult(), disease: {}, tbRx: { rows: [row('AKT-4', 2)], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'renal', label: '腎功能不全頻率錯誤', tone: 'danger',
    desc: 'CCr < 30 mL/min，EMB 與 PZA 仍開立每日服用。',
    state: { mode: 'tb', patient: adult({ renal: 'ccr_lt30' }), disease: {}, tbRx: { rows: [row('RFN300', 2), row('PZA', 3), row('EMB', 3)], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'peds', label: '符合指引：兒童可溶錠', tone: 'success',
    desc: '5 歲 18 kg，RHZ 可溶錠 4 錠加 EMB 400 mg。',
    state: { mode: 'tb', patient: adult({ age: 5, weightKg: 18, sex: 'F' }), disease: {}, tbRx: { rows: [row('RHZ-DT', 4), row('EMB', 1)], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'cns', label: '腦膜炎卻只規劃 6 個月', tone: 'danger',
    desc: '結核性腦膜炎（中樞神經系統），AKuriT-4 4 錠，醫師預計總療程 6 個月（指引 12–18 個月）。',
    state: { mode: 'tb', patient: adult(), disease: { site: 'cns' }, tbRx: { rows: [row('AKT-4', 4)], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'hr', label: 'Hr-TB：未排除 RMP 抗藥即加 LFX', tone: 'danger',
    desc: 'INH 抗藥、RMP 藥敏與基因檢測皆未知，處方 RMP＋PZA＋EMB＋levofloxacin。',
    state: { mode: 'tb', patient: adult(), disease: { dstInh: 'R' }, tbRx: { rows: [row('RMP', 2, { strength: 300 }), row('PZA', 3), row('EMB', 3), row('LFX', 1, { strength: 750 })], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'infant-mdr', label: '6 kg 嬰兒 MDR 接觸者 LFX 250 mg', tone: 'danger',
    desc: '4 個月大、6 kg，指標個案 MDR-TB（FQ 敏感），6FQ 開立 levofloxacin 250 mg 每日。',
    state: {
      mode: 'ltbi', patient: adult({ age: 4, ageUnit: 'm', weightKg: 6, sex: 'M' }),
      ltbi: { indexDst: 'mdr', activeTbExcluded: true, cxrWithinMonth: true },
      ltbiRx: { regimenId: '6FQ', courseType: 'new', rows: [row('LFX', 1, { strength: 250 })], plannedDoses: 180, dot: 'yes' },
    },
  },
  {
    id: 'rif2', label: 'RMP 與 rifabutin 同時開立', tone: 'danger',
    desc: '60 kg 新病人，AKuriT-4 4 錠，又另開 rifabutin 300 mg（同類重複）。',
    state: { mode: 'tb', patient: adult(), disease: {}, tbRx: { rows: [row('AKT-4', 4), row('RFB', 2)], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'peds-cns', label: '兒童腦膜炎只開 HRZ', tone: 'danger',
    desc: '6 歲 20 kg 結核性腦膜炎，RHZ 可溶錠 4 錠，缺第四種藥物（擇一）。',
    state: { mode: 'tb', patient: adult({ age: 6, weightKg: 20, sex: 'F' }), disease: { site: 'cns' }, tbRx: { rows: [row('RHZ-DT', 4)], phaseId: '__month', month: 1, planned: 12 } },
  },
  {
    id: 'fq-emb', label: '9FQ 合併 EMB 5000 mg', tone: 'danger',
    desc: 'MDR-TB 接觸者 60 kg，9FQ：levofloxacin 750 mg＋ethambutol 5000 mg 每日。',
    state: {
      mode: 'ltbi', patient: adult(),
      ltbi: { indexDst: 'mdr', activeTbExcluded: true, cxrWithinMonth: true },
      ltbiRx: { regimenId: '9FQ', courseType: 'new', rows: [row('LFX', 1, { strength: 750 }), row('EMB', 5000, { strength: 'mg' })], plannedDoses: 270, dot: 'yes' },
    },
  },
  {
    id: 'peds-hr', label: '符合指引：兒童 INH 抗藥 HRZE', tone: 'success',
    desc: '8 歲 25 kg，INH 單一抗藥、RMP 敏感，依 13.3.1 開立 INH＋RMP＋PZA＋EMB，預計 6 個月。',
    state: { mode: 'tb', patient: adult({ age: 8, weightKg: 25, sex: 'F' }), disease: { dstInh: 'R', dstRmp: 'S' }, tbRx: { rows: [row('INH', 2.5, { strength: 100 }), row('RMP', 1, { strength: 300 }), row('PZA', 1.5), row('EMB', 1.5)], phaseId: '__month', month: 1, planned: 6 } },
  },
  {
    id: 'dtg', label: 'HIV（DTG）＋標準處方：需注意', tone: 'warning',
    desc: '60 kg HIV 感染者使用 dolutegravir，AKuriT-4 4 錠，預計 9 個月；RMP 需調整 DTG 劑量，本工具無法得知實際 ART 處方。',
    state: { mode: 'tb', patient: adult({ hiv: 'pos', art: 'dtg' }), disease: {}, tbRx: { rows: [row('AKT-4', 4)], phaseId: '__month', month: 1, planned: 9 } },
  },
  {
    id: 'ltbi', label: 'LTBI 處方不適用（1 歲用 3HP）', tone: 'danger',
    desc: '1 歲 10 kg 接觸者，開立 3HP（未滿 2 歲不建議）。',
    state: {
      mode: 'ltbi', patient: adult({ age: 12, ageUnit: 'm', weightKg: 10, sex: 'F' }),
      ltbi: { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true },
      ltbiRx: { regimenId: '3HP', courseType: 'new', rows: [row('INH', 250, { strength: 'mg', freq: 'weekly' }), row('RPT', 2, { freq: 'weekly' })], plannedDoses: 12, dot: 'yes' },
    },
  },
];
