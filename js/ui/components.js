// Component kit. Every function returns a DOM node (or an object with `.el`) that can be passed to h().

import { h, uid, icon, citeLabel, SOURCE_LABEL, announce, fmt } from './dom.js';

/* ───────── Badge / citation ───────── */

/** Badge(text, tone?) — tone: primary | danger | warning | info | success | accent */
export function Badge(text, tone, iconName) {
  return h('span.badge', { class: tone ? `tone-${tone}` : '' }, iconName ? icon(iconName) : null, text);
}

/** CiteChip(cite, source?) — "指引 第四章 4.2"; non-Taiwan sources get an explicit 補充來源 badge. */
export function CiteChip(cite, source) {
  const label = citeLabel(cite);
  const nodes = [];
  // 工具慣例只需一個標籤：出處文字若只是「本工具慣例」就不重複顯示（下方徽章已說明）。
  if (label && !(source === 'TOOL' && /^本工具慣例/.test(label))) nodes.push(h('span.cite-chip', { title: typeof cite === 'object' && cite?.text ? cite.text : null }, icon('book'), h('span.sr-only', '出處：'), label));
  if (source === 'TOOL') nodes.push(Badge('本工具慣例（非指引條文）', 'accent', 'info'));
  else if (source && source !== 'TW') nodes.push(Badge(`補充來源：${SOURCE_LABEL[source] || source}`, 'accent', 'external'));
  return nodes;
}

/* ───────── Card ───────── */

/**
 * Card({ title, subtitle, icon, actions, tone, level=2, href, class }, ...children)
 * level = heading level of the title (2–4). With `href` the whole card is a link.
 */
export function Card(opts = {}, ...children) {
  const { title, subtitle, icon: ico, actions, tone, level = 2, href } = opts;
  const head = title ? h('div.card-head',
    ico ? h('span.card-icon', { 'aria-hidden': 'true' }, icon(ico)) : null,
    h(`h${level}.card-title`, title, subtitle ? h('span.card-sub', { style: { display: 'block' } }, subtitle) : null),
    actions ? h('div.card-actions.no-print', actions) : null) : null;
  const cls = [tone ? `tone-${tone}` : '', opts.class || ''].join(' ');
  if (href) return h('a.card.card-link', { href, class: cls }, head, children);
  return h('section.card', { class: cls }, head, children);
}

/* ───────── Alert ───────── */

const LEVELS = {
  danger: { icon: 'danger', label: '禁忌／重要' },
  warning: { icon: 'warning', label: '注意' },
  info: { icon: 'info', label: '說明' },
  success: { icon: 'success', label: '符合' },
};

/**
 * Alert({ level, code, title, detail, cite, source }, { headingLevel }?)
 * Severity is conveyed by icon + text label + colour (never colour alone).
 */
export function Alert(alert, { headingLevel } = {}) {
  const level = LEVELS[alert.level] ? alert.level : 'info';
  const meta = CiteChip(alert.cite, alert.source);
  const detail = Array.isArray(alert.detail)
    ? h('ul.alert-detail', alert.detail.map((d) => h('li', d)))
    : (alert.detail ? h('p.alert-detail', alert.detail) : null);
  return h('div.alert', { class: `level-${level}`, dataset: alert.code ? { code: alert.code } : null },
    h('span.alert-icon', { 'aria-hidden': 'true' }, icon(LEVELS[level].icon)),
    h('div',
      h(headingLevel ? `h${headingLevel}.alert-title` : 'p.alert-title', h('span.alert-level', `${LEVELS[level].label}：`), alert.title || ''),
      detail,
      meta.length ? h('div.alert-meta', meta) : null));
}

const LEVEL_ORDER = { danger: 0, warning: 1, info: 2, success: 3 };
/** AlertList(alerts, { sort=true, empty }) — <ul> of alerts sorted by severity. */
export function AlertList(alerts = [], { sort = true, empty } = {}) {
  if (!alerts.length) return empty ? h('p.muted', empty) : null;
  const list = sort ? [...alerts].sort((a, b) => (LEVEL_ORDER[a.level] ?? 2) - (LEVEL_ORDER[b.level] ?? 2)) : alerts;
  return h('ul.alert-list', list.map((a) => h('li', Alert(a))));
}

/* ───────── Tabs ───────── */

/**
 * Tabs({ label, tabs:[{ id, label, content: Node | () => Node }], selected, onChange })
 * WAI-ARIA tabs with roving tabindex (←/→/Home/End). Returns { el, select(id), get selected() }.
 */
export function Tabs({ label, tabs, selected, onChange }) {
  const base = uid('tabs');
  let current = selected || tabs[0]?.id;
  const btns = new Map(); const panels = new Map();
  const list = h('div.tabs-list', { role: 'tablist', 'aria-label': label });
  const el = h('div.tabs', list);
  tabs.forEach((t) => {
    const btn = h('button.tab', { type: 'button', role: 'tab', id: `${base}-t-${t.id}`, 'aria-controls': `${base}-p-${t.id}` }, t.label);
    const panel = h('div.tab-panel', { role: 'tabpanel', id: `${base}-p-${t.id}`, 'aria-labelledby': `${base}-t-${t.id}`, tabindex: '0' });
    btn.addEventListener('click', () => select(t.id, true));
    btns.set(t.id, btn); panels.set(t.id, panel); list.append(btn); el.append(panel);
  });
  list.addEventListener('keydown', (e) => {
    const ids = tabs.map((t) => t.id); let i = ids.indexOf(current);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') i = (i + 1) % ids.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') i = (i - 1 + ids.length) % ids.length;
    else if (e.key === 'Home') i = 0; else if (e.key === 'End') i = ids.length - 1; else return;
    e.preventDefault(); select(ids[i], true); btns.get(ids[i]).focus();
  });
  function select(id, notify) {
    if (!btns.has(id)) return;
    current = id;
    tabs.forEach((t) => {
      const on = t.id === id; const btn = btns.get(t.id); const panel = panels.get(t.id);
      btn.setAttribute('aria-selected', String(on)); btn.tabIndex = on ? 0 : -1; panel.hidden = !on;
      if (on && !panel.dataset.ready) { const c = typeof t.content === 'function' ? t.content() : t.content; if (c) panel.append(c.el || c); panel.dataset.ready = '1'; }
    });
    if (notify && onChange) onChange(id);
  }
  select(current, false);
  return { el, select: (id) => select(id, true), get selected() { return current; } };
}

/* ───────── Disclosure / Accordion ───────── */

/** Disclosure({ summary, open, icon }, ...children) — native <details>, keyboard accessible by default. */
export function Disclosure({ summary, open = false, icon: ico } = {}, ...children) {
  return h('details.disclosure', { open }, h('summary', ico ? icon(ico) : null, h('span', summary), lastChev()), h('div.disclosure-body', children));
}
function lastChev() { const c = icon('chevron'); c.classList.add('chev'); return c; }

/** Accordion(items:[{ summary, content, open }], { exclusive }) */
export function Accordion(items, { exclusive = false } = {}) {
  const name = exclusive ? uid('acc') : null;
  return h('div.accordion', items.map((it) => {
    const d = Disclosure({ summary: it.summary, open: it.open, icon: it.icon }, typeof it.content === 'function' ? it.content() : it.content);
    if (name) d.setAttribute('name', name);
    return d;
  }));
}

/* ───────── Stepper / Wizard ───────── */

/** Stepper(steps:[title], currentIndex) — ordered list with aria-current="step". */
export function Stepper(steps, current = 0) {
  return h('ol.stepper', { 'aria-label': '步驟' }, steps.map((s, i) => h('li.step', {
    class: i === current ? 'is-current' : (i < current ? 'is-done' : ''), 'aria-current': i === current ? 'step' : null,
  }, h('span.step-num', { 'aria-hidden': 'true' }, i < current ? icon('check') : String(i + 1)),
  h('span', h('span.sr-only', `第 ${i + 1} 步${i < current ? '（已完成）' : ''}：`), typeof s === 'string' ? s : s.title))));
}

/**
 * Wizard({ steps:[{ id, title, render(state) → Node, validate?(state) → boolean }], state, onFinish, finishLabel })
 * Moves focus to the step heading on every step change. Returns { el, go(i), get index() }.
 */
export function Wizard({ steps, state = {}, onFinish, finishLabel = '完成', onStep }) {
  let index = 0;
  const el = h('div.wizard');
  function draw(focus) {
    const step = steps[index];
    const heading = h('h2', { tabindex: '-1' }, `${index + 1}. ${step.title}`);
    const body = step.render(state);
    const back = h('button.btn', { type: 'button', disabled: index === 0, onclick: () => go(index - 1) }, '上一步');
    const next = h('button.btn.btn-primary', { type: 'button', onclick: () => {
      if (step.validate && !step.validate(state)) return;
      if (index === steps.length - 1) { if (onFinish) onFinish(state); } else go(index + 1);
    } }, index === steps.length - 1 ? finishLabel : '下一步', index === steps.length - 1 ? null : icon('arrow'));
    el.replaceChildren(Stepper(steps, index), heading, body?.el || body, h('div.wizard-actions', back, next));
    if (focus) { heading.focus(); announce(`第 ${index + 1} 步，共 ${steps.length} 步：${step.title}`); }
    if (onStep) onStep(index, state);
  }
  function go(i) { index = Math.max(0, Math.min(steps.length - 1, i)); draw(true); }
  draw(false);
  return { el, go, get index() { return index; } };
}

/* ───────── Modal ───────── */

/**
 * Modal({ title, body, actions:[{ label, primary, danger, value, onClick }], onClose }) → { el, open(), close(value) }
 * Uses <dialog>.showModal(): native focus trap, Esc to close, inert background; focus returns to the opener.
 */
export function Modal({ title, body, actions = [{ label: '關閉', value: 'close' }], onClose }) {
  const tid = uid('modal');
  let opener = null;
  const dlg = h('dialog.modal', { 'aria-labelledby': tid });
  const close = (value) => { if (dlg.open) dlg.close(value == null ? '' : String(value)); };
  const foot = h('div.modal-foot', actions.map((a) => h('button.btn', {
    type: 'button', class: a.primary ? 'btn-primary' : (a.danger ? 'btn-danger' : ''),
    onclick: async () => { if (a.onClick && (await a.onClick()) === false) return; close(a.value ?? a.label); },
  }, a.label)));
  dlg.append(h('div.modal-inner',
    h('div.modal-head', h('h2', { id: tid, tabindex: '-1' }, title), h('button.btn.btn-ghost.btn-icon', { type: 'button', 'aria-label': '關閉對話框', onclick: () => close('dismiss') }, icon('close'))),
    h('div.modal-body', typeof body === 'function' ? body() : body), foot));
  dlg.addEventListener('close', () => { dlg.remove(); if (opener && document.contains(opener)) opener.focus(); if (onClose) onClose(dlg.returnValue); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close('dismiss'); }); // backdrop click
  dlg.addEventListener('keydown', (e) => { // keep Tab inside the dialog (never reaches browser chrome or the page)
    if (e.key !== 'Tab') return;
    const items = [...dlg.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex="0"]')];
    if (!items.length) return;
    const first = items[0]; const last = items[items.length - 1]; const active = document.activeElement;
    if (e.shiftKey && (active === first || !items.includes(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  });
  return {
    el: dlg,
    open() { opener = document.activeElement; document.body.append(dlg); dlg.showModal(); dlg.querySelector('h2').focus(); return this; },
    close,
  };
}

/** confirmDialog({ title, message, confirmLabel, danger }) → Promise<boolean> */
export function confirmDialog({ title, message, confirmLabel = '確定', cancelLabel = '取消', danger = false }) {
  return new Promise((resolve) => {
    Modal({
      title, body: h('p', message),
      actions: [{ label: cancelLabel, value: 'cancel' }, { label: confirmLabel, value: 'ok', primary: !danger, danger }],
      onClose: (v) => resolve(v === 'ok'),
    }).open();
  });
}

/* ───────── Toast / Tooltip ───────── */

/** toast(message, { tone:'success'|'info'|'danger', timeout=4000 }) — also announced to screen readers. */
export function toast(message, { tone = 'success', timeout = 4000 } = {}) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const node = h('div.toast', icon(tone === 'danger' ? 'danger' : tone === 'info' ? 'info' : 'success'), h('span', message));
  host.append(node);
  setTimeout(() => node.remove(), timeout);
}

/** Tooltip(text, { label='說明' }) — "?" button; shows on hover/focus/click, Esc dismisses, content stays hoverable (WCAG 1.4.13). */
export function Tooltip(text, { label = '說明' } = {}) {
  const id = uid('tip');
  const tip = h('span.tip', { id, role: 'tooltip', hidden: true }, text);
  const btn = h('button.tip-btn', { type: 'button', 'aria-label': label, 'aria-describedby': id }, icon('info'));
  const wrap = h('span.tip-wrap', btn, tip);
  const show = () => { tip.hidden = false; }; const hide = () => { tip.hidden = true; };
  wrap.addEventListener('mouseenter', show); wrap.addEventListener('mouseleave', hide);
  btn.addEventListener('focus', show); btn.addEventListener('blur', hide);
  btn.addEventListener('click', () => { tip.hidden = !tip.hidden; });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !tip.hidden) { hide(); e.stopPropagation(); } });
  return wrap;
}

/* ───────── Table ───────── */

/**
 * DataTable({ caption, columns:[{ key, label, numeric, render?(row) }], rows, rowHeader, empty })
 * rowHeader = key of the column rendered as <th scope="row">. The wrapper scrolls horizontally and is focusable.
 */
export function DataTable({ caption, columns, rows, rowHeader, empty = '沒有資料', captionHidden = false }) {
  const cid = uid('cap');
  const cell = (row, c) => { const v = c.render ? c.render(row) : row[c.key]; return v == null || v === '' ? '—' : v; };
  return h('div.table-wrap', { role: 'region', 'aria-labelledby': cid, tabindex: '0' },
    h('table.table',
      h('caption', { id: cid, class: captionHidden ? 'sr-only' : '' }, caption),
      h('thead', h('tr', columns.map((c) => h('th', { scope: 'col', class: c.numeric ? 'num' : '' }, c.label)))),
      h('tbody', rows.length
        ? rows.map((row) => h('tr', columns.map((c) => (c.key === rowHeader
          ? h('th', { scope: 'row' }, cell(row, c))
          : h('td', { class: c.numeric ? 'num' : '' }, cell(row, c))))))
        : h('tr', h('td', { colspan: String(columns.length) }, empty)))));
}

/* ───────── Progress ───────── */

/** Progress({ label, value, max, text }) — native-semantics progressbar with visible numbers. */
export function Progress({ label, value, max = 100, text }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const lid = uid('pg');
  return h('div.progress',
    h('div.progress-head', h('span', { id: lid }, label), h('span.num', text || `${value} / ${max}（${Math.round(pct)}%）`)),
    h('div.progress-track', { role: 'progressbar', 'aria-labelledby': lid, 'aria-valuemin': '0', 'aria-valuemax': String(max), 'aria-valuenow': String(value), 'aria-valuetext': text || `${value} / ${max}` },
      h('div.progress-bar', { style: { width: `${pct}%` } })));
}

/* ───────── Buttons & file helpers ───────── */

/** Button(label, { icon, variant:'primary'|'ghost'|'danger', small, onClick, ...attrs }) */
export function Button(label, { icon: ico, variant, small, onClick, iconOnly, ...attrs } = {}) {
  return h('button.btn', {
    type: 'button', class: [variant ? `btn-${variant}` : '', small ? 'btn-sm' : '', iconOnly ? 'btn-icon' : ''].join(' '),
    onclick: onClick, 'aria-label': iconOnly ? label : null, title: iconOnly ? label : null, ...attrs,
  }, ico ? icon(ico) : null, iconOnly ? null : label);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1', class: 'sr-only' }); ta.value = text; document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } ta.remove(); return ok;
  }
}
/** CopyButton(getText: string | () => string, { label='複製' }) */
export function CopyButton(getText, { label = '複製', small = true } = {}) {
  return Button(label, { icon: 'copy', small, onClick: async () => {
    const ok = await copyText(typeof getText === 'function' ? getText() : getText);
    toast(ok ? '已複製到剪貼簿' : '無法複製，請手動選取文字', { tone: ok ? 'success' : 'danger' });
    announce(ok ? '已複製到剪貼簿' : '複製失敗');
  } });
}
/** PrintButton({ label='列印' }) */
export function PrintButton({ label = '列印', small = true } = {}) { return Button(label, { icon: 'print', small, onClick: () => window.print() }); }

/** downloadFile(filename, content, mime) — e.g. downloadFile('療程.ics', icsString, 'text/calendar') */
export function downloadFile(filename, content, mime = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  announce(`已下載 ${filename}`);
}

/* ───────── Empty / loading ───────── */

export function EmptyState({ title, text, icon: ico = 'info', action, level = 2 }) {
  return h('div.empty', icon(ico), h(`h${level}`, title), text ? h('p', text) : null, action || null);
}
export function Loading(text = '載入中…') { return h('div.loading', { role: 'status' }, h('div.spinner', { 'aria-hidden': 'true' }), h('span', text)); }

/** KeyValue([[term, value], …]) → <dl> */
export function KeyValue(pairs) { return h('dl.kv', pairs.filter(Boolean).map(([k, v]) => [h('dt', k), h('dd', v == null || v === '' ? '—' : v)])); }

