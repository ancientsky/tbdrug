// 藥物資料（指引第六章表 6-1/6-2/6-3、第八章表 8-2/8-3、第十章）
// 所有數值皆直接取自指引；勿在此檔做任何推算。

/** 建立無原型之查表物件，避免使用者字串（如 'toString'、'constructor'）命中 Object.prototype */
export function table(obj) { return Object.freeze(Object.assign(Object.create(null), obj)); }
/** 僅接受字串鍵之安全查表 */
export function lookup(tbl, key) { return typeof key === 'string' && Object.prototype.hasOwnProperty.call(tbl, key) ? tbl[key] : undefined; }

/** 頻率代碼 */
export const FREQ_LABEL = table({
  daily: '每日 1 次',
  tiw: '每週 3 次',
  biw_tiw: '每週 2–3 次',
  weekly: '每週 1 次',
  bid: '每日分 2 次',
  bid_tid: '每日分 2–3 次',
  bid_qid: '每日分 2–4 次',
});

/**
 * 單方藥物。adult.range/target 單位 mg/kg；max 為每日（每次）最大劑量 mg。
 * strengths 為可得錠劑/膠囊規格（mg）。
 */
export const DRUGS = table({
  INH: {
    code: 'INH', letter: 'H', name: 'isoniazid', zh: '異菸鹼醯胺', line: 1, route: '口服',
    strengths: [100, 300], halfTabletOk: true, strengthNotes: { 300: '300 mg 劑型為公費藥，僅限潛伏結核感染（3HP/1HP）使用' },
    adult: { target: 5, range: [4, 6], max: 300 },
    peds: { lt30: { target: 10, range: [7, 15], max: 300 }, ge30: { target: 5, range: [4, 6], max: 300 } },
    toxicity: '肝炎、周邊神經病變、皮膚過敏', cite: { chapter: '第六章', ref: '6.1.1、表 6-1' },
  },
  RMP: {
    code: 'RMP', letter: 'R', name: 'rifampicin', zh: '立復黴素', line: 1, route: '口服',
    strengths: [150, 300], splittable: false,
    adult: { target: 10, range: [8, 12], max: 600 },
    peds: { target: 15, range: [10, 20], max: 600 },
    toxicity: '體液變橘紅、肝炎、血液、胃腸不適、皮膚過敏；藥物交互作用多', cite: { chapter: '第六章', ref: '6.1.2、表 6-1' },
  },
  PZA: {
    code: 'PZA', letter: 'Z', name: 'pyrazinamide', zh: '吡嗪醯胺', line: 1, route: '口服',
    strengths: [500],
    adult: { target: 25, range: [15, 30], max: 2000 },
    peds: { target: 35, range: [30, 40], max: 2000 },
    toxicity: '肝炎、高尿酸血症、腸胃不適', cite: { chapter: '第六章', ref: '6.1.3、表 6-1' },
  },
  EMB: {
    code: 'EMB', letter: 'E', name: 'ethambutol', zh: '乙胺丁醇', line: 1, route: '口服',
    strengths: [400],
    adult: { target: 15, range: [15, 20], max: 1600 },
    peds: { target: 20, range: [15, 25], max: 1600, targetAfter2Months: 15 },
    toxicity: '視神經炎（與劑量、時間、腎功能有關）', cite: { chapter: '第六章', ref: '6.1.4、表 6-1' },
  },
  RFB: {
    code: 'RFB', letter: 'B', name: 'rifabutin', zh: 'rifabutin', line: 1, route: '口服',
    strengths: [150], splittable: false,
    adult: { target: 5, range: [null, null], max: 300 },
    peds: { lt1y: { target: 15, range: [10, 20], max: 300 }, ge1y: { target: 7.5, range: [5, 10], max: 300 } },
    toxicity: '白血球低下、肝炎、皮膚過敏、眼葡萄膜炎', cite: { chapter: '第六章', ref: '6.1.6、表 6-1' },
  },
  SM: {
    code: 'SM', letter: 'S', name: 'streptomycin', zh: '鏈黴素', line: 2, route: '肌肉/靜脈注射', injectable: true,
    strengths: [1000],
    adult: { target: 15, range: [15, 20], max: 1000 },
    peds: { target: 30, range: [20, 40], max: 1000 },
    toxicity: '耳毒性、腎毒性、暈眩或聽力障礙；累積總劑量不超過 120 g', cite: { chapter: '第六章', ref: '6.1.5、表 6-3' },
  },
  KM: {
    code: 'KM', letter: 'K', name: 'kanamycin', zh: 'kanamycin', line: 2, route: '肌肉/靜脈注射', injectable: true,
    strengths: [1000],
    adult: { target: 15, range: [15, 20], max: 1000 },
    peds: { target: 22.5, range: [15, 30], max: 1000 },
    toxicity: '耳毒性、腎毒性、暈眩或聽力障礙', cite: { chapter: '第六章', ref: '6.2.2、表 6-3' },
  },
  AMK: {
    code: 'AMK', letter: 'A', name: 'amikacin', zh: 'amikacin', line: 2, route: '肌肉/靜脈注射', injectable: true,
    strengths: [500],
    adult: { target: 15, range: [15, 20], max: 1000 },
    peds: { target: 22.5, range: [15, 30], max: 1000 },
    toxicity: '耳毒性、腎毒性、暈眩或聽力障礙', cite: { chapter: '第六章', ref: '6.2.2、表 6-3' },
  },
  LFX: {
    code: 'LFX', letter: 'Q', name: 'levofloxacin', zh: 'levofloxacin', line: 2, route: '口服',
    strengths: [250, 500, 750],
    adult: { target: null, range: [7.5, 10], max: 1000, usualMg: 750, fixedRangeMg: [500, 1000] },
    peds: { lt5y: { target: 8.75, range: [7.5, 10], max: 750, bid: true }, ge5y: { target: 17.5, range: [15, 20], max: 750 } },
    toxicity: '腸胃不適、頭暈、頭痛、QT 延長、肌腱炎/斷裂、低血糖、主動脈瘤/剝離', cite: { chapter: '第六章', ref: '6.2.1、表 6-3' },
  },
  MFX: {
    code: 'MFX', letter: 'M', name: 'moxifloxacin', zh: 'moxifloxacin', line: 2, route: '口服',
    strengths: [400],
    adult: { target: null, range: [null, null], max: 400, usualMg: 400 },
    peds: { target: 12.5, range: [10, 15], max: 400 },
    toxicity: '腸胃不適、頭暈、頭痛、QT 延長', cite: { chapter: '第六章', ref: '6.2.1、表 6-3' },
  },
  TBN: {
    code: 'TBN', letter: 'T', name: 'prothionamide', zh: 'prothionamide', line: 2, route: '口服',
    strengths: [250],
    adult: { target: 17.5, range: [15, 20], max: 1000, fixedRangeMg: [500, 750] },
    peds: { target: 17.5, range: [15, 20], max: 1000 },
    toxicity: '胃腸不適、肝毒性、低甲狀腺血症、神經/精神系統障礙；有致畸胎性', cite: { chapter: '第六章', ref: '6.2.3、表 6-3' },
  },
  CS: {
    code: 'CS', letter: 'C', name: 'cycloserine', zh: 'cycloserine', line: 2, route: '口服',
    strengths: [250],
    adult: { target: 12.5, range: [10, 15], max: 1000, fixedRangeMg: [500, 750] },
    peds: { target: 15, range: [10, 20], max: 1000 },
    toxicity: '中樞神經毒性（精神異常、癲癇）、胃腸不適、皮疹', cite: { chapter: '第六章', ref: '6.2.5、表 6-3' },
  },
  PAS: {
    code: 'PAS', letter: 'P', name: 'para-aminosalicylate', zh: 'PAS', line: 2, route: '口服',
    strengths: [],
    adult: { target: 150, range: [null, null], max: 12000, fixedRangeMg: [8000, 12000] },
    peds: { target: 250, range: [200, 300], max: 12000 },
    toxicity: '胃腸不適、肝毒性、低甲狀腺血症、皮疹', cite: { chapter: '第六章', ref: '6.2.4、表 6-3' },
  },
  LZD: {
    code: 'LZD', letter: 'L', name: 'linezolid', zh: 'linezolid', line: 2, route: '口服/靜脈注射',
    strengths: [600],
    adult: { target: null, range: [null, null], max: 600, usualMg: 600 },
    peds: { target: 10, range: [10, 10], max: 600 },
    toxicity: '貧血、白血球/血小板減少、周邊及視神經病變', cite: { chapter: '第六章', ref: '6.2.6' },
  },
  RPT: {
    code: 'RPT', letter: 'P', name: 'rifapentine', zh: 'rifapentine', line: 1, route: '口服',
    strengths: [150],
    adult: { target: null, range: [null, null], max: 900 },
    toxicity: '類流感症狀、過敏、肝炎；藥物交互作用', cite: { chapter: '第十章', ref: '10.4.3、表 10-5' },
  },
});

export const LETTER_TO_DRUG = table({
  H: 'INH', R: 'RMP', B: 'RFB', E: 'EMB', Z: 'PZA', S: 'SM', K: 'KM', Q: 'LFX', T: 'TBN',
});

/** 成人體重分級（表 6-1）。each: [下限含, 上限不含, mg] */
export const ADULT_BANDS = table({
  PZA: [[40, 56, 1000], [56, 76, 1500], [76, Infinity, 2000]],
  EMB: [[40, 56, 800], [56, 76, 1200], [76, Infinity, 1600]],
  RFB: [[0, 31, 150], [31, 46, 225], [46, Infinity, 300]],
});

/** 固定成分複方（表 6-2、6.1.7、表 8-3、表 10-5） */
export const FDC_PRODUCTS = table({
  'AKT-4': {
    code: 'AKT-4', label: 'AKuriT-4 / Trac 4（四合一）', aliases: ['AKuriT-4', 'Trac 4', 'AKT-4'],
    components: { INH: 75, RMP: 150, PZA: 400, EMB: 275 },
    bands: [[30, 38, 2], [38, 55, 3], [55, 71, 4], [71, Infinity, 4]], // 表 6-2：55–70 kg 4 錠；≥71 kg「可考慮」5 錠（列為替代）
    minWeight: 30, maxTablets: 5, renalOk: false, population: 'adult',
    cite: { chapter: '第六章', ref: '6.1.7、表 6-2' },
  },
  'AKT-3': {
    code: 'AKT-3', label: 'AKuriT-3 / Trac 3（三合一，含 EMB）', aliases: ['AKuriT-3', 'Trac 3', 'AKT-3'],
    components: { INH: 75, RMP: 150, EMB: 275 },
    bands: [[30, 38, 2], [38, 55, 3], [55, 71, 4], [71, Infinity, 4]], // 表 6-2：55–70 kg 4 錠；≥71 kg「可考慮」5 錠（列為替代）
    minWeight: 30, maxTablets: 5, renalOk: false, population: 'adult',
    cite: { chapter: '第六章', ref: '6.1.7、表 6-2' },
  },
  RFT: {
    code: 'RFT', label: 'Rifater（三合一，含 PZA）', aliases: ['Rifater', 'RFT'],
    components: { INH: 80, RMP: 120, PZA: 250 },
    bands: [[40, 50, 4], [50, 60, 5]],
    minWeight: 40, maxTablets: 5, renalOk: false, population: 'adult',
    cite: { chapter: '第六章', ref: '6.1.7、表 6-2' },
  },
  RFN300: {
    code: 'RFN300', label: 'Rifinah 300 / RINA / Macox Plus（二合一）', aliases: ['Rifinah 300', 'RINA', 'Macox Plus', 'RFN300'],
    components: { INH: 150, RMP: 300 },
    bands: [[50, Infinity, 2]],
    minWeight: 50, maxTablets: 2, renalOk: true, population: 'adult',
    cite: { chapter: '第六章', ref: '6.1.7、表 6-2' },
  },
  RFN150: {
    code: 'RFN150', label: 'Rifinah 150（二合一）', aliases: ['Rifinah 150', 'RFN150'],
    components: { INH: 100, RMP: 150 },
    bands: [[30, 50, 3]],
    minWeight: 30, maxWeightExclusive: 50, maxTablets: 3, renalOk: true, population: 'adult',
    cite: { chapter: '第六章', ref: '6.1.7、表 6-2' },
  },
  'RHZ-DT': {
    code: 'RHZ-DT', label: '兒童複方可溶錠 RHZ 75/50/150（加強期）', aliases: ['RHZ 75/50/150'],
    components: { RMP: 75, INH: 50, PZA: 150 },
    bands: [[4, 8, 1], [8, 12, 2], [12, 16, 3], [16, 25, 4]],
    minWeight: 4, maxWeightExclusive: 25, maxTablets: 4, renalOk: false, population: 'child',
    cite: { chapter: '第八章', ref: '表 8-3' },
  },
  'RH-DT': {
    code: 'RH-DT', label: '兒童複方可溶錠 RH 75/50（持續期）', aliases: ['RH 75/50'],
    components: { RMP: 75, INH: 50 },
    bands: [[4, 8, 1], [8, 12, 2], [12, 16, 3], [16, 25, 4]],
    minWeight: 4, maxWeightExclusive: 25, maxTablets: 4, renalOk: true, population: 'child',
    cite: { chapter: '第八章', ref: '表 8-3' },
  },
  'HP-FDC': {
    code: 'HP-FDC', label: 'HP 複方（INH 300 mg + rifapentine 300 mg）', aliases: ['HP FDC'],
    components: { INH: 300, RPT: 300 },
    bands: [[50, Infinity, 3]],
    minWeight: 50, maxTablets: 3, renalOk: true, population: 'ltbi',
    cite: { chapter: '第十章', ref: '10.4.3、表 10-5' },
  },
});

export function drugInfo(code) { return lookup(DRUGS, code) || null; }
export function fdcInfo(code) { return lookup(FDC_PRODUCTS, code) || null; }
