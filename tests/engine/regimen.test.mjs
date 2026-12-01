import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendTbRegimen, intoleranceRegimen, parseRegimenCode, TABLE_5_3 } from '../../js/engine/index.js';
import { adult, child, assertClean, assertTrace, assertAlerts, assertSerializable, ids, hasAlert } from './helpers.mjs';

const rec = (p, d = {}) => { const r = recommendTbRegimen(p, d); assertClean(r); assertSerializable(r); if (r.ok) { assertTrace(r); assertAlerts(r); } return r; };
const drugsOf = (ph, role = 'core') => ph.drugs.filter((x) => x.role === role && !x.contraindicated).map((x) => x.drug);

test('新病人標準處方 2HRZE/4HRE，1 個月 30 天', () => {
  const r = rec(adult(62));
  assert.equal(r.category, 'standard'); assert.equal(r.regimenCode, '2HRZE / 4HRE');
  assert.deepEqual(r.totalMonths, { min: 6, max: 6 });
  assert.deepEqual(drugsOf(r.phases[0]), ['INH', 'RMP', 'PZA', 'EMB']);
  assert.deepEqual(drugsOf(r.phases[1]), ['INH', 'RMP', 'EMB']);
  assert.deepEqual(r.phases[0].doses, { min: 60, max: 60 }); assert.deepEqual(r.phases[1].doses, { min: 120, max: 120 });
  assert.ok(ids(r).includes('TB-STD-NEW'));
  assert.ok(r.phases[0].fdcOptions.some((o) => o.product === 'AKT-4' && o.tablets === 4));
  assert.ok(r.monitoring.length >= 6);
  assert.equal(r.referral, false);
});

test('全敏感：持續期 EMB 可停用', () => {
  const r = rec(adult(62), { dst: { inh: 'S', rmp: 'S' } });
  assert.equal(r.regimenCode, '2HRZE / 4HR(E)');
  assert.deepEqual(drugsOf(r.phases[1], 'optional'), ['EMB']);
  assert.ok(ids(r).includes('TB-CONT-STOP-EMB'));
});

test('持續期延長為 7 個月：開洞/廣泛、2 個月培養陽性、未全程 PZA（任一）', () => {
  for (const [d, rule] of [[{ cavitaryOrExtensive: true }, 'TB-CONT-7M-CAVITY'], [{ month2CulturePositive: true }, 'TB-CONT-7M-CULTURE'], [{ pzaFullIntensive: false }, 'TB-CONT-7M-NOPZA']]) {
    const r = rec(adult(62), d);
    assert.deepEqual(r.totalMonths, { min: 9, max: 9 }); assert.deepEqual(r.phases[1].months, { min: 7, max: 7 });
    assert.equal(r.phases[1].doses.min, 210); assert.ok(ids(r).includes(rule));
  }
});

test('再治（DST 未知）：全程 HRZE 6–9 個月、送驗抗藥基因、開洞可加 SM', () => {
  for (const history of ['relapse', 'after_ltfu', 'after_failure', 'other_previously_treated']) {
    const r = rec(adult(62), { history });
    assert.equal(r.category, 'retreatment_empiric'); assert.equal(r.phases.length, 1);
    assert.deepEqual(drugsOf(r.phases[0]), ['INH', 'RMP', 'PZA', 'EMB']);
    assert.deepEqual(r.totalMonths, { min: 6, max: 9 });
    assert.ok(hasAlert(r, 'RETREAT_MOLECULAR')); assert.ok(ids(r).includes('TB-RETREAT-MOLECULAR'));
    assert.equal(hasAlert(r, 'FAILURE'), history === 'after_failure');
  }
  const sm = rec(adult(62), { history: 'relapse', cavitaryOrExtensive: true });
  const s = sm.phases[0].drugs.find((x) => x.drug === 'SM');
  assert.equal(s.role, 'optional'); assert.equal(s.onlyFirstMonths, 2); assert.equal(s.doseMg, 950);
  const preg = rec(adult(62, { sex: 'F', pregnant: true, ageYears: 30 }), { history: 'relapse', cavitaryOrExtensive: true });
  const ps = preg.phases[0].drugs.find((x) => x.drug === 'SM');
  assert.equal(ps.contraindicated, true); assert.equal(ps.doseMg, null);
  const sens = rec(adult(62), { history: 'relapse', dst: { inh: 'S', rmp: 'S' } });
  assert.equal(sens.category, 'standard'); assert.ok(ids(sens).includes('TB-RETREAT-DST-S'));
});

test('RMP 抗藥（DST 或分子檢測）：一律轉介 TMTC，不輸出處方', () => {
  for (const d of [{ dst: { rmp: 'R' } }, { rmpMolecular: 'resistant' }, { dst: { rmp: 'R', inh: 'R' } }, { dst: { rmp: 'S' }, rmpMolecular: 'resistant' }, { dst: { rmp: 'R', inh: 'R', fq: 'R' } }, { dst: { rmp: 'R', fq: 'R', bdq: 'R' } }]) {
    for (const p of [adult(62), child(6, 20), adult(55, { sex: 'F', pregnant: true, ageYears: 28 })]) {
      const r = rec(p, d);
      assert.equal(r.referral, true); assert.equal(r.category, 'mdr_rr_referral'); assert.equal(r.phases.length, 0);
      assert.ok(hasAlert(r, 'DR_REFERRAL')); assert.ok(r.drOptions.length === 4);
    }
  }
  assert.equal(rec(adult(62), { dst: { rmp: 'R' } }).classification, 'RR-TB');
  assert.equal(rec(adult(62), { dst: { rmp: 'R', inh: 'R' } }).classification, 'MDR-TB');
  assert.equal(rec(adult(62), { dst: { rmp: 'R', inh: 'R', fq: 'R' } }).classification, 'pre-XDR-TB');
  assert.equal(rec(adult(62), { dst: { rmp: 'R', fq: 'R', lzd: 'R' } }).classification, 'XDR-TB');
  const kid = rec(child(6, 20), { dst: { rmp: 'R' } });
  assert.equal(kid.drOptions.find((o) => o.id === 'bpalm').applicable, false);
  const pregnant = rec(adult(55, { sex: 'F', pregnant: true, ageYears: 28 }), { dst: { rmp: 'R' } });
  assert.equal(pregnant.drOptions.find((o) => o.id === 'bpal').applicable, false);
  assert.equal(pregnant.drOptions.find((o) => o.id === 'long').applicable, true);
  const cns = rec(adult(62), { dst: { rmp: 'R' }, site: 'cns' });
  assert.equal(cns.drOptions.find((o) => o.id === '9m_oral').applicable, false);
  assert.equal(cns.drOptions.find((o) => o.id === 'bpalm').applicable, false);
  const pre = rec(adult(62), { dst: { rmp: 'R', fq: 'R' } });
  assert.equal(pre.drOptions.find((o) => o.id === 'bpal').applicable, true);
  assert.equal(pre.drOptions.find((o) => o.id === 'bpalm').applicable, false);
});

test('Hr-TB：6 (H)REZ + LFX', () => {
  const pend = rec(adult(62), { dst: { inh: 'R' } }); // RMP 未確認：不可加 LFX
  assert.equal(pend.category, 'hr_tb'); assert.ok(hasAlert(pend, 'HR_RMP_UNKNOWN')); assert.equal(pend.alerts[0].level, 'danger');
  assert.deepEqual(drugsOf(pend.phases[0]), ['RMP', 'EMB', 'PZA']); assert.ok(drugsOf(pend.phases[0], 'optional').includes('LFX'));
  assert.ok(!hasAlert(rec(adult(62), { dst: { inh: 'R' }, rmpMolecular: 'sensitive' }), 'HR_RMP_UNKNOWN'));
  const r = rec(adult(62), { dst: { inh: 'R', rmp: 'S' } });
  assert.equal(r.category, 'hr_tb'); assert.deepEqual(r.totalMonths, { min: 6, max: 6 });
  assert.deepEqual(drugsOf(r.phases[0]), ['RMP', 'EMB', 'PZA', 'LFX']);
  assert.deepEqual(drugsOf(r.phases[0], 'optional'), ['INH']);
  assert.ok(hasAlert(r, 'HR_EXCLUDE_RR')); assert.ok(hasAlert(r, 'HR_NO_MOLECULAR'));
  const renal = rec(adult(62, { renal: 'ccr_lt30' }), { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' });
  const f = Object.fromEntries(renal.phases[0].drugs.map((x) => [x.drug, x.frequency]));
  assert.equal(f.EMB, 'tiw'); assert.equal(f.PZA, 'tiw'); assert.equal(f.LFX, 'tiw'); assert.equal(f.RMP, 'daily');
  const extra = rec(adult(62), { dst: { inh: 'R', rmp: 'S', emb: 'R' } }); // 第三輪 C1：Hr-TB 另有一線藥不可用 → 表 5-3 HE 列
  assert.equal(extra.expertConsult, true); assert.equal(extra.category, 'intolerance'); assert.equal(extra.referenceCode, '9RZQ'); assert.ok(hasAlert(extra, 'HR_TABLE53'));
  const late = rec(adult(62), { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true, hrHighRisk: true });
  assert.ok(ids(late).includes('TB-HR-LATE'));
});

test('肺外結核療程', () => {
  const cns = rec(adult(62), { site: 'cns' });
  assert.deepEqual(cns.totalMonths, { min: 12, max: 18 }); assert.ok(cns.adjuncts.some((a) => a.id === 'steroid' && a.strength === 'should'));
  const bone = rec(adult(62), { site: 'bone_joint' });
  assert.deepEqual(bone.totalMonths, { min: 9, max: 12 });
  for (const site of ['lymph', 'pleural', 'genitourinary', 'abdominal', 'pericardial', 'miliary', 'other_ep']) {
    assert.deepEqual(rec(adult(62), { site }).totalMonths, { min: 6, max: 9 }, site);
    assert.deepEqual(rec(adult(62), { site, pzaFullIntensive: false }).totalMonths, { min: 9, max: 9 }, site);
  }
  assert.ok(rec(adult(62), { site: 'pericardial' }).adjuncts.some((a) => a.id === 'steroid' && a.strength === 'consider'));
});

test('HIV：9 個月、神經系統 12 個月以上、PI 改 rifabutin、INSTI 加倍、ART 時機', () => {
  const h = rec(adult(62, { hiv: { positive: true, art: 'none', cd4: 30 } }));
  assert.deepEqual(h.totalMonths, { min: 9, max: 9 }); assert.ok(h.alerts.find((a) => a.code === 'HIV_ART_TIMING').detail.includes('2 週內'));
  const hc = rec(adult(62, { hiv: { positive: true, art: 'dtg', cd4: 300 } }), { site: 'cns' });
  assert.deepEqual(hc.totalMonths, { min: 12, max: 18 }); assert.ok(hasAlert(hc, 'HIV_INSTI'));
  const pi = rec(adult(62, { hiv: { positive: true, art: 'pi_ritonavir' } }));
  assert.ok(!pi.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RMP')));
  const rfb = pi.phases[0].drugs.find((x) => x.drug === 'RFB');
  assert.equal(rfb.doseMg, 150); assert.equal(pi.phases[0].fdcOptions.length, 0);
  assert.ok(pi.adjuncts.some((a) => a.id === 'pyridoxine'));
  const piKid = rec(child(8, 25, { hiv: { positive: true, art: 'pi_ritonavir' } }));
  assert.ok(hasAlert(piKid, 'HIV_PI')); assert.ok(!piKid.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RMP'))); assert.equal(piKid.phases[0].drugs.find((x) => x.drug === 'RFB').individualize, true);
  assert.ok(hasAlert(rec(adult(62, { hiv: { positive: true, art: 'nnrti' } })), 'HIV_ART_UNSPECIFIED'));
});

test('懷孕＋HIV＋CCr<30 複合情境', () => {
  const r = rec({ ageYears: 32, weightKg: 52, sex: 'F', pregnant: true, renal: 'ccr_lt30', hiv: { positive: true, art: 'dtg', cd4: 180 } });
  assert.deepEqual(r.totalMonths, { min: 9, max: 9 });
  const f = Object.fromEntries(r.phases[0].drugs.map((x) => [x.drug, x.frequency]));
  assert.deepEqual(f, { INH: 'daily', RMP: 'daily', PZA: 'tiw', EMB: 'tiw' });
  const b6 = r.adjuncts.find((a) => a.id === 'pyridoxine');
  assert.equal(b6.strength, 'should'); assert.ok(b6.reasons.includes('懷孕') && b6.reasons.includes('腎功能不全') && b6.reasons.includes('感染 HIV'));
  for (const ph of r.phases) for (const o of ph.fdcOptions) if (['AKT-4', 'AKT-3', 'RFT'].includes(o.product)) assert.equal(o.suitable, false);
  assert.ok(r.phases[0].fdcOptions.some((o) => o.product === 'RFN300' && o.suitable));
  assert.ok(hasAlert(r, 'PREGNANCY') && hasAlert(r, 'RENAL') && hasAlert(r, 'HIV_INSTI'));
  assert.ok(!hasAlert(r, 'OCP'));
});

test('共病提示：抗凝血劑、移植、痛風、肝病、視力風險、避孕藥、哺乳', () => {
  const r = rec({ ageYears: 70, weightKg: 58, sex: 'F', conditions: { anticoagulant: true, transplant: true, gout: true, chronicLiverDisease: true, diabetes: true } });
  for (const c of ['ANTICOAGULANT', 'TRANSPLANT', 'GOUT', 'LIVER', 'EMB_RISK']) assert.ok(hasAlert(r, c), c);
  assert.ok(r.adjuncts.find((a) => a.id === 'pyridoxine').reasons.includes('糖尿病'));
  assert.ok(hasAlert(rec({ ageYears: 25, weightKg: 50, sex: 'F' }), 'OCP'));
  assert.ok(hasAlert(rec({ ageYears: 25, weightKg: 50, sex: 'F', breastfeeding: true }), 'BREASTFEEDING'));
});

test('兒童（表 8-1）', () => {
  const std = rec(child(8, 25));
  assert.equal(std.category, 'pediatric'); assert.equal(std.regimenCode, '2HRZE / 4HR'); assert.deepEqual(std.totalMonths, { min: 6, max: 6 });
  const lt4 = rec(child(2, 12));
  assert.equal(lt4.regimenCode, '2HRZ / 4HR');
  assert.equal(lt4.phases[0].drugs.find((x) => x.drug === 'EMB').role, 'omitted');
  assert.ok(lt4.phases[0].fdcOptions.some((o) => o.product === 'RHZ-DT' && o.tablets === 3));
  assert.ok(lt4.phases[1].fdcOptions.some((o) => o.product === 'RH-DT' && o.tablets === 3));
  const men = rec(child(3, 14), { site: 'cns' });
  assert.deepEqual(men.totalMonths, { min: 12, max: 12 });
  assert.deepEqual(drugsOf(men.phases[0]), ['INH', 'RMP', 'PZA']);
  assert.equal(men.phases[0].choices[0].options.length, 4);
  assert.ok(men.adjuncts.some((a) => a.id === 'steroid' && a.strength === 'should'));
  assert.ok(!men.phases.some((ph) => ph.drugs.some((x) => x.drug === 'EMB')));
  const sev = rec(child(10, 30), { site: 'bone_joint' });
  assert.deepEqual(sev.totalMonths, { min: 9, max: 12 }); assert.deepEqual(drugsOf(sev.phases[1]), ['INH', 'RMP']);
  const hiv = rec(child(10, 30, { hiv: { positive: true, art: 'dtg' } }));
  assert.deepEqual(hiv.totalMonths, { min: 9, max: 12 }); assert.deepEqual(drugsOf(hiv.phases[1]), ['INH', 'RMP', 'EMB']);
  assert.equal(hiv.phases[1].drugs.find((x) => x.drug === 'EMB').targetMgPerKg, 15);
  const noZ = rec(child(10, 30), { intolerant: ['Z'] });
  assert.equal(noZ.regimenCode, '9HR'); assert.deepEqual(noZ.totalMonths, { min: 9, max: 9 });
  assert.ok(hasAlert(rec(child(10, 30), { history: 'relapse' }), 'PEDS_CONSULT'));
  assert.ok(rec(child(10, 30), { site: 'pleural' }).adjuncts.some((a) => a.id === 'steroid' && a.strength === 'consider'));
});

test('表 5-3：每一列（含 rifabutin 可否使用、有無藥敏）皆可解析並輸出處方', () => {
  for (const [key, row] of Object.entries(TABLE_5_3)) {
    for (const variant of Object.keys(row)) for (const dstKnown of [false, true]) {
      const q = intoleranceRegimen({ cannotUse: key.split(''), rifabutinUsable: variant !== 'nb', dstKnown });
      assert.equal(q.found, true, key); assert.equal(q.code, dstKnown ? row[variant].dst : row[variant].noDst);
      assert.ok(q.parsed.every(Boolean), `${key} parse`);
      const banned = new Set(key.split('').concat(variant === 'nb' ? ['B'] : []));
      for (const seg of q.parsed) for (const L of [...seg.core, ...seg.optional]) assert.ok(!banned.has(L), `${key}/${variant}: ${q.code} contains banned ${L}`);
      const r = rec(adult(62), { intolerant: key.split('').concat(variant === 'nb' ? ['B'] : []), dst: dstKnown ? { inh: 'S', rmp: 'S' } : {} });
      assert.equal(r.category, 'intolerance'); assert.equal(r.referenceCode, q.code); assert.ok(r.phases.length >= 1);
      const norm = (c) => c.replace(/[^A-Z/0-9]/g, '').split('/').map((seg) => seg.replace(/\d+/g, '').split('').sort().join('')).join('/');
      assert.equal(norm(r.regimenCode.replace(/≤\d+/g, '')), norm(q.code), `${r.regimenCode} vs ${q.code}`);
      assert.equal(r.totalMonths.min, q.parsed.reduce((s, x) => s + x.months, 0));
    }
  }
  assert.equal(intoleranceRegimen({ cannotUse: ['H'], dstKnown: false }).code, '9REZS');
  assert.equal(intoleranceRegimen({ cannotUse: ['R'], dstKnown: true }).code, '2HBEZ/4HB');
  assert.equal(intoleranceRegimen({ cannotUse: ['R', 'B'], dstKnown: true }).code, '18HEZ');
  assert.equal(intoleranceRegimen({ cannotUse: ['Z'], dstKnown: true }).code, '9HR(E)');
  assert.equal(intoleranceRegimen({ cannotUse: ['R', 'Z', 'B'], dstKnown: false }).code, '6HEQKT/12HEQ');
  assert.equal(intoleranceRegimen({ cannotUse: ['E', 'Z', 'H'], dstKnown: false }).code, '2RQKT/7RQT');
  assert.deepEqual(parseRegimenCode('9HR(E)'), [{ months: 9, core: ['H', 'R'], optional: ['E'] }]);
  { const b = rec(adult(62), { intolerant: ['B'] }); assert.equal(b.category, 'standard'); assert.equal(b.regimenCode, '2HRZE / 4HRE'); assert.ok(hasAlert(b, 'INTOLERANCE_NOT_IN_REGIMEN')); assert.equal(intoleranceRegimen({ cannotUse: ['B'] }).found, false); }
  for (const set of [['H', 'R', 'E'], ['H', 'R', 'Z'], ['R', 'E', 'Z'], ['H', 'R', 'E', 'Z']]) {
    const q = intoleranceRegimen({ cannotUse: set });
    assert.equal(q.found, false);
    const r = rec(adult(62), { intolerant: set });
    assert.equal(r.referral, true); assert.equal(r.phases.length, 0);
  }
});

test('PZA 抗藥 / EMB 抗藥', () => {
  const z = rec(adult(62), { dst: { inh: 'S', rmp: 'S', pza: 'R' } });
  assert.ok(!z.phases.some((ph) => ph.drugs.some((x) => x.drug === 'PZA'))); assert.deepEqual(z.totalMonths, { min: 9, max: 9 }); assert.equal(z.expertConsult, true);
  const e = rec(adult(62), { dst: { inh: 'S', rmp: 'S', emb: 'R' } });
  assert.ok(!e.phases.some((ph) => ph.drugs.some((x) => x.drug === 'EMB'))); assert.equal(e.regimenCode, '2HRZ / 4HR');
});

test('無效輸入', () => {
  for (const [p, d] of [[{}, {}], [adult(60), { site: 'moon' }], [adult(60), { history: 'x' }], [adult(60), { dst: { inh: 'X' } }], [adult(60), { intolerant: ['Q'] }], [adult(60), { rmpMolecular: 'maybe' }], [null, null]]) {
    const r = recommendTbRegimen(p, d);
    assert.equal(r.ok, false); assert.ok(r.errors.length); assert.deepEqual(r.phases, []);
  }
});
