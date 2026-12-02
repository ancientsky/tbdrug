// Renders every kit component once: used by smoke.mjs for axe / keyboard checks and as a living style guide.
import {
  h, Card, Alert, AlertList, Badge, CiteChip, Tabs, Accordion, Disclosure, Stepper, Wizard, Modal, toast, Tooltip,
  DataTable, Progress, Button, CopyButton, PrintButton, downloadFile, EmptyState, KeyValue,
  numberField, textField, dateField, selectField, radioGroup, checkboxGroup, segmented, toggle, formGrid, formSection, validateAll, collect,
  DosePill, Timeline, DecisionTrace, createStore,
} from '../../js/ui/index.js';

const store = createStore({ count: 0 });
const weight = numberField({ label: '體重', name: 'weightKg', unit: 'kg', min: 2, max: 250, required: true, hint: '請輸入實際體重' });
const age = numberField({ label: '年齡', name: 'ageYears', unit: '歲', min: 0, max: 120, integer: true, value: 45 });
const start = dateField({ label: '開始治療日', name: 'startDate', value: '2026-12-01', required: true });
const renal = selectField({ label: '腎功能', name: 'renal', options: [{ value: 'normal', label: '正常' }, { value: 'ccr_lt30', label: 'CCr < 30 mL/min' }, { value: 'hemodialysis', label: '血液透析' }] });
const history = radioGroup({ label: '結核病史', name: 'history', required: true, options: [{ value: 'new', label: '新病人', description: '未曾治療或治療少於 4 週' }, { value: 'relapse', label: '復發' }, { value: 'after_ltfu', label: '失落再治' }] });
const comorbid = checkboxGroup({ label: '共病', name: 'comorbid', options: [{ value: 'dm', label: '糖尿病' }, { value: 'hiv', label: '愛滋病毒感染' }, { value: 'gout', label: '痛風' }], value: ['dm'] });
const sex = segmented({ label: '性別', name: 'sex', options: [{ value: 'M', label: '男' }, { value: 'F', label: '女' }] });
const preg = toggle({ label: '懷孕', name: 'pregnant', hint: '懷孕時禁用 streptomycin' });
const note = textField({ label: '備註', name: 'note', placeholder: '選填' });
const fields = [weight, age, start, renal, history, comorbid, sex, preg, note];
const out = h('pre#form-out', { tabindex: '0', 'aria-label': '表單輸出' }, '（尚未送出）');

const trace = [
  { ruleId: 'TB-STD-01', title: '新病人標準處方', when: '新病人、藥敏未知、無禁忌', inputs: { 病史: '新病人', 藥敏: '未知' }, outcome: '2HRZE / 4HRE', cite: { chapter: 4, ref: '4.2' }, source: 'TW' },
  { ruleId: 'TB-EXT-01', title: '持續期延長', when: '胸部 X 光有開洞病灶', inputs: ['開洞：是', '第二個月培養：陽性'], outcome: '持續期延長為 7 個月（共 9 個月）', cite: { chapter: 4, ref: '4.2' } },
  { ruleId: 'INT-ATS-01', title: '中斷後接續（補充）', when: '加強期中斷少於 14 天', inputs: '中斷 9 天', outcome: '接續原處方並補足劑次', cite: 'ATS/CDC/IDSA 2016 Table 6', source: 'ATS' },
];

document.getElementById('view').append(h('div.stack-lg',
  h('div.page-head', h('h1', '元件展示'), h('p.lead', 'UI 元件庫的所有元件。')),
  Card({ title: '警示', icon: 'warning' }, AlertList([
    { level: 'info', code: 'I1', title: '一個月以 30 天計算', cite: { chapter: 4, ref: '4.2' }, source: 'TW' },
    { level: 'danger', code: 'D1', title: '孕婦禁用 streptomycin', detail: '請改用其他藥物。', cite: { chapter: 6, ref: '6.1.5' }, source: 'TW' },
    { level: 'warning', code: 'W1', title: 'CCr < 30：EMB、PZA 改每週 3 次', detail: ['劑量不變', '透析當天於透析後服用'], cite: { chapter: 4, ref: '4.7' } },
    { level: 'success', code: 'S1', title: '處方符合指引', cite: '第四章 4.2' },
    { level: 'warning', code: 'W2', title: '中斷處理採用補充來源', detail: '台灣指引未詳述。', cite: 'ATS/CDC/IDSA 2016', source: 'ATS' },
  ])),
  Card({ title: '徽章與出處', icon: 'book' }, h('p.row', Badge('預設'), Badge('主要', 'primary'), Badge('危險', 'danger', 'danger'), Badge('注意', 'warning', 'warning'), Badge('說明', 'info', 'info'), Badge('符合', 'success', 'success'), CiteChip({ chapter: 10, ref: '表 10-5' }, 'WHO'), Tooltip('一個月以 30 天計算。', { label: '月份計算說明' }))),
  Card({ title: '表單', icon: 'doctor' },
    formSection('病人條件', formGrid(weight, age, start, renal, sex, preg), history, comorbid, note),
    h('div.row', { style: { marginTop: 'var(--sp-4)' } },
      Button('送出', { variant: 'primary', id: 'submit', onClick: () => { if (validateAll(fields)) out.textContent = JSON.stringify(collect(fields)); } }),
      Button('開啟對話框', { id: 'open-modal', onClick: () => Modal({ title: '示範對話框', body: h('p', '焦點會被限制在對話框內，按 Esc 關閉後回到原按鈕。'), actions: [{ label: '取消' }, { label: '確定', primary: true }] }).open() }),
      Button('顯示提示訊息', { id: 'toast', onClick: () => toast('已儲存') }),
      CopyButton('複製的文字'), PrintButton(), Button('下載 .ics', { icon: 'download', small: true, onClick: () => downloadFile('demo.ics', 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', 'text/calendar') })),
    out),
  Card({ title: '劑量顯示', icon: 'pill' }, h('div.grid-2',
    DosePill({ drug: 'INH', name: 'isoniazid', doseMg: 300, frequency: 'daily', mgPerKg: 5.0, rangeMgPerKg: [4, 6], targetMgPerKg: 5, maxMg: 300, tablets: [{ strengthMg: 100, count: 3 }], notes: ['建議併用 pyridoxine 50 mg'] }),
    DosePill({ drug: 'EMB', name: 'ethambutol', doseMg: 1200, frequency: 'tiw', mgPerKg: 24, rangeMgPerKg: [15, 20], maxMg: 1600, tablets: ['EMB 400 mg × 3 顆'], badge: '腎功能調整' }))),
  Card({ title: '療程時間軸', icon: 'calendar' }, Timeline({ segments: [
    { label: '加強期 HRZE', days: 60, start: '2026-12-01', end: '2027-01-29' },
    { label: '中斷', days: 12, kind: 'gap' },
    { label: '持續期 HRE', days: 120, detail: 'INH＋RMP＋EMB' }],
  markers: [{ day: 60, label: '第 2 個月驗痰', date: '2027-01-30' }, { day: 150, label: '第 5 個月驗痰' }] }),
  Progress({ label: '已服劑次', value: 72, max: 180 })),
  Card({ title: '決策邏輯', icon: 'logic' }, DecisionTrace(trace, { open: true })),
  Card({ title: '分頁、摺疊與步驟', icon: 'learn' },
    Tabs({ label: '示範分頁', tabs: [{ id: 'a', label: '處方', content: h('p', '處方內容') }, { id: 'b', label: '監測', content: () => h('p', '監測內容') }, { id: 'c', label: '衛教', content: h('p', '衛教內容') }] }),
    Accordion([{ summary: '為什麼先加 INH？', content: h('p', '早期殺菌力最高，並保護 RMP。'), open: true }, { summary: '何時延長療程？', content: h('p', '開洞、第二個月培養陽性或加強期未全程使用 PZA。') }]),
    Disclosure({ summary: '單一摺疊區塊', icon: 'info' }, h('p', '內容')),
    Wizard({ steps: [{ title: '病人', render: () => h('p', '第一步內容') }, { title: '疾病', render: () => h('p', '第二步內容') }, { title: '結果', render: () => h('p', '第三步內容') }], onFinish: () => toast('完成') })),
  Card({ title: '表格', icon: 'audit' }, DataTable({ caption: '四合一複方依體重顆數', rowHeader: 'w', columns: [{ key: 'w', label: '體重' }, { key: 'n', label: '每日顆數', numeric: true }, { key: 'c', label: '出處' }], rows: [{ w: '30–37 kg', n: 2, c: '表 6-2' }, { w: '38–54 kg', n: 3, c: '表 6-2' }, { w: '55–70 kg', n: 4, c: '表 6-2' }, { w: '≥ 71 kg', n: 5, c: '表 6-2' }] }),
    KeyValue([['處方', '2HRZE / 4HRE'], ['總療程', '6 個月（180 天）']]),
    Stepper(['輸入', '確認', '結果'], 1),
    EmptyState({ title: '尚無結果', text: '請先輸入病人條件。', level: 3 })),
  h('p', h('span#store-out', String(store.get('count'))), ' ', Button('store +1', { small: true, id: 'store-inc', onClick: () => store.set({ count: store.get('count') + 1 }) }))));
store.subscribe((s) => { document.getElementById('store-out').textContent = String(s.count); });
