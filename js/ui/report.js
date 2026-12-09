// 問題回報：把「當下的輸入與結果」整理成一份報告，供測試者一鍵帶到 GitHub Issues，或複製後以其他管道傳給維護者。
// 純前端：本站沒有後端，也不會自行送出任何資料；只有使用者按下「前往 GitHub 提報」或自行貼上時才離開本機。
import { h, icon, announce } from './dom.js';
import { Button, Modal, copyText, toast } from './components.js';
import { RULE_STATUS } from '../engine/rule-status.js';
import { storage } from './store.js';

export const REPORT_REPO = 'ancientsky/tbdrug';
/** GitHub 對過長的網址會回應錯誤；中文每字編碼後約 9 個字元，故以編碼後長度為準。 */
export const MAX_ISSUE_URL = 7000;

const fence = (lang, text) => `\`\`\`${lang}\n${String(text).replace(/```/g, "'''")}\n\`\`\``;

/**
 * buildReport(data, note) → { title, body, short, tiny }
 * data = { page, path, headline, inputs, summary, ruleIds, extra }
 *   page 頁面名稱；path 路由（如 '/treatment'）；headline 一句話結果（用於標題）；inputs 可重現的引擎輸入（物件）；
 *   summary 當時畫面上的文字結果；ruleIds 觸發的規則代碼。
 * body 為完整報告；short 省略文字結果（可由 inputs 重現）；tiny 只留描述與頁面（網址長度不足時使用）。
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
  const pasteHint = ['', '> 完整報告（含當時顯示的結果）已複製到剪貼簿，可直接貼在這裡。'];
  const title = `[回報] ${data.page}${data.headline ? `：${data.headline}` : ''}`.slice(0, 120);
  return {
    title,
    body: [...head, ...inputs, ...result, ...rules, ...envLines].join('\n'),
    short: [...head, ...inputs, ...rules, ...envLines, ...pasteHint].join('\n'),
    tiny: [...head, ...pasteHint].join('\n'),
  };
}

/** issueUrl(report) → 預先填好標題與內容的「新增 issue」網址；過長時依序退回較短的內容。 */
export function issueUrl(report, max = MAX_ISSUE_URL) {
  const make = (body) => `https://github.com/${REPORT_REPO}/issues/new?title=${encodeURIComponent(report.title)}&body=${encodeURIComponent(body)}`;
  for (const body of [report.body, report.short, report.tiny]) { const u = make(body); if (u.length <= max) return u; }
  return `https://github.com/${REPORT_REPO}/issues/new?title=${encodeURIComponent(report.title)}`;
}

/** openReport(data)：開啟回報對話框。 */
export function openReport(data) {
  const env = { time: new Date().toISOString() };
  const note = h('textarea.input.report-note', { id: 'report-note', rows: '4', 'aria-describedby': 'report-note-hint' });
  const preview = h('pre.report-preview', { tabindex: '0', 'aria-label': '將送出的報告內容' });
  const current = () => buildReport(data, note.value, env);
  const sync = () => { preview.textContent = current().body; };
  note.addEventListener('input', sync); sync();
  const copy = async () => {
    const ok = await copyText(current().body);
    toast(ok ? '已複製回報內容' : '無法複製，請展開「檢視報告內容」手動選取', { tone: ok ? 'success' : 'danger' });
    announce(ok ? '已複製回報內容' : '複製失敗');
    return ok;
  };
  const body = h('div.stack.report',
    h('p', '網站會把這一頁', h('strong', '目前填入的條件與顯示的結果'), '整理成一份報告，您只需要補一句說明。'),
    h('div.field', h('label', { for: 'report-note' }, '哪裡有問題？您預期的結果是什麼？'), note,
      h('p#report-note-hint.field-hint', '例如：「60 kg 的 EMB 應為 1200 mg」「這個警示不該出現」。請勿填寫姓名、病歷號等可辨識病人的資料。')),
    h('details.disclosure', h('summary', '檢視報告內容'), h('div.disclosure-body', preview)),
    h('p.small.report-privacy', icon('lock'), 'GitHub 上的回報是公開的。報告只含年齡、體重與臨床條件，不含個人識別資料；網站本身不會自動傳送任何資料。'));
  Modal({
    title: '回報問題',
    body,
    actions: [
      { label: '取消', value: 'cancel' },
      { label: '複製回報內容', value: 'copy', onClick: async () => { await copy(); return false; } },
      { label: '前往 GitHub 提報', value: 'github', primary: true, onClick: async () => {
        const win = window.open(issueUrl(current()), '_blank', 'noopener');
        await copy();
        if (!win) toast('瀏覽器擋下了新分頁；報告已複製，請自行開啟 GitHub Issues 貼上', { tone: 'info', timeout: 8000 });
      } },
    ],
  }).open();
  note.focus();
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
