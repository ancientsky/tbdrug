// 處方審核：藥品目錄、選項標籤與練習範例。
// 藥名、規格與複方成分一律取自 js/engine（drugs.js），本檔不寫死任何劑量資料。
import { DRUGS, FDC_PRODUCTS, FREQ_LABEL, LTBI_REGIMENS, INDEX_DST, HISTORIES, SITES } from '../../engine/index.js';

/* ───────── 頻率（audit 接受的代碼；biw 不在 FREQ_LABEL 內） ───────── */
export const FREQ_OPTIONS = [
  { value: 'daily', label: FREQ_LABEL.daily },
  { value: 'tiw', label: FREQ_LABEL.tiw },
  { value: 'biw', label: '每週 2 次' },
  { value: 'weekly', label: FREQ_LABEL.weekly },
  { value: 'bid', label: FREQ_LABEL.bid },
];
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
  { value: 'normal', label: '正常或不清楚' },
  { value: 'ccr_lt30', label: '腎功能不全：CCr < 30 mL/min' },
  { value: 'hemodialysis', label: '接受血液透析' },
];
export const ART_OPTIONS = [
  { value: 'none', label: '未使用或不清楚' },
  { value: 'insti', label: '含 integrase 抑制劑（如 dolutegravir）' },
  { value: 'nnrti', label: '含 NNRTI（如 efavirenz）' },
  { value: 'pi_or_cobi', label: '含蛋白酶抑制劑或 cobicistat' },
  { value: 'other', label: '其他' },
];
export const CONDITION_OPTIONS = [
  { value: 'diabetes', label: '糖尿病' }, { value: 'malnutrition', label: '營養不良' }, { value: 'alcoholism', label: '酒癮' },
  { value: 'chronicLiverDisease', label: '慢性肝病' }, { value: 'peripheralNeuropathy', label: '周邊神經病變' },
  { value: 'gout', label: '痛風' }, { value: 'visualImpairment', label: '視力障礙' }, { value: 'anticoagulant', label: '使用口服抗凝血劑' },
  { value: 'transplant', label: '器官移植' }, { value: 'epilepsy', label: '癲癇' }, { value: 'psychiatric', label: '精神疾病' },
  { value: 'hearingImpairment', label: '聽力障礙' }, { value: 'myastheniaGravis', label: '重症肌無力' },
];
export const INTOLERANT_OPTIONS = [
  { value: 'H', label: 'INH' }, { value: 'R', label: 'RMP' }, { value: 'E', label: 'EMB' }, { value: 'Z', label: 'PZA' }, { value: 'B', label: 'rifabutin' },
];
export const MOLECULAR_OPTIONS = [{ value: 'not_done', label: '未做或不清楚' }, { value: 'sensitive', label: '未測到抗藥（敏感）' }, { value: 'resistant', label: '測到 RMP 抗藥' }];
export const ROLE_LABEL = { core: '建議使用', optional: '選用', choice: '擇一', omitted: '不使用' };

/* ───────── 練習範例（訓練用；非真實個案） ───────── */
const row = (code, qty, extra = {}) => ({ code, qty, strength: extra.strength ?? (isFdc(code) ? null : (strengthsOf(code)[0] ?? 'mg')), freq: extra.freq || (code === 'HP-FDC' ? 'weekly' : 'daily') });
const adult = (o = {}) => ({ age: 45, ageUnit: 'y', weightKg: 60, sex: 'M', pregnant: false, breastfeeding: false, renal: 'normal', hiv: 'neg', art: 'none', conditions: [], ...o });

export const EXAMPLES = [
  {
    id: 'pass', label: '符合指引：成人標準處方', tone: 'success',
    desc: '60 kg 新病人，加強期 AKuriT-4 每日 4 錠，預計 6 個月。',
    state: { mode: 'tb', patient: adult(), disease: {}, tbRx: { rows: [row('AKT-4', 4)], month: 1, planned: 6, pyridoxine: 'unknown' } },
  },
  {
    id: 'low', label: '劑量不足', tone: 'danger',
    desc: '70 kg 新病人，INH 與 RMP 單方劑量低於依體重之容許範圍。',
    state: { mode: 'tb', patient: adult({ weightKg: 70 }), disease: {}, tbRx: { rows: [row('INH', 1, { strength: 100 }), row('RMP', 2, { strength: 150 }), row('PZA', 3), row('EMB', 3)], month: 1, planned: 6 } },
  },
  {
    id: 'band', label: '複方顆數與體重分級不符', tone: 'warning',
    desc: '60 kg，AKuriT-4 每日僅 2 錠（體重分級應為 4 錠）。',
    state: { mode: 'tb', patient: adult(), disease: {}, tbRx: { rows: [row('AKT-4', 2)], month: 1, planned: 6 } },
  },
  {
    id: 'renal', label: '腎功能不全頻率錯誤', tone: 'danger',
    desc: 'CCr < 30 mL/min，EMB 與 PZA 仍開立每日服用。',
    state: { mode: 'tb', patient: adult({ renal: 'ccr_lt30' }), disease: {}, tbRx: { rows: [row('RFN300', 2), row('PZA', 3), row('EMB', 3)], month: 1, planned: 6 } },
  },
  {
    id: 'peds', label: '符合指引：兒童可溶錠', tone: 'success',
    desc: '5 歲 18 kg，RHZ 可溶錠 4 錠加 EMB 400 mg。',
    state: { mode: 'tb', patient: adult({ age: 5, weightKg: 18, sex: 'F' }), disease: {}, tbRx: { rows: [row('RHZ-DT', 4), row('EMB', 1)], month: 1, planned: 6 } },
  },
  {
    id: 'ltbi', label: 'LTBI 處方不適用（1 歲用 3HP）', tone: 'danger',
    desc: '1 歲 10 kg 接觸者，開立 3HP（未滿 2 歲不建議）。',
    state: {
      mode: 'ltbi', patient: adult({ age: 12, ageUnit: 'm', weightKg: 10, sex: 'F' }),
      ltbi: { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true },
      ltbiRx: { regimenId: '3HP', rows: [row('INH', 250, { strength: 'mg', freq: 'weekly' }), row('RPT', 2, { freq: 'weekly' })], plannedDoses: 12, dot: 'yes' },
    },
  },
];
