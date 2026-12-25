# 抗藥性結核病（RR/MDR/pre-XDR/XDR）處方與檢核：設計契約

本檔是引擎、畫面與測試三方共同遵守的契約。依據資料在 `docs/mdr/research/`：
`tw-spec.md`（台灣指引第七版第 12、13、6 章逐條抽取，含行號與原文）、`intl-spec.md`（WHO 2025 操作手冊 HB25、WHO 2026 指引 GL26）、`availability.md`（台灣藥品可得性）。

## 0. 不可違反的原則

1. **不憑記憶寫任何劑量、門檻或規則。** 每個數字都必須能指到上述三份文件中的某一行；找不到就不輸出數字，改輸出「指引未規定，需專家決定」。
2. **來源分層**：台灣指引（`source:'TW'`）優先。台灣指引沒有寫、或只給範圍時，才用 WHO（`source:'WHO'`），並在每一處標示「補充參考（WHO），台灣指引第七版未收載」。本工具自訂的運算或取捨一律 `source:'TOOL'` 並寫明理由。
3. **不替專家做指引沒有授權的選擇。** 例如 Group C 該選哪一種、XDR 處方、療程是否延長：引擎列出候選與依據，不自動選定。
4. **MDR 個案應納入 TMTC**：所有結果都帶這則提示（表 6-5：bedaquiline 等限 TMTC）。這是輔助 TMTC 專家與公衛檢核的工具，不是取代轉介。
5. **不丟例外**；輸入無效回傳 `{ok:false, errors, alerts:[一則 danger], trace:[]}`，不含任何劑量（沿用 `js/engine/API.md` 共通約定）。
6. 指引內部不一致（tw-spec §8 A1–A30）與 WHO 內部不一致（intl-spec F3）之處，引擎採取的做法必須寫進 `DR_LIMITATIONS`（見 §6），並在相關結果以 info/warning 提示。**取捨原則：排除條件取聯集（較保守者）；劑量以台灣指引明列者為主，同時顯示 WHO 數值；邊界不明時不自動排除也不自動放行，改列 `needs_info`／提示專家確認。**

## 1. 檔案

- `js/engine/drtb-data.js`：純資料（藥物、劑量表、處方定義、可得性、交互作用、監測）。每筆資料帶 `cite`（`{source, chapter|doc, ref, quote?}`）。
- `js/engine/drtb.js`：邏輯（分類、資格判定、處方組成、劑量計算、檢核、療程事件）。
- 規則登錄於 `js/engine/rules.js`，新增 domain `drtb:'抗藥性結核病'`；規則代碼前綴 `DR-`。WHO 來源之規則 `source:'WHO'`。
- 由 `js/engine/index.js` 匯出（比照既有 `sorted()` 包裝）。更新 `js/engine/API.md`。
- 既有 `recommendTbRegimen` 的 RR 分支（`drReferral`）維持 `referral:true` 與既有欄位不變，只新增 `drtbAvailable:true` 供畫面導向新頁；**不得改動其他既有行為**，既有 341 項測試必須全過。

## 2. 輸入

`patient`：沿用既有 Patient（`normalizePatient`）。另接受選填：`heightCm`（算 BMI）。

`dr`（DR-TB 疾病與臨床條件；全部選填，未提供＝未知，不得當成正常）：
```ts
{
  dst: { rmp:'R'|'S'|'U', inh, fq, bdq, lzd, cfz, dlm, pa, pza, emb, amk, sm, pto, cs, pas },  // 預設 'U'；rmp 必須為 'R'（或 rmpMolecular:'resistant'），否則 ok:false（非 RR：請用一般處方）
  rmpMolecular?: 'resistant'|'sensitive'|'not_done',
  inhMutation?: 'inhA'|'katG'|'both'|'none'|'unknown',
  site: 'pulmonary'|'ep_other'|'lymph'|'pleural'|'cns'|'bone_joint'|'miliary'|'pericardial'|'disseminated',   // 預設 pulmonary
  cavity?: boolean, bilateralCavities?: boolean, extensive?: boolean, smearGrade?: 'neg'|'scanty'|'1+'|'2+'|'3+'|'unknown',
  priorExposure?: { [drug]: boolean },      // 曾使用該藥 ≥1 個月（WHO：bdq/lzd/pa/dlm/cfz；9 個月處方另含二線藥）
  priorFailure?: boolean,                   // 最近一次 MDR 治療失敗
  intolerant?: string[],                    // 無法使用之藥物代碼（不良反應/過敏/禁忌）
  labs?: { hb?:number, plt?:number /*×10^3/µL*/, anc?:number, qtcMs?:number, altUln?:number },
  neuropathyGrade?: 0|1|2|3|4, cardiacRisk?: boolean,
  comeds?: { efavirenz?, ritonavirOrCobi?, azole?, ssriOrMaoi?, otherQtDrugs?, cyp3aInducer? }
}
```

## 3. `recommendDrTb(patient, dr)` 輸出

```ts
{ ok:true,
  classification: 'RR-TB'|'MDR-TB'|'pre-XDR-TB'|'XDR-TB', classificationNote,
  severity: { tw:{severePtb:boolean|null, severeEp:boolean}, who:{severe:boolean|null, basis:string} },
  options: RegimenOption[],        // 全部列出（含不適用者），依 preferredOrder 排序
  preferred: string[],             // 適用者之建議順序與依據（HB25 §3.4：6 個月 > 9 個月 > 長程；台灣指引無明文排序時須註明此排序來自 WHO）
  alerts, trace, limitations: string[] /* DR_LIMITATIONS 中與本次結果相關的代碼 */,
  tmtc: { required:true, note, cite } }
```
`RegimenOption`：
```ts
{ id, name, shortCode /*例 '6 BDQ-Pa-LZD-MFX'*/, source:'TW'|'WHO', sourceNote,
  status:'eligible'|'excluded'|'needs_info'|'reference_only',   // reference_only＝指引僅提及、無劑量或劑量表無法判讀（NeXT、印度處方、STREAM 6m 無法歸屬之列）
  criteria: [{ id, label, result:'pass'|'fail'|'unknown'|'caution', detail, source, cite }],   // 每一條資格/排除條件逐條列出；status 由 criteria 決定：任一 fail→excluded；無 fail 但有 unknown（且該條為必要）→needs_info
  phases: [{ id, label, weeks:{min,max}, drugs: DrDoseLine[] }],
  totalWeeks:{min,max}, extension: {rule, cite}|null,
  modifications: [{ title, detail, source, cite }],       // 例：LZD 前 9 週永久停用則處方中止；BPaLM→BPaL；BDQ 中斷補服
  monitoring: [{ item, schedule, source, cite }],
  availability: { allAvailable:boolean, tmtcOnly:boolean, projectImport:string[], notInTaiwan:string[], uncertain:string[] },
  evidence: string,  alerts, trace }
```
`DrDoseLine`：
```ts
{ drug, name, role:'core'|'choice'|'optional', doseMg:number|null, frequency /*沿用 FREQ_LABEL 代碼，必要時新增 'tid','q12h','q8h'*/,
  schedule?: [{weeks:[from,to], doseMg, frequency}],     // BDQ loading→維持、DLM、LZD 調降等分段
  tablets: {strengthMg, count, text}|null, needsCompounding:boolean,
  basis: {source, cite, rangeText},                       // 主要依據
  alt: [{source, doseMg, frequency, cite, note}],          // 另一來源的數值（例如 TW 表 12-1 750–1000 mg 對 WHO 體重分級）
  renal: {adjusted:boolean, text, source, cite}|null,
  availability: {status:'licensed'|'public'|'project_import'|'tmtc_self_purchase'|'not_in_taiwan'|'uncertain', tmtcOnly:boolean, strengths:number[], note, access?:string, confidence, cite},
  warnings: Alert[] }
```

### 3.1 要輸出的處方（id）

台灣指引（`source:'TW'`）：`BPALM`、`BPAL`、`ORAL9`（含 `ORAL9_LZD` 變體：加強期 ETO/PTO 改 LZD 600 mg 2 個月）、`LONG`、`STREAM_CONTROL`、`STREAM_ORAL`、`STREAM_6M`、`NEXT`（reference_only）、`INDIA_PREXDR`（reference_only）。
WHO 補充（`source:'WHO'`，標示台灣指引未收載）：`BDLLFXC`（依 FQ 結果為 BDLLfxC／BDLLfx／BDLC）、`BPALC`、`BLMZ`、`BLLFXCZ`、`BDLLFXZ`。

- 各處方的資格、排除、療程、延長、替換規則，照 tw-spec §2、§4、§5 與 intl-spec A1–A5 逐條實作為 `criteria`。台灣指引處方的 criteria 先列台灣條文，再加列 WHO 的額外條件（標 WHO）。
- 年齡界線：<14 歲排除 BPaLM/BPaL/BPaLC 與 STREAM；滿 14 歲（14≤age<15）放行但加註「指引寫法為『14 歲以下』，WHO 為 ≥14 歲適用」（tw-spec A9）。
- `LONG`：依表 12-1 與 HB25 §6 逐步組成。輸出 `build`：`{groupA:[…各藥 usable/unusable 與原因], groupB:[…], groupC:[…候選，照表列順序], effectiveCount, needFromC:number, autoSelected:[…僅 A、B 兩類中可用者], expertSelect:boolean}`。Group A＋B 已足 4 種有效藥時 `phases` 輸出該組合；不足時 **不自動挑 Group C**，`phases` 只含已確定者，並以 danger/warning 說明「尚需由專家自 Group C 選擇 n 種」，同時每個候選藥仍給出劑量行供參考（role:'choice'）。XDR：一律 `expertSelect:true`，不輸出療程長度（指引未規定）。
- 有效藥的認定：DST 為 R、列於 intolerant、或有禁忌者不計；`priorExposure` 且 DST 未知者標「效力不確定」並以 caution 呈現（不計入有效藥，但要說明）。BDQ 與 CFZ 交叉抗藥、DLM 與 Pa 交叉抗藥須提示（tw-spec 3.7.2；intl-spec A1）。

### 3.2 劑量

- 台灣指引有明確劑量者用台灣指引：表 12-2（BPaL/BPaLM）、STREAM 體重分級表、表 12-1 的固定劑量（BDQ、LZD 600、CFZ 100、DLM、carbapenem、PAS…）、表 13-2（兒童 mg/kg）。
- 台灣指引只有範圍或沒有劑量者（表 12-1 的 LFX 750–1000、CS 10–15 mg/kg、EMB、PZA、PTO、AM；ORAL9 無劑量表；兒童各藥的實際給藥量）：以 HB25 Annex 4 體重分級表定出實際劑量（`basis.source:'WHO'`），並檢查是否落在台灣指引範圍內；落在範圍外時兩者並列並加 warning。
- 劑型只用台灣有的規格（availability.md）：例如 CFZ 只有 100 mg、DLM 只有 50 mg、BDQ 100/20 mg、LFX 100/500/750、LZD 600（300 mg＝半顆）。WHO 分級用的是台灣沒有的劑型時，換算成台灣劑型；湊不出來則 `needsCompounding:true` 並說明。
- 兒童（<18 歲；WHO 分級表適用所有年齡）：BDQ、DLM 依 HB25 Annex 4 的年齡×體重分級；台灣第 13 章（2019）與第 12 章（2024）對年齡下限說法不同（tw-spec A16），採第 12 章「已無年齡下限」並提示。<3 kg 不輸出劑量。
- 腎功能（CCr<30／透析）：表 12-1 註 a（LFX、CS/TRD、EMB、PZA、carbapenem、AM/SM 避免）為主；其餘藥物用 intl-spec C1；兩者衝突（tw-spec A7、A8；intl-spec F3）時並列。Pa、BDQ、DLM 等「資料不足」者照原文提示，不自行調整。
- 懷孕／哺乳：Pa 排除；PTO 與針劑避免（12.3.5）；其他藥物台灣指引無資料者引用 intl-spec C5 並標 WHO。
- 絕不輸出超過各來源上限的劑量；`doseMg` 必須是該來源表列值或依表列 mg/kg 與台灣劑型取整的結果（取整規則寫成 `DR-DOSE-ROUND`，source TOOL）。

### 3.3 安全檢查（alerts／criteria）

LZD 起始避免條件（Hb<8、PLT<75k、BMI<17、治療前 Grade 3–4 神經病變；WHO 另列 ANC<750、PLT<150k）、QTcF（WHO：>500 ms 強烈注意；台灣僅兒童有門檻）、多種延長 QT 藥物併用（BDQ、CFZ、MFX、DLM、Pa 依 intl-spec C3）、BDQ×efavirenz／CYP3A 誘導或抑制劑、LZD×SSRI/MAOI、肝功能、HIV、專案進口藥須簽同意書且不適用藥害救濟（第六章）。未提供檢驗值時以 info 提醒「開立前應確認」，不得當成正常。

## 4. `auditDrTbPrescription(patient, dr, rx)`

```ts
rx = { regimenId?: string|'auto',            // 醫師宣稱的處方；'auto' 由組成推定最接近者
       items: [{ drug, doseMg, frequency }],  // 沿用既有審核的 item 形狀與 normalizeRxItems 的驗證精神
       weekOfTreatment?: number, plannedTotalWeeks?: number,
       bdqScheme?: 'loading_tiw'|'daily', events?: CourseEvent[] }
```
輸出沿用既有審核的形狀：`{ok, verdict:'pass'|'caution'|'fail', verdictLabel, verdictQualifier, findings:[{level, code, title, detail, drug?, ruleId, cite, source}], matchedRegimen:{id, name, confidence, differences}, comparison:[每藥：處方值 vs 建議值], effectiveDrugCount, alerts, trace}`。
檢查項目：(1) 處方含 DST 抗藥的藥 → danger；(2) 違反該處方排除條件（懷孕用 Pa、<14 歲、嚴重肺外…）→ danger；(3) 組成與宣稱處方在該治療週次應有的藥不符（缺藥、多藥、BDQ 仍在 loading 劑量、LZD 劑量）；(4) 有效藥數（LONG：起始 <4 種 → danger）；(5) 每藥劑量與頻率對照 §3.2（低於／高於範圍；容許範圍＝台灣指引範圍與 WHO 分級值的聯集，超過任何來源上限 → danger）；(6) 腎功能未調整；(7) 療程長度；(8) QT、交互作用、可得性（info）；(9) 無法辨識為任何已知處方 → caution「個人化處方，僅能逐藥檢核」。`verdictQualifier` 一律含「抗藥性結核病處方應由 TMTC 團隊決定；本結果僅為逐項比對」。

## 5. `drTbCourseEvent(regimenId, event)`（療程事件）

台灣指引與 WHO 有明文者才判定：BDQ 中斷後補服（tw-spec §4.1；邊界剛好 2 週、8 週時回傳「指引未定義邊界」）；LZD 於前 9 週永久停用；BPaLM 中得知 FQ 抗藥或無法用 MFX → BPaL（WHO 2026：重症 → BPaLC）；短程處方失敗準則（12.4.2）；ORAL9 第 4 個月塗片陽性延長加強期；BPaL 第 4–6 個月培養陽性（延長或視為失敗，tw-spec A11 兩說並列）；WHO 的漏服補足與完成期限。其餘回傳「指引未規定」。

## 6. `DR_LIMITATIONS`

匯出陣列 `[{code, topic, statement, handling, source refs}]`：涵蓋 tw-spec §8 全部 A、B 項、intl-spec F1–F3、availability.md 的未確認項。畫面與 `docs/mdr/LIMITATIONS.md` 由此產生，避免兩處不同步。

## 7. 測試要求（實作者自寫的部分）

`tests/engine/drtb.test.mjs`：每個處方的資格判定、每張劑量表每個體重分級的邊界（下限、上限前一點）、腎功能、懷孕、兒童年齡×體重、檢核各 finding。另加不變量（對隨機輸入掃描）：不輸出 DST=R 或 intolerant 的藥；懷孕／哺乳／<14 歲不出現含 Pa 的 eligible 處方；每個 `doseMg` 不超過來源上限；每個 option、dose line、finding 都有 cite 與已登錄的 ruleId；輸入無效時不含任何劑量。

## 8. 契約修訂（獨立審查後的裁定；與前文衝突時以本節為準）

1. `drTbCourseEvent(patient, dr, event)`，`event = { regimenId, type, ...參數 }`；type：`bdq_interruption`{days, duringLoading?}、`lzd_permanent_stop`{week}、`lzd_dose_reduction`{week, doseMg}、`fq_resistance_found`、`mfx_intolerant`、`smear_positive`{month}、`culture_positive`{month}、`missed_doses`{days}、`drug_permanent_stop`{drug}、`new_resistance`{drug}、`pregnancy`。輸出 `{ok, outcome:'continue'|'modify'|'stop_regimen'|'needs_expert'|'not_covered', title, detail, actions, alerts, trace}`。來源無明文 → `not_covered`；兩處條文相衝突 → `needs_expert` 並兩說並列。
2. 處方項目的藥物鍵接受 `drug` 或 `code`。匯出 `DR_DRUG_CODES` 與別名表（PA→Pa、TBN/ETO→PTO、AM→AMK、Hh→INH）。
3. 檢核的劑量上限：超過「所有適用來源中最高的上限」才是 danger；超過主要來源上限但在另一來源上限內 → caution 並兩者並列（例：EMB 1600 對 1200、MFX 800 對 400、LFX 1500 對 1000）。
4. 未知輸入：只有來源明定為前提的條件才會擋下（`needs_info`），例如 9 個月處方須先排除 FQ 抗藥。未填 `priorExposure`、檢驗值、BDQ/LZD 藥敏未知不擋，列為 caution「開立前請確認」。BPaLM 的既往用藥條件含 FQ（HB25：任一組成藥物）。
5. `LONG.build.needFromC` 以台灣指引「起始至少 4 種有效藥」計；另列 `needFromCWho`（HB25 §6）。
6. BMI<17 避免 LZD 只套用於 ≥18 歲；未滿 18 歲提示指引未提供兒童門檻（本工具慣例，列入限制）。
7. 單位：hb g/dL；plt ×10³/µL；anc cells/µL；qtcMs 為 QTcF（ms）；altUln 為正常上限倍數。
8. `STREAM_6M` 整個處方為 `reference_only`；可判讀的列照列，無法歸屬的列不給排程並說明原因。
9. Group C 候選與其參考劑量放在 `build.groupC[i].doseLine`，不放進 `phases`。
10. 分類一律依第十二章；未滿 18 歲加註第十三章對 XDR 的寫法不同。
11. bedaquiline 每日給藥法：200 mg 每日 × 8 週，之後 100 mg 每日（表 12-2）。
12. STREAM control／oral 的體重分級照原表：<33／33–50／>50 kg；只有 6 個月處方的表有重疊邊界，重疊處兩值並列。
13. 腎功能不全本身不改變處方的適用狀態。CCr<30／透析時針劑依表 12-1 註 a 視為不可用於長程處方組成，並列第六章的替代說法；DLM、BDQ、Pa 照來源原文提示，不自行計算調整。
