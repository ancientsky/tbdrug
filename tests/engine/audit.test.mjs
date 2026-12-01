import test from 'node:test';
import assert from 'node:assert/strict';
import { auditTbPrescription, auditLtbiPrescription, normalizeRxItems } from '../../js/engine/index.js';
import { adult, child, assertClean, assertTrace, assertSerializable, ids } from './helpers.mjs';

const tb = (p, d, rx) => { const r = auditTbPrescription(p, d, rx); assertClean(r); assertSerializable(r); if (r.ok) assertTrace(r); return r; };
const lt = (p, c, rx) => { const r = auditLtbiPrescription(p, c, rx); assertClean(r); assertSerializable(r); if (r.ok) assertTrace(r); return r; };
const codes = (r) => r.findings.map((f) => f.code);
const okCtx = { activeTbExcluded: true, cxrWithinMonth: true, indexDst: 'susceptible' };
const S = (code, doseMg, frequency) => ({ code, doseMg, ...(frequency ? { frequency } : {}) });
const F = (code, tablets, frequency) => ({ code, tablets, ...(frequency ? { frequency } : {}) });

test('符合：標準單方、AKT-4、Rifinah+單方', () => {
  const a = tb(adult(62), {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: [S('INH', 300), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(a.verdict, 'pass'); assert.equal(a.verdictLabel, '符合指引'); assert.deepEqual(a.normalized.INH, { mg: 300, mgPerKg: 4.8, frequency: 'daily', sources: ['INH 300 mg'] });
  const b = tb(adult(62), {}, { phaseId: 'intensive', items: [F('AKT-4', 4)] });
  assert.equal(b.verdict, 'pass'); assert.ok(ids(b).includes('AUD-FDC-BAND-OK'));
  const c = tb(adult(62), {}, { monthOfTreatment: 1, items: [F('RFN300', 2), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(c.verdict, 'pass');
  const d = tb(adult(62), {}, { monthOfTreatment: 4, items: [F('AKT-3', 4)] });
  assert.equal(d.verdict, 'pass'); assert.equal(d.expected.phaseId, 'continuation');
  // 分級顆數之成分換算超出單方範圍：仍為符合
  const e = tb(adult(38), {}, { phaseId: 'intensive', items: [F('AKT-4', 3)] });
  assert.equal(e.verdict, 'pass'); assert.ok(codes(e).includes('FDC_BAND_NOTE'));
  const f = tb(adult(52), {}, { phaseId: 'intensive', items: [F('AKT-4', 4)] }); // 50–54 kg 可考慮 4 錠
  assert.equal(f.verdict, 'pass');
  const g = tb(adult(52), {}, { phaseId: 'intensive', items: [F('RFT', 5), S('EMB', 800)] });
  assert.equal(g.verdict, 'pass'); assert.equal(g.findings.find((x) => x.code === 'FDC_BAND_NOTE').level, 'info'); // 第七輪：表列顆數之 Rifater → 符合並附提示（指引表間之差異）
});

test('不符合：缺藥、劑量不足、超過最大劑量、單一藥物', () => {
  const miss = tb(adult(62), {}, { phaseId: 'intensive', items: [S('INH', 300), S('RMP', 600), S('EMB', 1200)] });
  assert.equal(miss.verdict, 'fail'); assert.ok(codes(miss).includes('MISSING_DRUG'));
  const low = tb(adult(62), {}, { phaseId: 'intensive', items: [S('INH', 300), S('RMP', 300), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(low.verdict, 'fail'); const lf = low.findings.find((x) => x.code === 'DOSE_LOW'); assert.ok(lf.expected.includes('600 mg')); assert.ok(lf.actual.includes('300 mg'));
  const over = tb(adult(62), {}, { phaseId: 'intensive', items: [S('INH', 400), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(over.verdict, 'fail'); assert.ok(codes(over).includes('DOSE_OVER_MAX'));
  const mono = tb(adult(62), {}, { items: [S('INH', 300)] });
  assert.equal(mono.verdict, 'fail'); assert.ok(codes(mono).includes('MONOTHERAPY'));
  const dupe = tb(adult(62), {}, { phaseId: 'intensive', items: [F('AKT-4', 4), S('INH', 300)] }); // INH 重複 → 600 mg
  assert.equal(dupe.verdict, 'fail'); assert.equal(dupe.normalized.INH.mg, 600);
  const wrongBand = tb(adult(62), {}, { phaseId: 'intensive', items: [F('AKT-4', 2)] });
  assert.equal(wrongBand.verdict, 'fail'); assert.ok(codes(wrongBand).includes('FDC_BAND_MISMATCH') && codes(wrongBand).includes('DOSE_LOW'));
  const tooMany = tb(adult(45), {}, { phaseId: 'intensive', items: [F('AKT-4', 5)] });
  assert.equal(tooMany.verdict, 'fail');
});

test('需注意：劑量偏高、持續期用 PZA、缺 EMB（藥敏未明）、額外藥物', () => {
  const high = tb(adult(62), {}, { phaseId: 'intensive', items: [S('INH', 300), S('RMP', 600), S('PZA', 2000), S('EMB', 1200)] });
  assert.equal(high.verdict, 'caution'); assert.ok(codes(high).includes('DOSE_HIGH'));
  const pza = tb(adult(62), {}, { phaseId: 'continuation', items: [S('INH', 300), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(pza.verdict, 'caution'); assert.ok(codes(pza).includes('PZA_PROLONGED'));
  const noE = tb(adult(62), {}, { phaseId: 'continuation', items: [F('RFN300', 2)] });
  assert.equal(noE.verdict, 'caution');
  const noEok = tb(adult(62), { dst: { inh: 'S', rmp: 'S' } }, { phaseId: 'continuation', items: [F('RFN300', 2)] });
  assert.equal(noEok.verdict, 'pass');
  const extra = tb(adult(62), {}, { phaseId: 'intensive', items: [F('AKT-4', 4), S('LFX', 750)] });
  assert.equal(extra.verdict, 'caution'); assert.ok(codes(extra).includes('EXTRA_DRUG'));
});

test('腎功能不全：頻率與複方', () => {
  const p = adult(62, { renal: 'ccr_lt30' });
  const good = tb(p, {}, { phaseId: 'intensive', pyridoxine: true, items: [S('INH', 300), S('RMP', 600), S('PZA', 1500, 'tiw'), S('EMB', 1200, 'tiw')] });
  assert.equal(good.verdict, 'pass');
  const daily = tb(p, {}, { phaseId: 'intensive', items: [S('INH', 300), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(daily.verdict, 'fail'); assert.equal(daily.findings.filter((x) => x.code === 'FREQ_MISMATCH').length, 2);
  const akt = tb(p, {}, { phaseId: 'intensive', items: [F('AKT-4', 4)] });
  assert.equal(akt.verdict, 'fail'); assert.ok(codes(akt).includes('FDC_UNSUITABLE'));
  const noB6 = tb(p, {}, { phaseId: 'intensive', pyridoxine: false, items: [S('INH', 300), S('RMP', 600), S('PZA', 1500, 'tiw'), S('EMB', 1200, 'tiw')] });
  assert.equal(noB6.verdict, 'caution'); assert.ok(codes(noB6).includes('B6_MISSING'));
  const inter = tb(adult(62), {}, { phaseId: 'intensive', items: [S('INH', 300, 'tiw'), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(inter.verdict, 'fail');
});

test('禁忌與特殊族群', () => {
  const preg = tb({ ageYears: 30, weightKg: 62, sex: 'F', pregnant: true }, { history: 'relapse', cavitaryOrExtensive: true }, { items: [S('INH', 300), S('RMP', 600), S('PZA', 1500), S('EMB', 1200), S('SM', 900)] });
  assert.equal(preg.verdict, 'fail'); assert.ok(codes(preg).includes('CONTRAINDICATED'));
  const kid = tb(child(3, 14), {}, { phaseId: 'intensive', items: [S('INH', 150), S('RMP', 225), S('PZA', 500), S('EMB', 300)] });
  assert.equal(kid.verdict, 'caution'); assert.ok(codes(kid).includes('EMB_LT4'));
  const kidOk = tb(child(3, 14), {}, { phaseId: 'intensive', items: [F('RHZ-DT', 3)] });
  assert.equal(kidOk.verdict, 'pass');
  const kidAdultFdc = tb(child(10, 35), {}, { phaseId: 'intensive', items: [F('AKT-4', 2)] });
  assert.notEqual(kidAdultFdc.verdict, 'pass');
  const pi = tb(adult(62, { hiv: { positive: true, art: 'pi_or_cobi' } }), {}, { phaseId: 'intensive', plannedTotalMonths: 9, items: [S('INH', 300), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(pi.verdict, 'fail'); assert.ok(codes(pi).includes('RMP_WITH_PI'));
  const piOk = tb(adult(62, { hiv: { positive: true, art: 'pi_ritonavir' } }), {}, { phaseId: 'intensive', plannedTotalMonths: 9, pyridoxine: true, items: [S('INH', 300), S('RFB', 150), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(piOk.verdict, 'caution'); assert.ok(codes(piOk).includes('REC_ALERT_HIV_PI')); // 表 9-1/9-2 註二與 9.3.1 不一致 → 需注意
  const rfb = tb(adult(62), {}, { phaseId: 'intensive', items: [S('INH', 300), S('RFB', 300), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(rfb.verdict, 'caution'); assert.ok(codes(rfb).includes('RFB_FOR_RMP'));
  const rpt = tb(adult(62), {}, { items: [F('HP-FDC', 3)] });
  assert.equal(rpt.verdict, 'fail'); assert.ok(codes(rpt).includes('RPT_IN_TB'));
});

test('療程、反應不佳只加一藥、RR-TB 用一線藥', () => {
  const items = [S('INH', 300), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)];
  assert.equal(tb(adult(62), { cavitaryOrExtensive: true }, { phaseId: 'intensive', plannedTotalMonths: 6, items }).verdict, 'fail');
  assert.equal(tb(adult(62), { cavitaryOrExtensive: true }, { phaseId: 'intensive', plannedTotalMonths: 9, items }).verdict, 'pass');
  assert.equal(tb(adult(62), { site: 'cns' }, { phaseId: 'intensive', plannedTotalMonths: 9, items }).verdict, 'fail');
  assert.equal(tb(adult(62), { site: 'cns' }, { phaseId: 'intensive', plannedTotalMonths: 12, items }).verdict, 'pass');
  const long = tb(adult(62), {}, { phaseId: 'intensive', plannedTotalMonths: 12, items });
  assert.equal(long.verdict, 'pass'); assert.ok(codes(long).includes('DURATION_LONG'));
  const add = tb(adult(62), {}, { phaseId: 'continuation', items: [S('INH', 300), S('RMP', 600), S('EMB', 1200), S('LFX', 750)], addedDrugs: ['LFX'], poorResponse: true });
  assert.equal(add.verdict, 'fail'); assert.ok(codes(add).includes('SINGLE_DRUG_ADDITION'));
  const rr = tb(adult(62), { dst: { rmp: 'R' } }, { items });
  assert.equal(rr.verdict, 'fail'); assert.ok(codes(rr).includes('FIRST_LINE_IN_RR') && codes(rr).includes('NEEDS_EXPERT_REVIEW'));
  const rr2 = tb(adult(62), { dst: { rmp: 'R' } }, { items: [S('LFX', 750), S('LZD', 600), S('CS', 750)] });
  assert.equal(rr2.verdict, 'fail'); assert.ok(codes(rr2).includes('INSUFFICIENT_DR_REGIMEN')); // 僅 3 種
  const rr3 = tb(adult(62), { dst: { rmp: 'R' } }, { items: [S('LFX', 750), S('LZD', 600), S('CS', 750), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(rr3.verdict, 'fail'); assert.ok(codes(rr3).includes('DR_AUDIT_SCOPE')); // 第四輪：未證實敏感之 PZA/EMB 不計為有效藥物
  const rr4 = tb(adult(62), { dst: { rmp: 'R', pza: 'S' } }, { items: [S('LFX', 750), S('LZD', 600), S('CS', 750), S('PZA', 1500), S('EMB', 1200)] });
  assert.equal(rr4.verdict, 'caution'); assert.ok(codes(rr4).includes('DR_AUDIT_SCOPE'));
  const hr = tb(adult(62), { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' }, { plannedTotalMonths: 6, items: [S('RMP', 600), S('EMB', 1200), S('PZA', 1500), S('LFX', 750)] });
  assert.equal(hr.verdict, 'pass');
  const hrM = tb(adult(62), { dst: { inh: 'R', rmp: 'S' } }, { items: [S('RMP', 600), S('EMB', 1200), S('PZA', 1500), S('MFX', 400)] });
  assert.equal(hrM.verdict, 'pass');
});

test('審核無效輸入', () => {
  for (const [p, d, rx] of [[adult(62), {}, {}], [adult(62), {}, { items: [] }], [adult(62), {}, { items: [{ code: 'XXX', doseMg: 5 }] }], [adult(62), {}, { items: [S('INH', -5)] }], [adult(62), {}, { items: [F('AKT-4', 0.3)] }],
    [adult(62), {}, { items: [S('INH', 300, 'hourly')] }], [{}, {}, { items: [S('INH', 300)] }], [adult(62), {}, { items: [S('INH', 300)], monthOfTreatment: 0 }], [adult(62), {}, { items: [S('INH', 300)], plannedTotalMonths: -1 }]]) {
    const r = auditTbPrescription(p, d, rx); assert.equal(r.ok, false); assert.equal(r.verdict, null); assert.ok(r.errors.length);
  }
  assert.equal(normalizeRxItems([F('AKT-4', 4), S('EMB', 400)]).drugs.EMB.mg, 1500);
});

test('LTBI 審核', () => {
  const hp = lt(adult(62), okCtx, { regimenId: '3HP', plannedDoses: 12, dot: true, items: [F('HP-FDC', 3)] });
  assert.equal(hp.verdict, 'pass');
  const hpSingles = lt(adult(62), okCtx, { regimenId: '3HP', plannedDoses: 12, dot: true, items: [S('INH', 900, 'weekly'), S('RPT', 900, 'weekly')] });
  assert.equal(hpSingles.verdict, 'pass');
  assert.equal(lt(adult(62), okCtx, { regimenId: '3HP', items: [S('INH', 900, 'weekly'), S('RPT', 750, 'weekly')] }).verdict, 'fail');
  assert.equal(lt(adult(62), okCtx, { regimenId: '3HP', items: [S('INH', 900), S('RPT', 900)] }).verdict, 'fail'); // 每日給 3HP 劑量
  assert.equal(lt(adult(62), okCtx, { regimenId: '3HP', plannedDoses: 10, courseType: 'new', items: [F('HP-FDC', 3)] }).verdict, 'fail');
  assert.equal(lt(adult(62), okCtx, { regimenId: '3HP', plannedDoses: 10, items: [F('HP-FDC', 3)] }).verdict, 'caution'); // 第十輪 m3：未提供療程類型 → 可能為剩餘劑次，需注意並帶限定語
  assert.equal(lt(adult(62), okCtx, { regimenId: '3HP', dot: false, items: [F('HP-FDC', 3)] }).verdict, 'caution');
  assert.equal(lt(adult(45), okCtx, { regimenId: '3HP', items: [F('HP-FDC', 3)] }).verdict, 'fail'); // <50 kg 不可用 HP 複方
  assert.equal(lt(adult(62), okCtx, { regimenId: '3HP', items: [F('HP-FDC', 2)] }).verdict, 'fail');
  assert.equal(lt({ ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, okCtx, { regimenId: '3HP', items: [F('HP-FDC', 3)] }).verdict, 'fail');
  assert.equal(lt(child(1, 9), okCtx, { regimenId: '3HP', items: [S('INH', 250, 'weekly'), S('RPT', 300, 'weekly')] }).verdict, 'fail');
  assert.equal(lt(child(10, 30), okCtx, { regimenId: '1HP', items: [S('INH', 300), S('RPT', 300)] }).verdict, 'fail');
  assert.equal(lt(adult(62), okCtx, { regimenId: '1HP', plannedDoses: 28, items: [S('INH', 300), S('RPT', 600)] }).verdict, 'pass');
  assert.equal(lt(adult(62), okCtx, { regimenId: '4R', plannedDoses: 120, items: [S('RMP', 600)] }).verdict, 'pass');
  assert.equal(lt(adult(62), okCtx, { regimenId: '4R', items: [S('RMP', 300)] }).verdict, 'fail');
  assert.equal(lt(adult(62), okCtx, { regimenId: '4R', items: [S('RMP', 900)] }).verdict, 'fail');
  assert.equal(lt(adult(62), okCtx, { regimenId: '9H', plannedDoses: 270, items: [S('INH', 300)] }).verdict, 'pass');
  assert.equal(lt(adult(62), okCtx, { regimenId: '9H', items: [S('INH', 300), S('RMP', 600)] }).verdict, 'fail');
  assert.equal(lt(adult(62), okCtx, { regimenId: '3HR', items: [F('RFN300', 2)] }).verdict, 'pass');
  assert.equal(lt(adult(62), { ...okCtx, indexDst: 'inh_r' }, { regimenId: '9H', items: [S('INH', 300)] }).verdict, 'fail');
  assert.equal(lt(adult(62), { ...okCtx, indexDst: 'rmp_r' }, { regimenId: '4R', items: [S('RMP', 600)] }).verdict, 'fail');
  assert.equal(lt(adult(62), { ...okCtx, indexDst: 'mdr' }, { regimenId: '9FQ', plannedDoses: 270, dot: true, items: [S('LFX', 750)] }).verdict, 'pass');
  assert.equal(lt(adult(62), { ...okCtx, indexDst: 'mdr' }, { regimenId: '9FQ', items: [S('MFX', 400), S('EMB', 1200)] }).verdict, 'pass');
  assert.equal(lt(adult(62), { ...okCtx, indexDst: 'mdr' }, { regimenId: '9FQ', items: [S('LFX', 750), S('MFX', 400)] }).verdict, 'fail');
  assert.equal(lt(child(6, 20), okCtx, { regimenId: '9H', items: [S('INH', 200)] }).verdict, 'pass');
  assert.equal(lt(child(6, 20), okCtx, { regimenId: '9H', items: [S('INH', 100)] }).verdict, 'fail');
  assert.equal(lt(adult(62), {}, { regimenId: '4R', items: [S('RMP', 600)] }).verdict, 'fail'); // 未排除活動性結核：不符合
  for (const bad of [[adult(62), okCtx, {}], [adult(62), okCtx, { regimenId: 'XX', items: [S('INH', 300)] }], [{}, okCtx, { regimenId: '9H', items: [S('INH', 300)] }], [adult(62), okCtx, { regimenId: '9H', items: [S('INH', 300)], plannedDoses: 0 }]]) assert.equal(auditLtbiPrescription(...bad).ok, false);
});
