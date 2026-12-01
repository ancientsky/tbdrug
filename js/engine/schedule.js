// 用藥時程精算：逐劑排程、中斷順延、追蹤檢查事件（4.2、5.1.2、5.1.3、表 10-5）
import { LTBI_REGIMENS } from './ltbi.js';
import { failure, fire, alert, cite, isIsoDate, addDays, diffDays, weekday, toEpochDay, DAYS_PER_MONTH, round1 } from './util.js';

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
  const i = input || {};
  const errors = [];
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
    const out = { id: ph.id, label: ph.label || ph.id, frequency: freq, plannedDoses: ph.doses, weekdays: null, startDate: null, endDate: null, doseDates: [], missedDates: [] };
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
  if (allMissed.length) {
    fire(trace, 'SCHED-INTERRUPTION', { missedDoses: allMissed.length, longestInterruptionDays: longest }, `漏服 ${allMissed.length} 劑，完成日順延 ${diffDays(ideal, endDate)} 天`);
    alerts.push(alert(longest >= 60 ? 'danger' : longest >= 14 ? 'warning' : 'info', 'SCHED_INTERRUPTION', '療程中有中斷',
      `共漏服 ${allMissed.length} 劑（最長連續中斷 ${longest} 天），以「補足所有應服劑次」計算，完成日由 ${ideal} 順延至 ${endDate}。${longest >= 60 ? '連續中斷 ≥2 個月屬「失落」，不可直接順延，請使用中斷評估功能並依再治原則處理。' : '是否可直接接續仍須經中斷評估（assessInterruption / ltbiResume）確認。'}`, cite('第四章', '4.3-4；第二章 2.6')));
  }
  const res = {
    ok: true, startDate: i.startDate, endDate, plannedEndDateWithoutInterruption: ideal, delayDays: diffDays(ideal, endDate),
    totalPlannedDoses: totalPlanned, totalMissedDoses: allMissed.length, calendarDays: diffDays(i.startDate, endDate) + 1,
    longestInterruptionDays: longest, totalInterruptionDays: totalOff,
    phases, alerts, trace, errors: [],
  };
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

/** 由 recommendTbRegimen 結果產生排程階段。durationChoice：'min' | 'max' | {phaseId: months} */
export function phasesFromRegimen(regimen, durationChoice = 'min') {
  if (!regimen || !regimen.ok || !Array.isArray(regimen.phases) || !regimen.phases.length) return [];
  return regimen.phases.map((ph) => {
    let months = durationChoice === 'max' ? ph.months.max : ph.months.min;
    if (durationChoice && typeof durationChoice === 'object' && Number.isFinite(durationChoice[ph.id])) {
      months = Math.min(ph.months.max, Math.max(ph.months.min, durationChoice[ph.id]));
    }
    return { id: ph.id, label: ph.label, doses: Math.round(months * DAYS_PER_MONTH), frequency: 'daily', months };
  });
}
/** 由 LTBI 處方代碼產生排程階段 */
export function phasesFromLtbi(regimenId, dosesAlreadyTaken = 0) {
  const info = LTBI_REGIMENS[regimenId];
  if (!info) return [];
  const doses = Math.max(1, info.doses - (Number.isInteger(dosesAlreadyTaken) ? dosesAlreadyTaken : 0));
  return [{ id: regimenId, label: info.name, doses, frequency: info.frequency === 'weekly' ? 'weekly' : 'daily' }];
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
  const i = input || {};
  const errors = [];
  if (!isIsoDate(i.startDate)) errors.push({ field: 'startDate', code: 'INVALID_INPUT', message: '開始日期格式需為 YYYY-MM-DD' });
  if (!isIsoDate(i.endDate)) errors.push({ field: 'endDate', code: 'INVALID_INPUT', message: '完成日期格式需為 YYYY-MM-DD' });
  if (!errors.length && diffDays(i.startDate, i.endDate) < 0) errors.push({ field: 'endDate', code: 'INVALID_INPUT', message: '完成日期不可早於開始日期' });
  for (const k of ['embEndDate', 'conversionDate']) if (i[k] != null && !isIsoDate(i[k])) errors.push({ field: k, code: 'INVALID_INPUT', message: `${k} 格式需為 YYYY-MM-DD` });
  if (errors.length) return failure(errors, { events: [] });
  const trace = [], ev = [];
  const C5 = (r) => cite('第五章', r);
  const push = (date, type, label, detail, c) => { if (!ev.some((e) => e.date === date && e.type === type)) ev.push({ date, type, label, detail, cite: c, source: 'TW' }); };
  const within = (d) => d <= i.endDate;
  for (const [n, wk] of [[14, 2], [28, 4], [56, 8]]) {
    const d = addDays(i.startDate, n);
    if (within(d)) push(d, 'lab', `第 ${wk} 週抽血`, 'CBC/DC、AST、ALT、bilirubin、uric acid、BUN、creatinine', C5('5.1.2-5'));
  }
  fire(trace, 'SCHED-FU-LAB', { startDate: i.startDate }, '治療後第 2、4、8 週血液及生化檢查');
  for (const [n, label, detail] of [[60, '治療滿 2 個月驗痰', '痰塗片及培養（2 個月培養仍陽性者失敗/復發風險較高）'], [120, '治療滿 4 個月驗痰', '確認是否有治療失敗的可能'], [150, '治療滿 5 個月驗痰', '痰塗片及培養']]) {
    const d = addDays(i.startDate, n);
    if (d < i.endDate) push(d, 'sputum', label, detail, C5('5.1.2-2'));
  }
  push(i.endDate, 'sputum', '完治時驗痰', '痰塗片及培養', C5('5.1.2-2'));
  if (i.positiveAtBaseline) {
    const stop = i.conversionDate && i.conversionDate < i.endDate ? i.conversionDate : i.endDate;
    for (let n = 30; ; n += 30) {
      const d = addDays(i.startDate, n);
      if (d > stop) break;
      push(d, 'sputum', '每月驗痰（至陰轉）', '痰塗片或培養陽性者建議每月追蹤驗痰直至陰轉', C5('5.1.2-2'));
    }
  }
  fire(trace, 'SCHED-FU-SPUTUM', { positiveAtBaseline: !!i.positiveAtBaseline }, '約 2、5 個月及完治時驗痰；滿 4 個月確認是否失敗；陽性者每月至陰轉');
  const cx = addDays(i.startDate, 60);
  if (cx < i.endDate) push(cx, 'cxr', '治療後 1–2 個月胸部 X 光', '追蹤治療反應（最遲於滿 2 個月前完成）', C5('5.1.2-3'));
  push(i.endDate, 'cxr', '完治時胸部 X 光', '避免只根據胸部 X 光就貿然決定停藥', C5('5.1.2-3'));
  fire(trace, 'SCHED-FU-CXR', {}, '治療前、治療後 1–2 個月及完治時');
  if (i.embEndDate) {
    for (let n = 30; ; n += 30) {
      const d = addDays(i.startDate, n);
      if (d > i.embEndDate || d > i.endDate) break;
      push(d, 'vision', '每月視力/辨色力檢查', '使用 EMB 期間宜每月檢查', C5('5.1.2-6'));
    }
    fire(trace, 'SCHED-FU-VISION', { embEndDate: i.embEndDate }, '使用 EMB 期間每月檢查視力及辨色力');
  }
  const yrs = Number.isInteger(i.postTreatmentYears) && i.postTreatmentYears >= 1 && i.postTreatmentYears <= 10 ? i.postTreatmentYears : 3;
  push(addDays(i.endDate, 180), 'post', '完治後 6 個月追蹤', '胸部 X 光；有呼吸道症狀應驗痰', C5('5.1.3'));
  for (let y = 1; y <= yrs; y++) push(addDays(i.endDate, 360 * y), 'post', `完治後 ${y} 年追蹤`, '胸部 X 光；有呼吸道症狀應驗痰', C5('5.1.3'));
  fire(trace, 'SCHED-FU-POST', { postTreatmentYears: yrs }, '完治後第一年每半年、此後每年追蹤');
  ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { ok: true, events: ev, alerts: [], trace, errors: [] };
}
