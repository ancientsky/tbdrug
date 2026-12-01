import test from 'node:test';
import assert from 'node:assert/strict';
import { riskGroupScreening, contactInvestigationPlan, chooseLtbiTest, interpretTst, interpretIgra, assessLtbiPathway, infantContactPlan, ltbiLiverMonitoring, LTBI_RISK_GROUPS } from '../../js/diagnosis/ltbi.js';
import { DIAGNOSIS_RULES } from '../../js/diagnosis/rules.js';

const ids = new Set(DIAGNOSIS_RULES.map((r) => r.id));
const ok = (r) => { assert.ok(r.trace.length > 0); for (const t of r.trace) assert.ok(ids.has(t.ruleId), t.ruleId); return r; };
const fired = (r, id) => r.trace.some((t) => t.ruleId === id);

test('test choice by age (10.4.2)', () => {
  assert.equal(ok(chooseLtbiTest({ ageYears: 0.5 })).test, 'TST');
  assert.equal(chooseLtbiTest({ ageYears: 1.99 }).test, 'TST');
  assert.equal(chooseLtbiTest({ ageYears: 2 }).test, 'IGRA');
  assert.equal(chooseLtbiTest({ ageYears: 3, igraFeasible: false }).test, 'TST');
  assert.equal(chooseLtbiTest({ ageYears: 4.9, igraFeasible: false }).test, 'TST');
  const five = chooseLtbiTest({ ageYears: 5, igraFeasible: false });
  assert.equal(five.test, 'IGRA'); assert.ok(five.note);
  assert.equal(chooseLtbiTest({ ageYears: 40 }).test, 'IGRA');
  assert.equal(chooseLtbiTest({ ageYears: 0.02, newbornExposure: true }).test, 'none');
  assert.throws(() => chooseLtbiTest({}));
});

test('TST cut-offs ch10: 10 mm BCG-vaccinated, 5 mm otherwise', () => {
  const t = (i) => ok(interpretTst(i));
  assert.equal(t({ indurationMm: 9, bcgVaccinated: true }).positive, false);
  assert.equal(t({ indurationMm: 10, bcgVaccinated: true }).positive, true);
  assert.equal(t({ indurationMm: 5, bcgVaccinated: false }).positive, true);
  assert.equal(t({ indurationMm: 4.9, bcgVaccinated: false }).positive, false);
  assert.equal(t({ indurationMm: 6, bcgVaccinated: true, hiv: true }).cutoffMm, 5);
  assert.equal(t({ indurationMm: 6, bcgVaccinated: true, immunosuppressed: true }).positive, true);
  assert.throws(() => interpretTst({}));
});

test('TST ch8.3 three-tier alternative and discrepancy surfaced', () => {
  const r = ok(interpretTst({ indurationMm: 12, bcgVaccinated: true, ageYears: 3, yearsSinceBcg: 2.5, tbRiskFactors: false }));
  assert.equal(r.positive, true); assert.equal(r.ch8.cutoffMm, 15); assert.equal(r.ch8.positive, false);
  assert.ok(r.alerts.some((a) => a.code === 'LT-TST-DISCREPANCY'));
  const contact = interpretTst({ indurationMm: 12, bcgVaccinated: true, ageYears: 3, yearsSinceBcg: 2.5, tbRiskFactors: true });
  assert.equal(contact.ch8.cutoffMm, 10); assert.equal(contact.alerts.some((a) => a.code === 'LT-TST-DISCREPANCY'), false);
  const old = interpretTst({ indurationMm: 12, bcgVaccinated: true, ageYears: 10, yearsSinceBcg: 9 });
  assert.equal(old.ch8.cutoffMm, 10);
  assert.equal(interpretTst({ indurationMm: 12, bcgVaccinated: true }).ch8, null);
  assert.equal(interpretTst({ indurationMm: 7, bcgVaccinated: false, ageYears: 1, yearsSinceBcg: null }).ch8.cutoffMm, 5);
});

test('IGRA interpretation incl. indeterminate (10.2.3)', () => {
  assert.equal(ok(interpretIgra({ result: 'positive' })).treatAsPositive, true);
  assert.equal(interpretIgra({ result: 'negative' }).treatAsPositive, false);
  const nil = ok(interpretIgra({ result: 'indeterminate', nil: 8.5, mitogenMinusNil: 0.1 }));
  assert.equal(nil.repeat, true); assert.equal(nil.treatAsPositive, false); assert.ok(fired(nil, 'LT-IGRA-INDET-NIL'));
  const mit = ok(interpretIgra({ result: 'indeterminate', nil: 0.3, mitogenMinusNil: 0.2 }));
  assert.equal(mit.treatAsPositive, true); assert.ok(fired(mit, 'LT-IGRA-INDET-MITOGEN'));
  const edge = interpretIgra({ result: 'indeterminate', nil: 8, mitogenMinusNil: 0.49 });
  assert.equal(edge.treatAsPositive, true);
  const unk = interpretIgra({ result: 'indeterminate' });
  assert.equal(unk.repeat, true); assert.ok(fired(unk, 'LT-IGRA-INDET-OTHER'));
  const hiv = interpretIgra({ result: 'negative', hiv: true, cd4: 150 });
  assert.ok(fired(hiv, 'LT-HIV-RETEST'));
  assert.equal(fired(interpretIgra({ result: 'negative', hiv: true, cd4: 350 }), 'LT-HIV-RETEST'), false);
  assert.throws(() => interpretIgra({ result: 'borderline' }));
});

test('table 10-2 columns', () => {
  const p = (index, contact) => ok(contactInvestigationPlan({ index, contact }));
  const sp = p({ type: 'pulmonary_culture_mtbc', smearPositive: true }, { ageYears: 40 });
  assert.equal(sp.column, 'smear_positive_all_ages'); assert.equal(sp.ltbi.indicated, true); assert.equal(sp.ltbi.test, 'IGRA'); assert.equal(sp.cxr.required, true); assert.equal(sp.month12Cxr.applies, true);
  assert.equal(p({ smearPositive: false }, { ageYears: 12 }).ltbi.indicated, true);
  assert.equal(p({ smearPositive: false }, { ageYears: 13 }).ltbi.indicated, false);
  assert.equal(p({ smearPositive: false }, { ageYears: 13, household: true }).ltbi.indicated, true);
  assert.equal(p({ smearPositive: false }, { ageYears: 50, chronicDisease: true }).column, 'smear_negative_13plus_household_or_chronic');
  const other = p({ smearPositive: false }, { ageYears: 70 });
  assert.equal(other.column, 'smear_negative_13plus_other'); assert.equal(other.month12Cxr.applies, false); assert.equal(other.cxr.required, true);
  assert.ok(other.alerts.some((a) => a.code === 'LT-CONTACT-SNEG-OTHER'));
  const cneg = p({ type: 'pulmonary_culture_negative', smearPositive: false }, { ageYears: 3 });
  assert.equal(cneg.ltbi.indicated, false); assert.equal(cneg.cxr.required, true);
  const ep = p({ type: 'extrapulmonary_only' }, { ageYears: 30, household: true });
  assert.equal(ep.column, 'extrapulmonary_or_index_under5'); assert.equal(ep.purpose, '尋找感染源'); assert.equal(ep.ltbi.indicated, false);
  assert.equal(p({ type: 'pulmonary_culture_mtbc', smearPositive: true, ageYears: 3 }, { ageYears: 30 }).column, 'extrapulmonary_or_index_under5');
  const defer = p({ type: 'culture_pending', smearPositive: true, naat: 'negative' }, { ageYears: 30 });
  assert.equal(defer.deferred, true); assert.equal(defer.cxr.required, false);
  assert.throws(() => contactInvestigationPlan({ index: {}, contact: {} }));
});

test('table 10-2 timing and special index cases', () => {
  const u5 = ok(contactInvestigationPlan({ index: { smearPositive: true }, contact: { ageYears: 1.5 } }));
  assert.equal(u5.ltbi.test, 'TST'); assert.match(u5.ltbi.timing, /儘速/); assert.ok(fired(u5, 'LT-CONTACT-UNDER5-PROMPT'));
  const adult = contactInvestigationPlan({ index: { smearPositive: true }, contact: { ageYears: 30, weeksSinceExposureEnded: 3 } });
  assert.equal(adult.ltbi.readyNow, false);
  assert.equal(contactInvestigationPlan({ index: { smearPositive: true }, contact: { ageYears: 30, weeksSinceExposureEnded: 8 } }).ltbi.readyNow, true);
  const mdr = ok(contactInvestigationPlan({ index: { smearPositive: true, resistance: 'mdr_rr' }, contact: { ageYears: 30 } }));
  assert.deepEqual([mdr.extendedFollowUp.intervalMonths, mdr.extendedFollowUp.maxYearsAfterExposureEnd], [6, 2]);
  const chronic = contactInvestigationPlan({ index: { smearPositive: true, chronicInfectious: true }, contact: { ageYears: 30 } });
  assert.equal(chronic.extendedFollowUp.intervalMonths, 12);
  assert.ok(fired(contactInvestigationPlan({ index: { smearPositive: true }, contact: { ageYears: 30, pregnant: true } }), 'LT-CONTACT-PREGNANT'));
});

test('figure 10-1 pathway', () => {
  const a = (i) => ok(assessLtbiPathway({ cxrWithin1Month: true, ...i }));
  assert.equal(a({ ageYears: 30, clinical: 'suspect_tb' }).decision.code, 'report_tb');
  assert.equal(a({ ageYears: 30, clinical: 'cannot_exclude' }).decision.code, 'exclude_tb_first');
  assert.equal(a({ ageYears: 0.03, clinical: 'normal', newbornExposure: true }).decision.code, 'prophylaxis_complete');
  assert.equal(a({ ageYears: 1, clinical: 'normal', testResult: 'positive' }).decision.code, 'treat');
  assert.equal(a({ ageYears: 1, clinical: 'normal', testResult: 'negative' }).decision.code, 'window_prophylaxis');
  assert.equal(a({ ageYears: 1, clinical: 'normal', testResult: 'negative', weeksSinceExposureEnded: 8 }).decision.code, 'stop_prophylaxis');
  assert.equal(a({ ageYears: 3, clinical: 'normal', testResult: 'negative', weeksSinceExposureEnded: 2 }).decision.code, 'window_prophylaxis');
  assert.equal(a({ ageYears: 3, clinical: 'normal' }).decision.code, 'test_and_prophylaxis');
  assert.equal(a({ ageYears: 4.99, clinical: 'normal', testResult: 'positive' }).decision.code, 'treat');
  assert.equal(a({ ageYears: 5, clinical: 'normal', testResult: 'positive' }).decision.code, 'treat');
  assert.equal(a({ ageYears: 5, clinical: 'normal', testResult: 'negative', weeksSinceExposureEnded: 9 }).decision.code, 'observe');
  assert.equal(a({ ageYears: 5, clinical: 'normal', testResult: 'negative' }).decision.code, 'observe');
  assert.equal(a({ ageYears: 40, clinical: 'normal', testResult: 'negative', weeksSinceExposureEnded: 4 }).decision.code, 'retest_at_8_weeks');
  assert.equal(a({ ageYears: 40, clinical: 'normal', weeksSinceExposureEnded: 4 }).decision.code, 'wait_8_weeks');
  assert.equal(a({ ageYears: 40, clinical: 'normal', weeksSinceExposureEnded: 10 }).decision.code, 'test');
  assert.equal(a({ ageYears: 40, clinical: 'normal', priorRegimen: 'inh_rmp_3m' }).decision.code, 'already_treated_equivalent');
  const noCxr = assessLtbiPathway({ ageYears: 40, clinical: 'normal', testResult: 'positive' });
  assert.ok(noCxr.alerts.some((x) => x.code === 'LT-EXCLUDE-ACTIVE'));
  assert.equal(a({ ageYears: 30, clinical: 'suspect_tb' }).recommendedTest, null);
  assert.throws(() => assessLtbiPathway({ ageYears: 3 }));
  assert.throws(() => assessLtbiPathway({ clinical: 'normal' }));
});

test('table 8-4 infant contacts', () => {
  const nb = ok(infantContactPlan({ exposureAge: 'newborn', bcgVaccinated: false }));
  assert.equal(nb.ltbi.tstNeeded, false); assert.equal(nb.ltbi.action, 'complete_prophylaxis'); assert.equal(nb.bcg.give, null);
  assert.equal(infantContactPlan({ exposureAge: 'newborn', bcgVaccinated: false, tst2Mm: 3 }).bcg.give, true);
  assert.equal(infantContactPlan({ exposureAge: 'newborn', bcgVaccinated: false, tst2Mm: 5 }).bcg.give, false);
  const i = (x) => infantContactPlan({ exposureAge: 'infant', ...x });
  assert.equal(i({ bcgVaccinated: false }).ltbi.action, 'do_tst1');
  assert.equal(i({ bcgVaccinated: false, tst1Mm: 5 }).ltbi.action, 'complete_ltbi_treatment');
  assert.equal(i({ bcgVaccinated: false, tst1Mm: 3 }).ltbi.action, 'prophylaxis_then_tst2');
  assert.equal(i({ bcgVaccinated: false, tst1Mm: 3, tst2Mm: 6 }).ltbi.action, 'complete_ltbi_treatment');
  assert.equal(i({ bcgVaccinated: false, tst1Mm: 3, tst2Mm: 2 }).ltbi.action, 'stop');
  assert.equal(i({ bcgVaccinated: false, tst1Mm: 3, tst2Mm: 2 }).bcg.give, true);
  assert.equal(i({ bcgVaccinated: true, tst1Mm: 8 }).ltbi.action, 'prophylaxis_then_tst2', 'BCG-vaccinated uses 10 mm');
  assert.equal(i({ bcgVaccinated: true, tst1Mm: 10 }).ltbi.action, 'complete_ltbi_treatment');
  assert.equal(i({ bcgVaccinated: true, tst1Mm: 8, immunocompromised: true }).ltbi.cutoffMm, 5);
  assert.equal(i({ bcgVaccinated: false, tst1Mm: 2, tst1AtOrAfter8WeeksFromExposureEnd: true }).ltbi.action, 'stop');
  assert.equal(i({ bcgVaccinated: true, tst1Mm: 2 }).bcg.give, false);
  assert.throws(() => infantContactPlan({ exposureAge: 'child' }));
});

test('figure 10-2 liver monitoring and hepatitis definition', () => {
  const m = (x) => ok(ltbiLiverMonitoring(x));
  assert.equal(m({ ageYears: 25 }).plan.group, 'under35');
  assert.equal(m({ ageYears: 35 }).plan.group, 'age35');
  assert.equal(m({ ageYears: 34.9 }).plan.group, 'under35');
  assert.equal(m({ ageYears: 50, baselineAbnormalAny: true }).plan.group, 'age35_abnormal');
  assert.equal(m({ ageYears: 20, riskConditions: ['pregnant'] }).plan.group, 'risk');
  const h = (x) => ltbiLiverMonitoring({ ageYears: 40, ...x }).hepatitis.meetsDefinition;
  assert.equal(h({ currentUlnMultiple: 5 }), false);
  assert.equal(h({ currentUlnMultiple: 5.1 }), true);
  assert.equal(h({ currentUlnMultiple: 3.5 }), false);
  assert.equal(h({ currentUlnMultiple: 3.5, hepatitisSymptoms: true }), true);
  assert.equal(h({ currentUlnMultiple: 3, hepatitisSymptoms: true }), false);
  assert.equal(h({ currentUlnMultiple: 1, totalBilirubin: 3.1 }), true);
  assert.equal(h({ currentUlnMultiple: 1, totalBilirubin: 3 }), false);
  assert.equal(h({ baselineUlnMultiple: 2.5, currentUlnMultiple: 5.5 }), true, '5.5 > 2×2.5');
  assert.equal(h({ baselineUlnMultiple: 3, currentUlnMultiple: 5.5 }), false, 'baseline >2×ULN uses 2×baseline rule only');
  assert.equal(h({ baselineUlnMultiple: 3, currentVsBaselineMultiple: 2.1 }), true);
  assert.equal(ltbiLiverMonitoring({ ageYears: 40 }).hepatitis, null);
  assert.throws(() => ltbiLiverMonitoring({ ageYears: 40, riskConditions: ['x'] }));
});

test('risk groups 10.2.1', () => {
  assert.equal(ok(riskGroupScreening(['dialysis'])).status, 'policy_target');
  assert.equal(riskGroupScreening(['homeless']).status, 'planned_target');
  assert.equal(riskGroupScreening([]).status, 'individual_assessment');
  assert.ok(riskGroupScreening(['anti_tnf']).alerts.some((a) => a.code === 'LT-TNF-4WK'));
  assert.equal(Object.keys(LTBI_RISK_GROUPS).length, 15);
  assert.throws(() => riskGroupScreening(['nope']));
});
