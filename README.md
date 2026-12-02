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
raw/                  指引原始 PDF
```

## 部署

以 GitHub Pages 從 `main` 分支的根目錄（`/`）直接發佈，不需建置步驟；
所有資源皆使用相對路徑，可在 `https://<帳號>.github.io/tbdrug/` 子路徑下運作。根目錄的 `.nojekyll` 用來停用 Jekyll 處理。
（Repository → Settings → Pages → Source 選 “Deploy from a branch”，Branch 選 `main`、資料夾 `/ (root)`。）
