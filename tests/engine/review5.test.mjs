// 第五輪審查：F1（有臨床前提之閘門）、F2（併用藥物交互作用帶入審核）、F3–F9
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';

const A = { ageYears: 40, weightKg: 60 };
const rec = (p, d) => E.recommendTbRegimen(p, d);
const aud = (p, d, rx) => E.auditTbPrescription(p, d, rx);
const codes = (a) => a.findings.map((f) => f.code);
const dangers = (a) => a.findings.filter((f) => f.level === 'danger').map((f) => f.code);
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const al = (p, id, items, ctx = C) => E.auditLtbiPrescription(p, ctx, { regimenId: id, items, plannedDoses: E.LTBI_REGIMENS[id].doses, dot: true });
const rxOf = (s, k = 0) => s.phases[k].drugSchedules.map((x) => ({ code: x.drug, doseMg: x.doseMg, frequency: x.perDose ? 'bid' : x.divided ? 'bid_tid' : x.dosingFrequency }));

test('F1 確認「勿加 FQ」之警示不得排入 FQ：有臨床前提之閘門僅於輸入滿足前提時解除', () => {
  // 第八輪 M1：表 5-3 之列（必要藥物含前提未滿足之 FQ）改為不輸出可排程之處方——見 review8；此處保留「扣除 FQ 後仍足夠」而可部分排程之情境
  for (const [p, d] of [[A, { dst: { inh: 'R' }, intolerant: ['Z'] }], [A, { dst: { inh: 'R' }, intolerant: ['E'] }], [A, { dst: { inh: 'R', pza: 'R' } }], [{ ageYears: 10, weightKg: 30 }, { dst: { inh: 'R' }, intolerant: ['Z'] }], [{ ...A, renal: 'ccr_lt30' }, { dst: { inh: 'R' }, intolerant: ['E'] }]]) { const r = rec(p, d); assert.equal(r.referral, true, JSON.stringify(d)); assert.ok(r.pendingPrecondition); assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { confirmedByExpert: true } }).ok, false); }
  const cases = [[A, { dst: { inh: 'R' } }], [A, { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true, hrHighRisk: true }], [{ ...A, renal: 'ccr_lt30' }, { dst: { inh: 'R' } }], [{ ageYears: 10, weightKg: 30 }, { dst: { inh: 'R' } }]];
  for (const [p, d] of cases) {
    const r = rec(p, d), tag = JSON.stringify([p, d]);
    const fq = r.phases.flatMap((ph) => ph.drugs.filter((x) => x.drug === 'LFX'));
    assert.ok(fq.length && fq.every((x) => x.gatedBy === E.FQ_GATE && x.gateKind === 'precondition' && typeof x.gatePrecondition === 'string'), tag);
    assert.ok(r.pendingDrugs.length && r.pendingDrugs.every((x) => x.drug === 'LFX') && /待排除 RMP 抗藥後加入/.test(r.summary), tag);
    assert.deepEqual(r.scheduling.pendingDrugs, r.pendingDrugs);
    for (const sel of [{ acknowledgedAlerts: r.scheduling.requiresAcknowledgement }, { confirmedByExpert: true }, { confirmedByExpert: true, acknowledgedAlerts: ['HR_RMP_UNKNOWN'], optional: ['LFX', 'INH', 'SM'] }]) {
      const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: sel });
      assert.equal(s.ok, true, tag + JSON.stringify(s.errors));
      assert.ok(!s.phases.some((ph) => ph.drugSchedules.some((x) => x.drug === 'LFX' || x.drug === 'MFX')), 'FQ 被排入: ' + tag);
      assert.equal(s.partial, true); assert.equal(s.endUndefined, true); assert.ok(s.pendingDrugs.some((x) => x.drug === 'LFX'));
      const pa = s.alerts.find((x) => x.code === 'SCHEDULE_DRUG_PENDING'); assert.ok(pa && pa.title === 'fluoroquinolone 待排除 RMP 抗藥後加入' && pa.ruleId === 'SCHED-PENDING');
      assert.ok(s.excluded.some((x) => x.drug === 'LFX' && x.reason === 'precondition'));
      assert.ok(!JSON.stringify(E.scheduleToEvents(s, {}).events).includes('levofloxacin'));
      s.phases.forEach((ph, k) => { const a = aud(p, d, { phaseId: ph.id, monthOfTreatment: k ? 3 : 1, plannedTotalMonths: r.totalMonths.min, injectableMonths: 2, items: rxOf(s, k) }); assert.notEqual(a.verdict, 'fail', tag + JSON.stringify(dangers(a))); });
      const fu = E.buildFollowUps({ schedule: s }); assert.equal(fu.endUndefined, true); assert.ok(!fu.events.some((e) => /完治/.test(e.label)));
    }
    // 前提於輸入中滿足（分子檢測敏感或傳統藥敏 S）→ 閘門消失，FQ 可排入，審核不為不符合
    for (const fix of d.hrIdentifiedAfterStart ? [{ rmpMolecularRecent: 'sensitive' }] : [{ rmpMolecular: 'sensitive' }, ...(p.ageYears < 18 ? [] : [{ dst: { ...d.dst, rmp: 'S' } }])]) { // 兒童須快速分子檢測（13.3.1）
      const r2 = rec(p, { ...d, ...fix });
      assert.equal(r2.pendingDrugs.length, 0, tag);
      const s2 = E.buildSchedule({ startDate: '2026-01-05', regimen: r2, selection: { confirmedByExpert: true, optional: ['LFX'] } });
      assert.equal(s2.ok, true); assert.ok(s2.phases[0].drugSchedules.some((x) => x.drug === 'LFX'), tag);
      assert.notEqual(aud(p, { ...d, ...fix }, { phaseId: s2.phases[0].id, monthOfTreatment: 1, plannedTotalMonths: r2.totalMonths.min, injectableMonths: 2, items: rxOf(s2) }).verdict, 'fail', tag);
    }
  }
  // (a) 類：提醒性質之危險警示，確認後即可排入（兒童透析之針劑）
  const hd = rec({ ageYears: 6, weightKg: 20, renal: 'hemodialysis' }, { site: 'cns' });
  const amk = hd.phases[0].choices[0].options.find((o) => o.drug === 'AMK'); assert.equal(amk.gateKind, 'acknowledge');
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: hd, selection: { choices: { fourth_drug: 'AMK' }, acknowledgedAlerts: hd.scheduling.requiresAcknowledgement } }).ok, true);
});

test('F2 併用藥物之交互作用提醒帶入 TB 與 LTBI 審核；不得為無註記之「符合」', () => {
  const HRZE = [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }];
  for (const [art, txt] of [['ral', '800 mg BID'], ['dtg', '50 mg BID']]) {
    const p = { ...A, hiv: { positive: true, art } };
    const a = aud(p, {}, { phaseId: 'intensive', plannedTotalMonths: 9, items: HRZE });
    assert.equal(a.verdict, 'caution', art); const f = a.findings.find((x) => x.code === 'ART_DOSE_ADJUST'); assert.ok(f.detail.includes(txt), art); assert.equal(f.level, 'warning'); assert.equal(f.ruleId, 'AUD-COMEDICATION');
    assert.ok(a.verdictQualifier.includes('無法得知抗愛滋病毒藥物之實際處方'), art);
    for (const id of ['4R', '3HR']) { const b = al(p, id, id === '4R' ? [{ code: 'RMP', doseMg: 600 }] : [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }]); assert.equal(b.verdict, 'caution', art + id); assert.ok(codes(b).includes('ART_DOSE_ADJUST')); assert.ok(b.verdictQualifier.includes('無法得知抗愛滋病毒藥物')); }
    assert.ok(!codes(al(p, '9H', [{ code: 'INH', doseMg: 300 }])).includes('ART_DOSE_ADJUST')); // 不含 rifamycin
  }
  // rifabutin 取代後之 ART 調整（RPV、DOR）
  for (const [art, txt] of [['rpv', '50 mg QD'], ['dor', '100 mg QD 增加至 100 mg 每日 2 次']]) {
    const p = { ...A, hiv: { positive: true, art } }, r = rec(p, {});
    const a = aud(p, {}, { phaseId: 'intensive', plannedTotalMonths: 9, items: r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) });
    assert.equal(a.verdict, 'caution'); assert.ok(a.findings.find((x) => x.code === 'ART_DOSE_ADJUST').detail.includes(txt), art);
  }
  // 抗凝血劑、移植、避孕藥、其他交互作用藥物
  const ac = aud({ ...A, conditions: { anticoagulant: true } }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: HRZE }); assert.equal(ac.verdict, 'caution'); assert.ok(codes(ac).includes('COMED_ANTICOAGULANT'));
  const tx = aud({ ...A, conditions: { transplant: true } }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: HRZE }); assert.equal(tx.verdict, 'caution'); assert.ok(codes(tx).includes('COMED_TRANSPLANT'));
  const oc = aud({ ageYears: 28, weightKg: 60, sex: 'F' }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: HRZE });
  assert.equal(oc.verdict, 'pass'); assert.equal(oc.findings.find((x) => x.code === 'COMED_OCP').level, 'info'); assert.equal(oc.verdictQualifier, null); assert.deepEqual(oc.comedicationNotes, []); // 僅提示，不加限定語
  const li = al(A, '4R', [{ code: 'RMP', doseMg: 600 }], { ...C, interactingDrugs: true }); assert.equal(li.verdict, 'caution'); assert.ok(codes(li).includes('COMED_INTERACTING'));
  const plain = aud({ ...A, sex: 'M' }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: HRZE }); assert.equal(plain.verdict, 'pass'); assert.equal(plain.verdictQualifier, null); assert.deepEqual(plain.comedicationNotes, []);
});

test('F3 LTBI 3HR 兒童複方：分級之間或成分不在範圍者不建議；建議之複方自我審核不為不符合', () => {
  let suggested = 0, withheld = 0;
  for (let w = 4; w < 25; w += 0.1) for (const age of [0.5, 2, 6]) {
    const p = { ageYears: age, weightKg: Math.round(w * 10) / 10, weightConfirmed: true };
    const g = E.recommendLtbi(p, C).regimens.find((x) => x.id === '3HR');
    if (!g.eligible) continue;
    if (!g.fdc) { withheld++; continue; }
    suggested++;
    const a = al(p, '3HR', [{ code: g.fdc.product, tablets: g.fdc.tablets }]);
    assert.notEqual(a.verdict, 'fail', `${JSON.stringify(p)} ${g.fdc.product}×${g.fdc.tablets} ${JSON.stringify(dangers(a))}`);
  }
  assert.ok(suggested > 50 && withheld > 50, `${suggested}/${withheld}`);
  const g79 = E.recommendLtbi({ ageYears: 1, weightKg: 7.9 }, C).regimens.find((x) => x.id === '3HR');
  assert.equal(g79.fdc, null); assert.ok(g79.alternatives.some((x) => x.includes('不建議複方顆數')));
});

test('F5 INH 抗藥而開立 INH：各路徑一致為需注意', () => {
  const hr = aud(A, { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'INH', doseMg: 300 }] });
  const t53 = aud(A, { dst: { inh: 'R', rmp: 'S' }, intolerant: ['E'] }, { plannedTotalMonths: 9, items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'INH', doseMg: 300 }] });
  for (const a of [hr, t53]) { assert.equal(a.verdict, 'caution'); const f = a.findings.find((x) => x.code === 'INH_IN_HR'); assert.equal(f.level, 'warning'); assert.ok(f.detail.includes('並無定論') && f.cite.ref === '12.3.1'); assert.ok(!codes(a).includes('RESISTANT_DRUG_PRESCRIBED')); assert.ok(!a.findings.some((x) => x.code === 'EXTRA_DRUG' && x.drug === 'INH')); }
  assert.ok(dangers(aud(A, { dst: { inh: 'R', rmp: 'R' } }, { items: [{ code: 'INH', doseMg: 300 }, { code: 'LFX', doseMg: 750 }, { code: 'LZD', doseMg: 600 }, { code: 'CS', doseMg: 750, frequency: 'bid_tid' }] })).includes('RESISTANT_DRUG_PRESCRIBED')); // MDR 仍為不符合
});

test('F6／F7／F8／F9 其他', () => {
  // F6：EFV 為已指定之藥物
  const pe = { ...A, hiv: { positive: true, art: 'efv' } }, re = E.recommendLtbi(pe, C);
  assert.ok(!re.alerts.some((a) => a.code === 'LTBI_ART_UNSPECIFIED')); assert.ok(!JSON.stringify(re.alerts).includes('僅輸入類別'));
  const g4 = re.regimens.find((x) => x.id === '4R'); assert.equal(g4.needsArtSpecification, false); assert.equal(g4.artUnlisted, true); assert.equal(g4.preferred, false);
  assert.equal(re.regimens.find((x) => x.id === '3HP').artUnlisted, false);
  const ae = al(pe, '4R', [{ code: 'RMP', doseMg: 600 }]); assert.ok(codes(ae).includes('LTBI_ART_UNLISTED') && !codes(ae).includes('LTBI_ART_UNSPECIFIED')); assert.equal(ae.verdict, 'caution');
  assert.ok(E.recommendLtbi({ ...A, hiv: { positive: true, art: 'nnrti' } }, C).alerts.some((a) => a.code === 'LTBI_ART_UNSPECIFIED'));
  // F7：1HP 恰 45 kg
  const g45 = E.recommendLtbi({ ageYears: 30, weightKg: 45 }, C).regimens.find((x) => x.id === '1HP'), rpt = g45.drugs.find((x) => x.drug === 'RPT');
  assert.equal(rpt.doseMg, 600); assert.equal(rpt.bandOverlap, true); assert.ok(rpt.notes.join('').includes('45 kg 重疊') && g45.alternatives.join('').includes('450 mg'));
  assert.ok(!E.recommendLtbi({ ageYears: 30, weightKg: 46 }, C).regimens.find((x) => x.id === '1HP').drugs[1].bandOverlap);
  assert.equal(E.rpt1hpDose(44.9), 450); assert.equal(E.rpt1hpDose(45), 600);
  // F8：提供 ART 即視為 HIV 感染者；明確標示陰性則為矛盾輸入
  const np = E.normalizePatient({ ...A, hiv: { art: 'drv_cobi' } }); assert.equal(np.ok, true); assert.equal(np.patient.hiv.positive, true); assert.equal(np.patient.hiv.impliedByArt, true); assert.equal(np.patient.hiv.boosted, true);
  assert.equal(rec({ ...A, hiv: { art: 'drv_cobi' } }, {}).artReviewRequired, true);
  const bad = rec({ ...A, hiv: { positive: false, art: 'drv_cobi' } }, {}); assert.equal(bad.ok, false); assert.equal(bad.errors[0].field, 'hiv.positive');
  assert.equal(E.normalizePatient({ ...A, hiv: { positive: false, art: 'none' } }).patient.hiv.positive, false); assert.equal(E.normalizePatient({ ...A, hiv: {} }).patient.hiv.positive, false);
  // F9：expertConsult／individualize 之處方須明確確認；訊息不含程式欄位名稱
  for (const art of ['rpv', 'dor', 'etr']) {
    const r = rec({ ...A, hiv: { positive: true, art } }, {});
    assert.deepEqual(r.scheduling.requiresAcknowledgement, ['EXPERT_CONSULT_REQUIRED']);
    const s = E.buildSchedule({ startDate: '2026-01-05', regimen: r }); assert.equal(s.ok, false); assert.equal(s.errors[0].field, 'selection.acknowledgedAlerts'); assert.deepEqual(s.errors[0].alertCodes, ['EXPERT_CONSULT_REQUIRED']);
    assert.ok(s.errors[0].message.includes('專家討論')); assert.ok(!/selection|acknowledged|confirmedByExpert|[A-Z]{3,}_[A-Z_]{3,}/.test(s.errors[0].message + s.alerts[0].detail));
    assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { acknowledgedAlerts: ['EXPERT_CONSULT_REQUIRED'] } }).ok, true);
  }
  const ind = rec({ ageYears: 40, weightKg: 28 }, {}); // 成人 <30 kg：劑量需個別化
  if (!ind.referral && ind.phases.some((ph) => ph.drugs.some((x) => x.individualize))) assert.ok(ind.scheduling.requiresAcknowledgement.includes('EXPERT_CONSULT_REQUIRED'));
  assert.deepEqual(rec(A, {}).scheduling.requiresAcknowledgement, []);
  for (const [p, d, sel] of [[{ ageYears: 6, weightKg: 20 }, { site: 'cns' }, {}], [{ ageYears: 6, weightKg: 20 }, { site: 'cns' }, { choices: { fourth_drug: 'XYZ' } }], [A, { dst: { rmp: 'R' } }, {}], [{ ageYears: 6, weightKg: 20, renal: 'hemodialysis' }, { site: 'cns' }, { choices: { fourth_drug: 'AMK' } }]]) {
    const s = E.buildSchedule({ startDate: '2026-01-05', regimen: rec(p, d), selection: sel });
    assert.equal(s.ok, false); for (const e of s.errors) { assert.ok(typeof e.field === 'string' && e.field.length > 0); assert.ok(!/selection\.|acknowledgedAlerts|confirmedByExpert|\b[A-Z]{3,}_[A-Z_]{3,}\b/.test(e.message), e.message); }
  }
});

test('F4 規則目錄文字與現行行為一致；規則內之數字與程式所用常數相符', () => {
  const R = E.RULES, num = (id, re) => { const m = re.exec(R[id].condition + ' ⇒ ' + R[id].action); assert.ok(m, `${id} 找不到 ${re}`); return m.slice(1).map(Number); };
  // 已校訂之過時文字
  assert.ok(!/不自動更換/.test(R['TB-HIV-ART-AGENT'].action) && /rifabutin/.test(R['TB-HIV-ART-AGENT'].action));
  assert.ok(!/不改頻率/.test(R['LTBI-FQ-RENAL'].action) && /每週 3 次/.test(R['LTBI-FQ-RENAL'].action));
  assert.equal(R['LTBI-HIV-9H'].source, 'TW'); assert.equal(R['LTBI-HIV-9H-CD4'].source, 'TOOL');
  for (const r of E.RULE_LIST) assert.ok(!/半顆級距|僅以資訊提示$|不自動更換|不改頻率/.test(r.action), r.id);
  // 常數
  assert.deepEqual(num('LTBI-HIV-9H-CD4', /CD4 <(\d+)/), [E.HIV_LOW_CD4]);
  const [m1, m2] = num('TB-REGIMEN-INSUFFICIENT', /核心藥物 <(\d+) 種或後續階段 <(\d+) 種/); assert.deepEqual([m1, m2], [E.MIN_CORE_DRUGS.firstPhase, E.MIN_CORE_DRUGS.laterPhase]);
  const [a1, , a3] = num('AUD-REFERRAL-MIN-DRUGS', /有效藥物 <(\d+) 種（兒童結核性腦膜炎加強期 <(\d+) 種；後續階段 <(\d+) 種）/); assert.deepEqual([a1, a3], [E.MIN_CORE_DRUGS.firstPhase, E.MIN_CORE_DRUGS.laterPhase]);
  assert.deepEqual(num('AUD-DOSE-VERYHIGH', /上限 (\d+)% 以上/), [Math.round((E.OVERDOSE_MARGIN - 1) * 100)]);
  assert.deepEqual(num('AUD-DOSE-SLIGHTLY-LOW', /差距在 (\d+)% 以內/), [Math.round((1 - E.UNDERDOSE_MARGIN) * 100)]);
  assert.deepEqual(num('SCHED-PHASE', /1 個月以 (\d+) 天/), [E.DAYS_PER_MONTH]);
  // 成人體重分級（表 6-1）：規則文字 ↔ calcDose
  for (const [id, drug] of [['DOSE-ADULT-PZA-BAND', 'PZA'], ['DOSE-ADULT-EMB-BAND', 'EMB']]) {
    const [lo1, hi1, d1, lo2, hi2, d2, lo3, d3] = num(id, /(\d+)–(\d+) kg：(\d+) mg；(\d+)–(\d+) kg：(\d+) mg；≥(\d+) kg：(\d+) mg/);
    for (const [w, mg] of [[lo1, d1], [hi1, d1], [lo2, d2], [hi2, d2], [lo3, d3], [lo3 + 30, d3]]) assert.equal(E.calcDose(drug, { ageYears: 40, weightKg: w }).doseMg, mg, `${id} ${w} kg`);
  }
  { const [w1, d1, lo2, hi2, d2, lo3, d3] = num('DOSE-RFB-BAND', /≤(\d+) kg (\d+) mg；(\d+)–(\d+) kg (\d+) mg；≥(\d+) kg (\d+) mg/); for (const [w, mg] of [[w1, d1], [lo2, d2], [hi2, d2], [lo3, d3]]) assert.equal(E.calcDose('RFB', { ageYears: 40, weightKg: w }).doseMg, mg, `RFB ${w}`); }
  { const [wHi, dHi, wLo, dLo] = num('DOSE-TBN', /≥(\d+) kg (\d+) mg、<(\d+) kg (\d+) mg/); assert.equal(E.calcDose('TBN', { ageYears: 40, weightKg: wHi }).doseMg, dHi); assert.equal(E.calcDose('TBN', { ageYears: 40, weightKg: wLo - 0.1 }).doseMg, dLo); }
  { const [dd, lo, hi] = num('DOSE-LFX', /預設 (\d+) mg；體重 <(\d+) kg 給 (\d+) mg/); assert.equal(E.calcDose('LFX', A).doseMg, dd); assert.equal(E.calcDose('LFX', { ageYears: 40, weightKg: lo - 1 }).doseMg, hi); }
  { const [daily, tiw] = num('DOSE-CS-RENAL', /每日 (\d+) mg，或每次 (\d+) mg 每週 3 次/); const p = { ...A, renal: 'ccr_lt30' }; assert.equal(E.calcDose('CS', p).doseMg, daily); assert.equal(E.checkDoseAgainstRange('CS', tiw, p, {}, 'tiw').status, 'ok'); assert.equal(E.checkDoseAgainstRange('CS', tiw + 250, p, {}, 'tiw').status, 'over_max'); assert.equal(E.checkDoseAgainstRange('CS', daily + 250, p, {}, 'daily').status, 'over_max'); }
  { const [lo, hi] = num('DOSE-LFX-RENAL', /每次 (\d+)–(\d+) mg/); const p = { ...A, renal: 'ccr_lt30' }; const c = E.calcDose('LFX', p); assert.equal(c.frequency, 'tiw'); assert.ok(c.doseMg >= lo && c.doseMg <= hi); }
  // 兒童 mg/kg（表 8-2）
  for (const [id, drug, w] of [['DOSE-PEDS-RMP', 'RMP', 20], ['DOSE-PEDS-PZA', 'PZA', 20], ['DOSE-PEDS-EMB', 'EMB', 20]]) { const [t, lo, hi] = num(id, /^.*?(\d+)（(\d+)–(\d+)）mg\/kg/); const c = E.calcDose(drug, { ageYears: 6, weightKg: w }); assert.equal(c.targetMgPerKg, t, id); assert.deepEqual(c.rangeMgPerKg, [lo, hi], id); }
  // 複方分級（表 6-2、8-3）
  { const [a, b, t1, c, d, t2, e, f2, t3, g, t4] = num('FDC-BAND', /(\d+)–(\d+) kg (\d+) 錠、(\d+)–(\d+) kg (\d+) 錠、(\d+)–(\d+) kg (\d+) 錠、≥(\d+) kg (\d+) 錠/); for (const [w, t] of [[a, t1], [b, t1], [c, t2], [d, t2], [e, t3], [f2, t3], [g, t4]]) assert.equal(E.fdcDose('AKT-4', { ageYears: 40, weightKg: w }).tablets, t, `AKT-4 ${w}`); }
  { const m = num('FDC-PEDS-DT', /(\d+)–(\d+) kg (\d+) 顆、(\d+)–(\d+) kg (\d+) 顆、(\d+)–(\d+) kg (\d+) 顆、(\d+)–(\d+) kg (\d+) 顆/); for (let k = 0; k < 12; k += 3) for (const w of [m[k], m[k + 1]]) assert.equal(E.fdcDose('RHZ-DT', { ageYears: 5, weightKg: w }).tablets, m[k + 2], `RHZ-DT ${w}`); }
  // LTBI rifapentine 分級（表 10-5）
  { const m = num('LTBI-DOSE-RPT-3HP', /([\d.]+)–([\d.]+) kg (\d+) mg；([\d.]+)–([\d.]+) kg (\d+) mg；([\d.]+)–([\d.]+) kg (\d+) mg；([\d.]+)–([\d.]+) kg (\d+) mg；≥(\d+) kg (\d+) mg/); for (let k = 0; k < 12; k += 3) for (const w of [m[k], m[k + 1]]) assert.equal(E.rpt3hpDose(w), m[k + 2], `3HP RPT ${w}`); assert.equal(E.rpt3hpDose(m[12]), m[13]); }
  { const [w1, d1, lo2, hi2, d2, w3, d3] = num('LTBI-DOSE-RPT-1HP', /<(\d+) kg (\d+) mg；(\d+)–(\d+) kg (\d+) mg；≥(\d+) kg (\d+) mg/); assert.equal(E.rpt1hpDose(w1 - 0.1), d1); assert.equal(E.rpt1hpDose(lo2), d2); assert.equal(E.rpt1hpDose(hi2 - 0.1), d2); assert.equal(E.rpt1hpDose(w3), d3); }
  { const [g] = num('TB-AG-CUMULATIVE', /超過 (\d+) g/); const a = aud(A, { intolerant: ['H'] }, { plannedTotalMonths: 9, injectableMonths: 5, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'SM', doseMg: 900 }] }); assert.ok(a.findings.find((f) => f.code === 'AG_CUMULATIVE').title.includes(`超過 ${g} g`)); }
  { const [lo, hi] = num('AUD-HR-HIGH-INH', /(\d+)–(\d+) mg\/kg/); assert.ok(codes(aud(A, { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'INH', doseMg: lo * 60 }] })).includes('HIGH_DOSE_INH_HR')); assert.ok(!codes(aud(A, { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'INH', doseMg: (hi + 2) * 60 }] })).includes('HIGH_DOSE_INH_HR')); }
});
