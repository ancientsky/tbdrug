// 單方藥物劑量計算（第六章表 6-1/6-3、第八章表 8-2、4.7 腎功能、第九章 rifabutin）
import { DRUGS, ADULT_BANDS, FREQ_LABEL, lookup } from './drugs.js';
import { normalizePatient, failure, fire, alert, cite, round1, isNum, isBoostedArt, echo } from './util.js';

const C6 = (ref) => cite('第六章', ref);
const C8 = (ref) => cite('第八章', ref);

/**
 * 在可行劑量（step 的倍數）中，挑選落在 mg/kg 容許範圍內且最接近目標者。
 * 若無任何可行劑量落在範圍內，回傳最接近目標者並標示 inRange=false。
 */
export function pickDose(weightKg, target, range, step, max) {
  if (![weightKg, target, step, max].every((x) => Number.isFinite(x) && x > 0)) return { doseMg: null, inRange: false, cappedAtMax: false };
  range = Array.isArray(range) ? range : [null, null];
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

/**
 * 以現有規格湊出劑量；無法湊出時回傳 null。
 * opts.allowHalf=false（膠囊等不可剝半之劑型）時僅以整顆組合（可混用兩種規格）。
 */
export function tabletsFor(doseMg, strengths, name, preferStrength, opts) {
  if (!Array.isArray(strengths) || !strengths.length || !isNum(doseMg) || doseMg <= 0) return null;
  const allowHalf = !(opts && opts.allowHalf === false);
  const order = [...strengths].sort((a, b) => b - a);
  if (preferStrength && order.includes(preferStrength)) {
    order.splice(order.indexOf(preferStrength), 1);
    order.unshift(preferStrength);
  }
  for (const s of order) {
    const n = doseMg / s;
    const unit = allowHalf ? 2 : 1;
    if (Math.abs(n * unit - Math.round(n * unit)) < 1e-9 && n > 0 && n <= 8) {
      const c = Math.round(n * unit) / unit;
      return [{ strengthMg: s, count: c, label: `${name} ${s} mg × ${c} 顆` }];
    }
  }
  if (!allowHalf && order.length >= 2) {
    const [big, small] = [Math.max(...order), Math.min(...order)];
    for (let nb = Math.floor(doseMg / big); nb >= 1; nb--) {
      const rest = doseMg - nb * big, ns = rest / small;
      if (Math.abs(ns - Math.round(ns)) < 1e-9 && ns >= 1 && nb + ns <= 8) return [{ strengthMg: big, count: nb, label: `${name} ${big} mg × ${nb} 顆` }, { strengthMg: small, count: Math.round(ns), label: `${name} ${small} mg × ${Math.round(ns)} 顆` }];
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
  r.perDose = (r.drug === 'LFX' || r.drug === 'LZD') && r.frequency === 'bid';
  r.dailyTotalMg = isNum(r.doseMg) ? r.doseMg * (r.perDose ? 2 : 1) : null;
  if (isNum(r.doseMg)) {
    r.mgPerKg = round1(r.doseMg / w);
    if (r.rangeMgPerKg && r.inRange === null) {
      const [lo, hi] = r.rangeMgPerKg;
      const v = r.doseMg / w;
      r.inRange = (lo == null || v >= lo - 0.05) && (hi == null || v <= hi + 0.05);
    }
    // 指引僅於 INH 100 mg 明載半顆（10.4.3 1-2「100mg 半顆」）；其餘藥物不主張可剝半，非整顆劑量一律標示需調劑
    const half = DRUGS[r.drug].halfTabletOk === true;
    if (!r.tablets && !DRUGS[r.drug].injectable) r.tablets = tabletsFor(r.doseMg, DRUGS[r.drug].strengths, r.name, r._prefer, { allowHalf: half });
    if (!r.tablets && DRUGS[r.drug].strengths.length && !DRUGS[r.drug].injectable) {
      r.needsCompounding = true;
      r.notes.push('此劑量無法以現有規格整顆給予（指引未載明此藥可否剝半），請依現有劑型由藥師調劑／磨粉分包。');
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
  fire(r.trace, 'DOSE-ADULT-INH', { weightKg: w }, w < 50 && r.doseMg < 200
    ? `INH ${r.doseMg} mg/日（表 6-1 列 50 kg 以下 2–3 顆，惟 200 mg 於此體重已超過 6 mg/kg；本工具採落在 4–6 mg/kg 內之劑量——此為工具對表/範圍衝突之處理，開立 200–300 mg 仍屬符合表 6-1）`
    : `INH ${r.doseMg} mg/日`);
  if (w < 50 && r.doseMg < 200) r.notes.push('表 6-1 一般用法為 50 kg 以下 100 mg 2–3 顆；此體重 200 mg 已超過 6 mg/kg，本工具採 mg/kg 容許範圍內之劑量，醫師開立 200–300 mg 亦符合表 6-1。');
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
  fire(r.trace, 'DOSE-ADULT-RMP', { weightKg: w }, w < 50 && r.doseMg !== 450
    ? `RMP ${r.doseMg} mg/日（表 6-1 列 50 kg 以下 150 mg 3 顆＝450 mg，惟於此體重已超過 12 mg/kg；本工具採落在 8–12 mg/kg 內之劑量——此為工具對表/範圍衝突之處理，開立 450 mg 仍屬符合表 6-1）`
    : `RMP ${r.doseMg} mg/日`);
  if (w < 50 && r.doseMg !== 450) r.notes.push('表 6-1 一般用法為 50 kg 以下 450 mg；此體重 450 mg 已超過 12 mg/kg，本工具採 mg/kg 容許範圍內之劑量，醫師開立 450 mg 亦符合表 6-1。');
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
  const pi = p.hiv.positive && isBoostedArt(p.hiv.art);
  if (pi) {
    // 9.3.1：「降低為原劑量的 1/2」——依體重分級（或兒童 mg/kg）劑量之一半；成人 ≥46 kg 即 150 mg qd
    const half = r.doseMg / 2;
    r.doseMg = half; r.inRange = true;
    if (p.isChild || half % 150 !== 0) {
      r.individualize = true;
      r.alerts.push(alert('warning', p.isChild ? 'RFB_PI_CHILD' : 'RFB_PI_LOWWT', `rifabutin 併用 ritonavir/cobicistat：目標劑量 ${half} mg/日，需個別化`, `指引僅敘述減為原劑量之 1/2（成人標準劑量 300 mg → 150 mg 每日 1 次）。此病人依${p.isChild ? '表 8-2 體重計算' : '表 6-1 體重分級'}之原劑量減半為 ${half} mg${half % 150 !== 0 ? '，無法以 150 mg 膠囊整顆給予' : ''}；請會診專家決定給藥方式（調劑或調整頻率）並考慮血中濃度監測。`, cite('第九章', '9.3.1；第六章 表 6-1；第八章 表 8-2')));
    }
    r.maxMg = r.doseMg;
    fire(r.trace, 'DOSE-RFB-PI', { art: p.hiv.art, child: p.isChild }, `rifabutin 減半為 ${r.doseMg} mg 每日 1 次`);
    r.notes.push('併用含 ritonavir/cobicistat 之抗愛滋病毒藥物：rifabutin 劑量減為原劑量之 1/2（成人 150 mg 每日 1 次）。');
    // n2：文字依病人實際之 ART——需合併 ritonavir 之蛋白酶抑制劑不引用 DRV/c、EVG/c 之敘述
    if (p.hiv.art === 'pi_ritonavir') r.alerts.push(alert('warning', 'RFB_DRVC', 'rifabutin 併用需合併 ritonavir 之蛋白酶抑制劑：此類 ART 處方已不推薦', '9.3.1：必須使用以蛋白酶抑制劑為主之藥物組合時，rifampin 須更換為 rifabutin，且 rifabutin 減為原劑量 1/2（150 mg 每日 1 次）。表 9-1 註一：需合併 ritonavir 之蛋白酶抑制劑處方已不推薦。請與愛滋病專科醫師討論改用嵌入酶抑制劑（DTG/RAL）組合。', cite('第九章', '9.3.1、表 9-1 註一')));
    else r.alerts.push(alert('warning', 'RFB_DRVC', 'rifabutin 與 DRV/c、EVG/c 指引表列「不建議同時使用」',
      '表 9-1 與表 9-2 註二：rifabutin 與 cobicistat-boosted darunavir（Prezcobix）或 EVG/c 併用時，指引不建議同時使用；需合併 ritonavir 之蛋白酶抑制劑處方亦已不推薦。請與愛滋病專科醫師討論改用嵌入酶抑制劑（DTG/RAL）組合。', cite('第九章', '表 9-1、表 9-2 註二')));
  }
  if (p.renalImpaired) {
    if (pi) {
      r.individualize = true;
      r.alerts.push(alert('warning', 'RFB_PI_RENAL', 'rifabutin 劑量需個別化',
        '同時有嚴重腎功能不全與 ritonavir/cobicistat 併用，指引未提供合併調整方式，請會診專家並考慮血中濃度監測。', C6('6.1.6')));
    } else {
      r.doseMg = r.doseMg / 2; r.inRange = true; r.maxMg = r.doseMg;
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
    if (p.renalImpaired) { // I4：腎功能規則適用於所有年齡；兒童不得輸出無警示之每日針劑
      setFreq(r, 'biw_tiw'); r.individualize = true;
      fire(r.trace, 'DOSE-AG-RENAL', { drug: code, renal: p.renal, weightKg: w, child: true }, `${r.doseMg} mg，每週 2–3 次（兒童：需個別化）`);
      r.notes.push('腎功能不全：頻率改為每週 2–3 次（6.1.5 2-5／6.2.2 2-5，成人之調整方式）；兒童未有專屬建議，須會診兒童感染科/腎臟科個別化。');
      r.alerts.push(alert('danger', 'PEDS_AG_RENAL', `兒童腎功能不全使用 ${d.name}：不可每日給藥，須專家個別化`, '腎功能不全時 aminoglycoside 需改為每週 2–3 次（第六章），且表 12-1 註 a 建議腎功能不全時避免使用；指引未提供兒童腎功能不全之調整方式。請會診兒童感染科/腎臟科，評估改用其他藥物或以血中濃度監測個別化。', C6(code === 'SM' ? '6.1.5 2-5；表 12-1 註 a' : '6.2.2 2-5；表 12-1 註 a')));
    }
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
    let pk = null;
    for (const step of (child ? [250, 125, 50, 25] : [250, 125])) { pk = pickDose(w, r.targetMgPerKg, range, step, 750); if (pk.inRange || pk.cappedAtMax) break; }
    r.doseMg = pk.doseMg; r.basis = child ? 'peds_mgkg' : 'adult_mgkg';
    fire(r.trace, 'LTBI-DOSE-FQ', { drug: 'LFX', weightKg: w, child }, `LFX ${r.doseMg} mg/日（${round1(r.doseMg / w)} mg/kg）`);
    if (pk.cappedAtMax) { r.inRange = true; r.notes.push('已達每日最大劑量 750 mg。'); }
    else if (!pk.inRange) { applyRangeAlerts(r, w, pk, cite('第十章', '表 10-5')); r.individualize = true; }
  } else if (p.isChild) {
    const pd = p.ageYears < 5 ? d.peds.lt5y : d.peds.ge5y;
    // n11：表 8-2「未滿 5 歲：7.5-10 mg/kg bid」未另列最大劑量；本工具採較低之解讀——每日總量不超過 5 歲以上之每日最大劑量 750 mg（每次 ≤375 mg）
    const capDose = pd.bid ? pd.max / 2 : pd.max;
    r.targetMgPerKg = pd.target; r.rangeMgPerKg = pd.range; r.maxMg = capDose; r.maxDailyMg = pd.max;
    const pk = pickDose(w, pd.target, pd.range, pedsStep('LFX', w), capDose);
    if (pd.bid) r.notes.push('表 8-2 對未滿 5 歲之 levofloxacin 未列最大劑量：本工具以每日總量 750 mg（每次 375 mg）為上限——此為工具採較保守之解讀。');
    r.doseMg = pk.doseMg; r.basis = 'peds_mgkg';
    if (pd.bid) { setFreq(r, 'bid'); r.frequencyLabel = '每日 2 次（每次劑量）'; r.notes.push('未滿 5 歲：每次 7.5–10 mg/kg，每日 2 次（表列為每次劑量）。'); }
    fire(r.trace, 'DOSE-PEDS-OTHER', { drug: 'LFX', ageYears: round1(p.ageYears), weightKg: w }, `LFX ${r.doseMg} mg${pd.bid ? ' bid' : ' qd'}`);
    applyRangeAlerts(r, w, pk, C8('表 8-2'));
  } else {
    // 6.2.1：「500~1000 mg/day，通常給予 750 mg/day」；表 6-3：「7.5~10 mg/kg (500~1000 mg)」。
    // 預設 750 mg；體重 <50 kg 給 500 mg；750 mg 低於 7.5 mg/kg（體重 >100 kg）時給 1000 mg。
    r.targetMgPerKg = null; r.rangeMgPerKg = [7.5, 10]; r.maxMg = 1000;
    const mg = w < 50 ? 500 : w > 100 ? 1000 : 750;
    const v = mg / w;
    r.doseMg = mg; r.basis = 'fixed'; r.inRange = true;
    if (v > 10 + 0.05 || v < 7.5 - 0.05) r.bandConformant = true;
    fire(r.trace, 'DOSE-LFX', { weightKg: w }, `LFX ${r.doseMg} mg/日（${round1(v)} mg/kg）`);
    const note = `指引兩處敘述不完全一致：6.2.1「LFX 為 500~1000 mg/day，通常給予 750 mg/day」；表 6-3「7.5~10 mg/kg (500~1000 mg)」。本工具預設採通常劑量 750 mg（體重 <50 kg 給 500 mg；>100 kg 給 1000 mg），此劑量換算 ${round1(v)} mg/kg，醫師可於 500–1000 mg 範圍內調整。`;
    r.notes.push(note);
    r.alerts.push(alert('info', 'LFX_DOSE_NOTE', 'levofloxacin 劑量：指引兩處敘述不完全一致', note, C6('6.2.1 3-1、表 6-3')));
  }
  // M3（I4′）：LTBI 之 LFX 於任何腎功能不全（CCr <30、透析）或腎功能不明——不分年齡、體重——僅供參考、不可排程；可排程之 FQ 僅 moxifloxacin
  if ((p.renalImpaired || p.renalUnknown) && ctx.indication === 'ltbi') { r.schedulable = false; r.referenceOnly = true; r.referenceOnlyReason = p.renalUnknown ? '腎功能不明：確認腎功能前 levofloxacin 不可排程（腎功能不全時第十章未提供調整方式）' : '腎功能不全：表 10-5 未定義 levofloxacin 之給藥方式，僅供參考、不可排程'; }
  if (p.renalImpaired && ctx.indication === 'ltbi') {
    r.individualize = true;
    if (!p.isChild) { // 第十章無腎功能規則：依第六章 6.2.1 3-4 之通則（每週 3 次、每次 750–1000 mg），並標示表 10-5 之每日劑次無法照表套用
      setFreq(r, 'tiw'); r.doseMg = Math.max(r.doseMg, 750); r.maxMg = 1000; r.rangeMgPerKg = null; r.targetMgPerKg = null; r.inRange = true; r.renalRangeMg = [750, 1000];
      r.notes.push('CCr <30 mL/min：依 6.2.1 3-4 改為每週 3 次、每次 750–1000 mg；表 10-5 之每日劑次（180／270 劑）無法照表套用，療程與劑次須由 TMTC 個別化。');
    }
    fire(r.trace, 'LTBI-FQ-RENAL', { renal: p.renal, child: p.isChild }, p.isChild ? '第十章未提供腎功能調整，兒童亦無第六章之調整：需個別化（TMTC）' : '依 6.2.1 3-4 每週 3 次 750–1000 mg；需個別化（TMTC）');
    r.alerts.push(alert('danger', 'LTBI_FQ_RENAL', '腎功能不全使用 LFX 作 LTBI 治療：需 TMTC 個別化', p.isChild
      ? '第十章 6FQ/9FQ 未提供腎功能不全之調整，第六章之 LFX 腎功能調整亦以成人為對象；此處所列為腎功能正常兒童之劑量，請由 TMTC 團隊與兒童腎臟科個別化（可考慮 moxifloxacin，其不需因腎功能調整）。'
      : '第十章 6FQ/9FQ 以每日給藥 180/270 劑次計算，未提供腎功能不全之調整；第六章 6.2.1 3-4 之通則為 CCr <30 mL/min 時 LFX 改每週 3 次、每次 750–1000 mg，但表 10-5 之每日劑次因此無法照表套用。本工具所列之 levofloxacin 用法僅供參考、不提供排程；可排程之選項為 moxifloxacin（不需因腎功能調整），levofloxacin 之療程須由 TMTC 團隊個別化決定。', cite('第十章', '10.4.3-6、10.2.6；第六章 6.2.1 3-4')));
  } else if (p.renalImpaired && p.isChild) {
    r.individualize = true;
    r.alerts.push(alert('danger', 'PEDS_RENAL', '兒童腎功能不全需會診專家', '指引之腎功能調整（LFX 於 CCr <30 mL/min 改每週 3 次）以成人為對象，兒童未提供調整方式；請會診兒童感染科/腎臟科個別化劑量與頻率。', C6('6.2.1 3-4；第四章 4.7')));
  } else if (p.renalImpaired && !p.isChild) {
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
      // n11：表 8-2「<12 歲：10 mg/kg (600 mg) bid」之 600 mg 未明示為每次或每日上限；表 13-2 與成人劑量皆為每日 600 mg → 本工具採較低者：每日總量 ≤600 mg（每日 2 次者每次 ≤300 mg）
      const cap = p.ageYears < 12 ? 300 : 600;
      r.targetMgPerKg = 10; r.rangeMgPerKg = [10, 10]; r.maxMg = cap; r.maxDailyMg = 600;
      r.doseMg = Math.min(cap, Math.max(10, Math.round(10 * w / 10) * 10)); r.basis = 'peds_mgkg';
      r.inRange = r.doseMg === cap || Math.abs(r.doseMg / w - 10) <= 0.5;
      if (p.ageYears < 12 && r.doseMg === cap) r.notes.push('表 8-2 之「(600 mg)」未明示為每次或每日上限：本工具以每日總量 600 mg（每次 300 mg，每日 2 次）為上限——此為工具採較保守之解讀。');
      if (!r.inRange) { r.individualize = true; r.alerts.push(alert('warning', 'DOSE_NOT_PRACTICAL', 'linezolid 無法以整數劑量精確給藥', `體重 ${round1(w)} kg：10 mg/kg＝${round1(10 * w)} mg，四捨五入後 ${r.doseMg} mg 為 ${round1(r.doseMg / w)} mg/kg；請由藥師調劑並個別化。`, C8('表 8-2'))); }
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
    if (p.isChild) {
      const v = r.doseMg / w;
      r.inRange = r.doseMg === 12000 || (v >= 200 - 0.5 && v <= 300 + 0.5);
      if (!r.inRange) { r.individualize = true; r.alerts.push(alert('warning', 'DOSE_NOT_PRACTICAL', 'PAS 無法以現有級距精確給藥', `體重 ${round1(w)} kg：200–300 mg/kg/day＝${Math.round(200 * w)}–${Math.round(300 * w)} mg，${r.doseMg} mg 為 ${round1(v)} mg/kg；請由藥師調劑並個別化。`, C8('表 8-2'))); }
      setFreq(r, 'bid_qid'); r.frequencyLabel = '每日總量，分 2–4 次';
    } else { setFreq(r, 'bid_tid'); r.frequencyLabel = '每日總量，分 2–3 次飯後服用'; r.notes.push('表 12-1：PAS 8–12 g/day 分 2–3 次。'); }
    fire(r.trace, p.isChild ? 'DOSE-PEDS-OTHER' : 'DOSE-PAS', { drug: 'PAS', weightKg: w }, `PAS ${r.doseMg} mg/日`);
    if (p.pregnant) r.alerts.push(alert('warning', 'PAS_PREG', 'PAS 不建議孕婦使用', '曾有致畸胎性之報告。', C6('6.2.4 2-3')));
    if (p.renalImpaired) {
      r.notRecommendedRenal = true; r.individualize = true;
      fire(r.trace, 'DOSE-PAS-RENAL', { renal: p.renal }, '不建議使用於嚴重腎功能不全');
      r.alerts.push(alert('danger', 'PAS_RENAL', 'PAS 不建議用於嚴重腎功能不全', '6.2.4 2-4：腎功能不全者劑量不變，但不建議使用在嚴重腎功能不全者（CCr <30 mL/min 或透析）。請改用其他藥物；如無替代藥物須由專家決定。', C6('6.2.4 2-4')));
    }
    return;
  }
  // TBN / CS
  const pd = p.isChild ? d.peds : d.adult;
  r.targetMgPerKg = pd.target; r.rangeMgPerKg = pd.range; r.maxMg = pd.max;
  const step = p.isChild ? pedsStep(code, w) : 250;
  let pk = pickDose(w, pd.target, pd.range, step, pd.max);
  if (code === 'TBN' && !p.isChild) {
    // 6.2.3 2-1：「每日劑量通常 500–750 mg（15–20 mg/kg，最大 1 g）…可從小劑量開始」→ 預設採通常劑量：≥50 kg 750 mg、<50 kg 500 mg
    const mg = w >= 50 ? 750 : 500;
    pk = { doseMg: mg, inRange: true, cappedAtMax: false };
    r.usualDoseMg = [500, 750];
    r.notes.push(`指引 6.2.3 2-1：每日劑量通常 500–750 mg（15–20 mg/kg，最大 1 g），可由小劑量開始。本工具預設採通常劑量 ${mg} mg（換算 ${round1(mg / w)} mg/kg）；醫師可依耐受性於 15–20 mg/kg（最大 1 g）內調整。`);
    r.inRange = true;
  }
  r.doseMg = pk.doseMg; r.basis = p.isChild ? 'peds_mgkg' : 'adult_mgkg';
  if (code === 'TBN') {
    fire(r.trace, p.isChild ? 'DOSE-PEDS-OTHER' : 'DOSE-TBN', { drug: 'TBN', weightKg: w }, `TBN ${r.doseMg} mg/日`);
    applyRangeAlerts(r, w, pk, C6('6.2.3'));
    if (p.isChild) { setFreq(r, 'bid_tid'); r.frequencyLabel = '每日總量，分 2–3 次（表 8-2）'; }
    r.notes.push('可一次或分次服用，必要時由小劑量開始；建議同時補充 vitamin B6（成人 100 mg/day；兒童 1–2 mg/kg/day，通常 10–50 mg/day）。');
    if (p.pregnant) {
      r.contraindicated = true; r.doseMg = null;
      fire(r.trace, 'DOSE-TBN-PREG', { pregnant: true }, '孕婦不建議使用 prothionamide');
      r.alerts.push(alert('danger', 'TBN_PREG', 'prothionamide 不建議孕婦使用（原則上避免）', '此藥會經過胎盤並有致畸胎性，指引不建議孕婦使用（4.6.2：原則上避免）；本工具不輸出劑量，如臨床判斷仍須使用請由專家決定。', C6('6.2.3 2-3；第四章 4.6.2-2')));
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
  let pk = pickDose(w, target, pd.range, pedsStep(code, w), pd.max);
  if (code === 'EMB' && ctx.embMoreThan2Months) {
    // 表 8-2：使用超過 2 個月建議 15 mg/kg → 取 15–20 mg/kg 內最接近 15 mg/kg 之可行劑量（由粗到細之級距），不得因進位而回到 20 mg/kg 以上
    // 整顆（400 mg 之倍數）若落在 15–17.5 mg/kg 則採整顆；否則取不低於 15 mg/kg 之最小 50 mg 級距（<25 kg 為 25 mg），需調劑
    const whole = Math.ceil((15 * w - 1e-9) / 400) * 400;
    const fine = w < 25 ? 25 : 50;
    let best = whole <= 17.5 * w + 1e-9 ? whole : Math.ceil((15 * w - 1e-9) / fine) * fine;
    best = Math.min(pd.max, best);
    if (15 * w >= pd.max) best = pd.max;
    pk = { doseMg: best, inRange: best / w >= 15 - 0.05 && best / w <= 20 + 0.05, cappedAtMax: best === pd.max && 15 * w >= pd.max };
    r.rangeAfter2Months = [15, 20];
  }
  r.doseMg = pk.doseMg; r.basis = 'peds_mgkg';
  if (code === 'INH') r._prefer = 100;
  if (code === 'INH' && w >= 25 && w <= 35) { r.tableDiscontinuity = true; r.notes.push('表 8-2 之兒童 INH 劑量於 30 kg 處不連續：體重 <30 kg 為 10（7–15）mg/kg，≥30 kg 為 4–6 mg/kg（例：29.9 kg 約 300 mg、30 kg 為 150 mg）。此落差出自指引表列，本工具依表計算；體重在 30 kg 上下者請由醫師依臨床判斷。'); }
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
export function calcDose(drugCode, patientInput, ctx) {
  ctx = ctx && typeof ctx === 'object' ? ctx : {};
  if (!lookup(DRUGS, drugCode) || drugCode === 'RPT') {
    return failure([{ field: 'drug', code: 'UNKNOWN_DRUG', message: `不支援的藥物代碼：${echo(drugCode)}（rifapentine 請使用 LTBI 模組）` }], { drug: typeof drugCode === 'string' ? drugCode.slice(0, 40) : null });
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
  // I4：凡成人需因腎功能調整之藥物，兒童亦必須有對應之調整或警示（共同後處理）
  if (p.isChild && p.renalImpaired && RENAL_ADJUSTED.includes(drugCode) && !r.contraindicated && !r.alerts.some((a) => PEDS_RENAL_CODES.includes(a.code))) {
    r.individualize = true;
    const severe = PEDS_RENAL_UNADJUSTED.includes(drugCode);
    fire(r.trace, 'DOSE-PEDS-RENAL', { drug: drugCode, renal: p.renal }, '兒童腎功能不全：指引之調整以成人為對象，需個別化');
    r.alerts.push(alert(severe ? 'danger' : 'warning', 'PEDS_RENAL', '兒童腎功能不全需會診專家', `${r.name} 於成人 CCr <30 mL/min 時需調整劑量或頻率（第六章），指引未提供兒童之調整方式；此處所列為腎功能正常兒童之劑量，請會診兒童感染科/腎臟科個別化劑量與頻率。`, C6('第六章各藥物腎功能調整；第四章 4.7')));
  }
  // 表 8-2（兒童結核病）與表 13-2（兒童抗藥性結核病）之劑量差異：本工具於非 MDR 之情境採表 8-2，並於劑量列註明（MDR 由 TMTC 依第十三章處理）
  if (p.isChild && PEDS_TABLE_DIFF[drugCode] && !r.contraindicated) {
    r.tableDiscrepancy = { used: '表 8-2', other: '表 13-2', otherText: PEDS_TABLE_DIFF[drugCode] };
    r.notes.push(`表 8-2 與表 13-2 之兒童劑量不同：本工具採表 8-2；表 13-2（兒童抗藥性結核病）為 ${PEDS_TABLE_DIFF[drugCode]}。抗藥性結核病之劑量請依第十三章並由 TMTC 決定。`);
  }
  // 6.2.1 6-3：fluoroquinolone 會阻斷神經肌肉傳遞，已有報告會誘發重症肌無力
  if ((drugCode === 'LFX' || drugCode === 'MFX') && p.conditions.myastheniaGravis && !r.contraindicated) {
    fire(r.trace, 'DOSE-FQ-MG', { drug: drugCode }, '重症肌無力：使用 FQ 需謹慎監測');
    r.alerts.push(alert('warning', 'FQ_MYASTHENIA', `重症肌無力病人使用 ${r.name} 需謹慎監測`, 'Fluoroquinolones 會阻斷神經肌肉傳遞，已有報告會誘發重症肌無力，雖然病例不多，使用時需謹慎監測（6.2.1 6-3）。', C6('6.2.1 6-3')));
  }
  if (p.renalUnknown && RENAL_ADJUSTED.includes(drugCode) && !r.contraindicated && isNum(r.doseMg)) { r.renalAssumedNormal = true; r.notes.push('腎功能不明：此為「腎功能正常時之劑量」；CCr <30 mL/min 或透析時須調整（4.7），請先確認腎功能。'); } // n3
  if (p.weightExtremeForAge && !r.contraindicated) { // m11
    fire(r.trace, 'GEN-WEIGHT-FOR-AGE', { ageYears: round1(p.ageYears), weightKg: w, confirmed: p.weightConfirmed }, '體重相對於年齡為極端值（已確認）：照常計算並警示');
    r.alerts.push(alert('warning', 'WEIGHT_EXTREME_FOR_AGE', '體重相對於年齡為極端值（已由使用者確認）', `體重 ${w} 公斤超出本工具對此年齡之合理範圍（${p.weightExtremeForAge.min}–${p.weightExtremeForAge.max} 公斤；工具自訂之提醒門檻）。劑量已依輸入之體重計算並受每日最大劑量限制；極端體重時依體重計算之劑量可能不適當，請再次核對並考慮個別化。`, null, 'TOOL'));
  }
  // m5：懷孕——6.2.1 未敘明 FQ 用於孕婦；4.6.2-2：二線藥（aminoglycosides、prothionamide 以外）於臨床判斷好處超過對胎兒之危險時可用，建議轉 TMTC。TB 與 LTBI 一致列為需注意（非禁忌）
  if ((drugCode === 'LFX' || drugCode === 'MFX') && p.pregnant && !r.contraindicated) {
    fire(r.trace, 'DOSE-FQ-PREG', { drug: drugCode, indication: ctx.indication || 'tb' }, '孕婦使用 FQ：需評估利弊（非禁忌）');
    r.alerts.push(alert('warning', 'FQ_PREGNANCY', `孕婦使用 ${r.name}：須評估治療好處是否超過對胎兒之風險`, '第六章 6.2.1 未敘明 fluoroquinolone 用於孕婦之安全性（僅於 3-3 對哺乳婦女除非必要不建議使用）。第四章 4.6.2-2：抗藥結核病的孕婦，原則上避免給 aminoglycosides 和 prothionamide；至於其他的二線藥，只要臨床判斷治療的好處超過對胎兒的危險就可以用，此類病人建議轉給 TMTC 團隊治療。指引未將懷孕列為 fluoroquinolone 之禁忌；請與病人說明並記錄利弊評估。', C6('6.2.1；第四章 4.6.2-2')));
  }
  renalCommon(r, p);
  return finish(r, w);
}

/** 兒童劑量：表 8-2（本工具採用）與表 13-2 不同之藥物及表 13-2 之內容 */
export const PEDS_TABLE_DIFF = Object.freeze({ CS: '15–20 mg/kg/day BID（最大 1 g）；表 8-2 為 10–20 mg/kg/day', AMK: '15–20 mg/kg/day QD（最大 1 g）；表 8-2 為 15–30 mg/kg', LZD: '<16 kg 15 mg/kg/day QD、≥16 kg 10–12 mg/kg/day QD（最大 600 mg）；表 8-2 為 10 mg/kg，未滿 12 歲每日 2 次' });
/** 成人於 CCr <30 mL/min 需調整劑量或頻率之藥物（第六章、4.7） */
export const RENAL_ADJUSTED = Object.freeze(['EMB', 'PZA', 'SM', 'KM', 'AMK', 'LFX', 'CS', 'RFB', 'PAS']);
const PEDS_RENAL_CODES = ['PEDS_RENAL', 'PEDS_AG_RENAL', 'PAS_RENAL', 'LTBI_FQ_RENAL'];
/** 兒童腎功能不全時，指引未提供調整方式之藥物（輸出為腎功能正常之劑量，故列為危險並須專家確認）；EMB、PZA（4.7 每週 3 次）與 rifabutin（減半）已依原則調整 */
const PEDS_RENAL_UNADJUSTED = ['LFX', 'CS', 'SM', 'KM', 'AMK', 'PAS'];

/** 本工具自訂之過量分級門檻：高於 mg/kg 上限 25% 以上視為「明顯過量」（非指引文字）。 */
export const OVERDOSE_MARGIN = 1.25;
/** 本工具自訂之劑量不足分級門檻：低於 mg/kg 下限 5% 以上視為「劑量不足」；5% 以內為「略低」（非指引文字）。不足較過量採更嚴門檻，因劑量不足直接增加治療失敗與抗藥風險（4.1）。 */
export const UNDERDOSE_MARGIN = 0.95;

/**
 * 檢查一個實際開立劑量是否落在指引容許範圍。
 * @param {string} drugCode
 * @param {number} doseMg 每次給藥劑量
 * @param {object} patient normalizePatient().patient（或原始輸入）
 * @param {object} [ctx]
 * @param {string} [frequency] 開立頻率；'bid' 時以每日總量（×2）比對
 * @returns {{status:'ok'|'slightly_low'|'low'|'high'|'very_high'|'over_max'|'contraindicated'|'error', mgPerKg, range, maxMg, recommendedMg, recommendedDailyMg, dailyTotalMg, tableConformant?, note?, ref}}
 */
export function checkDoseAgainstRange(drugCode, doseMg, patient, ctx, frequency) {
  ctx = ctx && typeof ctx === 'object' ? ctx : {};
  const ref = calcDose(drugCode, patient, ctx);
  if (!ref.ok || !isNum(doseMg) || doseMg <= 0) return { status: 'error', ref };
  const pn = normalizePatient(patient).patient;
  const w = pn.weightKg;
  const rxDaily = doseMg * (frequency === 'bid' ? 2 : 1);
  const mult = ref.perDose ? 2 : 1;
  const refDaily = isNum(ref.doseMg) ? ref.doseMg * mult : null;
  const range = ref.rangeMgPerKg && ref.rangeMgPerKg[0] != null ? [ref.rangeMgPerKg[0] * mult, ref.rangeMgPerKg[1] * mult] : null;
  const max = isNum(ref.maxMg) ? ref.maxMg * mult : null;
  const v = rxDaily / w;
  const out = { status: 'ok', mgPerKg: round1(v), range, maxMg: max, recommendedMg: ref.doseMg, recommendedDailyMg: refDaily, dailyTotalMg: rxDaily, ref };
  if (ref.contraindicated) { out.status = 'contraindicated'; return out; }
  if (max != null && rxDaily > max + 1e-9) { out.status = 'over_max'; return out; }
  const adult = !pn.isChild;
  if (drugCode === 'CS' && adult && pn.renalImpaired) { // 6.2.5 2-5：每週 3 次每次 500 mg，或每日 250 mg
    if ((frequency === 'tiw' && doseMg === 500) || (frequency !== 'tiw' && rxDaily === 250)) return out;
    const over = frequency === 'tiw' ? doseMg > 500 : rxDaily > 250;
    out.maxMg = frequency === 'tiw' ? 500 : 250; out.renalRule = '6.2.5 2-5';
    out.status = over ? 'over_max' : 'low'; // 高於「每日 250 mg 或每週 3 次每次 500 mg」即為過量（蓄積致中樞神經毒性）
    out.note = 'CCr <30 mL/min 時 cycloserine 應調整為每日 250 mg，或每次 500 mg、每週 3 次（6.2.5 2-5）。';
    return out;
  }
  if (drugCode === 'LFX' && adult && ctx.indication !== 'ltbi') {
    const inAbs = rxDaily >= 500 && rxDaily <= 1000;
    if (pn.renalImpaired) { out.status = rxDaily >= 750 && rxDaily <= 1000 ? 'ok' : rxDaily < 750 ? 'low' : 'over_max'; return out; }
    if (rxDaily < 500) { out.status = 'low'; return out; }
    if (v < 7.5 - 0.05 && rxDaily < 1000) { out.status = 'low'; return out; }
    if (v > 10 + 0.05 && inAbs && rxDaily > 500) {
      if (rxDaily === 750 && v <= 15 + 0.05) { out.note = `750 mg 為指引 6.2.1 所述「通常」劑量；換算 ${round1(v)} mg/kg 高於表 6-3 之 7.5–10 mg/kg。`; out.tableConformant = true; return out; }
      out.status = rxDaily > 750 && w < 50 ? 'very_high' : 'high'; return out; // 500–1000 mg 絕對範圍內；惟體重 <50 kg（表 6-3 換算上限 ≤500 mg）卻高於通常劑量 750 mg（≥20 mg/kg）列為明顯過量（本工具分級）
    }
    return out;
  }
  // ---- n2：以「指引容許區間」分級（單調）：區間內為 ok；區間外依距離分級。區間＝mg/kg 範圍 ∪ 指引表列／通常劑量 ∪ 本工具建議劑量（建議劑量必在 ok 內）----
  const tol = 0.05 * w;
  let okLo = range ? range[0] * w - tol : (refDaily ?? rxDaily), okHi = range ? range[1] * w + tol : (refDaily ?? rxDaily);
  const guideLo = okLo, guideHi = okHi;
  const widen = (lo, hi) => { okLo = Math.min(okLo, lo); okHi = Math.max(okHi, hi); };
  if (refDaily != null) widen(refDaily, refDaily);
  let tableNote = null;
  if (adult && w >= 30 && w < 50 && drugCode === 'INH') { widen(200, 300); tableNote = '符合表 6-1 一般用法（50 kg 以下：INH 100 mg 2–3 顆）'; } // 表 6-1
  if (adult && w >= 30 && w < 50 && drugCode === 'RMP') { widen(450, 450); tableNote = '符合表 6-1 一般用法（50 kg 以下：RMP 450 mg）'; }
  const usual = adult && (!pn.renalImpaired || drugCode === 'TBN' || drugCode === 'PAS') && ['TBN', 'CS', 'PAS'].includes(drugCode) ? DRUGS[drugCode].adult.fixedRangeMg : null;
  if (usual) { widen(usual[0], usual[1]); tableNote = `在指引所列通常每日劑量（${usual[0]}–${usual[1]} mg）內`; } // 6.2.3 2-1、6.2.5 2-1；PAS 表 12-1
  if (max != null) { okHi = Math.min(Math.max(okHi, okLo), Math.max(max, okLo)); okLo = Math.min(okLo, max); } // 達最大劑量者不因 mg/kg 偏低而判不足
  out.okRangeMg = [Math.round(okLo * 10) / 10, Math.round(okHi * 10) / 10];
  if (rxDaily >= okLo - 1e-9 && rxDaily <= okHi + 1e-9) {
    if (range && (rxDaily < guideLo - 1e-9 || rxDaily > guideHi + 1e-9)) { out.tableConformant = true; out.note = `${tableNote || '與本工具建議劑量相同或更接近指引範圍'}；換算 ${round1(v)} mg/kg 在文字敘述範圍（${range[0]}–${range[1]} mg/kg）之外${tableNote ? '，屬指引表與範圍之差異' : '，係現有劑型無法精確落於範圍所致'}。`; }
    else if (!range && tableNote) { out.tableConformant = true; out.note = `${tableNote}。`; }
    return out;
  }
  if (rxDaily > okHi) {
    const veryHi = range ? Math.max(okHi, range[1] * w * OVERDOSE_MARGIN) : (drugCode === 'RFB' && adult && ref.basis === 'adult_band' ? 2 * refDaily - 1e-9 : Infinity);
    out.status = rxDaily > veryHi + 1e-9 || (!range && rxDaily >= veryHi) ? 'very_high' : 'high';
    if (out.status === 'very_high' && !range && drugCode === 'RFB') { out.note = `表 6-1 之體重分級劑量為 ${refDaily} mg；開立 ${rxDaily} mg 已達分級劑量之 2 倍以上。`; out.bandDoubled = true; }
  } else out.status = rxDaily < okLo * UNDERDOSE_MARGIN - 1e-9 ? 'low' : 'slightly_low';
  return out;
}
