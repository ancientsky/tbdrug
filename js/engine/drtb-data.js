// 抗藥性結核病（RR/MDR/pre-XDR/XDR）純資料：藥物、劑量表、處方定義、可得性、監測、限制清單。
// 本檔不做任何運算。每張劑量表的列／欄順序與來源表相同，來源寫在表旁，方便逐格比對。
// 來源代號：
//   TW   台灣結核病診治指引第七版（第十二章 2024/10/18 修訂版、第十三章、第六章），行號見 docs/mdr/research/tw-spec.md
//   HB25 WHO operational handbook on tuberculosis. Module 4: treatment and care (2025)，見 docs/mdr/research/intl-spec.md
//   GL26 WHO consolidated guidelines on tuberculosis. Module 4: treatment and care, second edition (2026)
//   AV   docs/mdr/research/availability.md（台灣藥品可得性）
import { table } from './drugs.js';

const fz = Object.freeze;
export const TW12 = (ref, quote) => fz(quote ? { source: 'TW', chapter: '第十二章', ref, quote } : { source: 'TW', chapter: '第十二章', ref });
export const TW13 = (ref, quote) => fz(quote ? { source: 'TW', chapter: '第十三章', ref, quote } : { source: 'TW', chapter: '第十三章', ref });
export const TW6 = (ref, quote) => fz(quote ? { source: 'TW', chapter: '第六章', ref, quote } : { source: 'TW', chapter: '第六章', ref });
export const TW4 = (ref, quote) => fz(quote ? { source: 'TW', chapter: '第四章', ref, quote } : { source: 'TW', chapter: '第四章', ref });
export const HB25 = (ref, quote) => fz(quote ? { source: 'WHO', doc: 'HB25', chapter: 'WHO 操作手冊 2025（HB25）', ref, quote } : { source: 'WHO', doc: 'HB25', chapter: 'WHO 操作手冊 2025（HB25）', ref });
export const GL26 = (ref, quote) => fz(quote ? { source: 'WHO', doc: 'GL26', chapter: 'WHO 指引 2026（GL26）', ref, quote } : { source: 'WHO', doc: 'GL26', chapter: 'WHO 指引 2026（GL26）', ref });
export const TOOLC = (ref) => fz({ source: 'TOOL', chapter: '本工具慣例', ref });
export const WHO_NOTE = '補充參考（WHO），台灣指引第七版未收載';

/* ------------------------------------------------------------------ */
/* 頻率代碼（沿用既有 FREQ_LABEL 之代碼並新增抗藥性處方所需者）              */
/* ------------------------------------------------------------------ */
export const DR_FREQ_LABEL = table({
  daily: '每日 1 次', bid: '每日 2 次', tid: '每日 3 次', q12h: '每 12 小時 1 次', q8h: '每 8 小時 1 次', q6h: '每 6 小時 1 次',
  tiw: '每週 3 次', biw: '每週 2 次', biw_tiw: '每週 2–3 次',
  am_pm: '早晚各 1 次（劑量不同）',
});
/** 每個給藥日之次數、每週給藥日數（biw_tiw 以 3 計上限） */
export const DR_FREQ = table({
  daily: fz({ perDay: 1, daysPerWeek: 7 }), bid: fz({ perDay: 2, daysPerWeek: 7 }), tid: fz({ perDay: 3, daysPerWeek: 7 }),
  q12h: fz({ perDay: 2, daysPerWeek: 7 }), q8h: fz({ perDay: 3, daysPerWeek: 7 }), q6h: fz({ perDay: 4, daysPerWeek: 7 }),
  tiw: fz({ perDay: 1, daysPerWeek: 3 }), biw: fz({ perDay: 1, daysPerWeek: 2 }), biw_tiw: fz({ perDay: 1, daysPerWeek: 3 }),
  // am_pm：早、晚劑量不同（例如 delamanid 早 50 mg、晚 25 mg）；doseMg 為早上劑量，每日總量一律讀 dailyMg／split，不可以 doseMg × perDay 推算
  am_pm: fz({ perDay: 2, daysPerWeek: 7, unequal: true }),
});

/* ------------------------------------------------------------------ */
/* 藥物（順序：表 12-1 Group A → B → C，其後為表 12-1 未列者）               */
/* dstKey：對應 dr.dst 之鍵；qt：HB25 Table 2.9.2 列為需心電圖之藥物          */
/* halfOk：可否剝半（膠囊、針劑為 false）                                    */
/* ------------------------------------------------------------------ */
export const DR_DRUGS = table({
  LFX: fz({ code: 'LFX', name: 'levofloxacin', group: 'A', dstKey: 'fq', route: '口服', qt: true, halfOk: true }),
  MFX: fz({ code: 'MFX', name: 'moxifloxacin', group: 'A', dstKey: 'fq', route: '口服', qt: true, halfOk: true }),
  BDQ: fz({ code: 'BDQ', name: 'bedaquiline', group: 'A', dstKey: 'bdq', route: '口服', qt: true, halfOk: true }),
  LZD: fz({ code: 'LZD', name: 'linezolid', group: 'A', dstKey: 'lzd', route: '口服', qt: false, halfOk: true }),
  CFZ: fz({ code: 'CFZ', name: 'clofazimine', group: 'B', dstKey: 'cfz', route: '口服', qt: true, halfOk: false }),
  CS: fz({ code: 'CS', name: 'cycloserine', group: 'B', dstKey: 'cs', route: '口服', qt: false, halfOk: false }),
  TRD: fz({ code: 'TRD', name: 'terizidone', group: 'B', dstKey: 'cs', route: '口服', qt: false, halfOk: false }),
  EMB: fz({ code: 'EMB', name: 'ethambutol', group: 'C', dstKey: 'emb', route: '口服', qt: false, halfOk: true }),
  DLM: fz({ code: 'DLM', name: 'delamanid', group: 'C', dstKey: 'dlm', route: '口服', qt: true, halfOk: true }),
  PZA: fz({ code: 'PZA', name: 'pyrazinamide', group: 'C', dstKey: 'pza', route: '口服', qt: false, halfOk: true }),
  IPM: fz({ code: 'IPM', name: 'imipenem-cilastatin', group: 'C', dstKey: null, route: '靜脈注射', qt: false, halfOk: false, injectable: true }),
  MPM: fz({ code: 'MPM', name: 'meropenem', group: 'C', dstKey: null, route: '靜脈注射', qt: false, halfOk: false, injectable: true }),
  AMK: fz({ code: 'AMK', name: 'amikacin', group: 'C', dstKey: 'amk', route: '肌肉/靜脈注射', qt: false, halfOk: false, injectable: true, aminoglycoside: true }),
  SM: fz({ code: 'SM', name: 'streptomycin', group: 'C', dstKey: 'sm', route: '肌肉/靜脈注射', qt: false, halfOk: false, injectable: true, aminoglycoside: true }),
  PTO: fz({ code: 'PTO', name: 'prothionamide', group: 'C', dstKey: 'pto', route: '口服', qt: false, halfOk: true }),
  PAS: fz({ code: 'PAS', name: 'p-aminosalicylic acid', group: 'C', dstKey: 'pas', route: '口服', qt: false, halfOk: false }),
  INH: fz({ code: 'INH', name: '高劑量 isoniazid', group: 'other', dstKey: null, route: '口服', qt: false, halfOk: true }),
  Pa: fz({ code: 'Pa', name: 'pretomanid', group: 'other', dstKey: 'pa', route: '口服', qt: true, halfOk: false }),
  KM: fz({ code: 'KM', name: 'kanamycin', group: 'other', dstKey: 'amk', route: '肌肉/靜脈注射', qt: false, halfOk: false, injectable: true, aminoglycoside: true }),
  AMX_CLV: fz({ code: 'AMX_CLV', name: 'amoxicillin-clavulanate', group: 'adjunct', dstKey: null, route: '口服', qt: false, halfOk: false }),
});
/** 輸入代碼之別名（第六章用 TBN、AM 等縮寫；見 tw-spec A3） */
/** 輸入代碼之別名（比對時不分大小寫；鍵為大寫）。ETO：國內無 ethionamide，依指引以 PTO 取代（輸入時另行提示） */
export const DR_DRUG_ALIASES = table({ PA: 'Pa', TBN: 'PTO', ETO: 'PTO', AM: 'AMK', HH: 'INH', TZD: 'TRD', IMP: 'IPM', AMXCLV: 'AMX_CLV' });
/** 標準藥物代碼（高劑量 INH 以劑量判定） */
export const DR_DRUG_CODES = fz(['BDQ', 'Pa', 'LZD', 'MFX', 'LFX', 'CFZ', 'CS', 'TRD', 'DLM', 'EMB', 'PZA', 'INH', 'PTO', 'AMK', 'SM', 'KM', 'IPM', 'MPM', 'AMX_CLV', 'PAS']);
export const DR_DST_KEYS = fz(['rmp', 'inh', 'fq', 'bdq', 'lzd', 'cfz', 'dlm', 'pa', 'pza', 'emb', 'amk', 'sm', 'pto', 'cs', 'pas']);
export const DR_GROUPS = fz({
  A: fz([fz(['LFX', 'MFX']), fz(['BDQ']), fz(['LZD'])]),
  B: fz([fz(['CFZ']), fz(['CS', 'TRD'])]),
  C: fz([fz(['EMB']), fz(['DLM']), fz(['PZA']), fz(['IPM', 'MPM']), fz(['AMK', 'SM']), fz(['PTO']), fz(['PAS'])]), // 表 12-1 列序（HB25 Table 2.6.1 註 a：依一般優先順序遞減排列）
});

/* ------------------------------------------------------------------ */
/* 台灣指引 表 12-1 個人化長程 MDR-TB 處方藥物 [19:646-748]                   */
/* 列序同原表。fixedMg＝表列固定劑量；rangeMg＝表列 mg 範圍；mgPerKg＝表列 mg/kg  */
/* ------------------------------------------------------------------ */
export const TW_TABLE_12_1 = fz([
  fz({ group: 'A', drug: 'LFX', text: 'LFX: 750-1000mg/day, max: 1500mg/day', rangeMg: fz([750, 1000]), maxMg: 1500, frequency: 'daily' }),
  fz({ group: 'A', drug: 'MFX', text: 'MFX: 400mg/day, high dose (600-800mg/day)', fixedMg: 400, highRangeMg: fz([600, 800]), maxMg: 800, frequency: 'daily' }),
  fz({ group: 'A', drug: 'BDQ', text: '400mg/day x 2 weeks, then 200mg tiw', loadMg: 400, loadWeeks: 2, maintMg: 200, maintFrequency: 'tiw', maxMg: 400 }),
  fz({ group: 'A', drug: 'LZD', text: '600mg/day, max: 1200mg/day', fixedMg: 600, maxMg: 1200, frequency: 'daily' }),
  fz({ group: 'B', drug: 'CFZ', text: '100mg/day', fixedMg: 100, maxMg: 100, frequency: 'daily' }),
  fz({ group: 'B', drug: 'CS', text: '10-15 mg/kg/day, max: 1000 mg/day', mgPerKg: fz([10, 15]), maxMg: 1000, frequency: 'daily' }), // 同列：Cycloserine (CS) or Terizidone (TRD)
  fz({ group: 'C', drug: 'EMB', text: '15-25 mg/day, max: 1200 mg/day', mgPerKg: fz([15, 25]), maxMg: 1200, frequency: 'daily', note: '原表寫「mg/day」（漏 /kg；tw-spec A5）' }),
  fz({ group: 'C', drug: 'DLM', text: '200mg daily', dailyMg: 200, maxMg: 200 }),
  fz({ group: 'C', drug: 'PZA', text: '20-30 mg/Kg/day, max: 2000 mg /day', mgPerKg: fz([20, 30]), maxMg: 2000, frequency: 'daily' }),
  fz({ group: 'C', drug: 'IPM', text: 'IPM-CLN: 1000 mg q12h', fixedMg: 1000, maxMg: 1000, frequency: 'q12h' }),
  fz({ group: 'C', drug: 'MPM', text: 'MPM: 1000 mg q8h or 2000mg q12h, 每個 dose 前給 125mg clavulanate', fixedMg: 1000, altMg: 2000, altFrequency: 'q12h', maxMg: 2000, frequency: 'q8h' }),
  fz({ group: 'C', drug: 'AMK', text: '15mg/Kg/day, max: 1g/day', mgPerKgFixed: 15, maxMg: 1000, frequency: 'daily' }), // 同列：Amikacin (AM) or Streptomycin (SM)
  fz({ group: 'C', drug: 'PTO', text: '15-20 mg/kg/day, max: 1 g/day', mgPerKg: fz([15, 20]), maxMg: 1000, frequency: 'daily' }), // 同列：Ethionamide (ETO) or Prothionamide (PTO)
  fz({ group: 'C', drug: 'PAS', text: '8-12 g/day in 2-3 doses, max: 12g/day', rangeMg: fz([8000, 12000]), maxMg: 12000, frequency: 'bid' }),
]);
export const TW_TABLE_12_1_CITE = TW12('表 12-1');
/** 表 12-1 註 a（腎功能不全時需調整的藥物及建議劑量）[19:732-738]，列序同原註 */
export const TW_TABLE_12_1_RENAL = fz([
  fz({ drugs: fz(['LFX']), text: 'LFX: 750 - 1000mg tiw', frequency: 'tiw' }),
  fz({ drugs: fz(['CS', 'TRD']), text: 'CS / TRD: 250 mg /day or 500mg tiw', dailyMg: 250, altMg: 500, altFrequency: 'tiw' }),
  fz({ drugs: fz(['EMB']), text: 'EMB: 15 - 25mg tiw', frequency: 'tiw' }),
  fz({ drugs: fz(['PZA']), text: 'PZA: 25mg/kg tiw', mgPerKgFixed: 25, frequency: 'tiw' }),
  fz({ drugs: fz(['IPM', 'MPM']), text: 'IPM-CLN / MPM: 500 - 750mg q12h', rangeMg: fz([500, 750]), frequency: 'q12h' }),
  fz({ drugs: fz(['AMK', 'SM']), text: 'AM / SM:避免使用', avoid: true }),
]);
export const TW_TABLE_12_1_RENAL_CITE = TW12('表 12-1 註 a', '腎功能不全時需調整的藥物及建議劑量');
/** 第六章各藥專論中與 DR-TB 劑量有關之成人「通常劑量」（用於判定 WHO 體重分級值是否落在台灣指引範圍內） */
export const TW_CH6_ADULT = table({
  LFX: fz({ rangeMg: fz([500, 1000]), text: 'LFX 為 500~1000 mg/day，通常給予 750 mg/day', cite: TW6('6.2.1 3-1', 'LFX 為 500~1000 mg/day，通常給予 750 mg/day；MFX 為 400 mg/day') }),
  CS: fz({ rangeMg: fz([500, 750]), text: '通常每日口服 500-750 mg，分 2 次使用，若病人耐受性良好，可一次使用', cite: TW6('6.2.5 2-1', '成人劑量 10~15 mg/kg/day，最多 1000 mg/day；通常每日口服 500-750') }),
  PTO: fz({ rangeMg: fz([500, 750]), text: '成人口服每日 500~750 mg (15-20 mg/kg/day)，最多 1 gm/day', cite: TW6('6.2.3 2-1', '成人口服每日 500~750 mg (15-20 mg/kg/day)，最多 1 gm/day，一次服用') }),
  EMB: fz({ mgPerKg: fz([15, 20]), maxMg: 1600, text: '15（15-20）mg/kg；每日最大劑量 1600 mg', cite: TW6('6.1.4 3-1、表 6-1') }),
  PZA: fz({ mgPerKg: fz([15, 30]), maxMg: 2000, text: '25（15-30）mg/kg，每日最大劑量 2000 mg', cite: TW6('6.1.3 3-1、表 6-1') }),
  AG: fz({ lowMgPerKg: 10, lowRangeMg: fz([500, 750]), ageOver: 60, weightUnder: 50, text: '大於 60 歲以上之老人、或體重小於 50 kg 者，可考慮給予每日劑量 500-750 mg 或依體重 10 mg/kg', cite: TW6('6.2.2 2-2', '大於 60 歲以上之老人、或體重小於 50 kg 者，可考慮給予每日劑量 500-750') }),
  AG_RENAL: fz({ text: '腎功能不全者，需調整給藥頻率為一週 2-3 次，每次劑量則可維持 15（12-15）mg/kg 不變；血液透析病人，於透析後使用', mgPerKg: fz([12, 15]), frequency: 'biw_tiw', cite: TW6('6.2.2 2-5', '腎功能不全者，需調整給藥頻率為一週 2-3 次') }),
  // streptomycin 之腎功能不全給法另載於 6.1.5 2-5，範圍 12–18 mg/kg，與 KM／AMK（6.2.2 2-5，12–15 mg/kg）不同
  AG_RENAL_SM: fz({ text: '腎功能不全者，需調整給藥頻率為一週 2-3 次，每次劑量則可維持 15（12-18）mg/kg 不變；血液透析病人，於透析後使用', mgPerKg: fz([12, 18]), frequency: 'biw_tiw', cite: TW6('6.1.5 2-5', '腎功能不全者，需調整給藥頻率為一週 2-3 次，每次劑量則可維持 15（12-18）') }),
});

/* ------------------------------------------------------------------ */
/* 台灣指引 表 12-2 BPaL/BPaLM 處方劑量 [19:752-788]                          */
/* ------------------------------------------------------------------ */
export const TW_TABLE_12_2 = fz([
  fz({ drug: 'BDQ', text: '400 mg once daily x 2 weeks, then 200mg three times per week or 200 mg daily x 8 weeks, then 100mg daily', loadMg: 400, loadWeeks: 2, maintMg: 200, maintFrequency: 'tiw', altLoadMg: 200, altLoadWeeks: 8, altMaintMg: 100, altMaintFrequency: 'daily' }),
  fz({ drug: 'Pa', text: '200mg once daily', fixedMg: 200, frequency: 'daily' }),
  fz({ drug: 'LZD', text: '600mg once daily', fixedMg: 600, frequency: 'daily' }),
  fz({ drug: 'MFX', text: '400mg once daily', fixedMg: 400, frequency: 'daily', note: '只用於 BPaLM 處方' }),
]);
export const TW_TABLE_12_2_CITE = TW12('表 12-2');

/* ------------------------------------------------------------------ */
/* 台灣指引 STREAM stage 2 體重分級表 [19:270-486]                            */
/* 欄界依原表：「< 33Kg」「33 - 50 Kg」「> 50 Kg」→ 恰 50 kg 屬中欄（tw-spec A27）  */
/* bands：[下限含, 上限, 上限是否含]                                         */
/* ------------------------------------------------------------------ */
export const TW_STREAM_BANDS_3 = fz([fz({ label: '< 33Kg', lo: 0, hi: 33, hiIncl: false }), fz({ label: '33 - 50 Kg', lo: 33, hi: 50, hiIncl: true }), fz({ label: '> 50 Kg', lo: 50, hi: Infinity, hiIncl: false, loExcl: true })]);
/** Control regimen [19:270-338]：列序同原表 */
export const TW_STREAM_CONTROL = fz([
  fz({ drug: 'MFX', mg: fz([400, 600, 800]) }),
  fz({ drug: 'LFX', mg: fz([750, 750, 1000]) }),
  fz({ drug: 'CFZ', mg: fz([50, 100, 100]) }),
  fz({ drug: 'PZA', mg: fz([1000, 1500, 2000]) }),
  fz({ drug: 'EMB', mg: fz([800, 800, 1200]) }),
  fz({ drug: 'INH', mg: fz([300, 400, 600]), intensiveOnly: true }),
  fz({ drug: 'PTO', mg: fz([250, 500, 750]), intensiveOnly: true }),
  fz({ drug: 'KM', mgPerKg: 15, maxMg: 1000, text: '15mg/Kg/day (maximum 1g)', intensiveOnly: true }),
]);
/** Oral regimen [19:346-409] */
export const TW_STREAM_ORAL = fz([
  fz({ drug: 'BDQ', text: '400 mg once daily for first 14 days, then 200 mg thrice weekly', loadMg: 400, loadWeeks: 2, maintMg: 200, maintFrequency: 'tiw' }),
  fz({ drug: 'LFX', mg: fz([750, 750, 1000]) }),
  fz({ drug: 'CFZ', mg: fz([50, 100, 100]) }),
  fz({ drug: 'PZA', mg: fz([1000, 1500, 2000]) }),
  fz({ drug: 'EMB', mg: fz([800, 800, 1200]) }),
  fz({ drug: 'INH', mg: fz([300, 400, 600]), intensiveOnly: true }),
  fz({ drug: 'PTO', mg: fz([250, 500, 750]), intensiveOnly: true }),
]);
/** 6m regimen [19:417-486]；欄：< 33Kg｜33-40Kg｜40-50Kg｜50-60Kg｜>60Kg（40、50 kg 重複出現於兩欄，tw-spec A27） */
export const TW_STREAM_6M_BANDS = fz(['< 33Kg', '33-40Kg', '40-50Kg', '50-60Kg', '>60Kg']);
export const TW_STREAM_6M = fz([
  fz({ drug: 'BDQ', text: '400 mg once daily for first 14 days, then 200 mg thrice weekly', loadMg: 400, loadWeeks: 2, maintMg: 200, maintFrequency: 'tiw' }),
  fz({ drug: 'LFX', mg: fz([750, 750, 750, 1000, 1000]) }),
  fz({ drug: 'CFZ', mg: fz([50, 100, 100, 100, 100]) }),
  fz({ drug: 'PZA', mg: fz([1000, 1500, 1500, 2000, 2000]) }),
  fz({ drug: 'INH', mg: fz([400, 500, 600, 800, 900]), intensiveOnly: true }),
  fz({ drug: null, text: '(加強期) Daily for first 14 days, then thrice weekly', unattributed: true }), // 原表跨頁之列，左格僅「(加強期)」：無法判定屬 Isoniazid 或 Kanamycin（tw-spec A19）
  fz({ drug: 'KM', mgPerKg: 15, maxMg: 1000, text: '15mg/Kg/day (maximum 1g)', intensiveOnly: true }),
]);
export const TW_STREAM_CITE = TW12('12.3.2 5. 其他短程處方（STREAM stage 2 劑量表）', '處方劑量如下表(根據體重調整)');

/* ------------------------------------------------------------------ */
/* 台灣指引 表 13-2 兒童抗結核藥物建議劑量 [20:203-303]，列序同原表             */
/* mgPerKg 為每日量（原表 /day）；perDose:true 者為每次量（原表 /dose）          */
/* ------------------------------------------------------------------ */
export const TW_TABLE_13_2 = fz([
  fz({ drug: 'LFX', text: '未滿 5 歲：20 mg/kg/ day BID；5 歲(含)：15mg/kg/day QD', byAge: fz([fz({ ageLt: 5, mgPerKg: fz([20, 20]), frequency: 'bid' }), fz({ ageLt: Infinity, mgPerKg: fz([15, 15]), frequency: 'daily' })]), maxMg: 750 }),
  fz({ drug: 'MFX', text: '10-15 mg/kg/day QD', mgPerKg: fz([10, 15]), frequency: 'daily', maxMg: 400 }),
  fz({ drug: 'BDQ', text: '適用於六歲以上兒童；6 mg/kg/day x 14 天之後 3-4 mg/kg 一星期三次', loadMgPerKg: 6, maintMgPerKg: fz([3, 4]), maxText: '前兩週 400 mg，後改為 200 mg TIW', maxMg: 400, maintMaxMg: 200 }),
  fz({ drug: 'LZD', text: '<16 kg：15 mg/kg/day QD；≧16 kg：10-12 mg/kg/day QD', byWeight: fz([fz({ weightLt: 16, mgPerKg: fz([15, 15]) }), fz({ weightLt: Infinity, mgPerKg: fz([10, 12]) })]), frequency: 'daily', maxMg: 600 }),
  fz({ drug: 'CFZ', text: '2-5 mg/kg/day QD', mgPerKg: fz([2, 5]), frequency: 'daily', maxMg: 100 }),
  fz({ drug: 'CS', text: '15-20 mg/kg/day BID', mgPerKg: fz([15, 20]), frequency: 'bid', maxMg: 1000 }),
  fz({ drug: 'TRD', text: '10-20 mg/kg/day QD', mgPerKg: fz([10, 20]), frequency: 'daily', maxMg: 1000 }),
  fz({ drug: 'EMB', text: '15-25 mg/kg/day QD，如果需使用超過 2 個月建議劑量 15 mg/kg/day', mgPerKg: fz([15, 25]), frequency: 'daily', maxMg: 1600 }),
  fz({ drug: 'DLM', text: '適用於三歲以上兒童；3-4 mg/kg/day BID', mgPerKg: fz([3, 4]), frequency: 'bid', maxMg: 200 }),
  fz({ drug: 'PZA', text: '30-40 mg/kg/day QD', mgPerKg: fz([30, 40]), frequency: 'daily', maxMg: 2000 }),
  fz({ drug: 'IPM', text: 'Dosage based on imipenem component；15-25 mg/kg/dose q6h IV', mgPerKg: fz([15, 25]), perDose: true, frequency: 'q6h', maxMg: 4000 }),
  fz({ drug: 'MPM', text: '20-40 mg/kg/dose q8h IV', mgPerKg: fz([20, 40]), perDose: true, frequency: 'q8h', maxMg: 6000 }),
  fz({ drug: 'AMK', text: '15-20 mg/kg/day QD IM', mgPerKg: fz([15, 20]), frequency: 'daily', maxMg: 1000 }),
  fz({ drug: 'SM', text: '20-40 mg/kg/day QD IM', mgPerKg: fz([20, 40]), frequency: 'daily', maxMg: 1000 }),
  fz({ drug: 'ETO', text: '15-20 mg/kg/day QD', mgPerKg: fz([15, 20]), frequency: 'daily', maxMg: 500 }),
  fz({ drug: 'PTO', text: '15-20 mg/kg/day div BID', mgPerKg: fz([15, 20]), frequency: 'bid', maxMg: 1000 }),
  fz({ drug: 'PAS', text: '200-300 mg/kg/day div BID', mgPerKg: fz([200, 300]), frequency: 'bid', maxMg: 12000 }),
  fz({ drug: 'INH', text: '15-20mg/kg QD', mgPerKg: fz([15, 20]), frequency: 'daily', maxMg: 600 }),
]);
export const TW_TABLE_13_2_CITE = TW13('表 13-2');
export const TW_TABLE_13_2_NOTES = fz({
  DLM: 'DLM 50mg 顆粒劑型剝半後應於 12 小時內服用。',
  CARBAPENEM: 'amoxicillin-clavulanate 劑量 amoxicillin 40mg/kg bid (最高 4000mg)，需在注射 MPM 或 IMP–CLN 三十分鐘前給予。',
  INH: '高劑量的 INH，在病患是 inhA 突變且無其他藥物可選擇的情況下可以考慮使用，應同時給予 pyridoxine (五歲以下給予 12.5 mg，五歲以上給予 25 mg QD)。',
});
/** 表 13-1 兒童建議藥物選擇（13.3.4）[20:106-117]，列序同原文 1–6 */
export const TW_TABLE_13_1 = fz([
  fz({ ageLt: 3, fq: 'R', core: fz(['LZD', 'CFZ', 'CS']), addOn: fz(['DLM', 'PZA', 'PAS', 'ETO']), text: '3 歲以下，對 fluoroquinolone 藥物抗藥：治療選擇 LZD、CFZ、CS，第 4 種藥物可選擇 DLM、PZA、PAS 或 ETO。' }),
  fz({ ageLt: 3, fq: 'S', core: fz(['LFX/MFX', 'LZD', 'CFZ', 'CS']), addOn: fz(['DLM', 'PZA', 'PAS', 'ETO']), text: '3 歲以下，對 fluoroquinolone 藥物敏感：治療選擇 LFX/MFX、LZD、CFZ、CS，第 5 種藥物可選擇 DLM、PZA、PAS 或 ETO。' }),
  fz({ ageLt: 6, fq: 'R', core: fz(['LZD', 'CFZ', 'CS', 'DLM']), addOn: fz(['EMB', 'PZA', 'PAS', 'ETO']), text: '3 歲至 6 歲，對 fluoroquinolone 藥物抗藥：治療選擇 LZD、CFZ、CS、DLM，如須第五種藥物可選擇 EMB、PZA、PAS 或 ETO。' }),
  fz({ ageLt: 6, fq: 'S', core: fz(['LFX/MFX', 'LZD', 'CFZ', 'CS']), addOn: fz(['EMB', 'DLM', 'PZA', 'PAS']), text: '3 歲至 6 歲，對 fluoroquinolone 藥物敏感：治療藥物選擇 LFX/MFX、LZD、CFZ、CS，如須第五種藥物可選擇 EMB、DLM、PZA、或 PAS。' }),
  fz({ ageLt: Infinity, fq: 'R', core: fz(['BDQ', 'LZD', 'CFZ', 'CS']), addOn: fz(['EMB', 'DLM', 'PZA', 'PAS']), text: '6 歲及以上，對 fluoroquinolone 藥物抗藥：治療藥物選擇 BDQ、LZD、CFZ、CS，如須第 5 種藥物可選擇 EMB、DLM、PZA、PAS。' }),
  fz({ ageLt: Infinity, fq: 'S', core: fz(['BDQ', 'LFX/MFX', 'LZD', 'CFZ']), addOn: fz(['CS', 'EMB', 'DLM', 'PZA']), text: '6 歲及以上，對 fluoroquinolone 藥物敏感：治療藥物選擇 BDQ、LFX/MFX、LZD、CFZ，如須第五種藥物可選擇 CS、EMB、DLM 或 PZA。' }),
]);

/* ------------------------------------------------------------------ */
/* WHO HB25 Annex 4 Table A4.2（p. 372–376）體重分級表                        */
/* 欄：3–<5｜5–<7｜7–<10｜10–<16｜16–<24｜24–<30｜30–<36｜36–<46｜46–<56｜56–<70｜≥70 kg */
/* 儲存格：數字＝每次顆數；ml(x)＝將該劑型 1 顆溶於 10 mL 水後取 x mL（或懸浮液/注射液 x mL）；_＝「–」 */
/* 物件：{t:顆數, f:頻率}（f：MF＝週一、五；MWF＝週一、三、五；bd＝每日 2 次；tid＝每日 3 次；od＝每日 1 次） */
/* 三處原規格標為低信心之欄界（Pa 起始欄、carbapenem 成人劑量起始欄、LZD 替代列 24–<30 kg）已對 PDF 頁面影像重讀，與下列一致 */
/* ------------------------------------------------------------------ */
export const WHO_A42_BANDS = fz([fz([3, 5]), fz([5, 7]), fz([7, 10]), fz([10, 16]), fz([16, 24]), fz([24, 30]), fz([30, 36]), fz([36, 46]), fz([46, 56]), fz([56, 70]), fz([70, Infinity])]);
export const WHO_A42_BAND_LABELS = fz(['3–<5 kg', '5–<7 kg', '7–<10 kg', '10–<16 kg', '16–<24 kg', '24–<30 kg', '30–<36 kg', '36–<46 kg', '46–<56 kg', '56–<70 kg', '≥70 kg']);
const _ = null;
const ml = (x) => fz({ ml: x });
const t = (n, f) => fz({ t: n, f });
const or = (...a) => fz({ or: fz(a) });
// BDQ：age 以月齡計 [下限含, 上限不含]；load＝前 2 週每日 1 次；maint＝之後每週 3 次（M/W/F）共 22 週
const bq = (...rows) => fz({ byAge: fz(rows.map(([lo, hi, load, maint]) => fz({ ageMonths: fz([lo, hi]), load, maint }))) });
const dl = (...rows) => fz({ byAge: fz(rows.map(([lo, hi, n, f]) => fz({ ageMonths: fz([lo, hi]), t: n, f }))) });
const BQ20_LT7 = bq([0, 3, 1.5, 0.5], [3, Infinity, 3, 1]);
const BQ100_LT7 = bq([0, 3, ml(3), ml(1)], [3, Infinity, ml(6), ml(2)]);
const BQ_ADULT20 = fz({ load: 20, maint: 10 }), BQ_ADULT100 = fz({ load: 4, maint: 2 });
const LZ_ALT = fz({ firstWeeks: 16, t: 1, then: fz([fz({ t: 0.5, f: 'od' }), fz({ t: 1, f: 'MWF' })]) });
const DL50_SPLIT = fz({ am: 1, pm: 0.5 }), DL25_SPLIT = fz({ am: 2, pm: 1 });
export const WHO_A42 = fz([
  /* ---- Group A ---- */
  fz({ id: 'LFX100', drug: 'LFX', formulation: '100 mg dt (10 mg/mL)', unitMg: 100, mgPerMl: 10, cells: fz([ml(5), 1, 1.5, 2, 3, _, _, _, _, _, _]) }),
  fz({ id: 'LFX250', drug: 'LFX', formulation: '250 mg tab (25 mg/mL)', unitMg: 250, mgPerMl: 25, cells: fz([ml(2), ml(5), ml(5), 1, 1.5, 2, 3, 3, 4, 4, 4]) }),
  fz({ id: 'LFX500', drug: 'LFX', formulation: '500 mg tab', unitMg: 500, cells: fz([_, _, _, _, _, 1, 1.5, 1.5, 2, 2, 2]) }),
  fz({ id: 'LFX750', drug: 'LFX', formulation: '750 mg tab', unitMg: 750, cells: fz([_, _, _, _, _, _, 1, 1, 1.5, 1.5, 1.5]) }),
  fz({ id: 'MFX100', drug: 'MFX', formulation: '100 mg dt (10 mg/mL)', unitMg: 100, mgPerMl: 10, cells: fz([ml(4), ml(8), 1.5, 2, 3, 4, 4, 4, _, _, _]) }),
  fz({ id: 'MFX400', drug: 'MFX', formulation: '400 mg tab (40 mg/mL) Standard dose', unitMg: 400, mgPerMl: 40, cells: fz([ml(1), ml(2), ml(3), ml(5), ml(7.5), 1, 1, 1, 1, 1, 1]) }),
  fz({ id: 'MFX400H', drug: 'MFX', formulation: '400 mg tab high dose', unitMg: 400, cells: fz([_, _, _, _, _, _, or(1, 1.5), 1.5, or(1.5, 2), 2, 2]) }),
  fz({ id: 'BDQ20', drug: 'BDQ', formulation: '20 mg dt', unitMg: 20, cells: fz([BQ20_LT7, BQ20_LT7, bq([0, 3, 1.5, 0.5], [3, 6, 3, 1], [6, Infinity, 4, 2]), bq([3, 6, 3, 1], [6, Infinity, 6, 3]), fz({ load: 10, maint: 5 }), fz({ load: 10, maint: 5 }), BQ_ADULT20, BQ_ADULT20, _, _, _]) }),
  fz({ id: 'BDQ100', drug: 'BDQ', formulation: '100 mg tab (10 mg/mL)', unitMg: 100, mgPerMl: 10, cells: fz([BQ100_LT7, BQ100_LT7, bq([0, 3, ml(3), ml(1)], [3, 6, ml(6), ml(2)], [6, Infinity, ml(8), ml(4)]), bq([3, 6, ml(6), ml(2)], [6, Infinity, ml(12), ml(6)]), fz({ load: 2, maint: 1 }), fz({ load: 2, maint: 1 }), BQ_ADULT100, BQ_ADULT100, BQ_ADULT100, BQ_ADULT100, BQ_ADULT100]) }),
  fz({ id: 'BDQ100ALT', drug: 'BDQ', formulation: '100 mg tab (alternative dosing strategy)', unitMg: 100, comment: 'Dosing scheme for adults and adolescents >14 years.', cells: fz([_, _, _, _, _, _, fz({ firstWeeks: 8, t: 2, thenT: 1 }), fz({ firstWeeks: 8, t: 2, thenT: 1 }), fz({ firstWeeks: 8, t: 2, thenT: 1 }), fz({ firstWeeks: 8, t: 2, thenT: 1 }), fz({ firstWeeks: 8, t: 2, thenT: 1 })]) }),
  fz({ id: 'LZDSUSP', drug: 'LZD', formulation: '20 mg/mL susp', mgPerMl: 20, cells: fz([ml(2), ml(4), ml(6), ml(8), ml(11), ml(14), ml(15), ml(20), _, _, _]) }),
  fz({ id: 'LZD150', drug: 'LZD', formulation: '150 mg dt (15 mg/mL)', unitMg: 150, mgPerMl: 15, cells: fz([ml(2.5), ml(5), 1, 1, 2, 2, 2, 3, _, _, _]) }),
  fz({ id: 'LZD600', drug: 'LZD', formulation: '600 mg tab (60 mg/mL)', unitMg: 600, mgPerMl: 60, cells: fz([_, ml(1.25), ml(2.5), ml(2.5), ml(5), ml(5), ml(5), ml(7.5), 1, 1, 1]) }),
  fz({ id: 'LZD600ALT', drug: 'LZD', formulation: '600 mg tab (alternative dosing strategy for modified 9 months regimens)', unitMg: 600, comment: 'This applies to modified 9-month regimens (BLMZ, BLLCZ, BLLfxCZ).', cells: fz([_, _, _, _, _, 0.5, LZ_ALT, LZ_ALT, LZ_ALT, LZ_ALT, LZ_ALT]) }),
  /* ---- Group B ---- */
  fz({ id: 'CFZ50', drug: 'CFZ', formulation: '50 mg cap or tab', unitMg: 50, comment: 'For children <24 kg, the use of the 50 mg tab is preferred.', cells: fz([t(1, 'MF'), t(1, 'MWF'), t(1, 'MWF'), 1, 1, 2, 2, 2, 2, 2, 2]) }),
  fz({ id: 'CFZ100', drug: 'CFZ', formulation: '100 mg cap or tab', unitMg: 100, cells: fz([_, t(1, 'MF'), t(1, 'MF'), t(1, 'MWF'), t(1, 'MWF'), 1, 1, 1, 1, 1, 1]) }),
  fz({ id: 'CS125', drug: 'CS', formulation: '125 mg mini cap (Cs) (12.5 mg/mL)', unitMg: 125, mgPerMl: 12.5, cells: fz([ml(2), ml(4), 1, 2, 3, 4, 4, 4, _, _, _]) }),
  fz({ id: 'CS250', drug: 'CS', formulation: '250 mg cap (25 mg/mL)', unitMg: 250, mgPerMl: 25, cells: fz([ml(1), ml(2), ml(5), 1, 2, 2, 2, 2, 3, 3, 3]) }),
  /* ---- Group C ---- */
  fz({ id: 'EMB100', drug: 'EMB', formulation: '100 mg dt (10 mg/mL)', unitMg: 100, mgPerMl: 10, cells: fz([ml(5), 1, 2, 3, 4, _, _, _, _, _, _]) }),
  fz({ id: 'EMB400', drug: 'EMB', formulation: '400 mg tab (40 mg/mL)', unitMg: 400, mgPerMl: 40, cells: fz([ml(1.5), ml(3), ml(4), ml(6), 1, 1.5, 2, 2, 3, 3, 4]) }),
  fz({ id: 'DLM25', drug: 'DLM', formulation: '25 mg dt', unitMg: 25, cells: fz([t(1, 'od'), dl([0, 3, 1, 'od'], [3, Infinity, 1, 'bd']), dl([0, 3, 1, 'od'], [3, Infinity, 1, 'bd']), t(1, 'bd'), DL25_SPLIT, DL25_SPLIT, t(2, 'bd'), t(2, 'bd'), _, _, _]) }),
  fz({ id: 'DLM50', drug: 'DLM', formulation: '50 mg tab (5 mg/mL)', unitMg: 50, mgPerMl: 5, cells: fz([t(0.5, 'od'), dl([0, 3, 0.5, 'od'], [3, Infinity, 0.5, 'bd']), dl([0, 3, 0.5, 'od'], [3, Infinity, 0.5, 'bd']), t(0.5, 'bd'), DL50_SPLIT, DL50_SPLIT, t(1, 'bd'), t(1, 'bd'), t(2, 'bd'), t(2, 'bd'), t(2, 'bd')]) }),
  fz({ id: 'PZA150', drug: 'PZA', formulation: '150 mg dt (15 mg/mL)', unitMg: 150, mgPerMl: 15, cells: fz([ml(5), 1, 2, 3, 5, _, _, _, _, _, _]) }),
  fz({ id: 'PZA400', drug: 'PZA', formulation: '400 mg tab (40 mg/mL)', unitMg: 400, mgPerMl: 40, cells: fz([ml(2.5), ml(5), ml(7.5), 1, 2, 2.5, 3, 4, 4, 4, 5]) }),
  fz({ id: 'PZA500', drug: 'PZA', formulation: '500 mg tab (50 mg/mL)', unitMg: 500, mgPerMl: 50, cells: fz([ml(2), ml(5), ml(5), 1, 1.5, 2, 2.5, 3, 3, 3, 4]) }),
  fz({ id: 'IPM', drug: 'IPM', formulation: '500 mg + 500 mg powder for injection, vial (10 mL)', unitMg: 500, minAgeYears: 15, comment: 'Not used in patients aged <15 years (use meropenem). Only to be used with clavulanic acid.', cells: fz([_, _, _, _, _, _, t(2, 'bd'), t(2, 'bd'), t(2, 'bd'), t(2, 'bd'), t(2, 'bd')]) }),
  fz({ id: 'MPM', drug: 'MPM', formulation: '1 g powder for injection, vial (20 mL)', unitMg: 1000, mgPerMl: 50, comment: 'Only to be used with clavulanic acid.', cells: fz([fz({ ml: 1, f: 'tid' }), fz({ ml: 2, f: 'tid' }), fz({ ml: 4, f: 'tid' }), fz({ ml: 6, f: 'tid' }), fz({ ml: 9, f: 'tid' }), fz({ ml: 11, f: 'tid' }), fz({ t: 1, f: 'tid', altT: 2, altF: 'bd' }), fz({ t: 1, f: 'tid', altT: 2, altF: 'bd' }), fz({ t: 1, f: 'tid', altT: 2, altF: 'bd' }), fz({ t: 1, f: 'tid', altT: 2, altF: 'bd' }), fz({ t: 1, f: 'tid', altT: 2, altF: 'bd' })]) }),
  fz({ id: 'AMK', drug: 'AMK', formulation: '500 mg/2 mL solution for injection, ampoule', mgPerMl: 250, comment: 'Recommended only in adults aged >18 years.', cells: fz([_, _, _, _, _, _, _, _, fz({ mlRange: fz([3, 4]) }), ml(4), ml(4)]) }),
  fz({ id: 'SM', drug: 'SM', formulation: '1 g powder for injection, vial', comment: 'Recommended only in adults aged >18 years.', cells: fz([_, _, _, _, _, _, _, _, 'Calculate according to the dilution used', 'Calculate according to the dilution used', 'Calculate according to the dilution used']) }),
  fz({ id: 'ETO125', drug: 'PTO', formulation: '125 mg dt (Eto) (12.5 mg/mL)', unitMg: 125, mgPerMl: 12.5, cells: fz([ml(3), ml(7), 1, 2, 3, 4, 4, 4, _, _, _]) }),
  fz({ id: 'ETO250', drug: 'PTO', formulation: '250 mg tab (25 mg/mL)', unitMg: 250, mgPerMl: 25, comment: 'Although once daily dose advised, two divided doses can be also given to improve tolerance.', cells: fz([_, ml(3), ml(5), 1, 2, 2, 2, 2, 3, 3, 4]) }),
  fz({ id: 'PAS', drug: 'PAS', formulation: 'PAS sodium salt (equivalent to 4 g PAS acid) sachet', unit: 'g bd', comment: 'Usually given in divided doses. Fully dose may be given once daily if tolerated.', cells: fz([0.3, 0.75, 1, 2, 3, 3.5, 4, 4, 4, 4, or(4, 6)]) }),
  /* ---- Other medicines ---- */
  fz({ id: 'INHSOLN', drug: 'INH', formulation: '50 mg/5 mL soln', mgPerMl: 10, cells: fz([ml(5), ml(9), ml(15), ml(20), _, _, _, _, _, _, _]) }),
  fz({ id: 'INH100', drug: 'INH', formulation: '100 mg dt or tab (10 mg/mL)', unitMg: 100, mgPerMl: 10, cells: fz([ml(5), 1, 1.5, 2, 3, 4, 4, 4.5, _, _, _]) }),
  fz({ id: 'INH300', drug: 'INH', formulation: '300 mg tab', unitMg: 300, cells: fz([_, _, _, _, 1, 1.5, 1.5, 1.5, 2, 2, 2]) }),
  fz({ id: 'CLVSOLN', drug: 'AMX_CLV', formulation: '62.5 mg clavulanic acid as amoxicillin/clavulanate (250/62.5 mg), powder for oral solution, 5 mL', cells: fz([fz({ ml: 1.5, f: 'tid' }), fz({ ml: 2, f: 'tid' }), fz({ ml: 3, f: 'tid' }), fz({ ml: 5, f: 'tid' }), fz({ ml: 8, f: 'tid' }), fz({ ml: 10, f: 'tid' }), fz({ ml: 10, f: 'bd or tid' }), fz({ ml: 10, f: 'bd or tid' }), _, _, _]) }),
  fz({ id: 'CLVTAB', drug: 'AMX_CLV', formulation: '125 mg clavulanic acid as amoxicillin/clavulanate (500/125 mg) tab', comment: 'Only available in combination with amoxicillin. To be given with each dose of imipenem/cilastatin (bd) or meropenem (tid).', cells: fz([_, _, _, _, _, t(1, 'tid'), t(1, 'bd or tid'), t(1, 'bd or tid'), t(1, 'bd or tid'), t(1, 'bd or tid'), t(1, 'bd or tid')]) }),
  fz({ id: 'PA200', drug: 'Pa', formulation: '200 mg tab', unitMg: 200, comment: 'Currently only used as part of the BPaLM/BPaL regimens.', cells: fz([_, _, _, _, _, _, 1, 1, 1, 1, 1]) }),
]);
export const WHO_A42_CITE = HB25('Annex 4, Table A4.2（p. 372–376）');
/** 各藥取用之列（依序取第一個非「–」者）：先取台灣有之規格，其次才取台灣沒有之劑型（僅用於得知 mg，並標示需調配） */
export const WHO_A42_ROW_ORDER = table({
  LFX: fz(['LFX100', 'LFX500']), MFX: fz(['MFX400']), LZD: fz(['LZD600', 'LZDSUSP']), CFZ: fz(['CFZ100', 'CFZ50']),
  CS: fz(['CS250']), TRD: fz(['CS250']), EMB: fz(['EMB400']), DLM: fz(['DLM50']), PZA: fz(['PZA500']), PTO: fz(['ETO250', 'ETO125']),
  INH: fz(['INH100', 'INH300']), PAS: fz(['PAS']), Pa: fz(['PA200']), IPM: fz(['IPM']), MPM: fz(['MPM']), AMK: fz(['AMK']),
});
/** 同一體重分級下，其他劑型列所得之不同 mg（WHO 表內並列之替代值；審核時亦視為 WHO 表列值） */
export const WHO_A42_ALT_ROWS = table({ LFX: fz(['LFX250', 'LFX750']), INH: fz(['INH300']), MFX: fz(['MFX100']), LZD: fz(['LZD150', 'LZDSUSP']), CFZ: fz(['CFZ50']) });
/** HB25 Annex 4 Table A4.2 註 e：16–<24 kg 兒童之 linezolid 替代取量（150 mg dt 1.5 顆＝225 mg；600 mg 錠溶於 10 mL 水取 4 mL＝240 mg） */
export const WHO_A42_FOOTNOTE_E = fz({ band: fz([16, 24]), dtMg: 225, tabMg: 240, text: 'When using the 600 mg tab and the 150 mg dt to dose children weighing 16 to <24 kg, the dose in mg/kg will exceed 10–12 mg/kg and clinicians may opt to administer 1.5 dt or 4 mL of the 600 mg tab dispersed in 10 mL water.', cite: HB25('Annex 4 Table A4.2 註 e', 'clinicians may opt to administer 1.5 dt or 4 mL of the 600 mg tab dispersed in') });
/** HB25 Annex 1 各藥成人劑量與每日上限（intl-spec §B） */
export const WHO_ANNEX1 = table({
  LFX: fz({ text: 'Adults: 750–1125 mg/day (oral or IV); usually at least 750 mg/day, and the standard upper daily dose is 1.5 g.', maxMg: 1500 }),
  MFX: fz({ text: 'High dose is 600–800 mg daily, depending on weight band.', maxMg: 800 }),
  BDQ: fz({ text: 'The maximum daily dose is 400 mg.', maxMg: 400 }),
  LZD: fz({ text: 'Adults: 600 mg, once daily, upper daily dose is 1.2 g.', maxMg: 1200, cite: HB25('Annex 1 linezolid（p. 276）', 'Adults: 600 mg, once daily, upper daily dose is 1.2 g.') }),
  CFZ: fz({ text: 'Adults: 100 mg daily (upper daily dose is 100 mg)', maxMg: 100 }),
  CS: fz({ text: 'Adults: 10–15 mg/kg/day (upper daily dose is 1 g)', maxMg: 1000 }),
  TRD: fz({ text: 'Adults: 10–15 mg/kg/day (upper daily dose is 1 g)', maxMg: 1000 }),
  EMB: fz({ text: '15–25 mg/kg/day', maxMg: 1600 }), // 上限取 Annex 4 最高分級值（400 mg × 4）
  DLM: fz({ text: '200 mg daily (upper daily dose is 200 mg)', maxMg: 200 }),
  PZA: fz({ text: '20–30 mg/kg/day. Upper daily dose 2000 mg.', maxMg: 2000 }),
  IPM: fz({ text: '1000 mg twice daily. Upper daily dose 2000 mg.', maxMg: 2000 }),
  MPM: fz({ text: '1 g (20 mL) IV thrice daily or 2 g twice daily. Each dose is preceded by 125 mg clavulanate. Upper daily dose is 6000 mg.', maxMg: 6000 }),
  AMK: fz({ text: '15–20 mg/kg/day in a single daily dose, 6–7 days per week (upper daily dose is 1 g)', maxMg: 1000 }),
  SM: fz({ text: '12–18 mg/kg/day in a single daily dose, upper daily dose is 1 g.', maxMg: 1000 }),
  PTO: fz({ text: '15–20 mg/kg/day; upper daily dose is 1 g.', maxMg: 1000 }),
  PAS: fz({ text: '8–12 g/day in 2–3 divided doses; upper daily dose is 12 g.', maxMg: 12000 }),
  INH: fz({ text: 'Adults: 10–15 mg/kg/day.（Annex 4 高劑量列最高為 600 mg）', maxMg: 600 }),
  Pa: fz({ text: '200 mg once daily', maxMg: 200 }),
});
/** HB25 §4.2.2（p. 91–92）BDLLfxC 成人劑量；§5.2.2（p. 118）修改版 9 個月處方 */
export const WHO_BDLLFXC_ADULT = fz({
  BDQ: fz({ text: '400 mg daily for 14 days, then 200 mg three times a week；替代：200 mg daily for 8 weeks, then 100 mg daily' }),
  DLM: fz({ text: 'administered orally twice daily, at a dose of 100 mg for adults for the first 8 weeks, followed by 200 mg once daily for the rest of the treatment', firstWeeks: 8, firstMg: 100, firstFrequency: 'bid', thenMg: 200, thenFrequency: 'daily' }),
  LZD: fz({ text: '600 mg once daily for adults; weight-based below 46 kg' }),
  LFX: fz({ text: '750–1000 mg once daily for adults, depending on weight' }),
  CFZ: fz({ text: '100 mg once daily for adults' }),
});
export const WHO_MOD9_LZD = fz({ text: '600 mg once daily for 16 weeks then reduced to 300 mg once daily or 600 mg three times a week until the end of treatment for an adult.', firstWeeks: 16, firstMg: 600, thenMg: 300, thenAltMg: 600, thenAltFrequency: 'tiw' });

/* ------------------------------------------------------------------ */
/* 腎功能：WHO HB25 Annex 1（intl-spec C1），逐藥原文                          */
/* adjust：是否需調整；avoid：原文建議避免／不建議                              */
/* ------------------------------------------------------------------ */
export const WHO_RENAL = table({
  BDQ: fz({ adjust: false, text: 'No dose adjustment is needed for mild-to-moderate renal insufficiency. It should be used with caution in patients requiring renal dialysis', zh: '輕至中度腎功能不全不需調整；透析病人需謹慎使用' }),
  LZD: fz({ adjust: false, text: 'No dose adjustment is required. However, accumulation of the two primary metabolites may occur; hence, it should be used with caution.', zh: '不需調整劑量；但兩種主要代謝物可能蓄積，需謹慎使用' }),
  LFX: fz({ adjust: true, text: '750–1000 mg/dose, thrice weekly for creatinine clearance <30 mL/min.', zh: 'CCr <30 mL/min：每次 750–1000 mg，每週 3 次（Annex 1 另一處寫 CCr <50 mL/min 即建議調整）' }),
  MFX: fz({ adjust: false, text: 'No dose adjustment is required.', zh: '不需調整劑量' }),
  CFZ: fz({ adjust: false, text: 'No adjustment required.', zh: '不需調整' }),
  CS: fz({ adjust: true, text: '250 mg once daily or 500 mg, thrice weekly; monitor drug concentrations, if possible, to keep peak concentrations <35 mcg/mL.', zh: '250 mg 每日 1 次或 500 mg 每週 3 次；可行時監測血中濃度（峰值 <35 mcg/mL）' }),
  TRD: fz({ adjust: true, text: '250 mg once daily or 500 mg, thrice weekly; monitor drug concentrations, if possible, to keep peak concentrations <35 mcg/mL.', zh: '250 mg 每日 1 次或 500 mg 每週 3 次；可行時監測血中濃度（峰值 <35 mcg/mL）' }),
  DLM: fz({ adjust: false, avoid: true, text: 'No dose adjustment needed for mild-to-moderate renal insufficiency; there are no data regarding use in patients with severe renal impairment... delamanid is not recommended for patients with severe renal impairment.', zh: '輕至中度腎功能不全不需調整；重度腎功能不全無資料，不建議使用' }),
  Pa: fz({ adjust: false, unknown: true, text: 'Safety, effectiveness and pharmacokinetics are unknown.', zh: '安全性、療效與藥物動力學資料不明' }),
  EMB: fz({ adjust: true, text: '15–25 mg/kg/dose, thrice weekly (not daily).', zh: '每次 15–25 mg/kg，每週 3 次（不可每日）' }),
  PZA: fz({ adjust: true, text: '25 mg/kg/dose, thrice weekly (not daily).', zh: '每次 25 mg/kg，每週 3 次（不可每日）' }),
  IPM: fz({ adjust: true, text: '750 mg every 12 hours for creatinine clearance of 20–40 mL/min or 500 mg every 12 hours for creatinine clearance <20 mL/min; dose after dialysis', zh: 'CCr 20–40 mL/min：750 mg 每 12 小時；CCr <20 mL/min：500 mg 每 12 小時；透析後給藥' }),
  MPM: fz({ adjust: true, text: '750 mg every 12 hours for creatinine clearance of 20–40 mL/min or 500 mg every 12 hours for creatinine clearance <20 mL/min; dose after dialysis', zh: 'CCr 20–40 mL/min：750 mg 每 12 小時；CCr <20 mL/min：500 mg 每 12 小時；透析後給藥' }),
  AMK: fz({ adjust: true, avoid: true, text: 'Consider replacing amikacin with another agent. Otherwise, a 12–15 mg/kg/dose after dialysis, twice or thrice weekly (not daily) may be considered.', zh: '考慮改用其他藥物；否則透析後每次 12–15 mg/kg，每週 2–3 次（不可每日）' }),
  SM: fz({ adjust: true, text: '12–15 mg/kg/dose, twice or thrice weekly (not daily). It should be used with caution.', zh: '每次 12–15 mg/kg，每週 2–3 次（不可每日）；需謹慎使用' }),
  PTO: fz({ adjust: false, text: 'No change.', zh: '不需調整' }),
  PAS: fz({ adjust: false, avoid: true, text: 'No dose modifications. …should be avoided in severe renal failure.', zh: '劑量不變，但重度腎衰竭應避免使用' }),
  INH: fz({ adjust: false, text: '300 mg once daily.／No dose adjustment is necessary in cases of renal failure, but pyridoxine supplementation should be used.', zh: 'Annex 1 兩處寫法不一：「300 mg 每日 1 次」與「腎衰竭不需調整，但應補充 pyridoxine」' }),
});
export const WHO_RENAL_CITE = HB25('Annex 1（各藥 Dose／Special circumstances，p. 251–306）');
/** 台灣指引第六章中未列於表 12-1 註 a 之腎功能敘述 */
export const TW_RENAL_OTHER = table({
  INH: fz({ adjust: false, text: '腎功能不全者，不需調整劑量', cite: TW6('6.1.1 3-5', '腎功能不全者，不需調整劑量') }),
  MFX: fz({ adjust: false, text: 'MFX 則不需因腎功能而調整給藥頻率及劑量', cite: TW6('6.2.1 3-4', '但 MFX 則不需因腎功能而調整給藥頻率及劑量') }),
  PTO: fz({ adjust: false, text: '腎臟病人無須調整劑量', cite: TW6('6.2.3 2-4', '腎臟病人無須調整劑量') }),
  PAS: fz({ adjust: false, avoid: true, text: '腎功能不全者，劑量不變，但不建議使用在嚴重腎功能不全者', cite: TW6('6.2.4 2-4', '腎功能不全者，劑量不變，但不建議使用在嚴重腎功能不全者') }),
  Pa: fz({ adjust: false, unknown: true, text: '在腎功能受損時的劑量是否需要調整亦無足夠資訊，故臨床使用上需謹慎', cite: TW12('12.4.1 3. Pretomanid', '在腎功能受損時的劑量是否需要調整亦無足夠資') }),
});

/* ------------------------------------------------------------------ */
/* 懷孕／哺乳：台灣指引有明文者列 tw；其餘引 HB25 Annex 1（intl-spec C5）列 who   */
/* avoid：'yes' 不建議／禁忌；'necessity' 僅必要時；'no' 可用；null 未載          */
/* ------------------------------------------------------------------ */
export const DR_PREGNANCY = table({
  Pa: fz({ tw: fz({ avoid: 'yes', text: 'Pa 在懷孕及哺乳婦女的相關安全性報告不足，故不建議使用 BPaLM/BPaL 處方', cite: TW12('12.3.5', 'Pa 在懷孕及哺乳婦女的相關安全性報告不足，故不建議使用 BPaLM/BPaL 處方') }), who: fz({ avoid: 'yes', text: 'There are no studies available on pretomanid use in pregnant women... Pretomanid passes into breast milk.' }), lactation: 'yes' }),
  PTO: fz({ tw: fz({ avoid: 'yes', text: '此藥會經過胎盤並有致畸胎性，不建議孕婦使用', cite: TW6('6.2.3 2-3', '此藥會經過胎盤並有致畸胎性，不建議孕婦使用') }), who: fz({ avoid: 'yes', text: 'usually contraindicated in pregnancy' }) }),
  AMK: fz({ tw: fz({ avoid: 'yes', text: '孕婦、聽神經障礙者、重症肌無力病人為禁忌症', cite: TW6('6.2.2 2-4', '孕婦、聽神經障礙者、重症肌無力病人為禁忌症') }), who: fz({ avoid: 'yes', text: 'considered teratogenic and should be avoided during pregnancy' }) }),
  KM: fz({ tw: fz({ avoid: 'yes', text: '孕婦、聽神經障礙者、重症肌無力病人為禁忌症', cite: TW6('6.2.2 2-4', '孕婦、聽神經障礙者、重症肌無力病人為禁忌症') }), who: null }),
  SM: fz({ tw: fz({ avoid: 'yes', text: '孕婦、聽神經障礙者、重症肌無力病人為禁忌症', cite: TW6('6.1.5 2-4', '孕婦、聽神經障礙者、重症肌無力病人為禁忌症') }), who: fz({ avoid: 'yes', text: 'considered teratogenic and should be avoided during pregnancy' }) }),
  PAS: fz({ tw: fz({ avoid: 'yes', text: '曾有致畸胎性之報告，不建議孕婦使用', cite: TW6('6.2.4 2-3', '曾有致畸胎性之報告，不建議孕婦使用') }), who: fz({ avoid: 'no', text: 'The safety profile is unknown; however, it is used during pregnancy.' }) }),
  CS: fz({ tw: fz({ avoid: 'necessity', text: '孕婦之安全性仍不確定，但目前沒有致畸記錄，僅在必要時使用；哺乳婦女可用，但嬰兒須同時補充 Vitamin B6', cite: TW6('6.2.5 2-3', '孕婦之安全性仍不確定，但目前沒有致畸記錄，僅在必要時使用') }), who: fz({ avoid: 'necessity', text: 'Not well studied... no teratogenicity has been documented.' }) }),
  TRD: fz({ tw: fz({ avoid: 'necessity', text: '孕婦之安全性仍不確定，但目前沒有致畸記錄，僅在必要時使用；哺乳婦女可用，但嬰兒須同時補充 Vitamin B6', cite: TW6('6.2.5 2-3', '孕婦之安全性仍不確定，但目前沒有致畸記錄，僅在必要時使用') }), who: null }),
  LFX: fz({ tw: fz({ avoid: null, lactationAvoid: true, text: '哺乳婦女因考慮幼兒可能會有關節病變，除非必要否則不建議使用（懷孕：指引未載）', cite: TW6('6.2.1 3-3', '哺乳婦女因考慮幼兒可能會有關節病變，除非必要否則不建議使用') }), who: fz({ avoid: 'no', text: 'there are multiple case reports of fluoroquinolones being used in humans safely during pregnancy and breastfeeding.' }) }),
  MFX: fz({ tw: fz({ avoid: null, lactationAvoid: true, text: '哺乳婦女因考慮幼兒可能會有關節病變，除非必要否則不建議使用（懷孕：指引未載）', cite: TW6('6.2.1 3-3', '哺乳婦女因考慮幼兒可能會有關節病變，除非必要否則不建議使用') }), who: fz({ avoid: 'no', text: 'there are multiple case reports of fluoroquinolones being used in humans safely during pregnancy and breastfeeding.' }) }),
  BDQ: fz({ tw: null, who: fz({ avoid: 'no', text: 'No fetal harm was found in animal studies. The drug accumulates significantly in breast milk, and breastfed infants receive doses of bedaquiline equivalent to maternal doses.' }) }),
  LZD: fz({ tw: null, who: fz({ avoid: 'necessity', text: 'Studies in animals have shown evidence of an increased occurrence of fetal damage. There are limited data in humans but no reports of increased malformation' }) }),
  CFZ: fz({ tw: null, who: fz({ avoid: 'necessity', text: 'recommended during pregnancy when benefits outweigh risk... Infants exposed to it in utero or during breastfeeding may appear more deeply pigmented.' }) }),
  DLM: fz({ tw: null, who: fz({ avoid: 'necessity', text: 'It can be considered for the treatment of DR-TB in pregnant women with restricted therapeutic options' }) }),
  EMB: fz({ tw: fz({ avoid: 'no', text: '孕婦可以使用', cite: TW6('6.1.4 3-3', '孕婦可以使用') }), who: fz({ avoid: 'no', text: 'considered safe in pregnancy' }) }),
  PZA: fz({ tw: fz({ avoid: 'no', text: '孕婦可以使用', cite: TW6('6.1.3 3-3', '孕婦可以使用') }), who: fz({ avoid: 'no', text: 'Has no known teratogenicity.' }) }),
  MPM: fz({ tw: null, who: fz({ avoid: 'no', text: 'considered safe but there is little information regarding lengthy use' }) }),
  IPM: fz({ tw: null, who: null }),
  INH: fz({ tw: fz({ avoid: 'no', text: '孕婦可以使用', cite: TW6('6.1.1 3-4', '孕婦可以使用') }), who: fz({ avoid: 'no', text: 'not contraindicated; pyridoxine for mother and infant' }) }),
});
export const WHO_PREGNANCY_CITE = HB25('Annex 1（各藥 pregnancy/breastfeeding）；§6.3.3 p. 137');

/* ------------------------------------------------------------------ */
/* 台灣藥品可得性（availability.md §1；指引表 6-5 [13:1629-1859]）               */
/* status：licensed 一般藥品｜public 疾管署公費藥｜project_import 專案進口（表 6-5 標 *）｜ */
/*         tmtc_self_purchase TMTC 團隊醫院自購｜not_in_taiwan｜uncertain          */
/* ------------------------------------------------------------------ */
const T65 = (quote) => TW6('表 6-5', quote);
export const DR_AVAILABILITY = table({
  LFX: fz({ status: 'public', tmtcOnly: false, strengths: fz([100, 500, 750]), note: '公費藥；一般醫院與 TMTC 團隊醫院皆可申請（表 6-5 一(一)）', confidence: '指引＋疾管署網頁', cite: T65('Levofloxacin 750/500/100mg') }),
  MFX: fz({ status: 'public', tmtcOnly: false, strengths: fz([400]), note: '公費藥；一般醫院與 TMTC 團隊醫院皆可申請（表 6-5 一(一)）', confidence: '指引＋疾管署網頁', cite: T65('moxifloxacin 400mg') }),
  BDQ: fz({ status: 'public', tmtcOnly: true, strengths: fz([100, 20]), note: '公費藥；100 mg 限 TMTC 團隊醫院且限納入 TMTC 計畫之個案；20 mg 須以書面向疾管署慢性傳染病組申請（表 6-5 二）。20 mg 是否為可分散之兒童劑型未經確認', confidence: '指引＋疾管署網頁', cite: T65('bedaquiline 100mg，限納入TMTC計畫之個案申請') }),
  LZD: fz({ status: 'tmtc_self_purchase', tmtcOnly: true, strengths: fz([600]), note: 'TMTC 團隊醫院自購藥品（表 6-5 三）；限納入 TMTC 計畫之個案，依團隊處方審查機制通過後使用', confidence: '指引', cite: T65('Linezolid 600mg、meropenem 1000mg') }),
  CFZ: fz({ status: 'project_import', tmtcOnly: true, strengths: fz([100]), note: '專案進口公費藥，限 TMTC 團隊醫院申請（表 6-5 二(一)）；台灣無 50 mg 規格', confidence: '指引＋疾管署網頁', cite: T65('clofazimine 100mg*') }),
  CS: fz({ status: 'public', tmtcOnly: false, strengths: fz([250]), note: '公費藥；一般醫院與 TMTC 團隊醫院皆可申請（表 6-5 一(一)）', confidence: '指引＋疾管署網頁', cite: T65('cycloserine 250mg') }),
  TRD: fz({ status: 'project_import', tmtcOnly: true, strengths: fz([250]), note: '專案進口公費藥，限 TMTC 團隊醫院申請（表 6-5 二(一)）', confidence: '指引＋疾管署網頁', cite: T65('terizidone 250mg*') }),
  EMB: fz({ status: 'licensed', tmtcOnly: false, strengths: fz([400]), note: '第一線藥物（表 6-1：400 mg 錠）', confidence: '指引（藥證未於本次查證）', cite: TW6('表 6-1') }),
  DLM: fz({ status: 'project_import', tmtcOnly: true, strengths: fz([50]), note: '專案進口公費藥；限納入 TMTC 計畫之個案，須以書面向疾管署慢性傳染病組申請（表 6-5 二(二)）；台灣無 25 mg 可分散錠', confidence: '指引＋疾管署網頁', cite: T65('delamanid 50mg*') }),
  PZA: fz({ status: 'licensed', tmtcOnly: false, strengths: fz([500]), note: '第一線藥物（表 6-1：500 mg 錠）', confidence: '指引（藥證未於本次查證）', cite: TW6('表 6-1') }),
  IPM: fz({ status: 'uncertain', tmtcOnly: false, strengths: fz([500]), note: '表 6-5 未列（非公費藥、亦非 TMTC 自購品項）；國內有 imipenem/cilastatin 注射劑（僅由搜尋結果得知），用於結核病之經費來源指引未載', access: '表 12-1 之同類藥物 meropenem 為 TMTC 團隊醫院自購藥品，可擇一使用；如需使用 imipenem-cilastatin，請先與 TMTC 團隊確認院內品項與經費來源', confidence: '僅搜尋結果', cite: T65() }),
  MPM: fz({ status: 'tmtc_self_purchase', tmtcOnly: true, strengths: fz([1000]), note: 'TMTC 團隊醫院自購藥品（表 6-5 三）；須合併 clavulanate', confidence: '指引', cite: T65('Linezolid 600mg、meropenem 1000mg') }),
  AMK: fz({ status: 'public', tmtcOnly: false, strengths: fz([500]), note: '公費藥；一般醫院與 TMTC 團隊醫院皆可申請（表 6-5 一(一)）', confidence: '指引＋疾管署網頁', cite: T65('amikacin 500mg') }),
  SM: fz({ status: 'public', tmtcOnly: false, strengths: fz([1000]), note: '公費藥；一般醫院與 TMTC 團隊醫院皆可申請（表 6-5 一(一)）', confidence: '指引＋疾管署網頁', cite: T65('Streptomycin 1gm') }),
  KM: fz({ status: 'project_import', tmtcOnly: false, strengths: fz([1000]), note: '專案進口公費藥；一般醫院與 TMTC 團隊醫院皆可申請（表 6-5 一(一)）', confidence: '指引＋疾管署網頁', cite: T65('kanamycin 1gm*') }),
  PTO: fz({ status: 'project_import', tmtcOnly: false, strengths: fz([250]), note: '專案進口公費藥；一般醫院限 18 歲以下兒童結核病申請使用（表 6-5 一(一) 備註 1）', confidence: '指引＋疾管署網頁', cite: T65('prothionamide 250mg一般醫院限18歲以下兒童結核病申請使用') }),
  ETO: fz({ status: 'not_in_taiwan', tmtcOnly: false, strengths: fz([]), note: '國內沒有 ethionamide', access: '依指引以 prothionamide（專案進口公費藥）取代', confidence: '指引', cite: TW12('12.3.2 2.1', '由於國內並沒有藥物 ETO，當需使用該藥物請以 Prothionamide (PTO)取') }),
  PAS: fz({ status: 'uncertain', tmtcOnly: true, strengths: fz([4000]), note: '表 6-5 列為限 TMTC 團隊醫院申請之專案進口公費藥（PAS 4g），但疾管署 2025/10/29 之供應品項清單未列，目前是否仍可取得未經確認', access: '請先向 TMTC 團隊／疾管署慢性傳染病組確認是否仍可供應；若否，由區域級以上教學醫院依藥事法第 48 條之 2 申請專案輸入', confidence: '指引列有；疾管署網頁未列', cite: T65('PAS 4g*') }),
  INH: fz({ status: 'licensed', tmtcOnly: false, strengths: fz([100]), note: '第一線藥物（100 mg 錠）；300 mg 劑型為公費藥，指引限潛伏結核感染使用', confidence: '指引', cite: TW6('6.1.1', '短程處方採用 INH 劑型為 300 mg/顆，僅限潛伏結核感染使用') }),
  Pa: fz({ status: 'project_import', tmtcOnly: true, strengths: fz([200]), note: '專案進口公費藥；限納入 TMTC 計畫之個案，須以書面向疾管署慢性傳染病組申請（表 6-5 二(二)，另列「BPaL處方」）', confidence: '指引＋疾管署網頁', cite: T65('pretomanid 200mg') }),
  AMX_CLV: fz({ status: 'licensed', tmtcOnly: false, strengths: fz([1000]), note: '表 12-1 註 b：臨床上可用 Augmentin 1g 錠劑（amoxicillin 875 mg＋clavulanate 125 mg）；表 6-5 未列', confidence: '指引（劑型）；藥證僅搜尋結果', cite: TW12('表 12-1 註 b', '臨床上可用 Augmentin 1g') }),
});
/** 台灣沒有之劑型／藥品的取得管道（availability.md §2） */
export const DR_ACCESS_ROUTES = fz({
  formulation: '台灣無此兒童劑型（例如 delamanid 25 mg、clofazimine 50 mg、levofloxacin／moxifloxacin 100 mg 可分散錠、linezolid 150 mg 可分散錠或懸浮液）：可經 TMTC 團隊向疾管署洽詢由 WHO 全球藥物基金（GDF）專案進口（疾管署已有兒童複方 RHZ／RH 經 GDF 專案進口之先例）。',
  drug: '台灣無藥證且疾管署未供應之藥品：(A) 個案轉介 TMTC 團隊，由團隊向疾管署慢性傳染病組／區管中心洽詢專案進口（優先）；(B) 區域級以上教學醫院依藥事法第 48 條之 2（特定藥品專案核准製造及輸入辦法）向衛生福利部申請，須檢附診斷證明、人體試驗委員會同意、完整治療計畫、病人同意書、數量計算與仿單。',
  consent: '專案進口藥品（表 6-5 標示 * 者）：部分藥品尚未取得我國藥證，不符合申請藥害救濟的範圍；使用前應向病人（法定代理人）清楚說明並取得病人同意書。',
});
export const DR_CONSENT_CITE = TW6('附件 6-1-2 使用注意事項', '部分藥品尚未取得我國藥證，故不符合申請藥害救濟的範圍');

/* ------------------------------------------------------------------ */
/* 處方定義。phases[].drugs：{drug, role, weeks?, choiceGroup?}                 */
/* months→weeks 之換算為本工具慣例（每 3 個月 13 週；與 HB25「6 個月＝26 週、9 個月＝39 週」一致） */
/* ------------------------------------------------------------------ */
export const DR_REGIMEN_ORDER = fz(['BPALM', 'BPAL', 'BPALC', 'BDLLFXC', 'ORAL9', 'ORAL9_LZD', 'BLMZ', 'BLLFXCZ', 'BDLLFXZ', 'LONG', 'STREAM_ORAL', 'STREAM_CONTROL', 'STREAM_6M', 'NEXT', 'INDIA_PREXDR']);
export const DR_REGIMENS = table({
  BPALM: fz({ id: 'BPALM', name: 'BPaLM 處方（6 個月）', shortCode: '6 BDQ-Pa-LZD-MFX', source: 'TW', tier: 6, ruleId: 'DR-REG-BPALM', doseTable: 'T12_2',
    sourceNote: '台灣指引第十二章 12.3.2 第 3 點；WHO GL26 Rec B1.1',
    cite: TW12('12.3.2 3.1', '治療時間固定為 6 個月'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 6, max: 6 }), weeks: fz({ min: 26, max: 26 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'Pa', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'MFX', role: 'core' })]) })]),
    totalWeeks: fz({ min: 26, max: 26 }), extension: null,
    evidence: 'TB-PRACTECAL（2022）：使用 BPaLM 者 72 人，治療成功率約 89%，追蹤約一年半；仍欠缺長期大規模使用之結果（第十二章 12.3.2 3.3）。WHO：有條件建議、證據確定性極低。' }),
  BPAL: fz({ id: 'BPAL', name: 'BPaL 處方（6–9 個月）', shortCode: '6-9 BDQ-Pa-LZD', source: 'TW', tier: 6, ruleId: 'DR-REG-BPAL', doseTable: 'T12_2',
    sourceNote: '台灣指引第十二章 12.3.2 第 4 點、12.3.3；WHO GL26 Rec B1.1a',
    cite: TW12('12.3.2 4.1', '此處方可用於 pre-XDR-TB 的病人'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 6, max: 9 }), weeks: fz({ min: 26, max: 39 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'Pa', role: 'core' }), fz({ drug: 'LZD', role: 'core' })]) })]),
    totalWeeks: fz({ min: 26, max: 39 }),
    extension: fz({ rule: '一般療程為 6 個月；若臨床反應不佳（在治療第 4–6 個月仍有陽性痰培養），可以延長療程至 9 個月。惟 12.4.2 另將「第 4 個月痰液培養仍未陰轉」列為需評估治療失敗之情形，兩者並存、無判別準則，須由專家決定。', cite: TW12('12.3.2 4.1', '一般療程為 6 個月；若臨床反應不佳(在治療第 4-6 個月仍有陽性痰培養)') }),
    evidence: 'Nix-TB（2020）109 人，治療成功率 90%（LZD 1200 mg）；ZeNix：LZD 600 mg 全程，成功率 91%；TB-PRACTECAL 中 BPaL 成功率 77%（第十二章 12.3.2 4.3）。' }),
  BPALC: fz({ id: 'BPALC', name: 'BPaLC 處方（6 個月）', shortCode: '6 BDQ-Pa-LZD-CFZ', source: 'WHO', tier: 6, ruleId: 'DR-REG-BPALC', doseTable: 'T12_2',
    sourceNote: `${WHO_NOTE}（GL26 Rec B1.1b，2026 新增）`,
    cite: GL26('Rec B1.1b（p. 55）', 'WHO suggests the use of a 6-month regimen composed of bedaquiline, pretomanid, linezolid and clofazimine (BPaLC) in patients with severe pulmonary pre-XDR-TB (see remarks) rather than the BPaL regimen (NEW).'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 6, max: 6 }), weeks: fz({ min: 24, max: 26 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'Pa', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'CFZ', role: 'core' })]) })]),
    totalWeeks: fz({ min: 24, max: 26 }), extension: null,
    evidence: 'GL26 Rec B1.1b：有條件建議、證據確定性極低；TB-PRACTECAL 試驗中 BPaLC 為 24 週。GL26 未明訂 BPaLC 之延長規則。' }),
  BDLLFXC: fz({ id: 'BDLLFXC', name: 'BDLLfxC／BDLLfx／BDLC 處方（6 個月）', shortCode: '6 BDQ-DLM-LZD-LFX-CFZ', source: 'WHO', tier: 6, ruleId: 'DR-REG-BDLLFXC', doseTable: 'WHO',
    sourceNote: `${WHO_NOTE}（GL26 Rec B1.2、B1.2a、B1.2b；HB25 §4.2）`,
    cite: GL26('Rec B1.2（p. 92）', 'WHO suggests the use of a 6-month treatment regimen composed of bedaquiline, delamanid, linezolid, levofloxacin and clofazimine (BDLLfx/C) in MDR/RR-TB patients with or without fluoroquinolone resistance (UPDATED).'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 6, max: 9 }), weeks: fz({ min: 24, max: 36 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'DLM', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'LFX', role: 'core', when: 'fq_not_R' }), fz({ drug: 'CFZ', role: 'core', when: 'fq_not_S' })]) })]),
    totalWeeks: fz({ min: 24, max: 36 }),
    extension: fz({ rule: '預期療程 6 個月（24 週），必要時可延長至 9 個月（36 週）：廣泛肺部病灶、臨床反應緩慢，或第 4 個月（第 16 週）仍未培養陰轉。', cite: HB25('§4.2（p. 93）', 'The expected duration of the BDLLfxC, BDLLfx and BDLC regimens is 6 months (24 weeks) but this may be extended to 9 months (36 weeks) if necessary.') }),
    evidence: 'BEAT Tuberculosis 試驗；GL26 Rec B1.2：有條件建議、證據確定性極低。' }),
  BLMZ: fz({ id: 'BLMZ', name: 'BLMZ 處方（9 個月）', shortCode: '9 BDQ-LZD-MFX-PZA', source: 'WHO', tier: 9, ruleId: 'DR-REG-MOD9', doseTable: 'WHO',
    sourceNote: `${WHO_NOTE}（GL26 Rec B2.2；HB25 §5.2）`,
    cite: GL26('Rec B2.2', 'Among these regimens, BLMZ is suggested over BLLfxCZ, and BLLfxCZ is suggested over BDLLfxZ.'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 9, max: 9 }), weeks: fz({ min: 39, max: 39 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'MFX', role: 'core' }), fz({ drug: 'PZA', role: 'core' })]) })]),
    totalWeeks: fz({ min: 39, max: 39 }), extension: null,
    evidence: 'endTB 試驗；GL26 Rec B2.2：有條件建議、證據確定性極低。' }),
  BLLFXCZ: fz({ id: 'BLLFXCZ', name: 'BLLfxCZ 處方（9 個月）', shortCode: '9 BDQ-LZD-LFX-CFZ-PZA', source: 'WHO', tier: 9, ruleId: 'DR-REG-MOD9', doseTable: 'WHO',
    sourceNote: `${WHO_NOTE}（GL26 Rec B2.2；HB25 §5.2）`,
    cite: GL26('Rec B2.2', 'Among these regimens, BLMZ is suggested over BLLfxCZ, and BLLfxCZ is suggested over BDLLfxZ.'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 9, max: 9 }), weeks: fz({ min: 39, max: 39 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'LFX', role: 'core' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' })]) })]),
    totalWeeks: fz({ min: 39, max: 39 }), extension: null,
    evidence: 'endTB 試驗；GL26 Rec B2.2：有條件建議、證據確定性極低。' }),
  BDLLFXZ: fz({ id: 'BDLLFXZ', name: 'BDLLfxZ 處方（9 個月）', shortCode: '9 BDQ-DLM-LZD-LFX-PZA', source: 'WHO', tier: 9, ruleId: 'DR-REG-MOD9', doseTable: 'WHO',
    sourceNote: `${WHO_NOTE}（GL26 Rec B2.2；HB25 §5.2）`,
    cite: GL26('Rec B2.2', 'Among these regimens, BLMZ is suggested over BLLfxCZ, and BLLfxCZ is suggested over BDLLfxZ.'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 9, max: 9 }), weeks: fz({ min: 39, max: 39 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'DLM', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'LFX', role: 'core' }), fz({ drug: 'PZA', role: 'core' })]) })]),
    totalWeeks: fz({ min: 39, max: 39 }), extension: null,
    evidence: 'endTB 試驗；GL26 Rec B2.2：有條件建議、證據確定性極低。' }),
  ORAL9: fz({ id: 'ORAL9', name: '9 個月標準化全口服處方', shortCode: '4–6 BDQ(6m)-FQ-CFZ-PZA-EMB-Hh-PTO / 5 FQ-CFZ-PZA-EMB', source: 'TW', tier: 9, ruleId: 'DR-REG-ORAL9', doseTable: 'WHO',
    sourceNote: '台灣指引第十二章 12.3.2 第 2 點（原式為 ETO；國內無 ETO，以 PTO 取代）；WHO GL26 Rec B2.1',
    cite: TW12('12.3.2 2.1', '加強期(4 個月，若第 4 個月仍痰塗陽性，可延長至 6 個月)：包含 7 種藥物'),
    phases: fz([
      fz({ id: 'intensive', label: '加強期', months: fz({ min: 4, max: 6 }), weeks: fz({ min: 17, max: 26 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'MFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' }), fz({ drug: 'INH', role: 'core' }), fz({ drug: 'PTO', role: 'core' })]) }),
      fz({ id: 'continuation', label: '持續期', months: fz({ min: 5, max: 5 }), weeks: fz({ min: 22, max: 22 }), drugs: fz([fz({ drug: 'LFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'MFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' })]) }),
    ]),
    totalWeeks: fz({ min: 39, max: 48 }),
    extension: fz({ rule: '加強期 4 個月；若第 4 個月仍痰塗陽性，可延長至 6 個月；持續期固定 5 個月。BDQ 原則上使用 6 個月，但必要時可以延長至 9 個月。', cite: TW12('12.3.2 2.3', 'BDQ 原則上使用 6 個月，但必要時可以延長至 9 個月') }),
    evidence: '南非 MDR/RR-TB 資料：成功率 66%，失敗 1%，死亡率 21%，失落 12%；研究設計在初始即排除嚴重的肺內或肺外結核（第十二章 12.3.2 2.3）。' }),
  ORAL9_LZD: fz({ id: 'ORAL9_LZD', name: '9 個月標準化全口服處方（LZD 替換）', shortCode: '4–6 BDQ(6m)-LZD(2m)-FQ-CFZ-PZA-EMB-Hh / 5 FQ-CFZ-PZA-EMB', source: 'TW', tier: 9, ruleId: 'DR-REG-ORAL9-LZD', doseTable: 'WHO',
    sourceNote: '台灣指引第十二章 12.3.2 2.1「替換處方」；WHO HB25 §5.1.2 linezolid variant',
    cite: TW12('12.3.2 2.1', '替換處方：可將加強期 4 個月的 ETO 以 2 個月的 LZD (600mg/day)取代'),
    phases: fz([
      fz({ id: 'intensive', label: '加強期', months: fz({ min: 4, max: 6 }), weeks: fz({ min: 17, max: 26 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LZD', role: 'core', weeks: fz([1, 9]), durationText: '2 個月' }), fz({ drug: 'LFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'MFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' }), fz({ drug: 'INH', role: 'core' })]) }),
      fz({ id: 'continuation', label: '持續期', months: fz({ min: 5, max: 5 }), weeks: fz({ min: 22, max: 22 }), drugs: fz([fz({ drug: 'LFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'MFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' })]) }),
    ]),
    totalWeeks: fz({ min: 39, max: 48 }),
    extension: fz({ rule: '加強期 4 個月；若第 4 個月仍痰塗陽性，可延長至 6 個月；持續期固定 5 個月。LZD 僅使用 2 個月。', cite: TW12('12.3.2 2.1', '加強期(4 個月，若第 4 個月仍痰塗陽性，可延長至 6 個月)') }),
    evidence: '同 9 個月標準化全口服處方；表 12-3 註 ¶：由於 ETO 有致畸胎的風險，針對懷孕婦女可用 2 個月的 LZD 來取代 ETO。' }),
  LONG: fz({ id: 'LONG', name: '個人化長程處方', shortCode: '18–20 個月（Group A＋B，不足時加 Group C）', source: 'TW', tier: 18, ruleId: 'DR-REG-LONG', doseTable: 'T12_1',
    sourceNote: '台灣指引第十二章 12.3.2 第 1 點、表 12-1；WHO GL26 Rec B3.1–B3.17',
    cite: TW12('12.3.2 1.1、表 12-1', '以達到治療初始至少有 4 種有效用'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 18, max: 20 }), weeks: fz({ min: 78, max: 87 }), drugs: fz([]) })]),
    totalWeeks: fz({ min: 78, max: 87 }),
    extension: fz({ rule: '全程 18–20 個月或痰液培養陰轉後 15–17 個月（可視治療反應調整療程長度）。若有使用針劑（AM、SM），則建議加強期為 6–7 個月。BDQ 的使用時間通常為 6 個月，超過 6 個月 WHO 仍視為仿單外使用，在規則追蹤下可以被考慮。', cite: TW12('12.3.2 1.1', '治療時間：全程 18-20 個月或痰液培養陰轉後 15-17 個月(可視治療反應調') }),
    evidence: '用藥建議是基於不同藥物個別對治療結果影響的研究分析，而非比較不同處方對治療結果的影響，因此有其侷限性（第十二章 12.3.2 1.2）。' }),
  STREAM_ORAL: fz({ id: 'STREAM_ORAL', name: 'STREAM stage 2 全口服處方（oral regimen）', shortCode: '4–6 PTO-Hh-BDQ-LFX-CFZ-PZA-EMB / 5 BDQ-LFX-CFZ-PZA-EMB', source: 'TW', tier: 9, research: true, ruleId: 'DR-REG-STREAM-ORAL', doseTable: 'STREAM_ORAL',
    sourceNote: '台灣指引第十二章 12.3.2 第 5 點「其他短程處方」列舉之已發表臨床研究處方（非 WHO 建議處方）',
    cite: TW12('12.3.2 5.', '此處方和前述 WHO 推薦的 9 個月標準化全口服處方幾乎相同'),
    phases: fz([
      fz({ id: 'intensive', label: '加強期', months: fz({ min: 4, max: 6 }), weeks: fz({ min: 17, max: 25 }), drugs: fz([fz({ drug: 'PTO', role: 'core' }), fz({ drug: 'INH', role: 'core' }), fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LFX', role: 'core' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' })]) }),
      fz({ id: 'continuation', label: '持續期', months: fz({ min: 5, max: 5 }), weeks: fz({ min: 22, max: 22 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LFX', role: 'core' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' })]) }),
    ]),
    totalWeeks: fz({ min: 39, max: 47 }),
    extension: fz({ rule: '若加強期痰液抹片陰轉延遲，可視情況延長加強期治療最多 8 週，持續期治療時間不變。', cite: TW12('12.3.2 5.', '可視情況延長加強期治療最多 8 週，持續期治療時間不') }),
    evidence: 'STREAM stage 2：固定使用 LFX，BDQ 為全程使用；治療成功率 83%。' }),
  STREAM_CONTROL: fz({ id: 'STREAM_CONTROL', name: 'STREAM stage 2 對照處方（孟加拉處方，含針劑）', shortCode: '4–6 KM-FQ-CFZ-PZA-EMB-Hh-PTO / 5 FQ-CFZ-PZA-EMB', source: 'TW', tier: 9, research: true, ruleId: 'DR-REG-STREAM-CONTROL', doseTable: 'STREAM_CONTROL',
    sourceNote: '台灣指引第十二章 12.3.2 第 5 點「其他短程處方」列舉之已發表臨床研究處方（非 WHO 建議處方；原式為 ETO，國內以 PTO 取代）',
    cite: TW12('12.3.2 5.', '此處方就是前面所述的孟加拉處方，是以針劑為主的 9 個月標準短程'),
    phases: fz([
      fz({ id: 'intensive', label: '加強期', months: fz({ min: 4, max: 6 }), weeks: fz({ min: 17, max: 25 }), drugs: fz([fz({ drug: 'KM', role: 'core' }), fz({ drug: 'MFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'LFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' }), fz({ drug: 'INH', role: 'core' }), fz({ drug: 'PTO', role: 'core' })]) }),
      fz({ id: 'continuation', label: '持續期', months: fz({ min: 5, max: 5 }), weeks: fz({ min: 22, max: 22 }), drugs: fz([fz({ drug: 'MFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'LFX', role: 'choice', choiceGroup: 'FQ' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' }), fz({ drug: 'EMB', role: 'core' })]) }),
    ]),
    totalWeeks: fz({ min: 39, max: 47 }),
    extension: fz({ rule: '若加強期痰液抹片陰轉延遲，可視情況延長加強期治療最多 8 週，持續期治療時間不變；此處方使用針劑時間最長，加強期被延長時需特別小心腎功能及聽力的影響。', cite: TW12('12.3.2 5.', '可視情況延長加強期治療最多 8 週，持續期治療時間不') }),
    evidence: 'STREAM stage 2 對照組（孟加拉處方）：治療成功率 71%。' }),
  STREAM_6M: fz({ id: 'STREAM_6M', name: 'STREAM stage 2 之 6 個月處方（6m regimen）', shortCode: '2 Hh-KM-LFX-BDQ-CFZ-PZA / 4 LFX-BDQ-CFZ-PZA', source: 'TW', tier: 6, research: true, referenceOnly: true, ruleId: 'DR-REG-STREAM-6M', doseTable: 'STREAM_6M',
    referenceReason: '指引之劑量表中有一列「(加強期) Daily for first 14 days, then thrice weekly」因跨頁而無法判定屬於 isoniazid 或 kanamycin（給藥頻率無法確定），本工具不自行歸屬，故此處方僅供參考、不輸出該二藥之劑量，須由專家對照原文確認。',
    sourceNote: '台灣指引第十二章 12.3.2 第 5 點「其他短程處方」列舉之已發表臨床研究處方（非 WHO 建議處方）',
    cite: TW12('12.3.2 5.', '此處方的設計是加強期 2 個月(6 種藥物)，維持期 4 個月(4 種藥'),
    phases: fz([
      fz({ id: 'intensive', label: '加強期', months: fz({ min: 2, max: 4 }), weeks: fz({ min: 9, max: 17 }), drugs: fz([fz({ drug: 'INH', role: 'core' }), fz({ drug: 'KM', role: 'core' }), fz({ drug: 'LFX', role: 'core' }), fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' })]) }),
      fz({ id: 'continuation', label: '維持期', months: fz({ min: 4, max: 4 }), weeks: fz({ min: 17, max: 17 }), drugs: fz([fz({ drug: 'LFX', role: 'core' }), fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'CFZ', role: 'core' }), fz({ drug: 'PZA', role: 'core' })]) }),
    ]),
    totalWeeks: fz({ min: 26, max: 34 }),
    extension: fz({ rule: '若加強期痰液抹片陰轉延遲，可視情況延長加強期治療最多 8 週，持續期治療時間不變。', cite: TW12('12.3.2 5.', '可視情況延長加強期治療最多 8 週，持續期治療時間不') }),
    evidence: 'STREAM stage 2 之 6 個月處方：治療成功率 91%；針劑只使用 2 個月，處方中未使用 LZD。' }),
  NEXT: fz({ id: 'NEXT', name: 'NeXT TB study 6 個月全口服處方', shortCode: '6 BDQ-LFX-LZD-PZA-Hh（或 ETO 或 TRD）', source: 'TW', tier: 6, research: true, referenceOnly: true, ruleId: 'DR-REG-NEXT', doseTable: 'NONE',
    referenceReason: '指引僅列舉此臨床研究處方之組成，未提供劑量表與排除條件正文，本工具不輸出劑量。',
    sourceNote: '台灣指引第十二章 12.3.2 第 5 點「其他短程處方」列舉之已發表臨床研究處方（非 WHO 建議處方）',
    cite: TW12('12.3.2 5.', '此處方為全口服處方，共使用 5 種藥物，治療時間為 6 個月'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 6, max: 6 }), weeks: fz({ min: 26, max: 26 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LFX', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'PZA', role: 'core' })]) })]),
    totalWeeks: fz({ min: 26, max: 26 }), extension: null,
    evidence: 'NeXT TB study：治療成功率約 75%。' }),
  INDIA_PREXDR: fz({ id: 'INDIA_PREXDR', name: '印度 pre-XDR-TB 短程全口服處方（附註）', shortCode: '6–9 BDQ-LZD-DLM-CFZ', source: 'TW', tier: 6, research: true, referenceOnly: true, ruleId: 'DR-REG-INDIA', doseTable: 'NONE',
    referenceReason: '指引僅於 12.3.3 以附註提及，無劑量、無排除條件、亦非建議等級之敘述，本工具不輸出劑量。',
    sourceNote: '台灣指引第十二章 12.3.3 附註',
    cite: TW12('12.3.3', '印度於近期發表了針對 pre-XDR-TB 的短程全口服處方'),
    phases: fz([fz({ id: 'full', label: '全程', months: fz({ min: 6, max: 9 }), weeks: fz({ min: 26, max: 39 }), drugs: fz([fz({ drug: 'BDQ', role: 'core' }), fz({ drug: 'LZD', role: 'core' }), fz({ drug: 'DLM', role: 'core' }), fz({ drug: 'CFZ', role: 'core' })]) })]),
    totalWeeks: fz({ min: 26, max: 39 }),
    extension: fz({ rule: '療程共 6 個月，若第 4 個月痰培養陽性，則延長治療至 9 個月。', cite: TW12('12.3.3', '若第 4 個月痰培養陽性，則延長治療至 9 個月') }),
    evidence: '印度研究 153 位病人，治療成功率 91%（指引附註）。' }),
});
export const DR_REGIMEN_LIST = fz(DR_REGIMEN_ORDER.map((id) => fz({ id, name: DR_REGIMENS[id].name, shortCode: DR_REGIMENS[id].shortCode, source: DR_REGIMENS[id].source, referenceOnly: !!DR_REGIMENS[id].referenceOnly, research: !!DR_REGIMENS[id].research })));

/* ------------------------------------------------------------------ */
/* 監測（台灣指引 12.4.2、表 6-5 補充說明、第五章；WHO HB25 Table 2.9.2）          */
/* drugs：含其中任一藥物時列出；null＝所有處方                                   */
/* ------------------------------------------------------------------ */
export const DR_MONITORING = fz([
  fz({ item: '痰塗片與培養', schedule: '短程處方：完治前至少每個月驗痰；長程處方：痰液培養陰轉前每個月驗痰，陰轉後視情況追蹤', source: 'TW', drugs: null, cite: TW12('12.4.2', '短程處方建議完治前至少每個月驗痰；長程處方則建議痰液培養陰') }),
  fz({ item: '主動藥物安全監測 aDSM', schedule: '定期抽血、副作用症狀評估、心電圖、聽力檢測及藥物血中濃度（第十二章未訂頻率）', source: 'TW', drugs: null, cite: TW12('12.4.2', '包括定期抽血、副') }),
  fz({ item: '心電圖（QTc）', schedule: '使用 fluoroquinolone、clofazimine、bedaquiline 或 BPaL 處方組合者：至少每個月追蹤一次心電圖直到停藥為止', source: 'TW', drugs: fz(['LFX', 'MFX', 'CFZ', 'BDQ', 'Pa']), cite: TW6('表 6-5 補充說明 1', '請 TMTC 團隊至少每個月追蹤一次心電圖直到停藥為止') }),
  fz({ item: '聽力檢查', schedule: '使用 aminoglycoside 類藥物者：至少每個月追蹤一次聽力檢查直到停藥為止；用藥前宜先檢查聽力與平衡功能', source: 'TW', drugs: fz(['AMK', 'SM', 'KM']), cite: TW6('表 6-5 補充說明 2', '請至少每個月追蹤一次聽力檢查直到停藥為止') }),
  fz({ item: '藥物血中濃度（TDM）', schedule: 'TMTC 團隊應掌握血中濃度；目前可檢測 kanamycin、levofloxacin、moxifloxacin、cycloserine、linezolid', source: 'TW', drugs: fz(['KM', 'LFX', 'MFX', 'CS', 'LZD']), cite: TW6('表 6-5 補充說明 3', '目前檢測藥品有') }),
  fz({ item: '胸部 X 光', schedule: '多重抗藥性病人建議每三個月追蹤胸部 X 光，特別是加強期', source: 'TW', drugs: null, cite: fz({ source: 'TW', chapter: '第五章', ref: '5.1', quote: '多重抗藥性病人則建議每三個月追蹤胸部Ⅹ光' }) }),
  fz({ item: 'linezolid 毒性（血球、周邊神經、視力、乳酸）', schedule: '乳酸中毒因初始狀況不明顯，需定期監測；一旦產生視神經炎需永久停用 LZD；建議搭配血中濃度監測調整劑量（成人之血球檢查頻率指引未載）', source: 'TW', drugs: fz(['LZD']), cite: TW12('12.4.1 2. Linezolid', '一旦產生視神經炎，需') }),
  fz({ item: '甲狀腺功能', schedule: 'prothionamide 與 PAS 合用時，用藥期間應定期檢查甲狀腺功能', source: 'TW', drugs: fz(['PTO', 'PAS']), cite: TW6('6.2.3、6.2.4') }),
  fz({ item: '完治後追蹤', schedule: '採用短程處方者，建議在病人完治後持續追蹤至少一年', source: 'TW', drugs: null, shortOnly: true, cite: TW12('12.4.2', '建議在病人完治後持續追蹤') }),
  fz({ item: '（WHO）全血球計數含血小板', schedule: '治療前、第 2 週（含 linezolid 之處方）、之後每月、治療結束', source: 'WHO', drugs: fz(['LZD', 'MPM', 'INH', 'Pa']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）視力與辨色力', schedule: '治療前、第 2 週、之後每月、治療結束', source: 'WHO', drugs: fz(['LZD', 'EMB']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）周邊神經病變篩檢', schedule: '治療前、第 2 週、之後每月、治療結束', source: 'WHO', drugs: fz(['LZD', 'INH', 'CS', 'TRD', 'LFX', 'MFX', 'AMK']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）ALT、AST', schedule: '治療前、之後每月、治療結束', source: 'WHO', drugs: fz(['PZA', 'INH', 'Pa', 'BDQ', 'PTO', 'CS', 'TRD', 'PAS']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）心電圖', schedule: '治療前與治療結束；既有心臟疾病或出現心悸、頭暈、暈厥時每月。bedaquiline 專頁：理想上治療前、治療中每月及治療結束皆做', source: 'WHO', drugs: fz(['BDQ', 'DLM', 'Pa', 'MFX', 'LFX', 'CFZ']), cite: HB25('Table 2.9.2；Annex 1 p. 253') }),
  fz({ item: '（WHO）肌酸酐', schedule: '治療前；含 amikacin 或 streptomycin 者每月', source: 'WHO', drugs: fz(['AMK', 'SM']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）甲狀腺刺激素（TSH）', schedule: '含 prothionamide／ethionamide 或 PAS 者：治療前及每 3 個月', source: 'WHO', drugs: fz(['PTO', 'PAS']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）白蛋白', schedule: '含 delamanid 者：治療前', source: 'WHO', drugs: fz(['DLM']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）憂鬱篩檢（PHQ-9）', schedule: '治療前、治療結束；含 cycloserine 或高劑量 isoniazid 者每月', source: 'WHO', drugs: fz(['CS', 'TRD', 'INH']), cite: HB25('Table 2.9.2（p. 165–167）') }),
  fz({ item: '（WHO）完治後追蹤', schedule: '完治後 6 個月與 12 個月：臨床評估、塗片與培養（不論有無症狀）', source: 'WHO', drugs: null, cite: HB25('Table 2.9.3（p. 168）') }),
]);

/* ------------------------------------------------------------------ */
/* 處方調整（modifications）：逐處方之明文規則                                  */
/* ------------------------------------------------------------------ */
const M_LZD9 = fz({ title: 'LZD 於前 9 週必須永久停用', detail: 'WHO 建議若 LZD 在前 9 週因故必需永久停用，則無法繼續使用 BPaLM/BPaL 處方（需轉換成個人化長程處方）。', source: 'TW', cite: TW12('12.4.1 2. Linezolid', '則 無 法 繼 續 使 用') });
const M_LZD_REDUCE = fz({ title: 'LZD 嚴重副作用', detail: 'WHO 建議每日 600 mg；若產生嚴重副作用，可考慮暫停用藥或減量至 300 mg；建議搭配血中濃度監測來調整。一旦產生視神經炎，需永久停用 LZD。', source: 'TW', cite: TW12('12.4.1 2. Linezolid', '可 考 慮 暫 停 用 藥 或 減 量 至 300mg') });
const M_LZD_WHO = fz({ title: '（WHO）LZD 依治療週次之調整', detail: '第 1–9 週：600 mg 每日，永久停用則整個處方中止；第 9–18 週：不耐受可減為 300 mg 每日，可隨時恢復 600 mg，原則上不宜省略；第 18–26 週：必要時可省略，其餘藥物續用至完成；剩餘療程不超過 8 週時可考慮以其餘藥物完成。GL26 之寫法：連續至少 9 週 600 mg 後，減量或省略合計最多 8 週。', source: 'WHO', cite: HB25('Table 2.4.2（p. 83）；GL26 p. 92') });
const M_BDQ_DAILY = fz({ title: 'BDQ 每日給藥之替代方案', detail: '表 12-2：200 mg 每日 × 8 週，之後 100 mg 每日。此設計出自 ZeNix trial，藥物動力學上與原方案差異不大，臨床上仍需更多證據。', source: 'TW', cite: TW12('表 12-2 註 a', '此種每日使用 BDQ 的處方設計是出自於 ZeNix trial') });
const M_FAIL_BPAL = fz({ title: '短程處方治療失敗之評估', detail: 'BPaLM/BPaL：第 4 個月痰液培養仍未陰轉，或第 4 個月以後的痰培養陽轉；對處方中的藥物產生新增抗藥；因副作用導致處方中的藥物需要永久停用（尤其是核心藥物）→ 需考慮短程處方治療失敗，轉換成個人化長程處方。', source: 'TW', cite: TW12('12.4.2', '需考慮短程處方治療失敗，轉換成個人化長程處方') });
const M_WHO_INTERRUPT = fz({ title: '（WHO）漏服與中斷', detail: '中斷超過 7 天須延長療程補足漏服劑次；26 週（或 39 週）之處方劑次須分別於 7 個月（或 10 個月）內完成。若 bedaquiline 或 pretomanid 需暫停，整個處方應一併暫停，最長連續 14 天或累計 4 週；任一者需永久停用時，整個處方中止並改用其他處方。', source: 'WHO', cite: HB25('§4.1.2–4.1.3；Table 2.4.2（p. 83）') });
const M_WHO_NODOSEMOD = fz({ title: '（WHO）不建議調整 BDQ、MFX、Pa 之劑量；不可以 levofloxacin 取代 moxifloxacin', detail: 'HB25 p. 78：「Dose modifications for bedaquiline, moxifloxacin and pretomanid are not recommended.」GL26 p. 90：目前不建議以 levofloxacin 或其他 fluoroquinolone 取代 moxifloxacin。', source: 'WHO', cite: HB25('§4.1.2（p. 78）；GL26 p. 90') });
const M_BDQ_GAP = fz({ title: 'BDQ 暫停後之補服', detail: '高劑量 loading 後因故暫停：暫停小於 2 週，直接加回一週 3 次的劑量；暫停超過 2 週但小於 8 週，需補 loading 高劑量 1 週；暫停超過 8 週，需考慮不再適合此處方，應轉換成長程處方。（恰為 2 週、8 週之歸屬，以及 loading 期間內中斷之處理，指引未定義。）', source: 'TW', cite: TW12('12.3.2 2.3', '暫停小於 2 週，直接') });
const M_ORAL9_FAIL = fz({ title: '短程處方治療失敗之評估', detail: '9 個月全口服處方：第 6 個月以後的痰液培養陽性；對處方中的藥物產生新增抗藥；因副作用導致處方中的藥物需要永久停用 → 需考慮短程處方治療失敗，轉換成個人化長程處方。', source: 'TW', cite: TW12('12.4.2', '9 個月全口服處方：第 6 個月以後的痰液培養陽性') });
const M_ORAL9_INJ = fz({ title: '治療初始可考慮加上針劑 1–2 週', detail: 'BDQ 在使用初期殺菌效果不佳，可考慮在全口服處方的治療初始加上針劑使用 1–2 週來強化處方的早期殺菌效果（由專家決定；懷孕者避免針劑）。', source: 'TW', cite: TW12('12.3.2 2.3', '可考慮在全口服處方的治療初始加上針劑') });
const M_ORAL9_WHO = fz({ title: '（WHO）處方組成之調整限制', detail: '不建議更動組成或各期長度；持續期中 pyrazinamide 與 ethambutol 僅可擇一停用；兩者以上不耐受或其他藥物提早停用時應更換處方。LZD 替換處方中 linezolid 不得低於建議劑量，前 2 個月無法耐受全劑量者改用含 ethionamide／prothionamide 之處方（FQ 敏感且未懷孕）或長程處方。治療中發現 FQ 抗藥必須更換處方。', source: 'WHO', cite: HB25('§5.1.3（p. 106–107）') });
const M_MOD9_WHO = fz({ title: '（WHO）修改版 9 個月處方之調整', detail: 'linezolid 600 mg 每日 16 週後減為 300 mg 每日或 600 mg 每週 3 次；提早減量或停用最好不早於第 9 週。因不良反應停用 pyrazinamide 或 linezolid 其中一種可考慮以其餘藥物續用；需停用超過一種藥物時應中止處方。治療中出現 FQ 或處方中其他藥物（pyrazinamide 除外）抗藥視為治療失敗。所有劑次須於 11 個月內完成；不常規延長療程。', source: 'WHO', cite: HB25('§5.2.2（p. 118–119）') });
const M_BDL_WHO = fz({ title: '（WHO）BDLLfxC 之調整', detail: 'linezolid 應至少使用前 2 個月（9 週），否則考慮其他處方；之後可停用而不必更換處方。bedaquiline、delamanid 或 clofazimine 永久停用則須更換處方。levofloxacin 不耐受時可以 clofazimine 取代並比照 FQ 抗藥以 BDLC 續治；不以 moxifloxacin 取代 levofloxacin。漏服超過 7 天（未滿 1 個月）須補足；24 週（或 36 週）劑次須於 7 個月（或 10 個月）內完成；中斷 4 週以上者此處方不足。QT 間期超過 500 ms 時暫停所有藥物。', source: 'WHO', cite: HB25('§4.2.3（p. 93–95, 99）') });
const M_STREAM_EXT = fz({ title: '加強期延長', detail: '若加強期痰液抹片陰轉延遲，可視情況延長加強期治療最多 8 週，持續期治療時間不變。', source: 'TW', cite: TW12('12.3.2 5.', '可視情況延長加強期治療最多 8 週') });
const M_LONG_LZD = fz({ title: 'LZD 往往無法全程使用', detail: '個人化長程處方需考慮 LZD 因副作用往往無法全程使用，導致療程後期有效藥物不足而需延長 BDQ 的使用時間。', source: 'TW', cite: TW12('12.3.5', 'LZD 因副作用往往無法全程使用，導致療程後期有效藥物不足而需延長 BDQ') });
const M_LONG_BDQ = fz({ title: 'BDQ 使用超過 6 個月', detail: 'BDQ 的使用時間通常為 6 個月；超過 6 個月 WHO 仍視為仿單外使用，在規則追蹤以評估治療成效與安全性的情況下可以被考慮。', source: 'TW', cite: TW12('12.3.2 1.2', '延長使用 BDQ 超過 6 個月是') });
const M_LONG_ADD = fz({ title: '加藥原則', detail: '治療反應不佳時，只加入一種新藥物企圖補強目前的處方是常見的錯誤（第四章）；處方調整前應與 TMTC 專家討論。', source: 'TW', cite: TW4('4.4') });
export const DR_MODIFICATIONS = table({
  BPALM: fz([fz({ title: '無法使用 MFX 或得知 FQ 抗藥', detail: '病患在開始治療後若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX，轉換成 BPaL 處方。（WHO GL26：重症肺結核之 pre-XDR-TB 改以 clofazimine 取代 moxifloxacin，成為 BPaLC；台灣指引未收載。）', source: 'TW', cite: TW12('12.3.2 3.3', '可以停掉 MFX，轉換') }), M_LZD9, M_LZD_REDUCE, M_BDQ_DAILY, M_FAIL_BPAL, M_LZD_WHO, M_WHO_INTERRUPT, M_WHO_NODOSEMOD]),
  BPAL: fz([M_LZD9, M_LZD_REDUCE, M_BDQ_DAILY, M_FAIL_BPAL, M_LZD_WHO, M_WHO_INTERRUPT, M_WHO_NODOSEMOD]),
  BPALC: fz([M_LZD_WHO, M_WHO_INTERRUPT, M_WHO_NODOSEMOD, fz({ title: '（WHO）療程長度與延長規則未明訂', detail: 'GL26 僅記載試驗中 BPaLC 為 24 週，未明訂延長規則；HB25 之漏服、linezolid 調整規則撰寫於 BPaLC 獲建議之前。須由專家決定。', source: 'WHO', cite: GL26('p. 91') })]),
  BDLLFXC: fz([M_BDL_WHO]),
  BLMZ: fz([M_MOD9_WHO]), BLLFXCZ: fz([M_MOD9_WHO]), BDLLFXZ: fz([M_MOD9_WHO]),
  ORAL9: fz([M_BDQ_GAP, M_ORAL9_FAIL, M_ORAL9_INJ, M_ORAL9_WHO]),
  ORAL9_LZD: fz([M_BDQ_GAP, M_ORAL9_FAIL, M_ORAL9_INJ, M_ORAL9_WHO]),
  LONG: fz([M_LONG_LZD, M_LONG_BDQ, M_LZD_REDUCE, M_LONG_ADD]),
  STREAM_ORAL: fz([M_STREAM_EXT]), STREAM_CONTROL: fz([M_STREAM_EXT]), STREAM_6M: fz([M_STREAM_EXT]),
  NEXT: fz([]), INDIA_PREXDR: fz([]),
});

/* ------------------------------------------------------------------ */
/* DR_LIMITATIONS：指引內部不一致、缺漏、WHO 未決事項、可得性未確認項，及本工具之處理     */
/* 代碼：A*／B*＝tw-spec §8；F*＝intl-spec §F；AV*＝availability.md §4；T*＝本工具之取捨 */
/* ------------------------------------------------------------------ */
const L = (code, topic, statement, handling, refs) => fz({ code, topic, statement, handling, refs: fz(refs) });
export const DR_LIMITATIONS = fz([
  L('A1', 'XDR 定義', '第十二章、第二章：pre-XDR（RR 或 MDR 加 FQ 抗藥）再加 LZD 或 BDQ 抗藥；第十三章（兒童）寫「同時對 INH、RMP、fluoroquinolone 類藥物抗藥，加上…」，依字面 RR-only 不算。', '分類一律採第十二章定義；兒童個案且 INH 非抗藥時於分類說明中提示第十三章寫法不同。', ['tw-spec A1', '[19:34]', '[09:77-78]', '[20:13-14]']),
  L('A2', 'poly-resistance 定義', '第十二、十三章「對一種以上」；第二章「對兩種或兩種以上」。', '本模組僅處理 RMP 抗藥之個案，不涉及此定義。', ['tw-spec A2']),
  L('A3', '藥物縮寫不一', 'Prothionamide＝PTO（第十二、十三章）＝TBN（第六章）；Amikacin＝AM＝AMK；terizidone＝TRD＝TZD。', '輸入代碼接受別名（TBN→PTO、AM→AMK、TZD→TRD），輸出一律使用第十二章縮寫。', ['tw-spec A3']),
  L('A4', 'LFX 成人劑量', '表 12-1：750–1000 mg/day，max 1500；第六章：500–1000 mg/day，通常 750；表 6-3：7.5–10 mg/kg，max 1000；STREAM 表：750/750/1000。', '長程與 9 個月處方以 WHO 體重分級定出實際劑量，並與表 12-1、第六章範圍比對；STREAM 處方用其專表。審核容許範圍為各來源之聯集，上限取表 12-1 之 1500 mg。', ['tw-spec A4', 'intl-spec B1']),
  L('A5', 'EMB 劑量與上限', '表 12-1 寫「15-25 mg/day, max: 1200 mg/day」（漏 /kg），腎功能「15 - 25mg tiw」；第六章 15（15–20）mg/kg、最大 1600 mg；兒童最大 1600 mg。', '將表 12-1 讀為 15–25 mg/kg/day；成人建議劑量不超過表 12-1 之 1200 mg（WHO ≥70 kg 分級之 1600 mg 與第六章上限 1600 mg 並列為另一來源之數值並加警示）。', ['tw-spec A5']),
  L('A6', 'MFX 劑量', '表 12-1：400 mg，「high dose (600-800mg/day)」未說明何時使用；表 6-3 註「800mg is recommended by WHO in 9-month MDR-TB regimen」；9 個月全口服處方正文未給劑量；STREAM 對照處方 400/600/800；BPaLM 400。', '除 STREAM 對照處方（用其專表）外一律輸出 400 mg（WHO 標準劑量列／表 12-1），並將高劑量數值列為另一來源；是否使用高劑量由專家決定。審核時 400–800 mg 之表列值皆不判為超量。', ['tw-spec A6', 'intl-spec B1 note c']),
  L('A7', 'PZA 體重分級與腎功能', '第六章 40–55 kg 1000 mg／56–75 kg 1500 mg／≥76 kg 2000 mg；STREAM <33／33–50／>50 kg；表 12-1 20–30 mg/kg。腎功能：表 12-1「25mg/kg tiw」，第六章「每次劑量不變」。', '腎功能不全以表 12-1 註 a（25 mg/kg 每週 3 次）為主，並列第六章寫法。', ['tw-spec A7']),
  L('A8', '針劑與腎功能', '表 12-1 註 a「AM / SM:避免使用」；第六章「一週 2-3 次…透析後使用」。', '腎功能不全（CCr <30 或透析）時不輸出 amikacin／streptomycin 劑量、不計入有效藥，並列第六章之調整方式（每週 2–3 次、透析後）供專家參考；審核判為不符合。kanamycin 於第十二章無腎功能敘述，依第六章並加警示。', ['tw-spec A8']),
  L('A9', '14 歲界線', '正文「14 歲以下兒童」（BPaLM/BPaL、Pa），表 12-3「< 14y/o」，STREAM「小於 14 歲」；恰 14 歲歸屬不明。WHO 為「14 歲以上適用」。', '未滿 14 歲排除；滿 14 歲（14≤年齡<15）放行並加註指引寫法與 WHO 之差異。', ['tw-spec A9', 'intl-spec A1']),
  L('A10', '表 12-3「適用 pre-XDR & XDR」之 BPaLM/BPaL＝「x/o」', '表格將 pre-XDR 與 XDR 併為一列；XDR 定義即對 LZD 或 BDQ 抗藥，正文只說 BPaL「可用於 pre-XDR-TB」。', '解讀為 BPaLM 不適用、BPaL 適用於 pre-XDR；XDR（LZD 或 BDQ 抗藥）一律排除 BPaL，僅個人化處方。', ['tw-spec A10']),
  L('A11', 'BPaL 延長或視為失敗', '12.3.2 4.1：第 4–6 個月仍有陽性痰培養可延長至 9 個月；12.4.2：第 4 個月痰液培養仍未陰轉需積極評估治療失敗。同一情境兩種處置，無判別準則。', '療程事件判定回傳「指引兩說並列」，不擇一；由專家決定。', ['tw-spec A11']),
  L('A12', '嚴重肺外結核定義', '9 個月處方：粟粒性、中樞神經、骨關節、心包膜；BPaLM/BPaL：粟粒性、中樞神經、骨關節；12.3.5「一般是指粟粒性結核及中樞神經結核病，而骨關節結核也常被包括在內」；兒童「淋巴結核以外的肺外結核」；STREAM／NeXT 未定義。', '各處方依其條文所列部位判定。STREAM 之心包膜結核、WHO 處方之心包膜結核（WHO 內部寫法不一）列為「需補充資料／專家確認」，不自動排除也不自動放行。「全身性（多器官）」比照 WHO 排除。', ['tw-spec A12', 'intl-spec A0–A2']),
  L('A13', '嚴重肺結核定義', '成人 9 個月處方「雙側空洞病灶」；兒童「雙側肺浸潤或有開洞性病灶」；第十三章（<15 歲）「胸部影像有空洞或兩側肺病變」；WHO 另有「廣泛肺實質破壞」。', '成人以雙側空洞判定台灣定義；WHO 之廣泛病灶另列一條。未滿 15 歲以空洞或兩側病變判定；15–17 歲適用何者不明，列為需專家確認。', ['tw-spec A13', 'tw-spec B19']),
  L('A14', '兒童劑量：表 13-2 與表 8-2 不一致', 'LFX、LZD、CFZ、CS、AMK、MPM、PTO、PAS 之 mg/kg 或頻次兩表不同。', '本模組之兒童比對一律用表 13-2（抗藥性專章）；實際給藥量依 WHO 體重分級，並與表 13-2 比對。', ['tw-spec A14']),
  L('A15', '兒童與成人 mg/kg 不同', 'CS、PZA、PAS、高劑量 INH、ETO/PTO 之兒童與成人 mg/kg 或上限不同。', '未滿 18 歲用表 13-2 之範圍與上限比對；18 歲以上用表 12-1。', ['tw-spec A15']),
  L('A16', 'BDQ／DLM 年齡', '第十二章（2024）「已不再有年齡下限」；第十三章（2019）「適用於六歲以上兒童」「適用於三歲以上兒童」，但表 13-1 仍把 DLM 列為 <3 歲可選藥。', '採第十二章「已無年齡下限」，劑量依 WHO 年齡×體重分級；未滿 6 歲用 BDQ、未滿 3 歲用 DLM 時加註第十三章之寫法。', ['tw-spec A16', 'intl-spec A6']),
  L('A17', 'BDQ／DLM 抗藥檢測', '第十三章稱 BDQ、DLM 無法做 DST；第十二章稱可菌株基因定序，BDQ 仍仰賴傳統藥敏。', '接受使用者輸入之 BDQ／DLM 藥敏結果；未知時不視為敏感，僅於有用藥史時標示效力不確定。', ['tw-spec A17']),
  L('A18', '第六章文字錯誤', 'LZD「請參閱第 12 章 12.7」（無此節）；申請單 Amikacin「250gm」。另：KM／AMK 腎功能不全之劑量，指引印刷為「15（12-15）mg/kg」；本工具所用之文字檔於換行處漏了連字號而成「1215」，此為文字擷取之瑕疵，並非指引之錯誤。', '不影響運算；KM／AMK 依印刷之 12–15 mg/kg，streptomycin 依 6.1.5 之 12–18 mg/kg。', ['tw-spec A18']),
  L('A19', 'STREAM 6 個月處方劑量表有一列無法歸屬', '「(加強期) Daily for first 14 days, then thrice weekly」因跨頁，無法判定屬 Isoniazid 或 Kanamycin。', '該處方標為「僅供參考」，不輸出 isoniazid 與 kanamycin 之劑量與頻率；必須請專家對照原文確認。', ['tw-spec A19', '[19:465-486]']),
  L('A20', 'NeXT 公式「TZD」與內文「terizidone (TRD)」', '縮寫不一致。', '視為 terizidone；該處方僅供參考、不輸出劑量。', ['tw-spec A20']),
  L('A21', '表 12-3 與正文不一致', '(a) 9 個月全口服 LZD(+)＝x，但正文允許 ETO→2 個月 LZD；(b) NeXT 嚴重肺結核＝o，正文未點名；(c) 9 個月全口服「懷孕/哺乳 o¶」，註與正文只談懷孕；(d) Long「Injectable (+) o」意指可含針劑。', '(a) 另列「LZD 替換」處方；(c) 哺乳婦女使用含 prothionamide 之 9 個月處方列為需注意（指引未明載），懷孕者僅 LZD 替換處方適用。', ['tw-spec A21']),
  L('A22', '第五章表 5-3 與第十二章', '表 5-3 仍列 KM、capreomycin、18 個月 EZQT 等舊式組合；第十二章不再建議 RR-TB 18 個月一線藥。', 'RMP 抗藥一律依第十二章；既有之一般處方模組已將 RMP 抗藥轉介。', ['tw-spec A22']),
  L('A23', 'LZD 血球門檻', '成人只有「起始時建議避免」門檻（Hb<8、PLT<75,000）；兒童有治療中「停用」門檻（Hb<10、PLT<75,000、lymphocyte<800、neutrophil<1500）。', '起始門檻用於資格判定；成人治療中之停藥／減量門檻指引未載，僅列 WHO 分級處置供參考。', ['tw-spec A23', 'intl-spec D3']),
  L('A24', '表 12-1 clavulanate', '只明寫 MPM 需合併 clavulanate；IPM-CLN 是否需要不明（兒童表 13-2 註 2 與 WHO 皆為兩者均需）。', 'meropenem 未併用 clavulanate 判為不符合；imipenem 未併用判為需注意並說明。', ['tw-spec A24', 'intl-spec A5 note g']),
  L('A25', 'PAS 劑量表述', '表 12-1：8–12 g/day；第六章：150 mg/kg，最多 12 g；供應規格 PAS 4 g。', '成人依 WHO 分級（4 g 每日 2 次；≥70 kg 4–6 g 每日 2 次）並與表 12-1 比對。', ['tw-spec A25']),
  L('A26', '療程長度', '兒童：輕症 9–12、嚴重 12–18 個月（第十三章）；表 8-1「12-24」月；成人長程 18–20 個月。', '長程處方輸出成人之 18–20 個月；未滿 18 歲時並列第十三章之療程並加警示，由專家決定。', ['tw-spec A26']),
  L('A27', 'STREAM 表體重邊界', '「< 33」「33 - 50」「> 50」：恰 50 kg 屬中欄；6 個月表 40、50 kg 重複出現在兩欄。', '對照與全口服處方：依原表，50 kg 屬中欄。6 個月表於 40、50 kg 兩欄重疊：兩欄數值相同者照列；不同者不擇一，兩個數值並列，由專家決定。', ['tw-spec A27']),
  L('A28', '9 個月處方加強期延長之依據', '延長用「痰塗」；失敗用「痰液培養」（第 6 個月以後）；STREAM 用「痰液抹片陰轉延遲…最多 8 週」。', '療程事件分別以塗片（延長）與培養（失敗評估）判定。', ['tw-spec A28']),
  L('A29', '表 13-1「*」無圖例', '推定為「DST 敏感才可用」，原文未明寫。', '僅轉述表 13-1 之文字版建議，不解讀「*」。', ['tw-spec A29']),
  L('A30', '第十三章 QTc 門檻兩種寫法', '正文「QTcF＞500 msec，相關藥物應立即停用」；表 13-3 另加「較原先增加>60 msec 且有症狀」。', '僅以 QTcF >500 ms 判定；成人門檻台灣指引未載，引用 WHO。', ['tw-spec A30', 'intl-spec C3']),
  L('B1', '9 個月全口服、NeXT、印度處方無專屬劑量表', '9 個月處方之 Hh、MFX、PTO、CFZ、EMB、PZA 劑量，指引未授權類推 STREAM 表。', '9 個月處方以 WHO Annex 4 體重分級定劑量（標示 WHO）；NeXT、印度處方僅供參考、不輸出劑量。', ['tw-spec B1']),
  L('B2', '成人 QTc 門檻', '成人 QTc 停藥／恢復門檻、基線排除條件台灣指引未載；心電圖頻率僅見表 6-5 補充說明（每月）。', '引用 WHO（QTcF >500 ms 強烈注意／停藥），標示為補充參考。', ['tw-spec B2', 'intl-spec C3']),
  L('B3', '新藥之腎／肝劑量調整', 'BDQ、LZD、CFZ、DLM、Pa 之腎、肝劑量調整台灣指引未載。', '逐藥引用 WHO Annex 1 原文並標示；「資料不足」者照原文提示，不自行調整。肝功能不全僅提示、不調整。', ['tw-spec B3', 'intl-spec C1–C2']),
  L('B4', '懷孕／哺乳安全性', 'BDQ、LZD、CFZ、DLM、carbapenem 之懷孕／哺乳安全性，及懷孕時 FQ 可否使用，台灣指引未載。', '逐藥引用 WHO Annex 1 原文並標示 WHO。', ['tw-spec B4', 'intl-spec C5']),
  L('B5', 'BDQ 交互作用之處置', '台灣指引只述 efavirenz、ritonavir、azole 對 BDQ 濃度之影響，未給處置。', '以台灣指引為警示依據，處置（避免併用、改用嵌入酶抑制劑、加密心電圖）引用 WHO 並標示。', ['tw-spec B5', 'intl-spec C4']),
  L('B6', '漏服／中斷補服規則', '除 BDQ 一段外，DR-TB 各處方之漏服補足、累計中斷上限、重啟條件台灣指引未載。', '療程事件僅引用 WHO 之明文規則並標示；其餘回覆「指引未規定」。', ['tw-spec B6', 'intl-spec A1–A4']),
  L('B7', 'BDQ 補服規則之邊界與適用範圍', '恰 2 週／8 週、loading 期內中斷、再 loading 之劑量、每日給藥方案、是否適用 BPaL(M)／長程處方，皆未載。', '恰 2 週（14 天）、8 週（56 天）回覆「指引未定義邊界」；規則僅寫於 9 個月全口服處方，其他處方回覆「指引未明載是否適用」並列出原文。', ['tw-spec B7']),
  L('B8', 'LZD 治療中調整', '成人治療中減量／暫停之客觀門檻、9 週後永久停用之處理、300 mg 可否持續、1200 mg 適用情境，台灣指引未載。', '9 週後之處置僅列 WHO 規則；審核時 300 mg（第 9 週之後）列為資訊、>600 mg 至 1200 mg 列為需注意。', ['tw-spec B8']),
  L('B9', '長程處方之組成細節', 'Group C 選藥順序、各藥最短使用期間、何時可減藥、「有效藥」判定，指引僅零散敘述。', '不自動挑選 Group C；有效藥判定規則寫明於決策邏輯（藥敏抗藥、不耐受、禁忌不計；曾用藥且藥敏未知、交叉抗藥、未證實敏感之 PZA／針劑列為效力不確定而不計）。', ['tw-spec B9', 'intl-spec A5']),
  L('B10', 'XDR-TB 之療程與藥數', 'XDR 之療程長度、最少藥數、「其他新藥」所指，指引未載。', 'XDR 一律由專家選藥，不輸出療程長度。', ['tw-spec B10']),
  L('B11', 'BPaL(M) 之其他條件', '起始即已知 FQ 抗藥可否用 BPaLM、轉 BPaL 後療程計算、先前用藥史排除條件，台灣指引未載。', 'FQ 抗藥者 BPaLM 判為不適用（表 12-3、正文轉 BPaL）；用藥史條件引用 WHO（標示）；轉換後療程起算引用 WHO。', ['tw-spec B11', 'intl-spec A1']),
  L('B12', '非嚴重型肺外結核使用短程處方', '成人淋巴、肋膜等非嚴重肺外結核使用短程處方之條件與療程，台灣指引未載。', '不排除；提示指引未明載。', ['tw-spec B12']),
  L('B13', '老人劑量', '除針劑（>60 歲）外無高齡調整。', '成人 >60 歲或 <50 kg 之針劑依第六章改為 10 mg/kg（上限 750 mg），並列表 12-1 之 15 mg/kg。', ['tw-spec B13']),
  L('B14', '低體重成人與肥胖者', '表 12-1 無體重分級；BPaL/BPaLM 無體重調整。', '固定劑量藥物照台灣表列值輸出；WHO 體重分級值不同時並列並加警示。', ['tw-spec B14']),
  L('B15', 'DLM 成人給藥頻次與期間', '表 12-1 只寫「200mg daily」。', '長程處方輸出每日總量 200 mg，分次依 WHO Annex 4（100 mg 每日 2 次）並註明；BDLLfxC 依 HB25 §4.2.2。', ['tw-spec B15', 'intl-spec F3-4']),
  L('B16', '台灣無藥之取得管道與劑型', 'ETO（明載無）、capreomycin、imipenem、amoxicillin-clavulanate（公費清單未列）；CFZ 僅 100 mg、DLM 僅 50 mg 等規格之分劑做法未載。', '依 availability.md 標示可得性與取得管道；湊不出台灣劑型者標示需調配。', ['tw-spec B16', 'availability §2']),
  L('B17', 'pyridoxine 劑量', '成人高劑量 INH、LZD 之 pyridoxine 劑量未載（CS 為 50 mg/250 mg；PTO 100 mg/day；兒童高劑量 INH 12.5/25 mg）。', '僅列出指引有明文者。', ['tw-spec B17']),
  L('B18', '體重改變與取整', '治療中體重改變是否重新分級、劑量取整規則，指引未載。', '取整規則為本工具慣例（見決策邏輯「劑量取整」）；體重改變時請重新計算。', ['tw-spec B18']),
  L('B19', '14–17 歲青少年', '第十二章依 ≥14 歲可用 BPaL(M)／STREAM；第十三章（<18 歲）未提短程處方。', '依第十二章放行並提示；嚴重度定義於 15–17 歲列為需專家確認。', ['tw-spec B19']),
  L('B20', '非 RR 之多種抗藥', '第十二章無專屬處方。', '不在本模組範圍（RMP 非抗藥者拒絕並指向一般處方）。', ['tw-spec B20']),
  L('F1', '未能查證之國際文件', 'ATS/CDC/ERS/IDSA 2019 與 2025 指引全文、WHO 2026 操作手冊未能取得。', '本模組不引用任何 ATS/CDC 數值；WHO 2026 新增項目（BPaLC、依嚴重度選擇）之操作細節僅有 GL26「implementation considerations」。', ['intl-spec F1']),
  L('F2', '僅憑記憶之項目', 'intl-spec F2 所列項目未經查證。', '一律不使用。', ['intl-spec F2']),
  L('F3-1', 'BPaLC 療程與延長', 'GL26 僅記載試驗 24 週，無延長規則。', '療程輸出 24–26 週並註明未明訂，不輸出延長規則。', ['intl-spec F3-1']),
  L('F3-2', 'BPaLC 之 LZD／漏服規則', 'HB25 Table 2.4.2 撰寫於 BPaLC 獲建議之前。', '列出 BPaLM/BPaL 之規則並註明是否適用未明載。', ['intl-spec F3-2']),
  L('F3-3', '重症 pre-XDR 而不適用 Pa 者', 'GL26 僅餘個人化長程處方。', 'BDLC 於重症判為不適用；BPaLC 依年齡／懷孕條件判定。', ['intl-spec F3-3']),
  L('F3-4', 'delamanid 成人給法', '100 mg 每日 2 次 8 週後 200 mg 每日 1 次（HB25 §4.2.2）；100 mg 每日 2 次全程（Annex 4）；「200 mg daily」（Annex 1）。', 'BDLLfxC 依 §4.2.2；其餘依 Annex 4；另一寫法並列。', ['intl-spec F3-4']),
  L('F3-5', 'levofloxacin 腎功能門檻', 'CCr <30 或 <50 mL/min（HB25 兩處皆有）。', '以台灣指引 CCr <30 為準；提示 WHO 另有 <50 之寫法。', ['intl-spec F3-5']),
  L('F3-6', 'linezolid 30–<46 kg', '標準列 300–450 mg；修改版 9 個月處方之替代列為 600 mg。', '修改版 9 個月處方用替代列，並列標準列數值與警示；其餘 WHO 處方用標準列。', ['intl-spec F3-6']),
  L('F3-7', 'BDLLfxC 總週數', '24/36 週（試驗）或 26/39 週（HB25 註 13 允許之標準化）。', '輸出 24–36 週並註明。', ['intl-spec F3-7']),
  L('F3-8', '例行每月心電圖', 'HB25 Table 2.9.2 為有條件；bedaquiline 專頁為「理想上每月」。', '以台灣表 6-5 補充說明（至少每月）為準。', ['intl-spec F3-8']),
  L('F3-9', '修改版 9 個月處方之用藥史例外', '建議備註排除 pyrazinamide 與 fluoroquinolone；HB25 §5.2.1 只排除 pyrazinamide。', '該處方本即要求 FQ 敏感；FQ 有用藥史者須藥敏證實敏感。', ['intl-spec F3-9']),
  L('F3-10', '高劑量 isoniazid 成人範圍', '「10–15 mg/kg」（Annex 1）與「15–20 mg/kg」（HB25 p. 112）；Annex 4 為固定分級。', '依 Annex 4 分級輸出；並列台灣 STREAM 表數值。', ['intl-spec F3-10']),
  L('F3-11', 'Annex 4 三處欄界與 HCV 交互作用表', '原規格標為低信心。', '三處欄界（pretomanid、carbapenem、linezolid 替代列 24–<30 kg）已對 PDF 頁面影像重讀並確認；HCV 直接作用抗病毒藥交互作用表未採用。', ['intl-spec B6', 'intl-spec F3-11']),
  L('AV-1', 'PAS 是否仍可取得', '表 6-5 列為限 TMTC 之專案進口藥，但疾管署供應清單（2025/10/29）未列。', '標示「可得性不確定，請向 TMTC／疾管署確認」。', ['availability §4-1']),
  L('AV-2', '藥證未確認', 'LFX、MFX、CS、SM、AMK、MPM、IPM-CLN、EMB、PZA、INH 之藥證未於研究時查證；BDQ、LZD 之藥證字號僅來自搜尋結果。', '可得性以指引表 6-5 與疾管署供應清單為準，並標示信心等級。', ['availability §4-2']),
  L('AV-3', 'bedaquiline 20 mg', '是否為可分散／有刻痕之兒童劑型未確認。', '以 20 mg 錠計算顆數並註明劑型未確認。', ['availability §4-3']),
  L('AV-4', 'delamanid 50 mg 劑型', '指引稱「50mg 顆粒劑型剝半後應於 12 小時內服用」；國際上 50 mg 為膜衣錠，另有 25 mg 可分散錠。', '允許 50 mg 剝半（依表 13-2 註 1）並轉述 12 小時內服用。', ['availability §4-4']),
  L('AV-5', 'INH 300 mg', '指引限潛伏結核感染使用。', '高劑量 INH 以 100 mg 錠計算顆數。', ['availability §4-5']),
  L('AV-6', 'imipenem-cilastatin 之經費來源', '不在表 6-5。', '標示可得性不確定。', ['availability §4-6']),
  L('AV-7', 'linezolid 於非 TMTC 醫院', '表 6-5 僅述 TMTC 自購。', '標示限 TMTC。', ['availability §4-7']),
  L('AV-8', '疾管署工作手冊第十章與申請表', '未能讀取。', '未引用。', ['availability §4-8']),
  L('AV-9', 'capreomycin', '現行清單未列，未確認是否正式停供。', '不提供此藥；WHO 亦不建議。', ['availability §4-9']),
  L('AV-10', 'ethionamide', '指引稱國內沒有；指引日期早於今日。', '以 prothionamide 取代；輸入 ETO 時提示。', ['availability §4-10']),
  L('T1', '年齡界線以外之未知輸入', '藥敏、嚴重度、用藥史、檢驗值未提供時無法判定資格。', '未提供一律視為未知：來源列為前提之條件（例如 9 個月處方須先排除 FQ 抗藥）未知時，該處方列為「需補充資料」；用藥史、檢驗值、BDQ／LZD 藥敏未知者列為「未知，開立前請確認」，不阻擋但也不當成正常。', ['DESIGN §2–§3']),
  L('T2', '台灣與 WHO 劑量不同時之取捨', '同一藥物兩來源數值不同。', '台灣指引有明列者以台灣為主並列 WHO；只有範圍者以 WHO 體重分級為實際劑量，落在台灣範圍外時並列並警示；超過台灣表列上限時改取台灣上限。', ['DESIGN §3.2']),
  L('T3', '嚴重肺結核之 pre-XDR-TB 使用 BPaL', '台灣指引（依 WHO 2022）BPaL 可用於 pre-XDR-TB，未分嚴重度；WHO GL26（2026）建議重症改用 BPaLC。', 'BPaL 不因此排除，列為需注意並警示；另列 BPaLC（標示 WHO）。', ['[19:234]', 'intl-spec A1']),
  L('T4', '臨床研究處方不列入建議順序', 'STREAM、NeXT、印度處方為指引列舉之已發表臨床研究處方，非建議處方。', '列於選項中供參考，但不列入建議順序。', ['[19:259-260]']),
  L('T5', '建議順序之來源', '台灣指引未明文排序各處方。', '順序採 WHO HB25 §3.4（6 個月優於 9 個月優於長程），同一層級內台灣指引收載者在前；結果中註明此排序來自 WHO。', ['intl-spec A0']),
  L('T6', 'LZD 起始避免條件之強度', '台灣指引「建議避免使用含有 LZD 的處方」；WHO 視為相對排除。', '符合台灣門檻者判為不適用（取較保守者）並註明 WHO 之寫法；僅符合 WHO 另列門檻者於 BPaL 類列為需注意。', ['[19:590-593]', 'intl-spec A1']),
  L('T8', '兒童之 BMI 門檻', '「BMI<17 建議避免含 LZD 之處方」為成人數值；指引未提供兒童之 BMI 門檻。', '僅對 18 歲以上判定；未滿 18 歲以資訊提示，不據以排除。', ['[19:590-593]']),
  L('T9', '腎功能不全與處方適用狀態', '短程處方用於肝腎功能受損者欠缺證據（表 12-3 註）。', '腎功能不全不改變處方之適用狀態，僅調整劑量、列出原文並提示；長程處方中 amikacin／streptomycin 依表 12-1 註 a 視為不可用，並列第六章之替代給法。', ['[19:967-970]', 'tw-spec A8']),
  L('T10', '療程事件之涵蓋範圍', '台灣指引僅對少數療程事件有明文。', '無明文者一律回覆「未涵蓋」；兩處條文並存而無判別準則者回覆「需專家決定」並列出兩者。', ['tw-spec §4', 'tw-spec A11']),
  L('V1', 'BPaLM／BPaL 漏服補足之寫法（WHO 2026 指引內部不一致）', 'HB25 與 GL26 p. 90：中斷超過 7 天者須延長療程補足。GL26 p. 91 另寫：連續中斷 2 週以內、非連續漏服累計 4 週以內者「should be made up and added to the treatment duration」，未設 7 天之下限。', '療程事件之判定依 HB25 之「超過 7 天」規則，並於結果中列出 GL26 p. 91 之寫法；7 天以內是否補足由專家決定。', ['GL26 p. 90–91', 'HB25 Table 2.4.2']),
  L('V2', 'WHO 重症定義之分子檢測等同結果', 'GL26 之重症定義除空洞與塗片分級外，另接受「WHO 建議之分子檢測之等同結果」（equivalent result on WHO-recommended molecular tests）。', '本工具僅以空洞與痰塗片分級判定 WHO 之重症；分子檢測之半定量結果未納入，須由使用者自行對照。', ['GL26 p. 55–56, 87–88']),
  L('V3', 'pretomanid 用於體重未滿 30 kg', 'WHO Annex 4 之 pretomanid 僅自 30 kg 之體重分級起列有劑量，且同表 linezolid 於未滿 36 kg 為 300 mg；台灣表 12-2 為固定劑量，未設體重下限。無任何來源明文排除未滿 30 kg 者。', '14 歲以上而未滿 30 kg 者，含 pretomanid 之處方不自動排除，但以「需注意」之條件與警示標明：無來源提供此體重之 pretomanid 劑量，須由專家決定。', ['HB25 Annex 4 Table A4.2', '表 12-2']),
  L('V4', 'linezolid 16–<24 kg 之替代取量', 'WHO Annex 4 註 e：此體重分級以 600 mg 錠或 150 mg 可分散錠給藥時，mg/kg 超過 10–12，可改給 1.5 顆可分散錠或取 600 mg 錠溶液 4 mL。', '主要劑量仍為表列值；註 e 之替代取量列於該劑量行之另一來源數值。', ['HB25 Annex 4 Table A4.2 註 e']),
  L('V5', 'delamanid 早晚劑量不同之表示', 'WHO Annex 4 於 16–<30 kg 為早 50 mg、晚 25 mg。', '頻率代碼為 am_pm；doseMg 為早上劑量，每日總量見 dailyMg 與 split。處方檢核以每日總量比對。', ['HB25 Annex 4 Table A4.2']),
  L('T7', '月與週之換算', '台灣指引以月計，WHO 以週計。', '每 3 個月以 13 週換算（與 WHO「6 個月＝26 週、9 個月＝39 週」一致），四捨五入至整週。', ['intl-spec A1–A2']),
]);
