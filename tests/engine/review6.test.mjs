// 第六輪審查：M1–M7、n1–n9
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';

const A = { ageYears: 50, weightKg: 65 };
const rec = (p, d) => E.recommendTbRegimen(p, d);
const aud = (p, d, rx) => E.auditTbPrescription(p, d, rx);
const codes = (a) => a.findings.map((f) => f.code);
const dangers = (a) => a.findings.filter((f) => f.level === 'danger').map((f) => f.code);
const core = (r) => r.phases[0].drugs.filter((x) => x.role === 'core').map((x) => x.drug);
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const REZ = [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }];

test('M1 治療中才得知 Hr-TB（12.3.1(2)）：低風險維持 REZ±H；LFX 須最新痰檢體分子檢測', () => {
  const d = { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive', hrIdentifiedAfterStart: true };
  const lo = rec(A, d);
  assert.equal(lo.hrPath, 'late_low_risk'); assert.deepEqual(core(lo), ['RMP', 'EMB', 'PZA']); assert.deepEqual(lo.totalMonths, { min: 6, max: 6 });
  const lfx = lo.phases[0].drugs.find((x) => x.drug === 'LFX');
  assert.equal(lfx.role, 'optional'); assert.equal(lfx.gatedBy, E.FQ_GATE); assert.equal(lfx.gateKind, 'precondition'); assert.equal(lfx.gatePrecondition, 'rmp_molecular_recent_sensitive'); // 起始之敏感結果不能解除
  assert.ok(lo.background.includes('至少六個月') && lo.background.includes('從加上 LFX 開始起算')); assert.ok(lo.alerts.some((a) => a.code === 'HR_LFX_CLOCK' && a.detail.includes('無法自行推算')));
  assert.equal(aud(A, d, { plannedTotalMonths: 6, items: REZ }).verdict, 'pass');
  const h = aud(A, d, { plannedTotalMonths: 6, items: [{ code: 'INH', doseMg: 300 }, ...REZ] }); assert.equal(h.verdict, 'pass'); assert.equal(h.findings.find((f) => f.code === 'INH_IN_HR').level, 'info');
  assert.ok(dangers(aud(A, d, { plannedTotalMonths: 6, items: [...REZ, { code: 'LFX', doseMg: 750 }] })).includes('FQ_BEFORE_RR_EXCLUDED'));
  assert.equal(aud(A, d, { plannedTotalMonths: 4, items: REZ }).verdict, 'fail');
  for (const sel of [{}, { optional: ['LFX'], confirmedByExpert: true }]) { const s = E.buildSchedule({ startDate: '2026-01-05', regimen: lo, selection: sel }); assert.equal(s.ok, true); assert.ok(!s.phases[0].drugSchedules.some((x) => x.drug === 'LFX')); }
  const loS = rec(A, { ...d, rmpMolecularRecent: 'sensitive' });
  assert.equal(loS.phases[0].drugs.find((x) => x.drug === 'LFX').gatedBy, undefined); assert.equal(loS.phases[0].drugs.find((x) => x.drug === 'LFX').role, 'optional');
  assert.ok(E.buildSchedule({ startDate: '2026-01-05', regimen: loS, selection: { optional: ['LFX'] } }).phases[0].drugSchedules.some((x) => x.drug === 'LFX'));
  assert.notEqual(aud(A, { ...d, rmpMolecularRecent: 'sensitive' }, { plannedTotalMonths: 6, items: [...REZ, { code: 'LFX', doseMg: 750 }] }).verdict, 'fail');
  // 高風險
  const hi = rec(A, { ...d, hrHighRisk: true });
  assert.equal(hi.hrPath, 'late_high_risk'); assert.equal(hi.expertConsult, true); assert.ok(hi.background.includes('另一種二線藥'));
  const hl = hi.phases[0].drugs.find((x) => x.drug === 'LFX'); assert.equal(hl.role, 'core'); assert.equal(hl.gateKind, 'precondition');
  assert.ok(hi.alerts.some((a) => a.code === 'HR_RECENT_MOLECULAR' && a.level === 'danger'));
  const sh = E.buildSchedule({ startDate: '2026-01-05', regimen: hi, selection: { confirmedByExpert: true } }); assert.equal(sh.ok, true); assert.equal(sh.partial, true); assert.ok(!sh.phases[0].drugSchedules.some((x) => x.drug === 'LFX'));
  const hiS = rec(A, { ...d, hrHighRisk: true, rmpMolecularRecent: 'sensitive' }); assert.deepEqual(core(hiS), ['RMP', 'EMB', 'PZA', 'LFX']);
  assert.equal(rec(A, { ...d, rmpMolecularRecent: 'resistant' }).category, 'mdr_rr_referral');
  assert.equal(rec(A, { ...d, rmpMolecularRecent: 'x' }).ok, false);
  assert.equal(rec(A, { dst: { inh: 'R', rmp: 'S' } }).hrPath, 'known_before_start'); assert.deepEqual(core(rec(A, { dst: { inh: 'R', rmp: 'S' } })), ['RMP', 'EMB', 'PZA', 'LFX']);
});

test('M2 兒童 Hr-TB（13.3.1）：INH + RMP + PZA + EMB（<4 歲不用 EMB）6 個月；FQ 選擇性且須 GeneXpert', () => {
  const K = { ageYears: 8, weightKg: 25 }, d = { dst: { inh: 'R', rmp: 'S' } };
  const r = rec(K, d);
  assert.equal(r.hrPath, 'pediatric_13_3_1'); assert.deepEqual(core(r), ['INH', 'RMP', 'PZA', 'EMB']); assert.deepEqual(r.totalMonths, { min: 6, max: 6 }); assert.equal(r.referral, false);
  assert.ok(r.trace.some((t) => t.ruleId === 'TB-PEDS-HR')); assert.equal(E.RULES['TB-PEDS-HR'].cite.chapter, '第十三章');
  const lfx = r.phases[0].drugs.find((x) => x.drug === 'LFX'); assert.equal(lfx.role, 'optional'); assert.equal(lfx.gateKind, 'precondition'); assert.equal(lfx.gatePrecondition, 'rmp_molecular_sensitive');
  assert.deepEqual(r.scheduling.requiresAcknowledgement, []);
  const a = aud(K, d, { plannedTotalMonths: 6, items: r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) });
  assert.equal(a.verdict, 'pass'); assert.ok(!codes(a).includes('INH_IN_HR') && !codes(a).includes('RESISTANT_DRUG_PRESCRIBED'));
  assert.ok(dangers(aud(K, d, { plannedTotalMonths: 6, items: r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose).filter((x) => x.code !== 'INH') })).includes('MISSING_DRUG'));
  assert.ok(dangers(aud(K, d, { plannedTotalMonths: 6, items: [...r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose), E.rxItemFromDose(lfx)] })).includes('FQ_BEFORE_RR_EXCLUDED'));
  const rm = rec(K, { ...d, rmpMolecular: 'sensitive' }); assert.equal(rm.phases[0].drugs.find((x) => x.drug === 'LFX').gatedBy, undefined);
  const k3 = rec({ ageYears: 3, weightKg: 14 }, d); assert.deepEqual(core(k3), ['INH', 'RMP', 'PZA']); assert.equal(k3.referral, false); assert.ok(k3.alerts.some((x) => x.code === 'PEDS_EMB_LT4'));
  assert.equal(aud({ ageYears: 3, weightKg: 14 }, d, { plannedTotalMonths: 6, items: k3.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) }).verdict, 'pass');
  assert.ok(rec(K, { dst: { inh: 'R' } }).alerts.some((x) => x.code === 'HR_RMP_UNKNOWN' && x.level === 'danger'));
  assert.equal(rec(K, { dst: { inh: 'R', rmp: 'R' } }).category, 'mdr_rr_referral'); // 13.3.2：轉介
  assert.ok(rec(K, { ...d, cavitaryOrExtensive: true }).alerts.some((x) => x.code === 'PEDS_HR_EXTEND'));
  assert.equal(rec(K, { ...d, intolerant: ['Z'] }).category, 'intolerance'); // 另有藥物不可使用 → 表 5-3（需專家）
});

test('M3 兒童 EMB 第 3 個月起之劑量：排程、drugsDueOn、行事曆皆依劑量期間', () => {
  const p = { ageYears: 6, weightKg: 20 };
  for (const d of [{ history: 'relapse' }, { dst: { inh: 'R', rmp: 'S' } }, { intolerant: ['H'] }]) {
    const r = rec(p, d), ph = r.phases[0], emb = ph.drugs.find((x) => x.drug === 'EMB'), tag = JSON.stringify(d);
    assert.equal(emb.doseMg, 400, tag); assert.equal(emb.after2MonthsDoseMg, 300, tag);
    assert.deepEqual(emb.dosePeriods.map((q) => [q.fromDay, q.toDay, q.doseMg]), [[1, 60, 400], [61, null, 300]], tag);
    const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { confirmedByExpert: true } });
    assert.equal(s.ok, true, tag);
    const ds = s.phases[0].drugSchedules.find((x) => x.drug === 'EMB'), all = s.phases[0].doseDates;
    assert.deepEqual(ds.dosePeriods.map((q) => [q.doseMg, q.dates.length]), [[400, 60], [300, all.length - 60]], tag);
    all.forEach((date, k) => { const due = E.drugsDueOn(s, date).find((x) => x.drug === 'EMB'); assert.equal(due.doseMg, k < 60 ? 400 : 300, `${tag} day ${k + 1}`); });
    const ev = E.scheduleToEvents(s, {}).events;
    const e1 = ev.find((e) => e.description.includes('ethambutol 400 mg')), e2 = ev.find((e) => e.description.includes('ethambutol 300 mg'));
    assert.equal(E.expandEventDates(e1).length, 60); assert.equal(E.expandEventDates(e2)[0], all[60]); assert.ok(!ev[0].description.includes('ethambutol'));
    const ics = E.buildIcs({ events: ev }).ics.replace(/\r\n /g, ''); assert.ok(ics.includes('ethambutol 300 mg') && ics.includes('ethambutol 400 mg'));
    assert.notEqual(aud(p, d, { phaseId: ph.id, monthOfTreatment: 4, plannedTotalMonths: r.totalMonths.min, injectableMonths: 2, items: ph.drugs.filter((x) => x.role === 'core' && !x.gatedBy).map((x) => (x.drug === 'EMB' ? { code: 'EMB', doseMg: 300 } : E.rxItemFromDose(x))) }).verdict, 'fail', tag);
  }
  assert.equal(rec(p, {}).phases[0].drugs.find((x) => x.drug === 'EMB').dosePeriods, undefined); // 加強期僅 2 個月：無需期間
});

test('M4 標題／摘要／處方文字由最終藥物列產生（ART 換藥後不再出現 rifampicin）', () => {
  const p = { ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'rpv' } };
  for (const d of [{}, { history: 'relapse' }, { dst: { inh: 'R', rmp: 'S' } }, { site: 'cns' }]) {
    const r = rec(p, d), pre = r.summary.split('【')[0];
    assert.ok(pre.includes('rifabutin') && !/rifampi|RMP/.test(pre), pre); assert.ok(!/HRZE| \+ /.test(r.situation), r.situation);
    assert.equal(r.title, `${r.situation}｜處方 ${r.regimenCode}`); assert.ok(r.regimenCode.includes('B') && !r.regimenCode.includes('R'));
    assert.ok(r.summary.includes('【說明')); assert.equal(typeof r.background, 'string');
    for (const ph of r.phases) assert.ok(!/HRZE|RMP|rifampi/.test(ph.label), ph.label);
  }
  const std = rec({ ageYears: 40, weightKg: 60 }, {});
  assert.equal(std.prescriptionText, '加強期 2 個月：isoniazid + rifampicin + pyrazinamide + ethambutol；持續期 4 個月：isoniazid + rifampicin + ethambutol');
  const k = rec({ ageYears: 6, weightKg: 20 }, { site: 'cns' }); assert.ok(k.prescriptionText.includes('levofloxacin 或 moxifloxacin 或 amikacin 或 prothionamide 擇一'));
  const ref = rec({ ageYears: 40, weightKg: 60 }, { dst: { rmp: 'R' } }); assert.ok(ref.prescriptionText.includes('未輸出處方')); assert.equal(ref.title, ref.situation);
});

test('M5 肝炎評估：有危險警示時行動不得為「繼續／不必停藥」', () => {
  for (const ctx of ['tb', 'ltbi']) {
    const h = E.assessHepatitis({ context: ctx, altXuln: 4.9, baselineXuln: 2.5, symptomatic: true, totalBilirubin: 6 });
    assert.equal(h.hepatitis, false); assert.equal(h.bilirubinCaution, true); assert.equal(h.action, 'clinical_evaluation');
    assert.ok(h.actionLabel.includes('未定義') && !/不必停藥|可繼續治療/.test(h.actionLabel + h.steps.join(''))); assert.ok(h.trace.some((t) => t.ruleId === 'ADR-HEP-BILI-EVAL'));
    assert.ok(h.alerts.some((a) => a.level === 'danger' && a.ruleId === 'ADR-HEP-BILI-EVAL'));
  }
  assert.equal(E.assessHepatitis({ altXuln: 4.9, baselineXuln: 2.5, symptomatic: true, totalBilirubin: 2 }).action, 'continue');
  assert.notEqual(E.assessHepatitis({ altXuln: 6, baselineXuln: 2.5 }).action, 'continue');
});

test('M6／n7 LTBI 排程守門與行事曆劑量文字', () => {
  const p = { ageYears: 40, weightKg: 60 };
  const r = E.recommendLtbi(p, C);
  const ph = E.phasesFromLtbiRecommendation(r, '3HP');
  assert.equal(ph.ok, true); assert.equal(ph[0].gate, E.LTBI_GATE); assert.deepEqual(ph[0].drugs.map((x) => [x.drug, x.doseMg]), [['INH', 900], ['RPT', 900]]);
  const s = E.buildSchedule({ startDate: '2026-01-05', phases: ph });
  assert.equal(s.ok, true); assert.equal(s.ltbiGated, true); assert.equal(s.ungated, false);
  const ev = E.scheduleToEvents(s, {}).events; assert.ok(ev[0].description.includes('isoniazid 每次 900 mg，每週 1 次') && ev[0].description.includes('rifapentine 每次 900 mg，每週 1 次'));
  assert.ok(!E.scheduleToEvents(s, { discreet: true }).events[0].description.includes('isoniazid'));
  const d4 = E.buildSchedule({ startDate: '2026-01-05', phases: E.phasesFromLtbiRecommendation(r, '4R') }); assert.ok(E.scheduleToEvents(d4, {}).events[0].description.includes('rifampicin 600 mg'));
  // 前提：未排除活動性結核病／無 1 個月內胸部 X 光 → 不可排程，且無法以確認略過
  for (const ctx of [{ indexDst: 'susceptible' }, { indexDst: 'susceptible', activeTbExcluded: true }]) {
    const bad = E.recommendLtbi(p, ctx);
    for (const sel of [undefined, { confirmedByExpert: true, acknowledgedAlerts: ['EXCLUDE_ACTIVE_TB', 'EXPERT_CONSULT_REQUIRED'] }]) { const g = E.phasesFromLtbiRecommendation(bad, '3HP', sel); assert.equal(g.ok, false); assert.equal(g.errors[0].code, 'ACTIVE_TB_NOT_EXCLUDED'); assert.equal(E.buildSchedule({ startDate: '2026-01-05', phases: g }).ok, false); }
  }
  // 不適用之處方
  const kid = E.recommendLtbi({ ageYears: 1, weightKg: 9 }, C); const gi = E.phasesFromLtbiRecommendation(kid, '3HP', { confirmedByExpert: true });
  assert.equal(gi.errors[0].code, 'LTBI_REGIMEN_INELIGIBLE'); assert.ok(gi.errors[0].eligibleAlternatives.length > 0);
  // 危險警示／個別化須確認
  const hd = E.recommendLtbi({ ageYears: 50, weightKg: 60, renal: 'hemodialysis' }, { ...C, indexDst: 'mdr' });
  const g1 = E.phasesFromLtbiRecommendation(hd, '6FQ', { drug: 'LFX' }); assert.equal(g1.ok, false); assert.equal(g1.errors[0].code, 'LTBI_DRUG_NOT_SCHEDULABLE'); // 第七輪 Maj10：腎功能不全之 LFX 每週 3 次僅供參考，不可排程
  assert.ok(!/selection|acknowledged|[A-Z]{3,}_[A-Z_]{3,}/.test(g1.errors[0].message));
  assert.equal(E.phasesFromLtbiRecommendation(hd, '6FQ', { drug: 'LFX', confirmedByExpert: true }).ok, false);
  const g2 = E.phasesFromLtbiRecommendation(hd, '6FQ', { confirmedByExpert: true }); assert.equal(g2.ok, true); assert.equal(g2[0].drugs[0].drug, 'MFX'); assert.ok(g2[0].label.includes('moxifloxacin') && !g2[0].label.includes('LFX'));
  assert.equal(E.phasesFromLtbiRecommendation(hd, '6FQ', { drug: 'XYZ' }).errors[0].code, 'INVALID_CHOICE');
  assert.equal(E.phasesFromLtbiRecommendation(r, '3HP', { dosesAlreadyTaken: 12 }).errors[0].code, 'LTBI_ALREADY_COMPLETED');
  // 未守門：須明示手動模式；手動模式不含藥物／劑量並附聲明
  const raw = E.buildSchedule({ startDate: '2026-01-05', phases: E.phasesFromLtbi('3HP') }); assert.equal(raw.ok, false); assert.equal(raw.errors[0].code, 'LTBI_GATE_REQUIRED');
  const man = E.buildSchedule({ startDate: '2026-01-05', ltbiManual: true, phases: E.phasesFromLtbi('3HP') });
  assert.equal(man.ok, true); assert.equal(man.ungated, true); assert.equal(man.alerts[0].code, 'LTBI_SCHEDULE_UNGATED'); assert.deepEqual(man.phases[0].drugSchedules, []);
  const me = E.scheduleToEvents(man, {}).events[0]; assert.ok(me.description.startsWith('（手動排程：未經本工具檢核')); assert.ok(!/isoniazid|rifapentine|mg/.test(me.description));
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', ltbiManual: true, phases: [{ id: 'x', doses: 12, frequency: 'weekly', ltbiRegimenId: '3HP', drugs: [{ drug: 'INH', name: 'isoniazid', doseMg: 900 }] }] }).phases[0].drugSchedules.length, 0);
});

test('M7 重新給藥／減敏：未滿 4 歲不列 EMB；僅列適合病人且在其處方內之藥物', () => {
  const r = E.rechallengeSchedule({ type: 'rash', patient: { ageYears: 0.5, weightKg: 6 }, startDate: '2026-01-01', includePza: true });
  assert.equal(r.ok, true); assert.ok(!r.steps.some((s) => s.drug === 'EMB')); assert.deepEqual(r.skippedDrugs.map((x) => x.drug), ['EMB']); assert.ok(r.notes.some((n) => n.includes('未滿 4 歲')));
  for (const age of [2, 3]) { const h = E.rechallengeSchedule({ type: 'hepatitis', patient: { ageYears: age, weightKg: 13 }, startDate: '2026-01-01' }); assert.ok(!h.notes.join('').includes('可以同時使用足夠劑量的 EMB')); assert.ok(h.notes[0].includes('未滿 4 歲不建議使用 EMB')); }
  assert.ok(E.rechallengeSchedule({ type: 'hepatitis', patient: { ageYears: 6, weightKg: 20 }, startDate: '2026-01-01' }).notes[0].includes('可以同時使用足夠劑量的 EMB'));
  assert.ok(E.rechallengeSchedule({ type: 'rash', patient: { ageYears: 6, weightKg: 20 }, startDate: '2026-01-01' }).steps.some((s) => s.drug === 'EMB'));
  const only = E.rechallengeSchedule({ type: 'rash', patient: { ageYears: 40, weightKg: 60 }, startDate: '2026-01-01', drugs: ['INH', 'RMP'] });
  assert.deepEqual([...new Set(only.steps.map((s) => s.drug))], ['INH', 'RMP']); assert.equal(only.skippedDrugs.length, 2);
  assert.equal(E.rechallengeSchedule({ type: 'rash', patient: { ageYears: 40, weightKg: 60 }, startDate: '2026-01-01', drugs: ['LFX'] }).ok, false);
});

test('n1／n3／n8／n9 LTBI 1HP 45 kg、個別化限定語、AKT ≥71 kg、Rifinah LTBI、兒童 INH 30 kg', () => {
  const al = (p, id, items) => E.auditLtbiPrescription(p, C, { regimenId: id, items, plannedDoses: E.LTBI_REGIMENS[id].doses, dot: true });
  for (const mg of [450, 600]) assert.equal(al({ ageYears: 30, weightKg: 45 }, '1HP', [{ code: 'INH', doseMg: 300 }, { code: 'RPT', doseMg: mg }]).verdict, 'pass', String(mg));
  assert.equal(al({ ageYears: 30, weightKg: 45 }, '1HP', [{ code: 'INH', doseMg: 300 }, { code: 'RPT', doseMg: 300 }]).verdict, 'fail');
  assert.equal(al({ ageYears: 30, weightKg: 46 }, '1HP', [{ code: 'INH', doseMg: 300 }, { code: 'RPT', doseMg: 450 }]).verdict, 'fail');
  // n3
  const lw = { ageYears: 40, weightKg: 28 }, rl = rec(lw, {});
  const a = aud(lw, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: rl.phases[0].drugs.map(E.rxItemFromDose) });
  assert.ok(a.verdictQualifier.includes('個別化劑量，未能完整檢核')); assert.equal(a.individualized, true); assert.ok(rl.scheduling.requiresAcknowledgement.includes('EXPERT_CONSULT_REQUIRED'));
  const ex = rec({ ageYears: 40, weightKg: 60 }, { intolerant: ['Z'] }); assert.ok(aud({ ageYears: 40, weightKg: 60 }, { intolerant: ['Z'] }, { plannedTotalMonths: 9, items: ex.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) }).verdictQualifier.includes('需專家討論'));
  assert.equal(aud({ ageYears: 40, weightKg: 60, sex: 'M' }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: rec({ ageYears: 40, weightKg: 60 }, {}).phases[0].drugs.map(E.rxItemFromDose) }).verdictQualifier, null);
  // n8(i)
  for (const w of [71, 75]) for (const code of ['AKT-4', 'AKT-3']) { // 更高體重見第七輪 Maj4 之測試
    const f = E.fdcDose(code, { ageYears: 40, weightKg: w }); assert.equal(f.tablets, 4); assert.equal(f.altTablets, 5); assert.ok(f.altNote.includes('可考慮投與每日 5 錠'));
    const ph = code === 'AKT-4' ? 'intensive' : 'continuation';
    const a4 = aud({ ageYears: 40, weightKg: w, sex: 'M' }, {}, { phaseId: ph, plannedTotalMonths: 6, items: [{ code, tablets: 4 }] }); assert.equal(a4.verdict, 'pass', `${code} ${w}`);
    const a5 = aud({ ageYears: 40, weightKg: w, sex: 'M' }, {}, { phaseId: ph, plannedTotalMonths: 6, items: [{ code, tablets: 5 }] }); assert.equal(a5.verdict, 'caution'); assert.ok(a5.findings.find((x) => x.code === 'FDC_BAND_NOTE').detail.includes('高於單方每日最大劑量'));
  }
  assert.equal(E.fdcDose('AKT-4', { ageYears: 40, weightKg: 70 }).altTablets, undefined);
  // n8(ii)
  const rf = al({ ageYears: 40, weightKg: 45, sex: 'M' }, '3HR', [{ code: 'RFN150', tablets: 3 }]); assert.equal(rf.verdict, 'pass'); assert.ok(codes(rf).includes('LTBI_FDC_BAND')); assert.ok(!codes(rf).includes('LTBI_DOSE_HIGH'));
  assert.notEqual(al({ ageYears: 40, weightKg: 45, sex: 'M' }, '3HR', [{ code: 'RFN150', tablets: 4 }]).verdict, 'pass');
  // n9
  for (const [w, mg] of [[29.9, 300], [30, 150]]) { const c = E.calcDose('INH', { ageYears: 10, weightKg: w }); assert.equal(c.doseMg, mg); assert.equal(c.tableDiscontinuity, true); assert.ok(c.notes.some((n) => n.includes('30 kg 處不連續'))); }
  assert.equal(E.calcDose('INH', { ageYears: 10, weightKg: 20 }).tableDiscontinuity, undefined); assert.equal(E.calcDose('INH', { ageYears: 12, weightKg: 40 }).tableDiscontinuity, undefined);
});

test('n2 劑量分級之單調性：劑量遞增時分級不得倒退；建議劑量必為 ok', () => {
  const RANK = { low: 0, slightly_low: 1, ok: 2, high: 3, very_high: 4, over_max: 5 };
  const pts = [];
  for (const w of [6, 9.5, 14, 18, 24.5, 27.9, 29.9, 30, 33, 38, 45, 49.9, 50, 62, 80, 110]) for (const age of [1, 3, 6, 11, 16, 30, 70]) { if (age >= 18 && w < 15) continue; if (age < 5 && w > 30) continue; pts.push({ ageYears: age, weightKg: w }); }
  let checked = 0;
  for (const p of pts) for (const renal of ['normal', 'ccr_lt30']) for (const drug of Object.keys(E.DRUGS)) {
    if (drug === 'RPT') continue;
    const pp = { ...p, renal }, ref = E.calcDose(drug, pp);
    if (!ref.ok || ref.contraindicated || ref.doseMg == null) continue;
    const f = ref.perDose ? 'bid' : ['bid', 'bid_tid', 'bid_qid'].includes(ref.frequency) ? 'bid_tid' : ref.frequency; // 每日總量分次者以每日總量比對
    assert.equal(E.checkDoseAgainstRange(drug, ref.doseMg, pp, {}, f).status, 'ok', `建議劑量非 ok：${drug} ${JSON.stringify(pp)} ${ref.doseMg}`);
    let prev = -1, prevMg = 0;
    const top = (ref.maxMg || ref.doseMg) * (ref.perDose ? 1 : 1) * 1.6;
    for (let mg = Math.max(5, Math.round(ref.doseMg * 0.2)); mg <= top; mg += Math.max(1, Math.round(ref.doseMg / 60))) {
      const st = E.checkDoseAgainstRange(drug, mg, pp, {}, f).status; const rk = RANK[st];
      assert.ok(rk !== undefined, st); assert.ok(rk >= prev, `非單調：${drug} ${JSON.stringify(pp)} ${prevMg} mg → ${mg} mg：${Object.keys(RANK)[prev]} → ${st}`);
      prev = rk; prevMg = mg; checked++;
    }
  }
  assert.ok(checked > 50000, String(checked));
  const P = { ageYears: 27, weightKg: 27.9 }; assert.equal(E.checkDoseAgainstRange('EMB', 400, P, {}).status, 'ok'); assert.equal(E.checkDoseAgainstRange('EMB', 410, P, {}).status, 'ok'); assert.equal(E.checkDoseAgainstRange('EMB', 390, P, {}).status, 'slightly_low'); assert.equal(E.checkDoseAgainstRange('EMB', 350, P, {}).status, 'low');
  const K = { ageYears: 6, weightKg: 18 }; assert.equal(E.checkDoseAgainstRange('LFX', 375, K, {}).status, 'ok'); assert.equal(E.checkDoseAgainstRange('LFX', 370, K, {}).status, 'ok');
});

test('n4／n5／n6 短暫中斷、警示不重複、矛盾輸入', () => {
  const I = (x) => E.assessInterruption({ phase: 'intensive', dosesTakenInPhase: 30, dosesPlannedInPhase: 60, ...x });
  const one = I({ consecutiveDays: 1 }); assert.equal(one.action, 'continue'); assert.equal(one.shortGap, true); assert.deepEqual(one.requiredTests, []); assert.ok(one.taiwan.detail.includes('5.1.2-1') && one.taiwan.detail.includes('本工具之分界')); assert.ok(one.trace.some((t) => t.ruleId === 'INT-TW-SHORT-GAP'));
  assert.equal(I({ consecutiveDays: E.SHORT_GAP_DAYS - 1 }).action, 'continue'); assert.equal(I({ consecutiveDays: E.SHORT_GAP_DAYS }).action, 'test_then_continue');
  for (const flag of ['retreatment', 'poorResponse', 'suspectedResistance']) assert.equal(I({ consecutiveDays: 3, [flag]: true }).action, 'test_then_continue', flag);
  assert.equal(I({ consecutiveDays: 3, rpoB: 'resistant' }).action, 'refer_dr'); assert.equal(E.RULES['INT-TW-SHORT-GAP'].source, 'TOOL');
  // n5
  const hd = rec({ ageYears: 40, weightKg: 60, renal: 'hemodialysis' }, {});
  const s = E.buildSchedule({ startDate: '2026-01-05', regimen: hd }); const evA = E.scheduleToEvents(s, {}).alerts;
  assert.equal([...s.alerts, ...evA].filter((a) => a.code === 'DIALYSIS_TIMING').length, 1);
  const hr = rec(A, { dst: { inh: 'R' } }); const sp = E.buildSchedule({ startDate: '2026-01-05', regimen: hr, selection: { confirmedByExpert: true } });
  const allA = [...sp.alerts, ...E.scheduleToEvents(sp, {}).alerts].map((a) => a.code);
  assert.ok(!allA.includes('SCHEDULE_END_UNDEFINED')); assert.equal(allA.filter((c) => c === 'SCHEDULE_DRUG_PENDING').length, 1); // 僅藥物待加入：不稱「後續階段尚未決定」
  const ea = hr.alerts.find((a) => a.code === 'EXPERT_CONSULT_REQUIRED'); assert.ok(ea && ea.ruleId === 'TB-EXPERT-CONSULT' && ea.cite && ea.source === 'TOOL');
  assert.ok(hr.scheduling.requiresAcknowledgement.includes('HR_RMP_UNKNOWN')); assert.ok(hr.phases[0].drugs.every((x) => x.gatedBy !== 'HR_RMP_UNKNOWN')); assert.ok(!hr.alerts.some((a) => a.code === E.FQ_GATE)); // 前提閘門有自己的代碼
  // n6
  const bad = (p, field) => { const n = E.normalizePatient(p); assert.equal(n.ok, false, JSON.stringify(p)); assert.ok(n.errors.some((e) => e.field === field), JSON.stringify(n.errors)); };
  bad({ ageYears: 30, weightKg: 60, sex: 'M', breastfeeding: true }, 'breastfeeding'); bad({ ageYears: 30, weightKg: 60, sex: 'M', pregnant: true }, 'pregnant');
  bad({ ageYears: 4, weightKg: 16, sex: 'F', breastfeeding: true }, 'breastfeeding'); bad({ ageYears: 4, weightKg: 16, sex: 'F', pregnant: true }, 'pregnant');
  bad({ ageYears: 30, weightKg: 60, hiv: { positive: false, cd4: 200 } }, 'hiv.positive'); bad({ ageYears: 30, weightKg: 60, hiv: { positive: false, art: 'dtg' } }, 'hiv.positive');
  bad({ ageYears: 30, weightKg: 1 }, 'weightKg'); bad({ ageYears: 30, weightKg: E.ADULT_MIN_WEIGHT_KG - 0.1 }, 'weightKg'); assert.equal(E.normalizePatient({ ageYears: 30, weightKg: E.ADULT_MIN_WEIGHT_KG }).ok, true); assert.equal(E.normalizePatient({ ageYears: 0.1, weightKg: 3 }).ok, true);
  for (const d of [{ dst: { rmp: 'R' }, rmpMolecular: 'sensitive' }, { dst: { rmp: 'S' }, rmpMolecular: 'resistant' }, { dst: { rmp: 'S' }, rmpMolecular: 'sensitive', rmpMolecularRecent: 'resistant' }]) { const r = rec(A, d); assert.equal(r.referral, true, JSON.stringify(d)); assert.equal(r.rmpDiscordant, true); assert.ok(r.alerts.some((a) => a.code === 'RMP_DISCORDANT'), JSON.stringify(d)); }
});
