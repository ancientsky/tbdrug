// 性質測試：分類／決定不得與通報結果或 danger 警示矛盾；alerts 依 danger→warning→info→success 排序
import test from 'node:test';
import assert from 'node:assert/strict';
import { molecularDstIndication, MOLECULAR_DST_DERIVED_FROM_INPUT, assessTbDiagnosis, interpretRifMolecular, extrapulmonaryAdvice, EXTRAPULMONARY_SITES, MOLECULAR_DST_INDICATION_LABELS, REASSURING_CLASSIFICATIONS, TB_CLASSIFICATION } from '../../js/diagnosis/tb.js';
import {
  assessLtbiPathway, interpretIgra, interpretTst, infantContactPlan, ltbiLiverMonitoring, contactInvestigationPlan, riskGroupScreening,
  LTBI_TEST_RESULT_OPTIONS, PRIOR_REGIMEN_OPTIONS, REASSURING_LTBI_DECISIONS, REASSURING_IGRA_FOLLOW_UPS, LTBI_RISK_GROUPS,
} from '../../js/diagnosis/ltbi.js';
import { sortAlerts, RULES } from '../../js/diagnosis/rules.js';

function rng(seed) { let s = seed >>> 0; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const ORDER = { danger: 0, warning: 1, info: 2, success: 3 };
const ruleIds = new Set(RULES.map((r) => r.id));
function assertSorted(alerts, where) {
  for (let k = 1; k < alerts.length; k++) assert.ok(ORDER[alerts[k - 1].level] <= ORDER[alerts[k].level], `${where}: alerts not sorted danger→warning→info→success`);
  for (const a of alerts) assert.ok(ruleIds.has(a.code), `${where}: ${a.code}`);
}
const hasDanger = (alerts) => alerts.some((a) => a.level === 'danger');

test('sortAlerts: stable, by severity', () => {
  const a = [{ level: 'info', code: 1 }, { level: 'danger', code: 2 }, { level: 'warning', code: 3 }, { level: 'danger', code: 4 }, { level: 'success', code: 5 }, { level: 'info', code: 6 }];
  assert.deepEqual(sortAlerts(a).map((x) => x.code), [2, 4, 3, 1, 6, 5]);
  assert.deepEqual(a.map((x) => x.code), [1, 2, 3, 4, 5, 6], 'input not mutated');
});

test('reviewer example: pathology with caseating granuloma is never classified 不像肺結核', () => {
  for (const extra of [{}, { clinicianHighSuspicion: true }]) {
    const r = assessTbDiagnosis({ ageYears: 70, symptoms: { coughWeeks: 3, fever: true }, cxr: 'low', naat: 'negative', antibioticTrial: 'not_improved', pathologyCaseatingGranuloma: true, ...extra });
    assert.equal(r.classification.code, 'reportable_suspect'); assert.equal(r.reassuring, false);
    assert.equal(r.reporting.required, true); assert.equal(r.alerts[0].code, 'RPT-REQUIRED');
    assert.equal(r.workupAssessment.code, 'unlikely', 'workup-based assessment kept separately');
    assert.ok(r.trace.some((t) => t.ruleId === 'DX-REPORTABLE-OVERRIDE'));
    assert.ok(!r.alerts.some((a) => a.title === '臨床診斷之結核個案'), 'no misleading 臨床診斷 info alert');
  }
  // 無通報條件時仍為 unlikely
  const calm = assessTbDiagnosis({ cxr: 'low', naat: 'negative' });
  assert.equal(calm.classification.code, 'unlikely'); assert.equal(calm.reassuring, true); assert.equal(calm.workupAssessment, null);
  // 資料不足但醫師高度懷疑且有症狀 → 應通報，不以「資料不足」作結，但仍提示先照胸部 X 光
  const ins = assessTbDiagnosis({ clinicianHighSuspicion: true, symptoms: { coughWeeks: 4 } });
  assert.equal(ins.classification.code, 'reportable_suspect'); assert.equal(ins.workupAssessment.code, 'insufficient');
  assert.ok(ins.nextSteps.some((s) => /胸部 X 光/.test(s.text)));
  assert.ok(TB_CLASSIFICATION.reportable_suspect.label);
});

test('property (200,000 random inputs): no reassuring TB classification with a danger alert or must-report status; alerts sorted', () => {
  const r = rng(20261201);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const bool = (p = 0.5) => r() < p;
  const sites = [null, null, null, ...Object.keys(EXTRAPULMONARY_SITES)];
  const risks = Object.keys(MOLECULAR_DST_INDICATION_LABELS);
  const seen = new Set(); let overridden = 0;
  for (let n = 0; n < 200000; n++) {
    const input = {
      ageYears: pick([null, 0.5, 3, 12, 17, 18, 40, 70, 90]), hiv: bool(0.2), pregnant: bool(0.1), screening: bool(0.2),
      symptoms: { coughWeeks: pick([undefined, 0, 1, 2, 3, 8]), hemoptysis: bool(0.1), fever: bool(0.3), weightLoss: bool(0.2), nightSweats: bool(0.1) },
      cxr: pick(['not_done', 'normal', 'high', 'intermediate', 'low']), smear: pick(['not_done', 'positive', 'negative']), naat: pick(['not_done', 'positive', 'negative']),
      naatInhibitorChecked: bool(), culture: pick(['not_done', 'pending', 'negative', 'mtbc', 'ntm']), antibioticTrial: pick(['not_done', 'improved', 'not_improved']),
      pathologyCaseatingGranuloma: bool(0.25), priorTbTreatment: bool(0.2), reopenedCase: bool(0.1), clinicianHighSuspicion: bool(0.3), clinicianDecidesFullCourse: bool(0.15),
      diedBeforeTreatment: bool(0.05), extrapulmonarySite: pick(sites), riskFactors: bool(0.3) ? [pick(risks)] : [],
    };
    const out = assessTbDiagnosis(input);
    const code = out.classification.code; seen.add(code);
    const ctx = () => JSON.stringify(input);
    assertSorted(out.alerts, 'assessTbDiagnosis');
    if (REASSURING_CLASSIFICATIONS.includes(code)) {
      assert.equal(out.reporting.required, false, `reassuring ${code} with must-report: ${ctx()}`);
      assert.ok(!hasDanger(out.alerts), `reassuring ${code} with danger alert: ${ctx()}`);
    }
    assert.equal(out.reassuring, ['unlikely', 'insufficient'].includes(code));
    // 個案定義一致性
    if (input.culture === 'mtbc') assert.equal(code, 'confirmed');
    if (code === 'confirmed' || code === 'clinical' || code === 'reportable_suspect') assert.equal(out.reporting.required, true, ctx());
    if (out.reporting.required) { assert.equal(out.alerts[0].code, 'RPT-REQUIRED'); assert.ok(!['unlikely', 'insufficient', 'ntm'].includes(code)); }
    if (code === 'reportable_suspect') { overridden++; assert.ok(out.workupAssessment && ['unlikely', 'insufficient'].includes(out.workupAssessment.code)); } else assert.equal(out.workupAssessment, null);
    if (input.pathologyCaseatingGranuloma) { assert.equal(out.reporting.required, true, ctx()); assert.notEqual(code, 'ntm'); }
    if (input.clinicianDecidesFullCourse) { assert.equal(out.reporting.required, true, ctx()); assert.ok(['confirmed', 'clinical', 'evaluate_tb'].includes(code), `${code}: ${ctx()}`); }
    if (code === 'ntm') assert.ok(input.culture === 'ntm' && input.naat !== 'positive' && !input.pathologyCaseatingGranuloma && !input.clinicianDecidesFullCourse);
    const ids = out.trace.map((t) => t.ruleId); assert.equal(new Set(ids).size, ids.length);
    // 3.3.5-3：輸入已確立所列族群時，分子抗藥性檢測不得為「未適用」
    const md = out.molecularDst;
    const established = input.priorTbTreatment || input.reopenedCase || input.riskFactors.length > 0;
    assert.equal(md.indicated, !!established, `molecularDst.indicated mismatch: ${ctx()}`);
    if (input.priorTbTreatment || input.reopenedCase) {
      const re = md.reasons.find((x) => x.key === 'retreatment');
      assert.ok(re && re.label, ctx()); assert.equal(md.derived, true);
      const fields = re.derivedFrom.map((d) => d.field);
      assert.equal(fields.includes('priorTbTreatment'), !!input.priorTbTreatment); assert.equal(fields.includes('reopenedCase'), !!input.reopenedCase);
    }
    for (const k of input.riskFactors) assert.ok(md.reasons.some((x) => x.key === k));
    assert.equal(new Set(md.reasons.map((x) => x.key)).size, md.reasons.length, 'no duplicate reasons');
    assert.equal(md.applicableNow, md.indicated && !['ntm', 'unlikely', 'insufficient'].includes(code));
    assert.equal(out.alerts.some((a) => a.code === 'DST-MOLECULAR-INDICATED'), md.applicableNow, ctx());
    if (md.indicated) assert.ok(out.trace.some((t) => t.ruleId === 'DST-MOLECULAR-INDICATED')); else assert.match(md.note, /riskFactors/);
  }
  for (const c of Object.keys(TB_CLASSIFICATION)) assert.ok(seen.has(c), `classification ${c} never produced`);
  assert.ok(overridden > 1000, `override exercised ${overridden} times`);
});

test('property: LTBI functions — no reassuring decision next to a danger alert; alerts sorted', () => {
  const r = rng(777);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const bool = (p = 0.5) => r() < p;
  const ages = [0.02, 0.5, 1.9, 2, 3, 4.99, 5, 12, 13, 34, 35, 64, 80];
  for (let n = 0; n < 60000; n++) {
    // assessLtbiPathway
    const pi = { ageYears: pick(ages), clinical: pick(['suspect_tb', 'cannot_exclude', 'normal']), cxrWithin1Month: bool(), testResult: pick(Object.keys(LTBI_TEST_RESULT_OPTIONS)),
      weeksSinceExposureEnded: pick([null, 0, 4, 7.9, 8, 20]), newbornExposure: bool(0.1), igraFeasible: bool(0.8), pregnant: bool(0.1), hiv: bool(0.1),
      indexUnclearOrFamilyHesitant: bool(0.2), priorRegimen: pick([null, null, null, ...Object.keys(PRIOR_REGIMEN_OPTIONS)]) };
    const p = assessLtbiPathway(pi);
    assertSorted(p.alerts, 'assessLtbiPathway');
    if (REASSURING_LTBI_DECISIONS.includes(p.decision.code)) assert.ok(!hasDanger(p.alerts), `pathway ${p.decision.code} with danger: ${JSON.stringify(pi)}`);
    if (pi.clinical === 'suspect_tb') assert.equal(p.decision.code, 'report_tb');
    if (pi.clinical === 'cannot_exclude') assert.equal(p.decision.code, 'exclude_tb_first');
    if (hasDanger(p.alerts)) assert.ok(['report_tb', 'cxr_required'].includes(p.decision.code), `${p.decision.code}: ${JSON.stringify(pi)}`);
    if (!pi.cxrWithin1Month) assert.ok(!['treat', 'treat_pending_igra', 'window_prophylaxis', 'test_and_prophylaxis', 'prophylaxis_complete'].includes(p.decision.code));

    // interpretIgra
    const gi = { result: pick(['positive', 'negative', 'indeterminate']), nil: pick([null, 0.1, 8, 8.1]), mitogenMinusNil: pick([null, 0.2, 0.5, 4]), hiv: bool(0.2), immunosuppressed: bool(0.2),
      cd4: pick([null, 50, 199, 200, 500]), isContact: pick([undefined, true, false]), ageYears: pick([undefined, ...ages]), weeksSinceExposureEnded: pick([undefined, 0, 7.9, 8, 30]) };
    const g = interpretIgra(gi);
    assertSorted(g.alerts, 'interpretIgra');
    if (REASSURING_IGRA_FOLLOW_UPS.includes(g.followUp)) { assert.ok(!hasDanger(g.alerts)); assert.equal(g.status, 'final'); assert.equal(g.treatAsPositive, false); assert.equal(g.result, 'negative'); }
    if (g.status === 'needs_input') assert.ok(g.missing.length > 0 && !REASSURING_IGRA_FOLLOW_UPS.includes(g.followUp));
    if (g.followUp === 'observe') assert.ok(gi.isContact === true && gi.ageYears >= 5 && gi.weeksSinceExposureEnded >= 8);
    if (g.followUp === 'stop_prophylaxis') assert.ok(gi.isContact === true && gi.ageYears < 5 && gi.weeksSinceExposureEnded >= 8);

    // interpretTst
    const ti = { indurationMm: pick([0, 3, 4.9, 5, 9, 10, 14, 15, 22]), bcgVaccinated: pick([true, false, 'unknown']), hiv: bool(0.2), immunosuppressed: bool(0.2), ageYears: pick([null, ...ages]), yearsSinceBcg: pick([null, 1, 6, 7, 30]), tbRiskFactors: bool(0.3) };
    const tt = interpretTst(ti);
    assertSorted(tt.alerts, 'interpretTst');
    assert.ok(!hasDanger(tt.alerts) || tt.positive !== false);
    if (tt.positive === false) { assert.ok(ti.indurationMm < 10); if (ti.bcgVaccinated === false || ti.hiv || ti.immunosuppressed) assert.ok(ti.indurationMm < 5); }
    if (ti.indurationMm >= 10) assert.equal(tt.positive, true);

    // infantContactPlan
    const ii = { exposureAge: pick(['newborn', 'infant']), bcgVaccinated: pick([true, false, 'unknown']), tst1Mm: pick([null, 0, 4, 5, 9, 10, 18]), tst2Mm: pick([null, 0, 4, 5, 9, 10, 18]), tst1AtOrAfter8WeeksFromExposureEnd: bool(0.3), immunocompromised: bool(0.2) };
    const ic = infantContactPlan(ii);
    assertSorted(ic.alerts, 'infantContactPlan');
    if (ic.ltbi.action === 'stop') {
      assert.ok(!hasDanger(ic.alerts));
      // 停止治療必須有一個「終止暴露滿 8 週」的陰性 TST（第 2 次，或第 1 次即滿 8 週）
      assert.ok(ii.exposureAge === 'infant' && (ii.tst2Mm != null || ii.tst1AtOrAfter8WeeksFromExposureEnd));
      const final = ii.tst2Mm != null && !(ii.tst1AtOrAfter8WeeksFromExposureEnd) ? ii.tst2Mm : (ii.tst1AtOrAfter8WeeksFromExposureEnd ? ii.tst1Mm : ii.tst2Mm);
      assert.ok(final < 10, JSON.stringify(ii));
    }
    if (ii.exposureAge === 'newborn') assert.equal(ic.ltbi.action, 'complete_prophylaxis');

    // ltbiLiverMonitoring
    const li = { ageYears: pick(ages), riskConditions: bool(0.3) ? [pick(['cirrhosis', 'chronic_hepatitis', 'alcoholism', 'ivdu', 'hiv', 'pregnant', 'postpartum_3m'])] : [], baselineAbnormalAny: pick([null, true, false]),
      baselineUlnMultiple: pick([null, 1, 2, 2.1, 4]), currentUlnMultiple: pick([null, 1, 3, 3.1, 5, 5.1, 12]), hepatitisSymptoms: bool(0.3), totalBilirubin: pick([null, 1, 3, 3.1]) };
    const lm = ltbiLiverMonitoring(li);
    if (lm.hepatitis && !(li.baselineUlnMultiple > 2)) {
      const must = (li.currentUlnMultiple > 5) || (li.hepatitisSymptoms && li.currentUlnMultiple > 3) || (li.totalBilirubin > 3);
      assert.equal(lm.hepatitis.meetsDefinition, !!must, JSON.stringify(li));
      if (must) assert.match(lm.hepatitis.action, /停藥/); else assert.doesNotMatch(lm.hepatitis.action, /^建議停藥/);
    }
  }
});

test('alerts sorted in the remaining diagnosis functions', () => {
  for (const site of [...Object.keys(EXTRAPULMONARY_SITES), 'skin']) for (const ageYears of [2, 40]) assertSorted(extrapulmonaryAdvice(site, { ageYears }).alerts, 'extrapulmonaryAdvice');
  for (const first of ['sensitive', 'resistant']) for (const highRisk of [true, false]) for (const second of ['not_done', 'sensitive', 'resistant']) for (const conventional of ['pending', 'sensitive', 'resistant']) for (const v of [true, false])
    assertSorted(interpretRifMolecular({ first, highRisk, second, conventional, veryLowBacterialLoad: v }).alerts, 'interpretRifMolecular');
  for (const g of [[], ...Object.keys(LTBI_RISK_GROUPS).map((k) => [k]), ['hiv', 'anti_tnf']]) assertSorted(riskGroupScreening(g).alerts, 'riskGroupScreening');
  for (const type of ['pulmonary_culture_mtbc', 'pulmonary_culture_negative', 'extrapulmonary_only', 'culture_pending']) for (const sp of [true, false]) for (const resistance of ['none', 'mdr_rr']) for (const age of [1, 30, 70]) for (const f of [true, false])
    assertSorted(contactInvestigationPlan({ index: { type, smearPositive: sp, naat: f ? 'negative' : 'not_done', resistance, chronicInfectious: f }, contact: { ageYears: age, pregnant: f, household: f } }).alerts, 'contactInvestigationPlan');
});

test('molecular DST indication is derived from inputs that already establish a listed group (3.3.5-3, 4.3-1)', () => {
  const base = { cxr: 'high', smear: 'positive', naat: 'positive' };
  const prior = assessTbDiagnosis({ ...base, priorTbTreatment: true });
  assert.equal(prior.molecularDst.indicated, true); assert.equal(prior.molecularDst.applicableNow, true);
  assert.deepEqual(prior.molecularDst.reasons.map((r) => r.key), ['retreatment']);
  assert.equal(prior.molecularDst.reasons[0].derivedFrom[0].field, 'priorTbTreatment');
  assert.ok(prior.alerts.some((a) => a.code === 'DST-MOLECULAR-INDICATED' && /儘早送驗/.test(a.detail)));
  assert.equal(assessTbDiagnosis({ ...base, reopenedCase: true }).molecularDst.indicated, true);
  // 明確勾選＋推得者不重複
  const both = assessTbDiagnosis({ ...base, priorTbTreatment: true, reopenedCase: true, riskFactors: ['retreatment', 'bovis_contact'] });
  assert.deepEqual(both.molecularDst.reasons.map((r) => r.key).sort(), ['bovis_contact', 'retreatment']);
  assert.equal(both.molecularDst.reasons.find((r) => r.key === 'retreatment').derivedFrom.length, 2);
  // 新病人、無任何族群
  const none = assessTbDiagnosis(base);
  assert.equal(none.molecularDst.indicated, false); assert.equal(none.molecularDst.derived, false); assert.match(none.molecularDst.note, /riskFactors/);
  // 尚未成為個案時：族群仍列為適用，但不發「現在送驗」警示
  const early = assessTbDiagnosis({ cxr: 'normal', priorTbTreatment: true });
  assert.equal(early.molecularDst.indicated, true); assert.equal(early.molecularDst.applicableNow, false);
  assert.ok(!early.alerts.some((a) => a.code === 'DST-MOLECULAR-INDICATED'));
  // 獨立函式：維持原簽章，第二參數為選用
  assert.equal(molecularDstIndication([]).indicated, false);
  assert.equal(molecularDstIndication([], { priorTbTreatment: true }).indicated, true);
  assert.equal(molecularDstIndication(['retreatment']).reasons[0].derivedFrom.length, 0);
  assert.deepEqual(Object.keys(MOLECULAR_DST_DERIVED_FROM_INPUT).sort(), ['priorTbTreatment', 'reopenedCase']);
  for (const m of Object.values(MOLECULAR_DST_DERIVED_FROM_INPUT)) assert.ok(m.key in MOLECULAR_DST_INDICATION_LABELS && m.label);
  assert.throws(() => molecularDstIndication('retreatment'));
});
