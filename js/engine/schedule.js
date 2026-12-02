// 用藥時程精算：逐劑排程、中斷順延、追蹤檢查事件（4.2、5.1.2、5.1.3、表 10-5）
import { LTBI_REGIMENS, ltbiReevaluation, ltbiSwitch } from './ltbi.js';
import { RULES } from './rules.js';
import { FREQ_LABEL } from './drugs.js';
import { failure, fire, alert, cite, isIsoDate, addDays, addMonths, diffDays, weekday, toEpochDay, DAYS_PER_MONTH, round1, lookup } from './util.js';

const MAX_DAYS = 365 * 8;
const FREQS = ['daily', 'tiw', 'weekly'];

function mergeRanges(ranges) {
  const r = ranges.map((x) => [toEpochDay(x.from), toEpochDay(x.to)]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const x of r) {
    if (out.length && x[0] <= out[out.length - 1][1] + 1) out[out.length - 1][1] = Math.max(out[out.length - 1][1], x[1]);
    else out.push([...x]);
  }
  return out;
}

/**
 * 逐劑排程。
 * @param {{startDate:string, phases:Array<{id,label,doses:number,frequency?:'daily'|'tiw'|'weekly',weekdays?:number[]}>,
 *          interruptions?:Array<{from:string,to:string,reason?:string}>, asOf?:string}} input
 *   weekdays：0=週日…6=週六；tiw 預設 [1,3,5]；weekly 預設為該階段首日之星期。
 *   interruptions：未服藥之日期區間（含頭尾）。
 */
export function buildSchedule(input) {
  let i = input && typeof input === 'object' ? input : {};
  const errors = [];
  // I2：可直接傳入 regimen（＋durationChoice、selection），由 phasesFromRegimen 套用排程守門
  if (i.regimen != null && i.phases == null) i = { ...i, phases: phasesFromRegimen(i.regimen, i.durationChoice || 'min', i.selection) };
  const gate = Array.isArray(i.phases) && i.phases.blocked === true && Array.isArray(i.phases.errors) ? i.phases.errors : null;
  if (gate && gate.length) {
    const fl = failure(gate.map((g) => ({ ...g })), { phases: [], blocked: true });
    fl.alerts = [alert('danger', 'NOT_SCHEDULABLE', '此處方不可直接排入行事曆', gate.map((g) => g.message).join('；') + '。', RULES['SCHED-GATE'].cite, 'TOOL')];
    fire(fl.trace, 'SCHED-GATE', { blocked: gate.map((g) => g.code) }, '不可排程');
    return fl;
  }
  const hd = i.hemodialysis === true || (Array.isArray(i.phases) && i.phases.hemodialysis === true) || (Array.isArray(i.dialysisWeekdays) && i.dialysisWeekdays.length > 0);
  const hdDays = Array.isArray(i.dialysisWeekdays) && i.dialysisWeekdays.length > 0 && i.dialysisWeekdays.length <= 7 && i.dialysisWeekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ? [...new Set(i.dialysisWeekdays)].sort() : null;
  if (i.dialysisWeekdays != null && !hdDays) errors.push({ field: 'dialysisWeekdays', code: 'INVALID_INPUT', message: 'dialysisWeekdays 需為 0–6（週日＝0）之整數陣列' });
  const partial = Array.isArray(i.phases) && i.phases.partial === true;
  const pendingDrugs = Array.isArray(i.phases) && Array.isArray(i.phases.pendingDrugs) ? i.phases.pendingDrugs.filter((x) => x && typeof x.drug === 'string' && typeof x.name === 'string') : [];
  const pendingPhases = Array.isArray(i.phases) && Array.isArray(i.phases.pendingPhases) ? i.phases.pendingPhases.filter((x) => typeof x === 'string') : [];
  const excluded = Array.isArray(i.phases) && Array.isArray(i.phases.excluded) ? i.phases.excluded : [];
  if (!isIsoDate(i.startDate)) errors.push({ field: 'startDate', code: 'INVALID_INPUT', message: '開始日期格式需為 YYYY-MM-DD' });
  if (!Array.isArray(i.phases) || !i.phases.length) errors.push({ field: 'phases', code: 'INVALID_INPUT', message: '至少需要一個治療階段' });
  else i.phases.forEach((ph, k) => {
    if (!ph || typeof ph !== 'object') { errors.push({ field: `phases[${k}]`, code: 'INVALID_INPUT', message: '階段資料格式錯誤' }); return; }
    if (!Number.isInteger(ph.doses) || ph.doses < 1 || ph.doses > 1000) errors.push({ field: `phases[${k}].doses`, code: 'INVALID_INPUT', message: '劑次需為 1–1000 之整數' });
    const f = ph.frequency || 'daily';
    if (!FREQS.includes(f)) errors.push({ field: `phases[${k}].frequency`, code: 'INVALID_INPUT', message: '頻率需為 daily / tiw / weekly' });
    if (ph.weekdays != null && (!Array.isArray(ph.weekdays) || !ph.weekdays.length || ph.weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))) errors.push({ field: `phases[${k}].weekdays`, code: 'INVALID_INPUT', message: 'weekdays 需為 0–6 之整數陣列' });
    if (f === 'tiw' && ph.weekdays && new Set(ph.weekdays).size !== 3) errors.push({ field: `phases[${k}].weekdays`, code: 'INVALID_INPUT', message: '每週 3 次需指定 3 個不同的星期' });
  });
  const ints = Array.isArray(i.interruptions) ? i.interruptions : [];
  ints.forEach((x, k) => {
    if (!x || !isIsoDate(x.from) || !isIsoDate(x.to)) errors.push({ field: `interruptions[${k}]`, code: 'INVALID_INPUT', message: '中斷區間需有 from、to（YYYY-MM-DD）' });
    else if (diffDays(x.from, x.to) < 0) errors.push({ field: `interruptions[${k}]`, code: 'INVALID_INPUT', message: '中斷區間結束日不可早於起始日' });
  });
  if (i.asOf != null && !isIsoDate(i.asOf)) errors.push({ field: 'asOf', code: 'INVALID_INPUT', message: 'asOf 格式需為 YYYY-MM-DD' });
  const ltbiPhase = Array.isArray(i.phases) ? i.phases.find((ph) => ph && ph.ltbiRegimenId && lookup(LTBI_REGIMENS, ph.ltbiRegimenId)) : null;
  if (ltbiPhase && ltbiPhase.dosesAlreadyTaken > 0 && !isIsoDate(i.ltbiStartDate) && ltbiPhase.courseType !== 'switch' && i.ltbiCourseType !== 'switch') errors.push({ field: 'ltbiStartDate', code: 'NEEDS_INPUT', message: '已服過部分劑次之 LTBI 接續排程，須提供原始第一次服藥日，才能依表 10-5 計算完治期限' });
  if (ltbiPhase && isIsoDate(i.ltbiStartDate) && isIsoDate(i.startDate) && diffDays(i.ltbiStartDate, i.startDate) < 0) errors.push({ field: 'ltbiStartDate', code: 'INVALID_INPUT', message: '原始第一次服藥日不可晚於本次排程開始日' });
  // M6：LTBI 排程須經 phasesFromLtbiRecommendation() 守門；否則須明示 ltbiManual:true（手動模式：不含藥物／劑量文字並附聲明）
  const ltbiGated = !!ltbiPhase && ltbiPhase.gate === LTBI_GATE;
  const ltbiManual = !!ltbiPhase && !ltbiGated && i.ltbiManual === true;
  if (ltbiPhase && !ltbiGated && !ltbiManual) errors.push({ field: 'phases', code: 'LTBI_GATE_REQUIRED', message: '潛伏結核感染治療之排程須由處方建議結果產生（以確認已排除活動性結核病、處方適用於此病人且危險警示已確認）；如確需手動排程，須明示採用手動模式，行事曆將不含藥物與劑量並附聲明' });
  // L1：LTBI 之非全新療程（已服過劑次、重啟、轉換處方）須通過與 ltbiResume 相同之 ltbiReevaluation()；不得於中斷長度不明時回報「不需重新評估」
  let ltbiRv = null, ltbiCourse = 'new', ltbiSrc = {}, ltbiPrior = {};
  if (ltbiPhase && !errors.length) {
    const takenL = Number.isInteger(ltbiPhase.dosesAlreadyTaken) && ltbiPhase.dosesAlreadyTaken > 0 ? ltbiPhase.dosesAlreadyTaken : 0;
    ltbiCourse = ['resume', 'restart', 'switch'].includes(ltbiPhase.courseType) ? ltbiPhase.courseType : ['restart', 'switch'].includes(i.ltbiCourseType) ? i.ltbiCourseType : takenL > 0 ? 'resume' : ((ltbiPhase.interruption && typeof ltbiPhase.interruption === 'object') || (i.ltbiInterruption && typeof i.ltbiInterruption === 'object') ? 'restart' : 'new'); // m-C：提供了中斷資訊即非全新療程
    if (ltbiCourse !== 'new') {
      const src = (ltbiPhase.interruption && typeof ltbiPhase.interruption === 'object' ? ltbiPhase.interruption : null) || (i.ltbiInterruption && typeof i.ltbiInterruption === 'object' ? i.ltbiInterruption : {});
      ltbiSrc = src;
      ltbiPrior = isIsoDate(src.startDate) && Number.isInteger(src.dosesTaken) ? { startDate: src.startDate, dosesTaken: src.dosesTaken, regimenId: lookup(LTBI_REGIMENS, src.regimenId) ? src.regimenId : ltbiPhase.ltbiRegimenId } : ltbiCourse === 'resume' && isIsoDate(i.ltbiStartDate) ? { startDate: i.ltbiStartDate, dosesTaken: takenL, regimenId: ltbiPhase.ltbiRegimenId } : {};
      if (src.resumeDate != null && src.resumeDate !== i.startDate) errors.push({ field: 'startDate', code: 'INVALID_INPUT', message: `中斷資訊之接續日（${String(src.resumeDate).slice(0, 10)}）與本次排程開始日（${i.startDate}）不一致：請以接續日作為排程開始日` });
      else {
        // 僅檢核輸入格式與合理性；是否需要／已完成重新評估，於排程算出「實際服藥日」後以後置條件判定（B1）
        const rv0 = ltbiReevaluation({ lastDoseDate: src.lastDoseDate ?? undefined, resumeDate: i.startDate, reevaluatedAfterGap: src.reevaluatedAfterGap === true, reevaluationCxrDate: src.reevaluationCxrDate ?? undefined, courseType: ltbiCourse, ...ltbiPrior });
        if (rv0.errors.length) errors.push(...rv0.errors);
      }
    }
  }
  if (errors.length) return failure(errors, { phases: [] });

  const trace = [], alerts = [];
  const merged = mergeRanges(ints);
  const startE = toEpochDay(i.startDate);
  const isOff = (e) => merged.some(([a, b]) => e >= a && e <= b);
  let cur = startE;
  const phases = [];
  let overflow = false;
  for (const ph of i.phases) {
    const freq = ph.frequency || 'daily';
    let wds = null;
    const pid = typeof ph.id === 'string' && ph.id ? ph.id.slice(0, 60) : `phase${phases.length + 1}`;
    const out = { id: pid, label: ltbiManual && ph.ltbiRegimenId ? `潛伏結核感染治療（${String(ph.ltbiRegimenId).slice(0, 10)}；手動排程）` : typeof ph.label === 'string' && ph.label ? ph.label.slice(0, 120) : pid, frequency: freq, plannedDoses: ph.doses, weekdays: null, startDate: null, endDate: null, doseDates: [], missedDates: [] };
    let e = cur;
    while (out.doseDates.length < ph.doses) {
      if (e - startE > MAX_DAYS) { overflow = true; break; }
      const iso = new Date(e * 86400000).toISOString().slice(0, 10);
      if (wds === null) {
        if (freq === 'tiw') wds = ph.weekdays ? [...ph.weekdays] : [1, 3, 5];
        else if (freq === 'weekly') {
          if (ph.weekdays) wds = [ph.weekdays[0]];
          else { // 以第一個可服藥日的星期為準
            if (isOff(e)) { e++; continue; }
            wds = [weekday(iso)];
          }
        } else wds = [0, 1, 2, 3, 4, 5, 6];
        out.weekdays = wds;
      }
      if (wds.includes(weekday(iso))) {
        if (isOff(e)) out.missedDates.push(iso);
        else { if (!out.startDate) out.startDate = iso; out.doseDates.push(iso); }
      }
      e++;
    }
    if (overflow) break;
    out.endDate = out.doseDates[out.doseDates.length - 1];
    cur = toEpochDay(out.endDate) + 1;
    phases.push(out);
    fire(trace, 'SCHED-PHASE', { phase: out.id, plannedDoses: ph.doses, frequency: freq }, `${out.startDate} → ${out.endDate}（${ph.doses} 劑）`);
  }
  if (overflow) {
    return failure([{ field: 'interruptions', code: 'SCHEDULE_OVERFLOW', message: '排程超過 8 年仍無法完成，請檢查中斷區間或劑次設定' }], { phases: [] });
  }
  // 各藥服藥日（S4）：階段長度不因間歇給藥而改變；每週 3 次之藥物僅於選定星期服用
  const tiwDays = Array.isArray(i.tiwWeekdays) && i.tiwWeekdays.length === 3 && i.tiwWeekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) && new Set(i.tiwWeekdays).size === 3 ? [...i.tiwWeekdays].sort() : [1, 3, 5];
  let anyIntermittent = false;
  phases.forEach((out, k) => {
    const src = i.phases[k];
    out.drugSchedules = [];
    if (!Array.isArray(src.drugs) || ltbiManual) return; // 手動（未守門）之 LTBI 排程不帶藥物與劑量
    for (const d of src.drugs) {
      if (!d || typeof d.drug !== 'string' || !d.drug) continue;
      const inter = out.frequency === 'daily' && (d.frequency === 'tiw' || d.frequency === 'biw_tiw');
      let dates = inter ? out.doseDates.filter((x) => tiwDays.includes(weekday(x))) : out.doseDates.slice();
      if (Number.isFinite(d.onlyFirstMonths)) { const lim = Math.round(d.onlyFirstMonths * DAYS_PER_MONTH); const set = new Set(out.doseDates.slice(0, lim)); dates = dates.filter((x) => set.has(x)); }
      if (inter) anyIntermittent = true;
      const mg = Number.isFinite(d.doseMg) && d.doseMg > 0 ? d.doseMg : null;
      const perDose = d.perDose === true, divided = !perDose && ['bid', 'bid_tid', 'bid_qid'].includes(d.frequency);
      const dailyTotalMg = mg == null ? null : perDose ? mg * 2 : mg;
      // 行事曆文字須完整重現給藥方式：每次劑量 × 每日次數、每週頻率
      const mkText = (m) => (perDose ? `每次 ${m} mg，每日 2 次（每日共 ${m * 2} mg）` : divided ? `每日共 ${m} mg（${d.frequency === 'bid' ? '分 2 次' : d.frequency === 'bid_tid' ? '分 2–3 次' : '分 2–4 次'}服用）` : inter ? `每次 ${m} mg，每週 3 次` : out.frequency === 'weekly' ? `每次 ${m} mg，每週 1 次` : `${m} mg`);
      // 劑量期間（如兒童 EMB 使用超過 2 個月改 15 mg/kg）：以本階段之治療日序切分
      const validPeriods = Array.isArray(d.dosePeriods) && d.dosePeriods.length > 1 && d.dosePeriods.every((q) => q && Number.isInteger(q.fromDay) && q.fromDay >= 1 && (q.toDay == null || (Number.isInteger(q.toDay) && q.toDay >= q.fromDay)) && Number.isFinite(q.doseMg) && q.doseMg > 0) ? d.dosePeriods : null;
      const periods = validPeriods ? validPeriods.map((q) => { const set = new Set(out.doseDates.slice(q.fromDay - 1, q.toDay == null ? undefined : q.toDay)); const pd = dates.filter((x) => set.has(x)); return { fromDay: q.fromDay, toDay: q.toDay ?? null, doseMg: q.doseMg, dailyTotalMg: perDose ? q.doseMg * 2 : q.doseMg, doseText: mkText(q.doseMg), note: typeof q.note === 'string' ? q.note.slice(0, 80) : '', dates: pd, startDate: pd[0] || null, endDate: pd[pd.length - 1] || null }; }).filter((q) => q.dates.length) : null;
      const doseText = mg == null ? '' : perDose ? `每次 ${mg} mg，每日 2 次（每日共 ${dailyTotalMg} mg）` : divided ? `每日共 ${mg} mg（${d.frequency === 'bid' ? '分 2 次' : d.frequency === 'bid_tid' ? '分 2–3 次' : '分 2–4 次'}服用）` : inter ? `每次 ${mg} mg，每週 3 次` : out.frequency === 'weekly' ? `每次 ${mg} mg，每週 1 次` : `${mg} mg`;
      out.drugSchedules.push({ drug: d.drug.slice(0, 40), name: (typeof d.name === 'string' && d.name ? d.name : d.drug).slice(0, 80), doseMg: mg, perDose, timesPerDay: perDose ? 2 : divided ? null : 1, divided, dailyTotalMg, dosingFrequency: typeof d.frequency === 'string' && FREQ_LABEL[d.frequency] ? d.frequency : out.frequency, doseText, ...(periods && periods.length > 1 ? { dosePeriods: periods } : {}), role: d.role === 'optional' ? 'optional' : 'core', frequency: inter ? 'tiw' : out.frequency, weekdays: inter ? tiwDays : out.weekdays, dates, administrations: dates.length });
    }
  });
  if (anyIntermittent) fire(trace, 'SCHED-DRUG-DAYS', { tiwWeekdays: tiwDays }, '每週 3 次之藥物於選定星期服用；階段治療日數不變');
  const endDate = phases[phases.length - 1].endDate;
  // 無中斷之預定完成日
  let ideal = null;
  if (merged.length) {
    const base = buildSchedule({ startDate: i.startDate, phases: i.phases });
    ideal = base.ok ? base.endDate : null;
  } else ideal = endDate;
  const allDose = phases.flatMap((p) => p.doseDates);
  const allMissed = phases.flatMap((p) => p.missedDates);
  const totalPlanned = i.phases.reduce((s, p) => s + p.doses, 0);
  const longest = merged.reduce((m, [a, b]) => Math.max(m, Math.min(b, toEpochDay(endDate)) - Math.max(a, startE) + 1), 0);
  const totalOff = merged.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, toEpochDay(endDate)) - Math.max(a, startE) + 1), 0);
  let ltbi = null;
  if (ltbiPhase) {
    const info = lookup(LTBI_REGIMENS, ltbiPhase.ltbiRegimenId);
    // 表 10-5 完治期限「自開始治療日至完成治療日」：以第一個實際服藥日起算（已服過劑次者請以 ltbiStartDate 傳入原始首次服藥日）
    const origStart = isIsoDate(i.ltbiStartDate) ? i.ltbiStartDate : (phases[0].startDate || i.startDate);
    const deadlineDate = addDays(origStart, info.deadlineDays - 1);
    let maxGap = 0, gapFrom = null, gapTo = null;
    for (let k = 1; k < allDose.length; k++) { const g = diffDays(allDose[k - 1], allDose[k]); if (g > maxGap) { maxGap = g; gapFrom = allDose[k - 1]; gapTo = allDose[k]; } }
    // 轉換處方後之療程：10.4.4-3 僅規定按已服用比例接續，完治天數以疾管署「LTBI 轉換處方試算表」為準；表 10-5 之完治期限係就單一處方而言，指引未訂轉換後之期限 → 本工具不套用（TOOL）
    const switched = ltbiCourse === 'switch';
    const valid = switched ? true : diffDays(endDate, deadlineDate) >= 0;
    // B1（10.4.4-1、10.4.4-5）：後置條件——以「實際服藥日」之完整序列判定：［先前療程之最後一劑（已知或推算）］＋本排程之每一服藥日；
    // 任兩個相鄰服藥日相距超過 1 個月者，須有涵蓋該段之重新評估紀錄（排程前之中斷：selection.interruption／ltbiInterruption；排程內：interruptions[k].reevaluation），
    // 一律以共用之 ltbiReevaluation() 判定。任何一段未涵蓋 → 不產生排程（不可匯出，亦不可以確認略過）
    const reevaluations = [];
    const refuse = (errs, gap) => failure(errs, { phases: [], valid: false, ltbi: { regimenId: info.id, needCxr: true, valid: false, unevaluatedGap: gap } });
    const recordsIn = (after, upTo) => ints.filter((x) => x && x.reevaluation && typeof x.reevaluation === 'object' && isIsoDate(x.from) && (after == null || x.from > after) && x.from <= upTo).map((x) => x.reevaluation);
    const firstDose = allDose[0];
    if (ltbiCourse !== 'new') {
      const last0 = isIsoDate(ltbiSrc.lastDoseDate) ? ltbiSrc.lastDoseDate : null;
      const cands = [ltbiSrc, ...recordsIn(last0, firstDose)];
      const rvs = cands.map((q) => ltbiReevaluation({ lastDoseDate: last0 ?? undefined, resumeDate: firstDose, reevaluatedAfterGap: q.reevaluatedAfterGap === true, reevaluationCxrDate: q.reevaluationCxrDate ?? undefined, courseType: ltbiCourse, ...ltbiPrior }));
      const k0 = rvs.findIndex((q) => !q.errors.length && (q.required === false || q.satisfied));
      if (k0 < 0) { const bad = rvs.find((q) => q.errors.length) || rvs[0]; return refuse(bad.errors.length ? bad.errors : [{ field: 'ltbiInterruption', code: 'REEVALUATION_AFTER_GAP_REQUIRED', gapFrom: last0, gapTo: firstDose, gapDays: bad.gapDays ?? bad.maxGapDays, message: `本排程之第一個實際服藥日為 ${firstDose}${firstDose !== i.startDate ? `（晚於排程開始日 ${i.startDate}）` : ''}。${bad.message} 未記錄此次中斷後之重新評估前，本工具不產生服藥排程，亦不可匯出行事曆。` }], { from: last0, to: firstDose, days: bad.gapDays ?? bad.maxGapDays }); }
      ltbiRv = rvs[k0];
      if (ltbiRv.required !== false) reevaluations.push({ gapFrom: last0, gapTo: firstDose, derived: last0 == null, gapDays: ltbiRv.gapDays ?? ltbiRv.maxGapDays, cxrDate: cands[k0].reevaluationCxrDate, message: ltbiRv.message, preSchedule: true });
    } else if (diffDays(i.startDate, firstDose) > 30) {
      // 新療程：第一個實際服藥日距排程之開始日超過 1 個月 → 治療前之胸部 X 光須為「第一個實際服藥日」前 1 個月內（指引原文為「治療評估時應有最近 1 個月內胸部 X 光」；以實際服藥日為準係本工具之處理）
      const cands = recordsIn(null, firstDose);
      const rvs = cands.map((q) => ltbiReevaluation({ lastDoseDate: addDays(i.startDate, -1), resumeDate: firstDose, reevaluatedAfterGap: q.reevaluatedAfterGap === true, reevaluationCxrDate: q.reevaluationCxrDate ?? undefined }));
      const k0 = rvs.findIndex((q) => !q.errors.length && q.satisfied);
      if (k0 < 0) { const bad = rvs.find((q) => q.errors.length); return refuse(bad ? bad.errors : [{ field: 'interruptions', code: 'PRETREATMENT_CXR_REQUIRED', gapFrom: i.startDate, gapTo: firstDose, gapDays: diffDays(i.startDate, firstDose), message: `本排程之第一個實際服藥日（${firstDose}）距排程開始日（${i.startDate}）已超過 1 個月：10.4.4-1 治療前須有 1 個月內的胸部 X 光並排除活動性結核病，先前之評估已逾 1 個月。請於實際開始服藥前重新完成身體檢查、臨床評估與胸部 X 光，並於該段延後之紀錄註記「已完成重新評估」（代表三項皆已完成）與胸部 X 光日期（須在第一個實際服藥日前 1 個月內）；以實際服藥日為準係本工具之處理。未記錄前不產生排程，亦無法以確認略過。` }], { from: i.startDate, to: firstDose, days: diffDays(i.startDate, firstDose) }); }
      reevaluations.push({ gapFrom: null, gapTo: firstDose, gapDays: diffDays(i.startDate, firstDose), cxrDate: cands[k0].reevaluationCxrDate, message: `第一個實際服藥日 ${firstDose} 距排程開始日超過 1 個月：已記錄開始服藥前之重新評估（胸部 X 光 ${cands[k0].reevaluationCxrDate}）。`, pretreatment: true });
    }
    for (let k = 1; k < allDose.length; k++) {
      const g = diffDays(allDose[k - 1], allDose[k]); if (g <= 30) continue;
      const lastBefore = allDose[k - 1], resumeOn = allDose[k];
      const recs = recordsIn(lastBefore, resumeOn);
      const rvs = (recs.length ? recs : [{}]).map((q) => ltbiReevaluation({ lastDoseDate: lastBefore, resumeDate: resumeOn, reevaluatedAfterGap: q.reevaluatedAfterGap === true, reevaluationCxrDate: q.reevaluationCxrDate ?? undefined }));
      const okIdx = rvs.findIndex((q) => !q.errors.length && q.satisfied);
      if (okIdx < 0) {
        const bad = rvs.find((q) => q.errors.length) || rvs[0];
        return refuse(bad.errors.length ? bad.errors : [{ field: 'interruptions', code: 'REEVALUATION_AFTER_GAP_REQUIRED', gapFrom: lastBefore, gapTo: resumeOn, gapDays: g, message: `排程內 ${lastBefore}（中斷前最後一劑）至 ${resumeOn}（預計接續日）間中斷 ${g} 天。${bad.message} 未記錄此次中斷後之重新評估前，本工具不產生中斷後之服藥排程，亦不可匯出行事曆。` }], { from: lastBefore, to: resumeOn, days: g });
      }
      reevaluations.push({ gapFrom: lastBefore, gapTo: resumeOn, gapDays: g, cxrDate: recs[okIdx].reevaluationCxrDate, message: rvs[okIdx].message });
    }
    const priorGap = false;
    const needCxr = reevaluations.length > 0 || priorGap;
    ltbi = { regimenId: info.id, deadlineDays: info.deadlineDays, originalStartDate: origStart, deadlineDate: switched ? null : deadlineDate, deadlineApplies: !switched, valid, action: valid ? 'continue' : 'restart', slackDays: switched ? null : diffDays(endDate, deadlineDate), longestGapDays: maxGap, needCxr, cxrBeforeResumeDate: maxGap > 30 ? gapTo : null, reevaluations, courseType: ltbiCourse, reevaluation: ltbiRv ? { required: ltbiRv.required, satisfied: ltbiRv.satisfied, gapDays: ltbiRv.gapDays, maxGapDays: ltbiRv.maxGapDays } : null };
    if (switched) alerts.push(alert('warning', 'LTBI_SWITCH_DEADLINE', '轉換處方後之完治期限：請以疾管署試算表為準', '10.4.4-3：轉換後處方按已服用比例接續服用滿該處方之療程，轉換處方完治天數之計算請使用疾管署「LTBI 轉換處方試算表」或結核病追蹤管理系統。表 10-5 之完治期限係就單一處方而言，指引未另訂轉換後之完治期限；本工具因此不對轉換後之排程判定是否逾期（此為本工具之處理），請以試算表之結果為準。', cite('第十章', '10.4.4-3、表 10-5'), 'TOOL'));
    fire(trace, 'SCHED-LTBI-DEADLINE', { regimenId: info.id, endDate, deadlineDate, longestGapDays: maxGap, courseType: ltbiCourse }, switched ? '轉換處方：完治期限以疾管署試算表為準，本工具不判定' : valid ? `可於完治期限 ${deadlineDate} 前完成` : `完成日 ${endDate} 超過完治期限 ${deadlineDate}：需重啟治療`);
    if (!valid) {
      alerts.push(alert('danger', 'LTBI_SCHEDULE_INVALID', '此排程無法於 LTBI 完治期限內完成：應重啟治療', `${info.id} 應於開始治療後 ${info.deadlineDays} 天內（${deadlineDate} 前）服滿 ${info.doses} 劑次；依目前中斷情形最快 ${endDate} 才能服滿。依 10.4.4-5 應重啟治療（自接續日重新計算完整療程），本排程不可作為服藥提醒匯出；請以接續日為新的開始日重新排程，或與醫師討論轉換處方。`, cite('第十章', '10.4.4-5、表 10-5')));
    } else if (allMissed.length && !switched) {
      alerts.push(alert('info', 'LTBI_SCHEDULE_OK', '中斷後仍可於完治期限內完成', `漏服 ${allMissed.length} 劑次，順延後預計 ${endDate} 完成，完治期限 ${deadlineDate}（餘裕 ${ltbi.slackDays} 天）。`, cite('第十章', '10.4.4-5、表 10-5')));
    }
    for (const q of reevaluations) alerts.push(alert('info', 'LTBI_REEVALUATED', q.pretreatment ? '已記錄開始服藥前之重新評估' : q.gapFrom ? `已記錄 ${q.gapFrom} 至 ${q.gapTo} 中斷（${q.gapDays} 天）後之重新評估` : '已完成中斷後之重新評估', q.message, cite('第十章', '10.4.4-1、10.4.4-5')));
  }
  if (allMissed.length) {
    fire(trace, 'SCHED-INTERRUPTION', { missedDoses: allMissed.length, longestInterruptionDays: longest }, `漏服 ${allMissed.length} 劑，完成日順延 ${diffDays(ideal, endDate)} 天`);
    if (!ltbiPhase) alerts.push(alert(longest >= 60 ? 'danger' : longest >= 14 ? 'warning' : 'info', 'SCHED_INTERRUPTION', '療程中有中斷',
      `共漏服 ${allMissed.length} 劑（最長連續中斷 ${longest} 天），以「補足所有應服劑次」計算，完成日由 ${ideal} 順延至 ${endDate}。${longest >= 60 ? '連續中斷 ≥2 個月屬「失落」，不可直接順延，請使用中斷評估功能並依再治原則處理。' : '是否可直接接續仍須經「中斷與例外」評估確認。'}`, cite('第四章', '4.3-4；第二章 2.6')));
  }
  if (alerts.some((a) => a.level === 'danger')) for (let k = alerts.length - 1; k >= 0; k--) if (alerts[k].code === 'LTBI_SCHEDULE_OK') alerts.splice(k, 1); // 安心訊息不與危險警示並存
  const res = {
    ok: true, startDate: i.startDate, endDate, plannedEndDateWithoutInterruption: ideal, delayDays: diffDays(ideal, endDate),
    totalPlannedDoses: totalPlanned, totalMissedDoses: allMissed.length, calendarDays: diffDays(i.startDate, endDate) + 1,
    longestInterruptionDays: longest, totalInterruptionDays: totalOff,
    mode: ltbi ? 'ltbi' : 'tb', valid: ltbi ? ltbi.valid : !(longest >= 60), ltbi,
    phases, alerts, trace, errors: [],
    partial, endUndefined: partial, excluded, pendingDrugs, pendingPhases,
    ...(ltbiPhase ? { ltbiGated, ungated: ltbiManual } : {}),
    acknowledgedAlerts: Array.isArray(i.phases.acknowledgedAlerts) ? [...i.phases.acknowledgedAlerts] : [],
    dialysis: hd ? { hemodialysis: true, weekdays: hdDays, note: '透析當天的藥建議於透析後服用（4.7）' } : null,
  };
  if (ltbiManual) {
    fire(trace, 'SCHED-LTBI-GATE', { manual: true }, '手動模式：未檢核處方適用性');
    alerts.unshift(alert('warning', 'LTBI_SCHEDULE_UNGATED', '手動排程：未檢核此處方是否適用於病人', '此排程未經處方建議之守門（未確認已排除活動性結核病、處方之適用性、劑量與危險警示）；行事曆僅含服藥日，不含藥物名稱與劑量。請由處方建議產生排程以取得完整檢核。', RULES['SCHED-LTBI-GATE'].cite, 'TOOL'));
  }
  if (hd) { fire(trace, 'DOSE-HD-TIMING', { dialysisWeekdays: hdDays }, '透析當天的藥於透析後服用'); alerts.push(alert('info', 'DIALYSIS_TIMING', '血液透析：透析當天的藥於透析後服用', hdDays ? '已依輸入之透析日於行事曆加註；透析當天的藥建議於透析後吃（4.7）。' : '未提供固定透析日：行事曆每一則提醒皆加註「透析當天的藥建議於透析後吃」（4.7）。', cite('第四章', '4.7'))); }
  if (partial) {
    fire(trace, 'SCHED-PENDING', { pendingPhases, pendingDrugs: pendingDrugs.map((x) => x.drug) }, '待定階段／待確認藥物不排入：完治日未定');
    if (pendingDrugs.length) alerts.unshift(alert('warning', 'SCHEDULE_DRUG_PENDING', 'fluoroquinolone 待排除 RMP 抗藥後加入', `本排程不含 ${[...new Set(pendingDrugs.map((x) => x.name))].join('、')}：INH 抗藥而 RMP 敏感性尚未確認，須先以快速分子檢測排除 RMP 抗藥；確認敏感並更新藥敏資料後，請重新產生建議與排程（療程自加入後重新計算，${endDate} 並非完治日）。`, cite('第十二章', '12.3.1'), 'TOOL'));
    if (pendingPhases.length || !pendingDrugs.length) alerts.unshift(alert('warning', 'SCHEDULE_END_UNDEFINED', '後續階段尚未決定：此排程不含完治日', `本排程僅涵蓋已確定之階段（至 ${endDate}）；後續階段之藥物與長度須依藥敏結果與專家建議決定，${endDate} 並非完治日，請於該日前回診決定後續處方。`, cite('第四章', '4.3'), 'TOOL'));
  }
  if (i.asOf) {
    const taken = allDose.filter((d) => d <= i.asOf).length;
    const missed = allMissed.filter((d) => d <= i.asOf).length;
    const cp = phases.find((p) => p.startDate <= i.asOf && i.asOf <= p.endDate) || (i.asOf > endDate ? null : phases.find((p) => i.asOf < p.startDate) || null);
    res.progress = {
      asOf: i.asOf, dosesTaken: taken, dosesMissed: missed, dosesRemaining: totalPlanned - taken,
      adherencePct: taken + missed > 0 ? round1((taken / (taken + missed)) * 100) : null,
      percentComplete: round1((taken / totalPlanned) * 100),
      currentPhaseId: i.asOf > endDate ? 'completed' : i.asOf < i.startDate ? 'not_started' : cp ? cp.id : null,
      perPhase: phases.map((p) => ({ id: p.id, taken: p.doseDates.filter((d) => d <= i.asOf).length, planned: p.plannedDoses })),
    };
  }
  return res;
}

/**
 * 由 recommendTbRegimen 結果產生排程階段。durationChoice：'min' | 'max' | {phaseId: months}
 *
 * 結構性保證（I2）：預設僅輸出「必要（core）」藥物。下列項目除非呼叫端以 selection 明確指定，否則一律不排入：
 *  - 選擇性（optional）藥物：selection.optional = ['EMB'] 或 { [phaseId]: ['EMB'] }
 *  - 「擇一」藥物組：selection.choices = { [choiceId 或 phaseId]: 'LFX' }；必要之擇一未指定 → 不可排程
 *  - 帶危險等級警示之藥物（gatedBy）：selection.acknowledgedAlerts = ['HR_RMP_UNKNOWN']；必要藥物未確認 → 不可排程
 *  - 需專家確認之處方（scheduling.requiresExpertConfirmation）：selection.confirmedByExpert = true
 *  - 待定（pending）階段：永不排入（partial = true）
 * 回傳值為陣列（向下相容），另帶屬性 ok、errors、excluded、partial、blocked；不可排程時為空陣列且 ok=false。
 */
/**
 * m1：依「實際之選擇」計算排程前須確認之項目（警示代碼）——排程守門（phasesFromRegimen）與畫面皆應呼叫此函式；
 * regimen.scheduling.requiresAcknowledgement 為未考慮選擇時之上限清單。
 * 僅出自未被選擇之選擇性藥物／擇一選項、或前提未滿足而不會排入之藥物的警示，不列入。
 * @param regimen recommendTbRegimen() 之結果  @param selection {optional?, choices?}
 * @returns {string[]}
 */
export function requiredAcknowledgements(regimen, selection) {
  if (!regimen || typeof regimen !== 'object' || !Array.isArray(regimen.phases)) return [];
  const sel = selection && typeof selection === 'object' ? selection : {};
  const optFor = (phId) => { const o = sel.optional; const list = Array.isArray(o) ? o : (o && typeof o === 'object' && Array.isArray(o[phId]) ? o[phId] : []); return list.filter((x) => typeof x === 'string'); };
  const chosen = (c, phId) => { const ch = sel.choices && typeof sel.choices === 'object' ? sel.choices : {}; const v = (c.id && Object.prototype.hasOwnProperty.call(ch, c.id)) ? ch[c.id] : (Object.prototype.hasOwnProperty.call(ch, phId) ? ch[phId] : null); return typeof v === 'string' ? v : null; };
  // I2′（通則）：處方帶有任何危險等級警示 → 每一項皆須明確確認（acknowledgedAlerts）或經專家確認（confirmedByExpert），否則不可排程
  const dangerAlerts = (Array.isArray(regimen.alerts) ? regimen.alerts : []).filter((x) => x && x.level === 'danger' && typeof x.code === 'string');
  let mustAck = regimen.scheduling && Array.isArray(regimen.scheduling.requiresAcknowledgement) ? regimen.scheduling.requiresAcknowledgement.filter((c) => typeof c === 'string') : [...new Set([...dangerAlerts.map((x) => x.code), ...(regimen.expertConsult === true ? ['EXPERT_CONSULT_REQUIRED'] : [])])];
  { // 僅與「未被選擇之藥物選項」有關之警示（未選之選擇性藥物、未選之擇一選項）不需確認
    const live = (x) => x && typeof x === 'object' && x.role !== 'omitted' && !x.contraindicated && x.doseMg != null;
    const same = (a, b) => a && b && a.code === b.code && a.title === b.title && a.detail === b.detail;
    const sched = [], unsched = [];
    for (const ph of regimen.phases) {
      if (!ph || !Array.isArray(ph.drugs) || ph.pending) continue;
      const wantO = optFor(ph.id);
      for (const x of ph.drugs) { if (!live(x)) continue; (x.gateKind !== 'precondition' && (x.role === 'core' || (x.role === 'optional' && wantO.includes(x.drug))) ? sched : unsched).push(x); }
      for (const c of Array.isArray(ph.choices) ? ph.choices : []) { if (!c || !Array.isArray(c.options)) continue; const pk = chosen(c, ph.id); for (const o of c.options) { if (!live(o)) continue; (o.gateKind === 'precondition' ? unsched : pk ? (o.drug === pk ? sched : unsched) : sched).push(o); } }
    }
    const lineAlerts = (arr) => arr.flatMap((x) => (Array.isArray(x.alerts) ? x.alerts : []));
    const sA = lineAlerts(sched), uA = lineAlerts(unsched);
    const regimenLevel = dangerAlerts.filter((a) => ![...sA, ...uA].some((q) => same(q, a)));
    mustAck = mustAck.filter((c) => {
      if (c === 'EXPERT_CONSULT_REQUIRED') return regimen.expertConsult === true || sched.some((x) => x.individualize === true);
      if (regimenLevel.some((a) => a.code === c) || sA.some((a) => a.code === c && a.level === 'danger')) return true;
      return !uA.some((a) => a.code === c); // 僅出自未排入之選項 → 不需確認
    });
  }
  return mustAck;
}
export function phasesFromRegimen(regimen, durationChoice = 'min', selection) {
  const out = [];
  out.ok = false; out.errors = []; out.excluded = []; out.partial = false; out.blocked = true; out.pendingDrugs = []; out.pendingPhases = [];
  const block = (code, message) => { out.length = 0; out.ok = false; out.blocked = true; out.errors.push({ field: 'regimen', code, message }); return out; };
  if (!regimen || typeof regimen !== 'object' || !regimen.ok) return block('INVALID_INPUT', '需傳入有效的處方建議結果');
  if (regimen.referral || !Array.isArray(regimen.phases) || !regimen.phases.length) return block('REGIMEN_NOT_SCHEDULABLE', regimen.pendingPrecondition && typeof regimen.pendingPrecondition.neededTest === 'string' ? `本工具暫不輸出此病人之處方：尚待「${regimen.pendingPrecondition.neededTest.slice(0, 120)}」；取得並更新資料後請重新產生建議，過渡期間之用藥請照會專家。目前無法排程` : '本工具未輸出此病人之處方（需轉介／專家個別化）：無法排程');
  const sel = selection && typeof selection === 'object' ? selection : {};
  const expert = sel.confirmedByExpert === true;
  const ack = new Set(Array.isArray(sel.acknowledgedAlerts) ? sel.acknowledgedAlerts.filter((x) => typeof x === 'string') : []);
  const acked = (code) => expert || ack.has(code);
  const optFor = (phId) => {
    const o = sel.optional;
    const list = Array.isArray(o) ? o : (o && typeof o === 'object' && Array.isArray(o[phId]) ? o[phId] : []);
    return list.filter((x) => typeof x === 'string');
  };
  const chosen = (c, phId) => { const ch = sel.choices && typeof sel.choices === 'object' ? sel.choices : {}; const v = (c.id && Object.prototype.hasOwnProperty.call(ch, c.id)) ? ch[c.id] : (Object.prototype.hasOwnProperty.call(ch, phId) ? ch[phId] : null); return typeof v === 'string' ? v : null; };
  const dangerAlerts = (Array.isArray(regimen.alerts) ? regimen.alerts : []).filter((x) => x && x.level === 'danger' && typeof x.code === 'string');
  const mustAck = requiredAcknowledgements(regimen, sel);
  const need = mustAck.filter((c) => !acked(c));
  if (need.length) {
    out.requiresAcknowledgement = need;
    const titles = need.map((c) => { if (c === 'EXPERT_CONSULT_REQUIRED') return '此處方需經結核病專家討論或含需個別化之劑量'; const a = dangerAlerts.find((x) => x.code === c); return a && typeof a.title === 'string' ? a.title : '危險警示'; });
    const expertOnly = ((regimen.scheduling && Array.isArray(regimen.scheduling.requiresExpertConfirmation) ? regimen.scheduling.requiresExpertConfirmation : [])).some((c) => need.includes(c));
    out.length = 0; out.ok = false; out.blocked = true;
    // 訊息僅含使用者可讀之文字；程式欄位名稱另置於 field
    out.errors.push({ field: 'selection.acknowledgedAlerts', code: expertOnly ? 'REQUIRES_EXPERT_CONFIRMATION' : 'DANGER_ALERT_UNACKNOWLEDGED', alertCodes: need, alertTitles: titles, message: `此處方有 ${need.length} 項須先確認之事項（${titles.join('；')}）：請逐項確認已閱讀並處理，或經專家確認後，才可排入行事曆` });
    return out;
  }
  out.acknowledgedAlerts = [...mustAck];
  out.hemodialysis = !!(regimen.scheduling && regimen.scheduling.hemodialysis === true);
  const errs = [];
  for (const ph of regimen.phases) {
    if (!ph || typeof ph !== 'object' || typeof ph.id !== 'string' || typeof ph.label !== 'string' || !ph.months || typeof ph.months !== 'object' || !Array.isArray(ph.drugs) || (ph.choices != null && !Array.isArray(ph.choices))) return block('INVALID_INPUT', '處方階段資料格式錯誤');
    if (ph.drugs.some((x) => !x || typeof x !== 'object' || typeof x.drug !== 'string' || typeof x.name !== 'string' || (x.doseMg != null && !(Number.isFinite(x.doseMg) && x.doseMg > 0))) || (ph.choices || []).some((c) => !c || typeof c !== 'object' || typeof c.label !== 'string' || !Array.isArray(c.options) || c.options.some((o) => !o || typeof o.drug !== 'string' || typeof o.name !== 'string'))) return block('INVALID_INPUT', '處方藥物資料格式錯誤');
    if (ph.pending) { out.partial = true; out.pendingPhases.push(ph.id); out.excluded.push({ phaseId: ph.id, reason: 'pending_phase', message: `「${ph.label}」之藥物組成與長度尚待藥敏／專家決定：未排入` }); continue; }
    let months = durationChoice === 'max' ? ph.months.max : ph.months.min;
    if (durationChoice && typeof durationChoice === 'object' && Number.isFinite(durationChoice[ph.id])) months = Math.min(ph.months.max, Math.max(ph.months.min, durationChoice[ph.id]));
    if (!Number.isFinite(months) || months <= 0) return block('INVALID_INPUT', '處方階段長度無效');
    const line = (x, role) => ({ drug: x.drug, name: x.name, doseMg: x.doseMg, frequency: x.frequency, frequencyLabel: x.frequencyLabel, perDose: x.perDose === true, dailyTotalMg: Number.isFinite(x.dailyTotalMg) ? x.dailyTotalMg : x.doseMg, role, ...(Array.isArray(x.dosePeriods) && x.dosePeriods.length > 1 ? { dosePeriods: x.dosePeriods.map((q) => ({ fromDay: q.fromDay, toDay: q.toDay, doseMg: q.doseMg, note: q.note })) } : {}), ...(x.onlyFirstMonths ? { onlyFirstMonths: x.onlyFirstMonths } : {}) });
    const drugs = [];
    const wantOpt = optFor(ph.id);
    for (const x of ph.drugs) {
      if (x.role !== 'core' && x.role !== 'optional') continue;
      if (x.contraindicated || x.doseMg == null) { if (x.role === 'core') errs.push({ field: 'regimen', code: 'DRUG_NOT_SCHEDULABLE', message: `${x.name} 無可用劑量（禁忌或需個別化）：不可排程` }); continue; }
      if (x.gateKind === 'precondition') { // (b) 有臨床前提之禁止：不因確認警示、選擇或專家確認而解除，須於輸入中滿足前提
        out.partial = true; out.pendingDrugs.push({ phaseId: ph.id, drug: x.drug, name: x.name, gatedBy: x.gatedBy, precondition: x.gatePrecondition || null });
        out.excluded.push({ phaseId: ph.id, drug: x.drug, reason: 'precondition', gatedBy: x.gatedBy, optional: x.role === 'optional', message: `${x.name} 待排除 RMP 抗藥後加入：確認 RMP 敏感（並更新藥敏資料）前不排入` });
        continue;
      }
      if (x.role === 'optional') {
        if (!wantOpt.includes(x.drug)) { out.excluded.push({ phaseId: ph.id, drug: x.drug, reason: x.gatedBy ? 'gated' : 'optional_not_selected', optional: true, ...(x.gatedBy ? { gatedBy: x.gatedBy } : {}), message: x.gatedBy ? `${x.name} 為選擇性藥物且帶有危險警示：未選擇且未確認，不排入` : `${x.name} 為選擇性藥物：未明確選擇，不排入` }); continue; }
        if (x.gatedBy && !acked(x.gatedBy)) { out.excluded.push({ phaseId: ph.id, drug: x.drug, reason: 'gated', gatedBy: x.gatedBy, message: `${x.name} 帶有危險警示：未確認前不排入` }); continue; }
        drugs.push(line(x, 'optional')); continue;
      }
      if (x.gatedBy && !acked(x.gatedBy)) { errs.push({ field: 'regimen', code: 'DRUG_GATED', gatedBy: x.gatedBy, message: `${x.name} 帶有危險警示：須先確認已閱讀並處理後才可排程` }); continue; }
      drugs.push(line(x, 'core'));
    }
    for (const c of ph.choices || []) {
      const usable = (c.options || []).filter((o) => !o.contraindicated && o.doseMg != null);
      const pick = chosen(c, ph.id);
      const o = pick ? usable.find((u) => u.drug === pick && u.gateKind !== 'precondition') : null;
      if (!o) {
        if (pick) errs.push({ field: 'selection.choices', code: 'INVALID_CHOICE', message: `所選藥物不在「${c.label}」之可用選項內` });
        else if (c.mandatory !== false) errs.push({ field: 'selection.choices', code: 'CHOICE_REQUIRED', choiceId: c.id || ph.id, phaseId: ph.id, options: usable.map((u) => u.drug), message: `「${c.label}」為必要藥物，須先選定其一才可排程` });
        continue;
      }
      if (o.gatedBy && !acked(o.gatedBy)) { errs.push({ field: 'selection.choices', code: 'DRUG_GATED', gatedBy: o.gatedBy, message: `${o.name} 帶有危險警示：須先確認已閱讀並處理後才可排程` }); continue; }
      drugs.push(line({ ...o, onlyFirstMonths: o.onlyFirstMonths || c.months }, 'core'));
    }
    // 階段長度＝月數×30 個治療日（4.2）；部分藥物每週 3 次時（如 CCr <30 之 EMB、PZA）階段日數不變
    out.push({ id: ph.id, label: ph.label, doses: Math.round(months * DAYS_PER_MONTH), frequency: 'daily', months, drugs });
  }
  if (errs.length) { out.length = 0; out.errors.push(...errs); return out; }
  out.trace = []; fire(out.trace, 'SCHED-GATE', { optional: sel.optional || [], choices: sel.choices || {}, acknowledged: [...ack], confirmedByExpert: expert }, `排入 ${out.length} 個階段；未排入 ${out.excluded.length} 項`);
  if (!out.length) return block('REGIMEN_NOT_SCHEDULABLE', '此處方無可排程之階段');
  out.ok = true; out.blocked = false;
  return out;
}
/** 指定日期應服用之藥物（需排程階段帶有 drugs；見 phasesFromRegimen） */
export function drugsDueOn(schedule, date) {
  if (!schedule || !schedule.ok || !Array.isArray(schedule.phases) || !isIsoDate(date)) return [];
  const out = [];
  for (const ph of schedule.phases) for (const d of (ph && Array.isArray(ph.drugSchedules) ? ph.drugSchedules : [])) if (d && Array.isArray(d.dates)) if (d.dates.includes(date)) { const pr = Array.isArray(d.dosePeriods) ? d.dosePeriods.find((q) => q && Array.isArray(q.dates) && q.dates.includes(date)) : null; out.push({ phaseId: ph.id, drug: d.drug, name: d.name, doseMg: pr ? pr.doseMg : d.doseMg, role: d.role, frequency: d.frequency, perDose: d.perDose === true, timesPerDay: d.timesPerDay ?? 1, divided: d.divided === true, dailyTotalMg: pr ? pr.dailyTotalMg : (d.dailyTotalMg ?? d.doseMg), dosingFrequency: d.dosingFrequency || d.frequency, doseText: pr ? pr.doseText : (d.doseText || '') }); }
  return out;
}
/** LTBI 排程守門之標記：僅 phasesFromLtbiRecommendation() 產生之階段帶有此標記 */
export const LTBI_GATE = 'ltbi-recommendation-gate-v1';
/**
 * 由 recommendLtbi() 之結果產生 LTBI 排程階段（M6：比照結核病處方之排程守門）。
 * 拒絕：處方對此病人不適用；尚未排除活動性結核病／無 1 個月內胸部 X 光（臨床前提，無法以確認解除）；
 *       未逐項確認之危險警示；需專家討論或個別化劑量而未確認（EXPERT_CONSULT_REQUIRED）。
 * @param {object} recommendation recommendLtbi() 之回傳值
 * @param {string} regimenId
 * @param {{acknowledgedAlerts?:string[], confirmedByExpert?:boolean, dosesAlreadyTaken?:number, drug?:'LFX'|'MFX'}} [selection]
 * @returns 陣列（一個階段，含 drugs 與 gate 標記），另帶 ok、errors、blocked、requiresAcknowledgement、acknowledgedAlerts
 */
export function phasesFromLtbiRecommendation(recommendation, regimenId, selection) {
  const out = [];
  out.ok = false; out.errors = []; out.blocked = true; out.excluded = []; out.partial = false;
  const block = (field, code, message, extra = {}) => { out.length = 0; out.errors.push({ field, code, message, ...extra }); return out; };
  const rec = recommendation;
  if (!rec || typeof rec !== 'object' || rec.ok !== true || !Array.isArray(rec.regimens)) return block('recommendation', 'INVALID_INPUT', '需傳入有效的潛伏結核感染處方建議結果');
  const info = lookup(LTBI_REGIMENS, regimenId);
  const reg = info ? rec.regimens.find((x) => x && x.id === info.id) : null;
  if (!info || !reg) return block('regimenId', 'INVALID_INPUT', '未知的潛伏結核感染處方');
  const alerts = Array.isArray(rec.alerts) ? rec.alerts.filter((a) => a && typeof a.code === 'string') : [];
  // 臨床前提（不可以「確認」解除）：須先排除活動性結核病（含 1 個月內胸部 X 光）
  const active = alerts.find((a) => a.code === 'EXCLUDE_ACTIVE_TB');
  if (active) return block('context', 'ACTIVE_TB_NOT_EXCLUDED', '尚未確認已排除活動性結核病（症狀、身體檢查與 1 個月內胸部 X 光）：不可排入潛伏結核感染治療之用藥提醒；此前提須於評估資料中完成，無法以確認略過');
  if (!reg.eligible && reg.needsArtSpecification !== true) return block('regimenId', 'LTBI_REGIMEN_INELIGIBLE', `${info.id} 不適用於此病人：${(Array.isArray(reg.reasons) ? reg.reasons : []).filter((x) => typeof x === 'string').join('；') || '不符合適用條件'}`, { eligibleAlternatives: rec.regimens.filter((x) => x && x.eligible).map((x) => x.id) });
  const sel = selection && typeof selection === 'object' ? selection : {};
  // n1：僅輸入 ART 類別而處方含 rifamycin → 臨床前提（須指定藥物），不可以確認或專家確認略過
  if (reg.needsArtSpecification === true) return block('patient.hiv.art', 'LTBI_ART_UNSPECIFIED', `僅輸入抗愛滋病毒藥物之類別：${info.id} 含 rifamycin，同類藥物與 rifamycin 之相容性差異很大；請輸入確切之抗愛滋病毒藥物後重新產生建議，指定前不可排入行事曆（此前提無法以確認略過）`);
  // L1（10.4.4-1、10.4.4-5）：非「全新療程之第一劑」——已服過劑次之接續、重啟、轉換後之處方——排程前必須提供中斷資訊並通過 ltbiReevaluation()；
  // 未提供者視為「無法判定」而不可排程；治療前之排除不算，亦不可以確認略過
  // m4：轉換處方之排程——傳入原處方與其已服劑次（selection.switchFrom），剩餘劑次由 ltbiSwitch() 計算（與處方轉換試算完全相同）
  let sw0 = null, switchResult = null;
  if (sel.switchFrom != null) {
    const f = sel.switchFrom;
    if (!f || typeof f !== 'object' || !lookup(LTBI_REGIMENS, f.regimenId) || !Number.isInteger(f.dosesTaken) || f.dosesTaken < 0) return block('selection.switchFrom', 'INVALID_INPUT', '轉換處方須提供原處方及其已服劑次');
    if (sel.courseType != null && sel.courseType !== 'switch') return block('selection.courseType', 'INVALID_INPUT', '已提供原處方資料：療程類型須為轉換處方');
    switchResult = ltbiSwitch({ fromId: f.regimenId, toId: info.id, dosesTaken: f.dosesTaken, indexResistantToOriginal: f.indexResistantToOriginal === true, ctx: { indexDst: rec.indexDst } });
    if (!switchResult.ok) return block('selection.switchFrom', 'INVALID_INPUT', (switchResult.errors || []).map((e) => e.message).join('；') || '無法計算轉換後之剩餘劑次');
    sw0 = { regimenId: f.regimenId, dosesTaken: f.dosesTaken };
  }
  const taken0 = sw0 ? info.doses - switchResult.remainingDoses : Number.isInteger(sel.dosesAlreadyTaken) && sel.dosesAlreadyTaken > 0 ? sel.dosesAlreadyTaken : 0;
  if (info.doses - taken0 <= 0) return block('selection.dosesAlreadyTaken', 'LTBI_ALREADY_COMPLETED', '已服滿此處方之劑次：無剩餘劑次可排程');
  if (sel.courseType != null && !['new', 'resume', 'restart', 'switch'].includes(sel.courseType)) return block('selection.courseType', 'INVALID_INPUT', '療程類型需為新療程、接續、重啟或轉換處方');
  // m-C：凡提供中斷資訊（先前之最後服藥日等）者，一律不得視為全新療程——未宣告或宣告為新療程而已服 0 劑者，比照重啟
  const courseType = sw0 ? 'switch' : sel.courseType && sel.courseType !== 'new' ? sel.courseType : taken0 > 0 ? 'resume' : (sel.interruption != null ? 'restart' : 'new');
  let interruption = null, preScheduleGapPending = false;
  if (courseType !== 'new' || sel.interruption != null) {
    if (sel.interruption == null) return block('selection.interruption', 'REEVALUATION_AFTER_GAP_REQUIRED', `此排程為${courseType === 'restart' ? '重啟' : courseType === 'switch' ? '轉換處方後' : '已服過部分劑次而接續'}之療程：須提供最後服藥日與接續日，以判定中斷是否超過 1 個月；中斷超過 1 個月或無法判定者，須先完成中斷後之重新評估（身體檢查、臨床評估與 1 個月內胸部 X 光）才可排程（10.4.4-1、10.4.4-5）。此前提無法以確認略過`);
    if (typeof sel.interruption !== 'object') return block('selection.interruption', 'INVALID_INPUT', '中斷資訊格式錯誤');
    const src = sel.interruption;
    // m1a：先前療程之開始日、已服劑次與處方（重啟、轉換時為「原療程」）一併傳入，使未提供最後服藥日時之推算與 ltbiResume 一致
    const priorTaken = Number.isInteger(src.dosesTaken) && src.dosesTaken >= 0 ? src.dosesTaken : sw0 ? sw0.dosesTaken : courseType === 'resume' ? taken0 : null;
    const priorReg = lookup(LTBI_REGIMENS, src.regimenId) ? src.regimenId : sw0 ? sw0.regimenId : info.id;
    const prior = isIsoDate(src.startDate) && priorTaken != null ? { startDate: src.startDate, dosesTaken: priorTaken, regimenId: priorReg } : {};
    interruption = { lastDoseDate: src.lastDoseDate ?? null, resumeDate: src.resumeDate ?? null, reevaluatedAfterGap: src.reevaluatedAfterGap === true, reevaluationCxrDate: src.reevaluationCxrDate ?? null, ...prior };
    const rv = ltbiReevaluation({ lastDoseDate: src.lastDoseDate ?? undefined, resumeDate: src.resumeDate, reevaluatedAfterGap: src.reevaluatedAfterGap, reevaluationCxrDate: src.reevaluationCxrDate ?? undefined, courseType, ...prior });
    out.reevaluation = rv;
    if (rv.errors.length) return block('selection.interruption', 'INVALID_INPUT', rv.errors.map((e) => e.message).join('；'));
    if (rv.required !== false && !rv.satisfied) {
      // m-D：守門於「名義上之接續日」無法判定、而排程之後置條件（以第一個實際服藥日為準）可能通過者，交由 buildSchedule() 判定（唯一之權威）：
      //  (1) 已記錄重新評估，但胸部 X 光日期晚於名義接續日（第一個實際服藥日因中斷或指定星期而延後）；(2) 接續而未提供最後服藥日與原開始日（排程時可由原始第一次服藥日推算）
      const recordLater = src.reevaluatedAfterGap === true && isIsoDate(src.reevaluationCxrDate) && isIsoDate(src.resumeDate) && src.reevaluationCxrDate > src.resumeDate;
      const derivableLater = courseType === 'resume' && src.lastDoseDate == null && !isIsoDate(src.startDate) && isIsoDate(src.resumeDate);
      if (recordLater || derivableLater) preScheduleGapPending = true;
      else return block('selection.interruption', 'REEVALUATION_AFTER_GAP_REQUIRED', `${rv.message}${rv.required === 'unknown' ? ' 如無法提供最後服藥日，可輸入原療程之開始日與已服劑次，由本工具推算可能之最長中斷。' : ''}`);
    }
  }
  const lines0 = Array.isArray(reg.drugs) ? reg.drugs.filter((x) => x && typeof x.drug === 'string' && typeof x.name === 'string' && Number.isFinite(x.doseMg) && x.doseMg > 0) : [];
  const alt = reg.altDrug && typeof reg.altDrug.drug === 'string' && Number.isFinite(reg.altDrug.doseMg) ? reg.altDrug : null;
  let lines = lines0;
  if (typeof sel.drug === 'string' && alt && sel.drug === alt.drug) {
    if (alt.schedulable === false) return block('selection.drug', 'LTBI_DRUG_NOT_SCHEDULABLE', `${alt.name} 於此病人僅供參考（腎功能不全或腎功能不明時，表 10-5 未定義其給藥方式）：不可排程，請由 TMTC 個別化；可排程之選項為 ${lines0.map((x) => x.name).join('、')}`);
    lines = [alt];
  }
  else if (sel.drug != null && !(lines0.some((x) => x.drug === sel.drug))) return block('selection.drug', 'INVALID_CHOICE', '所選藥物不在此處方之可用選項內');
  if (!lines.length) return block('regimenId', 'REGIMEN_NOT_SCHEDULABLE', '此處方無可用之劑量：無法排程');
  const usedDrugs = lines.map((x) => x.drug);
  const lineAlerts = lines.flatMap((x) => (Array.isArray(x.alerts) ? x.alerts : []));
  const dangers = [...alerts.filter((a) => a.level === 'danger' && (!Array.isArray(a.regimenIds) || a.regimenIds.includes(info.id)) && (!a.drug || usedDrugs.includes(a.drug))), ...(Array.isArray(reg.alerts) ? reg.alerts : []).filter((a) => a && a.level === 'danger'), ...lineAlerts.filter((a) => a && a.level === 'danger')];
  const needExpert = rec.expertConsult === true || reg.individualize === true || lines.some((x) => x.individualize === true);
  const needComed = reg.comedicationCaution === true; // Maj9：併用與 rifamycin 交互作用之藥物 → 排程前須確認已評估
  const mustAck = [...new Set([...dangers.map((a) => a.code), ...(needExpert ? ['EXPERT_CONSULT_REQUIRED'] : []), ...(needComed ? ['COMEDICATION_REVIEW_REQUIRED'] : [])])];
  const expert = sel.confirmedByExpert === true;
  const ack = new Set(Array.isArray(sel.acknowledgedAlerts) ? sel.acknowledgedAlerts.filter((x) => typeof x === 'string') : []);
  const need = mustAck.filter((c) => !(expert || ack.has(c)));
  out.requiresAcknowledgement = mustAck;
  if (need.length) {
    const titles = need.map((c) => (c === 'COMEDICATION_REVIEW_REQUIRED' ? '病人併用會與 rifamycin 交互作用之藥物：須先評估並調整／監測併用藥' : c === 'EXPERT_CONSULT_REQUIRED' ? '此處方需經專家（TMTC）討論或含需個別化之劑量' : (dangers.find((a) => a.code === c) || {}).title || '危險警示'));
    return block('selection.acknowledgedAlerts', 'DANGER_ALERT_UNACKNOWLEDGED', `此處方有 ${need.length} 項須先確認之事項（${titles.join('；')}）：請逐項確認已閱讀並處理，或經專家確認後，才可排入行事曆`, { alertCodes: need, alertTitles: titles });
  }
  const taken = taken0;
  const doses = info.doses - taken;
  if (doses <= 0) return block('selection.dosesAlreadyTaken', 'LTBI_ALREADY_COMPLETED', '已服滿此處方之劑次：無剩餘劑次可排程');
  out.push({
    // 階段名稱由實際排入之藥物產生（不沿用含「LFX 或 MFX」等之通稱）
    id: info.id, label: `${info.id}（${lines.map((x) => x.name).join(' + ')}，${info.frequency === 'weekly' ? '每週 1 次' : '每日 1 次'}，共 ${info.doses} 次）`, doses, frequency: info.frequency === 'weekly' ? 'weekly' : 'daily', ltbiRegimenId: info.id, deadlineDays: info.deadlineDays, totalDoses: info.doses, dosesAlreadyTaken: taken,
    gate: LTBI_GATE, courseType, interruption, ...(preScheduleGapPending ? { preScheduleGapPending: true } : {}), ...(sw0 ? { switchFrom: sw0, switchRemainingDoses: switchResult.remainingDoses } : {}),
    drugs: lines.map((x) => ({ drug: x.drug, name: x.name, doseMg: x.doseMg, frequency: x.frequency, frequencyLabel: x.frequencyLabel, perDose: x.perDose === true, dailyTotalMg: x.doseMg, role: 'core' })),
  });
  out.ok = true; out.blocked = false; out.acknowledgedAlerts = mustAck;
  out.trace = []; fire(out.trace, 'SCHED-LTBI-GATE', { regimenId: info.id, drugs: usedDrugs, acknowledged: mustAck }, '通過排程守門');
  return out;
}
/** 由 LTBI 處方代碼產生排程階段——「手動／未守門」模式：不檢核處方是否適用於病人，buildSchedule 須另傳 ltbiManual:true，且行事曆不含藥物與劑量文字並附聲明 */
export function phasesFromLtbi(regimenId, dosesAlreadyTaken = 0) {
  const info = lookup(LTBI_REGIMENS, regimenId);
  if (!info) return [];
  const taken = Number.isInteger(dosesAlreadyTaken) && dosesAlreadyTaken > 0 ? dosesAlreadyTaken : 0;
  const doses = info.doses - taken;
  if (doses <= 0) return []; // 已服滿：無剩餘階段
  return [{ id: regimenId, label: info.name, doses, frequency: info.frequency === 'weekly' ? 'weekly' : 'daily', ltbiRegimenId: info.id, deadlineDays: info.deadlineDays, totalDoses: info.doses, dosesAlreadyTaken: taken }];
}
/** 篩出落在指定星期的日期（供每日療程中「每週 3 次」藥物使用，如腎功能不全之 EMB/PZA） */
export function filterByWeekdays(dates, weekdays = [1, 3, 5]) {
  const wd = Array.isArray(weekdays) ? weekdays : [1, 3, 5];
  return (Array.isArray(dates) ? dates : []).filter((d) => wd.includes(weekday(d)));
}

/**
 * 追蹤檢查事件（5.1.2、5.1.3）。
 * @param {{startDate, endDate, embEndDate?, positiveAtBaseline?, conversionDate?, hasInjectable?, postTreatmentYears?}} input
 */
export function buildFollowUps(input) {
  const i0 = input && typeof input === 'object' ? input : {};
  const sched = i0.schedule && i0.schedule.ok && Array.isArray(i0.schedule.phases) && i0.schedule.phases.length && i0.schedule.phases.every((p) => p && Array.isArray(p.doseDates) && p.doseDates.every((x) => isIsoDate(x))) ? i0.schedule : null;
  const i = sched ? { ...i0, startDate: i0.startDate || sched.startDate, endDate: i0.endDate || sched.endDate } : i0;
  const doseDates = sched ? sched.phases.flatMap((p) => p.doseDates) : null;
  /** 第 n 個治療日（服滿 n 劑）之日期；無排程時以開始日 + n 天 */
  const treatDay = (n) => (doseDates ? (doseDates[n - 1] || null) : addDays(i.startDate, n));
  const anchorNote = doseDates ? '（依實際服藥日數計算，中斷期間不計）' : '';
  const errors = [];
  if (!isIsoDate(i.startDate)) errors.push({ field: 'startDate', code: 'INVALID_INPUT', message: '開始日期格式需為 YYYY-MM-DD' });
  if (!isIsoDate(i.endDate)) errors.push({ field: 'endDate', code: 'INVALID_INPUT', message: '完成日期格式需為 YYYY-MM-DD' });
  if (!errors.length && diffDays(i.startDate, i.endDate) < 0) errors.push({ field: 'endDate', code: 'INVALID_INPUT', message: '完成日期不可早於開始日期' });
  for (const k of ['embEndDate', 'conversionDate']) if (i[k] != null && !isIsoDate(i[k])) errors.push({ field: k, code: 'INVALID_INPUT', message: `${k === 'embEndDate' ? 'EMB 停藥日' : '痰陰轉日'}格式需為 YYYY-MM-DD` });
  if (i.ltbiRegimenId != null && !lookup(LTBI_REGIMENS, i.ltbiRegimenId)) errors.push({ field: 'ltbiRegimenId', code: 'INVALID_INPUT', message: '未知的 LTBI 處方' });
  if (errors.length) return failure(errors, { events: [] });
  const trace = [], ev = [];
  const C5 = (r) => cite('第五章', r);
  const push = (date, type, label, detail, c) => { if (date && !ev.some((e) => e.date === date && e.type === type)) ev.push({ date, type, label, detail, cite: c, source: 'TW' }); };
  const within = (d) => d <= i.endDate;
  const endUndefined = (!!sched && (sched.endUndefined === true || sched.partial === true)) || i0.endUndefined === true; // 後續階段待定：endDate 並非完治日
  if (i.ltbiRegimenId) { // LTBI：每月回診；6FQ/9FQ 心電圖；未完成治療者第 12 個月胸部 X 光
    const info = lookup(LTBI_REGIMENS, i.ltbiRegimenId);
    const C10 = (r) => cite('第十章', r);
    for (let n = 30; ; n += 30) { const d = addDays(i.startDate, n); if (d > i.endDate) break; push(d, 'visit', 'LTBI 治療每月回診', '評估服藥副作用與肝炎症狀、是否發病（症狀、必要時胸部 X 光/驗痰）；兒童每次回診測量體重並調整劑量', C10('10.2.6、10.3.2-4')); }
    push(i.endDate, 'visit', 'LTBI 療程完成回診', '確認服滿劑次與完治期限', C10('表 10-5'));
    if (i.lftMonthly) for (const n of [30, 60]) { const d = addDays(i.startDate, n); if (d <= i.endDate) push(d, 'lab', '肝功能檢驗（前 2 個月每月）', '肝硬化/慢性肝炎、酒癮、靜脈毒癮、HIV、孕婦及產後 3 個月內：前 2 個月每月檢驗 ALT、total bilirubin', C10('圖 10-2')); }
    if (info.tmtcOnly) {
      push(i.startDate, 'ecg', '治療前心電圖', '評估 QTc、長 QT 症候群或嚴重心律不整；確認無主動脈瘤病史', C10('10.2.6'));
      const m1 = addDays(i.startDate, 30); if (m1 < i.endDate) push(m1, 'ecg', '治療 1 個月心電圖', 'QTc >500 msec 應立即停藥觀察', C10('10.2.6'));
      push(i.endDate, 'ecg', '完成治療前心電圖', '常規執行', C10('10.2.6'));
    }
    if (i.notCompleted) push(addMonths(i.startDate, 12), 'cxr', '第 12 個月胸部 X 光', '應加入 LTBI 治療未加入或中斷治療者：第 12 個月追蹤胸部 X 光，並再次鼓勵完成治療', C10('表 10-2'));
    fire(trace, 'SCHED-FU-LTBI', { regimenId: info.id, lftMonthly: !!i.lftMonthly, notCompleted: !!i.notCompleted }, '每月回診；6FQ/9FQ 於治療前、1 個月及完成前心電圖；未完成者第 12 個月胸部 X 光');
    ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    for (const e of ev) e.anchor = 'calendar';
    return { ok: true, mode: 'ltbi', anchoredToDoses: false, events: ev, alerts: [], trace, errors: [] };
  }
  for (const [n, wk] of [[14, 2], [28, 4], [56, 8]]) {
    const d = addDays(i.startDate, n);
    if (within(d)) push(d, 'lab', `第 ${wk} 週抽血`, 'CBC/DC、AST、ALT、bilirubin、uric acid、BUN、creatinine（依開始治療後之日曆週數）', C5('5.1.2-5'));
  }
  fire(trace, 'SCHED-FU-LAB', { startDate: i.startDate }, '治療後第 2、4、8 週血液及生化檢查');
  if (doseDates) { // 中斷 ≥14 天後恢復服藥：恢復後第 2 週再抽血（指引未規定，本工具慣例）
    let any = false;
    for (let k = 1; k < doseDates.length; k++) if (diffDays(doseDates[k - 1], doseDates[k]) > 14) {
      const d = addDays(doseDates[k], 14);
      if (within(d)) { push(d, 'lab', '恢復服藥後第 2 週抽血', `${doseDates[k]} 恢復服藥；重新用藥後追蹤肝腎功能與血球（指引未規定此時點，為本工具之慣例）`, C5('5.1.2-5')); any = true; }
    }
    if (any) fire(trace, 'SCHED-FU-RESUME-LAB', {}, '中斷 ≥14 天後恢復服藥第 2 週抽血（工具慣例）');
  }
  for (const [n, label, detail] of [[60, '治療滿 2 個月驗痰', '痰塗片及培養（2 個月培養仍陽性者失敗/復發風險較高）'], [120, '治療滿 4 個月驗痰', '確認是否有治療失敗的可能'], [150, '治療滿 5 個月驗痰', '痰塗片及培養']]) {
    const d = treatDay(n);
    if (d && d < i.endDate) push(d, 'sputum', label, detail + anchorNote, C5('5.1.2-2'));
  }
  if (!endUndefined) push(i.endDate, 'sputum', '完治時驗痰', '痰塗片及培養', C5('5.1.2-2'));
  if (i.positiveAtBaseline) {
    const stop = i.conversionDate && i.conversionDate < i.endDate ? i.conversionDate : i.endDate;
    for (let n = 30; n < 3000; n += 30) {
      const d = treatDay(n);
      if (!d || d > stop) break;
      push(d, 'sputum', '每月驗痰（至陰轉）', '痰塗片或培養陽性者建議每月追蹤驗痰直至陰轉' + (doseDates ? anchorNote : '（依日曆月）'), C5('5.1.2-2'));
    }
  }
  fire(trace, 'SCHED-FU-SPUTUM', { positiveAtBaseline: !!i.positiveAtBaseline, anchor: doseDates ? 'treatment_days' : 'calendar' }, '約 2、5 個月及完治時驗痰；滿 4 個月確認是否失敗；陽性者每月至陰轉');
  const cx = treatDay(60);
  if (cx && cx < i.endDate) push(cx, 'cxr', '治療後 1–2 個月胸部 X 光', '追蹤治療反應（最遲於治療滿 2 個月前完成）' + anchorNote, C5('5.1.2-3'));
  if (!endUndefined) push(i.endDate, 'cxr', '完治時胸部 X 光', '避免只根據胸部 X 光就貿然決定停藥', C5('5.1.2-3'));
  fire(trace, 'SCHED-FU-CXR', {}, '治療前、治療後 1–2 個月及完治時');
  if (i.embEndDate) {
    for (let n = 30; n < 3000; n += 30) {
      const d = treatDay(n);
      if (!d || d > i.embEndDate || d > i.endDate) break;
      push(d, 'vision', '每月視力/辨色力檢查', '使用 EMB 期間宜每月檢查' + anchorNote, C5('5.1.2-6'));
    }
    fire(trace, 'SCHED-FU-VISION', { embEndDate: i.embEndDate }, '使用 EMB 期間每月檢查視力及辨色力');
  }
  const yrs = Number.isInteger(i.postTreatmentYears) && i.postTreatmentYears >= 1 && i.postTreatmentYears <= 10 ? i.postTreatmentYears : 3;
  // 完治後追蹤採曆月/曆年（30 天為 1 個月僅用於療程計算）
  const fuAlerts = [];
  if (endUndefined) {
    push(i.endDate, 'visit', '回診決定後續處方', '已確定之階段至此結束；後續階段之藥物與療程長度須依藥敏結果與專家建議決定（此日並非完治日）', cite('第四章', '4.3'));
    fire(trace, 'SCHED-PENDING', { endDate: i.endDate }, '療程總長未定：不產生完治時及完治後追蹤');
    fuAlerts.push(alert('warning', 'FOLLOWUP_END_UNDEFINED', '療程總長未定：未產生完治時與完治後追蹤', `此排程僅涵蓋已確定之階段（至 ${i.endDate}），後續階段待定；「完治時驗痰／胸部 X 光」與「完治後追蹤」須待完整療程確定後重新產生。`, cite('第四章', '4.3；第五章 5.1.2、5.1.3'), 'TOOL'));
  } else {
    push(addMonths(i.endDate, 6), 'post', '完治後 6 個月追蹤', '胸部 X 光；有呼吸道症狀應驗痰', C5('5.1.3'));
    for (let y = 1; y <= yrs; y++) push(addMonths(i.endDate, 12 * y), 'post', `完治後 ${y} 年追蹤`, '胸部 X 光；有呼吸道症狀應驗痰', C5('5.1.3'));
    fire(trace, 'SCHED-FU-POST', { postTreatmentYears: yrs }, '完治後第一年每半年、此後每年追蹤');
  }
  ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const e of ev) e.anchor = doseDates && /治療滿|治療後 1–2|每月/.test(e.label) ? 'treatment_days' : 'calendar';
  return { ok: true, mode: 'tb', anchoredToDoses: !!doseDates, endUndefined, events: ev, alerts: fuAlerts, trace, errors: [] };
}
