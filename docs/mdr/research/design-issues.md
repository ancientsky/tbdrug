# DESIGN.md 問題清單（出卷者獨立審查）

嚴重度分三級。**高**：照 DESIGN 實作會產生臨床錯誤，或測試結果無法判定。**中**：規格有歧義，必須先裁決。**低**：文件層面的問題。

## D-1【高】drTbCourseEvent 的輸入與輸出形狀都沒有定義
- DESIGN §5 只寫了 `drTbCourseEvent(regimenId, event)` 和規則清單。`event` 的欄位（type、days、week、month、phase、severe…）和回傳結構都沒有定義。
- 這個函式也不接受 patient 和 dr，但它的規則需要這些資訊：
  - 「FQ 抗藥 → BPaL；WHO 2026：重症 → BPaLC」要知道嚴重度。
  - 治療中懷孕要知道病人資料。
  - 劑量重算要知道體重。
- 答案卷暫用的 event 形狀：`{type:'bdq_interruption'|'lzd_permanent_stop'|'fq_resistance'|'smear_positive'|'culture_positive'|'pregnancy'|'drug_interruption', days?, week?, month?, phase?, severe?, drug?}`。斷言只做文字比對。
- **建議**：定義回傳 `{ok, action, actions[], basis[], undefinedBoundary:boolean, alerts, trace}`，並讓 event 可帶 `severe` 與 patient。

## D-2【高】處方 item 的鍵名和藥名代碼前後矛盾
- DESIGN §4 寫 `items:[{drug,doseMg,frequency}]`，又說「沿用既有審核的 item 形狀」。但既有的 `normalizeRxItems`（js/engine/audit.js）用的鍵是 **`code`**，而且只接受一線藥代碼。
- DR 藥名代碼的詞彙（Pa/PA、PTO/TBN、INH/Hh、IPM-Cln、TRD）沒有定義。
- **建議**：明定鍵名用 `drug`，或同時接受 `code` 與 `drug`，並在 API.md 列出完整代碼表與別名。

## D-3【高】「超過任何來源上限就判 danger」會把指引推薦的劑量判成危險
DESIGN §4(5) 寫「超過任何來源上限 → danger」。但幾個來源的上限彼此衝突：

| 藥物 | 衝突 | 照字面判定的後果 |
|---|---|---|
| EMB | ≥70 kg 時 WHO Annex 4 為 1600；表 12-1 寫「max: 1200 mg/day」；第六章寫 max 1600 | ORAL9 的 WHO 推薦劑量變成 danger |
| LFX | 表 6-3 max 1000；表 12-1 max 1500 | 長程 LFX 1250 變成 danger |
| MFX | 表 6-3 max 400（註明「800 mg is recommended by WHO in 9-month regimen」）；STREAM 表 800；表 12-1 high dose 600–800 | STREAM control 的 MFX 800 變成 danger |

- **建議**：改為「超過所有適用來源中最高的上限才判 danger；介於各上限之間判 warning」，並依處方決定適用的表。答案卷 AUD-34、AUD-35 就是照這個建議寫的（MFX 800、LZD 1200 不判 danger）。

## D-4【中】priorExposure「未提供＝未知」會讓所有 BPaLM 都變成 needs_info
- 依 DESIGN §2 加上 §3.1，曾用藥狀態未知，再加上 BDQ/LZD/Pa/DLM/CFZ 藥敏多半未知（Pa 甚至沒有標準藥敏 [19:602]），每個未明確勾選「未曾使用」的病人都會被判 needs_info。
- **建議**：UI 預設「否」並要求確認，或把未提供的 priorExposure 視為 caution 而非 unknown。這一點須明文規定。

## D-5【中】只剩 2 種 A/B 藥時，TW 與 WHO 對 needFromC 的要求不同，DESIGN 沒有裁決
- TW [19:128-129] 規定「至少 4 種有效藥」，所以要 2 種 C。
- HB25 Table 2.6.2 註 b 規定「2 種 A+B 時 at least three Group C」，所以要 3 種。
- DESIGN 只寫了排除條件取聯集，沒有說用藥數量要取哪一個。
- **建議**：取較保守的 3 種，並註明 TW 規定為 4 種有效藥。

## D-6【高】BMI<17 避用 LZD 沒有年齡限定，會錯誤排除兒童
- [19:591-593] 的 BMI<17 是成人門檻。DESIGN §3.3 直接套用、沒有年齡條件。大多數學齡兒童的 BMI 都低於 17（例如 10 歲 30 kg、140 cm 的 BMI 是 15.3），結果所有兒童的 BDLLfxC 和長程 LZD 都會被排除。
- **建議**：只對 ≥18 歲（或 ≥15 歲）套用；兒童改用 BMI-for-age z-score，或只提示不排除。答案卷的兒童題都刻意不給身高，以避開這個問題。

## D-7【中】ANC 單位沒有說明
- DESIGN §2 寫 PLT 單位為 ×10³/µL，但 ANC 沒寫單位。WHO 門檻是 <750/mm³。若輸入 0.7（×10³/µL），可能被誤判為極低，或者反過來沒觸發。
- **建議**：明定 ANC 用 /mm³，或同樣用 ×10³/µL，並做範圍檢查。

## D-8【中】STREAM_6M 的 reference_only 範圍不明
- §3 只寫「reference_only（如 STREAM 6m 無法歸屬之列）」，沒有說明是整個處方都是 reference_only，還是只有那一列。
- 再加上 S3 在 40 kg 和 50 kg 的欄位重疊（A27），應該明定：整個處方 reference_only、不輸出劑量，或在邊界體重時回 needs_info。

## D-9【低】長程 Group C 候選藥的劑量行放在哪裡
- §3.1 一處寫「phases 只含已確定者」，另一處寫「每個候選藥仍給出劑量行（role:'choice'）」，兩者矛盾。
- **建議**：候選藥放在 `build.groupC[].doseLine`，或放在 phases 中並標 role:'choice'，兩者擇一明定。

## D-10【中】兒童 XDR 定義沒有裁決
- 第 13 章 [20:13-14] 要求 INH 抗藥；第 12 章與 WHO 不要求（tw-spec A1）。DESIGN 沒有指定採用哪一個。
- 這會影響 classification 和 LONG 的 expertSelect 與療程長度輸出。

## D-11【高】委託指示中的錯誤：「每日方案第 10 週 BDQ 200 mg 每日（合法）」
- 表 12-2 寫的是「200 mg daily x 8 weeks, then 100mg daily」，[19:558-559] 也寫「每天 200mg 服用 8 週，接著每日 100mg」。
- 所以第 10 週仍給 200 mg 每日是**錯的**，應為 100 mg 每日。答案卷 AUD-05 預期會有 BDQ 的 finding。引擎**不可**把它當成合法。

## D-12【低】DESIGN 沿用 tw-spec A27，把 S1/S2 也列為邊界歧義
- 經 layout 核對，S1/S2 的欄位是「< 33｜33-50｜> 50」，沒有歧義；只有 S3 有重疊。若引擎因此在 50 kg 給 needs_info，會讓 STREAM 表的 50 kg 病人無法取得表列劑量。

## D-13【中】腎功能：DLM 與針劑的衝突處理
- WHO Annex 1 寫 DLM「not recommended for patients with severe renal impairment」。DESIGN §3.2 只寫「Pa、BDQ、DLM 等資料不足者照原文提示，不自行調整」，沒有說處方狀態要不要改變。答案卷依「排除取聯集」把 BDLLfxC 判為非 eligible（REN-04）。
- AMK/SM 在表 12-1 註 a 寫「避免使用」，第六章寫「一週 2-3 次」，DESIGN 寫「並列」。但審核時該判 danger 還是 warning 並沒有說明。答案卷接受 warning 或 danger。
