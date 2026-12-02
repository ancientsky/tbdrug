// 情境演練：分支式臨床情境（真正的決策圖）。逐幕作答、即時回饋；不安全的選擇會進入「後果場景」，
// 不同路徑通往不同結局（理想／可接受／不良）。可回到任一幕改選；結局解鎖紀錄存於本機。
import { h, icon, mount, Badge, CiteChip, Button, EmptyState, segmented, selectField } from '../../ui/index.js';
import { CASES, getCase, scoreCasePath, validateCase, OUTCOME_LABELS } from '../../content/cases.js';
import {
  progress, AUDIENCE_LABELS, topicLabel, toolLinks, arrowIcon, audienceBadges, VerdictTag, scoreKind,
  ScoreRing, focusTo, setLearnQuery, SectionHead,
} from './common.js';

const META = new Map(CASES.map((k) => [k.id, validateCase(k)]));
const ALL_TOPICS = [...new Set(CASES.flatMap((k) => k.topics))];

/** 從某步（含）到結局還有幾個決策：{min, max}（路徑長短不一）。 */
const depthMemo = new Map();
function depthRange(k, stepId) {
  const key = `${k.id}/${stepId}`;
  if (depthMemo.has(key)) return depthMemo.get(key);
  const s = k.steps[stepId]; let v = { min: 0, max: 0 };
  if (s && s.type === 'decision') {
    const subs = s.choices.map((c) => depthRange(k, c.next));
    v = { min: 1 + Math.min(...subs.map((x) => x.min)), max: 1 + Math.max(...subs.map((x) => x.max)) };
  }
  depthMemo.set(key, v); return v;
}
/** 某決策場景「之後」還有幾幕。 */
function afterRange(k, step) {
  const subs = step.choices.map((c) => depthRange(k, c.next));
  return { min: Math.min(...subs.map((x) => x.min)), max: Math.max(...subs.map((x) => x.max)) };
}
const rangeText = ({ min, max }) => (max === 0 ? '下一步就是結局' : min === max ? `之後還有 ${max} 幕` : min === 0 ? `之後最多還有 ${max} 幕，也可能直接進入結局` : `之後還有 ${min}–${max} 幕（依你的選擇而定）`);

const OUTCOME_META = { good: { icon: 'success', cls: 'is-good' }, acceptable: { icon: 'warning', cls: 'is-mid' }, adverse: { icon: 'danger', cls: 'is-bad' } };
function OutcomeTag(outcome, { big } = {}) {
  const m = OUTCOME_META[outcome] || OUTCOME_META.acceptable;
  return h('span.ln-tag.ln-outcome', { class: `${m.cls}${big ? ' is-big' : ''}` }, icon(m.icon), h('span', OUTCOME_LABELS[outcome] || outcome));
}
const ConsequenceTag = () => h('span.ln-tag.ln-cons-tag', icon('warning'), h('span', '後果場景'));
/**
 * 收集用的結局清單。決定：自動產生的 `<id>_after_harm`（理想結局因有害選擇降為可接受）不另算一格，
 * 而是附在其「原本的理想結局」那一格下（`variant`）。因此「已解鎖結局 n/N」的 N 只算作者撰寫的結局；
 * 只以補救方式抵達時，那一格顯示「曾以補救方式抵達」，理想結局本身仍待解鎖（要走一條沒有有害選擇的路）。
 */
const endingsOf = (k) => {
  const all = META.get(k.id).endings;
  return all.filter((e) => !e.afterHarm).map((e) => ({ ...e, step: k.steps[e.id], variant: k.steps[e.id].ifHarmful && all.some((x) => x.id === k.steps[e.id].ifHarmful) ? k.steps[e.id].ifHarmful : null }));
};
const parentOf = (k, endingId) => endingsOf(k).find((e) => e.id === endingId || e.variant === endingId)?.id;
const reachedOf = (id) => progress.get('cases')[id]?.endings || [];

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
        rec ? h('span.ln-tag', { class: rec.best >= 100 ? 'is-good' : rec.best >= 50 ? 'is-mid' : 'is-bad' }, icon(rec.best >= 100 ? 'success' : 'info'), h('span', `最佳 ${rec.best}%`))
          : h('span.ln-tag.is-new', icon('learn'), h('span', '尚未演練'))),
      h('h3', { id: hid }, k.title),
      h('p.ln-case-patient', k.patient),
      h('div.ln-badges', audienceBadges(k.audience)),
      h('div.ln-badges', k.topics.map((t) => Badge(topicLabel(t), 'primary'))),
      endingStrip(k),
      h('div.ln-case-foot',
        h('span.muted.small', `最佳路徑 ${m.decisionCount} 個決策・滿分 ${m.maxScore} 分`),
        h('button.btn.btn-primary.btn-sm', { type: 'button', dataset: { case: k.id }, 'aria-describedby': hid, onclick: () => start(k.id) }, rec ? '再玩一次' : '開始演練', arrowIcon()))));
  }

  /** 結局收集列：每個結局一格（已解鎖顯示結局類型，未解鎖顯示鎖頭）。 */
  function endingStrip(k, { current } = {}) {
    const ends = endingsOf(k); const got = reachedOf(k.id);
    return h('div.ln-endings-strip',
      h('span.ln-endings-count', icon('lock'), h('span', `已解鎖結局 ${ends.filter((e) => got.includes(e.id)).length}/${ends.length}`)),
      h('ul', { 'aria-hidden': 'true' }, ends.map((e) => {
        const have = got.includes(e.id); const rescued = !have && e.variant && got.includes(e.variant);
        return h('li', { class: [have ? `${OUTCOME_META[e.outcome].cls} is-got` : rescued ? 'is-rescued' : 'is-locked', e.id === current ? 'is-current' : ''].join(' ') },
          icon(have ? OUTCOME_META[e.outcome].icon : rescued ? 'warning' : 'lock'));
      })));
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
    const remain = st.reveal ? depthRange(k, res.currentStep.id) : afterRange(k, stepNow);

    // path / progress rail (paths diverge and differ in length → show a range, not a fixed count)
    const rail = h('aside.ln-rail', { 'aria-labelledby': 'case-rail-h' },
      h('h3#case-rail-h.ln-rail-title', '你的決策路徑'),
      h('p.ln-score-line', h('span', '目前得分'), h('strong.num', `${res.score}`), h('span.muted', `／ ${res.maxScore} 分`)),
      h('ol.ln-path', res.path.map((p, i) => {
        const step = k.steps[p.stepId]; const choice = step.choices.find((c) => c.id === p.choiceId);
        return h('li.ln-path-item', { class: `is-${scoreKind(p.score)}${p.consequence ? ' is-consequence' : ''}` },
          h('span.ln-path-dot', { 'aria-hidden': 'true' }, icon(p.score === 2 ? 'check' : p.score === 1 ? 'warning' : 'close')),
          h('div.ln-path-body',
            h('span.ln-path-no', `第 ${i + 1} 幕`), p.consequence ? ConsequenceTag() : null, VerdictTag(scoreKind(p.score)),
            h('span.ln-path-choice', choice.label),
            h('button.ln-linkbtn', { type: 'button', onclick: () => rewind(i), 'aria-label': `回到第 ${i + 1} 幕改選` }, icon('arrow'), '改選')));
      }),
      !st.reveal ? h('li.ln-path-item.is-now', { class: stepNow.consequence ? 'is-consequence' : '', 'aria-current': 'step' }, h('span.ln-path-dot', { 'aria-hidden': 'true' }, String(sceneNo)), h('div.ln-path-body', h('span.ln-path-no', `第 ${sceneNo} 幕`), stepNow.consequence ? ConsequenceTag() : null, h('span.ln-path-choice', '作答中'))) : null,
      h('li.ln-path-item.is-future', h('span.ln-path-dot', { 'aria-hidden': 'true' }, remain.max ? '…' : icon('book')), h('div.ln-path-body', h('span.ln-path-choice.muted', rangeText(remain))))),
      res.tookDetour ? h('p.small.ln-detour-note', icon('warning'), h('span', '這條路徑走過後果支線；最佳路徑滿分 ', h('strong.num', String(res.caseMaxScore)), ' 分。')) : null,
      endingStrip(k));

    const heading = h('h3.ln-scene-title#case-scene-h', { tabindex: '-1' },
      h('span.ln-scene-no', `第 ${sceneNo} 幕`, stepNow.consequence ? h('span.sr-only', '（後果場景）') : null),
      h('span.ln-scene-text', stepNow.text));
    const consBanner = stepNow.consequence ? h('p.ln-cons-banner', icon('warning'), h('span', h('strong', '後果場景'), '：這一幕是先前選擇造成的影響。現在仍可補救。')) : null;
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
      const nextStep = k.steps[chosen.next];
      const next = res.complete ? '查看結局' : nextStep.consequence ? '看看後果' : `進入第 ${sceneNo + 1} 幕`;
      const leadNote = res.complete ? h('p.ln-next-note', icon('book'), h('span', '這個選擇將帶你走向結局。'))
        : nextStep.consequence ? h('p.ln-next-note.is-cons', icon('warning'), h('span', '這個選擇會帶你進入「後果場景」。')) : null;
      body = h('div.ln-scene-body',
        h('ul.ln-options.is-locked', stepNow.choices.map((c, i) => h('li.ln-option', { class: [c.id === chosen.id ? 'is-picked' : '', `is-${scoreKind(c.score)}`].join(' ') },
          h('span.ln-opt-key', { 'aria-hidden': 'true' }, String.fromCharCode(65 + i)),
          h('span.ln-opt-text', c.label),
          c.id === chosen.id ? h('span.ln-opt-flag', icon('arrow'), '你的選擇') : null))),
        h('section.ln-feedback', { class: `is-${kind}`, 'aria-label': '回饋' },
          fbHead,
          h('p', p.feedback),
          h('div.ln-meta', CiteChip(chosen.cite, chosen.source)),
          leadNote,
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
          h('section.ln-scene', { 'aria-labelledby': 'case-scene-h', dataset: { step: stepNow.id }, class: [st.reveal ? 'is-revealed' : '', stepNow.consequence ? 'is-consequence' : ''].join(' ') }, consBanner, heading, body)),
        rail));
    if (focus === 'scene') focusTo(heading, { scrollEl: root });
  }

  function drawDebrief(k, res) {
    const recs = progress.get('cases'); const rec = recs[k.id];
    const pct = res.caseMaxScore ? Math.round((res.score / res.caseMaxScore) * 100) : res.percent;
    const best = Math.max(rec?.best ?? 0, pct);
    const before = rec?.endings || []; const isNew = !before.includes(res.ending.id);
    const reached = isNew ? [...before, res.ending.id] : before;
    progress.set({ cases: { ...recs, [k.id]: { best, last: pct, at: new Date().toISOString().slice(0, 10), endings: reached } } });
    const ends = endingsOf(k); const got = ends.filter((e) => reached.includes(e.id)).length;
    const currentParent = parentOf(k, res.ending.id);
    const downgraded = !!res.ending.afterHarm;
    const harmIdx = res.path.map((p, i) => (p.harmful ? i : -1)).filter((i) => i >= 0);
    const counts = { best: 0, ok: 0, bad: 0 }; res.path.forEach((p) => { counts[scoreKind(p.score)] += 1; });
    const firstMiss = harmIdx.length ? harmIdx[0] : res.path.findIndex((p) => p.score !== 2);
    const filtered = CASES.filter((x) => (!st.filterAud || x.audience.includes(st.filterAud)) && (!st.filterTopic || x.topics.includes(st.filterTopic)));
    const nextCase = filtered[(filtered.findIndex((x) => x.id === k.id) + 1) % filtered.length];
    const head = h('h3#case-debrief-h', { tabindex: '-1' }, '演練結果');
    const invite = downgraded
      ? h('section.ln-downgrade', { 'aria-labelledby': 'case-down-h' },
        h('h4#case-down-h', icon('danger'), '結局被降級：本來可以是理想結局'),
        h('p.small', `路徑中有 ${harmIdx.length} 個「不符合指引或有風險」的選擇，即使後來補救，結局最多只能是可接受。以下是造成降級的那一幕：`),
        h('ul', harmIdx.map((i) => {
          const p = res.path[i]; const c = k.steps[p.stepId].choices.find((x) => x.id === p.choiceId);
          return h('li', h('span.ln-tag.is-bad', icon('danger'), h('span', `第 ${i + 1} 幕・造成降級`)), h('span', `你的選擇：${c.label}`),
            h('button.btn.btn-sm', { type: 'button', onclick: () => rewind(i) }, arrowIcon('left'), `回到第 ${i + 1} 幕重選`));
        })))
      : res.harmful && !res.optimal
      ? h('div.ln-invite', icon('learn'), h('div', h('p', h('strong', '還有更好的結局等你發現。')),
        h('p.small', `第 ${harmIdx.map((i) => i + 1).join('、')} 幕的選擇不符合指引或有風險；回到那一幕改選，或從頭重新演練。`)))
      : !res.optimal && res.outcome === 'good'
      ? h('div.ln-invite', icon('learn'), h('div', h('p', h('strong', '結局理想，但途中繞了遠路。')),
        h('p.small', `第 ${firstMiss + 1} 幕起偏離最佳處置（得分 ${res.score}／${res.caseMaxScore}）。回到那一幕，試試一路都做出最佳處置。`)))
      : !res.optimal
      ? h('div.ln-invite', icon('learn'), h('div', h('p', h('strong', '還有更好的結局等你發現。')),
        h('p.small', firstMiss >= 0 ? `從第 ${firstMiss + 1} 幕開始偏離最佳處置；回到那一幕改選，或從頭重新演練。` : '試試不同的選擇。')))
      : (got < ends.length ? h('div.ln-invite.is-good', icon('success'), h('div', h('p', h('strong', '你走出了理想結局！')),
        h('p.small', `還有 ${ends.length - got} 個結局沒看過——試試其他選擇，看看病程會怎麼發展。`))) : h('div.ln-invite.is-good', icon('success'), h('p', h('strong', '你已解鎖這個情境的全部結局。'))));
    mount(root,
      h('div.ln-player-head',
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => drawList(k.id) }, arrowIcon('left'), '所有情境'),
        h('h2', k.title),
        h('div.ln-badges', audienceBadges(k.audience))),
      h('section.ln-debrief', { 'aria-labelledby': 'case-debrief-h' },
        head,
        h('div.ln-ending', { class: OUTCOME_META[res.outcome]?.cls },
          h('div.ln-ending-head', OutcomeTag(res.outcome, { big: true }),
            downgraded ? h('span.ln-tag.is-bad', icon('danger'), h('span', `由理想結局降級（第 ${harmIdx.map((i) => i + 1).join('、')} 幕）`)) : null,
            isNew ? h('span.ln-tag.ln-new-tag', icon('success'), h('span', downgraded ? '首次以補救方式抵達' : '新解鎖')) : null),
          h('p', res.ending.text)),
        h('div.ln-debrief-top',
          ScoreRing(pct, { label: '得分（相對最佳路徑）' }),
          h('div.ln-debrief-sum',
            h('p.ln-big', h('strong.num', `${res.score}`), h('span', ` ／ ${res.caseMaxScore} 分`)),
            h('p.small.muted', `本路徑 ${res.path.length} 個決策${res.tookDetour ? '，走過後果支線' : ''}；最佳路徑滿分 ${res.caseMaxScore} 分。`),
            h('ul.ln-tally',
              h('li', VerdictTag('best'), h('span.num', `${counts.best} 幕`)),
              h('li', VerdictTag('ok'), h('span.num', `${counts.ok} 幕`)),
              h('li', VerdictTag('bad'), h('span.num', `${counts.bad} 幕`))),
            h('p.muted.small', best > pct ? `你在這個情境的最佳成績為 ${best}%。` : '已記錄為此情境的最佳成績（僅存於本機）。'))),
        invite,
        h('section.ln-endings', { 'aria-labelledby': 'case-ends-h' },
          h('h4#case-ends-h', icon('lock'), `已解鎖結局 ${got}/${ends.length}`),
          h('ol.ln-endings-list', ends.map((e) => {
            const have = reached.includes(e.id); const rescued = e.variant && reached.includes(e.variant);
            const here = e.id === currentParent;
            return h('li', { class: [have ? OUTCOME_META[e.outcome].cls : rescued ? 'is-rescued' : 'is-locked', here ? 'is-current' : ''].join(' ') },
              OutcomeTag(e.outcome),
              have ? h('span', e.step.text) : h('span.muted', icon('lock'), rescued ? ' 尚未解鎖：需走一條沒有有害選擇的路' : ' 尚未解鎖——換條路走走看'),
              rescued ? h('span.ln-rescued', icon('warning'), h('span', '曾以補救方式抵達（因有害選擇降為可接受結局）')) : null,
              here ? h('strong.ln-here', downgraded ? '（本次：降級後抵達）' : '（本次）') : null);
          })),
          h('p.small.muted', '「已解鎖」只計作者撰寫的結局；因有害選擇而降級的理想結局附在原本那一格，不另計。')),
        h('section.ln-takeaways', { 'aria-labelledby': 'case-take-h' },
          h('h4#case-take-h', icon('book'), '重點回顧'),
          h('ul', res.ending.takeaways.map((t) => h('li', icon('check'), h('span', t)))),
          h('div.ln-meta', CiteChip(res.ending.cite, res.ending.source))),
        h('section', { 'aria-labelledby': 'case-review-h' },
          h('h4#case-review-h', '逐幕檢討'),
          h('ol.ln-review', res.path.map((p, i) => {
            const step = k.steps[p.stepId]; const c = step.choices.find((x) => x.id === p.choiceId); const bestC = step.choices.find((x) => x.score === 2);
            return h('li', { class: `is-${scoreKind(p.score)}${p.consequence ? ' is-consequence' : ''}${p.harmful ? ' is-harmful' : ''}` },
              h('p.ln-review-q', h('span.ln-path-no', `第 ${i + 1} 幕`, p.consequence ? ' ' : null, p.consequence ? ConsequenceTag() : null,
                p.harmful ? ' ' : null, p.harmful ? h('span.ln-tag.is-bad', icon('danger'), h('span', downgraded ? '有害選擇・造成結局降級' : '有害選擇')) : null), step.text),
              h('p', h('span.muted', '你的選擇：'), c.label, ' ', VerdictTag(scoreKind(p.score))),
              p.score !== 2 ? h('p', h('span.muted', '最符合指引：'), bestC.label) : null,
              h('p.small', p.feedback),
              h('div.ln-meta', CiteChip(p.cite, c.source), h('button.ln-linkbtn', { type: 'button', onclick: () => rewind(i), 'aria-label': `回到第 ${i + 1} 幕嘗試其他選項` }, icon('arrow'), '嘗試其他選項')));
          }))),
        toolLinks(k.topics),
        h('div.ln-actions',
          !res.optimal && firstMiss >= 0 ? h('button.btn.btn-primary', { type: 'button', onclick: () => rewind(firstMiss) }, arrowIcon('left'), downgraded ? `回到第 ${firstMiss + 1} 幕（造成降級）重選` : res.outcome === 'good' ? `回到第 ${firstMiss + 1} 幕再試一次` : `回到第 ${firstMiss + 1} 幕找更好的結局`) : null,
          h('button.btn', { class: res.optimal ? 'btn-primary' : '', type: 'button', onclick: () => start(k.id) }, '重新演練'),
          nextCase && nextCase.id !== k.id ? h('button.btn', { type: 'button', onclick: () => start(nextCase.id) }, `下一個情境：${nextCase.title}`, arrowIcon()) : null,
          h('button.btn.btn-ghost', { type: 'button', onclick: () => drawList(k.id) }, '回情境列表'))));
    focusTo(head);
    ctx.announce(`${res.outcomeLabel}${downgraded ? `（因第 ${harmIdx.map((i) => i + 1).join('、')} 幕的有害選擇，由理想結局降級）` : ''}${isNew && !downgraded ? '（新解鎖）' : ''}。得分 ${res.score} ／ ${res.caseMaxScore} 分。已解鎖結局 ${got}/${ends.length}`);
  }

  const startId = initial?.get('case');
  if (startId && getCase(startId)) { st.caseId = startId; drawPlayer(null); } else drawList(null);
  return () => {};
}

function VerdictTagText(score) { return score === 2 ? '最符合指引' : score === 1 ? '可接受，但非最佳' : '不符合指引或有風險'; }
