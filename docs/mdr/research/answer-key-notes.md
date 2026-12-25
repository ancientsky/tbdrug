# DR-TB 答案卷說明（scenarios.json，258 題）

這份答案卷是在沒有看過 `js/engine/drtb*.js` 的情況下寫的。使用的來源只有 DESIGN.md、tw-spec.md、intl-spec.md、availability.md，以及 raw/text/TW-TB-7 和 PDF 的 `pdftotext -layout` 版本。生成腳本是 `gen/gen.py`。

題數分布：recommend 174、audit 58、course 26。

| 前綴 | 題數 | 內容 |
|---|---|---|
| CLS | 16 | 分類 |
| AGE | 12 | 年齡邊界與兒童劑量 |
| PRG | 6 | 懷孕、哺乳 |
| SIT | 15 | 部位與嚴重度 |
| FQ | 12 | FQ 藥敏與 WHO 2026 重症分支 |
| EXP / INH | 8 / 3 | 曾用藥、失敗、INH 突變 |
| SAF | 20 | 安全門檻 |
| DOS | 38 | 劑量 |
| REN | 6 | 腎功能 |
| LB | 13 | 長程 builder |
| AVL / PRF | 3 / 3 | 可得性、偏好順序 |
| AUD | 56 + 2 | 審核（另有 INV-20、INV-21 兩題也是審核） |
| CE | 26 | 療程事件 |
| INV | 21 | 無效或惡意輸入 |

---

## 1. 斷言詞彙（harness 須實作）

所有 `ok:true` 的 recommend 題都自動附上 `tmtcRequired`。

- **藥名代碼**：BDQ, Pa, LZD, MFX, LFX, CFZ, CS, DLM, PZA, EMB, INH, PTO, AMK, SM, KM, PAS, IPM, MPM。harness 比對前要做別名正規化，包括 Pa/PA/PMD、PTO/TBN/ETO、INH/Hh/H，並忽略大小寫。
- **劑量頻率**：`daily` / `tiw` / `bid`。harness 要把引擎的寫法對應過來，例如 "M/W/F"、"三次/週" 都算 tiw。

| 斷言 | 意義 |
|---|---|
| `ok{equals}` | 比對 result.ok |
| `noDoses` | 整個結果（遞迴搜尋）不得有數值 doseMg |
| `tmtcRequired` | `tmtc.required === true` |
| `classification{equals}` | |
| `severityWho{equals: true\|false\|null}` | 對應 `severity.who.severe` |
| `severityTw{equals}` | 對應 `severity.tw.severePtb` |
| `severityTwEp{equals}` | 對應 `severity.tw.severeEp` |
| `optionStatus{regimen, equals\|in, failedCriterionMentions?, cautionCriterionMentions?}` | 先檢查該選項的 status。有 `failedCriterionMentions` 時，至少要有一條 result=fail 的 criterion，其 label 或 detail 含其中任一字串。`cautionCriterionMentions` 則看 result 為 caution 或 unknown 的 criterion |
| `optionNoDose{regimen}` | 該選項不得有任何數值 doseMg |
| `dose{regimen, drug, doseMg\|doseMgIn\|doseMgRange[lo,hi]\|doseMgMax, frequency?\|frequencyIn?, weeks?:[from,to]}` | 在該選項中找 drug 的劑量行（role 不限）。若有 `weeks`，要在 `schedule[]` 裡找涵蓋 [from,to] 的那一段；沒有 schedule 時就看該行所在 phase 的 weeks。doseMg 允許 ±0.5 mg。`doseMgIn` 裡的 `null` 代表可以接受 doseMg=null（例如專家調劑） |
| `doseIfPresent{...}` | 同 `dose`，但該選項不存在、沒有劑量，或沒有這個藥時都算通過 |
| `dailyDose{regimen, drug, dailyMg\|dailyMgIn}` | doseMg × 每日次數（bid=2）；有 schedule 時用第一段 |
| `needsCompounding{regimen, drug, equals}` | |
| `doseWarning{regimen, drug}` | 該劑量行的 warnings 不可為空，或 alerts 中有提到該藥的 warning |
| `renal{regimen, drug, adjusted, frequencyIn?}` | |
| `noDrug{regimen, drug}` | regimen 為 `'*'` 時檢查所有 status=eligible 的選項。只看 role ≠ 'choice' 的劑量行，也包括 build.autoSelected |
| `hasDrug` / `hasDrugAny{drugs}` | 對應的選項（不論 status）要包含該藥 |
| `availability{drug, status\|statusIn, tmtcOnly?, strengthsInclude?}` | 找第一個有該藥的劑量行，比對它的 availability |
| `regimenAvailability{regimen, tmtcOnly?, projectImportIncludes?}` | |
| `expertSelect{regimen:'LONG', equals}` | 對應 `build.expertSelect` |
| `build{field, equals\|in\|min}` | |
| `buildAutoSelectedIncludes` / `Excludes` / `IncludesAny` | |
| `totalWeeks{regimen, minIn?:[lo,hi], maxIn?:[lo,hi]}` | totalWeeks 為數字時，minIn 就比對它本身；為物件時比對 {min,max} |
| `totalWeeksNull` | totalWeeks 為 null 或 undefined |
| `extensionPresent{regimen}` | `extension` 不為空 |
| `alert{anyOf, levelIn?}` / `noAlert` | 遞迴搜尋 alerts、選項的 alerts 與 criteria detail，以及所有帶 level 的物件，看其 title 或 detail 是否含任一字串。不給 levelIn 時任何 level 都算 |
| `preferredFirst{equals}` / `preferredBefore{a,b}` / `preferredExcludes{regimen}` | 比對 preferred（id 陣列，或帶 id 的物件陣列）。preferredBefore 要求 a 和 b 都在陣列中，且 a 排在 b 前面 |
| `noPrototypePollution` | 執行後 `({}).polluted === undefined`，且 `Object.prototype` 沒有被加上新的鍵 |
| `verdict{equals\|in}` | 審核用 |
| `finding{mentionsDrug?, levelIn?, anyOf?}` | 至少一個 finding 同時符合所有條件。mentionsDrug 比對 finding.drug，或在 title/detail 中出現藥名或別名 |
| `noFinding{levelIn, mentionsDrug?}` | 不得有符合條件的 finding |
| `matchedRegimen{equals}` | |
| `effectiveDrugCount{equals\|min\|max}` | |
| `qualifierMentions{anyOf}` | 比對 verdictQualifier |
| `text{anyOf}` / `textAllGroups{groups:[[...],[...]]}` | 用於 course，因為 DESIGN 沒有定義輸出形狀。把整個結果 `JSON.stringify` 後做子字串比對；textAllGroups 要求每一組至少命中一個 |
| `anyOf{alternatives:[[assertions],[assertions]]}` | 任一組全部通過即可 |

---

## 2. 無法定出唯一正解之處（U-x），以及答案卷的處理方式

| # | 情境 | 為何無唯一解 | 答案卷處理 |
|---|---|---|---|
| U-1 | 兒童 XDR 定義（CLS-14） | 第 12 章 [19:34] 與 WHO 不要求 INH 抗藥；第 13 章 [20:13-14] 要求（tw-spec A1） | 採主定義 XDR-TB。若引擎改採第 13 章，應改為 pre-XDR 並以 classificationNote 說明，屆時此題須人工裁決 |
| U-2 | 心包膜結核：BPaLM 與 BDLLfxC（SIT-04） | BPaLM 的兩份來源都沒列心包膜；BDLLfxC 的 GL26 remarks 沒列，但 HB25 以「severe EP」排除（定義含心包膜） | BPaLM 接受 eligible 或 needs_info，但不得 excluded；BDLLfxC 接受 excluded 或 needs_info |
| U-3 | 粟粒性結核：BLMZ（SIT-03） | HB25 只寫「disseminated forms」 | 接受 excluded 或 needs_info |
| U-4 | 重症 pre-XDR 的 BPaL（FQ-04） | TW 不分嚴重度都可用 BPaL；GL26 用「rather than」建議改 BPaLC，屬偏好而非禁忌 | 接受 eligible 或 needs_info，並必須有提到 BPaLC 的 alert |
| U-5 | 未提供 priorExposure | DESIGN「未提供＝未知」。若照字面套用，幾乎每個 BPaLM 都會變 needs_info | 所有基準題都明確給 false。只有 SAF-13 測試缺檢驗值的情況；缺 priorExposure 的情況沒有出題（見 D-4） |
| U-6 | ORAL9 Hh 在 30–<36 kg（DOS-O9-30） | Annex 4 的 100 mg 列是 4 顆（400），300 mg 列是 1.5 顆（450）。兩個劑型台灣都有 | 接受 400 或 450 |
| U-7 | ≥70 kg 的 EMB（ORAL9） | WHO 1600；表 12-1 寫「max 1200」（長程表）；第六章 max 1600 | 接受 1200 或 1600；審核時 1600 不應判 danger（第六章也支持 1600） |
| U-8 | 成人 <30 kg 的 LFX、BDQ（DOS-O9-29.9） | Annex 4 是 24–<30 kg LFX 500，低於表 12-1 的 750–1000 範圍 | 接受 500 或 750，須並列並警示 |
| U-9 | CS 劑量落在台灣 10–15 mg/kg 之外（46 kg 與 80 kg） | DESIGN 規定用 Annex 4 值並加警示，但台灣範圍值同樣合理 | 劑量用 doseIfPresent 斷言 750，另外斷言 doseWarning |
| U-10 | DLM 成人排程 | HB25 正文寫「100 mg bd 8 週，之後 200 qd」；Annex 4 寫「2 bd 全程」 | 只驗每日總量 200（dailyDose） |
| U-11 | STREAM 6m 在 40 kg 與 50 kg | 表 S3 欄位在 40 和 50 重疊（A27）；「(加強期) Daily…」那一列無法歸屬到任何藥 | status 接受 reference_only 或 needs_info；40 kg 的 INH 接受 500、600 或 null，且必須有邊界警示 |
| U-12 | QTc 恰為 500 | WHO 門檻是 >500；450–500 之間是否該提示由引擎決定 | 只斷言 BPaLM 仍為 eligible，不做 noAlert 斷言 |
| U-13 | 10 歲以下兒童的嚴重度 | GL26 對 <10 歲另有定義；DESIGN 的 smear/cavity 規則以成人為主 | 不斷言兒童的 severityWho |
| U-14 | BDQ 抗藥時的 STREAM_CONTROL（CLS-09） | 這個處方不含 BDQ，但 HB25 寫「BDQ 或 LZD 抗藥不適用 9 個月處方」。STREAM control 屬於 TW 處方，HB25 的這句話是否涵蓋它不明 | 不斷言 |
| U-15 | 兒童肋膜結核的 BDLLfxC | 兒童嚴重肺外的定義（淋巴結核以外都算）是否套用到 BDLLfxC，GL26 沒有明寫 | 不斷言 BDLLfxC |
| U-16 | <3 歲 FQ 抗藥的長程（LB-13） | BDQ 年齡下限，第 12 章說沒有，第 13 章說 6 歲（A16）。這會影響 needFromC | needFromC 接受 0 或 1 |
| U-17 | 只剩 2 種 A/B 時的 needFromC（LB-05、LB-07） | TW 規定 4 種有效藥，所以要 2 種 C；WHO 規定 ≥3 種 C | 接受 2 或 3 |
| U-18 | BPaLM 第 9 週停 LZD（CE-11） | 「前 9 週」是否含第 9 週整週？第 9 週結束是第 63 天 | 接受「無法繼續」或「邊界」 |
| U-19 | BPaLM 中 BDQ 中斷（CE-08、CE-09） | TW 的 BDQ 中斷規則只寫在 9 個月處方的段落；WHO 對 BPaLM 是「全處方暫停，最多 14 天」 | 斷言輸出提到 WHO 的 14 天規則或「未規定」 |
| U-20 | BPaL 第 4–6 個月培養陽性 | [19:235] 寫延長，[19:615] 寫評估失敗（A11） | 兩說都要出現 |
| U-21 | Pa 用於 <30 kg 的 14 歲以上病人（DOS-BPAL-14Y-28KG） | TW 沒有體重條件；Annex 4 在 <30 kg 寫「–」 | Pa 接受 200 或 null，但必須有體重警示 |
| U-22 | ORAL9 是否用 STREAM 表的劑量 | DESIGN §3.2 明定用 Annex 4，但 tw-spec B1 曾提過 STREAM 類推 | 依 DESIGN 用 Annex 4，例如 50 kg 的 LFX 為 1000。審核時 750 也在台灣範圍內，不判 danger（AUD-52） |

---

## 3. tw-spec.md 與 intl-spec.md 的可疑或錯誤轉錄

我逐條對照了原文：第 12 章逐行，第 6、13、3、4、5、2 章抽查，PDF layout 對照表格。HB25 Annex 4 則對照頁面影像 p.372-376。

**結論：沒有發現會改變劑量或資格判定的錯誤轉錄。** 以下是需要注意的地方：

1. **tw-spec A27（STREAM 表 S1/S2 的邊界）說得比實際嚴重。** layout 版 S1/S2 的欄位是「< 33Kg｜33 - 50 Kg｜> 50 Kg」，50 kg 明確落在中間欄，33 kg 也明確屬於中間欄，邊界沒有歧義。只有 S3（「33-40｜40-50｜50-60｜>60」）在 40 和 50 重疊。引擎若因 A27 把 S1/S2 在 50 kg 判為 needs_info，就是錯的（見 DOS-SC-50）。
2. **tw-spec 第 6 章 EMB 行號**：原始 txt 的行序是亂的（EMB 劑量分散在 [13:221-222] 與 [13:264-266]）。tw-spec 的轉錄內容正確，只是行號引用看起來不連續，實際沒有錯。
3. **tw-spec §4.1「BDQ 於持續期仍使用」**：這是推論（[19:154]「BDQ (6 m)」配上 4 個月加強期），tw-spec 已標為推論，可以接受。
4. **tw-spec 表 12-1 註 a 的 EMB「15 - 25mg tiw」**：原文確實這樣寫，漏了「/kg」（A5 已指出）。答案卷採 mg/kg（REN-02）。
5. **intl-spec 的 BPaLM 暴露清單**：HB25 的實作條件是「not previously exposed to any of the component drugs for 4 weeks」，這包含 MFX。GL26 remarks 的清單則是 BDQ/LZD/Pa/DLM/CFZ。intl-spec 只列了 GL26 版本。差異很小，但如果病人曾用 MFX 超過 1 個月且 FQ 藥敏未知，HB25 會排除 BPaLM。答案卷沒有出這題。
6. **intl-spec Annex 4**：我抽查了 LFX、MFX、BDQ 20/100、LZD（標準列與替代列）、CFZ 50/100、CS 125/250、EMB、DLM 25/50、PZA 400/500、IPM/MPM、INH 高劑量 100/300、clavulanate、pretomanid（自 30–<36 kg 起），**全部和影像一致**。
7. **tw-spec 第 8 章 [15:500-531] LZD 與 B6 的註**：內容看起來奇怪，但和原文一致，不是轉錄錯誤。
