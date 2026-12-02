// 第七輪審查：C1、C2、Maj1、Maj4–Maj10 與其他項目（跨路徑之共用判定）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import alertsWithoutRule, { unsorted } from './alert-scan.mjs';

const A = { ageYears: 40, weightKg: 60 };
const rec = (p, d) => E.recommendTbRegimen(p, d);
const aud = (p, d, rx) => E.auditTbPrescription(p, d, rx);
const codes = (a) => a.findings.map((f) => f.code);
const dangers = (a) => a.findings.filter((f) => f.level === 'danger').map((f) => f.code);
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const RANK = { pass: 0, caution: 1, fail: 2 };
const rxOf = (s, k = 0) => s.phases[k].drugSchedules.map((x) => ({ code: x.drug, doseMg: x.doseMg, frequency: x.perDose ? 'bid' : x.divided ? 'bid_tid' : x.dosingFrequency }));

test('C1／Maj2／Maj3 fluoroquinolone 之前提：所有路徑共用 fqPrecondition()', () => {
  const late = { history: 'new', site: 'pulmonary', hrIdentifiedAfterStart: true, hrHighRisk: true, dst: { inh: 'R', rmp: 'S', emb: 'R' }, rmpMolecularRecent: 'not_done' };
  for (const [p, d] of [[A, late], [A, { ...late, dst: { inh: 'R', rmp: 'S' }, intolerant: ['Z'] }], [A, { ...late, dst: { inh: 'R', rmp: 'S' }, intolerant: ['E'] }], [{ ageYears: 10, weightKg: 30 }, { dst: { inh: 'R', rmp: 'S', emb: 'R' } }]]) {
    const r = rec(p, d), tag = JSON.stringify(d);
    // 第八輪 M1：表 5-3 之列含前提未滿足之 FQ → 不輸出可排程之處方；任何路徑皆不得排入 FQ
    assert.equal(r.category, 'intolerance', tag); assert.deepEqual(r.fqPrecondition.satisfied, false);
    assert.equal(r.referral, true, tag); assert.ok(r.pendingPrecondition && r.referencePhases.some((ph) => ph.drugs.some((x) => x.drug === 'LFX' && x.pendingPrecondition)), tag);
    assert.ok(r.alerts.some((a) => a.level === 'danger' && a.code === 'REGIMEN_PENDING_PRECONDITION'), tag);
    const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { confirmedByExpert: true, optional: ['LFX', 'SM', 'INH'] } });
    assert.equal(s.ok, false, tag);
    assert.ok(dangers(aud(p, d, { plannedTotalMonths: 9, items: r.referencePhases[0].drugs.filter((x) => x.role === 'core').map((x) => E.rxItemFromDose(E.calcDose(x.drug, p))) })).includes('FQ_BEFORE_RR_EXCLUDED'), tag);
  }
  // 治療中才得知：僅最新檢體之分子檢測可滿足；滿足後各路徑皆解除
  const ok = rec(A, { ...late, rmpMolecularRecent: 'sensitive' }); assert.equal(ok.fqPrecondition.satisfied, true); assert.ok(ok.phases[0].drugs.find((x) => x.drug === 'LFX').gatedBy === undefined);
  assert.equal(rec(A, { ...late, rmpMolecular: 'sensitive' }).fqPrecondition.satisfied, false);
  // Maj3：兒童＋最新檢體敏感 → 建議與審核一致
  const k = { ageYears: 6, weightKg: 20 }, dk = { dst: { inh: 'R' }, rmpMolecularRecent: 'sensitive' }, rk = rec(k, dk);
  assert.equal(rk.fqPrecondition.satisfied, true);
  assert.ok(!codes(aud(k, dk, { plannedTotalMonths: 6, items: [...rk.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose), E.rxItemFromDose(rk.phases[0].drugs.find((x) => x.drug === 'LFX'))] })).includes('FQ_BEFORE_RR_EXCLUDED'));
  // 判定函式本身
  const P = (o) => E.normalizePatient(o).patient, D = (o) => E.normalizeDisease(o).disease;
  assert.deepEqual(E.fqPrecondition(P(A), D({})), { required: false, satisfied: true, kind: null, message: '' });
  assert.equal(E.fqPrecondition(P(A), D({ dst: { inh: 'R', rmp: 'S' } })).satisfied, true); assert.equal(E.fqPrecondition(P(A), D({ dst: { inh: 'R' } })).kind, 'rmp_susceptibility_documented');
  assert.equal(E.fqPrecondition(P({ ageYears: 8, weightKg: 25 }), D({ dst: { inh: 'R', rmp: 'S' } })).satisfied, false); assert.equal(E.fqPrecondition(P({ ageYears: 8, weightKg: 25 }), D({ dst: { inh: 'R' }, rmpMolecular: 'sensitive' })).satisfied, true);
  assert.equal(E.fqPrecondition(P(A), D({ dst: { inh: 'R', rmp: 'R' } })).required, false);
  assert.equal(rec(A, { dst: { inh: 'S' }, hrIdentifiedAfterStart: true }).ok, false);
});

test('Maj1 治療中才得知 Hr-TB：風險等級依指引條件判定（手動旗標僅能提高）', () => {
  const base = { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true };
  assert.equal(rec(A, base).hrPath, 'late_low_risk'); assert.equal(rec(A, base).hrRisk.level, 'low');
  for (const [extra, word] of [[{ cavitaryOrExtensive: true }, '廣泛'], [{ month2CulturePositive: true }, '陰轉慢'], [{ hrHighRisk: true }, '臨床判定']]) {
    const r = rec(A, { ...base, ...extra }); assert.equal(r.hrPath, 'late_high_risk', JSON.stringify(extra)); assert.ok(r.hrRisk.criteria.join('').includes(word)); assert.equal(r.phases[0].drugs.find((x) => x.drug === 'LFX').role, 'core');
    const a = aud(A, { ...base, ...extra }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }] });
    assert.notEqual(a.verdict, 'pass', JSON.stringify(extra)); assert.ok(codes(a).includes('DRUG_PENDING_GATE'));
  }
  assert.deepEqual(E.hrLateRisk(E.normalizeDisease({ ...base, dst: { inh: 'R', rmp: 'S', emb: 'R' }, intolerant: ['Z'] }).disease).criteria.slice(0, 1), ['EMB 抗藥']);
  assert.equal(aud(A, base, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }] }).verdict, 'pass');
});

test('C2 中斷評估：任何分支皆先檢查 RMP 抗藥', () => {
  const r = E.assessInterruption({ phase: 'continuation', consecutiveDays: 65, dosesTakenInPhase: 60, dosesPlannedInPhase: 120, rpoB: 'resistant' });
  assert.equal(r.action, 'refer_dr'); assert.equal(r.classification, 'loss_to_follow_up'); assert.equal(r.alerts[0].code, 'INT_RR'); assert.equal(r.alerts[0].level, 'danger');
  assert.ok(!/HRZE|依 4\.3 再治/.test(JSON.stringify(r.taiwan))); assert.ok(r.taiwan.detail.includes('第十二章'));
  for (const days of [1, 13, 14, 59, 60, 200]) for (const ph of ['intensive', 'continuation']) for (const t of [undefined, 5, 100]) assert.equal(E.assessInterruption({ phase: ph, consecutiveDays: days, dosesTakenInPhase: 10, dosesPlannedInPhase: 60, daysTreatedBefore: t, rpoB: 'resistant' }).action, 'refer_dr', `${days}/${ph}/${t}`);
  // 累計 ≥60 天而連續 <60 天
  const c = E.assessInterruption({ phase: 'continuation', consecutiveDays: 20, cumulativeMissedDays: 70, dosesTakenInPhase: 60, dosesPlannedInPhase: 120, rpoB: 'sensitive' });
  assert.equal(c.cumulativeGapNote, true); const ca = c.alerts.find((a) => a.code === 'INT_CUMULATIVE'); assert.ok(ca.detail.includes('「連續」中斷') && ca.source === 'TOOL');
  const sg = E.assessInterruption({ phase: 'intensive', consecutiveDays: 2, dosesTakenInPhase: 6, dosesPlannedInPhase: 60 }); assert.equal(sg.taiwan.source, 'TOOL');
  assert.equal(E.assessInterruption({ phase: 'intensive', consecutiveDays: 20, dosesTakenInPhase: 6, dosesPlannedInPhase: 60, rpoB: 'sensitive' }).taiwan.source, 'TW');
});

test('Maj4 AKT 於較高體重：成分與單方同一分級；複方與等量單方之審核不得相差超過一級', () => {
  for (const [w, low] of [[78, ['EMB']], [90, ['EMB']], [120, ['PZA', 'EMB']]]) {
    const f = E.fdcDose('AKT-4', { ageYears: 40, weightKg: w });
    assert.equal(f.cleanDefault, false, String(w)); assert.equal(f.preferSingleDrugs, true); assert.deepEqual(f.tabletOptions.map((o) => o.tablets), [4, 5]); assert.deepEqual(f.tabletOptions[0].lowComponents, low);
    assert.ok(f.tabletOptions.every((o) => o.components.every((c) => typeof c.mgPerKg === 'number' && typeof c.grade === 'string')));
    assert.ok(f.alerts.some((a) => a.code === 'FDC_NO_CLEAN_COUNT' && a.level === 'warning' && a.ruleId === 'FDC-AKT-HEAVY')); assert.ok(f.notes.join('').includes('建議改以單方依體重開立'));
    const a4 = aud({ ageYears: 40, weightKg: w, sex: 'M' }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: [{ code: 'AKT-4', tablets: 4 }] });
    assert.equal(a4.verdict, 'caution', String(w)); const fl = a4.findings.find((x) => x.code === 'FDC_COMPONENT_LOW'); assert.ok(fl.title.includes('ethambutol'));
  }
  const f90 = E.fdcDose('AKT-4', { ageYears: 40, weightKg: 90 }); assert.deepEqual(f90.supplements.map((q) => [q.drug, q.doseMg, q.totalMg]), [['EMB', 400, 1500]]);
  assert.notEqual(aud({ ageYears: 40, weightKg: 90, sex: 'M' }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: [{ code: 'AKT-4', tablets: 4 }, { code: 'EMB', doseMg: 400 }] }).verdict, 'fail');
  for (const w of [71, 75]) { const f = E.fdcDose('AKT-4', { ageYears: 40, weightKg: w }); assert.equal(f.cleanDefault, undefined); assert.equal(f.tablets, 4); }
  // 跨路徑：複方 vs 等量單方
  let n = 0;
  for (let w = 30; w <= 130; w += 1.5) for (const code of ['AKT-4', 'AKT-3', 'RFT', 'RFN300', 'RFN150']) {
    const p = { ageYears: 40, weightKg: w, sex: 'M' }, f = E.fdcDose(code, p);
    if (!f.ok || !f.suitable) continue;
    const phase = ['AKT-3', 'RFN300', 'RFN150'].includes(code) ? 'continuation' : 'intensive';
    const r = rec(p, phase === 'continuation' && code !== 'AKT-3' ? { dst: { inh: 'S', rmp: 'S' } } : {});
    const ph = r.phases.find((x) => x.id === phase), comps = E.FDC_PRODUCTS[code].components;
    const rest = ph.drugs.filter((x) => x.role === 'core' && !comps[x.drug]).map(E.rxItemFromDose);
    for (const t of [f.tablets, f.altTablets].filter(Boolean)) {
      const dz = phase === 'continuation' && code !== 'AKT-3' ? { dst: { inh: 'S', rmp: 'S' } } : {};
      const fa = aud(p, dz, { phaseId: phase, plannedTotalMonths: 6, items: [{ code, tablets: t }, ...rest] });
      const sa = aud(p, dz, { phaseId: phase, plannedTotalMonths: 6, items: [...Object.entries(comps).map(([d, mg]) => ({ code: d, doseMg: mg * t })), ...rest] });
      const tag = `${code}×${t} @${w}kg FDC=${fa.verdict} 單方=${sa.verdict} ${JSON.stringify(dangers(sa))}`;
      // 唯一例外：表列顆數而成分高於單方最大劑量（指引表 6-2 與表 6-1 之不一致，如 Rifater 之 INH）——複方為符合＋提示，單方則超過最大劑量
      const overByTable = t === f.tablets && dangers(sa).length > 0 && sa.findings.filter((x) => x.level === 'danger').every((x) => x.code === 'DOSE_OVER_MAX') && fa.findings.some((x) => x.code === 'FDC_BAND_NOTE');
      if (!overByTable) { assert.ok(Math.abs(RANK[fa.verdict] - RANK[sa.verdict]) <= 1, tag); assert.ok(!(fa.verdict === 'pass' && sa.verdict === 'fail'), tag); }
      n++;
    }
  }
  assert.ok(n > 200, String(n));
  // Rifater 表列顆數：符合並附提示
  const rf = aud({ ageYears: 40, weightKg: 52, sex: 'M' }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: [{ code: 'RFT', tablets: 5 }, { code: 'EMB', doseMg: 800 }] });
  assert.equal(rf.verdict, 'pass'); assert.equal(rf.findings.find((x) => x.code === 'FDC_BAND_NOTE').level, 'info');
});

test('Maj5 重新給藥：依 ART 決定 rifamycin；處方為 rifabutin 時重新給 rifabutin；說明由實際步驟產生', () => {
  const R = (x) => E.rechallengeSchedule({ type: 'hepatitis', startDate: '2026-01-01', ...x });
  const rpv = R({ patient: { ...A, hiv: { positive: true, art: 'rpv' } } });
  assert.equal(rpv.rifamycin, 'RFB'); assert.ok(!rpv.steps.some((s) => s.drug === 'RMP')); assert.deepEqual(rpv.steps.filter((s) => s.drug === 'RFB').map((s) => s.doseMg), [75, 150, 300]);
  const al = rpv.alerts.find((a) => a.code === 'RECH_RFB'); assert.equal(al.source, 'TOOL'); assert.ok(al.detail.includes('本工具之調整')); assert.equal(rpv.expertConsult, true); assert.ok(rpv.trace.some((t) => t.ruleId === 'RECH-RFB'));
  assert.ok(rpv.notes.some((n) => n.includes('成功重新使用 INH 及 rifabutin')) && !rpv.notes.join('').includes('INH 及 RMP'));
  const drv = R({ patient: { ...A, hiv: { positive: true, art: 'drv_cobi' } } });
  assert.equal(drv.rifamycin, null); assert.ok(!drv.steps.some((s) => ['RMP', 'RFB'].includes(s.drug))); assert.equal(drv.alerts.find((a) => a.code === 'RECH_ART_NO_RIFAMYCIN').level, 'danger'); assert.ok(!drv.notes.join('').includes('RMP 之後'));
  const pi = R({ patient: { ...A, hiv: { positive: true, art: 'pi_ritonavir' } } }); assert.deepEqual(pi.steps.filter((s) => s.drug === 'RFB').map((s) => s.doseMg), [75, 150, 150]);
  const own = R({ patient: A, drugs: ['INH', 'RFB', 'EMB', 'PZA'] }); assert.equal(own.rifamycin, 'RFB'); assert.ok(own.steps.some((s) => s.drug === 'RFB')); assert.ok(own.notes.some((n) => n.includes('rifabutin')));
  const std = R({ patient: A }); assert.equal(std.rifamycin, 'RMP'); assert.deepEqual(std.alerts.map((a) => a.code), []); assert.ok(std.notes.some((n) => n.includes('成功重新使用 INH 及 RMP')));
  assert.deepEqual(E.rifamycinForArt({ positive: true, art: 'rpv' }), { rmpAllowed: false, rfbAllowed: true, classOnly: false }); assert.deepEqual(E.rifamycinForArt({ positive: true, art: 'bic' }), { rmpAllowed: false, rfbAllowed: false, classOnly: false }); assert.deepEqual(E.rifamycinForArt({ positive: false, art: 'none' }), { rmpAllowed: true, rfbAllowed: true, classOnly: false });
  for (const art of E.ART_VALUES) { const want = E.rifamycinForArt({ positive: true, art }), r = rec({ ...A, hiv: { positive: true, art } }, {}), rc = E.rechallengeSchedule({ type: 'rash', startDate: '2026-01-01', patient: { ...A, hiv: { positive: true, art } } }); assert.equal(rc.rifamycin, want.classOnly ? null : want.rmpAllowed ? 'RMP' : want.rfbAllowed ? 'RFB' : null, art); assert.equal(r.referral === true, want.classOnly || (!want.rmpAllowed && !want.rfbAllowed), art); }
});

test('Maj6／Maj7 不良反應：急性腎功能惡化、尿酸之條件、嚴重度不得輸出「不必停藥」', () => {
  const aki = E.assessAdr({ type: 'uric_acid', uricAcid: 10, aki: true });
  assert.equal(aki.action, 'stop_all'); assert.ok(aki.steps.join('').includes('腎臟科')); assert.ok(!/可給予一般非類固醇|短暫 NSAID 作症狀處理/.test(aki.steps.join(''))); assert.ok(aki.steps.join('').includes('不建議使用非類固醇抗發炎藥物')); assert.equal(aki.alerts[0].level, 'danger');
  const hi = E.assessAdr({ type: 'uric_acid', uricAcid: 14 }); assert.equal(hi.action, 'recheck_after_measures'); assert.deepEqual(hi.needsInput, ['afterHydrationAndDiet']); assert.ok(hi.steps[0].includes('已經攝取足夠水分且接受低普林飲食之後'));
  assert.equal(E.assessAdr({ type: 'uric_acid', uricAcid: 14, afterHydrationAndDiet: true }).action, 'stop_drug'); assert.equal(E.assessAdr({ type: 'uric_acid', uricAcid: 9, arthritis: 'severe' }).action, 'stop_drug'); assert.equal(E.assessAdr({ type: 'uric_acid', uricAcid: 9 }).action, 'continue');
  const nv = E.assessAdr({ type: 'neuropathy', severity: 'severe' }); assert.equal(nv.action, 'stop_suspected'); assert.ok(!/不必停藥/.test(nv.actionLabel)); assert.equal(nv.alerts[0].level, 'danger');
  assert.equal(E.assessAdr({ type: 'neuropathy', severity: 'mild' }).action, 'continue');
  const fl = E.assessAdr({ type: 'flu_like', severity: 'severe' }); assert.equal(fl.action, 'clinical_evaluation'); assert.ok(!/不必停藥/.test(fl.actionLabel));
  // 全面掃描：嚴重等級或帶危險警示之結果，不得有令人安心之行動／文字
  const REASSURE = /^(continue|may_stop)$/;
  for (const type of ['uric_acid', 'renal', 'vision', 'rash', 'gi', 'cytopenia', 'neuropathy', 'flu_like', 'hearing']) for (const severity of ['mild', 'moderate', 'severe']) for (const extra of [{}, { uricAcid: 9 }, { uricAcid: 14 }, { uricAcid: 9, aki: true }, { uricAcid: 14, arthritis: 'severe', afterHydrationAndDiet: true }, { creatinineRise: 0.3 }, { creatinineRise: 0.8 }]) {
    const r = E.assessAdr({ type, severity, ...extra }); if (!r.ok) continue;
    const dangerous = r.alerts.some((a) => a.level === 'danger');
    if (dangerous || (severity === 'severe' && !['uric_acid', 'renal'].includes(type))) { assert.ok(!REASSURE.test(r.action), `${type}/${severity}/${JSON.stringify(extra)} → ${r.action}`); assert.ok(!/不必停藥|不停藥/.test(r.actionLabel), `${type}/${severity}: ${r.actionLabel}`); }
    if (extra.aki && type === 'uric_acid') assert.ok(!r.steps.join('').includes('可給予一般非類固醇'));
  }
});

test('Maj8 LTBI 中斷後接續：需重新評估時行動不得為單純接續；警示排序；未提供最後服藥日', () => {
  const r = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, lastDoseDate: '2026-02-09', resumeDate: '2026-03-12' });
  assert.equal(r.needCxr, true); assert.equal(r.action, 'reevaluate_then_continue'); assert.equal(r.actionAfterEvaluation, 'continue'); assert.ok(r.actionLabel.startsWith('中斷超過 1 個月：先重新評估'));
  assert.equal(r.alerts[0].code, 'LTBI_CXR'); assert.equal(r.alerts[0].level, 'danger'); assert.ok(!r.alerts.some((a) => a.level === 'success'));
  const u = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, resumeDate: '2026-03-12' });
  assert.equal(u.needCxr, 'unknown'); assert.equal(u.alerts.find((a) => a.code === 'LTBI_GAP_UNKNOWN').level, 'warning'); assert.ok(!u.alerts.some((a) => a.level === 'success'));
  const ok = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, lastDoseDate: '2026-02-09', resumeDate: '2026-02-16' });
  assert.equal(ok.action, 'continue'); assert.equal(ok.alerts.find((a) => a.code === 'LTBI_CONTINUE').level, 'info'); assert.ok(ok.alerts.some((a) => a.code === 'RESUME_UNCHECKED')); // 第九輪 n9：未提供病人資料 → 未檢核，不得有成功訊息
  assert.equal(E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 6, lastDoseDate: '2026-02-09', resumeDate: '2026-02-16', patient: A, ctx: C }).alerts.find((a) => a.code === 'LTBI_CONTINUE').level, 'success');
  // 所有匯出函式：alerts 依 danger→warning→info→success 排序（含巢狀）；且皆帶有效 ruleId
  assert.deepEqual(unsorted, {}); assert.deepEqual(alertsWithoutRule, {});
  const ORD = { danger: 0, warning: 1, info: 2, success: 3 };
  const chk = (o, where, seen = new Set()) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (Array.isArray(o.alerts)) { const lv = o.alerts.map((a) => ORD[a.level]); assert.ok(lv.every((v, k) => k === 0 || lv[k - 1] <= v), where + ': ' + o.alerts.map((a) => a.level + ':' + a.code).join(',')); } for (const k of Object.keys(o)) if (k !== 'trace') chk(o[k], where, seen); };
  for (const p of [A, { ageYears: 6, weightKg: 20, renal: 'hemodialysis' }, { ...A, hiv: { positive: true, art: 'pi_ritonavir' }, conditions: { anticoagulant: true } }]) for (const d of [{}, { site: 'cns' }, { dst: { inh: 'R' } }, { history: 'relapse' }, { dst: { rmp: 'R' } }]) { const x = rec(p, d); chk(x, 'rec'); chk(aud(p, d, { items: [{ code: 'INH', doseMg: 900 }, { code: 'RMP', doseMg: 600 }, { code: 'AMK', doseMg: 900 }] }), 'audit'); chk(E.buildSchedule({ startDate: '2026-01-05', regimen: x, selection: { confirmedByExpert: true, choices: { fourth_drug: 'MFX' } } }), 'sched'); chk(E.recommendLtbi(p, C), 'ltbi'); }
  chk(E.sortAlerts([{ level: 'success' }, { level: 'danger' }, { level: 'info' }, { level: 'warning' }]).map((a) => a.level).join(',') === 'danger,warning,info,success' ? {} : { alerts: [{ level: 'info' }, { level: 'danger' }] }, 'sortAlerts');
});

test('Maj9 LTBI 處方建議納入併用藥物之交互作用（與審核共用 comedications()）', () => {
  for (const cond of ['anticoagulant', 'transplant', 'epilepsy', 'methadone']) {
    const p = { ageYears: 60, weightKg: 60, sex: 'M', conditions: { [cond]: true } }, r = E.recommendLtbi(p, C);
    const al = r.alerts.find((a) => a.code === 'LTBI_COMEDICATION'); assert.ok(al && al.level === 'warning' && al.detail.includes('10.2.4'), cond); assert.deepEqual(al.regimenIds, E.RIF_REGIMENS);
    assert.deepEqual(r.recommendedIds, ['6H', '9H'], cond);
    for (const id of E.RIF_REGIMENS) { const g = r.regimens.find((x) => x.id === id); assert.equal(g.comedicationCaution, true); assert.equal(g.preferred, false); assert.ok(g.cautions.join('').includes('併用'));
      const blocked = E.phasesFromLtbiRecommendation(r, id); assert.equal(blocked.ok, false, cond + id); assert.deepEqual(blocked.errors[0].alertCodes, ['COMEDICATION_REVIEW_REQUIRED']); assert.ok(!/[A-Z]{3,}_[A-Z_]{3,}/.test(blocked.errors[0].message));
      assert.equal(E.phasesFromLtbiRecommendation(r, id, { acknowledgedAlerts: ['COMEDICATION_REVIEW_REQUIRED'] }).ok, true); }
    assert.equal(E.phasesFromLtbiRecommendation(r, '9H').ok, true);
    const a = E.auditLtbiPrescription(p, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 120, dot: true });
    assert.equal(a.verdict, 'caution'); assert.ok(codes(a).some((c) => /^COMED_/.test(c)), cond);
  }
  assert.deepEqual(E.comedications(E.normalizePatient({ ...A, conditions: { methadone: true, epilepsy: true } }).patient, { interactingDrugs: true }).map((x) => x.key), ['antiepileptic', 'methadone', 'other']);
  assert.ok(rec({ ...A, conditions: { epilepsy: true } }, {}).alerts.some((a) => a.code === 'COMEDICATION')); assert.ok(codes(aud({ ...A, conditions: { methadone: true } }, {}, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] })).includes('COMED_METHADONE'));
  assert.equal(E.recommendLtbi({ ageYears: 60, weightKg: 60 }, C).regimens.find((x) => x.id === '4R').comedicationCaution, false);
});

test('Maj10 LTBI 腎功能不全之 LFX：僅供參考、不可排程；行事曆名稱不含未排入之藥物', () => {
  const hd = { ageYears: 50, weightKg: 60, renal: 'hemodialysis' }, mdr = { ...C, indexDst: 'mdr' };
  const r = E.recommendLtbi(hd, mdr), g = r.regimens.find((x) => x.id === '6FQ');
  assert.equal(g.drugs[0].drug, 'MFX'); assert.equal(g.altDrug.schedulable, false); assert.equal(g.altDrug.referenceOnly, true); assert.ok(g.altDrug.notes.join('').includes('僅供參考'));
  for (const sel of [{ drug: 'LFX' }, { drug: 'LFX', confirmedByExpert: true, acknowledgedAlerts: ['LTBI_FQ_RENAL', 'EXPERT_CONSULT_REQUIRED'] }]) { const b = E.phasesFromLtbiRecommendation(r, '6FQ', sel); assert.equal(b.ok, false); assert.equal(b.errors[0].code, 'LTBI_DRUG_NOT_SCHEDULABLE'); assert.ok(b.errors[0].message.includes('moxifloxacin')); }
  const ok = E.phasesFromLtbiRecommendation(r, '6FQ', { confirmedByExpert: true }); assert.equal(ok.ok, true);
  const s = E.buildSchedule({ startDate: '2026-01-05', phases: ok }); const ev = E.scheduleToEvents(s, {}).events;
  assert.equal(ev.length, 1); assert.ok(ev[0].title.includes('moxifloxacin') && !/LFX|levofloxacin/.test(ev[0].title + ev[0].description)); assert.ok(ev[0].description.includes('moxifloxacin 400 mg'));
  // 手動（未守門）排程：名稱不含藥名
  const man = E.buildSchedule({ startDate: '2026-01-05', ltbiManual: true, phases: E.phasesFromLtbi('9FQ') });
  for (const e of E.scheduleToEvents(man, {}).events) assert.ok(!/LFX|MFX|INH|RMP|RPT|isoniazid|rifa|floxacin/.test(e.title + e.description), e.title);
  assert.ok(man.phases[0].label.includes('手動排程'));
});

test('其他：背景說明標記、兒童腎功能限定語、表 8-2／13-2、重症肌無力、QTc、確認範圍、註記清理', () => {
  const sw = rec({ ...A, hiv: { positive: true, art: 'rpv' } }, {});
  assert.ok(sw.summary.includes('【說明：指引原文或情境之一般敘述') && sw.summary.includes('實際處方以上列為準')); assert.ok(!/rifampi|RMP/.test(sw.summary.split('【')[0]));
  // 兒童腎功能不全之審核須帶限定語
  const kr = { ageYears: 8, weightKg: 25, renal: 'ccr_lt30' }, rk = rec(kr, {});
  const ak = aud(kr, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: rk.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) });
  assert.ok(ak.verdictQualifier && ak.verdictQualifier.includes('個別化劑量，未能完整檢核')); assert.equal(ak.individualized, true);
  // 表 8-2 與表 13-2
  for (const d of ['CS', 'AMK', 'LZD']) { const c = E.calcDose(d, { ageYears: 6, weightKg: 20 }); assert.equal(c.tableDiscrepancy.used, '表 8-2'); assert.ok(c.notes.some((n) => n.includes('表 13-2'))); assert.equal(E.calcDose(d, A).tableDiscrepancy, undefined); }
  assert.deepEqual(E.calcDose('CS', { ageYears: 6, weightKg: 20 }).rangeMgPerKg, [10, 20]); assert.deepEqual(E.calcDose('AMK', { ageYears: 6, weightKg: 20 }).rangeMgPerKg, [15, 30]);
  // 重症肌無力
  const mg = { ...A, conditions: { myastheniaGravis: true } };
  for (const d of ['LFX', 'MFX']) { const c = E.calcDose(d, mg); assert.ok(c.alerts.some((a) => a.code === 'FQ_MYASTHENIA' && a.level === 'warning' && a.cite.ref === '6.2.1 6-3')); assert.equal(c.contraindicated, false); }
  for (const d of ['SM', 'KM', 'AMK']) assert.equal(E.calcDose(d, mg).contraindicated, true);
  assert.ok(rec(mg, { dst: { inh: 'R', rmp: 'S' } }).alerts.some((a) => a.code === 'FQ_MYASTHENIA'));
  // QTc
  assert.ok(rec(A, { dst: { inh: 'R', rmp: 'S' } }).alerts.some((a) => a.code === 'FQ_QT_MONITOR' && a.ruleId === 'TB-FQ-ECG')); assert.ok(!rec(A, {}).alerts.some((a) => a.code === 'FQ_QT_MONITOR'));
  // 僅未選用之選項有警示時不需確認
  const hd = rec({ ageYears: 6, weightKg: 20, renal: 'hemodialysis' }, { site: 'cns' });
  const need = (sel) => { const x = E.phasesFromRegimen(hd, 'min', sel); return x.ok ? [] : x.errors[0].alertCodes; };
  const withMfx = need({ choices: { fourth_drug: 'MFX' } }), withAmk = need({ choices: { fourth_drug: 'AMK' } });
  assert.ok(!withMfx.includes('PEDS_AG_RENAL')); assert.ok(withAmk.includes('PEDS_AG_RENAL'));
  // TABLE_CONFORMANT_NOTE 不與同藥之危險發現並存
  for (let w = 30; w < 50; w += 2.5) for (const mg of [200, 300, 450, 600]) for (const f of ['daily', 'tiw', 'bid']) { const a = aud({ ageYears: 40, weightKg: w }, {}, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: mg, frequency: f }, { code: 'RMP', doseMg: mg, frequency: f }, { code: 'PZA', doseMg: 1000 }, { code: 'EMB', doseMg: 800 }] }); for (const n of a.findings.filter((x) => x.code === 'TABLE_CONFORMANT_NOTE')) assert.ok(!a.findings.some((x) => x.level === 'danger' && x.drug === n.drug), `${w}/${mg}/${f}/${n.drug}`); }
});
