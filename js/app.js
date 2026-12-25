// Application shell: navigation, hash router, theme, focus management.
//
// View module contract (js/views/<name>.js):
//   export default {
//     title: '結核病處方',            // used for <h1> and document.title
//     lead: '一句話說明',              // optional, shown under the h1
//     hideHeader: false,              // true → the view renders its own single <h1>
//     render(container, ctx) { … return optionalCleanupFn; }   // may be async
//   };
// ctx = { navigate(path), state, announce(msg, {assertive}), query: URLSearchParams, route }

import { h, icon, announce, mount } from './ui/dom.js';
import { appState, clearAllData } from './ui/store.js';
import { Button, EmptyState, Loading, confirmDialog, toast } from './ui/components.js';
import { ReportButton, pageReportData } from './ui/report.js';

/** 這些頁面在結果旁已有專屬的「回報問題」按鈕（含可重現的引擎輸入），不再於頁尾重複。 */
const OWN_REPORT = new Set(['treatment', 'audit', 'drtb']);

const APP_NAME = '結核病診治輔助';

export const ROUTES = [
  { path: '/', id: 'home', label: '首頁', icon: 'home', group: null, load: () => import('./views/home.js') },
  { path: '/diagnosis', id: 'diagnosis', label: '診斷輔助', icon: 'diagnosis', group: '臨床', load: () => import('./views/diagnosis.js') },
  { path: '/treatment', id: 'treatment', label: '結核病處方', icon: 'pill', group: '臨床', load: () => import('./views/treatment.js') },
  { path: '/ltbi', id: 'ltbi', label: '潛伏結核感染', icon: 'shield', group: '臨床', load: () => import('./views/ltbi.js') },
  { path: '/adverse', id: 'adverse', label: '不良反應', icon: 'warning', group: '臨床', load: () => import('./views/adverse.js') },
  { path: '/schedule', id: 'schedule', label: '療程與行事曆', icon: 'calendar', group: '個案管理', load: () => import('./views/schedule.js') },
  { path: '/interruption', id: 'interruption', label: '中斷與例外', icon: 'pause', group: '個案管理', load: () => import('./views/interruption.js') },
  { path: '/audit', id: 'audit', label: '處方審核', icon: 'audit', group: '個案管理', load: () => import('./views/audit.js') },
  { path: '/drtb', id: 'drtb', label: '抗藥性結核', icon: 'doctor', group: '個案管理', load: () => import('./views/drtb.js') },
  { path: '/learn', id: 'learn', label: '互動教學', icon: 'learn', group: '學習與查詢', load: () => import('./views/learn.js') },
  { path: '/rules', id: 'rules', label: '決策邏輯', icon: 'logic', group: '學習與查詢', load: () => import('./views/rules.js') },
  { path: '/about', id: 'about', label: '關於與免責', icon: 'info', group: '學習與查詢', load: () => import('./views/about.js') },
];
const TABBAR = ['home', 'treatment', 'ltbi', 'audit', 'drtb'];

const $ = (id) => document.getElementById(id);
const viewEl = $('view'); const mainEl = $('main'); const sidenav = $('sidenav');

// 指引改版後尚有規則未依新版核對時，每一頁上方都顯示提醒（平時不顯示）。
import('./engine/rules.js').then((m) => {
  const s = m.reviewSummary(); const box = $('review-notice');
  if (!box || !s.needsReview.length) return;
  mount(box, h('div.alert.level-warning', { role: 'note' },
    h('p.alert-title', `有 ${s.needsReview.length} 條規則尚未依${s.editionLabel}核對`),
    h('p.alert-detail', '本工具的部分建議可能仍是先前版次的內容，使用前請對照現行指引。', ' ', h('a', { href: '#/rules?review=needsReview' }, '查看待複核的規則'))));
  box.hidden = false;
}).catch(() => {});
const desktop = window.matchMedia('(min-width: 1024px)');
let cleanup = null; let renderToken = 0; let hasRendered = false; let backdrop = null; let menuBtn = null;

/* ───────── theme ───────── */
function currentTheme() {
  const set = document.documentElement.getAttribute('data-theme');
  return set || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
function themeButton() {
  const btn = h('button.btn.btn-ghost.btn-icon', { type: 'button' });
  const sync = () => {
    const dark = currentTheme() === 'dark';
    btn.setAttribute('aria-label', dark ? '切換為淺色模式' : '切換為深色模式');
    btn.setAttribute('aria-pressed', String(dark)); btn.title = btn.getAttribute('aria-label');
    btn.replaceChildren(icon(dark ? 'sun' : 'moon'));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#152027' : '#0b6266');
  };
  btn.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('tbdrug:theme', next); } catch { /* not persisted */ }
    sync(); announce(next === 'dark' ? '已切換為深色模式' : '已切換為淺色模式');
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sync);
  sync();
  return btn;
}

/* ───────── navigation ───────── */
function navLink(r) { return h('a.nav-link', { href: `#${r.path}`, dataset: { route: r.id } }, icon(r.icon), h('span', r.label)); }

async function clearData() {
  const ok = await confirmDialog({
    title: '清除資料', danger: true, confirmLabel: '清除',
    message: '將刪除儲存在這台裝置瀏覽器中的所有輸入資料（病人條件、處方、排程）。此動作無法復原。',
  });
  if (!ok) return;
  clearAllData();
  toast('已清除本機儲存的資料'); announce('已清除本機儲存的資料');
  route();
}

function buildNav() {
  const groups = [];
  ROUTES.forEach((r) => { let g = groups.find((x) => x.name === r.group); if (!g) { g = { name: r.group, items: [] }; groups.push(g); } g.items.push(r); });
  mount(sidenav,
    h('div.sidenav-head', h('span.label', '功能選單'), h('button.btn.btn-ghost.btn-icon', { type: 'button', 'aria-label': '關閉選單', onclick: () => closeDrawer(true) }, icon('close'))),
    groups.map((g) => [g.name ? h('p.nav-group-label', { 'aria-hidden': 'true' }, g.name) : null, h('ul.nav-list', { 'aria-label': g.name || '首頁' }, g.items.map((r) => h('li', navLink(r))))]),
    h('div.sidenav-foot',
      Button('清除資料', { icon: 'trash', small: true, onClick: clearData }),
      h('p.small.muted', { style: { margin: 0 } }, icon('lock', { size: 14 }), ' 資料僅存於本機瀏覽器')));
  sidenav.addEventListener('click', (e) => { if (e.target.closest('a')) closeDrawer(false); });

  menuBtn = h('button.btn.btn-ghost.btn-icon.menu-btn', { type: 'button', 'aria-label': '開啟功能選單', 'aria-expanded': 'false', 'aria-controls': 'sidenav', onclick: () => openDrawer() }, icon('menu'));
  mount($('topbar-actions'), themeButton(), menuBtn);

  const byId = Object.fromEntries(ROUTES.map((r) => [r.id, r]));
  mount($('tabbar'), TABBAR.map((id) => h('a', { href: `#${byId[id].path}`, dataset: { route: id } }, icon(byId[id].icon), h('span', id === 'treatment' ? '處方' : id === 'ltbi' ? 'LTBI' : id === 'audit' ? '審核' : id === 'drtb' ? '抗藥' : byId[id].label))),
    h('button', { type: 'button', 'aria-haspopup': 'true', onclick: () => openDrawer() }, icon('more'), h('span', '更多')));

  desktop.addEventListener('change', () => closeDrawer(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sidenav.classList.contains('is-open')) closeDrawer(true); });
}

const inertTargets = () => [mainEl, $('footer'), $('tabbar'), $('topbar')];
function openDrawer() {
  if (desktop.matches) return;
  sidenav.classList.add('is-open'); sidenav.setAttribute('role', 'dialog'); sidenav.setAttribute('aria-modal', 'true');
  menuBtn.setAttribute('aria-expanded', 'true');
  inertTargets().forEach((n) => { n.inert = true; });
  backdrop = h('button.backdrop', { type: 'button', tabindex: '-1', 'aria-label': '關閉選單', onclick: () => closeDrawer(true) });
  document.body.append(backdrop);
  (sidenav.querySelector('[aria-current="page"]') || sidenav.querySelector('a'))?.focus();
  sidenav.addEventListener('keydown', trapTab);
}
function closeDrawer(returnFocus) {
  if (!sidenav.classList.contains('is-open')) return;
  sidenav.classList.remove('is-open'); sidenav.removeAttribute('role'); sidenav.removeAttribute('aria-modal');
  menuBtn.setAttribute('aria-expanded', 'false');
  inertTargets().forEach((n) => { n.inert = false; });
  backdrop?.remove(); backdrop = null;
  sidenav.removeEventListener('keydown', trapTab);
  if (returnFocus) menuBtn.focus();
}
function trapTab(e) {
  if (e.key !== 'Tab') return;
  const items = [...sidenav.querySelectorAll('a[href], button:not([disabled])')];
  const first = items[0]; const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/* ───────── router ───────── */
export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path.startsWith('/') ? (path.replace(/\/+$/, '') || '/') : null, query: new URLSearchParams(qs) };
}
export function navigate(path) { if (location.hash === `#${path}`) route(); else location.hash = path; }

function setCurrent(id) {
  document.querySelectorAll('[data-route]').forEach((a) => { if (a.dataset.route === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}

async function route() {
  let { path, query } = parseHash();
  if (path === null) { // in-page anchor such as #main (skip link / 導盲磚): leave the current view alone
    if (hasRendered) return;
    path = '/';
  }
  hasRendered = true;
  const token = ++renderToken;
  const def = ROUTES.find((r) => r.path === path);
  if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  setCurrent(def?.id);

  if (!def) {
    document.title = `找不到頁面｜${APP_NAME}`;
    mount(viewEl, h('div.page-head', h('h1', { tabindex: '-1' }, '找不到頁面')), EmptyState({ title: '這個網址沒有對應的功能', text: '請從功能選單重新選擇。', icon: 'search', action: h('a.btn.btn-primary', { href: '#/' }, '回首頁') }));
    focusHeading(); return;
  }

  mount(viewEl, Loading());
  let view;
  try { view = (await def.load()).default; } catch (err) {
    if (token !== renderToken) return;
    document.title = `${def.label}｜${APP_NAME}`;
    mount(viewEl, h('div.page-head', h('h1', { tabindex: '-1' }, def.label)),
      EmptyState({ title: '此功能模組尚未就緒', text: '這個功能仍在建置或載入失敗。請稍後重新整理，或先使用其他功能。', icon: def.icon, action: h('a.btn.btn-primary', { href: '#/' }, '回首頁') }),
      h('details.disclosure', h('summary', '技術細節'), h('div.disclosure-body', h('code', String(err && err.message ? err.message : err)))));
    focusHeading(); return;
  }
  if (token !== renderToken) return;

  const title = view.title || def.label;
  document.title = `${title}｜${APP_NAME}`;
  const container = h('div.view-body');
  mount(viewEl, view.hideHeader ? null : h('div.page-head', h('h1', { tabindex: '-1' }, title), view.lead ? h('p.lead', view.lead) : null), container);
  try {
    const ctx = { navigate, state: appState, announce, query, route: def };
    const ret = await view.render(container, ctx);
    if (token !== renderToken) { if (typeof ret === 'function') ret(); return; }
    cleanup = ret;
    if (!OWN_REPORT.has(def.id)) {
      viewEl.append(h('div.page-report.no-print',
        h('p.small', '使用上發現問題或內容有誤？'),
        ReportButton(() => pageReportData({ page: title, path: def.path, routeId: def.id, root: container }))));
    }
  } catch (err) {
    console.error(err);
    mount(container, EmptyState({ title: '顯示此頁時發生錯誤', text: String(err && err.message ? err.message : err), icon: 'danger' }));
  }
  focusHeading();
}

let firstRender = true;
function focusHeading() {
  const h1 = viewEl.querySelector('h1');
  if (h1 && !h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
  if (firstRender) { firstRender = false; return; } // do not steal focus on initial load
  window.scrollTo(0, 0);
  (h1 || mainEl).focus({ preventScroll: true });
  announce(`已切換至：${document.title.split('｜')[0]}`);
}

/* ───────── print: open collapsed sections so paper output is complete ───────── */
let reopened = [];
window.addEventListener('beforeprint', () => { reopened = [...document.querySelectorAll('details:not([open])')]; reopened.forEach((d) => { d.open = true; }); });
window.addEventListener('afterprint', () => { reopened.forEach((d) => { d.open = false; }); reopened = []; });

buildNav();
window.addEventListener('hashchange', route);
route();
