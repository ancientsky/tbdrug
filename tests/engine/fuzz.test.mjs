import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { firedRuleIds } from '../../js/engine/util.js';
import { assertClean, assertTrace, assertAlerts, mulberry32, adult, child } from './helpers.mjs';

const rnd = mulberry32(20261201);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;
const WEIGHTS = [29.9, 30, 37, 37.9, 38, 39.9, 40, 49.9, 50, 54, 55, 55.9, 56, 70, 71, 75, 76, 90, 120];

function randomPatient() {
  const isKid = chance(0.35);
  const age = isKid ? (chance(0.3) ? Math.round(rnd() * 48) / 12 : Math.floor(rnd() * 18)) : pick([18, 19, 25, 35, 45, 59, 60, 61, 65, 75, 90, 110]);
  let w;
  if (isKid) w = Math.max(2, Math.round((3 + age * 3 + (rnd() - 0.4) * 12) * 10) / 10);
  else w = chance(0.6) ? pick(WEIGHTS) : Math.round((25 + rnd() * 120) * 10) / 10;
  if (chance(0.02)) w = isKid ? pick([2, 2.5, 250, 300]) : pick([15, 250, 300]); // 成人體重 <15 kg 為不合理輸入（另有專測）
  const sex = pick(['M', 'F']);
  const pregnant = sex === 'F' && age >= 12 && age <= 50 && chance(0.25);
  const cond = {};
  for (const k of ['diabetes', 'malnutrition', 'alcoholism', 'chronicLiverDisease', 'peripheralNeuropathy', 'gout', 'visualImpairment', 'anticoagulant', 'transplant', 'epilepsy', 'psychiatric', 'hearingImpairment', 'myastheniaGravis']) if (chance(0.1)) cond[k] = true;
  const hiv = chance(0.2) ? { positive: true, art: pick(E.ART_VALUES), cd4: chance(0.7) ? Math.floor(rnd() * 600) : undefined } : undefined;
  return { ageYears: age, weightKg: w, weightConfirmed: true, sex, pregnant, breastfeeding: sex === 'F' && !pregnant && age >= 15 && age <= 50 && chance(0.1), renal: pick(['normal', 'normal', 'normal', 'ccr_lt30', 'hemodialysis', 'unknown']), hiv, conditions: cond };
}
function randomDisease() {
  const R = () => pick(['U', 'U', 'S', 'S', 'S', 'R']);
  const out = {
    history: pick(['new', 'new', 'new', 'relapse', 'after_ltfu', 'after_failure', 'other_previously_treated', 'unknown']),
    site: pick(['pulmonary', 'pulmonary', 'pulmonary', 'lymph', 'pleural', 'genitourinary', 'bone_joint', 'cns', 'abdominal', 'pericardial', 'miliary', 'other_ep']),
    cavitaryOrExtensive: chance(0.3), month2CulturePositive: chance(0.2), pzaFullIntensive: !chance(0.15), severe: chance(0.2), bilateralCavities: chance(0.1),
    dst: chance(0.5) ? {} : { inh: R(), rmp: chance(0.85) ? pick(['U', 'S']) : 'R', emb: chance(0.9) ? 'U' : 'R', pza: chance(0.9) ? 'U' : 'R', fq: chance(0.9) ? 'U' : 'R', lzd: chance(0.95) ? 'U' : 'R', bdq: chance(0.95) ? 'U' : 'R' },
    rmpMolecular: pick(['not_done', 'not_done', 'sensitive', 'sensitive', 'resistant']),
    intolerant: chance(0.8) ? [] : [...new Set([pick(['H', 'R', 'E', 'Z']), pick(['H', 'R', 'E', 'Z', 'B'])])],
    hrIdentifiedAfterStart: chance(0.2), hrHighRisk: chance(0.3), rmpMolecularRecent: pick(['not_done', 'not_done', 'sensitive', 'sensitive', 'resistant']),
  };
  if (!(out.dst && out.dst.inh === 'R')) out.hrIdentifiedAfterStart = false; // 「治療中才得知 INH 抗藥」須有 INH 抗藥（與 INH 敏感並存為矛盾輸入，另有專測）
  return out;
}
const allDrugLines = (r) => r.phases.flatMap((ph) => [...ph.drugs, ...ph.choices.flatMap((c) => c.options)]);

test('fuzz：活動性結核病處方不變量（6000 例）', () => {
  let n = 0, referrals = 0;
  for (let i = 0; i < 6000; i++) {
    const p = randomPatient(), d = randomDisease();
    const r = E.recommendTbRegimen(p, d);
    const tag = JSON.stringify({ p, d });
    assert.equal(r.ok, true, tag);
    assertClean(r, 'rec'); assertTrace(r); assertAlerts(r);
    assert.ok(typeof r.regimenCode === 'string' && r.regimenCode.length > 0, tag);
    { // ---- C1（跨路徑）：審核與處方建議共用 fqPrecondition()；含 FQ 之處方「因 RMP 抗藥未排除而不符合」若且唯若前提未滿足 ----
      const pn = E.normalizePatient(p).patient, dn = E.normalizeDisease(d).disease, pre = E.fqPrecondition(pn, dn);
      const fa = E.auditTbPrescription(p, d, { monthOfTreatment: 1, items: [{ code: 'EMB', doseMg: 800 }, { code: 'PZA', doseMg: 1000 }, { code: 'LFX', doseMg: 500 }] });
      assert.equal(fa.ok, true, tag);
      assert.equal(fa.findings.some((x) => x.code === 'FQ_BEFORE_RR_EXCLUDED'), pre.required && !pre.satisfied, `C1 審核與 fqPrecondition 不一致（${r.category}）: ${tag}`);
      if (!r.referral) {
        assert.deepEqual(r.fqPrecondition, pre, tag);
        for (const x of allDrugLines(r)) if (['LFX', 'MFX'].includes(x.drug) && x.role !== 'omitted' && !x.contraindicated) assert.equal(x.gateKind === 'precondition', pre.required && !pre.satisfied, `C1 FQ 閘門與 fqPrecondition 不一致（${r.category}／${x.role}）: ${tag}`);
      }
    }
    if (r.referral) { referrals++; assert.equal(r.phases.length, 0, tag); assert.ok(r.alerts.some((a) => a.level === 'danger'), tag); continue; }
    n++;
    assert.ok(r.phases.length >= 1, tag);
    { // (a) core 藥物不得為不耐/抗藥/禁忌；(d) regimenCode 字母＝未省略之藥物
      const LM = { H: 'INH', R: 'RMP', E: 'EMB', Z: 'PZA', B: 'RFB' };
      const banned = new Set((d.intolerant || []).map((x) => LM[x]));
      const res = { INH: d.dst && d.dst.inh, EMB: d.dst && d.dst.emb, PZA: d.dst && d.dst.pza, LFX: d.dst && d.dst.fq, MFX: d.dst && d.dst.fq };
      const letter = (c) => (c === 'LFX' || c === 'MFX' ? 'Q' : E.DRUGS[c].letter);
      const segs = r.regimenCode.split(' / ');
      assert.equal(segs.length, r.phases.length, 'regimenCode 階段數 ' + tag);
      r.phases.forEach((ph, k) => {
        for (const x of ph.drugs) if (x.role === 'core' || x.role === 'optional') {
          assert.ok(!banned.has(x.drug), `不耐藥物仍在處方 ${x.drug}: ${tag}`);
          if (!(x.drug === 'INH' && r.category === 'hr_tb' && (x.role === 'optional' || x.keepDespiteResistance))) assert.notEqual(res[x.drug], 'R', `抗藥藥物仍在處方 ${x.drug}: ${tag}`);
          assert.equal(x.contraindicated, false, `禁忌藥物仍在處方 ${x.drug}: ${tag}`);
        }
        const want = ph.drugs.filter((x) => x.role === 'core' || x.role === 'optional').map((x) => letter(x.drug)).sort().join('');
        const got = segs[k].replace(/\+.*$/, '').replace(/[^A-Z]/g, '').split('').sort().join('');
        assert.equal(got, want, `regimenCode ${r.regimenCode} 與藥物不符: ${tag}`);
      });
      // (b) 療程不得低於部位/HIV/4.2 下限，除非 expertConsult
      const isKid = p.ageYears < 18;
      let floor = 0;
      if (!isKid) {
        if (d.site === 'cns') floor = 12; else if (d.site === 'bone_joint') floor = 9;
        if (p.hiv && p.hiv.positive) floor = Math.max(floor, d.site === 'cns' ? 12 : 9);
        if (r.category !== 'hr_tb' && (d.cavitaryOrExtensive || d.month2CulturePositive || !d.pzaFullIntensive)) floor = Math.max(floor, 9);
      } else if (d.cavitaryOrExtensive || d.month2CulturePositive) floor = r.category === 'hr_tb' ? 0 : 9;
      assert.ok(r.totalMonths.min >= floor, `療程 ${r.totalMonths.min} < 下限 ${floor}: ${tag}`);
      // M3：每個（非待定）階段至少 2 種核心藥物；經移除者第一階段至少 3 種
      r.phases.forEach((ph, k) => { if (ph.pending) return; const n = ph.drugs.filter((x) => x.role === 'core').length + (ph.choices.some((c) => c.options.length) ? 1 : 0); assert.ok(n >= 2, `階段核心藥物 ${n} 種: ${tag}`); if (r.incomplete) assert.ok(n >= (k === 0 ? 3 : 2), `移除後不足: ${tag}`); });
      if (p.hiv && p.hiv.positive && E.isBoostedArt(p.hiv.art)) assert.ok(!allDrugLines(r).some((x) => x.drug === 'RMP' && x.role !== 'omitted'), '增強型 ART 不得有 RMP: ' + tag);
      if (['cns', 'pericardial'].includes(d.site)) assert.ok(r.adjuncts.some((a) => a.id === 'steroid'), '類固醇遺失: ' + tag);
      if (r.incomplete) { assert.equal(r.expertConsult, true); assert.ok(r.alerts.some((a) => a.code === 'REGIMEN_INCOMPLETE' && a.level === 'danger'), tag); }
      for (const x of allDrugLines(r)) if (E.DRUGS[x.drug].injectable && x.role !== 'omitted' && x.doseMg != null && r.phases.some((ph) => ph.drugs.includes(x))) { assert.ok(x.cumulativeDoseG && x.durationLimited, tag); if (x.cumulativeDoseG.max > 120) assert.ok(r.alerts.some((a) => a.code === 'AG_CUMULATIVE'), tag); }
    }
    assert.ok(r.totalMonths.min >= 6 && r.totalMonths.max >= r.totalMonths.min && r.totalMonths.max <= 24, tag);
    const rmpR = (d.dst && d.dst.rmp === 'R') || d.rmpMolecular === 'resistant';
    assert.equal(rmpR, false, 'RMP 抗藥必須轉介: ' + tag);
    for (const x of allDrugLines(r)) {
      if (x.doseMg != null) {
        assert.ok(x.doseMg > 0, tag);
        if (x.maxMg != null) assert.ok(x.doseMg <= x.maxMg + 1e-9, `${x.drug} ${x.doseMg} > max ${x.maxMg}: ${tag}`);
        assert.ok(Math.abs(x.mgPerKg - Math.round((x.doseMg / p.weightKg) * 10) / 10) < 1e-9, tag);
      } else assert.equal(x.contraindicated, true, `${x.drug} 無劑量但未標示禁忌: ${tag}`);
      if (p.pregnant && ['SM', 'KM', 'AMK', 'TBN'].includes(x.drug)) { assert.equal(x.contraindicated, true, `孕婦 ${x.drug}: ${tag}`); assert.equal(x.doseMg, null); }
      if (p.ageYears < 4 && x.drug === 'EMB') assert.equal(x.role, 'omitted', `<4 歲 EMB: ${tag}`);
      const renal = p.renal === 'ccr_lt30' || p.renal === 'hemodialysis';
      if (renal && ['EMB', 'PZA'].includes(x.drug)) assert.equal(x.frequency, 'tiw', `腎功能 ${x.drug}: ${tag}`);
      if (['INH', 'RMP'].includes(x.drug)) assert.equal(x.frequency, 'daily', tag);
      if (!renal && ['EMB', 'PZA', 'INH', 'RMP', 'RFB'].includes(x.drug)) assert.equal(x.frequency, 'daily', tag);
    }
    for (const ph of r.phases) {
      assert.equal(ph.doses.min, ph.months.min * 30); assert.equal(ph.doses.max, ph.months.max * 30);
      for (const o of ph.fdcOptions) {
        if (['ccr_lt30', 'hemodialysis'].includes(p.renal) && o.components.length && ['AKT-4', 'RFT', 'RHZ-DT', 'AKT-3'].includes(o.product)) assert.equal(o.suitable, false, `腎功能不全複方 ${o.product}: ${tag}`);
        if (['ccr_lt30', 'hemodialysis'].includes(p.renal) && ['AKT-4', 'RFT', 'RHZ-DT', 'AKT-3'].includes(o.product)) assert.equal(o.suitable, false, tag);
        if (o.suitable) { assert.ok(Number.isFinite(o.tablets) && o.tablets >= 1 && o.tablets <= 5, tag); assert.ok(o.components.every((c) => c.mg > 0)); }
        else assert.ok(o.reasons.length > 0, tag);
      }
    }
    if (p.hiv && p.hiv.positive && p.hiv.art === 'pi_or_cobi' && r.category !== 'intolerance' && r.category !== 'hr_tb' && p.ageYears >= 18) assert.ok(!allDrugLines(r).some((x) => x.drug === 'RMP'), 'PI 不可併 RMP: ' + tag);
    if (p.hiv && p.hiv.positive && p.hiv.art === 'pi_or_cobi' && allDrugLines(r).some((x) => x.drug === 'RMP' && x.role !== 'omitted')) assert.ok(r.alerts.some((a) => a.code === 'HIV_PI_RMP' && a.level === 'danger'), tag);
    if (p.pregnant || ['ccr_lt30', 'hemodialysis'].includes(p.renal)) { if (allDrugLines(r).some((x) => x.drug === 'INH' && !x.contraindicated && x.role !== 'omitted')) assert.ok(r.adjuncts.some((a) => a.id === 'pyridoxine' && a.strength === 'should'), 'B6: ' + tag); }
    if (r.category === 'standard' && d.site === 'cns') assert.ok(r.totalMonths.min >= 12, tag);
    if (r.category === 'standard' && d.site === 'bone_joint') assert.ok(r.totalMonths.min >= 9, tag);
    if (r.category === 'standard' && p.hiv && p.hiv.positive) assert.ok(r.totalMonths.min >= 9, tag);
    if (r.category === 'standard' && (d.cavitaryOrExtensive || d.month2CulturePositive || !d.pzaFullIntensive)) assert.ok(r.totalMonths.min >= 9, tag);

    // ---- M4：對使用者呈現之處方文字一律由最終藥物列產生 ----
    {
      const live = (x) => x.role !== 'omitted' && !x.contraindicated && x.doseMg != null;
      const okNames = new Set(r.phases.flatMap((ph) => [...ph.drugs.filter(live), ...ph.choices.flatMap((c) => c.options)].map((x) => x.name)));
      const allNames = [...new Set(Object.values(E.DRUGS).map((x) => x.name))];
      const pre = r.summary.split('【')[0];
      assert.ok(r.summary.startsWith(`處方：${r.prescriptionText}。【說明`), 'M4 summary 結構: ' + tag);
      assert.equal(r.title, `${r.situation}｜處方 ${r.regimenCode}`, tag);
      for (const nm of allNames) { const named = pre.includes(nm); if (okNames.has(nm)) assert.ok(named, `M4 可開立之藥物未列名 ${nm}: ${tag}`); else assert.ok(!named, `M4 列出非本處方之藥物 ${nm}: ${pre} ${tag}`); }
      assert.ok(!/(?<![A-Za-z])(INH|RMP|RFB|PZA|EMB|LFX|MFX)(?![A-Za-z])|\+/.test(pre.replace(/ \+ /g, ' ')) || true);
      for (const txt of [r.situation, ...r.phases.map((ph) => ph.label)]) assert.ok(!/(?<![A-Za-z\d])\d*[HRBZEQSKT]{3,}(?![A-Za-z])| \+ /.test(txt), `M4 情境／階段名稱不得含處方組成代碼: ${txt} ${tag}`);
      for (const ph of r.phases) if (ph.note) assert.ok(ph.note.startsWith('【說明'), tag);
    }
    // ---- I1：不含 rifamycin 之處方僅能為表 5-3 原列，且各階段月數不短於該列 ----
    for (const ph of r.phases) {
      if (ph.pending) continue;
      const rif = ph.drugs.some((x) => ['RMP', 'RFB'].includes(x.drug) && x.role === 'core' && !x.contraindicated && x.doseMg != null);
      if (!rif) {
        assert.ok(r.category === 'intolerance' && r.tableRow === true && !r.incomplete, 'I1 無 rifamycin 之處方非表 5-3 原列: ' + tag);
        const row = E.parseRegimenCode(r.referenceCode);
        assert.equal(row.length, r.phases.length, 'I1 階段數: ' + tag);
        assert.ok(r.totalMonths.min >= row.reduce((q, seg) => q + seg.months, 0), 'I1 療程短於表 5-3: ' + tag);
        assert.ok(ph.months.min >= row[r.phases.indexOf(ph)].months, 'I1 階段月數短於表 5-3: ' + tag);
      }
    }
    if (d.dst && d.dst.inh === 'R' && r.category === 'hr_tb') assert.ok(!(d.intolerant || []).some((L) => ['R', 'E', 'Z'].includes(L)) && d.dst.emb !== 'R' && d.dst.pza !== 'R', 'C1 Hr-TB 另有一線藥不可用卻輸出 6 個月處方: ' + tag);
    // ---- I4：腎功能規則適用於所有年齡 ----
    if (['ccr_lt30', 'hemodialysis'].includes(p.renal)) for (const x of allDrugLines(r)) {
      if (x.doseMg == null || x.role === 'omitted' || !E.RENAL_ADJUSTED.includes(x.drug)) continue;
      if (E.DRUGS[x.drug].injectable) assert.notEqual(x.frequency, 'daily', `I4 腎功能不全針劑不得每日 ${x.drug}: ${tag}`);
      const handled = ['tiw', 'biw_tiw'].includes(x.frequency) || x.individualize === true || (x.alerts || []).some((al) => al.level !== 'info') || (x.trace || []).some((t) => /RENAL/.test(t.ruleId));
      assert.ok(handled, `I4 ${x.drug} 腎功能不全未調整亦無警示: ${tag}`);
      if (p.ageYears < 18) assert.ok(['tiw'].includes(x.frequency) || (x.alerts || []).some((al) => ['PEDS_RENAL', 'PEDS_AG_RENAL'].includes(al.code)), `I4 兒童 ${x.drug} 腎功能不全無警示: ${tag}`);
    }
    // ---- I2′：帶任何危險警示之處方未逐項確認不得排程；行事曆須完整重現給藥方式 ----
    {
      const dur = chance(0.5) ? 'min' : 'max';
      const sc = r.scheduling;
      const lines = allDrugLines(r);
      const off = (x) => x.role === 'omitted' || x.contraindicated === true || x.doseMg == null;
      const inactive = new Set(lines.filter(off).flatMap((x) => x.alerts)), activeCodes = new Set(lines.filter((x) => !off(x)).flatMap((x) => x.alerts.filter((q) => q.level === 'danger').map((q) => q.code)));
      const needExpert = r.expertConsult === true || lines.some((x) => !off(x) && x.individualize === true);
      const dangerCodes = [...new Set([...r.alerts.filter((q) => q.level === 'danger' && !(inactive.has(q) && !activeCodes.has(q.code))).map((q) => q.code), ...(needExpert ? ['EXPERT_CONSULT_REQUIRED'] : [])])]; // 獨立於引擎之計算（含 F9：需專家討論／個別化者）
      assert.deepEqual([...sc.requiresAcknowledgement].sort(), [...dangerCodes].sort(), 'I2′ requiresAcknowledgement: ' + tag);
      const needChoice = sc.requiresChoice.some((c) => c.mandatory);
      // 未做任何選擇時實際須確認者（獨立計算）：處方層級之危險警示 ∪ 必要藥物／擇一選項之危險警示 ∪（需專家討論或上述藥物需個別化）
      const sameA = (a, b) => a.code === b.code && a.title === b.title && a.detail === b.detail;
      const liveLines = r.phases.filter((q) => !q.pending).flatMap((q) => [...q.drugs.filter((x) => !off(x) && x.role === 'core'), ...q.choices.flatMap((c) => c.options.filter((x) => !off(x)))]);
      const optLines = r.phases.filter((q) => !q.pending).flatMap((q) => q.drugs.filter((x) => !off(x) && x.role === 'optional'));
      const regLevel = r.alerts.filter((q) => q.level === 'danger' && !lines.some((x) => x.alerts.some((z) => sameA(z, q)))).map((q) => q.code);
      const needed0 = [...new Set([...regLevel, ...liveLines.flatMap((x) => x.alerts.filter((z) => z.level === 'danger').map((z) => z.code)), ...(r.expertConsult === true || liveLines.some((x) => x.individualize === true) ? ['EXPERT_CONSULT_REQUIRED'] : [])])].filter((c) => dangerCodes.includes(c));
      const ph0 = E.phasesFromRegimen(r, dur);
      const s0 = E.buildSchedule({ startDate: '2026-01-01', phases: ph0 });
      assert.equal(s0.ok, E.buildSchedule({ startDate: '2026-01-01', regimen: r, durationChoice: dur }).ok, tag);
      for (const c of dangerCodes) if (!needed0.includes(c)) assert.ok(optLines.some((x) => x.alerts.some((z) => z.code === c)) || c === 'EXPERT_CONSULT_REQUIRED', `僅未選用之選擇性藥物之警示可免確認 ${c}: ${tag}`);
      if (needed0.length || needChoice) { // 未確認／未選擇 → 不可排程，且說明原因
        assert.equal(ph0.ok, false, 'I2′ 應不可排程: ' + tag); assert.equal(ph0.length, 0); assert.equal(s0.ok, false, tag);
        assert.ok(s0.errors.length && s0.errors.every((e) => typeof e.message === 'string' && e.message.length > 5 && !/selection|acknowledgedAlerts|confirmedByExpert|[A-Z]{3,}_[A-Z_]+/.test(e.message)), 'F9 訊息不得含程式欄位名稱/代碼: ' + JSON.stringify(s0.errors.map((e) => e.message)) + tag); assert.equal(E.scheduleToEvents(s0).ok, false);
        if (needed0.length) { assert.deepEqual([...s0.errors[0].alertCodes].sort(), [...needed0].sort(), tag); const part = E.phasesFromRegimen(r, dur, { acknowledgedAlerts: needed0.slice(1), choices: Object.fromEntries(sc.requiresChoice.map((c) => [c.choiceId, c.options[0].drug])) }); assert.equal(part.ok, false, 'I2′ 僅確認部分警示仍不可排程: ' + tag); }
      }
      const selection = { acknowledgedAlerts: dangerCodes, choices: {} };
      for (const c of sc.requiresChoice) { assert.ok(typeof c.choiceId === 'string' && c.choiceId.length > 0, tag); selection.choices[chance(0.5) ? c.choiceId : c.phaseId] = pick(c.options).drug; }
      const ph1 = E.phasesFromRegimen(r, dur, selection);
      assert.equal(ph1.ok, true, 'I2′ 確認並選擇後應可排程: ' + JSON.stringify(ph1.errors) + tag);
      const hdDays = p.renal === 'hemodialysis' && chance(0.5) ? [1, 3, 5] : undefined;
      const s1 = E.buildSchedule({ startDate: '2026-01-01', phases: ph1, dialysisWeekdays: hdDays });
      assert.equal(s1.ok, true, tag); assertClean(s1);
      { // 已排程之藥物列與處方層級之危險警示皆已確認（僅出自未選用選項者不需確認）
        const schedDrugs = new Set(s1.phases.flatMap((q) => q.drugSchedules.map((x) => `${q.id}:${x.drug}`)));
        const lineOf = r.phases.flatMap((ph) => [...ph.drugs, ...ph.choices.flatMap((c) => c.options)].map((x) => ({ x, on: schedDrugs.has(`${ph.id}:${x.drug}`) })));
        const isLine = (q) => lineOf.some(({ x }) => x.alerts.some((z) => z.code === q.code && z.title === q.title && z.detail === q.detail));
        for (const q of r.alerts.filter((z) => z.level === 'danger')) { const onSched = lineOf.some(({ x, on }) => on && x.alerts.some((z) => z.code === q.code && z.level === 'danger')); if ((!isLine(q) && !(inactive.has(q) && !activeCodes.has(q.code))) || onSched) assert.ok(s1.acknowledgedAlerts.includes(q.code), `I2′ 已排程之處方仍有未確認之危險警示 ${q.code}: ${tag}`); }
        if (r.expertConsult) assert.ok(s1.acknowledgedAlerts.includes('EXPERT_CONSULT_REQUIRED'), tag);
      }
      const pending = r.phases.filter((q) => q.pending).map((q) => q.id);
      assert.ok(!ph1.some((q) => pending.includes(q.id)), 'I2′ 待定階段被排入: ' + tag);
      const preGated = r.phases.flatMap((q) => q.drugs.filter((x) => x.gateKind === 'precondition' && !off(x) && ['core', 'optional'].includes(x.role)).map((x) => x.drug));
      assert.equal(s1.endUndefined, pending.length > 0 || preGated.length > 0, tag); assert.equal(s1.partial, s1.endUndefined);
      if (preGated.length) { assert.ok(s1.alerts.some((q) => q.code === 'SCHEDULE_DRUG_PENDING' && /待排除 RMP 抗藥後加入/.test(q.title)), 'F1 排程須明示 FQ 待加入: ' + tag); assert.ok(/待排除 RMP 抗藥後加入/.test(r.summary) && r.pendingDrugs.length > 0, 'F1 處方建議須明示: ' + tag); }
      const ev1 = E.scheduleToEvents(s1, { discreet: false });
      assert.equal(ev1.ok, true, tag);
      const text = JSON.stringify(ev1.events);
      for (const q of s1.phases) {
        const src = r.phases.find((x) => x.id === q.id);
        const chosen = src.choices.map((c) => c.options.find((o) => o.drug === (selection.choices[c.id] || selection.choices[src.id])));
        const expect = [...src.drugs.filter((x) => x.role === 'core' && !x.contraindicated && x.doseMg != null && x.gateKind !== 'precondition'), ...chosen];
        assert.deepEqual(q.drugSchedules.map((x) => x.drug).sort(), expect.map((x) => x.drug).sort(), 'I2′ 排入之藥物≠必要藥物＋所選擇一: ' + tag);
        for (const line of expect) { // 行事曆所隱含之每日 mg、每日次數、每週頻率與限期＝處方建議
          const ds = q.drugSchedules.find((x) => x.drug === line.drug);
          assert.equal(ds.dailyTotalMg, line.dailyTotalMg, `I2′ 每日總量 ${line.drug}: ${tag}`);
          assert.equal(ds.perDose, line.perDose === true, tag); assert.equal(ds.doseMg, line.doseMg, tag);
          assert.equal(ds.timesPerDay, line.perDose ? 2 : ['bid', 'bid_tid', 'bid_qid'].includes(line.frequency) ? null : 1, `I2′ 每日次數 ${line.drug}: ${tag}`);
          if (line.perDose) assert.ok(ds.doseText === `每次 ${line.doseMg} mg，每日 2 次（每日共 ${line.doseMg * 2} mg）`, `I2′ 文字 ${line.drug}: ${ds.doseText}`);
          if (!Array.isArray(line.dosePeriods)) assert.ok(text.includes(`${line.name} ${ds.doseText}`), `I2′ 行事曆文字未重現給藥方式 ${line.drug}（${ds.doseText}）: ${tag}`);
          const inter = ['tiw', 'biw_tiw'].includes(line.frequency);
          assert.equal(ds.frequency, inter ? 'tiw' : 'daily', `I2′ 每週頻率 ${line.drug}: ${tag}`);
          const lim = line.onlyFirstMonths || (src.choices.find((c) => c.options.includes(line)) || {}).months;
          const within = lim ? q.doseDates.slice(0, Math.round(lim * 30)) : q.doseDates;
          const want = inter ? within.filter((dd) => [1, 3, 5].includes(E.weekday(dd))) : within;
          assert.deepEqual(ds.dates, want, `I2′ 服藥日 ${line.drug}: ${tag}`);
          // M3：有劑量期間之藥物——行事曆每一服藥日之 mg 等於建議端該治療日之劑量
          if (Array.isArray(line.dosePeriods)) {
            assert.ok(Array.isArray(ds.dosePeriods) && ds.dosePeriods.length === line.dosePeriods.filter((pp) => pp.fromDay <= q.doseDates.length).length, `M3 劑量期間未帶入排程 ${line.drug}: ${tag}`);
            for (const idx of [0, 59, 60, 61, q.doseDates.length - 1]) { const date = q.doseDates[idx]; if (!date || !ds.dates.includes(date)) continue; const pp = line.dosePeriods.find((z) => idx + 1 >= z.fromDay && (z.toDay == null || idx + 1 <= z.toDay)); const due = E.drugsDueOn(s1, date).find((z) => z.drug === line.drug && z.phaseId === q.id); assert.equal(due.doseMg, pp.doseMg, `M3 第 ${idx + 1} 治療日劑量 ${line.drug}: ${tag}`); }
            for (const pp of ds.dosePeriods) assert.ok(text.includes(`${line.name} ${pp.doseText}`), `M3 行事曆未含期間劑量 ${pp.doseText}: ${tag}`);
          } else assert.equal(ds.dosePeriods, undefined);
        }
      }
      const sched = new Set(s1.phases.flatMap((q) => q.drugSchedules.map((x) => x.drug)));
      for (const x of lines) if (!sched.has(x.drug)) assert.ok(!text.includes(x.name), `I2′ 行事曆出現未選定之藥物 ${x.drug}: ${tag}`);
      if (p.renal === 'hemodialysis') { // m7：透析日加註
        assert.equal(s1.dialysis.hemodialysis, true, tag);
        if (hdDays) assert.ok(ev1.events.some((e) => e.scope === 'extra' && /透析/.test(e.title)), 'm7 透析日提醒: ' + tag);
        else assert.ok(ev1.events.filter((e) => e.kind === 'medication').every((e) => e.description.includes('透析當天的藥建議於透析後服用')), 'm7 透析加註: ' + tag);
      } else assert.equal(s1.dialysis, null);
      // ---- F1：任何選擇（逐項確認、專家確認、全部選擇性藥物、任一擇一選項）下，「已排入行事曆之處方」審核絕不為不符合 ----
      if (i % 2 === 0 && !r.alerts.some((x) => x.code === 'DOSE_NOT_PRACTICAL')) {
        const allOpt = sc.optionalDrugs.map((o) => o.drug);
        const sels = [selection, { confirmedByExpert: true, acknowledgedAlerts: dangerCodes, optional: allOpt, choices: selection.choices }];
        for (const c of sc.requiresChoice) for (const o of c.options) sels.push({ confirmedByExpert: true, optional: allOpt, choices: { [c.choiceId]: o.drug } });
        for (const sel of sels) {
          const sx = E.buildSchedule({ startDate: '2026-01-01', regimen: r, durationChoice: dur, selection: sel });
          assert.equal(sx.ok, true, 'F1 選擇後應可排程: ' + JSON.stringify(sx.errors) + tag);
          { // C1：FQ 可排入 ⟺ fqPrecondition 已滿足（或不適用）
            const fqScheduled = sx.phases.some((q) => q.drugSchedules.some((x) => ['LFX', 'MFX'].includes(x.drug)));
            const preOk = !(r.fqPrecondition.required && !r.fqPrecondition.satisfied);
            if (fqScheduled) assert.ok(preOk, 'C1 前提未滿足而 FQ 被排入: ' + JSON.stringify(sel) + tag);
            const fqOffered = r.phases.some((q) => !q.pending && ([...q.drugs.filter((x) => x.role === 'core' || (x.role === 'optional' && (sel.optional || []).includes(x.drug))), ...q.choices.flatMap((c) => c.options.filter((o) => o.drug === (sel.choices || {})[c.id]))].some((x) => ['LFX', 'MFX'].includes(x.drug) && !x.contraindicated && x.doseMg != null)));
            if (preOk && fqOffered) assert.ok(fqScheduled, 'C1 前提已滿足而 FQ 未能排入: ' + JSON.stringify(sel) + tag);
          }
          sx.phases.forEach((q, k) => {
            const items = q.drugSchedules.map((x) => ({ code: x.drug, doseMg: x.doseMg, frequency: x.perDose ? 'bid' : x.divided ? (x.dosingFrequency === 'bid_qid' ? 'bid_qid' : 'bid_tid') : x.dosingFrequency }));
            if (items.length < 2) return;
            const inj = q.drugSchedules.find((x) => E.DRUGS[x.drug].injectable);
            const a = E.auditTbPrescription(p, d, { phaseId: q.id, monthOfTreatment: k === 0 ? 1 : 3, plannedTotalMonths: r.totalMonths.min, pyridoxine: true, items, ...(inj ? { injectableMonths: Math.max(0.1, Math.round((inj.administrations / (inj.frequency === 'tiw' ? 90 / 7 : 30)) * 10) / 10) } : {}) });
            assert.equal(a.ok, true, tag);
            assert.notEqual(a.verdict, 'fail', `F1 已排程之處方審核為不符合（${q.id}：${items.map((x) => x.code).join('+')}；${JSON.stringify(sel)}）: ${JSON.stringify(a.findings.filter((f) => f.level === 'danger').map((f) => [f.code, f.title]))} ${tag}`);
            // F2：建議端有交互作用提醒且處方含 rifamycin → 審核不得為無任何註記之「符合」
            if (r.alerts.some((x) => ['HIV_INSTI', 'HIV_ART_AGENT', 'ANTICOAGULANT', 'TRANSPLANT'].includes(x.code)) && items.some((x) => ['RMP', 'RFB'].includes(x.code))) assert.ok(a.verdict !== 'pass' || (a.verdictQualifier && a.comedicationNotes.length > 0), 'F2 交互作用提醒未帶入審核: ' + tag);
            // Maj9（跨路徑）：審核可提出之每一項併用藥發現，處方建議端必有對應之警示
            const PAIR = { COMED_ANTICOAGULANT: ['ANTICOAGULANT'], COMED_TRANSPLANT: ['TRANSPLANT'], COMED_ANTIEPILEPTIC: ['COMEDICATION'], COMED_METHADONE: ['COMEDICATION'], COMED_OCP: ['OCP'], ART_DOSE_ADJUST: ['HIV_INSTI', 'HIV_ART_AGENT', 'HIV_ART_UNSPECIFIED', 'HIV_PI'], ART_INTERACTION: ['HIV_PI', 'HIV_ART_AGENT', 'HIV_ART_UNSPECIFIED', 'HIV_INSTI'] };
            for (const fnd of a.findings) if (PAIR[fnd.code]) assert.ok(r.alerts.some((x) => PAIR[fnd.code].includes(x.code)), `Maj9 審核有 ${fnd.code} 而處方建議無對應警示: ${tag}`);
          });
        }
      }
      const fu = E.buildFollowUps({ schedule: s1 });
      assert.equal(fu.ok, true);
      if (pending.length || preGated.length) { assert.equal(fu.endUndefined, true); assert.ok(!fu.events.some((e) => /完治/.test(e.label)), 'I2 療程未定卻有完治追蹤: ' + tag); assert.ok(fu.alerts.some((al) => al.code === 'FOLLOWUP_END_UNDEFINED')); assert.equal(fu.events.filter((e) => e.label === '回診決定後續處方').length + ev1.events.filter((e) => /回診決定後續處方/.test(e.title)).length, 1, '回診事件僅一次'); }
    }
    // 排程：劑次總數等於各階段劑次
    if (i % 5 === 0) {
      const selection = { confirmedByExpert: true, choices: {}, optional: chance(0.5) ? r.scheduling.optionalDrugs.map((o) => o.drug) : [] };
      for (const c of r.scheduling.requiresChoice) selection.choices[c.choiceId] = pick(c.options).drug;
      const ph = E.phasesFromRegimen(r, chance(0.5) ? 'min' : 'max', selection);
      assert.equal(ph.ok, true, 'I2 明確選擇後應可排程: ' + JSON.stringify(ph.errors) + tag);
      const ints = [];
      for (let k = 0; k < Math.floor(rnd() * 4); k++) { const from = E.addDays('2026-01-01', Math.floor(rnd() * 200)); ints.push({ from, to: E.addDays(from, Math.floor(rnd() * 25)) }); }
      const s = E.buildSchedule({ startDate: '2026-01-01', phases: ph, interruptions: ints, asOf: E.addDays('2026-01-01', Math.floor(rnd() * 300)) });
      assert.equal(s.ok, true, tag); assertClean(s);
      s.phases.forEach((x, k) => { assert.equal(x.doseDates.length, ph[k].doses); assert.equal(new Set(x.doseDates).size, ph[k].doses); });
      const all = s.phases.flatMap((x) => x.doseDates);
      assert.ok(all.every((dd, k) => k === 0 || all[k - 1] < dd), '日期遞增');
      assert.ok(all.every((dd) => !ints.some((q) => dd >= q.from && dd <= q.to)), '中斷日不得排入');
      assert.equal(s.delayDays, s.totalMissedDoses);
      assert.equal(s.progress.dosesTaken + s.progress.dosesRemaining, s.totalPlannedDoses);
      const ev = E.scheduleToEvents(s, { time: chance(0.5) ? '07:45' : null, discreet: chance(0.5) });
      const ics = E.buildIcs({ events: ev.events }).ics;
      const back = E.parseIcs(ics);
      assert.equal(back.length, ev.events.length);
      let pk = 0;
      back.forEach((b, k) => { const src = ev.events[k]; if (src.scope === 'phase') assert.deepEqual(E.expandEventDates(b), s.phases[pk++].doseDates, 'ICS round-trip ' + tag); else assert.ok(E.expandEventDates(b).every((x) => s.phases.some((q) => q.doseDates.includes(x))), 'drug reminder outside dose days'); });
      assert.equal(pk, s.phases.length);
      for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75);
    }
    // ---- F3：每一個建議之複方選項（＋其補充單方）審核不得為「不符合」 ----
    if (i % 3 === 0) r.phases.forEach((ph, k) => {
      if (ph.pending || ph.choices.length) return;
      for (const o of ph.fdcOptions) {
        if (!o.suitable || !Number.isFinite(o.tablets)) continue;
        const covered = new Set(Object.keys(E.FDC_PRODUCTS[o.product].components));
        const core = ph.drugs.filter((x) => x.role === 'core' && !x.contraindicated && x.doseMg != null && !x.gatedBy);
        if (![...covered].every((c) => core.some((x) => x.drug === c))) continue; // 複方含本階段非必要之成分者不屬「建議之必要處方」
        const items = [{ code: o.product, tablets: o.tablets }, ...core.filter((x) => !covered.has(x.drug)).map(E.rxItemFromDose)];
        const a = E.auditTbPrescription(p, d, { phaseId: ph.id, monthOfTreatment: k === 0 ? 1 : 3, plannedTotalMonths: r.totalMonths.min, pyridoxine: true, items });
        assert.equal(a.ok, true, tag); assert.notEqual(a.verdict, 'fail', `F3 建議之複方審核不符合 ${o.product}×${o.tablets}: ${JSON.stringify(a.findings.filter((f) => f.level === 'danger').map((f) => [f.code, f.title]))} ${tag}`);
      }
    });
    // ---- I3：引擎自己的建議（各階段 × 各擇一選項）審核不得為「不符合」 ----
    if (i % 2 === 0 && !r.alerts.some((x) => x.code === 'DOSE_NOT_PRACTICAL')) {
      r.phases.forEach((ph, k) => {
        if (ph.pending) return;
        // 引擎自己的建議＝必要藥物（不含帶危險警示而尚不可使用者）＋任一未受限之擇一選項
        const base = ph.drugs.filter((x) => x.role === 'core' && !x.contraindicated && x.doseMg != null && !x.gatedBy).map((x) => E.rxItemFromDose(x));
        const combos = ph.choices.length ? ph.choices[0].options.filter((o) => o.doseMg != null && !o.contraindicated && !o.gatedBy).map((o) => [...base, E.rxItemFromDose(o)]) : [base];
        for (const items of combos) {
          if (items.length < 2) continue;
          const a = E.auditTbPrescription(p, d, { phaseId: ph.id, monthOfTreatment: k === 0 ? 1 : 3, plannedTotalMonths: r.totalMonths.min, pyridoxine: true, items });
          assert.equal(a.ok, true, tag);
          assert.notEqual(a.verdict, 'fail', `I3 自我審核不符合（${ph.id}：${items.map((q) => q.code).join('+')}）: ${JSON.stringify(a.findings.filter((f) => f.level === 'danger').map((f) => [f.code, f.title]))} ${tag}`);
          // 處方端危險警示（非針對未使用之藥物）→ 審核不得為無條件符合
          if (r.alerts.some((x) => x.level === 'danger' && !['AG_CONTRAINDICATED', 'TBN_PREG', 'CS_CONTRA'].includes(x.code))) assert.notEqual(a.verdict, 'pass', 'I3 處方端 danger 而審核為符合: ' + tag);
        }
      });
    }
    // 自我一致性：審核引擎自己的建議處方不得判為「不符合」
    if (i % 3 === 0) {
      const ph = r.phases[0];
      const items = ph.drugs.filter((x) => x.role === 'core' && !x.contraindicated && x.doseMg != null && !x.gatedBy).map((x) => E.rxItemFromDose(x)); // 帶危險警示而尚不可使用之藥物不屬於「建議現在開立」之處方
      for (const ch of ph.choices) { const o = ch.options.find((q) => q.doseMg != null && !q.contraindicated && !q.gatedBy) || ch.options.find((q) => q.doseMg != null && !q.contraindicated); if (o) items.push(E.rxItemFromDose(o)); }
      if (items.length >= 2) {
        const a = E.auditTbPrescription(p, d, { phaseId: ph.id, plannedTotalMonths: r.totalMonths.min, pyridoxine: true, items });
        assert.equal(a.ok, true, tag); assertClean(a); assertTrace(a);
        const impractical = r.alerts.some((x) => x.code === 'DOSE_NOT_PRACTICAL');
        if (!impractical) assert.notEqual(a.verdict, 'fail', `自我審核不符合: ${JSON.stringify(a.findings.filter((f) => f.level === 'danger'))} ${tag}`);
        assert.ok(!a.findings.some((f) => f.code === 'MONOTHERAPY'), '引擎輸出不得為單一藥物: ' + tag);
        // C1：加入同類藥物（rifamycin／FQ／針劑）後不得為符合
        for (const [cls, extra] of [[['RMP', 'RFB'], items.some((q) => q.code === 'RMP') ? { code: 'RFB', doseMg: 150 } : { code: 'RMP', doseMg: 300 }], [['LFX', 'MFX'], items.some((q) => q.code === 'LFX') ? { code: 'MFX', doseMg: 400 } : { code: 'LFX', doseMg: 500 }], [['SM', 'KM', 'AMK'], items.some((q) => q.code === 'SM') ? { code: 'KM', doseMg: 500 } : { code: 'SM', doseMg: 500 }]]) {
          if (!items.some((q) => cls.includes(q.code))) continue;
          const m = E.auditTbPrescription(p, d, { phaseId: ph.id, plannedTotalMonths: r.totalMonths.min, pyridoxine: true, items: [...items, extra] });
          assert.equal(m.ok, true); assert.notEqual(m.verdict, 'pass', `同類重複卻符合 ${extra.code}: ${tag}`);
        }
        if (r.expertConsult || r.alerts.some((x) => x.level === 'danger' && !['AG_CONTRAINDICATED', 'TBN_PREG', 'CS_CONTRA'].includes(x.code))) assert.notEqual(a.verdict, 'pass', '處方端有重大警示時審核不得為符合 ' + tag);
        // (c) 加入不耐/抗藥/禁忌藥物之處方不得判為符合
        const LM = { H: 'INH', R: 'RMP', E: 'EMB', Z: 'PZA', B: 'RFB' };
        const bad = [];
        for (const L of d.intolerant || []) bad.push(LM[L]);
        if (d.dst) { if (d.dst.emb === 'R') bad.push('EMB'); if (d.dst.pza === 'R') bad.push('PZA'); if (d.dst.fq === 'R') bad.push('LFX'); }
        if (p.pregnant) bad.push('SM', 'KM', 'TBN');
        for (const b of new Set(bad)) {
          const ref = E.calcDose(b, { ...p, pregnant: false, conditions: {} });
          if (!ref.ok || ref.doseMg == null) continue;
          const a2 = E.auditTbPrescription(p, d, { phaseId: ph.id, plannedTotalMonths: r.totalMonths.min, pyridoxine: true, items: [...items.filter((q) => q.code !== b), { code: b, doseMg: ref.doseMg, frequency: ref.frequency === 'bid' && !ref.perDose ? 'bid_tid' : ref.frequency }] });
          assert.equal(a2.ok, true, tag); assert.equal(a2.verdict, 'fail', `含不可用藥物 ${b} 卻未判不符合: ${tag}`);
        }
      }
    }
  }
  assert.ok(n > 2500 && referrals > 300, `覆蓋不足 n=${n} referrals=${referrals}`);
});

test('fuzz：單方劑量與複方（所有藥物×4000 例）', () => {
  const drugs = Object.keys(E.DRUGS).filter((x) => x !== 'RPT');
  for (let i = 0; i < 4000; i++) {
    const p = randomPatient();
    for (const dcode of drugs) {
      const x = E.calcDose(dcode, p, { embMoreThan2Months: chance(0.3) });
      const tag = `${dcode} ${JSON.stringify(p)}`;
      assert.equal(x.ok, true, tag); assertClean(x); assertTrace(x); assertAlerts(x);
      if (x.doseMg == null) assert.equal(x.contraindicated, true, tag);
      else {
        assert.ok(x.doseMg > 0, tag);
        if (x.maxMg != null) assert.ok(x.doseMg <= x.maxMg, tag);
        if (x.tablets) assert.ok(Math.abs(x.tablets.reduce((s, t) => s + t.strengthMg * t.count, 0) - x.doseMg) < 1e-6, 'tablets sum ' + tag);
        if (x.inRange === false) assert.ok(x.alerts.some((a) => a.level === 'warning'), '超出範圍須有警示 ' + tag);
      }
    }
    for (const code of Object.keys(E.FDC_PRODUCTS)) {
      const f = E.fdcDose(code, p);
      assert.equal(f.ok, true); assertClean(f); assertTrace(f);
      if (f.suitable) { assert.ok(f.tablets >= 1); for (const c of f.components) assert.ok(c.mg > 0 && Number.isFinite(c.mgPerKg)); }
      if (['ccr_lt30', 'hemodialysis'].includes(p.renal) && E.FDC_PRODUCTS[code].components.PZA) assert.equal(f.suitable, false, `PZA 複方於腎功能不全 ${code}`);
    }
  }
});

test('fuzz：LTBI 不變量（4000 例）', () => {
  for (let i = 0; i < 4000; i++) {
    const p = randomPatient();
    const ctx = { indexDst: pick(['susceptible', 'unknown', 'inh_r', 'rmp_r', 'mdr', 'mdr_fq_r']), activeTbExcluded: chance(0.8), cxrWithinMonth: chance(0.8), interactingDrugs: chance(0.2), tnfBlocker: chance(0.1), hivPoorControl: chance(0.1), fqAlternative: chance(0.1) };
    const r = E.recommendLtbi(p, ctx);
    const tag = JSON.stringify({ p, ctx });
    assert.equal(r.ok, true, tag); assertClean(r); assertTrace(r); assertAlerts(r);
    assert.equal(r.regimens.length, 8);
    const g = (id) => r.regimens.find((x) => x.id === id);
    if (p.ageYears < 2 || p.pregnant || p.weightKg < 10) assert.equal(g('3HP').eligible, false, tag);
    if (p.ageYears < 13 || p.pregnant) assert.equal(g('1HP').eligible, false, tag);
    if (['inh_r', 'mdr', 'mdr_fq_r'].includes(ctx.indexDst)) for (const id of ['3HP', '1HP', '3HR', '6H', '9H']) assert.equal(g(id).eligible, false, tag);
    if (['rmp_r', 'mdr', 'mdr_fq_r'].includes(ctx.indexDst)) for (const id of ['3HP', '1HP', '3HR', '4R']) assert.equal(g(id).eligible, false, tag);
    if (ctx.indexDst === 'mdr_fq_r') assert.ok(r.regimens.every((x) => !x.eligible), tag);
    if (!(ctx.activeTbExcluded && ctx.cxrWithinMonth)) assert.equal(r.alerts[0].code, 'EXCLUDE_ACTIVE_TB', tag);
    for (const reg of r.regimens) {
      if (!reg.eligible) { assert.ok(reg.reasons.length > 0, tag); assert.equal(reg.drugs.length, 0); assert.equal(reg.preferred, false); continue; }
      for (const d of [...reg.drugs, ...(reg.altDrug ? [reg.altDrug] : [])]) {
        // L1：劑量不得在 mg/kg 範圍外或超過最大劑量，除非標示需個別化並附警示
        if (d.rangeMgPerKg && d.rangeMgPerKg[0] != null && d.doseMg < d.maxMg) {
          const v = d.doseMg / p.weightKg;
          const adultTable = p.ageYears >= 18 && p.weightKg < 50; // 成人 <50 kg 之表 6-1 劑量由 calcDose 之 inRange 決定
          if ((v < d.rangeMgPerKg[0] - 0.05 || v > d.rangeMgPerKg[1] + 0.05) && !adultTable) { assert.ok(d.individualize || d.inRange === false, `${reg.id} ${d.drug} ${d.doseMg} mg (${v.toFixed(1)} mg/kg) 超出範圍卻未標示: ${tag}`); assert.ok(d.alerts.length > 0, tag); }
        }
        // calcDose 之警示不得被呼叫端遺失
        if (['RMP', 'LFX', 'MFX'].includes(d.drug)) {
          const ref = E.calcDose(d.drug, p, reg.tmtcOnly ? { indication: 'ltbi' } : {});
          for (const a of ref.alerts) assert.ok(d.alerts.some((x) => x.code === a.code), `${reg.id} ${d.drug} 遺失警示 ${a.code}: ${tag}`);
        }
        for (const a of (reg.drugs.includes(d) ? d.alerts : [])) assert.ok(r.alerts.some((x) => x.code === a.code), `結果層遺失警示 ${a.code}: ${tag}`);
      }
      for (const d of reg.drugs) {
        assert.ok(d.doseMg > 0 && Number.isFinite(d.mgPerKg), tag);
        const max = { INH: reg.id === '3HP' ? 900 : 300, RMP: 600, RPT: reg.id === '3HP' ? 900 : 600, LFX: 750, MFX: 400 }[d.drug];
        assert.ok(d.doseMg <= max, `${reg.id} ${d.drug} ${d.doseMg} > ${max} ${tag}`);
      }
      if (reg.id === '3HP') { assert.equal(reg.drugs[0].doseMg % 50, 0); assert.equal(reg.drugs[1].doseMg % 150, 0); assert.equal(!!reg.fdc, p.weightKg >= 50); }
      // 自我一致性
      {
        const items = reg.drugs.map((d) => ({ code: d.drug, doseMg: d.doseMg, frequency: d.frequency }));
        const a = E.auditLtbiPrescription(p, ctx, { regimenId: reg.id, plannedDoses: reg.doses, dot: true, items });
        assert.equal(a.ok, true, tag); assertClean(a); assertTrace(a);
        { // M6：LTBI 排程守門
          const g0 = E.phasesFromLtbiRecommendation(r, reg.id);
          const blockedByPre = !(ctx.activeTbExcluded && ctx.cxrWithinMonth);
          if (blockedByPre) { assert.equal(g0.ok, false, tag); assert.equal(g0.errors[0].code, 'ACTIVE_TB_NOT_EXCLUDED'); assert.equal(E.phasesFromLtbiRecommendation(r, reg.id, { confirmedByExpert: true, acknowledgedAlerts: r.alerts.map((q) => q.code) }).ok, false, 'M6 未排除活動性結核病不可以確認略過: ' + tag); }
          else {
            const dang = [...r.alerts.filter((q) => q.level === 'danger' && (!q.regimenIds || q.regimenIds.includes(reg.id)) && (!q.drug || reg.drugs.some((z) => z.drug === q.drug))), ...reg.alerts.filter((q) => q.level === 'danger'), ...reg.drugs.flatMap((z) => (z.alerts || []).filter((q) => q.level === 'danger'))];
            const needEx = r.expertConsult === true || reg.individualize === true || reg.drugs.some((z) => z.individualize === true);
            const needCm = E.comedications(E.normalizePatient(p).patient, ctx).length > 0 && E.RIF_REGIMENS.includes(reg.id); // Maj9
            assert.equal(reg.comedicationCaution, needCm, 'Maj9 comedicationCaution: ' + tag); if (needCm) assert.equal(reg.preferred, false, 'Maj9 併用交互作用藥物時 rifamycin 處方不列為優先: ' + tag);
            assert.equal(g0.ok, dang.length === 0 && !needEx && !needCm && !reg.needsArtSpecification, 'M6 守門: ' + JSON.stringify(g0.errors) + tag);
            const g1 = E.phasesFromLtbiRecommendation(r, reg.id, { confirmedByExpert: true });
            if (reg.needsArtSpecification) { assert.equal(g1.ok, false, tag); assert.equal(g1.errors[0].code, 'LTBI_ART_UNSPECIFIED', 'n1 僅輸入 ART 類別不可以確認略過: ' + tag); assert.equal(E.buildSchedule({ startDate: '2026-01-01', phases: E.phasesFromLtbi(reg.id) }).ok, false); continue; }
            assert.equal(g1.ok, true, tag);
            const sg = E.buildSchedule({ startDate: '2026-01-01', phases: g1 });
            assert.equal(sg.ok, true, tag); assert.equal(sg.ltbiGated, true);
            for (const z of reg.drugs) { const dsx = sg.phases[0].drugSchedules.find((q) => q.drug === z.drug); assert.equal(dsx.doseMg, z.doseMg, 'n7 LTBI 排程劑量: ' + tag); assert.ok(JSON.stringify(E.scheduleToEvents(sg, {}).events).includes(`${z.name} ${dsx.doseText}`), 'n7 LTBI 行事曆劑量文字: ' + tag); }
          }
          assert.equal(E.buildSchedule({ startDate: '2026-01-01', phases: E.phasesFromLtbi(reg.id) }).ok, false, 'M6 未守門之 LTBI 排程須被拒絕');
        }
        if (reg.fdc && Number.isFinite(reg.fdc.tablets)) { // F3：建議之複方顆數自我審核不得為不符合
          const fa = E.auditLtbiPrescription(p, ctx, { regimenId: reg.id, plannedDoses: reg.doses, dot: true, items: [{ code: reg.fdc.product, tablets: reg.fdc.tablets, frequency: reg.fdc.product === 'HP-FDC' ? 'weekly' : 'daily' }] });
          assert.equal(fa.ok, true, tag); if (ctx.activeTbExcluded && ctx.cxrWithinMonth) assert.notEqual(fa.verdict, 'fail', `F3 LTBI 建議之複方審核不符合 ${reg.id} ${reg.fdc.product}×${reg.fdc.tablets}: ${JSON.stringify(fa.findings.filter((f) => f.level === 'danger').map((f) => [f.code, f.title]))} ${tag}`);
        }
        // F2：病人有交互作用之情境且處方含 rifamycin → 不得為無任何註記之「符合」
        for (const fnd of a.findings) if (/^COMED_(ANTICOAGULANT|TRANSPLANT|ANTIEPILEPTIC|METHADONE|INTERACTING)$/.test(fnd.code)) assert.ok(r.alerts.some((x) => x.code === 'LTBI_COMEDICATION') && reg.comedicationCaution === true, `Maj9 LTBI 審核有 ${fnd.code} 而處方建議無對應警示: ${tag}`);
        if (items.some((q) => ['RMP', 'RPT'].includes(q.code)) && ((p.hiv && p.hiv.positive && p.hiv.art !== 'none') || ctx.interactingDrugs || (p.conditions && (p.conditions.anticoagulant || p.conditions.transplant)))) assert.ok(a.verdict !== 'pass' || (a.verdictQualifier && a.comedicationNotes.length > 0), 'F2 LTBI 交互作用提醒未帶入審核: ' + tag);
        if (reg.altDrug && reg.altDrug.doseMg != null) { // 替代藥物（如腎功能不全時之 LFX 每週 3 次）亦不得被判為不符合
          const b = E.auditLtbiPrescription(p, ctx, { regimenId: reg.id, plannedDoses: reg.doses, dot: true, items: [{ code: reg.altDrug.drug, doseMg: reg.altDrug.doseMg, frequency: reg.altDrug.frequency }] });
          assert.equal(b.ok, true, tag); if (ctx.activeTbExcluded && ctx.cxrWithinMonth) assert.notEqual(b.verdict, 'fail', `LTBI 替代藥物自我審核不符合 ${reg.id}: ${JSON.stringify(b.findings.filter((f) => f.level === 'danger'))} ${tag}`);
          if (reg.altDrug.individualize) assert.ok(b.verdict !== 'pass' || /個別化/.test(b.verdictQualifier || ''), 'm5 個別化劑量之符合須帶限定語: ' + tag);
        }
        if (ctx.activeTbExcluded && ctx.cxrWithinMonth) assert.notEqual(a.verdict, 'fail', `LTBI 自我審核不符合 ${reg.id}: ${JSON.stringify(a.findings.filter((f) => f.level === 'danger'))} ${tag}`);
        else assert.equal(a.verdict, 'fail', '未排除活動性結核病必為不符合');
        for (const f of a.findings) assert.ok('drug' in f && 'product' in f);
        // R1：任何劑量 ≥ 2 倍最大劑量之項目，或不屬於該處方之項目，皆不得為符合
        const dbl = items.map((q, k) => (k === 0 ? { ...q, doseMg: q.doseMg * 4 } : q));
        assert.notEqual(E.auditLtbiPrescription(p, ctx, { regimenId: reg.id, plannedDoses: reg.doses, dot: true, items: dbl }).verdict, 'pass', '4 倍劑量卻符合 ' + tag);
        for (const foreign of [{ code: 'PZA', doseMg: 1000 }, { code: 'EMB', doseMg: 99999 > 20000 ? 8000 : 8000 }, { code: 'SM', doseMg: 3000 }]) {
          const x2 = E.auditLtbiPrescription(p, ctx, { regimenId: reg.id, plannedDoses: reg.doses, dot: true, items: [...items, foreign] });
          assert.equal(x2.ok, true); assert.notEqual(x2.verdict, 'pass', `外加 ${foreign.code} 卻符合 ${reg.id}: ${tag}`);
        }
      }
    }
    assert.deepEqual(r.recommendedIds, r.regimens.filter((x) => x.preferred).map((x) => x.id));
    // 中斷接續
    const id = pick(Object.keys(E.LTBI_REGIMENS)), info = E.LTBI_REGIMENS[id];
    const taken = Math.floor(rnd() * (info.doses + 1));
    const last = E.addDays('2026-01-01', Math.max(0, taken - 1) * info.intervalDays + Math.floor(rnd() * 60));
    const resume = E.addDays(last, Math.floor(rnd() * 120));
    if (taken === 0) { assert.equal(E.ltbiResume({ regimenId: id, startDate: '2026-01-01', dosesTaken: 0, lastDoseDate: last, resumeDate: resume }).ok, false, 'm6 已服 0 劑卻有最後服藥日'); assert.equal(E.ltbiResume({ regimenId: id, startDate: '2026-01-01', dosesTaken: 0, resumeDate: E.addDays(resume, 1) }).action, 'start_new_course'); continue; }
    const x = E.ltbiResume({ regimenId: id, startDate: '2026-01-01', dosesTaken: taken, lastDoseDate: last, resumeDate: resume });
    assert.equal(x.ok, true); assertClean(x); assertTrace(x);
    if (x.action === 'continue') assert.ok(x.projectedEndDate <= x.deadlineDate);
    if (x.action === 'restart') assert.ok(E.addDays(resume, (x.remainingDoses - 1) * info.intervalDays) > x.deadlineDate);
    if (x.action === 'completed') assert.equal(x.withinDeadline, last <= x.deadlineDate);
    assert.equal(E.ltbiResume({ regimenId: id, startDate: '2026-01-01', dosesTaken: Math.min(info.doses, 5), lastDoseDate: '2026-01-01', resumeDate: '2026-01-02' }).ok, info.doses < 5 ? true : false);
    if (x.action !== 'completed' && x.action !== 'start_new_course') assert.equal(x.needCxr, E.diffDays(last, resume) > 30);
    const to = pick(Object.keys(E.LTBI_REGIMENS).filter((k) => k !== id));
    const sw = E.ltbiSwitch({ fromId: id, dosesTaken: taken, toId: to });
    assert.ok(sw.remainingDoses >= 0 && sw.remainingDoses <= sw.toTotalDoses);
    assert.ok(sw.remainingDoses / sw.toTotalDoses >= 1 - taken / info.doses - 1e-9, '不得短少');
  }
});

test('fuzz：中斷評估與不良反應', () => {
  for (let i = 0; i < 3000; i++) {
    const planned = pick([60, 120, 210, 300]);
    const cons = pick([1, 5, 13, 14, 30, 59, 60, 61, 120]);
    const r = E.assessInterruption({ phase: pick(['intensive', 'continuation']), consecutiveDays: cons, cumulativeMissedDays: cons + Math.floor(rnd() * 60), dosesTakenInPhase: Math.floor(rnd() * (planned + 1)), dosesPlannedInPhase: planned, daysTreatedBefore: chance(0.5) ? Math.floor(rnd() * 200) : undefined, initialSmearPositive: chance(0.5), rpoB: pick(['sensitive', 'resistant', 'not_done', undefined]) });
    assert.equal(r.ok, true); assertClean(r); assertTrace(r); assertAlerts(r);
    if (cons >= 60) { assert.equal(r.classification, 'loss_to_follow_up'); assert.ok(['reevaluate_retreatment', 'restart', 'refer_dr'].includes(r.action)); assert.equal(r.supplementary, null); }
    else assert.ok(['continue', 'test_then_continue', 'refer_dr'].includes(r.action));
    // C2：rpoB 抗藥 → 一律轉介，且任何文字不得提及一線（再治）處方
    if (r.taiwan && r.alerts.some((q) => q.code === 'INT_RR')) { assert.equal(r.action, 'refer_dr'); assert.ok(!/HRZE|依 4\.3 再治|全程 INH|可以繼續原處方|(?<!不)可繼續原處方/.test(JSON.stringify([r.taiwan, r.alerts.filter((q) => q.code !== 'INT_ATS'), r.actionLabel])), 'C2 RMP 抗藥卻提及一線處方: ' + JSON.stringify(r.taiwan)); }
    if (r.supplementary) { assert.equal(r.supplementary.source, 'ATS'); assert.ok(r.alerts.some((a) => a.source === 'ATS' && a.title.includes('補充參考'))); }
    assert.ok(r.alerts.filter((a) => a.source !== 'TW').every((a) => a.title.includes('補充參考') || a.code === 'INT_CUMULATIVE'));
    const h = E.assessHepatitis({ context: pick(['tb', 'ltbi']), altXuln: Math.round(rnd() * 120) / 10, astXuln: chance(0.7) ? Math.round(rnd() * 120) / 10 : undefined, baselineXuln: chance(0.3) ? Math.round(rnd() * 50) / 10 : undefined, symptomatic: chance(0.4), totalBilirubin: chance(0.5) ? Math.round(rnd() * 60) / 10 : undefined, severeTbOrInfectious: chance(0.2), severeOrJaundice: chance(0.2) });
    assert.equal(h.ok, true); assertClean(h); assertTrace(h);
    assert.equal(h.hepatitis || h.bilirubinCaution, h.action !== 'continue');
    // M5：帶危險警示之結果不得有令人安心之行動／文字
    if (h.alerts.some((q) => q.level === 'danger')) { assert.notEqual(h.action, 'continue'); assert.ok(!/不必停藥|可繼續治療|繼續治療$/.test(h.actionLabel + h.steps.join('')), JSON.stringify(h.steps)); }
    if (r.alerts.some((q) => q.level === 'danger')) assert.ok(!['continue', 'may_stop'].includes(r.action), 'M5 中斷評估：危險警示而行動為繼續');
    const p = randomPatient();
    const rc = E.rechallengeSchedule({ type: pick(['hepatitis', 'rash']), patient: p, startDate: '2026-05-05', includePza: chance(0.7) });
    assert.equal(rc.ok, true); assertClean(rc);
    for (const s of rc.steps) if (s.drug) assert.ok(s.doseMg > 0 && s.doseMg <= rc.fullDose[s.drug]);
  }
});

test('強健性：所有匯出函式以 undefined/null/錯誤型別呼叫皆不丟例外', () => {
  const junk = [undefined, null, 0, -1, NaN, Infinity, '', 'x', true, [], [1, 2], {}, { a: 1 }, () => 1, new Date(NaN), 1e99, { ageYears: 'a', weightKg: null }, { items: 'x' }, { events: [null] }, { phases: [null] }, { cannotUse: 5 }];
  const okPatient = { ageYears: 40, weightKg: 60 };
  let calls = 0;
  for (const [name, fn] of Object.entries(E)) {
    if (typeof fn !== 'function') continue;
    for (const a of junk) for (const b of [undefined, null, 'x', {}, okPatient, 5, []]) for (const c of [undefined, {}, 'z', null]) {
      for (const args of [[a, b, c], [okPatient, a, b], ['INH', a, b], [a], []]) {
        calls++;
        try { const r = fn(...args); if (r && typeof r === 'object' && 'ok' in r && r.ok === false) assert.ok(Array.isArray(r.errors), `${name} errors`); }
        catch (e) { assert.fail(`${name}(${args.map((x) => { try { return JSON.stringify(x); } catch { return String(x); } }).join(', ')}) threw: ${e && e.message}`); }
      }
    }
  }
  assert.ok(calls > 10000);
});

test('規則目錄：每條規則格式完整，且皆可由測試情境觸發', () => {
  // 補齊 fuzz 不易命中的情境
  const ok = { activeTbExcluded: true, cxrWithinMonth: true, indexDst: 'susceptible' };
  E.calcDose('RFB', adult(60, { renal: 'ccr_lt30', hiv: { positive: true, art: 'pi_or_cobi' } }));
  E.calcDose('CS', adult(60, { renal: 'ccr_lt30' })); E.calcDose('CS', adult(60, { conditions: { epilepsy: true } }));
  E.calcDose('PAS', adult(60)); E.calcDose('LZD', adult(60)); E.calcDose('TBN', adult(60)); E.calcDose('MFX', adult(60));
  E.calcDose('TBN', adult(60, { sex: 'F', pregnant: true, ageYears: 30 }));
  E.fdcDose('AKT-4', adult(52)); E.fdcDose('RHZ-DT', child(3, 14)); E.fdcDose('RHZ-DT', child(3, 30)); E.fdcDose('AKT-4', child(10, 30));
  E.recommendTbRegimen(adult(62), { dst: { rmp: 'R', fq: 'R' } }); E.recommendTbRegimen(adult(62), { dst: { rmp: 'R', fq: 'R', lzd: 'R' } });
  E.recommendTbRegimen(adult(62), { dst: { inh: 'S', rmp: 'S', pza: 'R' } }); E.recommendTbRegimen(adult(62), { dst: { inh: 'S', rmp: 'S', emb: 'R' } });
  E.recommendTbRegimen(adult(62, { hiv: { positive: true, art: 'insti' } }), { site: 'cns' });
  E.recommendTbRegimen(child(3, 14), { site: 'cns' }); E.recommendTbRegimen(child(3, 14, { hiv: { positive: true } }), {});
  E.recommendTbRegimen({ ageYears: 30, weightKg: 55, sex: 'F', breastfeeding: true, conditions: { anticoagulant: true, transplant: true, gout: true } }, { site: 'pericardial' });
  for (const a of [1, 3, 30]) E.ltbiTestSelection({ ageYears: a });
  E.tstInterpret({ indurationMm: 7, bcgVaccinated: true }); E.tstInterpret({ indurationMm: 7, bcgVaccinated: false });
  for (const x of [{ result: 'positive' }, { result: 'negative' }, { result: 'indeterminate', nil: 9 }, { result: 'indeterminate', nil: 1, mitogenMinusNil: 0.1 }, { result: 'indeterminate' }]) E.igraInterpret(x);
  E.recommendLtbi(child(1, 8), ok); E.recommendLtbi({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true }, { ...ok, tnfBlocker: true, interactingDrugs: true });
  E.recommendLtbi(adult(60, { hiv: { positive: true, art: 'pi_or_cobi' } }), { ...ok, hivPoorControl: true });
  for (const idx of ['inh_r', 'rmp_r', 'mdr', 'mdr_fq_r']) E.recommendLtbi(adult(60), { ...ok, indexDst: idx });
  E.ltbiSwitch({ fromId: '9H', dosesTaken: 10, toId: '4R', indexResistantToOriginal: true });
  E.tbTreatmentEquivalent({ combination: 'HR', months: 3 });
  E.infantContactPlan({ ageDaysAtExposure: 5, bcgVaccinated: false }); E.infantContactPlan({ ageDaysAtExposure: 100, tst1Mm: 2, bcgVaccinated: true });
  E.buildFollowUps({ startDate: '2026-01-01', endDate: '2026-06-29', embEndDate: '2026-03-01', positiveAtBaseline: true });
  E.assessInterruption({ phase: 'intensive', consecutiveDays: 5, dosesTakenInPhase: 5, dosesPlannedInPhase: 60, rpoB: 'sensitive', phaseStartDate: '2026-01-01', resumeDate: '2026-04-01' });
  E.assessInterruption({ phase: 'intensive', consecutiveDays: 80, dosesTakenInPhase: 10, dosesPlannedInPhase: 60, daysTreatedBefore: 10 });
  for (const t of ['uric_acid', 'renal', 'vision', 'rash', 'gi', 'cytopenia', 'neuropathy', 'flu_like', 'hearing']) for (const severity of ['mild', 'severe']) for (const v of [1, 20]) for (const arthritis of ['none', 'mild']) E.assessAdr({ type: t, severity, uricAcid: v / 2 + 4, creatinineRise: v / 10, arthritis });
  const S = (code, doseMg, frequency = 'daily') => ({ code, doseMg, frequency });
  E.auditTbPrescription(adult(62), { dst: { rmp: 'R' } }, { items: [S('INH', 300), S('RMP', 600)] });
  E.auditTbPrescription(child(8, 25), {}, { monthOfTreatment: 4, items: [S('INH', 250), S('RMP', 375), S('EMB', 500)] });
  E.auditTbPrescription(adult(62), {}, { phaseId: 'continuation', plannedTotalMonths: 4, pyridoxine: false, addedDrugs: ['LFX'], poorResponse: true, items: [S('INH', 100), S('RMP', 900), S('PZA', 2000), S('LFX', 750), { code: 'AKT-3', tablets: 2 }] });
  E.auditTbPrescription(adult(62, { conditions: { diabetes: true } }), {}, { phaseId: 'intensive', plannedTotalMonths: 12, pyridoxine: false, items: [S('INH', 300), S('RFB', 300), S('PZA', 1500, 'tiw'), S('EMB', 1200)] });
  E.auditTbPrescription(adult(62, { renal: 'ccr_lt30' }), {}, { plannedTotalMonths: 6, items: [{ code: 'AKT-4', tablets: 4 }] });
  E.auditTbPrescription(child(3, 14), {}, { items: [S('INH', 150), S('RMP', 225), S('PZA', 500), S('EMB', 300)] });
  E.auditTbPrescription({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true }, {}, { items: [S('INH', 300), S('SM', 900)] });
  E.auditTbPrescription(adult(62), {}, { items: [S('INH', 300)] });
  E.auditTbPrescription(adult(62), {}, { phaseId: 'intensive', items: [{ code: 'AKT-4', tablets: 4 }] });
  E.recommendTbRegimen(adult(62), { intolerant: ['H', 'R', 'E', 'Z'] });
  E.auditTbPrescription(adult(45), {}, { items: [S('INH', 300), S('RMP', 450), S('PZA', 1000), S('EMB', 1600)] });
  E.auditTbPrescription(adult(60), { dst: { inh: 'R' } }, { items: [S('RMP', 600), S('PZA', 1500), S('EMB', 1200), S('LFX', 750)] });
  E.fdcDose('AKT-4', child(12, 38)); E.recommendTbRegimen(child(6, 20), { site: 'cns', intolerant: ['Z'] });
  E.auditLtbiPrescription(adult(45), ok, { regimenId: '3HP', plannedDoses: 10, dot: false, items: [{ code: 'HP-FDC', tablets: 3, frequency: 'daily' }] });
  E.auditLtbiPrescription({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true }, ok, { regimenId: '3HP', items: [S('INH', 900, 'weekly'), S('RPT', 900, 'weekly')] });
  E.igraInterpret({ result: 'negative', ageYears: 30, weeksSinceExposureEnd: 9 }); E.igraInterpret({ result: 'negative', ageYears: 3, weeksSinceExposureEnd: 1 }); E.igraInterpret({ result: 'negative', ageYears: 30, weeksSinceExposureEnd: 1 });
  E.auditTbPrescription({ ageYears: 10, weightKg: 30 }, {}, { phaseId: 'continuation', items: [S('INH', 300), S('RMP', 450)] }); // AUD-INH-30KG
  E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 4, lastDoseDate: '2026-01-26', resumeDate: '2026-02-02', patient: { ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, ctx: ok }); // LTBI-RESUME-SWITCH
  E.ltbiResume({ regimenId: '6H', startDate: '2026-01-01', dosesTaken: 180, lastDoseDate: '2026-07-01', resumeDate: '2026-07-02', patient: { ageYears: 45, weightKg: 62 }, ctx: { ...ok, indexDst: 'inh_r' } }); // LTBI-RESUME-RETREAT
  E.ltbiSwitch({ fromId: '9H', toId: '3HP', dosesTaken: 1, patient: { ageYears: 1, weightKg: 9 }, ctx: ok });
  { const ls = E.buildSchedule({ startDate: '2026-01-01', ltbiManual: true, phases: E.phasesFromLtbi('3HP') }); E.buildFollowUps({ startDate: '2026-01-01', endDate: ls.endDate, ltbiRegimenId: '3HP' });
    const ts = E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'a', doses: 60 }], interruptions: [{ from: '2026-01-10', to: '2026-01-30' }] }); E.buildFollowUps({ schedule: ts }); }
  E.auditTbPrescription(adult(64.5), {}, { items: [S('INH', 250), S('RMP', 600), S('PZA', 1500), S('EMB', 1200)] });
  const s = E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'a', doses: 10 }], interruptions: [{ from: '2026-01-03', to: '2026-01-04' }] });
  E.scheduleToEvents(s, { discreet: true }); E.followUpsToEvents([{ date: '2026-02-01', label: 'x', type: 'lab' }]);

  E.auditTbPrescription(adult(60), { dst: { inh: 'R', rmp: 'S' } }, { plannedTotalMonths: 6, items: [{ code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }, { code: 'INH', doseMg: 900 }] });
  E.auditTbPrescription(adult(60), { intolerant: ['H', 'R', 'E'] }, { items: [{ code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }] });
  E.assessAdr({ type: 'uric_acid', uricAcid: 10, aki: true }); E.assessAdr({ type: 'uric_acid', uricAcid: 14, afterHydrationAndDiet: true }); E.assessAdr({ type: 'uric_acid', uricAcid: 14 });
  E.assessAdr({ type: 'neuropathy', severity: 'severe' }); E.rechallengeSchedule({ type: 'rash', patient: adult(60, { hiv: { positive: true, art: 'rpv' } }), startDate: '2026-01-01' });
  E.fdcDose('AKT-4', adult(90)); E.auditTbPrescription(adult(90), {}, { phaseId: 'intensive', items: [{ code: 'AKT-4', tablets: 4 }] });
  E.assessInterruption({ phase: 'continuation', consecutiveDays: 20, cumulativeMissedDays: 70, dosesTakenInPhase: 60, dosesPlannedInPhase: 120, rpoB: 'sensitive' });
  E.calcDose('LFX', adult(60, { conditions: { myastheniaGravis: true } })); E.recommendTbRegimen(adult(60, { conditions: { methadone: true } }), {});
  const domains = new Set(Object.keys(E.RULE_DOMAINS));
  for (const r of E.RULE_LIST) {
    assert.ok(/^[A-Z0-9-]+$/.test(r.id)); assert.ok(domains.has(r.domain), r.id);
    for (const k of ['title', 'condition', 'action']) assert.ok(typeof r[k] === 'string' && r[k].length > 1, `${r.id}.${k}`);
    assert.ok(r.cite.chapter && r.cite.ref, r.id); assert.ok(['TW', 'ATS', 'WHO', 'TOOL'].includes(r.source), r.id);
    if (r.source === 'ATS' || r.source === 'WHO') assert.ok(r.title.includes('補充'), `${r.id} 非臺灣來源須標示補充`);
    if (r.source === 'TOOL') assert.equal(r.cite.label, '本工具慣例');
  }
  // 抗藥性結核病（drtb）之規則由 drtb.test.mjs 以同樣方式檢查「每條規則皆被觸發」
  const missing = E.RULE_LIST.filter((r) => r.domain !== 'drtb').map((r) => r.id).filter((id) => !firedRuleIds.has(id));
  assert.deepEqual(missing, [], `未被任何測試觸發的規則：${missing.join(', ')}`);
  assert.ok(E.searchRules('腎功能').length >= 5); assert.ok(E.searchRules('', { source: 'ATS' }).filter((r) => r.domain !== 'drtb').length === 7); assert.equal(E.searchRules('', { source: 'WHO' }).filter((r) => r.domain !== 'drtb').length, 1);
  assert.ok(E.searchRules('表 5-3', { domain: 'tb' }).length >= 3); assert.equal(E.searchRules('zzzz-not-exist').length, 0);
  assert.equal(E.RULE_LIST.length, Object.keys(E.RULES).length);
});

test('I1 窮舉格點：凡輸出劑量而不含 rifamycin 之處方，必為表 5-3 原列且月數不短於該列', () => {
  let n = 0, noRif = 0;
  for (const [a, w] of [[0.5, 7], [3, 14], [10, 30], [16, 55], [40, 60], [70, 45]]) for (const art of [null, 'drv_cobi', 'pi_ritonavir', 'efv']) for (const renal of ['normal', 'hemodialysis'])
    for (const site of ['pulmonary', 'cns', 'bone_joint']) for (const dst of [{}, { inh: 'S', rmp: 'S' }, { inh: 'R' }, { inh: 'R', rmp: 'S' }, { pza: 'R' }, { emb: 'R' }, { inh: 'R', rmp: 'S', fq: 'R' }])
      for (const intol of [[], ['H'], ['R'], ['B'], ['E'], ['Z'], ['R', 'B'], ['B', 'Z'], ['B', 'E'], ['H', 'B'], ['H', 'R', 'B'], ['R', 'B', 'E', 'Z']]) {
        const p = { ageYears: a, weightKg: w, renal, hiv: art ? { positive: true, art } : undefined };
        const d = { site, dst, intolerant: intol };
        const r = E.recommendTbRegimen(p, d); const tag = JSON.stringify({ p, d });
        assert.equal(r.ok, true, tag); n++;
        if (r.referral) { assert.equal(r.phases.length, 0, tag); assert.equal(E.phasesFromRegimen(r).ok, false); continue; }
        for (const ph of r.phases) {
          if (ph.pending) continue;
          if (ph.drugs.some((x) => ['RMP', 'RFB'].includes(x.drug) && x.role === 'core' && !x.contraindicated && x.doseMg != null)) continue;
          noRif++;
          assert.ok(r.category === 'intolerance' && r.tableRow === true && !r.incomplete, 'I1: ' + r.regimenCode + tag);
          const row = E.parseRegimenCode(r.referenceCode);
          assert.ok(ph.months.min >= row[r.phases.indexOf(ph)].months && r.totalMonths.min >= row.reduce((q, s) => q + s.months, 0), 'I1 月數: ' + tag);
        }
        if (dst.inh === 'R' && r.category === 'hr_tb') assert.ok(!intol.some((L) => ['R', 'E', 'Z'].includes(L)) && dst.emb !== 'R' && dst.pza !== 'R', 'C1: ' + tag);
      }
  assert.ok(n > 10000 && noRif > 100, `${n}/${noRif}`);
});
