// 第八輪審查：M1–M5、m1–m11 與 LTBI 中斷後重新評估之排程閘門（跨路徑共用判定＋fuzz）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { mulberry32 } from './helpers.mjs';

const A = { ageYears: 40, weightKg: 60 };
const rec = (p, d) => E.recommendTbRegimen(p, d);
const aud = (p, d, rx) => E.auditTbPrescription(p, d, rx);
const codes = (a) => a.findings.map((f) => f.code);
const dangers = (a) => a.findings.filter((f) => f.level === 'danger').map((f) => f.code);
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const rnd = mulberry32(8080);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (x) => rnd() < x;
const S = (code, p, extra = {}) => ({ code, doseMg: E.calcDose(code, p).doseMg, ...extra });
function rp() {
  const kid = chance(0.35), age = kid ? Math.floor(rnd() * 18) : pick([18, 30, 45, 60, 75]);
  const w = kid ? Math.max(3, Math.round(3 + age * 3 + rnd() * 6)) : pick([32, 45, 50, 60, 72, 90]);
  const sex = pick(['M', 'F']);
  const cond = {}; for (const k of ['anticoagulant', 'transplant', 'epilepsy', 'methadone', 'myastheniaGravis', 'diabetes']) if (chance(0.12)) cond[k] = true;
  return { ageYears: age, weightKg: w, weightConfirmed: true, sex, pregnant: sex === 'F' && age >= 15 && age <= 45 && chance(0.25), renal: pick(['normal', 'normal', 'ccr_lt30', 'hemodialysis', 'unknown']), hiv: chance(0.2) ? { positive: true, art: pick(E.ART_VALUES) } : undefined, conditions: cond };
}
function rd() {
  const R = () => pick(['U', 'S', 'S', 'R']);
  const d = { site: pick(['pulmonary', 'pulmonary', 'cns', 'miliary', 'genitourinary', 'bone_joint', 'pleural']), history: pick(['new', 'new', 'relapse']), dst: chance(0.3) ? {} : { inh: pick(['U', 'S', 'R', 'R']), rmp: pick(['U', 'U', 'S']), emb: R(), pza: R() }, rmpMolecular: pick(['not_done', 'not_done', 'sensitive']), rmpMolecularRecent: pick(['not_done', 'not_done', 'sensitive']), intolerant: chance(0.75) ? [] : [pick(['E', 'Z', 'R', 'H'])], hrIdentifiedAfterStart: chance(0.3), hrHighRisk: chance(0.3), cavitaryOrExtensive: chance(0.2), severe: chance(0.2) };
  if (!(d.dst && d.dst.inh === 'R')) d.hrIdentifiedAfterStart = false;
  return d;
}

test('M1 前提未滿足之藥物於充足性判定視為不存在：不足者不輸出可排程之處方；審核以同一門檻', () => {
  const cases = [[{ ageYears: 50, weightKg: 65 }, { dst: { inh: 'R', rmp: 'S', emb: 'R' }, hrIdentifiedAfterStart: true }, '9RZQ'], [{ ageYears: 50, weightKg: 65 }, { dst: { inh: 'R' }, intolerant: ['E'] }, null], [{ ageYears: 8, weightKg: 26 }, { dst: { inh: 'R', rmp: 'S', pza: 'R' } }, null]];
  for (const [p, d, ref] of cases) {
    const r = rec(p, d), tag = JSON.stringify(d);
    assert.equal(r.referral, true, tag); assert.equal(r.phases.length, 0); assert.equal(r.scheduling.schedulable, false);
    assert.ok(r.pendingPrecondition && typeof r.pendingPrecondition.neededTest === 'string' && r.pendingPrecondition.neededTest.includes('分子'), tag);
    if (ref) assert.equal(r.referenceCode, ref);
    assert.ok(r.referencePhases.length && r.referencePhases.every((ph) => ph.drugs.every((x) => x.doseMg === undefined)) && r.referencePhases.some((ph) => ph.drugs.some((x) => x.pendingPrecondition && x.drug === 'LFX')));
    const al = r.alerts.find((a) => a.code === 'REGIMEN_PENDING_PRECONDITION'); assert.equal(al.level, 'danger'); assert.equal(al.ruleId, 'TB-PENDING-PRECONDITION');
    assert.ok(/照會結核病專家/.test(r.summary) && /維持四種有效用藥/.test(r.summary) && r.summary.includes(r.pendingPrecondition.neededTest), tag);
    assert.ok(r.trace.some((t) => t.ruleId === 'TB-PENDING-PRECONDITION'));
    for (const sel of [undefined, { confirmedByExpert: true }, { confirmedByExpert: true, acknowledgedAlerts: r.alerts.map((a) => a.code), optional: ['LFX'] }]) { const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: sel }); assert.equal(s.ok, false, tag); assert.equal(E.phasesFromRegimen(r, 'min', sel).errors[0].code, 'REGIMEN_NOT_SCHEDULABLE'); }
    // 審核：僅兩種藥 → 不符合（INSUFFICIENT_REGIMEN），不論缺的是「受限」或「漏開」
    const two = r.referencePhases[0].drugs.filter((x) => x.role === 'core' && !x.pendingPrecondition).slice(0, 2).map((x) => S(x.drug, p));
    const a = aud(p, d, { phaseId: r.referencePhases[0].id, items: two });
    assert.equal(a.verdict, 'fail', tag); assert.ok(dangers(a).includes('INSUFFICIENT_REGIMEN'), tag + codes(a));
    const withFq = aud(p, d, { phaseId: r.referencePhases[0].id, items: [...two, S('LFX', p)] }); assert.ok(dangers(withFq).includes('FQ_BEFORE_RR_EXCLUDED') && dangers(withFq).includes('INSUFFICIENT_REGIMEN'), tag);
  }
  // 同一處方（RMP+PZA）：RMP 已知敏感時為缺藥不符合；未確認時為有效藥物不足不符合——嚴重度相同
  const p = { ageYears: 50, weightKg: 65 }, rz = [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }];
  assert.equal(aud(p, { dst: { inh: 'R', rmp: 'S', emb: 'R' } }, { items: rz }).verdict, 'fail'); assert.equal(aud(p, { dst: { inh: 'R', rmp: 'S', emb: 'R' }, hrIdentifiedAfterStart: true }, { items: rz }).verdict, 'fail');
  // 滿足前提後恢復為表列處方
  const ok = rec(p, { dst: { inh: 'R', rmp: 'S', emb: 'R' }, hrIdentifiedAfterStart: true, rmpMolecularRecent: 'sensitive' }); assert.equal(ok.referral, false); assert.equal(ok.regimenCode, '9RZQ'); assert.equal(ok.pendingPrecondition, undefined);
  // 扣除後仍足夠者（高風險之 R、E、Z）維持可部分排程
  const hi = rec(A, { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true, hrHighRisk: true }); assert.equal(hi.referral, false); assert.equal(E.prescribableCoreCount(hi.phases[0]), 3);
  assert.equal(E.minCoreDrugs(0), 3); assert.equal(E.minCoreDrugs(1), 2); assert.equal(E.prescribableCoreCount(null), 0);
});

test('M1 fuzz：凡可排程者，每一選擇、每一階段之可開立必要藥物皆不低於最低藥物數；藥物不足之處方審核必為不符合', () => {
  let sched = 0, pend = 0;
  for (let i = 0; i < 3000; i++) {
    const p = rp(), d = rd(), r = rec(p, d), tag = JSON.stringify({ p, d });
    if (!r.ok) continue;
    if (r.pendingPrecondition && r.pendingPrecondition.kind === 'art_agent_specified') { assert.equal(r.phases.length, 0, tag); continue; }
    if (r.pendingPrecondition) {
      pend++; assert.equal(r.phases.length, 0, tag); assert.equal(r.fqPrecondition.satisfied, false, tag);
      const core = r.referencePhases[0].drugs.filter((x) => x.role === 'core' && !x.pendingPrecondition && E.calcDose(x.drug, p).doseMg != null).map((x) => S(x.drug, p));
      if (core.length >= 2 && core.length < 3) assert.equal(aud(p, d, { phaseId: 'intensive', items: core }).verdict, 'fail', tag);
      continue;
    }
    if (r.referral) continue;
    for (const ph of r.phases) for (const x of [...ph.drugs, ...ph.choices.flatMap((c) => c.options)]) if (['LFX', 'MFX'].includes(x.drug) && x.role !== 'omitted' && !x.contraindicated) assert.equal(x.gateKind === 'precondition', r.fqPrecondition.required && !r.fqPrecondition.satisfied, tag);
    const choiceSets = [{}]; for (const ph of r.phases) for (const c of ph.choices) { const opts = c.options.filter((o) => !o.contraindicated && o.doseMg != null && o.gateKind !== 'precondition').map((o) => o.drug); if (opts.length) choiceSets.push({ [c.id]: pick(opts) }); }
    for (const choices of choiceSets) for (const optional of [[], r.scheduling.optionalDrugs.map((x) => x.drug)]) {
      const sel = { confirmedByExpert: true, choices, optional };
      const phs = E.phasesFromRegimen(r, 'min', sel);
      if (!phs.ok) continue;
      sched++;
      for (const sp of phs) {
        const k = r.phases.findIndex((x) => x.id === sp.id), src = r.phases[k];
        const n = sp.drugs.filter((x) => x.role === 'core' && !['LFX', 'MFX'].includes(x.drug) || (x.role === 'core' && r.fqPrecondition.satisfied) || (x.role === 'core' && !r.fqPrecondition.required)).length;
        // 僅含 FQ 閘門之情境需保證：前提未滿足時，扣除 FQ 後仍不低於門檻
        if (r.fqPrecondition.required && !r.fqPrecondition.satisfied) { assert.ok(!sp.drugs.some((x) => ['LFX', 'MFX'].includes(x.drug)), 'FQ 被排入: ' + tag); if (src.drugs.some((x) => x.role === 'core' && x.gateKind === 'precondition')) assert.ok(n >= E.minCoreDrugs(k), `階段 ${sp.id} 僅 ${n} 種: ${tag}`); }
      }
    }
  }
  assert.ok(sched > 1500 && pend > 10, `${sched}/${pend}`);
});

test('M4 RMP 敏感性是否確立：單一判定 rmpStatus()／fqPrecondition()', () => {
  const D = (o) => E.normalizeDisease(o).disease;
  assert.equal(E.rmpStatus(D({})), 'unconfirmed'); assert.equal(E.rmpStatus(D({ dst: { rmp: 'S' } })), 'susceptible_confirmed'); assert.equal(E.rmpStatus(D({ rmpMolecularRecent: 'sensitive' })), 'susceptible_confirmed');
  assert.equal(E.rmpStatus(D({ rmpMolecular: 'resistant' })), 'resistant'); assert.equal(E.rmpStatus(D({ dst: { rmp: 'S' }, rmpMolecular: 'resistant' })), 'discordant'); assert.equal(E.rmpResistant(D({ dst: { rmp: 'S' }, rmpMolecularRecent: 'resistant' })), true); assert.equal(E.rmpStatus(null), 'unconfirmed');
  const base = rec(A, { dst: { inh: 'R', rmp: 'S' } });
  for (const d of [{ dst: { inh: 'R' }, rmpMolecularRecent: 'sensitive' }, { dst: { inh: 'R' }, rmpMolecular: 'sensitive' }]) {
    const r = rec(A, d), tag = JSON.stringify(d);
    assert.equal(r.fqPrecondition.satisfied, true); assert.ok(!r.alerts.some((a) => a.code === 'HR_RMP_UNKNOWN'), tag); assert.equal(r.regimenCode, base.regimenCode, tag);
    assert.equal(r.phases[0].drugs.find((x) => x.drug === 'LFX').role, 'core', tag); assert.equal(r.title, base.title);
    const rez = aud(A, d, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }] });
    assert.equal(rez.verdict, 'fail', tag); assert.ok(dangers(rez).includes('MISSING_DRUG'));
  }
  const un = rec(A, { dst: { inh: 'R' } }); assert.ok(un.alerts.some((a) => a.code === 'HR_RMP_UNKNOWN' && a.level === 'danger')); assert.equal(un.phases[0].drugs.find((x) => x.drug === 'LFX').role, 'optional');
  // fuzz：HR_RMP_UNKNOWN／HR_RECENT_MOLECULAR 之危險警示僅於前提未滿足時出現
  for (let i = 0; i < 2000; i++) { const p = rp(), d = rd(), r = rec(p, d); if (!r.ok) continue; if (r.fqPrecondition.satisfied) assert.ok(!r.alerts.some((a) => ['HR_RMP_UNKNOWN', 'HR_RECENT_MOLECULAR'].includes(a.code) && a.level === 'danger'), JSON.stringify({ p, d })); }
});

test('M2／I5 ltbiResume：處方已不適用 → 轉換處方；帶危險警示之結果不得有令人安心之行動、標示或成功訊息（所有匯出函式）', () => {
  const base = { startDate: '2026-01-05', dosesTaken: 4, lastDoseDate: '2026-01-26', resumeDate: '2026-02-02' };
  for (const [regimenId, patient, ctx] of [['3HP', { ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, C], ['4R', { ageYears: 28, weightKg: 55, hiv: { positive: true, art: 'rpv' } }, C], ['9H', { ageYears: 28, weightKg: 55 }, { ...C, indexDst: 'inh_r' }]]) {
    const r = E.ltbiResume({ ...base, regimenId, patient, ctx });
    assert.equal(r.action, 'switch_regimen', regimenId); assert.equal(r.useFunction, 'ltbiSwitch'); assert.deepEqual(r.switchTo, r.regimenCheck.eligibleAlternatives); assert.ok(r.switchTo.length > 0);
    assert.ok(!r.alerts.some((a) => a.level === 'success')); assert.ok(r.actionLabel.includes('轉換處方') && !/^可於/.test(r.actionLabel)); assert.equal(r.schedulable, false);
    assert.equal(r.alerts[0].code, ctx.indexDst === 'inh_r' ? 'LTBI_RETREAT_INDEX_RESISTANT' : 'LTBI_REGIMEN_INELIGIBLE'); assert.ok(r.trace.some((t) => t.ruleId === 'LTBI-RESUME-SWITCH')); // 第十輪 m2：指標抗藥 → 完整療程
    for (const to of r.switchTo) assert.equal(E.ltbiSwitch({ fromId: regimenId, toId: to, dosesTaken: 4, patient, ctx }).ok, true, to);
  }
  const cls = E.ltbiResume({ ...base, regimenId: '4R', patient: { ageYears: 28, weightKg: 55, hiv: { positive: true, art: 'nnrti' } }, ctx: C });
  assert.equal(cls.action, 'specify_art_first'); assert.equal(cls.schedulable, false); assert.equal(cls.alerts[0].code, 'LTBI_ART_UNSPECIFIED'); assert.ok(!cls.alerts.some((a) => a.level === 'success'));
  const late = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 12, lastDoseDate: '2026-09-01', resumeDate: '2026-09-02' }); assert.equal(late.completedLate, true); assert.ok(late.actionLabel.includes('不可逕視為完治'));
  const REASSURE_ACTION = /^(continue|may_stop|restart)$/, REASSURE_LABEL = /^可於完治期限內完成|^已服滿療程劑次$|不必停藥|可繼續原處方/;
  const check = (r, where) => {
    if (!r || !r.ok || !Array.isArray(r.alerts) || !r.alerts.some((a) => a.level === 'danger')) return;
    assert.ok(!r.alerts.some((a) => a.level === 'success'), `${where}: 危險警示與成功訊息並存 ${r.alerts.map((a) => a.level + ':' + a.code)}`);
    if (typeof r.action === 'string') assert.ok(!REASSURE_ACTION.test(r.action) || r.action === 'restart' && false, `${where}: action=${r.action}`);
    if (typeof r.actionLabel === 'string') assert.ok(!REASSURE_LABEL.test(r.actionLabel), `${where}: ${r.actionLabel}`);
  };
  const pats = [undefined, { ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, { ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'rpv' } }, { ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'insti' } }, { ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'drv_cobi' } }, { ageYears: 8, weightKg: 25, renal: 'hemodialysis' }, { ageYears: 40, weightKg: 60, conditions: { anticoagulant: true } }];
  for (const id of Object.keys(E.LTBI_REGIMENS)) for (const patient of pats) for (const idx of ['susceptible', 'inh_r', 'rmp_r', 'mdr']) for (const [dt, ld, rs] of [[4, '2026-01-26', '2026-02-02'], [4, '2026-01-26', '2026-04-02'], [4, undefined, '2026-02-02'], [E.LTBI_REGIMENS[id].doses, '2027-06-01', '2027-06-02'], [1, '2026-01-05', '2026-12-01']]) for (const re of [{}, { reevaluatedAfterGap: true, reevaluationCxrDate: rs }]) {
    const ctx = { ...C, indexDst: idx };
    check(E.ltbiResume({ regimenId: id, startDate: '2026-01-05', dosesTaken: dt, lastDoseDate: ld, resumeDate: rs, patient, ctx, ...re }), `resume ${id}/${idx}/${JSON.stringify(patient)}`);
    for (const to of Object.keys(E.LTBI_REGIMENS)) check(E.ltbiSwitch({ fromId: id, toId: to, dosesTaken: 1, patient, ctx }), `switch ${id}→${to}`);
  }
  for (const m of [0, 1, 2, 3, 6]) for (const c of ['RZ', 'HR']) check(E.tbTreatmentEquivalent({ combination: c, months: m }), 'equiv');
  for (const a of [0, 20, 100, 700]) for (const b of [true, false]) for (const t1 of [undefined, 2, 12]) for (const t2 of [undefined, 2, 12]) check(E.infantContactPlan({ ageDaysAtExposure: a, bcgVaccinated: b, tst1Mm: t1, tst2Mm: t2 }), 'infant');
  for (let i = 0; i < 600; i++) { const p = rp(); check(E.rechallengeSchedule({ type: pick(['hepatitis', 'rash']), patient: p, startDate: '2026-05-05' }), 'rech'); check(E.assessAdr({ type: pick(['uric_acid', 'renal', 'vision', 'rash', 'gi', 'cytopenia', 'neuropathy', 'flu_like', 'hearing']), severity: pick(['mild', 'moderate', 'severe']), uricAcid: pick([8, 14]), aki: chance(0.3) }), 'adr'); check(E.assessHepatitis({ context: pick(['tb', 'ltbi']), altXuln: rnd() * 10, symptomatic: chance(0.5), totalBilirubin: rnd() * 5 }), 'hep'); check(E.assessInterruption({ phase: pick(['intensive', 'continuation']), consecutiveDays: pick([3, 20, 70]), dosesTakenInPhase: 20, dosesPlannedInPhase: 60, rpoB: pick(['sensitive', 'resistant', 'not_done']) }), 'int'); }
});

test('中斷後重新評估：ltbiResume 與 LTBI 排程守門共用 ltbiReevaluation()；治療前之排除不可沿用、不可以確認略過', () => {
  const gap = { lastDoseDate: '2026-02-09', resumeDate: '2026-03-12' };
  assert.deepEqual([E.ltbiReevaluation(gap).required, E.ltbiReevaluation(gap).satisfied], [true, false]);
  assert.deepEqual([E.ltbiReevaluation({ resumeDate: '2026-03-12' }).required, E.ltbiReevaluation({ resumeDate: '2026-03-12' }).satisfied], ['unknown', false]);
  assert.deepEqual([E.ltbiReevaluation({ lastDoseDate: '2026-03-01', resumeDate: '2026-03-12' }).required, E.ltbiReevaluation({ lastDoseDate: '2026-03-01', resumeDate: '2026-03-12' }).satisfied], [false, true]);
  for (const [extra, ok] of [[{ reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-10' }, true], [{ reevaluatedAfterGap: true }, false], [{ reevaluationCxrDate: '2026-03-10' }, false], [{ reevaluatedAfterGap: true, reevaluationCxrDate: '2026-01-02' }, false], [{ reevaluatedAfterGap: true, reevaluationCxrDate: '2026-02-09' }, false], [{ reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-13' }, false], [{ reevaluatedAfterGap: 'yes', reevaluationCxrDate: '2026-03-10' }, false]]) assert.equal(E.ltbiReevaluation({ ...gap, ...extra }).satisfied, ok, JSON.stringify(extra));
  assert.equal(E.ltbiReevaluation({ lastDoseDate: '2026-01-01', resumeDate: '2026-06-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-04-01' }).satisfied, false); // 胸部 X 光距接續日超過 1 個月
  assert.equal(E.ltbiReevaluation(null).errors.length > 0, true);
  const r0 = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, ...gap });
  assert.equal(r0.action, 'reevaluate_then_continue'); assert.equal(r0.schedulable, false); assert.equal(r0.blockedBy, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.deepEqual([r0.reevaluation.required, r0.reevaluation.satisfied], [true, false]);
  const r1 = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, ...gap, reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-10' });
  assert.equal(r1.action, 'continue'); assert.equal(r1.schedulable, true); assert.ok(r1.alerts.some((a) => a.code === 'LTBI_REEVALUATED' && a.level === 'info')); assert.ok(!r1.alerts.some((a) => a.level === 'danger')); assert.equal(r1.needCxr, true);
  const ru = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, resumeDate: '2026-03-12' }); assert.equal(ru.needCxr, 'unknown'); assert.equal(ru.action, 'reevaluate_then_continue'); assert.equal(ru.schedulable, false);
  assert.equal(E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, resumeDate: '2026-03-12', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-01' }).schedulable, true);
  assert.equal(E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, ...gap, reevaluationCxrDate: 'x' }).ok, false);
  // 排程守門
  const recL = E.recommendLtbi(A, C); // 治療前已排除活動性結核病（activeTbExcluded、cxrWithinMonth）
  const all = { confirmedByExpert: true, acknowledgedAlerts: [...recL.alerts.map((a) => a.code), 'REEVALUATION_AFTER_GAP_REQUIRED', 'EXPERT_CONSULT_REQUIRED'] };
  for (const it of [gap, { resumeDate: '2026-03-12' }, { ...gap, reevaluatedAfterGap: true, reevaluationCxrDate: '2026-01-02' }]) { const g = E.phasesFromLtbiRecommendation(recL, '3HP', { ...all, interruption: it }); assert.equal(g.ok, false, JSON.stringify(it)); assert.equal(g.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.ok(g.errors[0].message.includes('治療開始前之排除不可沿用')); assert.equal(E.buildSchedule({ startDate: '2026-03-12', phases: g }).ok, false); }
  const okG = E.phasesFromLtbiRecommendation(recL, '3HP', { interruption: { ...gap, reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-10' } }); assert.equal(okG.ok, true); assert.equal(okG.reevaluation.satisfied, true);
  assert.equal(E.phasesFromLtbiRecommendation(recL, '3HP', { interruption: { lastDoseDate: '2026-03-01', resumeDate: '2026-03-12' } }).ok, true);
  assert.equal(E.phasesFromLtbiRecommendation(recL, '3HP', { interruption: 'x' }).ok, false);
  assert.equal(E.phasesFromLtbiRecommendation(recL, '3HP').ok, true); // 非接續之新療程不受影響
});

test('M3 LTBI 腎功能不全之 LFX：年齡 × 體重 × 腎功能 × 處方矩陣——僅 moxifloxacin 可排程', () => {
  let n = 0;
  for (const [age, ws] of [[0.5, [5, 8]], [3, [10, 16]], [8, [18, 25, 40]], [12, [25, 45]], [17, [35, 60]], [18, [20, 28, 29.9, 30, 45]], [40, [28, 50, 60, 110]], [80, [25, 40, 70]]]) for (const w of ws) for (const renal of ['normal', 'ccr_lt30', 'hemodialysis', 'unknown']) for (const id of ['6FQ', '9FQ']) for (const idx of ['mdr']) {
    const p = { ageYears: age, weightKg: w, renal }, r = E.recommendLtbi(p, { ...C, indexDst: idx }), g = r.regimens.find((x) => x.id === id), tag = JSON.stringify(p) + id;
    if (!g.eligible) continue; n++;
    const lfxCalc = E.calcDose('LFX', p, { indication: 'ltbi' });
    if (renal === 'normal') { assert.equal(g.drugs[0].drug, 'LFX', tag); assert.notEqual(lfxCalc.schedulable, false); continue; }
    assert.equal(lfxCalc.schedulable, false, tag); assert.equal(lfxCalc.referenceOnly, true);
    assert.deepEqual(g.drugs.map((x) => x.drug), ['MFX'], tag); assert.equal(g.altDrug.drug, 'LFX'); assert.equal(g.altDrug.schedulable, false); assert.equal(g.altDrug.referenceOnly, true);
    const ackAll = { confirmedByExpert: true, acknowledgedAlerts: [...r.alerts.map((a) => a.code), 'LTBI_FQ_RENAL', 'PEDS_RENAL', 'EXPERT_CONSULT_REQUIRED', 'COMEDICATION_REVIEW_REQUIRED'] };
    const b = E.phasesFromLtbiRecommendation(r, id, { ...ackAll, drug: 'LFX' }); assert.equal(b.ok, false, tag); assert.equal(b.errors[0].code, 'LTBI_DRUG_NOT_SCHEDULABLE');
    const okp = E.phasesFromLtbiRecommendation(r, id, ackAll); assert.equal(okp.ok, true, tag + JSON.stringify(okp.errors));
    const s = E.buildSchedule({ startDate: '2026-01-05', phases: okp }); assert.equal(s.ok, true);
    assert.ok(!/LFX|levofloxacin/.test(JSON.stringify(E.scheduleToEvents(s, {}).events)), tag); assert.ok(s.phases.every((ph) => ph.drugSchedules.every((x) => x.drug === 'MFX')));
    if (g.drugs[0].individualize) assert.equal(E.phasesFromLtbiRecommendation(r, id).ok, false, tag); // 個別化之 MFX 須經確認
  }
  assert.ok(n > 150, String(n));
  const kid = E.recommendLtbi({ ageYears: 8, weightKg: 25, renal: 'hemodialysis' }, { ...C, indexDst: 'mdr' }).regimens.find((x) => x.id === '9FQ'); assert.ok(kid.altDrug.notes.join('').includes('不可排程'));
});

test('M5 ART × rifamycin：處方建議與重新給藥共用 hivRifamycinAdvice()；僅輸入類別者不列 rifamycin 步驟', () => {
  for (const art of E.ART_VALUES) {
    const p = { ...A, hiv: { positive: true, art } }, r = rec(p, {}), want = E.rifamycinForArt(E.normalizePatient(p).patient.hiv);
    assert.equal(want.classOnly, E.CLASS_ONLY_ART.includes(art));
    for (const type of ['hepatitis', 'rash']) {
      const rc = E.rechallengeSchedule({ type, startDate: '2026-01-01', patient: p }), tag = art + type;
      const hasRif = rc.steps.some((s) => ['RMP', 'RFB'].includes(s.drug));
      if (want.classOnly) { assert.equal(hasRif, false, tag); assert.equal(rc.rifamycin, null); assert.equal(rc.alerts[0].code, 'HIV_ART_UNSPECIFIED'); assert.equal(rc.alerts[0].level, 'danger'); assert.equal(rc.expertConsult, true); assert.ok(rc.notes.join('').includes('指定藥物前不列 rifamycin')); }
      // 處方建議端之 ART 警示（指定藥物類）於重新給藥流程列有 rifamycin 時一併出現
      for (const code of ['HIV_ART_UNSPECIFIED', 'HIV_INSTI', 'HIV_ART_AGENT']) if (r.alerts.some((a) => a.code === code) && (hasRif || code === 'HIV_ART_UNSPECIFIED')) assert.ok(rc.alerts.some((a) => a.code === code), `${tag} 缺 ${code}`);
      if (rc.alerts.some((a) => a.code === 'HIV_ART_UNSPECIFIED')) assert.ok(r.alerts.some((a) => a.code === 'HIV_ART_UNSPECIFIED'), tag);
    }
  }
  for (const art of ['dtg', 'ral']) { const rc = E.rechallengeSchedule({ type: 'hepatitis', startDate: '2026-01-01', patient: { ...A, hiv: { positive: true, art } } }); assert.ok(rc.alerts.some((a) => a.code === 'HIV_INSTI' && a.detail.includes('50 mg BID'))); assert.ok(rc.trace.some((t) => t.ruleId === 'TB-HIV-INSTI-DOUBLE')); }
  assert.deepEqual(E.hivRifamycinAdvice({ positive: false, art: 'none' }, { RMP: true }).items, []); assert.equal(E.hivRifamycinAdvice({ positive: true, art: 'other' }, { RMP: true }).items[0].alert.code, 'HIV_ART_UNSPECIFIED'); assert.deepEqual(E.hivRifamycinAdvice(null, null, null).items, []);
  // m6：ltbiSwitch 以警示（非僅文字）呈現
  const sw = E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 30, patient: { ageYears: 28, weightKg: 55, hiv: { positive: true, art: 'nnrti' }, conditions: { anticoagulant: true } }, ctx: C });
  assert.equal(sw.ok, true); assert.deepEqual(sw.alerts.slice(0, 2).map((a) => `${a.level}:${a.code}`), ['danger:LTBI_ART_UNSPECIFIED', 'warning:LTBI_COMEDICATION']); assert.equal(sw.schedulable, false);
  assert.deepEqual(E.ltbiSwitch({ fromId: '4R', toId: '9H', dosesTaken: 30, lastDoseDate: '2026-02-01', resumeDate: '2026-02-03', patient: { ageYears: 28, weightKg: 55, conditions: { anticoagulant: true } }, ctx: C }).alerts.map((a) => a.code), ['SWITCH_PROP', 'SWITCH_DEADLINE']);
});

test('m1 requiredAcknowledgements(regimen, selection)：清單依實際選擇計算，且每一項皆確實被守門', () => {
  let n = 0, trimmed = 0;
  for (let i = 0; i < 2500; i++) {
    const p = rp(), d = rd(), r = rec(p, d); if (!r.ok || r.referral || !r.phases.length) continue;
    const choices = {}; for (const ph of r.phases) for (const c of ph.choices) { const o = c.options.filter((q) => !q.contraindicated && q.doseMg != null && q.gateKind !== 'precondition'); if (o.length) choices[c.id] = pick(o).drug; }
    for (const optional of [[], r.scheduling.optionalDrugs.map((x) => x.drug)]) {
      const sel = { choices, optional }, need = E.requiredAcknowledgements(r, sel), tag = JSON.stringify({ p, d, sel });
      assert.ok(need.every((c) => r.scheduling.requiresAcknowledgement.includes(c)), tag); if (need.length < r.scheduling.requiresAcknowledgement.length) trimmed++;
      const full = E.phasesFromRegimen(r, 'min', { ...sel, acknowledgedAlerts: need });
      assert.ok(!(full.errors || []).some((e) => e.code === 'DANGER_ALERT_UNACKNOWLEDGED' || e.code === 'REQUIRES_EXPERT_CONFIRMATION'), tag);
      for (const c of need) { const part = E.phasesFromRegimen(r, 'min', { ...sel, acknowledgedAlerts: need.filter((x) => x !== c) }); assert.equal(part.ok, false, `${c} 未被守門: ${tag}`); assert.ok(part.errors[0].alertCodes.includes(c), tag); n++; }
    }
  }
  assert.ok(n > 300 && trimmed > 20, `${n}/${trimmed}`);
  assert.deepEqual(E.requiredAcknowledgements(null), []); assert.deepEqual(E.requiredAcknowledgements({ phases: [null] }, 5), []);
});

test('m2 兒童 Hr-TB 於粟粒性／腎結核／嚴重肺外結核：療程不得短於表 8-1 之 9 個月，並需專家確認', () => {
  const k = { ageYears: 8, weightKg: 26 };
  for (const extra of [{ site: 'miliary' }, { site: 'genitourinary' }, { site: 'pleural', severe: true }, { site: 'bone_joint' }]) {
    const r = rec(k, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive', ...extra }), tag = JSON.stringify(extra);
    assert.equal(r.category, 'hr_tb', tag); assert.ok(r.totalMonths.min >= 9, tag + r.totalMonths.min); assert.equal(r.expertConsult, true);
    const al = r.alerts.find((a) => a.code === 'DURATION_FLOOR'); assert.ok(al && al.level === 'danger', tag); assert.ok(rec(k, extra).totalMonths.min <= r.totalMonths.min, tag);
    assert.ok(dangers(aud(k, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive', ...extra }, { plannedTotalMonths: 6, items: r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) })).includes('DURATION_SHORT'), tag);
  }
  assert.equal(rec(k, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' }).totalMonths.min, 6); assert.equal(rec(k, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive', site: 'pleural' }).totalMonths.min, 6);
  assert.equal(rec(A, { dst: { inh: 'R', rmp: 'S' }, site: 'miliary' }).totalMonths.min, 6); // 成人：表 7-1 未列粟粒性之療程下限
});

test('m3 輔助用藥依選定之藥物重算：兒童腦膜炎選用 prothionamide → pyridoxine；審核亦提示', () => {
  const k = { ageYears: 6, weightKg: 20 }, r = rec(k, { site: 'cns' });
  assert.ok(!r.adjuncts.some((a) => a.id === 'pyridoxine')); assert.equal(r.adjunctsDependOnSelection, true);
  const b6 = E.adjunctsFor(r, { choices: { fourth_drug: 'TBN' } }, k).find((a) => a.id === 'pyridoxine');
  assert.ok(b6 && b6.strength === 'recommended' && b6.dose.includes('1–2 mg/kg/day') && b6.dose.includes('20–40 mg') && b6.reasons.includes('使用 prothionamide'));
  assert.ok(E.adjunctsFor(r, { choices: { fourth_drug: 'TBN' } }, k).some((a) => a.id === 'steroid'));
  assert.ok(!E.adjunctsFor(r, { choices: { fourth_drug: 'LFX' } }, k).some((a) => a.id === 'pyridoxine')); assert.ok(!E.adjunctsFor(r, {}, k).some((a) => a.id === 'pyridoxine'));
  assert.deepEqual(E.adjunctsFor(null), []); assert.ok(Array.isArray(E.adjunctsFor(r, 'x', null)));
  const items = [...r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose), S('TBN', k)];
  const miss = aud(k, { site: 'cns' }, { phaseId: 'intensive', items, pyridoxine: false }); const f = miss.findings.find((x) => x.code === 'B6_MISSING'); assert.ok(f && f.level === 'warning' && f.detail.includes('prothionamide'));
  assert.ok(codes(aud(k, { site: 'cns' }, { phaseId: 'intensive', items })).includes('B6_CHECK')); assert.ok(!codes(aud(k, { site: 'cns' }, { phaseId: 'intensive', items, pyridoxine: true })).some((c) => /^B6_/.test(c)));
  assert.ok(!codes(aud(k, { site: 'cns' }, { phaseId: 'intensive', items: [...items.slice(0, 3), S('LFX', k)], pyridoxine: false })).includes('B6_MISSING'));
  // 成人：建議處方之 pyridoxine 不變
  assert.equal(rec({ ...A, conditions: { diabetes: true } }, {}).adjuncts.find((a) => a.id === 'pyridoxine').strength, 'recommended');
});

test('m4／m5 處方建議端對所開藥物之警告／危險警示，審核必有對應之發現（通則＋fuzz）；孕婦使用 FQ 於 TB 與 LTBI 一致', () => {
  const mg = { ...A, conditions: { myastheniaGravis: true } }, d = { dst: { inh: 'R', rmp: 'S' } };
  const a = aud(mg, d, { plannedTotalMonths: 6, items: rec(mg, d).phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) });
  assert.equal(a.verdict, 'caution'); const f = a.findings.find((x) => x.code === 'DRUG_ALERT_FQ_MYASTHENIA'); assert.ok(f && f.level === 'warning' && f.drug === 'LFX' && f.ruleId === 'AUD-DRUG-ALERT' && f.alertCodes[0] === 'FQ_MYASTHENIA');
  const preg = { ageYears: 30, weightKg: 60, sex: 'F', pregnant: true };
  const c = E.calcDose('LFX', preg); assert.ok(c.alerts.some((x) => x.code === 'FQ_PREGNANCY' && x.level === 'warning' && x.ruleId === 'DOSE-FQ-PREG')); assert.equal(c.contraindicated, false); assert.ok(c.doseMg > 0);
  assert.ok(E.calcDose('MFX', preg, { indication: 'ltbi' }).alerts.some((x) => x.code === 'FQ_PREGNANCY')); assert.ok(!E.calcDose('LFX', A).alerts.some((x) => x.code === 'FQ_PREGNANCY'));
  const rp1 = rec(preg, d); assert.ok(rp1.alerts.some((x) => x.code === 'FQ_PREGNANCY'));
  const ap = aud(preg, d, { plannedTotalMonths: 6, items: rp1.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) }); assert.equal(ap.verdict, 'caution'); assert.ok(codes(ap).includes('DRUG_ALERT_FQ_PREGNANCY'));
  const lp = E.recommendLtbi(preg, { ...C, indexDst: 'mdr' }); assert.ok(lp.alerts.some((x) => x.code === 'LTBI_FQ_PREG' && x.level === 'warning'));
  const la = E.auditLtbiPrescription(preg, { ...C, indexDst: 'mdr' }, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 750 }], plannedDoses: 270 }); assert.equal(la.verdict, 'caution'); assert.ok(codes(la).includes('LTBI_FQ_PREG'));
  const COVER = ['CONTRAINDICATED', 'EMB_LT4', 'RENAL_INDIVIDUALIZE', 'NOT_RECOMMENDED_RENAL', 'LTBI_LFX_RENAL', 'LTBI_FQ_PREG'];
  let n = 0;
  for (let i = 0; i < 2500; i++) {
    const p = rp(), drugs = [...new Set(['INH', 'RMP', pick(Object.keys(E.DRUGS)), pick(Object.keys(E.DRUGS)), pick(['LFX', 'MFX', 'EMB', 'PZA', 'SM'])])].filter((x) => x !== 'RPT');
    const items = drugs.map((x) => ({ code: x, doseMg: E.calcDose(x, p).doseMg || 300, frequency: E.calcDose(x, p).frequency || 'daily' }));
    const r = aud(p, {}, { items }); if (!r.ok) continue;
    for (const x of drugs) for (const al of E.calcDose(x, p).alerts) {
      if (!['warning', 'danger'].includes(al.level)) continue; n++;
      const hit = r.findings.some((q) => ['warning', 'danger'].includes(q.level) && ((q.drug === x && (COVER.includes(q.code) || (q.alertCodes || []).includes(al.code))) || q.code === al.code || q.code === `REC_ALERT_${al.code}` || (COVER.includes(q.code) && !q.drug)));
      assert.ok(hit, `${x} 之警示 ${al.code} 未呈現於審核: ${JSON.stringify(p)} ${codes(r)}`); assert.notEqual(r.verdict, 'pass');
    }
  }
  assert.ok(n > 500, String(n));
});

test('m7 行事曆文字不重複「每週 3 次」', () => {
  for (const p of [{ ageYears: 50, weightKg: 60, renal: 'ccr_lt30' }, { ageYears: 50, weightKg: 60, renal: 'hemodialysis' }]) for (const d of [{}, { dst: { inh: 'R', rmp: 'S' } }]) {
    const s = E.buildSchedule({ startDate: '2026-01-05', regimen: rec(p, d), selection: { confirmedByExpert: true } }); assert.equal(s.ok, true);
    const txt = JSON.stringify(E.scheduleToEvents(s, {}).events); assert.ok(txt.includes('每週 3 次')); assert.ok(!/每週 3 次（每週 3 次）/.test(txt)); assert.ok(!/(每週 3 次)[^、。]{0,6}\1/.test(txt), txt.slice(0, 400));
  }
});

test('m8 併用藥物之審核發現取決於實際開立之藥物；INH × 抗癲癇藥（6.1.1 6-1）', () => {
  for (const cond of ['anticoagulant', 'transplant', 'methadone']) for (const id of ['6H', '9H']) {
    const p = { ...A, conditions: { [cond]: true } }, a = E.auditLtbiPrescription(p, C, { regimenId: id, items: [{ code: 'INH', doseMg: 300 }], plannedDoses: E.LTBI_REGIMENS[id].doses });
    assert.equal(a.verdict, 'pass', cond + id); assert.ok(!codes(a).some((c) => /^COMED_|INTERACT/.test(c))); assert.ok(!a.alerts.some((x) => x.code === 'LTBI_COMEDICATION')); assert.ok(!a.comedicationNotes.length);
  }
  const ep = { ...A, conditions: { epilepsy: true } };
  for (const id of ['6H', '9H']) { const a = E.auditLtbiPrescription(ep, C, { regimenId: id, items: [{ code: 'INH', doseMg: 300 }], plannedDoses: E.LTBI_REGIMENS[id].doses }); assert.equal(a.verdict, 'caution'); const f = a.findings.find((x) => x.code === 'INH_ANTIEPILEPTIC'); assert.ok(f.detail.includes('carbamazepine') && f.ruleId === 'AUD-INH-ANTIEPILEPTIC' && f.cite.ref === '6.1.1 6-1'); assert.ok(!codes(a).includes('COMED_ANTIEPILEPTIC')); }
  const r4 = E.auditLtbiPrescription(ep, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 120 }); assert.ok(codes(r4).includes('COMED_ANTIEPILEPTIC') && !codes(r4).includes('INH_ANTIEPILEPTIC'));
  const lr = E.recommendLtbi(ep, C), ia = lr.alerts.find((x) => x.code === 'LTBI_INH_ANTIEPILEPTIC'); assert.deepEqual(ia.regimenIds, ['6H', '9H', '3HP', '1HP', '3HR']); assert.ok(lr.regimens.find((x) => x.id === '9H').cautions.join('').includes('carbamazepine'));
  assert.ok(codes(aud(ep, {}, { phaseId: 'continuation', items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }] })).includes('INH_ANTIEPILEPTIC'));
  // 對應性：每一審核之併用藥發現，處方建議端皆有對應警示
  for (let i = 0; i < 800; i++) { const p = rp(), r = E.recommendLtbi(p, C); if (!r.ok) continue; for (const g of r.regimens.filter((x) => x.eligible)) { const a = E.auditLtbiPrescription(p, C, { regimenId: g.id, items: g.drugs.map((x) => ({ code: x.drug, doseMg: x.doseMg, frequency: x.frequency })), plannedDoses: g.doses, dot: true }); const cs = codes(a);
    if (cs.some((c) => /^COMED_(ANTICOAGULANT|TRANSPLANT|ANTIEPILEPTIC|METHADONE|INTERACTING)$/.test(c))) { assert.ok(E.RIF_REGIMENS.includes(g.id), g.id); assert.ok(r.alerts.some((x) => x.code === 'LTBI_COMEDICATION')); }
    assert.equal(cs.includes('INH_ANTIEPILEPTIC'), !!p.conditions.epilepsy && g.drugs.some((x) => x.drug === 'INH'), g.id + JSON.stringify(p)); if (cs.includes('INH_ANTIEPILEPTIC')) assert.ok(r.alerts.some((x) => x.code === 'LTBI_INH_ANTIEPILEPTIC' && x.regimenIds.includes(g.id))); } }
});

test('m9 兒童 INH 於 30 kg 之表列不連續：25–35 kg 落在另一側規則之範圍者為需注意', () => {
  const inh = (w, mg) => { const p = { ageYears: 10, weightKg: w }; return aud(p, {}, { phaseId: 'continuation', items: [{ code: 'INH', doseMg: mg }, S('RMP', p)] }); };
  for (const [w, mg] of [[30, 300], [30.1, 300], [35, 300], [29.9, 150], [25, 150], [27, 150]]) { const a = inh(w, mg), f = a.findings.filter((x) => x.drug === 'INH'); assert.deepEqual(f.map((x) => `${x.level}:${x.code}`), ['warning:INH_TABLE_DISCONTINUITY'], `${w}/${mg}`); assert.equal(a.verdict, 'caution'); assert.ok(f[0].detail.includes('不連續') && f[0].ruleId === 'AUD-INH-30KG'); }
  assert.equal(inh(29.9, 300).verdict, 'pass'); assert.equal(inh(30, 150).verdict, 'pass');
  assert.ok(dangers(inh(36, 300)).includes('DOSE_VERY_HIGH')); assert.ok(dangers(inh(24, 100)).includes('DOSE_LOW')); assert.ok(dangers(inh(30, 600)).length > 0); assert.ok(dangers(inh(29.9, 50)).includes('DOSE_LOW'));
});

test('m10／m11 hrIdentifiedAfterStart 須有 INH 抗藥；體重相對於年齡之合理性', () => {
  for (const dst of [undefined, {}, { inh: 'U' }, { inh: 'S' }, { rmp: 'S' }]) { const r = rec(A, { dst, hrIdentifiedAfterStart: true }); assert.equal(r.ok, false, JSON.stringify(dst)); assert.equal(r.errors[0].field, 'hrIdentifiedAfterStart'); }
  assert.equal(rec(A, { dst: { inh: 'R' }, hrIdentifiedAfterStart: true }).ok, true); assert.equal(aud(A, { hrIdentifiedAfterStart: true }, { items: [] }).ok, false);
  const odd = { ageYears: 2.3, weightKg: 81 };
  for (const fn of [() => E.calcDose('INH', odd), () => rec(odd, {}), () => E.recommendLtbi(odd, C), () => aud(odd, {}, { items: [{ code: 'INH', doseMg: 300 }] }), () => E.fdcDose('RHZ-DT', odd), () => E.rechallengeSchedule({ type: 'rash', startDate: '2026-01-01', patient: odd })]) {
    const r = fn(); assert.equal(r.ok, false); const e = r.errors.find((x) => x.field === 'weightKg'); assert.equal(e.code, 'NEEDS_CONFIRMATION'); assert.equal(e.needsInput, 'weightConfirmed'); assert.ok(e.message.includes('體重已確認') && e.message.includes('工具自訂'));
  }
  const okd = E.calcDose('INH', { ...odd, weightConfirmed: true }); assert.equal(okd.ok, true); assert.equal(okd.doseMg, 300);
  const al = okd.alerts.find((x) => x.code === 'WEIGHT_EXTREME_FOR_AGE'); assert.ok(al && al.level === 'warning' && al.source === 'TOOL' && al.ruleId === 'GEN-WEIGHT-FOR-AGE');
  assert.ok(rec({ ...odd, weightConfirmed: true }, {}).alerts.some((x) => x.code === 'WEIGHT_EXTREME_FOR_AGE'));
  for (const [age, w] of [[0.5, 7], [2.3, 13], [6, 20], [10, 30], [16, 55], [17, 110], [40, 150], [1, 3]]) { assert.equal(E.calcDose('INH', { ageYears: age, weightKg: w }).ok, true, `${age}/${w}`); assert.ok(!E.calcDose('INH', { ageYears: age, weightKg: w }).alerts.some((x) => x.code === 'WEIGHT_EXTREME_FOR_AGE')); }
  for (const [age, w] of [[0.5, 21], [1.5, 30], [4, 45], [9, 90], [14, 160]]) assert.equal(E.normalizePatient({ ageYears: age, weightKg: w }).ok, false, `${age}/${w}`);
  assert.equal(E.normalizePatient({ ageYears: 4, weightKg: 45, weightConfirmed: 'yes' }).ok, false); assert.equal(E.normalizePatient({ ageYears: 4, weightKg: 45, weightConfirmed: true }).patient.weightExtremeForAge.max, 40);
});
