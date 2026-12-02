import test from 'node:test';
import assert from 'node:assert/strict';
import { calcDose, checkDoseAgainstRange, DRUGS, normalizePatient } from '../../js/engine/index.js';
import { adult, child, assertClean, assertTrace, ids } from './helpers.mjs';

const dose = (d, p, c) => calcDose(d, p, c);

test('成人 INH/RMP：表 6-1（≥50 kg：INH 300、RMP 600；<50 kg：RMP 450）', () => {
  for (const w of [50, 54, 55, 55.9, 56, 70, 71, 75, 76, 90, 120, 250]) {
    assert.equal(dose('INH', adult(w)).doseMg, 300, `INH ${w}`);
    assert.equal(dose('RMP', adult(w)).doseMg, 600, `RMP ${w}`);
  }
  for (const w of [40, 45, 49.9]) assert.equal(dose('RMP', adult(w)).doseMg, 450, `RMP ${w}`);
  for (const w of [38, 40, 45]) assert.equal(dose('INH', adult(w)).doseMg, 200, `INH ${w}`);
  assert.equal(dose('INH', adult(49.9)).doseMg, 250);
  // tablets
  assert.deepEqual(dose('INH', adult(60)).tablets[0], { strengthMg: 100, count: 3, label: 'isoniazid 100 mg × 3 顆' });
  assert.equal(dose('RMP', adult(60)).tablets[0].strengthMg, 300);
  assert.equal(dose('RMP', adult(60)).tablets[0].count, 2);
  assert.equal(dose('RMP', adult(45)).tablets[0].strengthMg, 150);
  assert.equal(dose('RMP', adult(45)).tablets[0].count, 3);
});

test('成人 INH/RMP <50 kg 落在 mg/kg 容許範圍', () => {
  for (let w = 30; w < 50; w += 0.5) {
    const i = dose('INH', adult(w)), r = dose('RMP', adult(w));
    assert.ok(i.doseMg / w >= 4 - 0.05 && i.doseMg / w <= 6 + 0.05, `INH ${w} ${i.doseMg}`);
    assert.ok(r.doseMg / w >= 8 - 0.05 && r.doseMg / w <= 12 + 0.05, `RMP ${w} ${r.doseMg}`);
    assert.ok(i.doseMg <= 300 && r.doseMg <= 600);
  }
});

test('成人 PZA/EMB 體重分級邊界（表 6-1）', () => {
  const table = [
    [40, 1000, 800], [54, 1000, 800], [55, 1000, 800], [55.9, 1000, 800],
    [56, 1500, 1200], [70, 1500, 1200], [71, 1500, 1200], [75, 1500, 1200], [75.9, 1500, 1200],
    [76, 2000, 1600], [90, 2000, 1600], [120, 2000, 1600], [250, 2000, 1600],
  ];
  for (const [w, pza, emb] of table) {
    const z = dose('PZA', adult(w)), e = dose('EMB', adult(w));
    assert.equal(z.doseMg, pza, `PZA ${w}`); assert.equal(e.doseMg, emb, `EMB ${w}`);
    assert.equal(z.basis, 'adult_band'); assert.equal(z.frequency, 'daily');
    assert.equal(z.tablets[0].count, pza / 500); assert.equal(e.tablets[0].count, emb / 400);
  }
});

test('成人 <40 kg：PZA/EMB 依 mg/kg', () => {
  for (const w of [30, 32, 35, 37, 37.9, 38, 39.9]) {
    const z = dose('PZA', adult(w)), e = dose('EMB', adult(w));
    assert.ok(ids(z).includes('DOSE-ADULT-LOWWT'));
    assert.ok(z.doseMg / w >= 15 && z.doseMg / w <= 30.05, `PZA ${w} ${z.doseMg}`);
    assert.ok(e.doseMg / w >= 14.95 && e.doseMg / w <= 20.05, `EMB ${w} ${e.doseMg}`);
  }
  const low = dose('EMB', adult(29.9));
  assert.ok(low.individualize); assert.ok(ids(low).includes('DOSE-EXTREME-WEIGHT'));
  assert.ok(low.alerts.some((a) => a.code === 'LOW_WEIGHT_ADULT'));
});

test('分級劑量超出文字範圍時標示為符合分級而非錯誤', () => {
  const e = dose('EMB', adult(56));
  assert.equal(e.doseMg, 1200); assert.equal(e.inRange, true); assert.equal(e.bandConformant, true);
  assert.ok(e.notes.join('').includes('略高'));
  const e2 = dose('EMB', adult(54));
  assert.equal(e2.bandConformant, true); assert.ok(e2.notes.join('').includes('略低'));
  assert.ok(!ids(e2).includes('DOSE-MAX-CAP'));
  const e3 = dose('EMB', adult(120));
  assert.ok(ids(e3).includes('DOSE-MAX-CAP'));
});

test('腎功能不全：EMB/PZA 劑量不變、每週 3 次；INH/RMP 不變', () => {
  for (const renal of ['ccr_lt30', 'hemodialysis']) {
    for (const w of [45, 60, 80]) {
      const p = adult(w, { renal });
      for (const d of ['PZA', 'EMB']) {
        const x = dose(d, p);
        assert.equal(x.frequency, 'tiw'); assert.equal(x.doseMg, dose(d, adult(w)).doseMg);
        assert.ok(ids(x).includes('DOSE-RENAL-TIW'));
      }
      for (const d of ['INH', 'RMP']) {
        const x = dose(d, p);
        assert.equal(x.frequency, 'daily'); assert.equal(x.doseMg, dose(d, adult(w)).doseMg);
        assert.ok(ids(x).includes('DOSE-RENAL-NOCHANGE'));
      }
    }
  }
  assert.ok(ids(dose('INH', adult(60, { renal: 'hemodialysis' }))).includes('DOSE-HD-TIMING'));
  assert.ok(!ids(dose('INH', adult(60, { renal: 'ccr_lt30' }))).includes('DOSE-HD-TIMING'));
});

test('rifabutin：體重分級、腎功能減半、PI 150 mg', () => {
  for (const [w, mg] of [[25, 150], [30, 150], [30.9, 150], [31, 225], [45, 225], [45.9, 225], [46, 300], [90, 300]]) assert.equal(dose('RFB', adult(w)).doseMg, mg, `RFB ${w}`);
  assert.equal(dose('RFB', adult(60, { renal: 'ccr_lt30' })).doseMg, 150);
  assert.equal(dose('RFB', adult(40, { renal: 'ccr_lt30' })).doseMg, 112.5);
  const pi = dose('RFB', adult(60, { hiv: { positive: true, art: 'pi_or_cobi' } }));
  assert.equal(pi.doseMg, 150); assert.ok(pi.alerts.some((a) => a.code === 'RFB_DRVC'));
  const both = dose('RFB', adult(60, { renal: 'ccr_lt30', hiv: { positive: true, art: 'pi_or_cobi' } }));
  assert.ok(both.individualize); assert.equal(both.doseMg, 150);
});

test('aminoglycoside：標準、高齡/低體重、腎功能、禁忌', () => {
  const std = dose('SM', adult(60));
  assert.equal(std.doseMg, 900); assert.equal(std.frequency, 'daily');
  assert.equal(dose('SM', adult(80)).doseMg, 1000);
  assert.equal(dose('KM', adult(70)).doseMg, 1000);
  const old = dose('SM', adult(60, { ageYears: 75 }));
  assert.equal(old.doseMg, 600); assert.ok(ids(old).includes('DOSE-AG-ELDERLY'));
  const lowW = dose('SM', adult(42));
  assert.ok(lowW.doseMg <= 750); assert.ok(ids(lowW).includes('DOSE-AG-ELDERLY'));
  const oldHeavy = dose('AMK', adult(100, { ageYears: 61 }));
  assert.ok(oldHeavy.doseMg <= 750);
  const renal = dose('SM', adult(60, { renal: 'hemodialysis' }));
  assert.equal(renal.frequency, 'biw_tiw'); assert.ok(renal.alerts.some((a) => a.code === 'AG_RENAL'));
  for (const d of ['SM', 'KM', 'AMK']) {
    for (const extra of [{ sex: 'F', pregnant: true, ageYears: 30 }, { conditions: { hearingImpairment: true } }, { conditions: { myastheniaGravis: true } }]) {
      const x = dose(d, adult(60, extra));
      assert.equal(x.contraindicated, true); assert.equal(x.doseMg, null);
      assert.ok(x.alerts.some((a) => a.level === 'danger'));
    }
  }
});

test('二線藥：LFX/MFX/TBN/CS/PAS/LZD', () => {
  for (const [w, mg] of [[40, 500], [45, 500], [49.9, 500], [50, 750], [60, 750], [66, 750], [75, 750], [100, 750], [100.1, 1000], [110, 1000], [140, 1000]]) { const x = dose('LFX', adult(w)); assert.equal(x.doseMg, mg, `LFX ${w}`); const n = x.alerts.find((a) => a.code === 'LFX_DOSE_NOTE'); assert.equal(n.level, 'info'); assert.ok(n.detail.includes('通常給予 750 mg/day') && n.detail.includes('7.5~10 mg/kg')); }
  const lr = dose('LFX', adult(60, { renal: 'ccr_lt30' }));
  assert.equal(lr.frequency, 'tiw'); assert.ok(lr.doseMg >= 750 && lr.doseMg <= 1000);
  assert.equal(dose('MFX', adult(60)).doseMg, 400);
  assert.equal(dose('MFX', adult(60, { renal: 'ccr_lt30' })).frequency, 'daily');
  const t = dose('TBN', adult(40)); assert.ok(t.doseMg >= 500 && t.doseMg <= 1000); assert.equal(dose('TBN', adult(90)).doseMg <= 1000, true);
  assert.equal(dose('TBN', adult(60, { sex: 'F', pregnant: true, ageYears: 30 })).contraindicated, true);
  const cs = dose('CS', adult(60)); assert.equal(cs.doseMg, 750);
  assert.equal(dose('CS', adult(60, { renal: 'ccr_lt30' })).doseMg, 250);
  assert.equal(dose('CS', adult(60, { conditions: { epilepsy: true } })).contraindicated, true);
  assert.equal(dose('CS', adult(60, { conditions: { psychiatric: true } })).doseMg, null);
  assert.equal(dose('PAS', adult(60)).doseMg, 9000);
  assert.equal(dose('PAS', adult(100)).doseMg, 12000);
  assert.equal(dose('LZD', adult(60)).doseMg, 600);
});

test('兒童一線藥（表 8-2）：所有年齡×體重皆在範圍內且不超過最大劑量', () => {
  for (let age = 0; age <= 17; age++) {
    for (const w of [3, 4, 5, 7, 8, 10, 11, 12, 15, 16, 20, 24, 25, 29.9, 30, 35, 40, 45, 50, 60]) {
      const p = child(age, w);
      const h = dose('INH', p), r = dose('RMP', p), z = dose('PZA', p), e = dose('EMB', p);
      assert.ok(h.doseMg <= 300 && r.doseMg <= 600 && z.doseMg <= 2000 && e.doseMg <= 1600, `max ${age}y ${w}kg`);
      const chk = (x, lo, hi, max) => assert.ok((x.doseMg / w >= lo - 0.05 && x.doseMg / w <= hi + 0.05) || x.doseMg === max || x.inRange === false, `${x.drug} ${age}y ${w}kg ${x.doseMg}`);
      if (w < 30) chk(h, 7, 15, 300); else chk(h, 4, 6, 300);
      chk(r, 10, 20, 600); chk(z, 30, 40, 2000); chk(e, 15, 25, 1600);
      for (const x of [h, r, z, e]) { assert.equal(x.basis, 'peds_mgkg'); assertClean(x); assertTrace(x); }
      assert.equal(!!e.notRecommended, age < 4, `EMB<4 flag ${age}`);
    }
  }
});

test('兒童具體數值', () => {
  assert.equal(dose('INH', child(5, 20)).doseMg, 200);
  assert.equal(dose('RMP', child(5, 20)).doseMg, 300);
  assert.equal(dose('PZA', child(5, 20)).doseMg, 750);
  assert.equal(dose('EMB', child(5, 20)).doseMg, 400);
  assert.equal(dose('EMB', child(5, 20), { embMoreThan2Months: true }).doseMg, 300);
  assert.equal(dose('INH', child(12, 30)).doseMg, 150); // ≥30 kg：4–6 mg/kg
  assert.equal(dose('INH', child(12, 29.9)).doseMg, 300);
  assert.equal(dose('INH', child(16, 60)).doseMg, 300);
  assert.equal(dose('RMP', child(16, 60)).doseMg, 600);
  assert.equal(dose('PZA', child(16, 60)).doseMg, 2000);
  assert.equal(dose('LFX', child(3, 14)).frequency, 'bid');
  assert.equal(dose('LFX', child(8, 25)).doseMg <= 750, true);
  assert.equal(dose('SM', child(8, 25)).doseMg, 750);
  assert.equal(dose('RFB', child(0.5, 6)).rangeMgPerKg[0], 10);
  assert.equal(dose('LZD', child(8, 25)).frequency, 'bid');
  assert.equal(dose('LZD', child(13, 45)).frequency, 'daily');
});

test('極端與無效輸入不丟例外、不輸出劑量', () => {
  const bad = [{}, null, undefined, { ageYears: 40 }, { weightKg: 60 }, { ageYears: -1, weightKg: 60 }, { ageYears: 40, weightKg: 0 }, { ageYears: 40, weightKg: -5 }, { ageYears: 40, weightKg: NaN },
    { ageYears: 40, weightKg: Infinity }, { ageYears: 40, weightKg: '60' }, { ageYears: 121, weightKg: 60 }, { ageYears: 40, weightKg: 301 }, { ageYears: 40, weightKg: 60, renal: 'bad' },
    { ageYears: 40, weightKg: 60, sex: 'M', pregnant: true }, { ageYears: 5, weightKg: 20, sex: 'F', pregnant: true }, { ageYears: 40, weightKg: 60, hiv: { art: 'x' } }];
  for (const p of bad) {
    const r = dose('INH', p);
    assert.equal(r.ok, false); assert.ok(r.errors.length > 0); assert.equal(r.doseMg, undefined);
    assert.ok(r.alerts[0].level === 'danger');
  }
  assert.equal(dose('XXX', adult(60)).ok, false);
  assert.equal(dose('RPT', adult(60)).ok, false);
  for (const [age, w] of [[0, 2], [0, 1], [110, 35], [110, 250], [30, 250], [17.99, 3], [18, 300]]) {
    for (const d of Object.keys(DRUGS).filter((x) => x !== 'RPT')) {
      const r = dose(d, { ageYears: age, weightKg: w, sex: 'M' });
      assert.equal(r.ok, true, `${d} ${age} ${w}`); assertClean(r); assertTrace(r);
      if (r.doseMg != null && r.maxMg != null) assert.ok(r.doseMg <= r.maxMg, `${d} ${age}y ${w}kg ${r.doseMg}>${r.maxMg}`);
    }
  }
  const n = normalizePatient({ ageMonths: 8, weightKg: 7 });
  assert.ok(n.ok); assert.ok(Math.abs(n.patient.ageYears - 8 / 12) < 1e-9); assert.equal(n.patient.isChild, true);
});

test('checkDoseAgainstRange', () => {
  const p = normalizePatient(adult(60)).patient;
  assert.equal(checkDoseAgainstRange('INH', 300, p).status, 'ok');
  assert.equal(checkDoseAgainstRange('INH', 400, p).status, 'over_max');
  assert.equal(checkDoseAgainstRange('INH', 200, p).status, 'low');
  assert.equal(checkDoseAgainstRange('RMP', 450, p).status, 'low');
  assert.equal(checkDoseAgainstRange('PZA', 1000, p).status, 'ok');
  assert.equal(checkDoseAgainstRange('PZA', 2000, p).status, 'high');
  assert.equal(checkDoseAgainstRange('PZA', 500, p).status, 'low');
  assert.equal(checkDoseAgainstRange('EMB', 1400, p).status, 'high');
  assert.equal(checkDoseAgainstRange('EMB', 1600, p).status, 'very_high');
  assert.equal(checkDoseAgainstRange('EMB', 2000, p).status, 'over_max');
  const big = normalizePatient(adult(120)).patient;
  assert.equal(checkDoseAgainstRange('RMP', 600, big).status, 'ok');
  assert.equal(checkDoseAgainstRange('INH', 300, big).status, 'ok');
});
