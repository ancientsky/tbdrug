// 第二輪獨立審查（活動性結核病與 LTBI）之回歸測試；輸入取自審查者。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { assertClean, assertTrace } from './helpers.mjs';

const P = { ageYears: 40, weightKg: 60 };
const I = (code, doseMg, frequency) => ({ code, doseMg, ...(frequency ? { frequency } : {}) });
const F = (code, tablets) => ({ code, tablets });
const rec = (p, d) => { const r = E.recommendTbRegimen(p, d); assertClean(r); assertTrace(r); return r; };
const aud = (p, d, rx) => { const r = E.auditTbPrescription(p, d, rx); assertClean(r); assertTrace(r); return r; };
const al = (p, c, rx) => { const r = E.auditLtbiPrescription(p, c, rx); assertClean(r); assertTrace(r); return r; };
const codes = (r) => r.findings.map((f) => f.code);
const hasA = (r, c) => r.alerts.some((a) => a.code === c);
const core = (r) => r.phases.map((ph) => ph.drugs.filter((x) => x.role === 'core').map((x) => x.drug));
const ok = { activeTbExcluded: true, cxrWithinMonth: true, indexDst: 'susceptible' };
const mdr = { ...ok, indexDst: 'mdr' };

test('C1 同類藥物重複為不符合', () => {
  for (const [d, items] of [
    [{}, [I('INH', 300), I('RMP', 600), I('RFB', 300), I('PZA', 1500), I('EMB', 1200)]],
    [{}, [F('AKT-4', 4), I('RFB', 300)]],
    [{ dst: { inh: 'R', rmp: 'S' } }, [I('RMP', 600), I('EMB', 1200), I('PZA', 1500), I('LFX', 750), I('MFX', 400)]],
    [{ history: 'relapse', cavitaryOrExtensive: true }, [I('INH', 300), I('RMP', 600), I('PZA', 1500), I('EMB', 1200), I('SM', 900), I('KM', 900)]],
  ]) { const a = aud(P, d, { items }); assert.equal(a.verdict, 'fail'); assert.ok(codes(a).includes('DUPLICATE_CLASS')); }
  const dup = aud(P, {}, { items: [F('AKT-4', 3), I('EMB', 400)], plannedTotalMonths: 6 }); // 同一藥物兩個來源：加總檢核
  assert.equal(dup.normalized.EMB.mg, 1225); assert.ok(codes(dup).includes('DUPLICATE_SOURCE')); assert.notEqual(dup.verdict, 'pass');
});

test('C2 兒童腦膜炎第四種藥物（擇一）必須開立', () => {
  const kid = { ageYears: 6, weightKg: 20 };
  const a = aud(kid, { site: 'cns' }, { phaseId: 'intensive', plannedTotalMonths: 12, items: [I('INH', 200), I('RMP', 300), I('PZA', 700)] });
  assert.equal(a.verdict, 'fail'); assert.ok(codes(a).includes('MISSING_CHOICE_DRUG'));
  assert.equal(aud(kid, { site: 'cns' }, { phaseId: 'intensive', plannedTotalMonths: 12, items: [I('INH', 200), I('RMP', 300), I('PZA', 700), I('LFX', 375)] }).verdict, 'pass');
  const two = aud(kid, { site: 'cns' }, { phaseId: 'intensive', plannedTotalMonths: 12, items: [I('INH', 200), I('RMP', 300), I('PZA', 700), I('LFX', 375), I('TBN', 375, 'bid_tid')] });
  assert.equal(two.verdict, 'caution'); assert.ok(codes(two).includes('MULTIPLE_CHOICE_DRUGS'));
});

test('M1 類固醇輔助治療於所有輸出處方之路徑皆保留', () => {
  for (const [p, d, strength] of [[P, { site: 'cns', intolerant: ['E'] }, 'should'], [P, { site: 'cns', dst: { inh: 'R', rmp: 'S' } }, 'should'], [P, { site: 'pericardial', intolerant: ['Z'] }, 'consider'], [P, { site: 'pericardial', dst: { inh: 'R', rmp: 'S' } }, 'consider'],
    [{ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['E'] }, 'should'], [{ ageYears: 6, weightKg: 20 }, { site: 'pleural', intolerant: ['Z'] }, 'consider'], [P, { site: 'cns', history: 'relapse' }, 'should']]) {
    const r = rec(p, d); assert.ok(r.phases.length > 0, JSON.stringify(d));
    const s = r.adjuncts.find((a) => a.id === 'steroid'); assert.ok(s, JSON.stringify(d)); assert.equal(s.strength, strength);
  }
});

test('M2 不在基礎處方內之藥物不耐不改變處方', () => {
  const kid = rec({ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['E'] });
  assert.equal(kid.category, 'pediatric'); assert.equal(kid.phases[0].choices[0].options.length, 4); assert.deepEqual(kid.totalMonths, { min: 12, max: 12 });
  const b = rec(P, { intolerant: ['B'] });
  assert.equal(b.category, 'standard'); assert.equal(b.regimenCode, '2HRZE / 4HRE'); assert.ok(hasA(b, 'INTOLERANCE_NOT_IN_REGIMEN')); assert.equal(b.referral, false);
  const kidB = rec({ ageYears: 6, weightKg: 20 }, { intolerant: ['B'] }); assert.equal(kidB.category, 'pediatric'); assert.equal(kidB.regimenCode, '2HRZE / 4HR');
  const kidE = rec({ ageYears: 8, weightKg: 25 }, { intolerant: ['E'] }); assert.equal(kidE.regimenCode, '2HRZ / 4HR'); assert.equal(kidE.expertConsult, true);
});

test('M3 移除後剩單一/兩種藥物：不輸出任何處方與劑量', () => {
  for (const [p, d] of [[P, { dst: { inh: 'R' }, intolerant: ['R', 'Z'] }], [{ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['R', 'B'] }], [{ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['R', 'B'], dst: { pza: 'R' } }], [{ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, { intolerant: ['E', 'Z'] }], [{ ageYears: 2, weightKg: 12 }, { intolerant: ['H'] }]]) {
    const r = rec(p, d);
    assert.equal(r.referral, true, JSON.stringify(d)); assert.equal(r.phases.length, 0); assert.ok(r.referenceCode || hasA(r, 'INTOL_UNLISTED'), JSON.stringify(d)); assert.ok(hasA(r, 'REGIMEN_NOT_APPLICABLE') || hasA(r, 'INTOL_UNLISTED'));
    assert.ok(!JSON.stringify(r.phases).includes('doseMg'));
  }
  assert.deepEqual(E.MIN_CORE_DRUGS, { firstPhase: 3, laterPhase: 2 }); assert.equal(E.RULES['TB-REGIMEN-INSUFFICIENT'].source, 'TOOL');
  const hrE = rec(P, { dst: { inh: 'R', rmp: 'S', emb: 'R' } }); // 移除 EMB 後仍有 R、Z、Q 三種：保留但需專家
  assert.deepEqual(core(hrE), [['RMP', 'PZA', 'LFX']]); assert.equal(hrE.expertConsult, true); assert.deepEqual(hrE.totalMonths, { min: 9, max: 9 }); // 第三輪 C1：表 5-3 HE 列（9RZQ），不再為 6 個月
});

test('M4 EMB/PZA 抗藥比照表 5-3（區分有無 INH/RMP 藥敏）', () => {
  const ez = rec(P, { dst: { emb: 'R', pza: 'R' } });
  assert.equal(ez.referenceCode, '2HRQKT/7HRQ'); assert.equal(ez.category, 'intolerance'); assert.equal(ez.expertConsult, true); assert.ok(hasA(ez, 'FIRST_LINE_RESISTANCE'));
  assert.equal(rec(P, { dst: { inh: 'S', rmp: 'S', emb: 'R', pza: 'R' } }).referenceCode, '9HR(S)');
  assert.equal(rec(P, { dst: { inh: 'S', rmp: 'S', pza: 'R' } }).referenceCode, '9HR(E)');
  assert.equal(rec(P, { dst: { pza: 'R' } }).referenceCode, '9HRE');
  assert.equal(rec(P, { dst: { inh: 'S', rmp: 'S', emb: 'R' } }).referenceCode, '2HRZ/4HR');
});

test('M5 RR/MDR 審核：有效藥物不足 4 種為不符合，並聲明審核範圍', () => {
  const a = aud(P, { dst: { rmp: 'R' } }, { items: [I('LFX', 750), I('AMK', 900)] });
  assert.equal(a.verdict, 'fail'); assert.ok(codes(a).includes('INSUFFICIENT_DR_REGIMEN')); assert.ok(codes(a).includes('DR_AUDIT_SCOPE')); assert.ok(a.verdictQualifier.includes('未能檢核'));
  const b = aud(P, { dst: { rmp: 'R' } }, { items: [I('EMB', 1200), I('PZA', 1500), I('LFX', 750), I('MFX', 400)] });
  assert.equal(b.verdict, 'fail'); assert.ok(codes(b).includes('DUPLICATE_CLASS') && codes(b).includes('INSUFFICIENT_DR_REGIMEN'));
});

test('J 針劑累積劑量：審核 >120 g 為不符合；建議處方之針劑期間有上限', () => {
  const a = aud(P, { intolerant: ['H'] }, { items: [I('RMP', 600), I('EMB', 1200), I('PZA', 1500), I('SM', 900)], plannedTotalMonths: 9, injectableMonths: 9 });
  assert.equal(a.findings.find((f) => f.code === 'AG_CUMULATIVE').level, 'danger'); assert.equal(a.verdict, 'fail');
  const b = aud(P, {}, { items: [F('AKT-4', 4), I('SM', 1000)], injectableMonths: 6 });
  assert.equal(b.findings.find((f) => f.code === 'AG_CUMULATIVE').level, 'danger');
  const r = rec({ ageYears: 30, weightKg: 52, sex: 'F', hiv: { positive: true, art: 'pi_ritonavir', cd4: 40 } }, { site: 'cns', intolerant: ['H'] });
  const sm = r.phases[0].drugs.find((x) => x.drug === 'SM');
  assert.ok(sm.cumulativeDoseG.max <= 120); assert.equal(sm.onlyFirstMonths, 5); assert.equal(sm.tableMonths, 18); assert.ok(r.regimenCode.includes('[S≤5]'));
  assert.deepEqual(r.phases[0].limitedDrugs, [{ drug: 'SM', maxMonths: 5, reason: '累積劑量 120 g 上限' }]); assert.ok(hasA(r, 'AG_CUMULATIVE'));
});

test('L 再治＋CNS/骨關節：HRZE 至 DST，其後依藥敏與專家建議', () => {
  const r = rec(P, { history: 'relapse', site: 'cns' });
  assert.equal(r.alerts.find((a) => a.code === 'RETREAT_EP_DURATION').level, 'danger'); assert.equal(r.expertConsult, true);
  assert.deepEqual(r.phases.map((p) => [p.id, p.months.min, p.months.max, !!p.pending, p.drugs.length]), [['full', 6, 9, false, 4], ['after_dst', 6, 9, true, 0]]);
  assert.deepEqual(r.totalMonths, { min: 12, max: 18 }); assert.ok(r.regimenCode.includes('依藥敏與專家建議'));
  const a = aud(P, { history: 'relapse', site: 'cns' }, { monthOfTreatment: 11, plannedTotalMonths: 12, items: [I('INH', 300), I('RMP', 600)] });
  assert.ok(codes(a).includes('PHASE_NOT_DEFINED')); assert.notEqual(a.verdict, 'pass');
  assert.deepEqual(rec(P, { history: 'relapse', site: 'bone_joint' }).totalMonths, { min: 9, max: 12 });
});

test('V1 增強型 ART：任何路徑皆不以 RMP 為處方藥', () => {
  const p = { ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'pi_ritonavir' } };
  for (const d of [{ site: 'cns', intolerant: ['H'] }, { intolerant: ['E'] }, { intolerant: ['Z'] }, { dst: { inh: 'R', rmp: 'S' } }, {}, { history: 'relapse' }]) {
    const r = rec(p, d);
    assert.ok(!r.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RMP' && x.role !== 'omitted')), JSON.stringify(d));
    if (r.phases.length) { assert.ok(hasA(r, 'HIV_PI')); assert.equal(r.expertConsult, true); assert.equal(r.phases[0].drugs.find((x) => x.drug === 'RFB').doseMg, 150); }
  }
  assert.equal(rec(p, { site: 'cns', intolerant: ['H'] }).referenceCode, '9BEZS');
  assert.equal(rec(p, { intolerant: ['E', 'Z'] }).referral, true); // 表 5-3 無 REZ 之列
  const nb = rec(p, { intolerant: ['B'] }); // rifampin 與 rifabutin 皆不可用 → 表 5-3「R，無法使用 B」列
  assert.equal(nb.referenceCode, '2HEZS/16HEZ'); assert.ok(!nb.phases.some((ph) => ph.drugs.some((x) => ['RMP', 'RFB'].includes(x.drug))));
  const kid = rec({ ageYears: 8, weightKg: 25, hiv: { positive: true, art: 'pi_ritonavir' } }, {});
  assert.ok(!kid.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RMP'))); assert.ok(hasA(kid, 'HIV_PI'));
});

test('V2/V3 視力與肝炎之後續建議', () => {
  const v = E.assessAdr({ type: 'vision', severity: 'severe' });
  assert.ok(v.steps.some((s) => s.includes('藥物種類是否不足'))); assert.ok(!v.steps.some((s) => s.includes('無法使用 E：2HRZ/4HR）。')));
  assert.ok(E.assessAdr({ type: 'vision', severity: 'mild' }).steps.some((s) => s.includes('2HRZ/4HR')));
  const h = E.assessHepatitis({ altXuln: 2.5, baselineXuln: 2.01, totalBilirubin: 6 });
  assert.equal(h.hepatitis, false); assert.equal(h.bilirubinCaution, true);
  const al2 = h.alerts.find((a) => a.code === 'HEP_BILI_ABN_BASE'); assert.equal(al2.level, 'danger'); assert.equal(al2.source, 'TOOL');
});

test('V4 EMB 未滿 4 歲僅報一次', () => {
  const a = aud({ ageYears: 2, weightKg: 12 }, {}, { items: [F('RHZ-DT', 3), I('EMB', 200)] });
  assert.deepEqual(a.findings.filter((f) => f.drug === 'EMB').map((f) => f.code), ['EMB_LT4']); assert.ok(!codes(a).includes('EXTRA_DRUG'));
});

test('V5 排程：TB 失落排程不匯出；每月檢查依實際服藥日；每週 3 次藥物自動提醒', () => {
  const ph = [{ id: 'intensive', label: '加強期', doses: 60 }, { id: 'continuation', label: '持續期', doses: 120 }];
  const bad = E.buildSchedule({ startDate: '2026-01-01', phases: ph, interruptions: [{ from: '2026-02-01', to: '2026-04-10' }] });
  assert.equal(bad.valid, false); const ev = E.scheduleToEvents(bad); assert.equal(ev.ok, false); assert.equal(ev.errors[0].code, 'TB_SCHEDULE_INVALID');
  const s = E.buildSchedule({ startDate: '2026-12-01', phases: ph, interruptions: [{ from: '2026-12-20', to: '2027-01-18' }] });
  const fu = E.buildFollowUps({ schedule: s, embEndDate: s.phases[0].endDate, positiveAtBaseline: true });
  for (const e of fu.events.filter((x) => (x.type === 'vision' || x.label.startsWith('每月驗痰')))) { assert.ok(!(e.date >= '2026-12-20' && e.date <= '2027-01-18'), `${e.label} ${e.date} 落在中斷期間`); assert.equal(e.anchor, 'treatment_days'); }
  assert.equal(fu.events.find((x) => x.type === 'vision').date, s.phases[0].doseDates[29]);
  const r = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, renal: 'ccr_lt30' }, {});
  const rs = E.buildSchedule({ startDate: '2026-01-01', phases: E.phasesFromRegimen(r) });
  const evs = E.scheduleToEvents(rs).events;
  assert.deepEqual(evs.map((e) => e.scope), ['phase', 'drug', 'phase', 'drug']);
  assert.ok(evs[1].description.includes('pyrazinamide') && evs[1].description.includes('ethambutol')); assert.deepEqual(evs[1].rrule.byDay, ['MO', 'WE', 'FR']);
  assert.ok(!evs[0].description.includes('pyrazinamide')); assert.ok(evs[0].description.includes('isoniazid'));
  const sm = E.recommendTbRegimen(P, { history: 'relapse', cavitaryOrExtensive: true });
  const ss = E.buildSchedule({ startDate: '2026-01-01', phases: E.phasesFromRegimen(sm, 'min', { optional: ['SM'], confirmedByExpert: true }) });
  const smEv = E.scheduleToEvents(ss).events.find((e) => e.scope === 'drug');
  assert.equal(E.expandEventDates(smEv).length, 60); // SM 僅前 2 個月
});

test('m1–m12 次要項目', () => {
  const kidRenal = E.calcDose('LFX', { ageYears: 8, weightKg: 25, renal: 'ccr_lt30' });
  assert.equal(kidRenal.individualize, true); assert.ok(kidRenal.alerts.some((a) => a.code === 'PEDS_RENAL'));
  const mdrLike = rec(P, { intolerant: ['H', 'R', 'B'] }); // 6EZKQT/12EZQT：含 prothionamide
  assert.ok(mdrLike.adjuncts.find((a) => a.id === 'pyridoxine').dose.includes('100 mg/day'));
  assert.ok(rec({ ...P, conditions: { epilepsy: true } }, {}).adjuncts.find((a) => a.id === 'pyridoxine').reasons.includes('癲癇'));
  assert.ok(rec({ ...P, conditions: { uremia: true } }, {}).adjuncts.find((a) => a.id === 'pyridoxine').reasons.some((x) => x.includes('尿毒症')));
  assert.equal(E.calcDose('TBN', { ageYears: 8, weightKg: 25 }).frequency, 'bid_tid'); assert.equal(E.calcDose('PAS', { ageYears: 8, weightKg: 25 }).frequency, 'bid_qid');
  // m4
  for (const [w, mg] of [[28, 75], [40, 112.5], [60, 150]]) { const x = E.calcDose('RFB', { ageYears: 40, weightKg: w, hiv: { positive: true, art: 'drv_cobi' } }); assert.equal(x.doseMg, mg); assert.equal(x.individualize, mg !== 150); if (mg !== 150) { assert.equal(x.tablets, null); assert.ok(x.alerts.some((a) => a.code === 'RFB_PI_LOWWT')); } }
  const kidRfb = E.calcDose('RFB', { ageYears: 8, weightKg: 25, hiv: { positive: true, art: 'pi_or_cobi' } }); assert.equal(kidRfb.doseMg, E.calcDose('RFB', { ageYears: 8, weightKg: 25 }).doseMg / 2); assert.equal(kidRfb.individualize, true);
  // m5
  const gap = E.fdcDose('RHZ-DT', { ageYears: 1, weightKg: 7.9 }); assert.equal(gap.individualize, true); assert.equal(gap.bandGap, true); assert.ok(gap.alerts.some((a) => a.code === 'FDC_BAND_GAP')); assert.ok(gap.components.every((c) => Number.isFinite(c.mgPerKg)));
  assert.equal(E.fdcDose('RHZ-DT', { ageYears: 1, weightKg: 7 }).bandGap, undefined);
  assert.ok(codes(aud({ ageYears: 1, weightKg: 7.9 }, {}, { items: [F('RHZ-DT', 1)], monthOfTreatment: 1 })).includes('FDC_BAND_GAP'));
  // m6
  const m6 = aud({ ageYears: 8, weightKg: 25, hiv: { positive: true, art: 'dtg' } }, {}, { monthOfTreatment: 4, plannedTotalMonths: 9, pyridoxine: true, items: [I('INH', 250), I('RMP', 375), I('EMB', 500)] });
  assert.ok(codes(m6).includes('EMB_AFTER_2_MONTHS')); assert.equal(m6.findings.find((f) => f.code === 'EMB_AFTER_2_MONTHS').level, 'warning');
  // m7
  const bf = { ageYears: 30, weightKg: 55, sex: 'F', breastfeeding: true };
  assert.ok(hasA(rec(bf, { dst: { inh: 'R', rmp: 'S' } }), 'BREASTFEEDING_FQ')); assert.ok(!hasA(rec(bf, {}), 'BREASTFEEDING_FQ'));
  assert.ok(codes(aud(bf, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' }, { items: [I('RMP', 600), I('EMB', 800), I('PZA', 1000), I('LFX', 750)] })).includes('BREASTFEEDING_FQ'));
  // m9
  const m9 = aud({ ageYears: 40, weightKg: 80 }, { dst: { rmp: 'R' } }, { items: [I('TBN', 500), I('CS', 750), I('LFX', 750), I('LZD', 600), I('PAS', 8000, 'bid_tid')] });
  assert.deepEqual(m9.findings.filter((f) => f.level === 'danger').map((f) => f.code), ['INSUFFICIENT_DR_REGIMEN']); /* 第四輪：TBN、PAS 無藥敏證實不計入 */ assert.equal(m9.findings.filter((f) => f.code === 'TABLE_CONFORMANT_NOTE').length, 3);
  // m10
  const lz = E.calcDose('LZD', { ageYears: 0.2, weightKg: 2.5 }); assert.equal(lz.inRange, false); assert.equal(lz.individualize, true);
  const pas = E.calcDose('PAS', { ageYears: 0.3, weightKg: 3 }); assert.equal(pas.inRange, false); assert.equal(pas.individualize, true);
  // m11
  const akt = E.fdcDose('AKT-4', { ageYears: 40, weightKg: 75 }); assert.equal(akt.tablets, 4); assert.equal(akt.altTablets, 5); assert.equal(akt.altOverMax, true);
  assert.ok(akt.altNote.includes('rifampicin 750 mg') && akt.altNote.includes('isoniazid 375 mg')); assert.ok(akt.notes.some((n) => n.includes('預設每日 4 錠')));
  // m12
  assert.ok(E.RULES['TB-OCP'].condition.includes('指引未定義年齡')); assert.ok(E.RULES['FDC-UNSUIT-RENAL'].action.includes('本工具依 4.7 之推論'));
});

test('R1 LTBI 審核：每一項處方藥物皆被檢核', () => {
  const rx = (items) => ({ regimenId: '9FQ', items, plannedDoses: 270, dot: true });
  for (const items of [[I('LFX', 750), I('EMB', 5000)], [I('LFX', 750), I('CS', 3000)], [I('LFX', 750), I('TBN', 3000, 'weekly')], [I('MFX', 400), I('EMB', 4000)]]) assert.equal(al(P, mdr, rx(items)).verdict, 'fail', JSON.stringify(items));
  assert.notEqual(al({ ageYears: 3, weightKg: 14 }, mdr, rx([I('LFX', 250), I('EMB', 400)])).verdict, 'pass');
  assert.equal(al({ ...P, renal: 'hemodialysis' }, mdr, rx([I('MFX', 400), I('EMB', 1200)])).verdict, 'fail'); // EMB 每日於透析病人
  assert.equal(al(P, mdr, rx([I('LFX', 750), I('EMB', 1200)])).verdict, 'pass');
  assert.equal(al(P, mdr, rx([I('LFX', 750), I('EMB', 1200), I('CS', 750)])).verdict, 'caution'); // 超過一種合併藥物
  assert.equal(al(P, mdr, rx([I('LFX', 750), I('PZA', 1500)])).verdict, 'fail'); // 非此處方之藥物
  assert.equal(al(P, mdr, rx([I('LFX', 750), I('MFX', 400)])).verdict, 'fail');
  const inel = al({ ageYears: 1, weightKg: 9 }, ok, { regimenId: '3HP', items: [I('INH', 250, 'weekly'), I('RPT', 300, 'weekly')] });
  assert.ok(codes(inel).includes('ITEM_NOT_CHECKED')); // rifapentine 無法於不適用之處方下檢核 → 明列
});

test('R2 ltbiSwitch：指標對原處方抗藥時新處方為完整療程', () => {
  assert.equal(E.ltbiSwitch({ fromId: '4R', dosesTaken: 100, toId: '9H', ctx: { indexDst: 'rmp_r' } }).remainingDoses, 270);
  assert.equal(E.ltbiSwitch({ fromId: '3HR', dosesTaken: 80, toId: '9FQ', ctx: { indexDst: 'mdr' } }).remainingDoses, 270);
  assert.equal(E.ltbiSwitch({ fromId: '3HP', dosesTaken: 10, toId: '4R', ctx: { indexDst: 'inh_r' } }).remainingDoses, 120);
  assert.equal(E.ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '4R', ctx: { indexDst: 'susceptible' } }).remainingDoses, 80);
  assert.equal(E.ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '4R', ctx: { indexDst: 'rmp_r' } }).ok, false); // 新處方倚賴抗藥藥物
  for (const [f, t] of [['6H', '9H'], ['6H', '3HP']]) { const r = E.ltbiSwitch({ fromId: f, toId: t, dosesTaken: 10, indexResistantToOriginal: true }); assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'INELIGIBLE_TARGET'); }
  assert.equal(E.ltbiSwitch({ fromId: '6H', toId: '4R', dosesTaken: 10, indexResistantToOriginal: true }).remainingDoses, 120);
});

test('R7/R8/R16 LTBI 排程與輸入要求', () => {
  const r7 = E.buildSchedule({ startDate: '2024-04-01', ltbiManual: true, phases: E.phasesFromLtbi('3HP', 6) });
  assert.equal(r7.ok, false); assert.equal(r7.errors[0].field, 'ltbiStartDate'); assert.equal(r7.errors[0].code, 'NEEDS_INPUT');
  // 第九輪 L1：已服過劑次之排程須提供中斷資訊（未提供者視為無法判定而不可排程）
  { const blocked = E.buildSchedule({ startDate: '2024-04-01', ltbiStartDate: '2024-01-01', ltbiManual: true, phases: E.phasesFromLtbi('3HP', 6) }); assert.equal(blocked.ok, false); assert.equal(blocked.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); }
  const okS = E.buildSchedule({ startDate: '2024-04-01', ltbiStartDate: '2024-01-01', ltbiManual: true, ltbiInterruption: { lastDoseDate: '2024-03-25' }, phases: E.phasesFromLtbi('3HP', 6) });
  assert.equal(okS.ltbi.deadlineDate, E.addDays('2024-01-01', 119)); assert.equal(okS.valid, false);
  assert.equal(E.buildSchedule({ startDate: '2024-02-12', ltbiStartDate: '2024-01-01', ltbiManual: true, phases: E.phasesFromLtbi('3HP', 6) }).valid, true); // 依已服劑次推算之最長中斷（7 天）≤30 天：不需中斷資訊
  const r8 = E.infantContactPlan({ ageDaysAtExposure: 60, tst1Mm: 7 }); assert.equal(r8.ok, false); assert.deepEqual(r8.needsInput, ['bcgVaccinated']);
  assert.equal(E.ltbiResume({ regimenId: '3HP', startDate: '2024-02-20', dosesTaken: 1, resumeDate: '2024-02-20' }).ok, false); // 第九輪 n8：接續日當天尚不可能已服 1 劑
  const noLast = E.ltbiResume({ regimenId: '3HP', startDate: '2024-02-20', dosesTaken: 1, resumeDate: '2024-04-20' });
  assert.equal(noLast.ok, true); assert.equal(noLast.plausibilityChecked, false); assert.ok(noLast.alerts.some((a) => a.code === 'LTBI_GAP_UNKNOWN' && a.title.includes('未能檢核')));
  const chk = E.ltbiResume({ regimenId: '3HP', startDate: '2024-02-20', dosesTaken: 3, lastDoseDate: '2024-03-05', resumeDate: '2024-03-12', patient: { ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, ctx: ok });
  assert.equal(chk.regimenCheck.eligible, false); assert.ok(chk.alerts.some((a) => a.code === 'LTBI_REGIMEN_INELIGIBLE' && a.level === 'danger'));
});

test('R11/R12 LTBI 審核之標示與限定語', () => {
  const r11 = al({ ageYears: 40, weightKg: 31 }, ok, { regimenId: '9H', items: [I('INH', 300)], plannedDoses: 270 });
  assert.equal(r11.verdict, 'caution'); const f = r11.findings.find((x) => x.code === 'LTBI_DOSE_HIGH'); assert.ok(f.detail.includes('表 6-1 之錠數慣例') && f.detail.includes('並不在表 10-5'));
  assert.equal(al({ ageYears: 40, weightKg: 48 }, ok, { regimenId: '9H', items: [I('INH', 250)], plannedDoses: 270 }).verdict, 'pass');
  const r12 = al(P, ok, { regimenId: '4R', items: [I('RMP', 600)] });
  assert.ok(codes(r12).includes('DOSES_NOT_CHECKED')); assert.equal(r12.dosesChecked, false); assert.equal(r12.verdictQualifier, '療程劑次未檢核');
  assert.equal(al(P, ok, { regimenId: '4R', items: [I('RMP', 600)], plannedDoses: 120 }).verdictQualifier, null);
  assert.equal(aud(P, {}, { items: [F('AKT-4', 4)], monthOfTreatment: 1 }).verdictQualifier, '療程長度未檢核'); assert.equal(aud(P, {}, { items: [F('AKT-4', 4)], plannedTotalMonths: 6, phaseId: 'intensive' }).verdictQualifier, null);
  const lw = al({ ageYears: 40, weightKg: 25 }, ok, { regimenId: '4R', items: [I('RMP', 300)], plannedDoses: 120 });
  assert.ok(lw.findings.some((x) => x.code === 'REC_ALERT_LOW_WEIGHT_ADULT'));
});

test('R13 本工具慣例之規則以 source TOOL 標示', () => {
  for (const id of ['SCHED-FU-RESUME-LAB', 'ICS-EVENTS', 'ICS-DISCREET', 'AUD-VERDICT', 'AUD-REC-ALERT', 'AUD-DOSE-VERYHIGH', 'AUD-DOSE-SLIGHTLY-LOW', 'TB-REGIMEN-INSUFFICIENT', 'TB-DURATION-FLOOR']) { assert.equal(E.RULES[id].source, 'TOOL', id); assert.equal(E.RULES[id].cite.label, '本工具慣例'); }
  assert.equal(E.SOURCE_LABEL.TOOL, '本工具慣例');
  const i = E.assessInterruption({ phase: 'continuation', consecutiveDays: 3, dosesTakenInPhase: 30, dosesPlannedInPhase: 120, rpoB: 'sensitive' });
  assert.ok(i.alerts.some((a) => a.code === 'INT_RESISTANCE')); assert.ok(i.trace.some((t) => t.ruleId === 'INT-TW-RESISTANCE-NOTE'));
});

test('R14/R15 FQ 之腎功能與調劑標示', () => {
  const x = E.recommendLtbi({ ageYears: 50, weightKg: 62, renal: 'ccr_lt30' }, mdr); const g = x.regimens.find((r) => r.id === '9FQ');
  assert.equal(g.drugs[0].drug, 'MFX'); assert.equal(g.individualize, false); assert.equal(g.altDrug.individualize, true); assert.ok(x.alerts.some((a) => a.code === 'LTBI_FQ_RENAL'));
  const inf = E.recommendLtbi({ ageMonths: 8, weightKg: 6 }, mdr).regimens.find((r) => r.id === '9FQ');
  assert.equal(inf.drugs[0].doseMg, 100); assert.equal(inf.drugs[0].individualize, true); assert.equal(inf.drugs[0].needsCompounding, true); assert.equal(inf.altDrug.individualize, true);
  const kid = E.recommendLtbi({ ageYears: 6, weightKg: 20 }, mdr).regimens.find((r) => r.id === '9FQ');
  assert.equal(kid.drugs[0].doseMg, 375); assert.equal(kid.drugs[0].tablets, null); assert.ok(kid.drugs[0].notes.some((n) => n.includes('由藥師調劑')));
  // 僅 INH 100 mg 可表示半顆
  for (const d of ['PZA', 'EMB', 'LFX', 'TBN', 'CS', 'RMP', 'RFB']) for (const w of [20, 33, 37, 45]) { const t = E.calcDose(d, { ageYears: 40, weightKg: w }).tablets; if (t) assert.ok(t.every((u) => Number.isInteger(u.count)), `${d} ${w}`); }
  assert.equal(E.calcDose('INH', { ageYears: 40, weightKg: 49.9 }).tablets[0].count, 2.5);
});
