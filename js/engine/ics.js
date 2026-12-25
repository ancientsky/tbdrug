// iCalendar（RFC 5545）匯出：可匯入 Google 日曆 / Apple 行事曆 / Outlook
// 時區固定 Asia/Taipei（UTC+8，無日光節約）。
import { failure, fire, isIsoDate, addDays, diffDays, weekday, toEpochDay, alert, cite } from './util.js';

const TZID = 'Asia/Taipei';
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const byteLen = (s) => (enc ? enc.encode(s).length : unescape(encodeURIComponent(s)).length);

export function escapeIcsText(s) {
  return (typeof s === 'string' ? s : typeof s === 'number' && Number.isFinite(s) ? String(s) : '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}
/** 依 RFC 5545 於 75 octets 折行（不切斷多位元組字元） */
export function foldIcsLine(line) {
  if (typeof line !== 'string') return '';
  if (byteLen(line) <= 75) return line;
  const out = [];
  let cur = '', curBytes = 0, limit = 75;
  for (const ch of line) {
    const b = byteLen(ch);
    if (curBytes + b > limit) { out.push(cur); cur = ' ' + ch; curBytes = 1 + b; limit = 75; }
    else { cur += ch; curBytes += b; }
  }
  if (cur) out.push(cur);
  return out.join('\r\n');
}
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
const ymd = (iso) => iso.replace(/-/g, '');
const hms = (t) => t.replace(':', '') + '00';
function validTime(t) { return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
function rruleString(r) {
  if (!r) return '';
  const parts = [`FREQ=${r.freq}`];
  if (r.interval && r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.byDay && r.byDay.length) parts.push(`BYDAY=${r.byDay.join(',')}`);
  if (r.count) parts.push(`COUNT=${r.count}`);
  return parts.join(';');
}
function validateEvent(e, k) {
  const errs = [];
  if (!e || typeof e.title !== 'string' || !e.title.trim()) errs.push({ field: `events[${k}].title`, code: 'INVALID_INPUT', message: '事件需有標題' });
  if (!e || !isIsoDate(e.date)) errs.push({ field: `events[${k}].date`, code: 'INVALID_INPUT', message: '事件日期格式需為 YYYY-MM-DD' });
  if (e && e.time != null && !validTime(e.time)) errs.push({ field: `events[${k}].time`, code: 'INVALID_INPUT', message: '時間格式需為 HH:MM' });
  if (e && e.rrule != null && typeof e.rrule !== 'object') errs.push({ field: `events[${k}].rrule`, code: 'INVALID_INPUT', message: 'rrule 格式錯誤' });
  else if (e && e.rrule) {
    if (!['DAILY', 'WEEKLY'].includes(e.rrule.freq)) errs.push({ field: `events[${k}].rrule.freq`, code: 'INVALID_INPUT', message: 'rrule.freq 需為 DAILY 或 WEEKLY' });
    if (!Number.isInteger(e.rrule.count) || e.rrule.count < 1 || e.rrule.count > 5000) errs.push({ field: `events[${k}].rrule.count`, code: 'INVALID_INPUT', message: 'rrule.count 需為 1–5000 之整數' });
    if (e.rrule.byDay != null && !Array.isArray(e.rrule.byDay)) errs.push({ field: `events[${k}].rrule.byDay`, code: 'INVALID_INPUT', message: 'byDay 需為陣列' });
    else if (e.rrule.byDay && e.rrule.byDay.some((d) => !DAY_CODES.includes(d))) errs.push({ field: `events[${k}].rrule.byDay`, code: 'INVALID_INPUT', message: 'byDay 需為 SU/MO/TU/WE/TH/FR/SA' });
  }
  if (e && e.exdates != null && (!Array.isArray(e.exdates) || e.exdates.some((d) => !isIsoDate(d)))) errs.push({ field: `events[${k}].exdates`, code: 'INVALID_INPUT', message: 'exdates 需為 YYYY-MM-DD' });
  return errs;
}

/**
 * 產生 .ics 文字。
 * @param {{events:Array<{uid?,title,description?,location?,date,time?,durationMinutes?,rrule?:{freq,count,byDay?,interval?},exdates?:string[],alarmMinutesBefore?:number|null}>,
 *          calendarName?:string, now?:Date|string}} input
 * @returns {{ok:boolean, ics?:string, filename?:string, eventCount?:number, errors:Array}}
 */
export function buildIcs(input) {
  const i = input || {};
  const events = Array.isArray(i.events) ? i.events : [];
  const errors = [];
  if (!events.length) errors.push({ field: 'events', code: 'INVALID_INPUT', message: '沒有可匯出的事件' });
  events.forEach((e, k) => errors.push(...validateEvent(e, k)));
  if (errors.length) return failure(errors);
  let now = i.now ? new Date(i.now) : new Date();
  if (Number.isNaN(now.getTime())) now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  // SEQUENCE：預設以匯出時間（自 2020-01-01 起之分鐘數）遞增，使重新匯入之檔案取代同 UID 之舊系列
  const sequence = Number.isInteger(i.sequence) && i.sequence >= 0 ? i.sequence : Math.max(0, Math.floor((now.getTime() - Date.UTC(2020, 0, 1)) / 60000));
  // 隱私模式：任一事件為 discreet（或明確指定）時，PRODID、UID 網域與預設名稱皆不含疾病/工具名稱
  const discreet = i.discreet === true || (i.discreet !== false && events.some((e) => e && e.discreet));
  const prodId = typeof i.prodId === 'string' && i.prodId ? i.prodId : discreet ? '-//Calendar//Reminders//ZH-TW' : '-//tbdrug//TB Guideline Assistant//ZH-TW';
  const uidDomain = typeof i.uidDomain === 'string' && /^[\w.-]+$/.test(i.uidDomain) ? i.uidDomain : discreet ? 'reminders.local' : 'tbdrug';
  const L = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${prodId}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(i.calendarName || (discreet ? '提醒' : '用藥與回診提醒'))}`, `X-WR-TIMEZONE:${TZID}`,
    'BEGIN:VTIMEZONE', `TZID:${TZID}`, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE',
  ];
  events.forEach((e, k) => {
    const rr = rruleString(e.rrule);
    const local = typeof e.uidLocal === 'string' && /^[\w.-]+$/.test(e.uidLocal) ? e.uidLocal : null;
    const uid = (typeof e.uid === 'string' && /^[\w.@-]+$/.test(e.uid) && !local ? e.uid : null) || `${local || `${fnv1a([e.kind || '', e.title, k].join('|'))}-${k}`}@${uidDomain}`;
    L.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`, `LAST-MODIFIED:${stamp}`, `SEQUENCE:${sequence}`);
    if (e.time) {
      const dur = Number.isInteger(e.durationMinutes) && e.durationMinutes > 0 ? e.durationMinutes : 15;
      L.push(`DTSTART;TZID=${TZID}:${ymd(e.date)}T${hms(e.time)}`, `DURATION:PT${dur}M`);
    } else {
      L.push(`DTSTART;VALUE=DATE:${ymd(e.date)}`, `DTEND;VALUE=DATE:${ymd(addDays(e.date, 1))}`);
    }
    if (rr) L.push(`RRULE:${rr}`);
    const ex = [...new Set(e.exdates || [])].sort();
    for (let j = 0; j < ex.length; j += 20) {
      const chunk = ex.slice(j, j + 20);
      L.push(e.time ? `EXDATE;TZID=${TZID}:${chunk.map((d) => `${ymd(d)}T${hms(e.time)}`).join(',')}` : `EXDATE;VALUE=DATE:${chunk.map(ymd).join(',')}`);
    }
    L.push(`SUMMARY:${escapeIcsText(e.title)}`);
    if (e.description) L.push(`DESCRIPTION:${escapeIcsText(e.description)}`);
    if (e.location) L.push(`LOCATION:${escapeIcsText(e.location)}`);
    L.push('TRANSP:TRANSPARENT');
    if (e.alarmMinutesBefore != null && Number.isFinite(e.alarmMinutesBefore) && e.alarmMinutesBefore >= 0) {
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeIcsText(e.title)}`, `TRIGGER:-PT${Math.round(e.alarmMinutesBefore)}M`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return { ok: true, ics: L.map(foldIcsLine).join('\r\n') + '\r\n', filename: discreet ? 'reminders.ics' : 'medication-reminders.ics', eventCount: events.length, sequence, discreet, prodId, uidDomain, errors: [] };
}

/**
 * 將 buildSchedule 結果轉為提醒事件（每階段一個重複事件，中斷日以 EXDATE 排除）。
 * @param {object} schedule buildSchedule() 之回傳
 * @param {{time?:string, durationMinutes?:number, alarmMinutesBefore?:number|null, discreet?:boolean,
 *   title?:string, phaseDetails?:Object<string,string>, extraWeekdayReminders?:Array<{phaseId?:string,label:string,weekdays:number[]}>}} [opts]
 */
export function scheduleToEvents(schedule, opts) {
  opts = opts && typeof opts === 'object' ? opts : {};
  if (!schedule || !schedule.ok || !Array.isArray(schedule.phases) || !schedule.phases.length || schedule.phases.some((ph) => !ph || typeof ph !== 'object' || typeof ph.id !== 'string' || typeof ph.label !== 'string' || !Array.isArray(ph.doseDates) || !ph.doseDates.length || ph.doseDates.some((x) => !isIsoDate(x)) || (ph.drugSchedules != null && (!Array.isArray(ph.drugSchedules) || ph.drugSchedules.some((q) => !q || typeof q.name !== 'string' || !Array.isArray(q.dates)))))) return failure([{ field: 'schedule', code: 'INVALID_INPUT', message: '需傳入有效的排程結果' }], { events: [] });
  if (opts.time != null && !validTime(opts.time)) return failure([{ field: 'time', code: 'INVALID_INPUT', message: '時間格式需為 HH:MM' }], { events: [] });
  if (schedule.ltbi && schedule.ltbi.valid === false) return failure([{ field: 'schedule', code: 'LTBI_SCHEDULE_INVALID', message: `此 LTBI 排程無法於完治期限（${schedule.ltbi.deadlineDate}）內完成，應重啟治療；不匯出服藥提醒，請以新的開始日重新排程` }], { events: [] });
  if (schedule.mode !== 'ltbi' && schedule.valid === false) return failure([{ field: 'schedule', code: 'TB_SCHEDULE_INVALID', message: '此排程含連續中斷 2 個月以上（失落）：不可直接順延，請先完成「中斷與例外」評估並依再治原則重新排程；不匯出服藥提醒' }], { events: [] });
  const series = typeof opts.seriesId === 'string' && /^[\w-]+$/.test(opts.seriesId) ? opts.seriesId : `s${ymd(schedule.startDate || '')}`;
  let seq = 0;
  const trace = [], events = [];
  const discreet = !!opts.discreet;
  const time = opts.time === undefined ? '08:00' : opts.time;
  const alarm = opts.alarmMinutesBefore === null ? null : Number.isInteger(opts.alarmMinutesBefore) && opts.alarmMinutesBefore >= 0 && opts.alarmMinutesBefore <= 10080 ? opts.alarmMinutesBefore : 0;
  const baseTitle = discreet ? '服藥提醒' : (typeof opts.title === 'string' && opts.title.trim() ? opts.title.slice(0, 80) : '結核病用藥提醒');
  const pidx = (ph) => schedule.phases.indexOf(ph);
  // 以實際日期清單建立重複事件（首尾之間依星期重複，缺席日以 EXDATE 排除）
  const mkDates = (ph, label, dates, detail, scope = 'phase') => {
    if (!dates.length) return;
    const wds = [...new Set(dates.map((d) => weekday(d)))].sort((a, b) => a - b);
    const set = new Set(dates);
    const s = toEpochDay(dates[0]), e = toEpochDay(dates[dates.length - 1]);
    const occ = [];
    for (let d = s; d <= e; d++) { const iso = new Date(d * 86400000).toISOString().slice(0, 10); if (wds.includes(weekday(iso))) occ.push(iso); }
    const ex = occ.filter((d) => !set.has(d));
    const daily = wds.length === 7;
    events.push({
      uidLocal: `a-${series}-p${pidx(ph)}-${seq++}`, discreet,
      title: discreet ? baseTitle : `${baseTitle}｜${label}`,
      description: discreet ? '請依醫囑服藥；如有不適請聯絡個案管理師。' : `${detail || ''}${detail ? '\n' : ''}共 ${dates.length} 劑（${dates[0]} 至 ${dates[dates.length - 1]}）。服藥後如有不適（如黃疸、嘔吐、視力模糊、皮疹）請立即聯絡醫療團隊。`,
      date: occ[0], time: time || undefined, durationMinutes: opts.durationMinutes || 15,
      rrule: { freq: daily ? 'DAILY' : 'WEEKLY', count: occ.length, byDay: daily ? undefined : wds.map((w) => DAY_CODES[w]) },
      exdates: ex, alarmMinutesBefore: alarm, kind: 'medication', phaseId: ph.id, scope,
    });
  };
  const mk = (ph, label, weekdays, detail, scope) => mkDates(ph, label, ph.doseDates.filter((d) => weekdays.includes(weekday(d))), detail, scope);
  // M1：已記錄之中斷後重新評估（胸部 X 光日期）列入行事曆
  if (schedule.ltbi && Array.isArray(schedule.ltbi.reevaluations)) for (const q of schedule.ltbi.reevaluations) {
    if (!q || !isIsoDate(q.cxrDate)) continue;
    events.push({
      uidLocal: `r-${series}-${seq++}`, discreet,
      title: discreet ? '回診紀錄' : `${baseTitle}｜中斷後重新評估（胸部 X 光）`,
      description: discreet ? '請依醫囑回診。' : q.pretreatment ? `開始服藥前之重新評估（距原訂開始日已超過 1 個月）：身體檢查、臨床評估與胸部 X 光，已排除活動性結核病後才開始服藥（第一個服藥日 ${q.gapTo}）。` : `${q.gapFrom ? `中斷超過 1 個月（${q.gapFrom} 至 ${q.gapTo}${Number.isFinite(q.gapDays) ? `，${q.gapDays} 天` : ''}）` : `中斷可能超過 1 個月（未提供最後服藥日；至 ${q.gapTo}${Number.isFinite(q.gapDays) ? `，最長可能 ${q.gapDays} 天` : ''}）`}後之重新評估：身體檢查、臨床評估與胸部 X 光，已排除活動性結核病後才接續服藥（預計接續日 ${q.gapTo}）。`,
      date: q.cxrDate, time: time || undefined, durationMinutes: opts.durationMinutes || 15,
      rrule: { freq: 'DAILY', count: 1, byDay: undefined }, exdates: [], alarmMinutesBefore: alarm, kind: 'reevaluation', phaseId: schedule.phases[0].id, scope: 'reevaluation',
    });
  }
  for (const ph of schedule.phases) {
    const detail = opts.phaseDetails && opts.phaseDetails[ph.id];
    const ds = Array.isArray(ph.drugSchedules) ? ph.drugSchedules : [];
    // 有劑量期間之藥物（如兒童 EMB 第 3 個月起改 15 mg/kg）：各期間各自成為一筆提醒，文字為該期間之劑量
    const dsx = ds.flatMap((d) => (Array.isArray(d.dosePeriods) && d.dosePeriods.length > 1 ? d.dosePeriods.filter((q) => q && Array.isArray(q.dates) && q.dates.length && typeof q.doseText === 'string').map((q) => ({ ...d, dates: q.dates, doseMg: q.doseMg, doseText: q.doseText, periodNote: q.note || '此期間之劑量' })) : [d]));
    const same = (d) => !d.periodNote && d.dates.length === ph.doseDates.length;
    const everyDay = dsx.filter(same), partial = dsx.filter((d) => !same(d) && d.dates.length);
    const txt = (d) => `${d.name}${typeof d.doseText === 'string' && d.doseText ? ` ${d.doseText}` : d.doseMg ? ` ${d.doseMg} mg` : ''}`;
    const auto = everyDay.length && !discreet ? everyDay.map(txt).join('、') : '';
    mk(ph, ph.label, ph.weekdays || [0, 1, 2, 3, 4, 5, 6], detail || auto);
    // 每週 3 次或限期使用之藥物：依 drugSchedules 自動建立獨立提醒
    const groups = {};
    for (const d of partial) (groups[d.dates.join(',')] ||= []).push(d);
    for (const g of Object.values(groups)) {
      const names = g.map(txt).join('、');
      const tag = g[0].periodNote ? '此期間之劑量' : g[0].frequency === 'tiw' ? '每週 3 次' : '限期';
      mkDates(ph, `${ph.label}：${g[0].periodNote ? '劑量依期間調整之' : tag}藥物`, g[0].dates, discreet ? '' : (!g[0].periodNote && g[0].frequency === 'tiw' && names.includes('每週 3 次') ? names : `${names}（${g[0].periodNote ? g[0].periodNote : g[0].frequency === 'tiw' ? '每週 3 次' : '僅於此期間使用'}）`), 'drug');
    }
    for (const x of opts.extraWeekdayReminders || []) {
      if (!x || !Array.isArray(x.weekdays)) continue;
      if (x.phaseId && x.phaseId !== ph.id) continue;
      mk(ph, `${ph.label}：${x.label}`, x.weekdays, discreet ? '' : x.label, 'extra');
    }
  }
  fire(trace, 'ICS-EVENTS', { phases: schedule.phases.length, time, discreet }, `${events.length} 個重複事件`);
  if (discreet) fire(trace, 'ICS-DISCREET', { discreet: true }, '標題與內容不含疾病及藥名');
  const endUndefined = schedule.endUndefined === true || schedule.partial === true;
  const evAlerts = [];
  // 「回診決定後續處方」之事件由 buildFollowUps 產生（僅一處產生，避免同日重複）；此處僅回報旗標與警示
  if (schedule.ungated === true) for (const e of events) if (e.kind === 'medication' && !discreet) e.description = `（手動排程：未經本工具檢核處方之適用性與劑量，不含藥物名稱）\n${e.description || ''}`;
  const pendingDrugOnly = Array.isArray(schedule.pendingDrugs) && schedule.pendingDrugs.length > 0 && !(Array.isArray(schedule.pendingPhases) && schedule.pendingPhases.length > 0);
  if (endUndefined && !pendingDrugOnly) evAlerts.push(alert('warning', 'SCHEDULE_END_UNDEFINED', '後續階段尚未決定：行事曆不含完治日', `提醒僅涵蓋已確定之階段${isIsoDate(schedule.endDate) ? `（至 ${schedule.endDate}）` : ''}；請一併匯出追蹤事件（buildFollowUps 於該日產生「回診決定後續處方」）。`, cite('第四章', '4.3'), 'TOOL'));
  // 4.7：血液透析病人透析當天的藥於透析後服用
  const dial = schedule.dialysis && typeof schedule.dialysis === 'object' && schedule.dialysis.hemodialysis === true ? schedule.dialysis : null;
  if (dial) {
    const wd = Array.isArray(dial.weekdays) && dial.weekdays.length && dial.weekdays.every((x) => Number.isInteger(x) && x >= 0 && x <= 6) ? dial.weekdays : null;
    const NOTE = '透析當天的藥建議於透析後服用。';
    if (wd) { for (const ph of schedule.phases) mk(ph, `${ph.label}：透析日——今日的藥請於透析後服用`, wd, NOTE, 'extra'); }
    else for (const e of events) if (e.kind === 'medication') e.description = `${e.description || ''}${e.description ? '\n' : ''}${NOTE}`;
    fire(trace, 'DOSE-HD-TIMING', { dialysisWeekdays: wd }, wd ? '於透析日加上提醒' : '每則提醒加註');
  }
  // n5：排程（buildSchedule）已提出之警示不重複輸出
  const have = new Set((Array.isArray(schedule.alerts) ? schedule.alerts : []).map((a) => a && a.code));
  return { ok: true, events, endUndefined, alerts: evAlerts.filter((a) => !have.has(a.code)), trace, errors: [] };
}

/** 將 buildFollowUps 之事件轉為全天提醒事件 */
export function followUpsToEvents(followUps, opts) {
  opts = opts && typeof opts === 'object' ? opts : {};
  const list = Array.isArray(followUps) ? followUps : followUps && followUps.events;
  if (!Array.isArray(list) || list.some((f) => !f || typeof f !== 'object' || !isIsoDate(f.date))) return failure([{ field: 'followUps', code: 'INVALID_INPUT', message: '需傳入追蹤事件' }], { events: [] });
  const trace = [];
  const discreet = !!opts.discreet;
  const series = typeof opts.seriesId === 'string' && /^[\w-]+$/.test(opts.seriesId) ? opts.seriesId : `s${ymd(list.length ? list.map((f) => f.date).sort()[0] : '')}`;
  const ord = {};
  const events = list.map((f) => ({
    uidLocal: `b-${series}-${['lab', 'sputum', 'cxr', 'vision', 'post', 'visit', 'ecg'].indexOf(f.type)}-${(ord[f.type] = (ord[f.type] || 0) + 1)}`, discreet,
    title: discreet ? '回診/檢查提醒' : f.label,
    description: discreet ? '請依約回診。' : f.detail || '',
    date: f.date, time: opts.time || undefined, durationMinutes: 30,
    alarmMinutesBefore: opts.alarmMinutesBefore === undefined ? (opts.time ? 60 : null) : opts.alarmMinutesBefore, kind: 'followup', followUpType: f.type,
  }));
  fire(trace, 'ICS-EVENTS', { followUps: list.length, discreet }, `${events.length} 個追蹤事件`);
  if (discreet) fire(trace, 'ICS-DISCREET', { discreet: true }, '標題與內容不含疾病及藥名');
  return { ok: true, events, trace, errors: [] };
}

/** 簡易 ICS 解析（供測試與匯入預覽）：回傳 VEVENT 陣列 */
export function parseIcs(text) {
  if (typeof text !== 'string') return [];
  const unfolded = text.replace(/\r\n[ \t]/g, '').split(/\r\n|\n/);
  const events = [];
  let cur = null, inAlarm = false;
  for (const line of unfolded) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; continue; }
    if (line === 'END:VEVENT') { events.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (line === 'BEGIN:VALARM') { inAlarm = true; cur.hasAlarm = true; continue; }
    if (line === 'END:VALARM') { inAlarm = false; continue; }
    if (inAlarm) continue;
    const idx = line.indexOf(':');
    const key = line.slice(0, idx), val = line.slice(idx + 1);
    const name = key.split(';')[0];
    const toIso = (v) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    if (name === 'DTSTART') { cur.date = toIso(val); cur.allDay = key.includes('VALUE=DATE'); cur.time = cur.allDay ? null : `${val.slice(9, 11)}:${val.slice(11, 13)}`; cur.tzid = (/TZID=([^;:]+)/.exec(key) || [])[1] || null; }
    else if (name === 'RRULE') { cur.rrule = Object.fromEntries(val.split(';').map((p) => p.split('='))); }
    else if (name === 'EXDATE') cur.exdates.push(...val.split(',').map(toIso));
    else if (name === 'SUMMARY') cur.summary = val.replace(/\\n/g, '\n').replace(/\\([;,\\])/g, '$1');
    else if (name === 'DESCRIPTION') cur.description = val.replace(/\\n/g, '\n').replace(/\\([;,\\])/g, '$1');
    else if (name === 'UID') cur.uid = val;
    else if (name === 'SEQUENCE') cur.sequence = +val;
    else if (name === 'LAST-MODIFIED') cur.lastModified = val;
  }
  return events;
}
/** 展開單一事件（parseIcs 之輸出或 buildIcs 之輸入）為實際發生日期 */
export function expandEventDates(ev) {
  if (!ev || typeof ev !== 'object' || !isIsoDate(ev.date)) return [];
  const r = ev.rrule;
  if (!r || typeof r !== 'object') return [ev.date];
  const num = (x) => (typeof x === 'number' || (typeof x === 'string' && /^\d+$/.test(x)) ? +x : NaN);
  const freq = r.freq || r.FREQ;
  let count = num(r.count ?? r.COUNT), interval = num(r.interval ?? r.INTERVAL ?? 1);
  if (!Number.isInteger(count) || count < 1 || count > 5000) return [ev.date];
  if (!Number.isInteger(interval) || interval < 1 || interval > 52) interval = 1;
  const byRaw = Array.isArray(r.byDay) ? r.byDay : (typeof r.BYDAY === 'string' ? r.BYDAY.split(',') : null);
  const by = byRaw ? byRaw.filter((c) => DAY_CODES.includes(c)) : null;
  const ex = new Set(Array.isArray(ev.exdates) ? ev.exdates : []);
  const out = [];
  if (freq === 'DAILY') { for (let k = 0; k < count; k++) out.push(addDays(ev.date, k * interval)); }
  else {
    const wds = by && by.length ? by.map((c) => DAY_CODES.indexOf(c)) : [weekday(ev.date)];
    let d = ev.date, n = 0, guard = 0;
    while (n < count && guard++ < 40000) {
      const weekIdx = Math.floor(diffDays(addDays(ev.date, -weekday(ev.date)), d) / 7);
      if (wds.includes(weekday(d)) && weekIdx % interval === 0) { out.push(d); n++; }
      d = addDays(d, 1);
    }
  }
  return out.filter((d) => !ex.has(d));
}

/**
 * Google 日曆「建立活動」範本網址（單次或重複事件；不支援 EXDATE，中斷日請改用 .ics 匯入）。
 */
export function googleCalendarUrl(e) {
  const errs = validateEvent(e, 0);
  if (errs.length) return failure(errs);
  // Google 範本網址不能表達 EXDATE；不要回傳會遺漏排除日期的可用連結。
  if (e.exdates?.length) return { ...failure([{ field: 'exdates', code: 'GOOGLE_EXDATES_UNSUPPORTED', message: '此事件含排除日期，請以 .ics 檔匯入' }]), hasExdates: true };
  let dates;
  if (e.time) {
    const dur = Number.isInteger(e.durationMinutes) && e.durationMinutes > 0 ? e.durationMinutes : 15;
    const [h, m] = e.time.split(':').map(Number);
    const endMin = h * 60 + m + dur;
    const endDate = addDays(e.date, Math.floor(endMin / 1440));
    const eh = String(Math.floor((endMin % 1440) / 60)).padStart(2, '0'), em = String(endMin % 60).padStart(2, '0');
    dates = `${ymd(e.date)}T${hms(e.time)}/${ymd(endDate)}T${eh}${em}00`;
  } else dates = `${ymd(e.date)}/${ymd(addDays(e.date, 1))}`;
  const q = [['action', 'TEMPLATE'], ['text', e.title], ['dates', dates], ['ctz', TZID]];
  if (e.description) q.push(['details', e.description]);
  if (e.location) q.push(['location', e.location]);
  if (e.rrule) q.push(['recur', `RRULE:${rruleString(e.rrule)}`]);
  const url = 'https://calendar.google.com/calendar/render?' + q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return { ok: true, url, hasExdates: false, errors: [] };
}
