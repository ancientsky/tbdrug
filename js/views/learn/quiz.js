// 測驗：單選、複選、劑量計算（容許誤差）、排序（按鈕上移／下移＋拖曳）、配對；即時解析與出處；成績與錯題回顧；本機進度。
import {
  h, icon, mount, uid, Badge, CiteChip, Button, Progress, DataTable, Disclosure, EmptyState, confirmDialog, toast,
  segmented, selectField, toggle,
} from '../../ui/index.js';
import { QUIZ, QUIZ_TOPICS, filterQuiz, pickQuiz, gradeAnswer, gradeQuiz } from '../../content/quiz.js';
import {
  progress, AUDIENCE_LABELS, topicLabel, LEVEL_LABEL, TYPE_LABEL, toolLinks, arrowIcon, chevIcon, VerdictTag,
  ScoreRing, Meter, focusTo, setLearnQuery, shuffle, SectionHead,
} from './common.js';

const TYPES = ['single', 'multi', 'numeric', 'order', 'match'];
const letter = (i) => String.fromCharCode(65 + i);
const normNum = (s) => String(s ?? '').trim().replace(/，/g, '').replace(/[０-９．－]/g, (c) => (c === '．' ? '.' : c === '－' ? '-' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
const seedNow = () => (Date.now() % 2147483647) || 1;
const mulberry = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** 使用者答案的文字敘述（回顧用）。 */
function answerText(q, a) {
  if (a == null) return '（未作答）';
  switch (q.type) {
    case 'single': return `${letter(a)}. ${q.options[a]}`;
    case 'multi': return a.length ? a.slice().sort((x, y) => x - y).map((i) => `${letter(i)}. ${q.options[i]}`).join('；') : '（未選）';
    case 'numeric': return `${a} ${q.unit}`;
    case 'order': return a.map((i) => q.items[i]).join(' → ');
    case 'match': return q.left.map((l, i) => `${l} — ${a[i] == null ? '（未選）' : q.right[a[i]]}`).join('；');
    default: return String(a);
  }
}
function expectedText(q) {
  switch (q.type) {
    case 'single': return `${letter(q.answer)}. ${q.options[q.answer]}`;
    case 'multi': return q.answer.map((i) => `${letter(i)}. ${q.options[i]}`).join('；');
    case 'numeric': return `${q.answer} ${q.unit}${q.tolerance ? `（容許誤差 ±${q.tolerance}）` : ''}`;
    case 'order': return q.answer.map((i) => q.items[i]).join(' → ');
    case 'match': return q.left.map((l, i) => `${l} — ${q.right[q.answer[i]]}`).join('；');
    default: return '';
  }
}

export function renderQuiz(host, { ctx, initial }) {
  const root = h('div.ln-quiz');
  host.append(root);
  const settings = { topic: initial?.get('topic') || '', audience: '', level: '', type: '', count: 10, wrongOnly: false };
  let session = null; // { questions, i, responses, results, ui, seed, label }

  /* ───────── setup ───────── */
  function pool() {
    const f = { topic: settings.topic || undefined, audience: settings.audience || undefined, level: settings.level || undefined, type: settings.type || undefined };
    let list = filterQuiz(f);
    if (settings.wrongOnly) { const rec = progress.get('quiz'); list = list.filter((q) => rec[q.id] && rec[q.id].last === false); }
    return { list, f };
  }

  function drawSetup(focusHead) {
    setLearnQuery({ tab: 'quiz', topic: settings.topic });
    const topicCounts = Object.fromEntries(QUIZ_TOPICS.map((t) => [t, QUIZ.filter((q) => q.topic === t).length]));
    const topic = selectField({ label: '主題', name: 'qz-topic', options: [{ value: '', label: `全部主題（${QUIZ.length}）` }, ...QUIZ_TOPICS.map((t) => ({ value: t, label: `${topicLabel(t)}（${topicCounts[t]}）` }))], value: settings.topic });
    const type = selectField({ label: '題型', name: 'qz-type', options: [{ value: '', label: '全部題型' }, ...TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))], value: settings.type });
    const aud = segmented({ label: '學習對象', name: 'qz-aud', options: [{ value: '', label: '全部' }, ...Object.entries(AUDIENCE_LABELS).map(([value, label]) => ({ value, label }))], value: settings.audience });
    const lvl = segmented({ label: '難度', name: 'qz-lvl', options: [{ value: '', label: '全部' }, ...[1, 2, 3].map((v) => ({ value: v, label: LEVEL_LABEL[v] }))], value: settings.level });
    const cnt = segmented({ label: '題數', name: 'qz-count', options: [5, 10, 20].map((v) => ({ value: v, label: `${v} 題` })).concat([{ value: 0, label: '全部' }]), value: settings.count });
    const wrong = toggle({ label: '只出我答錯過的題目', name: 'qz-wrong', value: settings.wrongOnly, hint: '依本機紀錄中最近一次作答答錯的題目' });
    const avail = h('p.ln-count', { role: 'status' });
    const startBtn = h('button.btn.btn-primary', { type: 'button', onclick: () => startSession() }, icon('check'), '開始測驗');
    const update = (announce) => {
      Object.assign(settings, { topic: topic.value || '', type: type.value || '', audience: aud.value || '', level: lvl.value || '', count: cnt.value ?? 10, wrongOnly: wrong.value });
      const n = pool().list.length; const take = settings.count ? Math.min(settings.count, n) : n;
      avail.textContent = n ? `符合條件 ${n} 題，本次將出 ${take} 題` : '沒有符合條件的題目，請放寬篩選';
      startBtn.disabled = !n;
      if (announce) ctx.announce(avail.textContent);
    };
    [topic, type, aud, lvl, cnt, wrong].forEach((f) => f.on(() => update(true)));
    const head = SectionHead('測驗', '五種題型：單選、複選、劑量計算、排序與配對。每題作答後立即顯示解析與指引出處；沒有時間限制。');
    mount(root, head,
      h('div.ln-quiz-setup',
        h('section.card.ln-setup-card', { 'aria-labelledby': 'qz-setup-h' },
          h('h3#qz-setup-h', icon('search'), '出題條件'),
          h('div.ln-setup-grid', topic, type), aud, lvl, cnt, wrong, avail,
          h('div.ln-actions', startBtn,
            h('button.btn', { type: 'button', onclick: () => startSampler() }, icon('learn'), '題型體驗：每種題型各一題'))),
        statsPanel()));
    update(false);
    if (focusHead) focusTo(head.querySelector('h2'));
  }

  function statsPanel() {
    const rec = progress.get('quiz'); const ids = Object.keys(rec);
    const right = ids.filter((id) => rec[id].last).length;
    const sessions = progress.get('sessions');
    const byTopic = QUIZ_TOPICS.map((t) => {
      const qs = QUIZ.filter((q) => q.topic === t); const done = qs.filter((q) => rec[q.id]); const ok = done.filter((q) => rec[q.id].last);
      return { topic: t, total: qs.length, done: done.length, ok: ok.length };
    }).filter((r) => r.done);
    return h('section.card.ln-stats', { 'aria-labelledby': 'qz-stats-h' },
      h('h3#qz-stats-h', icon('audit'), '我的測驗紀錄'),
      ids.length ? [
        h('div.ln-stat-row',
          h('div.ln-stat', h('strong.num', `${ids.length}`), h('span', `／ ${QUIZ.length} 題已作答`)),
          h('div.ln-stat', h('strong.num', `${Math.round((right / ids.length) * 100)}%`), h('span', '最近一次答對率'))),
        Progress({ label: '題庫完成度', value: ids.length, max: QUIZ.length }),
        byTopic.length ? Disclosure({ summary: '各主題掌握度' }, DataTable({
          caption: '各主題最近一次作答的答對題數', captionHidden: true, rowHeader: 'topic',
          columns: [
            { key: 'topic', label: '主題', render: (r) => topicLabel(r.topic) },
            { key: 'done', label: '已作答', numeric: true, render: (r) => `${r.done}／${r.total}` },
            { key: 'ok', label: '答對率', render: (r) => h('span.ln-meter-cell', Meter((r.ok / r.done) * 100), h('span.num', `${Math.round((r.ok / r.done) * 100)}%`)) },
          ],
          rows: byTopic,
        })) : null,
        sessions.length ? h('div', h('h4', '最近測驗'), h('ol.ln-sessions', sessions.slice(0, 5).map((s) => h('li', h('span.num', s.at), h('span', s.label), h('strong.num', `${s.correct}／${s.total}`))))) : null,
        h('div.ln-actions', h('button.btn.btn-sm.btn-danger', { type: 'button', onclick: clearStats }, icon('trash'), '清除測驗紀錄')),
      ] : h('p.muted', '還沒有作答紀錄。作答後，答對率與各主題掌握度會記在這台裝置的瀏覽器中。'));
  }

  async function clearStats() {
    const ok = await confirmDialog({ title: '清除測驗紀錄', message: '將刪除本機儲存的所有測驗作答紀錄與成績。此動作無法復原。', confirmLabel: '清除', danger: true });
    if (!ok) return;
    progress.set({ quiz: {}, sessions: [] });
    toast('已清除測驗紀錄'); ctx.announce('已清除測驗紀錄');
    drawSetup(true);
  }

  /* ───────── session ───────── */
  function startSession(questions, label) {
    const seed = seedNow();
    let qs = questions;
    if (!qs) {
      const { list, f } = pool();
      const n = settings.count || list.length;
      qs = settings.wrongOnly ? shuffle(list, mulberry(seed)).slice(0, n) : pickQuiz({ count: n, seed, ...f });
    }
    if (!qs.length) return;
    session = { questions: qs, i: 0, responses: {}, results: {}, ui: {}, seed, label: label || (settings.topic ? topicLabel(settings.topic) : '綜合測驗') };
    drawQuestion();
    ctx.announce(`測驗開始，共 ${qs.length} 題`);
  }

  function startSampler() {
    const seed = seedNow();
    const qs = TYPES.map((t, k) => pickQuiz({ count: 1, seed: seed + k, type: t })[0]).filter(Boolean);
    startSession(qs, '題型體驗');
  }

  /** 每題的初始互動狀態（亂序呈現；回傳答案仍用原始索引）。 */
  function uiFor(q) {
    if (session.ui[q.id]) return session.ui[q.id];
    const rnd = mulberry(session.seed + Number(q.id.slice(1)));
    let s = {};
    if (q.type === 'order') {
      let arr = shuffle(q.items.map((_, i) => i), rnd);
      for (let tries = 0; tries < 5 && arr.every((v, i) => v === q.answer[i]); tries += 1) arr = shuffle(arr, rnd);
      s = { order: arr };
    } else if (q.type === 'match') s = { rightOrder: shuffle(q.right.map((_, i) => i), rnd), picks: q.left.map(() => null) };
    session.ui[q.id] = s; return s;
  }

  function drawQuestion(focusWhat = 'question') {
    const { questions, i } = session;
    const q = questions[i]; const graded = session.results[q.id]; const ui = uiFor(q);
    const pid = `qz-p-${q.id}`;
    const heading = h('h3.ln-q-title', { id: pid, tabindex: '-1' }, h('span.ln-q-no', `第 ${i + 1} 題`), h('span', q.prompt));
    const err = h('p.field-error', { id: `${pid}-err`, hidden: true });
    const showErr = (msg, focusEl) => { err.replaceChildren(icon('danger'), document.createTextNode(msg)); err.hidden = false; ctx.announce(msg, { assertive: true }); focusEl?.focus(); };
    let control; let read;

    if (q.type === 'single' || q.type === 'multi') {
      const multi = q.type === 'multi'; const mine = session.responses[q.id];
      const exp = multi ? q.answer : [q.answer];
      const inputs = [];
      control = h(multi ? 'fieldset.ln-options' : 'div.ln-options', multi ? { 'aria-describedby': `${pid}-err` } : { role: 'radiogroup', 'aria-labelledby': pid, 'aria-describedby': `${pid}-err` },
        multi ? h('legend.ln-legend', h('span.sr-only', `${q.prompt} `), '可複選，選出所有正確的選項') : null,
        q.options.map((op, k) => {
          const input = h('input', { type: multi ? 'checkbox' : 'radio', name: `${pid}-o`, value: String(k), disabled: !!graded });
          if (mine != null) input.checked = multi ? mine.includes(k) : mine === k;
          inputs.push(input);
          let flag = null; let cls = '';
          if (graded) {
            const picked = multi ? mine.includes(k) : mine === k; const right = exp.includes(k);
            if (right) { cls = 'is-right'; flag = h('span.ln-opt-flag.is-good', icon('success'), picked ? '正確答案・你的選擇' : (multi ? '正確答案（漏選）' : '正確答案')); }
            else if (picked) { cls = 'is-wrong'; flag = h('span.ln-opt-flag.is-bad', icon('danger'), '你的選擇（錯誤）'); }
          }
          return h('label.ln-option', { class: cls }, input, h('span.ln-opt-key', { 'aria-hidden': 'true' }, letter(k)), h('span.ln-opt-text', op), flag);
        }));
      control.addEventListener('change', () => { err.hidden = true; });
      read = () => {
        const sel = inputs.filter((x) => x.checked).map((x) => Number(x.value));
        if (!sel.length) { showErr(multi ? '請至少選擇一個選項' : '請先選擇一個選項', inputs[0]); return undefined; }
        return multi ? sel : sel[0];
      };
    } else if (q.type === 'numeric') {
      const iid = uid('num');
      const input = h('input.input', { id: iid, type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-describedby': `${iid}-hint ${pid}-err`, disabled: !!graded, value: session.responses[q.id] ?? '' });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      input.addEventListener('input', () => { err.hidden = true; });
      control = h('div.field.ln-numeric',
        h('label.field-label', { for: iid }, '你的答案'),
        h('p.field-hint', { id: `${iid}-hint` }, `請輸入數字（單位：${q.unit}）；可按 Enter 送出`),
        h('div.input-wrap', input, h('span.input-unit', { 'aria-hidden': 'true' }, q.unit)),
        graded ? h('p.ln-num-result', VerdictTag(graded.correct ? 'correct' : 'wrong'), h('span', `正確答案：${expectedText(q)}`)) : null);
      read = () => {
        const v = normNum(input.value);
        if (v === '' || !Number.isFinite(Number(v))) { showErr('請輸入數字', input); return undefined; }
        return Number(v);
      };
    } else if (q.type === 'order') {
      control = orderControl(q, ui, !!graded, pid);
      read = () => ui.order.slice();
    } else if (q.type === 'match') {
      control = matchControl(q, ui, !!graded, pid, () => { err.hidden = true; });
      read = () => {
        if (ui.picks.some((p) => p == null)) { const k = ui.picks.findIndex((p) => p == null); showErr('請為每一項選擇對應的答案', control.querySelectorAll('select')[k]); return undefined; }
        return ui.picks.slice();
      };
    }

    function submit() {
      const ans = read(); if (ans === undefined) return;
      const g = gradeAnswer(q, ans);
      session.responses[q.id] = ans; session.results[q.id] = g;
      const rec = progress.get('quiz'); const prev = rec[q.id] || { n: 0, ok: 0 };
      progress.set({ quiz: { ...rec, [q.id]: { n: prev.n + 1, ok: prev.ok + (g.correct ? 1 : 0), last: g.correct } } });
      drawQuestion('feedback');
      ctx.announce(`${g.correct ? '答對了' : (g.partial > 0 && q.type !== 'single' && q.type !== 'numeric' ? '部分正確' : '答錯了')}。${g.correct ? '' : `正確答案：${expectedText(q)}。`}`);
    }

    const last = i === questions.length - 1;
    let fb = null; let fbHead = null;
    if (graded) {
      const kind = graded.correct ? 'correct' : (graded.partial > 0 && (q.type === 'multi' || q.type === 'order' || q.type === 'match') ? 'partial' : 'wrong');
      fbHead = h('h4.ln-fb-title', { tabindex: '-1' }, VerdictTag(kind, kind === 'partial' ? `${Math.round(graded.partial * 100)}%` : null));
      fb = h('section.ln-feedback', { class: `is-${kind === 'correct' ? 'best' : kind === 'partial' ? 'ok' : 'bad'}`, 'aria-label': '解析' },
        fbHead,
        !graded.correct ? h('p.ln-expected', h('span.muted', '正確答案：'), q.type === 'order' ? h('ol', q.answer.map((k) => h('li', q.items[k]))) : expectedText(q)) : null,
        h('p', h('strong', '解析　'), graded.explanation),
        h('div.ln-meta', CiteChip(graded.cite, q.source)),
        toolLinks([q.topic], { max: 1 }));
    }

    const actions = graded
      ? h('div.ln-actions',
        h('button.btn.btn-primary', { type: 'button', onclick: () => { if (last) drawSummary(); else { session.i += 1; drawQuestion(); } } }, last ? '查看成績' : '下一題', arrowIcon()),
        i > 0 ? h('button.btn.btn-ghost', { type: 'button', onclick: () => { session.i -= 1; drawQuestion(); } }, arrowIcon('left'), '上一題') : null)
      : h('div.ln-actions',
        h('button.btn.btn-primary', { type: 'button', onclick: submit }, icon('check'), '送出答案'),
        i > 0 ? h('button.btn.btn-ghost', { type: 'button', onclick: () => { session.i -= 1; drawQuestion(); } }, arrowIcon('left'), '上一題') : null);

    const answered = Object.keys(session.results).length;
    mount(root,
      h('div.ln-quiz-head',
        h('h2', session.label),
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => (answered ? drawSummary() : drawSetup(true)) }, answered ? '結束並看成績' : '取消測驗')),
      Progress({ label: '測驗進度', value: i + 1, max: questions.length, text: `第 ${i + 1} 題／共 ${questions.length} 題・已作答 ${answered} 題` }),
      h('article.ln-question', { class: `type-${q.type}`, 'aria-labelledby': pid, dataset: { qid: q.id, type: q.type } },
        h('div.ln-badges', Badge(TYPE_LABEL[q.type], 'info'), Badge(topicLabel(q.topic), 'primary'), Badge(LEVEL_LABEL[q.level] || `等級 ${q.level}`, null, 'learn')),
        heading, control, err, fb, actions));
    if (focusWhat === 'feedback' && fbHead) focusTo(fbHead); else if (focusWhat === 'question') focusTo(heading, { scrollEl: root });
  }

  /* ───────── order: buttons (keyboard) + drag (pointer) ───────── */
  function orderControl(q, ui, locked, pid) {
    const list = h('ol.ln-order', { 'aria-labelledby': pid, 'aria-describedby': `${pid}-ohint` });
    const live = h('p.sr-only', { 'aria-live': 'polite' });
    let dragFrom = null;
    const move = (from, to, focusDir) => {
      if (to < 0 || to >= ui.order.length) return;
      const [x] = ui.order.splice(from, 1); ui.order.splice(to, 0, x);
      draw();
      const li = list.children[to];
      const btn = li?.querySelector(focusDir === 'up' ? '.ln-up-btn:not([disabled])' : '.ln-down-btn:not([disabled])') || li?.querySelector('button:not([disabled])');
      btn?.focus();
      live.textContent = `「${q.items[x]}」已移到第 ${to + 1} 位，共 ${ui.order.length} 項`;
    };
    function draw() {
      mount(list, ui.order.map((idx, pos) => {
        const right = locked && q.answer[pos] === idx;
        const li = h('li.ln-order-item', { class: locked ? (right ? 'is-right' : 'is-wrong') : '', draggable: locked ? null : 'true', dataset: { pos: String(pos) } },
          h('span.ln-order-pos', { 'aria-hidden': 'true' }, String(pos + 1)),
          h('span.ln-grip', { 'aria-hidden': 'true' }, '⋮⋮'),
          h('span.ln-order-text', q.items[idx]),
          locked ? h('span.ln-opt-flag', { class: right ? 'is-good' : 'is-bad' }, icon(right ? 'success' : 'danger'), right ? '位置正確' : `應為第 ${q.answer.indexOf(idx) + 1} 位`)
            : h('span.ln-order-btns',
              h('button.btn.btn-sm.btn-icon.ln-up-btn', { type: 'button', disabled: pos === 0, 'aria-label': `上移「${q.items[idx]}」（目前第 ${pos + 1} 位）`, onclick: () => move(pos, pos - 1, 'up') }, chevIcon('up')),
              h('button.btn.btn-sm.btn-icon.ln-down-btn', { type: 'button', disabled: pos === ui.order.length - 1, 'aria-label': `下移「${q.items[idx]}」（目前第 ${pos + 1} 位）`, onclick: () => move(pos, pos + 1, 'down') }, chevIcon('down'))));
        if (!locked) {
          li.addEventListener('dragstart', (e) => { dragFrom = pos; li.classList.add('is-dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(pos)); } catch { /* ignore */ } });
          li.addEventListener('dragend', () => { li.classList.remove('is-dragging'); list.querySelectorAll('.is-over').forEach((n) => n.classList.remove('is-over')); });
          li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('is-over'); });
          li.addEventListener('dragleave', () => li.classList.remove('is-over'));
          li.addEventListener('drop', (e) => { e.preventDefault(); if (dragFrom != null && dragFrom !== pos) move(dragFrom, pos); dragFrom = null; });
        }
        return li;
      }));
    }
    draw();
    return h('div.ln-order-wrap',
      h('p.field-hint', { id: `${pid}-ohint` }, locked ? '你的排列與正確位置：' : '由先到後排列。用每一項右側的「上移／下移」按鈕調整順序，也可以用滑鼠拖曳。'),
      list, live);
  }

  /* ───────── match: one native <select> per left item ───────── */
  function matchControl(q, ui, locked, pid, onPick) {
    return h('fieldset.ln-match', { 'aria-describedby': `${pid}-err` },
      h('legend.ln-legend', h('span.sr-only', `${q.prompt} `), '為左欄每一項選出對應的右欄答案'),
      h('ul', q.left.map((l, k) => {
        const sid = uid('m');
        const sel = h('select.select', { id: sid, disabled: locked },
          h('option', { value: '' }, '請選擇…'),
          ui.rightOrder.map((r) => h('option', { value: String(r) }, q.right[r])));
        sel.value = ui.picks[k] == null ? '' : String(ui.picks[k]);
        sel.addEventListener('change', () => { ui.picks[k] = sel.value === '' ? null : Number(sel.value); onPick(); });
        const right = locked && ui.picks[k] === q.answer[k];
        return h('li.ln-match-row', { class: locked ? (right ? 'is-right' : 'is-wrong') : '' },
          h('label.ln-match-left', { for: sid }, h('span.ln-opt-key', { 'aria-hidden': 'true' }, String(k + 1)), l),
          h('span.ln-match-arrow', { 'aria-hidden': 'true' }, arrowIcon()),
          sel,
          locked ? h('span.ln-opt-flag', { class: right ? 'is-good' : 'is-bad' }, icon(right ? 'success' : 'danger'), right ? '正確' : `正確：${q.right[q.answer[k]]}`) : null);
      })));
  }

  /* ───────── summary ───────── */
  function drawSummary() {
    const qs = session.questions.filter((q) => q.id in session.responses);
    const g = gradeQuiz(qs, session.responses);
    const sessions = progress.get('sessions');
    progress.set({ sessions: [{ at: new Date().toISOString().slice(0, 10), label: session.label, correct: g.correct, total: g.total }, ...sessions].slice(0, 20) });
    const wrong = qs.filter((q) => !session.results[q.id].correct);
    const rows = Object.entries(g.byTopic).map(([topic, v]) => ({ topic, ...v }));
    const head = h('h3', { tabindex: '-1' }, '測驗成績');
    mount(root,
      h('div.ln-quiz-head', h('h2', session.label)),
      h('section.ln-debrief', { 'aria-label': '測驗成績' },
        head,
        g.total ? h('div.ln-debrief-top',
          ScoreRing(g.percent, { label: '答對率' }),
          h('div.ln-debrief-sum',
            h('p.ln-big', h('strong.num', `${g.correct}`), h('span', ` ／ ${g.total} 題答對`)),
            session.questions.length > g.total ? h('p.muted.small', `本次提早結束：共 ${session.questions.length} 題，已作答 ${g.total} 題（僅計已作答題目）。`) : null,
            h('p.muted.small', '成績已記錄在這台裝置的瀏覽器中。'))) : EmptyState({ title: '尚未作答任何題目', icon: 'info', level: 4 }),
        rows.length ? h('section', { 'aria-labelledby': 'qz-topic-h' }, h('h4#qz-topic-h', '各主題表現'),
          DataTable({
            caption: '各主題答對題數', captionHidden: true, rowHeader: 'topic',
            columns: [
              { key: 'topic', label: '主題', render: (r) => topicLabel(r.topic) },
              { key: 'correct', label: '答對／題數', numeric: true, render: (r) => `${r.correct}／${r.total}` },
              { key: 'pct', label: '答對率', render: (r) => h('span.ln-meter-cell', Meter((r.correct / r.total) * 100), h('span.num', `${Math.round((r.correct / r.total) * 100)}%`)) },
            ],
            rows,
          })) : null,
        wrong.length ? h('section', { 'aria-labelledby': 'qz-wrong-h' }, h('h4#qz-wrong-h', `錯題回顧（${wrong.length} 題）`),
          h('div.accordion', wrong.map((q) => Disclosure({ summary: q.prompt },
            h('dl.ln-review-dl',
              h('dt', '你的答案'), h('dd', VerdictTag(session.results[q.id].partial > 0 && q.type !== 'single' && q.type !== 'numeric' ? 'partial' : 'wrong'), ' ', answerText(q, session.responses[q.id])),
              h('dt', '正確答案'), h('dd', expectedText(q)),
              h('dt', '解析'), h('dd', q.explanation)),
            h('div.ln-meta', CiteChip(q.cite, q.source)), toolLinks([q.topic], { max: 1 }))))) :
          (g.total ? h('p.ln-allright', VerdictTag('correct'), h('span', '全部答對，太棒了！')) : null),
        h('div.ln-actions',
          wrong.length ? h('button.btn.btn-primary', { type: 'button', onclick: () => startSession(wrong, '錯題重練') }, icon('arrow'), `重練這 ${wrong.length} 題錯題`) : null,
          h('button.btn', { class: wrong.length ? '' : 'btn-primary', type: 'button', onclick: () => (session.label === '題型體驗' ? startSampler() : startSession(null, session.label === '錯題重練' ? null : session.label)) }, '再來一輪'),
          h('button.btn.btn-ghost', { type: 'button', onclick: () => { session = null; drawSetup(true); } }, '調整出題條件'))));
    focusTo(head);
    ctx.announce(`測驗結束，答對 ${g.correct} ／ ${g.total} 題，答對率 ${g.percent}%`);
  }

  drawSetup(false);
  return () => {};
}
