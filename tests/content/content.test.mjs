import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES, validateCase, scoreCasePath, getCase } from '../../js/content/cases.js';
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
  test(`case ${k.id}: graph reachable, acyclic, terminating, cited`, () => {
    const v = validateCase(k);
    assert.deepEqual(v.errors, []);
    assert.ok(v.decisionCount >= 3, 'at least 3 decisions');
    assert.ok(k.title && k.patient && k.audience.length && k.audience.every((a) => AUD.includes(a)) && k.topics.length);
    const ends = Object.values(k.steps).filter((s) => s.type === 'end');
    assert.ok(ends.length >= 1);
    for (const e of ends) assert.ok(e.text && e.takeaways.length && hasCite(e.cite));
    // 全選最佳 → 滿分且完成；全選最後一個選項 → 仍會完成
    let cur = k.steps[k.start]; const best = []; const last = [];
    while (cur.type === 'decision') { const b = cur.choices.find((x) => x.score === 2); best.push(b.id); cur = k.steps[b.next]; }
    const r = scoreCasePath(k.id, best);
    assert.equal(r.complete, true); assert.equal(r.score, r.maxScore); assert.equal(r.percent, 100); assert.equal(r.maxScore, v.maxScore);
    cur = k.steps[k.start];
    while (cur.type === 'decision') { const b = cur.choices[cur.choices.length - 1]; last.push(b.id); cur = k.steps[b.next]; }
    const w = scoreCasePath(k.id, last);
    assert.equal(w.complete, true); assert.ok(w.score < w.maxScore);
    for (const p of w.path) assert.ok(p.feedback && hasCite(p.cite));
    assert.equal(scoreCasePath(k.id, []).complete, false);
    assert.throws(() => scoreCasePath(k.id, ['zzz']));
  });
}
test('validateCase detects broken graphs', () => {
  const bad = { start: 'a', steps: { a: { id: 'a', type: 'decision', choices: [{ id: 'x', score: 2, correct: true, feedback: 'f', cite: { chapter: 'c', ref: 'r' }, next: 'a' }, { id: 'y', score: 0, correct: false, feedback: 'f', cite: { chapter: 'c', ref: 'r' }, next: 'missing' }] }, orphan: { id: 'orphan', type: 'end' } } };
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
  assert.ok(lookupGlossary('igra').some((g) => g.abbr === 'IGRA'));
  assert.ok(lookupGlossary('都治').length >= 1);
  assert.ok(lookupGlossary('rifater').some((g) => g.abbr === 'RFT'));
});
