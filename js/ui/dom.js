// DOM helper, icons and small utilities. No dependencies.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'text', 'title', 'desc', 'ellipse', 'tspan']);

let uidCounter = 0;
/** Unique id for label/aria wiring. */
export function uid(prefix = 'u') { uidCounter += 1; return `${prefix}-${uidCounter}`; }

function append(el, child) {
  if (child == null || child === false || child === true) return;
  if (Array.isArray(child)) { child.forEach((c) => append(el, c)); return; }
  if (child instanceof Node) { el.appendChild(child); return; }
  if (child && child.el instanceof Node) { el.appendChild(child.el); return; } // kit components / fields
  el.appendChild(document.createTextNode(String(child)));
}

/**
 * Hyperscript: h('div.card#id', {attrs}, ...children).
 * Props: class | className, style (object, applied through CSSOM so it is CSP-safe),
 * dataset (object), on<Event> handlers, html is NOT supported on purpose (no innerHTML),
 * boolean attributes (true → present, false/null → omitted). Children: nodes, strings,
 * numbers, arrays, or kit objects exposing `.el`.
 */
export function h(spec, props, ...children) {
  if (props != null && (typeof props !== 'object' || props instanceof Node || Array.isArray(props) || props.el instanceof Node)) {
    children.unshift(props); props = null;
  }
  const m = /^([a-zA-Z][\w-]*)?((?:[.#][\w-]+)*)$/.exec(spec) || [];
  const tag = m[1] || 'div';
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  (m[2] || '').replace(/([.#])([\w-]+)/g, (_, kind, name) => { if (kind === '#') el.id = name; else el.classList.add(name); });
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class' || k === 'className') { String(v).split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c)); }
      else if (k === 'style' && typeof v === 'object') { for (const [p, val] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, val); else el.style[p] = val; } }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else if (k in el && !SVG_TAGS.has(tag) && ['value', 'checked', 'selected', 'disabled', 'open', 'hidden', 'htmlFor', 'tabIndex', 'textContent', 'indeterminate'].includes(k)) el[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

/** Remove all children. */
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
/** Replace children. */
export function mount(el, ...children) { clear(el); append(el, children); return el; }
export const frag = (...children) => { const f = document.createDocumentFragment(); append(f, children); return f; };

const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  diagnosis: 'M10.5 3a7.5 7.5 0 1 0 4.7 13.4L20 21M6.5 10.5h2l1.2-2.5 1.8 5 1.2-2.5h1.8',
  pill: 'M10.5 20.5a5 5 0 0 1-7-7l7-7a5 5 0 0 1 7 7zM8.5 8.5l7 7',
  shield: 'M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6zM9 12l2.2 2.2L15.5 10',
  calendar: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8 3v4M16 3v4M8.5 14h3M8.5 17h7',
  pause: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 9v6M14 9v6',
  warning: 'M12 3.5 2.5 20h19zM12 10v4.5M12 17.2v.3',
  audit: 'M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM8 5H6.5A1.5 1.5 0 0 0 5 6.5v13A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 17.5 5H16M9 13.5l2 2 4-4.5',
  learn: 'M4 5.5c2.5-1 5.5-1 8 .5 2.5-1.5 5.5-1.5 8-.5v13c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5zM12 6v13',
  logic: 'M6 3v8a4 4 0 0 0 4 4h4M6 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6 17a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6 7v10M18 13a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5M12 7.6v.3',
  danger: 'M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3zM12 7.5V13M12 16.2v.3',
  success: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.3l2.7 2.7L16 9.5',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'M6 9l6 6 6-6',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM16 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3',
  print: 'M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2M7 14h10v6H7z',
  download: 'M12 4v11M7.5 11l4.5 4.5L16.5 11M5 20h14',
  trash: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5',
  search: 'M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM16 16l5 5',
  book: 'M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM4 18a2 2 0 0 1 2-2h13M9 7.5h6',
  doctor: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4.4 3.6-7 8-7s8 2.6 8 7M12 14v3.5M10.2 17.5h3.6',
  people: 'M9 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3 3 0 0 1 0 6M18 14.3c2.1.7 3.5 2.6 3.5 5.2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  external: 'M14 4h6v6M20 4l-9 9M18 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5.5',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM12 15v2.5',
};

/** Decorative inline SVG icon (aria-hidden). Pass `label` to make it a labelled image instead. */
export function icon(name, { label, size } = {}) {
  const d = P[name] || P.info;
  const svg = h('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' ? '2.6' : '1.8',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', focusable: 'false', class: `icon icon-${name}`,
  }, h('path', { d }));
  if (size) { svg.setAttribute('width', size); svg.setAttribute('height', size); }
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  return svg;
}
export const ICON_NAMES = Object.keys(P);

/** Screen-reader announcement via the shared live regions in index.html. */
export function announce(message, { assertive = false } = {}) {
  const node = document.getElementById(assertive ? 'announcer-assertive' : 'announcer');
  if (!node) return;
  node.textContent = '';
  setTimeout(() => { node.textContent = message; }, 60);
}

const ZH_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三'];
/**
 * Human label for a citation. Accepts a string, or {chapter|ch, ref|section|table, text}.
 * citeLabel({chapter: 4, ref: '4.2'}) → "指引 第四章 4.2"
 */
export function citeLabel(cite) {
  if (!cite) return '';
  if (typeof cite === 'string') return /^(指引|WHO|ATS)/.test(cite) ? cite : `指引 ${cite}`;
  // 非台灣指引的出處（引擎以 cite.external 標示）不得冠上「指引」，以免誤認為台灣指引內容。
  if (cite.external) return cite.label || [cite.chapter, cite.ref].filter(Boolean).join(' ');
  // 本工具自訂慣例（引擎以 cite.tool 標示）同樣不得冠上「指引」。
  if (cite.tool) return cite.label || '本工具慣例';
  let ch = cite.chapter ?? cite.ch ?? '';
  if (typeof ch === 'number' || /^\d+$/.test(String(ch))) ch = ZH_NUM[Number(ch)] ? `第${ZH_NUM[Number(ch)]}章` : `第 ${ch} 章`;
  const ref = cite.ref ?? cite.section ?? cite.table ?? '';
  const label = [ch, ref].filter(Boolean).join(' ');
  return label ? `指引 ${label}` : (cite.text || '');
}

export const SOURCE_LABEL = { TW: '台灣指引', WHO: 'WHO', ATS: 'ATS/CDC/IDSA', US: 'ATS/CDC/IDSA', INFERENCE: '邏輯推論', TOOL: '本工具慣例' };

/** Format helpers. */
export const fmt = {
  num: (n, digits = 1) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(Number(n).toFixed(digits)).toLocaleString('zh-TW')),
  mg: (n) => (n == null ? '—' : `${Number(n).toLocaleString('zh-TW')} mg`),
  date: (iso) => {
    if (!iso) return '—';
    const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    const wd = '日一二三四五六'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}（${wd}）`;
  },
};
