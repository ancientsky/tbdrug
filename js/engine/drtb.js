// 抗藥性結核病（RR/MDR/pre-XDR/XDR）處方建議、處方檢核與療程事件。
// 契約：docs/mdr/DESIGN.md。資料（劑量表、處方定義、可得性、限制清單）全部在 drtb-data.js，本檔只有邏輯。
// 原則：台灣指引優先；指引未載或僅給範圍者引用 WHO 並標示；不替專家做指引未授權之選擇；輸入無效不輸出任何劑量。
import { table, lookup } from './drugs.js';
import { RULES } from './rules.js';
import { normalizePatient, failure, fire, alert, echo, isNum, round1 } from './util.js';
import * as D from './drtb-data.js';

const { TW12, TW13, TW6, TW4, HB25, GL26, TOOLC, WHO_NOTE, ATS_NOTE } = D;
const E = (field, message, code = 'INVALID_INPUT') => ({ field, code, message });
const A = (level, code, title, detail, c, ruleId) => alert(level, code, title, detail, c, RULES[ruleId].source, ruleId);
const uniq = (a) => [...new Set(a)];
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

/* ------------------------------------------------------------------ */
/* 標籤與供畫面使用之清單                                                */
/* ------------------------------------------------------------------ */
export const DR_SITE_LABEL = table({
  pulmonary: '肺結核', ep_other: '其他肺外結核', lymph: '淋巴結核', pleural: '肋膜結核', cns: '中樞神經結核', bone_joint: '骨關節結核',
  miliary: '粟粒性結核', pericardial: '心包膜結核', disseminated: '全身性（多器官）結核',
});
export const DR_STATUS_LABEL = table({ eligible: '適用', excluded: '不適用', needs_info: '需補充資料或專家確認', reference_only: '僅供參考' });
export const DR_RESULT_LABEL = table({ pass: '符合', fail: '不符', unknown: '未知', caution: '需注意' });
export const DR_VERDICT_LABEL = table({ pass: '逐項比對相符', caution: '需注意', fail: '不符合指引' });
export const DR_OUTCOME_LABEL = table({ continue: '可繼續原處方', modify: '調整處方', stop_regimen: '中止此處方並更換', needs_expert: '需專家決定', not_covered: '指引未規定' });
export const DR_AVAIL_LABEL = table({ licensed: '一般藥品', public: '疾管署公費藥', project_import: '專案進口公費藥', tmtc_self_purchase: 'TMTC 團隊醫院自購', not_in_taiwan: '台灣沒有', uncertain: '可得性未確認' });
export const DR_SMEAR_GRADES = Object.freeze(['neg', 'scanty', '1+', '2+', '3+', 'unknown']);
export const DR_EVENT_TYPES = Object.freeze(['bdq_interruption', 'lzd_permanent_stop', 'lzd_dose_reduction', 'fq_resistance_found', 'mfx_intolerant', 'smear_positive', 'culture_positive', 'missed_doses', 'drug_permanent_stop', 'new_resistance', 'pregnancy', 'drug_interruption']);
export const DR_EVENT_ALIASES = Object.freeze({ fq_resistance: 'fq_resistance_found' });
const ep = (key, label, type, extra = {}) => Object.freeze({ key, label, type, required: true, ...extra });
const EP_DAYS = ep('days', '天數', 'number', { min: 1, max: 730, unit: '天' }), EP_WEEK = ep('week', '治療週次', 'number', { min: 1, max: 160, unit: '週' }), EP_MONTH = ep('month', '治療月份', 'number', { min: 1, max: 30, unit: '個月' }), EP_DRUG = ep('drug', '藥物', 'drug');
/** 療程事件之標籤與參數規格（供畫面產生表單；min／max 即引擎之驗證範圍） */
export const DR_EVENT_TYPE_LABELS = Object.freeze({
  bdq_interruption: Object.freeze({ label: 'bedaquiline 中斷', params: Object.freeze([EP_DAYS, ep('duringLoading', '於 loading 期間（前 2 週）內中斷', 'boolean', { required: false })]) }),
  drug_interruption: Object.freeze({ label: '藥物中斷（指定藥物）', params: Object.freeze([EP_DRUG, EP_DAYS]) }),
  missed_doses: Object.freeze({ label: '整個處方漏服', params: Object.freeze([EP_DAYS]) }),
  lzd_permanent_stop: Object.freeze({ label: 'linezolid 永久停用', params: Object.freeze([EP_WEEK]) }),
  lzd_dose_reduction: Object.freeze({ label: 'linezolid 減量', params: Object.freeze([EP_WEEK, ep('doseMg', '減量後之每日劑量', 'number', { min: 1, max: 1200, unit: 'mg' })]) }),
  drug_permanent_stop: Object.freeze({ label: '藥物永久停用（指定藥物）', params: Object.freeze([EP_DRUG, ep('week', '治療週次（linezolid 時填寫）', 'number', { min: 1, max: 160, unit: '週', required: false })]) }),
  fq_resistance_found: Object.freeze({ label: '治療中得知 fluoroquinolone 抗藥', params: Object.freeze([]) }),
  mfx_intolerant: Object.freeze({ label: '無法使用 moxifloxacin', params: Object.freeze([]) }),
  new_resistance: Object.freeze({ label: '治療中得知新增抗藥', params: Object.freeze([EP_DRUG]) }),
  smear_positive: Object.freeze({ label: '痰塗片仍為陽性', params: Object.freeze([EP_MONTH]) }),
  culture_positive: Object.freeze({ label: '痰培養仍為陽性', params: Object.freeze([EP_MONTH]) }),
  pregnancy: Object.freeze({ label: '治療中懷孕', params: Object.freeze([]) }),
});
const GROUP_LABEL = table({ A: 'Group A', B: 'Group B', C: 'Group C', other: '其他', adjunct: '輔助用藥' });
export const DR_DRUG_LIST = Object.freeze(D.DR_DRUG_CODES.map((c) => Object.freeze({ code: c, name: D.DR_DRUGS[c].name, group: D.DR_DRUGS[c].group, groupLabel: GROUP_LABEL[D.DR_DRUGS[c].group], route: D.DR_DRUGS[c].route, strengths: D.DR_AVAILABILITY[c].strengths, availability: D.DR_AVAILABILITY[c].status })));
const TMTC_QUALIFIER = '抗藥性結核病處方應由 TMTC 團隊決定；本結果僅為逐項比對';
const TMTC_NOTE = '抗藥性結核病個案應轉介並納入疾管署指定之抗藥性結核病醫療照護體系（TMTC）；bedaquiline、pretomanid、delamanid、clofazimine、linezolid 等藥物限 TMTC 團隊申請或使用。本工具僅輔助 TMTC 專家與公衛人員逐項比對，不取代轉介與專家決定。';
export const DR_TMTC_NOTE = TMTC_NOTE;
/** 併用藥物之標籤（dr.comeds 之鍵） */
export const DR_COMED_LABELS = Object.freeze({ efavirenz: 'efavirenz', ritonavirOrCobi: '含 ritonavir 或 cobicistat 之藥物', azole: 'azole 類抗黴菌藥', ssriOrMaoi: 'SSRI 或 MAOI', otherQtDrugs: '其他延長 QT 之藥物', cyp3aInducer: '其他 CYP3A 誘導劑' });
/** 曾使用 1 個月以上須填報之藥物（dr.priorExposure 之鍵；fq 代表 levofloxacin 與 moxifloxacin） */
export const DR_PRIOR_EXPOSURE_DRUGS = Object.freeze([Object.freeze({ key: 'fq', label: 'fluoroquinolone（levofloxacin 或 moxifloxacin）' }), ...D.DR_DRUG_CODES.filter((c) => !['LFX', 'MFX', 'AMX_CLV'].includes(c)).map((c) => Object.freeze({ key: c, label: D.DR_DRUGS[c].name }))]);
const TMTC_CITE = TW6('表 6-5', 'bedaquiline 100mg，限納入TMTC計畫之個案申請');
const nm = (d) => D.DR_DRUGS[d].name;
const fl = (f) => D.DR_FREQ_LABEL[f];

/** 藥物代碼正規化：不分大小寫，接受別名；無法辨識回傳 null */
export function normalizeDrDrugCode(code) {
  if (typeof code !== 'string') return null;
  const u = code.trim().toUpperCase().replace(/[\s-]/g, '');
  const alias = lookup(D.DR_DRUG_ALIASES, u);
  if (alias) return alias;
  return D.DR_DRUG_CODES.find((c) => c.toUpperCase() === u || c.toUpperCase().replace('_', '') === u) || null;
}

/* ------------------------------------------------------------------ */
/* 輸入正規化                                                           */
/* ------------------------------------------------------------------ */
const COMED_KEYS = ['efavirenz', 'ritonavirOrCobi', 'azole', 'ssriOrMaoi', 'otherQtDrugs', 'cyp3aInducer'];
/** 輸入值之驗證範圍（供畫面設定欄位上下限；與引擎之驗證相同） */
export const DR_INPUT_BOUNDS = Object.freeze({
  labs: Object.freeze({ hb: Object.freeze({ min: 1, max: 25, unit: 'g/dL', label: '血色素' }), plt: Object.freeze({ min: 1, max: 2000, unit: '×10^3/µL', label: '血小板' }), anc: Object.freeze({ min: 0, max: 100000, unit: '/µL', label: '嗜中性球' }), qtcMs: Object.freeze({ min: 200, max: 800, unit: 'ms', label: 'QTcF' }), altUln: Object.freeze({ min: 0, max: 200, unit: '倍（正常上限）', label: 'ALT' }) }),
  heightCm: Object.freeze({ min: 30, max: 250, unit: '公分', label: '身高' }),
  neuropathyGrade: Object.freeze({ min: 0, max: 4, label: '周邊神經病變分級' }),
  rx: Object.freeze({ doseMg: Object.freeze({ min: 0, max: 20000, exclusiveMin: true, unit: 'mg' }), weekOfTreatment: Object.freeze({ min: 1, max: 160, unit: '週' }), plannedTotalWeeks: Object.freeze({ min: 1, max: 250, unit: '週' }), maxItems: 20 }),
  event: Object.freeze({ days: Object.freeze({ min: 1, max: 730, unit: '天' }), week: Object.freeze({ min: 1, max: 160, unit: '週' }), month: Object.freeze({ min: 1, max: 30, unit: '個月' }), doseMg: Object.freeze({ min: 1, max: 1200, unit: 'mg' }) }),
});
const LAB_BOUNDS = { hb: [1, 25, '血色素（g/dL）'], plt: [1, 2000, '血小板（×10^3/µL）'], anc: [0, 100000, '嗜中性球（/µL）'], qtcMs: [200, 800, 'QTcF（ms）'], altUln: [0, 200, 'ALT（正常上限之倍數）'] };
function tri(v, field, label, errors) { if (v == null) return null; if (typeof v !== 'boolean') { errors.push(E(field, `${label}需為 true 或 false（未知請留空）`)); return null; } return v; }

function normalizeDr(input) {
  const errors = [];
  if (input != null && !isObj(input)) return { ok: false, errors: [E('dr', '抗藥性結核病資料格式錯誤')] };
  const d = input || {};
  const dst = {}; for (const k of D.DR_DST_KEYS) dst[k] = 'U';
  if (d.dst != null) {
    if (!isObj(d.dst)) errors.push(E('dst', '藥敏資料格式錯誤'));
    else for (const k of Object.keys(d.dst)) {
      if (!D.DR_DST_KEYS.includes(k)) errors.push(E('dst', `不支援的藥敏項目：${echo(k)}（可用：${D.DR_DST_KEYS.join('、')}）`));
      else if (!['R', 'S', 'U'].includes(d.dst[k])) errors.push(E(`dst.${k}`, `${k} 藥敏需為 R（抗藥）、S（敏感）或 U（未知）`));
      else dst[k] = d.dst[k];
    }
  }
  const mol = d.rmpMolecular == null ? 'not_done' : d.rmpMolecular;
  if (!['resistant', 'sensitive', 'not_done'].includes(mol)) errors.push(E('rmpMolecular', 'RMP 分子檢測需為 resistant / sensitive / not_done'));
  const inhMutation = d.inhMutation == null ? 'unknown' : d.inhMutation;
  if (!['inhA', 'katG', 'both', 'none', 'unknown'].includes(inhMutation)) errors.push(E('inhMutation', 'INH 突變需為 inhA / katG / both / none / unknown'));
  const site = d.site == null ? 'pulmonary' : d.site;
  if (typeof site !== 'string' || !lookup(DR_SITE_LABEL, site)) errors.push(E('site', `部位需為 ${Object.keys(DR_SITE_LABEL).join(' / ')}`));
  const cavity0 = tri(d.cavity, 'cavity', '空洞', errors), bil = tri(d.bilateralCavities, 'bilateralCavities', '雙側空洞', errors), extensive = tri(d.extensive, 'extensive', '廣泛病灶', errors);
  if (cavity0 === false && bil === true) errors.push(E('bilateralCavities', '已標示無空洞，卻標示雙側空洞：請確認'));
  const cavity = bil === true ? true : cavity0;
  const smearGrade = d.smearGrade == null ? 'unknown' : d.smearGrade;
  if (!DR_SMEAR_GRADES.includes(smearGrade)) errors.push(E('smearGrade', `塗片分級需為 ${DR_SMEAR_GRADES.join(' / ')}`));
  const exposure = {}; let exposureGiven = false;
  if (d.priorExposure != null) {
    if (!isObj(d.priorExposure)) errors.push(E('priorExposure', '用藥史格式錯誤'));
    else {
      exposureGiven = true;
      for (const k of Object.keys(d.priorExposure)) {
        const v = d.priorExposure[k];
        const codes = typeof k === 'string' && k.toLowerCase() === 'fq' ? ['LFX', 'MFX'] : [normalizeDrDrugCode(k)];
        if (!codes[0]) { errors.push(E('priorExposure', `不支援的藥物代碼：${echo(k)}`)); continue; }
        if (typeof v !== 'boolean') { errors.push(E('priorExposure', `${echo(k)} 之用藥史需為 true 或 false`)); continue; }
        for (const c of codes) exposure[c] = v;
      }
    }
  }
  const priorFailure = tri(d.priorFailure, 'priorFailure', '最近一次 MDR 治療失敗', errors);
  const intolerant = []; const notes = [];
  if (d.intolerant != null) {
    if (!Array.isArray(d.intolerant) || d.intolerant.length > 30) errors.push(E('intolerant', '無法使用之藥物需為代碼陣列'));
    else for (const x of d.intolerant) { const c = normalizeDrDrugCode(x); if (!c) errors.push(E('intolerant', `不支援的藥物代碼：${echo(x)}`)); else { intolerant.push(c); if (typeof x === 'string' && x.trim().toUpperCase() === 'ETO') notes.push('ETO'); } }
  }
  const labs = { hb: null, plt: null, anc: null, qtcMs: null, altUln: null };
  if (d.labs != null) {
    if (!isObj(d.labs)) errors.push(E('labs', '檢驗值格式錯誤'));
    else for (const k of Object.keys(LAB_BOUNDS)) {
      const v = d.labs[k]; if (v == null) continue;
      const [lo, hi, label] = LAB_BOUNDS[k];
      if (!isNum(v) || v < lo || v > hi) errors.push(E(`labs.${k}`, `${label}需介於 ${lo}–${hi}`)); else labs[k] = v;
    }
  }
  let neuropathyGrade = null;
  if (d.neuropathyGrade != null) { if (![0, 1, 2, 3, 4].includes(d.neuropathyGrade)) errors.push(E('neuropathyGrade', '周邊神經病變分級需為 0–4')); else neuropathyGrade = d.neuropathyGrade; }
  const cardiacRisk = tri(d.cardiacRisk, 'cardiacRisk', '心臟病史', errors);
  const comeds = {}; for (const k of COMED_KEYS) comeds[k] = null;
  if (d.comeds != null) {
    if (!isObj(d.comeds)) errors.push(E('comeds', '併用藥物格式錯誤'));
    else for (const k of COMED_KEYS) comeds[k] = tri(d.comeds[k], `comeds.${k}`, '併用藥物', errors);
  }
  const rr = dst.rmp === 'R' || mol === 'resistant';
  return { ok: errors.length === 0, errors, rr, dr: { dst, rmpMolecular: mol, inhMutation, site, cavity, bilateralCavities: bil, extensive, smearGrade, exposure, exposureGiven, priorFailure, intolerant: uniq(intolerant), labs, neuropathyGrade, cardiacRisk, comeds, etoInput: notes.length > 0 } };
}

/** 共同前置：驗證病人與 dr；回傳 {fail} 或 {cx} */
function prepare(patient, dr) {
  const n = normalizePatient(patient);
  const errors = [...n.errors];
  let heightCm = null;
  const h = isObj(patient) ? patient.heightCm : null;
  if (h != null) { if (!isNum(h) || h < 30 || h > 250) errors.push(E('heightCm', '身高需介於 30–250 公分')); else heightCm = h; }
  const nd = normalizeDr(dr);
  errors.push(...nd.errors);
  if (errors.length) return { fail: failure(errors) };
  if (!nd.rr) {
    const f = failure([E('dst.rmp', '本模組僅適用於對 rifampin 抗藥（傳統藥敏為抗藥，或分子檢測為抗藥）之結核病；非 RMP 抗藥者請使用一般處方建議', 'NOT_RR')]);
    fire(f.trace, 'DR-NOT-RR', { dstRmp: nd.dr ? nd.dr.dst.rmp : 'U' }, '非 RMP 抗藥：不輸出抗藥性結核病處方');
    return { fail: f };
  }
  const p = n.patient, d = nd.dr;
  if (p.hiv.art === 'efv' && d.comeds.efavirenz == null) d.comeds.efavirenz = true;
  if (p.hiv.boosted && d.comeds.ritonavirOrCobi == null) d.comeds.ritonavirOrCobi = true;
  const bmiRaw = heightCm ? p.weightKg / ((heightCm / 100) ** 2) : null, bmi = bmiRaw == null ? null : round1(bmiRaw); // 與門檻比較用未四捨五入之值；bmi 僅供顯示
  const cx = { p, d, bmi, bmiRaw, heightCm, ageMonths: p.ageYears * 12, adult: p.ageYears >= 18, audit: false };
  cx.intol = new Set(d.intolerant);
  // cycloserine 與 terizidone 於表 12-1 為同一項（「cycloserine 或 terizidone」，同類藥物）：其一無法使用即兩者皆不可用
  cx.intolClass = new Set();
  if (cx.intol.has('CS') !== cx.intol.has('TRD')) { const other = cx.intol.has('CS') ? 'TRD' : 'CS'; cx.intol.add(other); cx.intolClass.add(other); }
  cx.dstOf = (drug) => { const k = D.DR_DRUGS[drug].dstKey; return k ? d.dst[k] : 'U'; };
  cx.exposed = (drug) => d.exposure[drug] === true;
  classify(cx);
  return { cx };
}

/* ------------------------------------------------------------------ */
/* 分類與嚴重度                                                          */
/* ------------------------------------------------------------------ */
const SMEAR_RANK = { neg: 0, scanty: 0, '1+': 1, '2+': 2, '3+': 3 };
function classify(cx) {
  const { d, p } = cx, s = d.dst;
  const fqR = s.fq === 'R', xdr = fqR && (s.bdq === 'R' || s.lzd === 'R');
  cx.cls = xdr ? 'XDR-TB' : fqR ? 'pre-XDR-TB' : s.inh === 'R' ? 'MDR-TB' : 'RR-TB';
  const notes = [];
  if (cx.cls === 'RR-TB') notes.push(s.inh === 'S' ? 'INH 藥敏為敏感：RR-TB，臨床上採與多重抗藥性結核病相同之處理方式。' : 'INH 藥敏未知：暫列 RR-TB，臨床上採與多重抗藥性結核病相同之處理方式；INH 結果通常較晚得知。');
  if (!fqR && (s.bdq === 'R' || s.lzd === 'R')) notes.push('對 bedaquiline 或 linezolid 抗藥，但未證實 fluoroquinolone 抗藥：依定義不屬 XDR-TB，惟含該藥之處方皆不適用。');
  if (s.fq === 'U') notes.push('fluoroquinolone 藥敏未知：無法判定是否為 pre-XDR-TB。');
  if (s.rmp === 'S' && d.rmpMolecular === 'resistant') notes.push('分子檢測為 RMP 抗藥而傳統藥敏為敏感：兩者不一致，指引建議轉抗藥性結核病醫療照護體系就醫照護；本模組以 RMP 抗藥處理。');
  if (s.rmp === 'R' && d.rmpMolecular === 'sensitive') notes.push('傳統藥敏為 RMP 抗藥而分子檢測為敏感：兩者不一致，不可逕視為敏感；本模組以 RMP 抗藥處理。');
  if (p.ageYears < 18) notes.push('分類依第十二章之定義；第十三章（兒童）對 XDR-TB 之寫法不同（須同時對 INH、RMP、fluoroquinolone 抗藥）。');
  cx.clsNote = notes.join('');
  // 嚴重度
  const age = p.ageYears;
  const adultSev = d.bilateralCavities == null && d.cavity === false ? false : d.bilateralCavities; // 無空洞即無雙側空洞
  //                     // 第十二章 12.3.2 2.2：雙側空洞病灶
  const anyTrue = d.cavity === true || d.extensive === true, allFalse = d.cavity === false && d.extensive === false;
  const childSev = anyTrue ? true : allFalse ? false : null; // 12.3.5 兒童：雙側肺浸潤或開洞性病灶；第十三章：空洞或兩側肺病變
  let severePtb, ptbBasis;
  if (age < 15) { severePtb = childSev; ptbBasis = '未滿 15 歲：有空洞或兩側（廣泛）肺病變即為嚴重'; }
  else if (age < 18) { severePtb = adultSev === childSev ? adultSev : (adultSev === true ? true : null); ptbBasis = '15–17 歲：成人定義（雙側空洞）與兒童定義（空洞或兩側病變）適用何者，指引未載；兩者結論不同時列為未知'; }
  else { severePtb = adultSev; ptbBasis = '成人：雙側空洞病灶'; }
  const severeEp = ['miliary', 'cns', 'bone_joint', 'disseminated'].includes(d.site);
  const rank = d.smearGrade === 'unknown' ? null : SMEAR_RANK[d.smearGrade];
  let whoSevere, basis;
  if (rank != null && rank >= 2) { whoSevere = true; basis = '塗片 2+ 以上'; }
  else if (d.cavity === true && rank != null && rank >= 1) { whoSevere = true; basis = '空洞且塗片 1+ 以上'; }
  else if (rank == null) { whoSevere = null; basis = '塗片分級未知，無法判定'; }
  else if (rank === 1 && d.cavity == null) { whoSevere = null; basis = '塗片 1+ 而有無空洞未知，無法判定'; }
  else { whoSevere = false; basis = '不符「空洞且塗片 1+ 以上，或塗片 2+ 以上」'; }
  const whoExt = age < 15 ? childSev : (d.bilateralCavities === true || d.extensive === true ? true : (d.bilateralCavities === false && d.extensive === false ? false : null));
  cx.sev = { tw: { severePtb, severeEp, basis: ptbBasis }, who: { severe: whoSevere, basis, extensive: whoExt } };
}

/* ------------------------------------------------------------------ */
/* 劑量：WHO 體重分級表讀取                                              */
/* ------------------------------------------------------------------ */
const FMAP = { od: 'daily', bd: 'bid', tid: 'tid', MF: 'biw', MWF: 'tiw', 'bd or tid': 'bid' };
const DAYS_TEXT = { MF: '週一、週五', MWF: '週一、三、五' };
const ROW = table(Object.fromEntries(D.WHO_A42.map((r) => [r.id, r])));
const bandIdx = (w) => D.WHO_A42_BANDS.findIndex(([lo, hi]) => w >= lo && w < hi);
function readCell(row, cell, ageMonths) {
  if (cell == null) return null;
  if (typeof cell === 'string') return null;
  if (typeof cell === 'number') return row.unit === 'g bd' ? { kind: 'simple', mg: cell * 1000, freq: 'bid' } : { kind: 'simple', mg: cell * row.unitMg, freq: 'daily' };
  if (cell.or) { const [a, b] = cell.or.map((x) => readCell(row, x, ageMonths)); return { ...a, altMg: b.mg }; }
  if (cell.byAge) { const e = cell.byAge.find((x) => ageMonths >= x.ageMonths[0] && ageMonths < x.ageMonths[1]); if (!e) return null; return readCell(row, 'load' in e ? { load: e.load, maint: e.maint } : { t: e.t, f: e.f }, ageMonths); }
  if ('load' in cell) { const mgOf = (x) => (typeof x === 'number' ? x * row.unitMg : round1(x.ml * row.mgPerMl)); return { kind: 'bdq', loadMg: mgOf(cell.load), maintMg: mgOf(cell.maint) }; }
  if ('am' in cell) return { kind: 'split', amMg: cell.am * row.unitMg, pmMg: cell.pm * row.unitMg };
  if ('firstWeeks' in cell && 'then' in cell) return { kind: 'lzalt', firstWeeks: cell.firstWeeks, mg: cell.t * row.unitMg, then: cell.then.map((x) => ({ mg: x.t * row.unitMg, freq: FMAP[x.f] })) };
  if ('firstWeeks' in cell) return { kind: 'bdqalt', firstWeeks: cell.firstWeeks, mg: cell.t * row.unitMg, thenMg: cell.thenT * row.unitMg };
  if ('mlRange' in cell) return { kind: 'simple', mg: cell.mlRange[0] * row.mgPerMl, altMg: cell.mlRange[1] * row.mgPerMl, freq: 'daily' };
  if ('ml' in cell) return { kind: 'simple', mg: round1(cell.ml * row.mgPerMl), freq: cell.f ? FMAP[cell.f] : 'daily' };
  const r = { kind: 'simple', mg: cell.t * row.unitMg, freq: FMAP[cell.f] || 'daily' };
  if (DAYS_TEXT[cell.f]) r.days = DAYS_TEXT[cell.f];
  if (cell.altT) { r.altMg = cell.altT * row.unitMg; r.altFreq = FMAP[cell.altF]; }
  return r;
}
/** 依體重（BDQ、DLM 另依年齡）取 WHO 表列值；無表列值回傳 null */
function whoDose(cx, drug, rows) {
  const bi = bandIdx(cx.p.weightKg); if (bi < 0) return null;
  for (const id of rows || D.WHO_A42_ROW_ORDER[drug] || []) {
    const row = ROW[id];
    if (row.minAgeYears && cx.p.ageYears < row.minAgeYears) continue;
    const c = readCell(row, row.cells[bi], cx.ageMonths);
    if (c) return { ...c, rowId: id, formulation: row.formulation, band: D.WHO_A42_BAND_LABELS[bi] };
  }
  return null;
}
function whoAltRows(cx, drug, mainMg) {
  const out = [];
  for (const id of lookup(D.WHO_A42_ALT_ROWS, drug) || []) { const c = whoDose(cx, drug, [id]); if (c && c.kind === 'simple' && c.mg !== mainMg && !out.some((x) => x.mg === c.mg)) out.push(c); }
  return out;
}

/** 以台灣現有規格湊出劑量（DR-DOSE-ROUND）：可剝半者以半顆為單位；湊不出回傳 null */
function twTablets(drug, mg) {
  const info = D.DR_DRUGS[drug], av = D.DR_AVAILABILITY[drug];
  if (info.injectable || !av.strengths.length || !isNum(mg) || mg <= 0) return null;
  const unit = drug === 'PAS' ? '包' : '顆', step = info.halfOk ? 0.5 : 1;
  const st = [...av.strengths].sort((a, b) => b - a);
  let best = null;
  for (const s of st) {
    const k = mg / s;
    if (k > 0 && k <= 8 && Math.abs(k / step - Math.round(k / step)) < 1e-9) { const cand = { strengthMg: s, count: k, text: `${s} mg × ${k} ${unit}` }; if (!best || (Number.isInteger(k) ? 0 : 1) * 100 + k < (Number.isInteger(best.count) ? 0 : 1) * 100 + best.count) best = cand; }
  }
  if (best) return best;
  if (st.length >= 2) for (let a = 1; a <= 6; a += 1) for (let b = 1; b <= 6; b += 1) if (Math.abs(st[0] * a + st[1] * b - mg) < 1e-9) return { strengthMg: st[0], count: a, text: `${st[0]} mg × ${a} ${unit} + ${st[1]} mg × ${b} ${unit}`, parts: [{ strengthMg: st[0], count: a }, { strengthMg: st[1], count: b }] };
  return null;
}
const floorTo = (x, step) => Math.floor(x / step + 1e-9) * step;

/* ------------------------------------------------------------------ */
/* 劑量行                                                                */
/* ------------------------------------------------------------------ */
function newLine(drug, role, extra = {}) {
  const av = D.DR_AVAILABILITY[drug];
  const availability = { status: av.status, statusLabel: DR_AVAIL_LABEL[av.status], tmtcOnly: av.tmtcOnly, strengths: [...av.strengths], note: av.note, confidence: av.confidence, cite: av.cite, licence: av.licence, licenceLabel: D.DR_LICENCE_LABEL[av.licence], licenceNos: av.licenceNos, licenceSummary: av.licenceSummary, nhi: av.nhi };
  if (av.access) availability.access = av.access;
  if (av.product) availability.product = av.product;
  if (av.cdc) availability.cdc = av.cdc;
  return { drug, name: nm(drug), role, doseMg: null, frequency: null, frequencyLabel: null, dailyMg: null, doseText: '', schedule: null, tablets: null, needsCompounding: false, basis: null, alt: [], renal: null, availability, warnings: [], ...extra };
}
function setDose(L, mg, freq, extraText = '') {
  L.doseMg = mg; L.frequency = freq; L.frequencyLabel = fl(freq);
  const f = D.DR_FREQ[freq];
  L.dailyMg = f.daysPerWeek === 7 ? mg * f.perDay : null;
  L.tablets = twTablets(L.drug, mg);
  L.needsCompounding = !D.DR_DRUGS[L.drug].injectable && !L.tablets;
  L.doseText = `${mg} mg ${fl(freq)}${extraText}`;
}
function noDose(cx, T, L, reason, basis) {
  L.doseMg = null; L.dailyMg = null; L.tablets = null; L.needsCompounding = false; L.schedule = null; L.noDoseReason = reason;
  L.doseText = `不輸出劑量：${reason}`;
  if (basis) L.basis = basis; else if (!L.basis) L.basis = { source: 'TOOL', cite: TOOLC('不輸出劑量之情況'), rangeText: reason };
  fire(T, 'DR-DOSE-NONE', { drug: L.drug }, `${nm(L.drug)}：不輸出劑量（${reason}）`);
  L.warnings.push(A('info', 'DR_NO_DOSE', `${nm(L.drug)}：未輸出劑量`, `${reason}。請由專家決定。`, TOOLC('不輸出劑量之情況'), 'DR-DOSE-NONE'));
  return L;
}
const altEntry = (source, doseMg, frequency, c, note) => ({ source, doseMg, frequency, frequencyLabel: frequency ? fl(frequency) : null, cite: c, note });
function conflictWarn(T, L, detail, c) {
  fire(T, 'DR-DOSE-CONFLICT', { drug: L.drug }, detail);
  L.warnings.push(A('warning', 'DR_DOSE_SOURCES_DIFFER', `${nm(L.drug)}：台灣指引與 WHO 之劑量不同`, detail, c, 'DR-DOSE-CONFLICT'));
}

/** 台灣指引之比對基準：未滿 18 歲用表 13-2，18 歲以上用表 12-1（另併入第六章之通常劑量）。回傳每日量範圍與上限 */
function twRef(cx, drug) {
  const w = cx.p.weightKg;
  if (!cx.adult) {
    const r = D.TW_TABLE_13_2.find((x) => x.drug === drug);
    if (!r) return null;
    let rg = r.mgPerKg || null;
    if (r.byAge) rg = r.byAge.find((x) => x.ageLt == null || cx.p.ageYears < x.ageLt).mgPerKg;
    if (r.byWeight) rg = r.byWeight.find((x) => x.weightLt == null || w < x.weightLt).mgPerKg;
    const out = { table: '表 13-2', text: `${r.text}，每日最大 ${r.maxMg} mg`, cite: D.TW_TABLE_13_2_CITE, maxDaily: r.maxMg, lo: null, hi: null };
    if (rg) { const mult = r.perDose ? D.DR_FREQ[r.frequency].perDay : 1; out.lo = Math.min(rg[0] * w * mult, r.maxMg); out.hi = Math.min(rg[1] * w * mult, r.maxMg); }
    return out;
  }
  const key = drug === 'TRD' ? 'CS' : drug === 'SM' ? 'AMK' : drug;
  const r = D.TW_TABLE_12_1.find((x) => x.drug === key);
  if (!r) return null;
  const out = { table: '表 12-1', text: r.text, cite: D.TW_TABLE_12_1_CITE, maxDaily: r.maxMg, lo: null, hi: null };
  if (drug === 'IPM') { out.lo = 2000; out.hi = 2000; out.maxDaily = 2000; }
  else if (drug === 'MPM') { out.lo = 3000; out.hi = 4000; out.maxDaily = 4000; }
  else if (drug === 'DLM') { out.lo = 200; out.hi = 200; }
  else if (r.fixedMg) { out.lo = r.fixedMg; out.hi = r.fixedMg; }
  else if (r.rangeMg) { out.lo = r.rangeMg[0]; out.hi = r.rangeMg[1]; }
  else if (r.mgPerKg) { out.lo = Math.min(r.mgPerKg[0] * w, r.maxMg); out.hi = Math.min(r.mgPerKg[1] * w, r.maxMg); }
  else if (r.mgPerKgFixed) { out.lo = Math.min(r.mgPerKgFixed * w, r.maxMg); out.hi = out.lo; }
  const c6 = lookup(D.TW_CH6_ADULT, key);
  if (c6 && c6.rangeMg) { out.usual = c6.rangeMg; out.usualText = c6.text; out.usualCite = c6.cite; }
  return out;
}
/** 各來源之每日上限（供「絕不超過各來源上限」與檢核使用） */
function sourceMaxima(cx, drug) {
  const list = [];
  const ref = twRef(cx, drug);
  if (ref && ref.maxDaily) list.push({ source: 'TW', label: ref.table, mg: ref.maxDaily });
  if (cx.adult) {
    const key = drug === 'TRD' ? 'CS' : drug;
    const c6 = lookup(D.TW_CH6_ADULT, key);
    if (c6 && c6.maxMg) list.push({ source: 'TW', label: '第六章', mg: c6.maxMg });
    if (drug === 'MFX') list.push({ source: 'TW', label: '表 6-3', mg: 400 });
    if (drug === 'LFX') list.push({ source: 'TW', label: '表 6-3', mg: 1000 });
    if (drug === 'INH') list.push({ source: 'TW', label: 'STREAM 劑量表', mg: 900 });
    if (drug === 'KM') list.push({ source: 'TW', label: '第六章', mg: 1000 });
    const a1 = lookup(D.WHO_ANNEX1, drug);
    if (a1) list.push({ source: 'WHO', label: 'WHO Annex 1／Annex 4', mg: a1.maxMg });
    const ats = lookup(D.ATS19_TABLE9_MAX, drug);
    if (ats) list.push({ source: 'ATS', label: 'ATS 2019 Table 9（補充參考）', mg: ats.maxMg });
  } else {
    const who = drug === 'BDQ' ? null : whoDose(cx, drug);
    if (who && who.kind === 'simple') { const perDay = D.DR_FREQ[who.freq].perDay; let m = who.mg; if (who.altMg) m = Math.max(m, who.altMg); for (const a of whoAltRows(cx, drug, who.mg)) m = Math.max(m, a.mg); list.push({ source: 'WHO', label: 'WHO Annex 4 體重分級', mg: m * perDay }); }
    if (who && who.kind === 'split') list.push({ source: 'WHO', label: 'WHO Annex 4 體重分級', mg: who.amMg + who.pmMg });
    if (drug === 'BDQ' || drug === 'Pa') { const a1 = D.WHO_ANNEX1[drug]; list.push({ source: 'WHO', label: 'WHO Annex 1', mg: a1.maxMg }); }
  }
  return list;
}

/** 以 WHO 體重分級為實際劑量，並與台灣指引比對（超過台灣表列上限時取上限；落在範圍外時並列並警示） */
function whoPrimary(cx, T, L, rows) {
  const drug = L.drug, w = cx.p.weightKg;
  const who = whoDose(cx, drug, rows);
  if (!who || (who.kind !== 'simple' && who.kind !== 'split')) return noDose(cx, T, L, `WHO 體重分級表於此體重或年齡（${round1(w)} kg）無 ${nm(drug)} 之表列劑量`, { source: 'WHO', cite: D.WHO_A42_CITE, rangeText: '表列為「–」' });
  fire(T, 'DR-DOSE-WHO-BAND', { drug, weightKg: w, band: who.band }, `${nm(drug)}：${who.band} 取 ${who.formulation} 列`);
  L.basis = { source: 'WHO', cite: D.WHO_A42_CITE, rangeText: `${who.band}：${who.formulation} 列（${WHO_NOTE}）` };
  const ref = twRef(cx, drug);
  let cappedToTw = false;
  if (who.kind === 'split') {
    setDose(L, who.amMg, 'am_pm'); L.split = { amMg: who.amMg, pmMg: who.pmMg }; L.dailyMg = who.amMg + who.pmMg;
    L.doseText = `早 ${who.amMg} mg、晚 ${who.pmMg} mg（每日共 ${L.dailyMg} mg）`;
    L.tablets = twTablets(drug, who.amMg); const t2 = twTablets(drug, who.pmMg);
    L.needsCompounding = !L.tablets || !t2;
    if (L.tablets && t2) L.tablets = { ...L.tablets, text: `早 ${L.tablets.text}、晚 ${t2.text}` };
  } else {
    let mg = who.mg; const freq = who.freq, f = D.DR_FREQ[freq];
    if (ref && ref.maxDaily && f.daysPerWeek === 7 && mg * f.perDay > ref.maxDaily + 1e-9) {
      const capped = ref.maxDaily / f.perDay;
      L.alt.push(altEntry('WHO', mg, freq, D.WHO_A42_CITE, `WHO 體重分級值（${who.band}）；超過${ref.table}之每日上限 ${ref.maxDaily} mg，故未採用`));
      conflictWarn(T, L, `WHO 體重分級值為 ${mg} mg ${fl(freq)}，超過台灣指引${ref.table}之每日上限 ${ref.maxDaily} mg：本工具取台灣指引上限 ${capped} mg，並列出 WHO 數值供專家參考。`, ref.cite);
      mg = capped; cappedToTw = true; L.basis = { source: 'TW', cite: ref.cite, rangeText: `${ref.table}：${ref.text}（WHO 分級值超過上限，取上限）` };
    }
    setDose(L, mg, freq, who.days ? `（${who.days}）` : '');
    if (who.altMg) L.alt.push(altEntry('WHO', who.altMg, who.altFreq || freq, D.WHO_A42_CITE, 'WHO 同一體重分級之另一表列值'));
    for (const a of whoAltRows(cx, drug, who.mg)) L.alt.push(altEntry('WHO', a.mg, a.freq, D.WHO_A42_CITE, `WHO 同一體重分級、另一劑型列（${a.formulation}）之數值`));
    const fe = D.WHO_A42_FOOTNOTE_E;
    if (drug === 'LZD' && w >= fe.band[0] && w < fe.band[1] && mg > fe.tabMg) {
      L.alt.push(altEntry('WHO', fe.tabMg, freq, fe.cite, `WHO Annex 4 註 e：此體重分級以表列值給藥時超過 10–12 mg/kg，可改取 600 mg 錠溶於 10 mL 水後之 4 mL（${fe.tabMg} mg）；或 150 mg 可分散錠 1.5 顆（${fe.dtMg} mg，台灣無此劑型）。需由藥師調配`));
      L.warnings.push(A('info', 'DR_LZD_FOOTNOTE_E', `linezolid ${mg} mg 於 16–<24 kg 超過 10–12 mg/kg`, `WHO Annex 4 註 e：${fe.text}（${WHO_NOTE}）以體重 ${round1(w)} kg 計，${mg} mg 為 ${round1(mg / w)} mg/kg；替代取量 ${fe.tabMg} mg 為 ${round1(fe.tabMg / w)} mg/kg。`, fe.cite, 'DR-DOSE-WHO-BAND'));
    }
  }
  if (ref) {
    if (ref.table === '表 13-2') fire(T, 'DR-DOSE-T13-2', { drug, weightKg: w }, `與表 13-2 比對：${ref.text}`);
    const daily = L.dailyMg;
    const inUsual = ref.usual && daily != null && daily >= ref.usual[0] && daily <= ref.usual[1];
    const lo = ref.lo != null ? Math.round(ref.lo) : null, hi = ref.hi != null ? Math.round(ref.hi) : null;
    const rangeTxt = lo != null ? `；以體重 ${round1(w)} kg 計為每日 ${lo === hi ? `${lo}` : `${lo}–${hi}`} mg` : '';
    if (cappedToTw && daily != null && ref.hi != null && daily > ref.hi + 0.5) {
      L.alt.push(altEntry('TW', null, null, ref.cite, `${ref.table}：${ref.text}${rangeTxt}`));
      conflictWarn(T, L, `本工具輸出之每日 ${daily} mg 為${ref.table}之每日上限，高於同表以 mg/kg 計算之上緣（${ref.text}${rangeTxt}）；WHO 體重分級值更高，故取表列上限。是否改採 mg/kg 計算值請專家確認。`, ref.cite);
    } else if (ref.lo != null && daily != null && (daily < ref.lo - 0.5 || daily > ref.hi + 0.5) && !inUsual) {
      L.alt.push(altEntry('TW', null, null, ref.cite, `${ref.table}：${ref.text}${rangeTxt}`));
      conflictWarn(T, L, `WHO 體重分級值每日 ${daily} mg 落在台灣指引${ref.table}之範圍外（${ref.text}${rangeTxt}）：兩者並列，請專家確認。`, ref.cite);
    } else L.alt.push(altEntry('TW', null, null, ref.cite, `${ref.table}：${ref.text}${rangeTxt}${inUsual ? `；第六章：${ref.usualText}` : ''}`));
  }
  if (L.needsCompounding) compoundingNote(cx, T, L);
  return L;
}
function compoundingNote(cx, T, L) {
  const av = D.DR_AVAILABILITY[L.drug];
  fire(T, 'DR-DOSE-ROUND', { drug: L.drug, doseMg: L.doseMg, strengths: av.strengths }, '台灣現有規格湊不出此劑量：標示需調配');
  L.warnings.push(A('warning', 'DR_NEEDS_COMPOUNDING', `${nm(L.drug)} ${L.doseMg} mg：台灣現有規格無法直接給藥`, `台灣現有規格為 ${av.strengths.join('、')} mg${D.DR_DRUGS[L.drug].halfOk ? '（可剝半）' : '（不可剝半）'}，湊不出 ${L.doseMg} mg：${L.drug === 'CFZ' ? '疾管署供應之 clofazimine 為 100 mg 軟膠囊，無法剝半、分割或取量；此劑量在台灣無法直接給藥，替代作法（例如洽取得 50 mg 劑型）須由專家決定，本工具不自行改為隔日給藥。' : '需由藥師調配（例如將錠劑溶於水後取量），或洽取得兒童劑型。'}${D.DR_ACCESS_ROUTES.formulation}`, TOOLC('劑量取整與台灣劑型換算'), 'DR-DOSE-ROUND'));
}

/** 固定劑量（台灣指引明列）＋與 WHO 分級值比對 */
function twFixed(cx, T, L, mg, freq, basisCite, rangeText, ruleId) {
  setDose(L, mg, freq);
  L.basis = { source: basisCite.source, cite: basisCite, rangeText };
  fire(T, ruleId, { drug: L.drug }, `${nm(L.drug)} ${L.doseText}`);
  const who = whoDose(cx, L.drug);
  if (who && who.kind === 'simple' && (who.mg !== mg || who.freq !== freq) && basisCite.source === 'TW') {
    const same = who.mg * D.DR_FREQ[who.freq].perDay === mg * D.DR_FREQ[freq].perDay && D.DR_FREQ[who.freq].daysPerWeek === 7;
    L.alt.push(altEntry('WHO', who.mg, who.freq, D.WHO_A42_CITE, `WHO 體重分級值（${who.band}）`));
    if (!same) conflictWarn(T, L, `台灣指引為固定劑量 ${mg} mg ${fl(freq)}，未依體重調整；WHO 體重分級表於 ${who.band} 為 ${who.mg} mg ${fl(who.freq)}。本工具依台灣指引輸出，並列 WHO 數值；體重偏低者請專家確認。`, D.WHO_A42_CITE);
  } else if (!who && basisCite.source === 'TW' && bandIdx(cx.p.weightKg) >= 0 && lookup(D.WHO_A42_ROW_ORDER, L.drug)) {
    conflictWarn(T, L, `台灣指引為固定劑量 ${mg} mg ${fl(freq)}；WHO 體重分級表於此體重（${round1(cx.p.weightKg)} kg）或年齡無 ${nm(L.drug)} 之表列劑量。請專家確認。`, D.WHO_A42_CITE);
  }
  if (L.needsCompounding) compoundingNote(cx, T, L);
  return L;
}

function doseBdq(cx, T, L, mode, endWeek, tableCite) {
  const w = cx.p.weightKg, age = cx.p.ageYears;
  const who = whoDose(cx, 'BDQ', w < 16 ? ['BDQ20', 'BDQ100'] : ['BDQ100']);
  const twMode = mode === 'T12_2' || mode === 'STREAM' || (mode === 'T12_1' && cx.adult);
  let load, maint;
  if (twMode) {
    load = 400; maint = 200;
    L.basis = { source: 'TW', cite: tableCite, rangeText: '400 mg 每日 1 次 × 2 週，之後 200 mg 每週 3 次' };
    fire(T, 'DR-BDQ-SCHEME', { mode }, 'bedaquiline 400 mg 每日 2 週後 200 mg 每週 3 次');
    if (!who) conflictWarn(T, L, `WHO 體重分級表於此體重或年齡無 bedaquiline 之表列劑量；台灣指引為固定劑量。請專家確認。`, D.WHO_A42_CITE);
    else if (who.loadMg !== load) { L.alt.push(altEntry('WHO', who.loadMg, 'daily', D.WHO_A42_CITE, `WHO 體重分級值（${who.band}）：${who.loadMg} mg 每日 × 2 週，之後 ${who.maintMg} mg 每週 3 次`)); conflictWarn(T, L, `台灣指引之 bedaquiline 為固定劑量（400 mg→200 mg），未依體重調整；WHO 體重分級表於 ${who.band} 為 ${who.loadMg} mg→${who.maintMg} mg。本工具依台灣指引輸出並列 WHO 數值，請專家確認。`, D.WHO_A42_CITE); }
  } else {
    if (!who) return noDose(cx, T, L, `WHO 體重分級表於此體重與年齡（${round1(w)} kg）無 bedaquiline 之表列劑量`, { source: 'WHO', cite: D.WHO_A42_CITE, rangeText: '表列為「–」或無對應年齡列' });
    load = who.loadMg; maint = who.maintMg;
    L.basis = { source: 'WHO', cite: D.WHO_A42_CITE, rangeText: `${who.band}（依年齡）：${who.formulation} 列（${WHO_NOTE}）` };
    fire(T, 'DR-DOSE-WHO-BAND', { drug: 'BDQ', weightKg: w, ageMonths: Math.round(cx.ageMonths), band: who.band }, `bedaquiline ${load} mg 每日 2 週後 ${maint} mg 每週 3 次`);
    if (cx.adult) L.alt.push(altEntry('TW', 400, 'daily', D.TW_TABLE_12_1_CITE, '表 12-1：400mg/day x 2 weeks, then 200mg tiw'));
    else { const r = D.TW_TABLE_13_2.find((x) => x.drug === 'BDQ'); L.alt.push(altEntry('TW', null, null, D.TW_TABLE_13_2_CITE, `表 13-2：${r.text}；最大 ${r.maxText}`)); }
  }
  setDose(L, load, 'daily');
  L.schedule = [{ weeks: [1, 2], doseMg: load, frequency: 'daily', frequencyLabel: fl('daily') }, { weeks: [3, endWeek], doseMg: maint, frequency: 'tiw', frequencyLabel: fl('tiw') }];
  L.doseText = `${load} mg 每日 1 次 × 2 週，之後 ${maint} mg 每週 3 次（至第 ${endWeek} 週）`;
  const mt = twTablets('BDQ', maint);
  if (L.tablets && mt) L.tablets = { ...L.tablets, text: `前 2 週 ${L.tablets.text}；之後 ${mt.text}` };
  L.needsCompounding = !L.tablets || !mt;
  if (L.needsCompounding) compoundingNote(cx, T, L);
  if (mode === 'T12_2') L.alt.push({ ...altEntry('TW', 200, 'daily', TW12('表 12-2', '此種每日使用 BDQ 的處方設計是出自於 ZeNix trial'), '表 12-2 之每日給藥方案：200 mg 每日 × 8 週，之後 100 mg 每日'), schedule: [{ weeks: [1, 8], doseMg: 200, frequency: 'daily' }, { weeks: [9, endWeek], doseMg: 100, frequency: 'daily' }] });
  else if (w >= 30 && age > 14) L.alt.push({ ...altEntry(twMode ? 'TW' : 'WHO', 200, 'daily', twMode ? TW12('12.4.1 1. Bedaquiline', '另一種則是每天 200mg 服用 8 週') : D.WHO_A42_CITE, '每日給藥方案：200 mg 每日 × 8 週，之後 100 mg 每日'), schedule: [{ weeks: [1, 8], doseMg: 200, frequency: 'daily' }, { weeks: [9, endWeek], doseMg: 100, frequency: 'daily' }] });
  if (age < 6) { fire(T, 'DR-AGE-BDQ-DLM', { drug: 'BDQ', ageYears: round1(age) }, '未滿 6 歲使用 bedaquiline：加註'); L.warnings.push(A('info', 'DR_BDQ_UNDER6', '未滿 6 歲使用 bedaquiline', '第十二章（2024）：bedaquiline 與 delamanid 已無年齡下限，兒童也可使用；第十三章（2019）則稱 bedaquiline 對 6 歲以下兒童治療證據不足、表 13-2 標示「適用於六歲以上兒童」。本工具採第十二章，請專家確認。', TW12('12.3.2 1.2', 'BDQ 和 delamanid (DLM)的使用已不再有年齡下限，兒童也可使用'), 'DR-AGE-BDQ-DLM')); }
  return L;
}

function doseAg(cx, T, L, tableCite, tableText) {
  const p = cx.p, w = p.weightKg, drug = L.drug, c = p.conditions;
  const c6 = D.TW_CH6_ADULT.AG, c6r = drug === 'SM' ? D.TW_CH6_ADULT.AG_RENAL_SM : D.TW_CH6_ADULT.AG_RENAL;
  const contra = [p.pregnant ? '孕婦' : null, c.hearingImpairment ? '聽神經障礙' : null, c.myastheniaGravis ? '重症肌無力' : null].filter(Boolean);
  if (contra.length && !cx.audit) {
    const pc = D.DR_PREGNANCY[drug].tw.cite;
    fire(T, 'DR-PREG-TW', { drug, reasons: contra }, `${nm(drug)} 為禁忌`);
    L.warnings.push(A('danger', 'DR_AG_CONTRAINDICATED', `${nm(drug)} 為禁忌`, `${contra.join('、')}為 aminoglycoside 之禁忌症，不可使用。`, pc, 'DR-PREG-TW'));
    return noDose(cx, T, L, `${contra.join('、')}為 aminoglycoside 之禁忌症`, { source: 'TW', cite: pc, rangeText: '孕婦、聽神經障礙者、重症肌無力病人為禁忌症' });
  }
  if (p.renalImpaired) {
    fire(T, 'DR-RENAL-AG', { drug, renal: p.renal }, '腎功能不全：避免使用');
    L.renal = { adjusted: true, text: `表 12-1 註 a：AM / SM 避免使用。第六章另載：${c6r.text}。兩者不一致，本工具取較保守者（避免使用），不輸出劑量。`, source: 'TW', cite: D.TW_TABLE_12_1_RENAL_CITE };
    L.alt.push(altEntry('TW', null, 'biw_tiw', c6r.cite, `第六章之替代給法：每次 ${c6r.mgPerKg[0]}–${c6r.mgPerKg[1]} mg/kg（以體重 ${round1(w)} kg 計為 ${Math.round(c6r.mgPerKg[0] * w)}–${Math.min(Math.round(c6r.mgPerKg[1] * w), 1000)} mg），每週 2–3 次；血液透析病人於透析後使用`));
    L.warnings.push(A('danger', 'DR_AG_RENAL_AVOID', `腎功能不全：避免使用 ${nm(drug)}`, `表 12-1 註 a 明載腎功能不全時 AM / SM 避免使用${drug === 'KM' ? '（kanamycin 於第十二章無腎功能之記載，比照同類藥物處理）' : ''}；第六章另載可改為每週 2–3 次、透析後給藥。兩處不一致，是否使用及劑量須由專家決定。`, TW12('表 12-1', 'AM / SM:避免使用'), 'DR-RENAL-AG'));
    return noDose(cx, T, L, '腎功能不全：表 12-1 註 a 建議避免使用（第六章之替代給法見另列數值）', { source: 'TW', cite: TW12('表 12-1', 'AM / SM:避免使用'), rangeText: 'AM / SM:避免使用' });
  }
  if (!cx.adult && !tableText) {
    const r = D.TW_TABLE_13_2.find((x) => x.drug === drug);
    L.warnings.push(A('warning', 'DR_AG_CHILD', `兒童使用 ${nm(drug)}`, '第十三章：兒童以口服藥物優先，針劑可能造成永久性聽力損傷。WHO 體重分級表之 amikacin／streptomycin 僅建議用於 18 歲以上，兒童限於挽救治療。指引僅列 mg/kg 範圍，本工具不輸出單一劑量。', TW13('13.3.2', '以口服藥物優先，因針劑藥物包括 SM、AMK 等，有可能造成永久性聽力損傷'), 'DR-CHILD-13'));
    fire(T, 'DR-CHILD-13', { drug }, '兒童針劑：不輸出單一劑量');
    return noDose(cx, T, L, r ? `表 13-2 僅列範圍（${r.text}，最大 ${r.maxMg} mg；以體重 ${round1(w)} kg 計為 ${Math.round(Math.min(r.mgPerKg[0] * w, r.maxMg))}–${Math.round(Math.min(r.mgPerKg[1] * w, r.maxMg))} mg），WHO 體重分級表無兒童劑量` : '指引無兒童劑量', { source: 'TW', cite: D.TW_TABLE_13_2_CITE, rangeText: r ? r.text : '未載' });
  }
  const full = Math.min(floorTo(15 * w, 50), 1000), red = Math.min(floorTo(10 * w, 50), 750);
  const lowCrit = p.ageYears > 60 || w < 50, low = lowCrit && !tableText;
  fire(T, 'DR-DOSE-AG', { drug, weightKg: w, ageYears: round1(p.ageYears), reduced: low }, `${nm(drug)} ${low ? red : full} mg 每日 1 次`);
  fire(T, 'DR-DOSE-ROUND', { drug, mgPerKg: low ? 10 : 15, weightKg: w }, '針劑以 50 mg 為單位向下取整');
  if (low) {
    setDose(L, red, 'daily');
    L.basis = { source: 'TW', cite: c6.cite, rangeText: `${c6.text}（10 mg/kg × ${round1(w)} kg，以 50 mg 為單位向下取整，上限 750 mg）` };
    L.alt.push(altEntry('TW', full, 'daily', tableCite, `${tableText || '表 12-1：15mg/Kg/day, max: 1g/day'}（15 mg/kg × ${round1(w)} kg，向下取整）`));
    L.warnings.push(A('info', 'DR_AG_REDUCED', `${nm(drug)}：採第六章之高齡／低體重劑量`, `大於 60 歲或體重小於 50 kg：第六章「可考慮」每日 500–750 mg 或 10 mg/kg；本工具輸出 10 mg/kg（${red} mg），並列 15 mg/kg 之數值（${full} mg）。兩者皆為指引所載，由專家決定。`, c6.cite, 'DR-DOSE-AG'));
  } else {
    setDose(L, full, 'daily');
    L.basis = { source: 'TW', cite: tableCite, rangeText: `${tableText || '表 12-1：15mg/Kg/day, max: 1g/day'}（15 mg/kg × ${round1(w)} kg，以 50 mg 為單位向下取整，上限 1000 mg）` };
  }
  if (lowCrit && tableText) L.alt.push(altEntry('TW', red, 'daily', c6.cite, `第六章：${c6.text}（10 mg/kg × ${round1(w)} kg，向下取整，上限 750 mg）`));
  const who = drug === 'AMK' && cx.adult ? whoDose(cx, 'AMK') : null;
  if (who) L.alt.push(altEntry('WHO', who.mg, 'daily', D.WHO_A42_CITE, `WHO 體重分級值（${who.band}）${who.altMg ? `：${who.mg}–${who.altMg} mg` : ''}；僅建議用於 18 歲以上`));
  if (drug === 'AMK') L.alt.push(altEntry('TW', null, 'tiw', TW12('表 12-1', 'AM 的使用除了每日注射外，也可考慮高劑量間歇給藥(25mg/Kg/day, 一週三次)'), '表 12-1 註 c：可考慮高劑量間歇給藥 25 mg/kg，每週 3 次，同時合併血中濃度監測'));
  return L;
}

const T12_1_ADULT_FIXED = table({ MFX: [400, 'daily'], LZD: [600, 'daily'], CFZ: [100, 'daily'], DLM: [100, 'bid'], IPM: [1000, 'q12h'], MPM: [1000, 'q8h'], PAS: [4000, 'bid'] });
const STREAM_ROWS = table({ STREAM_CONTROL: D.TW_STREAM_CONTROL, STREAM_ORAL: D.TW_STREAM_ORAL, STREAM_6M: D.TW_STREAM_6M });
const isStreamMode = (m) => m.startsWith('STREAM');
const BDQ_END = table({ ORAL9: 26, ORAL9_LZD: 26, LONG: 26 });

/** 產生一個藥物之劑量行。mode 取自處方之 doseTable；cx.audit 時不因抗藥／禁忌而略過（供檢核比對） */
function doseFor(cx, T, regId, drug, role, o = {}) {
  const reg = D.DR_REGIMENS[regId], mode = reg.doseTable, p = cx.p, w = p.weightKg;
  const L = newLine(drug, role); if (o.choiceGroup) L.choiceGroup = o.choiceGroup;
  if (o.weeks) L.weeks = o.weeks;
  if (o.durationText) L.durationText = o.durationText;
  const av = D.DR_AVAILABILITY[drug];
  fire(T, 'DR-AVAIL', { drug, status: av.status }, `${nm(drug)}：${DR_AVAIL_LABEL[av.status]}${av.tmtcOnly ? '，限 TMTC' : ''}`);
  if (!cx.audit) {
    if (cx.dstOf(drug) === 'R') return noDose(cx, T, L, '藥敏為抗藥');
    if (cx.intol.has(drug)) return noDose(cx, T, L, '已列為無法使用之藥物');
    if (o.excluded) return noDose(cx, T, L, '此處方於本個案不適用');
  }
  if (mode === 'NONE') return noDose(cx, T, L, '指引僅列出此處方之組成，未提供劑量');
  if (w < 3) return noDose(cx, T, L, '體重未滿 3 kg：WHO 體重分級表無此分級，台灣指引亦無對應劑量');
  const endWeek = lookup(BDQ_END, regId) || (reg.totalWeeks ? reg.totalWeeks.min : 26);
  const bdqMode = isStreamMode(mode) ? 'STREAM' : (mode === 'WHO' && reg.source === 'TW' && cx.adult ? 'T12_1' : mode);
  const isStream = mode.startsWith('STREAM');
  if (drug === 'BDQ') doseBdq(cx, T, L, bdqMode, endWeek, mode === 'T12_2' ? D.TW_TABLE_12_2_CITE : isStream ? D.TW_STREAM_CITE : D.TW_TABLE_12_1_CITE);
  else if (isStream) doseStream(cx, T, L, regId);
  else if (D.DR_DRUGS[drug].aminoglycoside) doseAg(cx, T, L, D.TW_TABLE_12_1_CITE, null);
  else if (mode === 'T12_2') {
    if (reg.source === 'TW') { const r = D.TW_TABLE_12_2.find((x) => x.drug === drug); twFixed(cx, T, L, r.fixedMg, r.frequency, D.TW_TABLE_12_2_CITE, `表 12-2：${r.text}`, 'DR-DOSE-T12-2'); }
    else if (drug === 'CFZ') twFixed(cx, T, L, 100, 'daily', GL26('p. 90', 'When clofazimine is part of the regimen, it is dosed at 100 mg once daily throughout the treatment course.'), `100 mg 每日 1 次（${WHO_NOTE}）`, 'DR-DOSE-WHO-BAND');
    else { const r = D.TW_TABLE_12_2.find((x) => x.drug === drug); twFixed(cx, T, L, r.fixedMg, r.frequency, HB25('Table 2.4.1（p. 78）'), `${r.text}（${WHO_NOTE}；與表 12-2 相同）`, 'DR-DOSE-WHO-BAND'); L.alt.push(altEntry('TW', r.fixedMg, r.frequency, D.TW_TABLE_12_2_CITE, `表 12-2：${r.text}`)); }
  } else if (mode === 'T12_1' && cx.adult && lookup(T12_1_ADULT_FIXED, drug)) {
    const [mg, freq] = T12_1_ADULT_FIXED[drug]; const r = D.TW_TABLE_12_1.find((x) => x.drug === drug);
    twFixed(cx, T, L, mg, freq, D.TW_TABLE_12_1_CITE, `表 12-1：${r.text}`, 'DR-DOSE-T12-1');
    if (drug === 'DLM') L.warnings.push(A('info', 'DR_DLM_SPLIT', 'delamanid 之分次', '表 12-1 僅寫「200mg daily」，未載分次；本工具依 WHO 體重分級表以 100 mg 每日 2 次輸出（每日總量 200 mg）。', D.WHO_A42_CITE, 'DR-DOSE-CONFLICT'));
    if (drug === 'MFX') L.alt.push(altEntry('TW', null, 'daily', D.TW_TABLE_12_1_CITE, '表 12-1 另列 high dose 600–800 mg/day，未說明何時使用；由專家決定'));
    if (drug === 'MPM') L.alt.push(altEntry('TW', 2000, 'q12h', D.TW_TABLE_12_1_CITE, '表 12-1：或 2000 mg q12h'));
    if (drug === 'PAS') L.alt.push(altEntry('TW', null, null, D.TW_TABLE_12_1_CITE, '表 12-1：8–12 g/day，分 2–3 次，每日最大 12 g'));
    if (drug === 'LZD') L.alt.push(altEntry('TW', null, 'daily', D.TW_TABLE_12_1_CITE, '表 12-1：max 1200 mg/day；嚴重副作用時可考慮暫停或減量至 300 mg'));
  } else doseWhoMode(cx, T, L, regId);
  if (L.doseMg != null || L.renal == null) applyRenal(cx, T, L);
  applyPregnancy(cx, T, L);
  applyNotes(cx, T, L, regId);
  return L;
}

function doseStream(cx, T, L, regId) {
  const w = cx.p.weightKg, drug = L.drug, row = STREAM_ROWS[regId].find((x) => x.drug === drug);
  if (regId === 'STREAM_6M' && (drug === 'INH' || drug === 'KM')) {
    const txt = drug === 'INH' ? `原表數值（依體重欄）：${D.TW_STREAM_6M_BANDS.map((b, i) => `${b} ${row.mg[i]} mg`).join('、')}` : `原表數值：${row.text}`;
    return noDose(cx, T, L, `原表有一列「(加強期) Daily for first 14 days, then thrice weekly」因跨頁而無法判定屬於 isoniazid 或 kanamycin，給藥頻率無法確定。${txt}`, { source: 'TW', cite: D.TW_STREAM_CITE, rangeText: txt });
  }
  if (drug === 'KM') { doseAg(cx, T, L, D.TW_STREAM_CITE, `STREAM 劑量表：${row.text}`); fire(T, 'DR-DOSE-STREAM', { drug }, 'kanamycin：15 mg/kg，最大 1 g'); return L; }
  let idxs, labels;
  if (regId === 'STREAM_6M') { labels = D.TW_STREAM_6M_BANDS; idxs = w < 33 ? [0] : w < 40 ? [1] : w === 40 ? [1, 2] : w < 50 ? [2] : w === 50 ? [2, 3] : w <= 60 ? [3] : [4]; }
  else { labels = D.TW_STREAM_BANDS_3.map((b) => b.label); idxs = [w < 33 ? 0 : w <= 50 ? 1 : 2]; }
  const vals = uniq(idxs.map((i) => row.mg[i]));
  fire(T, 'DR-DOSE-STREAM', { drug, weightKg: w, column: idxs.map((i) => labels[i]).join('／') }, `${nm(drug)}：${vals.join(' 或 ')} mg`);
  L.basis = { source: 'TW', cite: D.TW_STREAM_CITE, rangeText: `STREAM 劑量表 ${idxs.map((i) => `${labels[i]}：${row.mg[i]} mg`).join('；')}` };
  if (vals.length > 1) {
    for (const v of vals) L.alt.push(altEntry('TW', v, 'daily', D.TW_STREAM_CITE, '原表兩欄於此體重重疊：兩個數值並列'));
    return noDose(cx, T, L, `體重恰為 ${w} kg，原表兩欄（${idxs.map((i) => labels[i]).join('、')}）重疊且數值不同（${vals.join(' 或 ')} mg）：不擇一`, L.basis);
  }
  setDose(L, vals[0], 'daily');
  if (L.needsCompounding) compoundingNote(cx, T, L);
  return L;
}

function doseWhoMode(cx, T, L, regId) {
  const drug = L.drug, reg = D.DR_REGIMENS[regId], w = cx.p.weightKg;
  if (drug === 'Pa') return twFixed(cx, T, L, 200, 'daily', D.TW_TABLE_12_2_CITE, '表 12-2：200mg once daily', 'DR-DOSE-T12-2');
  if (drug === 'IPM' && cx.p.ageYears < 15) {
    const r = D.TW_TABLE_13_2.find((x) => x.drug === 'IPM');
    L.warnings.push(A('warning', 'DR_IPM_UNDER15', '未滿 15 歲使用 imipenem-cilastatin', 'WHO 體重分級表註明 imipenem-cilastatin 不用於未滿 15 歲者（改用 meropenem）；表 13-2 則列有兒童劑量範圍。本工具不輸出單一劑量。', D.WHO_A42_CITE, 'DR-DOSE-WHO-BAND'));
    fire(T, 'DR-DOSE-WHO-BAND', { drug }, '未滿 15 歲：WHO 不使用 imipenem-cilastatin');
    return noDose(cx, T, L, `WHO 不用於未滿 15 歲；表 13-2 僅列範圍（${r.text}，最大 ${r.maxMg} mg）`, { source: 'TW', cite: D.TW_TABLE_13_2_CITE, rangeText: r.text });
  }
  if (drug === 'LZD') {
    if (['BLMZ', 'BLLFXCZ', 'BDLLFXZ'].includes(regId)) {
      const alt = whoDose(cx, 'LZD', ['LZD600ALT']);
      if (alt && alt.kind === 'lzalt') {
        const end = reg.totalWeeks.min;
        setDose(L, alt.mg, 'daily');
        L.schedule = [{ weeks: [1, alt.firstWeeks], doseMg: alt.mg, frequency: 'daily', frequencyLabel: fl('daily') }, { weeks: [alt.firstWeeks + 1, end], doseMg: alt.then[0].mg, frequency: alt.then[0].freq, frequencyLabel: fl(alt.then[0].freq) }];
        L.doseText = `${alt.mg} mg 每日 1 次 × ${alt.firstWeeks} 週，之後 ${alt.then[0].mg} mg 每日 1 次或 ${alt.then[1].mg} mg 每週 3 次（至第 ${end} 週）`;
        L.basis = { source: 'WHO', cite: HB25('§5.2.2（p. 118）；Annex 4 linezolid 替代列', D.WHO_MOD9_LZD.text), rangeText: `${alt.band}：修改版 9 個月處方之 linezolid 替代給法（${WHO_NOTE}）` };
        L.alt.push({ ...altEntry('WHO', alt.then[1].mg, alt.then[1].freq, D.WHO_A42_CITE, `第 ${alt.firstWeeks} 週後之另一減量方式：${alt.then[1].mg} mg 每週 3 次`), fromWeek: alt.firstWeeks + 1 });
        fire(T, 'DR-DOSE-WHO-BAND', { drug, weightKg: w, band: alt.band }, L.doseText);
        const std = whoDose(cx, 'LZD');
        if (std && std.mg !== alt.mg) { L.alt.push(altEntry('WHO', std.mg, 'daily', D.WHO_A42_CITE, `WHO 標準列於 ${std.band} 之數值`)); conflictWarn(T, L, `WHO 體重分級表內部不一致：linezolid 標準列於 ${std.band} 為 ${std.mg} mg，修改版 9 個月處方之替代列為 ${alt.mg} mg。本工具依替代列輸出並列標準列數值，請專家確認。`, D.WHO_A42_CITE); }
        return L;
      }
    }
    if (cx.adult && reg.source === 'TW') { twFixed(cx, T, L, 600, 'daily', TW12('12.3.2 2.1', '替換處方：可將加強期 4 個月的 ETO 以 2 個月的 LZD (600mg/day)取代'), 'LZD 600 mg/day，使用 2 個月', 'DR-REG-ORAL9-LZD'); return L; }
    return whoPrimary(cx, T, L);
  }
  if (drug === 'DLM') {
    whoPrimary(cx, T, L);
    if (regId === 'BDLLFXC' && cx.adult && w >= 46 && L.doseMg != null) {
      const s = D.WHO_BDLLFXC_ADULT.DLM, end = reg.totalWeeks.min;
      setDose(L, s.firstMg, s.firstFrequency);
      L.schedule = [{ weeks: [1, s.firstWeeks], doseMg: s.firstMg, frequency: s.firstFrequency, frequencyLabel: fl(s.firstFrequency) }, { weeks: [s.firstWeeks + 1, end], doseMg: s.thenMg, frequency: s.thenFrequency, frequencyLabel: fl(s.thenFrequency) }];
      L.doseText = `${s.firstMg} mg 每日 2 次 × ${s.firstWeeks} 週，之後 ${s.thenMg} mg 每日 1 次（至第 ${end} 週）`;
      L.basis = { source: 'WHO', cite: HB25('§4.2.2（p. 91–92）', s.text), rangeText: `成人：${s.text}（${WHO_NOTE}）` };
      L.alt = L.alt.filter((a) => a.source !== 'TW');
      L.alt.push(altEntry('WHO', 100, 'bid', D.WHO_A42_CITE, 'WHO Annex 4 體重分級表（≥46 kg）：100 mg 每日 2 次全程；與 §4.2.2 之寫法不同'));
    }
    if (cx.p.ageYears < 3) { fire(T, 'DR-AGE-BDQ-DLM', { drug: 'DLM', ageYears: round1(cx.p.ageYears) }, '未滿 3 歲使用 delamanid：加註'); L.warnings.push(A('info', 'DR_DLM_UNDER3', '未滿 3 歲使用 delamanid', '第十二章（2024）：bedaquiline 與 delamanid 已無年齡下限；第十三章（2019）稱 delamanid 對 3 歲以下兒童治療證據不足、表 13-2 標示「適用於三歲以上兒童」。本工具採第十二章，請專家確認。', TW12('12.3.2 1.2', 'BDQ 和 delamanid (DLM)的使用已不再有年齡下限，兒童也可使用'), 'DR-AGE-BDQ-DLM')); }
    if (L.split || (L.tablets && !Number.isInteger(L.tablets.count))) L.warnings.push(A('info', 'DR_DLM_HALF', 'delamanid 50 mg 剝半', D.TW_TABLE_13_2_NOTES.DLM, D.TW_TABLE_13_2_CITE, 'DR-DOSE-T13-2'));
    return L;
  }
  if (drug === 'MFX') {
    whoPrimary(cx, T, L, ['MFX400']);
    if (L.doseMg != null && w >= 30) {
      const hi = whoDose(cx, 'MFX', ['MFX400H']);
      if (hi) L.alt.push(altEntry('WHO', hi.altMg || hi.mg, 'daily', D.WHO_A42_CITE, `WHO Annex 4 高劑量列（${hi.band}）：${hi.altMg ? `${hi.mg} 或 ${hi.altMg}` : hi.mg} mg`));
      if (reg.source === 'TW' && cx.adult) {
        L.alt.push(altEntry('TW', null, 'daily', TW6('表 6-3'), '表 6-3 註：800mg is recommended by WHO in 9-month MDR-TB regimen；STREAM 對照處方劑量表為 400／600／800 mg'));
        L.warnings.push(A('warning', 'DR_MFX_DOSE_SOURCES', 'moxifloxacin 於 9 個月處方之劑量：各來源不一致', '9 個月全口服處方正文未列劑量。本工具輸出 400 mg（WHO 標準劑量列／表 12-1）；表 6-3 註稱 WHO 於 9 個月處方建議 800 mg，WHO Annex 4 另有高劑量列。是否使用高劑量由專家決定。', TW6('表 6-3'), 'DR-DOSE-CONFLICT'));
        fire(T, 'DR-DOSE-CONFLICT', { drug }, 'moxifloxacin：400 mg，另列高劑量數值');
      }
    }
    return L;
  }
  if (drug === 'INH') {
    whoPrimary(cx, T, L);
    if (cx.adult && L.doseMg != null) { const i = w < 33 ? 0 : w <= 50 ? 1 : 2; L.alt.push(altEntry('TW', D.TW_STREAM_ORAL.find((x) => x.drug === 'INH').mg[i], 'daily', D.TW_STREAM_CITE, 'STREAM 全口服處方劑量表之數值（9 個月全口服處方本身無劑量表）')); }
    if (!cx.adult) L.warnings.push(A('info', 'DR_INH_B6', '高劑量 isoniazid：併用 pyridoxine', D.TW_TABLE_13_2_NOTES.INH, D.TW_TABLE_13_2_CITE, 'DR-DOSE-T13-2'));
    return L;
  }
  if (drug === 'PAS' && cx.adult) { const r = D.TW_TABLE_12_1.find((x) => x.drug === 'PAS'); twFixed(cx, T, L, 4000, 'bid', D.TW_TABLE_12_1_CITE, `表 12-1：${r.text}`, 'DR-DOSE-T12-1'); return L; }
  if (drug === 'IPM' || drug === 'MPM') {
    if (cx.adult) { const [mg, freq] = T12_1_ADULT_FIXED[drug]; const r = D.TW_TABLE_12_1.find((x) => x.drug === drug); return twFixed(cx, T, L, mg, freq, D.TW_TABLE_12_1_CITE, `表 12-1：${r.text}`, 'DR-DOSE-T12-1'); }
    return whoPrimary(cx, T, L);
  }
  if (drug === 'CFZ' && cx.adult && reg.doseTable === 'WHO' && regId === 'BDLLFXC') { whoPrimary(cx, T, L); return L; }
  return whoPrimary(cx, T, L);
}

/** 腎功能（CCr <30 mL/min 或透析）：表 12-1 註 a 為主，其餘引 WHO 原文；兒童不自行計算 */
function applyRenal(cx, T, L) {
  const p = cx.p, drug = L.drug, w = p.weightKg;
  if (!p.renalImpaired || D.DR_DRUGS[drug].aminoglycoside) return;
  const row = D.TW_TABLE_12_1_RENAL.find((r) => r.drugs.includes(drug));
  const who = lookup(D.WHO_RENAL, drug), other = lookup(D.TW_RENAL_OTHER, drug);
  if (row) {
    fire(T, 'DR-RENAL-TW', { drug, renal: p.renal }, row.text);
    const whoTxt = who ? `WHO：${who.zh}。` : '';
    if (!cx.adult) {
      L.renal = { adjusted: true, text: `表 12-1 註 a（成人）：${row.text}。${whoTxt}兒童腎功能不全之調整方式指引未載。`, source: 'TW', cite: D.TW_TABLE_12_1_RENAL_CITE };
      if (L.doseMg != null) { const prev = L.doseText; noDose(cx, T, L, `兒童腎功能不全：指引未載調整方式（腎功能正常時之數值為 ${prev}）`, L.basis); }
      L.warnings.push(A('warning', 'DR_RENAL_CHILD', `兒童腎功能不全使用 ${nm(drug)}`, `表 12-1 註 a 僅列成人之調整方式（${row.text}），兒童之調整方式指引未載：須會診專家個別化，本工具不輸出劑量。`, D.TW_TABLE_12_1_RENAL_CITE, 'DR-RENAL-TW'));
      return;
    }
    if (L.doseMg == null) return;
    L.alt = L.alt.filter((a) => a.source !== 'WHO');
    L.basis = { source: 'TW', cite: D.TW_TABLE_12_1_RENAL_CITE, rangeText: `表 12-1 註 a：${row.text}（腎功能正常時之依據：${L.basis.rangeText}）` };
    if (drug === 'LFX') { const mg = Math.min(Math.max(L.doseMg, 750), 1000); setDose(L, mg, 'tiw'); }
    else if (drug === 'CS' || drug === 'TRD') { setDose(L, 250, 'daily'); L.alt.push(altEntry('TW', 500, 'tiw', D.TW_TABLE_12_1_RENAL_CITE, '表 12-1 註 a：或 500 mg 每週 3 次')); }
    else if (drug === 'EMB') setDose(L, L.doseMg, 'tiw');
    else if (drug === 'PZA') { const mg = Math.min(floorTo(25 * w, 250), 2000); fire(T, 'DR-DOSE-ROUND', { drug, mgPerKg: 25, weightKg: w }, `25 mg/kg 以半顆（250 mg）為單位向下取整：${mg} mg`); setDose(L, mg, 'tiw'); }
    else { // carbapenem：500–750 mg q12h，指引未載如何取值
      const r0 = L.doseText;
      L.doseMg = null; L.dailyMg = null; L.frequency = 'q12h'; L.frequencyLabel = fl('q12h'); L.schedule = null;
      L.doseText = `500–750 mg ${fl('q12h')}（表 12-1 註 a；腎功能正常時為 ${r0}）`;
      L.noDoseReason = '表 12-1 註 a 僅列範圍 500–750 mg，未載如何取值';
      L.alt.push(altEntry('WHO', null, 'q12h', D.WHO_RENAL_CITE, who.zh));
    }
    L.schedule = null;
    L.renal = { adjusted: true, text: `表 12-1 註 a：${row.text}。${whoTxt}`, source: 'TW', cite: D.TW_TABLE_12_1_RENAL_CITE };
    if (drug !== 'IPM' && drug !== 'MPM') L.doseText = `${L.doseMg} mg ${fl(L.frequency)}（腎功能不全之調整）`;
    if (drug === 'PZA' || drug === 'EMB') L.alt.push(altEntry('TW', null, 'tiw', TW6(drug === 'PZA' ? '6.1.3' : '6.1.4'), '第六章：頻率改為每週 3 次，每次劑量不變'));
    L.alt = L.alt.filter((a) => !(a.source === 'TW' && a.doseMg == null && a.cite === D.TW_TABLE_12_1_CITE));
    L.warnings.push(A('warning', 'DR_RENAL_ADJUSTED', `${nm(drug)}：已依腎功能調整`, `表 12-1 註 a：${row.text}。${whoTxt}透析當天之藥物建議於透析後服用。`, D.TW_TABLE_12_1_RENAL_CITE, 'DR-RENAL-TW'));
    return;
  }
  if (other) {
    fire(T, 'DR-RENAL-TW', { drug }, other.text);
    L.renal = { adjusted: false, text: `${other.text}${who && who.zh ? `；WHO：${who.zh}` : ''}`, source: 'TW', cite: other.cite };
    if (other.avoid || other.unknown) L.warnings.push(A('warning', 'DR_RENAL_CAUTION', `腎功能不全使用 ${nm(drug)}`, `${other.text}。本工具未調整劑量，請專家確認。`, other.cite, 'DR-RENAL-TW'));
    return;
  }
  if (who) {
    fire(T, 'DR-RENAL-WHO', { drug }, who.zh);
    L.renal = { adjusted: false, text: `台灣指引未載。WHO：${who.zh}（原文：${who.text}）`, source: 'WHO', cite: D.WHO_RENAL_CITE };
    const strong = who.avoid || who.unknown || (drug === 'BDQ' && p.renal === 'hemodialysis');
    L.warnings.push(A(strong ? 'warning' : 'info', 'DR_RENAL_WHO', `腎功能不全使用 ${nm(drug)}（${WHO_NOTE}）`, `台灣指引未載此藥於腎功能不全之劑量調整。WHO：${who.zh}。本工具未自行調整劑量。`, D.WHO_RENAL_CITE, 'DR-RENAL-WHO'));
  }
}

function applyPregnancy(cx, T, L) {
  const p = cx.p, e = lookup(D.DR_PREGNANCY, L.drug);
  if (!e || (!p.pregnant && !p.breastfeeding)) return;
  if (p.pregnant) {
    if (e.tw && e.tw.avoid) {
      const lv = e.tw.avoid === 'yes' ? 'warning' : 'info';
      fire(T, 'DR-PREG-TW', { drug: L.drug }, e.tw.text);
      L.warnings.push(A(lv, 'DR_PREGNANCY_TW', `懷孕使用 ${nm(L.drug)}`, `${e.tw.text}。${e.who && e.who.avoid !== e.tw.avoid ? `WHO：${e.who.text}` : ''}`, e.tw.cite, 'DR-PREG-TW'));
    } else if (e.who) {
      fire(T, 'DR-PREG-WHO', { drug: L.drug }, e.who.text);
      L.warnings.push(A(e.who.avoid === 'no' ? 'info' : 'warning', 'DR_PREGNANCY_WHO', `懷孕使用 ${nm(L.drug)}（${WHO_NOTE}）`, `台灣指引未載此藥於懷孕之安全性。WHO：${e.who.text}`, D.WHO_PREGNANCY_CITE, 'DR-PREG-WHO'));
    } else L.warnings.push(A('warning', 'DR_PREGNANCY_NODATA', `懷孕使用 ${nm(L.drug)}`, '台灣指引與本工具引用之 WHO 資料皆未載此藥於懷孕之安全性，須由專家評估。', TOOLC('未提供之資料'), 'DR-LABS-UNKNOWN'));
  }
  if (p.breastfeeding) {
    if (e.tw && e.tw.lactationAvoid) { fire(T, 'DR-PREG-TW', { drug: L.drug, breastfeeding: true }, e.tw.text); L.warnings.push(A('warning', 'DR_LACTATION_TW', `哺乳使用 ${nm(L.drug)}`, '哺乳婦女因考慮幼兒可能會有關節病變，除非必要否則不建議使用。', e.tw.cite, 'DR-PREG-TW')); }
    else if (e.who && /breast/i.test(e.who.text)) { fire(T, 'DR-PREG-WHO', { drug: L.drug, breastfeeding: true }, e.who.text); L.warnings.push(A('info', 'DR_LACTATION_WHO', `哺乳使用 ${nm(L.drug)}（${WHO_NOTE}）`, `WHO：${e.who.text}`, D.WHO_PREGNANCY_CITE, 'DR-PREG-WHO')); }
  }
}

function applyNotes(cx, T, L, regId) {
  const c = cx.p.conditions, drug = L.drug;
  if (drug === 'CS' || drug === 'TRD') {
    fire(T, 'DR-B6', { drug }, '每 250 mg 補充 B6 50 mg');
    L.warnings.push(A('info', 'DR_B6', `${nm(drug)}：補充維生素 B6`, '治療期間必須補充 Vitamin B6（每 250 mg CS／TRD 補充 50 mg B6）。', TW6('6.2.5 2-6', '治療期間必須補充 Vitamin B6 (50mg B6/250 mg CS, TRD)'), 'DR-B6'));
    const bad = [c.psychiatric ? '精神疾病' : null, c.epilepsy ? '癲癇症' : null, c.alcoholism ? '酗酒' : null].filter(Boolean);
    if (bad.length) L.warnings.push(A('danger', 'DR_CS_CONTRAINDICATED', `${nm(drug)} 為禁忌`, `${bad.join('、')}為 cycloserine／terizidone 之禁忌症。`, TW6('6.2.5 2-4', '精神疾病、癲癇症及酗酒為禁忌症'), 'DR-B6'));
  }
  if (drug === 'IPM' || drug === 'MPM') {
    fire(T, 'DR-CARBAPENEM-CLAV', { drug }, '每劑前給予 clavulanate');
    L.adjunct = { drug: 'AMX_CLV', name: nm('AMX_CLV'), text: '每劑前給予 clavulanate 125 mg；臨床上可用 Augmentin 1 g 錠（amoxicillin 875 mg＋clavulanate 125 mg）' };
    L.warnings.push(A('warning', 'DR_CARBAPENEM_CLAV', `${nm(drug)} 須合併 clavulanate`, drug === 'MPM' ? '表 12-1 註 b：MPM 為 beta-lactam 類抗生素，需合併使用 clavulanate；臨床上可用 Augmentin 1 g 錠。amoxicillin-clavulanate 不計為有效藥。' : '表 12-1 註 b 僅明寫 meropenem 需合併 clavulanate；表 13-2 註 2 與 WHO 則為 imipenem-cilastatin 與 meropenem 皆需於每劑前給予 clavulanate。', TW12('表 12-1', 'MPM 為 beta-lactam 類抗生素，需合併使用 clavulanate'), 'DR-CARBAPENEM-CLAV'));
  }
  if (drug === 'PTO') {
    fire(T, 'DR-ETO-PTO', {}, '國內無 ethionamide，以 prothionamide 取代');
    if (cx.d.inhMutation === 'inhA' || cx.d.inhMutation === 'both') L.warnings.push(A('warning', 'DR_PTO_INHA', 'inhA 突變：prothionamide 可能無效', 'inhA 基因突變造成的 INH 抗藥，也經常導致 ETO/PTO 抗藥；使用前宜以藥物感受性試驗證實有效。', TW13('13.3.1', 'inhA 基因突變造成的 INH 抗藥，也經常導致 ETO/PTO 抗藥'), 'DR-CROSS-RES'));
    if (cx.adult && L.availability.status === 'project_import') L.availability.note += '；18 歲以上須由 TMTC 團隊醫院申請';
  }
  if (drug === 'INH' && cx.d.inhMutation === 'katG') L.warnings.push(A('warning', 'DR_INH_KATG', 'katG 突變：高劑量 isoniazid 效果有限', '針對 inhA mutation，使用高劑量的 INH 可能仍有不錯的效果；但若是 katG mutation，效果就比較有限。', TW12('12.3.1'), 'DR-CROSS-RES'));
  if (drug === 'KM' && regId === 'LONG') L.warnings.push(A('warning', 'DR_KM_NOT_PREFERRED', 'kanamycin 不建議用於個人化長程處方', '第十二章：使用 amikacin 和 streptomycin 的治療成果優於使用 kanamycin 和 capreomycin；WHO 亦建議長程處方不納入 kanamycin。', TW12('12.3.2 1.1', '的 治 療 成 果 優 於 使 用'), 'DR-REG-LONG'));
  if (D.DR_AVAILABILITY[drug].status === 'project_import') fire(T, 'DR-CONSENT', { drug }, '專案進口藥品：須取得同意書');
}

/* ------------------------------------------------------------------ */
/* 資格與排除條件                                                        */
/* ------------------------------------------------------------------ */
const SEV3 = ['miliary', 'cns', 'bone_joint'];
const C_EXCL_BPAL = TW12('12.3.2 3.2、4.2', '嚴重肺外結核(粟粒性結核、中樞神經結核、骨關節結核)');
const C_AGE = TW12('12.3.5', '14 歲以下的兒童因為欠缺使用 Pa 的相關安全性報告，所以不建議 BPaLM/BPaL');
const C_PREG = TW12('12.3.5', 'Pa 在懷孕及哺乳婦女的相關安全性報告不足，故不建議使用 BPaLM/BPaL 處方');
const C_STREAM = TW12('12.3.2 5.', '排除小於 14 歲兒童、嚴重肺外結核及懷孕和哺乳婦女');
const C_T123 = TW12('表 12-3', '因此目前欠缺足夠臨床證據來檢驗新型短程處方使用在這些特殊族群的成效');
const C_LZD = TW12('12.4.1 2. Linezolid', '建議避免使用含有 LZD 的處方');
const C_WHO_T231 = HB25('Table 2.3.1（p. 72）', 'except for CNS TB, osteoarticular TB & disseminated TB with multi-organ involvement.');
const C_WHO_EXPO = GL26('Rec B1.1 remarks（p. 55–56）', 'When exposure is greater than 1 month, these patients may still receive these regimens if resistance to the specific medicines with such exposure has been ruled out.');
const mk = (id, label, result, detail, c, ruleId, required = true) => ({ id, label, result, resultLabel: DR_RESULT_LABEL[result], detail, source: c.source, cite: c, ruleId, required });

function regimenDrugs(cx, regId) {
  const reg = D.DR_REGIMENS[regId]; const out = [];
  for (const ph of reg.phases) for (const x of ph.drugs) if (!out.includes(x.drug)) out.push(x.drug);
  if (regId === 'BDLLFXC') { const v = bdlVariant(cx); return out.filter((d) => v.drugs.includes(d)); }
  return out;
}
function bdlVariant(cx) {
  const fq = cx.d.dst.fq, lfxOk = fq !== 'R' && !cx.intol.has('LFX');
  if (lfxOk && fq === 'S') return { code: 'BDLLfx', drugs: ['BDQ', 'DLM', 'LZD', 'LFX'], why: 'FQ 藥敏為敏感：去除 clofazimine' };
  if (lfxOk) return { code: 'BDLLfxC', drugs: ['BDQ', 'DLM', 'LZD', 'LFX', 'CFZ'], why: 'FQ 藥敏未知：五種藥物全部使用' };
  return { code: 'BDLC', drugs: ['BDQ', 'DLM', 'LZD', 'CFZ'], why: fq === 'R' ? 'FQ 藥敏為抗藥：去除 levofloxacin' : 'levofloxacin 無法使用：以 clofazimine 取代並比照 FQ 抗藥處理' };
}

function criteriaFor(cx, regId, T) {
  const { p, d, sev } = cx, s = d.dst, age = p.ageYears, reg = D.DR_REGIMENS[regId];
  const out = [];
  const push = (c) => { out.push(c); if (c.result !== 'pass') fire(T, c.ruleId, { regimen: regId, criterion: c.id, result: c.result }, `${c.label}：${DR_RESULT_LABEL[c.result]}`); };
  const drugs = regimenDrugs(cx, regId);
  const has = (x) => drugs.includes(x);
  const family = ['BPALM', 'BPAL', 'BPALC'].includes(regId) ? 'bpal' : ['BLMZ', 'BLLFXCZ', 'BDLLFXZ'].includes(regId) ? 'mod9' : regId.startsWith('ORAL9') ? 'oral9' : regId.startsWith('STREAM') ? 'stream' : regId === 'BDLLFXC' ? 'bdl' : regId === 'LONG' ? 'long' : 'ref';
  const siteLabel = DR_SITE_LABEL[d.site];

  if (family === 'ref') {
    push(mk('reference', '指引僅提及此處方', 'caution', reg.referenceReason, reg.cite, 'DR-REF-ONLY', false));
    if (regId === 'NEXT') push(mk('table_12_3', '表 12-3 所列適用族群', (age < 14 || p.pregnant || p.breastfeeding || SEV3.includes(d.site) || s.fq === 'R') ? 'fail' : 'pass', '表 12-3：未滿 14 歲、嚴重肺外結核、懷孕／哺乳婦女、pre-XDR 與 XDR-TB 皆不適用。', C_T123, 'DR-EXCL-STREAM', false));
    else push(mk('indication', '適應症：pre-XDR-TB', s.fq === 'R' ? 'pass' : 'fail', '此處方為針對 pre-XDR-TB 之研究處方（12.3.3 附註）。', reg.cite, 'DR-REF-ONLY', false));
    return out;
  }
  if (family === 'long') {
    push(mk('rr', 'RMP 抗藥之結核病', 'pass', `${cx.cls}：個人化長程處方適用於所有 MDR/RR-TB，包括兒童、嚴重肺結核、嚴重肺外結核、懷孕／哺乳、pre-XDR 與 XDR-TB（表 12-3）。`, reg.cite, 'DR-REG-LONG'));
    if (p.pregnant) push(mk('pregnancy', '懷孕：避免 ETO/PTO 與針劑', 'caution', '若選擇個人化長程處方，宜避免使用 ETO（國內為 PTO）和針劑；組成時已將其視為不可用。', TW12('12.3.5', '宜避免使用 ETO 和針劑'), 'DR-PREG-AVOID', false));
    return out;
  }

  /* 年齡 */
  if (family === 'bpal' || family === 'stream') {
    const c = family === 'stream' ? C_STREAM : C_AGE, rid = family === 'stream' ? 'DR-EXCL-STREAM' : 'DR-EXCL-AGE14';
    if (age < 14) push(mk('age', '年齡 14 歲以上', 'fail', family === 'stream' ? 'STREAM stage 2 處方排除小於 14 歲兒童。' : '14 歲以下的兒童因欠缺使用 pretomanid 的安全性報告，不建議含 Pa 之處方。', c, rid));
    else if (age < 15) push(mk('age', '年齡 14 歲以上', 'caution', '滿 14 歲：放行。指引正文寫法為「14 歲以下兒童」（表 12-3 為「< 14y/o」），恰 14 歲之歸屬未明載；WHO 為 14 歲以上適用。', c, rid, false));
    else push(mk('age', '年齡 14 歲以上', 'pass', '符合。', c, rid));
  } else push(mk('age', '年齡', 'pass', family === 'oral9' ? '表 12-3：未滿 14 歲兒童可使用（須排除嚴重結核病）。' : `WHO：所有年齡皆適用（${WHO_NOTE}）。`, family === 'oral9' ? C_T123 : reg.cite, reg.ruleId));

  /* pretomanid 於體重未滿 30 kg：無來源提供劑量，亦無來源明文排除 */
  if (family === 'bpal' && p.weightKg < 30) push(mk('pa_weight', 'WHO：pretomanid 之體重分級自 30 kg 起', 'caution', `體重 ${round1(p.weightKg)} kg：WHO Annex 4 僅自 30 kg 之體重分級起列有 pretomanid 劑量，且同表 linezolid 於未滿 36 kg 為 300 mg（${WHO_NOTE}）；台灣表 12-2 為固定劑量、未設體重下限。無任何來源明文排除，亦無來源提供此體重之 pretomanid 劑量：是否使用須由專家決定。`, D.WHO_A42_CITE, 'DR-WHO-CRITERIA', false));

  /* 懷孕／哺乳 */
  const pb = p.pregnant || p.breastfeeding, pbTxt = [p.pregnant ? '懷孕' : null, p.breastfeeding ? '哺乳' : null].filter(Boolean).join('、');
  if (family === 'bpal') push(mk('pregnancy', '非懷孕、非哺乳', pb ? 'fail' : 'pass', pb ? `${pbTxt}：pretomanid 在懷孕及哺乳婦女的安全性報告不足，不建議含 Pa 之處方。` : '符合。', C_PREG, 'DR-EXCL-PREG-PA'));
  else if (family === 'stream') push(mk('pregnancy', '非懷孕、非哺乳', pb ? 'fail' : 'pass', pb ? `${pbTxt}：STREAM stage 2 處方排除懷孕和哺乳婦女。` : '符合。', C_STREAM, 'DR-EXCL-STREAM'));
  else if (regId === 'ORAL9') {
    if (p.pregnant) push(mk('pregnancy', '懷孕：不宜使用 ETO/PTO', 'fail', '懷孕婦女宜避免 ETO（國內為 PTO）：應改用「LZD 替換」之 9 個月處方（以 2 個月之 LZD 取代）。', TW12('12.3.2 2.3', '可將加強期的 ETO 替換成 2 個月的 LZD'), 'DR-PREG-AVOID'));
    else if (p.breastfeeding) push(mk('pregnancy', 'WHO：哺乳僅適用 LZD 替換之處方', 'fail', `WHO 之處方選擇表於 9 個月處方之「懷孕／哺乳」欄註明僅限 LZD 替換之變體（${WHO_NOTE}）；台灣表 12-3 之註 ¶ 與正文僅述懷孕婦女以 LZD 取代 ETO，哺乳婦女未明載。排除條件取聯集：哺乳婦女請改用「LZD 替換」之 9 個月處方。`, HB25('Table 2.3.1（p. 72）', 'Only Lzd variation'), 'DR-WHO-CRITERIA'));
  } else if (regId === 'ORAL9_LZD' && pb) push(mk('pregnancy', '懷孕／哺乳', 'pass', '懷孕婦女可用 2 個月的 LZD 取代 ETO；另須避免針劑。', TW12('表 12-3', '由於 ETO 有致畸胎的風險，針對懷孕婦女可用 2 個月的 LZD 來取代 ETO'), 'DR-REG-ORAL9-LZD'));
  else if (pb) push(mk('pregnancy', '懷孕／哺乳', 'pass', `WHO：此處方可用於懷孕與哺乳婦女${family === 'mod9' ? '（修改版 9 個月處方中以 BLMZ 為優先）' : ''}。`, reg.cite, reg.ruleId));

  /* 部位 */
  {
    const site = d.site; let c;
    const twList = family === 'oral9' ? [...SEV3, 'pericardial'] : SEV3;
    const twCite = family === 'oral9' ? TW12('12.3.2 2.2', '嚴重肺外結核(粟粒性結核、中樞神經結核、骨關節結核、心包膜結核)') : family === 'stream' ? C_STREAM : C_EXCL_BPAL;
    if (reg.source === 'TW' && twList.includes(site)) c = mk('site', '非嚴重肺外結核', 'fail', `${siteLabel}屬嚴重肺外結核：此處方不適用，臨床上建議以個人化長程治療為佳。`, twCite, family === 'stream' ? 'DR-EXCL-STREAM' : 'DR-EXCL-SEVERE-EP');
    else if (['cns', 'bone_joint', 'disseminated', 'miliary'].includes(site)) c = mk('site', '非嚴重肺外結核', 'fail', `${siteLabel}：WHO 排除中樞神經、骨關節及多器官之全身性結核${site === 'miliary' ? '（粟粒性結核屬全身性結核）' : ''}${reg.source === 'TW' ? '；台灣指引之條文未列此部位，排除條件取聯集' : ''}。`, C_WHO_T231, 'DR-WHO-CRITERIA');
    else if (site === 'pericardial' && (family === 'stream' || family === 'bdl')) c = mk('site', '非嚴重肺外結核', 'unknown', family === 'stream' ? '心包膜結核：STREAM 之「嚴重肺外結核」未定義（9 個月處方之條文將心包膜結核列為嚴重肺外結核，BPaLM/BPaL 之條文則未列）。邊界不明，須專家確認。' : '心包膜結核：WHO 之「嚴重肺外結核」定義包含心包膜結核，但此處方之建議備註僅排除中樞神經、骨關節與全身性結核。WHO 內部寫法不一，須專家確認。', family === 'stream' ? C_STREAM : HB25('§4.2.1（p. 90）', 'people with severe extrapulmonary TB'), family === 'stream' ? 'DR-EXCL-STREAM' : 'DR-WHO-CRITERIA');
    else if (site === 'pericardial') c = mk('site', '非嚴重肺外結核', 'caution', '心包膜結核：此處方之排除條文未列心包膜結核，惟 9 個月處方與 WHO 之定義將其列為嚴重肺外結核。請專家確認。', twCite, 'DR-EXCL-SEVERE-EP', false);
    else if (family === 'oral9' && age < 15 && !['pulmonary', 'lymph'].includes(site)) c = mk('site', '非嚴重肺外結核', 'fail', `兒童：淋巴結核以外的肺外結核（${siteLabel}）屬嚴重肺外結核，建議個人化長程處方。`, TW12('12.3.5', '在排除嚴重結核病(雙側肺浸潤或有開洞性病灶)及嚴重肺外結核(淋巴結核以'), 'DR-CHILD-ORAL9');
    else if ((family === 'oral9' || family === 'bdl') && age < 18 && !['pulmonary', 'lymph'].includes(site)) c = mk('site', '非嚴重肺外結核', 'unknown', `${siteLabel}：兒童之定義為「淋巴結核以外的肺外結核」即屬嚴重；${age < 15 ? 'WHO 對未滿 15 歲者亦同，但此處方之建議備註僅排除中樞神經、骨關節與全身性結核' : '15–17 歲適用成人或兒童定義，指引未載'}。邊界不明，須專家確認。`, family === 'oral9' ? TW12('12.3.5', '在排除嚴重結核病(雙側肺浸潤或有開洞性病灶)及嚴重肺外結核(淋巴結核以') : HB25('§4.2.1（p. 90）', 'people with severe extrapulmonary TB'), family === 'oral9' ? 'DR-CHILD-ORAL9' : 'DR-WHO-CRITERIA');
    else c = mk('site', '非嚴重肺外結核', 'pass', site === 'pulmonary' ? '肺結核。' : `${siteLabel}：未列於此處方之排除部位${reg.source === 'TW' ? '（成人非嚴重肺外結核使用短程處方之條件與療程，指引未明載）' : ''}。`, twCite.source === 'TW' && reg.source === 'TW' ? twCite : C_WHO_T231, reg.source === 'TW' ? 'DR-EXCL-SEVERE-EP' : 'DR-WHO-CRITERIA');
    push(c);
  }

  /* fluoroquinolone */
  if (regId === 'BPALM') {
    if (s.fq === 'R') push(mk('fq', 'FQ 未證實抗藥', 'fail', 'FQ 抗藥（pre-XDR-TB）：表 12-3 之 BPaLM 不適用於 pre-XDR-TB；得知 FQ 抗藥時停掉 MFX，改用 BPaL。', TW12('12.3.2 3.3', '若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX'), 'DR-EXCL-FQ'));
    else push(mk('fq', 'FQ 未證實抗藥', 'pass', s.fq === 'S' ? 'FQ 藥敏為敏感。' : 'FQ 藥敏未知：WHO 建議先以 BPaLM 開始，待藥敏結果再調整；之後得知 FQ 抗藥時改為 BPaL。', s.fq === 'S' ? reg.cite : GL26('Rec B1.1 remarks（p. 56）', 'When resistance to fluoroquinolones is unknown, the regimen should be started as BPaLM and then adjusted based on the DST results.'), s.fq === 'S' ? 'DR-REG-BPALM' : 'DR-WHO-CRITERIA'));
  } else if (regId === 'BPAL') {
    if (s.fq === 'R') push(mk('fq', '適應症：pre-XDR-TB 或無法使用 MFX', 'pass', 'FQ 抗藥（pre-XDR-TB）：BPaL 可用於 pre-XDR-TB。', reg.cite, 'DR-REG-BPAL'));
    else if (cx.intol.has('MFX')) push(mk('fq', '適應症：pre-XDR-TB 或無法使用 MFX', 'pass', '無法使用 moxifloxacin：BPaLM 停掉 MFX 即為 BPaL。', TW12('12.3.2 3.3', '若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX'), 'DR-REG-BPAL'));
    else push(mk('fq', '適應症：pre-XDR-TB 或無法使用 MFX', 'fail', `FQ 藥敏為${s.fq === 'S' ? '敏感' : '未知'}且可使用 moxifloxacin：應使用 BPaLM（WHO：FQ 藥敏未知時先以 BPaLM 開始）。BPaL 用於 pre-XDR-TB，或 BPaLM 無法使用 MFX／得知 FQ 抗藥時。`, reg.cite, 'DR-REG-BPAL'));
  } else if (regId === 'BPALC') {
    push(mk('fq', '適應症：pre-XDR-TB（FQ 抗藥）', s.fq === 'R' ? 'pass' : 'fail', s.fq === 'R' ? 'FQ 抗藥。' : 'BPaLC 為重症肺結核之 pre-XDR-TB 之處方；FQ 未證實抗藥者使用 BPaLM。', reg.cite, 'DR-REG-BPALC'));
  } else if (family === 'oral9' || family === 'mod9') {
    const c = family === 'oral9' ? TW12('12.3.2 2.2', '已知或懷疑對 FQ 抗藥') : reg.cite;
    const rid = family === 'oral9' ? 'DR-EXCL-FQ' : 'DR-REG-MOD9';
    if (s.fq === 'R') push(mk('fq', '已排除 FQ 抗藥', 'fail', 'FQ 抗藥：此處方不適用。', c, rid));
    else if (s.fq === 'U') push(mk('fq', '已排除 FQ 抗藥', 'unknown', 'FQ 藥敏未知：此處方之前提為已排除 FQ 抗藥（台灣指引：已知或懷疑對 FQ 抗藥者排除；WHO：須先排除 FQ 抗藥）。請補 FQ 藥敏（快速分子檢測）。', c, rid));
    else push(mk('fq', '已排除 FQ 抗藥', 'pass', 'FQ 藥敏為敏感。', c, rid));
  } else if (family === 'stream') {
    if (s.fq === 'R') push(mk('fq', '非 pre-XDR／XDR-TB', 'fail', '表 12-3：STREAM 處方不適用於 pre-XDR 與 XDR-TB。', C_T123, 'DR-EXCL-FQ'));
    else if (s.fq === 'U') push(mk('fq', '非 pre-XDR／XDR-TB', 'unknown', 'FQ 藥敏未知：表 12-3 之 STREAM 處方不適用於 pre-XDR-TB，開立前請確認 FQ 藥敏。', C_T123, 'DR-EXCL-FQ', false));
    else push(mk('fq', '非 pre-XDR／XDR-TB', 'pass', 'FQ 藥敏為敏感。', C_T123, 'DR-EXCL-FQ'));
  } else if (family === 'bdl') {
    const v = bdlVariant(cx);
    push(mk('fq', `依 FQ 藥敏決定組成：${v.code}`, 'pass', `${v.why}。`, GL26('p. 92–93；HB25 p. 91'), 'DR-REG-BDLLFXC'));
  }

  /* pre-XDR 之嚴重度（WHO 2026） */
  if (s.fq === 'R' && ['BPAL', 'BPALC', 'BDLLFXC'].includes(regId)) {
    const sv = sev.who.severe, c = GL26('Rec B1.1a、B1.1b、B1.2b（p. 55, 92）', 'defined by the presence of cavitary lesions on chest radiography and high bacillary load shown by sputum smear results of 1+ or higher positivity, or smear results of 2+ or higher');
    const def = '重症肺結核之 pre-XDR-TB＝胸部 X 光有空洞且塗片 1+ 以上，或塗片 2+ 以上';
    if (regId === 'BPAL') push(mk('who_severity', 'WHO 2026：pre-XDR-TB 之嚴重度', sv === false ? 'pass' : 'caution', sv === true ? `依 WHO 定義為重症（${sev.who.basis}）：WHO 2026 建議改用 BPaLC；台灣指引（依 WHO 2022）之 BPaL 未區分嚴重度。請專家決定。` : sv == null ? `嚴重度無法判定（${sev.who.basis}）：WHO 2026 建議非重症用 BPaL、重症用 BPaLC；台灣指引未區分。開立前請確認。` : `非重症（${def}）。`, c, 'DR-SEV-WHO', false));
    else if (regId === 'BPALC') push(mk('who_severity', '適應症：重症肺結核之 pre-XDR-TB', sv === true ? 'pass' : sv === false ? 'fail' : 'unknown', sv === true ? `重症（${sev.who.basis}）。` : sv === false ? `非重症：WHO 建議使用 BPaL。（${def}）` : `嚴重度無法判定（${sev.who.basis}）：此處方以重症為適應症，請補空洞與塗片分級。`, c, 'DR-SEV-WHO'));
    else push(mk('who_severity', '非重症肺結核之 pre-XDR-TB', sv === false ? 'pass' : sv === true ? 'fail' : 'unknown', sv === true ? `重症（${sev.who.basis}）：WHO 建議不使用 BDLC，改用 BPaLC 或個人化長程處方。` : sv === false ? '非重症。' : `嚴重度無法判定（${sev.who.basis}）：BDLC 僅建議用於非重症之 pre-XDR-TB，請補空洞與塗片分級。`, c, 'DR-SEV-WHO'));
  }

  /* 嚴重肺結核 */
  if (family === 'oral9') {
    const sp = sev.tw.severePtb, isChild = age < 15;
    const c = isChild ? TW12('12.3.5', '在排除嚴重結核病(雙側肺浸潤或有開洞性病灶)及嚴重肺外結核(淋巴結核以') : TW12('12.3.2 2.2', '嚴重肺結核(雙側空洞病灶)');
    const rid = isChild ? 'DR-CHILD-ORAL9' : 'DR-EXCL-SEVERE-PTB';
    if (sp === true) push(mk('severe_ptb', '非嚴重肺結核', 'fail', `嚴重肺結核（${sev.tw.basis}）：不建議使用 9 個月全口服處方，可使用 BPaLM/BPaL 或個人化長程處方。`, c, rid));
    else if (sp == null) push(mk('severe_ptb', '非嚴重肺結核', 'unknown', `未提供足以判定之影像資料（${sev.tw.basis}）：嚴重肺結核為此處方之排除條件，須先確認是否有空洞及其範圍。`, c, rid));
    else push(mk('severe_ptb', '非嚴重肺結核', 'pass', `非嚴重肺結核（${sev.tw.basis}）。`, c, rid));
    const ex = sev.who.extensive, cw = HB25('§5.1.1（p. 103–104）', 'patients without extensive TB disease and without severe extrapulmonary TB');
    if (ex === true && sp !== true) push(mk('who_extensive', 'WHO：非廣泛肺結核', 'fail', 'WHO 之廣泛肺結核另包含「廣泛肺實質破壞」：9 個月全口服處方不適用（排除條件取聯集）。', cw, 'DR-WHO-CRITERIA'));
    else if (ex == null && sp === false) push(mk('who_extensive', 'WHO：非廣泛肺結核', 'unknown', 'WHO 之廣泛肺結核另包含「廣泛肺實質破壞」；未提供此項資料，開立前請確認。', cw, 'DR-WHO-CRITERIA', false));
  } else if (sev.tw.severePtb === true && (family === 'bpal' || family === 'stream')) {
    push(mk('severe_ptb', '嚴重肺結核之考量', 'caution', regId === 'BPALM' || regId === 'BPALC' ? '嚴重肺結核可使用，但此為固定 6 個月處方，痰液陰轉或臨床改善不如預期時，會面臨是否調整處方或停藥追蹤復發的困境。' : regId === 'BPAL' ? '嚴重肺結核可使用；BPaL 藥物種類少，且常因副作用導致 LZD 使用時間或劑量不足，延長治療時需注意處方完整性及續發性抗藥的風險。' : 'STREAM stage 2 之處方也可考慮用於嚴重肺結核，並可視痰液陰轉情況延長加強期；對照處方使用針劑時間最長，延長時需特別小心腎功能及聽力。', TW12('12.3.5', 'BPaLM 為固定 6 個月處方，當痰液陰轉或臨床改善不如預期時'), 'DR-SEV-TW', false));
  }

  /* 處方成分之抗藥 */
  {
    const comp = drugs.filter((x) => !['LFX', 'MFX'].includes(x));
    const soft = family === 'oral9' ? ['EMB', 'PZA'] : family === 'mod9' ? ['PZA'] : [];
    const hard = comp.filter((x) => !soft.includes(x) && cx.dstOf(x) === 'R'), softR = comp.filter((x) => soft.includes(x) && cx.dstOf(x) === 'R');
    const kmCross = has('KM') && s.amk === 'R';
    if (hard.length) push(mk('resistance', '處方成分無抗藥', 'fail', `藥敏為抗藥：${hard.map(nm).join('、')}${kmCross ? '（kanamycin 與 amikacin 的交互抗藥性高）' : ''}。${cx.cls === 'XDR-TB' ? 'XDR-TB 原則上採用個人化處方。' : '處方成分抗藥者此處方不適用。'}`, cx.cls === 'XDR-TB' ? TW12('12.3.4', '原則上採用個人化處方，但由於此類病人藥物選擇少') : reg.source === 'TW' ? TW12('12.4.2', '需考慮短程處方治療失敗，轉換成個人化長程處方') : HB25('§4.1.1、§4.2.1、§5.2.1'), cx.cls === 'XDR-TB' ? 'DR-XDR' : reg.source === 'TW' ? 'DR-EVT-FAIL' : 'DR-WHO-CRITERIA'));
    else if (softR.length) push(mk('resistance', '處方成分無抗藥', 'unknown', `${softR.map(nm).join('、')}藥敏為抗藥：WHO 稱${family === 'oral9' ? ' ethambutol 與 pyrazinamide 之藥敏結果不影響此處方之資格' : '證實 pyrazinamide 抗藥時可停用該藥而續用其餘藥物'}；台灣指引未載。本工具不輸出抗藥藥物之劑量，是否仍採用此處方須專家確認。`, HB25(family === 'oral9' ? '§5.1.1（p. 103–104）' : '§5.2.2（p. 119, 122–123）', family === 'oral9' ? 'Results of DST for ethambutol and pyrazinamide do not affect eligibility' : 'If resistance to pyrazinamide is confirmed, the drug can be discontinued.'), 'DR-WHO-CRITERIA'));
    else push(mk('resistance', '處方成分無抗藥', 'pass', '處方成分無藥敏證實之抗藥。', reg.cite, reg.ruleId));
    // WHO：BDQ 或 LZD 抗藥者不適用任何 6 個月或 9 個月處方
    const other = ['bdq', 'lzd'].filter((k) => s[k] === 'R' && !comp.some((x) => D.DR_DRUGS[x].dstKey === k));
    if (other.length && !hard.length) push(mk('group_a_resistance', 'bedaquiline 與 linezolid 無抗藥', 'fail', 'WHO：對 bedaquiline 或 linezolid 抗藥者，不論 FQ 藥敏，皆不適用 6 個月或 9 個月處方。', HB25('§5.2.1（p. 117）', 'Patients who have resistance to bedaquiline or linezolid, regardless of FQ susceptibility, are not eligible for the 6-month regimens or any of the 9-month regimens.'), 'DR-WHO-CRITERIA'));
    // 未知之 BDQ／LZD 藥敏：不阻擋
    const unk = comp.filter((x) => ['BDQ', 'LZD'].includes(x) && cx.dstOf(x) === 'U');
    if (unk.length && !hard.length) push(mk('dst_unknown', 'bedaquiline／linezolid 藥敏', 'unknown', `${unk.map(nm).join('、')}藥敏未知：開立前請確認（疾管署可提供基因定序，仍仰賴傳統藥敏）。`, TW12('12.4.1', '目前 BDQ 的分子抗藥性檢測可由疾管署提'), 'DR-LABS-UNKNOWN', false));
    // 交叉抗藥
    const cross = [];
    if (has('BDQ') && s.cfz === 'R' && s.bdq !== 'R') cross.push(['clofazimine 抗藥', 'bedaquiline', s.bdq]);
    if (has('CFZ') && s.bdq === 'R' && s.cfz !== 'R') cross.push(['bedaquiline 抗藥', 'clofazimine', s.cfz]);
    if (has('Pa') && s.dlm === 'R' && s.pa !== 'R') cross.push(['delamanid 抗藥', 'pretomanid', s.pa]);
    if (has('DLM') && s.pa === 'R' && s.dlm !== 'R') cross.push(['pretomanid 抗藥', 'delamanid', s.dlm]);
    for (const [why, target, st] of cross) {
      const twc = /bedaquiline|clofazimine/.test(why) && /bedaquiline|clofazimine/.test(target);
      if (regId === 'BPALM' || regId === 'BPAL' || regId === 'BPALC' || family === 'bdl') { if (/delamanid 抗藥/.test(why) || (family === 'bdl' && s.cfz === 'R')) continue; }
      push(mk(`cross_${target}`, `交叉抗藥：${target}`, st === 'S' ? 'caution' : 'unknown', `${why}：${twc ? 'BDQ 與 CFZ 有交叉抗藥的情況' : 'WHO：delamanid 與 pretomanid 可能交叉抗藥'}；${target} 藥敏為${st === 'S' ? '敏感，仍請留意' : '未知，須先以藥敏確認'}。`, twc ? TW12('12.4.1 1. Bedaquiline', 'BDQ 與 CFZ 有交叉抗藥的情況') : HB25('p. 87', 'Previous exposure to delamanid may suggest cross-resistance to pretomanid and exposure to clofazimine may suggest cross-resistance to bedaquiline.'), 'DR-CROSS-RES', st !== 'S'));
    }
    // WHO：BPaL 類另列 DLM 抗藥；BDL 類列 CFZ 抗藥（即使未使用）
    if (family === 'bpal' && s.dlm === 'R') push(mk('who_resistance', 'WHO：無 delamanid 抗藥', 'fail', 'WHO：對 bedaquiline、linezolid、delamanid 或 pretomanid 有抗藥證據者不適用（delamanid 與 pretomanid 可能交叉抗藥）。', HB25('§4.1.1（p. 76）', 'no evidence of resistance to bedaquiline, linezolid, delamanid or pretomanid'), 'DR-WHO-CRITERIA'));
    if (family === 'bdl' && s.cfz === 'R' && !has('CFZ')) push(mk('who_resistance', 'WHO：無 clofazimine 抗藥', 'fail', 'WHO：對 bedaquiline、delamanid、linezolid 或 clofazimine 有抗藥紀錄者不適用此處方。', HB25('§4.2.1（p. 90）', 'documented resistance to bedaquiline, delamanid, linezolid or clofazimine'), 'DR-WHO-CRITERIA'));
  }

  /* 無法使用之藥物 */
  {
    const fqChoice = reg.phases.some((ph) => ph.drugs.some((x) => x.choiceGroup === 'FQ'));
    const bad = drugs.filter((x) => cx.intol.has(x) && !(fqChoice && ['LFX', 'MFX'].includes(x)));
    if (fqChoice && cx.intol.has('LFX') && cx.intol.has('MFX')) bad.push('LFX', 'MFX');
    if (bad.length) push(mk('intolerance', '處方成分皆可使用', 'fail', `已列為無法使用：${uniq(bad).map(nm).join('、')}。${regId === 'BPALM' && bad.includes('MFX') ? '無法使用 MFX 時改用 BPaL。' : '標準化處方之成分無法使用時，此處方不適用。'}`, reg.source === 'TW' ? TW12('12.4.2', '因副作用導致處方中的藥物需要永久停用，尤其是核心藥物') : HB25('§4.1.1（p. 76）', 'no known allergy to any of the BPaLM component drugs'), reg.source === 'TW' ? 'DR-EVT-FAIL' : 'DR-WHO-CRITERIA'));
  }
  if (has('KM') || has('AMK') || has('SM')) {
    const c = p.conditions, bad = [c.hearingImpairment ? '聽神經障礙' : null, c.myastheniaGravis ? '重症肌無力' : null].filter(Boolean);
    if (bad.length) push(mk('ag_contra', '無針劑之禁忌症', 'fail', `${bad.join('、')}為 aminoglycoside 之禁忌症。`, TW6('6.2.2 2-4', '孕婦、聽神經障礙者、重症肌無力病人為禁忌症'), 'DR-PREG-TW'));
  }

  /* 先前用藥史（WHO） */
  {
    const list = family === 'bpal' ? uniq([...drugs, 'BDQ', 'LZD', 'Pa', 'DLM', 'CFZ', ...(regId === 'BPALM' ? ['MFX', 'LFX'] : [])])
      : family === 'bdl' ? ['BDQ', 'LZD', 'DLM', 'CFZ']
        : family === 'oral9' ? uniq(['BDQ', 'LFX', 'MFX', 'CFZ', ...(regId === 'ORAL9' ? ['PTO'] : ['LZD'])])
          : family === 'mod9' ? drugs.filter((x) => !['PZA', 'LFX', 'MFX'].includes(x)) : [];
    if (list.length) {
      const exp = list.filter((x) => cx.exposed(x));
      const unres = uniq(exp.filter((x) => cx.dstOf(x) !== 'S' && cx.dstOf(x) !== 'R').map((x) => (['LFX', 'MFX'].includes(x) ? 'fluoroquinolone' : nm(x))));
      const c = family === 'bpal' || family === 'bdl' ? C_WHO_EXPO : HB25(family === 'oral9' ? '§5.1.1（p. 103–104）' : '§5.2.1（p. 117）');
      if (unres.length) push(mk('prior_exposure', 'WHO：先前用藥史', 'unknown', `曾使用一個月以上而尚未以藥敏排除抗藥：${unres.join('、')}。WHO：曾用藥超過 1 個月者，須排除該藥之抗藥後才可使用此處方。`, c, 'DR-WHO-EXPOSURE'));
      else if (!d.exposureGiven) push(mk('prior_exposure', 'WHO：先前用藥史', 'unknown', `未提供用藥史：WHO 以「曾使用處方中藥物（${uniq(list.map((x) => (['LFX', 'MFX'].includes(x) ? 'fluoroquinolone' : nm(x)))).join('、')}）未滿 1 個月，或已排除抗藥」為條件。開立前請確認。`, c, 'DR-WHO-EXPOSURE', false));
      else push(mk('prior_exposure', 'WHO：先前用藥史', 'pass', exp.length ? '曾使用之藥物皆已由藥敏證實敏感。' : '無一個月以上之相關用藥史。', c, 'DR-WHO-EXPOSURE'));
    }
    if (family === 'bdl') {
      const c = HB25('§4.2.1（p. 90）', 'people in whom the most recent episode of MDR/RR-TB treatment has failed');
      if (d.priorFailure === true) push(mk('prior_failure', 'WHO：最近一次 MDR 治療未失敗', 'fail', 'WHO：最近一次 MDR/RR-TB 治療失敗者不適用此處方。', c, 'DR-WHO-CRITERIA'));
      else if (d.priorFailure == null) push(mk('prior_failure', 'WHO：最近一次 MDR 治療未失敗', 'unknown', '未提供：WHO 排除最近一次 MDR/RR-TB 治療失敗者。開立前請確認。', c, 'DR-WHO-CRITERIA', false));
    }
  }

  /* linezolid 之起始條件 */
  if (has('LZD')) {
    const l = d.labs, hits = [], miss = [];
    if (l.hb != null) { if (l.hb < 8) hits.push(`Hb ${l.hb} g/dL（<8）`); } else miss.push('血色素');
    if (l.plt != null) { if (l.plt < 75) hits.push(`血小板 ${l.plt}×10^3/µL（<75）`); } else miss.push('血小板');
    if (cx.adult) { if (cx.bmiRaw != null) { if (cx.bmiRaw < 17) hits.push(`BMI ${cx.bmiRaw >= 16.95 ? cx.bmiRaw.toFixed(2) : cx.bmi}（<17）`); } else miss.push('身高（計算 BMI）'); }
    if (d.neuropathyGrade != null) { if (d.neuropathyGrade >= 3) hits.push(`治療前 Grade ${d.neuropathyGrade} 周邊神經病變`); } else miss.push('周邊神經病變分級');
    if (hits.length) push(mk('lzd_avoid', '無 linezolid 之起始避免條件', 'fail', `${hits.join('、')}：台灣指引建議避免使用含有 LZD 的處方。（WHO 將這些條件列為相對排除，可於矯正後由專家評估；本工具取較保守者。）`, C_LZD, 'DR-LZD-AVOID'));
    else if (miss.length) push(mk('lzd_avoid', '無 linezolid 之起始避免條件', 'unknown', `未提供：${miss.join('、')}。台灣指引：Hb<8 g/dL、PLT<75,000/mm3、BMI<17 kg/m2、治療前 Grade 3–4 周邊神經病變者建議避免含 LZD 之處方。開立前請確認。`, C_LZD, 'DR-LZD-AVOID', false));
    else push(mk('lzd_avoid', '無 linezolid 之起始避免條件', 'pass', '血色素、血小板、BMI 與周邊神經病變皆未達避免使用之門檻。', C_LZD, 'DR-LZD-AVOID'));
    if (!cx.adult) push(mk('lzd_bmi_child', 'BMI 門檻（兒童）', 'caution', '「BMI<17 kg/m2 建議避免含 LZD 之處方」為成人數值；指引未提供兒童之 BMI 門檻，本工具不據以判定。', TOOLC('兒童之 BMI 門檻'), 'DR-LABS-UNKNOWN', false));
    const wh = [];
    if (l.anc != null && l.anc < 750) wh.push(`嗜中性球 ${l.anc}/µL（<750）`);
    if (l.plt != null && l.plt >= 75 && l.plt < 150) wh.push(`血小板 ${l.plt}×10^3/µL（<150）`);
    if (wh.length) {
      const strict = regId === 'ORAL9_LZD';
      push(mk('lzd_who', 'WHO：linezolid 之其他起始條件', strict ? 'fail' : 'caution', strict ? `${wh.join('、')}：WHO 對 9 個月處方之 LZD 替換，要求起始時 Hb 高於 8 g/dL、嗜中性球高於 750/mm3、血小板高於 150,000/mm3。` : `${wh.join('、')}：WHO 建議謹慎（宜於一週內複驗後再決定）；台灣指引之門檻為 PLT<75,000/mm3，未列嗜中性球。`, HB25(strict ? '§5.1.1（p. 103–104）' : '§4.1.1（p. 76–77）', strict ? 'serum Hb above 8 g/dL, neutrophils above 750 mm3 and platelets above 150 000/mm3 at the start of treatment' : 'caution is advised in patients with these conditions'), 'DR-WHO-LZD-LAB', strict));
    }
  }

  /* QT、肝、交互作用、其他 */
  const qtDrugs = drugs.filter((x) => D.DR_DRUGS[x].qt);
  if (qtDrugs.length) {
    const q = d.labs.qtcMs, c = HB25('§4.1.1（p. 76–77）；Annex 1（p. 252）', 'a QTcF interval of >500 msec (confirmed by repeat ECG)');
    if (q != null && q > 500) push(mk('qtc', 'WHO：QTcF 不超過 500 ms', 'caution', `QTcF ${q} ms（>500）：WHO 強烈建議謹慎；bedaquiline 於 QTcF >500 ms（複檢確認）時應停用或不使用。成人之門檻台灣指引未載。此處方含延長 QT 之藥物：${qtDrugs.map(nm).join('、')}。`, c, 'DR-QT-WHO', false));
    else if (q == null) push(mk('qtc', 'WHO：QTcF 不超過 500 ms', 'unknown', `未提供治療前心電圖：此處方含延長 QT 之藥物（${qtDrugs.map(nm).join('、')}），開立前請確認 QTcF。`, c, 'DR-QT-WHO', false));
    if (d.cardiacRisk === true) push(mk('cardiac', 'WHO：心臟病史', 'caution', '有心臟病史（暈厥、顯著心律不整、先天性長 QT、torsades de pointes、緩脈性心律不整、心肌病變）：WHO 強烈建議謹慎。', HB25('§4.1.1（p. 76–77）', 'caution is strongly advised'), 'DR-QT-WHO', false));
  }
  if (d.labs.altUln != null && d.labs.altUln > 3) push(mk('liver', 'WHO：肝指數不超過正常上限 3 倍', 'caution', `ALT 為正常上限之 ${d.labs.altUln} 倍：WHO${family === 'bpal' ? '建議待肝指數改善後再開始 BPaLM/BPaL' : '之臨床試驗排除肝指數達正常上限 3 倍者，可由醫師判斷是否仍為最佳選擇'}。`, HB25('§4.1.1（p. 76–77）', 'BPaLM/BPaL may be started when the liver enzymes improve'), 'DR-HEPATIC-WHO', false));
  if (family !== 'long' && (p.renalImpaired || p.conditions.chronicLiverDisease)) push(mk('organ', '肝腎功能受損', 'caution', `${[p.renalImpaired ? '腎功能不全' : null, p.conditions.chronicLiverDisease ? '慢性肝病' : null].filter(Boolean).join('、')}：短程處方之臨床試驗往往排除肝腎功能受損者，欠缺足夠證據；若欲使用需審慎評估治療成效並監測副作用。腎功能不全不改變本處方之適用狀態，劑量調整見各藥。`, C_T123, 'DR-RENAL-TW', false));
  if (family === 'oral9' || regId === 'STREAM_ORAL' || regId === 'STREAM_CONTROL') {
    if (d.inhMutation === 'both') push(mk('inh_mutation', 'WHO：非 inhA 與 katG 同時突變', family === 'oral9' ? 'fail' : 'caution', 'inhA 與 katG 同時突變：WHO 認為 9 個月全口服處方不足以治療此類個案。', HB25('§5.1.5（p. 111–112）', 'not adequate to treat MDR/RR-TB that has both inhA and katG mutations'), 'DR-WHO-CRITERIA', family === 'oral9'));
    else if (d.inhMutation === 'inhA' && has('PTO')) push(mk('inh_mutation', 'inhA 突變與 prothionamide', 'caution', 'inhA 基因突變造成的 INH 抗藥，也經常導致 ETO/PTO 抗藥；使用前宜以藥敏證實 PTO 有效。', TW13('13.3.1', 'inhA 基因突變造成的 INH 抗藥，也經常導致 ETO/PTO 抗藥'), 'DR-CROSS-RES', false));
  }
  if (p.hiv.positive) push(mk('hiv', 'HIV 感染', 'caution', `處方上沒有限制，與一般病人相同；需注意抗病毒藥物與抗結核藥物的交互作用（例如 efavirenz 會降低 BDQ 的濃度）。${family === 'bpal' && p.hiv.cd4 != null && p.hiv.cd4 < 100 ? 'WHO：CD4 低於 100 cells/mm3 時需特別留意。' : ''}`, TW12('12.3.5', '針對此類病患並沒有處方上的限制，與一般病人相同'), 'DR-HIV', false));
  return out;
}
function statusOf(reg, criteria) {
  if (reg.referenceOnly) return 'reference_only';
  if (criteria.some((c) => c.result === 'fail')) return 'excluded';
  if (criteria.some((c) => c.result === 'unknown' && c.required)) return 'needs_info';
  return 'eligible';
}

/* ------------------------------------------------------------------ */
/* 處方選項                                                              */
/* ------------------------------------------------------------------ */
function optionAlerts(cx, T, o, drugs) {
  const { p, d } = cx, out = [], has = (x) => drugs.includes(x);
  if (has('Pa') && p.weightKg < 30) { fire(T, 'DR-WHO-CRITERIA', { drug: 'Pa', weightKg: p.weightKg }, 'pretomanid：WHO 體重分級表自 30 kg 起'); out.push(A('warning', 'DR_PA_UNDER_30KG', `體重 ${round1(p.weightKg)} kg：無來源提供 pretomanid 之劑量`, `WHO Annex 4 之 pretomanid 僅自 30 kg 之體重分級起列有劑量（200 mg），同表 linezolid 於未滿 36 kg 為 300 mg（${WHO_NOTE}）；台灣表 12-2 為固定劑量（Pa 200 mg、LZD 600 mg），未設體重下限。沒有任何來源提供未滿 30 kg 之 pretomanid 劑量，是否使用含 pretomanid 之處方及其劑量須由專家決定。`, D.WHO_A42_CITE, 'DR-WHO-CRITERIA')); }
  const qt = drugs.filter((x) => D.DR_DRUGS[x].qt);
  if (qt.length) {
    fire(T, 'DR-QT', { drugs: qt }, '至少每月追蹤心電圖');
    out.push(A(qt.length >= 2 ? 'warning' : 'info', 'DR_QT_MONITOR', `延長 QT 之藥物：${qt.map(nm).join('、')}`, `${qt.length >= 2 ? '處方中有多種可能延長 QT 之藥物併用。' : ''}使用 fluoroquinolone、clofazimine、bedaquiline 及 BPaL 處方組合者，請 TMTC 團隊至少每個月追蹤一次心電圖直到停藥為止。${d.comeds.otherQtDrugs ? '另併用其他延長 QT 之藥物，風險更高。' : ''}`, TW6('表 6-5', '請 TMTC 團隊至少每個月追蹤一次心電圖直到停藥為止'), 'DR-QT'));
    if (d.labs.qtcMs != null && d.labs.qtcMs > 500) { fire(T, 'DR-QT-WHO', { qtcMs: d.labs.qtcMs }, 'QTcF >500 ms'); out.push(A('danger', 'DR_QTC_OVER_500', `QTcF ${d.labs.qtcMs} ms：超過 500 ms`, `WHO：QTcF >500 ms 時強烈建議謹慎，bedaquiline 應停用或不使用（須複檢確認，並矯正電解質、排除甲狀腺功能低下與其他延長 QT 之藥物）。台灣指引僅於兒童章節載有「QTcF >500 msec，相關藥物應立即停用」。（${WHO_NOTE}）`, HB25('Annex 1（p. 252）；Annex 2（p. 314）', 'a QTcF of more than 500 ms in adults or more than 450 ms in children warrants closer ECG monitoring'), 'DR-QT-WHO')); }
  }
  if (has('BDQ')) {
    const ind = d.comeds.efavirenz || d.comeds.cyp3aInducer, inh = d.comeds.ritonavirOrCobi || d.comeds.azole;
    if (ind || inh) {
      fire(T, 'DR-BDQ-DDI', { inducer: !!ind, inhibitor: !!inh }, 'bedaquiline 交互作用');
      fire(T, 'DR-DDI-WHO', { inducer: !!ind, inhibitor: !!inh }, 'WHO 之處置');
      if (ind) out.push(A('danger', 'DR_BDQ_INDUCER', `bedaquiline 與 CYP3A4 誘導劑併用${d.comeds.efavirenz ? '（efavirenz）' : ''}`, `台灣指引：BDQ 和 CYP3A4 inducers（例如 RIF、efavirenz、phenytoin、carbamazepine、phenobarbital）一起使用會降低 BDQ 的濃度（未載處置）。WHO：efavirenz 禁與 bedaquiline 併用，強效 CYP3A 誘導劑亦應避免${has('Pa') ? '；efavirenz 會顯著降低 pretomanid 濃度，應改用其他抗病毒藥物' : ''}${has('DLM') ? '；delamanid 亦應避免併用強效 CYP3A 誘導劑' : ''}。`, TW12('12.4.1 1. Bedaquiline', 'BDQ 和 CYP3A4 inducers'), 'DR-BDQ-DDI'));
      if (inh) out.push(A('warning', 'DR_BDQ_INHIBITOR', 'bedaquiline 與 CYP3A4 抑制劑併用', '台灣指引：和 CYP3A4 inhibitors（例如 azole 類抗黴菌藥物、ritonavir）併用會增加 BDQ 的濃度，導致 QT 延長的機率上升（未載處置）。WHO：建議將蛋白酶抑制劑改為嵌入酶抑制劑；若必須使用 ritonavir 增強之蛋白酶抑制劑，前 8 週每 2 週做一次心電圖。', TW12('12.4.1 1. Bedaquiline', 'CYP3A4 inhibitors(例如 azole 類抗黴菌藥物，ritonavir)則會增加 BDQ 的'), 'DR-BDQ-DDI'));
    }
  }
  if (has('LZD') && d.comeds.ssriOrMaoi) { fire(T, 'DR-LZD-SSRI', {}, '可能產生血清素症候群'); out.push(A('danger', 'DR_LZD_SEROTONIN', 'linezolid 與 SSRI／MAOI 併用', 'LZD 和選擇性血清素回收抑制劑（SSRIs）或單胺氧化酶抑制劑（MAOIs）併用時，可能產生血清素症候群，嚴重時甚至有生命危險；表 6-4 建議不要同時使用。', TW12('12.4.1 2. Linezolid', '可能產生血清素症候群'), 'DR-LZD-SSRI')); }
  if ((d.labs.altUln != null && d.labs.altUln > 3) || p.conditions.chronicLiverDisease) { fire(T, 'DR-HEPATIC-WHO', { altUln: d.labs.altUln }, '肝功能提示'); out.push(A('warning', 'DR_HEPATIC', '肝功能異常或慢性肝病', `台灣指引未載二線藥與新藥於肝功能不全之劑量調整。WHO：bedaquiline 於重度肝病應謹慎或不使用；delamanid 不建議用於中重度肝功能不全；pretomanid 之安全性不明且 BPaL 與肝臟不良反應有關；clofazimine 未經研究、可能需減量；pyrazinamide 具肝毒性。本工具未調整劑量。（${WHO_NOTE}）`, HB25('Table 2.8.2（p. 155）；Annex 1'), 'DR-HEPATIC-WHO')); }
  if (p.hiv.positive) { fire(T, 'DR-HIV', { art: p.hiv.art }, 'HIV：處方無限制，注意交互作用'); out.push(A('info', 'DR_HIV', 'HIV 感染者', '處方與一般病人相同；需注意抗病毒藥物與抗結核藥物的交互作用。所有 HIV 個案不論 CD4 數目高低皆建議儘早使用抗病毒藥物治療。', TW12('12.3.5', '針對此類病患並沒有處方上的限制，與一般病人相同'), 'DR-HIV')); }
  const pi = drugs.filter((x) => D.DR_AVAILABILITY[x].status === 'project_import');
  if (pi.length) out.push(A('info', 'DR_PROJECT_IMPORT', `專案進口藥品：${pi.map(nm).join('、')}`, D.DR_ACCESS_ROUTES.consent, D.DR_CONSENT_CITE, 'DR-CONSENT'));
  if (p.renalUnknown) out.push(A('warning', 'DR_RENAL_UNKNOWN', '腎功能未知', '所列劑量未依腎功能調整；levofloxacin、cycloserine／terizidone、ethambutol、pyrazinamide、carbapenem 與針劑於腎功能不全時須調整或避免。開立前請確認腎功能。', D.TW_TABLE_12_1_RENAL_CITE, 'DR-LABS-UNKNOWN'));
  return out;
}
function monitoringFor(reg, drugs) {
  return D.DR_MONITORING.filter((m) => (m.drugs == null || m.drugs.some((x) => drugs.includes(x))) && !(m.shortOnly && reg.tier >= 18)).map((m) => ({ item: m.item, schedule: m.schedule, source: m.source, cite: m.cite }));
}
function availabilitySummary(lines) {
  const by = (st) => uniq(lines.filter((l) => l.availability.status === st).map((l) => l.drug));
  const notInTaiwan = by('not_in_taiwan'), uncertain = by('uncertain'), compounding = uniq(lines.filter((l) => l.needsCompounding).map((l) => l.drug));
  return { allAvailable: !notInTaiwan.length && !uncertain.length && !compounding.length, tmtcOnly: lines.some((l) => l.availability.tmtcOnly), projectImport: by('project_import'), notInTaiwan, uncertain, needsCompounding: compounding };
}

/** ATS 補充參考：只加註，不改變劑量、療程與適用狀態 */
function atsNotesFor(cx, T, o) {
  const notes = D.DR_ATS_NOTES.filter((n) => n.regimens.includes(o.id));
  if (!notes.length) return;
  const ruleId = o.id === 'LONG' ? 'DR-ATS-LONG' : 'DR-ATS-BPAL';
  fire(T, ruleId, { regimen: o.id }, `列出 ATS 之補充說明 ${notes.length} 則`);
  o.atsNotes = notes.map((n) => ({ id: n.id, title: n.title, detail: `${n.detail}（${ATS_NOTE}）`, source: 'ATS', cite: n.cite, ruleId }));
  if (o.status !== 'excluded') o.alerts.push(A('info', 'DR_ATS_REFERENCE', `補充參考（ATS/CDC/ERS/IDSA ${o.id === 'LONG' ? '2019' : '2025'}）：與台灣指引、WHO 不同或補充之處`, `${notes.map((n) => n.title).join('；')}。${ATS_NOTE}；本工具之劑量、療程與適用狀態不因此改變。`, notes[0].cite, ruleId));
}
function buildOption(cx, regId) {
  const reg = D.DR_REGIMENS[regId], T = [];
  fire(T, reg.ruleId, { regimen: regId, classification: cx.cls }, reg.name);
  const criteria = criteriaFor(cx, regId, T);
  const status = statusOf(reg, criteria);
  fire(T, 'DR-STATUS', { regimen: regId, fail: criteria.filter((c) => c.result === 'fail').length, unknownRequired: criteria.filter((c) => c.result === 'unknown' && c.required).length }, `${reg.name}：${DR_STATUS_LABEL[status]}`);
  if (reg.referenceOnly) fire(T, 'DR-REF-ONLY', { regimen: regId }, reg.referenceReason);
  const o = { id: regId, name: reg.name, shortCode: reg.shortCode, source: reg.source, sourceNote: reg.sourceNote, status, statusLabel: DR_STATUS_LABEL[status], research: !!reg.research, criteria };
  if (reg.referenceOnly) o.referenceReason = reg.referenceReason;
  if (reg.research) o.researchNote = '指引列舉之已發表臨床研究處方，非 WHO 建議處方；不列入建議順序。';
  if (regId === 'LONG') return buildLong(cx, o, T);
  let allowed = null;
  if (regId === 'BDLLFXC') { const v = bdlVariant(cx); allowed = v.drugs; o.variant = v.code; o.variantNote = v.why; o.name = `${v.code} 處方（6 個月）`; o.shortCode = `6 ${v.drugs.map((x) => (x === 'DLM' ? 'DLM' : x)).join('-')}`; }
  const excluded = status === 'excluded' && !cx.audit;
  const lines = [];
  o.phases = reg.phases.map((ph) => {
    const list = ph.drugs.filter((x) => !allowed || allowed.includes(x.drug));
    const fqUsable = list.filter((x) => x.choiceGroup === 'FQ' && !cx.intol.has(x.drug));
    const dl = [];
    for (const x of list) {
      if (x.choiceGroup === 'FQ' && fqUsable.length === 1 && fqUsable[0].drug !== x.drug && !cx.audit) continue;
      const role = x.choiceGroup === 'FQ' && fqUsable.length === 1 ? 'core' : x.role;
      const L = doseFor(cx, T, regId, x.drug, role, { choiceGroup: x.choiceGroup && role === 'choice' ? x.choiceGroup : null, weeks: x.weeks, durationText: x.durationText, excluded });
      if (L.weeks && L.doseMg != null) L.doseText += `（第 ${L.weeks[0]}–${L.weeks[1]} 週，${L.durationText}）`;
      dl.push(L); lines.push(L);
    }
    return { id: ph.id, label: ph.label, weeks: { ...ph.weeks }, months: { ...ph.months }, drugs: dl };
  });
  if (regId === 'NEXT') o.compositionNote = '第五種藥物依 INH 之分子抗藥性檢測結果決定：inhA 突變用高劑量 INH；katG 突變用 ETO（國內為 PTO）；兩者皆有則用 terizidone。';
  if (regId.startsWith('ORAL9')) o.compositionNote = 'bedaquiline 原則上使用 6 個月（加強期為 4 個月者，於持續期前 2 個月續用），必要時可延長至 9 個月；fluoroquinolone 擇一（levofloxacin 或 moxifloxacin）。';
  o.totalWeeks = { ...reg.totalWeeks };
  o.extension = reg.extension ? { rule: reg.extension.rule, cite: reg.extension.cite } : null;
  o.modifications = D.DR_MODIFICATIONS[regId].map((m) => ({ ...m }));
  const drugs = uniq(lines.map((l) => l.drug));
  fire(T, 'DR-MONITOR', { regimen: regId }, '依處方成分列出監測項目');
  o.monitoring = monitoringFor(reg, drugs);
  o.availability = availabilitySummary(lines);
  o.evidence = reg.evidence;
  o.alerts = excluded ? [] : optionAlerts(cx, T, o, drugs);
  if (status === 'eligible' && criteria.some((c) => c.result === 'unknown')) { fire(T, 'DR-LABS-UNKNOWN', { regimen: regId }, '有未提供之資料'); o.alerts.push(A('info', 'DR_CONFIRM_BEFORE_PRESCRIBING', '有未提供之資料：開立前請確認', `下列條件因資料未提供而無法判定，本工具未將其視為正常：${criteria.filter((c) => c.result === 'unknown').map((c) => c.label).join('、')}。`, TOOLC('未提供之檢驗值與病史'), 'DR-LABS-UNKNOWN')); }
  atsNotesFor(cx, T, o);
  o.trace = T;
  return o;
}

/* ------------------------------------------------------------------ */
/* 個人化長程處方                                                        */
/* ------------------------------------------------------------------ */
/** 單一藥物於長程處方中之可用性與是否計為有效藥（DR-LONG-EFFECTIVE） */
function assessDrug(cx, drug) {
  const { p, d } = cx, s = d.dst, info = D.DR_DRUGS[drug], reasons = [], doubts = [];
  const st = cx.dstOf(drug);
  if (st === 'R') reasons.push('藥敏為抗藥');
  if (cx.intol.has(drug)) reasons.push(cx.intolClass.has(drug) ? '同類藥物（cycloserine／terizidone 於表 12-1 為同一項）已列為無法使用' : '已列為無法使用');
  if (info.aminoglycoside) {
    if (p.pregnant) reasons.push('懷孕：aminoglycoside 為禁忌');
    if (p.conditions.hearingImpairment) reasons.push('聽神經障礙：aminoglycoside 為禁忌');
    if (p.conditions.myastheniaGravis) reasons.push('重症肌無力：aminoglycoside 為禁忌');
    if (p.renalImpaired) reasons.push('腎功能不全：表 12-1 註 a 建議避免使用');
    if (drug === 'KM' && s.amk === 'R') reasons.push('amikacin 抗藥：kanamycin 與 amikacin 的交互抗藥性高');
    if (!cx.adult) doubts.push('兒童：以口服藥物優先，WHO 僅建議針劑用於 18 歲以上');
    if (st !== 'S') doubts.push('WHO：amikacin／streptomycin 僅於藥敏證實敏感時才計為有效藥');
  }
  if (drug === 'PTO' && p.pregnant) reasons.push('懷孕：宜避免 ETO/PTO');
  if (drug === 'PAS' && p.pregnant) reasons.push('懷孕：第六章不建議孕婦使用 PAS');
  if ((drug === 'CS' || drug === 'TRD') && (p.conditions.psychiatric || p.conditions.epilepsy || p.conditions.alcoholism)) reasons.push('精神疾病、癲癇症或酗酒：cycloserine／terizidone 為禁忌');
  if (drug === 'IPM' && p.ageYears < 15) reasons.push('未滿 15 歲：WHO 不使用 imipenem-cilastatin（改用 meropenem）');
  if (drug === 'LZD') {
    const l = d.labs, hits = [];
    if (l.hb != null && l.hb < 8) hits.push('Hb<8 g/dL'); if (l.plt != null && l.plt < 75) hits.push('PLT<75,000/mm3');
    if (cx.adult && cx.bmiRaw != null && cx.bmiRaw < 17) hits.push('BMI<17'); if (d.neuropathyGrade != null && d.neuropathyGrade >= 3) hits.push('治療前 Grade 3–4 周邊神經病變');
    if (hits.length) reasons.push(`${hits.join('、')}：建議避免含 LZD 之處方`);
  }
  if (!reasons.length) {
    if (cx.exposed(drug) && st !== 'S') doubts.push('曾使用一個月以上而藥敏未知');
    if (drug === 'BDQ' && s.cfz === 'R' && st !== 'S') doubts.push('clofazimine 抗藥：BDQ 與 CFZ 有交叉抗藥的情況');
    if (drug === 'BDQ' && cx.exposed('CFZ') && st !== 'S' && s.cfz !== 'R') doubts.push('曾使用 clofazimine：可能與 bedaquiline 交叉抗藥');
    if (drug === 'CFZ' && s.bdq === 'R' && st !== 'S') doubts.push('bedaquiline 抗藥：BDQ 與 CFZ 有交叉抗藥的情況');
    if (drug === 'DLM' && s.pa === 'R' && st !== 'S') doubts.push('pretomanid 抗藥：WHO 提示 delamanid 與 pretomanid 可能交叉抗藥');
    if (drug === 'PZA' && st !== 'S') doubts.push('WHO：pyrazinamide 僅於藥敏證實敏感時才計為有效藥');
    if (drug === 'PTO' && ['inhA', 'both'].includes(d.inhMutation) && st !== 'S') doubts.push('inhA 突變：經常導致 ETO/PTO 抗藥');
    if ((drug === 'EMB' || drug === 'PAS') && d.site === 'cns') doubts.push('中樞神經結核：WHO 認為 PAS 與 ethambutol 穿透中樞神經不佳，不應視為有效藥');
    if (drug === 'DLM' && p.renalImpaired) doubts.push('腎功能不全：WHO 稱重度腎功能不全無資料、不建議使用');
  }
  const usable = reasons.length === 0, effective = usable && doubts.length === 0;
  return { drug, name: nm(drug), usable, effective, state: !usable ? 'unusable' : effective ? 'effective' : 'uncertain', stateLabel: !usable ? '不可用' : effective ? '可用，計為有效藥' : '可用，但效力不確定（不計入有效藥）', reasons: [...reasons, ...doubts], dst: st };
}
function buildLong(cx, o, T) {
  const reg = D.DR_REGIMENS.LONG, { p } = cx, xdr = cx.cls === 'XDR-TB';
  const slot = (drugs, group) => { const items = drugs.map((x) => assessDrug(cx, x)); return { group, drugs: [...drugs], label: drugs.map(nm).join(' 或 '), items, usable: items.some((i) => i.usable), effective: items.some((i) => i.effective) }; };
  const gA = D.DR_GROUPS.A.map((x) => slot(x, 'A')), gB = D.DR_GROUPS.B.map((x) => slot(x, 'B')), gC = D.DR_GROUPS.C.map((x) => slot(x, 'C'));
  const effA = gA.filter((x) => x.effective).length, effB = gB.filter((x) => x.effective).length;
  const effectiveCount = effA + effB;
  const needFromC = Math.max(0, 4 - effectiveCount);
  const needFromCWho = effectiveCount >= 4 ? 0 : effectiveCount === 3 ? 1 : 3;
  fire(T, 'DR-LONG-EFFECTIVE', { effectiveA: effA, effectiveB: effB }, `Group A、B 之有效藥共 ${effectiveCount} 種`);
  const bOptional = effA === 3 && effB === 2;
  const lines = [];
  for (const sl of [...gA, ...gB]) {
    const us = sl.items.filter((i) => i.usable);
    for (const it of us) {
      const pair = us.length > 1;
      const role = pair || (sl.group === 'B' && bOptional) ? 'choice' : 'core';
      const L = doseFor(cx, T, 'LONG', it.drug, role, { choiceGroup: role === 'choice' ? (sl.group === 'B' && bOptional ? 'B' : sl.drugs.join('/')) : null });
      L.group = sl.group; L.effective = it.effective;
      if (!it.effective) L.warnings.push(A('warning', 'DR_EFFICACY_UNCERTAIN', `${it.name}：效力不確定，未計入有效藥`, `${it.reasons.join('；')}。`, TOOLC('有效藥之認定'), 'DR-LONG-EFFECTIVE'));
      lines.push(L);
    }
  }
  const groupC = gC.map((sl) => ({ label: sl.label, drugs: sl.drugs, items: sl.items.map((it) => { const r = { ...it, doseLine: null }; if (it.usable) { const L = doseFor(cx, T, 'LONG', it.drug, 'choice', { choiceGroup: 'C' }); L.group = 'C'; L.effective = it.effective; r.doseLine = L; } return r; }) }));
  for (const sl of groupC) sl.doseLine = (sl.items.find((i) => i.doseLine) || {}).doseLine || null;
  const expertSelect = xdr || needFromC > 0;
  o.build = {
    groupA: gA.map((s) => ({ label: s.label, usable: s.usable, effective: s.effective, items: s.items })), groupB: gB.map((s) => ({ label: s.label, usable: s.usable, effective: s.effective, items: s.items })), groupC,
    effectiveCount, needFromC, needFromCWho, needFromCAts: Math.max(0, 5 - effectiveCount), autoSelected: uniq(lines.map((l) => l.drug)), expertSelect,
    note: bOptional ? 'Group A 三種皆可用：Group B 使用 1–2 種（clofazimine、cycloserine 或 terizidone），由專家決定。' : effA < 3 ? 'Group A 無法全部使用：Group B 可用者全部納入，仍不足時由專家自 Group C 選擇。' : 'Group A 三種加上可用之 Group B。',
  };
  const al = [];
  fire(T, 'DR-LONG-BUILD', { effectiveCount, needFromC }, needFromC ? `尚需自 Group C 選擇 ${needFromC} 種` : 'Group A 與 B 已達 4 種有效藥');
  if (needFromC > 0) {
    fire(T, 'DR-LONG-GROUPC', { effectiveCount, needFromCWho }, `WHO：至少加 ${needFromCWho} 種 Group C`);
    al.push(A('danger', 'DR_LONG_NEED_GROUP_C', `有效藥不足：尚需由專家自 Group C 選擇至少 ${needFromC} 種`, `Group A 與 Group B 中可計為有效藥者共 ${effectiveCount} 種，未達治療初始至少 4 種有效用藥。本工具不自動挑選 Group C，候選藥物與參考劑量列於「Group C 候選」。WHO 之算法：Group A、B 有 ${effectiveCount} 種時至少加 ${needFromCWho} 種 Group C${needFromCWho !== needFromC ? '（與台灣指引之「補足至 4 種」不同，兩者並列）' : ''}；Group C 依表列順序為一般優先順序。`, TW12('12.3.2 1.1', '以達到治療初始至少有 4 種有效用'), 'DR-LONG-BUILD'));
  }
  const unc = lines.filter((l) => !l.effective);
  if (unc.length) al.push(A('warning', 'DR_LONG_UNCERTAIN', `效力不確定之藥物：${unc.map((l) => l.name).join('、')}`, '這些藥物仍列於處方中供專家考量，但未計入有效藥數；請儘速取得藥敏結果。', TOOLC('有效藥之認定'), 'DR-LONG-EFFECTIVE'));
  if (xdr) { fire(T, 'DR-XDR', { bdq: cx.d.dst.bdq, lzd: cx.d.dst.lzd }, 'XDR-TB：由專家選藥，不輸出療程長度'); al.push(A('danger', 'DR_XDR_EXPERT', 'XDR-TB：處方須由專家個別設計', '原則上採用個人化處方；此類病人藥物選擇少，強烈建議盡可能用上有效或可能有效的藥物，包括針劑、其他新藥或針對低濃度抗藥的藥物用高劑量治療，並慎重評估輔以手術治療的可能性。指引未規定 XDR-TB 之療程長度與藥物數目，本工具不輸出療程。', TW12('12.3.4', '強烈建議在此類病人的處方中盡可能'), 'DR-XDR')); }
  if (cx.d.dst.fq === 'R' && !xdr) al.push(A('info', 'DR_LONG_PREXDR', 'pre-XDR-TB：BPaL 無法使用時採個人化長程處方', '針對 pre-XDR-TB，WHO 建議可使用 BPaL 處方；若病患無法使用 BPaL 處方，也可以使用個人化的長程處方。', TW12('12.3.3', '若病患無法使用 BPaL 處方，也可以使用個人化的長程處方'), 'DR-REG-LONG'));
  if (!cx.adult) {
    const row = D.TW_TABLE_13_1.find((r) => (r.ageLt == null || p.ageYears < r.ageLt) && r.fq === (cx.d.dst.fq === 'R' ? 'R' : 'S'));
    fire(T, 'DR-CHILD-13', { ageYears: round1(p.ageYears), fq: cx.d.dst.fq }, row.text);
    o.build.childGuidance = { text: row.text, note: `${cx.d.dst.fq === 'U' ? 'FQ 藥敏未知，暫列「FQ 敏感」之建議；' : ''}這些建議多為專家建議等級而非基於臨床試驗數據；病況嚴重時建議與 TMTC 之結核病專家討論，可能需要更多的藥物。`, cite: TW13('13.3.4、表 13-1', '這些建議多為專家建議等級而非基於臨床試驗數據') };
    al.push(A('warning', 'DR_CHILD_LONG', '兒童之個人化處方：第十三章之建議', `${row.text}選擇 4 種有效藥物；細菌數量較多、病情嚴重或免疫功能缺損者，治療初期 4 至 6 個月宜加上第 5 種藥物。療程：輕症 9 至 12 個月，嚴重者 12 至 18 個月（成人之長程處方為 18–20 個月；表 8-1 另寫 12–24 個月），由專家決定。DLM 及 BDQ 合併使用超過 6 個月的安全性證據較少。`, TW13('13.3.2', '輕症者建議治療 9 至 12 個月，嚴重者'), 'DR-CHILD-13'));
  }
  o.phases = [{ id: 'full', label: '全程', weeks: xdr ? null : { ...reg.totalWeeks }, months: xdr ? null : { min: 18, max: 20 }, drugs: lines }];
  o.totalWeeks = xdr ? null : { ...reg.totalWeeks };
  o.extension = xdr ? { rule: 'XDR-TB 之療程長度指引未規定，由專家決定。', cite: TW12('12.3.4', '原則上採用個人化處方，但由於此類病人藥物選擇少') } : { rule: reg.extension.rule, cite: reg.extension.cite };
  o.modifications = D.DR_MODIFICATIONS.LONG.map((m) => ({ ...m }));
  const all = uniq([...lines.map((l) => l.drug), ...groupC.flatMap((s) => s.items.filter((i) => i.doseLine).map((i) => i.drug))]);
  fire(T, 'DR-MONITOR', { regimen: 'LONG' }, '依處方成分列出監測項目');
  o.monitoring = monitoringFor(reg, all);
  o.availability = availabilitySummary(lines);
  o.evidence = reg.evidence;
  o.alerts = [...al, ...optionAlerts(cx, T, o, uniq(lines.map((l) => l.drug)))];
  atsNotesFor(cx, T, o);
  o.trace = T;
  return o;
}

/* ------------------------------------------------------------------ */
/* recommendDrTb                                                        */
/* ------------------------------------------------------------------ */
const RANK = (o) => (o.status === 'reference_only' ? 5 : o.status === 'excluded' ? 4 : (o.research ? 2 : 0) + (o.status === 'needs_info' ? 1 : 0));
function relevantLimitations(cx, options) {
  const s = new Set(['T1', 'T2', 'T4', 'T5', 'T7', 'T10', 'A12', 'A13', 'B1', 'B6', 'B9', 'F1', 'V1', 'V2', 'D2', 'D3', 'D7', 'D8', 'AV-12', 'U1']);
  const { p, d } = cx;
  if (p.weightKg < 30 && p.ageYears >= 14) s.add('V3');
  if (p.weightKg >= 16 && p.weightKg < 24) s.add('V4');
  if (p.weightKg >= 16 && p.weightKg < 30) s.add('V5');
  if (p.ageYears < 18) for (const c of ['A1', 'A14', 'A15', 'A16', 'A26', 'A29', 'B19', 'T8']) s.add(c);
  if (p.ageYears >= 14 && p.ageYears < 15) s.add('A9');
  if (p.renalImpaired || p.renalUnknown) for (const c of ['A7', 'A8', 'B3', 'F3-5', 'T9']) s.add(c);
  if (p.pregnant || p.breastfeeding) for (const c of ['A21', 'B4']) s.add(c);
  if (cx.cls === 'XDR-TB') for (const c of ['A10', 'B10']) s.add(c);
  if (d.dst.fq === 'R') for (const c of ['A10', 'T3', 'F3-1', 'F3-2', 'F3-3']) s.add(c);
  if (p.hiv.positive || d.comeds.efavirenz || d.comeds.ritonavirOrCobi) s.add('B5');
  if (d.site !== 'pulmonary') s.add('B12');
  if (p.ageYears > 60 || p.weightKg < 50) for (const c of ['B13', 'B14']) s.add(c);
  for (const c of ['A4', 'A5', 'A6', 'A11', 'A19', 'A23', 'A24', 'A27', 'A28', 'B2', 'B7', 'B8', 'B15', 'B16', 'B18', 'F3-4', 'F3-6', 'F3-7', 'F3-11', 'T6', 'AV-1', 'AV-3']) s.add(c);
  return D.DR_LIMITATIONS.map((l) => l.code).filter((c) => s.has(c));
}

export function recommendDrTb(patient, dr) {
  const pre = prepare(patient, dr);
  if (pre.fail) return pre.fail;
  const cx = pre.cx, { p, d } = cx, T = [], alerts = [];
  fire(T, 'DR-CLASS', { rmp: d.dst.rmp, rmpMolecular: d.rmpMolecular, inh: d.dst.inh, fq: d.dst.fq, bdq: d.dst.bdq, lzd: d.dst.lzd }, cx.cls);
  fire(T, 'DR-SEV-TW', { site: d.site, bilateralCavities: d.bilateralCavities, cavity: d.cavity }, `嚴重肺結核：${cx.sev.tw.severePtb == null ? '未知' : cx.sev.tw.severePtb ? '是' : '否'}；嚴重肺外結核：${cx.sev.tw.severeEp ? '是' : '否'}`);
  fire(T, 'DR-SEV-WHO', { cavity: d.cavity, smearGrade: d.smearGrade, extensive: d.extensive }, `WHO 重症：${cx.sev.who.severe == null ? '未知' : cx.sev.who.severe ? '是' : '否'}（${cx.sev.who.basis}）`);
  fire(T, 'DR-TMTC', {}, '提示：由 TMTC 團隊決定處方');
  alerts.push(A('warning', 'DR_TMTC_REQUIRED', `${cx.cls}：應由 TMTC 團隊照護`, TMTC_NOTE, TMTC_CITE, 'DR-TMTC'));
  if (/不一致/.test(cx.clsNote)) alerts.push(A('warning', 'DR_RMP_DISCORDANT', 'RMP 傳統藥敏與分子檢測不一致', '兩者不一致時不可逕視為敏感；請與 TMTC 專家討論並重新確認藥敏。本模組以 RMP 抗藥處理。', TW12('12.3'), 'DR-CLASS'));
  if (p.ageYears < 18) alerts.push(A('info', 'DR_CHILD_CLASSIFICATION', '兒童：分類依第十二章', '第十三章（兒童）對 XDR-TB 之寫法為「同時對 INH、RMP、fluoroquinolone 類藥物抗藥，加上…」，與第十二章不同；本工具一律採第十二章之定義。未滿 18 歲之比對劑量用表 13-2。', TW13('13.1'), 'DR-CLASS'));
  if (d.etoInput) { fire(T, 'DR-ETO-PTO', {}, '輸入 ETO：以 PTO 處理'); alerts.push(A('info', 'DR_ETO_AS_PTO', '國內無 ethionamide：以 prothionamide 處理', '由於國內並沒有藥物 ETO，當需使用該藥物請以 Prothionamide (PTO) 取代；輸入之 ETO 已視為 PTO。', TW12('12.3.2 2.1', '由於國內並沒有藥物 ETO，當需使用該藥物請以 Prothionamide (PTO)取'), 'DR-ETO-PTO')); }
  const options = D.DR_REGIMEN_ORDER.map((id) => buildOption(cx, id));
  const long = options.find((o) => o.id === 'LONG');
  const shortOk = options.filter((o) => o.status === 'eligible' && !o.research && o.id !== 'LONG');
  if (shortOk.length && long) {
    const c = mk('shorter_available', 'WHO：短程處方不可用時才採長程處方', 'caution', `有適用之短程處方（${shortOk.map((o) => o.name).join('、')}）：WHO 建議除非沒有短程處方可用，否則不採 18–20 個月之長程處方。台灣指引未明文排序。`, HB25('Table 2.3.1（p. 72）', 'should not be used unless shorter regimen options are not available.'), 'DR-PREFER', false);
    long.criteria.push(c); fire(long.trace, 'DR-PREFER', { shorter: shortOk.map((o) => o.id) }, '有短程處方可用');
  }
  const order = D.DR_REGIMEN_ORDER;
  options.sort((a, b) => RANK(a) - RANK(b) || order.indexOf(a.id) - order.indexOf(b.id));
  const preferred = options.filter((o) => o.status === 'eligible' && !o.research).map((o) => o.id);
  fire(T, 'DR-PREFER', { preferred }, preferred.length ? `建議順序：${preferred.join(' → ')}` : '無可直接適用之處方');
  const needs = options.filter((o) => o.status === 'needs_info' && !o.research);
  if (!shortOk.length) alerts.push(A('info', 'DR_NO_SHORT_REGIMEN', needs.length ? '目前無可直接適用之短程處方；部分處方需補充資料' : '短程處方皆不適用：個人化長程處方', needs.length ? `需補充資料或專家確認後才能判定：${needs.map((o) => o.name).join('、')}。` : '依各處方之排除條件逐條判定後，僅個人化長程處方適用。', TW12('12.3.2 1.'), 'DR-STATUS'));
  if (p.ageYears < 3 && p.weightKg < 3) alerts.push(A('danger', 'DR_UNDER_3KG', '體重未滿 3 kg：不輸出劑量', 'WHO 體重分級表自 3 kg 起；未滿 3 kg 之劑量須由兒童結核病專家決定。', D.WHO_A42_CITE, 'DR-DOSE-NONE'));
  for (const o of options) for (const ph of o.phases) for (const L of ph.drugs) L.warnings.sort((a, b) => LV[a.level] - LV[b.level]);
  return {
    ok: true, classification: cx.cls, classificationNote: cx.clsNote,
    severity: { tw: { severePtb: cx.sev.tw.severePtb, severeEp: cx.sev.tw.severeEp, basis: cx.sev.tw.basis }, who: { severe: cx.sev.who.severe, basis: cx.sev.who.basis, extensive: cx.sev.who.extensive } },
    bmi: cx.bmi, options, preferred,
    preferredNote: '建議順序依 WHO（6 個月處方優於 9 個月，9 個月優於 18–20 個月）；台灣指引未明文排序。同一層級內以台灣指引收載之處方在前。臨床研究處方（STREAM 等）不列入。',
    preferredCite: HB25('§3.4（p. 70）', 'Among available options, 6-month regimens are preferred over the 9-month or 18–20-month regimens, and 9-month regimens are preferred over the 18–20-month regimens.'),
    alerts, trace: T, limitations: relevantLimitations(cx, options),
    tmtc: { required: true, note: TMTC_NOTE, cite: TMTC_CITE },
  };
}
const LV = { danger: 0, warning: 1, info: 2, success: 3 };

/* ------------------------------------------------------------------ */
/* auditDrTbPrescription                                                */
/* ------------------------------------------------------------------ */
function normalizeRx(rx) {
  const errors = [];
  if (!isObj(rx)) return { ok: false, errors: [E('rx', '請輸入處方內容')] };
  let regimenId = rx.regimenId == null ? 'auto' : rx.regimenId;
  if (typeof regimenId !== 'string' || (regimenId !== 'auto' && !lookup(D.DR_REGIMENS, regimenId))) { errors.push(E('regimenId', '處方代碼無法辨識：請由處方清單選擇，或選擇自動辨識')); regimenId = 'auto'; }
  const items = []; let eto = false;
  if (!Array.isArray(rx.items) || !rx.items.length) errors.push(E('items', '請輸入至少一項處方藥物'));
  else if (rx.items.length > 20) errors.push(E('items', '處方藥物至多 20 項'));
  else rx.items.forEach((it, k) => {
    if (!isObj(it)) { errors.push(E(`items[${k}]`, '處方項目格式錯誤')); return; }
    const raw = it.drug != null ? it.drug : it.code;
    const drug = normalizeDrDrugCode(raw);
    if (!drug) { errors.push(E(`items[${k}].drug`, `不支援的藥物代碼：${echo(raw)}`)); return; }
    if (typeof raw === 'string' && raw.trim().toUpperCase() === 'ETO') eto = true;
    const freq = it.frequency == null ? 'daily' : it.frequency;
    if (typeof freq !== 'string' || !lookup(D.DR_FREQ, freq)) { errors.push(E(`items[${k}].frequency`, `頻率需為 ${Object.keys(D.DR_FREQ).join(' / ')}`)); return; }
    if (!isNum(it.doseMg) || it.doseMg <= 0 || it.doseMg > 20000) { errors.push(E(`items[${k}].doseMg`, `${nm(drug)} 需輸入每次劑量（mg）`)); return; }
    if (freq === 'am_pm' && (!isNum(it.pmDoseMg) || it.pmDoseMg <= 0 || it.pmDoseMg > 20000)) { errors.push(E(`items[${k}].pmDoseMg`, `${nm(drug)}：早晚劑量不同時，需另輸入晚上之劑量（mg）`)); return; }
    if (items.some((x) => x.drug === drug)) { errors.push(E(`items[${k}].drug`, `${nm(drug)} 重複輸入`)); return; }
    // 早晚劑量不同：內部以每日總量之半、每日 2 次表示，使所有比對皆以每日總量進行；顯示文字保留原輸入
    if (freq === 'am_pm') items.push({ drug, doseMg: (it.doseMg + it.pmDoseMg) / 2, frequency: 'bid', amMg: it.doseMg, pmMg: it.pmDoseMg, text: `早 ${it.doseMg} mg、晚 ${it.pmDoseMg} mg（每日共 ${it.doseMg + it.pmDoseMg} mg）` });
    else items.push({ drug, doseMg: it.doseMg, frequency: freq });
  });
  const num = (v, f, lo, hi, label) => { if (v == null) return null; if (!isNum(v) || v < lo || v > hi) { errors.push(E(f, `${label}需介於 ${lo}–${hi}`)); return null; } return v; };
  const week = num(rx.weekOfTreatment, 'weekOfTreatment', 1, 160, '治療週次');
  const planned = num(rx.plannedTotalWeeks, 'plannedTotalWeeks', 1, 250, '預定療程週數');
  let scheme = rx.bdqScheme == null ? null : rx.bdqScheme;
  if (scheme != null && !['loading_tiw', 'daily'].includes(scheme)) { errors.push(E('bdqScheme', 'bedaquiline 給藥方式需為 loading_tiw 或 daily')); scheme = null; }
  let events = [];
  if (rx.events != null) { if (!Array.isArray(rx.events) || rx.events.length > 20) errors.push(E('events', '療程事件需為陣列（至多 20 筆）')); else events = rx.events; }
  return { ok: errors.length === 0, errors, rx: { regimenId, items, week, planned, scheme, events, eto } };
}
const rxTxt = (it) => it.text || `${it.doseMg} mg ${fl(it.frequency)}`;
const weekly = (mg, freq) => mg * D.DR_FREQ[freq].perDay * D.DR_FREQ[freq].daysPerWeek;
const perDay = (mg, freq) => mg * D.DR_FREQ[freq].perDay;

/** 該治療週次應有之藥物：{required, optional}；週次未知時 required 取各期皆有者 */
function expectedAt(reg, phases, week) {
  const sets = phases.map((ph) => ({ ph, drugs: ph.drugs }));
  const inWeeks = (L, wk) => !L.weeks || wk == null || (wk >= L.weeks[0] && wk <= L.weeks[1]);
  let active;
  if (phases.length === 1) active = [sets[0]];
  else if (week == null) active = sets;
  else { const a = reg.phases[0].weeks; active = week <= a.min ? [sets[0]] : week <= a.max ? sets : [sets[1]]; }
  const all = uniq(active.flatMap((s) => s.drugs.filter((L) => inWeeks(L, week)).map((L) => L.drug)));
  const required = all.filter((dname) => active.every((s) => s.drugs.some((L) => L.drug === dname && (week != null ? inWeeks(L, week) : !L.weeks))));
  const optional = uniq([...all, ...active.flatMap((s) => s.drugs.map((L) => L.drug))]).filter((x) => !required.includes(x));
  // 9 個月全口服處方：BDQ 共 6 個月（第 26 週前應有），之後可延長至 9 個月
  if (reg.id.startsWith('ORAL9')) { const i = required.indexOf('BDQ'); if (week != null && week <= 26 && i < 0) { required.push('BDQ'); const j = optional.indexOf('BDQ'); if (j >= 0) optional.splice(j, 1); } else if (week != null && week > 26 && !optional.includes('BDQ') && i < 0) optional.push('BDQ'); else if (week == null && i >= 0) { required.splice(i, 1); optional.push('BDQ'); } }
  const lineOf = (dname) => { for (const s of active) { const L = s.drugs.find((x) => x.drug === dname); if (L) return L; } for (const s of sets) { const L = s.drugs.find((x) => x.drug === dname); if (L) return L; } return null; };
  return { required, optional, lineOf, ambiguous: active.length > 1 };
}

export function auditDrTbPrescription(patient, dr, rx) {
  const pre = prepare(patient, dr);
  if (pre.fail) return pre.fail;
  const nr = normalizeRx(rx);
  if (!nr.ok) return failure(nr.errors);
  const cx = pre.cx, { p, d } = cx, r = nr.rx, T = [], findings = [];
  const F = (level, code, title, detail, c, ruleId, drug) => { const f = { level, code, title, detail, ruleId, cite: c, source: RULES[ruleId].source }; if (drug) { f.drug = drug; f.drugName = nm(drug); } findings.push(f); fire(T, ruleId, drug ? { drug, code } : { code }, title); return f; };
  fire(T, 'DR-AUD-INPUT', { regimenId: r.regimenId, drugs: r.items.map((x) => x.drug), week: r.week }, '逐項比對');
  fire(T, 'DR-CLASS', { fq: d.dst.fq, bdq: d.dst.bdq, lzd: d.dst.lzd }, cx.cls);
  fire(T, 'DR-TMTC', {}, '提示：由 TMTC 團隊決定處方');
  const rxDrugs = r.items.filter((x) => x.drug !== 'AMX_CLV').map((x) => x.drug), rxSet = new Set(rxDrugs);
  const week = r.week;
  if (r.eto) F('warning', 'DR_AUD_ETO', '處方輸入 ethionamide：國內無此藥', '由於國內並沒有藥物 ETO，當需使用該藥物請以 Prothionamide (PTO) 取代；本次以 prothionamide 比對。', TW12('12.3.2 2.1', '由於國內並沒有藥物 ETO，當需使用該藥物請以 Prothionamide (PTO)取'), 'DR-ETO-PTO', 'PTO');

  /* 對應之處方 */
  const acx = { ...cx, audit: true };
  const fixedIds = D.DR_REGIMEN_ORDER.filter((id) => id !== 'LONG' && D.DR_REGIMENS[id].doseTable !== 'NONE');
  const cand = (id) => {
    const opt = buildOption(acx, id), reg = D.DR_REGIMENS[id];
    const ex = expectedAt(reg, opt.phases, week);
    const groups = uniq(opt.phases.flatMap((ph) => ph.drugs.filter((L) => L.choiceGroup === 'FQ').map((L) => L.drug)));
    const fqChoice = groups.length > 1;
    const req = ex.required.filter((x) => !(fqChoice && groups.includes(x)));
    const missing = req.filter((x) => !rxSet.has(x));
    const allowed = new Set([...ex.required, ...ex.optional]);
    const extra = rxDrugs.filter((x) => !allowed.has(x));
    let fqIssue = null;
    if (fqChoice) { const n = groups.filter((x) => rxSet.has(x)).length; if (n === 0) fqIssue = 'none'; else if (n > 1) fqIssue = 'both'; }
    return { id, opt, reg, ex, missing, extra, fqIssue, groups, fqChoice, diff: missing.length + extra.length + (fqIssue ? 1 : 0) };
  };
  let m = null, confidence = 'declared';
  if (r.regimenId !== 'auto' && r.regimenId !== 'LONG' && D.DR_REGIMENS[r.regimenId].doseTable !== 'NONE') m = cand(r.regimenId);
  else if (r.regimenId === 'auto') {
    const all = fixedIds.map(cand).sort((a, b) => a.diff - b.diff);
    if (all[0].diff === 0) { m = all[0]; confidence = 'exact'; }
    else { confidence = 'none'; const near = all[0]; F('warning', 'DR_AUD_UNMATCHED', '無法辨識為任何標準處方：視為個人化處方', `處方組成不等於任何標準處方${week == null ? '' : `（第 ${week} 週）`}，僅能逐藥檢核並計算有效藥數。最接近者為「${near.opt.name}」：${[near.missing.length ? `缺 ${near.missing.map(nm).join('、')}` : null, near.extra.length ? `多 ${near.extra.map(nm).join('、')}` : null, near.fqIssue === 'none' ? '缺 fluoroquinolone' : near.fqIssue === 'both' ? '同時使用兩種 fluoroquinolone' : null].filter(Boolean).join('；')}。`, TOOLC('處方檢核：無法辨識為已知處方'), 'DR-AUD-UNMATCHED'); }
  } else if (r.regimenId !== 'auto' && r.regimenId !== 'LONG') { confidence = 'reference_only'; F('warning', 'DR_AUD_REFERENCE_ONLY', `${D.DR_REGIMENS[r.regimenId].name}：指引無劑量，僅能逐藥檢核`, D.DR_REGIMENS[r.regimenId].referenceReason, D.DR_REGIMENS[r.regimenId].cite, 'DR-REF-ONLY'); }
  const individual = !m;
  const longOpt = buildOption(acx, 'LONG');
  const realOpt = m ? buildOption(cx, m.id) : buildOption(cx, 'LONG');
  const matchedRegimen = m ? { id: m.id, name: m.opt.name, confidence, confidenceLabel: confidence === 'exact' ? '組成完全相符' : '依輸入之處方代碼', differences: [] } : { id: 'LONG', name: D.DR_REGIMENS.LONG.name, confidence, confidenceLabel: confidence === 'declared' ? '依輸入之處方代碼' : '個人化處方（逐藥檢核）', differences: [] };

  /* (1) 抗藥或無法使用之藥物；個別藥物之禁忌 */
  for (const x of rxDrugs) {
    const st = cx.dstOf(x);
    if (st === 'R') F('danger', 'DR_AUD_RESISTANT_DRUG', `處方含藥敏為抗藥之藥物：${nm(x)}`, `${nm(x)} 藥敏為抗藥${x === 'KM' ? '（amikacin 抗藥；kanamycin 與 amikacin 的交互抗藥性高）' : ''}，不計為有效藥。${x === 'MFX' ? 'WHO 提及 fluoroquinolone 之最低抑菌濃度低於臨界值時高劑量 moxifloxacin 可能仍有效，須由專家依藥敏數值判斷。' : ''}`, TOOLC('處方檢核：使用藥敏抗藥或無法使用之藥物'), 'DR-AUD-DST', x);
    if (cx.intol.has(x)) F('danger', 'DR_AUD_INTOLERANT_DRUG', `處方含已列為無法使用之藥物：${nm(x)}`, cx.intolClass.has(x) ? `${nm(x)} 與已列為無法使用之同類藥物於表 12-1 為同一項（cycloserine 或 terizidone），視為同樣無法使用。` : `${nm(x)} 已列為因不良反應、過敏或禁忌而無法使用。`, TOOLC('處方檢核：使用藥敏抗藥或無法使用之藥物'), 'DR-AUD-DST', x);
  }
  if (rxSet.has('Pa')) {
    if (p.pregnant || p.breastfeeding) F('danger', 'DR_AUD_PA_PREGNANCY', '懷孕或哺乳婦女使用 pretomanid', 'Pa 在懷孕及哺乳婦女的相關安全性報告不足，故不建議使用 BPaLM/BPaL 處方。', C_PREG, 'DR-EXCL-PREG-PA', 'Pa');
    if (p.ageYears < 14) F('danger', 'DR_AUD_PA_UNDER14', '未滿 14 歲使用 pretomanid', '14 歲以下的兒童因為欠缺使用 Pa 的相關安全性報告，所以不建議 BPaLM/BPaL 處方。', C_AGE, 'DR-EXCL-AGE14', 'Pa');
    if (individual) F('warning', 'DR_AUD_PA_OUTSIDE_BPAL', 'pretomanid 用於 BPaL 類以外之組合', '目前的臨床資料皆為 Pa 與 BDQ、LZD 併用的結果，尚無 Pa 用在其他處方的研究結果；表 12-1 亦未列 pretomanid。', TW12('12.4.1 3. Pretomanid', '尚無 Pa'), 'DR-AUD-COMPOSITION', 'Pa');
  }
  if (p.pregnant) {
    for (const x of rxDrugs.filter((y) => D.DR_DRUGS[y].aminoglycoside)) F('danger', 'DR_AUD_AG_PREGNANCY', `懷孕使用 ${nm(x)}`, '孕婦為 aminoglycoside 之禁忌症；第十二章亦載懷孕宜避免針劑。', TW6('6.2.2 2-4', '孕婦、聽神經障礙者、重症肌無力病人為禁忌症'), 'DR-PREG-TW', x);
    if (rxSet.has('PTO')) F('warning', 'DR_AUD_PTO_PREGNANCY', '懷孕使用 prothionamide', '若選擇使用 9 個月全口服處方或個人化長程處方，宜避免使用 ETO（國內為 PTO）和針劑；9 個月處方可將加強期的 ETO 替換成 2 個月的 LZD。', TW12('12.3.5', '宜避免使用 ETO 和針劑'), 'DR-PREG-AVOID', 'PTO');
    if (rxSet.has('PAS')) F('warning', 'DR_AUD_PAS_PREGNANCY', '懷孕使用 PAS', '曾有致畸胎性之報告，不建議孕婦使用。', TW6('6.2.4 2-3', '曾有致畸胎性之報告，不建議孕婦使用'), 'DR-PREG-TW', 'PAS');
  }
  for (const x of rxDrugs.filter((y) => D.DR_DRUGS[y].aminoglycoside)) {
    const c = p.conditions, bad = [c.hearingImpairment ? '聽神經障礙' : null, c.myastheniaGravis ? '重症肌無力' : null].filter(Boolean);
    if (bad.length) F('danger', 'DR_AUD_AG_CONTRA', `${nm(x)} 為禁忌`, `${bad.join('、')}為 aminoglycoside 之禁忌症。`, TW6('6.2.2 2-4', '孕婦、聽神經障礙者、重症肌無力病人為禁忌症'), 'DR-PREG-TW', x);
    if (p.renalImpaired) F('danger', 'DR_AUD_AG_RENAL', `腎功能不全使用 ${nm(x)}`, `表 12-1 註 a：腎功能不全時 AM / SM 避免使用。第六章另載：${(x === 'SM' ? D.TW_CH6_ADULT.AG_RENAL_SM : D.TW_CH6_ADULT.AG_RENAL).text}。兩處不一致，須由專家決定。`, TW12('表 12-1', 'AM / SM:避免使用'), 'DR-AUD-RENAL', x);
  }
  if (rxSet.has('KM') && individual) F('warning', 'DR_AUD_KM', '個人化處方使用 kanamycin', '使用 amikacin 和 streptomycin 的治療成果優於使用 kanamycin 和 capreomycin；WHO 建議長程處方不納入 kanamycin。', TW12('12.3.2 1.1', '的 治 療 成 果 優 於 使 用'), 'DR-AUD-COMPOSITION', 'KM');
  if ((rxSet.has('CS') || rxSet.has('TRD'))) { const c = p.conditions, bad = [c.psychiatric ? '精神疾病' : null, c.epilepsy ? '癲癇症' : null, c.alcoholism ? '酗酒' : null].filter(Boolean); if (bad.length) F('danger', 'DR_AUD_CS_CONTRA', 'cycloserine／terizidone 為禁忌', `${bad.join('、')}為禁忌症。`, TW6('6.2.5 2-4', '精神疾病、癲癇症及酗酒為禁忌症'), 'DR-AUD-SAFETY', rxSet.has('CS') ? 'CS' : 'TRD'); }
  for (const x of ['IPM', 'MPM']) if (rxSet.has(x) && !r.items.some((y) => y.drug === 'AMX_CLV')) F(x === 'MPM' ? 'danger' : 'warning', 'DR_AUD_NO_CLAVULANATE', `${nm(x)} 未合併 clavulanate`, x === 'MPM' ? 'MPM 為 beta-lactam 類抗生素，需合併使用 clavulanate 來抑制結核菌的 β-lactamase 活性；臨床上可用 Augmentin 1 g 錠。' : '表 12-1 註 b 僅明寫 meropenem；表 13-2 註 2 與 WHO 則為 imipenem-cilastatin 亦需於每劑前給予 clavulanate。', TW12('表 12-1', 'MPM 為 beta-lactam 類抗生素，需合併使用 clavulanate'), 'DR-CARBAPENEM-CLAV', x);

  /* (2) 處方之排除條件 */
  if (m) {
    const bad = realOpt.criteria.filter((c) => c.result === 'fail'), unk = realOpt.criteria.filter((c) => c.result === 'unknown' && c.required);
    for (const c of bad) { F('danger', 'DR_AUD_REGIMEN_EXCLUDED', `${m.opt.name}：不符「${c.label}」`, c.detail, c.cite, 'DR-AUD-EXCL'); fire(T, c.ruleId, { criterion: c.id }, c.label); }
    for (const c of unk) F('warning', 'DR_AUD_REGIMEN_NEEDS_INFO', `${m.opt.name}：「${c.label}」無法判定`, c.detail, c.cite, 'DR-AUD-EXCL');
    if (m.reg.referenceOnly) F('warning', 'DR_AUD_REFERENCE_ONLY', `${m.opt.name}：僅供參考之處方`, m.reg.referenceReason, m.reg.cite, 'DR-REF-ONLY');
    else if (m.reg.research) F('info', 'DR_AUD_RESEARCH_REGIMEN', `${m.opt.name}：指引列舉之臨床研究處方`, '此處方為指引列舉之已發表臨床研究處方，非 WHO 建議處方。', m.reg.cite, m.reg.ruleId);
  }

  /* (3) 組成 */
  if (m) {
    const wkTxt = week == null ? '' : `第 ${week} 週`;
    for (const x of m.missing) {
      let lv = 'danger', extraTxt = '';
      if (x === 'LZD' && ['BPALM', 'BPAL', 'BPALC'].includes(m.id) && week != null && week > 9) { lv = 'warning'; extraTxt = 'WHO：第 9 週之後 linezolid 原則上不宜省略，第 18 週之後必要時可省略；台灣指引僅規定前 9 週永久停用則無法續用此處方。'; }
      else if (x === 'LZD' && ['BPALM', 'BPAL'].includes(m.id)) extraTxt = 'WHO 建議若 LZD 在前 9 週因故必需永久停用，則無法繼續使用 BPaLM/BPaL 處方。';
      F(lv, 'DR_AUD_MISSING_DRUG', `${m.opt.name}${wkTxt}缺少 ${nm(x)}`, `依處方組成，${wkTxt || '此階段'}應有 ${nm(x)}。${extraTxt}`, x === 'LZD' && extraTxt ? TW12('12.4.1 2. Linezolid', 'WHO 建議若 LZD 在前 9 週若因故必需永久停用') : m.reg.cite, 'DR-AUD-COMPOSITION', x);
      matchedRegimen.differences.push(`缺 ${nm(x)}`);
    }
    for (const x of m.extra) { F('warning', 'DR_AUD_EXTRA_DRUG', `${m.opt.name}${wkTxt}多出 ${nm(x)}`, `${nm(x)} 不在此處方${wkTxt ? '於此週次' : ''}之組成內。`, m.reg.cite, 'DR-AUD-COMPOSITION', x); matchedRegimen.differences.push(`多 ${nm(x)}`); }
    if (m.fqIssue === 'none') { F('danger', 'DR_AUD_MISSING_FQ', `${m.opt.name}缺少 fluoroquinolone`, '處方應含 levofloxacin 或 moxifloxacin 其中一種。', m.reg.cite, 'DR-AUD-COMPOSITION'); matchedRegimen.differences.push('缺 fluoroquinolone'); }
    if (m.fqIssue === 'both') { F('warning', 'DR_AUD_TWO_FQ', '同時使用 levofloxacin 與 moxifloxacin', '處方之 fluoroquinolone 為擇一使用。', m.reg.cite, 'DR-AUD-COMPOSITION'); matchedRegimen.differences.push('兩種 fluoroquinolone'); }
    if (m.ex.ambiguous && week != null) F('info', 'DR_AUD_PHASE_AMBIGUOUS', '此週次可能為加強期或持續期', `第 ${week} 週落在加強期可延長之範圍內，本工具兩期之組成皆接受；請依實際階段判讀。`, m.reg.extension ? m.reg.extension.cite : m.reg.cite, 'DR-AUD-COMPOSITION');
    if (week == null) F('info', 'DR_AUD_NO_WEEK', '未提供治療週次', '未提供治療週次：無法判定 bedaquiline 之給藥階段與各期應有之藥物，僅以各期皆有之藥物比對。', TOOLC('處方檢核：比對方式'), 'DR-AUD-INPUT');
  }
  if (rxSet.has('LFX') && rxSet.has('MFX') && !m) F('warning', 'DR_AUD_TWO_FQ', '同時使用 levofloxacin 與 moxifloxacin', 'Group A 之 fluoroquinolone 為擇一（LFX 或 MFX）。', D.TW_TABLE_12_1_CITE, 'DR-AUD-COMPOSITION');

  /* (4) 有效藥數 */
  const slots = [...D.DR_GROUPS.A, ...D.DR_GROUPS.B, ...D.DR_GROUPS.C, ['Pa'], ['INH'], ['KM']];
  let effectiveDrugCount = 0; const effList = [], uncList = [];
  for (const sl of slots) {
    const inRx = sl.filter((x) => rxSet.has(x)); if (!inRx.length) continue;
    const as = inRx.map((x) => assessDrug(cx, x));
    const isMain = !['Pa', 'INH', 'KM'].includes(sl[0]);
    if (as.some((a) => a.effective) && (isMain || sl[0] === 'Pa')) { effectiveDrugCount += 1; effList.push(as.find((a) => a.effective).name); }
    else for (const a of as) if (a.usable || sl[0] === 'INH') uncList.push(`${a.name}${a.reasons.length ? `（${a.reasons.join('；')}）` : sl[0] === 'INH' ? '（高劑量 isoniazid：不列於 Group A–C，未計入）' : ''}`);
  }
  fire(T, 'DR-LONG-EFFECTIVE', { effectiveDrugCount }, `有效藥 ${effectiveDrugCount} 種`);
  if (individual) {
    const early = week == null || week <= 26;
    if (effectiveDrugCount < 4) F(early ? 'danger' : effectiveDrugCount < 3 ? 'danger' : 'warning', 'DR_AUD_TOO_FEW_EFFECTIVE', `有效藥僅 ${effectiveDrugCount} 種`, `個人化長程處方需達到治療初始至少有 4 種有效用藥；本處方可計為有效藥者：${effList.join('、') || '無'}。${uncList.length ? `未計入：${uncList.join('、')}。` : ''}${early ? '' : 'WHO：bedaquiline 停用後之其餘療程至少需 3 種有效藥。'}`, TW12('12.3.2 1.1', '以達到治療初始至少有 4 種有效用'), 'DR-AUD-COUNT');
    else if (uncList.length) F('info', 'DR_AUD_UNCERTAIN_DRUGS', '部分藥物未計入有效藥', `未計入：${uncList.join('、')}。`, TOOLC('有效藥之認定'), 'DR-LONG-EFFECTIVE');
    const aMissing = longOpt.build.groupA.filter((s) => s.usable && !s.items.some((i) => rxSet.has(i.drug))).map((s) => s.label);
    if (aMissing.length) F('warning', 'DR_AUD_GROUP_A_UNUSED', `可用之 Group A 藥物未使用：${aMissing.join('、')}`, '個人化長程處方應使用 Group A 的 3 種藥物（FQ、BDQ、LZD），並加上至少 1 種 Group B 的藥物；Group A 藥物無法全部使用時才由 Group B 和 Group C 補足。', TW12('12.3.2 1.1', '使用 Group A 的 3 種藥物(FQ, BDQ, LZD)，並加上至少 1 種 Group B 的藥'), 'DR-AUD-COMPOSITION');
    if (cx.cls === 'XDR-TB') F('warning', 'DR_AUD_XDR', 'XDR-TB：處方須由專家個別設計', '原則上採用個人化處方；指引未規定療程長度與藥物數目，本工具僅能逐藥檢核。', TW12('12.3.4', '原則上採用個人化處方，但由於此類病人藥物選擇少'), 'DR-XDR');
  }

  /* (5)(6) 逐藥劑量、頻率、腎功能 */
  const comparison = [];
  const srcOpt = m ? m.opt : longOpt;
  const findLine = (x) => { if (m) { const L = m.ex.lineOf(x); if (L) return L; } for (const ph of longOpt.phases) { const L = ph.drugs.find((y) => y.drug === x); if (L) return L; } for (const sl of longOpt.build.groupC) for (const it of sl.items) if (it.drug === x && it.doseLine) return it.doseLine; return doseFor(acx, [], 'LONG', x, 'choice'); };
  for (const it of r.items) {
    const x = it.drug;
    if (x === 'AMX_CLV') { comparison.push({ drug: x, name: nm(x), prescribed: rxTxt(it), recommended: '每劑 carbapenem 前給予 clavulanate 125 mg（不計為有效藥）', result: 'not_checked', resultLabel: '未比對劑量' }); continue; }
    const L = findLine(x);
    const row = { drug: x, name: nm(x), prescribed: rxTxt(it), recommended: L.doseText || '（無）', basisSource: L.basis ? L.basis.source : 'TOOL', result: 'ok', resultLabel: '相符' };
    comparison.push(row);
    const flag = (res) => { const ord = { ok: 0, info: 1, caution: 2, fail: 3 }; if (ord[res] > ord[row.result]) { row.result = res; row.resultLabel = { info: '相符（有備註）', caution: '需注意', fail: '不符合' }[res]; } };
    if (x === 'BDQ') { auditBdq(cx, it, L, r, F, flag); continue; }
    if (x === 'LZD' && auditLzd(cx, it, L, r, m, F, flag)) continue;
    const maxima = sourceMaxima(cx, x), highest = maxima.length ? Math.max(...maxima.map((y) => y.mg)) : null;
    if (maxima.some((y) => y.source === 'ATS')) fire(T, 'DR-ATS-DOSE', { drug: x }, `ATS 明文之上限列為另一來源：${maxima.filter((y) => y.source === 'ATS').map((y) => `${y.mg} mg`).join('、')}`);
    const pd = perDay(it.doseMg, it.frequency), wk = weekly(it.doseMg, it.frequency);
    if (highest != null && pd > highest + 1e-9) { F('danger', 'DR_AUD_DOSE_ABOVE_MAX', `${nm(x)} ${pd} mg/day：超過各來源之上限`, `各來源之每日上限：${maxima.map((y) => `${y.label} ${y.mg} mg`).join('、')}。處方之單日量 ${pd} mg 超過其中最高者。`, L.basis ? L.basis.cite : TOOLC('處方檢核：劑量'), 'DR-AUD-DOSE', x); flag('fail'); continue; }
    if (L.doseMg == null && !L.noDoseReason) continue;
    if (L.doseMg == null) {
      if (p.renalImpaired && L.renal && L.renal.adjusted && !D.DR_DRUGS[x].aminoglycoside) {
        if ((x === 'IPM' || x === 'MPM') && cx.adult) { if (it.frequency !== 'q12h' && it.frequency !== 'bid' || it.doseMg < 500 || it.doseMg > 750) { F('danger', 'DR_AUD_RENAL_NOT_ADJUSTED', `${nm(x)}：腎功能不全未依表 12-1 註 a 調整`, `表 12-1 註 a：IPM-CLN / MPM 500–750 mg q12h；處方為 ${row.prescribed}。`, D.TW_TABLE_12_1_RENAL_CITE, 'DR-AUD-RENAL', x); flag('fail'); } continue; }
      }
      F('info', 'DR_AUD_NO_REFERENCE_DOSE', `${nm(x)}：無可比對之單一建議劑量`, `${L.noDoseReason}。僅檢查是否超過各來源上限。`, L.basis ? L.basis.cite : TOOLC('處方檢核：劑量'), 'DR-AUD-DOSE', x); flag('info'); continue;
    }
    // 容許範圍（每週總量）：建議值、另一來源之數值、台灣指引範圍之聯集
    const seg = L.schedule && week != null ? (L.schedule.find((s) => week >= s.weeks[0] && week <= s.weeks[1]) || L.schedule[L.schedule.length - 1]) : null;
    const vals = [];
    if (seg) vals.push(weekly(seg.doseMg, seg.frequency)); else if (L.schedule) for (const s of L.schedule) vals.push(weekly(s.doseMg, s.frequency)); else vals.push(L.split ? L.dailyMg * 7 : weekly(L.doseMg, L.frequency));
    const renalAdj = p.renalImpaired && L.renal && L.renal.adjusted;
    for (const a of L.alt) if (a.doseMg != null && a.frequency && !(a.fromWeek && week != null && week < a.fromWeek) && !(renalAdj && a.source === 'WHO')) vals.push(weekly(a.doseMg, a.frequency));
    if (!renalAdj) { const ref = twRef(cx, x); if (ref && ref.lo != null) { vals.push(ref.lo * 7, ref.hi * 7); if (ref.usual) vals.push(ref.usual[0] * 7, ref.usual[1] * 7); } }
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const expDaily = D.DR_FREQ[seg ? seg.frequency : L.frequency].daysPerWeek === 7, rxDaily = D.DR_FREQ[it.frequency].daysPerWeek === 7;
    if (renalAdj && rxDaily && !expDaily) { F('danger', 'DR_AUD_RENAL_NOT_ADJUSTED', `${nm(x)}：腎功能不全未調整頻率`, `${L.renal.text}處方為 ${row.prescribed}（每日給藥）。`, L.renal.cite, 'DR-AUD-RENAL', x); flag('fail'); continue; }
    if (renalAdj && wk > hi + 1e-9) { F('danger', 'DR_AUD_RENAL_NOT_ADJUSTED', `${nm(x)}：腎功能不全未調整劑量`, `${L.renal.text}處方為 ${row.prescribed}。`, L.renal.cite, 'DR-AUD-RENAL', x); flag('fail'); continue; }
    if (wk > hi + 1e-9) {
      const prim = maxima[0];
      F('warning', 'DR_AUD_DOSE_HIGH', `${nm(x)} 劑量高於建議範圍`, `處方 ${row.prescribed}；本工具之建議為 ${L.doseText}，容許範圍（台灣指引範圍與 WHO 分級值之聯集）上緣相當於每日 ${Math.round(hi / 7)} mg。未超過各來源上限之最高者（${maxima.map((y) => `${y.label} ${y.mg} mg`).join('、')}）。`, L.basis.cite, 'DR-AUD-DOSE', x); flag('caution');
      if (prim && pd > prim.mg) row.note = `超過${prim.label}之上限 ${prim.mg} mg`;
    } else if (wk < lo - 1e-9) { F('warning', 'DR_AUD_DOSE_LOW', `${nm(x)} 劑量低於建議範圍`, `處方 ${row.prescribed}；本工具之建議為 ${L.doseText}，容許範圍下緣相當於每日 ${Math.round(lo / 7)} mg。`, L.basis.cite, 'DR-AUD-DOSE', x); flag('caution'); }
    else {
      const prim = maxima.find((y) => y.source === 'TW') || maxima[0];
      if (prim && pd > prim.mg + 1e-9) { F('warning', 'DR_AUD_DOSE_ABOVE_PRIMARY_MAX', `${nm(x)} ${pd} mg/day：超過${prim.label}之上限，但在其他來源之範圍內`, `${maxima.map((y) => `${y.label}上限 ${y.mg} mg`).join('；')}。各來源不一致，請專家確認。`, L.basis.cite, 'DR-AUD-DOSE', x); flag('caution'); }
      const expF = seg ? seg.frequency : L.frequency;
      if (expDaily !== rxDaily) { F('warning', 'DR_AUD_FREQUENCY', `${nm(x)} 給藥頻率與建議不同`, `處方為${fl(it.frequency)}，建議為${fl(expF)}（${L.doseText}）。`, L.basis.cite, 'DR-AUD-FREQ', x); flag('caution'); }
      else if (Math.abs(wk - vals[0]) > 1e-9) { F('info', 'DR_AUD_DOSE_DIFFERS', `${nm(x)} 與本工具之建議值不同，但在容許範圍內`, `處方 ${row.prescribed}；建議 ${L.doseText}。`, L.basis.cite, 'DR-AUD-DOSE', x); flag('info'); }
    }
    if (!cx.adult && p.renalImpaired) { F('warning', 'DR_AUD_RENAL_CHILD', `兒童腎功能不全使用 ${nm(x)}`, '兒童腎功能不全之調整方式指引未載，須由專家個別化。', D.TW_TABLE_12_1_RENAL_CITE, 'DR-AUD-RENAL', x); flag('caution'); }
  }

  /* (7) 療程長度 */
  if (r.planned != null) {
    const tw = srcOpt.totalWeeks;
    if (!tw) F('info', 'DR_AUD_DURATION_UNDEFINED', '療程長度：指引未規定', 'XDR-TB 之療程長度指引未規定，由專家決定。', TW12('12.3.4'), 'DR-AUD-DURATION');
    else if (r.planned < tw.min) F('danger', 'DR_AUD_DURATION_SHORT', `預定療程 ${r.planned} 週：短於此處方之療程`, `${srcOpt.name}之療程為 ${tw.min}${tw.max !== tw.min ? `–${tw.max}` : ''} 週。${srcOpt.extension ? srcOpt.extension.rule : ''}`, D.DR_REGIMENS[srcOpt.id].cite, 'DR-AUD-DURATION');
    else if (r.planned > tw.max) F('warning', 'DR_AUD_DURATION_LONG', `預定療程 ${r.planned} 週：長於此處方之療程`, `${srcOpt.name}之療程為 ${tw.min}${tw.max !== tw.min ? `–${tw.max}` : ''} 週。${srcOpt.extension ? srcOpt.extension.rule : '此處方無延長之規定。'}`, D.DR_REGIMENS[srcOpt.id].cite, 'DR-AUD-DURATION');
  }

  /* (8) QT、交互作用、可得性 */
  const al = optionAlerts(cx, T, null, rxDrugs);
  // 已辨識之標準處方，其組成本身之延長 QT 藥物僅為例行心電圖追蹤之提醒；另有風險（QTc 超過門檻、心臟病史、併用其他延長 QT 藥物、處方外之延長 QT 藥物、個人化處方）才列為需注意
  const regQt = m ? new Set(regimenDrugs(cx, m.id)) : null;
  const qtExtraRisk = !m || cx.d.cardiacRisk === true || cx.d.comeds.otherQtDrugs === true || (cx.d.labs.qtcMs != null && cx.d.labs.qtcMs > 500) || rxDrugs.some((x) => D.DR_DRUGS[x].qt && !regQt.has(x));
  for (const a of al) if (['DR_QTC_OVER_500', 'DR_BDQ_INDUCER', 'DR_LZD_SEROTONIN'].includes(a.code)) F('danger', `AUD_${a.code}`.replace('AUD_DR_', 'DR_AUD_'), a.title, a.detail, a.cite, a.ruleId);
  else if (['DR_BDQ_INHIBITOR', 'DR_HEPATIC', 'DR_RENAL_UNKNOWN', 'DR_PA_UNDER_30KG'].includes(a.code) || (a.code === 'DR_QT_MONITOR' && a.level === 'warning' && qtExtraRisk)) F('warning', `AUD_${a.code}`.replace('AUD_DR_', 'DR_AUD_'), a.title, a.detail, a.cite, a.ruleId);
  else F('info', `AUD_${a.code}`.replace('AUD_DR_', 'DR_AUD_'), a.title, a.detail, a.cite, a.ruleId);
  const unc = rxDrugs.filter((x) => D.DR_AVAILABILITY[x].status === 'uncertain'), tm = rxDrugs.filter((x) => D.DR_AVAILABILITY[x].tmtcOnly);
  if (unc.length) F('info', 'DR_AUD_AVAILABILITY_UNCERTAIN', `可得性未確認：${unc.map(nm).join('、')}`, unc.map((x) => `${nm(x)}：${D.DR_AVAILABILITY[x].note}${D.DR_AVAILABILITY[x].access ? `；${D.DR_AVAILABILITY[x].access}` : ''}`).join('。'), TW6('表 6-5'), 'DR-AUD-SAFETY');
  if (tm.length) F('info', 'DR_AUD_TMTC_ONLY', `限 TMTC 團隊申請或使用：${tm.map(nm).join('、')}`, '這些藥物限抗藥性結核病醫療照護體系（TMTC）團隊醫院申請或自購，且限納入 TMTC 計畫之個案。', TMTC_CITE, 'DR-AVAIL');

  /* 療程事件 */
  const eventResults = r.events.map((ev) => drTbCourseEvent(patient, dr, isObj(ev) ? { regimenId: m ? m.id : 'LONG', ...ev } : ev));

  findings.sort((a, b) => LV[a.level] - LV[b.level]);
  const verdict = findings.some((f) => f.level === 'danger') ? 'fail' : findings.some((f) => f.level === 'warning') ? 'caution' : 'pass';
  const alerts = [A('warning', 'DR_TMTC_REQUIRED', `${cx.cls}：應由 TMTC 團隊照護`, TMTC_NOTE, TMTC_CITE, 'DR-TMTC')];
  return {
    ok: true, verdict, verdictLabel: DR_VERDICT_LABEL[verdict],
    verdictQualifier: `${TMTC_QUALIFIER}。${verdict === 'pass' ? '「逐項比對相符」僅表示所輸入之項目與本工具引用之條文無不符，未提供之資料並未視為正常。' : ''}`,
    classification: cx.cls, findings, matchedRegimen, comparison, effectiveDrugCount, effectiveDrugs: effList, eventResults, alerts, trace: T,
    limitations: relevantLimitations(cx, []), tmtc: { required: true, note: TMTC_NOTE, cite: TMTC_CITE },
  };
}

function auditBdq(cx, it, L, r, F, flag) {
  const week = r.week, c = TW12('表 12-2', '此種每日使用 BDQ 的處方設計是出自於 ZeNix trial'), rid = 'DR-AUD-BDQ';
  const txt = rxTxt(it);
  if (perDay(it.doseMg, it.frequency) > 400) { F('danger', 'DR_AUD_BDQ_ABOVE_MAX', `bedaquiline ${txt}：超過每日上限 400 mg`, '台灣指引與 WHO 之 bedaquiline 每日上限皆為 400 mg。', D.TW_TABLE_12_1_CITE, rid, 'BDQ'); flag('fail'); return; }
  if (L.doseMg == null || !L.schedule) { F('info', 'DR_AUD_NO_REFERENCE_DOSE', 'bedaquiline：無可比對之建議劑量', `${L.noDoseReason || '無表列劑量'}。`, D.WHO_A42_CITE, 'DR-AUD-DOSE', 'BDQ'); flag('info'); return; }
  const load = L.schedule[0].doseMg, maint = L.schedule[1].doseMg, end = L.schedule[1].weeks[1];
  const dailyAlt = L.alt.find((a) => a.schedule);
  const stages = [{ scheme: 'loading_tiw', from: 1, to: 2, mg: load, f: 'daily' }, { scheme: 'loading_tiw', from: 3, to: 999, mg: maint, f: 'tiw' }];
  if (dailyAlt) stages.push({ scheme: 'daily', from: 1, to: 8, mg: 200, f: 'daily' }, { scheme: 'daily', from: 9, to: 999, mg: 100, f: 'daily' });
  const fits = (s) => s.mg === it.doseMg && (s.f === it.frequency || (s.f === 'tiw' && it.frequency === 'tiw'));
  const desc = `本工具之建議：${L.doseText}${dailyAlt ? '；或 200 mg 每日 × 8 週，之後 100 mg 每日' : ''}`;
  if (week != null && week > end && cx && r) F('info', 'DR_AUD_BDQ_BEYOND', `bedaquiline 使用至第 ${week} 週`, 'BDQ 的使用時間通常為 6 個月；超過 6 個月 WHO 仍視為仿單外使用，在規則追蹤以評估治療成效與安全性的情況下可以被考慮（9 個月全口服處方必要時可延長至 9 個月）。', TW12('12.3.2 1.2', '延長使用 BDQ 超過 6 個月是'), rid, 'BDQ');
  if (week == null) {
    if (stages.some(fits)) { F('info', 'DR_AUD_BDQ_STAGE_UNKNOWN', 'bedaquiline：未提供治療週次，無法判定給藥階段', `處方 ${txt} 符合其中一個階段之劑量。${desc}。`, c, rid, 'BDQ'); flag('info'); }
    else { F('warning', 'DR_AUD_BDQ_MISMATCH', `bedaquiline ${txt}：不符任一給藥階段`, `${desc}。`, c, rid, 'BDQ'); flag('caution'); }
    return;
  }
  const scheme = r.scheme || (it.frequency === 'tiw' || it.doseMg === load && load !== 200 ? 'loading_tiw' : dailyAlt && it.frequency === 'daily' && week > 2 ? 'daily' : 'loading_tiw');
  if (scheme === 'daily' && !dailyAlt) { F('warning', 'DR_AUD_BDQ_MISMATCH', 'bedaquiline 每日給藥方案不適用於此個案', `每日給藥方案（200 mg→100 mg）為 14 歲以上、體重 30 kg 以上者之方案。${desc}。`, D.WHO_A42_CITE, rid, 'BDQ'); flag('caution'); return; }
  const exp = stages.find((s) => s.scheme === scheme && week >= s.from && week <= s.to);
  if (fits(exp)) return;
  const over = weekly(it.doseMg, it.frequency) > weekly(exp.mg, exp.f);
  const schemeTxt = scheme === 'daily' ? '每日給藥方案' : '高劑量 2 週後每週 3 次之方案';
  if (over) { F('danger', 'DR_AUD_BDQ_LOADING_PROLONGED', `bedaquiline 第 ${week} 週仍為 ${txt}：高於此階段之劑量`, `依${schemeTxt}，第 ${week} 週應為 ${exp.mg} mg ${fl(exp.f)}。${desc}。`, c, rid, 'BDQ'); flag('fail'); }
  else { F('warning', 'DR_AUD_BDQ_MISMATCH', `bedaquiline 第 ${week} 週為 ${txt}：低於或不同於此階段之劑量`, `依${schemeTxt}，第 ${week} 週應為 ${exp.mg} mg ${fl(exp.f)}。${desc}。`, c, rid, 'BDQ'); flag('caution'); }
}

/** LZD 之專屬檢核（成人固定 600 mg 之處方）；回傳 true 表示已處理 */
function auditLzd(cx, it, L, r, m, F, flag) {
  if (L.doseMg !== 600 || L.frequency !== 'daily' || (L.renal && L.renal.adjusted)) return false;
  const pd = perDay(it.doseMg, it.frequency), week = r.week, rid = 'DR-AUD-LZD', txt = rxTxt(it);
  const c = TW12('12.4.1 2. Linezolid', '可 考 慮 暫 停 用 藥 或 減 量 至 300mg');
  const seg = L.schedule && week != null ? L.schedule.find((s) => week >= s.weeks[0] && week <= s.weeks[1]) : null;
  if (it.frequency === 'tiw' && it.doseMg === 600 && L.schedule && (week == null || week > 16)) return true;
  if (D.DR_FREQ[it.frequency].daysPerWeek !== 7) { F('warning', 'DR_AUD_FREQUENCY', 'linezolid 給藥頻率與建議不同', `處方為 ${txt}，建議為 ${L.doseText}。`, L.basis.cite, 'DR-AUD-FREQ', 'LZD'); flag('caution'); return true; }
  if (pd > 1200) { F('danger', 'DR_AUD_LZD_ABOVE_MAX', `linezolid ${pd} mg/day：超過上限`, '表 12-1：600 mg/day，max 1200 mg/day；WHO 建議成人每日 600 mg，Annex 1 所列之每日上限為 1.2 g。', D.TW_TABLE_12_1_CITE, rid, 'LZD'); flag('fail'); return true; }
  if (pd > 600) { F('warning', 'DR_AUD_LZD_HIGH', `linezolid ${pd} mg/day：高於建議之 600 mg`, 'WHO 目前建議每日 600 mg（BPaL 與 BPaLM 皆同）；表 12-1 之上限為 1200 mg/day（WHO Annex 1 之每日上限亦為 1.2 g），皆未說明何時使用高於 600 mg 之劑量。副作用與劑量有關。', D.TW_TABLE_12_1_CITE, rid, 'LZD'); flag('caution'); return true; }
  if (pd === 600) { if (seg && seg.doseMg < 600) { F('info', 'DR_AUD_LZD_NOT_REDUCED', `linezolid 第 ${week} 週仍為 600 mg`, `WHO 之修改版 9 個月處方於第 16 週後減為 300 mg 每日或 600 mg 每週 3 次；續用 600 mg 屬可接受但請留意毒性。`, L.basis.cite, rid, 'LZD'); flag('info'); } return true; }
  if (pd === 300) {
    if (seg && seg.doseMg === 300) return true;
    if (week != null && week > 9) { F('info', 'DR_AUD_LZD_REDUCED', `linezolid 減量為 300 mg（第 ${week} 週）`, '若產生嚴重副作用，可考慮暫停用藥或減量至 300 mg；WHO：第 9 週之後不耐受時可減為 300 mg 每日。建議搭配血中濃度監測。', c, rid, 'LZD'); flag('info'); }
    else { F('warning', 'DR_AUD_LZD_REDUCED_EARLY', `linezolid 300 mg${week == null ? '（未提供治療週次）' : `（第 ${week} 週，前 9 週內）`}`, `台灣指引：若產生嚴重副作用，可考慮暫停用藥或減量至 300 mg。WHO：前 9 週應維持 600 mg 每日${m && m.id === 'ORAL9_LZD' ? '；9 個月處方之 LZD 替換不得低於建議劑量' : ''}。請專家確認。`, c, rid, 'LZD'); flag('caution'); }
    return true;
  }
  F('warning', 'DR_AUD_LZD_OTHER', `linezolid ${txt}：非 600 mg 或 300 mg`, '指引所載之 linezolid 劑量為每日 600 mg，嚴重副作用時減量至 300 mg；其他劑量須有血中濃度監測等依據。', c, rid, 'LZD'); flag('caution');
  return true;
}

/* ------------------------------------------------------------------ */
/* drTbCourseEvent                                                      */
/* ------------------------------------------------------------------ */
const OUT_LEVEL = { continue: 'info', modify: 'warning', stop_regimen: 'danger', needs_expert: 'warning', not_covered: 'info' };
export function drTbCourseEvent(patient, dr, event) {
  const pre = prepare(patient, dr);
  if (pre.fail) return pre.fail;
  const errors = [];
  if (!isObj(event)) return failure([E('event', '請輸入療程事件')]);
  const regId = event.regimenId, rawType = event.type;
  let type = typeof rawType === 'string' && Object.prototype.hasOwnProperty.call(DR_EVENT_ALIASES, rawType) ? DR_EVENT_ALIASES[rawType] : rawType;
  const unknownType = typeof type === 'string' && type.trim() !== '' && !DR_EVENT_TYPES.includes(type);
  if (unknownType) type = 'unknown'; // 不回顯任意輸入字串
  if (typeof regId !== 'string' || !lookup(D.DR_REGIMENS, regId)) errors.push(E('event.regimenId', '處方代碼無法辨識：請由處方清單選擇'));
  if (typeof type !== 'string' || type.trim() === '') errors.push(E('event.type', '請選擇療程事件之類型'));
  const need = (k, lo, hi, label) => { const v = event[k]; if (!isNum(v) || v < lo || v > hi) { errors.push(E(`event.${k}`, `${label}需介於 ${lo}–${hi}`)); return null; } return v; };
  let days = null, week = null, month = null, doseMg = null, drug = null;
  if (!errors.length) {
    if (type === 'bdq_interruption' || type === 'missed_doses' || type === 'drug_interruption') days = need('days', 1, 730, '天數');
    if (type === 'lzd_permanent_stop' || type === 'lzd_dose_reduction') week = need('week', 1, 160, '治療週次');
    if (type === 'lzd_dose_reduction') doseMg = need('doseMg', 1, 1200, '劑量（mg）');
    if (type === 'smear_positive' || type === 'culture_positive') month = need('month', 1, 30, '治療月份');
    if (type === 'drug_permanent_stop' || type === 'new_resistance' || type === 'drug_interruption') { drug = normalizeDrDrugCode(event.drug); if (!drug) errors.push(E('event.drug', `不支援的藥物代碼：${echo(event.drug)}`)); }
    if (type === 'drug_permanent_stop' && drug === 'LZD' && event.week != null) week = need('week', 1, 160, '治療週次');
    if (event.duringLoading != null && typeof event.duringLoading !== 'boolean') errors.push(E('event.duringLoading', '是否於 loading 期間需為 true 或 false'));
  }
  if (errors.length) return failure(errors);
  const cx = pre.cx, reg = D.DR_REGIMENS[regId], T = [];
  const fam = ['BPALM', 'BPAL', 'BPALC'].includes(regId) ? 'bpal' : ['BLMZ', 'BLLFXCZ', 'BDLLFXZ'].includes(regId) ? 'mod9' : regId.startsWith('ORAL9') ? 'oral9' : regId.startsWith('STREAM') ? 'stream' : regId === 'BDLLFXC' ? 'bdl' : regId === 'LONG' ? 'long' : 'ref';
  const comp = fam === 'long' ? [...D.DR_DRUG_CODES] : regimenDrugs(cx, regId);
  let res = null;
  const R = (outcome, ruleId, title, detail, actions, c) => { res = { outcome, ruleId, title, detail, actions, cite: c }; };
  const NC = (why) => R('not_covered', 'DR-EVT-NONE', '指引未規定', `${why}台灣指引與本工具引用之 WHO 文件皆無明文規定，須由 TMTC 專家決定。`, ['與 TMTC 專家討論'], TOOLC('療程事件：指引未規定'));
  const W = `（${WHO_NOTE}）`;
  const C_FAIL = TW12('12.4.2', '需考慮短程處方治療失敗，轉換成個人化長程處方');
  const short = !['long', 'ref'].includes(fam);

  const otherDrugInterruption = type === 'drug_interruption' && drug !== 'BDQ';
  if (type === 'drug_interruption' && drug === 'BDQ') type = 'bdq_interruption';
  if (type === 'drug_permanent_stop' && drug === 'LZD' && week != null) type = 'lzd_permanent_stop'; // 已提供停用週次：依 linezolid 永久停用之規則判定
  if (unknownType) NC('本工具未收載此類療程事件。');
  else if (otherDrugInterruption) NC(`${nm(drug)} 中斷 ${days} 天：指引僅對 bedaquiline 之中斷後補服訂有規則，其他藥物之中斷未規定。`);
  else if (type === 'bdq_interruption') {
    const c = TW12('12.3.2 2.3', '暫停小於 2 週，直接…若暫停超過 8 週，則需考慮不再適合此處方');
    const rule = '指引原文（寫於 9 個月全口服處方）：高劑量 loading 後暫停小於 2 週，直接加回一週 3 次的劑量；暫停超過 2 週但小於 8 週，需補 loading 高劑量 1 週；暫停超過 8 週，需考慮不再適合此處方，應轉換成長程處方。';
    if (!comp.includes('BDQ')) NC('此處方不含 bedaquiline。');
    else if (fam !== 'oral9') R('not_covered', 'DR-EVT-NONE', '指引未明載此規則是否適用於本處方', `${rule}此規則僅寫於 9 個月全口服處方之注意事項，是否適用於${reg.name}，指引未明載。${fam === 'bpal' ? `WHO${W}：bedaquiline 或 pretomanid 需暫停時，整個處方應一併暫停，最長連續 14 天或累計 4 週。` : ''}`, ['與 TMTC 專家討論'], c);
    else if (event.duringLoading === true) R('not_covered', 'DR-EVT-NONE', 'loading 期間內中斷：指引未規定', `${rule}loading 期間（前 2 週）內中斷之處理，台灣指引未載。WHO${W}：loading 期間漏服之劑次不需補服。`, ['與 TMTC 專家討論'], c);
    else if (days < 14) R('continue', 'DR-EVT-BDQ-GAP', `暫停 ${days} 天（小於 2 週）：直接恢復每週 3 次`, rule, ['直接加回一週 3 次之劑量，不需重新 loading'], c);
    else if (days === 14 || days === 56) R('not_covered', 'DR-EVT-NONE', `暫停恰為 ${days / 7} 週：指引未定義邊界`, `${rule}原文為「小於 2 週」「超過 2 週但小於 8 週」「超過 8 週」，恰為 ${days / 7} 週之歸屬未定義，本工具不自行歸類。`, ['與 TMTC 專家討論'], c);
    else if (days < 56) R('modify', 'DR-EVT-BDQ-GAP', `暫停 ${days} 天（超過 2 週、小於 8 週）：補 loading 高劑量 1 週`, `${rule}（補 loading 之劑量原文未明寫；前文之 loading 為每日 400 mg。）`, ['補 loading 高劑量 1 週', '之後恢復每週 3 次'], c);
    else R('stop_regimen', 'DR-EVT-BDQ-GAP', `暫停 ${days} 天（超過 8 週）：不再適合此處方`, rule, ['轉換成個人化長程處方'], c);
  } else if (type === 'lzd_permanent_stop') {
    const c = TW12('12.4.1 2. Linezolid', 'WHO 建議若 LZD 在前 9 週若因故必需永久停用');
    if (!comp.includes('LZD')) NC('此處方不含 linezolid。');
    else if (regId === 'BPALM' || regId === 'BPAL') {
      if (week <= 9) R('stop_regimen', 'DR-EVT-LZD9', `第 ${week} 週（前 9 週內）永久停用 linezolid：無法繼續此處方`, 'WHO 建議若 LZD 在前 9 週因故必需永久停用，則無法繼續使用 BPaLM/BPaL 處方。', ['中止 BPaLM/BPaL', '轉換成個人化長程處方'], c);
      else if (week > 18) R('modify', 'DR-EVT-WHO', `第 ${week} 週停用 linezolid：WHO 容許以其餘藥物完成`, `台灣指引僅規定前 9 週。WHO${W}：第 18 週之後必要時可省略 linezolid，其餘藥物續用至完成；剩餘療程不超過 8 週時可考慮以其餘藥物完成。`, ['其餘藥物續用至療程結束', '加強追蹤痰培養'], HB25('Table 2.4.2（p. 83）', 'If necessary, linezolid may be omitted until the end of treatment'));
      else R('needs_expert', 'DR-EVT-WHO', `第 ${week} 週（第 9–18 週）永久停用 linezolid：需專家決定`, `台灣指引僅規定前 9 週。WHO${W}：第 9–18 週不耐受時可減為 300 mg 每日，原則上不宜省略（HB25 Table 2.4.2，p. 83）；GL26 p. 91 之寫法為連續至少 9 週 600 mg 後，減量或省略合計最多 8 週（for a maximum total of 8 weeks throughout the treatment course）。`, ['與 TMTC 專家討論是否續用此處方'], HB25('Table 2.4.2（p. 83）', 'ideally it should not be omitted'));
    } else if (regId === 'BPALC') R('needs_expert', 'DR-EVT-WHO', 'BPaLC 停用 linezolid：規則是否適用未明載', `WHO 之 linezolid 調整規則撰寫於 BPaLC 獲建議之前，是否適用未明載${W}。`, ['與 TMTC 專家討論'], HB25('Table 2.4.2（p. 83）'));
    else if (fam === 'bdl') { if (week <= 9) R('stop_regimen', 'DR-EVT-WHO', `第 ${week} 週（前 9 週內）停用 linezolid：考慮其他處方`, `WHO${W}：linezolid 應至少使用前 2 個月（9 週），否則應考慮其他處方。`, ['更換處方'], HB25('§4.2.3（p. 93–95）', 'Otherwise, an alternative regimen should be considered.')); else R('modify', 'DR-EVT-WHO', `第 ${week} 週停用 linezolid：可續用其餘藥物`, `WHO${W}：使用滿 9 週後，linezolid 可停用而不必更換處方。`, ['其餘藥物續用'], HB25('§4.2.3（p. 93–95）', 'could be withdrawn without having to switch regimens')); }
    else if (fam === 'mod9') { if (week > 17) R('modify', 'DR-EVT-WHO', `第 ${week} 週停用 linezolid：可續用其餘藥物`, `WHO${W}：因不良反應停用 pyrazinamide 或 linezolid 其中一種，可考慮以其餘藥物續用；需停用超過一種藥物時應中止處方。`, ['其餘藥物續用；若另有藥物需停用則中止處方'], HB25('§5.2.2（p. 119）', 'Discontinuation of either pyrazinamide or linezolid owing to AEs may be considered and the regimen continued with the remaining drugs.')); else R('needs_expert', 'DR-EVT-WHO', `第 ${week} 週（未滿 4 個月）停用 linezolid：需專家決定`, `WHO${W}之兩處寫法並存：（一）因不良反應停用 pyrazinamide 或 linezolid 其中一種，可考慮以其餘藥物續用；（二）linezolid 使用未滿 4 個月者，處方可能需調整或更換；提早減量或停用最好不早於第 9 週。`, ['與 TMTC 專家討論'], HB25('§5.2.2（p. 118–121）', 'ideally not earlier than 9 weeks, provided there is a good clinical response')); }
    else if (regId === 'ORAL9_LZD') R('stop_regimen', 'DR-EVT-WHO', '9 個月處方之 linezolid 無法用滿 2 個月：更換處方', `WHO${W}：前 2 個月無法耐受全劑量者，改用含 ethionamide／prothionamide 之處方（FQ 敏感且未懷孕）或長程處方。台灣指引未載。`, ['改用含 PTO 之 9 個月處方（未懷孕者）或個人化長程處方'], HB25('§5.1.3（p. 106）', 'The linezolid dose should not be reduced to less than the recommended dose'));
    else if (fam === 'long') R('needs_expert', 'DR-REG-LONG', '長程處方停用 linezolid：需專家重新檢視有效藥', '個人化長程處方需考慮 LZD 因副作用往往無法全程使用，導致療程後期有效藥物不足而需延長 BDQ 的使用時間。', ['重新計算有效藥數', '與 TMTC 專家討論是否延長 bedaquiline 或加藥'], TW12('12.3.5', 'LZD 因副作用往往無法全程使用，導致療程後期有效藥物不足而需延長 BDQ'));
    else NC('');
  } else if (type === 'lzd_dose_reduction') {
    const c = TW12('12.4.1 2. Linezolid', '可 考 慮 暫 停 用 藥 或 減 量 至 300mg');
    if (!comp.includes('LZD')) NC('此處方不含 linezolid。');
    else if (doseMg !== 300) NC(`linezolid 減量為 ${doseMg} mg：指引所載之減量為 300 mg。`);
    else if (fam === 'bpal') { if (week > 9) R('modify', 'DR-EVT-WHO', `第 ${week} 週減量為 300 mg：可接受`, `台灣指引：若產生嚴重副作用，可考慮暫停用藥或減量至 300 mg，建議搭配血中濃度監測。WHO${W}：第 9 週之後不耐受時可減為 300 mg 每日，可隨時恢復 600 mg。`, ['減量為 300 mg 每日', '搭配血中濃度監測'], c); else R('needs_expert', 'DR-EVT-WHO', `第 ${week} 週（前 9 週內）減量為 300 mg：兩來源寫法不同`, `台灣指引：若產生嚴重副作用，可考慮暫停用藥或減量至 300 mg（未限週次）。WHO${W}：前 9 週應維持 600 mg 每日；骨髓抑制時可暫停 1–2 週後恢復全劑量，無法耐受才減為 300 mg。`, ['與 TMTC 專家討論'], c); }
    else if (regId === 'ORAL9_LZD') R('stop_regimen', 'DR-EVT-WHO', '9 個月處方之 linezolid 不得低於建議劑量', `WHO${W}：linezolid 不得低於建議劑量；前 2 個月無法耐受全劑量者改用含 prothionamide 之處方或長程處方。台灣指引對此處方之 linezolid 減量未載。`, ['更換處方'], HB25('§5.1.3（p. 106）', 'The linezolid dose should not be reduced to less than the recommended dose'));
    else if (fam === 'mod9') { if (week >= 9) R('modify', 'DR-EVT-WHO', `第 ${week} 週減量為 300 mg：可接受`, `WHO${W}：600 mg 每日 16 週後減為 300 mg 每日或 600 mg 每週 3 次；提早減量最好不早於第 9 週且臨床反應良好。`, ['減量為 300 mg 每日'], HB25('§5.2.2（p. 118）', D.WHO_MOD9_LZD.text)); else R('needs_expert', 'DR-EVT-WHO', `第 ${week} 週（未滿 9 週）減量：需專家決定`, `WHO${W}：提早減量或停用最好不早於第 9 週。`, ['與 TMTC 專家討論'], HB25('§5.2.2（p. 118）', 'ideally not earlier than 9 weeks, provided there is a good clinical response')); }
    else if (fam === 'bdl') R('needs_expert', 'DR-EVT-WHO', 'BDLLfxC 之 linezolid 減量：需專家決定', `WHO${W}：可考慮減量，但體重超過 50 kg 者不建議；linezolid 應至少使用前 9 週。`, ['與 TMTC 專家討論'], HB25('p. 98', 'reducing the dose of linezolid (although this is not recommended in patients weighing over 50 kg)'));
    else if (fam === 'long') R('modify', 'DR-REG-LONG', '長程處方之 linezolid 減量為 300 mg', '若產生嚴重副作用，可考慮暫停用藥或減量至 300 mg；建議搭配血中濃度監測。', ['減量為 300 mg 每日', '搭配血中濃度監測'], c);
    else NC('');
  } else if (type === 'fq_resistance_found') {
    const sv = cx.sev.who.severe;
    if (regId === 'BPALM') R('modify', 'DR-EVT-FQ', '得知 FQ 抗藥：停掉 MFX，轉換成 BPaL', `病患在開始治療後若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX，轉換成 BPaL 處方。WHO 2026${W}：重症肺結核之 pre-XDR-TB 改以 clofazimine 取代 moxifloxacin（BPaLC）${sv === true ? '；本個案依 WHO 定義為重症' : sv == null ? '；本個案之嚴重度無法判定' : ''}。療程自 BPaLM 開始日起算（WHO）。`, ['停用 moxifloxacin，以 BPaL 續治', sv === false ? '非重症：WHO 亦為 BPaL' : '與 TMTC 專家討論是否改 BPaLC'], TW12('12.3.2 3.3', '若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX'));
    else if (regId === 'BPAL' || regId === 'BPALC') R('continue', regId === 'BPAL' ? 'DR-EVT-FQ' : 'DR-EVT-WHO', '此處方不含 fluoroquinolone', `${regId === 'BPAL' ? 'BPaL 可用於 pre-XDR-TB' : `WHO${W}：BPaLC 用於重症之 pre-XDR-TB`}；處方不含 fluoroquinolone，FQ 抗藥不影響組成。`, ['續用原處方'], reg.cite);
    else if (fam === 'oral9' || fam === 'stream') R('stop_regimen', 'DR-EVT-FAIL', '得知 FQ 抗藥：此處方不適用', `${fam === 'oral9' ? '已知或懷疑對 FQ 抗藥為 9 個月全口服處方之排除對象' : '表 12-3：STREAM 處方不適用於 pre-XDR-TB'}；對處方中的藥物產生新增抗藥時，需考慮短程處方治療失敗，轉換成個人化長程處方。WHO${W}：曾用 bedaquiline 與 linezolid 未滿 1 個月者，或可改用 BPaL 或 BDLC。`, ['中止此處方', '改為 BPaL（符合條件者）或個人化長程處方'], C_FAIL);
    else if (fam === 'mod9') R('stop_regimen', 'DR-EVT-WHO', '得知 FQ 抗藥：視為治療失敗', `WHO${W}：治療中出現 FQ 抗藥，應判定為治療失敗並更換處方。`, ['中止此處方並更換'], HB25('§5.2.2（p. 119）', 'treatment should be declared a failure'));
    else if (fam === 'bdl') { if (sv === true) R('stop_regimen', 'DR-EVT-WHO', '得知 FQ 抗藥且為重症：BDLC 不可使用', `WHO${W}：FQ 抗藥且為重症肺結核者，不可使用 BDLC，需考慮其他處方（BPaLC 或個人化長程處方）。`, ['更換處方'], GL26('p. 92–93', 'the BDLC regimen may not be used and other regimen options may need to be considered')); else R(sv === false ? 'modify' : 'needs_expert', 'DR-EVT-WHO', '得知 FQ 抗藥：停用 levofloxacin，以 BDLC 續治', `WHO${W}：FQ 抗藥且非重症者，停用 levofloxacin，以 BDLC 續治；重症者不可使用 BDLC。${sv == null ? '本個案之嚴重度無法判定。' : ''}`, [sv === false ? '停用 levofloxacin，以 BDLC 續治' : '先確認嚴重度，並與 TMTC 專家討論'], GL26('p. 92–93', 'levofloxacin should be ceased')); }
    else if (fam === 'long') R('needs_expert', 'DR-LONG-BUILD', '得知 FQ 抗藥：重新組成長程處方', 'Group A 藥物無法全部使用時，需從 Group B 和 Group C 補足，以達到至少 4 種有效用藥；只加入一種新藥物企圖補強目前的處方是常見的錯誤。', ['停用 fluoroquinolone（或由專家評估高劑量 moxifloxacin）', '重新計算有效藥數並由專家選藥'], TW12('12.3.2 1.1', '若 Group A 藥物無法全部使'));
    else NC('');
  } else if (type === 'mfx_intolerant') {
    if (regId === 'BPALM') R('modify', 'DR-EVT-FQ', '無法使用 MFX：停掉 MFX，轉換成 BPaL', `病患在開始治療後若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX，轉換成 BPaL 處方。WHO${W}：不可以 levofloxacin 取代 moxifloxacin。`, ['停用 moxifloxacin，以 BPaL 續治'], TW12('12.3.2 3.3', '若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX'));
    else if (fam === 'oral9' || regId === 'STREAM_CONTROL') R('modify', reg.ruleId, '無法使用 MFX：改用 levofloxacin', '此處方之 fluoroquinolone 為 LFX 或 MFX 擇一。', ['改用 levofloxacin（依體重分級劑量；腎功能不全須調整）'], reg.cite);
    else if (!comp.includes('MFX')) NC('此處方不含 moxifloxacin。');
    else NC('');
  } else if (type === 'smear_positive') {
    if (fam === 'oral9') { if (month === 4) R('modify', 'DR-EVT-ORAL9-EXT', '第 4 個月仍痰塗片陽性：加強期延長至 6 個月', '加強期 4 個月，若第 4 個月仍痰塗陽性，可延長至 6 個月；持續期固定 5 個月。BDQ 原則上使用 6 個月，但必要時可以延長至 9 個月。', ['加強期延長至 6 個月', '持續期仍為 5 個月'], TW12('12.3.2 2.1', '若第 4 個月仍痰塗陽性，可延長至 6 個月')); else NC(`第 ${month} 個月痰塗片陽性：指引僅規定第 4 個月仍痰塗陽性時延長加強期。`); }
    else if (fam === 'stream') { const end = regId === 'STREAM_6M' ? 2 : 4; if (month >= end && month <= end + 2) R('modify', 'DR-EVT-STREAM-EXT', '加強期痰液抹片陰轉延遲：可延長加強期最多 8 週', '若加強期痰液抹片陰轉延遲，可視情況延長加強期治療最多 8 週，持續期治療時間不變。對照處方使用針劑時間最長，延長時需特別小心腎功能及聽力。', ['延長加強期（合計最多 8 週）', '持續期時間不變'], TW12('12.3.2 5.', '可視情況延長加強期治療最多 8 週')); else NC(`第 ${month} 個月痰塗片陽性：`); }
    else NC(`${reg.name}以痰塗片結果調整療程之規則：`);
  } else if (type === 'culture_positive') {
    const c = TW12('12.4.2', '第 4 個月痰液培養仍未陰轉，或第 4 個月以後的痰培養陽轉');
    if (regId === 'BPAL' && month >= 4 && month <= 6) R('needs_expert', 'DR-EVT-BPAL-EXT', `BPaL 第 ${month} 個月仍培養陽性：指引兩處條文並存`, '條文一（12.3.2 4.1）：一般療程為 6 個月；若臨床反應不佳（在治療第 4–6 個月仍有陽性痰培養），可以延長療程至 9 個月。條文二（12.4.2）：BPaLM/BPaL 處方第 4 個月痰液培養仍未陰轉，或第 4 個月以後的痰培養陽轉，治療失敗的機率大大增加，需積極評估是否已有新增抗藥或治療失敗，考慮轉換成個人化長程處方。兩者並存而無判別準則，本工具不擇一。WHO：第 5、6 個月培養持續陽性時應懷疑治療失敗；linezolid 漏服多者延長宜謹慎。', ['儘早取得檢體進行分子抗藥性檢測', '由 TMTC 專家決定延長至 9 個月或視為治療失敗而轉長程處方'], TW12('12.3.2 4.1', '若臨床反應不佳(在治療第 4-6 個月仍有陽性痰培養)'));
    else if ((regId === 'BPALM' || regId === 'BPAL' || regId === 'BPALC') && month >= 4) R('stop_regimen', 'DR-EVT-FAIL', `第 ${month} 個月痰培養陽性：需考慮短程處方治療失敗`, `BPaLM/BPaL 處方：第 4 個月痰液培養仍未陰轉，或第 4 個月以後的痰培養陽轉，治療失敗的機率大大增加，需積極評估是否已有新增抗藥或治療失敗的可能性；需考慮短程處方治療失敗，轉換成個人化長程處方。${regId === 'BPALC' ? `BPaLC 為 WHO 處方${W}，比照 BPaLM 之條文。` : ''}`, ['儘早取得檢體進行分子抗藥性檢測', '考慮轉換成個人化長程處方'], c);
    else if (fam === 'oral9' && month >= 6) R('stop_regimen', 'DR-EVT-FAIL', `第 ${month} 個月痰培養陽性：需考慮短程處方治療失敗`, `9 個月全口服處方：第 6 個月以後的痰液培養陽性，治療失敗的機率大大增加，需積極評估是否已有新增抗藥或治療失敗；需考慮轉換成個人化長程處方。${month === 6 ? '（「第 6 個月以後」是否含第 6 個月，原文未明載；本工具採含第 6 個月之讀法。）' : ''}`, ['儘早取得檢體進行分子抗藥性檢測', '考慮轉換成個人化長程處方'], TW12('12.4.2', '9 個月全口服處方：第 6 個月以後的痰液培養陽性'));
    else if (fam === 'bdl' && month === 4) R('modify', 'DR-EVT-WHO', '第 4 個月（第 16 週）仍未培養陰轉：可延長至 9 個月', `WHO${W}：預期療程 6 個月（24 週），第 4 個月仍未培養陰轉、廣泛肺部病灶或臨床反應緩慢時，可延長至 9 個月（36 週）。`, ['延長療程至 36 週', '重新評估抗藥性'], HB25('§4.2（p. 93）', 'this may be extended to 9 months (36 weeks) if necessary'));
    else if (fam === 'mod9' && month >= 6) R('needs_expert', 'DR-EVT-WHO', `第 ${month} 個月仍無改善：考慮改為長程處方`, `WHO${W}：至第 6 個月仍無改善時，考慮改為新的（通常為 18 個月之）長程處方；不常規延長療程。`, ['與 TMTC 專家討論更換處方'], HB25('§5.2.2（p. 119）'));
    else if (regId === 'INDIA_PREXDR' && month === 4) R('modify', 'DR-REG-INDIA', '第 4 個月痰培養陽性：延長治療至 9 個月（附註處方）', '印度之 pre-XDR-TB 短程全口服處方：療程共 6 個月，若第 4 個月痰培養陽性，則延長治療至 9 個月。此處方僅為指引附註，非建議處方。', ['延長至 9 個月'], TW12('12.3.3', '若第 4 個月痰培養陽性，則延長治療至 9 個月'));
    else NC(`${reg.name}第 ${month} 個月痰培養陽性：`);
  } else if (type === 'missed_doses') {
    if (fam === 'bpal') { const c = HB25('§4.1.2–4.1.3；Table 2.4.2（p. 83）', 'any interruption of longer than 7 days should be made up for by extending the treatment duration'); if (days <= 7) R('continue', 'DR-EVT-WHO', `漏服 ${days} 天：不需延長療程`, `台灣指引未載。WHO${W}：中斷超過 7 天才須延長療程補足。`, ['續用原處方'], c); else if (days <= 14) R('modify', 'DR-EVT-WHO', `漏服 ${days} 天：延長療程補足`, `台灣指引未載。WHO${W}：中斷超過 7 天須延長療程補足漏服劑次；26 週（或 39 週）之劑次須於 7 個月（或 10 個月）內完成。`, ['延長療程補足漏服之劑次', '確認可於期限內完成'], c); else R('needs_expert', 'DR-EVT-WHO', `中斷 ${days} 天：超過 WHO 所列之暫停上限`, `台灣指引未載。WHO${W}：bedaquiline 或 pretomanid 需暫停時，整個處方最長暫停連續 14 天或累計 4 週；超過者之處置未明載。`, ['與 TMTC 專家討論是否更換處方'], c); }
    else if (fam === 'bdl') { const c = HB25('p. 94, 99', 'any interruption longer than 7 consecutive or non-consecutive days (but <1 month) over the entire treatment course should be made up for'); if (days < 7) R('continue', 'DR-EVT-WHO', `漏服 ${days} 天：不需延長療程`, `WHO${W}：整個療程漏服未滿 1 週者不需延長。`, ['續用原處方'], c); else if (days === 7) R('not_covered', 'DR-EVT-NONE', '漏服恰為 7 天：來源未定義邊界', `WHO${W}：漏服「未滿 1 週」不需延長、「超過 7 天」須補足；恰為 7 天之歸屬未定義，本工具不自行歸類。`, ['與 TMTC 專家討論'], c); else if (days < 28) R('modify', 'DR-EVT-WHO', `漏服 ${days} 天：延長療程補足`, `WHO${W}：漏服超過 7 天（未滿 1 個月）須補足；24 週（或 36 週）劑次須於 7 個月（或 10 個月）內完成。`, ['延長療程補足漏服之劑次'], c); else R('stop_regimen', 'DR-EVT-WHO', `中斷 ${days} 天（4 週以上）：此處方不足`, `WHO${W}：中斷治療 4 週以上再回診者風險較高，6 個月之 BDLLfxC 處方不足。`, ['重新評估抗藥性並更換處方'], HB25('p. 94, 99', 'in which case the 6-month BDLLfxC regimen is inadequate')); }
    else if (fam === 'mod9' && days > 7 && days < 30) R('modify', 'DR-EVT-WHO', `漏服 ${days} 天：補足`, `WHO${W}：漏服超過 7 天而未滿 1 個月者須補足；所有劑次須於 11 個月內完成。`, ['補足漏服之劑次'], HB25('§5.2.2（p. 118）', 'complete all doses within an 11-month timeframe'));
    else NC(`${reg.name}漏服 ${days} 天之補服、累計中斷上限與重啟條件：`);
  } else if (type === 'drug_permanent_stop') {
    if (!comp.includes(drug) && fam !== 'long') NC(`${nm(drug)} 不在此處方之組成內。`);
    else if (drug === 'LZD') R('needs_expert', 'DR-EVT-LZD9', 'linezolid 永久停用：依停用之週次判定', 'linezolid 之規則依停用週次而不同（BPaLM/BPaL：前 9 週永久停用則無法繼續此處方）。請以「linezolid 永久停用」事件並提供治療週次查詢。', ['提供停用之治療週次後重新查詢'], TW12('12.4.1 2. Linezolid', 'WHO 建議若 LZD 在前 9 週若因故必需永久停用'));
    else if (regId === 'BPALM' && drug === 'MFX') R('modify', 'DR-EVT-FQ', '停用 MFX：轉換成 BPaL', '病患在開始治療後若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX，轉換成 BPaL 處方。', ['以 BPaL 續治'], TW12('12.3.2 3.3', '若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX'));
    else if (fam === 'oral9' && ['PZA', 'EMB'].includes(drug)) R('needs_expert', 'DR-EVT-WHO', `${nm(drug)} 永久停用：依階段而定`, `台灣指引：因副作用導致處方中的藥物需要永久停用（尤其是核心藥物）時，需考慮短程處方治療失敗。WHO${W}：持續期中 pyrazinamide 與 ethambutol 僅可擇一停用；兩者皆不耐受或於加強期停用時應更換處方。`, ['確認目前階段與另一藥物是否仍在使用', '與 TMTC 專家討論'], HB25('§5.1.3（p. 106）', 'one (but only one) of these drugs'));
    else if (fam === 'mod9' && drug === 'PZA') R('modify', 'DR-EVT-WHO', 'pyrazinamide 停用：可續用其餘藥物', `WHO${W}：因不良反應停用 pyrazinamide 或 linezolid 其中一種，可考慮以其餘藥物續用；需停用超過一種藥物時應中止處方。`, ['其餘藥物續用'], HB25('§5.2.2（p. 119）', 'Discontinuation of either pyrazinamide or linezolid owing to AEs may be considered and the regimen continued with the remaining drugs.'));
    else if (fam === 'bdl' && drug === 'LFX') R('modify', 'DR-EVT-WHO', 'levofloxacin 停用：以 BDLC 續治', `WHO${W}：levofloxacin 不耐受時可以 clofazimine 取代，比照 FQ 抗藥以 BDLC 續治；不以 moxifloxacin 取代。`, ['以 BDLC 續治'], HB25('p. 94', 'clofazimine may be used to substitute levofloxacin'));
    else if (fam === 'long') R('needs_expert', 'DR-LONG-BUILD', `${nm(drug)} 永久停用：重新檢視有效藥數`, '個人化長程處方需維持足夠之有效藥；只加入一種新藥物企圖補強目前的處方是常見的錯誤。', ['重新計算有效藥數', '與 TMTC 專家討論'], TW4('4.4', '只加入一種新藥物企圖補強目前的處方是常'));
    else if (reg.source === 'WHO') R('stop_regimen', 'DR-EVT-WHO', `${nm(drug)} 永久停用：更換處方`, `WHO${W}：${fam === 'bpal' ? 'bedaquiline 或 pretomanid 任一者需永久停用時，整個處方中止並改用其他處方。' : fam === 'bdl' ? 'bedaquiline、delamanid 或 clofazimine 永久停用則須更換處方。' : '需停用超過一種藥物，或停用 pyrazinamide、linezolid 以外之藥物時，應中止處方。'}`, ['中止此處方並更換'], HB25(fam === 'bdl' ? '§4.2.3（p. 93–95）' : fam === 'mod9' ? '§5.2.2（p. 119）' : '§4.1.3'));
    else if (short) R('stop_regimen', 'DR-EVT-FAIL', `${nm(drug)} 因副作用永久停用：需考慮短程處方治療失敗`, '短程處方為標準化處方；因副作用導致處方中的藥物需要永久停用（尤其是核心藥物）而原處方無法繼續使用時，需考慮短程處方治療失敗，轉換成個人化長程處方。', ['轉換成個人化長程處方'], TW12('12.4.2', '因副作用導致處方中的藥物需要永久停用，尤其是核心藥物'));
    else NC('');
  } else if (type === 'new_resistance') {
    const fq = ['LFX', 'MFX'].includes(drug);
    if (!comp.includes(drug) && fam !== 'long') NC(`${nm(drug)} 不在此處方之組成內。`);
    else if (regId === 'BPALM' && fq) R('modify', 'DR-EVT-FQ', '得知 FQ 抗藥：停掉 MFX，轉換成 BPaL', '病患在開始治療後若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX，轉換成 BPaL 處方。', ['以 BPaL 續治'], TW12('12.3.2 3.3', '若無法使用 MFX 或得知 FQ 抗藥，可以停掉 MFX'));
    else if (fam === 'mod9' && drug === 'PZA') R('modify', 'DR-EVT-WHO', 'pyrazinamide 抗藥：可停用該藥', `WHO${W}：證實 pyrazinamide 抗藥時可停用該藥；處方中其他藥物出現抗藥則視為治療失敗。`, ['停用 pyrazinamide，其餘藥物續用'], HB25('p. 122–123', 'If resistance to pyrazinamide is confirmed, the drug can be discontinued.'));
    else if (fam === 'oral9' && ['PZA', 'EMB'].includes(drug)) R('needs_expert', 'DR-EVT-WHO', `${nm(drug)} 抗藥：兩來源寫法不同`, `台灣指引：對處方中的藥物產生新增抗藥，需考慮短程處方治療失敗。WHO${W}：ethambutol 與 pyrazinamide 之藥敏結果不影響 9 個月全口服處方之資格。`, ['與 TMTC 專家討論'], HB25('§5.1.1（p. 103–104）', 'Results of DST for ethambutol and pyrazinamide do not affect eligibility'));
    else if (fam === 'long') R('needs_expert', 'DR-LONG-BUILD', `${nm(drug)} 新增抗藥：重新組成處方`, '抗藥之藥物不計為有效藥；需從 Group B 和 Group C 補足至少 4 種有效用藥，並由專家選藥。', ['重新計算有效藥數', '與 TMTC 專家討論'], TW12('12.3.2 1.1', '若 Group A 藥物無法全部使'));
    else if (reg.source === 'WHO') R('stop_regimen', 'DR-EVT-WHO', `${nm(drug)} 新增抗藥：視為治療失敗`, `WHO${W}：治療開始後發現處方成分（BPaLM 之 moxifloxacin、修改版 9 個月處方之 pyrazinamide 除外）抗藥，處方須中止。`, ['中止此處方並更換'], HB25('§4.1.5（p. 86–87）', 'the regimen needs to be discontinued'));
    else if (short) R('stop_regimen', 'DR-EVT-FAIL', `${nm(drug)} 新增抗藥：需考慮短程處方治療失敗`, '對處方中的藥物產生新增抗藥而原處方無法繼續使用時，需考慮短程處方治療失敗，轉換成個人化長程處方。', ['轉換成個人化長程處方'], C_FAIL);
    else NC('');
  } else if (type === 'pregnancy') {
    if (fam === 'bpal') R('stop_regimen', 'DR-EXCL-PREG-PA', '懷孕：不建議含 pretomanid 之處方', `Pa 在懷孕及哺乳婦女的相關安全性報告不足，故不建議使用 BPaLM/BPaL 處方。WHO${W}：無法續用 pretomanid 時可改為 BDLLfxC（無直接證據）。`, ['停用含 Pa 之處方', '與 TMTC 專家討論改用之處方（9 個月處方之 LZD 替換或個人化長程處方；避免 PTO 與針劑）'], C_PREG);
    else if (regId === 'ORAL9') R('modify', 'DR-PREG-AVOID', '懷孕：加強期之 ETO/PTO 改為 2 個月之 LZD', '若病人為懷孕的婦女，為了避免二線藥物對胎兒的傷害，除了避免針劑使用外，可將加強期的 ETO（國內為 PTO）替換成 2 個月的 LZD。（治療中途才懷孕時如何替換，原文未明載。）', ['停用 prothionamide', '與 TMTC 專家討論以 linezolid 取代之方式'], TW12('12.3.2 2.3', '可將加強期的 ETO 替換成 2 個月的 LZD'));
    else if (regId === 'ORAL9_LZD') R('continue', 'DR-REG-ORAL9-LZD', '懷孕：此處方為懷孕婦女可用之替換處方', '由於 ETO 有致畸胎的風險，針對懷孕婦女可用 2 個月的 LZD 來取代 ETO；另須避免針劑。', ['續用原處方', '避免針劑'], TW12('表 12-3', '由於 ETO 有致畸胎的風險，針對懷孕婦女可用 2 個月的 LZD 來取代 ETO'));
    else if (fam === 'stream') R('stop_regimen', 'DR-EXCL-STREAM', '懷孕：STREAM 處方排除懷孕婦女', 'STREAM stage 2 之三種處方排除懷孕和哺乳婦女。', ['更換處方'], C_STREAM);
    else if (fam === 'bdl' || fam === 'mod9') R('continue', 'DR-EVT-WHO', '懷孕：WHO 認為此處方可用於懷孕婦女', `WHO${W}：此處方可用於懷孕與哺乳婦女${fam === 'mod9' ? '（修改版 9 個月處方中以 BLMZ 為優先）' : ''}；台灣指引未收載此處方。`, ['續用原處方', '加強追蹤'], reg.cite);
    else if (fam === 'long') R('modify', 'DR-PREG-AVOID', '懷孕：避免 ETO/PTO 與針劑', '若選擇使用個人化長程處方，宜避免使用 ETO（國內為 PTO）和針劑，因為動物研究上有可能致畸胎的風險；其他二線藥只要臨床判斷治療的好處超過對胎兒的危險就可以用。', ['停用 prothionamide 與針劑', '重新計算有效藥數'], TW12('12.3.5', '宜避免使用 ETO 和針劑'));
    else NC('');
  }
  let alsoCite = null;
  // 規則來源與引用來源須一致：WHO 規則之結果若引台灣條文，改以 WHO 文件為主要引用，台灣條文列為另一引用
  const ruleSrc = RULES[res.ruleId].source;
  if (ruleSrc !== res.cite.source) {
    alsoCite = res.cite;
    res.cite = ruleSrc === 'WHO' ? HB25(RULES[res.ruleId].cite.ref.replace(/^HB25 /, '')) : ruleSrc === 'TOOL' ? TOOLC('療程事件：指引未規定') : TW12(RULES[res.ruleId].cite.ref, RULES[res.ruleId].cite.quote);
  }
  if (type === 'missed_doses' && fam === 'bpal' && res.ruleId === 'DR-EVT-WHO') {
    alsoCite = GL26('p. 91', 'consecutive treatment interruption (of all medicines in the regimen) of up to 2 weeks should be made up and added to the treatment duration');
    res.detail += `另：WHO 2026 指引 p. 91 寫法不同——連續中斷 2 週以內，以及非連續漏服累計 4 週以內者，皆「應補足並加入療程」（should be made up and added to the treatment duration），未設 7 天之下限；同一份文件 p. 90 則沿用「超過 7 天才補足」，兩處不一致。本工具依「超過 7 天」之規則判定${days <= 7 ? '，7 天以內是否補足請由 TMTC 專家決定' : ''}。`;
    if (days <= 7) res.actions = [...res.actions, '是否補足漏服之劑次（WHO 2026 指引 p. 91）：由 TMTC 專家決定'];
  }
  fire(T, res.ruleId, { regimen: regId, type, days, week, month, drug }, `${DR_OUTCOME_LABEL[res.outcome]}：${res.title}`);
  fire(T, 'DR-TMTC', {}, '提示：由 TMTC 團隊決定處方');
  const src = RULES[res.ruleId].source;
  const alerts = [A(OUT_LEVEL[res.outcome], `DR_EVENT_${res.outcome.toUpperCase()}`, res.title, res.detail, res.cite, res.ruleId), A('info', 'DR_TMTC_REQUIRED', '處方調整應由 TMTC 團隊決定', TMTC_NOTE, TMTC_CITE, 'DR-TMTC')];
  alerts.sort((a, b) => LV[a.level] - LV[b.level]);
  return { ok: true, regimenId: regId, regimenName: reg.name, type, outcome: res.outcome, outcomeLabel: DR_OUTCOME_LABEL[res.outcome], title: res.title, detail: res.detail, actions: res.actions, source: src, cite: res.cite, ...(alsoCite ? { alsoCite } : {}), ruleId: res.ruleId, alerts, trace: T };
}

/* ------------------------------------------------------------------ */
/* 匯出資料                                                              */
/* ------------------------------------------------------------------ */
export const DR_LIMITATIONS = D.DR_LIMITATIONS;
export const DR_REGIMEN_LIST = D.DR_REGIMEN_LIST;
export const DR_DRUG_CODES = D.DR_DRUG_CODES;
export const DR_DRUG_ALIASES = D.DR_DRUG_ALIASES;
export const DR_FREQ_LABEL = D.DR_FREQ_LABEL;
export const DR_DST_KEYS = D.DR_DST_KEYS;
export const DR_ACCESS_ROUTES = D.DR_ACCESS_ROUTES;
export const DR_AVAILABILITY = D.DR_AVAILABILITY;
