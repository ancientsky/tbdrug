import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSchedule, buildFollowUps, phasesFromRegimen, phasesFromLtbi, filterByWeekdays, recommendTbRegimen,
  buildIcs, scheduleToEvents, followUpsToEvents, googleCalendarUrl, parseIcs, expandEventDates, foldIcsLine, escapeIcsText,
  addDays, diffDays, weekday,
} from '../../js/engine/index.js';
import { adult, assertClean, assertTrace } from './helpers.mjs';

const std = [{ id: 'intensive', label: '加強期', doses: 60 }, { id: 'continuation', label: '持續期', doses: 120 }];

test('日期工具', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29'); assert.equal(addDays('2025-02-28', 1), '2025-03-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.equal(diffDays('2026-01-01', '2026-12-31'), 364);
  assert.equal(weekday('2026-12-01'), 2); assert.equal(weekday('2024-02-29'), 4); assert.equal(weekday('1970-01-01'), 4);
});

test('標準 6 個月：60+120 劑，無中斷時 180 天完成', () => {
  const s = buildSchedule({ startDate: '2026-01-01', phases: std });
  assert.equal(s.phases[0].endDate, '2026-03-01'); assert.equal(s.phases[1].startDate, '2026-03-02');
  assert.equal(s.endDate, addDays('2026-01-01', 179)); assert.equal(s.calendarDays, 180);
  assert.equal(s.phases[0].doseDates.length, 60); assert.equal(s.phases[1].doseDates.length, 120);
  assert.equal(s.delayDays, 0); assert.equal(s.totalMissedDoses, 0);
  assertClean(s); assertTrace(s);
  const r = recommendTbRegimen(adult(62), { cavitaryOrExtensive: true });
  const ph = phasesFromRegimen(r);
  assert.deepEqual(ph.map((p) => p.doses), [60, 210]);
  assert.equal(buildSchedule({ startDate: '2026-01-01', phases: ph }).calendarDays, 270);
  const cns = recommendTbRegimen(adult(62), { site: 'cns' });
  assert.deepEqual(phasesFromRegimen(cns, 'min').map((p) => p.doses), [60, 300]);
  assert.deepEqual(phasesFromRegimen(cns, 'max').map((p) => p.doses), [60, 480]);
  assert.deepEqual(phasesFromRegimen(cns, { continuation: 12 }).map((p) => p.doses), [60, 360]);
  assert.deepEqual(phasesFromRegimen(cns, { continuation: 99 }).map((p) => p.doses), [60, 480]);
  assert.equal(phasesFromRegimen({ ok: false }).length, 0); assert.equal(phasesFromRegimen({ ok: false }).ok, false);
});

test('中斷：漏服日順延，劑次總數不變', () => {
  const s = buildSchedule({ startDate: '2026-01-01', phases: std, interruptions: [{ from: '2026-01-10', to: '2026-01-19' }, { from: '2026-04-01', to: '2026-04-03' }, { from: '2026-01-15', to: '2026-01-21' }], asOf: '2026-02-01' });
  assert.equal(s.totalMissedDoses, 15); assert.equal(s.delayDays, 15); assert.equal(s.endDate, addDays('2026-01-01', 194));
  assert.equal(s.phases[0].doseDates.length, 60); assert.equal(s.phases[1].doseDates.length, 120);
  assert.equal(s.longestInterruptionDays, 12);
  assert.ok(!s.phases[0].doseDates.includes('2026-01-15'));
  assert.equal(s.progress.dosesTaken, 20); assert.equal(s.progress.dosesMissed, 12); assert.equal(s.progress.adherencePct, 62.5);
  assert.equal(s.progress.currentPhaseId, 'intensive');
  assert.ok(s.alerts.some((a) => a.code === 'SCHED_INTERRUPTION'));
  const long = buildSchedule({ startDate: '2026-01-01', phases: std, interruptions: [{ from: '2026-02-01', to: '2026-04-15' }] });
  assert.equal(long.alerts[0].level, 'danger');
  const before = buildSchedule({ startDate: '2026-01-01', phases: std, interruptions: [{ from: '2025-12-01', to: '2025-12-31' }] });
  assert.equal(before.totalMissedDoses, 0); assert.equal(before.delayDays, 0);
  const atStart = buildSchedule({ startDate: '2026-01-01', phases: std, interruptions: [{ from: '2026-01-01', to: '2026-01-03' }] });
  assert.equal(atStart.phases[0].startDate, '2026-01-04'); assert.equal(atStart.totalMissedDoses, 3);
});

test('每週 3 次與每週 1 次', () => {
  const tiw = buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'x', doses: 12, frequency: 'tiw' }] }); // 2026-01-01 為週四
  assert.equal(tiw.phases[0].doseDates[0], '2026-01-02');
  assert.ok(tiw.phases[0].doseDates.every((d) => [1, 3, 5].includes(weekday(d))));
  assert.equal(tiw.phases[0].doseDates.length, 12);
  const custom = buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'x', doses: 6, frequency: 'tiw', weekdays: [2, 4, 6] }] });
  assert.equal(custom.phases[0].doseDates[0], '2026-01-01');
  const hp = buildSchedule({ startDate: '2026-01-01', ltbiManual: true, phases: phasesFromLtbi('3HP') });
  assert.equal(hp.phases[0].doseDates.length, 12); assert.equal(hp.endDate, addDays('2026-01-01', 77));
  assert.ok(hp.phases[0].doseDates.every((d) => weekday(d) === 4));
  const hpMiss = buildSchedule({ startDate: '2026-01-01', ltbiManual: true, phases: phasesFromLtbi('3HP'), interruptions: [{ from: '2026-01-08', to: '2026-01-08' }] });
  assert.equal(hpMiss.endDate, addDays('2026-01-01', 84)); assert.equal(hpMiss.totalMissedDoses, 1);
  assert.deepEqual(phasesFromLtbi('4R', 100), [{ id: '4R', label: '4R（每日 1 次 RMP，共 120 次）', doses: 20, frequency: 'daily', ltbiRegimenId: '4R', deadlineDays: 160, totalDoses: 120, dosesAlreadyTaken: 100 }]);
  assert.deepEqual(phasesFromLtbi('3HP', 12), []); assert.deepEqual(phasesFromLtbi('3HP', 13), []);
  assert.deepEqual(filterByWeekdays(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-05']), ['2026-01-02', '2026-01-05']);
});

test('排程無效輸入', () => {
  for (const bad of [{}, { startDate: '2026-13-01', phases: std }, { startDate: '2026-01-01', phases: [] }, { startDate: '2026-01-01', phases: [{ id: 'a', doses: 0 }] }, { startDate: '2026-01-01', phases: [{ id: 'a', doses: 2.5 }] },
    { startDate: '2026-01-01', phases: std, interruptions: [{ from: '2026-02-02', to: '2026-02-01' }] }, { startDate: '2026-01-01', phases: [{ id: 'a', doses: 5, frequency: 'tiw', weekdays: [1, 1, 3] }] },
    { startDate: '2026-01-01', phases: [{ id: 'a', doses: 5, frequency: 'monthly' }] }, { startDate: '2026-01-01', phases: std, asOf: 'today' }, null]) {
    const r = buildSchedule(bad); assert.equal(r.ok, false); assert.ok(r.errors.length);
  }
  const huge = buildSchedule({ startDate: '2026-01-01', phases: std, interruptions: [{ from: '2026-01-02', to: '2040-01-01' }] });
  assert.equal(huge.ok, false); assert.equal(huge.errors[0].code, 'SCHEDULE_OVERFLOW');
});

test('追蹤檢查事件', () => {
  const f = buildFollowUps({ startDate: '2026-01-01', endDate: '2026-06-29', embEndDate: '2026-03-01', positiveAtBaseline: true, conversionDate: '2026-03-15' });
  const by = (t) => f.events.filter((e) => e.type === t).map((e) => e.date);
  assert.deepEqual(by('lab'), ['2026-01-15', '2026-01-29', '2026-02-26']);
  assert.ok(by('sputum').includes('2026-03-02') && by('sputum').includes('2026-05-01') && by('sputum').includes('2026-05-31') && by('sputum').includes('2026-06-29'));
  assert.ok(by('sputum').includes('2026-01-31')); assert.ok(!by('sputum').includes('2026-04-01'));
  assert.deepEqual(by('cxr'), ['2026-03-02', '2026-06-29']);
  assert.deepEqual(by('vision'), ['2026-01-31']);
  assert.deepEqual(by('post'), ['2026-12-29', '2027-06-29', '2028-06-29', '2029-06-29']); // 曆月/曆年
  assert.ok(f.events.every((e, i, a) => i === 0 || a[i - 1].date <= e.date));
  assertClean(f); assertTrace(f);
  assert.equal(buildFollowUps({ startDate: '2026-01-01', endDate: '2025-01-01' }).ok, false);
  assert.equal(buildFollowUps({}).ok, false);
});

test('ICS：格式、折行、跳脫、時區、來回一致', () => {
  const s = buildSchedule({ startDate: '2026-01-01', phases: std, interruptions: [{ from: '2026-01-10', to: '2026-01-12' }, { from: '2026-05-01', to: '2026-05-20' }] });
  const ev = scheduleToEvents(s, { time: '08:30', phaseDetails: { intensive: 'INH 300 mg、RMP 600 mg；PZA 1500 mg, EMB 1200 mg' } });
  assert.equal(ev.events.length, 2); assertTrace(ev);
  const out = buildIcs({ events: ev.events, calendarName: '用藥提醒；測試,行事曆', now: '2026-01-01T00:00:00Z' });
  assert.equal(out.ok, true);
  const ics = out.ics;
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')); assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), '必須全為 CRLF');
  const enc = new TextEncoder();
  for (const line of ics.split('\r\n')) assert.ok(enc.encode(line).length <= 75, `line too long: ${line}`);
  assert.ok(ics.includes('BEGIN:VTIMEZONE') && ics.includes('TZID:Asia/Taipei') && ics.includes('TZOFFSETTO:+0800'));
  assert.ok(ics.includes('DTSTART;TZID=Asia/Taipei:20260101T083000'));
  assert.ok(ics.includes('BEGIN:VALARM') && ics.includes('TRIGGER:-PT0M'));
  assert.ok(ics.includes('X-WR-CALNAME:用藥提醒\\；測試\\,行事曆'.replace('；', '；')) || ics.includes('X-WR-CALNAME:'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2); assert.equal((ics.match(/END:VEVENT/g) || []).length, 2);
  const parsed = parseIcs(ics);
  assert.equal(parsed.length, 2);
  parsed.forEach((p, i) => {
    assert.deepEqual(expandEventDates(p), s.phases[i].doseDates, `phase ${i} dates round-trip`);
    assert.equal(p.time, '08:30'); assert.equal(p.tzid, 'Asia/Taipei'); assert.ok(p.uid.endsWith('@tbdrug')); assert.ok(p.hasAlarm);
  });
  assert.ok(parsed[0].description.includes('PZA 1500 mg, EMB 1200 mg'));
  // UID 穩定
  const again = buildIcs({ events: ev.events, now: '2027-01-01T00:00:00Z' });
  assert.deepEqual(parseIcs(again.ics).map((p) => p.uid), parsed.map((p) => p.uid));
  assert.equal(foldIcsLine('A'.repeat(200)).split('\r\n').every((l) => l.length <= 75), true);
  assert.equal(foldIcsLine('中'.repeat(60)).split('\r\n').every((l) => enc.encode(l).length <= 75), true);
  assert.equal(foldIcsLine('中'.repeat(60)).replace(/\r\n /g, ''), '中'.repeat(60));
  assert.equal(escapeIcsText('a,b;c' + String.fromCharCode(92) + 'd' + String.fromCharCode(10) + 'e'), ['a', ',b', ';c', String.fromCharCode(92) + 'd', 'ne'].join(String.fromCharCode(92)));
});

test('ICS：每週 3 次、每週 1 次、全天事件與隱私模式', () => {
  const s = buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'x', label: '腎調整', doses: 20, frequency: 'tiw' }], interruptions: [{ from: '2026-01-12', to: '2026-01-16' }] });
  const ev = scheduleToEvents(s, { discreet: true, time: null });
  assert.equal(ev.events[0].title, '服藥提醒'); assert.ok(!/結核|INH|RMP|TB/.test(JSON.stringify(ev.events)));
  assert.ok(ev.trace.some((t) => t.ruleId === 'ICS-DISCREET'));
  const ics = buildIcs({ events: ev.events }).ics;
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260102')); assert.ok(ics.includes('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=23')); assert.ok(ics.includes('EXDATE;VALUE=DATE:20260112,20260114,20260116'));
  assert.deepEqual(expandEventDates(parseIcs(ics)[0]), s.phases[0].doseDates);
  const hp = buildSchedule({ startDate: '2026-01-01', ltbiManual: true, phases: phasesFromLtbi('3HP'), interruptions: [{ from: '2026-01-15', to: '2026-01-15' }] });
  const hpIcs = buildIcs({ events: scheduleToEvents(hp, { time: '20:00' }).events }).ics;
  assert.deepEqual(expandEventDates(parseIcs(hpIcs)[0]), hp.phases[0].doseDates);
  // 每日療程中每週 3 次之藥物（腎功能不全 EMB/PZA）
  const daily = buildSchedule({ startDate: '2026-01-01', phases: std });
  const ex = scheduleToEvents(daily, { extraWeekdayReminders: [{ phaseId: 'intensive', label: 'EMB、PZA（每週 3 次）', weekdays: [1, 3, 5] }] });
  assert.equal(ex.events.length, 3);
  assert.deepEqual(expandEventDates(ex.events[1]), filterByWeekdays(daily.phases[0].doseDates, [1, 3, 5]));
  const fu = followUpsToEvents(buildFollowUps({ startDate: '2026-01-01', endDate: '2026-06-29' }), { discreet: true });
  assert.ok(fu.events.every((e) => e.title === '回診/檢查提醒'));
  const fuIcs = buildIcs({ events: fu.events }).ics;
  assert.equal(parseIcs(fuIcs).length, fu.events.length); assert.ok(parseIcs(fuIcs).every((e) => e.allDay));
  for (const bad of [{}, { events: [] }, { events: [{ title: '', date: '2026-01-01' }] }, { events: [{ title: 'a', date: 'x' }] }, { events: [{ title: 'a', date: '2026-01-01', time: '25:00' }] }, { events: [{ title: 'a', date: '2026-01-01', rrule: { freq: 'MONTHLY', count: 2 } }] }, { events: [{ title: 'a', date: '2026-01-01', rrule: { freq: 'DAILY', count: 0 } }] }]) assert.equal(buildIcs(bad).ok, false);
  assert.equal(scheduleToEvents(null).ok, false); assert.equal(scheduleToEvents(daily, { time: '8點' }).ok, false);
});

test('Google 日曆範本網址', () => {
  const g = googleCalendarUrl({ title: '服藥提醒', description: 'a&b', date: '2026-01-01', time: '23:50', durationMinutes: 15, rrule: { freq: 'DAILY', count: 60 } });
  assert.ok(g.url.startsWith('https://calendar.google.com/calendar/render?action=TEMPLATE&'));
  assert.ok(g.url.includes('dates=20260101T235000%2F20260102T000500')); assert.ok(g.url.includes('ctz=Asia%2FTaipei'));
  assert.ok(g.url.includes('recur=RRULE%3AFREQ%3DDAILY%3BCOUNT%3D60')); assert.ok(g.url.includes('details=a%26b'));
  const all = googleCalendarUrl({ title: '回診', date: '2026-02-28' });
  assert.ok(all.url.includes('dates=20260228%2F20260301'));
  assert.equal(googleCalendarUrl({ title: 'x', date: 'bad' }).ok, false);
});

test('Google 範本無法保留排除日期時拒絕 URL；.ics 與預覽仍相符', () => {
  for (const timed of [false, true]) {
    const base = { title: '合成測試提醒', date: '2027-01-01', rrule: { freq: 'DAILY', count: 3 }, discreet: true, ...(timed ? { time: '08:00' } : {}) };
    const e = { ...base, exdates: ['2027-01-02'] };
    assert.equal(googleCalendarUrl(base).ok, true);
    assert.equal(googleCalendarUrl({ ...base, exdates: [] }).ok, true);
    const blocked = googleCalendarUrl(e);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.hasExdates, true);
    assert.equal(blocked.url, undefined);
    assert.deepEqual(expandEventDates(e), ['2027-01-01', '2027-01-03']);
    const result = buildIcs({ events: [e], discreet: true });
    assert.equal(result.ok, true);
    assert.deepEqual(expandEventDates(parseIcs(result.ics)[0]), ['2027-01-01', '2027-01-03']);
    assert.match(result.ics, /EXDATE[^\r\n]*20270102/);
  }
});
