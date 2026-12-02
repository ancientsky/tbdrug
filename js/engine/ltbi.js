// 潛伏結核感染（LTBI）：檢驗選擇、處方資格與劑量、中斷接續、處方轉換（第十章、表 8-4、第九章 9.6）
import { fdcDose } from './fdc.js';
import { calcDose, pickDose, tabletsFor } from './dosing.js';
import { FDC_PRODUCTS } from './drugs.js';
import { normalizePatient, failure, fire, alert, cite, round1, roundToStep, isNum, isIsoDate, addDays, diffDays, isBoostedArt, artRifamycin, ART_LABEL, table, lookup, echo, comedications } from './util.js';

const C10 = (ref) => cite('第十章', ref);

/** 表 10-5：處方、劑次與完治期限 */
export const LTBI_REGIMENS = table({
  '3HP': { id: '3HP', name: '3HP（每週 1 次 INH + rifapentine，共 12 次）', months: 3, frequency: 'weekly', intervalDays: 7, doses: 12, deadlineDays: 120, dot: 'required', short: true, drugs: ['INH', 'RPT'] },
  '1HP': { id: '1HP', name: '1HP（每日 1 次 INH + rifapentine，共 28 次）', months: 1, frequency: 'daily', intervalDays: 1, doses: 28, deadlineDays: 40, dot: 'required', short: true, drugs: ['INH', 'RPT'] },
  '3HR': { id: '3HR', name: '3HR（每日 1 次 INH + RMP，共 90 次）', months: 3, frequency: 'daily', intervalDays: 1, doses: 90, deadlineDays: 120, dot: 'required', short: true, drugs: ['INH', 'RMP'] },
  '4R': { id: '4R', name: '4R（每日 1 次 RMP，共 120 次）', months: 4, frequency: 'daily', intervalDays: 1, doses: 120, deadlineDays: 160, dot: 'required', short: true, drugs: ['RMP'] },
  '6H': { id: '6H', name: '6H（每日 1 次 INH，共 180 次）', months: 6, frequency: 'daily', intervalDays: 1, doses: 180, deadlineDays: 240, dot: 'encouraged', short: false, drugs: ['INH'] },
  '9H': { id: '9H', name: '9H（每日 1 次 INH，共 270 次）', months: 9, frequency: 'daily', intervalDays: 1, doses: 270, deadlineDays: 365, dot: 'encouraged', short: false, drugs: ['INH'] },
  '6FQ': { id: '6FQ', name: '6FQ（每日 1 次 LFX 或 MFX，共 180 次）', months: 6, frequency: 'daily', intervalDays: 1, doses: 180, deadlineDays: 240, dot: 'required', short: false, drugs: ['FQ'], tmtcOnly: true },
  '9FQ': { id: '9FQ', name: '9FQ（每日 1 次 LFX 或 MFX，共 270 次）', months: 9, frequency: 'daily', intervalDays: 1, doses: 270, deadlineDays: 365, dot: 'required', short: false, drugs: ['FQ'], tmtcOnly: true },
});
export const INDEX_DST = table({
  susceptible: '全敏感', unknown: '未知/尚無藥敏', inh_r: '單一 INH 抗藥', rmp_r: '單一 RMP 抗藥', mdr: 'MDR-TB（FQ 敏感）', mdr_fq_r: 'MDR-TB 且 FQ 抗藥',
});

/* ---------------- 檢驗 ---------------- */
/** 依年齡選擇 LTBI 檢驗工具（10.4.2） */
export function ltbiTestSelection(input) {
  const trace = [];
  const age = input && isNum(input.ageYears) ? input.ageYears : isNum(input && input.ageMonths) ? input.ageMonths / 12 : null;
  if (age == null || age < 0 || age > 120) return failure([{ field: 'ageYears', code: 'INVALID_INPUT', message: '請輸入年齡' }]);
  let test, detail;
  if (age < 2) { test = 'TST'; detail = '未滿 2 歲以結核菌素皮膚測驗（TST）檢驗。'; fire(trace, 'LTBI-TEST-TST-LT2', { ageYears: round1(age) }, 'TST'); }
  else if (age < 5) { test = 'IGRA'; detail = '2 歲（含）以上以 IGRA 檢驗；2 歲至未滿 5 歲倘無法執行 IGRA，得使用 TST。'; fire(trace, 'LTBI-TEST-2TO5', { ageYears: round1(age) }, 'IGRA（無法執行時得用 TST）'); }
  else { test = 'IGRA'; detail = '2 歲（含）以上以抽血 IGRA 方式檢驗。'; fire(trace, 'LTBI-TEST-IGRA', { ageYears: round1(age) }, 'IGRA'); }
  const alerts = [];
  if (age < 5) {
    fire(trace, 'LTBI-WINDOW-LT5', { ageYears: round1(age) }, '未滿 5 歲接觸者：儘速檢驗並先給予預防性治療；陰性者終止有效暴露滿 8 週再驗');
    alerts.push(alert('warning', 'WINDOW_PROPHYLAXIS', '未滿 5 歲接觸者：先給予預防性治療', '未滿 5 歲幼童接觸者發病風險高，應儘速執行 LTBI 檢驗並先給予預防性治療（window prophylaxis）；檢驗陰性者俟與指標個案終止有效暴露滿 8 週後再次檢驗，依結果決定是否完成治療。', C10('10.2.4')));
  } else {
    alerts.push(alert('info', 'TEST_TIMING', '檢驗時機', '5 歲以上接觸者與指標個案終止有效暴露滿 8 週後，再進行 LTBI 診斷及治療評估；第 1 個月內先完成胸部 X 光以排除活動性結核病。', C10('10.2.2、表 10-2')));
  }
  return { ok: true, test, alternative: age >= 2 && age < 5 ? 'TST' : null, detail, alerts, trace, cite: C10('10.4.2') };
}

/** TST 判讀（10.2.3；表 8-4 備註 2） */
export function tstInterpret(input) {
  const trace = [];
  const i = input || {};
  if (!isNum(i.indurationMm) || i.indurationMm < 0 || i.indurationMm > 100) return failure([{ field: 'indurationMm', code: 'INVALID_INPUT', message: '請輸入硬結橫徑（mm）' }]);
  if (typeof i.bcgVaccinated !== 'boolean' && !i.hiv && !i.immunosuppressed) {
    return failure([{ field: 'bcgVaccinated', code: 'NEEDS_INPUT', message: '請輸入是否接種過卡介苗（true/false）；判讀臨界值（5 mm 或 10 mm）取決於此，不可預設' }], { needsInput: ['bcgVaccinated'] });
  }
  const low = i.bcgVaccinated === false || !!i.hiv || !!i.immunosuppressed;
  const cutoff = low ? 5 : 10;
  fire(trace, low ? 'LTBI-TST-CUTOFF-5' : 'LTBI-TST-CUTOFF-10', { bcgVaccinated: !!i.bcgVaccinated, hiv: !!i.hiv, immunosuppressed: !!i.immunosuppressed, indurationMm: i.indurationMm }, `臨界值 ${cutoff} mm → ${i.indurationMm >= cutoff ? '陽性' : '陰性'}`);
  return {
    ok: true, cutoffMm: cutoff, positive: i.indurationMm >= cutoff,
    detail: low ? '未接種過卡介苗者、愛滋感染者、接受 TNF-α 抑制劑或其他免疫抑制治療/免疫不全者，以 5 mm 為陽性臨界值。' : '接種過卡介苗者以 10 mm 為陽性判讀標準。',
    notes: ['注射後 48–72 小時判讀，測量與前臂長徑垂直之硬結橫徑。', '陽性無法區分潛伏感染與活動性結核病；陰性亦不能排除結核病。', '第八章 8.3 另列兒童 TST 詳細判讀標準（含 ≥15 mm 一項），與第十章現行政策標準不同；本工具採第十章/表 8-4 之標準。'],
    alerts: [], trace, cite: C10('10.2.3；表 8-4 備註 2'),
  };
}

/** IGRA 判讀與 indeterminate 處置（10.2.3） */
export function igraInterpret(input) {
  const trace = [];
  const i = input || {};
  if (!['positive', 'negative', 'indeterminate'].includes(i.result)) return failure([{ field: 'result', code: 'INVALID_INPUT', message: 'IGRA 結果需為 positive / negative / indeterminate' }]);
  const alerts = [];
  const out = {};
  let action, detail;
  if (i.result === 'positive') {
    fire(trace, 'LTBI-IGRA-POS', { result: i.result }, '排除活動性結核病後評估 LTBI 治療');
    action = 'evaluate_treatment'; detail = 'IGRA 陽性：先以症狀、身體評估及最近 1 個月內胸部 X 光排除活動性結核病，再提供 LTBI 治療。';
  } else if (i.result === 'negative') {
    const age = isNum(i.ageYears) ? i.ageYears : null;
    const wk = isNum(i.weeksSinceExposureEnd) ? i.weeksSinceExposureEnd : null;
    const contact = i.isContact !== false;
    const missing = [];
    if (age == null) missing.push('ageYears');
    if (contact && wk == null) missing.push('weeksSinceExposureEnd');
    if (missing.length) {
      fire(trace, 'LTBI-IGRA-NEG-INPUT', { ageYears: age, weeksSinceExposureEnd: wk, isContact: contact }, '資料不足：不可逕判為不需治療');
      action = 'needs_input'; out.missing = missing;
      detail = 'IGRA 陰性之意義取決於年齡與距「與指標個案終止有效暴露」之週數：未滿 5 歲接觸者須先給予預防性治療並於滿 8 週後再驗；5 歲以上於未滿 8 週檢驗者結果尚非最終。請補上年齡與終止有效暴露後之週數（非接觸者請註明 isContact:false）。';
      alerts.push(alert('warning', 'IGRA_NEG_NEEDS_INPUT', '資料不足，無法判定陰性結果之處置', detail, C10('10.2.2、10.2.4、圖 10-1')));
    } else if (contact && age < 5 && wk < 8) {
      fire(trace, 'LTBI-IGRA-NEG-WINDOW', { ageYears: round1(age), weeksSinceExposureEnd: wk }, '先給予預防性治療；終止有效暴露滿 8 週再驗');
      action = 'window_prophylaxis_retest';
      detail = '未滿 5 歲接觸者、終止有效暴露未滿 8 週之陰性結果：排除活動性結核病後先給予（或繼續）預防性治療，俟終止有效暴露滿 8 週再次檢驗，依該次結果決定是否完成治療。';
      alerts.push(alert('warning', 'WINDOW_PROPHYLAXIS', '未滿 5 歲接觸者：陰性仍須預防性治療並於滿 8 週再驗', detail, C10('10.2.4')));
    } else if (contact && wk < 8) {
      fire(trace, 'LTBI-IGRA-NEG-EARLY', { ageYears: round1(age), weeksSinceExposureEnd: wk }, '尚非最終結果：滿 8 週再行檢驗');
      action = 'retest_after_8_weeks';
      detail = '5 歲以上接觸者應於與指標個案終止有效暴露滿 8 週後進行 LTBI 檢驗；未滿 8 週之陰性結果尚非最終，請於滿 8 週後再驗。';
    } else {
      fire(trace, 'LTBI-IGRA-NEG', { result: i.result, ageYears: round1(age), weeksSinceExposureEnd: wk, isContact: contact }, '不需 LTBI 治療；有症狀仍須排除結核病');
      action = 'no_treatment';
      detail = `IGRA 陰性${contact ? '（終止有效暴露已滿 8 週）' : ''}：不需 LTBI 治療${contact && age < 5 ? '，原先之預防性治療可停止' : ''}；但出現疑似結核病症狀時，陰性結果不能排除結核病（免疫低下者可能偽陰性）。`;
    }
  } else if (isNum(i.nil) && i.nil > 8) {
    fire(trace, 'LTBI-IGRA-INDET-NIL', { nil: i.nil }, '多為人為操作不當：重新採檢');
    action = 'repeat'; detail = 'Nil 值 >8 IU/mL（不論 TB 抗原及 mitogen 值）：通常為人為操作不當，建議重新採檢。';
  } else if (isNum(i.nil) && isNum(i.mitogenMinusNil) && i.mitogenMinusNil < 0.5) {
    fire(trace, 'LTBI-IGRA-INDET-MITOGEN', { nil: i.nil, mitogenMinusNil: i.mitogenMinusNil }, '可能免疫力不佳：排除發病後提供 LTBI 治療（有疑義可重新採檢）');
    action = 'treat_after_exclusion'; detail = 'Nil ≤8 且 mitogen−nil <0.5：可能是個人免疫力不佳；考量接觸者發病風險高，建議合作醫師排除結核病發病後提供 LTBI 治療，如有疑義可重新採檢。';
  } else {
    fire(trace, 'LTBI-IGRA-INDET', { nil: i.nil ?? null, mitogenMinusNil: i.mitogenMinusNil ?? null }, '請確認 Nil 與 mitogen 數值；必要時重新採檢');
    action = 'repeat'; detail = '無法判定：請確認 Nil 值及 mitogen−nil 值以判斷原因（操作問題或免疫力不足），必要時重新採檢。';
  }
  return { ok: true, result: i.result, action, detail, ...out, alerts, trace, cite: C10('10.2.3；10.2.2、10.2.4') };
}

/* ---------------- 劑量 ---------------- */
function line(drug, name, doseMg, frequency, w, extra = {}) {
  return { drug, name, doseMg, frequency, mgPerKg: round1(doseMg / w), tablets: null, notes: [], alerts: [], inRange: true, individualize: false, ...extra };
}
/** 由 calcDose 結果建立劑量列：alerts／inRange／individualize 一律保留，不得遺失 */
function fromCalc(d, extra = {}) {
  return {
    drug: d.drug, name: d.name, doseMg: d.doseMg, frequency: d.frequency, mgPerKg: d.mgPerKg,
    targetMgPerKg: d.targetMgPerKg, rangeMgPerKg: d.rangeMgPerKg, maxMg: d.maxMg, tablets: d.tablets,
    notes: [...d.notes], alerts: [...d.alerts], inRange: d.inRange !== false, individualize: !!d.individualize, needsCompounding: !!d.needsCompounding, ...extra,
  };
}
const COMPOUND_NOTE = '此劑量無法以現有錠劑整顆或半顆湊出，需由藥師調劑／磨粉分包。';
const INH100_NOTE = '表 10-5 註***：公費 isoniazid 300 mg 錠可使用於 3HP 及 1HP 處方；其他處方以 100 mg 錠計。';
function inhDaily(p, trace) {
  const w = p.weightKg;
  if (p.isChild) {
    let pk = null;
    for (const step of [50, 25, 10]) { pk = pickDose(w, 10, [7, 15], step, 300); if (pk.inRange || pk.cappedAtMax) break; }
    fire(trace, 'LTBI-DOSE-INH-DAILY', { weightKg: w, child: true }, `INH ${pk.doseMg} mg/日（兒童 10 mg/kg，最大 300 mg）`);
    const l = line('INH', 'isoniazid', pk.doseMg, 'daily', w, { targetMgPerKg: 10, rangeMgPerKg: [7, 15], maxMg: 300 });
    l.tablets = tabletsFor(pk.doseMg, [100], 'isoniazid');
    if (!l.tablets) { l.needsCompounding = true; l.notes.push(COMPOUND_NOTE); }
    else if (l.tablets[0].count % 1 !== 0) l.notes.push('半顆之表示以該錠劑可剝半為前提，請依實際劑型確認。');
    if (!pk.inRange && !pk.cappedAtMax) {
      l.inRange = false; l.individualize = true;
      l.alerts.push(alert('warning', 'DOSE_NOT_PRACTICAL', 'isoniazid 無法以現有劑型精確給藥', `體重 ${round1(w)} kg 時無法湊出落在 7–15 mg/kg 之劑量，需由藥師調劑或個別化。`, C10('表 10-5')));
    }
    l.notes.push(INH100_NOTE);
    return l;
  }
  const d = calcDose('INH', p);
  fire(trace, 'LTBI-DOSE-INH-DAILY', { weightKg: w, child: false }, `INH ${d.doseMg} mg/日（成人 5 mg/kg，最大 300 mg）`);
  const l = fromCalc(d, { targetMgPerKg: 5, rangeMgPerKg: [4, 6], maxMg: 300 });
  l.notes.push(INH100_NOTE);
  return l;
}
function rmpDaily(p, trace) {
  const d = calcDose('RMP', p);
  fire(trace, 'LTBI-DOSE-RMP-DAILY', { weightKg: p.weightKg, child: p.isChild }, `RMP ${d.doseMg} mg/日（${p.isChild ? '兒童 15 mg/kg' : '成人 10 mg/kg'}，最大 600 mg）`);
  return fromCalc(d, { maxMg: 600 });
}
/** 3HP rifapentine 體重分級；<10 kg 回傳 null */
export function rpt3hpDose(w) {
  if (!isNum(w) || w < 10) return null;
  if (w <= 14.0) return 300;
  if (w <= 25.0) return 450;
  if (w <= 32.0) return 600;
  if (w < 50) return 750;
  return 900;
}
export function rpt1hpDose(w) { return !isNum(w) || w <= 0 ? null : w < 35 ? 300 : w < 45 ? 450 : 600; }
export function inh3hpDose(w, ageYears) {
  if (!isNum(w) || w <= 0 || !isNum(ageYears)) return { perKg: null, doseMg: null };
  const perKg = ageYears >= 12 ? 15 : 25;
  return { perKg, doseMg: Math.min(900, Math.max(50, roundToStep(perKg * w, 50))) };
}

/** 含 rifamycin（RMP 或 rifapentine）之 LTBI 處方 */
export const RIF_REGIMENS = Object.freeze(['3HP', '1HP', '3HR', '4R']);
/** 本工具提示「免疫不全」之 CD4 門檻（指引未定義數值） */
export const HIV_LOW_CD4 = 200;

function regimenDoses(id, p, trace) {
  const w = p.weightKg;
  const out = { drugs: [], fdc: null, alternatives: [] };
  if (id === '3HP') {
    const h = inh3hpDose(w, p.ageYears);
    fire(trace, 'LTBI-DOSE-3HP-INH', { weightKg: w, ageYears: Math.floor(p.ageYears), mgPerKg: h.perKg }, `INH ${h.doseMg} mg 每週 1 次（計算至最近 50 mg，最大 900 mg）`);
    const r = rpt3hpDose(w);
    fire(trace, 'LTBI-DOSE-RPT-3HP', { weightKg: w }, `RPT ${r} mg 每週 1 次`);
    const il = line('INH', 'isoniazid', h.doseMg, 'weekly', w, { targetMgPerKg: h.perKg, maxMg: 900 });
    il.tablets = h.doseMg % 300 === 0 ? [{ strengthMg: 300, count: h.doseMg / 300, label: `isoniazid 300 mg × ${h.doseMg / 300} 顆` }] : tabletsFor(h.doseMg, [100], 'isoniazid') || [{ strengthMg: 100, count: h.doseMg / 100, label: `isoniazid 100 mg × ${h.doseMg / 100} 顆` }];
    const rl = line('RPT', 'rifapentine', r, 'weekly', w, { maxMg: 900 });
    rl.tablets = [{ strengthMg: 150, count: r / 150, label: `rifapentine 150 mg × ${r / 150} 顆` }];
    out.drugs = [il, rl];
    if (w >= 50) {
      fire(trace, 'LTBI-DOSE-HP-FDC', { weightKg: w }, 'HP 複方每次 3 顆（INH 900 mg + RPT 900 mg）');
      out.fdc = { product: 'HP-FDC', label: 'HP 複方（INH 300 mg / RPT 300 mg）', tablets: 3, note: '限體重 50 公斤（含）以上；固定每次 3 顆，不依體重或年齡調整，共 12 次；建議優先使用複方（每劑次少 6 顆藥）。' };
    }
  } else if (id === '1HP') {
    const r = rpt1hpDose(w);
    fire(trace, 'LTBI-DOSE-RPT-1HP', { weightKg: w }, `INH 300 mg + RPT ${r} mg 每日 1 次`);
    const il = line('INH', 'isoniazid', 300, 'daily', w, { maxMg: 300 });
    il.tablets = [{ strengthMg: 300, count: 1, label: 'isoniazid 300 mg × 1 顆' }];
    const rl = line('RPT', 'rifapentine', r, 'daily', w, { maxMg: 600 });
    rl.tablets = [{ strengthMg: 150, count: r / 150, label: `rifapentine 150 mg × ${r / 150} 顆` }];
    if (w === 45) { const n45 = '表 10-5 之 1HP rifapentine 體重分級於 45 kg 重疊（35–45 kg：450 mg；≥45 kg：600 mg）；體重恰為 45 kg 時本工具採 600 mg，亦可依臨床判斷給 450 mg。'; rl.notes = [...(rl.notes || []), n45]; rl.bandOverlap = true; out.alternatives.push(n45); }
    out.drugs = [il, rl];
    if (r === 600) out.fdc = { product: 'HP-FDC', label: 'HP 複方（INH 300 mg / RPT 300 mg）', tablets: null, note: '1HP 可使用單劑型或複方劑型；複方每顆含 INH 300 mg/RPT 300 mg，INH 每次固定 300 mg，請依公費藥規定搭配。' };
  } else if (id === '3HR') {
    out.drugs = [inhDaily(p, trace), rmpDaily(p, trace)];
    out.alternatives.push('表 10-5 註**：3HR 可依體重使用 INH + RMP 之二合一劑型。');
    if (!p.isChild && w >= 30) {
      const code = w >= 50 ? 'RFN300' : 'RFN150';
      out.fdc = { product: code, label: FDC_PRODUCTS[code].label, tablets: w >= 50 ? 2 : 3, note: '表 6-2：≥50 kg Rifinah 300 每日 2 錠；<50 kg Rifinah 150 每日 3 錠。' };
    } else if (p.isChild && w >= 4 && w < 25) {
      // 僅在複方各成分落於 LTBI 單方之 mg/kg 範圍（且不超過最大劑量）時才建議複方；表 8-3 以整數公斤分級，分級之間（如 7.9 kg）或成分不在範圍者不建議，改用單方
      const fd = fdcDose('RH-DT', p);
      const band = FDC_PRODUCTS['RH-DT'].bands.find(([lo, hi]) => w >= lo && w < hi);
      const t = band ? band[2] : null;
      const fits = (d, mg) => { const v = mg / w, r = d.rangeMgPerKg; return isNum(d.maxMg) ? mg <= d.maxMg && (!r || (v >= r[0] - 0.05 && v <= r[1] + 0.05)) : false; };
      if (t && fd.ok && fd.suitable && !fd.bandGap && fits(out.drugs[0], 50 * t) && fits(out.drugs[1], 75 * t)) {
        out.fdc = { product: 'RH-DT', label: FDC_PRODUCTS['RH-DT'].label, tablets: t, note: '兒童複方可溶錠 RH 75/50 之體重分級取自表 8-3（結核病治療持續期）；表 10-5 註** 僅述 3HR 可依體重使用二合一劑型，用於 LTBI 之顆數請由醫師確認。可避免單方膠囊/錠劑需調劑分包。' };
      } else out.alternatives.push('兒童複方可溶錠（RH 75/50）：此體重落在表 8-3 分級之間，或依分級之顆數換算後 INH／RMP 不在表 10-5 之劑量範圍內，本工具不建議複方顆數；請以單方依體重給藥，或由醫師個別決定。');
    }
  } else if (id === '4R') {
    out.drugs = [rmpDaily(p, trace)];
  } else if (id === '6H' || id === '9H') {
    out.drugs = [inhDaily(p, trace)];
  } else {
    const l = calcDose('LFX', p, { indication: 'ltbi' });
    const m = calcDose('MFX', p, { indication: 'ltbi' });
    trace.push(...l.trace, ...m.trace);
    const lf = fromCalc(l, { maxMg: 750, choice: true }), mf = fromCalc(m, { maxMg: 400, choice: true });
    for (const x of [lf, mf]) if (x.needsCompounding && p.isChild) { x.individualize = true; x.notes.push('兒童 FQ 劑量需調劑：請由 TMTC 團隊個別化並以血中濃度監測調整（10.2.6）。'); }
    // 6.2.1 3-4：moxifloxacin 不需因腎功能調整 → LFX 因腎功能需個別化時，以 MFX 為主要選項
    if (l.referenceOnly) { // M3：判定來自 calcDose()（共用之腎功能規則），不分年齡與體重
      fire(trace, 'LTBI-FQ-RENAL-MFX', { renal: p.renal, child: p.isChild, weightKg: p.weightKg }, '以 moxifloxacin 為唯一可排程之選項（不需因腎功能調整）；LFX 僅供參考');
      mf.notes.push(p.renalUnknown ? '腎功能不明：moxifloxacin 不需因腎功能調整給藥頻率及劑量（6.2.1 3-4），列為主要選項；請先確認腎功能。' : '腎功能不全：moxifloxacin 不需因腎功能調整給藥頻率及劑量（6.2.1 3-4），列為主要選項。');
      // Maj10：LFX 之腎功能用法為依 6.2.1 3-4 之推論（兒童則無任何調整依據），表 10-5 僅定義每日 180／270 劑次 → 僅供參考，不可排程
      lf.schedulable = false; lf.referenceOnly = true; lf.notes.push(`${l.referenceOnlyReason}：本工具不提供此用法之排程，請由 TMTC 個別化；可排程之選項為 moxifloxacin。`);
      out.drugs = [mf]; out.altDrug = lf; out.primaryFq = 'MFX';
      out.alternatives.push(`levofloxacin 於腎功能不全時第十章未提供調整方式，需由 TMTC 個別化（見替代藥物之警示）。`);
      out.alternatives.push('以 FQ 單方為主，可選擇性合併第二種藥物（EMB、prothionamide 或 cycloserine）；應進行 FQ 血中濃度檢驗以調整劑量。');
      return out;
    }
    out.drugs = [lf];
    out.altDrug = mf; out.primaryFq = 'LFX';
    out.alternatives.push(`或 moxifloxacin ${m.doseMg} mg 每日 1 次（成人 400 mg；兒童 10–15 mg/kg）。`);
    out.alternatives.push('以 FQ 單方為主，可選擇性合併第二種藥物（EMB、prothionamide 或 cycloserine）；應進行 FQ 血中濃度檢驗以調整劑量。');
  }
  return out;
}

/**
 * LTBI 處方建議：列出 8 種處方之適用性、劑量、劑次與完治期限。
 * @param {object} patientInput
 * @param {object} [ctxInput] {indexDst, activeTbExcluded, cxrWithinMonth, interactingDrugs, tnfBlocker, hivPoorControl, fqAlternative, isContact}
 */
export function recommendLtbi(patientInput, ctxInput) {
  const n = normalizePatient(patientInput);
  const c = ctxInput && typeof ctxInput === 'object' ? ctxInput : {};
  const indexDst = c.indexDst == null ? 'unknown' : c.indexDst;
  const errors = [...n.errors];
  if (!lookup(INDEX_DST, indexDst)) errors.push({ field: 'indexDst', code: 'INVALID_INPUT', message: `指標個案藥敏需為 ${Object.keys(INDEX_DST).join(' / ')}` });
  if (errors.length) return failure(errors, { regimens: [], recommendedIds: [], referral: false, expertConsult: false, individualize: false });
  const p = n.patient, age = p.ageYears, w = p.weightKg;
  const trace = [], alerts = [];
  const res = { ok: true, regimens: [], recommendedIds: [], adjuncts: [], referral: false, expertConsult: false, individualize: false, alerts, trace, indexDst, limitations: [...LTBI_LIMITATIONS], errors: [] };
  const isContact = c.isContact !== false; // 預設視為接觸者；明確 false＝非接觸者之風險族群

  // 0. 排除活動性結核病
  fire(trace, 'LTBI-EXCLUDE-ACTIVE', { activeTbExcluded: !!c.activeTbExcluded, cxrWithinMonth: !!c.cxrWithinMonth }, c.activeTbExcluded && c.cxrWithinMonth ? '已排除活動性結核病' : '尚未確認：開始治療前必須先排除');
  if (!(c.activeTbExcluded && c.cxrWithinMonth)) {
    alerts.push(alert('danger', 'EXCLUDE_ACTIVE_TB', '開始 LTBI 治療前必須先排除活動性結核病', '須完成症狀詢問、身體檢查與最近 1 個月內的胸部 X 光；若為活動性結核病應給予標準結核病治療，避免以 LTBI 處方治療結核病而產生抗藥性。以下處方僅在排除活動性結核病後適用。', C10('10.2.2、10.4.4-1')));
  }
  // 1. 指標個案藥敏
  const rifOk = !['rmp_r', 'mdr', 'mdr_fq_r'].includes(indexDst);
  const inhOk = !['inh_r', 'mdr', 'mdr_fq_r'].includes(indexDst);
  const idxRule = { susceptible: 'LTBI-INDEX-SUSC', unknown: 'LTBI-INDEX-SUSC', inh_r: 'LTBI-INDEX-INH-R', rmp_r: 'LTBI-INDEX-RMP-R', mdr: 'LTBI-INDEX-MDR', mdr_fq_r: 'LTBI-INDEX-MDR-FQR' }[indexDst];
  fire(trace, idxRule, { indexDst }, { susceptible: '建議處方皆可選', unknown: '比照全敏感；藥敏結果出來後需再評估', inh_r: '4R', rmp_r: '6H/9H', mdr: '6FQ/9FQ（轉介 TMTC 或約定院所）', mdr_fq_r: '無建議之預防性處方：轉介 TMTC 評估並定期追蹤' }[indexDst]);
  if (indexDst === 'unknown') alerts.push(alert('info', 'INDEX_UNKNOWN', '指標個案藥敏未知', '暫以全敏感評估；若治療中或完成後發現指標個案抗藥，需依表 10-3 調整為具療效之處方並重新計算療程。', C10('10.2.4、表 10-3')));
  if (indexDst === 'mdr' || indexDst === 'mdr_fq_r') {
    res.referral = true; res.expertConsult = true;
    alerts.push(alert('warning', 'MDR_CONTACT', 'MDR-TB 接觸者：轉介 TMTC', 'MDR-TB 接觸者之 LTBI 治療應轉介至 TMTC 團隊（含聯盟醫院）或約定院所；指標若非 FQ 抗藥可使用 6FQ/9FQ（± EMB、PTO 或 CS）。日後每半年追蹤胸部 X 光至完成治療或終止暴露後滿 2 年。', C10('10.2.4、表 10-2')));
  }
  // 2. ART 與 rifamycin（表 9-1、9.6）
  const art = p.hiv.positive ? p.hiv.art : 'none';
  const artChk = (rif) => (art === 'none' ? { status: 'ok', note: '' } : artRifamycin(art, rif));
  const artState = { '3HP': artChk('hp3'), '1HP': artChk('hp1'), '3HR': artChk('rmp'), '4R': artChk('rmp') };
  const applyArt = (id, reasons, cautions) => {
    const st = artState[id];
    if (!st) return;
    const label = ART_LABEL[art] || art;
    if (st.status === 'ok') { if (st.note && art !== 'none') cautions.push(`與 ${label} 併用：${st.note}`); return; } // n5：可併用者亦列出指引之原始敘述（不多不少）
    if (st.status === 'no') reasons.push(`與 ${label} 併用：${st.note}（表 9-1）`);
    else if (st.status === 'unspecified') cautions.push(`未指定 ART 藥物（${label}）：${st.note}；指定藥物前不列為優先`);
    else if (st.status === 'unknown') cautions.push(`${label}：${st.note}；請與愛滋病專科醫師確認`);
    else cautions.push(`與 ${label} 併用：${st.note}`);
  };

  const defs = [];
  const add = (id, eligible, reasons, cautions, ruleId, inputs) => {
    fire(trace, ruleId, inputs, eligible ? '適用' : `不適用：${reasons.join('；')}`);
    defs.push({ id, eligible, reasons, cautions });
  };
  {
    const r = [], ct = [];
    if (age < 2) { r.push('未滿 2 歲不建議使用 3HP'); fire(trace, 'LTBI-3HP-AGE', { ageYears: round1(age) }, '不適用'); }
    if (p.pregnant) { r.push('目前不建議孕婦使用'); fire(trace, 'LTBI-3HP-PREG', { pregnant: true }, '不適用'); }
    if (!rifOk || !inhOk) r.push('指標個案對 INH 或 RMP 抗藥');
    if (rpt3hpDose(w) == null) { r.push('體重 <10 kg，表 10-5 無 rifapentine 劑量'); fire(trace, 'LTBI-RPT-LOWWT', { weightKg: w }, '不適用'); }
    applyArt('3HP', r, ct);
    add('3HP', r.length === 0, r, ct, 'LTBI-3HP-ELIG', { ageYears: round1(age), pregnant: p.pregnant, weightKg: w, indexDst, art });
  }
  {
    const r = [], ct = [];
    if (age < 13) { r.push('未滿 13 歲不使用 1HP'); fire(trace, 'LTBI-1HP-AGE', { ageYears: round1(age) }, '不適用'); }
    if (p.pregnant) { r.push('目前不建議孕婦使用'); fire(trace, 'LTBI-1HP-PREG', { pregnant: true }, '不適用'); }
    if (!rifOk || !inhOk) r.push('指標個案對 INH 或 RMP 抗藥');
    applyArt('1HP', r, ct);
    add('1HP', r.length === 0, r, ct, 'LTBI-1HP-ELIG', { ageYears: round1(age), pregnant: p.pregnant, indexDst, art });
  }
  {
    const r = [], ct = [];
    if (!rifOk || !inhOk) r.push('指標個案對 INH 或 RMP 抗藥');
    applyArt('3HR', r, ct);
    add('3HR', r.length === 0, r, ct, 'LTBI-3HR-ELIG', { indexDst, art });
  }
  {
    const r = [], ct = [];
    if (!rifOk) r.push('指標個案對 RMP 抗藥');
    applyArt('4R', r, ct);
    add('4R', r.length === 0, r, ct, 'LTBI-4R-ELIG', { indexDst, art });
  }
  for (const id of ['6H', '9H']) {
    const r = [], ct = [];
    if (!inhOk) r.push('指標個案對 INH 抗藥');
    if (p.conditions.chronicLiverDisease) ct.push('慢性肝炎者使用要相對謹慎（INH 肝毒性隨年齡增加）');
    add(id, r.length === 0, r, ct, 'LTBI-H-ELIG', { regimen: id, indexDst });
  }
  for (const id of ['6FQ', '9FQ']) {
    const r = [], ct = ['限 TMTC 團隊（含聯盟醫院）或約定院所提供；治療前確認無主動脈瘤病史並做心電圖'];
    const alt = !!c.fqAlternative && (indexDst === 'inh_r' || indexDst === 'rmp_r');
    if (indexDst === 'mdr_fq_r') r.push('指標個案對 FQ 抗藥');
    else if (indexDst !== 'mdr' && !alt) r.push('僅用於 MDR-TB（FQ 敏感）指標之接觸者，或 RMP/INH 抗藥指標接觸者無法耐受 6H/9H 或 4R 時');
    if (p.pregnant) ct.push('懷孕：第十章所列孕婦可選處方為 4R、3HR、6H/9H，未包含 6FQ/9FQ；指引亦未敘明 FQ 用於孕婦 LTBI 之安全性，須由 TMTC 個別評估利弊');
    if (p.breastfeeding) ct.push('哺乳：6.2.1 3-3 因考慮幼兒可能有關節病變，除非必要否則不建議使用 FQ');
    add(id, r.length === 0, r, ct, 'LTBI-FQ-ELIG', { regimen: id, indexDst, fqAlternative: !!c.fqAlternative, pregnant: p.pregnant });
  }
  if ((p.pregnant || p.breastfeeding) && defs.some((d) => d.eligible && LTBI_REGIMENS[d.id].tmtcOnly)) {
    res.expertConsult = true;
    fire(trace, 'LTBI-FQ-PREG', { pregnant: p.pregnant, breastfeeding: p.breastfeeding }, '6FQ/9FQ 需 TMTC 個別評估');
    alerts.push(alert('warning', 'LTBI_FQ_PREG', '懷孕/哺乳婦女使用 6FQ/9FQ：需 TMTC 個別評估', '第十章列舉孕婦可選處方為 4R、3HR 或 6H/9H，未包含 6FQ/9FQ；第六章 6.2.1 3-3 對哺乳婦女除非必要不建議使用 FQ，對孕婦則未敘明。指引未將懷孕列為 6FQ/9FQ 之禁忌，但亦未提供安全性依據：請由 TMTC 團隊與病人討論利弊後決定。', C10('10.2.4；第六章 6.2.1 3-3')));
  }

  // 共通注意
  const comeds = comedications(p, c); // 共用：與審核同一來源
  res.comedications = comeds;
  if (p.conditions.epilepsy) { // m8：6.1.1 6-1——INH 使 phenytoin／carbamazepine 血中濃度增高（含 INH 之處方；與 rifamycin 無關）
    const ids = ['6H', '9H', '3HP', '1HP', '3HR'];
    fire(trace, 'AUD-INH-ANTIEPILEPTIC', { regimens: ids }, '含 INH 之處方：監測抗癲癇藥血中濃度');
    for (const dd of defs) if (ids.includes(dd.id)) dd.cautions.push('併用抗癲癇藥：INH 會使 phenytoin、carbamazepine 血中濃度增高，應監測其血中濃度以調整劑量（6.1.1 6-1）');
    alerts.push(Object.assign(alert('warning', 'LTBI_INH_ANTIEPILEPTIC', '併用抗癲癇藥與 INH', 'INH 會抑制併用藥品之代謝：與 phenytoin 或 carbamazepine 併用時，後兩者的血中濃度都會增高，應監測其血中濃度以調整劑量（6.1.1 6-1）。適用於含 INH 之處方（6H、9H、3HP、1HP、3HR）。', cite('第六章', '6.1.1 6-1')), { regimenIds: ids }));
  }
  if (comeds.length) {
    fire(trace, 'LTBI-INTERACTION', { comedications: comeds.map((x) => x.key) }, '含 rifamycin 處方（3HP/1HP/4R/3HR）需評估交互作用：不列為優先，排程前須確認');
    for (const dd of defs) if (RIF_REGIMENS.includes(dd.id)) dd.cautions.push(`併用${comeds.map((x) => x.label).join('、')}：須評估是否適用含 rifamycin 之處方（10.2.4）並調整／監測併用藥`);
    alerts.push(Object.assign(alert('warning', 'LTBI_COMEDICATION', `併用與 rifamycin 交互作用之藥物：${comeds.map((x) => x.label).join('、')}`, `10.2.4：同時服用易與 RMP 或 RPT 產生交互作用之藥物（如 coumadin、methadone、phenytoin 等），亦須評估是否適用 3HP、1HP、4R、3HR。${comeds.map((x) => `${x.label}——${x.note}`).join(' ')} 含 rifamycin 之處方不列為優先；如仍選用，排入行事曆前須確認已完成評估。`, C10('10.2.4')), { regimenIds: RIF_REGIMENS.slice(), comedications: comeds.map((x) => x.key) }));
  }
  if (c.interactingDrugs) {
    fire(trace, 'LTBI-INTERACTION', { interactingDrugs: true }, '含 rifamycin 處方（3HP/1HP/4R/3HR）需評估交互作用');
    alerts.push(alert('warning', 'LTBI_INTERACTION', '併用易與 rifamycin 交互作用之藥物', '如 coumadin、methadone、phenytoin 等：須評估是否適用 3HP/1HP/4R/3HR；RMP 及 RPT 活化 CYP450 會使併用藥濃度偏低，若併用藥療效不足可能危及生命時要格外謹慎。', C10('10.2.4、附件 10-1')));
    for (const d of defs) if (['3HP', '1HP', '3HR', '4R'].includes(d.id)) d.cautions.push('併用藥物可能與 rifamycin 產生交互作用，使用要相對謹慎');
  }
  if (p.hiv.positive) {
    const states = Object.values(artState).map((x) => x.status);
    if (isBoostedArt(art)) {
      fire(trace, 'LTBI-HIV-PI', { art }, '含 rifamycin 之處方不適用');
      alerts.push(alert('warning', 'LTBI_HIV_PI', 'HIV 感染者使用蛋白酶抑制劑/cobicistat', '含 rifapentine/rifampin 之處方會影響愛滋治療（表 9-1）；請選擇 6H/9H，或與愛滋病專科醫師討論。', cite('第九章', '9.6、表 9-1')));
    } else if (art !== 'none') {
      const unspecified = states.includes('unspecified'); // 僅輸入類別；'unknown' 為已指定之藥物但表 9-1 未列（如 efavirenz 與 rifampin）
      fire(trace, 'LTBI-HIV-ART', { art, hp3: artState['3HP'].status, hp1: artState['1HP'].status, rmp: artState['4R'].status }, unspecified ? '未指定 ART 藥物：含 rifamycin 處方不列為優先，請指定藥物' : '依表 9-1 逐一判定各處方可否併用');
      if (unspecified) {
        res.expertConsult = true;
        alerts.push(Object.assign(alert('danger', 'LTBI_ART_UNSPECIFIED', '請指定病人使用的抗愛滋病毒藥物', `目前僅輸入類別「${ART_LABEL[art]}」；同類藥物與 rifampin/rifapentine 之交互作用差異很大（例：rilpivirine、doravirine、etravirine 不能與 rifampin 或 rifapentine 併用；bictegravir 不建議與 rifampin 併用；raltegravir 不建議與每日 rifapentine〔1HP〕併用；dolutegravir 併用 rifampin 需 50 mg BID）。未指定前，含 rifamycin 之處方不列為優先建議。`, cite('第九章', '表 9-1、9.6')), { regimenIds: [...RIF_REGIMENS] }));
      } else {
        alerts.push(alert(states.includes('no') ? 'warning' : 'info', 'LTBI_HIV', `HIV 感染者（${ART_LABEL[art]}）：依表 9-1 判定`, `3HP：${artState['3HP'].note || '可併用'}。1HP：${artState['1HP'].note || '可併用'}。4R/3HR（rifampin）：${artState['4R'].note || '可併用'}。`, cite('第九章', '表 9-1、9.6')));
      }
    } else {
      alerts.push(alert('info', 'LTBI_HIV', 'HIV 感染者', '愛滋病毒感染者不論 CD4 高低皆應接受 LTBI 治療；開始 ART 時請依表 9-1 確認與 rifamycin 之交互作用。', cite('第九章', '9.6、表 9-1')));
    }
    const lowCd4 = isNum(p.hiv.cd4) && p.hiv.cd4 < HIV_LOW_CD4;
    const poor = !!c.hivPoorControl || lowCd4;
    fire(trace, 'LTBI-HIV-9H', { hivPoorControl: !!c.hivPoorControl, cd4: p.hiv.cd4 }, poor ? '採 INH 處方時可考慮較長的 9H' : '病毒量控制不佳或免疫不全時可考慮 9H');
    if (lowCd4 && !c.hivPoorControl) fire(trace, 'LTBI-HIV-9H-CD4', { cd4: p.hiv.cd4, threshold: HIV_LOW_CD4 }, 'CD4 <200：視為免疫不全（工具慣例）');
    if (poor) {
      defs.find((d) => d.id === '9H').cautions.push('HIV 病毒量控制不佳或免疫不全：採 INH 處方時可考慮選擇較長的 9H');
      defs.find((d) => d.id === '6H').cautions.push(`HIV 病毒量控制不佳或免疫不全${lowCd4 ? '（CD4 <200；此門檻為本工具之提示，指引未定義數值）' : ''}：可考慮改選 9H`);
    }
  }
  if (p.pregnant) {
    fire(trace, 'LTBI-PREG', { pregnant: true }, '處方可選 4R、3HR 或 6H/9H；不延遲治療');
    alerts.push(alert('info', 'LTBI_PREG', '孕婦', '懷孕不應視為延遲治療的原因；LTBI 檢驗陽性孕婦應儘速治療，處方可選擇 4R、3HR 或 6H/9H。', C10('10.2.4')));
  }
  if (p.conditions.chronicLiverDisease || p.conditions.alcoholism || p.hiv.positive || p.pregnant || age >= 35) {
    fire(trace, 'LTBI-HEPATITIS-CAUTION', { chronicLiverDisease: p.conditions.chronicLiverDisease, alcoholism: p.conditions.alcoholism, hiv: p.hiv.positive, pregnant: p.pregnant, ageYears: Math.floor(age) }, '治療前檢驗肝功能基礎值並依圖 10-2 監測');
    alerts.push(alert('info', 'LTBI_LFT', '肝功能監測', '肝硬化、慢性肝炎或肝病變、酒癮、靜脈毒癮、HIV 陽性、孕婦及產後 3 個月內婦女：檢驗肝功能基礎值，前 2 個月每月檢驗；其餘 ≥35 歲者檢驗肝功能基礎值、HBsAg、anti-HCV、HIV Ag+Ab。治療中每月回診評估。', C10('圖 10-2')));
  }
  if (c.tnfBlocker) {
    fire(trace, 'LTBI-TNF-4WK', { tnfBlocker: true }, '至少先接受 4 週以上 LTBI 治療才開始 TNF-α 阻斷劑');
    alerts.push(alert('warning', 'TNF', '準備使用 TNF-α 阻斷劑', '潛伏結核感染者須至少先接受 4 週以上 LTBI 治療，方能開始 TNF-α 阻斷劑治療；免疫低下者 LTBI 檢驗可能偽陰性，治療期間需監測結核病症狀。', C10('10.3.5')));
  }
  if (age < 5 && isContact) {
    fire(trace, 'LTBI-WINDOW-LT5', { ageYears: round1(age), isContact }, '未滿 5 歲接觸者先給予預防性治療');
    alerts.push(alert('warning', 'WINDOW_PROPHYLAXIS', '未滿 5 歲接觸者', '應儘速執行 LTBI 檢驗並先給予預防性治療；檢驗陰性者俟終止有效暴露滿 8 週後再次檢驗，陰性則停止治療。未滿 2 歲不使用 3HP，未滿 13 歲不使用 1HP，其餘優先使用短程處方。', C10('10.2.4')));
  }
  if (p.renalUnknown && defs.some((d) => d.eligible && LTBI_REGIMENS[d.id].tmtcOnly)) alerts.push(alert('warning', 'RENAL_UNKNOWN', '腎功能不明', '6FQ/9FQ 治療前應確認肝、腎功能；levofloxacin 於腎功能不全時第十章未提供調整方式，需由 TMTC 個別化。', C10('10.2.6')));
  const b6 = ltbiPyridoxine(p);
  if (b6) {
    fire(trace, 'LTBI-B6', { reasons: b6.reasons }, '使用含 INH 處方者可同時補充 pyridoxine');
    res.adjuncts.push(b6);
  }

  // 組裝
  const artBlocksPreferred = (id) => { const st = artState[id]; return (!!st && ['unspecified', 'unknown'].includes(st.status)) || (comeds.length > 0 && RIF_REGIMENS.includes(id)); };
  const artUnspecified = (id) => { const st = artState[id]; return !!st && st.status === 'unspecified'; };
  const artUnlisted = (id) => { const st = artState[id]; return !!st && st.status === 'unknown'; };
  const anyShort = defs.some((d) => d.eligible && LTBI_REGIMENS[d.id].short && !artBlocksPreferred(d.id));
  for (const d of defs) {
    const info = LTBI_REGIMENS[d.id];
    const reg = {
      ...info, eligible: d.eligible, preferred: false, reasons: d.reasons, cautions: d.cautions,
      drugs: [], fdc: null, alternatives: [], alerts: [], individualize: false, needsArtSpecification: d.eligible && artUnspecified(d.id), artUnlisted: d.eligible && artUnlisted(d.id), comedicationCaution: d.eligible && comeds.length > 0 && RIF_REGIMENS.includes(d.id),
      dotLabel: info.dot === 'required' ? '必須加入都治（DOPT）' : '鼓勵加入都治',
      cite: C10('10.4.3、表 10-5'),
    };
    // m-A：僅輸入 ART 類別而處方含 rifamycin → 待指定藥物：不列為可開立之處方（不提供劑量），與 TB 處方建議一致；審核、排程、接續、轉換皆以此旗標判定
    if (reg.needsArtSpecification) {
      reg.eligible = false; reg.pending = true; reg.needsArtSpecification = true;
      reg.pendingPrecondition = { kind: 'art_agent_specified', neededTest: '輸入病人實際使用之抗愛滋病毒藥物（藥名）' };
      reg.reasons.push(`待指定抗愛滋病毒藥物：僅輸入類別（${ART_LABEL[art] || 'ART'}），同類藥物與 rifampin／rifapentine 之相容性差異很大，指定確切藥物前不提供此處方之劑量`);
      fire(trace, 'LTBI-HIV-ART', { art, regimen: d.id, pending: true }, '待指定 ART 藥物：不列為可開立之處方');
    }
    if (reg.eligible) {
      Object.assign(reg, regimenDoses(d.id, p, trace));
      const lines = [...reg.drugs, ...(reg.altDrug ? [reg.altDrug] : [])];
      for (const l of lines) {
        for (const a of l.alerts) {
          if (reg.drugs.includes(l)) reg.alerts.push(a);
          // n10：僅供參考而不可排程之替代藥物，其危險警示不以危險等級呈現於結果層（該藥不會被排入）
          const refOnly = l.referenceOnly === true && !reg.drugs.includes(l);
          if (!alerts.some((x) => x.code === a.code && x.title === a.title)) alerts.push({ ...a, ...(refOnly && a.level === 'danger' ? { level: 'warning', referenceOnly: true } : {}), title: `${a.title}`, regimenIds: [d.id], drug: l.drug });
          else { const x = alerts.find((q) => q.code === a.code && q.title === a.title); if (x.regimenIds && !x.regimenIds.includes(d.id)) x.regimenIds.push(d.id); }
        }
        if (reg.drugs.includes(l) && (l.individualize || l.inRange === false)) reg.individualize = true;
      }
      void lines;
      if (reg.individualize) { res.individualize = true; res.expertConsult = true; reg.cautions.push('劑量需個別化（見警示）'); }
      if (reg.needsArtSpecification || reg.artUnlisted || reg.comedicationCaution) reg.preferred = false;
      else if (info.short) reg.preferred = true;
      else if (!anyShort && !info.tmtcOnly) reg.preferred = true;
      else if (info.tmtcOnly && indexDst === 'mdr' && d.id === '9FQ') reg.preferred = true;
      if (info.dot === 'required') fire(trace, 'LTBI-DOT', { regimen: d.id }, '必須接受直接觀察預防治療');
    }
    res.regimens.push(reg);
  }
  if (anyShort) fire(trace, 'LTBI-SHORT-PREFERRED', { eligibleShort: defs.filter((d) => d.eligible && LTBI_REGIMENS[d.id].short && !artBlocksPreferred(d.id)).map((d) => d.id) }, '建議優先提供短程處方；無法使用時再考慮 6H 或 9H');
  if (indexDst === 'mdr') alerts.push(alert('info', 'FQ_9_PREFERRED', '6FQ / 9FQ 選擇', '若接觸者無特殊副作用建議以 9FQ 為主，倘無法耐受副作用則鼓勵至少使用 6 個月 FQ。', C10('10.2.4')));
  res.recommendedIds = res.regimens.filter((r) => r.preferred).map((r) => r.id);
  if (!res.regimens.some((r) => r.eligible)) {
    res.referral = true; res.expertConsult = true;
    fire(trace, 'LTBI-NO-REGIMEN', { indexDst }, '無適用處方：轉介');
    alerts.push(alert('danger', 'LTBI_NO_REGIMEN', '無適用之建議處方', '依輸入條件，指引所列處方皆不適用；請轉介 TMTC 團隊或專家個別評估，並依表 10-2 定期追蹤胸部 X 光。', C10('表 10-2、10-3')));
  }
  const order = { danger: 0, warning: 1, info: 2, success: 3 };
  alerts.sort((a, b) => order[a.level] - order[b.level]);
  return res;
}

/**
 * 共用（n7）：LTBI 使用含 INH 之處方時 pyridoxine 之建議——處方建議與 LTBI 審核皆呼叫。
 * 10.2.4：孕婦及哺乳婦女如使用 INH 者「可同時補充」；6.1.1 4-2：孕婦或合併糖尿病、尿毒症、癲癇、酗酒或營養不良之病人「最好同時投予」（一般不建議常規使用）。
 */
export function ltbiPyridoxine(p) {
  if (!p || !p.conditions) return null;
  const c = p.conditions, a = [], b = [];
  if (p.pregnant) a.push('懷孕'); if (p.breastfeeding) a.push('哺乳');
  if (c.diabetes) b.push('糖尿病'); if (c.uremia) b.push('尿毒症'); if (c.epilepsy) b.push('癲癇'); if (c.alcoholism) b.push('酗酒'); if (c.malnutrition) b.push('營養不良');
  if (!a.length && !b.length) return null;
  const strength = b.length || p.pregnant ? 'recommended' : 'consider';
  return { id: 'pyridoxine', name: 'pyridoxine（vitamin B6）', dose: '依臨床（第十章未列劑量；第四章 4.2-4 為 50 mg/日）', strength, reasons: [...a.map((x) => `${x}：使用 INH 者可同時補充（10.2.4）`), ...b.map((x) => `${x}：使用 INH 時最好同時投予（6.1.1 4-2）`)], cite: C10('10.2.4；第六章 6.1.1 4-2') };
}
/** 共用（m6／M5）：將處方建議（recommendLtbi）對某一處方之 ART／併用藥物警示帶入接續與轉換之結果——不另行產生文字 */
function regimenAlertsFrom(rec, reg) {
  const out = [];
  if (reg.needsArtSpecification) out.push(...rec.alerts.filter((a) => a.code === 'LTBI_ART_UNSPECIFIED'));
  if (reg.comedicationCaution) out.push(...rec.alerts.filter((a) => a.code === 'LTBI_COMEDICATION'));
  if (reg.eligible && !reg.needsArtSpecification) out.push(...rec.alerts.filter((a) => a.code === 'LTBI_HIV' && a.level === 'warning'));
  return out.map((a) => ({ ...a }));
}

/* ---------------- 中斷接續（10.4.4-5、表 10-5） ---------------- */
/**
 * 共用判定（ltbiResume 與 LTBI 排程守門 phasesFromLtbiRecommendation 皆呼叫）：中斷後接續／重啟前，是否需要且已完成「中斷後」之重新評估。
 * 10.4.4-1、10.4.4-5：中斷超過 1 個月者，務必再做身體檢查、臨床評估與 1 個月內的胸部 X 光以排除活動性結核病。
 * @param {{lastDoseDate?:string, resumeDate:string, reevaluatedAfterGap?:boolean, reevaluationCxrDate?:string}} i
 * @returns {{required:boolean|'unknown', satisfied:boolean, gapDays:number|null, message:string, errors:Array}}
 *  required='unknown'：未提供最後服藥日，無法判定中斷長度 → 比照需要重新評估。
 *  satisfied：reevaluatedAfterGap===true 且胸部 X 光日期晚於最後服藥日（未知時不檢核此項）、不晚於接續日、且在接續日前 30 天內。
 */
export function ltbiReevaluation(input) {
  const i = input && typeof input === 'object' ? input : {};
  const errors = [];
  const info = i.regimenId != null ? lookup(LTBI_REGIMENS, i.regimenId) : null;
  if (!isIsoDate(i.resumeDate)) errors.push({ field: 'resumeDate', code: 'INVALID_INPUT', message: '預計接續日格式需為 YYYY-MM-DD' });
  if (i.lastDoseDate != null && !isIsoDate(i.lastDoseDate)) errors.push({ field: 'lastDoseDate', code: 'INVALID_INPUT', message: '最後服藥日格式需為 YYYY-MM-DD' });
  if (i.reevaluationCxrDate != null && !isIsoDate(i.reevaluationCxrDate)) errors.push({ field: 'reevaluationCxrDate', code: 'INVALID_INPUT', message: '中斷後胸部 X 光日期格式需為 YYYY-MM-DD' });
  if (i.startDate != null && !isIsoDate(i.startDate)) errors.push({ field: 'startDate', code: 'INVALID_INPUT', message: '開始治療日格式需為 YYYY-MM-DD' });
  if (!errors.length && i.lastDoseDate && diffDays(i.lastDoseDate, i.resumeDate) < 0) errors.push({ field: 'lastDoseDate', code: 'INVALID_INPUT', message: '最後服藥日不可晚於接續日' });
  // n8：最早可能之最後服藥日＝開始日＋（已服劑次−1）×給藥間隔；用以檢核劑次與日期之合理性，並於未提供最後服藥日時估計可能之最長中斷
  const taken = Number.isInteger(i.dosesTaken) && i.dosesTaken >= 0 ? i.dosesTaken : null;
  const earliestLast = !errors.length && info && isIsoDate(i.startDate) && taken != null && taken > 0 ? addDays(i.startDate, (taken - 1) * info.intervalDays) : null;
  if (earliestLast) {
    const latest = i.lastDoseDate || addDays(i.resumeDate, -1);
    if (diffDays(earliestLast, latest) < 0) errors.push({ field: 'dosesTaken', code: 'IMPLAUSIBLE_INPUT', message: `自 ${i.startDate} 起以${info.frequency === 'weekly' ? '每週 1 次' : '每日 1 次'}服用 ${taken} 劑，最早也要到 ${earliestLast} 才能服完，但${i.lastDoseDate ? `最後服藥日為 ${i.lastDoseDate}` : `接續日為 ${i.resumeDate}`}；請確認日期或劑次` });
  }
  if (errors.length) return { required: 'unknown', satisfied: false, gapDays: null, maxGapDays: null, message: errors.map((e) => e.message).join('；'), errors };
  const gapDays = i.lastDoseDate ? diffDays(i.lastDoseDate, i.resumeDate) : null;
  const maxGapDays = gapDays != null ? gapDays : earliestLast ? diffDays(earliestLast, i.resumeDate) : null; // 未提供最後服藥日：可能之最長中斷
  const fresh = taken === 0 && !i.lastDoseDate && isIsoDate(i.startDate) && i.courseType !== 'restart' && i.courseType !== 'switch'; // 尚未服過任何劑次：等同新療程（治療前之評估另由處方建議把關）
  const required = fresh ? false : gapDays != null ? gapDays > 30 : (maxGapDays != null && maxGapDays <= 30 ? false : 'unknown');
  if (required === false) return { required, satisfied: true, gapDays, maxGapDays, message: '', errors };
  const after = i.lastDoseDate || earliestLast;
  let why = null;
  if (i.reevaluatedAfterGap !== true) why = '尚未註記已完成中斷後之重新評估';
  else if (!i.reevaluationCxrDate) why = '未提供中斷後胸部 X 光之日期';
  else if (after && diffDays(after, i.reevaluationCxrDate) <= 0) why = i.lastDoseDate ? `胸部 X 光日期（${i.reevaluationCxrDate}）不晚於最後服藥日（${i.lastDoseDate}）：治療前或中斷前之檢查不能作為中斷後之重新評估` : `胸部 X 光日期（${i.reevaluationCxrDate}）不晚於依已服劑次推算之最早可能最後服藥日（${earliestLast}）：治療前或中斷前之檢查不能作為中斷後之重新評估`;
  else if (diffDays(i.reevaluationCxrDate, i.resumeDate) < 0) why = `胸部 X 光日期（${i.reevaluationCxrDate}）晚於接續日（${i.resumeDate}）`;
  else if (diffDays(i.reevaluationCxrDate, i.resumeDate) > 30) why = `胸部 X 光日期（${i.reevaluationCxrDate}）距接續日已超過 1 個月`;
  const head = required === 'unknown' ? `未提供最後服藥日，無法判定中斷是否超過 1 個月${maxGapDays != null ? `（依已服劑次推算，中斷最長可能達 ${maxGapDays} 天）` : ''}` : `中斷 ${gapDays} 天（超過 1 個月）`;
  return { required, satisfied: !why, gapDays, maxGapDays, errors,
    message: why ? `${head}：接續、重啟或轉換處方前，須再做身體檢查、臨床評估與 1 個月內的胸部 X 光以排除活動性結核病（10.4.4-1、10.4.4-5）——${why}。治療開始前之排除不可沿用，此前提亦無法以確認略過；完成後，請於接續（或重啟、轉換）此療程之處記錄「已完成中斷後之重新評估」（此紀錄代表身體檢查、臨床評估與胸部 X 光三項皆已完成，且已排除活動性結核病）及胸部 X 光日期。` : `${head}：已註記完成中斷後之重新評估（身體檢查、臨床評估與胸部 X 光三項；胸部 X 光 ${i.reevaluationCxrDate}）並排除活動性結核病。` };
}
/** 各處方所倚賴之藥物；指標個案對其中任一抗藥則該處方視為無效（表 10-3、10.4.4-4） */
const RELIES = table({ '3HP': ['INH', 'RIF'], '1HP': ['INH', 'RIF'], '3HR': ['INH', 'RIF'], '4R': ['RIF'], '6H': ['INH'], '9H': ['INH'], '6FQ': ['FQ'], '9FQ': ['FQ'] });
const RESISTED = table({ inh_r: ['INH'], rmp_r: ['RIF'], mdr: ['INH', 'RIF'], mdr_fq_r: ['INH', 'RIF', 'FQ'] });
/** 表 10-3／10.4.4-4：指標個案抗藥時之治療處方（未提供病人資料時之目標；6FQ/9FQ 僅用於 MDR-TB 接觸者，由 TMTC 評估且指標非 FQ 抗藥——10.4.3 6-1） */
const TABLE_10_3_TARGETS = table({ inh_r: ['4R'], rmp_r: ['6H', '9H'], mdr: ['6FQ', '9FQ'], mdr_fq_r: [] });
/** 本工具未模擬之情境（供畫面明示）：回傳於 recommendLtbi／ltbiResume／ltbiSwitch 之 limitations */
export const LTBI_LIMITATIONS = Object.freeze([
  '未模擬「治療期間或治療後再次暴露」：表 10-3 再次暴露時，療程起日須自再次暴露結束後起算，請由診治醫師與衛生單位另行判定。',
  '未模擬「有效治療起日」之計算：10.4.4-4 有效治療起日以接觸者與指標個案終止有效暴露日後開始計算；本工具之日期僅依輸入之開始日、劑次與中斷計算。',
  '未模擬「已轉換過處方之療程再次中斷後之接續」：轉換後之完治天數請以疾管署「LTBI 轉換處方試算表」或結核病追蹤管理系統為準。',
  '新療程之開始日若較處方建議時延後不超過 30 天，本工具不重新檢核治療前之胸部 X 光：第一次服藥時，該次胸部 X 光最久可能已約 60 天；延後超過 30 天者才要求重新確認。請依實際開始服藥日判斷是否需重新檢查（10.4.4-1）。',
]);
/** 共用：指標個案之藥敏是否使某處方無效（ltbiResume、ltbiSwitch） */
function ineffectiveForIndex(regimenId, indexDst) { const r = lookup(RESISTED, indexDst) || []; return (RELIES[regimenId] || []).some((x) => r.includes(x)); }

/**
 * @param {{regimenId, startDate, dosesTaken, lastDoseDate?, resumeDate}} input
 */
export function ltbiResume(input) {
  const i = input || {};
  const info = lookup(LTBI_REGIMENS, i.regimenId);
  const errors = [];
  if (!info) errors.push({ field: 'regimenId', code: 'INVALID_INPUT', message: '未知的 LTBI 處方' });
  if (!isIsoDate(i.startDate)) errors.push({ field: 'startDate', code: 'INVALID_INPUT', message: '開始治療日格式需為 YYYY-MM-DD' });
  if (!isIsoDate(i.resumeDate)) errors.push({ field: 'resumeDate', code: 'INVALID_INPUT', message: '預計接續日格式需為 YYYY-MM-DD' });
  if (!Number.isInteger(i.dosesTaken) || i.dosesTaken < 0) errors.push({ field: 'dosesTaken', code: 'INVALID_INPUT', message: '已服劑次需為 0 以上整數' });
  if (i.lastDoseDate != null && !isIsoDate(i.lastDoseDate)) errors.push({ field: 'lastDoseDate', code: 'INVALID_INPUT', message: '最後服藥日格式需為 YYYY-MM-DD' });
  if (!errors.length && diffDays(i.startDate, i.resumeDate) < 0) errors.push({ field: 'resumeDate', code: 'INVALID_INPUT', message: '接續日不可早於開始治療日' });
  if (!errors.length && i.lastDoseDate && (diffDays(i.startDate, i.lastDoseDate) < 0 || diffDays(i.lastDoseDate, i.resumeDate) < 0)) errors.push({ field: 'lastDoseDate', code: 'INVALID_INPUT', message: '最後服藥日需介於開始日與接續日之間' });
  if (!errors.length && i.dosesTaken === 0 && i.lastDoseDate) errors.push({ field: 'lastDoseDate', code: 'INVALID_INPUT', message: '已服劑次為 0，卻提供了最後服藥日：兩者互相矛盾，請確認已服劑次或移除最後服藥日' });
  if (!errors.length && i.dosesTaken > info.doses) errors.push({ field: 'dosesTaken', code: 'INVALID_INPUT', message: `已服劑次超過療程總劑次（${info.doses}）` });
  if (!errors.length) { // 劑次與日期之合理性：自開始日至最後服藥日（或接續日前一天）最多可服幾劑
    const lastPossible = i.lastDoseDate || null; // 未提供最後服藥日：無法檢核劑次與日期之合理性
    const span = lastPossible ? diffDays(i.startDate, lastPossible) : Infinity;
    const maxPossible = span < 0 ? 0 : Math.floor(span / info.intervalDays) + 1;
    if (lastPossible && i.dosesTaken > maxPossible) errors.push({ field: 'dosesTaken', code: 'IMPLAUSIBLE_INPUT', message: `自 ${i.startDate} 至 ${lastPossible} 以${info.frequency === 'weekly' ? '每週 1 次' : '每日 1 次'}計最多 ${maxPossible} 劑，但輸入已服 ${i.dosesTaken} 劑；請確認日期或劑次` });
    if (!lastPossible && i.dosesTaken > 0) { const mx = Math.floor((diffDays(i.startDate, i.resumeDate) - 1) / info.intervalDays) + 1; if (i.dosesTaken > Math.max(0, mx)) errors.push({ field: 'dosesTaken', code: 'IMPLAUSIBLE_INPUT', message: `自 ${i.startDate} 至接續日 ${i.resumeDate} 前，以${info.frequency === 'weekly' ? '每週 1 次' : '每日 1 次'}計最多 ${Math.max(0, mx)} 劑，但輸入已服 ${i.dosesTaken} 劑；請確認日期或劑次` }); }
  }
  if (i.reevaluationCxrDate != null && !isIsoDate(i.reevaluationCxrDate)) errors.push({ field: 'reevaluationCxrDate', code: 'INVALID_INPUT', message: '中斷後胸部 X 光日期格式需為 YYYY-MM-DD' });
  if (errors.length) return failure(errors);
  const trace = [], alerts = [];
  const remaining = info.doses - i.dosesTaken;
  const deadlineDate = addDays(i.startDate, info.deadlineDays - 1);
  const gapDays = i.lastDoseDate ? diffDays(i.lastDoseDate, i.resumeDate) : null;
  let regimenCheck = null;
  if (i.patient != null) {
    const rr = recommendLtbi(i.patient, i.ctx);
    if (!rr.ok) return failure(rr.errors);
    const g = rr.regimens.find((x) => x.id === info.id);
    regimenCheck = { eligible: g.eligible, reasons: g.reasons, cautions: g.cautions, eligibleAlternatives: rr.regimens.filter((x) => x.eligible).map((x) => x.id) };
    regimenCheck.needsArtSpecification = g.needsArtSpecification === true; regimenCheck.comedicationCaution = g.eligible && g.comedicationCaution === true;
    regimenCheck.doseTable = Object.fromEntries(rr.regimens.filter((x) => x.eligible).map((x) => [x.id, x.doses]));
    if ((g.eligible || g.needsArtSpecification) && remaining > 0) alerts.push(...regimenAlertsFrom(rr, g));
    if (!g.eligible && !g.needsArtSpecification && remaining > 0) alerts.push(alert('danger', 'LTBI_REGIMEN_INELIGIBLE', `${info.id} 目前不適用於此病人：不宜直接接續`, `${g.reasons.join('；')}。請改依可用處方（${regimenCheck.eligibleAlternatives.join('、') || '無，請轉介專家'}）並以處方轉換方式計算剩餘療程。`, C10('10.4.3、表 10-3')));
  }
  const plausibilityChecked = !!i.lastDoseDate;
  const out = { ok: true, regimenCheck, plausibilityChecked, regimenId: info.id, totalDoses: info.doses, dosesTaken: i.dosesTaken, remainingDoses: remaining, deadlineDays: info.deadlineDays, deadlineDate, gapDays, needCxr: false, alerts, trace, limitations: [...LTBI_LIMITATIONS], cite: C10('10.4.4-5、表 10-5') };
  const idxDst = i.ctx && typeof i.ctx === 'object' ? i.ctx.indexDst : null;
  const ineffective = ineffectiveForIndex(info.id, idxDst);
  const unchecked = () => { // n9：未提供病人資料 → 未檢核處方是否適用；不得有成功訊息
    if (regimenCheck != null) return;
    for (const a of alerts) if (a.level === 'success') a.level = 'info';
    alerts.push(alert('info', 'RESUME_UNCHECKED', '未檢核原處方是否仍適用於此病人', '未提供病人資料：本結果僅依劑次與日期計算，未檢核年齡、懷孕及藥物交互作用等是否仍適用此處方（指標個案之藥敏如已輸入，已據以判定處方是否有效）；請傳入病人與評估資料後重新計算。', C10('10.4.3')));
    out.eligibilityChecked = false;
  };
  // m3：重新評估之判定於所有行動前計算（共用函式），使 needCxr 於任何行動皆反映中斷長度
  const rv = ltbiReevaluation({ lastDoseDate: i.lastDoseDate, resumeDate: i.resumeDate, reevaluatedAfterGap: i.reevaluatedAfterGap, reevaluationCxrDate: i.reevaluationCxrDate, startDate: i.startDate, dosesTaken: i.dosesTaken, regimenId: info.id });
  const gapInfo = (o) => { o.reevaluation = { required: rv.required, satisfied: rv.satisfied, message: rv.message }; if (rv.required !== false) { o.needCxr = rv.required === 'unknown' ? 'unknown' : true; if (!rv.satisfied) { if (rv.required === true) alerts.push(alert('danger', 'LTBI_CXR', '中斷超過 1 個月：轉換或重新治療前須排除活動性結核病', rv.message, C10('10.4.4-1、10.4.4-5'))); else alerts.push(alert('warning', 'LTBI_GAP_UNKNOWN', '未提供最後服藥日：未能判定中斷是否超過 1 個月', rv.message, C10('10.4.4-1、10.4.4-5'))); } } };
  const retreatTargets = () => (regimenCheck ? regimenCheck.eligibleAlternatives : (lookup(TABLE_10_3_TARGETS, idxDst) || [])).map((id) => ({ regimenId: id, doses: LTBI_REGIMENS[id].doses }));
  // m1b：開始日已過而已服劑次為 0 → 療程尚未實際開始：以接續日為新療程之開始日（完治期限自該日起算），開始前須有 1 個月內之胸部 X 光（10.4.4-1）
  if (i.dosesTaken === 0 && diffDays(i.startDate, i.resumeDate) > 0 && !ineffective && !(regimenCheck && (!regimenCheck.eligible || regimenCheck.needsArtSpecification))) {
    out.action = 'start_new_course'; out.newStartDate = i.resumeDate; out.deadlineDate = addDays(i.resumeDate, info.deadlineDays - 1); out.projectedEndDate = addDays(i.resumeDate, (info.doses - 1) * info.intervalDays);
    out.needCxr = true; out.schedulable = true; out.courseType = 'new';
    out.actionLabel = `尚未服用任何劑次：視為尚未開始之療程，以 ${i.resumeDate} 為開始日重新計算（完治期限 ${out.deadlineDate}）；開始前須有 1 個月內之胸部 X 光並排除活動性結核病`;
    fire(trace, 'LTBI-RESUME-NOT-STARTED', { regimenId: info.id, startDate: i.startDate, resumeDate: i.resumeDate }, '已服 0 劑：以接續日為新療程開始日');
    alerts.push(alert('warning', 'LTBI_NOT_STARTED', '尚未服用任何劑次：以實際開始服藥日為療程開始日', `輸入之開始日為 ${i.startDate}，但已服劑次為 0：完治期限係自「開始治療日」起算（表 10-5），故以實際開始服藥日（${i.resumeDate}）重新計算，原開始日不採計。10.4.4-1：治療前須進行身體檢查、評估與 1 個月內的胸部 X 光以排除活動性結核病；距先前評估已超過 1 個月者請重新檢查。`, C10('10.4.4-1、表 10-5')));
    unchecked();
    return out;
  }
  // m2：療程進行中而指標個案之藥敏使原處方無效（不需病人資料即可判定）→ 轉換處方並重新治療完整療程（表 10-3、10.4.4-4）
  if (remaining > 0 && ineffective) {
    const targets = retreatTargets();
    out.action = 'switch_regimen'; out.fullCourse = true; out.switchTo = targets.map((t) => t.regimenId); out.retreatWith = targets; out.useFunction = 'ltbiSwitch';
    out.schedulable = false; out.blockedBy = 'LTBI_INDEX_RESISTANT'; out.projectedEndDate = null;
    out.actionLabel = `指標個案藥敏為「${INDEX_DST[idxDst]}」，${info.id} 對此無效：不可接續或重啟原處方，已服劑次不採計；請依指標個案藥敏轉換處方並治療完整療程（${targets.map((t) => `${t.regimenId} ${t.doses} 劑次`).join('、') || '無適用處方，請轉介 TMTC／專家'}）`;
    out.alerts = alerts.filter((a) => a.code !== 'LTBI_REGIMEN_INELIGIBLE'); alerts.length = 0; alerts.push(...out.alerts); out.alerts = alerts;
    fire(trace, 'LTBI-RESUME-SWITCH', { regimenId: info.id, indexDst: idxDst, alternatives: out.switchTo, fullCourse: true }, '指標個案抗藥：轉換處方並重新治療完整療程');
    gapInfo(out);
    alerts.push(alert('danger', 'LTBI_RETREAT_INDEX_RESISTANT', '原處方對指標個案之抗藥菌無效：請依指標藥敏轉換處方並治療完整療程', `10.4.4-4：接觸者於 LTBI 治療期間或已完成 LTBI 治療後，發現指標個案藥敏具抗藥性，請依指標個案藥敏情形重新治療（RMP 單一抗藥轉為 6H 或 9H；INH 單一抗藥轉為 4R；MDR-TB 接觸者轉介 TMTC，評估指標若非 FQ 抗藥可使用 6FQ/9FQ）。表 10-3：指標個案對原治療處方抗藥時，不採計已服用之比例。${targets.length ? `可用之處方：${targets.map((t) => `${t.regimenId}（完整 ${t.doses} 劑次）`).join('、')}${regimenCheck ? '' : '（未提供病人資料，尚未檢核年齡、懷孕與交互作用）'}` : '依輸入條件無適用處方，請轉介 TMTC／專家'}。中斷超過 1 個月者，轉換前須重新評估排除活動性結核病。`, C10('10.4.4-4、表 10-3')));
    unchecked();
    return out;
  }
  if (remaining === 0 && ineffective) {
    // L2（10.4.4-4）：已完成治療後發現指標個案對該處方所倚賴之藥物抗藥 → 依指標個案藥敏重新治療完整療程（表 10-3）
    const targets = retreatTargets();
    out.action = 'retreat_full_course'; out.retreatWith = targets; out.schedulable = false; out.blockedBy = 'LTBI_INDEX_RESISTANT'; out.projectedEndDate = null;
    out.actionLabel = `已服滿劑次，但指標個案藥敏為「${INDEX_DST[idxDst]}」，${info.id} 對此無效：請依指標個案藥敏重新治療完整療程（${targets.map((t) => `${t.regimenId} ${t.doses} 劑次`).join('、') || (idxDst === 'mdr_fq_r' ? '無適用處方，請轉介 TMTC' : '請轉介專家')}）`;
    fire(trace, 'LTBI-RESUME-RETREAT', { regimenId: info.id, indexDst: idxDst, targets: targets.map((t) => t.regimenId) }, '已完成之處方對指標個案之抗藥菌無效：重新治療完整療程');
    alerts.push(alert('danger', 'LTBI_RETREAT_INDEX_RESISTANT', '已完成之處方對指標個案之抗藥菌無效：請依指標藥敏重新治療', `10.4.4-4：接觸者於 LTBI 治療期間或已完成 LTBI 治療後，發現指標個案藥敏具抗藥性，請依指標個案藥敏情形重新治療，以確保治療效果（RMP 單一抗藥轉為 6H 或 9H；INH 單一抗藥轉為 4R；MDR-TB 接觸者轉介 TMTC 評估 6FQ/9FQ）。已服之 ${info.id} 不採計；${targets.length ? `依病人現況可用之處方：${targets.map((t) => `${t.regimenId}（完整 ${t.doses} 劑次）`).join('、')}${regimenCheck ? '' : '（未提供病人資料，尚未檢核年齡、懷孕與交互作用）'}` : '依輸入條件無適用處方，請轉介 TMTC／專家'}。重新治療前仍須排除活動性結核病。`, C10('10.4.4-4、表 10-3')));
    unchecked();
    return out;
  }
  if (remaining === 0) {
    out.action = 'completed'; out.actionLabel = '已服滿療程劑次'; out.projectedEndDate = i.lastDoseDate || null;
    if (regimenCheck && (!regimenCheck.eligible || regimenCheck.needsArtSpecification)) { // 完成後之適用性變更（非指標抗藥）：不影響「已服滿」之事實，僅提示需檢視之事項
      out.reviewNeeded = true;
      alerts.push(alert('warning', 'LTBI_COMPLETED_REVIEW', `療程已服滿；依目前輸入 ${info.id} ${regimenCheck.eligible ? '與併用之抗愛滋病毒藥物之相容性未能判定' : '已不在此病人之適用處方內'}`, `${regimenCheck.eligible ? '僅輸入抗愛滋病毒藥物之類別，無法判定治療期間是否有交互作用' : regimenCheck.reasons.join('；')}。療程已服滿，無需接續；若上述情形於治療期間即已存在（例如併用之抗愛滋病毒藥物會受 rifamycin 影響、治療中懷孕），請由診治醫師檢視治療期間之安全性與療效（如病毒量），是否需其他處置由醫師判斷。`, C10('10.4.3、表 10-3')));
    }
    const late = i.lastDoseDate ? diffDays(deadlineDate, i.lastDoseDate) > 0 : null;
    out.withinDeadline = late == null ? null : !late;
    fire(trace, 'LTBI-RESUME-COMPLETED', { dosesTaken: i.dosesTaken, totalDoses: info.doses, lastDoseDate: i.lastDoseDate || null, deadlineDate }, late ? '已服滿劑次，但超過完治期限' : '已服滿劑次');
    if (late) {
      out.completedLate = true; out.actionLabel = '已服滿劑次，但最後服藥日超過完治期限：不可逕視為完治'; // action 維持 'completed'（相容），以 completedLate／withinDeadline:false 區分； // I5：危險警示不得伴隨令人安心之行動／文字
      fire(trace, 'LTBI-RESUME-LATE', { lastDoseDate: i.lastDoseDate, deadlineDate }, '超過完治期限：不可逕視為完治');
      alerts.push(alert('danger', 'LTBI_COMPLETED_LATE', '已服滿劑次，但最後服藥日超過完治期限', `${info.id} 應於開始治療後 ${info.deadlineDays} 天內（${deadlineDate} 前）服滿 ${info.doses} 劑次；最後服藥日為 ${i.lastDoseDate}，已超過期限。依 10.4.4-5「無法於期限內完治者應重啟治療」，是否視為完治請與診治醫師及衛生單位確認，並重新排除活動性結核病。`, C10('10.4.4-5、表 10-5')));
    } else if (late === false) alerts.push(alert('success', 'LTBI_COMPLETED', '已於完治期限內服滿療程', `已服滿 ${info.doses} 劑次（完治期限 ${deadlineDate}）。`, C10('表 10-5')));
    else alerts.push(alert('info', 'LTBI_COMPLETED_UNVERIFIED', '已服滿劑次；未提供最後服藥日', `請確認最後一劑是否在完治期限 ${deadlineDate} 之前。`, C10('表 10-5')));
    unchecked();
    return out;
  }
  const projected = addDays(i.resumeDate, (remaining - 1) * info.intervalDays);
  const can = diffDays(projected, deadlineDate) >= 0;
  if (can) {
    out.action = 'continue'; out.actionLabel = '可於完治期限內完成：接續完成原療程';
    out.projectedEndDate = projected; out.slackDays = diffDays(projected, deadlineDate);
    fire(trace, 'LTBI-RESUME-CONTINUE', { regimenId: info.id, remaining, resumeDate: i.resumeDate, projectedEndDate: projected, deadlineDate }, `接續服滿剩餘 ${remaining} 劑次`);
    alerts.push(alert('success', 'LTBI_CONTINUE', '接續完成原療程', `剩餘 ${remaining} 劑次，若自 ${i.resumeDate} 起不再中斷，預計 ${projected} 完成（完治期限 ${deadlineDate}，餘裕 ${out.slackDays} 天）。`, C10('10.4.4-5')));
  } else {
    out.action = 'restart'; out.actionLabel = '無法於完治期限內完成：應重啟治療';
    out.restart = { startDate: i.resumeDate, doses: info.doses, projectedEndDate: addDays(i.resumeDate, (info.doses - 1) * info.intervalDays), deadlineDate: addDays(i.resumeDate, info.deadlineDays - 1) };
    out.projectedEndDate = out.restart.projectedEndDate;
    fire(trace, 'LTBI-RESUME-RESTART', { regimenId: info.id, remaining, resumeDate: i.resumeDate, projectedEndDate: projected, deadlineDate }, `重啟治療：自 ${i.resumeDate} 起重新服滿 ${info.doses} 劑次`);
    alerts.push(alert('warning', 'LTBI_RESTART', '應重啟治療', `即使自 ${i.resumeDate} 起不再中斷，也需至 ${projected} 才能服滿，已超過完治期限 ${deadlineDate}；應重啟治療（重新計算完整療程 ${info.doses} 劑次）。亦可與醫師討論轉換處方。`, C10('10.4.4-5、表 10-5')));
  }

  out.reevaluation = { required: rv.required, satisfied: rv.satisfied, message: rv.message };
  if (rv.required !== false) {
    out.needCxr = rv.required === 'unknown' ? 'unknown' : true;
    if (rv.required === true) fire(trace, 'LTBI-RESUME-CXR', { gapDays, reevaluatedAfterGap: i.reevaluatedAfterGap === true, reevaluationCxrDate: i.reevaluationCxrDate || null }, rv.satisfied ? '中斷超過 1 個月：已完成中斷後之重新評估' : '中斷超過 1 個月：再做胸部 X 光及臨床評估');
    if (rv.satisfied) {
      alerts.push(alert('info', 'LTBI_REEVALUATED', '已完成中斷後之重新評估', rv.message, C10('10.4.4-1、10.4.4-5')));
    } else {
      // 10.4.4-1、10.4.4-5：先重新評估排除活動性結核病，通過後才可接續／重啟；行動不得為單純之「接續」，亦不可排程
      out.actionAfterEvaluation = out.action;
      out.action = out.action === 'restart' ? 'reevaluate_then_restart' : 'reevaluate_then_continue';
      out.actionLabel = `${rv.required === 'unknown' ? '未提供最後服藥日（無法判定中斷是否超過 1 個月）' : '中斷超過 1 個月'}：先重新評估（身體檢查、臨床評估與 1 個月內胸部 X 光）排除活動性結核病，通過後再${out.actionAfterEvaluation === 'restart' ? '重啟治療' : '接續完成原療程'}`;
      out.schedulable = false; out.blockedBy = 'REEVALUATION_AFTER_GAP_REQUIRED';
      for (const a of alerts) if (a.code === 'LTBI_CONTINUE') { a.level = 'info'; a.code = 'LTBI_CONTINUE_CONDITIONAL'; a.title = '重新評估通過後：可接續完成原療程'; }
      if (rv.required === true) alerts.push(alert('danger', 'LTBI_CXR', '中斷超過 1 個月：接續前須排除活動性結核病', rv.message, C10('10.4.4-1、10.4.4-5')));
      else alerts.push(alert('warning', 'LTBI_GAP_UNKNOWN', '未提供最後服藥日：未能檢核劑次與日期之合理性', `無最後服藥日，無法確認已服劑次是否與日期相符，亦無法判斷中斷是否超過 1 個月。${rv.message}`, C10('10.4.4-5')));
    }
  }
  // M2：原處方已不適用於此病人 → 行動為「轉換處方」，不得為接續／重啟，亦不得帶有成功訊息
  if (regimenCheck && !regimenCheck.eligible && !regimenCheck.needsArtSpecification) {
    out.actionIfEligible = out.actionAfterEvaluation || out.action;
    out.action = 'switch_regimen';
    out.switchTo = regimenCheck.eligibleAlternatives; out.useFunction = 'ltbiSwitch';
    out.actionLabel = `${info.id} 目前不適用於此病人：不可接續或重啟原處方，請轉換處方（${regimenCheck.eligibleAlternatives.join('、') || '無適用處方，請轉介專家'}；剩餘療程以「處方轉換」試算，依已服用比例計算）${out.needCxr === true && !rv.satisfied ? '；且中斷超過 1 個月，轉換前須先重新評估排除活動性結核病' : ''}`;
    out.schedulable = false; out.blockedBy = out.blockedBy || 'LTBI_REGIMEN_INELIGIBLE';
    out.alerts = alerts.filter((a) => !['LTBI_CONTINUE', 'LTBI_RESTART'].includes(a.code));
    delete out.restart; out.projectedEndDate = null; delete out.slackDays;
    fire(trace, 'LTBI-RESUME-SWITCH', { regimenId: info.id, reasons: regimenCheck.reasons, alternatives: regimenCheck.eligibleAlternatives }, '原處方不適用：轉換處方');
  }
  // M5：僅輸入 ART 類別而原處方含 rifamycin → 與處方建議相同，指定藥物前不得接續
  if (regimenCheck && regimenCheck.needsArtSpecification && out.action !== 'switch_regimen') {
    out.actionAfterSpecification = out.action;
    out.action = 'specify_art_first';
    out.actionLabel = `請先指定病人使用之抗愛滋病毒藥物：${info.id} 含 rifamycin，是否可併用取決於實際之 ART 藥物；指定前不可接續或重啟`;
    out.schedulable = false; out.blockedBy = out.blockedBy || 'LTBI_ART_UNSPECIFIED';
    for (const a of alerts) if (a.code === 'LTBI_CONTINUE' || a.code === 'LTBI_CONTINUE_CONDITIONAL') { a.level = 'info'; a.code = 'LTBI_CONTINUE_CONDITIONAL'; a.title = '指定 ART 藥物並確認可併用後：可接續完成原療程'; }
  }
  if (out.schedulable === undefined) out.schedulable = true;
  unchecked();
  return out;
}

/** 處方轉換：按已服用比例接續（10.4.4-3）；指標對原處方抗藥則重新計算（表 10-3） */
export function ltbiSwitch(input) {
  const i = input || {};
  const from = lookup(LTBI_REGIMENS, i.fromId), to = lookup(LTBI_REGIMENS, i.toId);
  const errors = [];
  if (!from) errors.push({ field: 'fromId', code: 'INVALID_INPUT', message: '未知的原處方' });
  if (!to) errors.push({ field: 'toId', code: 'INVALID_INPUT', message: '未知的新處方' });
  if (from && (!Number.isInteger(i.dosesTaken) || i.dosesTaken < 0 || i.dosesTaken > from.doses)) errors.push({ field: 'dosesTaken', code: 'INVALID_INPUT', message: `已服劑次需介於 0–${from.doses}` });
  if (from && to && from.id === to.id) errors.push({ field: 'toId', code: 'INVALID_INPUT', message: '新舊處方相同' });
  if (errors.length) return failure(errors);
  let targetCheck = null;
  if (i.patient != null) {
    const r = recommendLtbi(i.patient, i.ctx);
    if (!r.ok) return failure(r.errors);
    const reg = r.regimens.find((x) => x.id === to.id);
    targetCheck = { eligible: reg.eligible, reasons: reg.reasons, cautions: reg.cautions, drugs: reg.drugs, eligibleAlternatives: r.regimens.filter((x) => x.eligible).map((x) => x.id) };
    if (!reg.eligible && !reg.needsArtSpecification) {
      const tr = [];
      fire(tr, 'LTBI-SWITCH-INELIGIBLE', { toId: to.id, reasons: reg.reasons }, '目標處方不適用於此病人：不可轉換');
      return { ...failure([{ field: 'toId', code: 'INELIGIBLE_TARGET', message: `${to.id} 不適用於此病人：${reg.reasons.join('；')}` }]), targetCheck, trace: tr };
    }
  }
  const trace = [], alerts = [];
  if (i.patient != null) { const r0 = recommendLtbi(i.patient, i.ctx); alerts.push(...regimenAlertsFrom(r0, r0.regimens.find((x) => x.id === to.id))); }
  // 各處方所倚賴之藥物；指標個案對其中任一抗藥則原處方視為無效（表 10-3）
  const idx = i.ctx && typeof i.ctx === 'object' ? i.ctx.indexDst : null;
  const resisted = lookup(RESISTED, idx) || [];
  let needsArt = false;
  if (i.patient != null) { const r1 = recommendLtbi(i.patient, i.ctx); const g1 = r1.regimens.find((x) => x.id === to.id); needsArt = g1.needsArtSpecification === true; }
  const fromIneffective = RELIES[from.id].some((x) => resisted.includes(x));
  if (resisted.length && RELIES[to.id].some((x) => resisted.includes(x))) {
    fire(trace, 'LTBI-SWITCH-INELIGIBLE', { toId: to.id, indexDst: idx }, '新處方倚賴指標個案抗藥之藥物：不可轉換');
    return { ...failure([{ field: 'toId', code: 'INELIGIBLE_TARGET', message: `指標個案藥敏為「${INDEX_DST[idx]}」，${to.id} 倚賴其抗藥之藥物，不可作為轉換目標（表 10-3）` }]), targetCheck, trace };
  }
  if (i.indexResistantToOriginal && !resisted.length && RELIES[to.id].some((x) => RELIES[from.id].includes(x))) {
    fire(trace, 'LTBI-SWITCH-INELIGIBLE', { fromId: from.id, toId: to.id, indexResistantToOriginal: true }, '新舊處方含相同藥物且未指明抗藥藥物：不可轉換');
    return { ...failure([{ field: 'toId', code: 'INELIGIBLE_TARGET', message: `已註記指標個案對原處方（${from.id}）抗藥，而 ${to.id} 與原處方含相同藥物；請提供指標個案之藥敏結果，或改選不含該藥之處方（表 10-3）` }]), targetCheck, trace };
  }
  let remaining, proportion = i.dosesTaken / from.doses;
  if (i.indexResistantToOriginal || fromIneffective) {
    remaining = to.doses; proportion = 0;
    fire(trace, 'LTBI-SWITCH-RESIST', { fromId: from.id, toId: to.id }, `指標個案對原處方抗藥：改處方後重新治療完整療程 ${to.doses} 劑次`);
    alerts.push(alert('warning', 'SWITCH_RESIST', '重新計算療程', `指標個案對原治療處方抗藥${fromIneffective ? `（指標藥敏：${INDEX_DST[idx]}；${from.id} 倚賴其抗藥之藥物）` : ''}時，不採計已服用比例；改處方後需完成完整療程。`, C10('表 10-3、10.4.4-3、10.4.4-4')));
  } else {
    remaining = Math.max(0, Math.ceil((1 - proportion) * to.doses - 1e-9)) + 0;
    fire(trace, 'LTBI-SWITCH-PROP', { fromId: from.id, dosesTaken: i.dosesTaken, fromTotal: from.doses, toId: to.id, toTotal: to.doses }, `已完成 ${round1(proportion * 100)}%；新處方需再服 ${remaining} 劑次`);
    alerts.push(alert('info', 'SWITCH_PROP', '按已服用比例接續', `原處方已服 ${i.dosesTaken}/${from.doses}（${round1(proportion * 100)}%）；轉換後 ${to.id} 需再服 ${remaining}/${to.doses} 劑次（無條件進位，儘可能不要短少）。正式完治天數請以疾管署「LTBI 轉換處方試算表」或結核病追蹤管理系統試算為準。`, C10('10.4.4-3')));
  }
  if (targetCheck == null) alerts.push(alert('info', 'SWITCH_UNCHECKED', '未檢核新處方是否適用於此病人', '未提供病人資料：請另行確認新處方之年齡、懷孕、指標個案藥敏及藥物交互作用限制（可傳入 patient 與 ctx 由本工具檢核）。', C10('10.4.3')));
  // L1：轉換後之處方亦須通過中斷後重新評估之判定（與 ltbiResume、排程守門共用 ltbiReevaluation()）；未提供日期者視為無法判定
  const rv = i.resumeDate == null ? { required: 'unknown', satisfied: false, gapDays: null, maxGapDays: null, errors: [], message: '未提供原處方之最後服藥日與新處方之開始日，無法判定中斷是否超過 1 個月：中斷超過 1 個月者，轉換前須再做身體檢查、臨床評估與 1 個月內的胸部 X 光以排除活動性結核病（10.4.4-1、10.4.4-5）。' } : ltbiReevaluation({ lastDoseDate: i.lastDoseDate, resumeDate: i.resumeDate, reevaluatedAfterGap: i.reevaluatedAfterGap, reevaluationCxrDate: i.reevaluationCxrDate, courseType: 'switch', ...(isIsoDate(i.startDate) ? { startDate: i.startDate, dosesTaken: i.dosesTaken, regimenId: from.id } : {}) }); // m4
  if (rv.errors.length) return { ...failure(rv.errors), targetCheck, trace };
  let schedulable = true, blockedBy = null;
  if (rv.required !== false && !rv.satisfied) {
    schedulable = false; blockedBy = 'REEVALUATION_AFTER_GAP_REQUIRED';
    if (rv.required === true) { fire(trace, 'LTBI-RESUME-CXR', { gapDays: rv.gapDays, context: 'switch' }, '中斷超過 1 個月：轉換前須重新評估'); alerts.push(alert('danger', 'LTBI_CXR', '中斷超過 1 個月：轉換處方前須排除活動性結核病', rv.message, C10('10.4.4-1、10.4.4-5'))); }
    else alerts.push(alert('warning', 'SWITCH_GAP_UNKNOWN', '未能判定中斷是否超過 1 個月', rv.message, C10('10.4.4-1、10.4.4-5')));
  } else if (rv.required !== false) alerts.push(alert('info', 'LTBI_REEVALUATED', '已完成中斷後之重新評估', rv.message, C10('10.4.4-1、10.4.4-5')));
  if (needsArt) { schedulable = false; blockedBy = blockedBy || 'LTBI_ART_UNSPECIFIED'; } // n1：指定 ART 藥物前不可排程
  // 完治期限：指引未訂轉換後之期限（TOOL 之處理與排程一致）
  const deadline = { applies: false, source: 'TOOL', note: '10.4.4-3 僅規定轉換後按已服用比例接續服滿該處方之療程，完治天數以疾管署「LTBI 轉換處方試算表」或結核病追蹤管理系統試算；表 10-5 之完治期限係就單一處方而言，指引未另訂轉換後之完治期限。本工具之排程對轉換後之療程不判定是否逾期（工具之處理），請以試算表之結果為準。' };
  alerts.push(alert('info', 'SWITCH_DEADLINE', '轉換處方後之完治期限：請以疾管署試算表為準', deadline.note, C10('10.4.4-3、表 10-5'), 'TOOL'));
  return { ok: true, targetCheck, fromId: from.id, toId: to.id, proportionCompleted: Math.round(proportion * 1000) / 1000, remainingDoses: remaining, toTotalDoses: to.doses, frequency: to.frequency, reevaluation: { required: rv.required, satisfied: rv.satisfied, gapDays: rv.gapDays, message: rv.message }, schedulable, blockedBy, deadline, limitations: [...LTBI_LIMITATIONS], alerts, trace, cite: C10('10.4.4-3') };
}

/** 已接受含 RMP+PZA ≥2 個月或 INH+RMP ≥3 個月者，等同完成 LTBI 治療（10.4.4-7） */
export function tbTreatmentEquivalent(input) {
  const i = input || {};
  if (!['RZ', 'HR'].includes(i.combination) || !isNum(i.months) || i.months < 0) return failure([{ field: 'combination', code: 'INVALID_INPUT', message: "combination 需為 'RZ'（含 RMP+PZA）或 'HR'（INH+RMP），months 為已治療月數" }]);
  const need = i.combination === 'RZ' ? 2 : 3;
  const eq = i.months >= need;
  const trace = [];
  fire(trace, 'LTBI-TB-EQUIV', { combination: i.combination, months: i.months }, eq ? '等同已完成 LTBI 治療' : '未達等同完成之標準');
  return {
    ok: true, equivalent: eq, requiredMonths: need,
    detail: eq ? '結核病診斷未確定前已接受足夠之含 rifampin 處方，等同於已完成 LTBI 治療；於排除活動性結核病後，不需再重複 LTBI 治療。' : `尚未達標準（含 RMP+PZA 處方需 ≥2 個月，或 INH+RMP 處方需 ≥3 個月）；排除活動性結核病後仍需評估 LTBI 治療。`,
    alerts: [], trace, cite: C10('10.4.4-7'),
  };
}

/** 表 8-4 嬰幼兒（未滿 2 歲）接觸者之處置 */
export function infantContactPlan(input) {
  const i = input || {};
  if (!isNum(i.ageDaysAtExposure) || i.ageDaysAtExposure < 0 || i.ageDaysAtExposure > 730) return failure([{ field: 'ageDaysAtExposure', code: 'INVALID_INPUT', message: '暴露時日齡需介於 0–730 天（未滿 2 歲）' }]);
  if (typeof i.bcgVaccinated !== 'boolean') return failure([{ field: 'bcgVaccinated', code: 'NEEDS_INPUT', message: '請輸入是否已接種卡介苗（true/false）；表 8-4 之 TST 判讀標準與 BCG 建議取決於此，不可預設' }], { needsInput: ['bcgVaccinated'] });
  const trace = [], steps = [], alerts = [];
  const bcg = i.bcgVaccinated;
  if (i.ageDaysAtExposure <= 30) {
    fire(trace, 'LTBI-INFANT-NEWBORN', { ageDaysAtExposure: i.ageDaysAtExposure, bcgVaccinated: bcg }, '無須 TST，排除結核病後完成預防性治療');
    steps.push('無須執行 TST（避免偽陰性）。');
    steps.push('胸部 X 光正常並排除結核病後，完成預防性治療（prophylaxis）。');
    steps.push(bcg ? '已接種 BCG：無須再執行 TST/BCG。' : '未接種 BCG：完成預防性治療後儘早執行 TST；TST ≥5 mm 無須接種 BCG，<5 mm 於完成預防性治療後儘早接種 BCG。');
    return { ok: true, group: 'newborn', action: 'complete_prophylaxis', steps, alerts, trace, cite: cite('第八章', '表 8-4、8.5') };
  }
  const cutoff = bcg && !i.immunocompromised ? 10 : 5;
  let action = 'tst_first';
  steps.push(`暴露後儘速執行 TST，最晚於 1 個月內完成；陽性判讀標準 ${cutoff} mm（${bcg ? '已接種 BCG' : '未接種 BCG'}${i.immunocompromised ? '、免疫不全' : ''}）。`);
  if (isNum(i.tst1Mm)) {
    if (i.tst1Mm >= cutoff) { action = 'complete_ltbi'; steps.push(`第 1 次 TST ${i.tst1Mm} mm（陽性）：胸部 X 光正常時應完成 LTBI 治療。`); }
    else if (i.tst1AfterExposureEnd8w) { action = 'stop'; steps.push(`第 1 次 TST ${i.tst1Mm} mm（陰性）且執行時已與指標個案終止有效暴露滿 8 週：無須第 2 次 TST，不需治療。`); if (!bcg) steps.push('未接種 BCG 且 TST <5 mm：儘早接種 BCG（表 8-4：TST <5 mm 者於停止治療後儘早接種）。'); }
    else if (isNum(i.tst2Mm)) {
      if (i.tst2Mm >= cutoff) { action = 'complete_ltbi'; steps.push(`第 2 次 TST ${i.tst2Mm} mm（陽性）：繼續完成 LTBI 治療。`); }
      else { action = 'stop'; steps.push(`第 2 次 TST ${i.tst2Mm} mm（陰性）：停止治療。${bcg ? '' : '未接種 BCG 者於停止治療後儘早接種 BCG。'}`); }
    } else { action = 'prophylaxis_then_tst2'; steps.push(`第 1 次 TST ${i.tst1Mm} mm（陰性）：先進行預防性治療；與第 1 次 TST 間隔 8 週後（終止有效暴露滿 8 週）執行第 2 次 TST，≥${cutoff} mm 繼續完成 LTBI 治療，否則停止治療。`); }
  }
  fire(trace, 'LTBI-INFANT-TST', { ageDaysAtExposure: i.ageDaysAtExposure, bcgVaccinated: bcg, tst1Mm: i.tst1Mm ?? null, tst2Mm: i.tst2Mm ?? null, cutoff }, action);
  return { ok: true, group: 'infant', cutoffMm: cutoff, action, steps, alerts, trace, cite: cite('第八章', '表 8-4') };
}
