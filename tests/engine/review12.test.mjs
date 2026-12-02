// 第十二輪審查（發行候選版之次要項目）：m-A～m-H、訊息用語、揭露事項
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { mulberry32 } from './helpers.mjs';
import { contradictions, leaks, REASSURING_CODES } from './alert-scan.mjs';

const A = { ageYears: 40, weightKg: 60 };
const C = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
const codes = (a) => a.findings.map((f) => f.code);
const rnd = mulberry32(1212);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (x) => rnd() < x;
const rec = E.recommendLtbi(A, C);

test('m-A 僅輸入 ART 類別：含 rifamycin 之 LTBI 處方為「待指定藥物」而非可開立；引擎所列之處方自我審核不為不符合', () => {
  const p = { weightKg: 60, ageYears: 40, hiv: { positive: true, art: 'nnrti' } }, r = E.recommendLtbi(p, C);
  for (const id of ['3HP', '1HP', '3HR', '4R']) { const g = r.regimens.find((x) => x.id === id);
    assert.equal(g.eligible, false, id); assert.equal(g.pending, true); assert.equal(g.needsArtSpecification, true); assert.equal(g.pendingPrecondition.kind, 'art_agent_specified'); assert.deepEqual(g.drugs, []); assert.equal(g.fdc, null); assert.equal(g.preferred, false); assert.ok(g.reasons.join('').includes('待指定抗愛滋病毒藥物'));
    const gate = E.phasesFromLtbiRecommendation(r, id, { confirmedByExpert: true }); assert.equal(gate.ok, false); assert.equal(gate.errors[0].code, 'LTBI_ART_UNSPECIFIED'); }
  assert.deepEqual(r.regimens.filter((x) => x.eligible).map((x) => x.id), ['6H', '9H']); assert.ok(!r.recommendedIds.some((id) => E.RIF_REGIMENS.includes(id)));
  assert.ok(r.alerts.some((a) => a.code === 'LTBI_ART_UNSPECIFIED' && a.level === 'danger'));
  // 審核仍一致：開立 rifamycin 為不符合（待指定藥物，而非「不適用」之敘述）
  const a = E.auditLtbiPrescription(p, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 120 }); assert.equal(a.verdict, 'fail'); assert.ok(codes(a).includes('LTBI_ART_UNSPECIFIED') && !codes(a).includes('LTBI_INELIGIBLE'));
  // 接續／轉換之行為不變
  assert.equal(E.ltbiResume({ regimenId: '4R', startDate: '2026-01-05', dosesTaken: 4, lastDoseDate: '2026-01-08', resumeDate: '2026-01-10', patient: p, ctx: C }).action, 'specify_art_first');
  const sw = E.ltbiSwitch({ fromId: '9H', toId: '4R', dosesTaken: 30, lastDoseDate: '2026-02-01', resumeDate: '2026-02-02', patient: p, ctx: C }); assert.equal(sw.ok, true); assert.equal(sw.schedulable, false); assert.equal(sw.blockedBy, 'LTBI_ART_UNSPECIFIED');
  // 不變量（無條件）：引擎所列為可開立之每一處方（單方與複方），自我審核不為不符合
  let n = 0;
  for (let i = 0; i < 2500; i++) {
    const kid = chance(0.3), age = kid ? Math.floor(rnd() * 18) : pick([20, 40, 70]), q = { ageYears: age, weightKg: kid ? Math.max(4, Math.round(4 + age * 3 + rnd() * 6)) : pick([45, 60, 80]), sex: pick(['M', 'F']), renal: pick(['normal', 'normal', 'ccr_lt30', 'unknown']), hiv: chance(0.6) ? { positive: true, art: pick(E.ART_VALUES) } : undefined, conditions: chance(0.2) ? { anticoagulant: true } : {} };
    const ctx = { ...C, indexDst: pick(['susceptible', 'unknown', 'inh_r', 'rmp_r', 'mdr']) }, lr = E.recommendLtbi(q, ctx); if (!lr.ok) continue;
    for (const g of lr.regimens) { const tag = JSON.stringify({ q, ctx, id: g.id });
      if (!g.eligible) { assert.deepEqual(g.drugs, [], tag); continue; }
      n++; assert.notEqual(g.needsArtSpecification, true, tag);
      const items = g.drugs.map((d) => ({ code: d.drug, doseMg: d.doseMg, frequency: d.frequency }));
      for (const extra of [{ plannedDoses: g.doses }, { plannedDoses: g.doses, courseType: 'restart' }, { plannedDoses: g.doses - 1, courseType: 'resume', dosesAlreadyTaken: 1 }]) { const au = E.auditLtbiPrescription(q, ctx, { regimenId: g.id, items, dot: true, ...extra }); assert.notEqual(au.verdict, 'fail', `自我審核不符合 ${JSON.stringify(au.findings.filter((f) => f.level === 'danger').map((f) => f.code))} ${tag}`); }
      if (g.fdc && Number.isFinite(g.fdc.tablets)) assert.notEqual(E.auditLtbiPrescription(q, ctx, { regimenId: g.id, plannedDoses: g.doses, dot: true, items: [{ code: g.fdc.product, tablets: g.fdc.tablets, frequency: g.fdc.product === 'HP-FDC' ? 'weekly' : 'daily' }] }).verdict, 'fail', 'FDC ' + tag);
    }
  }
  assert.ok(n > 3000, String(n));
});

test('m-B 審核有任何不符合之發現時，不列令人安心之發現（通則）', () => {
  const al = (p, ctx, rx) => E.auditLtbiPrescription(p, ctx, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 76, courseType: 'resume', dosesAlreadyTaken: 44, dot: true, ...rx });
  assert.ok(codes(al(A, C, {})).includes('LTBI_COUNT_REMAINDER'));
  for (const [name, a] of [['未排除活動性結核病', al(A, { ...C, cxrWithinMonth: false }, {})], ['劑量過高', al(A, C, { items: [{ code: 'RMP', doseMg: 1800 }] })], ['ART 類別', al({ ...A, hiv: { positive: true, art: 'insti' } }, C, {})]]) { assert.equal(a.verdict, 'fail', name); assert.ok(!a.findings.some((f) => E.REASSURING_FINDING_CODES.includes(f.code)), name + codes(a)); }
  assert.ok(E.REASSURING_FINDING_CODES.every((c) => REASSURING_CODES.includes(c))); assert.deepEqual(contradictions, {});
  for (let i = 0; i < 1500; i++) { const q = { ageYears: pick([8, 30, 60]), weightKg: pick([25, 50, 70]), hiv: chance(0.3) ? { positive: true, art: pick(E.ART_VALUES) } : undefined }, id = pick(Object.keys(E.LTBI_REGIMENS)), info = E.LTBI_REGIMENS[id], taken = Math.floor(rnd() * info.doses);
    const a = E.auditLtbiPrescription(q, { indexDst: pick(['susceptible', 'inh_r', 'rmp_r']), activeTbExcluded: chance(0.8), cxrWithinMonth: chance(0.8) }, { regimenId: id, items: [{ code: pick(['INH', 'RMP', 'LFX']), doseMg: pick([300, 600, 2000]) }], plannedDoses: info.doses - taken, courseType: 'resume', dosesAlreadyTaken: taken });
    if (a.ok && a.findings.some((f) => f.level === 'danger')) assert.ok(!a.findings.some((f) => REASSURING_CODES.includes(f.code)), codes(a).join(',')); }
});

test('m-C 提供了先前之最後服藥日即進入後置條件，不論宣告之療程類型', () => {
  const it = { lastDoseDate: '2027-02-04', resumeDate: '2027-03-01' }, ints = [{ from: '2027-03-01', to: '2027-03-20' }];
  for (const sel of [{ courseType: 'new', interruption: it }, { interruption: it }]) {
    const g = E.phasesFromLtbiRecommendation(rec, '4R', sel); assert.equal(g.ok, true); assert.equal(g[0].courseType, 'restart');
    const s = E.buildSchedule({ startDate: '2027-03-01', phases: g, interruptions: ints }); assert.equal(s.ok, false); assert.equal(s.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED'); assert.deepEqual(s.ltbi.unevaluatedGap, { from: '2027-02-04', to: '2027-03-21', days: 45 }); assert.equal(E.scheduleToEvents(s, {}).ok, false);
    assert.equal(E.buildSchedule({ startDate: '2027-03-01', phases: g }).ok, true); // 無再次中斷：間隔 25 天
    const ok = E.buildSchedule({ startDate: '2027-03-01', phases: g, interruptions: [{ ...ints[0], reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2027-03-18' } }] }); assert.equal(ok.ok, true); assert.equal(ok.ltbi.reevaluations.length, 1);
  }
  const man = E.buildSchedule({ startDate: '2027-03-01', ltbiManual: true, ltbiInterruption: it, phases: E.phasesFromLtbi('4R'), interruptions: ints }); assert.equal(man.ok, false); assert.equal(man.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED');
  assert.equal(E.buildSchedule({ startDate: '2027-03-01', ltbiManual: true, ltbiInterruption: it, phases: E.phasesFromLtbi('4R') }).ltbi.courseType, 'restart');
  assert.equal(E.buildSchedule({ startDate: '2027-03-01', ltbiManual: true, phases: E.phasesFromLtbi('4R') }).ltbi.courseType, 'new');
});

test('m-D 守門於名義接續日無法判定者交由排程之後置條件；無從推算者仍擋下並說明須輸入之資料', () => {
  // (1) 紀錄之胸部 X 光日期晚於名義接續日（第一劑因中斷而延後）
  const sel = { courseType: 'resume', dosesAlreadyTaken: 30, interruption: { lastDoseDate: '2027-01-30', resumeDate: '2027-03-05', startDate: '2027-01-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2027-03-20' } };
  const g = E.phasesFromLtbiRecommendation(rec, '4R', sel); assert.equal(g.ok, true); assert.equal(g[0].preScheduleGapPending, true);
  assert.equal(E.buildSchedule({ startDate: '2027-03-05', ltbiStartDate: '2027-01-01', phases: g }).ok, false); // 無延後：第一劑即 03-05，紀錄尚未發生 → 後置條件擋下
  const s = E.buildSchedule({ startDate: '2027-03-05', ltbiStartDate: '2027-01-01', phases: g, interruptions: [{ from: '2027-03-05', to: '2027-03-24' }] }); assert.equal(s.ok, true); assert.equal(s.phases[0].doseDates[0], '2027-03-25'); assert.equal(s.ltbi.reevaluations[0].cxrDate, '2027-03-20');
  // (2) 接續而未提供最後服藥日與原開始日：排程時由原始第一次服藥日推算
  const g2 = E.phasesFromLtbiRecommendation(rec, '4R', { courseType: 'resume', dosesAlreadyTaken: 30, interruption: { resumeDate: '2027-02-05' } }); assert.equal(g2.ok, true); assert.equal(g2[0].preScheduleGapPending, true);
  assert.equal(E.buildSchedule({ startDate: '2027-02-05', ltbiStartDate: '2027-01-01', phases: g2 }).ok, true); // 最長可能 6 天
  const far = E.buildSchedule({ startDate: '2027-04-05', ltbiStartDate: '2027-01-01', phases: E.phasesFromLtbiRecommendation(rec, '4R', { courseType: 'resume', dosesAlreadyTaken: 30, interruption: { resumeDate: '2027-04-05' } }) }); assert.equal(far.ok, false); assert.equal(far.errors[0].code, 'REEVALUATION_AFTER_GAP_REQUIRED');
  assert.equal(E.buildSchedule({ startDate: '2027-02-05', phases: g2 }).ok, false); // 未提供原始第一次服藥日：無從推算
  // 無從推算（重啟／轉換而無任何原療程資料）：守門仍擋下，並說明可輸入之資料
  const b = E.phasesFromLtbiRecommendation(rec, '4R', { courseType: 'restart', interruption: { resumeDate: '2027-02-05' } }); assert.equal(b.ok, false); assert.ok(b.errors[0].message.includes('可輸入原療程之開始日與已服劑次'));
  assert.equal(E.phasesFromLtbiRecommendation(rec, '4R', { courseType: 'resume', dosesAlreadyTaken: 30, interruption: { lastDoseDate: '2027-01-30', resumeDate: '2027-03-05' } }).ok, false); // 已知中斷 34 天而無紀錄
});

test('m-E／m-F／m-H 與訊息用語：臨床拒絕之標題、識別字、推算之中斷用語', () => {
  const tb = E.recommendTbRegimen(A, {});
  const t60 = E.scheduleToEvents(E.buildSchedule({ startDate: '2026-03-02', regimen: tb, interruptions: [{ from: '2026-03-20', to: '2026-05-25' }] }), {});
  assert.equal(t60.ok, false); assert.equal(t60.errors[0].code, 'TB_SCHEDULE_INVALID'); assert.equal(t60.alerts[0].code, 'PRECONDITION_NOT_MET'); assert.ok(t60.alerts[0].title.includes('連續中斷 2 個月以上'));
  const late = E.buildSchedule({ startDate: '2026-01-05', ltbiManual: true, phases: E.phasesFromLtbi('3HP'), interruptions: [{ from: '2026-01-20', to: '2026-03-25', reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2026-03-20' } }] });
  const le = E.scheduleToEvents(late, {}); assert.equal(le.errors[0].code, 'LTBI_SCHEDULE_INVALID'); assert.ok(le.alerts[0].title.includes('無法於完治期限內完成'));
  const ug = E.buildSchedule({ startDate: '2026-01-01', phases: E.phasesFromLtbi('3HP') }); assert.equal(ug.errors[0].code, 'LTBI_GATE_REQUIRED'); assert.ok(ug.alerts[0].title.includes('須由處方建議產生')); assert.ok(!/輸入資料不完整/.test(t60.alerts[0].title + le.alerts[0].title + ug.alerts[0].title));
  const need = E.buildSchedule({ startDate: '2024-04-01', ltbiManual: true, phases: E.phasesFromLtbi('3HP', 6) }); assert.ok(need.errors[0].message.includes('原始第一次服藥日') && !/ltbiStartDate/.test(need.errors[0].message + need.alerts[0].detail));
  assert.deepEqual(leaks, {});
  // m-H：推算之中斷
  const g = E.phasesFromLtbiRecommendation(rec, '9H', { dosesAlreadyTaken: 60, interruption: { resumeDate: '2026-04-10', startDate: '2026-01-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-04-05' } });
  const s = E.buildSchedule({ startDate: '2026-04-10', ltbiStartDate: '2026-01-01', phases: g }); assert.equal(s.ok, true); assert.equal(s.ltbi.reevaluations[0].derived, true);
  const ev = E.scheduleToEvents(s, {}).events.find((e) => e.kind === 'reevaluation'); assert.ok(ev.description.includes('最長可能 40 天') && ev.description.includes('未提供最後服藥日') && !/，40 天）/.test(ev.description));
  const known = E.buildSchedule({ startDate: '2026-05-15', ltbiStartDate: '2026-01-01', phases: E.phasesFromLtbiRecommendation(rec, '9H', { dosesAlreadyTaken: 60, interruption: { lastDoseDate: '2026-03-01', resumeDate: '2026-05-15', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-05-10' } }) });
  assert.ok(E.scheduleToEvents(known, {}).events.find((e) => e.kind === 'reevaluation').description.includes('2026-03-01 至 2026-05-15，75 天'));
  // 訊息不指名可能不存在之介面元件
  const m = E.ltbiReevaluation({ lastDoseDate: '2026-02-09', resumeDate: '2026-03-12' }).message; assert.ok(!/勾選/.test(m) && m.includes('接續（或重啟、轉換）此療程之處記錄') && m.includes('三項皆已完成'));
});

test('m-G 重啟之完整療程審核帶限定語；揭露事項列入 limitations', () => {
  const a = E.auditLtbiPrescription(A, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 120, courseType: 'restart', dot: true });
  assert.equal(a.verdict, 'pass'); assert.ok(a.verdictQualifier.includes('中斷後重新評估未檢核'));
  assert.equal(E.auditLtbiPrescription(A, C, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], plannedDoses: 120, dot: true }).verdictQualifier, null);
  const lim = E.recommendLtbi(A, C).limitations; assert.equal(lim.length, 4); assert.ok(lim[3].includes('約 60 天') && lim[3].includes('不超過 30 天')); assert.deepEqual(lim, [...E.LTBI_LIMITATIONS]);
});
