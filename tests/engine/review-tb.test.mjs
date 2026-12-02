// 獨立指引審查（活動性結核病）所發現缺陷之回歸測試；輸入取自審查者腳本。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { assertClean, assertTrace } from './helpers.mjs';

const std = { ageYears: 40, weightKg: 60 };
const I = (code, doseMg, frequency) => ({ code, doseMg, ...(frequency ? { frequency } : {}) });
const F = (code, tablets, frequency) => ({ code, tablets, ...(frequency ? { frequency } : {}) });
const HRZE = [I('INH', 300), I('RMP', 600), I('PZA', 1500), I('EMB', 1200)];
const rec = (p, d) => { const r = E.recommendTbRegimen(p, d); assertClean(r); if (r.ok) assertTrace(r); return r; };
const aud = (p, d, rx) => { const r = E.auditTbPrescription(p, d, rx); assertClean(r); assertTrace(r); return r; };
const codes = (r) => r.findings.map((f) => f.code);
const core = (r) => r.phases.flatMap((ph) => ph.drugs.filter((x) => x.role === 'core').map((x) => x.drug));
const hasA = (r, c) => r.alerts.some((a) => a.code === c);

test('#1 療程下限適用於表 5-3 與 Hr-TB 路徑，審核亦同', () => {
  const a = rec(std, { site: 'cns', intolerant: ['E'] });
  assert.ok(a.totalMonths.min >= 12); assert.equal(a.expertConsult, true); assert.ok(hasA(a, 'DURATION_FLOOR')); assert.equal(a.referenceCode, '2HRZ/4HR');
  assert.equal(a.durationFloor.months, 12);
  assert.ok(rec(std, { site: 'cns', dst: { inh: 'R', rmp: 'S' } }).totalMonths.min >= 12);
  assert.ok(rec(std, { site: 'bone_joint', dst: { inh: 'R', rmp: 'S' } }).totalMonths.min >= 9);
  assert.ok(rec({ ...std, hiv: { positive: true, art: 'dtg' } }, { intolerant: ['E'] }).totalMonths.min >= 9);
  assert.ok(rec(std, { cavitaryOrExtensive: true, intolerant: ['E'] }).totalMonths.min >= 9);
  assert.ok(rec(std, { intolerant: ['R'], site: 'bone_joint' }).totalMonths.min >= 9);
  const rx = { items: [I('INH', 300), I('RMP', 600), I('PZA', 1500)], monthOfTreatment: 1, plannedTotalMonths: 6 };
  const x = aud(std, { site: 'cns', intolerant: ['E'] }, rx);
  assert.equal(x.verdict, 'fail'); assert.ok(codes(x).includes('DURATION_SHORT'));
  const noDur = aud(std, { cavitaryOrExtensive: true }, { items: HRZE, monthOfTreatment: 1 });
  assert.ok(codes(noDur).includes('DURATION_NOT_CHECKED')); assert.equal(noDur.durationChecked, false);
  assert.equal(aud(std, {}, { items: HRZE, monthOfTreatment: 1, plannedTotalMonths: 6 }).durationChecked, true);
});

test('#2 兒童無法使用 PZA：先判斷；腦膜炎/HIV 無對應處方則轉介，絕不列出 PZA', () => {
  for (const [p, d] of [[{ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['Z'] }], [{ ageYears: 6, weightKg: 20, hiv: { positive: true } }, { intolerant: ['Z'] }], [{ ageYears: 6, weightKg: 20 }, { site: 'cns', dst: { pza: 'R' } }], [{ ageYears: 6, weightKg: 20 }, { site: 'miliary', intolerant: ['Z'] }]]) {
    const r = rec(p, d);
    assert.equal(r.referral, true); assert.equal(r.phases.length, 0); assert.ok(hasA(r, 'PEDS_NOPZA_NO_REGIMEN'));
  }
  const pul = rec({ ageYears: 6, weightKg: 20 }, { dst: { pza: 'R' } });
  assert.deepEqual(core(pul), ['INH', 'RMP']); assert.equal(pul.totalMonths.min, 9);
  const a38 = aud({ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['Z'] }, { items: [I('INH', 200), I('RMP', 300), I('PZA', 700), I('LFX', 300)], monthOfTreatment: 1 });
  assert.equal(a38.verdict, 'fail'); assert.ok(codes(a38).includes('INTOLERANT_DRUG_PRESCRIBED'));
  const hivKid = aud({ ageYears: 6, weightKg: 20, hiv: { positive: true } }, { intolerant: ['Z'] }, { items: [I('INH', 200), I('RMP', 300), I('PZA', 700), I('EMB', 400)], monthOfTreatment: 1 });
  assert.equal(hivKid.verdict, 'fail');
});

test('#3 Hr-TB 未確認 RMP 敏感即用 FQ：不符合；處方端 danger 警示必呈現於審核', () => {
  const a = aud(std, { dst: { inh: 'R' } }, { items: [I('RMP', 600), I('PZA', 1500), I('EMB', 1200), I('LFX', 750)] });
  assert.equal(a.verdict, 'fail'); assert.ok(codes(a).includes('FQ_BEFORE_RR_EXCLUDED'));
  const b = aud(std, { dst: { inh: 'R' } }, { items: [I('RMP', 600), I('PZA', 1500), I('EMB', 1200), I('MFX', 400)] });
  assert.equal(b.verdict, 'fail');
  const ok = aud(std, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' }, { items: [I('RMP', 600), I('PZA', 1500), I('EMB', 1200), I('LFX', 500)], plannedTotalMonths: 6 });
  assert.equal(ok.verdict, 'pass');
  // 通則：rec 之 danger 警示（排除已由專屬規則處理者）皆有對應 finding
  for (const [p, d] of [[std, { history: 'relapse' }], [{ ...std, hiv: { positive: true, art: 'pi_or_cobi' } }, {}], [std, { intolerant: ['H'] }], [{ ageYears: 17, weightKg: 55 }, { history: 'relapse', cavitaryOrExtensive: true }]]) {
    const r = rec(p, d);
    const x = aud(p, d, { items: HRZE, plannedTotalMonths: 9 });
    for (const al of r.alerts.filter((q) => q.level === 'danger' && !['AG_CONTRAINDICATED', 'TBN_PREG', 'CS_CONTRA', 'DR_REFERRAL'].includes(q.code))) assert.ok(codes(x).includes(`REC_ALERT_${al.code}`), al.code);
    assert.notEqual(x.verdict, 'pass');
  }
});

test('#4 開立病人不耐或菌株抗藥之藥物：專屬不符合發現；無 PI 時不出現 PI 訊息', () => {
  const a33 = aud(std, { intolerant: ['H'] }, { items: [...HRZE, I('SM', 900)] });
  assert.equal(a33.verdict, 'fail'); assert.ok(codes(a33).includes('INTOLERANT_DRUG_PRESCRIBED'));
  const a34 = aud(std, { intolerant: ['R'] }, { items: HRZE, monthOfTreatment: 1 });
  assert.equal(a34.verdict, 'fail'); assert.ok(codes(a34).includes('INTOLERANT_DRUG_PRESCRIBED')); assert.ok(!codes(a34).includes('RMP_WITH_PI'));
  assert.equal(aud(std, { intolerant: ['Z'] }, { items: HRZE, monthOfTreatment: 1 }).verdict, 'fail');
  const a36 = aud(std, { dst: { pza: 'R' } }, { items: HRZE, monthOfTreatment: 1 });
  assert.equal(a36.verdict, 'fail'); assert.ok(codes(a36).includes('RESISTANT_DRUG_PRESCRIBED'));
  assert.equal(aud(std, { dst: { emb: 'R', inh: 'S', rmp: 'S' } }, { items: HRZE, monthOfTreatment: 1 }).verdict, 'fail');
  assert.ok(codes(aud({ ...std, hiv: { positive: true, art: 'drv_cobi' } }, {}, { items: HRZE })).includes('RMP_WITH_PI'));
});

test('#5 任何路徑皆不得將不耐/抗藥/禁忌藥列為 core；regimenCode 與實際可開立藥物一致', () => {
  const cases = [
    [std, { dst: { inh: 'R', rmp: 'S' }, intolerant: ['R'] }], [std, { dst: { inh: 'R', rmp: 'S', fq: 'R' } }], [std, { dst: { inh: 'R', rmp: 'S', pza: 'R' } }],
    [std, { intolerant: ['H'], dst: { emb: 'R' } }], [std, { intolerant: ['E'], dst: { pza: 'R' } }], [std, { history: 'relapse', dst: { pza: 'R' } }], [std, { history: 'relapse', dst: { emb: 'R' } }],
    [{ ageYears: 8, weightKg: 25 }, { dst: { emb: 'R' } }], [{ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, { intolerant: ['E', 'Z'] }], [{ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, { intolerant: ['H', 'Z'] }],
  ];
  const L = { H: 'INH', R: 'RMP', E: 'EMB', Z: 'PZA', B: 'RFB' };
  for (const [p, d] of cases) {
    const r = rec(p, d);
    const banned = new Set((d.intolerant || []).map((x) => L[x]));
    const res = { INH: d.dst?.inh, EMB: d.dst?.emb, PZA: d.dst?.pza, LFX: d.dst?.fq, MFX: d.dst?.fq };
    for (const ph of r.phases) for (const x of ph.drugs) if (x.role === 'core') {
      assert.ok(!banned.has(x.drug), `${x.drug} core but intolerant ${JSON.stringify(d)}`);
      assert.notEqual(res[x.drug], 'R', `${x.drug} core but resistant ${JSON.stringify(d)}`);
      assert.equal(x.contraindicated, false, `${x.drug} core but contraindicated`);
    }
    assert.equal(r.expertConsult || r.referral, true, JSON.stringify(d));
  }
  // #20 孕婦：表 5-3 含 K/T 之列無法照表使用 → 不輸出處方，保留原列代碼
  const preg = rec({ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, { intolerant: ['E', 'Z'] });
  assert.equal(preg.referenceCode, '2HRQKT/7HRQ'); assert.equal(preg.referral, true); assert.equal(preg.phases.length, 0); assert.ok(!/[KT]/.test(preg.regimenCode));
  assert.ok(preg.alerts.find((a) => a.code === 'REGIMEN_NOT_APPLICABLE').detail.includes('無法照表使用'));
  assert.equal(aud({ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, { intolerant: ['E', 'Z'] }, { items: [I('INH', 300), I('RMP', 600), I('LFX', 750), I('TBN', 750)] }).verdict, 'fail');
});

test('#6 RR/MDR：仍含 RMP 之一線處方或僅加單一二線藥皆為不符合', () => {
  for (const items of [[...HRZE, I('LFX', 750)], HRZE, [...HRZE, I('SM', 900)], [I('INH', 300), I('PZA', 1500), I('EMB', 1200), I('LFX', 750)]]) {
    assert.equal(aud(std, { rmpMolecular: 'resistant' }, { items }).verdict, 'fail');
  }
  assert.ok(codes(aud(std, { rmpMolecular: 'resistant' }, { items: [...HRZE, I('LFX', 750)] })).includes('SINGLE_SECOND_LINE_IN_RR'));
});

test('#7 明顯過量與 rifabutin 未減量', () => {
  const a10 = aud({ ageYears: 40, weightKg: 45 }, {}, { items: [I('INH', 300), I('RMP', 450), I('PZA', 1000), I('EMB', 1600)], monthOfTreatment: 1 });
  assert.equal(a10.verdict, 'fail'); assert.ok(codes(a10).includes('DOSE_VERY_HIGH'));
  assert.ok(a10.findings.find((f) => f.code === 'DOSE_VERY_HIGH').detail.includes('本工具自訂'));
  assert.equal(aud({ ageYears: 40, weightKg: 40 }, {}, { items: [I('INH', 200), I('RMP', 450), I('PZA', 2000), I('EMB', 800)], monthOfTreatment: 1 }).verdict, 'fail');
  assert.equal(aud({ ageYears: 40, weightKg: 40 }, {}, { items: [I('INH', 200), I('RMP', 450), I('PZA', 1000), I('EMB', 1200)], monthOfTreatment: 1 }).verdict, 'fail');
  const a12 = aud({ ...std, hiv: { positive: true, art: 'pi_or_cobi' } }, {}, { items: [I('INH', 300), I('RFB', 300), I('PZA', 1500), I('EMB', 1200)], monthOfTreatment: 1 });
  assert.equal(a12.verdict, 'fail'); assert.ok(codes(a12).includes('DOSE_OVER_MAX'));
  const a24 = aud({ ...std, renal: 'ccr_lt30', conditions: { anticoagulant: true } }, {}, { items: [I('INH', 300), I('RFB', 300), I('PZA', 1500, 'tiw'), I('EMB', 1200, 'tiw')], monthOfTreatment: 1 });
  assert.equal(a24.verdict, 'fail');
  assert.equal(E.OVERDOSE_MARGIN ?? 1.25, 1.25);
});

test('#8 兒童 rifabutin 併用 PI：依體重劑量減半，不為固定 150 mg', () => {
  for (const [age, w] of [[1, 8], [3, 14], [8, 25], [12, 40], [0.5, 6]]) {
    const base = E.calcDose('RFB', { ageYears: age, weightKg: w });
    const pi = E.calcDose('RFB', { ageYears: age, weightKg: w, hiv: { positive: true, art: 'pi_or_cobi' } });
    assert.ok(pi.doseMg <= base.doseMg / 2 + 1e-9, `${age}y ${w}kg ${pi.doseMg} vs ${base.doseMg}`);
    assert.ok(pi.doseMg / w <= (age < 1 ? 20 : 10) + 0.05); assert.equal(pi.individualize, true);
  }
  assert.equal(E.calcDose('RFB', { ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'evg_cobi' } }).doseMg, 150);
});

test('#9 boosted PI/cobicistat：不視為標準處方；審核為需注意', () => {
  for (const art of ['pi_ritonavir']) { // 第九輪 n1：僅輸入類別（pi_or_cobi）改為待指定藥物；DRV/c、EVG/c 自第四輪起不輸出處方（表 9-1：rifabutin 亦不建議）
    const p = { ...std, hiv: { positive: true, art } };
    const r = rec(p, {});
    assert.equal(r.expertConsult, true);
    const al = r.alerts.find((a) => a.code === 'HIV_PI');
    assert.equal(al.level, 'danger'); assert.ok(al.detail.includes('不建議同時使用') && al.detail.includes('更換為 rifabutin'));
    assert.ok(!core(r).includes('RMP'));
    const a = aud(p, {}, { items: [I('INH', 300), I('RFB', 150), I('PZA', 1500), I('EMB', 1200)], monthOfTreatment: 1, plannedTotalMonths: 9 });
    assert.equal(a.verdict, 'caution');
  }
});

test('#10 streptomycin 累積劑量與使用期間', () => {
  const r = rec(std, { intolerant: ['H'] }); // 9REZS：900 mg × 270 天 = 243 g → 針劑期間上限 4 個月（108 g）
  const sm = r.phases[0].drugs.find((x) => x.drug === 'SM');
  assert.equal(sm.tableMonths, 9); assert.equal(sm.onlyFirstMonths, 4); assert.equal(sm.cumulativeDoseG.max, 108); assert.equal(sm.durationLimited, true); assert.ok(sm.maxMonthsWithin120g < 4.5 && sm.maxMonthsWithin120g > 4.3);
  assert.equal(r.regimenCode, '9REZ[S≤4]'); assert.equal(r.referenceCode, '9REZS'); assert.deepEqual(r.phases[0].limitedDrugs, [{ drug: 'SM', maxMonths: 4, reason: '累積劑量 120 g 上限' }]);
  assert.ok(hasA(r, 'AG_CUMULATIVE'));
  const a = aud(std, { intolerant: ['H'] }, { items: [I('RMP', 600), I('EMB', 1200), I('PZA', 1500), I('SM', 900)], plannedTotalMonths: 9, injectableMonths: 9 });
  assert.equal(a.verdict, 'fail'); assert.equal(a.findings.find((f) => f.code === 'AG_CUMULATIVE').level, 'danger');
  const a2 = aud(std, { intolerant: ['H'] }, { items: [I('RMP', 600), I('EMB', 1200), I('PZA', 1500), I('SM', 900)], plannedTotalMonths: 9, injectableMonths: 2 });
  assert.equal(a2.findings.find((f) => f.code === 'AG_CUMULATIVE').level, 'info');
  const rt = rec(std, { history: 'relapse', cavitaryOrExtensive: true });
  assert.equal(rt.phases[0].drugs.find((x) => x.drug === 'SM').cumulativeDoseG.max, 54);
});

test('#11 未滿 18 歲之再治／開洞／第 2 個月培養陽性：不輸出一般 6 個月處方', () => {
  const teen = { ageYears: 17, weightKg: 55 };
  const r = rec(teen, { history: 'relapse', cavitaryOrExtensive: true });
  assert.ok(r.totalMonths.min >= 9); assert.equal(r.expertConsult, true); assert.ok(hasA(r, 'PEDS_CONSULT'));
  assert.ok(r.alerts.find((a) => a.code === 'PEDS_CONSULT').detail.includes('表 8-1 未提供'));
  const cav = rec({ ageYears: 10, weightKg: 30 }, { cavitaryOrExtensive: true });
  assert.deepEqual(cav.totalMonths, { min: 9, max: 9 }); assert.equal(cav.expertConsult, true);
  assert.deepEqual(rec({ ageYears: 10, weightKg: 30 }, { month2CulturePositive: true }).totalMonths, { min: 9, max: 9 });
  const rel = rec({ ageYears: 10, weightKg: 30 }, { history: 'relapse' });
  assert.deepEqual(core(rel), ['INH', 'RMP', 'PZA', 'EMB']); assert.deepEqual(rel.totalMonths, { min: 6, max: 9 });
  const a = aud(teen, { history: 'relapse', cavitaryOrExtensive: true }, { items: [I('INH', 300), I('RMP', 600), I('PZA', 1750), I('EMB', 1100)], monthOfTreatment: 1, plannedTotalMonths: 6 });
  assert.notEqual(a.verdict, 'pass');
  assert.notEqual(aud({ ageYears: 10, weightKg: 30 }, { cavitaryOrExtensive: true }, { items: [I('INH', 300), I('RMP', 450), I('PZA', 1000), I('EMB', 600)], monthOfTreatment: 1, plannedTotalMonths: 6 }).verdict, 'pass');
  assert.deepEqual(rec({ ageYears: 10, weightKg: 30 }, {}).totalMonths, { min: 6, max: 6 });
});

test('#12 再治＋CNS/骨關節、DST 未知：標示推論並需專家', () => {
  for (const site of ['cns', 'bone_joint']) {
    const r = rec(std, { history: 'relapse', site });
    assert.equal(r.expertConsult, true); assert.ok(hasA(r, 'RETREAT_EP_DURATION')); assert.ok(r.phases[0].note.includes('指引未說明'));
    assert.deepEqual(core(r), ['INH', 'RMP', 'PZA', 'EMB']); assert.ok(r.totalMonths.min >= (site === 'cns' ? 12 : 9));
  }
  assert.ok(!hasA(rec(std, { history: 'relapse' }), 'RETREAT_EP_DURATION'));
});

test('#13 分次給藥：以每日總量比對', () => {
  const p = { ageYears: 4.5, weightKg: 16 }, d = { dst: { inh: 'R', rmp: 'S' } };
  const base = [I('RMP', 225), I('EMB', 300), I('PZA', 500)];
  const half = aud(p, d, { items: [...base, I('LFX', 125)] });
  assert.equal(half.verdict, 'fail'); assert.ok(codes(half).includes('DOSE_LOW'));
  const bid = aud(p, d, { items: [...base, I('LFX', 150, 'bid')] });
  assert.ok(!codes(bid).some((c) => c.startsWith('DOSE_L') || c.startsWith('FREQ')));
  const qd = aud(p, d, { items: [...base, I('LFX', 300)] });
  assert.ok(codes(qd).includes('FREQ_SHOULD_DIVIDE')); assert.ok(!codes(qd).includes('DOSE_LOW'));
  assert.equal(aud(std, {}, { items: [I('INH', 150, 'bid'), I('RMP', 600), I('PZA', 1500), I('EMB', 1200)], monthOfTreatment: 1 }).verdict, 'fail');
  assert.equal(aud(std, {}, { items: [F('AKT-4', 2, 'bid')], monthOfTreatment: 1 }).verdict, 'fail');
  assert.equal(aud(std, { dst: { inh: 'R', rmp: 'S' } }, { items: [I('RMP', 600), I('PZA', 1500), I('EMB', 1200), I('LFX', 500, 'bid')] }).verdict, 'fail');
  const c = E.calcDose('LFX', p); assert.equal(c.perDose, true); assert.equal(c.dailyTotalMg, c.doseMg * 2);
  assert.deepEqual(E.rxItemFromDose(E.calcDose('CS', std)), { code: 'CS', doseMg: 750, frequency: 'bid_tid' });
});

test('#14 成人 LFX 依表 6-3 選擇；審核以 mg/kg 檢核', () => {
  assert.equal(aud({ ageYears: 40, weightKg: 110 }, { dst: { inh: 'R', rmp: 'S' } }, { items: [I('RMP', 600), I('PZA', 2000), I('EMB', 1600), I('LFX', 500)] }).verdict, 'fail');
  assert.equal(E.calcDose('LFX', { ageYears: 40, weightKg: 110 }).doseMg, 1000);
  const p = E.normalizePatient(std).patient;
  assert.equal(E.checkDoseAgainstRange('LFX', 500, p).status, 'ok'); assert.equal(E.checkDoseAgainstRange('LFX', 750, p).status, 'ok');
  assert.equal(E.checkDoseAgainstRange('LFX', 1000, p).status, 'high'); assert.equal(E.checkDoseAgainstRange('LFX', 250, p).status, 'low'); assert.equal(E.checkDoseAgainstRange('LFX', 1250, p).status, 'over_max');
});

test('#15 #16 FDC 邊界與表 6-1（<50 kg）', () => {
  assert.equal(aud({ ageYears: 40, weightKg: 75 }, {}, { items: [F('AKT-4', 4)], monthOfTreatment: 1 }).verdict, 'pass');
  assert.equal(aud({ ageYears: 40, weightKg: 71 }, {}, { items: [F('AKT-4', 5)], monthOfTreatment: 1 }).verdict, 'caution'); assert.equal(aud({ ageYears: 40, weightKg: 71 }, {}, { items: [F('AKT-4', 4)], monthOfTreatment: 1 }).verdict, 'pass'); /* 第六輪 n8：4 錠為預設、5 錠為可考慮（需注意） */
  const big = aud({ ageYears: 40, weightKg: 200 }, {}, { items: [F('AKT-4', 5)], monthOfTreatment: 1 });
  assert.equal(big.verdict, 'caution'); const note = big.findings.find((f) => f.code === 'FDC_BAND_NOTE');
  assert.ok(note.detail.includes('高於單方每日最大劑量')); assert.ok(!JSON.stringify(big.findings).includes('非開立錯誤'));
  assert.ok(!JSON.stringify(E.fdcDose('RFT', { ageYears: 40, weightKg: 50 })).includes('非開立錯誤'));
  assert.equal(aud({ ageYears: 40, weightKg: 45 }, {}, { items: [I('INH', 300), I('RMP', 450), I('PZA', 1000), I('EMB', 800)], monthOfTreatment: 1 }).verdict, 'pass');
  assert.equal(aud({ ageYears: 40, weightKg: 35 }, {}, { items: [I('INH', 200), I('RMP', 450), I('PZA', 750), I('EMB', 600)], monthOfTreatment: 1 }).verdict, 'pass');
  assert.equal(aud({ ageYears: 40, weightKg: 35 }, {}, { items: [F('RFN150', 3), I('PZA', 750), I('EMB', 600)], monthOfTreatment: 1 }).verdict, 'pass');
  const d32 = E.calcDose('INH', { ageYears: 40, weightKg: 32 });
  assert.equal(d32.doseMg, 150); assert.ok(d32.trace.find((t) => t.ruleId === 'DOSE-ADULT-INH').outcome.includes('工具對表/範圍衝突之處理'));
  assert.ok(E.calcDose('RMP', { ageYears: 40, weightKg: 35 }).trace.find((t) => t.ruleId === 'DOSE-ADULT-RMP').outcome.includes('450 mg 仍屬符合表 6-1'));
});

test('#17 兒童 EMB 超過 2 個月改 15 mg/kg（含複方補充單方）', () => {
  const hiv = rec({ ageYears: 10, weightKg: 30, hiv: { positive: true, art: 'dtg' } }, {});
  assert.equal(hiv.phases[1].drugs.find((x) => x.drug === 'EMB').targetMgPerKg, 15);
  const hr = rec({ ageYears: 10, weightKg: 30 }, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' });
  const e = hr.phases[0].drugs.find((x) => x.drug === 'EMB');
  assert.equal(e.after2MonthsDoseMg, E.calcDose('EMB', { ageYears: 10, weightKg: 30 }, { embMoreThan2Months: true }).doseMg);
  const o = E.fdcOptions({ ageYears: 6, weightKg: 20 }, ['INH', 'RMP', 'EMB'], { embMoreThan2Months: true });
  assert.equal(o.options[0].complements.find((c) => c.drug === 'EMB').targetMgPerKg, 15);
});

test('#18 二線藥審核：TBN/CS 以 mg/kg 與最大劑量；CS 500 mg 每週 3 次於 CCr<30 可接受', () => {
  const p = E.normalizePatient({ ageYears: 40, weightKg: 80 }).patient;
  // m9：6.2.3/6.2.5 所列通常每日劑量 500–750 mg 視為符合（附說明）；低於兩者才不足
  assert.equal(E.checkDoseAgainstRange('CS', 500, p).status, 'ok'); assert.equal(E.checkDoseAgainstRange('CS', 500, p).tableConformant, true);
  assert.equal(E.checkDoseAgainstRange('TBN', 500, p).status, 'ok'); assert.equal(E.checkDoseAgainstRange('CS', 750, p).status, 'ok');
  assert.equal(E.checkDoseAgainstRange('CS', 250, p).status, 'low'); assert.equal(E.checkDoseAgainstRange('TBN', 250, p).status, 'low');
  assert.equal(E.checkDoseAgainstRange('PAS', 8000, E.normalizePatient(std).patient).status, 'ok'); assert.equal(E.checkDoseAgainstRange('PAS', 4000, E.normalizePatient(std).patient).status, 'low');
  assert.equal(E.checkDoseAgainstRange('TBN', 1250, p).status, 'over_max');
  const r = E.normalizePatient({ ...std, renal: 'ccr_lt30' }).patient;
  assert.equal(E.checkDoseAgainstRange('CS', 500, r, {}, 'tiw').status, 'ok');
  assert.equal(E.checkDoseAgainstRange('CS', 250, r, {}, 'daily').status, 'ok');
  assert.equal(E.checkDoseAgainstRange('CS', 500, r, {}, 'daily').status, 'over_max'); // 第四輪 M4
  const a = aud({ ...std, renal: 'ccr_lt30' }, { intolerant: ['H', 'R', 'B'] }, { items: [I('EMB', 1200, 'tiw'), I('PZA', 1500, 'tiw'), I('CS', 500, 'tiw'), I('LFX', 750, 'tiw')] });
  assert.ok(!a.findings.some((f) => f.actual && /^500 mg 每週 3 次/.test(f.actual) && f.level === 'danger'));
});

test('#19 強健性：intolerant 字串/未知代碼；intoleranceRegimen(null)', () => {
  assert.equal(E.intoleranceRegimen().found, false); assert.equal(E.intoleranceRegimen(null).found, false);
  assert.equal(E.intoleranceRegimen({ cannotUse: 'HZ' }).code, '2REQKT/7REQ');
  assert.equal(E.intoleranceRegimen({ cannotUse: ['X'] }).ok, false);
  assert.equal(rec(std, { intolerant: 'H' }).category, 'intolerance');
  assert.equal(rec(std, { intolerant: 'h, z' }).referenceCode, '2REQKT/7REQ');
  for (const bad of ['Q', ['H', 'X'], 5, { H: true }, [1]]) { const r = E.recommendTbRegimen(std, { intolerant: bad }); assert.equal(r.ok, false, JSON.stringify(bad)); }
});

test('#21 標示：WHO 內容以 WHO 來源標示；prothionamide 懷孕為「不建議」', () => {
  const f = E.fdcDose('AKT-4', { ageYears: 12, weightKg: 38 });
  assert.ok(!f.reasons.join('').includes('WHO'));
  const w = f.alerts.find((a) => a.code === 'FDC_WHO_25KG'); assert.equal(w.source, 'WHO'); assert.ok(w.title.includes('補充'));
  assert.equal(E.RULES['FDC-WHO-25KG'].source, 'WHO'); assert.equal(E.RULES['FDC-UNSUIT-CHILD'].source, 'TW'); assert.ok(!E.RULES['FDC-UNSUIT-CHILD'].action.includes('WHO'));
  const t = E.calcDose('TBN', { ageYears: 30, weightKg: 55, sex: 'F', pregnant: true });
  assert.ok(t.alerts[0].title.includes('不建議') && !JSON.stringify(t.alerts).includes('禁忌'));
  assert.ok(E.RULES['TB-EMB-VISION-RISK'].condition.includes('指引未定義年齡'));
});
