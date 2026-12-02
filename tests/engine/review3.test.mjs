// 第三輪審查：結構性不變量（I1–I4）與各項回歸測試（輸入取自審查者之重現腳本）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { WEIRD, CALLS, scan } from './robust-helpers.mjs';

const P = { ageYears: 40, weightKg: 60 };
const rec = (p, d) => E.recommendTbRegimen(p, d);
const aud = (p, d, rx) => E.auditTbPrescription(p, d, rx);
const hasA = (r, c) => r.alerts.some((a) => a.code === c);
const codes = (a) => a.findings.map((f) => f.code);
const dangers = (a) => a.findings.filter((f) => f.level === 'danger').map((f) => f.code);
const core = (r) => r.phases.map((ph) => ph.drugs.filter((x) => x.role === 'core').map((x) => x.drug));
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const al = (p, id, items, ctx = C) => E.auditLtbiPrescription(p, ctx, { regimenId: id, items, plannedDoses: E.LTBI_REGIMENS[id].doses, dot: true });

test('C1 Hr-TB 另有一線藥不可使用：依表 5-3 多藥列，不輸出 6 個月處方', () => {
  const t = (d) => rec(P, d);
  const a = t({ dst: { inh: 'R', rmp: 'S' }, intolerant: ['R'] });
  assert.equal(a.category, 'intolerance'); assert.equal(a.referenceCode, '9BEZ'); assert.deepEqual(a.totalMonths, { min: 9, max: 9 }); assert.deepEqual(core(a), [['RFB', 'EMB', 'PZA']]);
  assert.ok(hasA(a, 'HR_TABLE53')); assert.ok(a.trace.some((x) => x.ruleId === 'TB-HR-TABLE53'));
  assert.equal(t({ dst: { inh: 'R', rmp: 'S' }, intolerant: ['R', 'B'] }).referenceCode, '18EZQT(S)');
  assert.equal(t({ dst: { inh: 'R', rmp: 'S' }, intolerant: ['Z'] }).referenceCode, '9REQ(S)');
  assert.equal(t({ dst: { inh: 'R', rmp: 'S' }, intolerant: ['E'] }).referenceCode, '9RZQ');
  assert.equal(t({ dst: { inh: 'R', rmp: 'S', emb: 'R' } }).referenceCode, '9RZQ');
  assert.equal(t({ dst: { inh: 'R', rmp: 'S', pza: 'R' } }).referenceCode, '9REQ(S)');
  assert.equal(t({ dst: { inh: 'R', rmp: 'S', emb: 'R', pza: 'R' } }).referenceCode, '9RQT(S)');
  const unl = t({ dst: { inh: 'R' }, intolerant: ['R', 'Z'] }); assert.equal(unl.referral, true); assert.equal(unl.phases.length, 0);
  // 單純 Hr-TB 仍為 6 (H)REZ+LFX
  assert.equal(t({ dst: { inh: 'R', rmp: 'S' } }).category, 'hr_tb');
  // 審核：短於表 5-3 之療程不符合
  const x = aud(P, { dst: { inh: 'R', rmp: 'S' }, intolerant: ['R'] }, { plannedTotalMonths: 6, items: [{ code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }] });
  assert.equal(x.verdict, 'fail'); assert.ok(dangers(x).includes('DURATION_SHORT')); assert.ok(dangers(x).includes('MISSING_DRUG'));
  const y = aud(P, { dst: { inh: 'R', rmp: 'S' }, intolerant: ['E'] }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }] });
  assert.equal(y.verdict, 'fail'); assert.deepEqual(dangers(y), ['DURATION_SHORT']);
  assert.notEqual(aud(P, { dst: { inh: 'R', rmp: 'S' }, intolerant: ['E'] }, { plannedTotalMonths: 9, items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }] }).verdict, 'fail');
  // INH 抗藥、RMP 未確認而表 5-3 列含 FQ：FQ 受限（不可排程）
  const g = t({ dst: { inh: 'R' }, intolerant: ['E'] });
  assert.ok(hasA(g, 'HR_RMP_UNKNOWN')); assert.ok(g.pendingPrecondition && g.referral && g.referencePhases.some((ph) => ph.drugs.some((q) => q.drug === 'LFX' && q.pendingPrecondition))); // 第八輪 M1
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: g }).ok, false);
});

test('I1／C3／m2 不含 rifamycin 之處方僅限表 5-3 原列；必要擇一無選項即轉介', () => {
  const kid = { ageYears: 10, weightKg: 30, hiv: { positive: true, art: 'pi_ritonavir' } };
  const r = rec(kid, { intolerant: ['B'] });
  assert.equal(r.referral, true); assert.equal(r.phases.length, 0); assert.ok(hasA(r, 'REGIMEN_NOT_APPLICABLE')); assert.ok(!JSON.stringify(r.phases).includes('doseMg'));
  const s = E.buildSchedule({ startDate: '2026-01-05', phases: E.phasesFromRegimen(r, 'min') });
  assert.equal(s.ok, false); assert.equal(s.errors[0].code, 'REGIMEN_NOT_SCHEDULABLE'); assert.equal(s.alerts[0].code, 'NOT_SCHEDULABLE');
  // 表 5-3 原列（無 rifamycin）仍可輸出，且月數為該列之月數
  const row = rec(P, { intolerant: ['R', 'B'], dst: { inh: 'S', rmp: 'S' } });
  assert.equal(row.referral, false); assert.equal(row.tableRow, true); assert.equal(row.referenceCode, '18HEZ'); assert.equal(row.totalMonths.min, 18);
  // m2：16 歲孕婦結核性腦膜炎、FQ 抗藥 → 第四種藥物無任何可用選項
  const m2 = rec({ ageYears: 16, weightKg: 55, sex: 'F', pregnant: true }, { site: 'cns', dst: { fq: 'R' } });
  assert.equal(m2.referral, true); assert.equal(m2.noChoiceAvailable, true); assert.equal(m2.phases.length, 0);
  const a3 = aud({ ageYears: 16, weightKg: 55, sex: 'F', pregnant: true }, { site: 'cns', dst: { fq: 'R' } }, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: 250 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 2000 }], plannedTotalMonths: 12 });
  assert.notEqual(a3.verdict, 'pass'); assert.ok(!dangers(a3).includes('INSUFFICIENT_REGIMEN'));
});

test('I2／C2／M2／m12 排程守門：未明確選擇者不排入；必要擇一/危險警示未處理 → 不可排程', () => {
  // C2：Hr-TB、RMP 未確認 → LFX 不得出現在排程與行事曆
  const hr = rec(P, { dst: { inh: 'R' } });
  const blockedHr = E.phasesFromRegimen(hr, 'min'); // 第四輪 I2′：帶危險警示之處方須逐項確認
  assert.equal(blockedHr.ok, false); assert.equal(blockedHr.errors[0].code, 'DANGER_ALERT_UNACKNOWLEDGED'); assert.deepEqual(blockedHr.errors[0].alertCodes, ['HR_RMP_UNKNOWN', 'EXPERT_CONSULT_REQUIRED']);
  const ph = E.phasesFromRegimen(hr, 'min', { acknowledgedAlerts: hr.scheduling.requiresAcknowledgement });
  assert.equal(ph.ok, true); assert.deepEqual(ph[0].drugs.map((x) => x.drug), ['RMP', 'EMB', 'PZA']);
  assert.ok(ph.excluded.some((x) => x.drug === 'LFX') && ph.excluded.some((x) => x.drug === 'INH'));
  const s = E.buildSchedule({ startDate: '2026-01-05', phases: ph });
  assert.ok(!E.drugsDueOn(s, '2026-01-05').some((x) => x.drug === 'LFX'));
  assert.ok(!/levofloxacin/.test(E.buildIcs({ events: E.scheduleToEvents(s, {}).events }).ics));
  // 即使選擇 LFX，未確認警示前仍不排入；確認後才排入
  assert.equal(E.phasesFromRegimen(hr, 'min', { optional: ['LFX'] }).length, 0); assert.equal(ph.excluded.find((x) => x.drug === 'LFX').gatedBy, E.FQ_GATE);
  // 第五輪 F1：確認警示、選擇或專家確認皆不能排入 LFX；須於輸入中證實 RMP 敏感
  for (const sel of [{ optional: ['LFX'], acknowledgedAlerts: hr.scheduling.requiresAcknowledgement }, { optional: ['LFX'], confirmedByExpert: true }]) assert.ok(!E.phasesFromRegimen(hr, 'min', sel)[0].drugs.some((x) => x.drug === 'LFX'));
  assert.ok(E.phasesFromRegimen(rec(P, { dst: { inh: 'R', rmp: 'S' } }), 'min')[0].drugs.some((x) => x.drug === 'LFX'));
  // 標準處方：選擇性之 EMB（持續期）預設不排入
  const st = rec(P, { dst: { inh: 'S', rmp: 'S' } });
  for (const q of E.phasesFromRegimen(st, 'min')) assert.ok(q.drugs.every((x) => x.role === 'core'));
  // M2：兒童結核性腦膜炎第四種藥物須先選定
  const km = { ageYears: 6, weightKg: 20 }, rm = rec(km, { site: 'cns' });
  const blocked = E.phasesFromRegimen(rm, 'min');
  assert.equal(blocked.length, 0); assert.equal(blocked.ok, false); assert.equal(blocked.errors[0].code, 'CHOICE_REQUIRED'); assert.deepEqual(blocked.errors[0].options, ['LFX', 'MFX', 'AMK', 'TBN']);
  const sb = E.buildSchedule({ startDate: '2026-01-05', phases: blocked }); assert.equal(sb.ok, false); assert.ok(sb.errors[0].message.includes('第四種藥物'));
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: rm }).ok, false);
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: rm, selection: { choices: { fourth_drug: 'XYZ' } } }).errors[0].code, 'INVALID_CHOICE');
  const sel = E.buildSchedule({ startDate: '2026-01-05', regimen: rm, selection: { choices: { fourth_drug: 'AMK' } } });
  assert.equal(sel.ok, true); assert.deepEqual(E.drugsDueOn(sel, '2026-01-05').map((x) => x.drug), ['INH', 'RMP', 'PZA', 'AMK']);
  assert.equal(sel.phases[0].drugSchedules.find((x) => x.drug === 'AMK').administrations, 60); // 第四種藥物使用 2 個月
  assert.ok(sel.trace.concat(E.phasesFromRegimen(rm, 'min', { choices: { fourth_drug: 'AMK' } }).trace).some((t) => t.ruleId === 'SCHED-GATE'));
  // 危險警示之藥物（兒童透析之針劑）須明確確認
  const hd = rec({ ...km, renal: 'hemodialysis' }, { site: 'cns' });
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: hd, selection: { choices: { fourth_drug: 'AMK' } } }).errors[0].code, 'DANGER_ALERT_UNACKNOWLEDGED');
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: hd, selection: { choices: { fourth_drug: 'AMK' }, acknowledgedAlerts: hd.scheduling.requiresAcknowledgement } }).ok, true);
  // 需專家確認之不完整處方
  const inc = rec(P, { dst: { inh: 'R', rmp: 'S', fq: 'R' } });
  assert.ok(inc.scheduling.requiresExpertConfirmation.includes('REGIMEN_INCOMPLETE'));
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: inc }).errors[0].code, 'REQUIRES_EXPERT_CONFIRMATION');
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: inc, selection: { confirmedByExpert: true } }).ok, true);
  // m12＋追加：待定階段不排入；不產生完治時/完治後追蹤
  const rr = rec(P, { history: 'relapse', site: 'cns' });
  const ph2 = E.phasesFromRegimen(rr, 'min', { acknowledgedAlerts: rr.scheduling.requiresAcknowledgement });
  assert.equal(ph2.length, 1); assert.equal(ph2.partial, true); assert.equal(ph2.excluded[0].reason, 'pending_phase');
  const s2 = E.buildSchedule({ startDate: '2026-01-05', phases: ph2 });
  assert.equal(s2.ok, true); assert.equal(s2.endUndefined, true); assert.equal(s2.partial, true); assert.equal(s2.alerts[0].code, 'SCHEDULE_END_UNDEFINED');
  const fu = E.buildFollowUps({ schedule: s2 });
  assert.equal(fu.endUndefined, true); assert.ok(!fu.events.some((e) => /完治/.test(e.label))); assert.ok(!fu.events.some((e) => e.type === 'post'));
  assert.equal(fu.alerts[0].code, 'FOLLOWUP_END_UNDEFINED'); assert.ok(fu.events.some((e) => e.label === '回診決定後續處方' && e.date === s2.endDate));
  const fuStd = E.buildFollowUps({ schedule: E.buildSchedule({ startDate: '2026-01-05', regimen: rec(P, {}) }) });
  assert.equal(fuStd.endUndefined, false); assert.ok(fuStd.events.some((e) => e.label === '完治時驗痰')); assert.ok(fuStd.events.some((e) => e.type === 'post'));
  const ev2 = E.scheduleToEvents(s2, {}); assert.equal(ev2.ok, true); assert.equal(ev2.endUndefined, true); assert.ok(!ev2.events.some((e) => /回診/.test(e.title))); assert.deepEqual(ev2.alerts, []); assert.equal(s2.alerts.filter((a) => a.code === 'SCHEDULE_END_UNDEFINED').length, 1); // 第四輪 (a)／第六輪 n5：回診事件僅由 buildFollowUps 產生一次
});

test('I3／M3／m7 審核不得比處方建議寬鬆；引擎建議之各擇一選項不得判為不符合', () => {
  const kid = { ageYears: 6, weightKg: 20 };
  const r = rec(kid, { site: 'cns' });
  const base = r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose);
  for (const o of r.phases[0].choices[0].options) {
    assert.equal(o.onlyFirstMonths, 2);
    const a = aud(kid, { site: 'cns' }, { phaseId: 'intensive', plannedTotalMonths: 12, items: [...base, E.rxItemFromDose(o)] });
    assert.notEqual(a.verdict, 'fail', o.drug + JSON.stringify(dangers(a)));
  }
  const amk = r.phases[0].choices[0].options.find((o) => o.drug === 'AMK');
  assert.ok(amk.cumulativeDoseG.max <= 120);
  const a = aud(kid, { site: 'cns' }, { phaseId: 'intensive', plannedTotalMonths: 12, items: [{ code: 'INH', doseMg: 200 }, { code: 'RMP', doseMg: 300 }, { code: 'PZA', doseMg: 750 }, { code: 'AMK', doseMg: amk.doseMg, frequency: amk.frequency }] });
  const cum = a.findings.find((f) => f.code === 'AG_CUMULATIVE'); assert.equal(cum.level, 'info'); assert.ok(cum.detail.includes('2 個月'));
  // m7：AKT-4 ×5（≥71 kg，成分高於單方最大劑量）與處方建議端同為 warning
  const fd = E.fdcDose('AKT-4', { ageYears: 40, weightKg: 75 });
  const lvl = fd.alerts.find((x) => x.code === 'FDC_BAND_OUTRANGE').level;
  const fa = aud({ ageYears: 40, weightKg: 75 }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: [{ code: 'AKT-4', tablets: fd.tablets }] });
  assert.equal(fa.findings.find((f) => f.code === 'FDC_BAND_NOTE').level, lvl); assert.equal(fa.verdict, lvl === 'warning' ? 'caution' : 'pass');
});

test('I4／M1 腎功能規則適用於所有年齡', () => {
  for (const renal of ['ccr_lt30', 'hemodialysis']) {
    const kid = { ageYears: 6, weightKg: 20, renal };
    for (const d of ['SM', 'KM', 'AMK']) { const x = E.calcDose(d, kid); assert.equal(x.frequency, 'biw_tiw'); assert.equal(x.individualize, true); assert.equal(x.alerts.find((q) => q.code === 'PEDS_AG_RENAL').level, 'danger'); }
    const cs = E.calcDose('CS', kid); assert.equal(cs.individualize, true); assert.equal(cs.alerts.find((q) => q.code === 'PEDS_RENAL').level, 'danger'); assert.ok(cs.trace.some((t) => t.ruleId === 'DOSE-PEDS-RENAL'));
    for (const d of ['LFX', 'RFB', 'EMB', 'PZA']) assert.ok(E.calcDose(d, kid).alerts.some((q) => q.code === 'PEDS_RENAL'), d);
    assert.equal(E.calcDose('PAS', kid).alerts.find((q) => q.code === 'PAS_RENAL').level, 'danger'); assert.equal(E.calcDose('LFX', kid).alerts.find((q) => q.code === 'PEDS_RENAL').level, 'danger');
    for (const d of ['INH', 'RMP', 'MFX', 'TBN', 'LZD']) assert.ok(!E.calcDose(d, kid).alerts.some((q) => q.code === 'PEDS_RENAL'), d);
    const r = rec(kid, { site: 'cns' });
    const amk = r.phases[0].choices[0].options.find((o) => o.drug === 'AMK');
    assert.equal(amk.frequency, 'biw_tiw'); assert.equal(amk.gatedBy, 'PEDS_AG_RENAL'); assert.ok(hasA(r, 'PEDS_AG_RENAL'));
  }
  assert.equal(E.calcDose('AMK', { ageYears: 6, weightKg: 20 }).frequency, 'daily');
  const hd = { ageYears: 10, weightKg: 30, renal: 'hemodialysis' };
  const a = aud(hd, { site: 'cns' }, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 450 }, { code: 'PZA', doseMg: 1000, frequency: 'tiw' }, { code: 'AMK', doseMg: 900 }], plannedTotalMonths: 12, injectableMonths: 2 });
  assert.equal(a.verdict, 'fail'); assert.ok(a.findings.some((f) => f.code === 'FREQ_MISMATCH' && f.drug === 'AMK' && f.level === 'danger'));
  const h = rec({ ageYears: 12, weightKg: 40, renal: 'hemodialysis' }, { intolerant: ['H'] });
  assert.equal(h.phases[0].drugs.find((x) => x.drug === 'SM').frequency, 'biw_tiw'); assert.ok(hasA(h, 'PEDS_AG_RENAL'));
  assert.ok(E.RENAL_ADJUSTED.includes('SM') && E.RULES['DOSE-PEDS-RENAL'].source === 'TOOL');
});

test('M4／M5／追加(2) LTBI 審核：分級劑量、腎功能 LFX、處方不適用時不產生誤導之劑量發現', () => {
  const v = (a) => a.verdict;
  assert.equal(v(al({ ageYears: 8, weightKg: 20 }, '3HP', [{ code: 'INH', doseMg: 900, frequency: 'weekly' }, { code: 'RPT', doseMg: 450, frequency: 'weekly' }])), 'fail');
  assert.equal(v(al({ ageYears: 3, weightKg: 12 }, '3HP', [{ code: 'INH', doseMg: 300, frequency: 'weekly' }, { code: 'RPT', doseMg: 900, frequency: 'weekly' }])), 'fail');
  const b = al({ ageYears: 40, weightKg: 40 }, '3HP', [{ code: 'INH', doseMg: 900, frequency: 'weekly' }, { code: 'RPT', doseMg: 900, frequency: 'weekly' }]);
  assert.equal(v(b), 'fail'); assert.deepEqual(b.findings.filter((f) => f.level === 'danger').map((f) => f.drug).sort(), ['INH', 'RPT']);
  assert.equal(v(al({ ageYears: 40, weightKg: 30 }, '1HP', [{ code: 'INH', doseMg: 300 }, { code: 'RPT', doseMg: 600 }])), 'fail');
  const hdp = { ageYears: 40, weightKg: 60, renal: 'hemodialysis' }, mdr = { ...C, indexDst: 'mdr' };
  const hi = al(hdp, '6FQ', [{ code: 'LFX', doseMg: 1500 }], mdr); assert.equal(v(hi), 'fail'); assert.ok(codes(hi).includes('LTBI_DOSE_OVER_MAX'));
  assert.equal(v(al(hdp, '6FQ', [{ code: 'LFX', doseMg: 250 }], mdr)), 'fail'); // 第四輪 M5：低於範圍
  const ch = al({ ageYears: 2, weightKg: 14, renal: 'hemodialysis' }, '6FQ', [{ code: 'LFX', doseMg: 1000 }], mdr); assert.equal(v(ch), 'fail');
  assert.equal(v(al({ ageYears: 2, weightKg: 14, renal: 'hemodialysis' }, '6FQ', [{ code: 'LFX', doseMg: 400 }], mdr)), 'fail'); // 28.6 mg/kg > 20×1.25
  // 追加 (2)：12 個月大、10 kg 開立 3HP（不適用）→ 僅回報不適用與替代處方，不以其他處方之劑量比對
  const inel = al({ ageMonths: 12, weightKg: 10 }, '3HP', [{ code: 'INH', doseMg: 250, frequency: 'weekly' }, { code: 'RPT', doseMg: 300, frequency: 'weekly' }]);
  assert.equal(v(inel), 'fail'); assert.deepEqual(dangers(inel), ['LTBI_INELIGIBLE']);
  assert.ok(!codes(inel).some((c) => /DOSE_|FREQ/.test(c))); assert.ok(inel.expected.eligibleAlternatives.length > 0);
  assert.ok(inel.findings.filter((f) => f.code === 'ITEM_NOT_CHECKED').every((f) => f.detail.includes('不適用')));
});

test('M6 需轉介之情境：仍檢核最低有效藥物數；RR 審核不將未證實敏感之 INH 計為有效', () => {
  const a = aud(P, { intolerant: ['H', 'R', 'E'] }, { items: [{ code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }], plannedTotalMonths: 6 });
  assert.equal(a.verdict, 'fail'); assert.ok(dangers(a).includes('INSUFFICIENT_REGIMEN')); assert.ok(a.verdictQualifier.includes('需專家/TMTC'));
  assert.equal(aud(P, { intolerant: ['H', 'R', 'E'] }, { items: [{ code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'KM', doseMg: 900 }], plannedTotalMonths: 6, injectableMonths: 2 }).verdict, 'caution');
  assert.equal(aud({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true }, { intolerant: ['H'] }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }], plannedTotalMonths: 6 }).verdict, 'fail');
  assert.equal(aud({ ageYears: 3, weightKg: 14 }, { intolerant: ['H'] }, { items: [{ code: 'RMP', doseMg: 225 }, { code: 'PZA', doseMg: 500 }], plannedTotalMonths: 6 }).verdict, 'fail');
  const c = aud({ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['Z'] }, { items: [{ code: 'INH', doseMg: 200 }, { code: 'RMP', doseMg: 300 }], plannedTotalMonths: 6 });
  assert.equal(c.verdict, 'fail'); assert.ok(c.findings.find((f) => f.code === 'INSUFFICIENT_REGIMEN').title.includes('4'));
  assert.equal(c.findings.find((f) => f.code === 'INSUFFICIENT_REGIMEN').source, 'TOOL');
  for (const items of [[{ code: 'INH', doseMg: 300 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LZD', doseMg: 600 }], [{ code: 'INH', doseMg: 300 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'SM', doseMg: 900 }]]) {
    const x = aud(P, { dst: { rmp: 'R' } }, { items }); assert.equal(x.verdict, 'fail'); assert.ok(dangers(x).includes('INSUFFICIENT_DR_REGIMEN')); assert.ok(codes(x).includes('DR_AUDIT_SCOPE'));
  }
  const ok4 = aud(P, { dst: { rmp: 'R', inh: 'S' } }, { items: [{ code: 'INH', doseMg: 300 }, { code: 'LFX', doseMg: 750 }, { code: 'LZD', doseMg: 600 }, { code: 'CS', doseMg: 750, frequency: 'bid_tid' }] });
  assert.ok(!dangers(ok4).includes('INSUFFICIENT_DR_REGIMEN')); assert.notEqual(ok4.verdict, 'pass');
});

test('m1／m4／m5／m6／m8／m3／m10 次要項目', () => {
  const rn = { ageYears: 40, weightKg: 60, renal: 'ccr_lt30' };
  assert.equal(E.checkDoseAgainstRange('TBN', 500, rn, {}).status, 'ok'); assert.equal(E.checkDoseAgainstRange('TBN', 750, rn, {}).status, 'ok');
  assert.equal(E.checkDoseAgainstRange('PAS', 8000, { ageYears: 40, weightKg: 70, renal: 'ccr_lt30' }, {}).status, 'ok'); assert.equal(E.checkDoseAgainstRange('PAS', 12000, { ageYears: 40, weightKg: 70, renal: 'ccr_lt30' }, {}).status, 'ok');
  // m4
  const items = [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }];
  const a = aud(P, {}, { items, plannedTotalMonths: 6 });
  assert.equal(a.phaseAssumed, true); assert.ok(a.verdictQualifier.includes('治療階段未指定，以加強期')); assert.ok(codes(a).includes('PHASE_NOT_SPECIFIED'));
  assert.equal(aud(P, {}, { items, plannedTotalMonths: 6, phaseId: 'intensive' }).verdictQualifier, null);
  assert.equal(aud(P, {}, { items, plannedTotalMonths: 6, monthOfTreatment: 1 }).phaseAssumed, false);
  // m5：Hr-TB 高劑量 INH（10–15 mg/kg）
  const hrx = (inh) => aud(P, { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'INH', doseMg: inh }] });
  const h = hrx(900); assert.equal(h.verdict, 'caution'); const f = h.findings.find((x) => x.code === 'HIGH_DOSE_INH_HR'); assert.ok(f.detail.includes('肝毒性')); assert.equal(f.ruleId, 'AUD-HR-HIGH-INH');
  assert.equal(hrx(600).verdict, 'caution'); assert.equal(hrx(1200).verdict, 'fail');
  assert.equal(aud(P, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: [{ code: 'INH', doseMg: 900 }, ...items.slice(1)] }).verdict, 'fail'); // 非 Hr-TB 不適用
  // m6
  assert.equal(E.checkDoseAgainstRange('LFX', 1000, { ageYears: 40, weightKg: 47.5 }, {}).status, 'very_high');
  assert.equal(aud({ ageYears: 40, weightKg: 47.5 }, { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 450 }, { code: 'EMB', doseMg: 800 }, { code: 'PZA', doseMg: 1000 }, { code: 'LFX', doseMg: 1000 }] }).verdict, 'fail');
  assert.equal(E.checkDoseAgainstRange('LFX', 1000, P, {}).status, 'high');
  // m8：prothionamide → pyridoxine「建議」
  const t = rec(P, { intolerant: ['R', 'B'], dst: { inh: 'R', rmp: 'S' } });
  assert.ok(t.phases[0].drugs.some((x) => x.drug === 'TBN')); assert.equal(t.adjuncts.find((x) => x.id === 'pyridoxine').strength, 'recommended');
  assert.equal(rec({ ...P, conditions: { uremia: true } }, {}).adjuncts.find((x) => x.id === 'pyridoxine').strength, 'recommended');
  assert.equal(rec({ ...P, renal: 'ccr_lt30' }, {}).adjuncts.find((x) => x.id === 'pyridoxine').strength, 'should');
  // m3：複方之補充單方取自同階段之藥物列
  for (const w of [38, 45, 52, 60, 75]) for (const renal of ['normal', 'ccr_lt30']) {
    const r = rec({ ageYears: 40, weightKg: w, renal }, {});
    for (const ph of r.phases) for (const o of ph.fdcOptions) for (const c of o.complements || []) { const line = ph.drugs.find((x) => x.drug === c.drug); assert.equal(c.doseMg, line.doseMg); assert.equal(c.frequency, line.frequency); }
  }
  // m9：Hr-TB 標題／摘要反映實際處方
  const hb = rec({ ...P, hiv: { positive: true, art: 'pi_ritonavir' } }, { dst: { inh: 'R', rmp: 'S' } });
  assert.ok(hb.prescriptionText.includes('rifabutin') && !hb.prescriptionText.includes('rifampi') && hb.title.includes(hb.regimenCode)); assert.ok(hb.summary.includes('9 個月') && hb.summary.startsWith('處方：全程 9 個月：rifabutin'));
  assert.ok(rec(P, { dst: { inh: 'R', rmp: 'S' } }).background.startsWith('建議 6 個月'));
  // m10
  for (const id of ['SCHED-INTERRUPTION', 'SCHED-DRUG-DAYS', 'DOSE-LFX', 'LTBI-HIV-9H-CD4', 'TB-EMB-VISION-RISK', 'TB-OCP', 'FDC-UNSUIT-RENAL', 'TB-PEDS-RETREAT', 'TB-DST-TABLE53', 'DOSE-ADULT-LOWWT', 'TB-HR-TABLE53', 'SCHED-GATE', 'SCHED-PENDING', 'AUD-REFERRAL-MIN-DRUGS', 'AUD-PHASE-ASSUMED']) { assert.equal(E.RULES[id].source, 'TOOL', id); assert.equal(E.RULES[id].cite.tool, true); }
});

test('追加(1) 每個審核發現之 source／cite 與其規則一致', () => {
  const seen = new Set();
  const check = (a) => { if (!a.ok) return; for (const f of a.findings) { assert.ok('ruleId' in f); if (f.ruleId) { seen.add(f.ruleId); assert.equal(f.source, E.RULES[f.ruleId].source, `${f.code} ↔ ${f.ruleId}`); assert.ok(f.cite, f.code); if (f.source === 'TOOL') assert.equal(f.cite.tool, true, f.code); } } };
  for (const id of Object.values(E.FINDING_RULE)) assert.ok(E.RULES[id], id);
  const pts = [P, { ageYears: 40, weightKg: 40 }, { ageYears: 6, weightKg: 20 }, { ageYears: 40, weightKg: 60, renal: 'hemodialysis' }, { ageYears: 30, weightKg: 60, sex: 'F', pregnant: true }, { ageYears: 2, weightKg: 12 }];
  const rxs = [[['INH', 300], ['RMP', 600], ['RFB', 300], ['PZA', 2000], ['EMB', 800]], [['INH', 100], ['RMP', 300]], [['INH', 900], ['RMP', 1200], ['PZA', 3000], ['EMB', 2500], ['SM', 1000]], [['LFX', 750], ['MFX', 400], ['KM', 900], ['AMK', 900], ['TBN', 750]], [['INH', 300]]];
  for (const p of pts) for (const d of [{}, { dst: { inh: 'R' } }, { dst: { rmp: 'R' } }, { intolerant: ['H', 'R', 'E'] }, { site: 'cns' }]) for (const rx of rxs) {
    check(aud(p, d, { items: rx.map(([code, doseMg]) => ({ code, doseMg })), pyridoxine: false }));
    check(aud(p, d, { items: [{ code: 'AKT-4', tablets: 5 }, { code: 'INH', doseMg: 300, frequency: 'tiw' }], plannedTotalMonths: 3, monthOfTreatment: 5 }));
  }
  for (const p of pts) for (const id of Object.keys(E.LTBI_REGIMENS)) for (const mg of [50, 300, 900, 2000]) check(E.auditLtbiPrescription(p, C, { regimenId: id, items: [{ code: 'INH', doseMg: mg }, { code: 'RPT', doseMg: mg, frequency: 'weekly' }, { code: 'RMP', doseMg: mg }, { code: 'LFX', doseMg: mg }], plannedDoses: 5, dot: false }));
  const dv = aud({ ageYears: 40, weightKg: 40 }, {}, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'RFB', doseMg: 300 }, { code: 'PZA', doseMg: 2000 }, { code: 'EMB', doseMg: 800 }] });
  for (const c of ['DOSE_VERY_HIGH', 'DUPLICATE_CLASS']) { const f = dv.findings.find((x) => x.code === c); assert.equal(f.source, 'TOOL'); assert.equal(f.cite.label, '本工具慣例'); assert.ok(f.guidelineCite && f.guidelineCite.chapter); }
  assert.ok(seen.size >= 25, String(seen.size));
});

test('m11 強健性：所有匯出函式 × 怪異輸入 → 不丟例外，輸出字串不含 undefined/NaN/null/[object/function/Infinity', () => {
  const bad = [];
  for (const [name, fn] of Object.entries(CALLS)) for (const v of WEIRD) {
    const tag = `${name}(${typeof v === 'string' ? v.slice(0, 14) : v && typeof v === 'object' ? (Array.isArray(v) ? 'array' : 'object') : String(v)})`;
    let res;
    try { res = fn(v); } catch (e) { bad.push(`${tag} THROW ${e.message}`); continue; }
    const out = []; scan(res, name, out);
    const keep = name === 'dates' || name === 'misc' ? out.filter((x) => x.includes(': ')) : out; // 日期/查表工具可回傳 null/NaN，但不得輸出污染之字串
    if (keep.length) bad.push(`${tag} ${keep[0]}`);
  }
  assert.deepEqual(bad.slice(0, 10), []);
  // 審查者列舉之個案
  for (const id of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
    assert.equal(E.calcDose(id, P).ok, false); assert.equal(E.fdcDose(id, P).ok, false);
    assert.equal(E.auditLtbiPrescription(P, { activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: id, items: [{ code: 'INH', doseMg: 300 }] }).ok, false);
    assert.equal(E.ltbiResume({ regimenId: id, startDate: '2026-01-01', dosesTaken: 3, resumeDate: '2026-02-01' }).ok, false);
    assert.equal(E.ltbiSwitch({ fromId: '3HP', toId: id, dosesTaken: 3 }).ok, false);
    assert.equal(E.auditTbPrescription(P, {}, { items: [{ code: id, doseMg: 300 }, { code: 'RMP', doseMg: 600 }] }).ok, false);
    assert.equal(E.phasesFromLtbi(id).length, 0);
    assert.equal(E.recommendTbRegimen(P, { site: id, history: id }).ok, false);
  }
  assert.equal(E.addMonths('2026-01-31', 2 ** 53), null); assert.deepEqual(E.parseIcs(Object.create(null)), []);
  assert.equal(E.buildFollowUps({ startDate: '2026-01-01', endDate: '2026-07-01', ltbiRegimenId: {} }).ok, false);
});

test('規則涵蓋：第三輪新增規則皆可觸發', () => {
  const r = rec({ ageYears: 30, weightKg: 60, sex: 'F', breastfeeding: true }, { dst: { inh: 'R', rmp: 'S' } });
  assert.ok(r.trace.some((t) => t.ruleId === 'TB-BREASTFEED-FQ'));
  const a = aud({ ageYears: 30, weightKg: 60, sex: 'F', breastfeeding: true }, { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) });
  assert.ok(a.trace.some((t) => t.ruleId === 'AUD-BREASTFEED-FQ'));
  const k = aud({ ageYears: 6, weightKg: 20 }, { site: 'cns' }, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: 200 }, { code: 'RMP', doseMg: 300 }, { code: 'PZA', doseMg: 750 }] });
  assert.ok(k.trace.some((t) => t.ruleId === 'AUD-CHOICE-GROUP')); assert.ok(dangers(k).includes('MISSING_CHOICE_DRUG'));
});
