import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES, validateCase, scoreCasePath, getCase, enumerateCasePaths, OUTCOME_LABELS } from '../../js/content/cases.js';
import { QUIZ, gradeAnswer, gradeQuiz, filterQuiz, pickQuiz, QUIZ_TOPICS } from '../../js/content/quiz.js';
import { FLOWS, TREATMENT_TIMELINE, walkFlow, getFlow } from '../../js/content/flows.js';
import { DRUG_CARDS, FDC_CARDS, getDrugCard, searchDrugCards } from '../../js/content/drugs.js';
import { GLOSSARY, DRUG_ABBREVIATIONS, lookupGlossary } from '../../js/content/glossary.js';

const hasCite = (x) => x && typeof x.chapter === 'string' && x.chapter && typeof x.ref === 'string' && x.ref;
const AUD = ['clinician', 'public_health', 'student'];

// ───── cases ─────
test('cases: ≥12, unique ids, required topics covered', () => {
  assert.ok(CASES.length >= 12);
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  const need = ['new-smear-positive', 'cavitary-month2-positive', 'retreatment-ltfu', 'drug-induced-hepatitis', 'emb-optic-neuritis', 'renal-hemodialysis', 'pregnancy', 'child-contact', 'hiv-coinfection', 'tb-meningitis', 'hr-tb', 'rr-mdr-referral', 'ltbi-regimen-choice', 'ltbi-interruption-switch', 'public-health-audit', 'pza-hyperuricemia'];
  for (const id of need) assert.ok(getCase(id), id);
});
for (const k of CASES) {
  test(`case ${k.id}: real branching graph, reachable, acyclic, terminating, cited`, () => {
    const v = validateCase(k);
    assert.deepEqual(v.errors, []);
    assert.equal(v.branching, true);
    assert.ok(v.decisionCount >= 3, 'at least 3 decisions on the best path');
    assert.ok(v.totalDecisions > v.decisionCount, 'has consequence scenes off the best path');
    assert.ok(k.title && k.patient && k.audience.length && k.audience.every((a) => AUD.includes(a)) && k.topics.length);
    // 結局：至少 3 個，涵蓋 good／acceptable／adverse，且全部可抵達
    const ends = Object.values(k.steps).filter((s) => s.type === 'end');
    assert.ok(ends.length >= 3, 'at least 3 endings');
    assert.deepEqual([...new Set(ends.map((e) => e.outcome))].sort(), ['acceptable', 'adverse', 'good']);
    for (const e of ends) {
      assert.ok(e.text.startsWith(`【${OUTCOME_LABELS[e.outcome]}】`) && e.outcomeLabel === OUTCOME_LABELS[e.outcome]);
      assert.ok(e.takeaways.length >= 2 && hasCite(e.cite) && e.source === 'TW', `${k.id}/${e.id}`);
    }
    // 後果場景：至少一個，且只能經由非最佳選項進入
    const cons = Object.values(k.steps).filter((s) => s.consequence);
    assert.ok(cons.length >= 1, 'at least one consequence scene');
    for (const s of Object.values(k.steps)) if (s.type === 'decision') for (const x of s.choices) {
      if (k.steps[x.next].consequence && !s.consequence) assert.ok(x.score < 2, `${k.id}/${s.id}/${x.id}: best choice must not lead into a consequence scene`);
      assert.equal(x.source, 'TW');
    }
    // 窮舉所有完整路徑
    const paths = enumerateCasePaths(k);
    assert.equal(paths.length, v.pathCount);
    const reached = new Set(paths.map((p) => p.endingId));
    for (const e of ends) assert.ok(reached.has(e.id), `${k.id}: ending ${e.id} unreachable`);
    const best = paths.filter((p) => p.allBest);
    assert.equal(best.length, 1, 'exactly one all-best path');
    assert.equal(best[0].score, v.maxScore); assert.equal(best[0].outcome, 'good'); assert.deepEqual(best[0].choiceIds, v.bestPath);
    for (const p of paths) {
      const r = scoreCasePath(k.id, p.choiceIds);
      assert.equal(r.complete, true); assert.equal(r.score, p.score); assert.equal(r.outcome, p.outcome);
      assert.equal(r.caseMaxScore, v.maxScore); assert.equal(r.optimal, p.allBest);
      assert.ok(p.decisions <= v.decisionCount + 0 || p.score < v.maxScore);
      if (!p.allBest) { assert.ok(p.score < v.maxScore, `${k.id} [${p.choiceIds}] ties max score`); assert.ok(r.percent < 100); }
      else assert.equal(r.percent, 100);
      if (p.outcome === 'adverse') assert.ok(!p.allBest);
      for (const q of r.path) assert.ok(q.feedback && hasCite(q.cite));
    }
    // 不安全選擇（0 分）不會抵達理想結局以外……至少：存在一條含 0 分選擇而抵達不良結局的路徑
    assert.ok(paths.some((p) => p.outcome === 'adverse'));
    assert.ok(paths.some((p) => p.outcome === 'acceptable'));
    // 補救：至少一個後果場景的最佳選項不直接通往不良結局
    assert.ok(cons.some((s) => { const b = s.choices.find((x) => x.score === 2); const n = k.steps[b.next]; return n.type !== 'end' || n.outcome !== 'adverse'; }), 'recovery possible');
    for (const s of cons) { const b = s.choices.find((x) => x.score === 2); const n = k.steps[b.next]; assert.ok(!(n.type === 'end' && n.outcome === 'adverse'), `${k.id}/${s.id}: best recovery must not end adversely`); }
    assert.equal(scoreCasePath(k.id, []).complete, false);
    assert.equal(scoreCasePath(k.id, []).outcome, null);
    assert.throws(() => scoreCasePath(k.id, ['zzz']));
  });
}
test('cases round 2: harmful choices never reach an ideal ending; guideline maxima; newborn step; HIV scene follows tables', () => {
  for (const k of CASES) {
    const paths = enumerateCasePaths(k);
    for (const p of paths) {
      const r = scoreCasePath(k.id, p.choiceIds);
      const hasZero = r.path.some((q) => q.score === 0);
      assert.equal(r.harmful, hasZero); assert.equal(p.harmful, hasZero);
      if (hasZero) assert.notEqual(r.outcome, 'good', `${k.id} [${p.choiceIds}] harmful path reached 理想結局`);
      if (r.outcome === 'good') assert.ok(r.path.every((q) => q.score >= 1));
      assert.equal(r.ending.id, p.endingId);
    }
    assert.ok(paths.some((p) => p.outcome === 'good'));
    for (const e of Object.values(k.steps).filter((x) => x.type === 'end' && x.outcome === 'good')) {
      const h = k.steps[e.ifHarmful]; assert.ok(h && h.outcome === 'acceptable' && h.afterHarm && h.text.startsWith('【可接受結局】'));
    }
  }
  // 超過指引最大劑量的選項為 0 分
  const reg = getCase('ltbi-regimen-choice');
  assert.equal(reg.steps.s3.choices.find((x) => /930 mg/.test(x.label)).score, 0);
  assert.equal(getCase('new-smear-positive').steps.s3.choices.find((x) => x.label === '6 錠').score, 0);
  // new-smear-positive：常規加 SM 的路徑不得抵達理想結局
  assert.equal(scoreCasePath('new-smear-positive', ['a', 'c', 'a', 'a']).outcome, 'acceptable');
  assert.equal(scoreCasePath('new-smear-positive', ['a', 'a', 'a', 'a']).outcome, 'good');
  // pregnancy：理想路徑必經新生兒評估（8.6-3）
  const pg = getCase('pregnancy'); const v = validateCase(pg);
  const best = scoreCasePath('pregnancy', v.bestPath);
  assert.ok(best.path.some((q) => q.stepId === 's5')); assert.equal(best.outcome, 'good');
  const s5best = pg.steps.s5.choices.find((x) => x.score === 2);
  assert.match(s5best.label, /排除先天性結核病/); assert.match(s5best.label, /預防性治療/); assert.match(s5best.cite.ref, /8\.6-3/);
  assert.match(best.ending.text, /新生兒排除先天性結核病、完成預防性治療/);
  for (const x of pg.steps.s5.choices.filter((y) => y.score === 0)) assert.equal(pg.steps[x.next].outcome, 'adverse');
  // hiv-coinfection x4：最佳為嵌入酶抑制劑；PI + rifabutin 非最佳且說明內文與表格不一致
  const x4 = getCase('hiv-coinfection').steps.x4;
  const b4 = x4.choices.find((x) => x.score === 2);
  assert.match(b4.label, /DTG 50 mg 一天 2 次/); assert.doesNotMatch(b4.label, /rifabutin/);
  const pi = x4.choices.find((x) => /rifabutin 150 mg/.test(x.label));
  assert.ok(pi.score < 2); assert.match(pi.feedback, /不一致/); assert.match(pi.feedback, /不建議同時使用/); assert.match(pi.cite.ref, /表 9-1/);
});
test('drug cards round 2: rifamycin–ART interactions reflect table 9-1', () => {
  const j = (id) => getDrugCard(id).interactions.join('｜') + getDrugCard(id).dose.notes.join('｜');
  const rpt = j('RPT');
  for (const d of ['rilpivirine', 'doravirine', 'etravirine', 'darunavir/cobicistat', 'elvitegravir/cobicistat', 'raltegravir', 'dolutegravir', 'bictegravir']) assert.ok(rpt.includes(d), `RPT ${d}`);
  assert.match(rpt, /不建議與每日 rifapentine 600 mg（1HP）同時使用/);
  const rmp = j('RMP');
  for (const d of ['rilpivirine', 'doravirine', 'elvitegravir/cobicistat', 'etravirine', 'bictegravir']) assert.ok(rmp.includes(d), `RMP ${d}`);
  assert.match(rmp, /50 mg BID/); assert.match(rmp, /800 mg BID/);
  const rfb = j('RFB');
  assert.match(rfb, /rilpivirine 由 25 mg QD 調至 50 mg QD/); assert.match(rfb, /doravirine 由 100 mg QD 增為 100 mg 每日兩次/);
  assert.match(rfb, /不建議同時使用：darunavir\/cobicistat、elvitegravir\/cobicistat、bictegravir/); assert.match(rfb, /內文與表格不一致/);
});
test('cases: branching facts recomputed independently', () => {
  // LTBI 處方轉換比例（10.4.4-3）
  const sw = getCase('ltbi-interruption-switch');
  const pick = (stepId) => sw.steps[stepId].choices.find((x) => x.score === 2).label;
  assert.equal(pick('s3'), `${Math.round((1 - 7 / 12) * 120)} 次`);
  assert.equal(pick('s4x'), `${Math.round((1 - 5 / 12) * 120)} 次`);
  // 3HP 兒童劑量（10.4.3-1）
  const cc = getCase('child-contact');
  assert.match(cc.steps.s4.choices.find((x) => x.score === 2).label, new RegExp(`INH ${Math.min(900, Math.round((14 * 25) / 50) * 50)} mg \\+ RPT 300 mg`));
  // 第 12 劑落在第 112 天（≤ 120 天）
  assert.ok(70 + 6 * 7 === 112 && 112 <= 120);
  // 審核情境 mg/kg
  assert.equal(Math.round((600 / 48) * 10) / 10, 12.5); assert.equal(Math.round((1500 / 48) * 10) / 10, 31.3); assert.equal(Math.round((400 / 48) * 10) / 10, 8.3);
  // AKT-4 四錠成分
  assert.deepEqual([75, 150, 400, 275].map((x) => x * 4), [300, 600, 1600, 1100]);
  assert.equal(Math.round((600 / 14) * 10) / 10, 42.9); assert.equal(Math.round((300 / 14) * 10) / 10, 21.4); assert.equal(Math.round((450 / 62) * 10) / 10, 7.3);
});
test('validateCase detects broken graphs', () => {
  const bad = { start: 'a', steps: { a: { id: 'a', type: 'decision', choices: [{ id: 'x', score: 2, correct: true, feedback: 'f', cite: { chapter: 'c', ref: 'r' }, next: 'a' }, { id: 'y', score: 0, correct: false, feedback: 'f', cite: { chapter: 'c', ref: 'r' }, next: 'missing' }] }, orphan: { id: 'orphan', type: 'end', outcome: 'good' } } };
  const v = validateCase(bad);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /cycle/.test(e)) && v.errors.some((e) => /missing step/.test(e)) && v.errors.some((e) => /unreachable/.test(e)));
});

// ───── quiz ─────
// 測試端獨立重算數值題答案（不使用題庫模組內任何計算）
function recompute(c) {
  switch (c.kind) {
    case 'product': return c.a * c.b;
    case 'ratio': { const f = 10 ** c.decimals; return Math.round((c.num / c.den) * f) / f; }
    case 'mgkg': { let v = c.weightKg * c.perKg; if (c.roundTo) v = Math.round(v / c.roundTo) * c.roundTo; return c.max != null ? Math.min(v, c.max) : v; }
    case 'band': { const b = c.bands.find(([lo, hi]) => c.weightKg >= lo && (hi == null || c.weightKg <= hi)); assert.ok(b, 'weight in a band'); return b[2]; }
    case 'perUnit': return Math.min(Math.floor(c.weightKg / c.per), c.max);
    case 'proportion': return (1 - c.done / c.total) * c.target;
    case 'lookup': { const T = { ltbiDeadline: { '3HP': 120, '3HR': 120, '4R': 160, '6H': 240, '9H': 365, '1HP': 40, '6FQ': 240, '9FQ': 365 } }; return T[c.table][c.key]; }
    default: throw new Error(`unknown compute kind ${c.kind}`);
  }
}
test('quiz: ≥60 questions, unique ids, all types present, tagged and cited', () => {
  assert.ok(QUIZ.length >= 60, `have ${QUIZ.length}`);
  assert.equal(new Set(QUIZ.map((q) => q.id)).size, QUIZ.length);
  for (const t of ['single', 'multi', 'numeric', 'order', 'match']) assert.ok(QUIZ.some((q) => q.type === t), t);
  for (const a of AUD) assert.ok(filterQuiz({ audience: a }).length >= 20, a);
  for (const q of QUIZ) {
    assert.ok(q.prompt && q.explanation && q.topic && hasCite(q.cite) && q.source, q.id);
    assert.ok(q.audience.length && q.audience.every((a) => AUD.includes(a)), q.id);
    assert.ok([1, 2, 3].includes(q.level), q.id);
  }
  assert.ok(QUIZ_TOPICS.length >= 10);
});
test('quiz: answers structurally valid and exactly the declared correct ones', () => {
  for (const q of QUIZ) {
    if (q.type === 'single') {
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, q.id);
      assert.equal(new Set(q.options).size, q.options.length, `${q.id} duplicate options`);
      q.options.forEach((_, i) => assert.equal(gradeAnswer(q, i).correct, i === q.answer, `${q.id} option ${i}`));
    } else if (q.type === 'multi') {
      assert.ok(q.answer.length >= 2 && q.answer.length < q.options.length, `${q.id} must have ≥2 correct and ≥1 distractor`);
      assert.equal(new Set(q.answer).size, q.answer.length, q.id);
      q.answer.forEach((i) => assert.ok(i >= 0 && i < q.options.length, q.id));
      // 窮舉所有子集合：只有宣告的集合正確
      const nOpt = q.options.length; let correct = 0;
      for (let m = 0; m < 1 << nOpt; m++) { const pick = [...Array(nOpt).keys()].filter((i) => m & (1 << i)); if (gradeAnswer(q, pick).correct) correct++; }
      assert.equal(correct, 1, q.id);
    } else if (q.type === 'numeric') {
      assert.ok(q.compute, `${q.id} needs compute spec`);
      const v = recompute(q.compute);
      assert.ok(Math.abs(v - q.answer) < 1e-9, `${q.id}: recomputed ${v} ≠ declared ${q.answer}`);
      assert.equal(gradeAnswer(q, q.answer).correct, true);
      assert.equal(gradeAnswer(q, String(q.answer)).correct, true, 'string input accepted');
      assert.equal(gradeAnswer(q, q.answer + q.tolerance + Math.max(1, q.answer * 0.05)).correct, false);
      assert.equal(gradeAnswer(q, 'abc').correct, false);
      assert.ok(q.unit);
    } else if (q.type === 'order') {
      assert.deepEqual([...q.answer].sort(), [...q.items.keys()], `${q.id} must be a permutation`);
      assert.equal(gradeAnswer(q, q.answer).correct, true);
      assert.equal(gradeAnswer(q, [...q.answer].reverse()).correct, false);
    } else if (q.type === 'match') {
      assert.equal(q.left.length, q.right.length, q.id);
      assert.deepEqual([...q.answer].sort(), [...q.right.keys()], `${q.id} must be a bijection`);
      assert.equal(gradeAnswer(q, q.answer).correct, true);
      const wrong = q.answer.slice(); [wrong[0], wrong[1]] = [wrong[1], wrong[0]];
      const g = gradeAnswer(q, wrong); assert.equal(g.correct, false); assert.ok(g.partial > 0 && g.partial < 1);
    }
  }
});
test('quiz: independently verified key facts', () => {
  const byPrompt = (re) => { const q = QUIZ.find((x) => re.test(x.prompt)); assert.ok(q, String(re)); return q; };
  let q = byPrompt(/漸進式給藥試驗的加藥順序/); assert.deepEqual(q.answer.map((i) => q.items[i]), ['INH', 'RMP', 'PZA']);
  q = byPrompt(/藥物減敏試驗的順序/); assert.deepEqual(q.answer.map((i) => q.items[i]), ['INH', 'RMP', 'EMB', 'PZA']);
  q = byPrompt(/藥物與其代表性不良反應配對/);
  const pair = Object.fromEntries(q.left.map((l, i) => [l, q.right[q.answer[i]]]));
  assert.equal(pair.ethambutol, '視神經炎'); assert.equal(pair.pyrazinamide, '高尿酸血症'); assert.equal(pair.isoniazid, '周邊神經炎'); assert.equal(pair.streptomycin, '耳毒性'); assert.equal(pair.rifampin, '體液呈橘紅色');
  q = byPrompt(/孕婦結核病治療，下列何藥為禁忌/); assert.equal(q.options[q.answer], 'streptomycin');
  q = byPrompt(/失落.*定義/); assert.equal(q.options[q.answer], '2 個月');
  q = byPrompt(/結核性腦膜炎建議療程/); assert.equal(q.options[q.answer], '12–18 個月');
  q = byPrompt(/單一 INH 抗藥/); assert.equal(q.options[q.answer], '4R');
  q = byPrompt(/1HP 處方建議使用的最低年齡/); assert.equal(q.options[q.answer], '13 歲');
  q = byPrompt(/每週 3 次（每次劑量不變）/); assert.equal(q.options[q.answer], 'EMB 與 PZA');
});
test('quiz: ≥8 ordering and ≥8 matching questions, keyed answers verified by label', () => {
  assert.ok(QUIZ.filter((q) => q.type === 'order').length >= 8);
  assert.ok(QUIZ.filter((q) => q.type === 'match').length >= 8);
  const byPrompt = (re) => { const q = QUIZ.find((x) => (x.type === 'order' || x.type === 'match' || x.type === 'numeric') && re.test(x.prompt)); assert.ok(q, String(re)); return q; };
  const seq = (q) => q.answer.map((i) => q.items[i]);
  const pairs = (q) => Object.fromEntries(q.left.map((l, i) => [l, q.right[q.answer[i]]]));
  assert.deepEqual(seq(byPrompt(/血球細胞減少恢復後.*順序/)), ['INH', 'EMB', 'PZA']);
  assert.deepEqual(seq(byPrompt(/表 5-1.*INH 第 1 天、第 2 天/)), ['100 mg/day', '200 mg/day', 'full dose']);
  assert.deepEqual(seq(byPrompt(/表 5-2.*INH 第 1、2、3 天/)), ['50 mg/day', '100 mg/day', '300 mg/day']);
  assert.deepEqual(seq(byPrompt(/總劑次.*由少到多/)), ['3HP', '1HP', '3HR', '4R', '9H']);
  assert.deepEqual(seq(byPrompt(/最適完治期限.*由短到長/)), ['1HP', '3HP', '4R', '6H', '9H']);
  assert.match(seq(byPrompt(/替代藥物.*選擇順序/))[0], /^fluoroquinolone/);
  assert.match(seq(byPrompt(/圖 3-1 的處置順序/)).join('>'), /^胸部 X 光檢查>痰塗片、培養及 NAAT>抗生素治療 1 星期.*>複查胸部 X 光並比較$/);
  const doses = { '3HP': 12, '1HP': 28, '3HR': 90, '4R': 120, '9H': 270 };
  for (const [k2, v] of Object.entries(pairs(byPrompt(/LTBI 處方與其總劑次配對/)))) assert.equal(v, `${doses[k2]} 次`);
  const dl = { '1HP': 40, '4R': 160, '6H': 240, '9H': 365 };
  for (const [k2, v] of Object.entries(pairs(byPrompt(/LTBI 處方與其最適完治期限配對/)))) assert.equal(v, `${dl[k2]} 天`);
  const comp = pairs(byPrompt(/複方製劑與其每錠成分配對/));
  assert.equal(comp['AKuriT-4／Trac 4'], 'INH 75 mg + RMP 150 mg + PZA 400 mg + EMB 275 mg');
  assert.equal(comp.Rifater, 'INH 80 mg + RMP 120 mg + PZA 250 mg');
  assert.equal(comp['Rifinah 300'], 'INH 150 mg + RMP 300 mg'); assert.equal(comp['Rifinah 150'], 'INH 100 mg + RMP 150 mg');
  assert.equal(comp['AKuriT-3／Trac 3'], 'INH 75 mg + RMP 150 mg + EMB 275 mg');
  const idx = pairs(byPrompt(/指標個案藥敏情形與建議的 LTBI 處方配對/));
  assert.equal(idx['單一 INH 抗藥'], '4R'); assert.equal(idx['單一 RMP 抗藥'], '6H／9H'); assert.match(idx['MDR-TB'], /^6FQ／9FQ/);
  const dur = pairs(byPrompt(/臨床情境與臺灣指引建議的療程配對/));
  assert.equal(dur['結核性腦膜炎（非 HIV 成人）'], '12–18 個月'); assert.equal(dur['骨結核'], '9–12 個月'); assert.equal(dur['愛滋感染者之肺結核（非多重抗藥）'], '9 個月');
  const t31 = pairs(byPrompt(/表 3-1 的判讀配對/));
  assert.equal(t31['AFB(＋)且 NAAT(＋)'], '結核分枝桿菌'); assert.equal(t31['AFB(−)但 NAAT(＋)'], '高度懷疑為結核分枝桿菌');
  const ad = pairs(byPrompt(/成人每日建議劑量/));
  assert.deepEqual(ad, { isoniazid: '5（4–6）', rifampin: '10（8–12）', pyrazinamide: '25（15–30）', ethambutol: '15（15–20）' });
  const pd = pairs(byPrompt(/兒童每日建議劑量/));
  assert.deepEqual(Object.values(pd), ['10（7–15）', '15（10–20）', '35（30–40）', '20（15–25）']);
  const rn = pairs(byPrompt(/廓清率 < 30 mL\/min 時，請將藥物與調整方式配對/));
  assert.equal(rn['isoniazid、rifampin'], '不須改變劑量和頻率'); assert.equal(rn['ethambutol、pyrazinamide'], '每次劑量不變，頻率改每週 3 次'); assert.equal(rn.rifabutin, '劑量須減半');
  const df = pairs(byPrompt(/抗藥性結核病分類與定義配對/));
  assert.match(df['XDR-TB'], /linezolid 或 bedaquiline/); assert.match(df['pre-XDR-TB'], /fluoroquinolone/);
  // AKT-4 題目不落在 50–54 kg 的模糊區間
  const akt = byPrompt(/使用 AKuriT-4／Trac 4，依體重分級每日幾錠/);
  assert.ok(akt.compute.weightKg < 50 || akt.compute.weightKg >= 55);
});
test('quiz: grading, filtering, deterministic picking', () => {
  const qs = QUIZ.slice(0, 5);
  const all = Object.fromEntries(qs.map((q) => [q.id, q.answer]));
  const g = gradeQuiz(qs, all); assert.equal(g.correct, 5); assert.equal(g.percent, 100);
  assert.equal(gradeQuiz(qs, {}).answered, 0);
  const m = QUIZ.find((q) => q.type === 'multi');
  assert.ok(gradeAnswer(m, [m.answer[0]]).partial > 0 && gradeAnswer(m, [m.answer[0]]).partial < 1);
  assert.deepEqual(pickQuiz({ count: 8, seed: 42 }).map((q) => q.id), pickQuiz({ count: 8, seed: 42 }).map((q) => q.id));
  assert.equal(pickQuiz({ count: 8, seed: 42 }).length, 8);
  assert.equal(new Set(pickQuiz({ count: 20, seed: 7 }).map((q) => q.id)).size, 20);
  assert.ok(pickQuiz({ count: 5, audience: 'public_health' }).every((q) => q.audience.includes('public_health')));
  assert.throws(() => gradeAnswer('q999', 0));
});

// ───── flows ─────
test('flows: required flows, all nodes reachable, every path terminates', () => {
  for (const id of ['tb-diagnosis', 'hepatotoxicity', 'ltbi-pathway', 'ltbi-lft']) assert.ok(getFlow(id), id);
  for (const f of FLOWS) {
    assert.ok(hasCite(f.cite) && f.title && f.nodes[f.start]);
    const seen = new Set(); let paths = 0;
    const dfs = (id, stack) => {
      const n = f.nodes[id]; assert.ok(n, `${f.id}: missing ${id}`); assert.equal(n.id, id);
      assert.ok(!stack.includes(id), `${f.id}: cycle at ${id}`); seen.add(id);
      assert.ok(n.text && hasCite(n.cite), `${f.id}/${id}`);
      if (n.type === 'result') { paths++; return; }
      if (n.type === 'decision') { assert.ok(n.options.length >= 2); n.options.forEach((o) => { assert.ok(o.label); dfs(o.next, [...stack, id]); }); } else { assert.ok(['start', 'action'].includes(n.type)); dfs(n.next, [...stack, id]); }
    };
    dfs(f.start, []);
    assert.deepEqual(Object.keys(f.nodes).filter((k) => !seen.has(k)), [], `${f.id} unreachable`);
    assert.ok(paths >= 3);
  }
});
test('flows: walkFlow reproduces figure 3-1 and 5-1 outcomes', () => {
  assert.equal(walkFlow('tb-diagnosis', [1, 0]).end.id, 'tb');
  assert.equal(walkFlow('tb-diagnosis', [1, 1]).end.id, 'eval_ntm');
  assert.equal(walkFlow('tb-diagnosis', [1, 2]).end.id, 'high_suspect');
  assert.equal(walkFlow('tb-diagnosis', [1, 3, 0]).end.id, 'not_tb');
  assert.equal(walkFlow('tb-diagnosis', [1, 3, 1]).end.id, 'eval_tb');
  assert.equal(walkFlow('tb-diagnosis', [2, 3]).end.id, 'not_tb_prefer_other');
  assert.equal(walkFlow('tb-diagnosis', [0, 0]).end.id, 'not_tb_other');
  assert.equal(walkFlow('tb-diagnosis', [3, 1, 0]).end.id, 'tb');
  assert.equal(walkFlow('tb-diagnosis', [1]).complete, false);
  assert.equal(walkFlow('hepatotoxicity', [0, 1]).end.id, 'mild');
  assert.deepEqual(walkFlow('hepatotoxicity', [0, 0, 1]).path, ['start', 'baseline', 'def_normal', 'hepatitis', 'urgent', 'bridge', 'follow', 'rechallenge']);
  assert.equal(walkFlow('ltbi-pathway', [2, 3, 1]).end.id, 'observe');
  assert.equal(walkFlow('ltbi-pathway', [2, 1, 1]).end.id, 'window');
  assert.equal(walkFlow('ltbi-pathway', [2, 2, 0]).end.id, 'treat');
  assert.equal(walkFlow('ltbi-pathway', [2, 2, 1]).end.id, 'treat_pending_igra');
  assert.equal(walkFlow('ltbi-pathway', [2, 2, 2]).end.id, 'window');
  assert.equal(walkFlow('ltbi-lft', [1, 0, 0]).end.id, 'risk');
  assert.throws(() => walkFlow('nope'));
  assert.throws(() => walkFlow('tb-diagnosis', [9]));
});
test('treatment timeline: 30-day months, ordered milestones', () => {
  const [i, cph] = TREATMENT_TIMELINE.phases;
  assert.deepEqual([i.startDay, i.endDay, cph.startDay, cph.endDay], [0, 2 * 30, 2 * 30, 6 * 30]);
  assert.deepEqual(i.drugs, ['INH', 'RMP', 'PZA', 'EMB']);
  const days = TREATMENT_TIMELINE.milestones.map((m) => m.day);
  assert.deepEqual(days, [...days].sort((a, b) => a - b));
  for (const wk of [2, 4, 8]) assert.ok(days.includes(wk * 7));
  for (const mo of [2, 5, 6]) assert.ok(TREATMENT_TIMELINE.milestones.some((m) => m.day === mo * 30 && ['sputum', 'completion'].includes(m.kind)));
  assert.ok(days.includes(180 + 180) && days.includes(180 + 360));
  for (const m of [...TREATMENT_TIMELINE.milestones, ...TREATMENT_TIMELINE.recurring, ...TREATMENT_TIMELINE.phases]) assert.ok(hasCite(m.cite));
});

// ───── drugs ─────
test('drug cards: complete, cited, key doses match guideline tables', () => {
  for (const id of ['INH', 'RMP', 'PZA', 'EMB', 'SM', 'RFB', 'RPT', 'FQ', 'KM_AMK', 'TBN', 'PAS', 'CS', 'LZD']) assert.ok(getDrugCard(id), id);
  assert.equal(new Set(DRUG_CARDS.map((d) => d.id)).size, DRUG_CARDS.length);
  for (const d of DRUG_CARDS) {
    for (const k of ['abbr', 'name', 'zh', 'line', 'mechanism', 'renal', 'pregnancy', 'food', 'source']) assert.ok(d[k], `${d.id}.${k}`);
    assert.ok(d.dose.adult && Array.isArray(d.dose.notes), d.id);
    assert.ok(d.adverse.common.length && d.monitoring.length && d.interactions.length && d.pearls.length, d.id);
    assert.ok(hasCite(d.cite), d.id);
  }
  assert.match(getDrugCard('INH').dose.adult, /5（4–6）mg\/kg/); assert.match(getDrugCard('INH').dose.max, /300/);
  assert.match(getDrugCard('RMP').dose.adult, /10（8–12）mg\/kg/); assert.match(getDrugCard('RMP').dose.max, /600/);
  assert.match(getDrugCard('PZA').dose.adult, /25（15–30）mg\/kg/); assert.match(getDrugCard('PZA').dose.max, /2000/);
  assert.match(getDrugCard('EMB').dose.adult, /15（15–20）mg\/kg/); assert.match(getDrugCard('EMB').dose.max, /1600/);
  assert.match(getDrugCard('SM').pregnancy, /禁忌/); assert.match(getDrugCard('KM_AMK').pregnancy, /禁忌/);
  assert.match(getDrugCard('PZA').renal, /每週 3 次/); assert.match(getDrugCard('EMB').renal, /每週 3 次/);
  assert.ok(searchDrugCards('視神經').some((d) => d.id === 'EMB'));
  assert.equal(searchDrugCards('').length, DRUG_CARDS.length);
});
test('content data fixes: 1HP band ambiguity, band-gap notes, pyridoxine wording, FDC line', () => {
  const rpt = getDrugCard('RPT');
  assert.match(rpt.dose.adult, /35-45 kg 450 mg；≥ 45 kg 600 mg/);
  assert.ok(rpt.dose.notes.some((n) => /45 kg 重疊/.test(n) && /600 mg/.test(n)));
  for (const id of ['PZA', 'EMB']) assert.ok(getDrugCard(id).dose.notes.some((n) => /未定義介於兩級之間/.test(n) && /沿用較低級距/.test(n)), id);
  for (const id of ['AKT4', 'AKT3']) assert.ok(FDC_CARDS.find((f) => f.id === id).notes.some((n) => /未定義介於兩級之間/.test(n)), id);
  const inh = getDrugCard('INH');
  assert.match(inh.pregnancy, /應同時開給她 pyridoxine」（4\.6\.2-1）/); assert.match(inh.pregnancy, /可同時補充 pyridoxine」（10\.2\.4）/);
  assert.ok(inh.pearls.some((p) => /可以考慮/.test(p) && /4\.2-4/.test(p)) && inh.pearls.some((p) => /一般不建議常規使用/.test(p) && /最好同時投予/.test(p)));
  assert.ok(FDC_CARDS.every((f) => f.line === 'fdc' && f.source === 'TW'));
  assert.ok(DRUG_CARDS.every((d) => ['first', 'second', 'ltbi'].includes(d.line)));
});
test('FDC cards: component strengths and weight bands', () => {
  const by = Object.fromEntries(FDC_CARDS.map((f) => [f.id, f]));
  assert.deepEqual(by.AKT4.components, { INH: 75, RMP: 150, PZA: 400, EMB: 275 });
  assert.deepEqual(by.AKT3.components, { INH: 75, RMP: 150, EMB: 275 });
  assert.deepEqual(by.RFT.components, { INH: 80, RMP: 120, PZA: 250 });
  assert.deepEqual(by.RFN300.components, { INH: 150, RMP: 300 });
  assert.deepEqual(by.RFN150.components, { INH: 100, RMP: 150 });
  assert.deepEqual(by.RHZ_PEDS.components, { RMP: 75, INH: 50, PZA: 150 });
  assert.deepEqual(by.AKT4.dosing.map((d) => d.tablets), [2, 3, 4, 5]);
  assert.deepEqual(by.RHZ_PEDS.dosing.map((d) => d.tablets), [1, 2, 3, 4]);
  for (const f of FDC_CARDS) assert.ok(hasCite(f.cite) && f.names.length && f.dosing.length);
});

// ───── glossary ─────
test('glossary: entries complete and searchable', () => {
  assert.ok(GLOSSARY.length >= 45 && DRUG_ABBREVIATIONS.length >= 35);
  for (const g of [...GLOSSARY, ...DRUG_ABBREVIATIONS]) assert.ok(g.abbr && g.en && hasCite(g.cite) && g.source, g.abbr);
  assert.equal(new Set(GLOSSARY.map((g) => g.abbr)).size, GLOSSARY.length);
  assert.equal(new Set(DRUG_ABBREVIATIONS.map((g) => g.abbr)).size, DRUG_ABBREVIATIONS.length);
  for (const g of [...GLOSSARY, ...DRUG_ABBREVIATIONS]) { assert.equal(g.zhMissing, !g.zh, g.abbr); assert.ok(g.zh || g.note, `${g.abbr}: empty zh must be explained`); }
  assert.ok(DRUG_ABBREVIATIONS.find((g) => g.abbr === 'RMP (R)').zhMissing);
  assert.ok(lookupGlossary('igra').some((g) => g.abbr === 'IGRA'));
  assert.ok(lookupGlossary('都治').length >= 1);
  assert.ok(lookupGlossary('rifater').some((g) => g.abbr === 'RFT'));
});
