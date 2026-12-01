// 第十輪審查：M1（排程內中斷之重新評估紀錄）、m1a–m6、limitations
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { mulberry32 } from './helpers.mjs';
import { contradictions, leaks, unsorted, REASSURING_CODES } from './alert-scan.mjs';

const A = { ageYears: 40, weightKg: 60 };
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const codes = (a) => a.findings.map((f) => f.code);
const rnd = mulberry32(1010);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (x) => rnd() < x;

test('M1 LTBI 排程內之中斷 >1 個月：須有該次中斷後之重新評估紀錄，否則不產生排程、不可匯出；不得有安心訊息與危險警示並存', () => {
  const p = { ageYears: 40, weightKg: 72.7 }, rec = E.recommendLtbi(p, C);
  const ph = () => E.phasesFromLtbiRecommendation(rec, '9H', { courseType: 'new' });
  const base = { startDate: '2026-03-02', interruptions: [{ from: '2026-03-15', to: '2026-04-20' }] };
  const s = E.buildSchedule({ ...base, phases: ph() });
  assert.equal(s.ok, false); assert.equal(s.valid, false); assert.equal(s.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.deepEqual(s.phases, []); assert.equal(s.ltbi.needCxr, true); assert.deepEqual(s.ltbi.unevaluatedGap, { from: '2026-03-14', to: '2026-04-21', days: 38 });
  assert.ok(s.errors[0].message.includes('2026-03-14') && s.errors[0].message.includes('不可匯出')); assert.ok(!s.alerts.some((a) => REASSURING_CODES.includes(a.code)));
  assert.equal(E.scheduleToEvents(s, {}).ok, false);
  // 不可以確認略過；胸部 X 光日期須在中斷後、接續日前 30 天內
  for (const re of [{ reevaluatedAfterGap: true }, { reevaluationCxrDate: '2026-04-18' }, { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-10' }, { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-04-25' }, { reevaluatedAfterGap: true, reevaluationCxrDate: 'x' }]) assert.equal(E.buildSchedule({ startDate: '2026-03-02', phases: ph(), interruptions: [{ from: '2026-03-15', to: '2026-04-20', reevaluation: re }], selection: { confirmedByExpert: true } }).ok, false, JSON.stringify(re));
  const ok = E.buildSchedule({ startDate: '2026-03-02', phases: ph(), interruptions: [{ from: '2026-03-15', to: '2026-04-20', reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-04-18' } }] });
  assert.equal(ok.ok, true); assert.equal(ok.valid, true); assert.equal(ok.ltbi.needCxr, true); assert.deepEqual(ok.ltbi.reevaluations.map((q) => [q.gapFrom, q.gapTo, q.gapDays, q.cxrDate]), [['2026-03-14', '2026-04-21', 38, '2026-04-18']]);
  assert.ok(!ok.alerts.some((a) => a.level === 'danger')); assert.ok(ok.alerts.some((a) => a.code === 'LTBI_REEVALUATED' && a.level === 'info'));
  const ev = E.scheduleToEvents(ok, {}); assert.equal(ev.ok, true); const re = ev.events.filter((e) => e.kind === 'reevaluation'); assert.equal(re.length, 1); assert.equal(re[0].date, '2026-04-18'); assert.ok(re[0].title.includes('重新評估') && re[0].description.includes('38 天'));
  assert.ok(!E.scheduleToEvents(ok, { discreet: true }).events.some((e) => /X 光|結核/.test(e.title + e.description)));
  // 兩段中斷：各自需要紀錄
  const two = (r1, r2) => E.buildSchedule({ startDate: '2026-03-02', phases: ph(), interruptions: [{ from: '2026-03-15', to: '2026-04-20', reevaluation: r1 }, { from: '2026-06-01', to: '2026-07-10', reevaluation: r2 }] });
  const R1 = { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-04-18' }, R2 = { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-07-08' };
  assert.equal(two(R1, undefined).ok, false); assert.equal(two(undefined, R2).ok, false); assert.equal(two(R1, R1).ok, false); assert.equal(two(R1, R2).ok, true); assert.equal(two(R1, R2).ltbi.reevaluations.length, 2);
  // 中斷 ≤30 天不需紀錄
  const short = E.buildSchedule({ startDate: '2026-03-02', phases: ph(), interruptions: [{ from: '2026-03-15', to: '2026-04-05' }] }); assert.equal(short.ok, true); assert.equal(short.ltbi.needCxr, false); assert.ok(short.alerts.some((a) => a.code === 'LTBI_SCHEDULE_OK')); assert.ok(!short.alerts.some((a) => a.level === 'danger'));
  // 手動模式亦同
  assert.equal(E.buildSchedule({ startDate: '2026-03-02', ltbiManual: true, phases: E.phasesFromLtbi('9H'), interruptions: base.interruptions }).ok, false);
  // 通則掃描（含令人安心之警示代碼清單）
  assert.deepEqual(contradictions, {}); assert.deepEqual(leaks, {}); assert.deepEqual(unsorted, {}); assert.ok(['LTBI_SCHEDULE_OK', 'LTBI_CONTINUE', 'LTBI_COMPLETED'].every((c) => REASSURING_CODES.includes(c)));
  // TB：中斷 14–59 天帶有「中斷與例外」評估之指引，≥60 天不可匯出；皆無安心訊息與危險警示並存
  const tb = E.recommendTbRegimen(A, {});
  for (const len of [14, 30, 59]) { const t = E.buildSchedule({ startDate: '2026-03-02', regimen: tb, interruptions: [{ from: '2026-03-20', to: E.addDays('2026-03-20', len - 1) }] }); assert.equal(t.ok, true); const a = t.alerts.find((x) => x.code === 'SCHED_INTERRUPTION'); assert.equal(a.level, 'warning'); assert.ok(a.detail.includes('中斷與例外')); assert.ok(!t.alerts.some((x) => x.level === 'success')); }
  const t60 = E.buildSchedule({ startDate: '2026-03-02', regimen: tb, interruptions: [{ from: '2026-03-20', to: E.addDays('2026-03-20', 59) }] }); assert.equal(t60.valid, false); assert.equal(E.scheduleToEvents(t60, {}).ok, false);
});

test('M1 fuzz：含任何未記錄重新評估之 >30 天中斷的 LTBI 排程一律不產生行事曆', () => {
  let n = 0, gt30 = 0, exported = 0, withRec = 0;
  for (let i = 0; i < 3000; i++) {
    const p = { ageYears: pick([8, 20, 45, 70]), weightKg: pick([25, 50, 72.7]), sex: pick(['M', 'F']) }, ctx = { ...C, indexDst: pick(['susceptible', 'unknown', 'inh_r', 'rmp_r', 'mdr']) };
    const r = E.recommendLtbi(p, ctx); if (!r.ok) continue; const el = r.regimens.filter((g) => g.eligible); if (!el.length) continue; const g = pick(el);
    const ph = E.phasesFromLtbiRecommendation(r, g.id, { courseType: 'new', confirmedByExpert: true }); if (!ph.ok) continue; n++;
    const st = '2026-03-02', from = E.addDays(st, 7 + Math.floor(rnd() * 30)), len = 1 + Math.floor(rnd() * 120), to = E.addDays(from, len - 1);
    const record = chance(0.4) ? { reevaluatedAfterGap: chance(0.9), reevaluationCxrDate: E.addDays(to, -Math.floor(rnd() * 50)) } : undefined;
    const s = E.buildSchedule({ startDate: st, phases: [...ph], interruptions: [{ from, to, reevaluation: record }] });
    const ev = E.scheduleToEvents(s, {}), tag = JSON.stringify({ id: g.id, from, len, record });
    // 以獨立方式重算：中斷前最後一劑與中斷後第一劑
    // 獨立之預期（每日給藥之處方）：中斷落在療程內時，中斷前最後一劑為 from 前一日、接續日為 to 次日 → 間隔 len+1 天
    const plannedEnd = E.buildSchedule({ startDate: st, phases: [...ph] }).endDate, daily = g.id !== '3HP';
    const last = E.addDays(from, -1), next = daily && from <= plannedEnd ? E.addDays(to, 1) : last;
    if (s.ok) { const gap = s.ltbi.longestGapDays; if (gap > 30) { gt30++; assert.ok(s.ltbi.reevaluations.length >= 1, tag); withRec++; for (const q of s.ltbi.reevaluations) { assert.ok(q.cxrDate > q.gapFrom && q.cxrDate <= q.gapTo && E.diffDays(q.cxrDate, q.gapTo) <= 30, tag); } if (ev.ok) { exported++; assert.ok(ev.events.some((e) => e.kind === 'reevaluation'), tag); } }
      assert.ok(!(s.alerts.some((a) => a.level === 'danger') && s.alerts.some((a) => ['LTBI_SCHEDULE_OK'].includes(a.code))), tag); }
    else { assert.equal(ev.ok, false, tag); if (g.id !== '3HP' && E.diffDays(last, next) > 30 && !(record && record.reevaluatedAfterGap)) assert.equal(s.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED', tag); }
    if (g.id !== '3HP' && E.diffDays(last, next) > 30 && !(record && record.reevaluatedAfterGap === true)) assert.equal(s.ok, false, '未記錄重新評估卻產生排程: ' + tag);
  }
  assert.ok(n > 1500 && withRec > 50, `${n}/${gt30}/${exported}/${withRec}`); assert.equal(gt30, withRec);
});

test('m1a／m1b 重啟未提供最後服藥日時接續與排程守門一致；已服 0 劑而開始日已過 → 尚未開始之療程', () => {
  const hist = { regimenId: '1HP', startDate: '2026-01-05', dosesTaken: 18, resumeDate: '2026-02-21' };
  const x = E.ltbiResume({ ...hist, patient: A, ctx: C });
  assert.equal(x.action, 'restart'); assert.equal(x.reevaluation.required, false); assert.equal(x.schedulable, true);
  const rec = E.recommendLtbi(A, C);
  const g = E.phasesFromLtbiRecommendation(rec, '1HP', { courseType: 'restart', interruption: { resumeDate: '2026-02-21', startDate: '2026-01-05', dosesTaken: 18, regimenId: '1HP' } });
  assert.equal(g.ok, true, JSON.stringify(g.errors)); assert.equal(g.reevaluation.required, false); assert.equal(g.reevaluation.maxGapDays, 30);
  const s = E.buildSchedule({ startDate: '2026-02-21', phases: g }); assert.equal(s.ok, true); assert.equal(s.ltbi.courseType, 'restart'); assert.equal(s.valid, true);
  assert.equal(E.phasesFromLtbiRecommendation(rec, '1HP', { courseType: 'restart', interruption: { resumeDate: '2026-02-21' } }).ok, false); // 無原療程資料：仍為無法判定
  assert.equal(E.phasesFromLtbiRecommendation(rec, '1HP', { courseType: 'restart', interruption: { resumeDate: '2026-02-22', startDate: '2026-01-05', dosesTaken: 18, regimenId: '1HP' } }).ok, false); // 可能達 31 天
  for (let i = 0; i < 800; i++) { const id = pick(['3HP', '1HP', '3HR', '4R', '6H', '9H']), info = E.LTBI_REGIMENS[id], taken = 1 + Math.floor(rnd() * (info.doses - 1)), resume = E.addDays('2026-01-05', (taken - 1) * info.intervalDays + 1 + Math.floor(rnd() * 400));
    const r = E.ltbiResume({ regimenId: id, startDate: '2026-01-05', dosesTaken: taken, resumeDate: resume, patient: A, ctx: C }); if (!r.ok || !['restart', 'reevaluate_then_restart'].includes(r.action)) continue;
    const gg = E.phasesFromLtbiRecommendation(rec, id, { courseType: 'restart', interruption: { resumeDate: resume, startDate: '2026-01-05', dosesTaken: taken, regimenId: id } }); assert.equal(gg.ok, r.action === 'restart', `${id}/${taken}/${resume}`); }
  // m1b
  const z = E.ltbiResume({ regimenId: '9H', startDate: '2026-01-05', dosesTaken: 0, resumeDate: '2026-04-05', patient: A, ctx: C });
  assert.equal(z.action, 'start_new_course'); assert.equal(z.newStartDate, '2026-04-05'); assert.equal(z.deadlineDate, E.addDays('2026-04-05', E.LTBI_REGIMENS['9H'].deadlineDays - 1)); assert.equal(z.needCxr, true);
  assert.ok(!z.alerts.some((a) => a.level === 'success')); const al = z.alerts.find((a) => a.code === 'LTBI_NOT_STARTED'); assert.equal(al.level, 'warning'); assert.ok(al.detail.includes('10.4.4-1') && al.detail.includes('1 個月內的胸部 X 光')); assert.ok(z.trace.some((t) => t.ruleId === 'LTBI-RESUME-NOT-STARTED'));
  assert.equal(E.ltbiResume({ regimenId: '9H', startDate: '2026-04-05', dosesTaken: 0, resumeDate: '2026-04-05', patient: A, ctx: C }).action, 'continue'); // 當日開始：非中斷
});

test('m2 指標個案抗藥使原處方無效：不需病人資料即判定；目標處方依表 10-3', () => {
  const r = E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 30, lastDoseDate: '2026-02-03', resumeDate: '2026-02-05', ctx: { indexDst: 'rmp_r' } });
  assert.equal(r.action, 'switch_regimen'); assert.equal(r.fullCourse, true); assert.deepEqual(r.retreatWith, [{ regimenId: '6H', doses: 180 }, { regimenId: '9H', doses: 270 }]); assert.equal(r.schedulable, false); assert.equal(r.blockedBy, 'LTBI_INDEX_RESISTANT');
  assert.equal(r.alerts[0].code, 'LTBI_RETREAT_INDEX_RESISTANT'); assert.ok(r.actionLabel.includes('已服劑次不採計')); assert.ok(!r.alerts.some((a) => a.level === 'success')); assert.ok(r.alerts.some((a) => a.code === 'RESUME_UNCHECKED' && a.detail.includes('已據以判定')));
  for (const [id, idx, want] of [['9H', 'inh_r', ['4R']], ['3HP', 'inh_r', ['4R']], ['3HP', 'rmp_r', ['6H', '9H']], ['6H', 'mdr', ['6FQ', '9FQ']], ['4R', 'mdr_fq_r', []]]) for (const taken of [5, E.LTBI_REGIMENS[id].doses]) {
    const x = E.ltbiResume({ regimenId: id, startDate: '2026-01-05', dosesTaken: taken, resumeDate: '2027-06-01', ctx: { indexDst: idx } }), tag = id + idx + taken;
    assert.equal(x.action, taken === E.LTBI_REGIMENS[id].doses ? 'retreat_full_course' : 'switch_regimen', tag); assert.deepEqual(x.retreatWith.map((t) => t.regimenId), want, tag); assert.ok(x.retreatWith.every((t) => t.doses === E.LTBI_REGIMENS[t.regimenId].doses));
  }
  // 處方對指標藥敏仍有效者不受影響
  assert.equal(E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 30, lastDoseDate: '2026-02-03', resumeDate: '2026-02-05', ctx: { indexDst: 'inh_r' } }).action, 'continue');
  // 與 ltbiSwitch 一致：不採計已服比例
  assert.equal(E.ltbiSwitch({ fromId: '4R', toId: '9H', dosesTaken: 30, lastDoseDate: '2026-02-03', resumeDate: '2026-02-05', ctx: { indexDst: 'rmp_r' } }).remainingDoses, 270);
});

test('m3／m4 LTBI 審核之療程類型；轉換處方之排程與 ltbiSwitch 之剩餘劑次完全相同', () => {
  const al = (extra) => E.auditLtbiPrescription(A, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], dot: true, ...extra });
  const unk = al({ plannedDoses: 76 }); assert.equal(unk.verdict, 'caution'); const f = unk.findings.find((x) => x.code === 'LTBI_COUNT_SHORT'); assert.equal(f.level, 'warning'); assert.ok(f.detail.includes('若為接續或轉換後之剩餘劑次，請提供原療程資料')); assert.ok(unk.verdictQualifier.includes('未提供原療程資料'));
  assert.equal(al({ plannedDoses: 76, courseType: 'new' }).verdict, 'fail');
  const res = al({ plannedDoses: 76, courseType: 'resume', dosesAlreadyTaken: 44 }); assert.equal(res.verdict, 'pass'); assert.ok(codes(res).includes('LTBI_COUNT_REMAINDER')); assert.ok(!(res.verdictQualifier || '').includes('未提供'));
  assert.equal(al({ plannedDoses: 70, courseType: 'resume', dosesAlreadyTaken: 44 }).verdict, 'fail'); assert.equal(al({ plannedDoses: 80, courseType: 'resume', dosesAlreadyTaken: 44 }).findings.find((x) => x.code === 'LTBI_COUNT_LONG').level, 'warning');
  assert.equal(al({ plannedDoses: 76, courseType: 'resume' }).verdict, 'caution'); assert.equal(al({ plannedDoses: 76, courseType: 'switch', switchFrom: { regimenId: 'zz', dosesTaken: 1 } }).verdict, 'caution');
  assert.equal(al({ plannedDoses: 120 }).verdict, 'pass');
  const rec = E.recommendLtbi(A, C); let n = 0;
  for (let i = 0; i < 600; i++) {
    const from = pick(['3HP', '1HP', '3HR', '4R', '6H', '9H']), to = pick(['3HR', '4R', '6H', '9H', '3HP', '1HP'].filter((x) => x !== from)), taken = Math.floor(rnd() * E.LTBI_REGIMENS[from].doses);
    const sw = E.ltbiSwitch({ fromId: from, toId: to, dosesTaken: taken, lastDoseDate: '2026-03-01', resumeDate: '2026-03-05', patient: A, ctx: C }); if (!sw.ok || sw.remainingDoses === 0) continue; n++;
    const g = E.phasesFromLtbiRecommendation(rec, to, { switchFrom: { regimenId: from, dosesTaken: taken }, interruption: { lastDoseDate: '2026-03-01', resumeDate: '2026-03-05' } }), tag = `${from}→${to}/${taken}`;
    assert.equal(g.ok, true, tag + JSON.stringify(g.errors)); assert.equal(g[0].doses, sw.remainingDoses, tag); assert.equal(g[0].courseType, 'switch'); assert.equal(g[0].switchRemainingDoses, sw.remainingDoses);
    const s = E.buildSchedule({ startDate: '2026-03-05', phases: g }); assert.equal(s.ok, true, tag); assert.equal(s.totalPlannedDoses, sw.remainingDoses, tag); assert.equal(s.ltbi.deadlineApplies, false);
    const items = rec.regimens.find((x) => x.id === to).drugs.map((d) => ({ code: d.drug, doseMg: d.doseMg, frequency: d.frequency }));
    const a = E.auditLtbiPrescription(A, C, { regimenId: to, items, plannedDoses: sw.remainingDoses, dot: true, courseType: 'switch', switchFrom: { regimenId: from, dosesTaken: taken } }); assert.notEqual(a.verdict, 'fail', tag + codes(a)); assert.ok(!codes(a).includes('LTBI_COUNT_SHORT'), tag);
  }
  assert.ok(n > 300, String(n));
  assert.equal(E.phasesFromLtbiRecommendation(rec, '4R', { switchFrom: { regimenId: '9H', dosesTaken: 90 } }).errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); // 轉換亦須中斷資訊
  assert.equal(E.phasesFromLtbiRecommendation(rec, '4R', { switchFrom: { regimenId: 'x', dosesTaken: 1 }, interruption: { lastDoseDate: '2026-03-01', resumeDate: '2026-03-05' } }).ok, false);
  assert.equal(E.phasesFromLtbiRecommendation(rec, '4R', { switchFrom: { regimenId: '9H', dosesTaken: 90 }, courseType: 'resume', interruption: { lastDoseDate: '2026-03-01', resumeDate: '2026-03-05' } }).ok, false);
});

test('m5 pyridoxine 未註明：TB 與 LTBI 審核一致（提示＋限定語）；未開立者同一等級', () => {
  const preg = { ageYears: 30, weightKg: 60, sex: 'F', pregnant: true }, bf = { ageYears: 30, weightKg: 60, sex: 'F', breastfeeding: true };
  const lt = (p, extra = {}) => E.auditLtbiPrescription(p, C, { regimenId: '9H', items: [{ code: 'INH', doseMg: 300 }], plannedDoses: 270, ...extra });
  const tbRx = (p) => E.recommendTbRegimen(p, {}).phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose);
  const tb = (p, extra = {}) => E.auditTbPrescription(p, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: tbRx(p), ...extra });
  for (const [name, a] of [['LTBI', lt(preg)], ['TB', tb(preg)]]) { assert.ok(codes(a).includes('B6_CHECK'), name); assert.ok((a.verdictQualifier || '').includes('pyridoxine 是否併用未註明'), name); assert.equal(a.verdict, 'pass', name); }
  assert.equal(lt(preg, { pyridoxine: false }).findings.find((f) => f.code === 'B6_MISSING').level, 'warning'); assert.equal(tb(preg, { pyridoxine: false }).findings.find((f) => f.code === 'B6_MISSING').level, 'warning');
  for (const a of [lt(preg, { pyridoxine: true }), tb(preg, { pyridoxine: true })]) { assert.ok(!codes(a).some((c) => /^B6_/.test(c))); assert.ok(!(a.verdictQualifier || '').includes('pyridoxine')); }
  // 哺乳：10.2.4「可同時補充」→ 提示，不帶限定語
  assert.ok(!(lt(bf).verdictQualifier || '').includes('pyridoxine')); assert.equal(lt(bf, { pyridoxine: false }).findings.find((f) => f.code === 'B6_MISSING').level, 'info');
  assert.ok(!(tb(A).verdictQualifier || '').includes('pyridoxine')); assert.ok(!codes(tb(A)).some((c) => /^B6_/.test(c)));
});

test('m6 建議處方待定時之審核限定語與 rifamycin；複方不適用之嚴重度不低於其成分', () => {
  for (const art of E.CLASS_ONLY_ART) {
    const p = { ...A, hiv: { positive: true, art } };
    const a = E.auditTbPrescription(p, {}, { phaseId: 'intensive', plannedTotalMonths: 9, items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] });
    assert.equal(a.verdict, 'fail', art); assert.ok(a.verdictQualifier.startsWith('建議處方待定：'), art); assert.ok(a.verdictQualifier.includes('抗愛滋病毒藥物'));
    assert.ok(a.findings.some((f) => f.level === 'danger' && f.drug === 'RMP' && ['RIFAMYCIN_ART_UNSPECIFIED', 'RMP_WITH_PI'].includes(f.code)), art + codes(a));
    const b = E.auditTbPrescription(p, {}, { phaseId: 'intensive', plannedTotalMonths: 9, items: [{ code: 'INH', doseMg: 300 }, { code: 'RFB', doseMg: art === 'pi_or_cobi' ? 150 : 300 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] });
    assert.equal(b.verdict, 'fail', art); assert.ok(b.findings.some((f) => f.code === 'RIFAMYCIN_ART_UNSPECIFIED' && f.drug === 'RFB' && f.ruleId === 'AUD-RMP-ART'));
    const noRif = E.auditTbPrescription(p, {}, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: 300 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] }); assert.ok(!codes(noRif).includes('RIFAMYCIN_ART_UNSPECIFIED')); assert.ok(noRif.verdictQualifier.startsWith('建議處方待定：'));
  }
  const pend = E.auditTbPrescription({ ageYears: 50, weightKg: 65 }, { dst: { inh: 'R', rmp: 'S', emb: 'R' }, hrIdentifiedAfterStart: true }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }] }); assert.ok(pend.verdictQualifier.startsWith('建議處方待定：') && pend.verdictQualifier.includes('最新的痰檢體'));
  assert.ok(!(E.auditTbPrescription({ ...A, hiv: { positive: true, art: 'dtg' } }, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }] }).verdictQualifier || '').includes('建議處方待定'));
  const kid = E.auditTbPrescription({ ageYears: 3, weightKg: 45, weightConfirmed: true }, {}, { phaseId: 'intensive', items: [{ code: 'RHZ-DT', tablets: 4 }] });
  assert.ok(kid.findings.some((f) => f.level === 'danger' && ['RMP', 'PZA', 'INH'].includes(f.drug))); assert.equal(kid.findings.find((f) => f.code === 'FDC_UNSUITABLE').level, 'danger');
  const mild = E.auditTbPrescription({ ageYears: 10, weightKg: 35 }, {}, { phaseId: 'intensive', items: [{ code: 'AKT-4', tablets: 2 }] }); const fu = mild.findings.find((f) => f.code === 'FDC_UNSUITABLE'); if (fu) assert.equal(fu.level === 'danger', mild.findings.some((f) => f.level === 'danger' && f.drug && f.code !== 'FDC_UNSUITABLE' && Object.keys(E.FDC_PRODUCTS['AKT-4'].components).includes(f.drug)));
});

test('limitations：未模擬之情境明示於結果', () => {
  for (const r of [E.recommendLtbi(A, C), E.ltbiResume({ regimenId: '9H', startDate: '2026-01-05', dosesTaken: 20, lastDoseDate: '2026-03-01', resumeDate: '2026-03-10', patient: A, ctx: C }), E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 30, lastDoseDate: '2026-02-03', resumeDate: '2026-02-05', patient: A, ctx: C })]) {
    assert.deepEqual(r.limitations, [...E.LTBI_LIMITATIONS]); assert.equal(r.limitations.length, 3); assert.ok(r.limitations[0].includes('再次暴露') && r.limitations[1].includes('終止有效暴露日') && r.limitations[2].includes('已轉換過處方'));
  }
});
