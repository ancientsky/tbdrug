// 第十一輪審查：B1（以實際服藥日為準之後置條件）、m1–m9、前提未滿足之專屬警示、pyridoxine 限定語之決定
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { mulberry32 } from './helpers.mjs';
import { contradictions, leaks, unsorted, REASSURING_CODES } from './alert-scan.mjs';

const A = { ageYears: 40, weightKg: 60 };
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const codes = (a) => a.findings.map((f) => f.code);
const rnd = mulberry32(1111);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (x) => rnd() < x;
const rec = E.recommendLtbi(A, C);

test('B1 排程前之中斷以「第一個實際服藥日」判定；新療程之第一個實際服藥日距開始日逾 1 個月須重新確認', () => {
  // Repro A：接續日當天起又中斷 → 第一劑 2027-03-10，距最後一劑 39 天
  const gA = E.phasesFromLtbiRecommendation(rec, '4R', { courseType: 'resume', dosesAlreadyTaken: 30, interruption: { lastDoseDate: '2027-01-30', resumeDate: '2027-02-05', startDate: '2027-01-01' } });
  assert.equal(gA.ok, true);
  const sA = E.buildSchedule({ startDate: '2027-02-05', ltbiStartDate: '2027-01-01', phases: gA, interruptions: [{ from: '2027-02-05', to: '2027-03-09' }] });
  assert.equal(sA.ok, false); assert.equal(sA.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.deepEqual(sA.ltbi.unevaluatedGap, { from: '2027-01-30', to: '2027-03-10', days: 39 }); assert.deepEqual(sA.phases, []); assert.equal(E.scheduleToEvents(sA, {}).ok, false);
  assert.ok(sA.errors[0].message.includes('第一個實際服藥日為 2027-03-10') && sA.errors[0].message.includes('晚於排程開始日'));
  assert.equal(sA.alerts[0].code, 'PRECONDITION_NOT_MET'); assert.ok(sA.alerts[0].title.startsWith('須先完成中斷後重新評估')); assert.equal(sA.alerts[0].ruleId, 'GEN-PRECONDITION'); assert.ok(!/輸入資料不完整/.test(sA.alerts[0].title));
  // 紀錄可附於該段中斷，或於 selection.interruption（須在第一個實際服藥日前 30 天內）
  const okA = E.buildSchedule({ startDate: '2027-02-05', ltbiStartDate: '2027-01-01', phases: gA, interruptions: [{ from: '2027-02-05', to: '2027-03-09', reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2027-03-05' } }] });
  assert.equal(okA.ok, true); assert.equal(okA.ltbi.needCxr, true); assert.deepEqual(okA.ltbi.reevaluations.map((q) => [q.gapFrom, q.gapTo, q.gapDays, q.cxrDate, q.preSchedule]), [['2027-01-30', '2027-03-10', 39, '2027-03-05', true]]); assert.ok(!okA.alerts.some((a) => a.level === 'danger'));
  assert.equal(E.scheduleToEvents(okA, {}).events.filter((e) => e.kind === 'reevaluation').length, 1); // m8
  assert.equal(E.buildSchedule({ startDate: '2027-02-05', ltbiStartDate: '2027-01-01', phases: gA, interruptions: [{ from: '2027-02-05', to: '2027-03-09', reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2027-02-01' } }] }).ok, false); // 距第一劑逾 30 天
  // 轉換處方＋長中斷：第一劑距最後一劑 152 天
  const gS = E.phasesFromLtbiRecommendation(rec, '4R', { switchFrom: { regimenId: '3HP', dosesTaken: 4 }, interruption: { lastDoseDate: '2027-01-30', resumeDate: '2027-02-05' } }); assert.equal(gS.ok, true);
  const sS = E.buildSchedule({ startDate: '2027-02-05', phases: gS, interruptions: [{ from: '2027-02-05', to: '2027-06-30' }] }); assert.equal(sS.ok, false); assert.equal(sS.ltbi.unevaluatedGap.days, 152);
  // Repro B：無中斷，但指定星期使第一劑延後 → 35 天
  const gB = E.phasesFromLtbiRecommendation(rec, '3HP', { courseType: 'resume', dosesAlreadyTaken: 5, interruption: { lastDoseDate: '2027-01-04', resumeDate: '2027-02-02', startDate: '2026-12-07' } }); assert.equal(gB.ok, true);
  const sB = E.buildSchedule({ startDate: '2027-02-02', ltbiStartDate: '2026-12-07', phases: gB.map((p) => ({ ...p, weekdays: [1] })) });
  assert.equal(sB.ok, false); assert.deepEqual(sB.ltbi.unevaluatedGap, { from: '2027-01-04', to: '2027-02-08', days: 35 });
  const sB2 = E.buildSchedule({ startDate: '2027-02-02', ltbiStartDate: '2026-12-07', phases: gB.map((p) => ({ ...p, weekdays: [2] })) }); assert.equal(sB2.ok, true); assert.equal(sB2.phases[0].doseDates[0], '2027-02-02'); assert.equal(sB2.ltbi.needCxr, false);
  // 已記錄之排程前重新評估：行事曆含該事件（m8）
  const gR = E.phasesFromLtbiRecommendation(rec, '9H', { dosesAlreadyTaken: 60, interruption: { lastDoseDate: '2026-03-01', resumeDate: '2026-05-15', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-05-10' } });
  const sR = E.buildSchedule({ startDate: '2026-05-15', ltbiStartDate: '2026-01-01', phases: gR }); assert.equal(sR.ok, true); const evR = E.scheduleToEvents(sR, {}).events.filter((e) => e.kind === 'reevaluation'); assert.equal(evR.length, 1); assert.equal(evR[0].date, '2026-05-10'); assert.ok(evR[0].description.includes('75 天'));
  // 新療程：自第一天起中斷而第一劑距開始日逾 1 個月
  const gN = () => E.phasesFromLtbiRecommendation(rec, '9H', { courseType: 'new' });
  const sN = E.buildSchedule({ startDate: '2026-03-02', phases: gN(), interruptions: [{ from: '2026-03-02', to: '2026-04-10' }] });
  assert.equal(sN.ok, false); assert.equal(sN.errors[0].code, 'PRETREATMENT_CXR_REQUIRED'); assert.ok(sN.errors[0].message.includes('本工具之處理')); assert.ok(sN.alerts[0].title.startsWith('開始服藥前須有 1 個月內之胸部 X 光'));
  const okN = E.buildSchedule({ startDate: '2026-03-02', phases: gN(), interruptions: [{ from: '2026-03-02', to: '2026-04-10', reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-04-01' } }] }); assert.equal(okN.ok, true); assert.equal(okN.ltbi.reevaluations[0].pretreatment, true); assert.ok(E.scheduleToEvents(okN, {}).events.some((e) => e.kind === 'reevaluation' && e.description.includes('開始服藥前')));
  assert.equal(E.buildSchedule({ startDate: '2026-03-02', phases: gN(), interruptions: [{ from: '2026-03-02', to: '2026-03-20' }] }).ok, true); // 延後 ≤30 天不需
  // 安心訊息僅於無危險警示時出現；通則掃描
  assert.deepEqual(contradictions, {}); assert.deepEqual(leaks, {}); assert.deepEqual(unsorted, {}); assert.ok(REASSURING_CODES.includes('LTBI_COUNT_REMAINDER'));
});

test('B1 fuzz：以匯出之服藥日獨立重算——任兩個相鄰實際服藥日（含先前療程最後一劑→第一劑）相距 >30 天者必有有效之重新評估紀錄', () => {
  let built = 0, exported = 0, withGap = 0, blocked = 0;
  for (let i = 0; i < 4000; i++) {
    const id = pick(['3HP', '1HP', '3HR', '4R', '6H', '9H']), info = E.LTBI_REGIMENS[id], ct = pick(['new', 'new', 'resume', 'restart', 'switch']);
    const st = '2027-02-02', taken = ct === 'resume' ? 1 + Math.floor(rnd() * (info.doses - 1)) : 0;
    const giveLast = chance(0.75), lastGap = pick([1, 3, 10, 25, 29, 30, 31, 45, 90]);
    const last = ct === 'new' ? null : E.addDays(st, -lastGap);
    const origStart = ct === 'resume' ? E.addDays(last, -((taken - 1) * info.intervalDays + Math.floor(rnd() * 10))) : null;
    const preRec = chance(0.4) ? { reevaluatedAfterGap: chance(0.9), reevaluationCxrDate: E.addDays(st, -Math.floor(rnd() * 40)) } : {};
    const sel = ct === 'new' ? { courseType: 'new' } : { courseType: ct, ...(ct === 'resume' ? { dosesAlreadyTaken: taken } : {}), ...(ct === 'switch' ? { switchFrom: { regimenId: id === '9H' ? '4R' : '9H', dosesTaken: 20 } } : {}), interruption: { ...(giveLast ? { lastDoseDate: last } : {}), resumeDate: st, ...(origStart && chance(0.7) ? { startDate: origStart } : {}), ...preRec } };
    const g = E.phasesFromLtbiRecommendation(rec, id, sel); if (!g.ok) continue;
    const nInt = pick([0, 0, 1, 1, 2]), ints = [];
    for (let k = 0; k < nInt; k++) { const from = E.addDays(st, k === 0 && chance(0.4) ? 0 : Math.floor(rnd() * 120)), len = pick([1, 5, 20, 29, 30, 31, 35, 60, 120]), to = E.addDays(from, len - 1); ints.push({ from, to, ...(chance(0.5) ? { reevaluation: { reevaluatedAfterGap: chance(0.9), reevaluationCxrDate: E.addDays(to, -Math.floor(rnd() * 45)) } } : {}) }); }
    const wd = id === '3HP' ? pick([undefined, [1], [2], [5], [0]]) : undefined;
    const s = E.buildSchedule({ startDate: st, ...(origStart ? { ltbiStartDate: origStart } : {}), phases: g.map((p) => ({ ...p, ...(wd ? { weekdays: wd } : {}) })), interruptions: ints }); built++;
    const ev = s.ok ? E.scheduleToEvents(s, {}) : { ok: false, events: [] }, tag = JSON.stringify({ id, ct, sel, ints, wd });
    if (!s.ok) { blocked++; assert.equal(ev.ok, false); assert.deepEqual(s.phases, [], tag); if (s.errors[0].code === 'REEVALUATION_AFTER_GAP_REQUIRED' || s.errors[0].code === 'PRETREATMENT_CXR_REQUIRED') assert.equal(s.alerts[0].code, 'PRECONDITION_NOT_MET', tag); continue; }
    if (!ev.ok) continue; exported++;
    // 獨立重算：實際服藥日序列
    const doses = s.phases.flatMap((p) => p.doseDates), recs = [ct === 'new' ? null : sel.interruption, ...ints.map((x) => x.reevaluation)].filter(Boolean);
    const valid = (from, to) => recs.some((q) => q.reevaluatedAfterGap === true && typeof q.reevaluationCxrDate === 'string' && (from == null || q.reevaluationCxrDate > from) && q.reevaluationCxrDate <= to && E.diffDays(q.reevaluationCxrDate, to) <= 30);
    for (let k = 1; k < doses.length; k++) if (E.diffDays(doses[k - 1], doses[k]) > 30) { withGap++; assert.ok(valid(doses[k - 1], doses[k]), `排程內未涵蓋之中斷 ${doses[k - 1]}→${doses[k]}: ${tag}`); }
    if (ct !== 'new') {
      const knownLast = giveLast ? last : null;
      const os = sel.interruption.startDate || origStart; // 第十二輪 m-D：接續而未提供原開始日時，排程由原始第一次服藥日推算
      const earliest = !knownLast && os && ct === 'resume' ? E.addDays(os, (taken - 1) * info.intervalDays) : null;
      const gap = knownLast ? E.diffDays(knownLast, doses[0]) : earliest ? E.diffDays(earliest, doses[0]) : Infinity;
      if (gap > 30) { withGap++; assert.ok(valid(knownLast || earliest, doses[0]), `排程前未涵蓋之中斷（最後一劑 ${knownLast || earliest || '不明'} → 第一劑 ${doses[0]}，${gap} 天）: ${tag}`); }
    } else if (E.diffDays(st, doses[0]) > 30) { withGap++; assert.ok(valid(E.addDays(st, -1), doses[0]), `新療程第一劑延後逾 1 個月而無紀錄: ${tag}`); }
    assert.ok(!(s.alerts.some((a) => a.level === 'danger') && s.alerts.some((a) => REASSURING_CODES.includes(a.code))), tag);
    assert.equal(ev.events.filter((e) => e.kind === 'reevaluation').length, s.ltbi.reevaluations.length, tag);
  }
  assert.ok(built > 2000 && exported > 500 && withGap > 60 && blocked > 300, `${built}/${exported}/${withGap}/${blocked}`);
});

test('m1／m2／m5／m7 LTBI 審核：剩餘劑次之限定語、無效處方之劑次不採計、重啟＝完整療程、僅輸入 ART 類別', () => {
  const al = (p, ctx, rx) => E.auditLtbiPrescription(p, ctx, { dot: true, ...rx });
  const r1 = al(A, C, { regimenId: '6H', items: [{ code: 'INH', doseMg: 300 }], plannedDoses: 100, courseType: 'resume', dosesAlreadyTaken: 80 });
  assert.equal(r1.verdict, 'pass'); assert.ok(r1.verdictQualifier.includes('完治期限與中斷後重新評估未檢核')); assert.ok(codes(r1).includes('LTBI_COUNT_REMAINDER'));
  const r2 = al(A, { ...C, indexDst: 'rmp_r' }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 76, courseType: 'resume', dosesAlreadyTaken: 44 });
  assert.equal(r2.verdict, 'fail'); assert.ok(codes(r2).includes('LTBI_INELIGIBLE')); assert.ok(!codes(r2).includes('LTBI_COUNT_REMAINDER')); assert.ok(r2.verdictQualifier.includes('已服劑次不採計'));
  assert.equal(al(A, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 76, courseType: 'restart' }).verdict, 'fail'); assert.equal(al(A, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 120, courseType: 'restart' }).verdict, 'pass');
  for (const art of ['insti', 'nnrti', 'other']) { const p = { ...A, hiv: { positive: true, art } };
    const l = al(p, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 120 }); assert.equal(l.verdict, 'fail', art); const f = l.findings.find((x) => x.code === 'LTBI_ART_UNSPECIFIED'); assert.equal(f.level, 'danger'); assert.equal(f.drug, 'RMP'); assert.equal(f.ruleId, 'AUD-RMP-ART'); assert.ok(!codes(l).includes('REC_ALERT_LTBI_ART_UNSPECIFIED'));
    const t = E.auditTbPrescription(p, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] }); assert.equal(t.verdict, 'fail'); assert.equal(t.findings.find((x) => x.code === 'RIFAMYCIN_ART_UNSPECIFIED').ruleId, f.ruleId);
    assert.notEqual(al(p, C, { regimenId: '9H', items: [{ code: 'INH', doseMg: 300 }], plannedDoses: 270 }).verdict, 'fail', art); }
});

test('m3／m4／m6 ltbiResume 之重新評估適用於所有行動；ltbiSwitch 可傳入原療程資料；0 劑＋最後服藥日為矛盾', () => {
  const x = E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 30, lastDoseDate: '2026-02-03', resumeDate: '2026-04-05', ctx: { indexDst: 'rmp_r' } });
  assert.equal(x.action, 'switch_regimen'); assert.equal(x.needCxr, true); assert.deepEqual([x.reevaluation.required, x.reevaluation.satisfied], [true, false]); assert.ok(x.alerts.some((a) => a.code === 'LTBI_CXR' && a.level === 'danger'));
  const y = E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 30, lastDoseDate: '2026-02-03', resumeDate: '2026-02-10', ctx: { indexDst: 'rmp_r' } }); assert.equal(y.needCxr, false); assert.equal(y.reevaluation.required, false); assert.ok(!y.alerts.some((a) => a.code === 'LTBI_CXR'));
  assert.equal(E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 30, resumeDate: '2026-12-05', ctx: { indexDst: 'rmp_r' } }).needCxr, 'unknown');
  const z = E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 30, lastDoseDate: '2026-02-03', resumeDate: '2026-04-05', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-04-01', ctx: { indexDst: 'rmp_r' } }); assert.equal(z.reevaluation.satisfied, true); assert.ok(!z.alerts.some((a) => a.code === 'LTBI_CXR'));
  // m4
  const base = { fromId: '1HP', toId: '4R', dosesTaken: 18, resumeDate: '2026-02-21', patient: A, ctx: C };
  assert.equal(E.ltbiSwitch(base).schedulable, false); const sw = E.ltbiSwitch({ ...base, startDate: '2026-01-05' }); assert.equal(sw.schedulable, true); assert.equal(sw.reevaluation.required, false);
  assert.equal(E.phasesFromLtbiRecommendation(rec, '4R', { switchFrom: { regimenId: '1HP', dosesTaken: 18 }, interruption: { resumeDate: '2026-02-21', startDate: '2026-01-05' } }).ok, true);
  assert.equal(E.ltbiSwitch({ ...base, startDate: '2026-01-05', resumeDate: '2026-02-22' }).schedulable, false); assert.equal(E.ltbiSwitch({ ...base, startDate: '2026-01-05', dosesTaken: 28, resumeDate: '2026-01-20' }).ok, false);
  // m6
  const bad = E.ltbiResume({ regimenId: '9H', startDate: '2026-01-05', dosesTaken: 0, lastDoseDate: '2026-01-20', resumeDate: '2026-04-05' }); assert.equal(bad.ok, false); assert.equal(bad.errors[0].field, 'lastDoseDate'); assert.ok(bad.errors[0].message.includes('互相矛盾'));
  assert.equal(E.ltbiResume({ regimenId: '9H', startDate: '2026-01-05', dosesTaken: 0, resumeDate: '2026-04-05' }).action, 'start_new_course');
});

test('前提未滿足之拒絕有專屬標題與規則；pyridoxine 未註明之限定語僅用於最強之適應症', () => {
  for (const r of [E.calcDose('INH', { ageYears: 2.3, weightKg: 81 }), E.ltbiSwitch({ fromId: '9H', toId: '6H', dosesTaken: 1, ctx: { indexDst: 'inh_r' } }), E.buildSchedule({ startDate: '2024-04-01', ltbiManual: true, phases: E.phasesFromLtbi('3HP', 6) })]) { assert.equal(r.ok, false); assert.equal(r.alerts[0].code, 'PRECONDITION_NOT_MET'); assert.equal(r.alerts[0].ruleId, 'GEN-PRECONDITION'); assert.ok(!r.alerts[0].title.includes('輸入資料不完整')); }
  assert.ok(E.calcDose('INH', { ageYears: 2.3, weightKg: 81 }).trace.some((t) => t.ruleId === 'GEN-PRECONDITION'));
  assert.equal(E.calcDose('INH', { ageYears: 'x' }).alerts[0].code, 'INVALID_INPUT'); assert.equal(E.buildSchedule({ startDate: 'x', phases: [] }).alerts[0].code, 'INVALID_INPUT');
  const tb = (p, extra = {}) => { const items = E.recommendTbRegimen(p, {}).phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose); return E.auditTbPrescription(p, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items, acknowledge: true, ...extra }); };
  const q = (a) => (a.verdictQualifier || '').includes('pyridoxine');
  assert.equal(q(tb({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true })), true);
  for (const p of [{ ...A, renal: 'ccr_lt30' }, { ...A, conditions: { diabetes: true } }, { ...A, hiv: { positive: true, art: 'dtg' } }]) { const a = tb(p); assert.equal(q(a), false, JSON.stringify(p)); assert.ok(codes(a).includes('B6_CHECK') || !['should', 'recommended'].includes((a.recommendation.adjuncts.find((x) => x.id === 'pyridoxine') || {}).strength)); }
  const cs = E.auditTbPrescription(A, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'CS', doseMg: 500 }] }); assert.equal(q(cs), true);
  const tbn = E.auditTbPrescription(A, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'TBN', doseMg: 500 }] }); assert.equal(q(tbn), false); assert.ok(codes(tbn).includes('B6_CHECK'));
  const lt = (p) => E.auditLtbiPrescription(p, C, { regimenId: '9H', items: [{ code: 'INH', doseMg: 300 }], plannedDoses: 270 });
  assert.equal(q(lt({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true })), true); assert.equal(q(lt({ ...A, conditions: { diabetes: true } })), false); assert.ok(codes(lt({ ...A, conditions: { diabetes: true } })).includes('B6_CHECK'));
});

test('m9 progress 計至 as-of 日當天（含）', () => {
  const s = E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'a', doses: 10 }], asOf: '2026-01-03' });
  assert.equal(s.progress.dosesTaken !== undefined ? s.progress.dosesTaken : s.progress.taken, 3);
});
