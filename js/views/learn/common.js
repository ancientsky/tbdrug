// 互動教學：共用小工具（進度儲存、標籤、深連結、計分環、焦點管理）。
// 僅做呈現；所有臨床內容來自 js/content/*。
import { h, icon, createStore, Badge } from '../../ui/index.js';
import { AUDIENCE_LABELS } from '../../content/quiz.js';

/** 本機學習進度（localStorage：tbdrug:learn:v1；選單「清除資料」也會清除）。 */
export const progress = createStore({ quiz: {}, sessions: [], cases: {}, flows: {}, drill: { known: 0, review: 0 } }, { persistKey: 'learn:v1' });

export { AUDIENCE_LABELS };

/** 主題代碼 → 中文顯示名稱（UI 標籤，非臨床內容）。 */
const TOPIC_LABEL = {
  diagnosis: '診斷', reporting: '通報', definitions: '定義與分類', treatment: '標準治療', dosing: '劑量計算', renal: '腎功能不全',
  pregnancy: '懷孕', hiv: '愛滋病毒感染', retreatment: '再治', monitoring: '治療監測', hepatitis: '藥物性肝炎', rash: '皮疹',
  adverse: '不良反應', hyperuricemia: '高尿酸血症', 'regimen-adjust': '處方調整', extrapulmonary: '肺外結核', pediatric: '兒童',
  'drug-resistance': '抗藥性結核', 'ltbi-test': 'LTBI 檢驗', 'ltbi-regimen': 'LTBI 處方', 'ltbi-interruption': 'LTBI 中斷',
  'ltbi-special': 'LTBI 特殊情境', contact: '接觸者', dot: '給藥管理',
  'standard-regimen': '標準處方', fdc: '複方', duration: '療程長度', failure: '治療失敗', interruption: '中斷治療',
  'molecular-dst': '分子藥敏', rechallenge: '再給藥試驗', emb: 'Ethambutol', vision: '視力監測', ltbi: '潛伏結核感染',
  art: '抗病毒治療', iris: 'IRIS', meningitis: '結核性腦膜炎', 'hr-tb': 'Hr-TB', mdr: 'MDR-TB', referral: '轉介',
  'regimen-choice': '處方選擇', switch: '處方轉換', audit: '處方審核', pza: 'Pyrazinamide',
};
export const topicLabel = (t) => TOPIC_LABEL[t] || t;

export const LEVEL_LABEL = { 1: '基礎', 2: '進階', 3: '挑戰' };
export const TYPE_LABEL = { single: '單選', multi: '複選', numeric: '計算', order: '排序', match: '配對' };

/** 工作工具（深連結目標）。 */
export const TOOLS = {
  '/diagnosis': { label: '診斷輔助', icon: 'diagnosis' },
  '/treatment': { label: '結核病處方', icon: 'pill' },
  '/ltbi': { label: '潛伏結核感染', icon: 'shield' },
  '/adverse': { label: '不良反應', icon: 'warning' },
  '/schedule': { label: '療程與行事曆', icon: 'calendar' },
  '/interruption': { label: '中斷與例外', icon: 'pause' },
  '/audit': { label: '處方審核', icon: 'audit' },
  '/rules': { label: '決策邏輯', icon: 'logic' },
};
const TOOL_FOR_TOPIC = {
  diagnosis: '/diagnosis', reporting: '/diagnosis', 'molecular-dst': '/diagnosis',
  treatment: '/treatment', dosing: '/treatment', renal: '/treatment', pregnancy: '/treatment', hiv: '/treatment', art: '/treatment', iris: '/treatment',
  retreatment: '/treatment', 'regimen-adjust': '/treatment', extrapulmonary: '/treatment', meningitis: '/treatment', pediatric: '/treatment',
  'drug-resistance': '/treatment', 'hr-tb': '/treatment', mdr: '/treatment', referral: '/treatment', 'standard-regimen': '/treatment', fdc: '/treatment', duration: '/treatment', failure: '/treatment',
  monitoring: '/schedule', dot: '/schedule',
  hepatitis: '/adverse', rash: '/adverse', adverse: '/adverse', hyperuricemia: '/adverse', rechallenge: '/adverse', emb: '/adverse', vision: '/adverse', pza: '/adverse',
  'ltbi-test': '/ltbi', 'ltbi-regimen': '/ltbi', 'ltbi-special': '/ltbi', contact: '/ltbi', ltbi: '/ltbi', 'regimen-choice': '/ltbi', switch: '/ltbi',
  'ltbi-interruption': '/interruption', interruption: '/interruption',
  audit: '/audit', definitions: '/rules',
};

/** 依主題列出可前往的工作工具（去重、最多 max 個）。 */
export function toolLinks(topics = [], { max = 3, title = '到工具實際操作' } = {}) {
  const routes = [...new Set(topics.map((t) => TOOL_FOR_TOPIC[t]).filter(Boolean))].slice(0, max);
  if (!routes.length) return null;
  return h('nav.ln-tools', { 'aria-label': title },
    h('span.ln-tools-label', title),
    h('ul', routes.map((r) => h('li', h('a.ln-tool', { href: `#${r}` }, icon(TOOLS[r].icon), h('span', TOOLS[r].label), arrowIcon())))));
}

export function arrowIcon(dir = 'right') {
  const a = icon('arrow'); a.classList.add('ln-arrow'); if (dir === 'left') a.classList.add('ln-flip'); return a;
}
export function chevIcon(dir = 'down') { const c = icon('chevron'); if (dir === 'up') c.classList.add('ln-up'); return c; }

export function audienceBadges(list = []) { return list.map((a) => Badge(AUDIENCE_LABELS[a] || a, null, a === 'clinician' ? 'doctor' : a === 'public_health' ? 'people' : 'learn')); }

/** 判定徽記：一律「圖示＋文字」，顏色只是輔助。kind: correct | partial | wrong | best | ok | bad */
const VERDICT = {
  correct: { icon: 'success', text: '答對了', cls: 'is-good' },
  partial: { icon: 'warning', text: '部分正確', cls: 'is-mid' },
  wrong: { icon: 'danger', text: '答錯了', cls: 'is-bad' },
  best: { icon: 'success', text: '最符合指引', cls: 'is-good' },
  ok: { icon: 'warning', text: '可接受，但非最佳', cls: 'is-mid' },
  bad: { icon: 'danger', text: '不符合指引或有風險', cls: 'is-bad' },
};
export const verdictMeta = (kind) => VERDICT[kind];
export const scoreKind = (score) => (score === 2 ? 'best' : score === 1 ? 'ok' : 'bad');
export function VerdictTag(kind, extra) {
  const v = VERDICT[kind];
  return h('span.ln-tag', { class: v.cls }, icon(v.icon), h('span', v.text), extra ? h('span.ln-tag-extra', extra) : null);
}

/** 計分環：SVG（role=img）＋可見文字。 */
export function ScoreRing(percent, { label = '得分', size = 132 } = {}) {
  const r = 52; const C = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const arc = h('circle', { class: 'ln-ring-arc', cx: 60, cy: 60, r, 'stroke-dasharray': C.toFixed(2), 'stroke-dashoffset': C.toFixed(2), transform: 'rotate(-90 60 60)' });
  const svg = h('svg.ln-ring-svg', { viewBox: '0 0 120 120', width: size, height: size, 'aria-hidden': 'true', focusable: 'false' },
    h('circle', { class: 'ln-ring-track', cx: 60, cy: 60, r }), arc);
  requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute('stroke-dashoffset', (C * (1 - p / 100)).toFixed(2))));
  const tone = p >= 80 ? 'is-good' : p >= 50 ? 'is-mid' : 'is-bad';
  return h('div.ln-ring', { class: tone, role: 'img', 'aria-label': `${label} ${p}%` }, svg,
    h('span.ln-ring-text', { 'aria-hidden': 'true' }, h('strong', `${p}`), h('small', '%')));
}

/** 小型橫條（純視覺，旁邊一定要有文字數值）。 */
export function Meter(pct, tone) {
  const p = Math.max(0, Math.min(100, pct));
  return h('span.ln-meter', { class: tone || (p >= 80 ? 'is-good' : p >= 50 ? 'is-mid' : 'is-bad'), 'aria-hidden': 'true' }, h('span', { style: { width: `${p}%` } }));
}

/** 把焦點移到 el（必要時加 tabindex=-1），並確保它在畫面中。 */
export function focusTo(el, { scrollEl } = {}) {
  if (!el) return;
  if (!el.matches('a[href],button,input,select,textarea,summary,[tabindex]')) el.setAttribute('tabindex', '-1');
  requestAnimationFrame(() => {
    if (!document.contains(el)) return;
    el.focus({ preventScroll: true });
    const r = el.getBoundingClientRect();
    if (r.top < 72 || r.bottom > window.innerHeight - 24) (scrollEl || el).scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  });
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 更新網址查詢字串但不觸發路由重繪（讓目前狀態可分享／重新整理後還原）。 */
export function setLearnQuery(params) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString();
  try { history.replaceState(history.state, '', `#/learn${qs ? `?${qs}` : ''}`); } catch { /* ignore */ }
}

/** Fisher–Yates，使用給定亂數來源。 */
export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** 以 <mark> 標示關鍵字（純文字節點，CSP 安全）。 */
export function highlight(text, term) {
  const s = String(text ?? '');
  if (!term) return s;
  const low = s.toLowerCase(); const t = term.toLowerCase(); const out = []; let i = 0;
  for (;;) {
    const j = low.indexOf(t, i);
    if (j < 0) { out.push(s.slice(i)); break; }
    if (j > i) out.push(s.slice(i, j));
    out.push(h('mark', s.slice(j, j + t.length))); i = j + t.length;
  }
  return out;
}

/** 區段標題列：h2（可聚焦）＋說明。 */
export function SectionHead(title, lead, { level = 2, id } = {}) {
  return h('header.ln-section-head', h(`h${level}`, { id, tabindex: '-1' }, title), lead ? h('p.muted', lead) : null);
}
