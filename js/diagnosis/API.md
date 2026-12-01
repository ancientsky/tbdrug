# js/diagnosis — 診斷決策邏輯 API

純 ES modules、零相依、無 DOM，瀏覽器與 Node 皆可 `import`。所有字串為繁體中文。
主要依據：台灣結核病診治指引第七版（`source: 'TW'`）。本目錄未使用 WHO／ATS 來源。

## 共用形狀

```ts
type Cite  = { chapter: string; ref: string };            // 例 { chapter:'第三章', ref:'3.4.2、圖 3-1' }
type Alert = { level:'danger'|'warning'|'info'|'success'; code:string; title:string; detail:string; cite:Cite; source:string };
type Trace = { ruleId:string; title:string; when:string; inputs:object; outcome:string; cite:Cite; source:string };
type Rule  = { id:string; title:string; domain:string; condition:string; action:string; cite:Cite; source:string };
```

每個決策函式都回傳 `trace: Trace[]`；`trace[].ruleId` 與所有 `alerts[].code` 一定存在於規則目錄（測試強制），且同一規則在同一次決策的 trace 中只出現一次。
輸入不合法（未知列舉值、缺必要欄位）一律 `throw Error`，不會默默猜測。

## rules.js — 規則目錄（可查詢的決策邏輯）

| export | 說明 |
|---|---|
| `DIAGNOSIS_RULES: Rule[]`（別名 `RULES`，同一陣列） | 124 條規則。`domain`：`tb-diagnosis`、`tb-reporting`、`tb-dst`、`ltbi-contact`、`ltbi-screening`、`ltbi-test`、`ltbi-pathway`、`ltbi-infant`、`ltbi-special`、`ltbi-monitoring` |
| `getRule(id): Rule` | 找不到會 throw |
| `findRules({domain?, text?}): Rule[]` | 依 domain 或關鍵字（id、標題、條件、動作、出處）搜尋 |
| `createTracer(): {trace, fire(id, inputs?, outcome?), merge(trace[])}` | 內部用；`fire` 由目錄帶入 title／when／cite／source，重複規則不重複記錄；`merge` 併入子決策 trace |
| `alertFromRule(id, level, detail?): Alert` | 由規則產生 Alert |
| `sortAlerts(alerts): Alert[]` | 依 danger → warning → info → success 排序（同級維持原順序）。**所有決策函式回傳的 `alerts` 皆已依此排序** |

## tb.js — 活動性結核病診斷（第二、三、七、八、九章）

### `assessTbDiagnosis(input) → result`

```ts
input = {
  ageYears?: number|null,           // < 18 會加上兒童提示
  hiv?: boolean, pregnant?: boolean,
  symptoms?: { coughWeeks?:number, hemoptysis?, fever?, weightLoss?, nightSweats?, chestPain?, dyspnea?, anorexia?, fatigue? },
  screening?: boolean,              // 健檢發現
  cxr?: 'not_done'|'normal'|'high'|'intermediate'|'low',   // 高度懷疑／可能性不高但無法排除／可能性相當低
  smear?: 'not_done'|'positive'|'negative',
  naat?:  'not_done'|'positive'|'negative',
  naatInhibitorChecked?: boolean,
  culture?: 'not_done'|'pending'|'negative'|'mtbc'|'ntm',
  antibioticTrial?: 'not_done'|'improved'|'not_improved',  // 抗生素 1 星期後胸部 X 光
  pathologyCaseatingGranuloma?: boolean,
  priorTbTreatment?: boolean, reopenedCase?: boolean,
  clinicianHighSuspicion?: boolean, clinicianDecidesFullCourse?: boolean, diedBeforeTreatment?: boolean,
  extrapulmonarySite?: null|''|'miliary'|'lymph'|'pleural'|'genitourinary'|'bone_joint'|'cns'|'abdominal'|'pericardial',  // 其他值 throw（見 EXTRAPULMONARY_SITES）
  riskFactors?: string[]            // 見 MOLECULAR_DST_INDICATION_LABELS 的 key
}
result = {
  classification: { code, label },  // 見 TB_CLASSIFICATION
  reassuring: boolean,              // 分類是否屬「不像肺結核／資料不足」；為 true 時保證 reporting.required 為 false 且無 danger 警示
  workupAssessment: null | { code, label },  // 僅 reportable_suspect 時：圖 3-1 檢驗流程本身的評估（unlikely 或 insufficient）
  discrepancy: null | { figure:string, text:string, cite },  // 圖 3-1 與內文寫法不同時並列兩者
  symptomatic: boolean, coughThresholdNote: string,
  nextSteps: { text, ruleId, cite, source }[],
  reporting: { required:boolean, basis:{ruleId,text,cite}[], note:string },
  molecularDst: { indicated:boolean, reasons:{key,label,derivedFrom:{field,label}[]}[], derived:boolean, applicableNow:boolean, note:string, cite },
    // indicated：輸入已確立 3.3.5-3 所列任一族群（含由 priorTbTreatment／reopenedCase 推得之「再治個案」）
    // applicableNow：indicated 且分類非 ntm／unlikely／insufficient（此時才有 DST-MOLECULAR-INDICATED 警示）
  extrapulmonary: null | (extrapulmonaryAdvice 的回傳),
  alerts: Alert[], trace: Trace[], disclaimer: string
}
```

`classification.code`：`confirmed` 細菌學確診｜`clinical` 臨床診斷｜`highly_suspected` 高度懷疑｜`presumptive_smear_positive` 塗片陽性待 NAAT｜`evaluate_ntm` 審慎評估 NTM｜`ntm`｜`evaluate_tb` 審慎評估是否為肺結核｜`presumptive` 疑似（檢查中）｜`reportable_suspect` 疑似結核病（符合通報條件，待確定診斷）｜`unlikely` 不像肺結核｜`insufficient` 需先完成胸部 X 光。

**一致性保證（200,000 筆隨機輸入之性質測試）**：分類在通報判定之後定案——已符合 2.5 通報條件而流程評估為 `unlikely`／`insufficient` 者，分類改為 `reportable_suspect`（原評估放在 `workupAssessment`，並有 `DX-REPORTABLE-OVERRIDE` 警示）；`REASSURING_CLASSIFICATIONS`（`unlikely`、`ntm`、`insufficient`）絕不與「應通報」或 danger 警示並存。培養為 NTM 但有典型病理或醫師決定完整療程時，不歸為 `ntm`（`DX-NTM-CONFLICT-EVIDENCE`）。

判斷優先序：培養 MTBC → 塗片＋NAAT 皆陽性 → 培養 NTM → 醫師決定完整療程（臨床診斷）→ 塗片／NAAT 四象限（表 3-1、圖 3-1）→ 依胸部 X 光決定下一步。
通報（2.5）獨立判斷，`reporting.required` 為 true 時 `alerts[0]` 為 `RPT-REQUIRED`（danger，亦在目錄與 trace 中）。

### 其他 export

| export | 說明 |
|---|---|
| `interpretSmearNaat(smear, naat)` | 表 3-1 四象限 → `{interpretation, ruleId, cite, source, trace}` |
| `interpretRifMolecular({first, highRisk?, second?, conventional?, veryLowBacterialLoad?})` | 3.3.5-4；`status`：`presumed_sensitive`｜`resistant`｜`needs_confirmation`｜`discordant`；回傳 `{status,label,nextSteps:string[],alerts,trace}` |
| `molecularDstIndication(riskFactors[], derivedInputs?)` | 3.3.5-3 之 11 類適用族群 → `{indicated, reasons:{key,label,derivedFrom[]}[], derived, cite, trace}`；`derivedInputs:{priorTbTreatment?, reopenedCase?}` 會推得 `retreatment`（對照表 `MOLECULAR_DST_DERIVED_FROM_INPUT`）。其餘 10 類在 `assessTbDiagnosis` 沒有對應輸入欄位，須以 `riskFactors` 提供 |
| `extrapulmonaryAdvice(site, {ageYears?})` | 第七章檢體與注意事項 → `{site, known, label, specimens[], notes[], alerts, trace, cite}` |
| `TB_CLASSIFICATION`, `MOLECULAR_DST_INDICATION_LABELS`, `EXTRAPULMONARY_SITES`, `COUGH_THRESHOLD_NOTE` | 供 UI 產生選單與說明 |

## ltbi.js — 潛伏結核感染診斷（第八、九、十章）

處方選擇與劑量不在此模組（屬 `js/engine`）。

`REASSURING_LTBI_DECISIONS`、`REASSURING_IGRA_FOLLOW_UPS`：屬觀察／停止／無需治療的代碼；性質測試保證這些結果不會與 danger 警示並存。

| export | 輸入 | 回傳重點 |
|---|---|---|
| `riskGroupScreening(groups[])` | `LTBI_RISK_GROUPS`／`LTBI_PLANNED_GROUPS` 的 key | `{status, statusLabel, label, policy:{key,label,cite}[], planned:{key,label,cite}[], alerts, trace, cite}`（10.2.1）；`status`：`policy_target`｜`planned_target`｜`individual_assessment` |
| `contactInvestigationPlan({index, contact})` | `index:{type:'pulmonary_culture_mtbc'|'pulmonary_culture_negative'|'extrapulmonary_only'|'culture_pending', smearPositive, naat, ageYears, resistance:'none'|'mdr_rr', chronicInfectious}`；`contact:{ageYears*, household, chronicDisease, pregnant, cxrNormalWithin3Months, weeksSinceExposureEnded}` | `{column, columnLabel, purpose, deferred, cxr:{required,withinMonths,waivedByRecentNormal}, ltbi:{indicated,test,timing,readyNow?}, month12Cxr:{applies,rule}, extendedFollowUp, alerts, trace, cite}`（表 10-2） |
| `chooseLtbiTest({ageYears*, igraFeasible?, newbornExposure?})` | | `{test:'TST'|'IGRA'|'none', label, note?, trace, cite}`（10.4.2） |
| `interpretTst({indurationMm*, bcgVaccinated*, hiv?, immunosuppressed?, ageYears?, yearsSinceBcg?, tbRiskFactors?})` | **`bcgVaccinated` 必填：`true`｜`false`｜`'unknown'`**（未提供會 throw，無預設值） | `{positive:boolean|null, cutoffMm:number|null, label, bcgStatus, readings:{vaccinated:{cutoffMm,positive,label}, unvaccinated:{…}}, scheme:'ch10', ch8:{cutoffMm,positive,ruleId,cite}|null, alerts, trace, cite}`。`'unknown'` 且非免疫不全時：兩種判讀一致則 `positive` 為該結果，不一致則 `positive`、`cutoffMm` 為 `null` 並有 `LT-BCG-UNKNOWN` 警示。兩章結論不同時有 `LT-TST-DISCREPANCY` 警示 |
| `interpretIgra({result*, nil?, mitogenMinusNil?, hiv?, immunosuppressed?, cd4?, isContact?, ageYears?, weeksSinceExposureEnded?})` | `result:'positive'|'negative'|'indeterminate'`。**陰性結果需要情境**：`isContact:boolean`；接觸者另需 `ageYears`、`weeksSinceExposureEnded`（欄位說明見 `IGRA_NEGATIVE_CONTEXT_FIELDS`）。型別錯誤才 throw | `{result, status:'final'|'needs_input', missing:{field,label}[], followUp, followUpLabel, treatAsPositive, repeat, action, alerts, trace, cite}`（10.2.3、圖 10-1、表 10-2）。缺情境時 `status:'needs_input'`、`followUp:'needs_input'`，`action` 只列出需補充的欄位、不下結論。`followUp`（`IGRA_FOLLOW_UP_LABELS`）：`refer_for_treatment_evaluation`｜`treat_after_excluding_tb`｜`repeat_test`｜`window_prophylaxis_retest`（未滿 5 歲接觸者、未滿 8 週）｜`stop_prophylaxis`（未滿 5 歲、滿 8 週）｜`retest_at_8_weeks`（5 歲以上、未滿 8 週）｜`observe`（5 歲以上、滿 8 週）｜`risk_group_negative`（非接觸者）｜`needs_input`。與 `assessLtbiPathway` 的陰性分流一致（測試強制）。`treatAsPositive` 且 `result==='indeterminate'` 時，請以 `testResult:'indeterminate_low_mitogen'` 傳入 `assessLtbiPathway` |
| `assessLtbiPathway({ageYears*, clinical*, cxrWithin1Month?, testResult?, weeksSinceExposureEnded?, newbornExposure?, igraFeasible?, pregnant?, hiv?, indexUnclearOrFamilyHesitant?, priorRegimen?})` | `clinical:'suspect_tb'|'cannot_exclude'|'normal'`；`testResult`：`LTBI_TEST_RESULT_OPTIONS` 的 key（`not_done`｜`positive`｜`igra_positive`｜`tst_positive`｜`negative`｜`indeterminate_low_mitogen`）；`priorRegimen`：`PRIOR_REGIMEN_OPTIONS` 的 key、`null` 或 `''` | `{decision:{code,label}, pendingDecision:{code,label}|null, blocked:boolean, recommendedTest, resolvedTest:'IGRA'|'TST'|null, testResultLabel, priorRegimenLabel, nextSteps:string[], alerts, trace, cite, regimenNote}`（圖 10-1）。**`cxrWithin1Month` 為 false 而結論屬開始治療／預防性治療時，`decision.code` 為 `cxr_required`（`blocked:true`，`alerts[0]` 為 danger 之 `LT-CXR-REQUIRED-BEFORE-TREATMENT`），原本的結論放在 `pendingDecision`**（圖 10-1 註 7） |
| `infantContactPlan({exposureAge*, bcgVaccinated*, tst1Mm?, tst1AtOrAfter8WeeksFromExposureEnd?, tst2Mm?, immunocompromised?})` | `exposureAge:'newborn'|'infant'`；**`bcgVaccinated` 必填：`true`｜`false`｜`'unknown'`** | `{exposureAge, bcgStatus, ltbi:{tstNeeded, cutoffMm:number|null, action, label}, bcg:{tstAfterTreatment:boolean|null, give:boolean|null, label}, steps:{text, state:'done'|'current'|'pending'|'skipped'}[], alerts, trace, cite}`（表 8-4）。所有分支形狀一致。卡介苗建議：已接種 → `give:false`；任一次 TST ≥ 5 mm → `give:false`（含第 1 次即陽性、以及接種史不明者）；終止有效暴露滿 8 週之 TST < 5 mm → `give:true`；尚無滿 8 週之結果 → `give:null`。`ltbi.action`：`complete_prophylaxis`｜`do_tst1`｜`prophylaxis_then_tst2`｜`complete_ltbi_treatment`｜`stop`｜`bcg_status_needed`（接種史不明且 TST 5–9 mm） |
| `ltbiLiverMonitoring({ageYears*, riskConditions?, baselineAbnormalAny?, baselineUlnMultiple?, currentUlnMultiple?, currentVsBaselineMultiple?, hepatitisSymptoms?, totalBilirubin?})` | `riskConditions` ⊂ `cirrhosis, chronic_hepatitis, alcoholism, ivdu, hiv, pregnant, postpartum_3m` | `{plan:{group, label, cite, baselineTests[], schedule}, hepatitis:{meetsDefinition,reasons[],action}|null, trace, cite}`（圖 10-2） |

顯示名稱對照表（皆為 `{key: 中文}`，views 不需自行命名）：`SCREEN_STATUS_LABELS`、`CONTACT_COLUMN_LABELS`、`LIVER_GROUP_LABELS`、`LTBI_TEST_RESULT_OPTIONS`、`LTBI_DECISION_LABELS`；`PRIOR_REGIMEN_OPTIONS` 為 `{key:{label, cite}}`。

`assessLtbiPathway().decision.code`：`cxr_required`（缺 1 個月內胸部 X 光，暫不可治療）｜`report_tb`｜`exclude_tb_first`｜`already_treated_equivalent`｜`prophylaxis_complete`（新生兒）｜`treat`｜`treat_pending_igra`（2 歲至未滿 5 歲 TST 陽性：建議開始治療，視 8 週後 IGRA 結果由醫師評估是否完成）｜`window_prophylaxis`｜`stop_prophylaxis`｜`test_and_prophylaxis`｜`observe`｜`retest_at_8_weeks`｜`wait_8_weeks`｜`test`。

陽性結果之檢驗工具解析（`resolvedTest`）：`igra_positive`／`indeterminate_low_mitogen` → IGRA；`tst_positive` → TST；`positive`（未指明）→ 未滿 2 歲視為 TST，2 歲（含）以上依 `igraFeasible`（true → IGRA，false → TST）。
圖 10-1 的 2 歲至未滿 5 歲：只有 IGRA 陽性直接 `treat`；TST 陽性為 `treat_pending_igra`。未滿 2 歲之 IGRA 陽性、5 歲以上之 TST 陽性非圖 10-1 所列組合，仍依陽性處理並附 `LT-PATH-TEST-NOT-STANDARD` 警示。

`*` 為必填。年齡可為小數（如 1.5 歲）。

## 已知的指引內部不一致（已如實呈現，不自行取捨）

1. 咳嗽門檻：3.1.1「3 星期以上」、3.4.2／圖 3-1「2～3 星期」、第九章「超過 2 週」→ `COUGH_THRESHOLD_NOTE`，工具以滿 2 週提示。
2. TST 判讀：第十章／表 8-4 為 5／10 mm 二級；第八章 8.3 為 5／10／15 mm 三級 → `interpretTst` 以第十章為主並回傳 `ch8` 結果與差異警示。
3. 圖 3-1 非「高度懷疑」分支（可能性不高；或可能性相當低／無明顯異常而仍送檢）中，塗片陽性／NAAT 陰性與塗片陰性／NAAT 陽性之終點皆為「審慎評估是否為肺結核」（註 8）；內文 3.4.2-2-2 與表 3-1 則分別寫「依 NAAT 結果確認是否為結核分枝桿菌或非結核分枝桿菌」與「高度懷疑為肺結核，或可再進行第二次 NAAT」→ `assessTbDiagnosis` 的 `classification` 依圖為 `evaluate_tb`，並以 `DX-FIG31-NONHIGH-DISCORDANT` 警示與回傳欄位 `discrepancy:{figure, text, cite}` 並列內文建議；NTM 鑑別（抑制物、菌種鑑定）與第二次 NAAT 仍列於 `nextSteps`。高度懷疑分支不變（`evaluate_ntm`／`highly_suspected`，`discrepancy:null`）。通報仍依 2.5 獨立判斷。`flows.js` 照圖。
4. 指引未規定者（如 NAAT 陽性但培養為 NTM；IGRA indeterminate 但無 Nil／mitogen 數值）→ 回傳「指引未訂定」並建議專家諮詢／重新採檢，不自創門檻。
5. 卡介苗接種史不明：指引僅分「已接種 10 mm／未接種 5 mm」，未規定不明時之標準 → `interpretTst`／`infantContactPlan` 回傳兩種判讀或 `bcg_status_needed`，不自行擇一。
