import test from 'node:test';
import assert from 'node:assert/strict';
import {
  recommendLtbi, ltbiTestSelection, tstInterpret, igraInterpret, ltbiResume, ltbiSwitch, tbTreatmentEquivalent,
  infantContactPlan, rpt3hpDose, rpt1hpDose, inh3hpDose, LTBI_REGIMENS, addDays,
} from '../../js/engine/index.js';
import { adult, child, assertClean, assertTrace, assertAlerts, assertSerializable, ids, hasAlert } from './helpers.mjs';

const ok = { activeTbExcluded: true, cxrWithinMonth: true, indexDst: 'susceptible' };
const rec = (p, c = ok) => { const r = recommendLtbi(p, c); assertClean(r); assertSerializable(r); if (r.ok) { assertTrace(r); assertAlerts(r); } return r; };
const reg = (r, id) => r.regimens.find((x) => x.id === id);
const elig = (r) => r.regimens.filter((x) => x.eligible).map((x) => x.id);

test('表 10-5：劑次與完治期限', () => {
  const t = { '3HP': [12, 120], '3HR': [90, 120], '4R': [120, 160], '6H': [180, 240], '9H': [270, 365], '1HP': [28, 40], '6FQ': [180, 240], '9FQ': [270, 365] };
  for (const [id, [doses, dl]] of Object.entries(t)) { assert.equal(LTBI_REGIMENS[id].doses, doses, id); assert.equal(LTBI_REGIMENS[id].deadlineDays, dl, id); }
  assert.equal(LTBI_REGIMENS['3HP'].frequency, 'weekly');
  for (const id of ['3HP', '3HR', '4R', '1HP', '6FQ', '9FQ']) assert.equal(LTBI_REGIMENS[id].dot, 'required');
  for (const id of ['6H', '9H']) assert.equal(LTBI_REGIMENS[id].dot, 'encouraged');
});

test('rifapentine 體重分級邊界', () => {
  for (const [w, mg] of [[9.9, null], [10, 300], [14, 300], [14.1, 450], [25, 450], [25.1, 600], [32, 600], [32.1, 750], [49.9, 750], [50, 900], [120, 900]]) assert.equal(rpt3hpDose(w), mg, `3HP ${w}`);
  for (const [w, mg] of [[30, 300], [34.9, 300], [35, 450], [44.9, 450], [45, 600], [100, 600]]) assert.equal(rpt1hpDose(w), mg, `1HP ${w}`);
});

test('3HP INH：≥12 歲 15 mg/kg、2–11 歲 25 mg/kg、最近 50 mg、最大 900', () => {
  assert.deepEqual(inh3hpDose(60, 30), { perKg: 15, doseMg: 900 });
  assert.equal(inh3hpDose(50, 30).doseMg, 750);
  assert.equal(inh3hpDose(43, 12).doseMg, 650); // 645 → 650
  assert.equal(inh3hpDose(20, 11).doseMg, 500);
  assert.equal(inh3hpDose(13, 2).doseMg, 350); // 325 → 350（四捨五入）
  assert.equal(inh3hpDose(40, 11).doseMg, 900); // 1000 → 上限 900
  assert.equal(inh3hpDose(100, 40).doseMg, 900);
});

test('成人全敏感：短程處方優先', () => {
  const r = rec(adult(62));
  assert.deepEqual(elig(r), ['3HP', '1HP', '3HR', '4R', '6H', '9H']);
  assert.deepEqual(r.recommendedIds, ['3HP', '1HP', '3HR', '4R']);
  const hp = reg(r, '3HP');
  assert.deepEqual(hp.drugs.map((d) => [d.drug, d.doseMg, d.frequency]), [['INH', 900, 'weekly'], ['RPT', 900, 'weekly']]);
  assert.equal(hp.fdc.tablets, 3);
  assert.deepEqual(reg(r, '1HP').drugs.map((d) => [d.drug, d.doseMg]), [['INH', 300], ['RPT', 600]]);
  assert.deepEqual(reg(r, '3HR').drugs.map((d) => [d.drug, d.doseMg]), [['INH', 300], ['RMP', 600]]);
  assert.deepEqual(reg(r, '4R').drugs.map((d) => [d.drug, d.doseMg]), [['RMP', 600]]);
  assert.deepEqual(reg(r, '9H').drugs.map((d) => [d.drug, d.doseMg]), [['INH', 300]]);
  assert.ok(!hasAlert(r, 'EXCLUDE_ACTIVE_TB'));
  assert.equal(reg(rec(adult(45)), '3HP').fdc, null);
});

test('未排除活動性結核病：最高層級警示', () => {
  for (const c of [{}, { activeTbExcluded: true }, { cxrWithinMonth: true }, undefined]) {
    const r = recommendLtbi(adult(62), c);
    assert.ok(hasAlert(r, 'EXCLUDE_ACTIVE_TB')); assert.equal(r.alerts[0].level, 'danger');
  }
});

test('年齡與懷孕限制：3HP <2 歲、1HP <13 歲、孕婦不可 3HP/1HP', () => {
  const infant = rec(child(1, 9));
  assert.deepEqual(elig(infant), ['3HR', '4R', '6H', '9H']);
  assert.ok(hasAlert(infant, 'WINDOW_PROPHYLAXIS'));
  const two = rec(child(2, 12));
  assert.ok(elig(two).includes('3HP')); assert.ok(!elig(two).includes('1HP'));
  assert.deepEqual(reg(two, '3HP').drugs.map((d) => d.doseMg), [300, 300]);
  const twoSmall = rec(child(2, 9.5));
  assert.ok(!elig(twoSmall).includes('3HP'));
  assert.ok(!elig(rec(child(12, 40))).includes('1HP'));
  assert.ok(elig(rec(child(13, 40))).includes('1HP'));
  assert.equal(reg(rec(child(13, 40)), '1HP').drugs[1].doseMg, 450);
  const preg = rec({ ageYears: 28, weightKg: 55, sex: 'F', pregnant: true });
  assert.deepEqual(elig(preg), ['3HR', '4R', '6H', '9H']);
  assert.ok(preg.adjuncts.some((a) => a.id === 'pyridoxine')); assert.ok(hasAlert(preg, 'LTBI_PREG'));
});

test('指標個案藥敏（表 10-3）', () => {
  assert.deepEqual(elig(rec(adult(62), { ...ok, indexDst: 'inh_r' })), ['4R']);
  assert.deepEqual(elig(rec(adult(62), { ...ok, indexDst: 'rmp_r' })), ['6H', '9H']);
  const mdr = rec(adult(62), { ...ok, indexDst: 'mdr' });
  assert.deepEqual(elig(mdr), ['6FQ', '9FQ']); assert.deepEqual(mdr.recommendedIds, ['9FQ']);
  assert.equal(reg(mdr, '9FQ').drugs[0].drug, 'LFX'); assert.equal(reg(mdr, '9FQ').drugs[0].doseMg, 750);
  assert.equal(reg(mdr, '9FQ').altDrug.doseMg, 400);
  const fqr = rec(adult(62), { ...ok, indexDst: 'mdr_fq_r' });
  assert.deepEqual(elig(fqr), []); assert.ok(hasAlert(fqr, 'LTBI_NO_REGIMEN'));
  assert.deepEqual(elig(rec(adult(62), { ...ok, indexDst: 'inh_r', fqAlternative: true })), ['4R', '6FQ', '9FQ']);
  assert.ok(hasAlert(rec(adult(62), { ...ok, indexDst: 'unknown' }), 'INDEX_UNKNOWN'));
  assert.equal(recommendLtbi(adult(62), { indexDst: 'zzz' }).ok, false);
});

test('兒童每日劑量：INH 10 mg/kg、RMP 15 mg/kg', () => {
  const r = rec(child(6, 20));
  assert.deepEqual(reg(r, '3HR').drugs.map((d) => d.doseMg), [200, 300]);
  assert.equal(reg(r, '4R').drugs[0].doseMg, 300);
  assert.equal(reg(r, '9H').drugs[0].doseMg, 200);
  for (const w of [3, 5, 8, 12, 18, 25, 29, 30, 40, 55]) {
    const x = rec(child(6, w));
    const h = reg(x, '9H').drugs[0], rm = reg(x, '4R').drugs[0];
    assert.ok(h.doseMg <= 300 && (h.doseMg === 300 || (h.doseMg / w >= 6.95 && h.doseMg / w <= 15.05)), `INH ${w} ${h.doseMg}`);
    assert.ok(rm.doseMg <= 600 && (rm.doseMg === 600 || (rm.doseMg / w >= 9.95 && rm.doseMg / w <= 20.05)), `RMP ${w} ${rm.doseMg}`);
  }
});

test('HIV＋PI：含 rifamycin 處方皆不適用；交互作用與 TNF、肝炎提示', () => {
  const pi = rec(adult(62, { hiv: { positive: true, art: 'pi_or_cobi' } }));
  assert.deepEqual(elig(pi), ['6H', '9H']); assert.ok(hasAlert(pi, 'LTBI_HIV_PI'));
  const r = rec(adult(62, { conditions: { chronicLiverDisease: true } }), { ...ok, interactingDrugs: true, tnfBlocker: true });
  assert.ok(hasAlert(r, 'LTBI_INTERACTION') && hasAlert(r, 'TNF') && hasAlert(r, 'LTBI_LFT'));
  assert.ok(reg(r, '9H').cautions.length > 0); assert.ok(reg(r, '4R').cautions.length > 0);
});

test('檢驗選擇與判讀', () => {
  assert.equal(ltbiTestSelection({ ageYears: 1.9 }).test, 'TST');
  const t3 = ltbiTestSelection({ ageYears: 3 }); assert.equal(t3.test, 'IGRA'); assert.equal(t3.alternative, 'TST');
  assert.equal(ltbiTestSelection({ ageYears: 2 }).test, 'IGRA');
  const t5 = ltbiTestSelection({ ageYears: 5 }); assert.equal(t5.test, 'IGRA'); assert.equal(t5.alternative, null);
  assert.equal(ltbiTestSelection({ ageMonths: 8 }).test, 'TST');
  assert.equal(ltbiTestSelection({}).ok, false);
  assert.equal(tstInterpret({ indurationMm: 9, bcgVaccinated: true }).positive, false);
  assert.equal(tstInterpret({ indurationMm: 10, bcgVaccinated: true }).positive, true);
  assert.equal(tstInterpret({ indurationMm: 5, bcgVaccinated: false }).positive, true);
  assert.equal(tstInterpret({ indurationMm: 4.9, bcgVaccinated: false }).positive, false);
  assert.equal(tstInterpret({ indurationMm: 6, bcgVaccinated: true, hiv: true }).positive, true);
  assert.equal(tstInterpret({ indurationMm: 6, bcgVaccinated: true, immunosuppressed: true }).cutoffMm, 5);
  assert.equal(tstInterpret({}).ok, false);
  const noBcg = tstInterpret({ indurationMm: 7 }); assert.equal(noBcg.ok, false); assert.deepEqual(noBcg.needsInput, ['bcgVaccinated']); assert.equal(noBcg.positive, undefined);
  assert.equal(tstInterpret({ indurationMm: 7, hiv: true }).positive, true);
  assert.equal(igraInterpret({ result: 'positive' }).action, 'evaluate_treatment');
  assert.equal(igraInterpret({ result: 'negative' }).action, 'needs_input');
  assert.deepEqual(igraInterpret({ result: 'negative' }).missing, ['ageYears', 'weeksSinceExposureEnd']);
  assert.equal(igraInterpret({ result: 'negative', ageYears: 30, weeksSinceExposureEnd: 9 }).action, 'no_treatment');
  assert.equal(igraInterpret({ result: 'negative', ageYears: 30, weeksSinceExposureEnd: 7.9 }).action, 'retest_after_8_weeks');
  assert.equal(igraInterpret({ result: 'negative', ageYears: 3, weeksSinceExposureEnd: 2 }).action, 'window_prophylaxis_retest');
  assert.equal(igraInterpret({ result: 'negative', ageYears: 3, weeksSinceExposureEnd: 8 }).action, 'no_treatment');
  assert.equal(igraInterpret({ result: 'negative', ageYears: 50, isContact: false }).action, 'no_treatment');
  assert.equal(igraInterpret({ result: 'indeterminate', nil: 9, mitogenMinusNil: 5 }).action, 'repeat');
  assert.equal(igraInterpret({ result: 'indeterminate', nil: 0.2, mitogenMinusNil: 0.3 }).action, 'treat_after_exclusion');
  assert.equal(igraInterpret({ result: 'indeterminate' }).action, 'repeat');
  assert.equal(igraInterpret({ result: 'x' }).ok, false);
});

test('中斷接續：期限內可完成→接續；否則重啟；>1 個月需 CXR', () => {
  const s = '2026-01-01';
  const a = ltbiResume({ regimenId: '3HR', startDate: s, dosesTaken: 60, lastDoseDate: '2026-03-01', resumeDate: '2026-03-21' });
  assert.equal(a.action, 'continue'); assert.equal(a.remainingDoses, 30); assert.equal(a.projectedEndDate, '2026-04-19'); assert.equal(a.deadlineDate, addDays(s, 119)); assert.equal(a.needCxr, false);
  const b = ltbiResume({ regimenId: '3HR', startDate: s, dosesTaken: 60, lastDoseDate: '2026-03-01', resumeDate: '2026-04-05' });
  assert.equal(b.action, 'reevaluate_then_restart'); assert.equal(b.actionAfterEvaluation, 'restart'); assert.equal(b.needCxr, true); assert.equal(b.restart.doses, 90);
  // 邊界：恰好於期限當天完成
  const c = ltbiResume({ regimenId: '4R', startDate: s, dosesTaken: 100, lastDoseDate: '2026-04-10', resumeDate: addDays(s, 140) });
  assert.equal(c.projectedEndDate, addDays(s, 159)); assert.equal(c.action, 'reevaluate_then_continue'); assert.equal(c.actionAfterEvaluation, 'continue'); /* 第七輪 Maj8：中斷逾 1 個月須先重新評估 */ assert.equal(c.slackDays, 0);
  const d = ltbiResume({ regimenId: '4R', startDate: s, dosesTaken: 100, lastDoseDate: '2026-04-10', resumeDate: addDays(s, 141) });
  assert.equal(d.action, 'reevaluate_then_restart');
  // 3HP 每週
  const e = ltbiResume({ regimenId: '3HP', startDate: s, dosesTaken: 8, lastDoseDate: '2026-02-19', resumeDate: '2026-03-12' });
  assert.equal(e.projectedEndDate, addDays('2026-03-12', 21)); assert.equal(e.action, 'continue');
  const f = ltbiResume({ regimenId: '3HP', startDate: s, dosesTaken: 4, lastDoseDate: '2026-01-22', resumeDate: '2026-03-20' });
  assert.equal(f.action, 'reevaluate_then_restart'); assert.equal(f.needCxr, true);
  const g = ltbiResume({ regimenId: '1HP', startDate: s, dosesTaken: 28, resumeDate: '2026-02-01' });
  assert.equal(g.action, 'completed');
  const gap31 = ltbiResume({ regimenId: '9H', startDate: s, dosesTaken: 30, lastDoseDate: '2026-01-30', resumeDate: '2026-03-02' });
  assert.equal(gap31.gapDays, 31); assert.equal(gap31.needCxr, true); assert.equal(gap31.action, 'reevaluate_then_continue');
  const gap30 = ltbiResume({ regimenId: '9H', startDate: s, dosesTaken: 30, lastDoseDate: '2026-01-30', resumeDate: '2026-03-01' });
  assert.equal(gap30.needCxr, false);
  for (const bad of [{}, { regimenId: '3HR', startDate: 'x', dosesTaken: 1, resumeDate: s }, { regimenId: '3HR', startDate: s, dosesTaken: 91, resumeDate: s }, { regimenId: '3HR', startDate: s, dosesTaken: -1, resumeDate: s }, { regimenId: '3HR', startDate: s, dosesTaken: 1.5, resumeDate: s }, { regimenId: '3HR', startDate: s, dosesTaken: 1, resumeDate: '2025-12-31' }, { regimenId: '3HR', startDate: s, dosesTaken: 1, resumeDate: '2026-02-30' }]) assert.equal(ltbiResume(bad).ok, false);
  for (const r of [a, b, c, d, e, f, g]) { assertClean(r); assertTrace(r); }
});

test('處方轉換按比例；指標抗藥則重算', () => {
  const a = ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '4R' });
  assert.equal(a.remainingDoses, 80); assert.equal(a.proportionCompleted, 0.333);
  assert.equal(ltbiSwitch({ fromId: '3HP', dosesTaken: 6, toId: '4R' }).remainingDoses, 60);
  assert.equal(ltbiSwitch({ fromId: '3HP', dosesTaken: 5, toId: '9H' }).remainingDoses, 158); // 7/12×270 = 157.5 → 158
  assert.equal(ltbiSwitch({ fromId: '4R', dosesTaken: 0, toId: '9H' }).remainingDoses, 270);
  assert.equal(ltbiSwitch({ fromId: '4R', dosesTaken: 120, toId: '9H' }).remainingDoses, 0);
  assert.equal(ltbiSwitch({ fromId: '9H', dosesTaken: 200, toId: '4R', indexResistantToOriginal: true }).remainingDoses, 120);
  for (const bad of [{}, { fromId: '9H', dosesTaken: 300, toId: '4R' }, { fromId: '9H', dosesTaken: 3, toId: '9H' }, { fromId: '9H', dosesTaken: 3, toId: 'XX' }]) assert.equal(ltbiSwitch(bad).ok, false);
  assertTrace(a);
});

test('等同完成 LTBI 治療（10.4.4-7）', () => {
  assert.equal(tbTreatmentEquivalent({ combination: 'RZ', months: 2 }).equivalent, true);
  assert.equal(tbTreatmentEquivalent({ combination: 'RZ', months: 1.9 }).equivalent, false);
  assert.equal(tbTreatmentEquivalent({ combination: 'HR', months: 3 }).equivalent, true);
  assert.equal(tbTreatmentEquivalent({ combination: 'HR', months: 2 }).equivalent, false);
  assert.equal(tbTreatmentEquivalent({ combination: 'H', months: 9 }).ok, false);
});

test('表 8-4 嬰幼兒接觸者', () => {
  const nb = infantContactPlan({ ageDaysAtExposure: 10, bcgVaccinated: false });
  assert.equal(nb.group, 'newborn'); assert.equal(nb.action, 'complete_prophylaxis');
  assert.equal(infantContactPlan({ ageDaysAtExposure: 30, bcgVaccinated: true }).group, 'newborn');
  assert.equal(infantContactPlan({ ageDaysAtExposure: 60, tst1Mm: 7 }).ok, false); assert.deepEqual(infantContactPlan({ ageDaysAtExposure: 60, tst1Mm: 7 }).needsInput, ['bcgVaccinated']);
  const i1 = infantContactPlan({ ageDaysAtExposure: 200, bcgVaccinated: true, tst1Mm: 12 });
  assert.equal(i1.cutoffMm, 10); assert.equal(i1.action, 'complete_ltbi');
  const i2 = infantContactPlan({ ageDaysAtExposure: 200, bcgVaccinated: true, tst1Mm: 8 });
  assert.equal(i2.action, 'prophylaxis_then_tst2');
  assert.equal(infantContactPlan({ ageDaysAtExposure: 200, bcgVaccinated: false, tst1Mm: 6 }).action, 'complete_ltbi');
  assert.equal(infantContactPlan({ ageDaysAtExposure: 200, bcgVaccinated: true, tst1Mm: 3, tst2Mm: 11 }).action, 'complete_ltbi');
  assert.equal(infantContactPlan({ ageDaysAtExposure: 200, bcgVaccinated: true, tst1Mm: 3, tst2Mm: 4 }).action, 'stop');
  assert.equal(infantContactPlan({ ageDaysAtExposure: 200, bcgVaccinated: true, tst1Mm: 3, tst1AfterExposureEnd8w: true }).action, 'stop');
  assert.equal(infantContactPlan({ ageDaysAtExposure: 800, bcgVaccinated: true }).ok, false);
  assertTrace(nb); assertTrace(i1);
});
