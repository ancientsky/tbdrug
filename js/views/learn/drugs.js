// 藥物卡：可展開的藥物與複方卡片、搜尋與分類、兩藥並排比較、自我測驗（遮住一個欄位）。
import { h, icon, mount, Badge, CiteChip, DataTable, EmptyState, textField, selectField, segmented, toggle } from '../../ui/index.js';
import { DRUG_CARDS, FDC_CARDS, getDrugCard, searchDrugCards } from '../../content/drugs.js';
import { progress, arrowIcon, chevIcon, focusTo, setLearnQuery, highlight, SectionHead, toolLinks } from './common.js';

const LINE_LABEL = { first: '第一線', second: '第二線', ltbi: 'LTBI' };
const LINE_TONE = { first: 'primary', second: 'accent', ltbi: 'info' };

/** 可遮住做自我測驗的欄位（值皆直接取自資料）。 */
const FIELDS = {
  adult: { label: '成人劑量', get: (d) => d.dose.adult },
  max: { label: '最大劑量', get: (d) => d.dose.max },
  common: { label: '常見不良反應', get: (d) => d.adverse.common },
  renal: { label: '腎功能不全', get: (d) => d.renal },
  pregnancy: { label: '懷孕', get: (d) => d.pregnancy },
  mechanism: { label: '作用機轉', get: (d) => d.mechanism },
};
const asNode = (v, term) => (Array.isArray(v) ? (v.length ? h('ul.ln-list', v.map((x) => h('li', highlight(x, term)))) : h('span.muted', '—')) : (v ? highlight(v, term) : h('span.muted', '—')));

export function renderDrugs(host, { ctx, initial }) {
  const root = h('div.ln-drugs'); host.append(root);
  const st = { term: initial?.get('q') || '', line: '', drill: false, hide: 'adult', open: new Set(initial?.get('drug') ? [initial.get('drug')] : []), a: initial?.get('a') || 'INH', b: initial?.get('b') || 'RMP' };
  const sync = () => setLearnQuery({ tab: 'drugs', q: st.term, a: st.a, b: st.b });

  const q = textField({ label: '搜尋藥物', name: 'drug-q', type: 'search', placeholder: '例如：視神經、rifampin、透析', value: st.term, hint: '可搜尋縮寫、學名、不良反應、交互作用等全文' });
  const line = segmented({ label: '分類', name: 'drug-line', options: [{ value: '', label: '全部' }, { value: 'first', label: '第一線' }, { value: 'second', label: '第二線' }, { value: 'ltbi', label: 'LTBI' }, { value: 'fdc', label: '複方' }], value: st.line });
  const drill = toggle({ label: '自我測驗模式', name: 'drug-drill', value: st.drill, hint: '遮住一個欄位，先想答案再揭曉', onText: '開', offText: '關' });
  const hide = selectField({ label: '要遮住的欄位', name: 'drug-hide', options: Object.entries(FIELDS).map(([value, f]) => ({ value, label: f.label })), value: st.hide });
  hide.el.hidden = !st.drill;
  const tally = h('p.ln-drill-tally', { role: 'status', hidden: !st.drill });
  const count = h('p.ln-count', { role: 'status' });
  const grid = h('ul.ln-drug-grid', { 'aria-label': '藥物卡' });
  const fdcWrap = h('section', { 'aria-labelledby': 'fdc-h' });

  const drawTally = () => { const d = progress.get('drill'); tally.textContent = `本機紀錄：記住了 ${d.known} 次・再複習 ${d.review} 次`; };

  function drugCard(d) {
    const open = st.open.has(d.id);
    const hid = `drug-h-${d.id}`; const bodyId = `drug-b-${d.id}`;
    const term = st.term.trim();
    const hidden = st.drill ? st.hide : null;
    const field = (key, label, value) => {
      if (hidden === key) {
        const slot = h('dd.ln-hidden-slot');
        const reveal = h('button.btn.btn-sm.ln-reveal', { type: 'button', 'aria-label': `揭曉 ${d.abbr} 的${label}`, onclick: () => {
          mount(slot, h('div.ln-revealed', asNode(value, term)), h('div.ln-drill-rate', h('span.small.muted', '你答對了嗎？'),
            h('button.btn.btn-sm', { type: 'button', onclick: (e) => rate(e, 'known') }, icon('success'), '記住了'),
            h('button.btn.btn-sm', { type: 'button', onclick: (e) => rate(e, 'review') }, icon('info'), '再複習')));
          slot.querySelector('.ln-revealed').setAttribute('tabindex', '-1'); slot.querySelector('.ln-revealed').focus();
          ctx.announce(`${label}：${Array.isArray(value) ? value.join('；') : value}`);
        } }, icon('lock'), '先想一想，再揭曉');
        const rate = (e, kind) => {
          const cur = progress.get('drill'); progress.set({ drill: { ...cur, [kind]: cur[kind] + 1 } }); drawTally();
          const box = e.currentTarget.parentElement; mount(box, h('span.ln-tag', { class: kind === 'known' ? 'is-good' : 'is-mid' }, icon(kind === 'known' ? 'success' : 'info'), kind === 'known' ? '已記錄：記住了' : '已記錄：再複習'));
          ctx.announce(kind === 'known' ? '已記錄：記住了' : '已記錄：再複習');
        };
        mount(slot, reveal);
        return [h('dt', label), slot];
      }
      return [h('dt', label), h('dd', asNode(value, term))];
    };
    return h('li', h('article.ln-drug', { class: [open ? 'is-open' : '', `line-${d.line}`].join(' '), 'aria-labelledby': hid },
      h('div.ln-drug-face',
        h('div.ln-drug-id',
          h('span.ln-drug-abbr', { lang: 'en' }, highlight(d.abbr, term)),
          Badge(LINE_LABEL[d.line] || d.line, LINE_TONE[d.line])),
        h('h3.ln-drug-name', { id: hid }, h('span', { lang: 'en' }, highlight(d.name, term)), h('span.ln-drug-zh', highlight(d.zh, term))),
        h('dl.ln-drug-quick', field('adult', '成人劑量', d.dose.adult), field('max', '最大劑量', d.dose.max))),
      h('div.ln-drug-body', { id: bodyId, hidden: !open },
        h('dl.ln-drug-dl',
          field('mechanism', '作用機轉', d.mechanism),
          h('dt', '兒童劑量'), h('dd', asNode(d.dose.pediatric, term)),
          d.dose.notes.length ? [h('dt', '劑量備註'), h('dd', asNode(d.dose.notes, term))] : null,
          field('renal', '腎功能不全', d.renal),
          field('pregnancy', '懷孕', d.pregnancy),
          field('common', '常見不良反應', d.adverse.common),
          h('dt', '少見不良反應'), h('dd', asNode(d.adverse.rare, term)),
          h('dt', '監測'), h('dd', asNode(d.monitoring, term)),
          h('dt', '交互作用'), h('dd', asNode(d.interactions, term)),
          h('dt', '臨床要點'), h('dd', asNode(d.pearls, term)),
          h('dt', '與食物'), h('dd', asNode(d.food, term))),
        h('div.ln-meta', CiteChip(d.cite, d.source))),
      h('div.ln-drug-actions',
        h('button.btn.btn-sm.ln-flip-btn', { type: 'button', 'aria-expanded': String(open), 'aria-controls': bodyId, onclick: (e) => {
          const btn = e.currentTarget; const art = btn.closest('.ln-drug'); const body = art.querySelector('.ln-drug-body');
          const now = body.hidden; body.hidden = !now; art.classList.toggle('is-open', now); btn.setAttribute('aria-expanded', String(now));
          btn.lastChild.textContent = now ? '收合' : '翻開完整卡片';
          btn.querySelector('svg').classList.toggle('ln-up', now);
          if (now) st.open.add(d.id); else st.open.delete(d.id);
        } }, chevIcon(open ? 'up' : 'down'), h('span', open ? '收合' : '翻開完整卡片')),
        h('button.btn.btn-sm.btn-ghost', { type: 'button', 'aria-pressed': String(st.a === d.id || st.b === d.id), 'aria-label': `把 ${d.abbr} 加入比較`, onclick: () => addCompare(d.id) }, icon('copy'), '比較'))));
  }

  function fdcCard(f) {
    const hid = `fdc-h-${f.id}`;
    return h('li', h('article.ln-fdc', { 'aria-labelledby': hid },
      h('h4', { id: hid, lang: 'en' }, f.names[0]),
      f.names.length > 1 ? h('p.small.muted', { lang: 'en' }, `又名：${f.names.slice(1).join('、')}`) : null,
      h('ul.ln-chips', { 'aria-label': '每錠成分' }, Object.entries(f.components).map(([k, mg]) => h('li', h('strong', { lang: 'en' }, k), h('span.num', ` ${mg} mg`)))),
      DataTable({ caption: `${f.names[0]} 依體重之每日（次）錠數`, captionHidden: true, columns: [{ key: 'range', label: '體重' }, { key: 'tablets', label: '錠數', numeric: true }, { key: 'note', label: '備註' }], rows: f.dosing, rowHeader: 'range', empty: '—' }),
      f.notes.length ? h('ul.ln-list.small', f.notes.map((n) => h('li', n))) : null,
      h('div.ln-meta', CiteChip(f.cite, 'TW'))));
  }

  /* ───────── compare ───────── */
  const cmpA = selectField({ label: '藥物 A', name: 'cmp-a', options: DRUG_CARDS.map((d) => ({ value: d.id, label: `${d.abbr}　${d.name}` })), value: st.a });
  const cmpB = selectField({ label: '藥物 B', name: 'cmp-b', options: DRUG_CARDS.map((d) => ({ value: d.id, label: `${d.abbr}　${d.name}` })), value: st.b });
  const cmpOut = h('div.ln-compare-out');
  const ROWS = [
    ['類別', (d) => LINE_LABEL[d.line] || d.line], ['作用機轉', (d) => d.mechanism], ['成人劑量', (d) => d.dose.adult], ['兒童劑量', (d) => d.dose.pediatric],
    ['最大劑量', (d) => d.dose.max], ['腎功能不全', (d) => d.renal], ['懷孕', (d) => d.pregnancy], ['常見不良反應', (d) => d.adverse.common],
    ['少見不良反應', (d) => d.adverse.rare], ['監測', (d) => d.monitoring], ['交互作用', (d) => d.interactions], ['與食物', (d) => d.food],
  ];
  function drawCompare(announce) {
    st.a = cmpA.value; st.b = cmpB.value; sync();
    const A = getDrugCard(st.a); const B = getDrugCard(st.b);
    mount(cmpOut, A && B ? h('div.ln-compare-table', DataTable({
      caption: `${A.abbr} 與 ${B.abbr} 並排比較`, rowHeader: 'k',
      columns: [{ key: 'k', label: '項目' }, { key: 'a', label: A.abbr, render: (r) => asNode(r.fa(A)) }, { key: 'b', label: B.abbr, render: (r) => asNode(r.fa(B)) }],
      rows: ROWS.map(([k, fa]) => ({ k, fa })),
    }), h('div.ln-meta', h('span.small.muted', `${A.abbr}：`), CiteChip(A.cite, A.source), h('span.small.muted', `${B.abbr}：`), CiteChip(B.cite, B.source))) : null);
    grid.querySelectorAll('button[aria-pressed]').forEach((b) => { const id = b.closest('li').querySelector('.ln-drug-name').id.replace('drug-h-', ''); b.setAttribute('aria-pressed', String(id === st.a || id === st.b)); });
    if (announce) ctx.announce(`比較 ${A.abbr} 與 ${B.abbr}`);
  }
  cmpA.on(() => drawCompare(true)); cmpB.on(() => drawCompare(true));
  const swap = h('button.btn.btn-sm', { type: 'button', onclick: () => { const a = cmpA.value; cmpA.value = cmpB.value; cmpB.value = a; drawCompare(true); } }, icon('arrow'), '交換');
  const cmpSection = h('section.card.ln-compare-card', { 'aria-labelledby': 'cmp-h' },
    h('h3#cmp-h', { tabindex: '-1' }, icon('copy'), '兩藥並排比較'),
    h('div.ln-compare-pick', cmpA, swap, cmpB), cmpOut);
  let toggleSlot = 'b';
  function addCompare(id) {
    if (st.a === id || st.b === id) { focusTo(cmpSection.querySelector('h3')); return; }
    if (toggleSlot === 'b') cmpB.value = id; else cmpA.value = id;
    toggleSlot = toggleSlot === 'b' ? 'a' : 'b';
    drawCompare(true);
    focusTo(cmpSection.querySelector('h3'));
  }

  /* ───────── list ───────── */
  let timer = null;
  function draw(announce) {
    st.term = q.value; st.line = line.value || ''; sync();
    const term = st.term.trim();
    const drugs = (term ? searchDrugCards(term) : DRUG_CARDS).filter((d) => !st.line || d.line === st.line);
    const fdcs = st.line && st.line !== 'fdc' ? [] : FDC_CARDS.filter((f) => !term || JSON.stringify(f).toLowerCase().includes(term.toLowerCase()));
    const showDrugs = st.line !== 'fdc';
    count.textContent = `${showDrugs ? `藥物卡 ${drugs.length} 張` : ''}${showDrugs && fdcs.length ? '・' : ''}${fdcs.length ? `複方 ${fdcs.length} 種` : ''}` || '沒有符合的卡片';
    mount(grid, showDrugs ? (drugs.length ? drugs.map(drugCard) : h('li', EmptyState({ title: '沒有符合的藥物', text: '請換個關鍵字。', icon: 'search', level: 3 }))) : null);
    grid.hidden = !showDrugs;
    mount(fdcWrap, fdcs.length ? [h('h3#fdc-h', icon('pill'), '固定成分複方'), h('p.small.muted', '每錠成分與依體重之錠數；實際處方請用工具試算。'), h('ul.ln-fdc-grid', fdcs.map(fdcCard))] : null);
    fdcWrap.hidden = !fdcs.length;
    drawCompare(false);
    if (announce) { clearTimeout(timer); timer = setTimeout(() => ctx.announce(count.textContent), 400); }
  }
  q.input.addEventListener('input', () => draw(true));
  line.on(() => draw(true));
  drill.on((v) => { st.drill = v; hide.el.hidden = !v; tally.hidden = !v; drawTally(); draw(false); ctx.announce(v ? `自我測驗模式已開啟：遮住「${FIELDS[st.hide].label}」` : '自我測驗模式已關閉'); });
  hide.on((v) => { st.hide = v; draw(false); ctx.announce(`改為遮住「${FIELDS[v].label}」`); });

  mount(root,
    SectionHead('藥物卡', '13 種抗結核藥與 8 種複方的教學摘要。翻開卡片看完整內容、挑兩種藥並排比較，或打開自我測驗模式遮住一個欄位練習記憶。'),
    h('div.ln-drug-tools', h('div.ln-toolbar', q, line), h('div.ln-toolbar.ln-drill-bar', drill, hide, tally)),
    count,
    h('div.ln-drug-layout', h('div.stack', grid, fdcWrap), cmpSection),
    toolLinks(['dosing', 'adverse'], { title: '用工具計算實際劑量' }));
  drawTally(); draw(false);
  return () => clearTimeout(timer);
}
