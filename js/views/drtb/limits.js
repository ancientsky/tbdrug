// 抗藥性結核（#/drtb）—「限制與但書」：直接列出引擎的 DR_LIMITATIONS（與 docs/mdr 的限制文件同一來源）。
import { h, icon, Badge, textField, toggle } from '../../ui/index.js';
import { DR_LIMITATIONS } from '../../engine/index.js';

/* 代碼字首之意義見 js/engine/drtb-data.js（A／B＝台灣指引；F＝WHO 文件；AV＝可得性；T＝本工具之取捨）。 */
const GROUPS = [
  { key: 'A', title: '台灣指引內部不一致之處', test: (c) => /^A\d/.test(c) },
  { key: 'B', title: '台灣指引未規定或未涵蓋之處', test: (c) => /^B\d/.test(c) },
  { key: 'F', title: 'WHO 文件：未能查證或內部不一致之處', test: (c) => /^F/.test(c) },
  { key: 'AV', title: '台灣藥品可得性：尚未確認之項目', test: (c) => /^AV/.test(c) },
  { key: 'T', title: '本工具的取捨（非指引條文）', test: (c) => /^T\d/.test(c) },
  { key: 'other', title: '其他', test: () => true },
];
const groupOf = (code) => GROUPS.find((g) => g.test(code)).key;

/**
 * LimitsSection() → { el, heading, setRelevant(codes:string[]|null), show(onlyRelevant) }
 * 可用關鍵字搜尋；有結果時可只看「與本次結果相關」的項目。
 */
export function LimitsSection() {
  let relevant = null; let expand = false; const openGroups = new Set();
  const heading = h('h2#dr-limits-h.card-title', { tabindex: '-1' }, '限制與但書');
  const search = textField({ label: '搜尋限制與但書', name: 'dr-lim-q', placeholder: '例如：linezolid、腎功能、XDR', hint: `共 ${DR_LIMITATIONS.length} 項，依來源分組（點選各組展開）；可輸入代碼、主題或內文關鍵字` });
  search.input.type = 'search';
  const only = toggle({ label: '只顯示與本次結果相關的項目', name: 'dr-lim-only', value: false });
  const status = h('p.dr-lim-status.small', { role: 'status' });
  const list = h('div.dr-lim-groups');
  const hay = new Map(DR_LIMITATIONS.map((l) => [l.code, [l.code, l.topic, l.statement, l.handling, ...(l.refs || [])].join(' ').toLowerCase()]));

  function draw() {
    const q = search.value.toLowerCase();
    const rel = relevant ? new Set(relevant) : null;
    only.el.hidden = !rel;
    const useRel = rel && only.value;
    const items = DR_LIMITATIONS.filter((l) => (!q || hay.get(l.code).includes(q)) && (!useRel || rel.has(l.code)));
    status.textContent = `顯示 ${items.length}／${DR_LIMITATIONS.length} 項${rel ? `；其中與本次結果相關者 ${items.filter((l) => rel.has(l.code)).length} 項` : ''}`;
    list.replaceChildren(...GROUPS.map((g) => {
      const mine = items.filter((l) => groupOf(l.code) === g.key);
      if (!mine.length) return null;
      const chev = icon('chevron'); chev.classList.add('chev');
      const det = h('details.disclosure.dr-lim-group', { open: expand || !!q || !!useRel || openGroups.has(g.key), dataset: { group: g.key } },
        h('summary', h('span', g.title, ' ', h('span.dr-filled', `${mine.length} 項`)), chev),
        h('ul.dr-lim-list.disclosure-body', mine.map((l) => h('li.dr-lim', { id: `dr-lim-${l.code}`, dataset: { code: l.code } },
          h('p.dr-lim-head', h('span.dr-lim-code', l.code), h('strong', l.topic), rel?.has(l.code) ? Badge('與本次結果相關', 'primary', 'check') : null),
          h('dl.dr-lim-dl',
            h('dt', '來源的情況'), h('dd', l.statement),
            h('dt', '本工具的處理'), h('dd', l.handling)),
          l.refs?.length ? h('p.dr-lim-refs', icon('book'), h('span.sr-only', '出處：'), l.refs.join('；')) : null))));
      det.addEventListener('toggle', () => { if (det.open) openGroups.add(g.key); else openGroups.delete(g.key); });
      return det;
    }).filter(Boolean));
    if (!items.length) list.append(h('p.muted', '沒有符合的項目。'));
  }
  search.input.addEventListener('input', draw);
  only.on(draw);
  draw();

  const el = h('section.card.dr-limits', { 'aria-labelledby': 'dr-limits-h' },
    h('div.card-head', h('span.card-icon', { 'aria-hidden': 'true' }, icon('warning')), heading),
    h('p', '以下是整理指引與 WHO 文件時發現的不一致、缺漏與未能確認的項目，以及本工具對每一項的處理方式。',
      h('strong', '原則：排除條件取較保守者；劑量以台灣指引明列者為主並同時顯示另一來源；邊界不明時不自動放行也不自動排除，改為提示專家確認。')),
    h('div.dr-lim-tools.no-print', search, only),
    status, list);
  return {
    el, heading,
    setRelevant(codes) { relevant = codes && codes.length ? codes : null; if (!relevant) only.value = false; draw(); },
    show(onlyRelevant) { if (relevant) only.value = !!onlyRelevant; expand = true; draw(); expand = false; heading.scrollIntoView({ block: 'start' }); heading.focus({ preventScroll: true }); },
  };
}
