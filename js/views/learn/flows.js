// 流程圖：逐步走訪指引流程圖（圖 3-1、5-1、10-1、10-2），另有全圖文字版；以及可播放／拖曳的標準治療時間軸。
import { h, icon, mount, uid, Badge, CiteChip, radioGroup, segmented } from '../../ui/index.js';
import { FLOWS, getFlow, walkFlow, TREATMENT_TIMELINE } from '../../content/flows.js';
import { progress, arrowIcon, focusTo, setLearnQuery, reducedMotion, SectionHead, TOOLS } from './common.js';

const FLOW_TOOL = { 'tb-diagnosis': '/diagnosis', hepatotoxicity: '/adverse', 'ltbi-pathway': '/ltbi', 'ltbi-lft': '/ltbi' };
const TYPE_META = { start: { label: '起點', icon: 'arrow' }, action: { label: '處置', icon: 'check' }, decision: { label: '判斷', icon: 'logic' } };
const TONE_META = { success: { label: '結論', icon: 'success' }, info: { label: '結論', icon: 'info' }, warning: { label: '結論・需注意', icon: 'warning' }, danger: { label: '結論・重要', icon: 'danger' } };
const nodeMeta = (n) => (n.type === 'result' ? TONE_META[n.tone] || TONE_META.info : TYPE_META[n.type]);

export function renderFlows(host, { ctx, initial }) {
  const root = h('div.ln-flows'); host.append(root);
  const startFlow = getFlow(initial?.get('flow')) ? initial.get('flow') : FLOWS[0].id;
  const st = { flowId: startFlow, choices: [], mode: 'walk' };
  const sync = () => setLearnQuery({ tab: 'flows', flow: st.flowId });

  const picker = radioGroup({ label: '選擇流程圖', name: 'flow-pick', options: FLOWS.map((f) => ({ value: f.id, label: f.title, description: f.description })), value: st.flowId, vertical: false });
  picker.el.classList.add('ln-flow-picker');
  const mode = segmented({ label: '檢視方式', name: 'flow-mode', options: [{ value: 'walk', label: '逐步走訪' }, { value: 'map', label: '全圖文字版' }], value: st.mode });
  const stage = h('div.ln-flow-stage');
  picker.on((v) => { st.flowId = v; st.choices = []; sync(); draw(null); ctx.announce(`已選擇：${getFlow(v).title}`); });
  mode.on((v) => { st.mode = v; draw(null); ctx.announce(v === 'map' ? '已切換為全圖文字版' : '已切換為逐步走訪'); });

  function choose(i) { st.choices = [...st.choices, i]; draw('last'); }
  function rewindTo(k) { st.choices = st.choices.slice(0, k); draw('last'); ctx.announce('已回到該判斷點，可選擇其他答案'); }

  function draw(focus) {
    const flow = getFlow(st.flowId);
    const res = walkFlow(flow.id, st.choices);
    if (res.complete) {
      const f = progress.get('flows');
      if (!f[flow.id]) progress.set({ flows: { ...f, [flow.id]: true } });
    }
    const tool = FLOW_TOOL[flow.id];
    const head = h('div.ln-flow-head',
      h('h3', { id: 'flow-title' }, flow.title),
      h('p.muted', flow.description, ' ', CiteChip(flow.cite, flow.source)));
    if (st.mode === 'map') { mount(stage, head, flowMap(flow, res)); return; }

    let decisionK = 0;
    const chain = h('ol.ln-chain', { 'aria-labelledby': 'flow-title' }, res.path.map((id, idx) => {
      const n = flow.nodes[id]; const m = nodeMeta(n); const isLast = idx === res.path.length - 1;
      const myK = n.type === 'decision' ? decisionK++ : null;
      const chosen = n.type === 'decision' && !isLast ? n.options[st.choices[myK]] : null;
      const title = h('h4.ln-node-text', { tabindex: isLast ? '-1' : null }, n.text);
      const li = h('li.ln-node', { class: [`type-${n.type}`, n.tone ? `tone-${n.tone}` : '', isLast ? 'is-current' : 'is-past'].join(' '), 'aria-current': isLast ? 'step' : null },
        h('span.ln-node-dot', { 'aria-hidden': 'true' }, icon(m.icon)),
        h('div.ln-node-card',
          h('p.ln-node-kind', m.label),
          title,
          n.detail ? h('p.ln-node-detail', n.detail) : null,
          h('div.ln-meta', CiteChip(n.cite, flow.source)),
          chosen ? h('p.ln-node-chosen', h('span.ln-tag.is-good', icon('check'), h('span', '你的選擇')), h('strong', chosen.label),
            h('button.ln-linkbtn', { type: 'button', onclick: () => rewindTo(myK), 'aria-label': `回到「${n.text}」改選` }, icon('arrow'), '改選')) : null,
          isLast && n.type === 'decision' ? h('div.ln-node-options', { role: 'group', 'aria-label': `選項：${n.text}` },
            n.options.map((o, i) => h('button.btn.ln-node-opt', { type: 'button', onclick: () => { choose(i); ctx.announce(`選擇：${o.label}`); } }, h('span', o.label), arrowIcon()))) : null,
          isLast && n.type === 'result' ? h('div.ln-node-end',
            h('p.ln-tag.is-good', icon('success'), h('span', '流程走完')),
            h('div.ln-actions',
              h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => { st.choices = []; draw('last'); ctx.announce('已重新開始'); } }, '重新走一次'),
              st.choices.length ? h('button.btn.btn-sm', { type: 'button', onclick: () => rewindTo(st.choices.length - 1) }, icon('arrow'), '回上一個判斷') : null,
              tool ? h('a.btn.btn-sm.btn-ghost', { href: `#${tool}` }, icon(TOOLS[tool].icon), `用「${TOOLS[tool].label}」實際判定`) : null)) : null));
      return li;
    }));
    const steps = st.choices.length;
    mount(stage, head,
      h('div.ln-flow-bar', h('p.small.muted', { role: 'status' }, res.complete ? `已抵達結論（做了 ${steps} 個判斷）` : `已做 ${steps} 個判斷，請在最下方的判斷點選擇`),
        steps ? h('button.btn.btn-sm.btn-ghost', { type: 'button', onclick: () => { st.choices = []; draw('last'); ctx.announce('已重新開始'); } }, '從頭開始') : null),
      chain);
    if (focus === 'last') focusTo(chain.lastElementChild.querySelector('h4'));
    if (res.complete && focus) ctx.announce(`結論：${res.end.text}`);
  }

  /** 全圖文字版：所有節點依走訪順序（BFS）列出，連線以文字呈現，可跳到目標節點。 */
  function flowMap(flow, res) {
    const order = []; const seen = new Set([flow.start]); const queue = [flow.start];
    while (queue.length) {
      const id = queue.shift(); order.push(id); const n = flow.nodes[id];
      const outs = n.type === 'decision' ? n.options.map((o) => o.next) : (n.next ? [n.next] : []);
      outs.forEach((x) => { if (!seen.has(x) && flow.nodes[x]) { seen.add(x); queue.push(x); } });
    }
    const visited = new Set(res.path);
    const anchor = (id) => `flowmap-${flow.id}-${id}`;
    const jump = (id) => { const t = document.getElementById(anchor(id)); if (t) focusTo(t.querySelector('h4')); };
    return h('ol.ln-map', { 'aria-label': `${flow.title}：全部節點` }, order.map((id, i) => {
      const n = flow.nodes[id]; const m = nodeMeta(n);
      const outs = n.type === 'decision' ? n.options.map((o) => ({ label: o.label, to: o.next })) : (n.next ? [{ label: '下一步', to: n.next }] : []);
      return h('li.ln-map-node', { id: anchor(id), class: [`type-${n.type}`, n.tone ? `tone-${n.tone}` : '', visited.has(id) ? 'is-visited' : ''].join(' ') },
        h('p.ln-node-kind', h('span.ln-map-no', `節點 ${i + 1}`), icon(m.icon), m.label, visited.has(id) ? h('span.ln-tag.is-good', icon('check'), h('span', '已走過')) : null),
        h('h4', { tabindex: '-1' }, n.text),
        n.detail ? h('p.ln-node-detail', n.detail) : null,
        outs.length ? h('ul.ln-map-edges', outs.map((o) => h('li', h('span.ln-edge-label', o.label), arrowIcon(),
          h('button.ln-linkbtn', { type: 'button', onclick: () => jump(o.to) }, `節點 ${order.indexOf(o.to) + 1}：${flow.nodes[o.to].text}`)))) : h('p.small.muted', '（終點）'),
        h('div.ln-meta', CiteChip(n.cite, flow.source)));
    }));
  }

  mount(root,
    SectionHead('流程圖', '把指引中的流程圖拆成一個一個判斷點：依病人狀況選擇，流程會逐步展開；也可切換成全圖文字版一次瀏覽所有路徑。'),
    h('section.card.ln-flow-card', { 'aria-label': '指引流程圖' }, picker, mode, stage),
    timelineSection(ctx));
  draw(null);
  return () => { timelineCleanup?.(); };
}

/* ───────── treatment timeline ───────── */
let timelineCleanup = null;
function timelineSection(ctx) {
  const T = TREATMENT_TIMELINE;
  const endTx = Math.max(...T.phases.map((p) => p.endDay));
  const maxDay = Math.max(endTx, ...T.milestones.map((m) => m.day));
  const W = 640; const P = 16; const split = 0.72; // 治療期佔 72%，完治後追蹤壓縮於右側
  const xOf = (d) => (d <= endTx ? P + (d / endTx) * (W - 2 * P) * split : P + (W - 2 * P) * split + ((d - endTx) / (maxDay - endTx)) * (W - 2 * P) * (1 - split));
  const phaseAt = (d) => T.phases.find((p) => d >= p.startDay && d < p.endDay) || null;
  const months = (d) => (d / 30).toFixed(d % 30 ? 1 : 0);

  const ms = T.milestones;
  const svg = h('svg.ln-tl-svg', { viewBox: `0 -10 ${W} 160`, role: 'img', 'aria-labelledby': 'tl-svg-title' },
    h('title', { id: 'tl-svg-title' }, `${T.title}：加強期第 0–60 天、持續期第 60–180 天，完治後追蹤至第 ${maxDay} 天；完整文字說明見下方清單。`),
    T.phases.map((p, i) => h('g', null,
      h('rect', { class: `ln-tl-phase ph-${i}`, x: xOf(p.startDay) + 1, y: 56, width: xOf(p.endDay) - xOf(p.startDay) - 2, height: 34, rx: 8 }),
      h('text', { class: `ln-tl-plabel pl-${i}`, x: (xOf(p.startDay) + xOf(p.endDay)) / 2, y: 78, 'text-anchor': 'middle' }, p.label))),
    h('rect', { class: 'ln-tl-follow', x: xOf(endTx) + 1, y: 66, width: xOf(maxDay) - xOf(endTx) - 2, height: 14, rx: 7 }),
    h('text', { class: 'ln-tl-tick', x: (xOf(endTx) + xOf(maxDay)) / 2, y: 104, 'text-anchor': 'middle' }, '完治後追蹤（壓縮比例）'),
    [0, 30, 60, 90, 120, 150, 180].map((d) => h('g', null, h('line', { class: 'ln-tl-axis', x1: xOf(d), x2: xOf(d), y1: 92, y2: 98 }), h('text', { class: 'ln-tl-tick', x: xOf(d), y: 120, 'text-anchor': d === 0 ? 'start' : 'middle' }, `${d / 30}月`))),
    [360, 540].map((d) => h('text', { class: 'ln-tl-tick', x: xOf(d), y: 120, 'text-anchor': d === maxDay ? 'end' : 'middle' }, `${d / 30}月`)),
    ms.map((m, i) => {
      const up = i > 0 && xOf(m.day) - xOf(ms[i - 1].day) < 20 && !(i > 1 && xOf(ms[i - 1].day) - xOf(ms[i - 2].day) < 20);
      const cy = up ? 4 : 24;
      return h('g', { class: `ln-tl-ms kind-${m.kind}`, dataset: { i: String(i) } },
        h('line', { class: 'ln-tl-stem', x1: xOf(m.day), x2: xOf(m.day), y1: cy + 6, y2: 56 }),
        h('circle', { cx: xOf(m.day), cy, r: 9 }),
        h('text', { class: 'ln-tl-num', x: xOf(m.day), y: cy + 4, 'text-anchor': 'middle' }, String(i + 1)));
    }),
    h('g', { class: 'ln-tl-cursor' }, h('line', { x1: 0, x2: 0, y1: 40, y2: 100 }), h('polygon', { points: '-7,134 7,134 0,124' })));
  const cursor = svg.querySelector('.ln-tl-cursor');

  const rid = uid('tl');
  const range = h('input.ln-tl-range', { id: rid, type: 'range', min: '0', max: String(maxDay), step: '1', value: '0' });
  const readout = h('div.ln-tl-readout');
  const msList = h('ol.ln-ms-list', { 'aria-label': '時間點清單' });
  const playBtn = h('button.btn.btn-primary.btn-sm', { type: 'button', 'aria-pressed': 'false' });
  const nextBtn = h('button.btn.btn-sm', { type: 'button' }, '下一個時間點', arrowIcon());
  const resetBtn = h('button.btn.btn-sm.btn-ghost', { type: 'button' }, '回到第 0 天');
  let day = 0; let raf = 0; let last = 0; let playing = false;

  const valueText = (d) => { const p = phaseAt(d); return `第 ${d} 天（約 ${months(d)} 個月）：${p ? `${p.label}，${p.drugs.join('、')}` : (d >= endTx ? '已完治，追蹤期' : '')}`; };
  function setDay(d, { fromUser } = {}) {
    day = Math.max(0, Math.min(maxDay, Math.round(d)));
    range.value = String(day); range.setAttribute('aria-valuetext', valueText(day));
    cursor.setAttribute('transform', `translate(${xOf(day).toFixed(1)} 0)`);
    const p = phaseAt(day);
    const passed = ms.filter((m) => m.day <= day); const lastM = passed.at(-1); const nextM = ms.find((m) => m.day > day);
    svg.querySelectorAll('.ln-tl-ms').forEach((g) => g.classList.toggle('is-passed', ms[Number(g.dataset.i)].day <= day));
    svg.querySelectorAll('.ln-tl-phase, .ln-tl-plabel').forEach((r) => r.classList.toggle('is-active', T.phases[Number(/(?:ph|pl)-(\d)/.exec(r.getAttribute('class'))[1])] === p));
    msList.querySelectorAll('li').forEach((li, i) => { li.classList.toggle('is-passed', ms[i].day <= day); if (ms[i] === lastM) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    mount(readout,
      h('p.ln-tl-day', h('strong.num', `第 ${day} 天`), h('span.muted', `約 ${months(day)} 個月`)),
      p ? h('p.ln-tl-phase-now', Badge(p.label, 'primary'), p.drugs.map((dname) => h('span.ln-drugchip', { lang: 'en' }, dname)))
        : h('p.ln-tl-phase-now', Badge(day >= endTx ? '已完治・追蹤期' : '—', 'success', 'success')),
      lastM ? h('p.small', h('span.muted', '最近的時間點：'), `${lastM.label}（第 ${lastM.day} 天）`) : null,
      nextM ? h('p.small', h('span.muted', '下一個：'), `${nextM.label}（第 ${nextM.day} 天）`) : null);
    if (fromUser) { /* aria-valuetext carries the announcement */ }
  }
  function stop() { playing = false; cancelAnimationFrame(raf); playBtn.setAttribute('aria-pressed', 'false'); mount(playBtn, icon('arrow'), '播放'); }
  function tick(t) {
    if (!playing) return;
    const dt = last ? (t - last) / 1000 : 0; last = t;
    const speed = day < endTx ? 30 : 120; // 天／秒：治療期較慢，追蹤期快轉
    setDay(day + dt * speed);
    if (day >= maxDay) { stop(); ctx.announce('時間軸播放完畢'); return; }
    raf = requestAnimationFrame(tick);
  }
  function play() {
    if (playing) { stop(); ctx.announce(`已暫停於${valueText(day)}`); return; }
    if (reducedMotion()) { stepNext(); return; } // 減少動態：不做連續動畫，改為逐點跳躍
    if (day >= maxDay) setDay(0);
    playing = true; last = 0; playBtn.setAttribute('aria-pressed', 'true'); mount(playBtn, icon('pause'), '暫停');
    raf = requestAnimationFrame(tick);
  }
  function stepNext() {
    stop();
    const nextM = ms.find((m) => m.day > day) || ms[0];
    setDay(nextM.day);
    ctx.announce(`第 ${nextM.day} 天：${nextM.label}`);
  }
  playBtn.addEventListener('click', play); nextBtn.addEventListener('click', stepNext);
  resetBtn.addEventListener('click', () => { stop(); setDay(0); ctx.announce(valueText(0)); });
  range.addEventListener('input', () => { stop(); setDay(Number(range.value), { fromUser: true }); });
  stop();

  mount(msList, ms.map((m, i) => h('li.ln-ms', { class: `kind-${m.kind}` },
    h('button.ln-ms-day', { type: 'button', onclick: () => { stop(); setDay(m.day); ctx.announce(`第 ${m.day} 天：${m.label}`); } }, h('span.ln-ms-num', { 'aria-hidden': 'true' }, String(i + 1)), h('span.num', `第 ${m.day} 天`), h('span.sr-only', `：跳到「${m.label}」`)),
    h('div.ln-ms-body', h('strong', m.label), m.detail ? h('p.small', m.detail) : null, h('div.ln-meta', CiteChip(m.cite, T.source))))));

  setDay(0);
  timelineCleanup = () => { playing = false; cancelAnimationFrame(raf); };
  const noMotion = reducedMotion();
  return h('section.card.ln-tl-card', { 'aria-labelledby': 'tl-h' },
    h('h3#tl-h', icon('calendar'), T.title),
    h('p.muted', '按「播放」看療程隨時間推進，或拖曳滑桿／點選時間點，查看當天所在的治療期、用藥與應做的檢查。', ' ', CiteChip(T.cite, T.source)),
    noMotion ? h('p.small.muted', icon('info'), ' 已偵測到「減少動態效果」設定：播放會改為逐一跳到下一個時間點。') : null,
    h('figure.ln-tl-figure', svg, h('figcaption.sr-only', '圖形之文字說明見下方「治療期」與「時間點清單」。')),
    h('div.ln-tl-controls',
      h('div.field.ln-tl-slider', h('label.field-label', { for: rid }, '治療第幾天'), range),
      h('div.ln-actions', playBtn, nextBtn, resetBtn)),
    readout,
    h('div.ln-tl-text',
      h('section', { 'aria-labelledby': 'tl-ph-h' }, h('h4#tl-ph-h', '治療期'),
        h('ul.ln-phase-list', T.phases.map((p, i) => h('li', { class: `ph-${i}` },
          h('p', h('strong', p.label), h('span.num.muted', `　第 ${p.startDay}–${p.endDay} 天`)),
          h('p', p.drugs.map((dname) => h('span.ln-drugchip', { lang: 'en' }, dname))),
          h('p.small', p.note), h('div.ln-meta', CiteChip(p.cite, T.source)))))),
      h('section', { 'aria-labelledby': 'tl-ms-h' }, h('h4#tl-ms-h', '時間點清單'), msList),
      h('section', { 'aria-labelledby': 'tl-rec-h' }, h('h4#tl-rec-h', '定期項目'),
        h('ul.ln-phase-list', T.recurring.map((r) => h('li', h('p', h('strong', r.label), h('span.muted.num', `　每 ${r.everyDays} 天`)), h('div.ln-meta', CiteChip(r.cite, T.source))))))));
}
