// 第九輪審查：L1、L2、n1–n12 與審核發現去重（追加）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { mulberry32 } from './helpers.mjs';
import alertsWithoutRule, { unsorted, contradictions, leaks } from './alert-scan.mjs';

const A = { ageYears: 40, weightKg: 60 };
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const rec = (p, d) => E.recommendTbRegimen(p, d);
const aud = (p, d, rx) => E.auditTbPrescription(p, d, rx);
const codes = (a) => a.findings.map((f) => f.code);
const rnd = mulberry32(909);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (x) => rnd() < x;

test('L1 非全新之 LTBI 療程：排程前一律須通過 ltbiReevaluation()；排程不得於中斷不明時回報不需重新評估', () => {
  const r = E.recommendLtbi(A, C);
  const g1 = E.phasesFromLtbiRecommendation(r, '9H', { dosesAlreadyTaken: 60 });
  assert.equal(g1.ok, false); assert.equal(g1.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.ok(g1.errors[0].message.includes('無法以確認略過'));
  assert.equal(E.phasesFromLtbiRecommendation(r, '9H', { dosesAlreadyTaken: 60, confirmedByExpert: true, acknowledgedAlerts: ['REEVALUATION_AFTER_GAP_REQUIRED'] }).ok, false);
  const s0 = E.buildSchedule({ startDate: '2026-05-15', phases: [...g1], ltbiStartDate: '2026-01-01' }); assert.equal(s0.ok, false);
  // 以舊有之已守門階段物件（無中斷資訊）直接排程：buildSchedule 自行推算可能之最長中斷（75 天）而擋下
  const legacy = E.phasesFromLtbiRecommendation(r, '9H'); legacy[0].dosesAlreadyTaken = 60; legacy[0].doses = 210;
  const s1 = E.buildSchedule({ startDate: '2026-05-15', phases: legacy, ltbiStartDate: '2026-01-01' }); assert.equal(s1.ok, false); assert.equal(s1.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.ok(s1.errors[0].message.includes('75 天'));
  assert.equal(E.scheduleToEvents(s1, {}).ok, false);
  // 提供中斷資訊：中斷 75 天而未重新評估 → 擋下；完成重新評估 → 可排程且 needCxr 為 true（已完成）
  const gap = { lastDoseDate: '2026-03-01', resumeDate: '2026-05-15' };
  assert.equal(E.phasesFromLtbiRecommendation(r, '9H', { dosesAlreadyTaken: 60, interruption: gap }).errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED');
  const g2 = E.phasesFromLtbiRecommendation(r, '9H', { dosesAlreadyTaken: 60, interruption: { ...gap, reevaluatedAfterGap: true, reevaluationCxrDate: '2026-05-10' } }); assert.equal(g2.ok, true);
  const s2 = E.buildSchedule({ startDate: '2026-05-15', phases: g2, ltbiStartDate: '2026-01-01' }); assert.equal(s2.ok, true); assert.equal(s2.ltbi.needCxr, true); assert.equal(s2.ltbi.reevaluation.satisfied, true); assert.ok(s2.alerts.some((a) => a.code === 'LTBI_REEVALUATED'));
  assert.equal(E.buildSchedule({ startDate: '2026-05-20', phases: g2, ltbiStartDate: '2026-01-01' }).ok, false); // 排程開始日須等於接續日
  // 短暫中斷（有最後服藥日）→ 不需重新評估
  const g3 = E.phasesFromLtbiRecommendation(r, '9H', { dosesAlreadyTaken: 60, interruption: { lastDoseDate: '2026-03-01', resumeDate: '2026-03-10' } }); assert.equal(g3.ok, true);
  const s3 = E.buildSchedule({ startDate: '2026-03-10', phases: g3, ltbiStartDate: '2026-01-01' }); assert.equal(s3.ok, true); assert.equal(s3.ltbi.needCxr, false);
  // 重啟、轉換處方：即使已服劑次為 0 亦須中斷資訊
  for (const courseType of ['restart', 'switch']) { assert.equal(E.phasesFromLtbiRecommendation(r, '4R', { courseType }).errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED', courseType); assert.equal(E.phasesFromLtbiRecommendation(r, '4R', { courseType, interruption: { resumeDate: '2026-05-15' } }).ok, false); assert.equal(E.phasesFromLtbiRecommendation(r, '4R', { courseType, interruption: { lastDoseDate: '2026-05-10', resumeDate: '2026-05-15' } }).ok, true); }
  assert.equal(E.phasesFromLtbiRecommendation(r, '4R', { courseType: 'x' }).ok, false); assert.equal(E.phasesFromLtbiRecommendation(r, '4R').ok, true);
  // 手動（未守門）排程亦同
  assert.equal(E.buildSchedule({ startDate: '2026-05-15', ltbiManual: true, ltbiStartDate: '2026-01-01', phases: E.phasesFromLtbi('9H', 60) }).ok, false);
  assert.equal(E.buildSchedule({ startDate: '2026-05-15', ltbiManual: true, ltbiCourseType: 'restart', phases: E.phasesFromLtbi('9H') }).ok, false);
  assert.equal(E.buildSchedule({ startDate: '2026-05-15', ltbiManual: true, ltbiCourseType: 'restart', ltbiInterruption: { lastDoseDate: '2026-03-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-05-01' }, phases: E.phasesFromLtbi('9H') }).ok, true);
  // 轉換處方：完治期限不由本工具判定（TOOL），ltbiSwitch 與排程一致
  const sw = E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 200, lastDoseDate: '2026-07-19', resumeDate: '2026-07-20', patient: A, ctx: C });
  assert.equal(sw.ok, true); assert.equal(sw.schedulable, true); assert.equal(sw.deadline.applies, false); assert.equal(sw.deadline.source, 'TOOL'); assert.ok(sw.alerts.some((a) => a.code === 'SWITCH_DEADLINE' && a.source === 'TOOL' && a.detail.includes('試算表')));
  const gs = E.phasesFromLtbiRecommendation(r, '4R', { courseType: 'switch', dosesAlreadyTaken: 120 - sw.remainingDoses, interruption: { lastDoseDate: '2026-07-19', resumeDate: '2026-07-20' } }); assert.equal(gs.ok, true);
  const ss = E.buildSchedule({ startDate: '2026-07-20', phases: gs, ltbiStartDate: '2026-01-01' }); assert.equal(ss.ok, true); assert.equal(ss.valid, true); assert.equal(ss.ltbi.deadlineApplies, false); assert.equal(ss.ltbi.deadlineDate, null); assert.ok(ss.alerts.some((a) => a.code === 'LTBI_SWITCH_DEADLINE' && a.level === 'warning' && a.source === 'TOOL'));
  const swGap = E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 60, lastDoseDate: '2026-03-01', resumeDate: '2026-05-15', patient: A, ctx: C }); assert.equal(swGap.schedulable, false); assert.equal(swGap.blockedBy, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.equal(swGap.alerts[0].code, 'LTBI_CXR');
  assert.equal(E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 60, lastDoseDate: '2026-03-01', resumeDate: '2026-05-15', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-05-12', patient: A, ctx: C }).schedulable, true);
  const swU = E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 60, patient: A, ctx: C }); assert.equal(swU.schedulable, false); assert.ok(swU.alerts.some((a) => a.code === 'SWITCH_GAP_UNKNOWN' && a.level === 'warning'));
});

test('L1 fuzz：接續／轉換／排程對同一病史結論一致；凡產生 LTBI 行事曆之非全新療程皆已通過重新評估之判定', () => {
  let n = 0, blocked = 0, evented = 0;
  const r = E.recommendLtbi(A, C);
  for (let i = 0; i < 2500; i++) {
    const id = pick(['3HP', '1HP', '3HR', '4R', '6H', '9H']), info = E.LTBI_REGIMENS[id];
    const taken = 1 + Math.floor(rnd() * (info.doses - 1));
    const start = '2026-01-01', last = E.addDays(start, (taken - 1) * info.intervalDays + Math.floor(rnd() * 40));
    const resume = E.addDays(last, 1 + Math.floor(rnd() * 90));
    const giveLast = chance(0.7), reeval = chance(0.4) ? { reevaluatedAfterGap: true, reevaluationCxrDate: E.addDays(resume, -Math.floor(rnd() * 45)) } : {};
    const hist = { ...(giveLast ? { lastDoseDate: last } : {}), resumeDate: resume, ...reeval };
    const x = E.ltbiResume({ regimenId: id, startDate: start, dosesTaken: taken, ...hist, patient: A, ctx: C }), tag = JSON.stringify({ id, taken, hist });
    assert.equal(x.ok, true, tag); n++;
    const g = E.phasesFromLtbiRecommendation(r, id, { dosesAlreadyTaken: taken, interruption: { ...hist, startDate: start } });
    const s = g.ok ? E.buildSchedule({ startDate: resume, phases: g, ltbiStartDate: start }) : null;
    const ev = s && s.ok ? E.scheduleToEvents(s, {}) : null;
    if (/^reevaluate_then_/.test(x.action)) { blocked++; assert.equal(g.ok, false, tag); assert.equal(g.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED', tag); }
    else { assert.equal(g.ok, true, tag + JSON.stringify(g.errors)); assert.equal(s.ok, true, tag + JSON.stringify(s.errors)); assert.equal(s.ltbi.action, x.action, tag); assert.equal(s.valid, x.action === 'continue', tag);
      if (x.reevaluation.required !== false) assert.equal(s.ltbi.needCxr, true, tag); }
    // 無中斷資訊者一律不可排程（閘門與 buildSchedule 皆然），除非依劑次推算之最長中斷 ≤30 天
    assert.equal(E.phasesFromLtbiRecommendation(r, id, { dosesAlreadyTaken: taken }).ok, false, tag);
    const man = E.buildSchedule({ startDate: resume, ltbiManual: true, ltbiStartDate: start, phases: E.phasesFromLtbi(id, taken) });
    const maxGap = E.diffDays(E.addDays(start, (taken - 1) * info.intervalDays), resume);
    assert.equal(man.ok, maxGap <= 30, `手動排程 ${tag} maxGap=${maxGap}`);
    if (ev && ev.ok && ev.events.length) { evented++; const rv = E.ltbiReevaluation({ ...hist, startDate: start, dosesTaken: taken, regimenId: id }); assert.ok(rv.required === false || rv.satisfied, tag); }
    // 轉換處方：與接續採同一判定
    const to = pick(Object.keys(E.LTBI_REGIMENS).filter((k) => k !== id && !['6FQ', '9FQ'].includes(k)));
    const sw = E.ltbiSwitch({ fromId: id, toId: to, dosesTaken: taken, ...hist, patient: A, ctx: C });
    if (sw.ok) { const rv2 = E.ltbiReevaluation({ ...hist, courseType: 'switch' }); assert.equal(sw.schedulable, rv2.required === false || rv2.satisfied, tag);
      const gs = E.phasesFromLtbiRecommendation(r, to, { courseType: 'switch', dosesAlreadyTaken: E.LTBI_REGIMENS[to].doses - sw.remainingDoses, interruption: hist }); assert.equal(gs.ok || gs.errors[0].code === 'LTBI_ALREADY_COMPLETED', sw.schedulable || (!gs.ok && gs.errors[0].code === 'LTBI_ALREADY_COMPLETED'), tag + JSON.stringify(gs.errors)); }
  }
  assert.ok(n > 2000 && blocked > 300 && evented > 500, `${n}/${blocked}/${evented}`);
});

test('L2 已完成之處方因指標個案抗藥而無效 → 重新治療完整療程；其他完成後之不適用僅提示；通則：危險警示不與成功訊息／安心標示並存', () => {
  const r = E.ltbiResume({ regimenId: '6H', startDate: '2026-01-01', dosesTaken: 180, lastDoseDate: '2026-07-01', resumeDate: '2026-07-02', patient: { ageYears: 45, weightKg: 62 }, ctx: { ...C, indexDst: 'inh_r' } });
  assert.equal(r.action, 'retreat_full_course'); assert.deepEqual(r.retreatWith, [{ regimenId: '4R', doses: 120 }]); assert.ok(!r.alerts.some((a) => a.level === 'success')); assert.equal(r.alerts[0].code, 'LTBI_RETREAT_INDEX_RESISTANT'); assert.ok(r.alerts[0].detail.includes('10.4.4-4') && !/接續/.test(r.alerts[0].title)); assert.ok(r.actionLabel.includes('4R 120 劑次')); assert.equal(r.schedulable, false);
  for (const [id, idx, want] of [['3HP', 'rmp_r', ['6H', '9H']], ['1HP', 'mdr', ['6FQ', '9FQ']], ['4R', 'rmp_r', ['6H', '9H']], ['9H', 'mdr_fq_r', []]]) {
    const info = E.LTBI_REGIMENS[id], x = E.ltbiResume({ regimenId: id, startDate: '2026-01-01', dosesTaken: info.doses, lastDoseDate: E.addDays('2026-01-01', (info.doses - 1) * info.intervalDays), resumeDate: '2026-12-01', patient: A, ctx: { ...C, indexDst: idx } });
    assert.equal(x.action, 'retreat_full_course', id + idx); assert.deepEqual(x.retreatWith.map((t) => t.regimenId), want); assert.ok(x.retreatWith.every((t) => t.doses === E.LTBI_REGIMENS[t.regimenId].doses)); assert.ok(!x.alerts.some((a) => a.level === 'success'));
  }
  // 未提供病人資料但有指標藥敏：仍判定為需重新治療
  assert.equal(E.ltbiResume({ regimenId: '6H', startDate: '2026-01-01', dosesTaken: 180, lastDoseDate: '2026-07-01', resumeDate: '2026-07-02', ctx: { indexDst: 'inh_r' } }).action, 'retreat_full_course');
  // 完成後才輸入之 ART 類別：維持完成，僅提示檢視，不出現「不宜接續」之危險訊息
  const art = E.ltbiResume({ regimenId: '4R', startDate: '2026-01-01', dosesTaken: 120, lastDoseDate: '2026-05-01', resumeDate: '2026-07-02', patient: { ageYears: 45, weightKg: 62, hiv: { positive: true, art: 'nnrti' } }, ctx: C });
  assert.equal(art.action, 'completed'); assert.deepEqual(art.alerts.map((a) => `${a.level}:${a.code}`), ['warning:LTBI_COMPLETED_REVIEW', 'success:LTBI_COMPLETED']); assert.equal(art.reviewNeeded, true);
  const rpv = E.ltbiResume({ regimenId: '4R', startDate: '2026-01-01', dosesTaken: 120, lastDoseDate: '2026-05-01', resumeDate: '2026-07-02', patient: { ageYears: 45, weightKg: 62, hiv: { positive: true, art: 'rpv' } }, ctx: C });
  assert.equal(rpv.action, 'completed'); assert.ok(!rpv.alerts.some((a) => a.level === 'danger')); assert.ok(rpv.alerts.some((a) => a.code === 'LTBI_COMPLETED_REVIEW' && a.detail.includes('無需接續')));
  // 通則（所有匯出函式之深層檢查，見 alert-scan.mjs）
  assert.deepEqual(contradictions, {}); assert.deepEqual(unsorted, {}); assert.deepEqual(alertsWithoutRule, {});
  for (let i = 0; i < 1500; i++) { const id = pick(Object.keys(E.LTBI_REGIMENS)), info = E.LTBI_REGIMENS[id], taken = chance(0.4) ? info.doses : Math.floor(rnd() * info.doses), last = E.addDays('2026-01-01', Math.max(0, taken - 1) * info.intervalDays + Math.floor(rnd() * 200));
    const x = E.ltbiResume({ regimenId: id, startDate: '2026-01-01', dosesTaken: taken, lastDoseDate: chance(0.8) ? last : undefined, resumeDate: E.addDays(last, 1 + Math.floor(rnd() * 60)), patient: chance(0.8) ? { ageYears: pick([8, 28, 45]), weightKg: 50, sex: 'F', pregnant: chance(0.2), hiv: chance(0.3) ? { positive: true, art: pick(E.ART_VALUES) } : undefined } : undefined, ctx: { ...C, indexDst: pick(['susceptible', 'inh_r', 'rmp_r', 'mdr', 'mdr_fq_r']) } });
    if (!x.ok || !x.alerts.some((a) => a.level === 'danger')) continue;
    assert.ok(!x.alerts.some((a) => a.level === 'success'), JSON.stringify(x.alerts.map((a) => a.code))); assert.ok(!/^(continue)$/.test(x.action)); assert.ok(!/^可於完治期限內完成|^已服滿療程劑次$/.test(x.actionLabel), x.actionLabel); }
});

test('n1／n2 僅輸入 ART 類別：任何含 rifamycin 之排程／步驟皆須先指定藥物（前提，不可確認略過）；pi_ritonavir 警示與處方建議逐字相同', () => {
  for (const art of E.CLASS_ONLY_ART) {
    const p = { ...A, hiv: { positive: true, art } };
    for (const d of [{}, { site: 'cns' }, { dst: { inh: 'R', rmp: 'S' } }, { intolerant: ['Z'] }]) { const r = rec(p, d), tag = art + JSON.stringify(d);
      assert.equal(r.referral, true, tag); assert.equal(r.phases.length, 0); assert.equal(r.pendingPrecondition.kind, 'art_agent_specified'); assert.ok(r.referencePhases.length && r.referenceCode); assert.equal(r.alerts[0].code, 'HIV_ART_UNSPECIFIED');
      const g = E.phasesFromRegimen(r, 'min', { confirmedByExpert: true, acknowledgedAlerts: r.alerts.map((a) => a.code) }); assert.equal(g.ok, false); assert.ok(g.errors[0].message.includes('抗愛滋病毒藥物') && !g.errors[0].message.includes('轉介')); }
    const lr = E.recommendLtbi(p, C);
    for (const reg of lr.regimens.filter((x) => x.needsArtSpecification)) { const g = E.phasesFromLtbiRecommendation(lr, reg.id, { confirmedByExpert: true, acknowledgedAlerts: [...lr.alerts.map((a) => a.code), 'EXPERT_CONSULT_REQUIRED'] }); assert.equal(g.ok, false, art + reg.id); assert.equal(g.errors[0].code, 'LTBI_ART_UNSPECIFIED'); }
    if (art !== 'pi_or_cobi') assert.ok(lr.regimens.some((x) => x.needsArtSpecification)); else assert.ok(['3HP', '1HP', '3HR', '4R'].every((id) => !lr.regimens.find((x) => x.id === id).eligible)); // pi_or_cobi：含 rifamycin 之處方皆不適用
    { const g9 = E.phasesFromLtbiRecommendation(lr, '9H'); assert.ok(g9.ok || !g9.errors[0].alertCodes.includes('LTBI_ART_UNSPECIFIED'), art); assert.equal(E.phasesFromLtbiRecommendation(lr, '9H', { acknowledgedAlerts: ['EXPERT_CONSULT_REQUIRED'] }).ok, true, art); } // 不含 rifamycin 之處方不受此前提限制
    assert.equal(E.rechallengeSchedule({ type: 'rash', startDate: '2026-01-01', patient: p }).rifamycin, null);
    const sw = E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 30, lastDoseDate: '2026-02-01', resumeDate: '2026-02-02', patient: p, ctx: C });
    if (art === 'pi_or_cobi') { assert.equal(sw.ok, false); assert.equal(E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 4, lastDoseDate: '2026-01-08', resumeDate: '2026-01-10', patient: p, ctx: C }).action, 'switch_regimen'); continue; }
    assert.equal(sw.schedulable, false); assert.equal(sw.blockedBy, 'LTBI_ART_UNSPECIFIED');
    assert.equal(E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 4, lastDoseDate: '2026-01-08', resumeDate: '2026-01-10', patient: p, ctx: C }).action, 'specify_art_first');
  }
  const pi = { ...A, hiv: { positive: true, art: 'pi_ritonavir' } }, rr = rec(pi, {}), rc = E.rechallengeSchedule({ type: 'hepatitis', startDate: '2026-01-01', patient: pi });
  const a1 = rr.alerts.find((a) => a.code === 'HIV_PI'), a2 = rc.alerts.find((a) => a.code === 'HIV_PI'); assert.equal(a2.level, 'danger'); assert.equal(a2.title, a1.title); assert.equal(a2.detail, a1.detail);
  const dr = rc.alerts.find((a) => a.code === 'RFB_DRVC'); assert.ok(dr.title.includes('ritonavir') && !/DRV\/c|EVG\/c|Prezcobix/.test(dr.title + dr.detail));
  assert.ok(/DRV\/c/.test(E.calcDose('RFB', { ...A, hiv: { positive: true, art: 'pi_or_cobi' } }).alerts.find((a) => a.code === 'RFB_DRVC').title));
});

test('n3 腎功能不明：須依腎功能調整之藥物以「腎功能正常時之劑量」標示，排程前須確認（危險等級）', () => {
  const p = { ...A, renal: 'unknown' }, r = rec(p, {});
  const al = r.alerts.find((a) => a.code === 'RENAL_UNKNOWN'); assert.equal(al.level, 'danger'); assert.ok(al.title.includes('腎功能正常時之劑量') && al.title.includes('EMB'));
  assert.equal(r.renalAssumedNormal, true); assert.ok(r.phases[0].drugs.find((x) => x.drug === 'PZA').renalAssumedNormal); assert.ok(r.phases[0].drugs.find((x) => x.drug === 'EMB').notes.join('').includes('腎功能正常時之劑量')); assert.equal(r.phases[0].drugs.find((x) => x.drug === 'INH').renalAssumedNormal, undefined);
  assert.deepEqual(E.requiredAcknowledgements(r, {}), ['RENAL_UNKNOWN']); assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r }).ok, false);
  assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { acknowledgedAlerts: ['RENAL_UNKNOWN'] } }).ok, true);
  const a = aud(p, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: r.phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) }); assert.equal(a.verdict, 'caution'); assert.equal(codes(a).filter((c) => /RENAL_UNKNOWN/.test(c)).length, 1);
  assert.ok(!rec(A, {}).alerts.some((x) => x.code === 'RENAL_UNKNOWN'));
});

test('n4／n6／n12 類固醇於所有結果型態；兒童 Hr-TB＋HIV 為 9–12 個月；兩種藥物之表列處方＋療程下限 → 轉介', () => {
  const steroid = (r) => r.adjuncts.find((a) => a.id === 'steroid');
  for (const [p, d, why] of [[A, { site: 'cns', dst: { rmp: 'R' } }, 'MDR 轉介'], [A, { site: 'cns', dst: { inh: 'R', rmp: 'S', emb: 'R' }, hrIdentifiedAfterStart: true }, '待檢驗'], [{ ...A, hiv: { positive: true, art: 'bic' } }, { site: 'cns' }, 'ART 檢視'], [{ ...A, hiv: { positive: true, art: 'insti' } }, { site: 'pericardial' }, '待指定 ART'], [{ ageYears: 6, weightKg: 20 }, { site: 'cns', intolerant: ['Z'] }, '兒童無 PZA']]) {
    const r = rec(p, d); assert.equal(r.referral, true, why); assert.ok(steroid(r), `${why}：缺類固醇`); assert.ok(steroid(r).reasons.join('').length > 0);
  }
  assert.ok(steroid(rec(A, { site: 'cns' }))); assert.equal(steroid(rec(A, {})), undefined);
  const k = rec({ ageYears: 8, weightKg: 26, hiv: { positive: true, art: 'dtg' } }, { dst: { inh: 'R', rmp: 'S' }, rmpMolecular: 'sensitive' });
  assert.deepEqual(k.totalMonths, { min: 9, max: 12 }); assert.ok(k.durationFloor.reasons.some((x) => x.reason.includes('表 8-1')));
  assert.deepEqual(rec({ ...A, hiv: { positive: true, art: 'dtg' } }, { dst: { inh: 'R', rmp: 'S' } }).totalMonths, { min: 9, max: 9 });
  // n12
  for (const [p, d] of [[A, { site: 'cns', intolerant: ['Z'], dst: { inh: 'S', rmp: 'S' } }], [{ ...A, hiv: { positive: true, art: 'dtg' } }, { site: 'cns', dst: { inh: 'S', rmp: 'S', pza: 'R' } }]]) {
    const r = rec(p, d); assert.equal(r.referral, true); assert.equal(r.twoDrugRowWithFloor, true); assert.equal(r.phases.length, 0); assert.ok(r.referenceCode.includes('HR')); assert.ok(r.summary.includes('兩種必要藥物')); assert.equal(E.buildSchedule({ startDate: '2026-01-05', regimen: r, selection: { confirmedByExpert: true } }).ok, false);
  }
  const noFloor = rec(A, { intolerant: ['Z'], dst: { inh: 'S', rmp: 'S' } }); assert.equal(noFloor.referral, false); assert.equal(noFloor.totalMonths.min, 9);
  const three = rec(A, { site: 'cns', intolerant: ['Z'] }); assert.equal(three.referral, false); assert.ok(three.totalMonths.min >= 12); // DST 未知：H、R、E 三種藥，仍可延長並需專家確認
  let n = 0; for (let i = 0; i < 3000; i++) { const p = { ageYears: pick([8, 30, 70]), weightKg: pick([26, 55, 70]), hiv: chance(0.3) ? { positive: true, art: pick(['dtg', 'ral', 'rpv']) } : undefined }, d = { site: pick(['pulmonary', 'cns', 'bone_joint', 'miliary']), dst: chance(0.5) ? { inh: 'S', rmp: 'S' } : {}, intolerant: chance(0.6) ? [pick(['Z', 'E', 'H'])] : [], cavitaryOrExtensive: chance(0.2) };
    const r = rec(p, d); if (!r.ok || r.referral || !['hr_tb', 'intolerance'].includes(r.category)) continue; n++;
    if (r.phases.some((ph) => ph.extendedForFloor)) assert.ok(E.prescribableCoreCount(r.phases[0]) >= 3, JSON.stringify({ p, d, code: r.regimenCode })); }
  assert.ok(n > 300, String(n));
});

test('n5 efavirenz：僅陳述 9.6 與表 9-1 註一之內容', () => {
  const lr = E.recommendLtbi({ ...A, hiv: { positive: true, art: 'efv' } }, C);
  for (const id of ['3HP', '1HP']) { const g = lr.regimens.find((x) => x.id === id); assert.equal(g.eligible, true); const t = g.cautions.join(''); assert.ok(t.includes('EFV（600 mg）') && t.includes('臺灣藥品市場已無 efavirenz') && t.includes(id === '3HP' ? '單組臨床試驗' : '藥物動力學研究'), id + t); }
  assert.ok(lr.regimens.find((x) => x.id === '4R').artUnlisted);
  const nn = E.recommendLtbi({ ...A, hiv: { positive: true, art: 'nnrti' } }, C).regimens.find((x) => x.id === '3HP').cautions.join(''); assert.ok(!/EFV 可併用/.test(nn) && nn.includes('國內已無此藥'));
});

test('n7 LTBI 審核之 pyridoxine：與處方建議共用判定', () => {
  const al = (p, id, extra = {}) => E.auditLtbiPrescription(p, C, { regimenId: id, items: id === '4R' ? [{ code: 'RMP', doseMg: 600 }] : [{ code: 'INH', doseMg: 300 }], plannedDoses: E.LTBI_REGIMENS[id].doses, ...extra });
  const preg = { ageYears: 30, weightKg: 60, sex: 'F', pregnant: true }, bf = { ageYears: 30, weightKg: 60, sex: 'F', breastfeeding: true }, dm = { ...A, conditions: { diabetes: true } };
  for (const [p, lvl] of [[preg, 'warning'], [bf, 'info'], [dm, 'warning']]) {
    const miss = al(p, '9H', { pyridoxine: false }).findings.find((f) => f.code === 'B6_MISSING'); assert.equal(miss.level, lvl); assert.ok(miss.cite.ref.includes('10.2.4'));
    assert.ok(codes(al(p, '9H')).includes('B6_CHECK')); assert.ok(!codes(al(p, '9H', { pyridoxine: true })).some((c) => /^B6_/.test(c))); assert.ok(!codes(al(p, '4R', { pyridoxine: false })).some((c) => /^B6_/.test(c)));
    assert.ok(E.recommendLtbi(p, C).adjuncts.some((a) => a.id === 'pyridoxine'));
  }
  assert.ok(!codes(al(A, '9H', { pyridoxine: false })).some((c) => /^B6_/.test(c))); assert.equal(al(A, '9H').verdict, 'pass'); assert.equal(E.ltbiPyridoxine(null), null);
});

test('n8／n9 ltbiReevaluation 之合理性檢核；未提供病人資料之接續結果標示未檢核', () => {
  const base = { startDate: '2026-01-01', dosesTaken: 60, regimenId: '9H', resumeDate: '2026-05-15' };
  const early = E.ltbiReevaluation({ ...base, reevaluatedAfterGap: true, reevaluationCxrDate: '2026-02-01' }); assert.equal(early.required, 'unknown'); assert.equal(early.satisfied, false); assert.equal(early.maxGapDays, 75); assert.ok(early.message.includes('最早可能最後服藥日（2026-03-01）'));
  assert.equal(E.ltbiReevaluation({ ...base, reevaluatedAfterGap: true, reevaluationCxrDate: '2026-05-01' }).satisfied, true);
  assert.equal(E.ltbiReevaluation({ ...base, resumeDate: '2026-03-20' }).required, false); // 最長可能中斷 19 天
  const imp = E.ltbiReevaluation({ startDate: '2026-01-05', dosesTaken: 120, regimenId: '9H', resumeDate: '2026-03-30' }); assert.equal(imp.errors[0].code, 'IMPLAUSIBLE_INPUT');
  assert.equal(E.ltbiReevaluation({ startDate: '2026-01-05', dosesTaken: 20, regimenId: '9H', lastDoseDate: '2026-01-10', resumeDate: '2026-03-30' }).errors[0].code, 'IMPLAUSIBLE_INPUT');
  assert.equal(E.ltbiResume({ regimenId: '9H', startDate: '2026-01-05', dosesTaken: 120, resumeDate: '2026-03-30' }).ok, false);
  assert.ok(E.ltbiReevaluation({ lastDoseDate: '2026-02-09', resumeDate: '2026-03-12' }).message.includes('三項皆已完成'));
  const u = E.ltbiResume({ regimenId: '9H', startDate: '2026-01-05', dosesTaken: 20, lastDoseDate: '2026-03-01', resumeDate: '2026-03-10' });
  assert.equal(u.action, 'continue'); assert.equal(u.eligibilityChecked, false); assert.ok(u.alerts.some((a) => a.code === 'RESUME_UNCHECKED')); assert.ok(!u.alerts.some((a) => a.level === 'success'));
  const done = E.ltbiResume({ regimenId: '4R', startDate: '2026-01-01', dosesTaken: 120, lastDoseDate: '2026-05-01', resumeDate: '2026-05-02' }); assert.ok(!done.alerts.some((a) => a.level === 'success') && done.alerts.some((a) => a.code === 'RESUME_UNCHECKED'));
  assert.ok(E.ltbiResume({ regimenId: '4R', startDate: '2026-01-01', dosesTaken: 120, lastDoseDate: '2026-05-01', resumeDate: '2026-05-02', patient: A, ctx: C }).alerts.some((a) => a.level === 'success'));
});

test('n10 過時文字與識別字外洩：使用者可見文字不含程式識別字（所有匯出函式與規則目錄）', () => {
  assert.deepEqual(leaks, {});
  const hd = { ageYears: 50, weightKg: 60, renal: 'hemodialysis' }, lr = E.recommendLtbi(hd, { ...C, indexDst: 'mdr' });
  const fr = lr.alerts.find((a) => a.code === 'LTBI_FQ_RENAL'); assert.equal(fr.level, 'warning'); assert.equal(fr.referenceOnly, true); assert.ok(fr.detail.includes('僅供參考、不提供排程') && !fr.detail.includes('本工具依該通則列出每週 3 次之劑量'));
  assert.ok(lr.recommendedIds.includes('9FQ')); assert.ok(!lr.alerts.some((a) => a.level === 'danger')); assert.equal(E.phasesFromLtbiRecommendation(lr, '9FQ', { confirmedByExpert: true }).ok, true);
  assert.equal(E.calcDose('LFX', hd, { indication: 'ltbi' }).alerts.find((a) => a.code === 'LTBI_FQ_RENAL').level, 'danger'); // 藥物層級仍為危險（若執意使用 LFX）
  const pend = rec({ ageYears: 50, weightKg: 65 }, { dst: { inh: 'R', rmp: 'S', emb: 'R' }, hrIdentifiedAfterStart: true }), g = E.phasesFromRegimen(pend);
  assert.ok(g.errors[0].message.includes('最新的痰檢體') && !g.errors[0].message.includes('需轉介／專家個別化'));
  const sw = E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-05', dosesTaken: 4, lastDoseDate: '2026-01-26', resumeDate: '2026-02-02', patient: { ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, ctx: C }); assert.ok(!/ltbiSwitch/.test(sw.actionLabel) && sw.actionLabel.includes('處方轉換'));
});

test('n11 分次給藥之每日總量不超過每日最大劑量（兒童 LFX、LZD）；所有藥物之 dailyTotalMg ≤ 每日上限', () => {
  const big = { ageYears: 4, weightKg: 38, weightConfirmed: true };
  const l = E.calcDose('LFX', big); assert.equal(l.frequency, 'bid'); assert.equal(l.doseMg, 375); assert.equal(l.dailyTotalMg, 750); assert.equal(l.maxDailyMg, 750); assert.ok(l.notes.join('').includes('較保守之解讀'));
  assert.equal(E.checkDoseAgainstRange('LFX', 500, big, {}, 'bid').status, 'over_max'); assert.notEqual(E.checkDoseAgainstRange('LFX', 375, big, {}, 'bid').status, 'over_max');
  const z = E.calcDose('LZD', { ageYears: 10, weightKg: 70, weightConfirmed: true }); assert.equal(z.frequency, 'bid'); assert.equal(z.doseMg, 300); assert.equal(z.dailyTotalMg, 600);
  assert.equal(E.checkDoseAgainstRange('LZD', 600, { ageYears: 10, weightKg: 70 }, {}, 'bid').status, 'over_max');
  assert.equal(E.calcDose('LZD', { ageYears: 13, weightKg: 70 }).doseMg, 600); assert.equal(E.calcDose('LFX', { ageYears: 3, weightKg: 14 }).dailyTotalMg, 250);
  const DAILY_MAX = { INH: 300, RMP: 600, RFB: 300, EMB: 1600, PZA: 2000, LFX: 1000, MFX: 400, LZD: 600, SM: 1000, KM: 1000, AMK: 1000, CS: 1000, TBN: 1000, PAS: 12000 };
  for (let i = 0; i < 4000; i++) { const kid = chance(0.6), age = kid ? Math.floor(rnd() * 18 * 4) / 4 : pick([20, 50, 80]); const p = { ageYears: age, weightKg: kid ? Math.max(3, Math.round((3 + age * 3 + rnd() * 60) * 10) / 10) : pick([30, 45, 60, 90, 130]), weightConfirmed: true, renal: pick(['normal', 'ccr_lt30', 'unknown']) };
    for (const d of Object.keys(DAILY_MAX)) for (const ctx of [{}, ...(d === 'LFX' || d === 'MFX' ? [{ indication: 'ltbi' }] : [])]) { const c = E.calcDose(d, p, ctx); if (!c.ok || c.doseMg == null) continue;
      assert.ok(c.dailyTotalMg <= DAILY_MAX[d], `${d} ${JSON.stringify(p)} 每日 ${c.dailyTotalMg} mg > ${DAILY_MAX[d]}`); if (c.maxDailyMg != null) assert.ok(c.dailyTotalMg <= c.maxDailyMg, d);
      if (p.ageYears < 18 && E.DRUGS[d].peds && Number.isFinite(E.DRUGS[d].peds.max) && !ctx.indication) assert.ok(c.dailyTotalMg <= E.DRUGS[d].peds.max, `${d} 兒童每日 ${c.dailyTotalMg} > ${E.DRUGS[d].peds.max} ${JSON.stringify(p)}`); } }
});

test('追加 審核發現去重：病人層級之警示只列一次；轉述發現不與專屬發現重複；複方成分之文字與分級一致', () => {
  const a = aud({ ageYears: 3, weightKg: 45, weightConfirmed: true }, {}, { phaseId: 'intensive', items: [{ code: 'RHZ-DT', tablets: 4 }] });
  const w = a.findings.filter((f) => f.code === 'DRUG_ALERT_WEIGHT_EXTREME_FOR_AGE'); assert.equal(w.length, 1); assert.equal(w[0].drug, null); assert.ok(w[0].detail.includes('INH') && w[0].detail.includes('PZA'));
  const preg = { ageYears: 30, weightKg: 60, sex: 'F', pregnant: true };
  const l = E.auditLtbiPrescription(preg, { ...C, indexDst: 'mdr' }, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 750 }], plannedDoses: 270 });
  assert.deepEqual(l.findings.filter((f) => /FQ_PREG/.test(f.code)).map((f) => f.code), ['LTBI_FQ_PREG']);
  const mg = { ageYears: 30, weightKg: 60, sex: 'F', pregnant: true, conditions: { myastheniaGravis: true } }, d = { dst: { inh: 'R', rmp: 'S' } };
  const m = aud(mg, d, { plannedTotalMonths: 6, items: rec(mg, d).phases[0].drugs.filter((x) => x.role === 'core').map(E.rxItemFromDose) });
  const lf = m.findings.filter((f) => f.drug === 'LFX' && /^DRUG_ALERT_/.test(f.code)); assert.equal(lf.length, 1); assert.deepEqual([...lf[0].alertCodes].sort(), ['FQ_MYASTHENIA', 'FQ_PREGNANCY']); assert.ok(!m.findings.some((f) => /^REC_ALERT_FQ_/.test(f.code)));
  const akt = aud({ ageYears: 40, weightKg: 80, sex: 'M' }, {}, { phaseId: 'intensive', plannedTotalMonths: 6, items: [{ code: 'AKT-4', tablets: 4 }] });
  const note = akt.findings.find((f) => f.code === 'FDC_BAND_NOTE'), low = akt.findings.find((f) => f.code === 'FDC_COMPONENT_LOW');
  assert.ok(/isoniazid 300 mg（3\.8 mg\/kg）——換算低於 mg\/kg 範圍，但已達單方每日上限 300 mg，故可接受/.test(note.detail) && /rifampicin 600 mg.*已達單方每日上限 600 mg/.test(note.detail) && !/ethambutol/.test(note.detail) && !/不一致/.test(note.detail));
  assert.ok(/ethambutol 1100 mg.*低於範圍且未達單方每日上限/.test(low.detail));
  // fuzz：同一審核中，同一（規則、藥物、代碼）不重複；每一藥物至多一項轉述發現；轉述發現不與涵蓋它之專屬發現並存
  for (let i = 0; i < 2500; i++) {
    const kid = chance(0.4), age = kid ? Math.floor(rnd() * 18) : pick([20, 40, 70]); const p = { ageYears: age, weightKg: kid ? Math.max(3, Math.round(3 + age * 3 + rnd() * 30)) : pick([32, 45, 60, 80, 95]), weightConfirmed: true, sex: pick(['M', 'F']), renal: pick(['normal', 'ccr_lt30', 'hemodialysis', 'unknown']), hiv: chance(0.3) ? { positive: true, art: pick(E.ART_VALUES) } : undefined, conditions: { myastheniaGravis: chance(0.2), epilepsy: chance(0.2), anticoagulant: chance(0.2) } };
    if (p.sex === 'F' && age > 15 && age < 45 && chance(0.3)) p.pregnant = true;
    const items = [...new Set([pick(Object.keys(E.DRUGS)), pick(Object.keys(E.DRUGS)), 'INH', 'RMP', pick(['LFX', 'EMB', 'PZA'])])].filter((x) => x !== 'RPT').map((x) => ({ code: x, doseMg: E.calcDose(x, p).doseMg || 300 })); if (chance(0.3)) items.push({ code: pick(Object.keys(E.FDC_PRODUCTS)), tablets: pick([2, 3, 4]) });
    const all = [aud(p, { site: pick(['pulmonary', 'cns']), dst: chance(0.5) ? {} : { inh: pick(['R', 'S']), rmp: pick(['S', 'U']) } }, { items, pyridoxine: pick([true, false, undefined]) }), ...Object.keys(E.LTBI_REGIMENS).map((id) => E.auditLtbiPrescription(p, { ...C, indexDst: pick(['susceptible', 'mdr']) }, { regimenId: id, items: [{ code: pick(['INH', 'RMP', 'LFX', 'MFX']), doseMg: 300 }] }))];
    for (const r of all) { if (!r.ok) continue; const seen = new Set(), relay = new Map();
      for (const f of r.findings) { const k = `${f.ruleId}|${f.drug || f.product || ''}|${f.code}`; assert.ok(!seen.has(k) || !f.ruleId, `重複之發現 ${k}: ${JSON.stringify(p)}`); seen.add(k);
        if (/^DRUG_ALERT_/.test(f.code)) { const dk = f.drug || '(patient)' + f.code; assert.ok(!relay.has(dk), `同一藥物多項 DRUG_ALERT: ${dk}`); relay.set(dk, 1); } }
      for (const f of r.findings) { const u = /^(REC_ALERT_|DRUG_ALERT_)(.+)$/.exec(f.code); if (!u) continue; assert.ok(!r.findings.some((q) => q !== f && q.code === u[2] && q.level !== 'info'), `${f.code} 與專屬發現 ${u[2]} 並存`); if (f.code.startsWith('REC_ALERT_')) assert.ok(!r.findings.some((q) => /^DRUG_ALERT_/.test(q.code) && (q.alertCodes || []).includes(u[2])), `${f.code} 與 DRUG_ALERT 並存`); } }
  }
});
