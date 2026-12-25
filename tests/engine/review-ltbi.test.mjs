// 第二～五批審查（LTBI／排程／ICS／中斷／不良反應／審核介面）之回歸測試；輸入取自審查者腳本。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { assertClean, assertTrace } from './helpers.mjs';

const ok = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const mdr = { ...ok, indexDst: 'mdr' };
const reg = (r, id) => r.regimens.find((x) => x.id === id);
const lt = (p, c) => { const r = E.recommendLtbi(p, c); assertClean(r); assertTrace(r); return r; };
const al = (p, c, rx) => { const r = E.auditLtbiPrescription(p, c, rx); assertClean(r); if (r.ok) assertTrace(r); return r; };
const codes = (r) => r.findings.map((f) => f.code);

test('L1/L18 6FQ/9FQ 兒童 LFX/MFX：落在 15–20／10–15 mg/kg，警示不遺失，審核以範圍檢核', () => {
  const r = lt({ ageYears: 1, weightKg: 6 }, mdr);
  const l = reg(r, '9FQ').drugs[0];
  assert.equal(l.doseMg, 100); assert.ok(l.doseMg / 6 >= 15 && l.doseMg / 6 <= 20);
  assert.ok(l.notes.some((n) => n.includes('調劑'))); assert.equal(l.tablets, null);
  for (let w = 3; w <= 60; w += 0.5) for (const age of [1, 4, 6, 12, 17]) {
    const x = lt({ ageYears: age, weightKg: w, weightConfirmed: true }, mdr); const g = reg(x, '9FQ');
    for (const [d, lo, hi, max] of [[g.drugs[0], 15, 20, 750], [g.altDrug, 10, 15, 400]]) {
      const v = d.doseMg / w;
      assert.ok(d.doseMg <= max);
      if (!(v >= lo - 0.05 && v <= hi + 0.05) && d.doseMg < max) { assert.ok(d.individualize || d.inRange === false, `${d.drug} ${age}y ${w}kg ${d.doseMg}`); assert.ok(d.alerts.length > 0); assert.equal(g.individualize, d === g.drugs[0] ? true : g.individualize); }
    }
  }
  assert.equal(reg(lt({ ageYears: 6, weightKg: 20 }, mdr), '9FQ').drugs[0].doseMg, 375);
  assert.equal(reg(lt({ ageYears: 6, weightKg: 20 }, mdr), '9FQ').altDrug.doseMg, 250);
  assert.equal(al({ ageYears: 1, weightKg: 6 }, mdr, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 250 }] }).verdict, 'fail');
  assert.equal(al({ ageYears: 1, weightKg: 6 }, mdr, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 100 }] }).verdict, 'pass');
  assert.equal(al({ ageYears: 6, weightKg: 20 }, mdr, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 250 }] }).verdict, 'fail'); // 12.5 mg/kg
  assert.equal(al({ ageYears: 6, weightKg: 20 }, mdr, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 300 }] }).verdict, 'pass'); // 範圍內但非工具建議值
});

test('L2 ART 逐藥判定（表 9-1、9.6）', () => {
  const p = (art) => ({ ageYears: 35, weightKg: 60, hiv: { positive: true, art } });
  const el = (art) => lt(p(art), ok).regimens.filter((x) => x.eligible).map((x) => x.id);
  assert.deepEqual(el('rpv'), ['6H', '9H']); assert.deepEqual(el('dor'), ['6H', '9H']); assert.deepEqual(el('etr'), ['6H', '9H']);
  assert.deepEqual(el('bic'), ['3HP', '1HP', '6H', '9H']); // rifampin 不建議；rifapentine 資料有限
  assert.deepEqual(el('ral'), ['3HP', '3HR', '4R', '6H', '9H']); // 1HP（每日 RPT）不建議
  assert.deepEqual(el('dtg'), ['3HP', '1HP', '3HR', '4R', '6H', '9H']);
  assert.deepEqual(el('drv_cobi'), ['6H', '9H']); assert.deepEqual(el('evg_cobi'), ['6H', '9H']);
  assert.ok(reg(lt(p('dtg'), ok), '4R').cautions.some((c) => c.includes('50 mg BID')));
  for (const art of ['nnrti', 'insti', 'other']) {
    const r = lt(p(art), ok);
    assert.ok(!r.recommendedIds.some((id) => ['3HP', '1HP', '3HR', '4R'].includes(id)), art);
    assert.ok(r.alerts.some((a) => a.code === 'LTBI_ART_UNSPECIFIED' && a.level === 'danger')); assert.equal(reg(r, '4R').needsArtSpecification, true);
    assert.deepEqual(r.recommendedIds, ['6H', '9H']);
  }
  // 活動性結核病：不能與 rifampin 併用之藥物
  for (const art of ['rpv', 'dor', 'etr', 'bic']) {
    const t = E.recommendTbRegimen(p(art), {});
    assert.equal(t.expertConsult, true); // 第四輪決定：不列 rifampin——RPV/DOR/ETR 改 rifabutin；BIC 不輸出處方
    assert.ok(!t.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RMP')));
    if (art === 'bic') { assert.equal(t.referral, true); assert.ok(t.alerts.some((a) => a.code === 'HIV_ART_NO_RIFAMYCIN' && a.level === 'danger')); }
    else assert.ok(t.alerts.some((a) => a.code === 'HIV_ART_AGENT') && t.phases[0].drugs.some((x) => x.drug === 'RFB'));
  }
  assert.ok(E.recommendTbRegimen(p('dtg'), {}).alerts.some((a) => a.code === 'HIV_INSTI'));
  assert.equal(E.artRifamycin('ral', 'hp1').status, 'no'); assert.equal(E.artRifamycin('none', 'rmp').status, 'ok');
});

test('L3/L4 IGRA 陰性與 TST 不可無條件下結論', () => {
  assert.equal(E.igraInterpret({ result: 'negative' }).action, 'needs_input');
  assert.equal(E.igraInterpret({ result: 'negative', ageYears: 3, weeksSinceExposureEnd: 1 }).action, 'window_prophylaxis_retest');
  assert.equal(E.igraInterpret({ result: 'negative', ageYears: 20, weeksSinceExposureEnd: 4 }).action, 'retest_after_8_weeks');
  assert.equal(E.igraInterpret({ result: 'negative', ageYears: 20, weeksSinceExposureEnd: 8 }).action, 'no_treatment');
  const t = E.tstInterpret({ indurationMm: 7 }); assert.equal(t.ok, false); assert.equal(t.errors[0].code, 'NEEDS_INPUT');
});

test('L5 未排除活動性結核病之 LTBI 處方：不符合', () => {
  const a = al({ ageYears: 40, weightKg: 60 }, { indexDst: 'susceptible' }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }] });
  assert.equal(a.verdict, 'fail'); assert.equal(a.findings[0].code, 'ACTIVE_TB_NOT_EXCLUDED'); assert.equal(a.findings[0].level, 'danger');
});

test('L7/S5 LTBI 排程：完治期限與 >1 個月胸部 X 光；無效排程不匯出提醒', () => {
  { const blocked = E.buildSchedule({ startDate: '2026-01-05', ltbiManual: true, phases: E.phasesFromLtbi('3HP'), interruptions: [{ from: '2026-01-20', to: '2026-03-25' }] }); assert.equal(blocked.ok, false); assert.equal(blocked.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.equal(E.scheduleToEvents(blocked).ok, false); } // 第十輪 M1：排程內之中斷 >1 個月須有該次中斷後之重新評估紀錄
  const s = E.buildSchedule({ startDate: '2026-01-05', ltbiManual: true, phases: E.phasesFromLtbi('3HP'), interruptions: [{ from: '2026-01-20', to: '2026-03-25', reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-20' } }] });
  assert.equal(s.mode, 'ltbi'); assert.equal(s.valid, false); assert.equal(s.ltbi.valid, false); assert.equal(s.ltbi.action, 'restart'); assert.equal(s.ltbi.deadlineDate, E.addDays('2026-01-05', 119)); assert.equal(s.ltbi.needCxr, true);
  assert.ok(s.alerts.some((a) => a.code === 'LTBI_SCHEDULE_INVALID' && a.level === 'danger')); assert.ok(s.alerts.some((a) => a.code === 'LTBI_REEVALUATED')); assert.equal(s.ltbi.reevaluations.length, 1);
  assert.ok(!JSON.stringify(s.alerts).includes('失落')); assert.ok(!/assessInterruption|ltbiResume/.test(JSON.stringify(s.alerts)));
  const ev = E.scheduleToEvents(s); assert.equal(ev.ok, false); assert.equal(ev.errors[0].code, 'LTBI_SCHEDULE_INVALID'); assert.deepEqual(ev.events, []);
  const good = E.buildSchedule({ startDate: '2026-01-05', ltbiManual: true, phases: E.phasesFromLtbi('3HP'), interruptions: [{ from: '2026-01-12', to: '2026-01-12' }] });
  assert.equal(good.valid, true); assert.equal(good.ltbi.needCxr, false); assert.equal(E.scheduleToEvents(good).ok, true);
  // 與 ltbiResume 一致
  const start = '2026-01-05';
  const r = E.ltbiResume({ regimenId: '3HP', startDate: start, dosesTaken: 3, lastDoseDate: '2026-01-19', resumeDate: '2026-03-30' });
  assert.equal(r.action, 'reevaluate_then_restart'); assert.equal(r.needCxr, true); assert.equal(r.deadlineDate, s.ltbi.deadlineDate);
  // 開始即中斷：期限自第一個實際服藥日起算
  const late = E.buildSchedule({ startDate: '2026-01-01', ltbiManual: true, phases: E.phasesFromLtbi('1HP'), interruptions: [{ from: '2026-01-01', to: '2026-01-10' }] });
  assert.equal(late.ltbi.originalStartDate, '2026-01-11'); assert.equal(late.ltbi.deadlineDate, E.addDays('2026-01-11', 39));
  const tb = E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'a', doses: 60 }] });
  assert.equal(tb.mode, 'tb'); assert.equal(tb.valid, true); assert.equal(tb.ltbi, null);
  assert.equal(E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'a', doses: 60 }], interruptions: [{ from: '2026-01-10', to: '2026-03-20' }] }).valid, false);
});

test('L8/L24 ltbiResume：劑次與日期合理性、逾期完成', () => {
  const start = '2024-02-20';
  const imp = E.ltbiResume({ regimenId: '1HP', startDate: start, dosesTaken: 20, lastDoseDate: E.addDays(start, 2), resumeDate: E.addDays(start, 3) });
  assert.equal(imp.ok, false); assert.equal(imp.errors[0].code, 'IMPLAUSIBLE_INPUT');
  const late = E.ltbiResume({ regimenId: '3HP', startDate: start, dosesTaken: 12, lastDoseDate: E.addDays(start, 300), resumeDate: E.addDays(start, 300) });
  assert.equal(late.action, 'completed'); assert.equal(late.withinDeadline, false); assert.ok(late.alerts.some((a) => a.code === 'LTBI_COMPLETED_LATE' && a.level === 'danger'));
  assert.ok(late.trace.some((t) => t.ruleId === 'LTBI-RESUME-COMPLETED') && !late.trace.some((t) => t.ruleId === 'LTBI-RESUME-CONTINUE'));
  const fine = E.ltbiResume({ regimenId: '3HP', startDate: start, dosesTaken: 12, lastDoseDate: E.addDays(start, 77), resumeDate: E.addDays(start, 80) });
  assert.equal(fine.withinDeadline, true);
});

test('L9 phasesFromLtbi 已服滿無剩餘階段；L16 完治後追蹤採曆年', () => {
  assert.deepEqual(E.phasesFromLtbi('3HP', 12), []);
  const f = E.buildFollowUps({ startDate: '2026-12-01', endDate: '2027-05-29' });
  assert.deepEqual(f.events.filter((e) => e.type === 'post').map((e) => e.date), ['2027-11-29', '2028-05-29', '2029-05-29', '2030-05-29']);
  assert.equal(E.addMonths('2024-02-29', 12), '2025-02-28'); assert.equal(E.addMonths('2026-08-31', 6), '2027-02-28'); assert.equal(E.addMonths('x', 1), null);
});

test('L10/S1 ICS：UID 穩定、SEQUENCE/LAST-MODIFIED；隱私模式不洩漏', () => {
  const ph = [{ id: 'intensive', label: '加強期', doses: 60 }, { id: 'continuation', label: '持續期', doses: 120 }];
  const a = E.buildSchedule({ startDate: '2026-01-01', phases: ph });
  const b = E.buildSchedule({ startDate: '2026-01-01', phases: ph, interruptions: [{ from: '2026-02-01', to: '2026-02-05' }] });
  const ia = E.buildIcs({ events: E.scheduleToEvents(a).events, now: '2026-01-01T00:00:00Z' });
  const ib = E.buildIcs({ events: E.scheduleToEvents(b).events, now: '2026-02-06T00:00:00Z' });
  const pa = E.parseIcs(ia.ics), pb = E.parseIcs(ib.ics);
  assert.deepEqual(pa.map((e) => e.uid), pb.map((e) => e.uid)); // 加入中斷日後 UID 不變 → 取代原系列
  assert.ok(pb[0].sequence > pa[0].sequence); assert.ok(ia.ics.includes('LAST-MODIFIED:20260101T000000Z'));
  assert.deepEqual(E.expandEventDates(pb[0]), b.phases[0].doseDates);
  // 隱私模式
  const hp = E.buildSchedule({ startDate: '2026-01-01', ltbiManual: true, phases: E.phasesFromLtbi('3HP') });
  const tbEv = E.scheduleToEvents(b, { discreet: true, phaseDetails: { intensive: 'INH 300 mg' }, extraWeekdayReminders: [{ label: 'EMB、PZA', weekdays: [1, 3, 5] }] }).events;
  const fu = E.followUpsToEvents(E.buildFollowUps({ schedule: b, embEndDate: '2026-03-01', positiveAtBaseline: true }), { discreet: true }).events;
  const fuL = E.followUpsToEvents(E.buildFollowUps({ startDate: '2026-01-01', endDate: hp.endDate, ltbiRegimenId: '9FQ' }), { discreet: true }).events;
  for (const events of [[...tbEv, ...fu], [...E.scheduleToEvents(hp, { discreet: true }).events, ...fuL]]) {
    const out = E.buildIcs({ events });
    assert.equal(out.discreet, true);
    assert.ok(!/TB|tbdrug|結核|LTBI|INH|RMP|PZA|EMB|RPT|3HP|9FQ|isoniazid|rifa|痰|X 光|心電圖|肝功能|Guideline/i.test(out.ics), out.ics.match(/.*(TB|tbdrug|結核|LTBI|INH|RMP|PZA|EMB|RPT|3HP|9FQ|isoniazid|rifa|痰|X 光|心電圖|肝功能|Guideline).*/i)?.[0]);
    assert.ok(out.ics.includes('PRODID:-//Calendar//Reminders//ZH-TW')); assert.equal(out.filename, 'reminders.ics');
  }
  assert.ok(E.buildIcs({ events: E.scheduleToEvents(a).events }).ics.includes('@tbdrug'));
});

test('L11/L17/S6 中斷評估：14 天為 ATS 數值；ATS 內容標示未經逐字對照', () => {
  const i = E.assessInterruption({ phase: 'intensive', consecutiveDays: 20, dosesTakenInPhase: 30, dosesPlannedInPhase: 60, rpoB: 'sensitive' });
  assert.equal(i.action, 'continue'); assert.deepEqual(i.requiredTests, []); assert.equal(i.supplementary.requiredTests.length, 1);
  assert.equal(i.supplementary.verification, 'unverified_against_source'); assert.equal(i.supplementary.notice, E.ATS_NOTICE); assert.ok(E.ATS_NOTICE.includes('未能逐字對照原文') && E.ATS_NOTICE.includes('10.1093/cid/ciw376'));
  assert.equal(i.supplementary.reference.doi, '10.1093/cid/ciw376'); assert.equal(i.supplementary.cite.external, true);
  assert.ok(i.alerts.find((a) => a.source === 'ATS').detail.startsWith(E.ATS_NOTICE));
  for (const r of E.RULE_LIST.filter((x) => x.source === 'ATS' && x.domain !== 'drtb')) { assert.equal(r.cite.external, true); assert.equal(r.cite.verification, 'unverified_against_source'); assert.ok(r.cite.ref.includes('未能逐字對照原文')); }
  assert.equal(E.RULES['FDC-WHO-25KG'].cite.external, true); assert.equal(E.RULES['TB-STD-NEW'].cite.external, undefined);
  const early = E.assessInterruption({ phase: 'intensive', consecutiveDays: 70, dosesTakenInPhase: 20, dosesPlannedInPhase: 60, daysTreatedBefore: 20 });
  assert.equal(early.action, 'restart'); assert.ok(early.alerts.some((a) => a.code === 'INT_LTFU_EARLY' && a.level === 'danger'));
});

test('L12 LTBI 之 LFX 於腎功能不全：不改頻率、標示個別化', () => {
  const x = lt({ ageYears: 40, weightKg: 60, renal: 'hemodialysis' }, mdr);
  const g = reg(x, '9FQ'); const l = g.altDrug; // R14：MFX 不需因腎功能調整 → 為主要選項；LFX 為需個別化之替代
  assert.equal(g.drugs[0].drug, 'MFX'); assert.equal(g.drugs[0].doseMg, 400); assert.equal(g.individualize, false); assert.equal(g.primaryFq, 'MFX');
  assert.equal(l.drug, 'LFX'); assert.equal(l.frequency, 'tiw'); assert.equal(l.doseMg, 750); assert.equal(l.individualize, true); // 第四輪 M5：依 6.2.1 3-4 每週 3 次
  assert.ok(l.alerts.some((a) => a.code === 'LTBI_FQ_RENAL')); assert.ok(x.alerts.some((a) => a.code === 'LTBI_FQ_RENAL')); assert.ok(l.notes.join('').includes('無法照表套用'));
  const r14 = lt({ ageYears: 50, weightKg: 62, renal: 'ccr_lt30' }, mdr);
  assert.equal(reg(r14, '6FQ').drugs[0].drug, 'MFX'); assert.equal(reg(r14, '6FQ').individualize, false);
});

test('L13/L19/L20 劑型與調劑說明', () => {
  const inf = reg(lt({ ageYears: 0.25, weightKg: 3 }, ok), '9H').drugs[0];
  assert.equal(inf.tablets, null); assert.ok(inf.notes.some((n) => n.includes('調劑')));
  for (const w of [4, 8, 12, 14, 20, 24, 30, 45]) {
    const r = lt({ ageYears: 6, weightKg: w }, ok); const rmp = reg(r, '4R').drugs[0];
    if (rmp.tablets) assert.ok(rmp.tablets.every((t) => Number.isInteger(t.count)), `${w} kg RMP ${JSON.stringify(rmp.tablets)}`);
    else assert.ok(rmp.notes.some((n) => n.includes('調劑')));
    const hr = reg(r, '3HR'); if (w < 25) { assert.equal(hr.fdc.product, 'RH-DT'); assert.ok(hr.fdc.note.includes('表 8-3')); }
  }
  assert.deepEqual(reg(lt({ ageYears: 6, weightKg: 14 }, ok), '3HR').fdc.tablets, 3);
  assert.equal(E.calcDose('RMP', { ageYears: 40, weightKg: 45 }).tablets.every((t) => Number.isInteger(t.count)), true);
  const adult = lt({ ageYears: 40, weightKg: 60 }, ok);
  assert.equal(reg(adult, '9H').drugs[0].tablets[0].strengthMg, 100); assert.ok(reg(adult, '9H').drugs[0].notes.some((n) => n.includes('表 10-5 註***')));
  assert.equal(reg(adult, '1HP').drugs[0].tablets[0].strengthMg, 300); assert.equal(reg(adult, '3HR').fdc.product, 'RFN300');
});

test('L21/L22/L25 referral/expertConsult/individualize；孕婦 MDR；cd4 與 isContact', () => {
  assert.equal(lt({ ageYears: 40, weightKg: 60 }, ok).referral, false);
  const m = lt({ ageYears: 40, weightKg: 60 }, mdr); assert.equal(m.referral, true); assert.equal(m.expertConsult, true);
  assert.equal(lt({ ageYears: 40, weightKg: 60 }, { ...ok, indexDst: 'mdr_fq_r' }).referral, true);
  const preg = lt({ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, mdr);
  assert.equal(reg(preg, '9FQ').eligible, true); assert.ok(reg(preg, '9FQ').cautions.some((c) => c.includes('懷孕'))); assert.ok(preg.alerts.some((a) => a.code === 'LTBI_FQ_PREG')); assert.equal(preg.expertConsult, true);
  assert.notEqual(al({ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, mdr, { regimenId: '9FQ', plannedDoses: 270, dot: true, items: [{ code: 'LFX', doseMg: 750 }] }).verdict, 'pass');
  const low = lt({ ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'dtg', cd4: 120 } }, ok);
  assert.ok(reg(low, '6H').cautions.some((c) => c.includes('9H'))); assert.ok(!reg(lt({ ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'dtg', cd4: 500 } }, ok), '6H').cautions.some((c) => c.includes('9H')));
  assert.ok(lt({ ageYears: 3, weightKg: 14 }, ok).alerts.some((a) => a.code === 'WINDOW_PROPHYLAXIS'));
  assert.ok(!lt({ ageYears: 3, weightKg: 14 }, { ...ok, isContact: false }).alerts.some((a) => a.code === 'WINDOW_PROPHYLAXIS'));
});

test('L23 ltbiSwitch 檢核新處方是否適用', () => {
  const bad = E.ltbiSwitch({ fromId: '9H', toId: '3HP', dosesTaken: 100, patient: { ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, ctx: ok });
  assert.equal(bad.ok, false); assert.equal(bad.errors[0].code, 'INELIGIBLE_TARGET'); assert.ok(bad.targetCheck.eligibleAlternatives.includes('4R'));
  assert.equal(E.ltbiSwitch({ fromId: '9H', toId: '3HP', dosesTaken: 10, patient: { ageYears: 1, weightKg: 9 }, ctx: ok }).ok, false);
  const good = E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 90, patient: { ageYears: 28, weightKg: 55, sex: 'F', pregnant: true }, ctx: ok });
  assert.equal(good.ok, true); assert.equal(good.remainingDoses, 80); assert.equal(good.targetCheck.eligible, true);
  assert.ok(E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 90 }).alerts.some((a) => a.code === 'SWITCH_UNCHECKED'));
});

test('L26 LTBI 追蹤事件；S2 治療里程碑依實際服藥日數；S4 各藥服藥日', () => {
  const f = E.buildFollowUps({ startDate: '2026-01-01', endDate: '2026-06-29', ltbiRegimenId: '6FQ', lftMonthly: true, notCompleted: true });
  assert.equal(f.mode, 'ltbi'); assert.ok(!f.events.some((e) => e.type === 'sputum' || e.type === 'post'));
  assert.deepEqual(f.events.filter((e) => e.type === 'ecg').map((e) => e.date), ['2026-01-01', '2026-01-31', '2026-06-29']);
  assert.equal(f.events.filter((e) => e.type === 'visit').length, 6); assert.ok(f.events.some((e) => e.type === 'cxr' && e.date === '2027-01-01'));
  assert.ok(!E.buildFollowUps({ startDate: '2026-01-01', endDate: '2026-04-30', ltbiRegimenId: '4R' }).events.some((e) => e.type === 'ecg'));
  // S2
  const r = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, renal: 'ccr_lt30' }, {});
  const s = E.buildSchedule({ startDate: '2026-12-01', phases: E.phasesFromRegimen(r), interruptions: [{ from: '2026-12-20', to: '2027-01-18' }] });
  const fu = E.buildFollowUps({ schedule: s });
  const m2 = fu.events.find((e) => e.label === '治療滿 2 個月驗痰');
  assert.equal(m2.date, s.phases[0].doseDates[59]); assert.ok(m2.date > '2027-01-30'); assert.equal(m2.anchor, 'treatment_days'); assert.ok(m2.detail.includes('依實際服藥日數'));
  assert.ok(fu.events.some((e) => e.label === '恢復服藥後第 2 週抽血' && e.date === E.addDays('2027-01-19', 14))); assert.equal(fu.anchoredToDoses, true);
  // S4
  assert.equal(s.phases[0].plannedDoses, 60); assert.equal(s.phases[0].doseDates.length, 60);
  const ds = Object.fromEntries(s.phases[0].drugSchedules.map((d) => [d.drug, d]));
  assert.equal(ds.INH.dates.length, 60); assert.equal(ds.EMB.frequency, 'tiw'); assert.ok(ds.EMB.dates.every((d) => [1, 3, 5].includes(E.weekday(d)))); assert.ok(ds.PZA.dates.length >= 24 && ds.PZA.dates.length <= 27);
  const mon = s.phases[0].doseDates.find((d) => E.weekday(d) === 1), tue = s.phases[0].doseDates.find((d) => E.weekday(d) === 2);
  assert.deepEqual(E.drugsDueOn(s, mon).map((d) => d.drug), ['INH', 'RMP', 'PZA', 'EMB']); assert.deepEqual(E.drugsDueOn(s, tue).map((d) => d.drug), ['INH', 'RMP']);
  const custom = E.buildSchedule({ startDate: '2026-12-01', phases: E.phasesFromRegimen(r), tiwWeekdays: [2, 4, 6] });
  assert.ok(custom.phases[0].drugSchedules.find((d) => d.drug === 'EMB').dates.every((d) => [2, 4, 6].includes(E.weekday(d))));
});

test('L14/L15 LTBI 肝炎 AST 警示；嬰兒 BCG 建議；benzbromarone 出處', () => {
  const h = E.assessHepatitis({ context: 'ltbi', altXuln: 2, astXuln: 8, symptomatic: false });
  assert.equal(h.hepatitis, false); assert.equal(h.astWarning, true); assert.ok(h.alerts.some((a) => a.code === 'LTBI_AST_ELEVATED' && a.level === 'warning'));
  assert.ok(!E.assessHepatitis({ context: 'ltbi', altXuln: 2, astXuln: 2 }).astWarning);
  const inf = E.infantContactPlan({ ageDaysAtExposure: 200, bcgVaccinated: false, tst1Mm: 3, tst1AfterExposureEnd8w: true });
  assert.equal(inf.action, 'stop'); assert.ok(inf.steps.some((s) => s.includes('接種 BCG')));
  const u = E.assessAdr({ type: 'uric_acid', uricAcid: 14, afterHydrationAndDiet: true });
  assert.ok(u.steps.some((s) => s.includes('benzbromarone') && s.includes('6.1.3')));
});

test('A1–A7 審核介面回報', () => {
  const a = E.auditTbPrescription({ ageYears: 2, weightKg: 12 }, {}, { items: [{ code: 'RHZ-DT', tablets: 3 }, { code: 'EMB', doseMg: 200 }] });
  const emb = a.findings.filter((f) => f.drug === 'EMB');
  assert.deepEqual(emb.map((f) => f.code), ['EMB_LT4']); // A2：僅一則
  for (const f of a.findings) assert.ok('drug' in f && 'product' in f);
  const b = E.auditTbPrescription({ ageYears: 40, weightKg: 62, renal: 'ccr_lt30' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }] });
  assert.equal(b.findings.find((f) => f.code === 'FDC_UNSUITABLE').product, 'AKT-4'); assert.ok(b.findings.some((f) => f.code === 'FREQ_MISMATCH' && f.drug === 'PZA'));
  // A3
  const p3 = { ageYears: 30, weightKg: 43 }; // 15×43 = 645 → 600 或 650
  const hp = (mg) => al(p3, ok, { regimenId: '3HP', items: [{ code: 'INH', doseMg: mg, frequency: 'weekly' }, { code: 'RPT', doseMg: 750, frequency: 'weekly' }] });
  assert.equal(hp(650).verdict, 'pass'); assert.equal(hp(600).verdict, 'pass'); assert.equal(hp(700).verdict, 'fail'); /* 第三輪 M4：高於最接近之 50 mg 即不符合 */ assert.equal(hp(550).verdict, 'fail'); assert.equal(hp(950).verdict, 'fail');
  assert.ok(hp(700).findings[0].detail.includes('計算至最靠近的 50 mg'));
  // A4
  const std = { ageYears: 40, weightKg: 64.5 };
  const slight = E.auditTbPrescription(std, {}, { items: [{ code: 'INH', doseMg: 250 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }], plannedTotalMonths: 6 }); // INH 3.88 mg/kg（低於下限 4 但在 5% 內）
  assert.equal(slight.verdict, 'caution'); assert.ok(slight.findings.some((f) => f.code === 'DOSE_SLIGHTLY_LOW' && f.drug === 'INH'));
  assert.equal(E.auditTbPrescription(std, {}, { items: [{ code: 'INH', doseMg: 200 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }] }).verdict, 'fail');
  assert.ok(E.RULES['AUD-DOSE-SLIGHTLY-LOW'].action.includes('本工具自訂'));
  // A5
  const inel = al({ ageYears: 1, weightKg: 9 }, ok, { regimenId: '3HP', items: [{ code: 'INH', doseMg: 250, frequency: 'weekly' }, { code: 'RPT', doseMg: 300, frequency: 'weekly' }] });
  assert.equal(inel.verdict, 'fail'); assert.ok(inel.expected.ineligibleReasons.length > 0); assert.deepEqual(inel.expected.eligibleAlternatives.map((x) => x.id), ['3HR', '4R', '6H', '9H']); assert.ok(inel.expected.eligibleAlternatives[0].drugs.length > 0);
  // A6
  assert.ok(Math.abs(E.normalizePatient({ ageMonths: 18, weightKg: 10 }).patient.ageYears - 1.5) < 1e-9);
  assert.ok(Math.abs(E.normalizePatient({ ageYears: 1, ageMonths: 18, weightKg: 10 }).patient.ageYears - 1.5) < 1e-9);
  assert.equal(E.normalizePatient({ ageYears: 1, ageMonths: 6, weightKg: 8 }).ok, false); // 矛盾
  assert.equal(E.normalizePatient({ ageYears: 5, ageMonths: 60, weightKg: 18 }).patient.ageYears, 5);
  assert.equal(E.normalizePatient({ ageYears: 5, ageMonths: 6, weightKg: 18 }).ok, false);
  // A7
  const ru = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, renal: 'unknown' }, {});
  assert.ok(ru.alerts.some((x) => x.code === 'RENAL_UNKNOWN' && x.level === 'danger')); assert.equal(ru.phases[0].drugs.find((x) => x.drug === 'EMB').frequency, 'daily');
  const au = E.auditTbPrescription({ ageYears: 40, weightKg: 60, renal: 'unknown' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], plannedTotalMonths: 6 });
  assert.equal(au.verdict, 'caution'); assert.equal(au.findings.filter((f) => f.code.includes('RENAL_UNKNOWN')).length, 1);
});
