# 與醫令系統、公衛管理系統整合

這份文件說明如何把本專案的規則引擎（`js/engine`）接到其他系統。引擎是沒有相依套件的純函式：輸入 JSON、輸出 JSON，不連網、不存資料。

> **使用前請先讀這三點**
> 1. 輸出是臨床決策輔助，不能取代臨床判斷與專家諮詢。
> 2. 規則尚未經臨床專家完整審閱，本專案也不是疾病管制署的官方產品。接入正式醫令流程前，建議先以「僅供參考、不阻擋開方」的方式試行。
> 3. 提供開藥建議的軟體是否屬於醫療器材軟體，請向食品藥物管理署或貴單位法務確認；本專案未做此項判定。

## 三種接法

| 方式 | 適合 | 病人資料 |
|---|---|---|
| **嵌入**：直接 `import` 引擎 | 能執行 JavaScript 的系統（Node、瀏覽器前端） | 不離開呼叫端的程式 |
| **自架 HTTP 服務** | 任何語言的系統 | 不離開貴單位的內部網路 |
| **批次工具**（JSONL） | 公衛系統對既有處方紀錄做回溯檢核 | 不離開執行的那台機器 |

本專案**不提供**公開的線上 API，也不建議任何人架設：臨床資料不應送到第三方。

## 對外功能

共 23 個，清單與每個功能的範例可由 `node service/cli.mjs --list`、`GET /v1/meta` 或 [`service/openapi.json`](../../service/openapi.json) 取得。主要的幾個：

| 功能 | 用途 |
|---|---|
| `recommendTbRegimen`、`auditTbPrescription` | 活動性結核病的處方建議與處方檢核 |
| `recommendLtbi`、`auditLtbiPrescription` | 潛伏結核感染的處方建議與處方檢核 |
| `recommendDrTb`、`auditDrTbPrescription`、`drTbCourseEvent` | 抗藥性結核病的處方選項、處方檢核、療程事件 |
| `calcDose`、`fdcDose`、`fdcOptions` | 單方劑量與複方顆數 |
| `buildSchedule`、`buildFollowUps`、`assessInterruption` | 療程排程、回診時程、中斷評估 |
| `assessHepatitis`、`assessAdr`、`rechallengeSchedule` | 不良反應處置與重新給藥流程 |

欄位與輸出的完整說明在 [`js/engine/API.md`](../../js/engine/API.md)。OpenAPI 文件對病人條件、疾病條件、處方項目與抗藥性結核的輸入有逐欄定義；其餘功能以範例說明，輸出只定義共通欄位。

## 嵌入

```js
import { recommendTbRegimen, auditTbPrescription } from './js/engine/index.js';

const rec = recommendTbRegimen({ ageYears: 45, weightKg: 60, sex: 'M' }, { history: 'new', site: 'pulmonary' });
```

在 Node 中可改用服務層，多了版本資訊與欄位名稱檢查：

```js
import { execute } from './service/core.mjs';

const { status, body } = execute('auditTbPrescription', { patient, disease, rx });
// status 200 → body = { meta, operation, ok, result }；其他 → body = { meta, error }
```

## 自架 HTTP 服務

```bash
node service/server.mjs
```

```bash
curl -s -X POST http://127.0.0.1:8787/v1/auditTbPrescription -H 'Content-Type: application/json' -d '{"patient":{"ageYears":45,"weightKg":60,"sex":"M"},"rx":{"monthOfTreatment":1,"items":[{"code":"INH","doseMg":300},{"code":"RMP","doseMg":600},{"code":"PZA","doseMg":1500},{"code":"EMB","doseMg":1200}]}}'
```

| 路徑 | 說明 |
|---|---|
| `POST /v1/{功能名稱}` | 請求內容是以參數名稱為鍵的 JSON 物件，例如 `{ "patient": {…}, "disease": {…} }` |
| `POST /v1/batch` | `{ "requests": [ { "id", "operation", "params" } ] }`，每筆各自成功或失敗 |
| `GET /v1/meta` | 版本資訊、功能清單與範例 |
| `GET /v1/rules`、`GET /v1/rules/{id}` | 規則目錄：條件、結論、指引出處、核對狀態 |
| `GET /v1/openapi.json` | OpenAPI 3.1 文件 |
| `GET /healthz` | 健康檢查（不需金鑰） |

環境變數：

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT`、`HOST` | `8787`、`127.0.0.1` | 預設只聽本機；容器內為 `0.0.0.0` |
| `TBDRUG_API_KEY` | 無 | 設定後需要 `Authorization: Bearer <金鑰>` |
| `TBDRUG_STRICT` | 開啟 | 設為 `0` 時，不認得的欄位名稱改為警告而不拒絕 |
| `TBDRUG_MAX_BODY`、`TBDRUG_MAX_BATCH` | 2 MB、500 筆 | 請求大小與批次筆數上限 |
| `TBDRUG_LOG` | 關閉 | 設為 `1` 時記錄時間、方法、路徑、狀態與耗時；**永遠不記錄請求或回應內容** |

容器（在 repo 根目錄執行）：

```bash
docker build -f service/Dockerfile -t tbdrug-service .
```

```bash
docker run --rm -p 8787:8787 --read-only --cap-drop ALL tbdrug-service
```

映像檔只含引擎與服務層，沒有相依套件，執行時不需要連網。服務本身只有一把共用金鑰，沒有 TLS、使用者身分與存取紀錄；請放在貴單位既有的閘道後面，由閘道負責這些事，不要直接暴露在網際網路上。

## 批次檢核

輸入檔一行一筆 JSON，內容與 HTTP 請求相同，可另加 `id` 供對照（請用去識別化的代碼，不要用病歷號）：

```bash
node service/cli.mjs auditTbPrescription --in rx.jsonl --out findings.jsonl --slim
```

`--slim` 只輸出判定與發現；不加則輸出完整建議與決策過程。格式錯誤或欄位拼錯的那一行會得到一筆錯誤結果，其餘照常處理。結束時在標準錯誤輸出一行統計。

## 回應的讀法

- **HTTP 200、`ok: true`**：`result` 是引擎結果。`alerts` 已依嚴重度排序；`trace` 是觸發的規則，每條都有規則代碼與指引出處。
- **HTTP 200、`ok: false`**：引擎判定輸入無效或不適用，`result.errors` 有說明，此時不含任何劑量。
- **`result.referral` 或 `result.expertConsult` 為 `true`**：指引要求轉介或與專家討論，引擎不輸出處方。這不是錯誤，請原樣顯示給使用者。
- **HTTP 400**：參數缺漏、不認得的參數或欄位名稱、JSON 格式錯誤。
- **檢核的 `verdict`**：`pass`、`caution`、`fail`。`pass` 只代表所輸入的項目與引用的條文沒有不符，不代表處方正確；`verdictQualifier` 會說明有哪些沒有檢核。

### 版本資訊

每個回應都有 `meta`：`engineVersion`、`guidelineEdition`、`rulesCheckedOn`、`engineHash`、`disclaimer`。`engineHash` 是引擎全部原始碼的雜湊，任何規則或邏輯改動都會讓它不同。請把 `meta` 連同呼叫端自己的紀錄一併保存，日後才能追查某一筆建議當時用的是哪一版。

### 欄位名稱檢查

引擎對不認得的欄位會直接忽略。若把 `pregnant` 拼成 `pregnent`，病人會被當成未懷孕。服務層因此預設拒絕不認得的欄位名稱。這只是拼字檢查：名稱正確但放錯層級不會被抓到，數值範圍與必填則由引擎自己檢查。

## 尚未提供

- **代碼對照**：引擎用自己的藥物代碼（`INH`、`RMP`…）與自訂的條件欄位。健保藥品代碼、檢驗代碼、ICD 診斷碼到這些欄位的對照要由呼叫端完成；目前只有抗藥性結核的藥有健保品項資料（僅供參考）。
- **CDS Hooks 與 FHIR**：尚未實作。
- **輸出的完整結構定義**：OpenAPI 只定義共通欄位。
- **容器映像檔**：`Dockerfile` 未在有 Docker 的環境實際建置過；服務已用映像檔會包含的同一組檔案單獨啟動並測試。

## 維護

- 新增或調整對外功能：只改 [`service/operations.mjs`](../../service/operations.mjs)，再執行 `node tools/gen-openapi.mjs`。
- 測試：`tests/service/service.test.mjs`（已納入 `npm test`）確認服務層回傳的結果與直接呼叫引擎完全相同、拼錯的欄位會被擋下、OpenAPI 文件與程式一致。
- 版本：規則或邏輯有改動時請調高 `package.json` 的 `version`。
