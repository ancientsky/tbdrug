import test from 'node:test';
import assert from 'node:assert/strict';
import { fdcDose, fdcOptions } from '../../js/engine/index.js';
import { adult, child, assertClean, assertTrace, ids } from './helpers.mjs';

test('AKT-4 / AKT-3 體重分級邊界', () => {
  const table = [[30, 2], [37, 2], [37.9, 2], [38, 3], [49.9, 3], [50, 3], [54, 3], [54.9, 3], [55, 4], [55.9, 4], [56, 4], [70, 4], [70.9, 4], [71, 4], [75, 4], [76, 4], [90, 4], [120, 4]]; // 第六輪 n8：≥71 kg 預設 4 錠（5 錠為「可考慮」之替代）
  for (const code of ['AKT-4', 'AKT-3']) for (const [w, n] of table) {
    const f = fdcDose(code, adult(w));
    assert.equal(f.suitable, true, `${code} ${w}`); assert.equal(f.tablets, n, `${code} ${w}`); assert.equal(f.bandConformant, true);
    assertClean(f); assertTrace(f);
  }
  for (const w of [15, 20, 29.9]) { const f = fdcDose('AKT-4', adult(w)); assert.equal(f.suitable, false); assert.equal(f.tablets, null); }
  const f50 = fdcDose('AKT-4', adult(52));
  assert.equal(f50.altTablets, 4); assert.ok(ids(f50).includes('FDC-AKT-50-54'));
  assert.equal(fdcDose('AKT-4', adult(49.9)).altTablets, undefined);
});

test('AKT-4 成分換算', () => {
  const f = fdcDose('AKT-4', adult(60));
  const m = Object.fromEntries(f.components.map((c) => [c.drug, c.mg]));
  assert.deepEqual(m, { INH: 300, RMP: 600, PZA: 1600, EMB: 1100 });
  assert.ok(f.components.every((c) => c.inRange));
  const f38 = fdcDose('AKT-4', adult(38)); // 3 錠：PZA 1200 = 31.6 mg/kg、EMB 825 = 21.7 mg/kg
  assert.equal(f38.suitable, true);
  assert.ok(f38.alerts.some((a) => a.code === 'FDC_BAND_OUTRANGE' && a.level === 'info'));
  assert.ok(!f38.alerts.some((a) => a.level === 'danger' || a.level === 'warning'));
});

test('Rifater：每 10 kg 1 錠、最多 5 錠、<40 kg 與需 >5 錠者不適用', () => {
  for (const [w, n] of [[40, 4], [49.9, 4], [50, 5], [59.9, 5]]) { const f = fdcDose('RFT', adult(w)); assert.equal(f.tablets, n, `${w}`); assert.equal(f.suitable, true); }
  for (const w of [30, 39.9, 60, 76, 120]) { const f = fdcDose('RFT', adult(w)); assert.equal(f.suitable, false, `${w}`); assert.equal(f.tablets, null); }
  const f5 = fdcDose('RFT', adult(50)); // INH 400 mg 超過單方上限：僅資訊提示
  assert.ok(f5.components.find((c) => c.drug === 'INH').overMax);
  assert.ok(f5.alerts.every((a) => a.level !== 'danger')); assert.equal(f5.alerts.find((a) => a.code === 'FDC_BAND_OUTRANGE').level, 'warning'); assert.ok(f5.notes.some((n) => n.includes('高於單方每日最大劑量')));
});

test('Rifinah：≥50 kg RFN300×2；<50 kg RFN150×3', () => {
  assert.equal(fdcDose('RFN300', adult(50)).tablets, 2);
  assert.equal(fdcDose('RFN300', adult(49.9)).suitable, false);
  assert.equal(fdcDose('RFN150', adult(49.9)).tablets, 3);
  assert.equal(fdcDose('RFN150', adult(50)).suitable, false);
  assert.equal(fdcDose('RFN150', adult(29)).suitable, false);
  assert.equal(fdcDose('RFN300', adult(60, { renal: 'ccr_lt30' })).suitable, true);
});

test('腎功能不全：含 PZA 或 EMB 之複方不適用', () => {
  for (const renal of ['ccr_lt30', 'hemodialysis']) for (const code of ['AKT-4', 'RFT', 'AKT-3']) {
    const f = fdcDose(code, adult(55, { renal }));
    assert.equal(f.suitable, false, code); assert.ok(ids(f).includes('FDC-UNSUIT-RENAL'));
    assert.ok(f.alerts.some((a) => a.level === 'danger'));
  }
});

test('兒童：成人複方不適用；可溶錠 4–24 kg', () => {
  assert.equal(fdcDose('AKT-4', child(10, 35)).suitable, false);
  assert.ok(ids(fdcDose('AKT-4', child(10, 35))).includes('FDC-UNSUIT-CHILD'));
  for (const [w, n] of [[4, 1], [7, 1], [7.9, 1], [8, 2], [11, 2], [12, 3], [15, 3], [16, 4], [24, 4], [24.9, 4]]) {
    assert.equal(fdcDose('RHZ-DT', child(3, w)).tablets, n, `RHZ ${w}`);
    assert.equal(fdcDose('RH-DT', child(3, w)).tablets, n, `RH ${w}`);
  }
  for (const w of [3, 3.9, 25, 40]) assert.equal(fdcDose('RHZ-DT', child(6, w)).suitable, false, `${w}`);
  assert.equal(fdcDose('RHZ-DT', adult(20)).suitable, false);
  assert.equal(fdcDose('NOPE', adult(60)).ok, false);
  assert.equal(fdcDose('AKT-4', { ageYears: 30 }).ok, false);
});

test('fdcOptions：HRZE 組合與補充單方', () => {
  const o = fdcOptions(adult(62), ['INH', 'RMP', 'PZA', 'EMB']);
  assert.equal(o.options[0].product, 'AKT-4'); assert.equal(o.options[0].complements.length, 0);
  const rfn = o.options.find((x) => x.product === 'RFN300');
  assert.deepEqual(rfn.complements.map((c) => c.drug).sort(), ['EMB', 'PZA']);
  assert.ok(!o.options.some((x) => x.product === 'RFN150'));
  const o2 = fdcOptions(adult(45), ['INH', 'RMP']);
  assert.deepEqual(o2.options.map((x) => x.product), ['RFN150']);
  const o3 = fdcOptions(child(3, 14), ['INH', 'RMP', 'PZA']);
  assert.ok(o3.options.some((x) => x.product === 'RHZ-DT' && x.suitable && x.tablets === 3));
  assert.equal(fdcOptions({}, ['INH']).ok, false);
});
