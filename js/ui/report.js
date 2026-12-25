// 公開問題回報只提供固定網址與最小化範本。完整重現資料僅供明確確認的合成測試，留在本機直到手動複製；
// 完整報告只以 email 或通訊軟體私下傳給維護者，不貼到公開 Issue。
import { h, icon, announce } from './dom.js';
import { Button, Modal, copyText, toast } from './components.js';
import { RULE_STATUS } from '../engine/rule-status.js';
import { storage } from './store.js';

export const REPORT_REPO = 'ancientsky/tbdrug';
const PUBLIC_ROUTES = new Set(['/', '/diagnosis', '/treatment', '/ltbi', '/adverse', '/schedule', '/interruption', '/audit', '/drtb', '/learn', '/rules', '/about']);

/** 公開範本只使用固定的路由白名單與指引版本；絕不取用頁面標題、個案、結果、備註、環境或畫面文字。 */
export function buildPublicReport(data) {
  const route = PUBLIC_ROUTES.has(data?.path) ? data.path : '未指定';
  return ['### 問題描述', '（請以合成資料描述問題；不要貼上真實個案資料或截圖）',
    '', '### 頁面', route === '未指定' ? route : `（#${route}）`, '', '### 指引版次', RULE_STATUS.edition].join('\n');
}

/** 不帶 title/body、任何查詢參數或 hash，避免在 GitHub 顯示提交畫面前傳出資料。 */
export function issueUrl() {
  return `https://github.com/${REPORT_REPO}/issues/new`;
}

const fence = (lang, text) => `\`\`\`${lang}\n${String(text).replace(/```/g, "'''")}\n\`\`\``;

/**
 * buildReport(data, note) → { title, body }（本機合成測試專用）
 * data = { page, path, headline, inputs, summary, ruleIds, extra }
 *   page 頁面名稱；path 路由（如 '/treatment'）；headline 一句話結果（用於標題）；inputs 可重現的引擎輸入（物件）；
 *   summary 當時畫面上的文字結果；ruleIds 觸發的規則代碼。
 * body 為完整報告，不得用於公開 issue 或自動傳送。
 */
export function buildReport(data, note = '', env = {}) {
  const desc = note.trim() || '（未填寫，請在此補充：哪裡有問題？您預期的結果是什麼？）';
  const head = ['### 問題描述', desc, '', '### 頁面', `${data.page}（#${data.path}）`];
  const inputs = ['', '### 輸入資料（可重現）', fence('json', JSON.stringify(data.inputs ?? {}, null, 1))];
  const result = data.summary ? ['', '### 當時顯示的結果', fence('text', data.summary)] : [];
  const rules = (data.ruleIds || []).length ? ['', '### 觸發的規則', [...new Set(data.ruleIds)].join('、')] : [];
  const envLines = ['', '### 環境',
    `- 指引版次：${RULE_STATUS.edition}（規則核對日 ${RULE_STATUS.checkedOn}）`,
    `- 回報時間：${env.time || new Date().toISOString()}`,
    `- 瀏覽器：${env.ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')}`,
    `- 視窗：${env.viewport ?? (typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : '')}`];
  const title = `[回報] ${data.page}${data.headline ? `：${data.headline}` : ''}`.slice(0, 120);
  return {
    title,
    body: [...head, ...inputs, ...result, ...rules, ...envLines].join('\n'),
  };
}

/** openReport(data)：公開回報與本機合成測試分離；勾選不會傳送或複製資料。 */
export function openReport(data) {
  const publicText = buildPublicReport(data);
  const publicPreview = h('pre.report-preview', { tabindex: '0', 'aria-label': '公開回報範本' }, publicText);
  const confirm = h('input#report-synthetic', { type: 'checkbox' });
  const local = h('div');
  const copy = async (text, label) => {
    const ok = await copyText(text);
    toast(ok ? `已複製${label}` : '無法複製，請手動選取內容', { tone: ok ? 'success' : 'danger' });
    announce(ok ? `已複製${label}` : '複製失敗');
  };
  confirm.addEventListener('change', () => {
    // 不在預設 DOM 中呈現完整個案；取消勾選時移除本機備註與預覽。
    local.replaceChildren();
    if (!confirm.checked) return;
    const note = h('textarea.input.report-note', { id: 'report-note', rows: '3', 'aria-describedby': 'report-note-hint' });
    const preview = h('pre.report-preview.report-detail-preview', { tabindex: '0', 'aria-label': '本機合成測試報告' });
    const env = { time: new Date().toISOString() };
    const current = () => buildReport(data, note.value, env).body;
    const sync = () => { preview.textContent = current(); };
    note.addEventListener('input', sync); sync();
    local.append(h('div.stack',
      h('div.field', h('label', { for: 'report-note' }, '合成案例問題描述'), note,
        h('p#report-note-hint.field-hint', '僅限完全虛構的測試資料。請勿填入真實個案條件、姓名、病歷號或其他可識別資料。取消上方勾選會清除這裡填寫的內容。')),
      h('details.disclosure', h('summary', '檢視本機合成測試報告'), h('div.disclosure-body', preview)),
      h('button.btn.btn-sm', { type: 'button', onclick: async () => { if (confirm.checked) await copy(current(), '完整報告，請以 email 或通訊軟體私下傳給維護者'); } }, '複製完整報告（私下傳給維護者）')));
  });
  const body = h('div.stack.report',
    h('p', 'GitHub Issues 為公開管道。前往 GitHub 只會開啟空白提報頁，不會帶入個案、結果、備註或自動複製資料。'),
    h('details.disclosure', h('summary', '檢視公開回報範本'), h('div.disclosure-body', publicPreview)),
    h('p.small.report-privacy', icon('lock'), '即使沒有姓名或病歷號，臨床條件仍可能涉及敏感個資。請勿將真實個案或完整畫面貼到公開 Issue。'),
    h('label.report-consent', confirm, h('span', '我確認目前頁面與跨頁保存資料均為完全虛構的合成測試案例，才顯示本機重現報告。')),
    h('p.small.muted', '完整報告僅供合成測試；複製後請以 email 或通訊軟體私下傳給維護者，不要貼到公開 Issue。'),
    local);
  Modal({
    title: '回報問題',
    body,
    actions: [
      { label: '取消', value: 'cancel' },
      { label: '複製公開範本', value: 'copy', onClick: async () => { await copy(publicText, '公開範本'); return false; } },
      { label: '前往 GitHub 提報（另開新視窗）', value: 'github', primary: true, onClick: () => {
        window.open(issueUrl(), '_blank', 'noopener,noreferrer');
        return false; // 對話框保留，讓使用者仍可回來複製公開範本
      } },
    ],
  }).open();
}

/** ReportButton(getData, { label }) — getData() 回傳 buildReport 所需的 data。 */
export function ReportButton(getData, { label = '回報問題', small = true } = {}) {
  const btn = Button(label, { icon: 'warning', small, onClick: () => openReport(getData()) });
  btn.classList.add('report-btn');
  return btn;
}

const MAX_SCREEN_TEXT = 6000;
/**
 * pageReportData({ page, path, routeId, root }) — 沒有專屬回報內容的頁面用：
 * 輸入取自該頁保存在本機的表單狀態（<routeId>:v1、<routeId>-view:v1）與跨頁共用的病人／處方條件（state:v1）；
 * 結果取自畫面上的文字（不含按鈕與表單）；規則代碼取自畫面上的規則連結。
 */
export function pageReportData({ page, path, routeId, root }) {
  const inputs = {};
  for (const key of [`${routeId}:v1`, `${routeId}-view:v1`, 'state:v1']) { const v = storage.get(key); if (v != null) inputs[key] = v; }
  const c = root.cloneNode(true);
  c.querySelectorAll('button, form, script, style, .page-report, [hidden]').forEach((n) => n.remove());
  const seen = new Set(); const lines = [];
  c.querySelectorAll('h1, h2, h3, h4, p, li, dt, dd, th, td, summary, legend, caption').forEach((n) => {
    if ([...n.children].some((k) => /^(P|LI|DT|DD|UL|OL|TABLE|DL)$/.test(k.tagName))) return; // 只取最內層，避免重複
    const t = n.textContent.replace(/\s+/g, ' ').trim();
    if (t && !seen.has(t)) { seen.add(t); lines.push(t); }
  });
  let summary = lines.join('\n');
  if (summary.length > MAX_SCREEN_TEXT) summary = `${summary.slice(0, MAX_SCREEN_TEXT)}\n…（畫面文字過長，已截斷）`;
  const ruleIds = [...root.querySelectorAll('a[href*="#/rules?id="]')].map((a) => decodeURIComponent(a.getAttribute('href').split('id=')[1] || '').split('&')[0]).filter(Boolean);
  return { page, path, inputs, summary, ruleIds };
}
