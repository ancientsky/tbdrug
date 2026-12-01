# UI Kit（`js/ui/`）

純 ES module、零相依、CSP 安全（不使用 `innerHTML`、inline style 屬性或 inline script）。
一律從 `js/ui/index.js` 匯入：

```js
import { h, Card, AlertList, DosePill, DecisionTrace, numberField, formGrid } from '../ui/index.js';
```

元件實例：`tests/ui/kit-demo.html`（`python3 -m http.server` 後開啟，即活的樣式指南）。

## 1. View 模組契約（`js/views/<name>.js`）

```js
export default {
  title: '結核病處方',          // shell 用它產生唯一的 <h1> 與 document.title
  lead: '一句話說明',            // 選填，顯示在 h1 下
  hideHeader: false,            // true → view 自己輸出唯一的 <h1>（僅首頁使用）
  render(container, ctx) {      // 可為 async；回傳值若是函式，離開頁面時會被呼叫（清理 timer／訂閱）
    container.append(/* … */);
    return () => {};
  },
};
```

`ctx = { navigate(path), state, announce(msg, {assertive}), query: URLSearchParams, route }`

- 路由在 `js/app.js` 的 `ROUTES`（`#/treatment`、`#/ltbi`…），檔名須與路由同名（`/treatment` → `views/treatment.js`）。模組不存在時 shell 顯示「尚未就緒」。
- **標題階層**：shell 已輸出 `<h1>`，view 內從 `<h2>` 開始；`Card` 預設 `level: 2`，巢狀時請傳 `level: 3`。
- 換頁時 shell 會把焦點移到 `<h1>`、更新標題並播報；view 內動態更新結果時請自行 `ctx.announce('已更新處方建議')`。
- `ctx.state` = `appState`（見 §3），跨頁共用病人條件。查詢字串：`#/rules?id=TB-STD-01` → `ctx.query.get('id')`。

## 2. `h()` 與工具（`dom.js`）

```js
h('div.card#x', { class: 'extra', dataset: { id: 1 }, onclick: fn, style: { width: '40%', '--gap': '4px' }, hidden: cond }, child1, [child2], 'text')
```
- tag 可省略（預設 `div`）；支援 SVG 標籤；children 可為 Node／字串／數字／陣列／kit 物件（有 `.el`）；`null`/`false` 會被略過。
- `mount(el, ...children)`（取代內容）、`clear(el)`、`frag(...)`、`uid(prefix)`。
- `icon(name, { label, size })`：inline SVG，預設 `aria-hidden`；`ICON_NAMES` 列出全部（home, diagnosis, pill, shield, calendar, pause, warning, audit, learn, logic, info, danger, success, sun, moon, menu, close, chevron, arrow, check, copy, print, download, trash, search, book, doctor, people, more, external, lock）。
- `announce(msg, { assertive })`：aria-live 播報。
- `citeLabel(cite)`：`{chapter: 4, ref: '4.2'}` / `{ch:'第四章', ref:'表 4-1'}` / 字串 → `指引 第四章 4.2`。
- `fmt.num(n, digits)`、`fmt.mg(n)`、`fmt.date('2026-12-01')` → `2026/12/01（二）`。

## 3. Store（`store.js`）

```js
const s = createStore({ a: 1 }, { persistKey: 'my:v1' });   // persistKey 選填 → localStorage（前綴 tbdrug:）
s.get(); s.get('a'); s.set({ a: 2 }); s.update('patient', { weightKg: 52 }); const off = s.subscribe((state, prev) => {}); s.reset();
appState            // 共用：{ patient, disease, ltbi, schedule, rx }，已持久化於本機
clearAllData()      // 清除所有 tbdrug: 資料並重設所有 store（選單「清除資料」已接好）
storage.get/set/remove(key)   // try/catch 包好的 localStorage JSON 存取
```
病人資料只能存在本機；不要送往任何網路端點（CSP 也會擋）。

## 4. 表單（`forms.js`）

每個 builder 回傳 **Field**：`{ el, input, name, value(get/set), validate() → boolean, setError(msg|null), on(fn) → off, focus() }`，
並自動處理 `<label for>`、`aria-describedby`（hint＋錯誤）、`aria-invalid`、`aria-required`、群組的 `fieldset/legend`。

```js
const weight = numberField({ label: '體重', name: 'weightKg', unit: 'kg', min: 2, max: 250, required: true, hint: '…', integer: false, validate: (v) => null });
const start  = dateField({ label: '開始治療日', name: 'startDate', value: '2026-12-01', min, max, required: true });   // ISO 字串
const renal  = selectField({ label: '腎功能', name: 'renal', options: [{ value: 'normal', label: '正常' }, …], placeholder: '請選擇' });
const hist   = radioGroup({ label: '結核病史', name: 'history', options: [{ value, label, description }], required: true, vertical: true });
const como   = checkboxGroup({ label: '共病', name: 'comorbid', options: […], value: ['dm'] });        // → 陣列
const sex    = segmented({ label: '性別', name: 'sex', options: [{ value: 'M', label: '男' }, { value: 'F', label: '女' }] });
const preg   = toggle({ label: '懷孕', name: 'pregnant', value: false, hint: '…' });                   // → boolean，role="switch"
const note   = textField({ label: '備註', name: 'note', multiline: true });

formSection('病人條件', formGrid(weight, start, renal, sex, preg), hist, como);   // fieldset+legend 與響應式格線
weight.on((value) => recompute());       // 值改變
validateAll(fields)                      // 全部驗證，焦點移到第一個錯誤欄位
collect(fields)                          // → { weightKg: 52, startDate: '…', … }（以 name 為 key）
const off = bind(fields, appState, 'patient');   // 從 store 還原並在變更時寫回
```
option 的 `value` 會保留原型別（number/boolean/string）。數字欄位接受全形數字，空值為 `null`。

## 5. 元件（`components.js`）

| 元件 | 用法 |
|---|---|
| `Card({ title, subtitle, icon, actions, tone:'primary'\|'accent'\|'sunken', level, href, class }, ...children)` | 區塊容器；`href` → 整張可點 |
| `Alert({ level, code, title, detail, cite, source }, { headingLevel })` | `level`: danger／warning／info／success（圖示＋文字標籤＋顏色）；`detail` 可為字串或陣列；`cite` 顯示為出處 chip；`source` 非 `'TW'`（WHO／ATS）會加「補充來源」徽章 |
| `AlertList(alerts, { sort, empty })` | 依嚴重度排序的清單 |
| `Badge(text, tone, iconName)`、`CiteChip(cite, source)` | 徽章、出處 chip |
| `Tabs({ label, tabs:[{ id, label, content }], selected, onChange })` → `{ el, select, selected }` | WAI-ARIA tabs（←/→/Home/End）；`content` 可為延遲函式 |
| `Disclosure({ summary, open, icon }, ...children)`、`Accordion(items, { exclusive })` | 原生 `<details>` |
| `Stepper(steps, currentIndex)`、`Wizard({ steps:[{ title, render(state), validate(state) }], state, onFinish, finishLabel })` | 步驟列／精靈（換步時焦點移到步驟標題並播報） |
| `Modal({ title, body, actions:[{ label, primary, danger, value, onClick }], onClose }).open()`、`confirmDialog({ title, message, danger })` → `Promise<boolean>` | 原生 `<dialog>`：焦點限制、Esc、關閉後焦點回原按鈕 |
| `toast(msg, { tone, timeout })`、`Tooltip(text, { label })` | 提示訊息／「ⓘ」說明（hover、focus、Esc） |
| `DataTable({ caption, columns:[{ key, label, numeric, render }], rows, rowHeader, empty })` | `<caption>`、`scope`、可橫向捲動且可聚焦 |
| `Progress({ label, value, max, text })` | 進度條（附數字） |
| `Button(label, { icon, variant:'primary'\|'ghost'\|'danger', small, iconOnly, onClick, ...attrs })` | 按鈕（最小 44 px；`small` 36 px） |
| `CopyButton(textOrFn)`、`PrintButton()`、`downloadFile(name, content, mime)` | 複製／列印／下載（`.ics` 用 `'text/calendar'`） |
| `EmptyState({ title, text, icon, action, level })`、`Loading(text)`、`KeyValue([[term, value]])` | 空狀態、載入中、`<dl>` |

## 6. 視覺化（`viz.js`）

```js
DosePill({ drug: 'INH', name: 'isoniazid', doseMg: 300, frequency: 'daily',   // daily|tiw|biw_tiw|weekly|bid|… 或任意字串
           mgPerKg: 5.2, rangeMgPerKg: [4, 6], targetMgPerKg: 5, maxMg: 300,
           tablets: [{ strengthMg: 100, count: 3 }, 'Rifinah 300 × 2 顆'], notes: ['…'], badge: '腎功能調整' })
```
顯示劑量、顆數與 mg/kg 量尺；超出範圍時以文字徽章「高於／低於建議範圍」＋紅色邊標示。

```js
Timeline({ title: '療程時間軸', unitDays: 30,
           segments: [{ label: '加強期 HRZE', days: 60, start: '2026-12-01', end: '2027-01-29', detail: '…' },
                      { label: '中斷', days: 12, kind: 'gap' }, { label: '持續期 HRE', days: 120 }],
           markers: [{ day: 60, label: '第 2 個月驗痰', date: '2027-01-30' }] })
```
SVG（`role="img"`＋摘要）加上可見的文字圖例（完整文字替代）。

### DecisionTrace —— 每個開立處方／判定的功能都必須附上

```js
DecisionTrace([
  { ruleId: 'TB-STD-01', title: '新病人標準處方', when: '新病人、藥敏未知',
    inputs: { 病史: '新病人', 體重: '52 kg' },          // 物件／字串陣列／字串
    outcome: '2HRZE / 4HRE', cite: { chapter: 4, ref: '4.2' }, source: 'TW' },
], { title: '決策邏輯', open: false, headingLevel: 3 })
```
輸出可用鍵盤展開的面板：依序列出規則、條件、使用的資料、結論、出處 chip（非台灣指引加「補充來源」），並連到 `#/rules?id=<ruleId>`。
規則總覽頁（`views/rules.js`）會載入 `js/engine/rules.js` 與 `js/diagnosis/rules.js` 中名為 `RULES`（或 `*RULES`）的匯出，
形狀為陣列或 `{id: rule}`，每條 `{ id, title, domain, condition, action, note?, cite, source }`；`ruleId` 必須與其 `id` 一致，連結才會定位。

## 7. 版面與樣式類別

`.stack`／`.stack-lg`（垂直間距）、`.row`（水平換行）、`.grid-2`／`.grid-3`、`.split`（≥1200 px 左表單右結果；子元素加 `.sticky`）、
`.form-grid`（子元素加 `.span-all` 佔整列）、`.muted`、`.small`、`.num`、`.nowrap`、`.sr-only`、`.no-print`、`.print-only`。
顏色一律使用 `assets/css/tokens.css` 的 CSS 變數（淺／深色皆已通過對比檢查），不要寫死色碼。

## 8. 無障礙守則（新增 view 時）

1. 只用 kit 的表單 builder（或自行確保 label／describedby／錯誤訊息）；群組用 `radioGroup`／`checkboxGroup`／`formSection`。
2. 嚴重度不可只靠顏色——用 `Alert`／`Badge` 的圖示與文字。
3. 互動元素用原生 `<button>`／`<a>`；圖示按鈕給 `aria-label`（`Button(label, { iconOnly: true })`）。
4. 表格用 `DataTable`；圖表提供文字替代。
5. 結果區動態更新 → `ctx.announce()`；不要自動搶焦點，除非是使用者送出後的結果標題。
6. 320 px 寬不可水平捲動；點擊目標 ≥ 24×24 px（建議 44）。
7. 完成後執行 `node tests/ui/smoke.mjs`（每條路由都會跑 axe，必須 0 violations）。
