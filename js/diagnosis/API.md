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

每個決策函式都回傳 `trace: Trace[]`；`trace[].ruleId` 一定存在於 `DIAGNOSIS_RULES`（測試強制）。
輸入不合法（未知列舉值、缺必要欄位）一律 `throw Error`，不會默默猜測。

## rules.js — 規則目錄（可查詢的決策邏輯）

| export | 說明 |
|---|---|
| `DIAGNOSIS_RULES: Rule[]` | 111 條規則。`domain`：`tb-diagnosis`、`tb-reporting`、`tb-dst`、`ltbi-contact`、`ltbi-screening`、`ltbi-test`、`ltbi-pathway`、`ltbi-infant`、`ltbi-special`、`ltbi-monitoring` |
| `getRule(id): Rule` | 找不到會 throw |
| `findRules({domain?, text?}): Rule[]` | 依 domain 或關鍵字（id、標題、條件、動作、出處）搜尋 |
| `createTracer(): {trace, fire(id, inputs?, outcome?)}` | 內部用；`fire` 由目錄帶入 title／when／cite／source |
| `alertFromRule(id, level, detail?): Alert` | 由規則產生 Alert |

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
  extrapulmonarySite?: null|'miliary'|'lymph'|'pleural'|'genitourinary'|'bone_joint'|'cns'|'abdominal'|'pericardial'|string,
  riskFactors?: string[]            // 見 MOLECULAR_DST_INDICATION_LABELS 的 key
}
result = {
  classification: { code, label },  // 見 TB_CLASSIFICATION
  symptomatic: boolean, coughThresholdNote: string,
  nextSteps: { text, ruleId, cite, source }[],
  reporting: { required:boolean, basis:{ruleId,text,cite}[], note:string },
  molecularDst: { indicated:boolean, reasons:{key,label}[], cite },
  extrapulmonary: null | (extrapulmonaryAdvice 的回傳),
  alerts: Alert[], trace: Trace[], disclaimer: string
}
```

`classification.code`：`confirmed` 細菌學確診｜`clinical` 臨床診斷｜`highly_suspected` 高度懷疑｜`presumptive_smear_positive` 塗片陽性待 NAAT｜`evaluate_ntm` 審慎評估 NTM｜`ntm`｜`evaluate_tb` 審慎評估是否為肺結核｜`presumptive` 疑似（檢查中）｜`unlikely` 不像肺結核｜`insufficient` 需先完成胸部 X 光。

判斷優先序：培養 MTBC → 塗片＋NAAT 皆陽性 → 培養 NTM → 醫師決定完整療程（臨床診斷）→ 塗片／NAAT 四象限（表 3-1、圖 3-1）→ 依胸部 X 光決定下一步。
通報（2.5）獨立判斷，`reporting.required` 為 true 時 `alerts[0]` 為 `RPT-REQUIRED`（danger）。

### 其他 export

| export | 說明 |
|---|---|
| `interpretSmearNaat(smear, naat)` | 表 3-1 四象限 → `{interpretation, ruleId, cite, source, trace}` |
| `interpretRifMolecular({first, highRisk?, second?, conventional?, veryLowBacterialLoad?})` | 3.3.5-4；`status`：`presumed_sensitive`｜`resistant`｜`needs_confirmation`｜`discordant`；回傳 `{status,label,nextSteps:string[],alerts,trace}` |
| `molecularDstIndication(riskFactors[])` | 3.3.5-3 之 11 類適用族群 → `{indicated, reasons, cite, trace}` |
| `extrapulmonaryAdvice(site, {ageYears?})` | 第七章檢體與注意事項 → `{site, known, label, specimens[], notes[], alerts, trace, cite}` |
| `TB_CLASSIFICATION`, `MOLECULAR_DST_INDICATION_LABELS`, `EXTRAPULMONARY_SITES`, `COUGH_THRESHOLD_NOTE` | 供 UI 產生選單與說明 |

## ltbi.js — 潛伏結核感染診斷（第八、九、十章）

處方選擇與劑量不在此模組（屬 `js/engine`）。

| export | 輸入 | 回傳重點 |
|---|---|---|
| `riskGroupScreening(groups[])` | `LTBI_RISK_GROUPS`／`LTBI_PLANNED_GROUPS` 的 key | `{status:'policy_target'|'planned_target'|'individual_assessment', policy[], planned[], alerts, trace}`（10.2.1） |
| `contactInvestigationPlan({index, contact})` | `index:{type:'pulmonary_culture_mtbc'|'pulmonary_culture_negative'|'extrapulmonary_only'|'culture_pending', smearPositive, naat, ageYears, resistance:'none'|'mdr_rr', chronicInfectious}`；`contact:{ageYears*, household, chronicDisease, pregnant, cxrNormalWithin3Months, weeksSinceExposureEnded}` | `{column, purpose, deferred, cxr:{required,withinMonths,waivedByRecentNormal}, ltbi:{indicated,test,timing,readyNow?}, month12Cxr:{applies,rule}, extendedFollowUp, alerts, trace, cite}`（表 10-2） |
| `chooseLtbiTest({ageYears*, igraFeasible?, newbornExposure?})` | | `{test:'TST'|'IGRA'|'none', label, note?, trace, cite}`（10.4.2） |
| `interpretTst({indurationMm*, bcgVaccinated?, hiv?, immunosuppressed?, ageYears?, yearsSinceBcg?, tbRiskFactors?})` | | `{positive, cutoffMm, scheme:'ch10', ch8:{cutoffMm,positive,ruleId,cite}|null, alerts, trace, cite}`；兩章結論不同時有 `LT-TST-DISCREPANCY` 警示 |
| `interpretIgra({result*, nil?, mitogenMinusNil?, hiv?, immunosuppressed?, cd4?})` | `result:'positive'|'negative'|'indeterminate'` | `{result, treatAsPositive, repeat, action, alerts, trace, cite}`（10.2.3） |
| `assessLtbiPathway({ageYears*, clinical*, cxrWithin1Month?, testResult?, weeksSinceExposureEnded?, newbornExposure?, igraFeasible?, pregnant?, hiv?, indexUnclearOrFamilyHesitant?, priorRegimen?})` | `clinical:'suspect_tb'|'cannot_exclude'|'normal'`；`testResult:'not_done'|'positive'|'negative'`；`priorRegimen:'rmp_pza_2m'|'inh_rmp_3m'|null` | `{decision:{code,label}, recommendedTest, nextSteps:string[], alerts, trace, cite, regimenNote}`（圖 10-1） |
| `infantContactPlan({exposureAge*, bcgVaccinated?, tst1Mm?, tst1AtOrAfter8WeeksFromExposureEnd?, tst2Mm?, immunocompromised?})` | `exposureAge:'newborn'|'infant'` | `{ltbi:{tstNeeded,cutoffMm?,action,label}, bcg:{give:boolean|null,label}, trace, cite}`（表 8-4） |
| `ltbiLiverMonitoring({ageYears*, riskConditions?, baselineAbnormalAny?, baselineUlnMultiple?, currentUlnMultiple?, currentVsBaselineMultiple?, hepatitisSymptoms?, totalBilirubin?})` | `riskConditions` ⊂ `cirrhosis, chronic_hepatitis, alcoholism, ivdu, hiv, pregnant, postpartum_3m` | `{plan:{group,baselineTests[],schedule}, hepatitis:{meetsDefinition,reasons[],action}|null, trace, cite}`（圖 10-2） |

`assessLtbiPathway().decision.code`：`report_tb`｜`exclude_tb_first`｜`already_treated_equivalent`｜`prophylaxis_complete`（新生兒）｜`treat`｜`window_prophylaxis`｜`stop_prophylaxis`｜`test_and_prophylaxis`｜`observe`｜`retest_at_8_weeks`｜`wait_8_weeks`｜`test`。

`*` 為必填。年齡可為小數（如 1.5 歲）。

## 已知的指引內部不一致（已如實呈現，不自行取捨）

1. 咳嗽門檻：3.1.1「3 星期以上」、3.4.2／圖 3-1「2～3 星期」、第九章「超過 2 週」→ `COUGH_THRESHOLD_NOTE`，工具以滿 2 週提示。
2. TST 判讀：第十章／表 8-4 為 5／10 mm 二級；第八章 8.3 為 5／10／15 mm 三級 → `interpretTst` 以第十章為主並回傳 `ch8` 結果與差異警示。
3. 圖 3-1「可能性不高」分支中，塗片陽性／NAAT 陰性之終點為「審慎評估是否為肺結核」，而內文 3.4.2-2-2(1) 為「依 NAAT 結果確認是否為結核分枝桿菌或非結核分枝桿菌」→ `assessTbDiagnosis` 採 `evaluate_ntm`（與表 3-1 一致），`flows.js` 則照圖。
4. 指引未規定者（如 NAAT 陽性但培養為 NTM；IGRA indeterminate 但無 Nil／mitogen 數值）→ 回傳「指引未訂定」並建議專家諮詢／重新採檢，不自創門檻。
