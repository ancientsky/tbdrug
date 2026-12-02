// 共用小工具（療程與行事曆／中斷與例外兩頁共用）。純日期字串運算一律交給 engine 的 addDays／diffDays／weekday。
import { addDays, diffDays, weekday, isIsoDate } from '../../engine/index.js';

export const WEEKDAY_ZH = ['日', '一', '二', '三', '四', '五', '六'];
export const WEEKDAY_OPTIONS = WEEKDAY_ZH.map((d, i) => ({ value: i, label: `週${d}` }));

/** 本機今天（不經 UTC 轉換，避免台灣清晨顯示成前一天）。 */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const monthOf = (iso) => iso.slice(0, 7);
export function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
export const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return `${y} 年 ${m} 月`; };
export const shortDate = (iso) => { const [, m, d] = iso.split('-').map(Number); return `${m}/${d}`; };
export const zhDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${y} 年 ${m} 月 ${d} 日（${WEEKDAY_ZH[weekday(iso)]}）`; };

/** 某月所有日期（ISO）。 */
export function daysOfMonth(key) {
  const out = []; let d = `${key}-01`;
  while (d.startsWith(key)) { out.push(d); d = addDays(d, 1); }
  return out;
}

/** 兩個含頭尾日期區間是否重疊。 */
export const overlaps = (a, b) => a.from <= b.to && b.from <= a.to;
export const rangeDays = (r) => diffDays(r.from, r.to) + 1;
export const inRanges = (iso, ranges) => ranges.some((r) => iso >= r.from && iso <= r.to);
export const validIso = (s) => isIsoDate(s);

/** 延遲執行（每次呼叫重新計時）；回傳 { run, cancel }。 */
export function debounce(fn, ms = 250) {
  let t = null;
  const run = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  return { run, cancel: () => clearTimeout(t), now: (...args) => { clearTimeout(t); fn(...args); } };
}

/** 重新建立表單片段後，把焦點放回同名控制項（name 屬性），找不到則放到 fallback。 */
export function refocus(root, name, fallback) {
  const el = name ? (root.querySelector(`[name="${CSS.escape(name)}"]`) || root.querySelector(`[name^="${CSS.escape(name)}-"]`)) : null;
  (el || fallback)?.focus();
}

/* ───────── 警示（附規則連結） ───────── */
import { h, Alert } from '../../ui/index.js';
const LEVEL_ORDER = { danger: 0, warning: 1, info: 2, success: 3 };
/** kit Alert ＋ 連到規則目錄（#/rules?id=<ruleId>）；engine 的每則 alert 皆帶 ruleId。 */
export function RuleAlert(a, opts) {
  const el = Alert(a, opts);
  if (a && a.ruleId) {
    const link = h('a.rule-link', { href: `#/rules?id=${encodeURIComponent(a.ruleId)}` }, `規則 ${a.ruleId}`);
    const meta = el.querySelector('.alert-meta');
    if (meta) meta.append(link); else el.lastElementChild.append(h('div.alert-meta', link));
  }
  return el;
}
export function RuleAlertList(alerts = [], { empty } = {}) {
  if (!alerts.length) return empty ? h('p.muted', empty) : null;
  const list = [...alerts].sort((x, y) => (LEVEL_ORDER[x.level] ?? 2) - (LEVEL_ORDER[y.level] ?? 2));
  return h('ul.alert-list', list.map((a) => h('li', RuleAlert(a))));
}
