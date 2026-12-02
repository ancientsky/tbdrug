import test from 'node:test';
import assert from 'node:assert/strict';
import { assessInterruption, assessHepatitis, assessAdr, rechallengeSchedule } from '../../js/engine/index.js';
import { adult, child, assertClean, assertTrace, assertAlerts, ids } from './helpers.mjs';

const ai = (x) => { const r = assessInterruption(x); assertClean(r); if (r.ok) { assertTrace(r); assertAlerts(r); } return r; };
const base = { phase: 'continuation', dosesTakenInPhase: 60, dosesPlannedInPhase: 120, daysTreatedBefore: 120 };

test('臺灣規則：連續中斷 ≥2 個月＝失落再治；<2 個月且 rpoB 敏感可續原處方', () => {
  for (const d of [60, 61, 90, 365]) {
    const r = ai({ ...base, consecutiveDays: d, rpoB: 'sensitive' });
    assert.equal(r.classification, 'loss_to_follow_up'); assert.equal(r.action, 'reevaluate_retreatment'); assert.equal(r.supplementary, null);
    assert.equal(r.taiwan.source, 'TW'); assert.ok(r.requiredTests.length >= 3); assert.ok(r.alerts.some((a) => a.code === 'INT_LTFU' && a.level === 'danger'));
  }
  for (const d of [1, 13, 14, 59]) {
    const r = ai({ ...base, consecutiveDays: d, rpoB: 'sensitive' });
    assert.equal(r.classification, 'interruption_lt_2_months'); assert.equal(r.action, 'continue'); assert.ok(ids(r).includes('INT-TW-CONTINUE'));
  }
  assert.equal(ai({ ...base, consecutiveDays: 20 }).action, 'test_then_continue');
  assert.equal(ai({ ...base, consecutiveDays: 20, rpoB: 'resistant' }).action, 'refer_dr');
  assert.equal(ai({ ...base, consecutiveDays: 20, rpoB: 'resistant' }).supplementary, null);
  const early = ai({ phase: 'intensive', consecutiveDays: 70, dosesTakenInPhase: 20, dosesPlannedInPhase: 60, daysTreatedBefore: 20 });
  assert.equal(early.action, 'restart'); assert.ok(ids(early).includes('INT-TW-NEW-LT4W'));
});

test('ATS 補充參考：一律標示 source ATS，且不取代臺灣規則', () => {
  const i1 = ai({ phase: 'intensive', consecutiveDays: 13, dosesTakenInPhase: 30, dosesPlannedInPhase: 60, rpoB: 'sensitive' });
  assert.equal(i1.supplementary.action, 'continue'); assert.equal(i1.supplementary.source, 'ATS'); assert.equal(i1.action, 'continue');
  const i2 = ai({ phase: 'intensive', consecutiveDays: 14, dosesTakenInPhase: 30, dosesPlannedInPhase: 60, rpoB: 'sensitive' });
  assert.equal(i2.supplementary.action, 'restart'); assert.equal(i2.action, 'continue');
  const atsAlert = i2.alerts.find((a) => a.code === 'INT_ATS');
  assert.equal(atsAlert.source, 'ATS'); assert.equal(atsAlert.level, 'warning'); assert.ok(atsAlert.title.includes('補充參考'));
  for (const t of i2.trace.filter((x) => x.ruleId.startsWith('INT-ATS'))) assert.equal(t.source, 'ATS');
  for (const t of i2.trace.filter((x) => x.ruleId.startsWith('INT-TW'))) assert.equal(t.source, 'TW');
  const tf = ai({ phase: 'intensive', consecutiveDays: 10, dosesTakenInPhase: 10, dosesPlannedInPhase: 60, rpoB: 'sensitive', phaseStartDate: '2026-01-01', resumeDate: '2026-03-01' });
  assert.equal(tf.supplementary.action, 'restart'); assert.ok(ids(tf).includes('INT-ATS-TIMEFRAME'));
  const c1 = ai({ ...base, dosesTakenInPhase: 96, consecutiveDays: 20, rpoB: 'sensitive', initialSmearPositive: false });
  assert.equal(c1.supplementary.action, 'may_stop'); assert.ok(c1.supplementary.detail.includes('仍補足'));
  const c2 = ai({ ...base, dosesTakenInPhase: 96, consecutiveDays: 20, rpoB: 'sensitive', initialSmearPositive: true });
  assert.equal(c2.supplementary.action, 'continue');
  const c3 = ai({ ...base, dosesTakenInPhase: 95, consecutiveDays: 20, cumulativeMissedDays: 89, rpoB: 'sensitive' });
  assert.equal(c3.supplementary.action, 'continue'); assert.ok(ids(c3).includes('INT-ATS-CONT-LT80-LT3M'));
  const c4 = ai({ ...base, dosesTakenInPhase: 50, consecutiveDays: 30, cumulativeMissedDays: 90, rpoB: 'sensitive' });
  assert.equal(c4.supplementary.action, 'restart');
  const c5 = ai({ ...base, dosesTakenInPhase: 20, consecutiveDays: 30, rpoB: 'sensitive', phaseStartDate: '2026-01-01', resumeDate: '2026-05-01' });
  assert.equal(c5.supplementary.action, 'restart');
});

test('中斷評估無效輸入', () => {
  for (const bad of [{}, null, { ...base, consecutiveDays: 0 }, { ...base, consecutiveDays: 5, dosesTakenInPhase: 121 }, { ...base, consecutiveDays: 5, phase: 'x' }, { ...base, consecutiveDays: 10, cumulativeMissedDays: 5 }, { ...base, consecutiveDays: 5, rpoB: 'x' }, { ...base, consecutiveDays: 5, resumeDate: '2026/01/01' }]) {
    const r = assessInterruption(bad); assert.equal(r.ok, false); assert.ok(r.errors.length);
  }
});

test('肝炎定義（圖 5-1）邊界', () => {
  const h = (x) => { const r = assessHepatitis(x); assertClean(r); assertTrace(r); return r; };
  assert.equal(h({ altXuln: 5, symptomatic: false }).hepatitis, false);
  assert.equal(h({ altXuln: 5.1, symptomatic: false }).hepatitis, true);
  assert.equal(h({ altXuln: 2, astXuln: 5.5, symptomatic: false }).hepatitis, true);
  assert.equal(h({ altXuln: 3, symptomatic: true }).hepatitis, false);
  assert.equal(h({ altXuln: 3.1, symptomatic: true }).hepatitis, true);
  assert.equal(h({ altXuln: 1, totalBilirubin: 3 }).hepatitis, false);
  assert.equal(h({ altXuln: 1, totalBilirubin: 3.1 }).hepatitis, true);
  assert.equal(h({ altXuln: 4, symptomatic: false }).action, 'continue');
  // 治療前肝功能 > 2 倍：以治療前 2 倍為準
  assert.equal(h({ altXuln: 5.9, baselineXuln: 3 }).hepatitis, false);
  assert.equal(h({ altXuln: 6.1, baselineXuln: 3 }).hepatitis, true);
  assert.equal(h({ altXuln: 5.5, baselineXuln: 2, symptomatic: false }).hepatitis, true);
  assert.ok(h({ altXuln: 4, baselineXuln: 3, totalBilirubin: 4 }).alerts.some((a) => a.code === 'HEP_BILI_ABN_BASE'));
  const stop = h({ altXuln: 8 });
  assert.equal(stop.action, 'stop_all'); assert.equal(stop.includePza, true);
  const bridge = h({ altXuln: 8, severeTbOrInfectious: true });
  assert.equal(bridge.action, 'stop_and_bridge'); assert.ok(ids(bridge).includes('ADR-HEP-URGENT-REGIMEN'));
  assert.equal(h({ altXuln: 8, severeOrJaundice: true }).includePza, false);
  assert.equal(h({ altXuln: 8, totalBilirubin: 5 }).includePza, false);
  // LTBI：僅以 ALT 判定
  assert.equal(h({ context: 'ltbi', altXuln: 2, astXuln: 9 }).hepatitis, false);
  assert.equal(h({ context: 'ltbi', altXuln: 5.5 }).action, 'stop');
  assert.equal(h({ context: 'ltbi', altXuln: 3.5, symptomatic: true }).action, 'stop');
  assert.equal(h({ context: 'ltbi', altXuln: 3.5 }).action, 'continue');
  for (const bad of [{}, { altXuln: -1 }, { altXuln: NaN }, { altXuln: 2, context: 'x' }, { altXuln: 2, totalBilirubin: -2 }]) assert.equal(assessHepatitis(bad).ok, false);
});

test('其他不良反應（5.2.1）', () => {
  const a = (x) => { const r = assessAdr(x); assertClean(r); assertTrace(r); return r; };
  assert.equal(a({ type: 'uric_acid', uricAcid: 13 }).action, 'continue');
  assert.equal(a({ type: 'uric_acid', uricAcid: 13.1, afterHydrationAndDiet: true }).action, 'stop_drug'); assert.equal(a({ type: 'uric_acid', uricAcid: 13.1 }).action, 'recheck_after_measures');
  assert.deepEqual(a({ type: 'uric_acid', uricAcid: 9, arthritis: 'severe' }).stopDrugs, ['PZA']);
  assert.ok(a({ type: 'uric_acid', uricAcid: 14, afterHydrationAndDiet: true }).steps.join('').includes('allopurinol'));
  assert.ok(ids(a({ type: 'uric_acid', uricAcid: 9, arthritis: 'mild' })).includes('ADR-ARTHRALGIA'));
  assert.equal(a({ type: 'uric_acid', uricAcid: 9, aki: true }).action, 'stop_all'); /* 第七輪 Maj6：5.2.2-7 */
  assert.equal(a({ type: 'renal', creatinineRise: 0.5 }).action, 'continue');
  assert.equal(a({ type: 'renal', creatinineRise: 0.6 }).action, 'stop_all');
  assert.deepEqual(a({ type: 'vision', severity: 'mild' }).stopDrugs, ['EMB']);
  assert.ok(a({ type: 'vision', severity: 'severe' }).stopDrugs.includes('INH'));
  assert.equal(a({ type: 'rash', severity: 'mild' }).action, 'continue');
  assert.equal(a({ type: 'rash', severity: 'moderate' }).action, 'continue');
  assert.equal(a({ type: 'rash', severity: 'severe' }).action, 'stop_all');
  assert.equal(a({ type: 'gi' }).action, 'continue'); assert.equal(a({ type: 'gi', severity: 'severe' }).action, 'stop_all');
  assert.equal(a({ type: 'cytopenia', severity: 'severe' }).action, 'stop_all'); assert.equal(a({ type: 'cytopenia' }).action, 'continue');
  assert.equal(a({ type: 'neuropathy' }).action, 'continue'); assert.equal(a({ type: 'flu_like' }).action, 'continue');
  assert.deepEqual(a({ type: 'hearing' }).stopDrugs, ['SM', 'KM', 'AMK']);
  for (const bad of [{}, { type: 'x' }, { type: 'uric_acid' }, { type: 'renal' }, { type: 'rash', severity: 'huge' }]) assert.equal(assessAdr(bad).ok, false);
});

test('重新給藥流程：表 5-1、表 5-2', () => {
  const r = rechallengeSchedule({ type: 'hepatitis', patient: adult(62), startDate: '2026-03-01' });
  assertClean(r); assertTrace(r);
  assert.deepEqual(r.steps.map((s) => [s.dayFrom, s.dayTo, s.drug, s.doseMg, s.lft]), [
    [0, 0, null, null, true], [1, 1, 'INH', 100, false], [2, 2, 'INH', 200, false], [3, 5, 'INH', 300, true],
    [6, 6, 'RMP', 150, false], [7, 7, 'RMP', 300, false], [8, 10, 'RMP', 600, true],
    [11, 11, 'PZA', 250, false], [12, 12, 'PZA', 500, false], [13, 13, 'PZA', 1500, true]]);
  assert.equal(r.steps[3].dateFrom, '2026-03-04'); assert.equal(r.steps[3].dateTo, '2026-03-06'); assert.equal(r.endDate, '2026-03-14');
  const noZ = rechallengeSchedule({ type: 'hepatitis', patient: adult(62), startDate: '2026-03-01', includePza: false });
  assert.ok(!noZ.steps.some((s) => s.drug === 'PZA')); assert.equal(noZ.endDate, '2026-03-11');
  const rash = rechallengeSchedule({ type: 'rash', patient: adult(62), startDate: '2026-03-01' });
  assert.deepEqual(rash.steps.map((s) => [s.dayFrom, s.drug, s.doseMg]), [[1, 'INH', 50], [2, 'INH', 100], [3, 'INH', 300], [4, 'RMP', 150], [5, 'RMP', 300], [6, 'RMP', 600], [7, 'EMB', 200], [8, 'EMB', 400], [9, 'EMB', 1200], [10, 'PZA', 250], [11, 'PZA', 500], [12, 'PZA', 1500]]);
  // 低體重/兒童：各步驟不得超過足量
  for (const p of [adult(32), child(4, 14), child(1, 6)]) for (const type of ['hepatitis', 'rash']) {
    const x = rechallengeSchedule({ type, patient: p, startDate: '2026-03-01' });
    for (const s of x.steps) if (s.drug) assert.ok(s.doseMg <= x.fullDose[s.drug], `${type} ${s.drug} ${s.doseMg} > ${x.fullDose[s.drug]}`);
    assert.ok(x.alerts.some((a) => a.code === 'RECH_LOWWT'));
  }
  for (const bad of [{}, { type: 'hepatitis', patient: adult(60), startDate: 'x' }, { type: 'x', patient: adult(60), startDate: '2026-01-01' }, { type: 'rash', patient: {}, startDate: '2026-01-01' }]) assert.equal(rechallengeSchedule(bad).ok, false);
});
