// 情境演練：分支式臨床情境，逐幕作答、即時回饋、可回到任一幕改選，最後總結計分。
import { h, icon, mount, Badge, CiteChip, Button, EmptyState, segmented, selectField } from '../../ui/index.js';
import { CASES, getCase, scoreCasePath, validateCase } from '../../content/cases.js';
import {
  progress, AUDIENCE_LABELS, topicLabel, toolLinks, arrowIcon, audienceBadges, VerdictTag, scoreKind,
  ScoreRing, focusTo, setLearnQuery, SectionHead,
} from './common.js';

const META = new Map(CASES.map((k) => [k.id, validateCase(k)]));
const ALL_TOPICS = [...new Set(CASES.flatMap((k) => k.topics))];

/** 從某步到結束最多還有幾個決策（DAG 最長路徑）。 */
function remainingDepth(k, stepId, memo = new Map()) {
  if (memo.has(stepId)) return memo.get(stepId);
  const s = k.steps[stepId]; let v = 0;
  if (s && s.type === 'decision') v = 1 + Math.max(...s.choices.map((c) => remainingDepth(k, c.next, memo)));
  memo.set(stepId, v); return v;
}

export function renderCases(host, { ctx, initial }) {
  const st = { filterAud: '', filterTopic: '', caseId: null, ids: [], reveal: false };
  const root = h('div.ln-cases');
  host.append(root);

  const sync = () => setLearnQuery({ tab: 'cases', case: st.caseId });

  /* ───────── list ───────── */
  function drawList(focusEl) {
    st.caseId = null; sync();
    const aud = segmented({ label: '學習對象', name: 'case-aud', options: [{ value: '', label: '全部' }, ...Object.entries(AUDIENCE_LABELS).map(([value, label]) => ({ value, label }))], value: st.filterAud });
    const topic = selectField({ label: '主題', name: 'case-topic', options: [{ value: '', label: '全部主題' }, ...ALL_TOPICS.map((t) => ({ value: t, label: topicLabel(t) }))], value: st.filterTopic });
    const count = h('p.ln-count', { role: 'status' });
    const grid = h('ul.ln-case-grid');
    const draw = (announce) => {
      st.filterAud = aud.value || ''; st.filterTopic = topic.value || '';
      const list = CASES.filter((k) => (!st.filterAud || k.audience.includes(st.filterAud)) && (!st.filterTopic || k.topics.includes(st.filterTopic)));
      count.textContent = `共 ${list.length} 個情境`;
      mount(grid, list.length ? list.map(caseCard) : h('li', EmptyState({ title: '沒有符合的情境', text: '請調整學習對象或主題。', icon: 'search', level: 3 })));
      if (announce) ctx.announce(`找到 ${list.length} 個情境`);
    };
    aud.on(() => draw(true)); topic.on(() => draw(true));
    const head = SectionHead('情境演練', '跟著病人一幕一幕做決定。每個選擇都會立即看到後果與指引出處，也可以回到任何一幕改走另一條路。');
    mount(root, head, h('div.ln-toolbar', aud, topic), count, grid);
    draw(false);
    if (focusEl === 'head') focusTo(head.querySelector('h2'));
    else if (focusEl) { const b = root.querySelector(`[data-case="${focusEl}"]`); if (b) focusTo(b); }
  }

  function caseCard(k) {
    const m = META.get(k.id); const rec = progress.get('cases')[k.id];
    const hid = `case-h-${k.id}`;
    return h('li', h('article.ln-case-card', { 'aria-labelledby': hid },
      h('div.ln-case-top',
        h('span.ln-case-ico', { 'aria-hidden': 'true' }, icon('doctor')),
        rec ? h('span.ln-tag', { class: rec.best >= 80 ? 'is-good' : rec.best >= 50 ? 'is-mid' : 'is-bad' }, icon(rec.best >= 80 ? 'success' : 'info'), h('span', `最佳 ${rec.best}%`))
          : h('span.ln-tag.is-new', icon('learn'), h('span', '尚未演練'))),
      h('h3', { id: hid }, k.title),
      h('p.ln-case-patient', k.patient),
      h('div.ln-badges', audienceBadges(k.audience)),
      h('div.ln-badges', k.topics.map((t) => Badge(topicLabel(t), 'primary'))),
      h('div.ln-case-foot',
        h('span.muted.small', `${m.decisionCount} 個決策・滿分 ${m.maxScore} 分`),
        h('button.btn.btn-primary.btn-sm', { type: 'button', dataset: { case: k.id }, 'aria-describedby': hid, onclick: () => start(k.id) }, rec ? '再玩一次' : '開始演練', arrowIcon()))));
  }

  /* ───────── player ───────── */
  function start(id) {
    st.caseId = id; st.ids = []; st.reveal = false; sync();
    drawPlayer('scene');
    ctx.announce(`開始情境：${getCase(id).title}`);
  }

  function rewind(i) {
    st.ids = st.ids.slice(0, i); st.reveal = false;
    drawPlayer('scene');
    ctx.announce(`已回到第 ${i + 1} 幕，可以選擇其他選項`);
  }

  function drawPlayer(focus) {
    const k = getCase(st.caseId);
    const res = scoreCasePath(k.id, st.ids);
    if (res.complete && !st.reveal) { drawDebrief(k, res); return; }
    const decided = res.path.length;
    const sceneNo = st.reveal ? decided : decided + 1;
    const stepNow = st.reveal ? k.steps[res.path[decided - 1].stepId] : res.currentStep;
    const left = st.reveal ? remainingDepth(k, res.currentStep.id) : remainingDepth(k, res.currentStep.id) - 1;
    const total = sceneNo + Math.max(0, left);

    // path / progress rail
    const rail = h('aside.ln-rail', { 'aria-labelledby': 'case-rail-h' },
      h('h3#case-rail-h.ln-rail-title', '你的決策路徑'),
      h('p.ln-score-line', h('span', '目前得分'), h('strong.num', `${res.score}`), h('span.muted', `／ ${res.maxScore} 分`)),
      h('ol.ln-path', res.path.map((p, i) => {
        const step = k.steps[p.stepId]; const choice = step.choices.find((c) => c.id === p.choiceId);
        return h('li.ln-path-item', { class: `is-${scoreKind(p.score)}` },
          h('span.ln-path-dot', { 'aria-hidden': 'true' }, icon(p.score === 2 ? 'check' : p.score === 1 ? 'warning' : 'close')),
          h('div.ln-path-body',
            h('span.ln-path-no', `第 ${i + 1} 幕`), VerdictTag(scoreKind(p.score)),
            h('span.ln-path-choice', choice.label),
            h('button.ln-linkbtn', { type: 'button', onclick: () => rewind(i), 'aria-label': `回到第 ${i + 1} 幕改選` }, icon('arrow'), '改選')));
      }),
      !st.reveal ? h('li.ln-path-item.is-now', { 'aria-current': 'step' }, h('span.ln-path-dot', { 'aria-hidden': 'true' }, String(sceneNo)), h('div.ln-path-body', h('span.ln-path-no', `第 ${sceneNo} 幕`), h('span.ln-path-choice', '作答中'))) : null,
      Array.from({ length: Math.max(0, left) }, (_, i) => h('li.ln-path-item.is-future', h('span.ln-path-dot', { 'aria-hidden': 'true' }, String(sceneNo + i + 1)), h('div.ln-path-body', h('span.ln-path-no', `第 ${sceneNo + i + 1} 幕`), h('span.ln-path-choice.muted', '尚未到達'))))),
      h('p.small.muted', `本路徑最多 ${total} 幕`));

    const heading = h('h3.ln-scene-title#case-scene-h', { tabindex: '-1' }, h('span.ln-scene-no', `第 ${sceneNo} 幕`), h('span', stepNow.text));
    let body;
    if (!st.reveal) {
      const qid = `case-q-${k.id}-${stepNow.id}`;
      const err = h('p.field-error', { id: `${qid}-err`, hidden: true });
      const group = h('div.ln-options', { role: 'radiogroup', 'aria-labelledby': qid, 'aria-describedby': `${qid}-err` },
        stepNow.choices.map((c, i) => h('label.ln-option',
          h('input', { type: 'radio', name: qid, value: c.id }),
          h('span.ln-opt-key', { 'aria-hidden': 'true' }, String.fromCharCode(65 + i)),
          h('span.ln-opt-text', c.label))));
      group.addEventListener('change', () => { err.hidden = true; });
      const confirm = () => {
        const sel = group.querySelector('input:checked');
        if (!sel) { err.replaceChildren(icon('danger'), document.createTextNode('請先選擇一個選項')); err.hidden = false; ctx.announce('請先選擇一個選項', { assertive: true }); group.querySelector('input').focus(); return; }
        st.ids = [...st.ids, sel.value]; st.reveal = true;
        drawPlayer('feedback');
        const p = scoreCasePath(k.id, st.ids).path.at(-1);
        ctx.announce(`${VerdictTagText(p.score)}。${p.feedback}`);
      };
      body = h('div.ln-scene-body',
        h('p.ln-visually-label', { id: qid }, '請選擇你的處置'),
        group, err,
        h('div.ln-actions', h('button.btn.btn-primary', { type: 'button', onclick: confirm }, icon('check'), '確定選擇')));
    } else {
      const p = res.path[decided - 1]; const chosen = stepNow.choices.find((c) => c.id === p.choiceId);
      const kind = scoreKind(p.score);
      const fbHead = h('h4.ln-fb-title', { tabindex: '-1' }, VerdictTag(kind, `+${p.score} 分`));
      const next = res.complete ? '查看演練結果' : `進入第 ${sceneNo + 1} 幕`;
      body = h('div.ln-scene-body',
        h('ul.ln-options.is-locked', stepNow.choices.map((c, i) => h('li.ln-option', { class: [c.id === chosen.id ? 'is-picked' : '', `is-${scoreKind(c.score)}`].join(' ') },
          h('span.ln-opt-key', { 'aria-hidden': 'true' }, String.fromCharCode(65 + i)),
          h('span.ln-opt-text', c.label),
          c.id === chosen.id ? h('span.ln-opt-flag', icon('arrow'), '你的選擇') : null))),
        h('section.ln-feedback', { class: `is-${kind}`, 'aria-label': '回饋' },
          fbHead,
          h('p', p.feedback),
          h('div.ln-meta', CiteChip(chosen.cite, chosen.source)),
          h('details.ln-more',
            h('summary', '比較所有選項的解析'),
            h('ul.ln-compare', stepNow.choices.map((c, i) => h('li', { class: `is-${scoreKind(c.score)}` },
              h('p.ln-compare-head', h('strong', `${String.fromCharCode(65 + i)}. ${c.label}`), VerdictTag(scoreKind(c.score), `${c.score} 分`)),
              h('p', c.feedback), h('div.ln-meta', CiteChip(c.cite, c.source))))))),
        h('div.ln-actions',
          h('button.btn.btn-primary', { type: 'button', onclick: () => { st.reveal = false; drawPlayer('scene'); } }, next, arrowIcon()),
          h('button.btn', { type: 'button', onclick: () => rewind(decided - 1) }, arrowIcon('left'), '改選這一幕')));
      if (focus === 'feedback') focusTo(fbHead);
    }

    mount(root,
      h('div.ln-player-head',
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => drawList(k.id) }, arrowIcon('left'), '所有情境'),
        h('h2', { id: 'case-title' }, k.title),
        h('div.ln-badges', audienceBadges(k.audience), k.topics.map((t) => Badge(topicLabel(t), 'primary')))),
      h('div.ln-player',
        h('div.ln-stage',
          h('section.ln-patient', { 'aria-label': '病人資料' }, h('span.ln-patient-ico', { 'aria-hidden': 'true' }, icon('doctor')), h('div', h('p.ln-kicker', '病人資料'), h('p', k.patient))),
          h('section.ln-scene', { 'aria-labelledby': 'case-scene-h', class: st.reveal ? 'is-revealed' : '' }, heading, body)),
        rail));
    if (focus === 'scene') focusTo(heading, { scrollEl: root });
  }

  function drawDebrief(k, res) {
    const rec = progress.get('cases')[k.id];
    const best = Math.max(rec?.best ?? 0, res.percent);
    progress.set({ cases: { ...progress.get('cases'), [k.id]: { best, last: res.percent, at: new Date().toISOString().slice(0, 10) } } });
    const counts = { best: 0, ok: 0, bad: 0 }; res.path.forEach((p) => { counts[scoreKind(p.score)] += 1; });
    const filtered = CASES.filter((x) => (!st.filterAud || x.audience.includes(st.filterAud)) && (!st.filterTopic || x.topics.includes(st.filterTopic)));
    const nextCase = filtered[(filtered.findIndex((x) => x.id === k.id) + 1) % filtered.length];
    const head = h('h3#case-debrief-h', { tabindex: '-1' }, '演練結果');
    mount(root,
      h('div.ln-player-head',
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => drawList(k.id) }, arrowIcon('left'), '所有情境'),
        h('h2', k.title),
        h('div.ln-badges', audienceBadges(k.audience))),
      h('section.ln-debrief', { 'aria-labelledby': 'case-debrief-h' },
        head,
        h('div.ln-debrief-top',
          ScoreRing(res.percent, { label: '本次得分率' }),
          h('div.ln-debrief-sum',
            h('p.ln-big', h('strong.num', `${res.score}`), h('span', ` ／ ${res.maxScore} 分`)),
            h('ul.ln-tally',
              h('li', VerdictTag('best'), h('span.num', `${counts.best} 幕`)),
              h('li', VerdictTag('ok'), h('span.num', `${counts.ok} 幕`)),
              h('li', VerdictTag('bad'), h('span.num', `${counts.bad} 幕`))),
            h('p.muted.small', best > res.percent ? `你在這個情境的最佳成績為 ${best}%。` : '已記錄為此情境的最佳成績（僅存於本機）。'))),
        h('div.ln-ending', h('p.ln-kicker', '結局'), h('p', res.ending.text)),
        h('section.ln-takeaways', { 'aria-labelledby': 'case-take-h' },
          h('h4#case-take-h', icon('book'), '重點回顧'),
          h('ul', res.ending.takeaways.map((t) => h('li', icon('check'), h('span', t)))),
          h('div.ln-meta', CiteChip(res.ending.cite, res.ending.source))),
        h('section', { 'aria-labelledby': 'case-review-h' },
          h('h4#case-review-h', '逐幕檢討'),
          h('ol.ln-review', res.path.map((p, i) => {
            const step = k.steps[p.stepId]; const c = step.choices.find((x) => x.id === p.choiceId); const bestC = step.choices.find((x) => x.score === 2);
            return h('li', { class: `is-${scoreKind(p.score)}` },
              h('p.ln-review-q', h('span.ln-path-no', `第 ${i + 1} 幕`), step.text),
              h('p', h('span.muted', '你的選擇：'), c.label, ' ', VerdictTag(scoreKind(p.score))),
              p.score !== 2 ? h('p', h('span.muted', '最符合指引：'), bestC.label) : null,
              h('p.small', p.feedback),
              h('div.ln-meta', CiteChip(p.cite, c.source), h('button.ln-linkbtn', { type: 'button', onclick: () => rewind(i), 'aria-label': `回到第 ${i + 1} 幕嘗試其他選項` }, icon('arrow'), '嘗試其他選項')));
          }))),
        toolLinks(k.topics),
        h('div.ln-actions',
          h('button.btn.btn-primary', { type: 'button', onclick: () => start(k.id) }, '重新演練'),
          nextCase && nextCase.id !== k.id ? h('button.btn', { type: 'button', onclick: () => start(nextCase.id) }, `下一個情境：${nextCase.title}`, arrowIcon()) : null,
          h('button.btn.btn-ghost', { type: 'button', onclick: () => drawList(k.id) }, '回情境列表'))));
    focusTo(head);
    ctx.announce(`演練完成，得分 ${res.score} ／ ${res.maxScore} 分，得分率 ${res.percent}%`);
  }

  const startId = initial?.get('case');
  if (startId && getCase(startId)) { st.caseId = startId; drawPlayer(null); } else drawList(null);
  return () => {};
}

function VerdictTagText(score) { return score === 2 ? '最符合指引' : score === 1 ? '可接受，但非最佳' : '不符合指引或有風險'; }
