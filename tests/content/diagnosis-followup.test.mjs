// 審查後補強：規則目錄完整性、trace 去重、卡介苗接種史必填、圖 10-1 2–<5 歲分流、顯示名稱與出處
import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTbDiagnosis, interpretRifMolecular, extrapulmonaryAdvice, EXTRAPULMONARY_SITES } from '../../js/diagnosis/tb.js';
import {
  riskGroupScreening, contactInvestigationPlan, chooseLtbiTest, interpretTst, interpretIgra, assessLtbiPathway, infantContactPlan, ltbiLiverMonitoring,
  LTBI_RISK_GROUPS, LTBI_PLANNED_GROUPS, SCREEN_STATUS_LABELS, CONTACT_COLUMN_LABELS, LIVER_GROUP_LABELS, PRIOR_REGIMEN_OPTIONS, LTBI_TEST_RESULT_OPTIONS, LTBI_DECISION_LABELS,
} from '../../js/diagnosis/ltbi.js';
import { DIAGNOSIS_RULES, RULES, getRule } from '../../js/diagnosis/rules.js';
import { getFlow } from '../../js/content/flows.js';

const ids = new Set(DIAGNOSIS_RULES.map((r) => r.id));
const hasCite = (c) => c && c.chapter && c.ref;
const collected = { alerts: new Set(), rules: new Set() };
function check(r, where) {
  assert.ok(Array.isArray(r.trace), where);
  const seen = new Set();
  for (const t of r.trace) {
    assert.ok(ids.has(t.ruleId), `${where}: traced rule ${t.ruleId} not in catalogue`);
    assert.ok(!seen.has(t.ruleId), `${where}: rule ${t.ruleId} traced twice`); seen.add(t.ruleId);
    collected.rules.add(t.ruleId);
  }
  for (const a of r.alerts || []) {
    assert.ok(ids.has(a.code), `${where}: alert code ${a.code} not in catalogue`);
    assert.ok(a.title && a.detail && hasCite(a.cite) && a.source && ['danger', 'warning', 'info', 'success'].includes(a.level));
    collected.alerts.add(a.code);
  }
  return r;
}

test('RULES is an alias of DIAGNOSIS_RULES; new catalogue entries exist', () => {
  assert.equal(RULES, DIAGNOSIS_RULES);
  for (const id of ['LT-CONTACT-PENDING', 'LT-CONTACT-SOURCE-AGE', 'RPT-REQUIRED', 'LT-PATH-2TO5-TST-POS', 'LT-PATH-TEST-NOT-STANDARD', 'LT-BCG-UNKNOWN']) assert.ok(getRule(id));
  assert.match(getRule('LT-PATH-2TO5-POS').condition, /IGRA 陽性/);
  assert.doesNotMatch(getRule('LT-PATH-2TO5-POS').condition, /TST/);
  assert.match(getRule('LT-PATH-2TO5-TST-POS').action, /建議開始治療，視 8 週後 IGRA 檢驗結果，醫師評估決定是否完成 LTBI 治療/);
});

test('every alert code and traced ruleId exists in the catalogue; no duplicate trace entries (broad sweeps)', () => {
  const B = [false, true];
  // TB 診斷
  for (const cxr of ['not_done', 'normal', 'high', 'intermediate', 'low']) for (const smear of ['not_done', 'positive', 'negative']) for (const naat of ['not_done', 'positive', 'negative'])
    for (const culture of ['not_done', 'pending', 'negative', 'mtbc', 'ntm']) for (const abx of ['not_done', 'improved', 'not_improved']) for (const flag of B) {
      check(assessTbDiagnosis({ cxr, smear, naat, culture, antibioticTrial: abx, hiv: flag, pregnant: flag, ageYears: flag ? 3 : 40, priorTbTreatment: flag, reopenedCase: flag,
        clinicianHighSuspicion: flag, clinicianDecidesFullCourse: !flag && cxr === 'high', pathologyCaseatingGranuloma: flag, symptoms: { coughWeeks: flag ? 3 : 0 },
        extrapulmonarySite: flag ? 'miliary' : null, riskFactors: flag ? ['retreatment', 'ltbi_treated'] : [] }), 'assessTbDiagnosis');
    }
  for (const site of [...Object.keys(EXTRAPULMONARY_SITES), 'skin']) for (const ageYears of [2, 40]) check(extrapulmonaryAdvice(site, { ageYears }), 'extrapulmonaryAdvice');
  for (const first of ['sensitive', 'resistant']) for (const highRisk of B) for (const second of ['not_done', 'sensitive', 'resistant']) for (const conventional of ['pending', 'sensitive', 'resistant']) for (const v of B)
    check(interpretRifMolecular({ first, highRisk, second, conventional, veryLowBacterialLoad: v }), 'interpretRifMolecular');
  // LTBI
  for (const g of [[], ...Object.keys(LTBI_RISK_GROUPS).map((k) => [k]), ...Object.keys(LTBI_PLANNED_GROUPS).map((k) => [k])]) check(riskGroupScreening(g), 'riskGroupScreening');
  for (const type of ['pulmonary_culture_mtbc', 'pulmonary_culture_negative', 'extrapulmonary_only', 'culture_pending']) for (const smearPositive of B) for (const naat of ['not_done', 'negative'])
    for (const indexAge of [3, 40]) for (const resistance of ['none', 'mdr_rr']) for (const chronicInfectious of B) for (const age of [0.5, 3, 10, 30, 70]) for (const f of B)
      check(contactInvestigationPlan({ index: { type, smearPositive, naat, ageYears: indexAge, resistance, chronicInfectious }, contact: { ageYears: age, household: f, chronicDisease: f, pregnant: f, weeksSinceExposureEnded: f ? 9 : 2 } }), 'contactInvestigationPlan');
  for (const age of [0.1, 1.9, 2, 4.9, 5, 50]) for (const f of B) for (const nb of B) check(chooseLtbiTest({ ageYears: age, igraFeasible: f, newbornExposure: nb }), 'chooseLtbiTest');
  for (const mm of [0, 4, 5, 7, 9, 10, 14, 15, 20]) for (const bcg of [true, false, 'unknown']) for (const hiv of B) for (const rf of B) for (const [age, ysb] of [[null, null], [3, 2], [10, 9], [5, null]])
    check(interpretTst({ indurationMm: mm, bcgVaccinated: bcg, hiv, tbRiskFactors: rf, ageYears: age, yearsSinceBcg: ysb }), 'interpretTst');
  for (const result of ['positive', 'negative', 'indeterminate']) for (const nil of [null, 0.2, 8, 9]) for (const mit of [null, 0.2, 0.5, 3]) for (const hiv of B) check(interpretIgra({ result, nil, mitogenMinusNil: mit, hiv, cd4: hiv ? 100 : null }), 'interpretIgra');
  for (const age of [0.05, 1, 3, 4.99, 5, 40]) for (const clinical of ['suspect_tb', 'cannot_exclude', 'normal']) for (const testResult of Object.keys(LTBI_TEST_RESULT_OPTIONS)) for (const wk of [null, 3, 9])
    for (const f of B) for (const pr of [null, ...Object.keys(PRIOR_REGIMEN_OPTIONS)]) {
      const r = check(assessLtbiPathway({ ageYears: age, clinical, testResult, weeksSinceExposureEnded: wk, cxrWithin1Month: f, igraFeasible: f, newbornExposure: f && age < 0.1, pregnant: f, hiv: f, indexUnclearOrFamilyHesitant: f, priorRegimen: pr }), 'assessLtbiPathway');
      assert.ok(r.decision.code in LTBI_DECISION_LABELS, r.decision.code);
    }
  for (const exposureAge of ['newborn', 'infant']) for (const bcg of [true, false, 'unknown']) for (const t1 of [null, 2, 7, 12]) for (const t2 of [null, 2, 7, 12]) for (const at8 of B) for (const ic of B)
    check(infantContactPlan({ exposureAge, bcgVaccinated: bcg, tst1Mm: t1, tst2Mm: t2, tst1AtOrAfter8WeeksFromExposureEnd: at8, immunocompromised: ic }), 'infantContactPlan');
  for (const age of [20, 35, 60]) for (const rc of [[], ['hiv'], ['pregnant', 'cirrhosis']]) for (const ba of [null, true, false]) for (const cur of [null, 2, 4, 6]) for (const sym of B)
    check(ltbiLiverMonitoring({ ageYears: age, riskConditions: rc, baselineAbnormalAny: ba, currentUlnMultiple: cur, hepatitisSymptoms: sym, baselineUlnMultiple: sym ? 2.5 : 1, totalBilirubin: sym ? 3.5 : 1 }), 'ltbiLiverMonitoring');
  // 稽核：先前不在目錄內的 alert code 確實被觸發且已入目錄
  for (const code of ['RPT-REQUIRED', 'LT-CONTACT-PENDING', 'LT-CONTACT-SOURCE-AGE', 'LT-BCG-UNKNOWN', 'LT-PATH-2TO5-TST-POS', 'LT-PATH-TEST-NOT-STANDARD']) assert.ok(collected.alerts.has(code), `${code} never raised`);
  assert.ok(collected.rules.size > 80, `only ${collected.rules.size} rules exercised`);
});

test('assessTbDiagnosis: trace deduped, RPT-REQUIRED traced, extrapulmonarySite validated', () => {
  const r = assessTbDiagnosis({ cxr: 'high', smear: 'negative', naat: 'negative', extrapulmonarySite: 'pleural', ageYears: 3 });
  const idsInTrace = r.trace.map((t) => t.ruleId);
  assert.equal(new Set(idsInTrace).size, idsInTrace.length);
  const rep = assessTbDiagnosis({ cxr: 'high', smear: 'positive', naat: 'positive' });
  assert.equal(rep.alerts[0].code, 'RPT-REQUIRED'); assert.ok(rep.trace.some((t) => t.ruleId === 'RPT-REQUIRED'));
  assert.throws(() => assessTbDiagnosis({ cxr: 'high', extrapulmonarySite: 'skin' }), /Invalid extrapulmonarySite/);
  assert.equal(assessTbDiagnosis({ cxr: 'high', extrapulmonarySite: '' }).extrapulmonary, null);
  for (const site of Object.keys(EXTRAPULMONARY_SITES)) assert.equal(assessTbDiagnosis({ cxr: 'high', extrapulmonarySite: site }).extrapulmonary.site, site);
});

test('BCG status is an explicit required input (no silent default)', () => {
  assert.throws(() => interpretTst({ indurationMm: 8 }), /bcgVaccinated is required/);
  assert.throws(() => interpretTst({ indurationMm: 8, bcgVaccinated: null }), /bcgVaccinated is required/);
  assert.throws(() => infantContactPlan({ exposureAge: 'infant' }), /bcgVaccinated is required/);
  assert.throws(() => infantContactPlan({ exposureAge: 'newborn', bcgVaccinated: 'yes' }), /bcgVaccinated is required/);
  // unknown：兩種判讀皆回傳
  const amb = interpretTst({ indurationMm: 7, bcgVaccinated: 'unknown' });
  assert.equal(amb.positive, null); assert.equal(amb.cutoffMm, null);
  assert.deepEqual([amb.readings.vaccinated.cutoffMm, amb.readings.vaccinated.positive, amb.readings.unvaccinated.cutoffMm, amb.readings.unvaccinated.positive], [10, false, 5, true]);
  assert.ok(amb.alerts.some((a) => a.code === 'LT-BCG-UNKNOWN' && a.level === 'warning'));
  assert.equal(interpretTst({ indurationMm: 12, bcgVaccinated: 'unknown' }).positive, true);
  assert.equal(interpretTst({ indurationMm: 3, bcgVaccinated: 'unknown' }).positive, false);
  const hiv = interpretTst({ indurationMm: 7, bcgVaccinated: 'unknown', hiv: true });
  assert.equal(hiv.positive, true); assert.equal(hiv.cutoffMm, 5, 'HIV → 5 mm regardless of BCG status');
  const known = interpretTst({ indurationMm: 7, bcgVaccinated: true });
  assert.equal(known.positive, false); assert.equal(known.bcgStatus, true); assert.ok(known.readings && known.label);
});

test('infantContactPlan: consistent populated shape incl. unknown BCG', () => {
  for (const exposureAge of ['newborn', 'infant']) for (const bcg of [true, false, 'unknown']) for (const t1 of [null, 2, 7, 12]) for (const t2 of [null, 2, 7, 12]) {
    const r = infantContactPlan({ exposureAge, bcgVaccinated: bcg, tst1Mm: t1, tst2Mm: t2 });
    assert.deepEqual(Object.keys(r.ltbi).sort(), ['action', 'cutoffMm', 'label', 'tstNeeded']);
    assert.deepEqual(Object.keys(r.bcg).sort(), ['give', 'label', 'tstAfterTreatment']);
    assert.ok([true, false, null].includes(r.bcg.give)); assert.ok(r.bcg.label && r.ltbi.label);
    assert.ok(r.steps.length >= 4);
    for (const s of r.steps) assert.ok(s.text && ['done', 'current', 'pending', 'skipped'].includes(s.state));
    assert.equal(r.bcgStatus, bcg); assert.ok(Array.isArray(r.alerts));
  }
  assert.equal(infantContactPlan({ exposureAge: 'newborn', bcgVaccinated: true }).bcg.give, false);
  assert.equal(infantContactPlan({ exposureAge: 'newborn', bcgVaccinated: 'unknown' }).bcg.give, null);
  const i = (x) => infantContactPlan({ exposureAge: 'infant', bcgVaccinated: 'unknown', ...x });
  assert.equal(i({ tst1Mm: 7 }).ltbi.action, 'bcg_status_needed');
  assert.equal(i({ tst1Mm: 12 }).ltbi.action, 'complete_ltbi_treatment');
  assert.equal(i({ tst1Mm: 3 }).ltbi.action, 'prophylaxis_then_tst2');
  assert.equal(i({ tst1Mm: 3, tst2Mm: 8 }).ltbi.action, 'bcg_status_needed');
  assert.equal(i({ tst1Mm: 7, immunocompromised: true }).ltbi.action, 'complete_ltbi_treatment');
  const done = infantContactPlan({ exposureAge: 'infant', bcgVaccinated: false, tst1Mm: 3, tst2Mm: 2 });
  assert.equal(done.steps.find((s) => /第 2 次 TST/.test(s.text)).state, 'done');
  assert.equal(infantContactPlan({ exposureAge: 'infant', bcgVaccinated: true, tst1Mm: 12 }).steps.find((s) => /卡介苗/.test(s.text)).state, 'skipped');
});

test('figure 10-1, ages 2–<5: IGRA+ treats; TST+ starts treatment pending 8-week IGRA', () => {
  const a = (i) => assessLtbiPathway({ ageYears: 3, clinical: 'normal', cxrWithin1Month: true, ...i });
  assert.equal(a({ testResult: 'igra_positive' }).decision.code, 'treat');
  const tst = a({ testResult: 'tst_positive' });
  assert.equal(tst.decision.code, 'treat_pending_igra');
  assert.match(tst.decision.label, /建議開始治療，視 8 週後 IGRA 檢驗結果，醫師評估決定是否完成 LTBI 治療/);
  assert.ok(tst.trace.some((t) => t.ruleId === 'LT-PATH-2TO5-TST-POS')); assert.equal(tst.resolvedTest, 'TST');
  // 未指明工具的 'positive'：依是否可執行 IGRA 推定
  assert.equal(a({ testResult: 'positive', igraFeasible: true }).decision.code, 'treat');
  assert.equal(a({ testResult: 'positive', igraFeasible: true }).resolvedTest, 'IGRA');
  assert.equal(a({ testResult: 'positive', igraFeasible: false }).decision.code, 'treat_pending_igra');
  // 邊界
  assert.equal(assessLtbiPathway({ ageYears: 2, clinical: 'normal', testResult: 'tst_positive' }).decision.code, 'treat_pending_igra');
  assert.equal(assessLtbiPathway({ ageYears: 1.99, clinical: 'normal', testResult: 'tst_positive' }).decision.code, 'treat');
  assert.equal(assessLtbiPathway({ ageYears: 4.99, clinical: 'normal', testResult: 'tst_positive' }).decision.code, 'treat_pending_igra');
  const o5 = assessLtbiPathway({ ageYears: 5, clinical: 'normal', testResult: 'tst_positive' });
  assert.equal(o5.decision.code, 'treat'); assert.ok(o5.alerts.some((x) => x.code === 'LT-PATH-TEST-NOT-STANDARD'));
  assert.ok(assessLtbiPathway({ ageYears: 1, clinical: 'normal', testResult: 'igra_positive' }).alerts.some((x) => x.code === 'LT-PATH-TEST-NOT-STANDARD'));
  // 流程圖資料一致
  const u5 = getFlow('ltbi-pathway').nodes.u5;
  assert.deepEqual(u5.options.map((o) => o.next), ['treat', 'treat_pending_igra', 'window']);
  assert.match(getFlow('ltbi-pathway').nodes.treat_pending_igra.text, /視 8 週後 IGRA 檢驗結果/);
});

test('indeterminate IGRA with low mitogen is accepted by the pathway', () => {
  const ig = interpretIgra({ result: 'indeterminate', nil: 0.2, mitogenMinusNil: 0.1 });
  assert.equal(ig.treatAsPositive, true);
  for (const age of [3, 30]) {
    const r = assessLtbiPathway({ ageYears: age, clinical: 'normal', cxrWithin1Month: true, testResult: 'indeterminate_low_mitogen' });
    assert.equal(r.decision.code, 'treat'); assert.match(r.decision.label, /無法判定/);
    assert.ok(r.trace.some((t) => t.ruleId === 'LT-IGRA-INDET-MITOGEN'));
  }
  assert.equal(assessLtbiPathway({ ageYears: 30, clinical: 'suspect_tb', testResult: 'indeterminate_low_mitogen' }).decision.code, 'report_tb');
  assert.throws(() => assessLtbiPathway({ ageYears: 30, clinical: 'normal', testResult: 'indeterminate' }));
});

test('human-readable labels and citations on categorical outputs', () => {
  for (const g of [['dialysis'], ['homeless'], []]) { const r = riskGroupScreening(g); assert.equal(r.statusLabel, SCREEN_STATUS_LABELS[r.status]); assert.ok(r.label && hasCite(r.cite)); for (const x of [...r.policy, ...r.planned]) assert.ok(x.label && hasCite(x.cite)); }
  const cols = new Set();
  for (const type of ['pulmonary_culture_mtbc', 'pulmonary_culture_negative', 'extrapulmonary_only', 'culture_pending']) for (const sp of [true, false]) for (const naat of ['not_done', 'negative']) for (const age of [3, 30]) for (const hh of [true, false]) {
    const r = contactInvestigationPlan({ index: { type, smearPositive: sp, naat }, contact: { ageYears: age, household: hh } });
    assert.equal(r.columnLabel, CONTACT_COLUMN_LABELS[r.column]); assert.ok(r.columnLabel && hasCite(r.cite)); cols.add(r.column);
  }
  assert.deepEqual([...cols].sort(), Object.keys(CONTACT_COLUMN_LABELS).sort(), 'every column has a label and is reachable');
  const groups = new Set();
  for (const x of [{ ageYears: 20 }, { ageYears: 40 }, { ageYears: 40, baselineAbnormalAny: true }, { ageYears: 20, riskConditions: ['hiv'] }]) { const r = ltbiLiverMonitoring(x); assert.equal(r.plan.label, LIVER_GROUP_LABELS[r.plan.group]); assert.ok(hasCite(r.plan.cite)); groups.add(r.plan.group); }
  assert.deepEqual([...groups].sort(), Object.keys(LIVER_GROUP_LABELS).sort());
  for (const [k, v] of Object.entries(PRIOR_REGIMEN_OPTIONS)) {
    assert.ok(v.label && hasCite(v.cite));
    const r = assessLtbiPathway({ ageYears: 30, clinical: 'normal', priorRegimen: k });
    assert.equal(r.priorRegimenLabel, v.label); assert.equal(r.decision.code, 'already_treated_equivalent');
  }
  assert.throws(() => assessLtbiPathway({ ageYears: 30, clinical: 'normal', priorRegimen: 'other' }));
  assert.equal(assessLtbiPathway({ ageYears: 30, clinical: 'normal', priorRegimen: '' }).priorRegimenLabel, null);
});
