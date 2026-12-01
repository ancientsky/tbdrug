// 單方藥物劑量計算（第六章表 6-1/6-3、第八章表 8-2、4.7 腎功能、第九章 rifabutin）
import { DRUGS, ADULT_BANDS, FREQ_LABEL } from './drugs.js';
import { normalizePatient, failure, fire, alert, cite, round1, isNum } from './util.js';

const C6 = (ref) => cite('第六章', ref);
const C8 = (ref) => cite('第八章', ref);

/**
 * 在可行劑量（step 的倍數）中，挑選落在 mg/kg 容許範圍內且最接近目標者。
 * 若無任何可行劑量落在範圍內，回傳最接近目標者並標示 inRange=false。
 */
export function pickDose(weightKg, target, range, step, max) {
  const ideal = Math.min(target * weightKg, max);
  const lo = range[0] != null ? range[0] * weightKg : -Infinity;
  const hi = Math.min(range[1] != null ? range[1] * weightKg : Infinity, max);
  const base = Math.max(step, Math.floor(ideal / step) * step);
  const cands = [base - step, base, base + step, base + 2 * step].filter((d) => d >= step && d <= max + 1e-9);
  if (!cands.includes(max) && max % step !== 0 && max <= base + 2 * step) cands.push(max);
  const within = cands.filter((d) => d >= lo - 1e-9 && d <= hi + 1e-9);
  const pool = within.length ? within : cands;
  let best = pool[0];
  for (const d of pool) {
    const a = Math.abs(d - ideal), b = Math.abs(best - ideal);
    if (a < b - 1e-9 || (Math.abs(a - b) <= 1e-9 && d < best)) best = d;
  }
  return { doseMg: best, inRange: within.length > 0, cappedAtMax: target * weightKg > max && best >= max - 1e-9 };
}

/** 以現有規格湊出劑量（允許半顆）；無法湊出時回傳 null。 */
export function tabletsFor(doseMg, strengths, name, preferStrength) {
  if (!strengths || !strengths.length || !isNum(doseMg)) return null;
  const order = [...strengths].sort((a, b) => b - a);
  if (preferStrength && order.includes(preferStrength)) {
    order.splice(order.indexOf(preferStrength), 1);
    order.unshift(preferStrength);
  }
  for (const s of order) {
    const n = doseMg / s;
    if (Math.abs(n * 2 - Math.round(n * 2)) < 1e-9 && n > 0 && n <= 8) {
      return [{ strengthMg: s, count: Math.round(n * 2) / 2, label: `${name} ${s} mg × ${Math.round(n * 2) / 2} 顆` }];
    }
  }
  return null;
}

function pedsStep(drug, w) {
  const t = {
    INH: [10, 25, 50], RMP: [10, 75, 150], PZA: [25, 125, 250], EMB: [25, 100, 200],
    RFB: [5, 25, 75], LFX: [25, 125, 250], MFX: [10, 50, 100], TBN: [25, 125, 250], CS: [25, 125, 250],
    SM: [10, 50, 50], KM: [10, 50, 50], AMK: [10, 50, 50], PAS: [100, 500, 1000], LZD: [10, 50, 100],
  }[drug] || [10, 25, 50];
  return w < 10 ? t[0] : w < 25 ? t[1] : t[2];
}

function base(drugCode) {
  const d = DRUGS[drugCode];
  return {
    ok: true, drug: drugCode, name: d.name, zh: d.zh, route: d.route,
    doseMg: null, frequency: 'daily', frequencyLabel: FREQ_LABEL.daily,
    mgPerKg: null, targetMgPerKg: null, rangeMgPerKg: null, maxMg: null,
    inRange: null, basis: null, tablets: null, contraindicated: false, individualize: false,
    notes: [], alerts: [], trace: [], cite: d.cite,
  };
}
function setFreq(r, f) { r.frequency = f; r.frequencyLabel = FREQ_LABEL[f]; }
function finish(r, w) {
  if (isNum(r.doseMg)) {
    r.mgPerKg = round1(r.doseMg / w);
    if (r.rangeMgPerKg && r.inRange === null) {
      const [lo, hi] = r.rangeMgPerKg;
      const v = r.doseMg / w;
      r.inRange = (lo == null || v >= lo - 0.05) && (hi == null || v <= hi + 0.05);
    }
    if (!r.tablets && !DRUGS[r.drug].injectable) r.tablets = tabletsFor(r.doseMg, DRUGS[r.drug].strengths, r.name, r._prefer);
    if (!r.tablets && DRUGS[r.drug].strengths.length && !DRUGS[r.drug].injectable) {
      r.notes.push('此劑量無法以現有錠劑整顆或半顆湊出，需由藥師調劑分包。');
    }
  }
  delete r._prefer;
  return r;
}

function applyRangeAlerts(r, w, picked, tableRef) {
  if (picked.cappedAtMax) {
    fire(r.trace, 'DOSE-MAX-CAP', { drug: r.drug, weightKg: w, maxMg: r.maxMg }, `已達每日最大劑量 ${r.maxMg} mg（${round1(r.maxMg / w)} mg/kg）`);
    r.notes.push(`依體重計算已超過最大劑量，採最大劑量 ${r.maxMg} mg。`);
    r.inRange = true; // 達最大劑量視為符合指引
  } else if (!picked.inRange) {
    fire(r.trace, 'DOSE-OUT-OF-RANGE', { drug: r.drug, weightKg: w, doseMg: picked.doseMg }, '現有劑型無法湊出落於容許範圍的劑量，需調劑或個別化');
    r.alerts.push(alert('warning', 'DOSE_NOT_PRACTICAL', `${r.name} 無法以現有劑型精確給藥`,
      `體重 ${round1(w)} kg 時，以現有劑型的整數/半顆劑量無法落在 ${r.rangeMgPerKg[0]}–${r.rangeMgPerKg[1]} mg/kg 內；建議劑量 ${picked.doseMg} mg 為最接近值，請藥師調劑或個別化調整。`, tableRef));
    r.inRange = false;
  }
}

function renalCommon(r, patient) {
  if (patient.renal === 'hemodialysis') {
    fire(r.trace, 'DOSE-HD-TIMING', { renal: patient.renal }, '透析當天的藥於透析後服用/注射');
    r.notes.push('血液透析病人：透析當天的藥建議於透析後給予。');
  }
}

/* ------------------------- 成人 ------------------------- */
function adultInh(r, p) {
  const d = DRUGS.INH.adult, w = p.weightKg;
  r.targetMgPerKg = d.target; r.rangeMgPerKg = d.range; r.maxMg = d.max; r._prefer = 100;
  let pk = pickDose(w, d.target, d.range, 50, d.max);
  if (w < 50 && pk.doseMg < 200) { // 表 6-1：50 kg 以下 100 mg 2–3 顆；若 200 mg 仍在容許範圍內則採 200 mg
    const v200 = 200 / w;
    if (v200 >= d.range[0] && v200 <= d.range[1]) pk = { doseMg: 200, inRange: true, cappedAtMax: false };
  }
  r.doseMg = w >= 50 ? 300 : pk.doseMg;
  r.basis = w >= 50 ? 'adult_band' : 'adult_mgkg';
  fire(r.trace, 'DOSE-ADULT-INH', { weightKg: w }, `INH ${r.doseMg} mg/日`);
  if (w >= 50) { if (300 / w < d.range[0]) applyRangeAlerts(r, w, { cappedAtMax: true, inRange: true }, C6('表 6-1')); }
  else applyRangeAlerts(r, w, pk, C6('表 6-1'));
  if (p.renalImpaired) fire(r.trace, 'DOSE-RENAL-NOCHANGE', { drug: 'INH', renal: p.renal }, 'INH 不須調整劑量與頻率（應加開 pyridoxine）');
}
function adultRmp(r, p) {
  const d = DRUGS.RMP.adult, w = p.weightKg;
  r.targetMgPerKg = d.target; r.rangeMgPerKg = d.range; r.maxMg = d.max;
  const pk = pickDose(w, d.target, d.range, 150, d.max);
  r.doseMg = w >= 50 ? 600 : pk.doseMg;
  r.basis = w >= 50 ? 'adult_band' : 'adult_mgkg';
  r._prefer = r.doseMg % 300 === 0 ? 300 : 150;
  fire(r.trace, 'DOSE-ADULT-RMP', { weightKg: w }, `RMP ${r.doseMg} mg/日`);
  if (w >= 50) { if (600 / w < d.range[0]) applyRangeAlerts(r, w, { cappedAtMax: true, inRange: true }, C6('表 6-1')); }
  else applyRangeAlerts(r, w, pk, C6('表 6-1'));
  if (p.renalImpaired) fire(r.trace, 'DOSE-RENAL-NOCHANGE', { drug: 'RMP', renal: p.renal }, 'RMP 不須調整劑量與頻率');
}
function adultBandDrug(r, p, code) {
  const d = DRUGS[code].adult, w = p.weightKg;
  r.targetMgPerKg = d.target; r.rangeMgPerKg = d.range; r.maxMg = d.max;
  const band = ADULT_BANDS[code].find(([lo, hi]) => w >= lo && w < hi);
  if (band) {
    r.doseMg = band[2]; r.basis = 'adult_band';
    fire(r.trace, code === 'PZA' ? 'DOSE-ADULT-PZA-BAND' : 'DOSE-ADULT-EMB-BAND', { weightKg: w }, `${code} ${r.doseMg} mg`);
    const v = r.doseMg / w;
    if (v < d.range[0] - 0.05 && r.doseMg >= d.max) {
      fire(r.trace, 'DOSE-MAX-CAP', { drug: code, weightKg: w, maxMg: d.max }, `已達每日最大劑量 ${d.max} mg`);
      r.inRange = true;
      r.notes.push(`已達每日最大劑量 ${d.max} mg（換算 ${round1(v)} mg/kg）。`);
    } else if (v > d.range[1] + 0.05 || v < d.range[0] - 0.05) {
      r.inRange = true; r.bandConformant = true;
      r.notes.push(`依指引體重分級給藥；換算 ${round1(v)} mg/kg 略${v > d.range[1] ? '高' : '低'}於文字敘述之容許範圍（${d.range[0]}–${d.range[1]} mg/kg），屬指引分級本身之差異。`);
    }
  } else {
    const step = code === 'PZA' ? 250 : 200;
    const pk = pickDose(w, d.target, d.range, step, d.max);
    r.doseMg = pk.doseMg; r.basis = 'adult_mgkg';
    fire(r.trace, 'DOSE-ADULT-LOWWT', { drug: code, weightKg: w }, `體重 <40 kg，依 ${d.target}（${d.range[0]}–${d.range[1]}）mg/kg 計算：${r.doseMg} mg`);
    applyRangeAlerts(r, w, pk, C6('表 6-1'));
  }
  if (p.renalImpaired) {
    setFreq(r, 'tiw');
    fire(r.trace, 'DOSE-RENAL-TIW', { drug: code, renal: p.renal }, `${code} 每次劑量不變，頻率改為每週 3 次`);
    r.notes.push('CCr <30 mL/min 或透析：每次劑量不變，頻率改為每週 3 次。');
  }
}
function rifabutin(r, p) {
  const w = p.weightKg;
  r.targetMgPerKg = 5; r.rangeMgPerKg = null; r.maxMg = 300;
  if (p.isChild) {
    const d = p.ageYears < 1 ? DRUGS.RFB.peds.lt1y : DRUGS.RFB.peds.ge1y;
    r.targetMgPerKg = d.target; r.rangeMgPerKg = d.range;
    const pk = pickDose(w, d.target, d.range, pedsStep('RFB', w), d.max);
    r.doseMg = pk.doseMg; r.basis = 'peds_mgkg';
    fire(r.trace, 'DOSE-PEDS-OTHER', { drug: 'RFB', ageYears: round1(p.ageYears), weightKg: w }, `rifabutin ${r.doseMg} mg/日`);
    applyRangeAlerts(r, w, pk, C8('表 8-2'));
    r.notes.push('兒童使用 rifabutin 之劑量及安全性資料相對缺乏。');
  } else {
    const band = ADULT_BANDS.RFB.find(([lo, hi]) => w >= lo && w < hi);
    r.doseMg = band[2]; r.basis = 'adult_band'; r.inRange = true;
    fire(r.trace, 'DOSE-RFB-BAND', { weightKg: w }, `rifabutin ${r.doseMg} mg/日`);
  }
  const pi = p.hiv.positive && p.hiv.art === 'pi_or_cobi';
  if (pi) {
    r.doseMg = 150; r.inRange = true;
    fire(r.trace, 'DOSE-RFB-PI', { art: p.hiv.art }, 'rifabutin 減為 150 mg 每日 1 次');
    r.notes.push('併用含 ritonavir/cobicistat 之蛋白酶抑制劑：rifabutin 減半為 150 mg 每日 1 次。');
    r.alerts.push(alert('warning', 'RFB_DRVC', 'rifabutin 與 DRV/c 不建議併用',
      'rifabutin 與 cobicistat-boosted darunavir（Prezcobix）併用時 rifabutin 濃度增加、DRV/c 濃度下降，指引不建議同時使用；請與愛滋病專科醫師討論改用嵌入酶抑制劑組合。', cite('第九章', '表 9-2 註二')));
  }
  if (p.renalImpaired) {
    if (pi) {
      r.individualize = true;
      r.alerts.push(alert('warning', 'RFB_PI_RENAL', 'rifabutin 劑量需個別化',
        '同時有嚴重腎功能不全與蛋白酶抑制劑併用，指引未提供合併調整方式，請會診專家並考慮血中濃度監測。', C6('6.1.6')));
    } else {
      r.doseMg = r.doseMg / 2; r.inRange = true;
      r.notes.push('嚴重腎功能不全（CCr <30 mL/min）：劑量減半。');
    }
    fire(r.trace, 'DOSE-RFB-RENAL', { renal: p.renal }, pi ? '需個別化' : `劑量減半為 ${r.doseMg} mg`);
  }
  r.notes.push('rifabutin 較易引起白血球低下，須監測 CBC。');
}
function aminoglycoside(r, p, code) {
  const d = DRUGS[code], w = p.weightKg, c = p.conditions;
  r.maxMg = code === 'SM' && w < 50 && !p.isChild ? 750 : d.adult.max;
  const reasons = [];
  if (p.pregnant) reasons.push('孕婦');
  if (c.hearingImpairment) reasons.push('聽神經障礙');
  if (c.myastheniaGravis) reasons.push('重症肌無力');
  if (reasons.length) {
    r.contraindicated = true; r.ok = true; r.doseMg = null;
    fire(r.trace, 'DOSE-AG-CONTRA', { drug: code, reasons }, '禁忌：不給藥');
    r.alerts.push(alert('danger', 'AG_CONTRAINDICATED', `${d.name} 為禁忌`, `${reasons.join('、')}為 ${d.name}（aminoglycoside）之禁忌症，不可使用。`, C6(code === 'SM' ? '6.1.5 2-4' : '6.2.2 2-4')));
    return;
  }
  if (p.isChild) {
    const pd = d.peds;
    r.targetMgPerKg = pd.target; r.rangeMgPerKg = pd.range;
    const pk = pickDose(w, pd.target, pd.range, pedsStep(code, w), pd.max);
    r.doseMg = pk.doseMg; r.basis = 'peds_mgkg';
    fire(r.trace, 'DOSE-PEDS-OTHER', { drug: code, weightKg: w }, `${d.name} ${r.doseMg} mg qd IM`);
    applyRangeAlerts(r, w, pk, C8('表 8-2'));
  } else if (p.renalImpaired) {
    const range = code === 'SM' ? [12, 18] : [12, 15];
    r.targetMgPerKg = 15; r.rangeMgPerKg = range;
    const pk = pickDose(w, 15, range, 50, r.maxMg);
    r.doseMg = pk.doseMg; r.basis = 'adult_mgkg';
    setFreq(r, 'biw_tiw');
    fire(r.trace, 'DOSE-AG-RENAL', { drug: code, renal: p.renal, weightKg: w }, `${r.doseMg} mg，每週 2–3 次`);
    if (pk.cappedAtMax) { r.inRange = true; r.notes.push(`已達最大劑量 ${r.maxMg} mg。`); }
    r.notes.push('腎功能不全：頻率改為每週 2–3 次，每次劑量維持 15 mg/kg；血液透析病人於透析後使用。');
    r.alerts.push(alert('warning', 'AG_RENAL', `腎功能不全使用 ${d.name} 需格外謹慎`,
      '腎功能障礙會增加 aminoglycoside 之腎毒性與耳毒性；第十二章表 12-1 註 a 建議腎功能不全時避免使用 AM/SM。請與專家討論。', cite('第十二章', '表 12-1 註 a')));
  } else if (p.ageYears > 60 || w < 50) {
    r.targetMgPerKg = 10; r.rangeMgPerKg = [10, 20];
    const pk = pickDose(w, 10, [10, 20], 50, r.maxMg);
    r.doseMg = Math.min(pk.doseMg, 750); r.basis = 'adult_mgkg';
    fire(r.trace, 'DOSE-AG-ELDERLY', { drug: code, ageYears: Math.floor(p.ageYears), weightKg: w }, `${r.doseMg} mg/日（10 mg/kg；或每日 500–750 mg）`);
    r.inRange = true;
    r.notes.push('大於 60 歲或體重 <50 kg：可考慮每日 10 mg/kg 或每日 500–750 mg。');
  } else {
    r.targetMgPerKg = 15; r.rangeMgPerKg = d.adult.range;
    const pk = pickDose(w, 15, d.adult.range, 50, r.maxMg);
    r.doseMg = pk.doseMg; r.basis = 'adult_mgkg';
    fire(r.trace, 'DOSE-AG-STD', { drug: code, weightKg: w }, `${r.doseMg} mg/日`);
    if (pk.cappedAtMax) { fire(r.trace, 'DOSE-MAX-CAP', { drug: code, weightKg: w, maxMg: r.maxMg }, `最大劑量 ${r.maxMg} mg`); r.inRange = true; r.notes.push(`已達最大劑量 ${r.maxMg} mg。`); }
  }
  r.notes.push('用藥前宜檢查聽力與平衡功能；累積總劑量建議不超過 120 g。');
}
function levofloxacin(r, p, ctx) {
  const w = p.weightKg, d = DRUGS.LFX;
  if (ctx.indication === 'ltbi') {
    const child = p.isChild;
    const range = child ? [15, 20] : [10, 15];
    r.targetMgPerKg = child ? 17.5 : 12.5; r.rangeMgPerKg = range; r.maxMg = 750;
    const pk = pickDose(w, r.targetMgPerKg, range, 250, 750);
    r.doseMg = pk.doseMg; r.basis = child ? 'peds_mgkg' : 'adult_mgkg';
    fire(r.trace, 'LTBI-DOSE-FQ', { drug: 'LFX', weightKg: w, child }, `LFX ${r.doseMg} mg/日`);
    if (pk.cappedAtMax) { r.inRange = true; r.notes.push('已達每日最大劑量 750 mg。'); }
    else if (!pk.inRange) applyRangeAlerts(r, w, pk, cite('第十章', '表 10-5'));
  } else if (p.isChild) {
    const pd = p.ageYears < 5 ? d.peds.lt5y : d.peds.ge5y;
    r.targetMgPerKg = pd.target; r.rangeMgPerKg = pd.range; r.maxMg = pd.max;
    const pk = pickDose(w, pd.target, pd.range, pedsStep('LFX', w), pd.max);
    r.doseMg = pk.doseMg; r.basis = 'peds_mgkg';
    if (pd.bid) { setFreq(r, 'bid'); r.frequencyLabel = '每日 2 次（每次劑量）'; r.notes.push('未滿 5 歲：每次 7.5–10 mg/kg，每日 2 次（表列為每次劑量）。'); }
    fire(r.trace, 'DOSE-PEDS-OTHER', { drug: 'LFX', ageYears: round1(p.ageYears), weightKg: w }, `LFX ${r.doseMg} mg${pd.bid ? ' bid' : ' qd'}`);
    applyRangeAlerts(r, w, pk, C8('表 8-2'));
  } else {
    r.rangeMgPerKg = null; r.maxMg = 1000;
    r.doseMg = w >= 50 ? 750 : 500; r.basis = 'fixed'; r.inRange = true;
    fire(r.trace, 'DOSE-LFX', { weightKg: w }, `LFX ${r.doseMg} mg/日（容許 500–1000 mg）`);
    r.notes.push('指引：LFX 500–1000 mg/day，通常給予 750 mg/day（表 6-3：7.5–10 mg/kg）。本工具於體重 <50 kg 時建議 500 mg，請依臨床調整。');
  }
  if (p.renalImpaired && !p.isChild) {
    setFreq(r, 'tiw');
    if (ctx.indication !== 'ltbi') { r.doseMg = Math.max(r.doseMg, 750); }
    fire(r.trace, 'DOSE-LFX-RENAL', { renal: p.renal }, `LFX 改每週 3 次，每次 ${ctx.indication === 'ltbi' ? r.doseMg : '750–1000'} mg`);
    r.notes.push('CCr <30 mL/min：LFX 改為每週 3 次，每次 750–1000 mg。');
  }
  r.notes.push('不可與制酸劑、sucralfate 併服；注意 QT 延長、肌腱炎、低血糖。');
}
function simpleSecondLine(r, p, code, ctx) {
  const d = DRUGS[code], w = p.weightKg;
  if (code === 'MFX') {
    if (p.isChild) {
      const pd = d.peds; r.targetMgPerKg = pd.target; r.rangeMgPerKg = pd.range; r.maxMg = 400;
      const pk = pickDose(w, pd.target, pd.range, pedsStep('MFX', w), 400);
      r.doseMg = pk.doseMg; r.basis = 'peds_mgkg';
      fire(r.trace, ctx.indication === 'ltbi' ? 'LTBI-DOSE-FQ' : 'DOSE-PEDS-OTHER', { drug: 'MFX', weightKg: w }, `MFX ${r.doseMg} mg/日`);
      applyRangeAlerts(r, w, pk, C8('表 8-2'));
    } else {
      r.doseMg = 400; r.maxMg = 400; r.basis = 'fixed'; r.inRange = true;
      fire(r.trace, ctx.indication === 'ltbi' ? 'LTBI-DOSE-FQ' : 'DOSE-MFX', { weightKg: w }, 'MFX 400 mg/日');
    }
    if (p.renalImpaired) fire(r.trace, 'DOSE-RENAL-NOCHANGE', { drug: 'MFX', renal: p.renal }, 'MFX 不需因腎功能調整');
    return;
  }
  if (code === 'LZD') {
    if (p.isChild) {
      r.targetMgPerKg = 10; r.rangeMgPerKg = [10, 10]; r.maxMg = 600;
      r.doseMg = Math.min(600, Math.round(10 * w / 10) * 10); r.basis = 'peds_mgkg'; r.inRange = true;
      if (p.ageYears < 12) { setFreq(r, 'bid'); r.frequencyLabel = '每日 2 次（每次劑量）'; }
      fire(r.trace, 'DOSE-PEDS-OTHER', { drug: 'LZD', ageYears: round1(p.ageYears), weightKg: w }, `LZD ${r.doseMg} mg ${p.ageYears < 12 ? 'bid' : 'qd'}`);
    } else {
      r.doseMg = 600; r.maxMg = 600; r.basis = 'fixed'; r.inRange = true;
      fire(r.trace, 'DOSE-LZD', {}, 'LZD 600 mg/日');
    }
    return;
  }
  if (code === 'PAS') {
    const pd = p.isChild ? d.peds : d.adult;
    r.targetMgPerKg = pd.target; r.rangeMgPerKg = p.isChild ? pd.range : null; r.maxMg = 12000;
    r.doseMg = Math.min(12000, Math.round(pd.target * w / 500) * 500) || 500; r.basis = p.isChild ? 'peds_mgkg' : 'adult_mgkg'; r.inRange = true;
    setFreq(r, 'bid_tid'); r.frequencyLabel = '每日總量，分 2–3 次飯後服用';
    fire(r.trace, p.isChild ? 'DOSE-PEDS-OTHER' : 'DOSE-PAS', { drug: 'PAS', weightKg: w }, `PAS ${r.doseMg} mg/日`);
    if (p.pregnant) r.alerts.push(alert('warning', 'PAS_PREG', 'PAS 不建議孕婦使用', '曾有致畸胎性之報告。', C6('6.2.4 2-3')));
    if (p.renalImpaired) r.alerts.push(alert('warning', 'PAS_RENAL', 'PAS 不建議用於嚴重腎功能不全', '劑量不變，但不建議使用在嚴重腎功能不全者。', C6('6.2.4 2-4')));
    return;
  }
  // TBN / CS
  const pd = p.isChild ? d.peds : d.adult;
  r.targetMgPerKg = pd.target; r.rangeMgPerKg = pd.range; r.maxMg = pd.max;
  const step = p.isChild ? pedsStep(code, w) : 250;
  const pk = pickDose(w, pd.target, pd.range, step, pd.max);
  r.doseMg = pk.doseMg; r.basis = p.isChild ? 'peds_mgkg' : 'adult_mgkg';
  if (code === 'TBN') {
    fire(r.trace, p.isChild ? 'DOSE-PEDS-OTHER' : 'DOSE-TBN', { drug: 'TBN', weightKg: w }, `TBN ${r.doseMg} mg/日`);
    applyRangeAlerts(r, w, pk, C6('6.2.3'));
    r.notes.push('可一次或分次服用，必要時由小劑量開始；建議同時補充 vitamin B6（成人 100 mg/day）。');
    if (p.pregnant) {
      r.contraindicated = true; r.doseMg = null;
      fire(r.trace, 'DOSE-TBN-PREG', { pregnant: true }, '孕婦不建議使用 prothionamide');
      r.alerts.push(alert('danger', 'TBN_PREG', 'prothionamide 不建議孕婦使用', '此藥會經過胎盤並有致畸胎性。', C6('6.2.3 2-3')));
    }
    if (p.renalImpaired && !p.pregnant) fire(r.trace, 'DOSE-RENAL-NOCHANGE', { drug: 'TBN', renal: p.renal }, 'TBN 腎臟病人無須調整劑量');
  } else {
    setFreq(r, 'bid'); r.frequencyLabel = '每日總量，分 2 次（耐受良好可 1 次）';
    fire(r.trace, p.isChild ? 'DOSE-PEDS-OTHER' : 'DOSE-CS', { drug: 'CS', weightKg: w }, `CS ${r.doseMg} mg/日`);
    applyRangeAlerts(r, w, pk, C6('6.2.5'));
    r.notes.push('治療期間必須補充 vitamin B6（每 250 mg CS 補 50 mg）。');
    const c = p.conditions;
    if (c.psychiatric || c.epilepsy || c.alcoholism) {
      r.contraindicated = true; r.doseMg = null;
      fire(r.trace, 'DOSE-CS-CONTRA', { psychiatric: c.psychiatric, epilepsy: c.epilepsy, alcoholism: c.alcoholism }, '禁忌：不給藥');
      r.alerts.push(alert('danger', 'CS_CONTRA', 'cycloserine 為禁忌', '精神疾病、癲癇症及酗酒為 cycloserine 之禁忌症。', C6('6.2.5 2-4')));
    } else if (p.renalImpaired && !p.isChild) {
      r.doseMg = 250; setFreq(r, 'daily'); r.inRange = true;
      fire(r.trace, 'DOSE-CS-RENAL', { renal: p.renal }, 'CS 250 mg/日，或 500 mg 每週 3 次');
      r.notes.push('CCr <30 mL/min：調整為每日 250 mg，或每次 500 mg、每週 3 次。');
    }
  }
}

/* ------------------------- 兒童一線藥 ------------------------- */
function pedsFirstLine(r, p, code, ctx) {
  const w = p.weightKg;
  let pd;
  if (code === 'INH') pd = w < 30 ? DRUGS.INH.peds.lt30 : DRUGS.INH.peds.ge30;
  else pd = DRUGS[code].peds;
  let target = pd.target;
  if (code === 'EMB' && ctx.embMoreThan2Months) target = pd.targetAfter2Months;
  r.targetMgPerKg = target; r.rangeMgPerKg = pd.range; r.maxMg = pd.max;
  const pk = pickDose(w, target, pd.range, pedsStep(code, w), pd.max);
  r.doseMg = pk.doseMg; r.basis = 'peds_mgkg';
  if (code === 'INH') r._prefer = 100;
  fire(r.trace, `DOSE-PEDS-${code}`, { weightKg: w, ageYears: round1(p.ageYears), ...(code === 'EMB' ? { embMoreThan2Months: !!ctx.embMoreThan2Months } : {}) },
    `${code} ${r.doseMg} mg/日（目標 ${target} mg/kg）`);
  applyRangeAlerts(r, w, pk, C8('表 8-2'));
  if (code === 'EMB') {
    if (ctx.embMoreThan2Months) r.notes.push('EMB 使用超過 2 個月：建議改用 15 mg/kg。');
    if (p.ageYears < 4) {
      fire(r.trace, 'DOSE-PEDS-EMB-LT4', { ageYears: round1(p.ageYears) }, '未滿 4 歲不建議使用 EMB');
      r.notRecommended = true;
      r.alerts.push(alert('warning', 'EMB_LT4', '未滿 4 歲不建議使用 EMB', '幼童無法配合視力及辨色力檢查；指引表 8-1 註明未滿四歲不建議使用 EMB。', C8('表 8-1 註**')));
    }
  }
  if (p.renalImpaired && (code === 'EMB' || code === 'PZA')) {
    setFreq(r, 'tiw');
    fire(r.trace, 'DOSE-RENAL-TIW', { drug: code, renal: p.renal }, `${code} 每次劑量不變，頻率改為每週 3 次`);
    r.alerts.push(alert('warning', 'PEDS_RENAL', '兒童腎功能不全需會診專家', '指引之腎功能調整原則（EMB、PZA 改每週 3 次）以成人為主，兒童請會診兒童感染科/腎臟科。', cite('第四章', '4.7')));
  }
}

/**
 * 計算單一藥物劑量。
 * @param {string} drugCode  DRUGS 之代碼
 * @param {object} patientInput  見 API.md Patient
 * @param {object} [ctx] {indication:'tb'|'ltbi', embMoreThan2Months:boolean}
 */
export function calcDose(drugCode, patientInput, ctx = {}) {
  if (!DRUGS[drugCode] || drugCode === 'RPT') {
    return failure([{ field: 'drug', code: 'UNKNOWN_DRUG', message: `不支援的藥物代碼：${drugCode}（rifapentine 請使用 LTBI 模組）` }], { drug: drugCode });
  }
  const n = normalizePatient(patientInput);
  if (!n.ok) return failure(n.errors, { drug: drugCode });
  const p = n.patient, w = p.weightKg;
  const r = base(drugCode);
  if (!p.isChild && w < 30) {
    fire(r.trace, 'DOSE-EXTREME-WEIGHT', { weightKg: w, ageYears: Math.floor(p.ageYears) }, '成人體重 <30 kg：劑量依 mg/kg 計算，需個別確認');
    r.alerts.push(alert('warning', 'LOW_WEIGHT_ADULT', '成人體重低於 30 kg', '指引之成人體重分級未涵蓋 <30 kg；以下依 mg/kg 計算，請確認體重並個別化評估（營養、吸收、毒性）。', C6('表 6-1、6.1.7')));
    r.individualize = true;
  }
  if (p.isChild && ['INH', 'RMP', 'PZA', 'EMB'].includes(drugCode)) pedsFirstLine(r, p, drugCode, ctx);
  else if (drugCode === 'INH') adultInh(r, p);
  else if (drugCode === 'RMP') adultRmp(r, p);
  else if (drugCode === 'PZA' || drugCode === 'EMB') adultBandDrug(r, p, drugCode);
  else if (drugCode === 'RFB') rifabutin(r, p);
  else if (['SM', 'KM', 'AMK'].includes(drugCode)) aminoglycoside(r, p, drugCode);
  else if (drugCode === 'LFX') levofloxacin(r, p, ctx);
  else simpleSecondLine(r, p, drugCode, ctx);
  renalCommon(r, p);
  return finish(r, w);
}

/** 檢查一個實際開立劑量是否落在指引容許範圍。回傳 {status:'ok'|'low'|'high'|'over_max', mgPerKg, range, maxMg} */
export function checkDoseAgainstRange(drugCode, doseMg, patient, ctx = {}) {
  const ref = calcDose(drugCode, patient, ctx);
  if (!ref.ok) return { status: 'error', ref };
  const w = ref.mgPerKg && ref.doseMg ? ref.doseMg / ref.mgPerKg : patient.weightKg;
  const v = doseMg / patient.weightKg;
  const out = { status: 'ok', mgPerKg: round1(v), range: ref.rangeMgPerKg, maxMg: ref.maxMg, recommendedMg: ref.doseMg, ref };
  if (ref.contraindicated) { out.status = 'contraindicated'; return out; }
  if (isNum(ref.maxMg) && doseMg > ref.maxMg + 1e-9) { out.status = 'over_max'; return out; }
  if (doseMg === ref.doseMg) return out;
  const usual = !ref.basis || ref.basis.startsWith('peds') ? null : DRUGS[drugCode].adult && DRUGS[drugCode].adult.fixedRangeMg;
  if (usual && ref.rangeMgPerKg && doseMg >= usual[0] && doseMg <= usual[1] && ref.frequency !== 'tiw' && !patient.renalImpaired) return out; // 指引所列「通常」每日劑量
  if (ref.rangeMgPerKg) {
    const [lo, hi] = ref.rangeMgPerKg;
    if (hi != null && v > hi + 0.05) out.status = 'high';
    else if (lo != null && v < lo - 0.05 && !(isNum(ref.maxMg) && doseMg >= ref.maxMg)) out.status = 'low';
  } else if (isNum(ref.doseMg)) {
    const fr = DRUGS[drugCode].adult && DRUGS[drugCode].adult.fixedRangeMg;
    if (fr && !patient.isChild) { if (doseMg < fr[0]) out.status = 'low'; else if (doseMg > fr[1]) out.status = 'high'; }
    else if (doseMg > ref.doseMg) out.status = 'high';
    else if (doseMg < ref.doseMg) out.status = 'low';
  }
  void w;
  return out;
}
