import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTbDiagnosis, interpretSmearNaat, interpretRifMolecular, molecularDstIndication, extrapulmonaryAdvice, EXTRAPULMONARY_SITES } from '../../js/diagnosis/tb.js';
import { DIAGNOSIS_RULES, getRule, findRules } from '../../js/diagnosis/rules.js';

const ids = new Set(DIAGNOSIS_RULES.map((r) => r.id));
const checkTrace = (r) => {
  assert.ok(Array.isArray(r.trace) && r.trace.length > 0, 'trace must be non-empty');
  for (const t of r.trace) {
    assert.ok(ids.has(t.ruleId), `trace rule ${t.ruleId} not in catalogue`);
    assert.ok(t.title && t.when && t.outcome && t.cite?.chapter && t.cite?.ref && t.source);
  }
  for (const a of r.alerts || []) {
    assert.ok(['danger', 'warning', 'info', 'success'].includes(a.level));
    assert.ok(a.code && a.title && a.detail && a.cite?.chapter && a.source);
  }
};
const dx = (i) => { const r = assessTbDiagnosis(i); checkTrace(r); return r; };
const fired = (r, id) => r.trace.some((t) => t.ruleId === id);

test('rule catalogue: unique ids, complete fields', () => {
  assert.equal(ids.size, DIAGNOSIS_RULES.length);
  for (const r of DIAGNOSIS_RULES) {
    for (const k of ['id', 'title', 'domain', 'condition', 'action', 'source']) assert.ok(r[k], `${r.id}.${k}`);
    assert.ok(r.cite.chapter && r.cite.ref, `${r.id}.cite`);
  }
  assert.throws(() => getRule('NOPE'));
  assert.ok(findRules({ domain: 'tb-reporting' }).length >= 5);
  assert.ok(findRules({ text: 'NAAT' }).length > 3);
});

// 圖 3-1 決策表
const table = [
  [{ cxr: 'not_done' }, 'insufficient'],
  [{ cxr: 'normal' }, 'unlikely'],
  [{ cxr: 'high' }, 'presumptive'],
  [{ cxr: 'intermediate' }, 'presumptive'],
  [{ cxr: 'low' }, 'unlikely'],
  [{ cxr: 'high', smear: 'positive', naat: 'positive' }, 'confirmed'],
  [{ cxr: 'high', smear: 'positive', naat: 'negative' }, 'evaluate_ntm'],
  [{ cxr: 'high', smear: 'negative', naat: 'positive' }, 'highly_suspected'],
  [{ cxr: 'high', smear: 'negative', naat: 'negative' }, 'presumptive'],
  [{ cxr: 'high', smear: 'negative', naat: 'negative', antibioticTrial: 'improved' }, 'unlikely'],
  [{ cxr: 'high', smear: 'negative', naat: 'negative', antibioticTrial: 'not_improved' }, 'evaluate_tb'],
  [{ cxr: 'intermediate', smear: 'positive', naat: 'positive' }, 'confirmed'],
  [{ cxr: 'intermediate', smear: 'negative', naat: 'negative' }, 'unlikely'],
  // 圖 3-1「可能性不高」分支：兩種不一致組合之終點皆為「審慎評估是否為肺結核」
  [{ cxr: 'intermediate', smear: 'positive', naat: 'negative' }, 'evaluate_tb'],
  [{ cxr: 'intermediate', smear: 'negative', naat: 'positive' }, 'evaluate_tb'],
  [{ cxr: 'low', smear: 'positive', naat: 'negative' }, 'evaluate_tb'],
  [{ cxr: 'low', smear: 'negative', naat: 'positive' }, 'evaluate_tb'],
  [{ cxr: 'normal', smear: 'positive', naat: 'negative' }, 'evaluate_tb'],
  [{ cxr: 'normal', smear: 'negative', naat: 'positive' }, 'evaluate_tb'],
  [{ cxr: 'low', smear: 'positive', naat: 'positive' }, 'confirmed'],
  [{ cxr: 'intermediate', smear: 'positive', naat: 'negative', culture: 'ntm' }, 'ntm'],
  [{ cxr: 'intermediate', smear: 'negative', naat: 'positive', culture: 'mtbc' }, 'confirmed'],
  [{ cxr: 'not_done', smear: 'negative', naat: 'positive' }, 'highly_suspected'],
  [{ cxr: 'high', smear: 'positive' }, 'presumptive_smear_positive'],
  [{ cxr: 'normal', smear: 'negative', naat: 'negative', culture: 'mtbc' }, 'confirmed'],
  [{ cxr: 'high', smear: 'positive', naat: 'negative', culture: 'ntm' }, 'ntm'],
  [{ cxr: 'high', smear: 'positive', naat: 'positive', culture: 'ntm' }, 'evaluate_tb'],
  [{ cxr: 'high', smear: 'negative', naat: 'negative', culture: 'negative', clinicianDecidesFullCourse: true }, 'clinical'],
  [{ cxr: 'high', smear: 'negative', naat: 'positive', culture: 'negative', reopenedCase: true }, 'evaluate_tb'],
  [{ cxr: 'high', naat: 'positive' }, 'highly_suspected'],
];
for (const [input, expected] of table) {
  test(`assessTbDiagnosis ${JSON.stringify(input)} → ${expected}`, () => {
    assert.equal(dx(input).classification.code, expected);
  });
}

test('culture MTBC overrides negative smear/NAAT and requires DST + reporting', () => {
  const r = dx({ cxr: 'low', smear: 'negative', naat: 'negative', culture: 'mtbc' });
  assert.equal(r.classification.code, 'confirmed');
  assert.ok(fired(r, 'DX-CULTURE-MTBC') && fired(r, 'DST-FIRST-ISOLATE'));
  assert.equal(r.reporting.required, true);
});

test('reporting rules 2.5', () => {
  assert.equal(dx({ cxr: 'high', smear: 'negative', naat: 'positive' }).reporting.required, true); // 3-1
  assert.equal(dx({ cxr: 'high', smear: 'negative', naat: 'positive', culture: 'pending' }).reporting.basis[0].ruleId, 'RPT-SMEARNEG-NAATPOS');
  assert.equal(dx({ cxr: 'high' }).reporting.required, false);
  assert.equal(dx({ cxr: 'high', clinicianHighSuspicion: true }).reporting.required, true); // 3-2
  assert.equal(dx({ cxr: 'high', smear: 'positive', clinicianHighSuspicion: true }).reporting.basis.some((b) => b.ruleId === 'RPT-SMEARPOS-NO-NAAT'), true); // 3-3
  assert.equal(dx({ cxr: 'intermediate', pathologyCaseatingGranuloma: true }).reporting.required, true); // 3-4
  const ntm = dx({ cxr: 'high', smear: 'positive', naat: 'negative', culture: 'ntm' });
  assert.equal(ntm.reporting.required, false);
  assert.ok(fired(ntm, 'RPT-NTM-NO'));
  assert.equal(dx({ cxr: 'normal', clinicianHighSuspicion: true }).reporting.required, false, 'no symptoms/CXR lesion → 2.5-3-2 not met');
  assert.equal(dx({ cxr: 'normal', clinicianHighSuspicion: true, symptoms: { coughWeeks: 3 } }).reporting.required, true);
});

test('antibiotic trial excludes FQ and aminoglycosides', () => {
  const r = dx({ cxr: 'high', smear: 'negative', naat: 'negative' });
  assert.ok(r.nextSteps.some((s) => /fluoroquinolones/.test(s.text) && /aminoglycoside/.test(s.text)));
  assert.ok(r.alerts.some((a) => a.level === 'danger' && a.code === 'DX-SMEARNEG-NAATNEG-HIGH'));
});

test('modifiers: prior treatment, HIV, children, pregnancy, cough threshold', () => {
  const prior = dx({ cxr: 'high', smear: 'negative', naat: 'positive', priorTbTreatment: true });
  assert.ok(prior.alerts.some((a) => a.code === 'DX-NAAT-PRIOR-TREATMENT'));
  const hiv = dx({ cxr: 'normal', hiv: true });
  assert.ok(fired(hiv, 'DX-HIV-WORKUP') && fired(hiv, 'DX-HIV-ATYPICAL'));
  const child = dx({ cxr: 'high', ageYears: 3 });
  assert.ok(fired(child, 'DX-PEDS-CONTACT') && fired(child, 'DX-PEDS-TST-NEG'));
  const preg = dx({ pregnant: true });
  assert.ok(preg.alerts.some((a) => a.code === 'DX-PREGNANT-CXR'));
  assert.equal(dx({ symptoms: { coughWeeks: 1 } }).symptomatic, false);
  assert.equal(dx({ symptoms: { coughWeeks: 2 } }).symptomatic, true);
  assert.ok(fired(dx({ symptoms: { coughWeeks: 3 } }), 'DX-SYM-COUGH'));
  assert.ok(dx({}).alerts.some((a) => a.code === 'DX-TST-IGRA-NOT-DIAGNOSTIC'));
});

test('low-probability CXR: NAAT not recommended', () => {
  const r = dx({ cxr: 'low' });
  assert.ok(fired(r, 'DX-NAAT-NOT-INDICATED'));
});

test('invalid enum input throws', () => {
  assert.throws(() => assessTbDiagnosis({ cxr: 'abnormal' }));
  assert.throws(() => assessTbDiagnosis({ smear: 'pos' }));
  assert.throws(() => assessTbDiagnosis({ riskFactors: ['nope'] }));
});

test('table 3-1 quadrants', () => {
  assert.match(interpretSmearNaat('positive', 'positive').interpretation, /^結核分枝桿菌/);
  assert.match(interpretSmearNaat('positive', 'negative').interpretation, /非結核分枝桿菌/);
  assert.match(interpretSmearNaat('negative', 'positive').interpretation, /高度懷疑/);
  assert.match(interpretSmearNaat('negative', 'negative').interpretation, /無結核分枝桿菌/);
  assert.throws(() => interpretSmearNaat('x', 'positive'));
});

test('molecular DST indications', () => {
  assert.equal(molecularDstIndication([]).indicated, false);
  const r = molecularDstIndication(['retreatment', 'culture_positive_month2']);
  assert.equal(r.indicated, true); assert.equal(r.reasons.length, 2);
  const d = dx({ cxr: 'high', smear: 'positive', naat: 'positive', riskFactors: ['ltbi_treated'] });
  assert.ok(d.alerts.some((a) => a.code === 'DST-MOLECULAR-INDICATED'));
});

test('rifampin molecular interpretation 3.3.5-4', () => {
  const t = (i) => { const r = interpretRifMolecular(i); checkTrace(r); return r.status; };
  assert.equal(t({ first: 'sensitive' }), 'presumed_sensitive');
  assert.equal(t({ first: 'sensitive', conventional: 'resistant' }), 'resistant');
  assert.equal(t({ first: 'resistant', highRisk: true }), 'resistant');
  assert.equal(t({ first: 'resistant', highRisk: false }), 'needs_confirmation');
  assert.equal(t({ first: 'resistant', highRisk: false, second: 'resistant' }), 'resistant');
  assert.equal(t({ first: 'resistant', highRisk: false, second: 'sensitive' }), 'presumed_sensitive');
  assert.equal(t({ first: 'resistant', highRisk: true, conventional: 'sensitive' }), 'discordant');
  const low = interpretRifMolecular({ first: 'resistant', highRisk: false, veryLowBacterialLoad: true });
  assert.ok(low.alerts.some((a) => a.code === 'DST-XPERT-VERY-LOW'));
  assert.throws(() => interpretRifMolecular({ first: 'x' }));
});

test('extrapulmonary advice', () => {
  for (const site of Object.keys(EXTRAPULMONARY_SITES)) {
    const r = extrapulmonaryAdvice(site); checkTrace(r);
    assert.ok(r.known && r.specimens.length > 0 && r.cite.chapter === '第七章');
    assert.ok(r.alerts.some((a) => a.code === 'DX-EP-CXR'));
  }
  assert.ok(extrapulmonaryAdvice('miliary').alerts.some((a) => a.code === 'DX-MILIARY-LP'));
  assert.ok(extrapulmonaryAdvice('pleural').alerts.some((a) => a.code === 'DX-EP-NAAT-NEG'));
  assert.ok(extrapulmonaryAdvice('lymph', { ageYears: 2 }).alerts.some((a) => a.code === 'DX-EP-UNDER5-BCG'));
  assert.equal(extrapulmonaryAdvice('skin').known, false);
  const d = dx({ cxr: 'normal', extrapulmonarySite: 'cns' });
  assert.equal(d.extrapulmonary.site, 'cns');
});

test('exhaustive enum sweep never throws and always classifies', () => {
  const E = { cxr: ['not_done', 'normal', 'high', 'intermediate', 'low'], smear: ['not_done', 'positive', 'negative'], naat: ['not_done', 'positive', 'negative'], culture: ['not_done', 'pending', 'negative', 'mtbc', 'ntm'], antibioticTrial: ['not_done', 'improved', 'not_improved'] };
  let count = 0;
  for (const cxr of E.cxr) for (const smear of E.smear) for (const naat of E.naat) for (const culture of E.culture) for (const antibioticTrial of E.antibioticTrial) for (const full of [false, true]) {
    const r = dx({ cxr, smear, naat, culture, antibioticTrial, clinicianDecidesFullCourse: full });
    assert.ok(r.classification?.code, JSON.stringify({ cxr, smear, naat, culture }));
    if (culture === 'mtbc') assert.equal(r.classification.code, 'confirmed');
    if (culture === 'mtbc' || (smear === 'positive' && naat === 'positive' && culture !== 'ntm')) assert.equal(r.reporting.required, true);
    if (r.classification.code === 'ntm') assert.equal(r.reporting.required, false);
    if (r.classification.code === 'confirmed') assert.ok(culture === 'mtbc' || (smear === 'positive' && naat === 'positive'), 'confirmed needs bacteriology');
    count++;
  }
  assert.equal(count, 5 * 3 * 3 * 5 * 3 * 2);
});

test('fig 3-1 non-high branch: figure endpoint as classification, text advice kept as alert/next step, reporting per 2.5', () => {
  for (const cxr of ['intermediate', 'low', 'normal']) {
    const pn = dx({ cxr, smear: 'positive', naat: 'negative' });
    assert.equal(pn.classification.label, '審慎評估是否為肺結核');
    assert.ok(fired(pn, 'DX-FIG31-NONHIGH-DISCORDANT') && fired(pn, 'DX-SMEARPOS-NAATNEG'));
    const al = pn.alerts.find((a) => a.code === 'DX-FIG31-NONHIGH-DISCORDANT');
    assert.match(al.detail, /圖 3-1/); assert.match(al.detail, /非結核分枝桿菌/); assert.match(al.detail, /3\.4\.2-2-2/);
    assert.ok(pn.alerts.some((a) => a.code === 'DX-SMEARPOS-NAATNEG'), 'NTM differential still alerted');
    assert.ok(pn.nextSteps.some((s) => /抑制物/.test(s.text)) && pn.nextSteps.some((s) => /菌種鑑定/.test(s.text)));
    assert.match(pn.discrepancy.figure, /審慎評估是否為肺結核/); assert.match(pn.discrepancy.text, /非結核分枝桿菌/);
    assert.equal(pn.reporting.required, false, 'smear+/NAAT− without clinician high suspicion: no 2.5 basis');
    assert.equal(dx({ cxr, smear: 'positive', naat: 'negative', clinicianDecidesFullCourse: true }).reporting.required, true);

    const np = dx({ cxr, smear: 'negative', naat: 'positive' });
    assert.equal(np.classification.code, 'evaluate_tb');
    assert.match(np.discrepancy.text, /高度懷疑為肺結核/); assert.match(np.discrepancy.text, /第二次 NAAT/);
    assert.ok(np.nextSteps.some((s) => /第二次 NAAT/.test(s.text)));
    assert.equal(np.reporting.required, true, '2.5-3-1: smear−/NAAT+ with culture not yet available must be notified');
    assert.ok(np.reporting.basis.some((b) => b.ruleId === 'RPT-SMEARNEG-NAATPOS'));
    assert.equal(dx({ cxr, smear: 'negative', naat: 'positive', culture: 'pending' }).reporting.required, true);
    assert.equal(dx({ cxr, smear: 'negative', naat: 'positive', culture: 'negative' }).reporting.required, false);
  }
  // 高度懷疑分支維持圖 3-1 原終點，且無差異提示
  const hi1 = dx({ cxr: 'high', smear: 'positive', naat: 'negative' });
  assert.equal(hi1.classification.code, 'evaluate_ntm'); assert.equal(hi1.discrepancy, null);
  const hi2 = dx({ cxr: 'high', smear: 'negative', naat: 'positive' });
  assert.equal(hi2.classification.code, 'highly_suspected'); assert.equal(hi2.discrepancy, null);
  assert.equal(dx({ cxr: 'intermediate', smear: 'positive', naat: 'positive' }).discrepancy, null);
});
