# 結核病診治輔助（tbdrug）

依據衛生福利部疾病管制署《結核病診治指引》第七版（原始檔在 [`raw/`](raw/)）製作的臨床決策輔助網頁，
對象為臨床醫師與公共衛生人員：

- **診斷輔助**：疑似結核病與潛伏結核感染（LTBI）的檢查步驟
- **結核病處方**：依年齡、體重、共病、腎功能、藥敏等條件試算處方、劑量、複方顆數與療程
- **潛伏結核感染**：處方選擇、劑量與完治期限
- **療程與行事曆**：精算療程日期、匯出 `.ics`（可匯入 Google 日曆）提醒服藥與回診
- **中斷與例外**：服藥中斷後接續或重啟的判定
- **不良反應**：肝炎判定、漸進式給藥、替代處方
- **處方審核**：比對醫師處方是否符合指引
- **互動教學**、**決策邏輯**（每條規則與指引出處皆可查詢）

> **免責聲明**：本工具僅供醫療與公共衛生專業人員作為決策輔助，不能取代臨床判斷與專家諮詢，
> 亦非疾病管制署官方產品。指引若有更新，請以疾病管制署公告為準。

## 特性

- 純靜態、免建置、零執行期相依（vanilla ES modules）；不載入任何外部資源，並設有嚴格的 CSP。
- 資料只存在使用者瀏覽器的 localStorage，可一鍵清除；沒有後端、帳號或追蹤。
- 依「網站無障礙規範」AA（WCAG 2.2 AA）設計：鍵盤可操作、螢幕報讀、深淺色主題、320 px／200% 放大不需水平捲動。

## 本機執行

```bash
python3 -m http.server 8080
```

開啟 <http://localhost:8080/>。（ES modules 需要透過 HTTP 載入，不能直接用 `file://` 開啟。）

## 測試

```bash
npm test
```

計算引擎與診斷邏輯的單元測試（Node 內建 test runner，Node ≥ 18）。

```bash
node tests/ui/contrast.mjs
```

以數值檢查設計 token 的對比（文字 ≥ 4.5:1、介面元件 ≥ 3:1，淺色與深色）。

```bash
npm i --no-save axe-core
```

```bash
node tests/ui/smoke.mjs
```

UI 冒煙與無障礙測試（需要 Playwright 與 Chromium）：每條路由於 360 px 與 1280 px、淺色與深色下，
檢查無 console 錯誤、無水平溢出、單一 `<h1>`、換頁焦點管理、純鍵盤導覽，並以 axe-core 驗證 WCAG 2.x A/AA 零違規。
加上 `--shots <資料夾>` 可輸出截圖。

```bash
node tests/ui/review.mjs
```

規則版次與核對狀態的畫面測試：平時不顯示提醒；模擬指引改版後有待複核規則時，每一頁上方都會出現提醒。

```bash
node tests/ui/report.mjs
```

「回報問題」流程的畫面測試：報告內的輸入資料以引擎重算後，須與畫面結果一致；GitHub 連結指向本 repo 的新增 issue 頁，且不超過網址長度上限。

## 問題回報（給協助測試的同仁）

「結核病處方」與「處方審核」的結果旁有「回報問題」按鈕；其他頁面的按鈕在頁面最下方（帶入該頁保存的填寫內容與畫面文字）。按下後，網站會把當時填入的條件、畫面上的結果、
觸發的規則代碼與瀏覽器資訊整理成一份報告，測試者只需補一句說明：

- **前往 GitHub 提報**：開啟本 repo 已填好標題與內容的新增 issue 頁（需要 GitHub 帳號，按「Submit」才會送出）。
- **複製回報內容**：沒有 GitHub 帳號時，複製後以 email 或通訊軟體傳給維護者即可。

報告中的「輸入資料」是可直接餵給 `js/engine` 的 JSON，維護者可原樣重現個案。報告不含姓名、病歷號等個人識別資料；
網站本身沒有後端，不會自動傳送任何資料。實作在 `js/ui/report.js`。

## 規則的版次、核對狀態與改版紀錄

每條規則都記錄「依據哪一版指引」與「核對狀態」，在「決策邏輯」頁可以查看與篩選：

| 狀態 | 意思 |
| --- | --- |
| 原句與指引逐字相符 | 規則所附的指引原句，在指引文字中逐字找到 |
| 原句大部分相符 | 原句是節錄，或出自表格（PDF 轉文字時儲存格會被打斷） |
| 引用的章節仍在 | 規則沒有附原句，只確認引用的章節、表、圖編號還在；內容需人工核對 |
| 已人工核對 | 已有人對照指引確認，並登錄在 `HUMAN_REVIEWS` |
| 待複核 | 原句或章節在現行指引中找不到，或規則仍停在舊版次 |
| 本工具慣例／外部來源 | 不依台灣指引條文，不做比對 |

自動比對只能確認原句或章節編號還在，**不能代替熟悉指引的人逐條核對內容**。

```bash
node tools/verify-rules.mjs
```

逐條比對規則目錄與指引文字並印出結果；狀態檔過期時會失敗。`npm test` 也會做同樣的檢查。

```bash
node tools/verify-rules.mjs --write
```

更新狀態檔 `js/engine/rule-status.js`（修改規則或其原句後執行）。

### 指引改版流程

1. 把新版 PDF 放進新資料夾，轉成文字（需要 `pdftotext`）：

   ```bash
   tools/extract-guideline.sh <新版 PDF 資料夾> TW-TB-8
   ```

2. 先試算哪些規則受影響，不會改動任何檔案：

   ```bash
   node tools/verify-rules.mjs --edition TW-TB-8 --report pending.md
   ```

   只有「原句逐字相符」的規則會自動視為新版仍適用；其餘全部列入待複核清單。
3. 在 `js/engine/rule-changelog.js` 的 `EDITIONS` 加上新版次、把 `CURRENT_EDITION` 指向它，並同步 `js/engine/util.js` 的 `GUIDELINE`。
4. 逐條處理待複核清單：
   - 內容不變：在 `HUMAN_REVIEWS` 登錄核對人與日期。
   - 內容有變：修改 `rules.js`（或 `js/diagnosis/rules.js`）的規則與原句，補上測試，再登錄核對。
   - 已被取代或刪除：把規則從目錄移到 `RETIRED_RULES`（保留原內容、停用日期與原因），不要直接刪除。
5. 在 `RULE_CHANGELOG` 最前面加一筆，寫明新增、修改、停用了哪些規則。
6. 更新狀態檔並跑全部測試：

   ```bash
   node tools/verify-rules.mjs --write
   ```

   ```bash
   npm test
   ```

待複核清單清空之前，工具每一頁上方都會顯示「有 N 條規則尚未依新版核對」。

## 專案結構

```
index.html            應用程式外殼（唯一的 HTML）
assets/css/           tokens.css（設計 token）、app.css、print.css
js/app.js             路由、導覽、主題、焦點管理
js/ui/                UI 元件庫（說明見 js/ui/KIT.md）
js/views/             各功能頁（一條路由一個模組）
js/engine/            處方、劑量、排程、審核等純函式計算引擎（無 DOM）
js/diagnosis/         診斷邏輯與規則
js/content/           教學內容
tests/                單元測試與 UI 測試
tools/                規則核對工具（verify-rules.mjs、extract-guideline.sh）
raw/                  指引原始 PDF；raw/text/<版次>/ 為轉出的純文字（規則核對的依據）
```

## 部署

以 GitHub Pages 從 `main` 分支的根目錄（`/`）直接發佈，不需建置步驟；
所有資源皆使用相對路徑，可在 `https://<帳號>.github.io/tbdrug/` 子路徑下運作。根目錄的 `.nojekyll` 用來停用 Jekyll 處理。
（Repository → Settings → Pages → Source 選 “Deploy from a branch”，Branch 選 `main`、資料夾 `/ (root)`。）
