// 第四輪審查：I2′（危險警示一律須確認＋行事曆重現給藥方式）、I3′（審核依事實而非路徑）、I4′（腎功能原則一致）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import alertsWithoutRule from './alert-scan.mjs';

const A = { ageYears: 40, weightKg: 60 };
const rec = (p, d) => E.recommendTbRegimen(p, d);
const aud = (p, d, rx) => E.auditTbPrescription(p, d, rx);
const codes = (a) => a.findings.map((f) => f.code);
const dangers = (a) => a.findings.filter((f) => f.level === 'danger').map((f) => f.code);
const C = { indexDst: 'mdr', activeTbExcluded: true, cxrWithinMonth: true };
const al = (p, id, items, ctx = C) => E.auditLtbiPrescription(p, ctx, { regimenId: id, items, plannedDoses: E.LTBI_REGIMENS[id].doses, dot: true });

test('M1 Hr-TB、RMP 未確認（表 5-3 路徑）：FQ 一律不符合；未開立受限之 FQ 不列為缺少', () => {
  for (const d of [{ dst: { inh: 'R' }, intolerant: ['Z'] }, { dst: { inh: 'R', pza: 'R' } }, { dst: { inh: 'R' }, intolerant: ['E'] }]) {
    // 第八輪 M1：表 5-3 之列含前提未滿足之 FQ → 不輸出可排程之處方（pendingPrecondition）；審核以同一最低藥物數判定
    const r = rec(A, d); assert.equal(r.referral, true); assert.ok(r.pendingPrecondition && r.referencePhases[0].drugs.some((x) => x.drug === 'LFX' && x.pendingPrecondition));
    const core = r.referencePhases[0].drugs.filter((x) => x.role === 'core').map((x) => E.rxItemFromDose(E.calcDose(x.drug, A)));
    const full = aud(A, d, { phaseId: 'intensive', plannedTotalMonths: 9, injectableMonths: 2, items: core });
    assert.equal(full.verdict, 'fail'); assert.ok(dangers(full).includes('FQ_BEFORE_RR_EXCLUDED'));
    const rest = core.filter((x) => x.code !== 'LFX');
    const noFq = aud(A, d, { phaseId: 'intensive', plannedTotalMonths: 9, injectableMonths: 2, items: rest });
    assert.equal(dangers(noFq).includes('INSUFFICIENT_REGIMEN'), rest.length < 3, JSON.stringify(d)); assert.ok(!codes(noFq).includes('MISSING_DRUG'));
  }
  { // 未開立受限之 FQ 不列為缺少：處方仍可排程之情境（治療中才得知、高風險——R、E、Z 仍足）
    const d = { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true, hrHighRisk: true }, r = rec(A, d), core = r.phases[0].drugs.filter((x) => x.role === 'core');
    const noFq = aud(A, d, { phaseId: 'full', plannedTotalMonths: 6, items: core.filter((x) => x.drug !== 'LFX').map(E.rxItemFromDose) });
    assert.equal(noFq.verdict, 'caution'); assert.ok(!codes(noFq).includes('MISSING_DRUG'));
    const g = noFq.findings.find((f) => f.code === 'DRUG_PENDING_GATE'); assert.ok(g.detail.includes('排除 RMP 抗藥')); assert.equal(g.ruleId, 'AUD-GATED-PENDING');
  }
  const b = aud(A, { dst: { inh: 'R' }, intolerant: ['R'] }, { plannedTotalMonths: 9, injectableMonths: 2, items: [...rec(A, { dst: { inh: 'R' }, intolerant: ['R'] }).phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose), { code: 'LFX', doseMg: 750 }] });
  assert.equal(b.verdict, 'fail'); assert.ok(dangers(b).includes('FQ_BEFORE_RR_EXCLUDED'));
  // RMP 已確認敏感者不觸發
  assert.ok(!codes(aud(A, { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }] })).includes('FQ_BEFORE_RR_EXCLUDED'));
});

test('M2／I2′ 行事曆完整重現給藥方式（每次劑量 × 每日次數）', () => {
  const kid = { ageYears: 3, weightKg: 13 }, r = rec(kid, { site: 'cns' });
  const lfx = r.phases[0].choices[0].options.find((o) => o.drug === 'LFX');
  assert.equal(lfx.perDose, true); assert.equal(lfx.frequency, 'bid');
  const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { choices: { fourth_drug: 'LFX' }, acknowledgedAlerts: r.scheduling.requiresAcknowledgement } });
  assert.equal(s.ok, true);
  const due = E.drugsDueOn(s, '2026-01-05').find((x) => x.drug === 'LFX');
  assert.equal(due.perDose, true); assert.equal(due.timesPerDay, 2); assert.equal(due.doseMg, lfx.doseMg); assert.equal(due.dailyTotalMg, lfx.doseMg * 2); assert.equal(due.dosingFrequency, 'bid');
  const txt = `levofloxacin 每次 ${lfx.doseMg} mg，每日 2 次（每日共 ${lfx.doseMg * 2} mg）`;
  assert.ok(E.scheduleToEvents(s, {}).events.some((e) => e.description.includes(txt)));
  assert.ok(E.buildIcs({ events: E.scheduleToEvents(s, {}).events }).ics.replace(/\r\n /g, '').includes(`每次 ${lfx.doseMg} mg`));
  // 以 phaseId 指定擇一仍可用；choiceId 穩定
  assert.equal(r.scheduling.requiresChoice[0].choiceId, 'fourth_drug'); assert.equal(r.phases[0].choices[0].id, 'fourth_drug');
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { choices: { intensive: 'LFX' }, acknowledgedAlerts: r.scheduling.requiresAcknowledgement } }).ok, true);
  const e0 = E.phasesFromRegimen(r, 'min', { acknowledgedAlerts: r.scheduling.requiresAcknowledgement }).errors[0]; assert.equal(e0.choiceId, 'fourth_drug'); assert.equal(e0.phaseId, 'intensive');
  // 分次服用之每日總量
  const cs = E.buildSchedule({ startDate: '2026-01-05', phases: [{ id: 'a', label: 'a', doses: 5, drugs: [{ drug: 'CS', name: 'cycloserine', doseMg: 500, frequency: 'bid' }] }] }).phases[0].drugSchedules[0];
  assert.equal(cs.timesPerDay, null); assert.equal(cs.divided, true); assert.equal(cs.dailyTotalMg, 500); assert.equal(cs.doseText, '每日共 500 mg（分 2 次服用）');
});

test('M7／m4／I2′ 帶任何危險警示之處方：未逐項確認不可排程', () => {
  for (const art of ['pi_or_cobi', 'insti', 'nnrti', 'other']) { const r = rec({ ...A, hiv: { positive: true, art } }, {}); assert.equal(r.pendingPrecondition.kind, 'art_agent_specified', art); for (const sel of [undefined, { confirmedByExpert: true, acknowledgedAlerts: r.alerts.map((a) => a.code) }]) { const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: sel }); assert.equal(s.ok, false); assert.equal(s.errors[0].code, 'REGIMEN_NOT_SCHEDULABLE'); } } // 第九輪 n1：僅輸入 ART 類別 → 前提（不可以確認略過）
  for (const art of ['pi_ritonavir']) {
    const r = rec({ ...A, hiv: { positive: true, art } }, {});
    assert.ok(r.scheduling.requiresAcknowledgement.length > 0, art);
    const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r });
    assert.equal(s.ok, false); assert.equal(s.errors[0].code, 'DANGER_ALERT_UNACKNOWLEDGED'); assert.deepEqual(s.errors[0].alertCodes, r.scheduling.requiresAcknowledgement);
    assert.equal(s.alerts[0].code, 'NOT_SCHEDULABLE'); assert.equal(s.alerts[0].ruleId, 'SCHED-GATE'); assert.equal(s.alerts[0].source, 'TOOL');
    assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { acknowledgedAlerts: r.scheduling.requiresAcknowledgement } }).ok, true);
    assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { confirmedByExpert: true } }).ok, true);
  }
  const hx = rec(A, { dst: { inh: 'R', rmp: 'S', fq: 'R' } }); // m4：HR_EXTRA「不可直接套用」→ 行為一致
  assert.ok(hx.scheduling.requiresAcknowledgement.includes('HR_EXTRA')); assert.equal(E.phasesFromRegimen(hx).ok, false);
  assert.ok(hx.alerts.find((a) => a.code === 'HR_EXTRA').detail.includes('不允許將其排入行事曆'));
  // 例外：警示完全出自已被排除之藥物（孕婦之 SM 已標示禁忌、不給藥）不需確認
  const preg = rec({ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, { intolerant: ['H'], dst: { inh: 'S', rmp: 'S' } });
  if (!preg.referral) assert.ok(!preg.scheduling.requiresAcknowledgement.includes('AG_CONTRAINDICATED'));
  assert.deepEqual(rec(A, {}).scheduling.requiresAcknowledgement, []); assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: rec(A, {}) }).ok, true);
  // (c) 受限之選擇性藥物於 excluded 帶出原因
  const hr = rec(A, { dst: { inh: 'R' } });
  const ex = E.phasesFromRegimen(hr, 'min', { acknowledgedAlerts: hr.scheduling.requiresAcknowledgement }).excluded.find((x) => x.drug === 'LFX');
  assert.equal(ex.reason, 'precondition'); // 第五輪 F1：有臨床前提之禁止 assert.equal(ex.gatedBy, E.FQ_GATE); assert.equal(ex.optional, true);
});

test('M3／M7／I3′ rifampin 與 ART 禁忌併用：任何建議路徑皆不符合', () => {
  const pi = { ...A, hiv: { positive: true, art: 'drv_cobi' } };
  const x = aud(pi, { intolerant: ['B'] }, { phaseId: 'phase1', plannedTotalMonths: 18, injectableMonths: 2, items: [{ code: 'INH', doseMg: 300 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'SM', doseMg: 900 }, { code: 'RMP', doseMg: 600 }] });
  assert.equal(x.verdict, 'fail'); assert.ok(dangers(x).includes('RMP_WITH_PI'));
  for (const art of ['rpv', 'dor', 'etr', 'bic', 'evg_cobi', 'pi_ritonavir', 'pi_or_cobi', 'drv_cobi']) for (const d of [{}, { intolerant: ['B'] }, { dst: { inh: 'R', rmp: 'S' } }, { dst: { rmp: 'R' } }, { intolerant: ['H', 'R', 'E'] }, { site: 'cns', history: 'relapse' }]) {
    const a = aud({ ...A, hiv: { positive: true, art } }, d, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }], monthOfTreatment: 1 });
    assert.equal(a.verdict, 'fail', art + JSON.stringify(d)); assert.ok(dangers(a).some((c) => c === 'RMP_WITH_PI' || c === 'RMP_ART_CONTRA'), art + JSON.stringify(d));
  }
  for (const art of ['dtg', 'ral', 'efv']) assert.ok(!dangers(aud({ ...A, hiv: { positive: true, art } }, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }], monthOfTreatment: 1 })).some((c) => /RMP_/.test(c)), art);
  assert.equal(E.RULES['AUD-RMP-ART'].source, 'TW');
});

test('M4／m2／m3／RR 有效藥物計數', () => {
  const hd = { ageYears: 45, weightKg: 60, renal: 'hemodialysis' }, rr = { dst: { rmp: 'R' } };
  const base = [{ code: 'LFX', doseMg: 750, frequency: 'tiw' }, { code: 'LZD', doseMg: 600 }, { code: 'INH', doseMg: 300 }];
  for (const cs of [{ code: 'CS', doseMg: 750 }, { code: 'CS', doseMg: 1000 }, { code: 'CS', doseMg: 500, frequency: 'bid' }, { code: 'CS', doseMg: 500 }, { code: 'CS', doseMg: 750, frequency: 'tiw' }]) {
    const a = aud(hd, rr, { items: [...base, cs] }); const f = a.findings.find((q) => q.drug === 'CS' && q.level === 'danger');
    assert.ok(f, JSON.stringify(cs)); assert.equal(f.code, 'DOSE_OVER_MAX'); assert.ok(f.detail.includes('6.2.5 2-5'));
  }
  for (const cs of [{ code: 'CS', doseMg: 250 }, { code: 'CS', doseMg: 500, frequency: 'tiw' }]) assert.ok(!aud(hd, rr, { items: [...base, cs] }).findings.some((q) => q.drug === 'CS' && q.level !== 'info'), JSON.stringify(cs));
  // m2：rifabutin 達分級劑量 2 倍
  for (const w of [26, 29]) assert.equal(E.checkDoseAgainstRange('RFB', 300, { ageYears: 40, weightKg: w }, {}).status, 'very_high');
  assert.equal(E.checkDoseAgainstRange('RFB', 300, { ageYears: 40, weightKg: 40 }, {}).status, 'high'); assert.equal(E.checkDoseAgainstRange('RFB', 150, { ageYears: 40, weightKg: 28 }, {}).status, 'ok');
  // m3：PAS 於嚴重腎功能不全
  for (const p of [hd, { ageYears: 8, weightKg: 25, renal: 'ccr_lt30' }]) { const c = E.calcDose('PAS', p); assert.equal(c.alerts.find((q) => q.code === 'PAS_RENAL').level, 'danger'); assert.equal(c.notRecommendedRenal, true); assert.ok(c.trace.some((t) => t.ruleId === 'DOSE-PAS-RENAL')); }
  const pa = aud(hd, rr, { items: [...base, { code: 'CS', doseMg: 250 }, { code: 'PAS', doseMg: 8000, frequency: 'bid_tid' }] });
  assert.equal(pa.findings.find((f) => f.code === 'NOT_RECOMMENDED_RENAL').level, 'danger'); assert.equal(pa.findings.find((f) => f.code === 'NOT_RECOMMENDED_RENAL').ruleId, 'DOSE-PAS-RENAL');
  assert.ok(!codes(aud(A, rr, { items: [...base, { code: 'PAS', doseMg: 8000, frequency: 'bid_tid' }] })).includes('NOT_RECOMMENDED_RENAL'));
  // RR：未證實敏感之 EMB/PZA 不計為有效
  const e1 = aud(A, rr, { items: [{ code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'LZD', doseMg: 600 }] });
  assert.equal(e1.verdict, 'fail'); const f1 = e1.findings.find((f) => f.code === 'INSUFFICIENT_DR_REGIMEN'); assert.ok(f1.detail.includes('計入：LFX、LZD') && f1.detail.includes('未計入（無藥敏證實敏感）：EMB、PZA')); assert.ok(codes(e1).includes('DR_AUDIT_SCOPE'));
  const e2 = aud(A, { dst: { rmp: 'R', emb: 'S', pza: 'S' } }, { items: [{ code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'LZD', doseMg: 600 }] });
  assert.ok(!dangers(e2).includes('INSUFFICIENT_DR_REGIMEN')); assert.equal(e2.verdict, 'caution'); assert.ok(codes(e2).includes('DR_AUDIT_SCOPE'));
});

test('M5 LTBI 6FQ/9FQ 之 LFX 於腎功能不全：依 6.2.1 3-4，每週 3 次不得判為不符合', () => {
  const hd = { ageYears: 50, weightKg: 60, renal: 'hemodialysis' };
  const r = E.recommendLtbi(hd, C), g = r.regimens.find((x) => x.id === '6FQ');
  assert.equal(g.drugs[0].drug, 'MFX'); assert.equal(g.altDrug.drug, 'LFX'); assert.equal(g.altDrug.frequency, 'tiw'); assert.equal(g.altDrug.doseMg, 750); assert.equal(g.altDrug.individualize, true);
  assert.ok(g.altDrug.notes.join('').includes('無法照表套用')); assert.ok(g.altDrug.alerts.some((a) => a.code === 'LTBI_FQ_RENAL' && a.level === 'danger'));
  const v = (items, p = hd) => al(p, '6FQ', items);
  for (const mg of [750, 1000]) { const a = v([{ code: 'LFX', doseMg: mg, frequency: 'tiw' }]); assert.equal(a.verdict, 'caution', String(mg)); assert.ok(codes(a).includes('LTBI_LFX_RENAL')); assert.ok(!codes(a).includes('LTBI_FREQ')); assert.ok(a.verdictQualifier.includes('個別化劑量')); }
  const dly = v([{ code: 'LFX', doseMg: 750 }]); assert.equal(dly.verdict, 'caution'); assert.ok(dly.findings.find((f) => f.code === 'LTBI_LFX_RENAL').detail.includes('6.2.1 3-4'));
  assert.equal(v([{ code: 'LFX', doseMg: 500, frequency: 'tiw' }]).verdict, 'fail'); assert.equal(v([{ code: 'LFX', doseMg: 1250, frequency: 'tiw' }]).verdict, 'fail');
  assert.equal(v([{ code: 'LFX', doseMg: 1000 }]).verdict, 'fail'); assert.equal(v([{ code: 'LFX', doseMg: 250 }], { ...hd, weightKg: 82 }).verdict, 'fail');
  assert.notEqual(v([{ code: 'MFX', doseMg: 400 }]).verdict, 'fail');
  // 每週 3 次（指引通則）之審核結果不劣於每日給藥（處方端所反對者）
  const rank = { pass: 0, caution: 1, fail: 2 };
  for (const w of [45, 60, 82, 110]) assert.ok(rank[v([{ code: 'LFX', doseMg: 750, frequency: 'tiw' }], { ...hd, weightKg: w }).verdict] <= rank[v([{ code: 'LFX', doseMg: 750 }], { ...hd, weightKg: w }).verdict], String(w));
  // m5：兒童 FQ 標示個別化者
  const kid = al({ ageYears: 2.4, weightKg: 18.5 }, '9FQ', [E.rxItemFromDose(E.recommendLtbi({ ageYears: 2.4, weightKg: 18.5 }, C).regimens.find((x) => x.id === '9FQ').drugs[0])]);
  if (E.recommendLtbi({ ageYears: 2.4, weightKg: 18.5 }, C).regimens.find((x) => x.id === '9FQ').drugs[0].individualize) { assert.ok(kid.verdictQualifier.includes('個別化劑量，未能完整檢核')); assert.equal(kid.individualized, true); }
});

test('M6／I4′ RENAL_ADJUSTED × 年齡 × 適應症：建議、排程、審核採同一腎功能原則', () => {
  const kid = { ageYears: 12, weightKg: 35, renal: 'hemodialysis' }, d = { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' };
  const r = rec(kid, d), lfx = r.phases[0].drugs.find((x) => x.drug === 'LFX');
  assert.equal(lfx.individualize, true); assert.equal(lfx.gatedBy, 'PEDS_RENAL'); assert.ok(r.scheduling.requiresAcknowledgement.includes('PEDS_RENAL')); assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { optional: ['LFX'] } }).ok, false); // 第七輪：僅未選之選項有警示時不需確認；選用 LFX 則須確認
  const items = (f) => r.phases[0].drugs.filter((x) => x.role === 'core' || x.drug === 'LFX').map((x) => (x.drug === 'LFX' ? { code: 'LFX', doseMg: x.doseMg, frequency: f } : E.rxItemFromDose(x))); // 第六輪 M2：兒童 Hr-TB 之 LFX 為選擇性
  for (const f of ['tiw', 'daily']) { const a = aud(kid, d, { plannedTotalMonths: 6, items: items(f) }); assert.equal(a.verdict, 'caution', f); assert.ok(codes(a).includes('RENAL_INDIVIDUALIZE')); assert.ok(!JSON.stringify(a.findings).includes('不採間歇給藥')); assert.ok(!codes(a).includes('FREQ_MISMATCH')); }
  for (const renal of ['ccr_lt30', 'hemodialysis']) for (const [age, w] of [[2, 12], [8, 25], [15, 50], [40, 60], [75, 48]]) for (const ind of ['tb', 'ltbi']) for (const drug of E.RENAL_ADJUSTED) {
    const p = { ageYears: age, weightKg: w, renal }, tag = `${drug} ${age}y ${renal} ${ind}`;
    const c = E.calcDose(drug, p, { indication: ind }), n = E.calcDose(drug, { ...p, renal: 'normal' }, { indication: ind });
    if (c.contraindicated) continue;
    const adjusted = ['tiw', 'biw_tiw'].includes(c.frequency) || (c.doseMg != null && n.doseMg != null && c.doseMg < n.doseMg);
    const gated = c.individualize === true && c.alerts.some((a) => a.level === 'danger');
    assert.ok(adjusted || gated, 'I4′ 建議端：' + tag);                               // 建議：已依指引調整，或標示危險＋需個別化
    if (E.DRUGS[drug].injectable) assert.notEqual(c.frequency, 'daily', tag);
    // 排程：與建議之頻率一致
    const s = E.buildSchedule({ startDate: '2026-01-05', phases: [{ id: 'a', label: 'a', doses: 28, drugs: [{ drug, name: c.name, doseMg: c.doseMg, frequency: c.frequency, perDose: c.perDose }] }] });
    assert.equal(s.phases[0].drugSchedules[0].frequency, ['tiw', 'biw_tiw'].includes(c.frequency) ? 'tiw' : 'daily', tag);
    // 審核（單方劑量檢核）：依腎功能調整之間歇給藥不得被稱為頻率不符；腎功能正常之每日給法於需調整頻率之藥物不得無任何發現
    if (ind === 'tb') {
      const F = (rx) => aud(p, { dst: { rmp: 'R' } }, { items: [{ code: 'MFX', doseMg: age < 18 ? E.calcDose('MFX', p).doseMg : 400 }, { code: 'LZD', doseMg: E.calcDose('LZD', p).doseMg, frequency: E.calcDose('LZD', p).frequency }, rx] }).findings.filter((f) => f.drug === drug);
      const own = F(E.rxItemFromDose(c));
      assert.ok(!own.some((f) => f.code === 'FREQ_MISMATCH' || f.code === 'DOSE_OVER_MAX' || f.code === 'DOSE_VERY_HIGH'), 'I4′ 審核：建議之腎功能劑量被判不符 ' + tag + JSON.stringify(own.map((f) => f.code)));
      if (['tiw', 'biw_tiw'].includes(c.frequency) || gated) { const dl = F({ code: drug, doseMg: n.doseMg, frequency: n.perDose ? 'bid' : ['bid', 'bid_tid', 'bid_qid'].includes(n.frequency) ? 'bid_tid' : 'daily' }); assert.ok(dl.some((f) => f.level !== 'info'), 'I4′ 審核：腎功能正常之給法未被標示 ' + tag); }
      if (gated && !E.DRUGS[drug].injectable && drug !== 'PAS') { const tw = F({ code: drug, doseMg: n.doseMg, frequency: 'tiw' }); assert.ok(!tw.some((f) => f.code === 'FREQ_MISMATCH'), 'I4′ 審核：間歇給藥被稱頻率不符 ' + tag); }
    }
  }
});

test('I3′ 審核發現取決於病人與處方之事實，與建議路徑無關', () => {
  // 同一（病人、處方），於不同疾病情境下，「事實型」發現之集合須相同
  const FACT = ['CONTRAINDICATED', 'RMP_WITH_PI', 'RMP_ART_CONTRA', 'NOT_RECOMMENDED_RENAL', 'RENAL_INDIVIDUALIZE', 'DUPLICATE_CLASS', 'DOSE_OVER_MAX', 'FREQ_MISMATCH', 'FREQ_SPLIT', 'FDC_UNSUITABLE', 'RPT_IN_TB', 'EMB_LT4', 'BREASTFEEDING_FQ'];
  const pts = [{ ...A, hiv: { positive: true, art: 'drv_cobi' } }, { ...A, hiv: { positive: true, art: 'rpv' } }, { ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, { ageYears: 50, weightKg: 60, renal: 'hemodialysis' }, { ageYears: 8, weightKg: 25, renal: 'ccr_lt30' }, { ageYears: 3, weightKg: 14 }, { ...A, conditions: { epilepsy: true, hearingImpairment: true } }, { ageYears: 30, weightKg: 55, sex: 'F', breastfeeding: true }];
  const rxs = [[['INH', 300], ['RMP', 600], ['PZA', 1500], ['EMB', 1200]], [['RMP', 600], ['RFB', 300], ['SM', 900], ['TBN', 750]], [['LFX', 750], ['MFX', 400], ['CS', 750], ['PAS', 8000, 'bid_tid']], [['INH', 300, 'bid'], ['AMK', 900], ['EMB', 2400], ['RPT', 900]]];
  const cats = [{}, { site: 'cns' }, { history: 'relapse' }, { dst: { inh: 'S', rmp: 'S' } }, { dst: { bdq: 'R' } }, { intolerant: [] , site: 'bone_joint', cavitaryOrExtensive: true }, { history: 'after_failure', site: 'lymph' }];
  let compared = 0;
  for (const p of pts) for (const rx of rxs) {
    const sets = cats.map((d) => { const a = aud(p, d, { items: rx.map(([code, doseMg, frequency]) => ({ code, doseMg, frequency })), monthOfTreatment: 1 }); assert.equal(a.ok, true); return [E.recommendTbRegimen(p, d).category, a.findings.filter((f) => FACT.includes(f.code)).map((f) => `${f.code}:${f.drug || f.product || ''}:${f.level}`).sort().join('|')]; });
    for (const [cat, sig] of sets) { assert.equal(sig, sets[0][1], `I3′ ${JSON.stringify(p)} ${JSON.stringify(rx)} ${cat} vs ${sets[0][0]}`); compared++; }
  }
  assert.ok(compared > 200);
  // 涉及抗藥／不耐之情境：禁忌與交互作用之發現仍須出現
  for (const d of [{ dst: { inh: 'R' } }, { dst: { inh: 'R', rmp: 'S' }, intolerant: ['Z'] }, { dst: { rmp: 'R' } }, { intolerant: ['B'] }, { intolerant: ['H', 'R', 'E'] }]) {
    const a = aud(pts[0], d, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'AMK', doseMg: 900 }], monthOfTreatment: 1 });
    assert.ok(dangers(a).includes('RMP_WITH_PI'), JSON.stringify(d));
    const b = aud(pts[2], d, { items: [{ code: 'RMP', doseMg: 450 }, { code: 'EMB', doseMg: 800 }, { code: 'PZA', doseMg: 1000 }, { code: 'AMK', doseMg: 750 }], monthOfTreatment: 1 });
    assert.ok(b.findings.some((f) => f.code === 'CONTRAINDICATED' && f.drug === 'AMK' && f.level === 'danger'), JSON.stringify(d));
  }
});

test('m1／m6／m7／(a)(b) 其他', () => {
  // m1：兒童 EMB 超過 2 個月 → 15–17.5 mg/kg，不得回到 20 mg/kg
  for (let w = 8; w <= 70; w += 0.5) { const c = E.calcDose('EMB', { ageYears: w < 14 ? 5 : w < 40 ? 10 : 16, weightKg: w }, { embMoreThan2Months: true }); const v = c.doseMg / w; assert.ok(v >= 15 - 1e-9 && v < 20 && (v <= 17.5 + 1e-9 || c.doseMg - 15 * w < 25) && c.doseMg <= 1600, `${w} kg → ${c.doseMg} mg (${v})`); }
  assert.equal(E.calcDose('EMB', { ageYears: 10, weightKg: 30 }, { embMoreThan2Months: true }).doseMg, 450); assert.equal(E.calcDose('EMB', { ageYears: 16, weightKg: 55 }, { embMoreThan2Months: true }).doseMg, 850);
  assert.equal(E.calcDose('EMB', { ageYears: 10, weightKg: 30 }).doseMg, 600);
  // m6：成人 prothionamide 預設採通常劑量
  for (const [w, mg] of [[45, 500], [49.9, 500], [50, 750], [60, 750], [95, 750]]) { const c = E.calcDose('TBN', { ageYears: 40, weightKg: w }); assert.equal(c.doseMg, mg); assert.ok(c.notes.join('').includes('500–750 mg') && c.notes.join('').includes(`${c.mgPerKg} mg/kg`)); assert.ok(!c.alerts.some((a) => a.code === 'DOSE_NOT_PRACTICAL')); }
  for (const mg of [500, 750, 1000]) assert.equal(E.checkDoseAgainstRange('TBN', mg, A, {}).status, 'ok'); assert.equal(E.checkDoseAgainstRange('TBN', 1250, A, {}).status, 'over_max');
  // m7：血液透析
  const hd = rec({ ...A, renal: 'hemodialysis' }, {});
  assert.equal(hd.scheduling.hemodialysis, true);
  const s = E.buildSchedule({ startDate: '2026-01-05', regimen: hd });
  assert.deepEqual(s.dialysis, { hemodialysis: true, weekdays: null, note: '透析當天的藥建議於透析後服用（4.7）' }); assert.ok(s.alerts.some((a) => a.code === 'DIALYSIS_TIMING' && a.ruleId === 'DOSE-HD-TIMING'));
  const ev = E.scheduleToEvents(s, {}).events; assert.ok(ev.length && ev.every((e) => e.description.includes('透析當天的藥建議於透析後服用')));
  const s2 = E.buildSchedule({ startDate: '2026-01-05', regimen: hd, dialysisWeekdays: [2, 4, 6] });
  const ex = E.scheduleToEvents(s2, {}).events.filter((e) => e.scope === 'extra'); assert.equal(ex.length, 2); assert.deepEqual(ex[0].rrule.byDay, ['TU', 'TH', 'SA']); assert.ok(ex[0].title.includes('透析'));
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: hd, dialysisWeekdays: [9] }).ok, false);
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: rec(A, {}) }).dialysis, null);
  // (b) 所有匯出之警示皆帶有效 ruleId；同一代碼之 source 一致
  assert.deepEqual(alertsWithoutRule, {});
  for (const [c, id] of Object.entries(E.ALERT_RULE)) assert.ok(E.RULES[id], `${c} → ${id}`);
  const rr = rec(A, { history: 'relapse', site: 'cns' });
  const sp = E.buildSchedule({ startDate: '2026-01-05', regimen: rr, selection: { confirmedByExpert: true } });
  const a1 = sp.alerts.find((a) => a.code === 'SCHEDULE_END_UNDEFINED'), a2 = E.scheduleToEvents(sp, {}).alerts.find((a) => a.code === 'SCHEDULE_END_UNDEFINED');
  assert.equal(a1.source, 'TOOL'); assert.equal(a1.ruleId, 'SCHED-PENDING'); assert.equal(a2, undefined); // 第六輪 n5：排程已提出之警示不重複輸出
  assert.equal(sp.alerts.filter((a) => a.code === 'SCHEDULE_END_UNDEFINED').length, 1);
  // (a) 「回診決定後續處方」僅產生一次
  const all = [...E.scheduleToEvents(sp, {}).events.map((e) => e.title), ...E.buildFollowUps({ schedule: sp }).events.map((e) => e.label)];
  assert.equal(all.filter((t) => /回診決定後續處方/.test(t)).length, 1);
  assert.equal(E.calcDose('XYZ', A).trace[0].ruleId, 'GEN-INVALID-INPUT'); assert.equal(E.calcDose('XYZ', A).alerts[0].ruleId, 'GEN-INVALID-INPUT');
});

test('ART × rifamycin：引擎不建議其審核會判為不符合之組合（表 9-1、9-2、9.3.1）', () => {
  const K = { ageYears: 8, weightKg: 25 };
  const paths = [['standard', A, {}], ['hr_tb', A, { dst: { inh: 'R', rmp: 'S' } }], ['table53', A, { intolerant: ['Z'] }], ['pediatric', K, {}], ['peds_cns', K, { site: 'cns' }], ['retreat', A, { history: 'relapse' }]];
  const expect = { none: 'RMP', dtg: 'RMP', ral: 'RMP', efv: 'RMP', insti: 'RMP', nnrti: 'RMP', other: 'RMP', rpv: 'RFB', dor: 'RFB', etr: 'RFB', pi_ritonavir: 'RFB', pi_or_cobi: 'RFB', bic: 'REFER', drv_cobi: 'REFER', evg_cobi: 'REFER' };
  assert.deepEqual(Object.keys(expect).sort(), [...E.ART_VALUES].sort());
  for (const art of E.ART_VALUES) for (const [name, p0, d] of paths) {
    const p = { ...p0, hiv: { positive: true, art } }, r = rec(p, d), tag = `${art}/${name}`;
    assert.equal(r.ok, true, tag);
    const rifs = r.phases.flatMap((ph) => ph.drugs.filter((x) => ['RMP', 'RFB'].includes(x.drug) && x.role !== 'omitted').map((x) => x.drug));
    if (expect[art] === 'REFER') {
      assert.equal(r.referral, true, tag); assert.equal(r.phases.length, 0, tag); assert.equal(r.artReviewRequired, true, tag);
      const al0 = r.alerts.find((x) => x.code === 'HIV_ART_NO_RIFAMYCIN'); assert.equal(al0.level, 'danger'); assert.ok(al0.detail.includes('表 9-1') && al0.detail.includes('愛滋病專科'), tag); assert.equal(al0.ruleId, 'TB-HIV-ART-NO-RIFAMYCIN');
      assert.equal(E.phasesFromRegimen(r).ok, false); assert.ok(r.referenceCode, tag);
      continue;
    }
    if (E.CLASS_ONLY_ART.includes(art)) { // 第九輪 n1：僅輸入類別 → 待指定藥物，不輸出可排程之處方
      assert.equal(r.referral, true, tag); assert.equal(r.phases.length, 0); assert.equal(r.pendingPrecondition.kind, 'art_agent_specified'); assert.equal(r.alerts.find((x) => x.code === 'HIV_ART_UNSPECIFIED').level, 'danger'); assert.equal(E.phasesFromRegimen(r, 'min', { confirmedByExpert: true, choices: { fourth_drug: 'MFX' } }).ok, false, tag); assert.ok(r.referencePhases.length > 0);
      continue;
    }
    assert.equal(r.referral, false, tag); assert.ok(rifs.length > 0 && rifs.every((x) => x === expect[art]), `${tag}: ${rifs}`);
    const rf = r.phases[0].drugs.find((x) => x.drug === expect[art]);
    if (['rpv', 'dor', 'etr'].includes(art)) { // rifabutin 原劑量（不減半）；警示引用表 9-1
      assert.equal(rf.doseMg, E.calcDose('RFB', p0).doseMg, tag); assert.equal(r.expertConsult, true, tag);
      const q = r.alerts.find((x) => x.code === 'HIV_ART_AGENT'); assert.ok(q.detail.includes('表 9-1') && q.detail.includes({ rpv: '50 mg QD', dor: '100 mg QD 增加至 100 mg 每日 2 次', etr: '可維持 rifabutin 300 mg QD' }[art]), tag + q.detail);
    }
    if (['pi_ritonavir', 'pi_or_cobi'].includes(art)) { assert.equal(rf.doseMg, E.calcDose('RFB', p0).doseMg / 2, tag); assert.ok(r.alerts.some((x) => x.code === 'HIV_PI' && x.level === 'danger'), tag); }
    if (['dtg', 'ral'].includes(art)) { const q = r.alerts.find((x) => x.code === 'HIV_INSTI'); assert.ok(q.detail.includes('50 mg BID') && q.detail.includes('800 mg BID') && q.detail.includes('表 9-2'), tag); assert.ok(!r.alerts.some((x) => x.code === 'HIV_ART_UNSPECIFIED')); }
    if (['insti', 'nnrti', 'other', 'pi_or_cobi'].includes(art)) { // 僅輸入類別：危險警示，未指定前不可排程
      const q = r.alerts.find((x) => x.code === 'HIV_ART_UNSPECIFIED'); assert.equal(q.level, 'danger', tag); assert.ok(r.scheduling.requiresAcknowledgement.includes('HIV_ART_UNSPECIFIED'));
      assert.equal(E.phasesFromRegimen(r, 'min', { choices: { fourth_drug: 'MFX' } }).ok, false, tag);
    }
    // 引擎自己的建議（各階段、各擇一選項）審核絕不為不符合；與 ART 相關之禁忌發現一律不得出現
    r.phases.forEach((ph, k) => {
      if (ph.pending) return;
      const base = ph.drugs.filter((x) => x.role === 'core' && !x.contraindicated && x.doseMg != null && !x.gatedBy).map(E.rxItemFromDose);
      const combos = ph.choices.length ? ph.choices[0].options.filter((o) => o.doseMg != null && !o.contraindicated && !o.gatedBy).map((o) => [...base, E.rxItemFromDose(o)]) : [base];
      for (const items of combos) { const a = aud(p, d, { phaseId: ph.id, monthOfTreatment: k === 0 ? 1 : 3, plannedTotalMonths: r.totalMonths.min, items }); assert.notEqual(a.verdict, 'fail', `${tag} ${ph.id} ${JSON.stringify(dangers(a))}`); assert.ok(!codes(a).some((c) => /_ART_CONTRA|RMP_WITH_PI/.test(c)), tag); }
    });
  }
  // 審核：rifabutin 併 BIC／DRV/c／EVG/c 亦不符合；併 RPV／DOR／ETR 不因 ART 而不符合
  for (const art of ['bic', 'drv_cobi', 'evg_cobi']) assert.ok(dangers(aud({ ...A, hiv: { positive: true, art } }, {}, { phaseId: 'intensive', items: [{ code: 'INH', doseMg: 300 }, { code: 'RFB', doseMg: 150 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] })).includes('RFB_ART_CONTRA'), art);
  for (const art of ['rpv', 'dor', 'etr']) assert.ok(!dangers(aud({ ...A, hiv: { positive: true, art } }, {}, { phaseId: 'intensive', plannedTotalMonths: 9, items: [{ code: 'INH', doseMg: 300 }, { code: 'RFB', doseMg: 300 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] })).length, art);
  // 本身即不含 rifamycin 之表 5-3 列（R、B 皆不耐）不受影響
  const nb = rec({ ...A, hiv: { positive: true, art: 'bic' } }, { intolerant: ['R', 'B'] }); assert.equal(nb.referral, false); assert.equal(nb.referenceCode, '2HEZS/16HEZ');
  // 不可併用 rifampin 之 ART 且 rifabutin 不耐 → 表 5-3「無法使用 B」列
  assert.equal(rec({ ...A, hiv: { positive: true, art: 'rpv' } }, { intolerant: ['B'] }).referenceCode, '2HEZS/16HEZ');
});
