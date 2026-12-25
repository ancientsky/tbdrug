# TB 規則引擎 API（`js/engine/`）

純 ES modules、零相依、無 DOM；瀏覽器與 Node 皆可 `import`。**UI 一律由 `js/engine/index.js` 匯入。**

```js
import * as E from './js/engine/index.js';
```

## 共通約定

| 項目 | 約定 |
|---|---|
| 語言 | 所有使用者可見字串為繁體中文 |
| 日期 | ISO `YYYY-MM-DD` 字串；UTC 計算；1 個月 = 30 天（指引 4.2） |
| 錯誤 | **不丟例外**。輸入無效時回傳 `{ok:false, errors:[{field, code, message}], alerts:[一則 danger], trace:[]}`，且不含任何劑量/處方 |
| 來源 | 預設臺灣指引第七版（`source:'TW'`）。臺灣指引未涵蓋處才用 `source:'ATS'`（目前僅「活動性結核病中斷之逐劑補服」），UI **必須**顯示「補充參考」標示 |
| 不外推 | 指引未涵蓋（RR/MDR-TB 處方設計、表 5-3 未列之組合、缺體重…）時回傳 `referral:true` / `expertConsult:true` / `individualize:true` 與說明，不輸出數字 |

### Alert

```ts
{ level:'danger'|'warning'|'info'|'success', code:string, title:string, detail:string,
  cite:{chapter:string, ref:string, quote?:string}|null, source:'TW'|'WHO'|'ATS' }
```
結果中的 `alerts` 已依嚴重度排序（danger 在前）。

### Trace（可查詢的決策邏輯）

凡輸出處方或判定的函式皆回傳 `trace`，依觸發順序列出每條規則：

```ts
{ ruleId:string, title:string, when:string /*成立條件*/, inputs:object /*實際使用的輸入值*/,
  outcome:string /*本次結論*/, cite:{chapter, ref, quote?}, source:'TW'|'WHO'|'ATS' }
```
`ruleId` 必定存在於規則目錄 `RULES`。

### 規則目錄

```js
E.RULES            // { [id]: {id, domain, domainLabel, title, condition, action, cite:{chapter,ref,quote?}, source} }
                   //   每條另有 review：{edition, editionLabel, revision, status, statusLabel, checkedOn, human, needsReview}
E.ruleReview(id, chapter?)  // 同上，亦可查診斷規則（js/diagnosis/rules.js）的代碼
E.reviewSummary()  // {edition, editionLabel, note, checkedOn, total, counts:{quote,partial,anchor,…}, needsReview:[id]}
E.searchRules(q, { review: 'needsReview' | 'quote' | 'partial' | 'anchor' | 'confirmed' })
E.EDITIONS / E.CURRENT_EDITION / E.RULE_CHANGELOG / E.RETIRED_RULES / E.HUMAN_REVIEWS   // 見 rule-changelog.js 與 README「指引改版流程」
E.RULE_LIST        // 同上之陣列（依目錄順序）
E.RULE_DOMAINS     // {dose:'單方劑量', fdc:'複方製劑', tb:'活動性結核病處方', ltbi:'潛伏結核感染', schedule:'時程與追蹤', interruption:'服藥中斷', adr:'不良反應', audit:'處方審核', ics:'行事曆匯出'}
E.searchRules(query = '', {domain?, source?})   // 關鍵字比對 id/標題/條件/結論/出處 → RULE_LIST 子集
```
UI 建議：結果頁每條 trace 可點開顯示 `when / inputs / outcome / cite.quote`，並連到規則目錄頁（`RULES[ruleId]`）。

---

## Patient（所有函式共用的病人輸入）

```ts
{
  ageYears: number,            // 0–120；可為小數。未滿 18 歲＝兒童（指引 8.1）
  ageMonths?: number,          // 選填＝「總月齡」。只給 ageMonths 時年齡＝月齡/12；兩者皆給時須一致（floor(ageMonths/12)===floor(ageYears)），否則 ok:false；未滿 2 歲以 ageMonths 為準
  weightKg: number,            // 1–300，必填
  sex?: 'M'|'F',
  pregnant?: boolean,          // 男性或 <10/>60 歲會被拒絕
  breastfeeding?: boolean,
  renal?: 'normal'|'ccr_lt30'|'hemodialysis'|'unknown',   // 預設 normal；'unknown'＝以正常腎功能計算並加警示（RENAL_UNKNOWN），審核列為需注意
  hiv?: { positive?:boolean, cd4?:number,
          art?: 'none' | 類別：'insti'|'nnrti'|'pi_or_cobi'|'other'
                       | 個別藥物：'dtg'|'ral'|'bic'|'efv'|'rpv'|'dor'|'etr'|'pi_ritonavir'|'drv_cobi'|'evg_cobi' },   // E.ART_VALUES / E.ART_LABEL；請盡量傳個別藥物
  conditions?: { diabetes, malnutrition, alcoholism, chronicLiverDisease, peripheralNeuropathy, gout,
                 visualImpairment, anticoagulant, transplant, epilepsy, psychiatric,
                 hearingImpairment, myastheniaGravis }   // 皆 boolean，預設 false
}
```
`E.normalizePatient(input)` → `{ok, errors, patient}`；`patient` 另含 `isChild`、`renalImpaired`、`renalUnknown`、`hiv.boosted`。

ART 與 rifamycin（表 9-1、9.6）：`E.ART_RIFAMYCIN[art][rif]`、`E.artRifamycin(art, 'rmp'|'rfb'|'hp3'|'hp1')` → `{status:'ok'|'adjust'|'caution'|'no'|'unspecified'|'unknown', note}`；`E.isBoostedArt(art)`。

---

## 1. 藥物資料

```js
E.DRUGS         // INH RMP PZA EMB RFB SM KM AMK LFX MFX TBN CS PAS LZD RPT
                // {code, letter, name, zh, line, route, strengths[], adult{target,range,max,...}, peds{...}, toxicity, cite}
E.FDC_PRODUCTS  // 'AKT-4' 'AKT-3' 'RFT'(Rifater) 'RFN300' 'RFN150' 'RHZ-DT' 'RH-DT' 'HP-FDC'
                // {code, label, aliases[], components:{drug:mg/錠}, bands:[[下限含,上限不含,錠數]], minWeight, maxTablets, renalOk, population:'adult'|'child'|'ltbi', cite}
E.FREQ_LABEL    // {daily:'每日 1 次', tiw:'每週 3 次', biw_tiw:'每週 2–3 次', weekly:'每週 1 次', bid:'每日分 2 次', bid_tid:'每日分 2–3 次'}
E.ADULT_BANDS, E.LETTER_TO_DRUG, E.drugInfo(code), E.fdcInfo(code)
```

## 2. 單方劑量 `calcDose(drugCode, patient, ctx?)`

`ctx`：`{indication?:'tb'|'ltbi', embMoreThan2Months?:boolean}`（兒童 EMB 使用超過 2 個月改 15 mg/kg）。`RPT` 不支援（請用 LTBI 模組）。

```ts
DoseResult = {
  ok:true, drug, name, zh, route,
  doseMg: number|null,          // null 只會出現在 contraindicated:true
  frequency:'daily'|'tiw'|'biw_tiw'|'bid'|'bid_tid', frequencyLabel:string,
  mgPerKg:number|null, targetMgPerKg:number|null, rangeMgPerKg:[lo,hi]|null, maxMg:number|null,
  inRange:boolean|null,         // false＝現有劑型無法落在容許範圍（必附 warning）
  bandConformant?:true,         // 依指引體重分級，但 mg/kg 與文字範圍略有出入（僅提示）
  basis:'adult_band'|'adult_mgkg'|'peds_mgkg'|'fixed',
  tablets:[{strengthMg, count /*可為 .5*/, label}]|null,   // 針劑或無法整/半顆湊出時為 null
  contraindicated:boolean, individualize:boolean, notRecommended?:true /*<4 歲 EMB*/,
  perDose:boolean,              // true＝doseMg 為「每次劑量」且每日 2 次（LFX <5 歲、linezolid <12 歲）；其餘 bid/bid_tid 為「每日總量分次」
  dailyTotalMg:number|null,     // 每日總量
  needsCompounding?:true,       // 無法以整顆（或半顆）湊出，需藥師調劑；rifampicin/rifabutin 不以半顆表示
  notes:string[], alerts:Alert[], trace:Trace[], cite
}
```
範例：`E.calcDose('PZA', {ageYears:40, weightKg:62, renal:'ccr_lt30'})` → `doseMg:1500, frequency:'tiw'`。

`E.checkDoseAgainstRange(drugCode, doseMgPerAdministration, patient, ctx?, frequency?)` → `{status:'ok'|'slightly_low'|'low'|'high'|'very_high'|'over_max'|'contraindicated'|'error', mgPerKg, range, maxMg, recommendedMg, recommendedDailyMg, dailyTotalMg, tableConformant?, note?, ref:DoseResult}`。一律以**每日總量**比對（`frequency:'bid'` 時 ×2）。

**劑量分級（本工具自訂，非指引文字）**：低於 mg/kg 下限 5% 以上＝`low`（不符合）；5% 以內＝`slightly_low`（需注意）；高於上限＝`high`（需注意）；高於上限 25% 以上＝`very_high`（不符合）；超過絕對最大劑量＝`over_max`（不符合）。`E.UNDERDOSE_MARGIN=0.95`、`E.OVERDOSE_MARGIN=1.25`。符合指引表列/分級者（成人 30–<50 kg 之 INH 200–300 mg、RMP 450 mg；FDC 體重分級；成人 LFX 750 mg 且 ≤15 mg/kg）為 `ok` 並附 `note`。成人 LFX 另以 500–1000 mg 絕對範圍判定，不列 `very_high`。

## 3. 複方 `fdcDose(productCode, patient)`、`fdcOptions(patient, drugCodes[])`

```ts
FdcResult = {
  ok:true, product, label, tablets:number|null, altTablets?:4 /*AKT 50–54 kg 可考慮 4 錠*/,
  suitable:boolean, bandConformant:boolean, reasons:string[] /*不適用原因*/, frequency,
  components:[{drug, name, mg, mgPerKg, rangeMgPerKg, maxMg, inRange, belowRange, aboveRange, overMax}],
  notes, alerts, trace, cite
}
fdcOptions → { ok, options: Array<FdcResult & {covers:string[], complements:DoseResult[] /*需另補的單方*/}>, alerts, trace }
```
`options` 已排序（適用者在前、涵蓋藥物多者在前）。顆數符合分級但成分 mg/kg 超出單方範圍時，僅有 `info` 等級的 `FDC_BAND_OUTRANGE`，仍為 `suitable:true`。

## 4. 活動性結核病處方 `recommendTbRegimen(patient, disease)`

```ts
Disease = {
  history?: 'new'|'relapse'|'after_ltfu'|'after_failure'|'other_previously_treated'|'unknown',   // E.HISTORIES 有中文
  site?: 'pulmonary'|'lymph'|'pleural'|'genitourinary'|'bone_joint'|'cns'|'abdominal'|'pericardial'|'miliary'|'other_ep',  // E.SITES
  cavitaryOrExtensive?: boolean,      // CXR 廣泛或開洞
  month2CulturePositive?: boolean,
  pzaFullIntensive?: boolean,         // 預設 true；false＝加強期未全程使用 PZA
  severe?: boolean,                   // 兒童：醫師判定為嚴重肺外結核
  bilateralCavities?: boolean,        // 僅影響 MDR 選項之排除條件
  dst?: { inh?, rmp?, emb?, pza?, fq?, lzd?, bdq? },   // 各為 'S'|'R'|'U'（預設 U）
  rmpMolecular?: 'not_done'|'sensitive'|'resistant',
  intolerant?: Array<'H'|'R'|'E'|'Z'|'B'>,   // 因不良反應無法使用（B=rifabutin 亦無法使用）
  hrIdentifiedAfterStart?: boolean, hrHighRisk?: boolean    // Hr-TB 於治療中才得知／續發 RMP 抗藥風險高
}

TbRegimen = {
  ok:true,
  category:'standard'|'retreatment_empiric'|'hr_tb'|'mdr_rr_referral'|'intolerance'|'pediatric',
  title, summary, regimenCode /*如 '2HRZE / 4HR(E)'*/,
  referral:boolean,        // true＝不輸出處方（phases 為 []），須轉介 TMTC/專家
  expertConsult:boolean,   // true＝有處方但務必與專家討論
  phases:[{
    id:'intensive'|'continuation'|'full'|'phase1'|'phase2', label,
    months:{min,max}, days:{min,max}, doses:{min,max},      // doses = months×30（每日服藥日數）
    drugs: Array<DoseResult & { role:'core'|'optional'|'omitted'|'choice', roleNote?:string, onlyFirstMonths?:number }>,
    choices:[{label, short, note, options:DoseResult[]}],   // 例：兒童腦膜炎第四種藥物擇一
    fdcOptions: 同 fdcOptions().options
  }],
  totalMonths:{min,max},
  adjuncts:[{id:'pyridoxine'|'steroid', name, dose, strength:'should'|'consider', reasons:string[], cite}],
  monitoring:[{when, item, cite}],
  notes?:string[],                    // 表 5-3 註解
  classification?, drOptions?, drReference?,   // 僅 mdr_rr_referral：drOptions=[{id,name,composition,duration,excluded:string[],applicable}]
  alerts, trace, errors:[]
}
```
- `role:'omitted'` 的藥物**不屬於處方**（例：未滿 4 歲之 EMB），僅保留供顯示原因。`contraindicated:true` 者亦不可開立。
- `role:'optional'`：見 `roleNote`（如「INH、RMP 均敏感後可停用」「痰塗片陰轉後即可停止」「加強期可加入」）。
- 決策順序：RMP 抗藥（DST 或分子）→ 轉介；INH 抗藥 → Hr-TB；`intolerant` → 表 5-3；兒童 → 表 8-1；成人標準/再治。
- 其他：`E.intoleranceRegimen({cannotUse, rifabutinUsable?, dstKnown?})` → `{ok, found, key, variant, code, parsed, noDst, dst, notes, trace, alerts}`；`E.TABLE_5_3`；`E.parseRegimenCode('2HEZS/16HEZ')`。

## 5. LTBI

```js
E.LTBI_REGIMENS  // 3HP 1HP 3HR 4R 6H 9H 6FQ 9FQ：{id,name,months,frequency:'daily'|'weekly',intervalDays,doses,deadlineDays,dot:'required'|'encouraged',short,drugs,tmtcOnly?}
E.INDEX_DST      // susceptible|unknown|inh_r|rmp_r|mdr|mdr_fq_r → 中文
```

`recommendLtbi(patient, ctx?)`，`ctx = {indexDst?, activeTbExcluded?, cxrWithinMonth?, interactingDrugs?, tnfBlocker?, hivPoorControl?, fqAlternative?}`
```ts
{ ok, indexDst, recommendedIds:string[],
  regimens: Array<LTBI_REGIMENS[id] & {
     eligible:boolean, preferred:boolean, reasons:string[] /*不適用原因*/, cautions:string[], dotLabel,
     drugs:[{drug, name, doseMg, frequency, mgPerKg, targetMgPerKg?, rangeMgPerKg?, maxMg, tablets, notes}],   // 不適用時為 []
     fdc:{product:'HP-FDC', label, tablets:number|null, note}|null, alternatives:string[], altDrug? /*6FQ/9FQ 之 MFX*/, cite }>,
  adjuncts, alerts, trace, errors:[] }
```
未同時 `activeTbExcluded && cxrWithinMonth` 時，第一則 alert 必為 danger `EXCLUDE_ACTIVE_TB`。

| 函式 | 輸入 | 重點輸出 |
|---|---|---|
| `ltbiTestSelection({ageYears}|{ageMonths})` | | `{test:'TST'|'IGRA', alternative:'TST'|null, detail, alerts, trace}` |
| `tstInterpret({indurationMm, bcgVaccinated, hiv?, immunosuppressed?})` | `bcgVaccinated` 必填（boolean）；未提供且非 HIV/免疫抑制時回傳 `ok:false`、`needsInput:['bcgVaccinated']`、`errors[0].code:'NEEDS_INPUT'` | `{cutoffMm:5|10, positive, detail, notes, trace}` |
| `igraInterpret({result:'positive'|'negative'|'indeterminate', nil?, mitogenMinusNil?, ageYears?, weeksSinceExposureEnd?, isContact?})` | 陰性結果需 `ageYears` 與 `weeksSinceExposureEnd`（非接觸者傳 `isContact:false`） | `{action:'evaluate_treatment'|'no_treatment'|'needs_input'|'window_prophylaxis_retest'|'retest_after_8_weeks'|'repeat'|'treat_after_exclusion', missing?:string[], detail, trace}` |
| `ltbiResume({regimenId, startDate, dosesTaken, lastDoseDate?, resumeDate})` | `startDate`＝**第一個實際服藥日**（表 10-5「自開始治療日至完成治療日」）；完治期限＝該日起第 `deadlineDays` 天（含當日）。劑次超過日期所能容納者回傳 `ok:false`（`IMPLAUSIBLE_INPUT`）；`completed` 時另有 `withinDeadline:true|false|null`，逾期有 danger `LTBI_COMPLETED_LATE` | `{action:'continue'|'restart'|'completed', actionLabel, remainingDoses, deadlineDate, projectedEndDate, slackDays?, gapDays, needCxr, restart?:{startDate,doses,projectedEndDate,deadlineDate}, alerts, trace}` |
| `ltbiSwitch({fromId, dosesTaken, toId, indexResistantToOriginal?, patient?, ctx?})` | 傳入 `patient`（與 `ctx`）時檢核新處方適用性；不適用回傳 `ok:false`（`errors[0].code:'INELIGIBLE_TARGET'`）並附 `targetCheck` | `{proportionCompleted, remainingDoses, toTotalDoses, frequency, targetCheck:{eligible,reasons,cautions,drugs,eligibleAlternatives}|null, alerts, trace}` |
| `tbTreatmentEquivalent({combination:'RZ'|'HR', months})` | | `{equivalent, requiredMonths, detail, trace}` |
| `infantContactPlan({ageDaysAtExposure, bcgVaccinated?, immunocompromised?, tst1Mm?, tst1AfterExposureEnd8w?, tst2Mm?})` | 表 8-4 | `{group:'newborn'|'infant', cutoffMm?, action, steps:string[], trace}` |
| `rpt3hpDose(w)`、`rpt1hpDose(w)`、`inh3hpDose(w, ageYears)` | | 數值 |

## 6. 時程

`buildSchedule({startDate, phases:[{id, label?, doses, frequency?:'daily'|'tiw'|'weekly', weekdays?:number[]}], interruptions?:[{from,to}], asOf?})`
- `weekdays`：0=週日…6=週六；tiw 預設 `[1,3,5]`；weekly 預設為首個服藥日的星期。`interruptions` 為未服藥日期區間（含頭尾，可重疊）。
```ts
{ ok, startDate, endDate, plannedEndDateWithoutInterruption, delayDays, calendarDays,
  totalPlannedDoses, totalMissedDoses, longestInterruptionDays, totalInterruptionDays,
  phases:[{id,label,frequency,weekdays,plannedDoses,startDate,endDate,doseDates:string[],missedDates:string[]}],
  progress?: {asOf, dosesTaken, dosesMissed, dosesRemaining, adherencePct, percentComplete, currentPhaseId, perPhase:[{id,taken,planned}]},
  alerts, trace, errors:[] }
```
最長連續中斷 ≥60 天時會有 danger 提示：**不可直接順延**，應呼叫 `assessInterruption`。

- `phasesFromRegimen(tbRegimen, 'min'|'max'|{[phaseId]:months})` → 可直接餵給 `buildSchedule` 的 phases。
- `phasesFromLtbi(regimenId, dosesAlreadyTaken?)`。
- `filterByWeekdays(dates, [1,3,5])`：每日療程中每週 3 次藥物（腎功能不全之 EMB/PZA）的實際服藥日。
- `buildFollowUps({startDate, endDate, embEndDate?, positiveAtBaseline?, conversionDate?, postTreatmentYears?})` → `{ok, events:[{date, type:'lab'|'sputum'|'cxr'|'vision'|'post', label, detail, cite, source}], trace}`（已依日期排序）。

## 7. 中斷評估（活動性結核病）`assessInterruption(input)`

```ts
input = { phase:'intensive'|'continuation', consecutiveDays, cumulativeMissedDays?, dosesTakenInPhase, dosesPlannedInPhase,
          daysTreatedBefore?, initialSmearPositive?, rpoB?:'sensitive'|'resistant'|'not_done', phaseStartDate?, resumeDate? }
output = { ok, classification:'loss_to_follow_up'|'interruption_lt_2_months',
  action:'continue'|'test_then_continue'|'refer_dr'|'reevaluate_retreatment'|'restart', actionLabel,   // ＝臺灣指引結論
  taiwan:{action,label,detail,source:'TW',cite},
  supplementary:{action:'continue'|'restart'|'may_stop', label, detail, note, source:'ATS', cite}|null,   // 補充參考，UI 必須標示
  percentOfPhaseCompleted, remainingDosesInPhase, requiredTests:string[], alerts, trace }
```

## 8. 不良反應

- `assessHepatitis({context?:'tb'|'ltbi', altXuln, astXuln?, baselineXuln?, symptomatic?, totalBilirubin?, severeTbOrInfectious?, severeOrJaundice?})`（數值為正常上限之倍數）→ `{ok, hepatitis:boolean, basis, action:'continue'|'stop_all'|'stop_and_bridge'|'stop', actionLabel, includePza?:boolean, steps:string[], alerts, trace, cite}`
- `assessAdr({type:'uric_acid'|'renal'|'vision'|'rash'|'gi'|'cytopenia'|'neuropathy'|'flu_like'|'hearing', severity?:'mild'|'moderate'|'severe', uricAcid?, arthritis?:'none'|'mild'|'severe', aki?, creatinineRise?})` → `{ok, action:'continue'|'stop_drug'|'stop_all', actionLabel, stopDrugs?:string[], steps, alerts, trace, cite}`
- `rechallengeSchedule({type:'hepatitis'|'rash', patient, startDate, includePza?})` → `{ok, steps:[{dayFrom, dayTo, dateFrom, dateTo, drug|null, doseMg|null, doseLabel, full, lft, frequencyNote}], fullDose:{INH,RMP,EMB,PZA}, endDate, notes, alerts, trace, cite}`（表 5-1／5-2；各步驟不超過依體重計算之足量）
- `intoleranceRegimen`、`TABLE_5_3`（同第 4 節）

## 9. 處方審核

```ts
RxItem = { code: 單方代碼（doseMg 必填）或複方代碼（tablets 必填，0.5 的倍數）, doseMg?, tablets?,
           frequency?: 'daily'|'tiw'|'biw'|'biw_tiw'|'weekly'|'bid'|'bid_tid' }   // 預設 daily（HP-FDC 預設 weekly）

auditTbPrescription(patient, disease, {
  items: RxItem[], phaseId?, monthOfTreatment?, plannedTotalMonths?,
  pyridoxine?: boolean,            // 明確 false 才會檢核「未併用 B6」
  addedDrugs?: string[], poorResponse?: boolean })

auditLtbiPrescription(patient, ltbiCtx, { regimenId, items: RxItem[], plannedDoses?, dot?: boolean })

AuditResult = {
  ok:true, verdict:'pass'|'caution'|'fail', verdictLabel:'符合指引'|'需注意'|'不符合指引',
  findings:[{level:'danger'|'warning'|'info', code, title, detail, expected:string|null, actual:string|null, cite, source}],  // 已依嚴重度排序
  normalized:{[drug]:{mg, mgPerKg, frequency, sources:string[]}},     // 複方展開後各成分
  expected:{...},            // TB：{regimenCode,title,phaseId,phaseLabel,totalMonths,drugs:[{drug,name,role,doseMg,frequency,frequencyLabel,contraindicated}]}
                             // LTBI：{regimenId,name,doses,deadlineDays,frequency,eligible,drugs,fdc}
  recommendation,            // 完整的 recommendTbRegimen / recommendLtbi 結果
  alerts, trace, errors:[] }
```
判定：任一 `danger` → `fail`；否則任一 `warning` → `caution`；否則 `pass`。未指定 `phaseId` 時以 `monthOfTreatment` 推定階段，皆無則取第一階段。`E.normalizeRxItems(items)` 可單獨展開複方。

## 10. 行事曆匯出

```ts
IcsEvent = { title, date, time?:'HH:MM' /*省略＝全天*/, durationMinutes?, description?, location?, uid?,
             rrule?:{freq:'DAILY'|'WEEKLY', count:number, byDay?:Array<'SU'|'MO'|'TU'|'WE'|'TH'|'FR'|'SA'>, interval?},
             exdates?:string[], alarmMinutesBefore?:number|null }
```
- `scheduleToEvents(schedule, {time?='08:00'|null, durationMinutes?, alarmMinutesBefore?=0, discreet?, title?, phaseDetails?:{[phaseId]:string}, extraWeekdayReminders?:[{phaseId?, label, weekdays}]})` → `{ok, events:IcsEvent[], trace}`：每階段一個重複事件（`COUNT`），中斷日以 `EXDATE` 排除。`discreet:true` 時標題固定為「服藥提醒」，內容不含疾病與藥名。
- `followUpsToEvents(followUps|events[], {discreet?, time?, alarmMinutesBefore?})` → `{ok, events, trace}`。
- `buildIcs({events, calendarName?, now?, sequence?, discreet?, prodId?, uidDomain?})` → `{ok, ics:string, filename, eventCount, sequence, discreet, prodId, uidDomain}`（CRLF、75 octets 折行、`VTIMEZONE Asia/Taipei`、`VALARM`、`LAST-MODIFIED`、`SEQUENCE`）。
  - **UID 穩定**：由 `scheduleToEvents`/`followUpsToEvents` 以「系列（預設為排程開始日，可用 `opts.seriesId` 指定）＋階段序號」產生（`event.uidLocal`），與中斷日（EXDATE）無關；重新匯出同一療程時 UID 相同、`SEQUENCE`（預設為匯出時間之遞增值）較大，匯入後**取代原系列**而非重複新增。
  - **隱私模式**：任一事件 `discreet:true`（或 `buildIcs({discreet:true})`）時，`PRODID` 為 `-//Calendar//Reminders//ZH-TW`、UID 網域為 `reminders.local`、預設行事曆名稱「提醒」、檔名 `reminders.ics`；檔案內不含疾病、藥名、檢查名稱或本工具名稱。下載：`new Blob([ics], {type:'text/calendar;charset=utf-8'})`。
- `googleCalendarUrl(IcsEvent)` → `{ok, url, hasExdates}`（Google 範本網址不支援 EXDATE；有排除日期時回傳 ok:false、hasExdates:true，無 url，請用 .ics 匯入）。
- `parseIcs(text)`、`expandEventDates(event)`：解析與展開（測試/預覽用）。

## 典型串接

```js
const rec = E.recommendTbRegimen(patient, disease);
if (rec.ok && !rec.referral) {
  const sched = E.buildSchedule({ startDate, phases: E.phasesFromRegimen(rec, 'min'), interruptions, asOf: today });
  const fu = E.buildFollowUps({ startDate, endDate: sched.endDate, embEndDate: sched.phases[0].endDate, positiveAtBaseline });
  const ev = [...E.scheduleToEvents(sched, { time: '08:00', discreet }).events, ...E.followUpsToEvents(fu, { discreet }).events];
  const { ics } = E.buildIcs({ events: ev });
}
```

## 測試

`npm test`（`node --test tests/`）。`tests/engine/` 含體重分級邊界表、兒童年齡×體重矩陣、複合情境、無效/極端輸入、6000+ 例隨機不變量（不超過最大劑量、禁忌藥不被建議、trace/規則目錄一致、排程劑次、ICS 來回一致、引擎自我審核不得為「不符合」），並確認 `RULES` 中每條規則皆被觸發。


---

## 審查後新增／變更（皆為向下相容之新增欄位，除非另註）

### 處方建議 `recommendTbRegimen`
| 欄位 | 說明 |
|---|---|
| `regimenCode` | **一律由實際可開立之藥物產生**（省略 `role:'omitted'` 者）；階段以 `' / '` 分隔 |
| `referenceCode?` | 表 5-3 原列處方（如 `'2HRQKT/7HRQ'`）；當其中有藥物不可用時，`regimenCode` 與之不同 |
| `incomplete?`, `removedDrugs?:[{drug, phase, why}]` | 指引處方中有不耐／抗藥／禁忌（含孕婦之針劑、prothionamide）／未滿 4 歲 EMB 之藥物，已自處方移除；必伴隨 `expertConsult:true` 與 danger `REGIMEN_INCOMPLETE`。被移除之藥物列 `role:'omitted'`、`omittedReason`、`previousRole` |
| `durationFloor:{months, reasons:[{months, maxMonths?, reason, cite}]}` | 部位（7.9/表 7-1）、HIV（9.3.2）、4.2 之最短療程。Hr-TB 與表 5-3 路徑不足時，最後階段被延長（`phase.extendedForFloor:true`）並有 danger `DURATION_FLOOR` + `expertConsult` |
| `phase.note?` | 再治＋CNS/骨關節/HIV（DST 未知）：說明總療程下限出處及指引未規定 PZA/EMB 期間（警示 `RETREAT_EP_DURATION`） |
| 針劑藥物列 | `cumulativeDoseG:{min,max}`、`maxMonthsWithin120g`、`durationLimited:true`；超過 120 g 有 danger `AG_CUMULATIVE` |
| 兒童 EMB | 第 2 階段起以 15 mg/kg 計；單一階段 >2 個月者有 `after2MonthsDoseMg`。`fdcOptions(patient, drugs, {embMoreThan2Months})` 之補充單方同步 |
| 兒童 | 無法使用 PZA 且為腦膜炎/HIV/嚴重肺外：`referral:true`（`PEDS_NOPZA_NO_REGIMEN`）。再治（DST 未知）依 4.3 輸出全程 HRZ(E) 6–9 個月；開洞/廣泛或第 2 個月培養陽性依 4.2 延長為 9 個月；皆 `expertConsult:true`＋danger `PEDS_CONSULT`（表 8-1 未涵蓋） |
| HIV | ritonavir/cobicistat 增強之 ART（`pi_or_cobi`/`pi_ritonavir`/`drv_cobi`/`evg_cobi`）：仍依 9.3.1 列出 rifabutin 150 mg 處方，但 `expertConsult:true`＋danger `HIV_PI`（表 9-1/9-2 註二不建議 DRV/c、EVG/c 併用 rifabutin；指引內部不一致）。`rpv`/`dor`/`etr`/`bic`：danger `HIV_ART_AGENT`＋`expertConsult`（不自動更換）。兒童 rifabutin 併用增強型 ART：依體重劑量減半＋`individualize` |
| Hr-TB | RMP 敏感性未確認（DST 與分子皆無）時 LFX 為 `optional`＋danger `HR_RMP_UNKNOWN` |
| `disease.intolerant` | 可為陣列或字串（`'HZ'`、`'h, z'`）；含未知代碼或型別錯誤 → `ok:false` |
| 腎功能 `unknown` | warning `RENAL_UNKNOWN`，劑量以正常腎功能計算 |

### 審核 `auditTbPrescription` / `auditLtbiPrescription`
- **RxItem.doseMg＝每次劑量**；`frequency:'bid'` 表示每日 2 次（每日總量＝×2）；`'bid_tid'` 表示所填為每日總量（分次）。由引擎劑量列轉換請用 `E.rxItemFromDose(doseResult)`。
- 每則 finding 皆有 `drug`（藥物代碼或 `null`）與 `product`（複方代碼或 `null`）。
- 新增輸入 `rx.injectableMonths?`（針劑預計使用月數）。新增輸出 `durationChecked:boolean`、`expected.referenceCode`。
- 新 finding 代碼：`INTOLERANT_DRUG_PRESCRIBED`、`RESISTANT_DRUG_PRESCRIBED`、`FQ_BEFORE_RR_EXCLUDED`、`SINGLE_SECOND_LINE_IN_RR`、`DOSE_VERY_HIGH`、`DOSE_SLIGHTLY_LOW`、`TABLE_CONFORMANT_NOTE`（info）、`FREQ_SPLIT`、`FREQ_SHOULD_DIVIDE`、`RMP_FOR_RFB`、`AG_CUMULATIVE`、`DURATION_NOT_CHECKED`（info；未提供 `plannedTotalMonths`）、`RENAL_UNKNOWN`、`EXPERT_CONSULT`、`REC_ALERT_<alertCode>`。
- **審核不比處方建議寬鬆**：相同輸入下處方建議的每一則 danger 警示（已由專屬規則處理者除外）都會以 `REC_ALERT_<code>`（需注意）呈現；`expertConsult` 情境至少為需注意。
- LTBI：未排除活動性結核病＝不符合（`ACTIVE_TB_NOT_EXCLUDED`）；劑量以表 10-5 之 mg/kg 範圍與最大劑量檢核；3HP 之 INH 僅接受計算值上下兩個 50 mg 級距（10.4.3 1-2 之進位規則）；不適用之處方回傳 `expected.ineligibleReasons` 與 `expected.eligibleAlternatives:[{id,name,preferred,doses,drugs}]`、`expected.recommendedIds`。新代碼：`LTBI_DOSE_VERY_HIGH`、`LTBI_DOSE_SLIGHTLY_LOW`、`LTBI_DOSE_INDIVIDUALIZE`、`LTBI_ART_UNSPECIFIED`、`LTBI_FQ_PREG`。`HP-FDC` 未指定頻率時依處方（3HP 每週、1HP 每日）。

### LTBI `recommendLtbi`
- 結果層新增 `referral`（MDR 指標：轉介 TMTC；或無適用處方）、`expertConsult`、`individualize`。
- 每個 regimen 新增 `alerts:[]`、`individualize`、`needsArtSpecification`；每個劑量列新增 `alerts`、`inRange`、`individualize`、`needsCompounding`（calcDose 之警示一律保留並彙整至結果層 `alerts`，附 `regimenIds`）。
- `ctx.isContact`（預設 true；false＝非接觸者，不套用未滿 5 歲 window prophylaxis）；`hiv.cd4 <200` 或 `ctx.hivPoorControl` → 6H/9H 之 `cautions` 提示可考慮 9H（CD4 門檻為本工具提示）。
- ART：個別藥物依表 9-1 判定各處方 `eligible`；僅給類別（`insti`/`nnrti`/`other`）時含 rifamycin 之處方不列為 `preferred`，並有 danger `LTBI_ART_UNSPECIFIED`。
- 3HR 之 `fdc`：成人 Rifinah（≥50 kg `RFN300`×2；30–<50 kg `RFN150`×3）；兒童 4–24 kg 提示 `RH-DT`（顆數取自表 8-3，附說明）。
- 6FQ/9FQ：兒童 LFX/MFX 以較細級距落在 mg/kg 範圍；腎功能不全之 LFX 不改頻率、`individualize:true`＋danger `LTBI_FQ_RENAL`；懷孕/哺乳加 `cautions`＋warning `LTBI_FQ_PREG`（非禁忌）。

### 排程
- `phasesFromRegimen` 之階段多了 `drugs:[{drug,name,doseMg,frequency,frequencyLabel,role,onlyFirstMonths?}]`；`buildSchedule({..., tiwWeekdays?:[1,3,5]})` 於每階段輸出 `drugSchedules:[{drug,name,doseMg,role,frequency,weekdays,dates,administrations}]`。**階段長度＝月數×30 個治療日**，每週 3 次之藥物（如 CCr<30 之 EMB/PZA）只在選定星期服用，不另設劑次目標。`E.drugsDueOn(schedule, date)` → 當日應服藥物。
- `phasesFromLtbi` 之階段帶有 `ltbiRegimenId`、`deadlineDays`、`totalDoses`、`dosesAlreadyTaken`；已服滿回傳 `[]`。`buildSchedule({..., ltbiStartDate?})` 自動進入 LTBI 模式。
- **排程結果新欄位**：`mode:'tb'|'ltbi'`、`valid:boolean`、`ltbi:null | {regimenId, deadlineDays, originalStartDate, deadlineDate, valid, action:'continue'|'restart', slackDays, longestGapDays, needCxr, cxrBeforeResumeDate}`。
  - **LTBI 排程無效／需重啟**：`schedule.valid === false` 且 `schedule.ltbi.valid === false`、`schedule.ltbi.action === 'restart'`，並有 danger `LTBI_SCHEDULE_INVALID`；此時 `scheduleToEvents` 回傳 `ok:false`（`errors[0].code:'LTBI_SCHEDULE_INVALID'`）不匯出提醒。完治期限自**第一個實際服藥日**起算。
  - TB 模式下 `valid:false` 表示連續中斷 ≥60 天（失落），須改走中斷評估。
- `buildFollowUps({schedule?, ...})`：傳入排程時，「治療滿 2/4/5 個月驗痰」「治療後 1–2 個月胸部 X 光」依**實際服藥日數**（第 60/120/150 劑）定位（事件 `anchor:'treatment_days'`，說明含「依實際服藥日數計算」）；抽血仍依開始後第 2、4、8 週（日曆），另於中斷 ≥14 天後恢復服藥之第 2 週加一次（本工具慣例，規則 `SCHED-FU-RESUME-LAB`）。完治後追蹤採曆月/曆年。回傳多了 `mode`、`anchoredToDoses`。
- LTBI 追蹤：`buildFollowUps({startDate, endDate, ltbiRegimenId, lftMonthly?, notCompleted?})` → 每月回診（`type:'visit'`）、6FQ/9FQ 之心電圖（`type:'ecg'`：治療前、1 個月、完成前）、肝炎風險者前 2 個月每月肝功能、未完成者第 12 個月胸部 X 光；不含痰檢查與完治後追蹤。
- `E.addMonths(iso, n)`（曆月）；`addDays`/`diffDays`/`weekday` 對無效輸入回傳 `null`/`NaN`，不丟例外。

### 中斷評估 `assessInterruption`
- `supplementary`（ATS）新增：`verification:'unverified_against_source'`、`notice`（固定文字，同 `E.ATS_NOTICE`）、`reference:{citation, doi, table}`（同 `E.ATS_REFERENCE`）、`requiredTests`（「中斷 ≥14 天驗痰」為 ATS 之分界，已自臺灣結論之 `requiredTests` 移出）。`action` 永遠是臺灣指引之結論。
- 中斷 ≥60 天且先前治療 <4 週：danger `INT_LTFU_EARLY`。

### 引用（cite）
- 非臺灣指引之引用帶有 `cite.external:true` 與 `cite.label`（如 `'ATS/CDC/IDSA 2016（非臺灣指引）'`）；ATS 另有 `cite.verification:'unverified_against_source'`。UI 請勿加上「指引」前綴。`RULES` 中 ATS 規則之 `cite.ref` 亦載明未逐字對照原文。

### 其他
- `assessHepatitis({context:'ltbi'})`：AST 明顯升高而 ALT 未達標時 `astWarning:true`＋warning `LTBI_AST_ELEVATED`。
- `infantContactPlan`：未接種 BCG、滿 8 週 TST <5 mm → 步驟含儘早接種 BCG。
- `intoleranceRegimen()` / `(null)` 回傳 `found:false`，不丟例外；所有匯出函式皆經錯誤型別輸入測試。

### 成人 levofloxacin（活動性結核病）
預設 750 mg/日（6.2.1 通常劑量）；體重 <50 kg 為 500 mg；>100 kg 為 1000 mg。每次皆附 info 警示 `LFX_DOSE_NOTE`（引述 6.2.1 與表 6-3 並說明兩者不完全一致、醫師可調整）。審核：500–1000 mg 且落在 7.5–10 mg/kg，或 750 mg 且 ≤15 mg/kg → 符合（附說明）。

---

## 第二輪審查後新增／變更

### 來源 `source` 新值 `'TOOL'`
`source` 現為 `'TW'|'ATS'|'WHO'|'TOOL'`。`'TOOL'`＝**本工具慣例**（指引未規定之運算、分級或安全門檻），其 `cite.tool:true`、`cite.label:'本工具慣例'`（`cite.chapter/ref` 僅為相關背景出處，UI 請勿顯示為指引出處）。`E.SOURCE_LABEL`。屬此類之規則：`SCHED-FU-RESUME-LAB`、`ICS-EVENTS`、`ICS-DISCREET`、`AUD-VERDICT`、`AUD-REC-ALERT`、`AUD-NORMALIZE`、`AUD-DOSE-VERYHIGH`、`AUD-DOSE-SLIGHTLY-LOW`、`AUD-DURATION-UNCHECKED`、`AUD-DUPLICATE-CLASS`、`AUD-RENAL-UNKNOWN`、`TB-DURATION-FLOOR`、`TB-REGIMEN-INCOMPLETE`、`TB-REGIMEN-INSUFFICIENT`、`DOSE-EXTREME-WEIGHT`、`DOSE-OUT-OF-RANGE`、`FDC-BAND-OUTRANGE`、`LTBI-IGRA-NEG-INPUT`。

### `recommendTbRegimen` 欄位總表（含先前未列者）
| 欄位 | 型別 | 說明 |
|---|---|---|
| `referenceCode` | string? | 指引原列處方（表 5-3 之列；或被移除藥物前之代碼） |
| `incomplete` / `removedDrugs` | boolean? / `[{drug, phase, why}]` | 有核心藥物因不耐／抗藥／禁忌被移除 |
| `insufficientReason` | string? | 移除後不足（見下）而改為 `referral:true` 之原因 |
| `durationFloor` | `{months, reasons[]}` | 最短療程下限及其出處 |
| `totalMonths` | `{min,max}` | 再治＋CNS/骨關節/HIV 時為下限覆寫值（含 `pending` 階段） |
| `phase.extendedForFloor` | boolean? | 該階段因療程下限被延長 |
| `phase.pending` | boolean? | **處方未定之階段**（`drugs:[]`；label「其後：依藥敏結果與專家建議」）；審核此階段回報 `PHASE_NOT_DEFINED` |
| `phase.note` | string? | 階段說明 |
| `phase.limitedDrugs` | `[{drug, maxMonths, reason}]`? | 僅於階段前段使用之藥物（針劑） |
| `phase.embCtx` | object? | 內部用（兒童 EMB >2 個月） |
| 藥物列 `role` | `'core'|'optional'|'omitted'|'choice'` | |
| 藥物列 `omittedReason` / `previousRole` | string? | 被移除之原因與原角色 |
| 藥物列 `replaced` | `'RMP'`? | 因增強型 ART 由 RMP 改為 rifabutin |
| 藥物列 `onlyFirstMonths` / `tableMonths` | number? | 僅前 N 個月使用；`tableMonths` 為表列原月數（因 120 g 上限而縮短時） |
| 藥物列 `cumulativeDoseG` / `maxMonthsWithin120g` / `durationLimited` | 針劑 | 累積劑量與上限 |
| 藥物列 `after2MonthsDoseMg` | number? | 兒童 EMB 第 3 個月起之劑量 |
| `patient.hiv.boosted` | boolean | `normalizePatient` 產生：ritonavir/cobicistat 增強之 ART |

- `regimenCode` 語法：`[S≤4]` 表示該藥僅使用至多 4 個月；`（依藥敏與專家建議）` 表示待定階段；`+(Q/AG/T)` 為擇一藥物組。
- **移除後不足即不輸出處方（本工具安全慣例，`E.MIN_CORE_DRUGS = {firstPhase:3, laterPhase:2}`）**：移除不可用藥物後第一階段核心藥物 <3 種或後續階段 <2 種；或表 5-3 之列含不可用藥物（無法照表使用，例：孕婦之 K/T）→ `referral:true`、`phases:[]`、保留 `referenceCode`、`removedDrugs`、danger `REGIMEN_NOT_APPLICABLE`。
- **不在基礎處方內之不耐不改變處方**：如成人僅註記 `'B'`、兒童腦膜炎註記 `'E'` → 維持原處方並附 info `INTOLERANCE_NOT_IN_REGIMEN`。
- **EMB/PZA 抗藥**（INH、RMP 未抗藥）比照表 5-3（warning `FIRST_LINE_RESISTANCE`、`expertConsult`）；兒童之 E/Z 由表 8-1 處理（E：處方不含 EMB＋`PEDS_NO_EMB`）。
- **增強型 ART**：所有路徑皆不以 RMP 為處方藥——表 5-3 路徑將 R 視為不可用（取 rifabutin 之列），其餘路徑以 rifabutin（原劑量 1/2）取代，並有 danger `HIV_PI`＋`expertConsult`；無對應之列時 `referral`。
- **類固醇**（`adjuncts` 之 `id:'steroid'`）由共用流程依部位產生，所有輸出處方之類別皆有。
- **pyridoxine**：含 prothionamide（成人 100 mg/day；兒童 1–2 mg/kg/day）或 cycloserine（每 250 mg 補 50 mg）時列出對應劑量；新條件 `conditions.uremia`；`epilepsy` 列入 INH 之補充理由。
- 哺乳＋處方含 FQ：warning `BREASTFEEDING_FQ`。兒童腎功能不全之 LFX：`individualize`＋`PEDS_RENAL`。
- `DoseResult.frequency` 新值 `'bid_qid'`（兒童 PAS）；兒童 prothionamide 為 `'bid_tid'`。
- **錠數表示**：僅 INH 100 mg 以半顆表示（指引 10.4.3 1-2 明載）；其餘藥物非整顆劑量 → `tablets:null`、`needsCompounding:true`，說明「依現有劑型由藥師調劑」。
- rifabutin 併用增強型 ART：一律為依體重劑量之 1/2（成人 ≤30 kg 75 mg、31–45 kg 112.5 mg、≥46 kg 150 mg；非 150 mg 整數倍時 `individualize:true`、`tablets:null`、warning `RFB_PI_LOWWT`）。
- `fdcDose`：兒童可溶錠體重落在分級之間（7.x、11.x、15.x、24.x kg）→ `individualize:true`、`bandGap:true`、warning `FDC_BAND_GAP`；AKT ≥71 kg 之 5 錠使成分超過單方最大劑量 → `FDC_BAND_OUTRANGE` 升為 warning 並於 `notes` 明述。

### 審核
- 回傳新增 `verdictQualifier:string|null`（TB：`'療程長度未檢核'`／`'處方組成未能檢核（需專家/TMTC）'`；LTBI：`'療程劑次未檢核'`）——**UI 請顯示於判定旁**；LTBI 另有 `dosesChecked`。
- TB 新 finding：`DUPLICATE_CLASS`（danger：兩種 rifamycin／FQ／針劑，含複方成分）、`DUPLICATE_SOURCE`（warning：同一藥物多來源，已加總檢核）、`MISSING_CHOICE_DRUG`（danger）、`MULTIPLE_CHOICE_DRUGS`（warning）、`INSUFFICIENT_DR_REGIMEN`（danger：RR/MDR 未知抗藥之藥物 <4 種）、`DR_AUDIT_SCOPE`（info：抗藥性處方之設計屬 TMTC，本工具僅做基本檢核）、`PHASE_NOT_DEFINED`、`EMB_AFTER_2_MONTHS`、`BREASTFEEDING_FQ`、`FDC_BAND_GAP`；`AG_CUMULATIVE` 超過 120 g 為 danger。
- 二線藥：prothionamide／cycloserine 500–750 mg、PAS 8–12 g/day 之「通常」每日劑量視為符合並附 `TABLE_CONFORMANT_NOTE`。
- LTBI：**每一項處方藥物皆被檢核**——6FQ/9FQ 之合併藥物（EMB/PTO/CS）依第六/八章劑量、腎功能頻率、年齡與禁忌；非此處方之藥物為 danger `LTBI_EXTRA`；無法評估者為 warning `ITEM_NOT_CHECKED`；合併藥物超過一種為 `LTBI_FQ_COMPANION`；未提供劑次為 info `DOSES_NOT_CHECKED`；成人 30–<50 kg 之 INH 200–300 mg／RMP 450 mg 若高於表 10-5 之 mg/kg 為 warning `LTBI_DOSE_HIGH`（說明僅符合表 6-1 錠數慣例）。處方端之 warning（低體重、腎功能不明、交互作用、TNF）以 `REC_ALERT_<code>` 呈現。

### LTBI
- `ltbiSwitch`：依 `ctx.indexDst` 判定原處方是否倚賴指標個案抗藥之藥物（是 → 新處方為完整療程）；新處方倚賴抗藥藥物、或 `indexResistantToOriginal:true` 而新舊處方含相同藥物且未提供 `ctx.indexDst` → `ok:false`（`INELIGIBLE_TARGET`）。
- `ltbiResume`：可傳 `patient`/`ctx` → `regimenCheck:{eligible,reasons,cautions,eligibleAlternatives}`（不適用時 danger `LTBI_REGIMEN_INELIGIBLE`）；`plausibilityChecked:boolean`（未提供 `lastDoseDate` 時為 false，不做劑次/日期合理性檢核）。
- `infantContactPlan`：`bcgVaccinated` 必填，否則 `ok:false`、`needsInput:['bcgVaccinated']`。
- `buildSchedule`：`phasesFromLtbi(id, dosesAlreadyTaken>0)` 時必須提供 `ltbiStartDate`（原始第一次服藥日），否則 `ok:false`（`errors[0].field:'ltbiStartDate'`、`code:'NEEDS_INPUT'`）。
- 6FQ/9FQ 於腎功能不全：`drugs[0]` 改為 moxifloxacin（`primaryFq:'MFX'`，不需因腎功能調整），`altDrug` 為需個別化之 LFX；regimen 本身不標示 `individualize`。兒童 FQ 需調劑者 `individualize:true`。結果層 alerts 中由藥物產生者帶有 `regimenIds` 與 `drug`。

### 排程／行事曆
- `scheduleToEvents`：TB 排程 `valid:false`（連續中斷 ≥60 天）時回傳 `ok:false`（`TB_SCHEDULE_INVALID`）。每階段另依 `drugSchedules` 自動產生「每週 3 次藥物」「限期藥物」之提醒（事件 `scope:'phase'|'drug'|'extra'`）；`extraWeekdayReminders` 仍可使用。
- `buildFollowUps({schedule})`：每月驗痰與每月視力檢查亦依實際服藥日數（每 30 個治療日）定位，不落在中斷期間。

### 其他
- `assessHepatitis`：治療前肝功能異常且 bilirubin >3 → `bilirubinCaution:true`＋danger `HEP_BILI_ABN_BASE`（`source:'TOOL'`；未改變圖 5-1 之判定）。
- `assessAdr({type:'vision', severity:'severe'})`：後續建議改為依實際停用之藥物查表 5-3 並注意藥物種類不足。
- `assessInterruption`：`INT_RESISTANCE` 改為任何中斷皆提示（依 4.1，trace `INT-TW-RESISTANCE-NOTE`），不再使用 14 天門檻。

## 第三輪審查後新增／變更（結構性不變量 I1–I4）

所有變更皆為**新增欄位或更嚴格之行為**；既有欄位未更名／移除。行為改變處以 ⚠ 標示。

### I1 不含 rifamycin 之處方（`regimen.js` `finalize()`）
- 凡任一已定義階段之必要藥物不含 RMP/rifabutin，僅當其為**表 5-3 原列**（`category:'intolerance'`、`tableRow:true`、未經移除藥物）時才輸出劑量；否則 `referral:true`、`phases:[]`、danger `REGIMEN_NOT_APPLICABLE`。
- 必要之「擇一」藥物組無任何可用選項 → 同樣轉介，並設 `noChoiceAvailable:true`。
- ⚠ **Hr-TB 另有一線藥不可使用**（R/E/Z 不耐或 EMB/PZA 抗藥；或併用增強型 ART 且 rifabutin 不可用）：不再輸出 6 個月 (H)REZ+LFX，改走表 5-3 多藥列（HR、HE、HZ、HEZ；9–18 個月），alert `HR_TABLE53`，規則 `TB-HR-TABLE53`。RMP 敏感性未確認時，該列之 FQ 帶 `gatedBy:'HR_RMP_UNKNOWN'`。
- 新增欄位：`regimen.tableRow`、`regimen.noChoiceAvailable`；Hr-TB 之 `title`/`summary` 於處方與標準 6REZQ 不同時會反映實際處方。

### I2 排程守門（`schedule.js` `phasesFromRegimen` / `buildSchedule`；`ics.js` `scheduleToEvents`）
- `regimen.scheduling = { schedulable, requiresChoice:[{phaseId, choiceId, mandatory, label, options:[{drug, gatedBy}]}], optionalDrugs:[{phaseId, drug, gatedBy}], gatedDrugs:[{phaseId, drug, role, gatedBy}], pendingPhases:[phaseId], requiresExpertConfirmation:[alertCode] }`
- 藥物列／擇一選項新增 `gatedBy`（帶危險等級警示之藥物，如 `HR_RMP_UNKNOWN`、`PEDS_AG_RENAL`）；擇一組新增 `id`（如 `'fourth_drug'`）、`mandatory`、`months`；擇一選項新增 `onlyFirstMonths`、`cumulativeDoseG`。
- ⚠ `phasesFromRegimen(regimen, durationChoice='min', selection?)`：**預設只排入必要（core）藥物**。
  - `selection = { optional?: string[] | {[phaseId]: string[]}, choices?: {[choiceId 或 phaseId]: drugCode}, acknowledgedAlerts?: string[], confirmedByExpert?: boolean }`
  - 選擇性藥物須列於 `selection.optional`；擇一藥物須以 `selection.choices` 指定；帶 `gatedBy` 之藥物須於 `acknowledgedAlerts` 列出其警示代碼（或 `confirmedByExpert:true`）。
  - 回傳值仍為陣列，另帶屬性 `ok`、`errors[]`、`excluded[{phaseId, drug?, reason:'optional_not_selected'|'gated'|'pending_phase', message}]`、`partial`、`blocked`、`trace`。
  - 不可排程時回傳**空陣列**且 `ok:false`，`errors[].code` 為 `REGIMEN_NOT_SCHEDULABLE`（轉介/無處方）｜`CHOICE_REQUIRED`（含 `choiceId`、`options`）｜`INVALID_CHOICE`｜`DRUG_GATED`（含 `gatedBy`）｜`REQUIRES_EXPERT_CONFIRMATION`｜`DRUG_NOT_SCHEDULABLE`｜`INVALID_INPUT`。
  - 待定（`pending`）階段**永不排入**；`partial:true`。
- `buildSchedule` 新增輸入 `regimen`、`durationChoice`、`selection`（未給 `phases` 時自動呼叫 `phasesFromRegimen`）。守門失敗時 `ok:false`、`blocked:true`、`errors` 同上、`alerts[0].code === 'NOT_SCHEDULABLE'`。
- `buildSchedule` 輸出新增 `partial`、`endUndefined`、`excluded`；`endUndefined:true` 時 `alerts` 含 warning `SCHEDULE_END_UNDEFINED`（`endDate` 並非完治日）。
- ⚠ `buildFollowUps({schedule})`：`schedule.endUndefined` 時**不產生**「完治時驗痰／胸部 X 光」與「完治後」追蹤，改於 `endDate` 加一筆 `type:'visit'`「回診決定後續處方」，回傳 `endUndefined:true` 與 alert `FOLLOWUP_END_UNDEFINED`。（亦可直接傳 `endUndefined:true`。）
- `scheduleToEvents` 輸出新增 `endUndefined`、`alerts`；`endUndefined` 時加一筆 `scope:'extra'` 之回診提醒。
- 規則：`SCHED-GATE`、`SCHED-PENDING`（TOOL）。

### I3 審核不得比處方建議寬鬆（`audit.js`）
- 引擎自己的建議（任一階段 × 任一擇一選項）審核結果不會是「不符合」（fuzz 驗證）。
- 針劑累積劑量以擇一組之使用期間（`onlyFirstMonths`/`months`）估算。
- ⚠ `FDC_BAND_NOTE` 之等級與 `fdcDose().alerts` 之 `FDC_BAND_OUTRANGE` 一致（成分高於單方最大劑量時為 warning → 「需注意」，例如 AKT-4 ×5、Rifater ×5）。
- ⚠ 需轉介之情境（非 RR/MDR）：有效藥物數不足 `MIN_CORE_DRUGS`（第一階段 3、後續 2；兒童結核性腦膜炎加強期 4）→ danger `INSUFFICIENT_REGIMEN`（規則 `AUD-REFERRAL-MIN-DRUGS`，TOOL）。
- ⚠ RR/MDR 審核：未證實敏感之 INH 與病人無法使用之藥物不計入有效藥物。
- ⚠ 未提供 `phaseId` 亦未提供 `monthOfTreatment`（多階段處方）：`phaseAssumed:true`、info `PHASE_NOT_SPECIFIED`、`verdictQualifier` 含「治療階段未指定，以加強期（第一階段）審核」。`verdictQualifier` 可能為以「；」串接之多項。
- Hr-TB 成人 INH 10–15 mg/kg：warning `HIGH_DOSE_INH_HR`（12.3.1），不以超過最大劑量論。
- ⚠ LTBI：rifapentine 非分級劑量、3HP 之 INH 高於最接近之 50 mg → danger `LTBI_DOSE_VERY_HIGH`；腎功能不全之 LFX 先檢核最大劑量／明顯過量再標示需個別化。
- ⚠ LTBI 處方對病人不適用時：僅回報 `LTBI_INELIGIBLE`（原因與 `expected.eligibleAlternatives`）及各項 `ITEM_NOT_CHECKED`，**不再**輸出以其他處方劑量比對之劑量／頻率發現。
- 每個 finding 新增 `ruleId`（`FINDING_RULE[code]`，無對應規則時為 null）；`finding.source === RULES[ruleId].source`。規則為本工具慣例（TOOL）時 `cite` 為規則之 cite（`tool:true`、`label:'本工具慣例'`），原指引出處保留於 `guidelineCite`。匯出 `FINDING_RULE`。

### I4 腎功能／年齡規則適用於所有年齡（`dosing.js` `calcDose()`）
- 匯出 `RENAL_ADJUSTED = ['EMB','PZA','SM','KM','AMK','LFX','CS','RFB','PAS']`。
- ⚠ 兒童 CCr <30／透析：針劑（SM/KM/AMK）`frequency:'biw_tiw'`、`individualize:true`、danger `PEDS_AG_RENAL`；cycloserine danger `PEDS_RENAL`；其餘 `RENAL_ADJUSTED` 藥物 warning `PEDS_RENAL`（共同後處理，規則 `DOSE-PEDS-RENAL`）。

### 其他
- `checkDoseAgainstRange`：CCr <30 時 TBN 500–750 mg、PAS 8–12 g 視為符合；成人體重 <50 kg 開立 LFX >750 mg → `very_high`。
- pyridoxine `strength` 新增 `'recommended'`（prothionamide、糖尿病、尿毒症、癲癇、酗酒、營養不良；6.2.3 2-5、6.1.1 4-2）；`'should'` 為孕婦、腎功能不全、cycloserine。
- `fdcOptions[].complements` 一律取自同階段之藥物列。
- 來源改標為 TOOL：`SCHED-INTERRUPTION`、`SCHED-DRUG-DAYS`、`DOSE-LFX`、`LTBI-HIV-9H`、`TB-EMB-VISION-RISK`、`TB-OCP`、`FDC-UNSUIT-RENAL`、`TB-PEDS-RETREAT`、`TB-DST-TABLE53`、`DOSE-ADULT-LOWWT`。
- 強健性：所有查表改用無原型表與 `lookup()`；無效輸入於訊息中顯示為「（無效輸入）」；手工組裝之排程／事件結構不合法時回傳 `ok:false` 或空陣列，不丟例外。`escapeIcsText`/`foldIcsLine` 對非字串回傳空字串。

## 第四輪審查後新增／變更（I2′、I3′、I4′）

⚠ 表示行為改變；其餘為新增欄位。

### I2′ 排程（`schedule.js` `phasesFromRegimen`；`regimen.js` `finalize()`）
- ⚠ **通則**：處方帶有**任何危險等級（danger）警示** → 未逐項確認不可排程。`regimen.scheduling.requiresAcknowledgement: string[]` 為須確認之警示代碼；以 `selection.acknowledgedAlerts`（須涵蓋每一項）或 `selection.confirmedByExpert:true` 確認。唯一例外：警示完全出自本工具已排除（禁忌／省略、無劑量）之藥物列。
  - 失敗時 `errors[0] = { code:'DANGER_ALERT_UNACKNOWLEDGED'（含不完整處方時為 'REQUIRES_EXPERT_CONFIRMATION'）, alertCodes:[…], message }`；回傳陣列另帶 `requiresAcknowledgement`。成功時帶 `acknowledgedAlerts`；`buildSchedule` 輸出亦有 `acknowledgedAlerts`。
  - 例：HIV_ART_AGENT（RMP 併 RPV/DOR/BIC）、HIV_PI（rifabutin 併 DRV/c）、HR_EXTRA、RETREAT_MOLECULAR、FAILURE、PEDS_CONSULT、DURATION_FLOOR、AG_CUMULATIVE、PEDS_RENAL、PEDS_AG_RENAL、HR_RMP_UNKNOWN 皆須確認。
- 擇一藥物組一律有穩定之 `id`（如 `'fourth_drug'`；無者為 `'<phaseId>_choice<n>'`）；`CHOICE_REQUIRED` 錯誤帶 `choiceId` 與 `phaseId`；`selection.choices` 可用 choiceId 或 phaseId 為鍵。
- `excluded[]`：受限之選擇性藥物 `reason:'gated'`、`gatedBy:<警示代碼>`、`optional:true`。
- **給藥方式之重現**：`phases[].drugSchedules[]` 與 `drugsDueOn()` 新增 `perDose`、`timesPerDay`（每次劑量×每日 2 次者為 2；每日總量分次者為 null 且 `divided:true`；其餘 1）、`dailyTotalMg`、`dosingFrequency`（建議端之原始頻率，如 `'bid'`、`'tiw'`、`'biw_tiw'`）、`doseText`。`doseMg` 維持為每次給藥劑量（`perDose`）或每日總量（`divided`）。
  - `doseText`：`'300 mg'`｜`'每次 125 mg，每日 2 次（每日共 250 mg）'`｜`'每日共 500 mg（分 2 次服用）'`｜`'每次 1200 mg，每週 3 次'`。`scheduleToEvents` 之事件說明以 `<藥名> <doseText>` 呈現。
  - 手工組裝之階段請於藥物列傳入 `perDose`、`frequency`。
- **血液透析（4.7）**：`regimen.scheduling.hemodialysis`；`buildSchedule` 新增輸入 `hemodialysis?: boolean`、`dialysisWeekdays?: number[]`（0＝週日），輸出 `dialysis: {hemodialysis:true, weekdays|null, note} | null` 與 info alert `DIALYSIS_TIMING`。`scheduleToEvents`：有透析日 → 各階段加一筆 `scope:'extra'`「透析日——今日的藥請於透析後服用」；無 → 每則用藥提醒之說明加註。
- ⚠ 「回診決定後續處方」只由 `buildFollowUps` 產生一次；`scheduleToEvents` 不再產生該事件（仍回傳 `endUndefined` 與 alert）。
- **所有 alert 皆帶 `ruleId`**（存在於 `RULES`）：`alert()` 依匯出之 `ALERT_RULE[code]` 帶入。`failure()` 之 `INVALID_INPUT` → `GEN-INVALID-INPUT`（`source:'TOOL'`，且 `trace` 含該規則）。`NOT_SCHEDULABLE` → `SCHED-GATE`；`SCHEDULE_END_UNDEFINED`／`FOLLOWUP_END_UNDEFINED` → `SCHED-PENDING`（各處 `source:'TOOL'` 一致）。新增規則分類 `RULE_DOMAINS.general`。
- 同代碼而等級或內容不同之藥物層級警示不再因去重而遺失（例如 EMB 之 warning `PEDS_RENAL` 與 LFX 之 danger `PEDS_RENAL` 並存）。

### I3′ 審核依「病人與處方之事實」（`audit.js`，位於路徑分支之前）
- ⚠ `FQ_BEFORE_RR_EXCLUDED`（danger）：INH 抗藥且 RMP 未確認敏感而開立 FQ —— 任何建議路徑皆觸發。
- ⚠ `RMP_WITH_PI`／`RMP_ART_CONTRA`（danger，規則 `AUD-RMP-ART`）：rifampin 併 ritonavir/cobicistat 增強之 ART，或表 9-1 列為不能／不建議者（RPV、DOR、ETR、BIC、EVG/c、DRV/c）—— 與建議處方是否含 rifamycin 無關。
- ⚠ 建議處方中帶 `gatedBy` 之必要藥物未開立：不再是 `MISSING_DRUG`，改為 warning `DRUG_PENDING_GATE`（規則 `AUD-GATED-PENDING`）。
- ⚠ RR/MDR 有效藥物計數：僅計藥敏證實敏感者，或未知抗藥之 Group A/B（FQ、LZD、CS）；INH/EMB/PZA 與 Group C 須有藥敏證實。`INSUFFICIENT_DR_REGIMEN` 之 `detail`/`actual` 列出計入與未計入之藥物。
- ⚠ cycloserine 於 CCr <30：高於「每日 250 mg 或每次 500 mg 每週 3 次」→ `DOSE_OVER_MAX`（`checkDoseAgainstRange` 回傳 `over_max`、`maxMg` 250/500、`renalRule`、`note`）。
- ⚠ rifabutin 達體重分級劑量之 2 倍 → `very_high`（`bandDoubled:true`）。
- PAS 於 CCr <30／透析：`NOT_RECOMMENDED_RENAL`（danger，規則 `DOSE-PAS-RENAL`）；`calcDose('PAS')` 之 `PAS_RENAL` 升為 danger，並設 `notRecommendedRenal:true`。
- `RENAL_INDIVIDUALIZE`（warning）：指引未提供該族群腎功能調整之藥物（兒童之 LFX、CS、針劑）—— 間歇給藥不再被稱為 `FREQ_MISMATCH`。
- LTBI：`LTBI_LFX_RENAL`（warning）；`auditLtbiPrescription` 輸出新增 `individualized`，`verdictQualifier` 可含「個別化劑量，未能完整檢核」。
- PAS 之 `'bid_qid'` 頻率於審核視為符合。

### I4′ 腎功能原則（`dosing.js`）
- ⚠ 兒童 CCr <30／透析：LFX、CS、針劑、PAS 為 danger＋`individualize`（故依 I2′ 須確認才可排程）；EMB、PZA（每週 3 次）與 rifabutin（減半）已依原則調整，為 warning。
- ⚠ LTBI 之 LFX、成人 CCr <30：`frequency:'tiw'`、750 mg（`maxMg` 1000、`renalRangeMg:[750,1000]`、`individualize:true`、danger `LTBI_FQ_RENAL`，註明表 10-5 之每日劑次無法照表套用）；MFX 仍為主要選項。審核：每週 3 次 750–1000 mg → 需注意；每日給藥且劑量在範圍內 → 需注意；低於範圍或超過最大劑量 → 不符合。

### 其他
- ⚠ 兒童 EMB 使用超過 2 個月：取 15–17.5 mg/kg 之整顆，否則為不低於 15 mg/kg 之最小 50 mg（<25 kg 為 25 mg）級距（30 kg → 450 mg；55 kg → 850 mg）；新增 `rangeAfter2Months`。
- ⚠ 成人 prothionamide 預設：≥50 kg 750 mg、<50 kg 500 mg（6.2.3 2-1 之通常劑量；`usualDoseMg:[500,750]`，notes 顯示 mg/kg）。
- `HR_EXTRA` 文字加註「未經專家確認前，本工具不允許將其排入行事曆」。
- 新規則：`GEN-INVALID-INPUT`、`DOSE-PAS-RENAL`、`LTBI-NO-REGIMEN`、`AUD-RMP-ART`、`AUD-GATED-PENDING`。匯出新增 `ALERT_RULE`。

### ART × rifamycin（第四輪決定）：建議端不列其審核會判為不符合之組合（`regimen.js` `boostedSwap()`／`finalize()`／`hivContext()`）
依表 9-1、表 9-2（含註）與 9.3.1；於所有路徑（標準、Hr-TB、表 5-3、兒童、再治）之共同收尾步驟套用。

| `hiv.art` | rifampin（表 9-1） | rifabutin（表 9-1） | 建議端行為 |
|---|---|---|---|
| `none`、`efv` | —／表未列 | — | RMP（`efv`：warning `HIV_ART_AGENT`，表未列） |
| `dtg`、`ral` | 可，ART 加倍（DTG 50 mg BID、RAL 800 mg BID） | 不需調整 | RMP＋warning `HIV_INSTI`（引表 9-2） |
| `rpv` | 不能併用 | RPV 調整至 50 mg QD | **rifabutin**（原體重分級劑量）＋`expertConsult`＋warning `HIV_ART_AGENT` |
| `dor` | 不能併用 | DOR 增至 100 mg 每日 2 次；rifabutin 不需改變 | 同上 |
| `etr` | 不建議併用 | 可維持 rifabutin 300 mg QD（合併 DRV/r 時不應選用） | 同上 |
| `pi_ritonavir` | 不建議 | 9.3.1：rifabutin 減為 1/2（150 mg QD）；表 9-1 註一：此類 ART 已不推薦 | rifabutin 半量＋danger `HIV_PI` |
| `pi_or_cobi`（未細分） | 不建議 | 視藥物而異 | rifabutin 半量＋danger `HIV_PI`＋danger `HIV_ART_UNSPECIFIED` |
| `bic`、`drv_cobi`、`evg_cobi` | 不建議／不能 | 不建議同時使用（表 9-1、表 9-2 註二） | ⚠ **不輸出處方**：`referral:true`、`artReviewRequired:true`、`phases:[]`、danger `HIV_ART_NO_RIFAMYCIN`（規則 `TB-HIV-ART-NO-RIFAMYCIN`）；`referenceCode` 為未受限時之指引處方 |
| `insti`、`nnrti`、`other`（僅類別） | 視藥物而異 | 視藥物而異 | RMP＋danger `HIV_ART_UNSPECIFIED`（須指定藥物；依 I2′ 未確認不可排程） |

- 本身即不含 rifamycin 之處方（如 R、B 皆不耐之表 5-3 列）不受上表影響。ART 不可併用 rifampin 且 rifabutin 不耐／抗藥 → 表 5-3「無法使用 B」列。
- 新欄位：`regimen.rifamycinSwappedForArt`、`regimen.artNoRifamycin`、`regimen.artReviewRequired`；被取代之藥物列帶 `replaced:'RMP'` 與 `roleNote`。
- ⚠ `HIV_ART_AGENT` 不再為 danger（建議端已不列 rifampin）；`insti`／`nnrti`／`other` 之 `HIV_INSTI`／`HIV_ART_OTHER` 改為 `HIV_ART_UNSPECIFIED`（danger）。
- 審核新增 `RFB_ART_CONTRA`（danger）：rifabutin 併 BIC／DRV/c／EVG/c。
- 不變量（fuzz，無例外）：引擎自己的建議（各階段 × 各未受限之擇一選項）審核結果絕不為「不符合」。

## 第五輪審查後新增／變更

### F1 閘門分類（`regimen.js` `finalize()`；`schedule.js` `phasesFromRegimen()`）
藥物列／擇一選項之 `gatedBy` 另帶 `gateKind`：

| 類別 | `gateKind` | 意義 | 解除方式 | 目前之警示代碼 |
|---|---|---|---|---|
| (a) 提醒性質之危險警示 | `'acknowledge'` | 指引未提供此族群之調整／需專家個別化；藥物可用但須確認已閱讀並處理 | `selection.acknowledgedAlerts`（逐項）或 `confirmedByExpert` | `PEDS_AG_RENAL`（兒童腎功能不全之 SM/KM/AMK）、`PEDS_RENAL`（兒童腎功能不全之 LFX、cycloserine）、`PAS_RENAL`（PAS 於嚴重腎功能不全；目前無建議處方含 PAS）——由 `finalize()` 自動取自藥物列之 danger 警示 |
| (b) 有臨床前提之禁止 | `'precondition'`（另有 `gatePrecondition`） | 前提未滿足前不得使用該藥 | **僅能於輸入中滿足前提**；確認警示、`selection.optional`、`confirmedByExpert` 皆不能解除 | `HR_RMP_UNKNOWN`：INH 抗藥而 RMP 敏感性未確認時之 fluoroquinolone（Hr-TB 路徑與表 5-3 路徑相同）；前提 `rmp_susceptibility_documented`＝`dst.rmp:'S'` 或 `rmpMolecular:'sensitive'` |

（禁忌而不給藥者——`AG_CONTRAINDICATED`、`TBN_PREG`、`CS_CONTRA`——不屬閘門：該藥已自處方排除，其警示亦不需確認。）

- ⚠ (b) 類藥物一律不排入：`phasesFromRegimen` 回傳 `partial:true`、`pendingDrugs:[{phaseId, drug, name, gatedBy, precondition}]`、`excluded[].reason:'precondition'`；其餘藥物於確認後可排程。
- `buildSchedule` 輸出新增 `pendingDrugs`、`pendingPhases`；有待加入之藥物時 `partial`/`endUndefined` 為 true（療程自加入 FQ 後重新計算），alert `SCHEDULE_DRUG_PENDING`（title「fluoroquinolone 待排除 RMP 抗藥後加入」）。`SCHEDULE_END_UNDEFINED` 僅於有待定階段時出現。
- 處方建議：`regimen.pendingDrugs`、`regimen.scheduling.pendingDrugs`；`summary` 加註「fluoroquinolone 待排除 RMP 抗藥後加入」；`scheduling.gatedDrugs[].gateKind`。
- 不變量（fuzz）：任何選擇（逐項確認、專家確認、全部選擇性藥物、任一擇一選項）下，「已排入行事曆之處方」審核結果絕不為「不符合」。

### F9 需專家討論之處方亦須確認；錯誤訊息不含程式欄位
- ⚠ `regimen.expertConsult === true`，或輸出之藥物含 `individualize:true` → `scheduling.requiresAcknowledgement` 加入 `'EXPERT_CONSULT_REQUIRED'`（例：RPV/DOR/ETR 改 rifabutin 之處方、表 5-3 處方、成人體重 <30 kg）。
- ⚠ 所有排程守門之 `errors[].message` 僅含使用者可讀之 zh-TW 文字（不含 `selection.…`、警示代碼）；程式欄位在 `errors[].field`，警示代碼在 `alertCodes`，對應標題在 `alertTitles`。

### F2 併用藥物之交互作用帶入審核（`audit.js` `comedicationFindings()`，TB 與 LTBI 共用；規則 `AUD-COMEDICATION`）
依「病人＋所開之 rifamycin（RMP／rifabutin／rifapentine）」之事實產生：
- `ART_DOSE_ADJUST`（warning）：表 9-1/9-2 需調整 ART 劑量者（RMP＋DTG/RAL；rifabutin＋RPV/DOR；…）。
- `ART_INTERACTION`（warning）：表列需注意、未列或僅輸入類別者。
- `COMED_ANTICOAGULANT`、`COMED_TRANSPLANT`、`COMED_INTERACTING`（LTBI `ctx.interactingDrugs`）（warning）；`COMED_OCP`（info，12–50 歲非孕婦；僅提示，**不**加入 `comedicationNotes`／`verdictQualifier`）。
- 輸出新增 `comedicationNotes: string[]`，並串入 `verdictQualifier`（如「本工具無法得知抗愛滋病毒藥物之實際處方與劑量」）——有交互作用情境時不會出現無註記之「符合指引」。

### 其他
- F3：LTBI 3HR 之兒童複方（RH-DT）僅在體重非落於表 8-3 分級之間、且各成分在表 10-5 範圍內時才建議（`fdc`），否則 `fdc:null` 並於 `alternatives` 說明。
- F4：規則目錄文字全面校訂；`LTBI-HIV-9H` 改為 TW（指引原文），CD4 <200 之提示門檻另立 `LTBI-HIV-9H-CD4`（TOOL）；匯出 `HIV_LOW_CD4`。
- F5：⚠ INH 抗藥（RMP 未抗藥）而開立 INH → 各路徑一致為 warning `INH_IN_HR`（規則 `AUD-HR-INH`）；不再於表 5-3 路徑判為 `RESISTANT_DRUG_PRESCRIBED`，亦不再於 Hr-TB 路徑無註記通過。MDR（RMP 亦抗藥）仍為不符合。
- F6：LTBI 之 `needsArtSpecification` 僅用於「僅輸入類別」；已指定而表 9-1 未列者（EFV 與 rifampin）為 `artUnlisted:true`，審核發現 `LTBI_ART_UNLISTED`（warning）。
- F7：1HP 體重恰 45 kg：rifapentine 列 `bandOverlap:true` 並於 `notes`／`alternatives` 說明表 10-5 分級重疊（採 600 mg）。
- F8：⚠ `hiv.art` 為具體藥物／類別而未給 `positive` → 視為 HIV 感染者（`hiv.impliedByArt:true`）；`positive:false` 卻給 ART → `ok:false`（欄位 `hiv.positive`）。

## 第六輪審查後新增／變更

### 第十三章（兒童抗藥性結核病）中本工具須遵循之規則
| 章節 | 規則 | 本工具之處理 |
|---|---|---|
| 13.1-7 | 兒童指未滿 18 歲 | `isChild` |
| 13.3.1 | INH 單一抗藥、RMP 敏感：RMP + PZA + EMB（未滿 4 歲不建議 EMB）+ INH，6 個月；嚴重疾病、空洞、痰培養滿 2 個月未陰轉可考慮延長 | `hrPath:'pediatric_13_3_1'`（規則 `TB-PEDS-HR`）；INH 為必要藥物；延長僅提示（`PEDS_HR_EXTEND`，指引未訂月數） |
| 13.3.1 | 考慮加 LFX（或 MFX）前，以 GeneXpert 檢驗是否已有 RMP 抗藥 | FQ 為選擇性，前提閘門 `rmp_molecular_sensitive`（僅傳統藥敏 S 不解除） |
| 13.3.1 | inhA 突變常併 ETO/PTO 抗藥，使用前宜以藥敏證實 | `HR_CHILD` 警示文字 |
| 13.3.1 → 13.3.2 | 已產生 RMP 抗藥：依 13.3.2 | 轉介（`mdr_rr_referral`），不輸出處方 |
| 13.3.2–13.3.4、表 13-1 | RR/MDR/pre-XDR/XDR 之藥物組合（依年齡與 FQ 敏感性）、4–5 種有效藥、療程 9–18 個月、口服優先 | **一律轉介**，本工具不設計處方；審核僅做基本檢核並聲明範圍（`DR_AUDIT_SCOPE`） |
| 表 13-2 | 兒童二線藥劑量（LFX <5 歲 20 mg/kg/day BID、≥5 歲 15 mg/kg QD，最大 750 mg；MFX 10–15 mg/kg；CS 15–20 mg/kg BID；PTO 15–20 mg/kg；PAS 200–300 mg/kg；AMK 15–20；SM 20–40；LZD；EMB >2 個月 15 mg/kg；高劑量 INH 15–20 mg/kg 限 inhA 突變且無其他選擇） | 本工具之兒童劑量採表 8-2（與表 13-2 就 LFX、MFX、CS、PTO、PAS、AMK、EMB 一致）；BDQ、CFZ、DLM、TRD、carbapenem 不在本工具範圍（屬 TMTC）；兒童高劑量 INH 未實作（僅成人 Hr-TB 之 10–15 mg/kg 提示） |
| 13.3.6、表 13-3 | QTc、骨髓抑制、周邊神經、視神經等監測與處理 | 屬 MDR 治療監測，未實作（轉介） |

### M1 治療中才得知 Hr-TB（12.3.1(2)）
- 新輸入 `disease.rmpMolecularRecent: 'not_done'|'sensitive'|'resistant'`——**最新痰檢體**之快速分子檢測。`'resistant'` → RR 轉介。
- `regimen.hrPath`: `'known_before_start'`｜`'late_low_risk'`｜`'late_high_risk'`｜`'pediatric_13_3_1'`。
- ⚠ `hrIdentifiedAfterStart`（成人）低風險：R、E、Z 為必要，INH 與 LFX 為選擇性；高風險（`hrHighRisk`）：LFX 為必要、`expertConsult`。兩者之 LFX 皆帶前提閘門 `rmp_molecular_recent_sensitive`——治療起始時之藥敏／分子檢測敏感**不能**解除。alert `HR_LFX_CLOCK`：加 LFX 者療程自加上之日起算，排程須以該日為開始日（本工具無法推算）。
- 審核：低風險 REZ（±H）×6 個月為符合（INH 為 info）；未滿足前提而開立 FQ → `FQ_BEFORE_RR_EXCLUDED`。

### n5 閘門代碼
- ⚠ 前提閘門之 `gatedBy` 改為 `FQ_GATE`（`'FQ_PENDING_RMP_DST'`，已匯出）；`HR_RMP_UNKNOWN`／`HR_RECENT_MOLECULAR` 僅為需確認之警示代碼，不再兼作閘門。
- `EXPERT_CONSULT_REQUIRED` 現亦出現在 `regimen.alerts`（warning，`ruleId:'TB-EXPERT-CONSULT'`）。
- `scheduleToEvents().alerts` 不重複輸出 `buildSchedule().alerts` 已有之代碼；僅有藥物待加入時不再出現 `SCHEDULE_END_UNDEFINED`。

### M3 劑量期間（dose periods）
- 藥物列可帶 `dosePeriods: [{fromDay, toDay|null, doseMg, note}]`（以該階段之治療日計）；目前用於兒童 EMB 使用超過 2 個月（第 61 治療日起改 15 mg/kg）。
- `phasesFromRegimen` 帶入；`drugSchedules[].dosePeriods: [{fromDay, toDay, doseMg, dailyTotalMg, doseText, note, dates, startDate, endDate}]`；`drugsDueOn(date)` 回傳該日所屬期間之劑量；`scheduleToEvents` 每一期間各自一筆提醒。

### M4 處方文字
- 新欄位 `prescriptionText`（由最終藥物列逐階段產生）、`situation`（情境描述，原 `title`）、`background`（引述指引之說明，原 `summary`）。
- ⚠ `title` ＝ `${situation}｜處方 ${regimenCode}`；`summary` ＝ `處方：${prescriptionText}。【說明（引述指引或情境，可能提及未列入本處方之藥物）】${background}`。「【」之前只列實際可開立之藥物。轉介時 `title`＝`situation`、`summary` 不變。
- 情境描述與階段名稱不再含處方組成代碼（如「HRZE」「INH + RMP」）；階段 `note` 以「【說明】」開頭。

### M5／M7 不良反應
- ⚠ `assessHepatitis`：治療前肝功能異常且 total bilirubin >3 而未達肝炎定義 → `action:'clinical_evaluation'`（不再為 `'continue'`），規則 `ADR-HEP-BILI-EVAL`。
- ⚠ `rechallengeSchedule`：未滿 4 歲不列 EMB；禁忌／無劑量之藥物不列；新輸入 `drugs?: string[]`（病人處方中之藥物）；輸出 `skippedDrugs:[{drug, reason}]`；無可重新給藥之藥物 → `ok:false`。

### M6／n7 LTBI 排程守門
- 新函式 `phasesFromLtbiRecommendation(recommendation, regimenId, selection?)`；`selection = { acknowledgedAlerts?, confirmedByExpert?, dosesAlreadyTaken?, drug?: 'LFX'|'MFX' }`。回傳陣列（單一階段，含 `gate: LTBI_GATE` 與 `drugs`），另帶 `ok`、`errors`、`blocked`、`requiresAcknowledgement`、`acknowledgedAlerts`。
  - 錯誤代碼：`ACTIVE_TB_NOT_EXCLUDED`（前提，確認／專家確認皆不能略過）、`LTBI_REGIMEN_INELIGIBLE`（含 `eligibleAlternatives`）、`DANGER_ALERT_UNACKNOWLEDGED`（含 `alertCodes`、`alertTitles`；個別化／需專家者為 `EXPERT_CONSULT_REQUIRED`）、`INVALID_CHOICE`、`LTBI_ALREADY_COMPLETED`、`INVALID_INPUT`。
- ⚠ `buildSchedule`（LTBI 模式）：階段須帶守門標記，否則 `ok:false`（`LTBI_GATE_REQUIRED`）；如需手動排程須傳 `ltbiManual:true`——輸出 `ungated:true`、alert `LTBI_SCHEDULE_UNGATED`、`drugSchedules:[]`，行事曆不含藥物與劑量並附聲明。`phasesFromLtbi()` 即此手動模式之來源。輸出新增 `ltbiGated`、`ungated`。
- 經守門之 LTBI 行事曆事件含與 TB 相同格式之劑量文字（如「isoniazid 每次 900 mg，每週 1 次」）。

### 審核與劑量（n1、n2、n3、n8、n9）
- ⚠ n2 `checkDoseAgainstRange`：改以「指引容許區間」分級且保證單調——區間＝mg/kg 範圍 ∪ 指引表列／通常劑量（成人 30–<50 kg INH 200–300 mg、RMP 450 mg；TBN/CS/PAS 通常劑量）∪ 本工具建議劑量；區間內 `ok`，區間外 5% 以內 `slightly_low`、其下 `low`；高於區間 `high`、高於上限 25% `very_high`、超過最大劑量 `over_max`。新增輸出 `okRangeMg:[lo, hi]`。
- n1：1HP 體重恰 45 kg 時 rifapentine 450 與 600 mg 皆符合。
- n3：TB 審核新增 `individualized`；`verdictQualifier` 於劑量需個別化時含「個別化劑量，未能完整檢核」，於處方建議標示需專家討論時含「此情境需專家討論，本工具未能完整檢核」。
- ⚠ n8(i)：AKT-4／AKT-3 於 ≥71 kg 之預設改為 **4 錠**；`altTablets:5`、`altNote`、`altOverMax`、`altComponents`。審核：4 錠符合；5 錠為「可考慮」→ 需注意（成分高於單方最大劑量）。
- n8(ii)：LTBI 3HR 依建議顆數開立之二合一複方（Rifinah）→ 符合並附 info `LTBI_FDC_BAND`。
- n9：兒童 INH 於體重 25–35 kg 加註表 8-2 於 30 kg 處不連續（`tableDiscontinuity:true`）。

### 輸入檢核與中斷評估（n4、n6）
- ⚠ `normalizePatient`：男性哺乳、哺乳／懷孕年齡不合理（需 10–60 歲）、`hiv.positive:false` 卻提供 CD4 或 ART、成人體重 < `ADULT_MIN_WEIGHT_KG`（15 kg，已匯出）→ `ok:false`。
- RMP 傳統藥敏與分子檢測不一致（任一方向，含最新檢體）→ 以抗藥處理（轉介）＋`RMP_DISCORDANT`、`rmpDiscordant:true`。
- ⚠ `assessInterruption`：連續中斷 < `SHORT_GAP_DAYS`（14 天，TOOL，已匯出）且無 rpoB 結果、非再治、無反應不佳／疑似抗藥 → `action:'continue'`、`shortGap:true`（依 5.1.2-1 處理順從性；不要求先驗 rpoB）。新輸入 `retreatment?`、`poorResponse?`、`suspectedResistance?`。

## 第七輪審查後新增／變更（跨路徑共用判定）

原則：每一條規則只實作一次，建議、排程閘門與審核皆呼叫同一判定；`tests/engine/fuzz.test.mjs` 以跨路徑斷言驗證。

### 共用判定與呼叫處

| 函式（皆由 `index.js` 匯出） | 定義 | 呼叫處 |
|---|---|---|
| `fqPrecondition(patient, disease)` → `{required, satisfied, kind, message}` | `regimen.js` | `hrTb()`（藥物角色／說明）、`intolerance()`、`finalize()`（為每一 LFX/MFX 藥物行含擇一選項加上 `gateKind:'precondition'`，並寫入 `result.fqPrecondition`）；`audit.js` `auditTbPrescription()`（`FQ_BEFORE_RR_EXCLUDED`）；排程 `phasesFromRegimen()` 透過藥物行之 `gatedBy` 排除 |
| `hrLateRisk(disease)` → `{level, criteria[]}` | `regimen.js` | `hrTb()`（`result.hrRisk`、`hrPath`）；審核經由建議結果取得 |
| `rifamycinForArt(hiv)` → `{rmpAllowed, rfbAllowed}` | `util.js` | `regimen.js` `noRmp()`／`noRfb()`（→ `boostedSwap`、分派、`intolerance`、成人處方）；`adverse.js` `rechallengeSchedule()` |
| `comedications(patient, ctx)` → `[{key, label, …}]` | `util.js` | `regimen.js` `commonContext()`；`ltbi.js` `recommendLtbi()`；`audit.js` `comedicationFindings()`（TB 與 LTBI 審核）；LTBI 排程閘門經 `regimen.comedicationCaution` |
| `sortAlerts(alerts)`／`sortAlertsDeep(result)` | `util.js` | `index.js` 之 `sorted()` 包裝所有回傳結果之匯出函式（danger→warning→info→success，含巢狀 `alerts`） |
| `checkDoseAgainstRange()` 之成分分級 | `dosing.js` | `fdc.js` `componentCheck()`；`audit.js` `fdcFindings()` 與單方劑量審核 |

### 行為變更

- **fluoroquinolone 前提（C1）**：治療中才得知 Hr-TB（`hrIdentifiedAfterStart`）者僅 `rmpMolecularRecent:'sensitive'` 可滿足；兒童需分子檢測結果；其餘為 `dst.rmp:'S'` 或分子檢測敏感。未滿足時 FQ 不可排程（不因確認而解除），審核含 FQ 之處方為不符合。`hrIdentifiedAfterStart` 與 `dst.inh:'S'` 併用 → `ok:false`。
- **晚期 Hr-TB 風險（Maj1）**：`disease.cavitaryOrExtensive`、`month2CulturePositive`、`dst.emb:'R'`、`intolerant` 任一成立即為高風險；`hrHighRisk` 僅能提高。
- **中斷（C2）**：`rpoB:'resistant'` 於所有分支優先，`action:'refer_dr'`；新警示 `INT_CUMULATIVE`（累計 ≥60 天而連續 <60 天，`source:'TOOL'`）；短暫中斷之 `taiwan.source` 為 `'TOOL'`。
- **AKT ≥71 kg（Maj4）**：`fdcDose()` 回傳 `tabletOptions[{tablets, components[{mgPerKg, grade}], lowComponents}]`、`altTablets`、`cleanDefault:false`、`preferSingleDrugs`、`supplements`，警示 `FDC_NO_CLEAN_COUNT`；審核新增 `FDC_COMPONENT_LOW`（warning）。表列顆數而成分高於單方最大劑量（表 6-2 與表 6-1 之差異，例如 Rifater）→ 符合並附 `FDC_BAND_NOTE`（info）；此為複方與等量單方審核結果可相差超過一級之唯一例外。
- **重新給藥（Maj5）**：輸出 `rifamycin`（`'RMP'|'RFB'|null`）、`expertConsult`；rifabutin 之步驟為本工具之調整（`RECH_RFB`，`source:'TOOL'`）；兩者皆不建議時 `RECH_ART_NO_RIFAMYCIN`（danger）。說明由實際步驟產生。
- **不良反應（Maj6／Maj7）**：`assessAdr({type:'uric_acid', aki:true})` → `stop_all`、會診腎臟科、不用 NSAID；尿酸 >13 需 `afterHydrationAndDiet:true` 才為 `stop_drug`，否則 `recheck_after_measures`＋`needsInput`。神經病變中／重度 → `stop_suspected`；類流感重度 → `clinical_evaluation`。
- **LTBI 接續（Maj8）**：中斷 >1 個月 → `action:'reevaluate_then_continue'|'reevaluate_then_restart'`＋`actionAfterEvaluation`；未提供 `lastDoseDate` → `needCxr:'unknown'`＋`LTBI_GAP_UNKNOWN`（warning）。
- **LTBI 併用藥物（Maj9）**：`conditions.anticoagulant|transplant|epilepsy|methadone` 或 `ctx.interactingDrugs` → 警示 `LTBI_COMEDICATION`（`regimenIds`＝`RIF_REGIMENS`）、各處方 `comedicationCaution:true`、不列為優先；排程須確認 `COMEDICATION_REVIEW_REQUIRED`。TB 端為 `COMEDICATION`／`ANTICOAGULANT`／`TRANSPLANT`。
- **LTBI 腎功能之 LFX（Maj10）**：`altDrug.schedulable:false, referenceOnly:true`；選用時 `LTBI_DRUG_NOT_SCHEDULABLE`。手動排程（`ltbiManual:true`）之名稱不含藥名。
- **其他**：`title = 情境｜處方代碼`，`background`／`summary` 之指引一般敘述以【說明：…實際處方以上列為準】標記；兒童腎功能不全之審核帶 `verdictQualifier`；`calcDose()` 兒童 CS／AMK／LZD 採表 8-2 並於 `notes`、`tableDiscrepancy{used:'表 8-2', other:'表 13-2'}` 說明與表 13-2 之差異；`FQ_MYASTHENIA`（warning，6.2.1 6-3）；含 FQ 處方之 `FQ_QT_MONITOR`；`TABLE_CONFORMANT_NOTE` 不與同藥之危險發現並存；僅未選用之擇一選項帶有之警示不列入須確認清單。

## 第八輪審查後新增／變更

### 共用判定與呼叫處（本輪新增；皆由 `index.js` 匯出）

| 函式 | 定義 | 呼叫處 |
|---|---|---|
| `rmpStatus(disease)` → `'resistant'｜'discordant'｜'susceptible_confirmed'｜'unconfirmed'`；`rmpResistant(disease)` | `util.js` | `regimen.js`：`fqPrecondition()`、`hrTb()`、`drReferral()`、分派（RR 轉介）；`audit.js`：抗藥藥物之判定（`RESISTANT_DRUG_PRESCRIBED`、`INH_IN_HR`） |
| `prescribableCoreCount(phase)`、`minCoreDrugs(phaseIndex)` | `regimen.js` | `finalize()`（`prescribableShortfall()`）；審核之 `INSUFFICIENT_REGIMEN` 以同一門檻 `MIN_CORE_DRUGS` 計數；fuzz |
| `hivRifamycinAdvice(hiv, has, opts)` → `{rmpAllowed, rfbAllowed, classOnly, items[{ruleId, inputs, outcome, expertConsult, alert}]}`；`rifamycinForArt()` 新增 `classOnly`；`CLASS_ONLY_ART` | `util.js` | `regimen.js` `hivContext()`；`adverse.js` `rechallengeSchedule()`。LTBI（含 rifapentine）之各處方判定仍以同一張表 `artRifamycin()` 為準；`ltbiResume()`／`ltbiSwitch()` 以 `recommendLtbi()` 對該處方之結果帶入警示；兩個審核經由處方建議結果取得 |
| `ltbiReevaluation({lastDoseDate?, resumeDate, reevaluatedAfterGap?, reevaluationCxrDate?})` → `{required: true｜false｜'unknown', satisfied, gapDays, message, errors}` | `ltbi.js` | `ltbiResume()`；`schedule.js` `phasesFromLtbiRecommendation()`（`selection.interruption`） |
| `requiredAcknowledgements(regimen, selection)` → `string[]` | `schedule.js` | `phasesFromRegimen()`；畫面應以此取代 `scheduling.requiresAcknowledgement`（後者為未考慮選擇之上限清單） |
| `pyridoxineAdjunct(patient, drugs, csDoseMg)`（未匯出）、`adjunctsFor(regimen, selection, patientInput)` | `regimen.js` | `commonContext()`；`adjunctsFor()`；`audit.js`（依所開藥物計算 `B6_MISSING`／`B6_CHECK`） |
| `drugAlertFindings()`（未匯出） | `audit.js` | `auditTbPrescription()`、`auditLtbiPrescription()` |

### 行為變更

- **M1 待檢驗結果（pendingPrecondition）**：必要藥物含前提未滿足之 fluoroquinolone，且（a）為表 5-3 之列，或（b）扣除後任一階段可開立之必要藥物低於 `MIN_CORE_DRUGS` → `referral:true`、`phases:[]`、`scheduling.schedulable:false`，並回傳 `pendingPrecondition{kind, neededTest, message, reason}`、`referenceCode`、`referencePhases[{id,label,months,drugs[{drug,name,role,pendingPrecondition}]}]`（不含劑量，僅供顯示指引原列處方）及危險警示 `REGIMEN_PENDING_PRECONDITION`。審核：所開處方之有效藥物（不計前提未滿足之 FQ、INH 抗藥時之 INH）低於門檻 → `INSUFFICIENT_REGIMEN`（不符合）。扣除後仍足夠者（如治療中才得知之高風險 Hr-TB：R、E、Z）維持可部分排程，審核對未開立受限之 FQ 為需注意（`DRUG_PENDING_GATE`）。
- **M2／中斷後重新評估**：`ltbiResume()` 新輸入 `reevaluatedAfterGap`、`reevaluationCxrDate`；新輸出 `reevaluation{required, satisfied, message}`、`schedulable`、`blockedBy`。新行動值：`'switch_regimen'`（原處方已不適用；附 `switchTo[]`、`useFunction:'ltbiSwitch'`、`actionIfEligible`）、`'specify_art_first'`（僅輸入 ART 類別而處方含 rifamycin；附 `actionAfterSpecification`）。中斷 >1 個月或未提供最後服藥日而未完成中斷後之重新評估 → `reevaluate_then_*`、`schedulable:false`、`blockedBy:'REEVALUATION_AFTER_GAP_REQUIRED'`；完成者（胸部 X 光晚於最後服藥日、不晚於接續日且在其前 30 天內）恢復為 `continue`／`restart` 並附 `LTBI_REEVALUATED`。超過期限才服滿者 `action` 仍為 `'completed'`，另有 `completedLate:true` 與非安心之 `actionLabel`。**畫面須處理新行動值，不得落入「可接續」之預設分支。**
- **LTBI 排程守門**：`phasesFromLtbiRecommendation(rec, id, { interruption: {lastDoseDate?, resumeDate, reevaluatedAfterGap?, reevaluationCxrDate?} })`——接續／重啟之排程須傳入 `interruption`；需要而未完成重新評估時回覆 `REEVALUATION_AFTER_GAP_REQUIRED`（不可以確認或專家確認略過，治療前之排除不可沿用），結果附 `reevaluation`。
- **M3**：`calcDose('LFX', p, {indication:'ltbi'})` 於 CCr <30、透析或腎功能不明時回傳 `schedulable:false, referenceOnly:true, referenceOnlyReason`（不分年齡、體重）；`recommendLtbi()` 之 6FQ／9FQ 此時 `drugs:[MFX]`、`altDrug` 為僅供參考之 LFX。
- **M4**：成人開始治療前即得知之 Hr-TB，RMP 敏感性以 `fqPrecondition()` 判定（`rmpMolecularRecent:'sensitive'` 亦可滿足）。
- **M5**：`rechallengeSchedule()` 於僅輸入 ART 類別（`insti｜nnrti｜other｜pi_or_cobi`）時不列 rifamycin 步驟（`rifamycin:null`）並附危險警示 `HIV_ART_UNSPECIFIED`；DTG／RAL 附 `HIV_INSTI`，其餘指定藥物附 `HIV_ART_AGENT`。`ltbiSwitch()`／`ltbiResume()` 以警示呈現 `LTBI_ART_UNSPECIFIED`、`LTBI_COMEDICATION`。
- **m2**：兒童 Hr-TB／表 5-3 路徑於粟粒性、腎結核或嚴重肺外結核，療程下限 9（–12）個月（表 8-1），附 `DURATION_FLOOR` 並需專家確認。
- **m3**：`regimen.adjunctsDependOnSelection`；選定擇一／選擇性藥物後以 `adjunctsFor()` 重算 pyridoxine（兒童 prothionamide：1–2 mg/kg/day）。審核：`B6_MISSING`（`rx.pyridoxine===false`）、`B6_CHECK`（使用 TBN／CS 而未註明）。
- **m4**：審核對所開每一藥物之 `calcDose()` 警告／危險警示，如無專屬發現則補上 `DRUG_ALERT_<警示代碼>`（warning；`alertCodes`）。
- **m5**：孕婦使用 LFX／MFX → `FQ_PREGNANCY`（warning，非禁忌；4.6.2-2、6.2.1），TB 與 LTBI 之 `calcDose()` 皆有；LTBI 另保留 `LTBI_FQ_PREG`。
- **m8**：LTBI 審核之 `alerts` 僅含與所審處方有關者；rifamycin 之併用藥發現僅於處方含 rifamycin 時出現；新增 `INH_ANTIEPILEPTIC`（審核）／`LTBI_INH_ANTIEPILEPTIC`（建議，`regimenIds` 為含 INH 之處方）。
- **m9**：兒童 25–35 kg 之 INH 落在表 8-2 於 30 kg 另一側規則之範圍（且 ≤300 mg）→ `INH_TABLE_DISCONTINUITY`（warning），不判為不符合。
- **m10**：`hrIdentifiedAfterStart` 而 `dst.inh` 非 `'R'` → `ok:false`。
- **m11**：`normalizePatient()` 對年齡別體重上限（`weightBoundsForAge()`：<1 歲 20、<2 歲 25、<5 歲 40、<10 歲 80、<15 歲 150、<18 歲 250 公斤；本工具自訂）以外者回覆 `errors[{field:'weightKg', code:'NEEDS_CONFIRMATION', needsInput:'weightConfirmed'}]`；傳入 `weightConfirmed:true` 後照常計算，`calcDose()` 附 `WEIGHT_EXTREME_FOR_AGE`（warning，TOOL），`patient.weightExtremeForAge{min,max}`。

### 仍以個別欄位判斷而未改用 `rmpStatus()` 之處（用途不同）

- `drReferral()` 內說明「傳統藥敏與分子檢測結果不一致」之方向（需指出何者敏感、何者抗藥）。
- `adult()`／`pediatric()` 之 `hrKnownS`（INH、RMP 傳統藥敏皆敏感才可停用 EMB——問的是「兩藥之藥敏」，非 RMP 單獨之狀態）。
- 再治病人之 `RETREAT_MOLECULAR`（是否已送驗分子檢測之提醒）。

## 第九輪審查後新增／變更

### LTBI 中斷、重啟、轉換（L1、L2、n8、n9）

- **`ltbiReevaluation(input)`**（`ltbi.js`；呼叫處：`ltbiResume()`、`ltbiSwitch()`、`schedule.js` 之 `phasesFromLtbiRecommendation()` 與 `buildSchedule()`）。新增輸入 `startDate`、`dosesTaken`、`regimenId`、`courseType`；新增輸出 `maxGapDays`。未提供最後服藥日時，以「開始日＋（已服劑次−1）×給藥間隔」推算最早可能之最後服藥日：可能之最長中斷 ≤30 天 → `required:false`；否則 `'unknown'`（須重新評估）。胸部 X 光日期須晚於（最早可能之）最後服藥日；劑次與日期不合理 → `errors[{code:'IMPLAUSIBLE_INPUT'}]`。重新評估之註記代表身體檢查、臨床評估與胸部 X 光三項皆已完成。
- **`phasesFromLtbiRecommendation(rec, id, selection)`**：`selection.courseType`（`'new'｜'resume'｜'restart'｜'switch'`；`dosesAlreadyTaken>0` 時預設為 `'resume'`）。非 `'new'` 者**必須**提供 `selection.interruption {lastDoseDate?, resumeDate, reevaluatedAfterGap?, reevaluationCxrDate?, startDate?}`；未提供或未通過 → `REEVALUATION_AFTER_GAP_REQUIRED`（不可以確認略過）。回傳之階段物件帶 `courseType`、`interruption`。僅輸入 ART 類別而處方含 rifamycin → `LTBI_ART_UNSPECIFIED`（不可以確認略過）。
- **`buildSchedule()`（LTBI）**：非全新療程一律重新呼叫 `ltbiReevaluation()`（以 `ltbiStartDate`、已服劑次與排程開始日推算）；未通過 → `ok:false`、`REEVALUATION_AFTER_GAP_REQUIRED`。`interruption.resumeDate` 須等於 `startDate`。手動模式可傳 `ltbiInterruption`、`ltbiCourseType`。`ltbi` 新增 `courseType`、`reevaluation`、`deadlineApplies`；轉換處方（`'switch'`）不套用表 10-5 之完治期限（`deadlineDate:null`、`valid:true`，附警示 `LTBI_SWITCH_DEADLINE`，TOOL）——10.4.4-3 以疾管署試算表為準，指引未訂轉換後之期限。
- **`ltbiSwitch()`**：新增輸入 `lastDoseDate`、`resumeDate`、`reevaluatedAfterGap`、`reevaluationCxrDate`；新增輸出 `reevaluation`、`schedulable`、`blockedBy`、`deadline{applies:false, source:'TOOL', note}`；警示 `LTBI_CXR`／`SWITCH_GAP_UNKNOWN`／`LTBI_REEVALUATED`／`SWITCH_DEADLINE`。
- **`ltbiResume()`**：已服滿而指標個案對該處方所倚賴之藥物抗藥 → `action:'retreat_full_course'`、`retreatWith[{regimenId, doses}]`、危險警示 `LTBI_RETREAT_INDEX_RESISTANT`（10.4.4-4、表 10-3），無成功訊息。已服滿而因其他原因不適用（如其後輸入之 ART）→ 維持 `'completed'`，附 `LTBI_COMPLETED_REVIEW`（warning）與 `reviewNeeded:true`。未提供 `patient` → `eligibilityChecked:false`、`RESUME_UNCHECKED`（info），不帶成功訊息。未提供最後服藥日時另以接續日檢核劑次之合理性。

### 其他

- **n1**：僅輸入 ART 類別（`CLASS_ONLY_ART`）而處方含 rifamycin——TB 處方建議回傳 `referral:true`、`pendingPrecondition{kind:'art_agent_specified'}`、`artSpecificationRequired:true`、`referencePhases`；LTBI 閘門、`ltbiSwitch()`（`schedulable:false`）、`ltbiResume()`（`specify_art_first`）、重新給藥（不列 rifamycin 步驟）一致。`LTBI_ART_UNSPECIFIED` 警示帶 `regimenIds`（含 rifamycin 之處方）。
- **n2**：`HIV_PI` 警示由 `hivRifamycinAdvice()` 產生，處方建議與重新給藥逐字相同；`RFB_DRVC` 之文字依實際之 ART。
- **n3**：腎功能不明且處方含 `RENAL_ADJUSTED` 藥物 → `RENAL_UNKNOWN` 為危險等級（排程前須確認）、`result.renalAssumedNormal`；各藥 `calcDose()` 帶 `renalAssumedNormal:true` 與「腎功能正常時之劑量」之說明。
- **n4**：類固醇等輔助治療於轉介、待檢驗結果、待指定 ART、須先檢視 ART 之結果亦列於 `adjuncts`。
- **n5**：efavirenz 與 3HP／1HP 之敘述僅引用 9.6 與表 9-1 註一；可併用（`ok`）而有說明者亦列入該處方之 `cautions`。
- **n6**：兒童 Hr-TB／表 5-3 路徑合併 HIV → 9–12 個月（表 8-1）。
- **n7**：`auditLtbiPrescription(…, { pyridoxine?: boolean })`；`ltbiPyridoxine(patient)`（建議與審核共用）→ `B6_MISSING`／`B6_CHECK`。
- **n10**：`LTBI_FQ_RENAL` 於結果層對僅供參考之 LFX 為 warning（`referenceOnly:true`）；待檢驗結果之 `REGIMEN_NOT_SCHEDULABLE` 訊息指出所待之資料；使用者可見文字與規則目錄不含程式識別字（`tests/engine/alert-scan.mjs` 之 `leaks`）。
- **n11**：分次給藥者 `maxMg` 為每次上限、`maxDailyMg` 為每日上限：兒童未滿 5 歲 LFX 每次 ≤375 mg（每日 ≤750 mg）、未滿 12 歲 LZD 每次 ≤300 mg（每日 ≤600 mg）——表 8-2 未明示，本工具採較低之解讀並於 `notes` 說明。
- **n12**：兩種必要藥物之表列處方另適用部位／HIV 之療程下限 → `referral:true`、`twoDrugRowWithFloor:true`（不輸出延長之兩種藥物處方）。
- **審核發現去重**：同一藥物之多項轉述警示合併為一項 `DRUG_ALERT_<第一個代碼>`（`alertCodes[]`）；病人層級之警示（年齡別體重）整張處方一項（`drug:null`）；`REC_ALERT_`／`DRUG_ALERT_` 於已有非 info 之專屬發現（相同代碼、其涵蓋之發現或同一規則）時不列。`AUD-COMEDICATION` 下之不同併用藥、`DUPLICATE_CLASS`／`DUPLICATE_SOURCE` 為不同問題，仍各自列出。複方成分說明逐一註明「已達單方每日上限」或「低於範圍」。
- **通則檢查**（`tests/engine/alert-scan.mjs`）：`contradictions`（危險警示不與成功訊息／安心之行動或標示並存）、`unsorted`、`leaks`、預設匯出（警示皆有規則）對所有匯出函式之結果作深層掃描。

## 第十輪審查後新增／變更

### M1 排程內之中斷與重新評估紀錄（LTBI）

- `buildSchedule({ interruptions: [{ from, to, reevaluation?: { reevaluatedAfterGap: true, reevaluationCxrDate } }] })`：LTBI 排程內任兩劑間隔 >30 天者，每一段皆須有落在該段之中斷區間所附之 `reevaluation`，並以共用之 `ltbiReevaluation()` 判定（胸部 X 光晚於中斷前最後一劑、不晚於接續日且在其前 30 天內）。缺任何一段 → `ok:false`、`valid:false`、`phases:[]`、`errors[{code:'REEVALUATION_AFTER_GAP_REQUIRED', gapFrom, gapTo, gapDays}]`、`ltbi.unevaluatedGap`；不可以確認略過，`scheduleToEvents()` 亦不匯出。
- 通過者：`ltbi.reevaluations[{gapFrom, gapTo, gapDays, cxrDate, message}]`、`ltbi.needCxr:true`、info 警示 `LTBI_REEVALUATED`（不再有危險等級之 `LTBI_CXR` 與 `LTBI_SCHEDULE_OK` 並存）；`scheduleToEvents()` 另產生 `kind:'reevaluation'` 之事件（日期為胸部 X 光日；隱私模式為中性文字）。
- 令人安心之警示代碼清單（`tests/engine/alert-scan.mjs` 之 `REASSURING_CODES`：`LTBI_SCHEDULE_OK`、`LTBI_CONTINUE`、`LTBI_COMPLETED`）不論等級皆不得與危險警示並存；`ltbiResume()` 之條件式訊息改為代碼 `LTBI_CONTINUE_CONDITIONAL`（「重新評估通過後／指定 ART 藥物後可接續」）。
- TB：中斷 14–59 天為 `SCHED_INTERRUPTION`（warning，指向「中斷與例外」評估）；≥60 天 `valid:false` 不匯出（既有行為，已加測試）。

### 其他

- **m1a**：`selection.interruption`（及手動模式之 `ltbiInterruption`）可帶原療程之 `startDate`、`dosesTaken`、`regimenId`；重啟（`courseType:'restart'`）未提供最後服藥日時，據以推算可能之最長中斷，與 `ltbiResume()` 一致。
- **m1b**：`ltbiResume()` 於已服 0 劑而開始日早於接續日 → `action:'start_new_course'`、`newStartDate`、`deadlineDate`（自接續日起算）、`needCxr:true`、警示 `LTBI_NOT_STARTED`（warning），無成功訊息。
- **m2**：指標個案之藥敏使原處方無效時，不需病人資料即判定：進行中 → `action:'switch_regimen'`、`fullCourse:true`、`retreatWith[{regimenId, doses}]`、`blockedBy:'LTBI_INDEX_RESISTANT'`；已服滿 → `retreat_full_course`。未提供病人資料時之目標處方依表 10-3（INH 抗藥 → 4R；RMP 抗藥 → 6H／9H；MDR → 6FQ／9FQ，由 TMTC 評估；MDR 且 FQ 抗藥 → 無）。
- **m3**：`auditLtbiPrescription(…, { courseType?: 'new'｜'resume'｜'switch', dosesAlreadyTaken?, switchFrom?: { regimenId, dosesTaken, indexResistantToOriginal? } })`：預期劑次＝總劑次−已服劑次（接續）或 `ltbiSwitch()` 之剩餘劑次（轉換）；符合者附 `LTBI_COUNT_REMAINDER`（info）。未提供療程類型／原療程資料而劑次少於完整療程 → `LTBI_COUNT_SHORT` 為 warning 並帶 `verdictQualifier`；明示 `courseType:'new'` 者為不符合。
- **m4 轉換處方之排程（供畫面使用）**：
  ```js
  const sw = ltbiSwitch({ fromId, toId, dosesTaken, lastDoseDate, resumeDate, reevaluatedAfterGap, reevaluationCxrDate, patient, ctx });
  const phases = phasesFromLtbiRecommendation(recommendLtbi(patient, ctx), toId, {
    switchFrom: { regimenId: fromId, dosesTaken, indexResistantToOriginal? },      // 剩餘劑次由 ltbiSwitch() 計算，與 sw.remainingDoses 相同
    interruption: { lastDoseDate, resumeDate, reevaluatedAfterGap?, reevaluationCxrDate?, startDate? }, // 必填
    acknowledgedAlerts, confirmedByExpert,
  });
  buildSchedule({ startDate: resumeDate, phases }); // 轉換後之療程不需 ltbiStartDate；ltbi.deadlineApplies === false
  ```
  回傳之階段帶 `courseType:'switch'`、`switchFrom`、`switchRemainingDoses`。
- **m5**：pyridoxine 建議等級為「應／最好」而審核未註明是否併用 → `B6_CHECK`（info）＋`verdictQualifier`「pyridoxine 是否併用未註明」，TB 與 LTBI 審核一致；`rx.pyridoxine === false` 時兩者皆為 warning（哺乳僅「可同時補充」→ info）。
- **m6**：建議處方為待定（`pendingPrecondition`）時，TB 審核之 `verdictQualifier` 以「建議處方待定：尚待「…」」開頭；僅輸入 ART 類別而處方含 RMP／RFB → `RIFAMYCIN_ART_UNSPECIFIED`（danger）。`FDC_UNSUITABLE` 於其成分另有危險發現時升為 danger。
- **`limitations: string[]`**（`recommendLtbi()`、`ltbiResume()`、`ltbiSwitch()`；常數 `LTBI_LIMITATIONS`）——本工具未模擬：（1）治療期間或治療後再次暴露（表 10-3：療程起日自再次暴露結束後起算）；（2）10.4.4-4 有效治療起日以終止有效暴露日後開始計算；（3）已轉換過處方之療程再次中斷後之接續。

## 第十一輪審查後新增／變更

### B1 重新評估之後置條件（LTBI 排程）

`buildSchedule()` 於算出**實際服藥日**（已套用星期、中斷與階段）後，以完整序列判定：［先前療程之最後一劑（`interruption.lastDoseDate`，或依開始日與已服劑次推算）］＋本排程之每一服藥日。任兩個相鄰日期相距 >30 天者，須有涵蓋該段之重新評估紀錄，一律以 `ltbiReevaluation()` 判定：

- 排程前之中斷（先前最後一劑 → **第一個實際服藥日**）：紀錄可來自 `selection.interruption`／`ltbiInterruption`，或落在第一劑之前的 `interruptions[k].reevaluation`；胸部 X 光須在第一個實際服藥日前 30 天內。
- 排程內之中斷：`interruptions[k].reevaluation`。
- 新療程而第一個實際服藥日距 `startDate` 超過 30 天（例如自第一天起中斷）：須有 `interruptions[k].reevaluation`（胸部 X 光在第一個實際服藥日前 30 天內），否則 `PRETREATMENT_CXR_REQUIRED`——指引原文為「治療評估時應有最近 1 個月內胸部 X 光」，以實際服藥日為準係本工具之處理（TOOL）。
- 任一段未涵蓋 → `ok:false`、`phases:[]`、`ltbi.unevaluatedGap{from,to,days}`，不可匯出、不可以確認略過。通過者之每一段皆列於 `ltbi.reevaluations[]`（排程前者 `preSchedule:true`、新療程者 `pretreatment:true`），並各產生一則 `kind:'reevaluation'` 行事曆事件（m8）。
- `LTBI_SCHEDULE_OK` 僅於結果無任何危險警示時出現。

### 前提未滿足之拒絕

`failure()` 之錯誤代碼皆屬臨床前提（`PRECONDITION_TITLES`：`REEVALUATION_AFTER_GAP_REQUIRED`、`PRETREATMENT_CXR_REQUIRED`、`NEEDS_CONFIRMATION`、`INELIGIBLE_TARGET`、`NEEDS_INPUT`）時，警示為 `PRECONDITION_NOT_MET`（標題為該前提，規則 `GEN-PRECONDITION`），不再以「輸入資料不完整或不合理」呈現。格式錯誤仍為 `INVALID_INPUT`。

### 其他

- **m1／m2**：LTBI 審核之接續／轉換剩餘劑次符合時，`verdictQualifier` 註明「完治期限與中斷後重新評估未檢核」；處方對病人不適用時不列 `LTBI_COUNT_REMAINDER`（已服劑次不採計）。
- **m3**：`ltbiResume()` 之 `reevaluation`、`needCxr` 於所有行動（含指標抗藥之 `switch_regimen`）皆依中斷計算。
- **m4**：`ltbiSwitch({ …, startDate })`——傳入原療程之開始日時，未提供最後服藥日亦可推算可能之最長中斷（與排程守門一致）。
- **m5**：`auditLtbiPrescription` 之 `courseType:'restart'` 視為完整療程。
- **m6**：`ltbiResume()` 已服 0 劑而提供最後服藥日 → `ok:false`。
- **m7**：LTBI 審核於僅輸入 ART 類別而處方含 rifamycin 時，`LTBI_ART_UNSPECIFIED` 為 danger（與 TB 審核之 `RIFAMYCIN_ART_UNSPECIFIED` 同一規則 `AUD-RMP-ART`）。
- **pyridoxine 未註明**：`verdictQualifier` 僅於最強之適應症加註（孕婦使用 INH——4.6.2-1；使用 cycloserine——6.2.5 2-6）；其餘「建議／可考慮」之適應症僅列 `B6_CHECK`（info）。
- **m9**：`buildSchedule({ asOf })` 之 `progress` 計入 **as-of 當日（含）及之前**之應服劑次。

## 第十二輪審查後新增／變更（發行候選版之次要項目）

- **m-A**：`recommendLtbi()` 於僅輸入 ART 類別時，含 rifamycin 之處方回傳 `eligible:false`、`pending:true`、`needsArtSpecification:true`、`pendingPrecondition{kind:'art_agent_specified', neededTest}`、`drugs:[]`（不提供劑量），與 TB 處方建議一致；`reasons` 說明待指定藥物。排程守門（`LTBI_ART_UNSPECIFIED`）、`ltbiResume()`（`specify_art_first`）、`ltbiSwitch()`（`schedulable:false`）與審核（`LTBI_ART_UNSPECIFIED` danger，不另列 `LTBI_INELIGIBLE`）皆以 `needsArtSpecification` 判定。不變量：凡 `eligible:true` 之處方，其建議劑量（單方、複方；新療程／重啟／接續）自我審核不為不符合。
- **m-B**：`REASSURING_FINDING_CODES`（`audit.js`，目前為 `LTBI_COUNT_REMAINDER`）——同一審核有任何 danger 發現時，一律不列此類發現（於 `stampFindings()` 單一處所處理）。
- **m-C**：提供了中斷資訊（`selection.interruption`／`ltbiInterruption`）即非全新療程：宣告為 `'new'` 或未宣告而已服 0 劑者，比照 `'restart'`，一律進入排程之後置條件。
- **m-D**：守門於名義接續日無法判定、而後置條件可能通過者，改為通過並於階段標示 `preScheduleGapPending:true`，由 `buildSchedule()` 以第一個實際服藥日判定（唯一之權威）：（1）已記錄重新評估而胸部 X 光日期晚於名義接續日；（2）接續而未提供最後服藥日與原開始日（排程時由 `ltbiStartDate` 推算）。無從推算者（如重啟／轉換而無原療程資料）仍於守門擋下，訊息說明可輸入之資料。
- **m-E**：`PRECONDITION_TITLES` 新增 `TB_SCHEDULE_INVALID`、`LTBI_SCHEDULE_INVALID`、`LTBI_GATE_REQUIRED`。
- **m-F**：使用者文字不含 `ltbiStartDate` 等識別字；外洩掃描加入括號內之 camelCase 字樣（基因名 rpoB、inhA、katG 與 eGFR 除外）。
- **m-G**：`auditLtbiPrescription` 之 `courseType:'restart'` 而劑次為完整療程 → `verdictQualifier`「重啟之療程：中斷後重新評估未檢核」。
- **m-H**：`ltbi.reevaluations[].derived:true`（未提供最後服藥日、中斷長度為推算之最大值）；行事曆事件之文字為「最長可能 N 天」。
- **訊息用語**：中斷後重新評估之訊息改為「請於接續（或重啟、轉換）此療程之處記錄…」，不指名介面元件。
- **`LTBI_LIMITATIONS` 第 4 項（揭露，無行為變更）**：新療程之開始日較處方建議時延後不超過 30 天者，不重新檢核治療前之胸部 X 光，第一次服藥時該次檢查最久可能已約 60 天。

## 抗藥性結核病（RR／MDR／pre-XDR／XDR）：`drtb.js`、`drtb-data.js`

設計契約見 `docs/mdr/DESIGN.md`（§8 之裁定優先於前文）。資料（劑量表、處方定義、可得性、監測、限制清單）全部在 `drtb-data.js`，每筆帶 `cite{source, chapter|doc, ref, quote?}`；`drtb.js` 只有邏輯。規則代碼前綴 `DR-`、domain `drtb`。來源分層：`TW`（台灣指引第七版第 12、13、6、4 章）優先；`WHO`（操作手冊 2025、指引 2026）為補充並逐處標示「台灣指引第七版未收載」；`TOOL` 為本工具之運算或取捨。

共通約定與既有函式相同：不丟例外；輸入無效回傳 `{ok:false, errors[{field,message,code?}], alerts:[一則 danger], trace}`，不含任何劑量；非 RMP 抗藥回傳 `errors[0].code === 'NOT_RR'`（規則 `DR-NOT-RR`）。所有結果皆帶 `tmtc{required:true, note, cite}` 與第一則警示 `DR_TMTC_REQUIRED`。

### 輸入

`patient`：既有 Patient；另接受 `heightCm`（30–250，用於 BMI）。

`dr`（全部選填；未提供＝未知，不當成正常）：

| 欄位 | 值 | 說明 |
|---|---|---|
| `dst` | `{rmp, inh, fq, bdq, lzd, cfz, dlm, pa, pza, emb, amk, sm, pto, cs, pas}`，各為 `'R'｜'S'｜'U'` | `rmp` 須為 `'R'`，或 `rmpMolecular:'resistant'`。鍵見 `DR_DST_KEYS`。`fq` 為單一鍵（不分 LFX／MFX） |
| `rmpMolecular` | `'resistant'｜'sensitive'｜'not_done'` | |
| `inhMutation` | `'inhA'｜'katG'｜'both'｜'none'｜'unknown'` | |
| `site` | `DR_SITE_LABEL` 之鍵，預設 `pulmonary` | |
| `cavity`、`bilateralCavities`、`extensive` | boolean | 未填＝未知 |
| `smearGrade` | `DR_SMEAR_GRADES` | |
| `priorExposure` | `{[藥物代碼｜'fq']: boolean}` | 曾使用 1 個月以上 |
| `priorFailure` | boolean | |
| `intolerant` | 藥物代碼陣列（接受別名） | |
| `labs` | `{hb g/dL, plt ×10³/µL, anc cells/µL, qtcMs（QTcF，ms）, altUln（正常上限之倍數）}` | |
| `neuropathyGrade` | 0–4 | |
| `cardiacRisk` | boolean | |
| `comeds` | `{efavirenz, ritonavirOrCobi, azole, ssriOrMaoi, otherQtDrugs, cyp3aInducer}` boolean | HIV 之 ART 亦會自 `patient.hiv.art` 推得 |

### `recommendDrTb(patient, dr)`

回傳 `{ok, classification, classificationNote, severity{tw{severePtb, severeEp}, who{severe, basis}}, bmi, options[], preferred[], preferredNote, preferredCite, alerts, trace, limitations[], tmtc}`。

- `options`：15 個處方全部列出（`DR_REGIMEN_LIST`）：`BPALM`、`BPAL`、`BPALC`、`BDLLFXC`、`ORAL9`、`ORAL9_LZD`、`BLMZ`、`BLLFXCZ`、`BDLLFXZ`、`LONG`、`STREAM_ORAL`、`STREAM_CONTROL`、`STREAM_6M`、`NEXT`、`INDIA_PREXDR`。
- 每個 option：`{id, name, shortCode, source, sourceNote, status, statusLabel, research, criteria[], phases[], totalWeeks{min,max}|null, extension, modifications[], monitoring[], availability{allAvailable, tmtcOnly, projectImport[], notInTaiwan[], uncertain[]}, evidence, alerts, trace}`；`BDLLFXC` 另有 `variant`／`variantNote`；`LONG` 另有 `build`；僅供參考者另有 `referenceReason`。
- `status`：`eligible｜excluded｜needs_info｜reference_only`。任一 `criteria.result==='fail'` → `excluded`；無 fail 而有 `required:true` 之 `unknown` → `needs_info`。腎功能不全本身不改變 `status`。含 pretomanid 之處方於體重未滿 30 kg 時多一條 `pa_weight`（`caution`，不排除）與警示 `DR_PA_UNDER_30KG`。`bmi` 為顯示用（四捨五入至小數 1 位）；BMI<17 之判定用未四捨五入之值。來源將肺部病灶範圍列為排除條件之處方（`ORAL9`、`ORAL9_LZD`）於空洞資料未提供時為 `needs_info`。哺乳婦女：`ORAL9` 為 `excluded`（WHO：9 個月處方僅 LZD 替換之變體適用），`ORAL9_LZD` 不受影響。`excluded` 之處方不輸出任何劑量。
- `criteria[]`：`{id, label, result:'pass'|'fail'|'unknown'|'caution', resultLabel, detail, source, cite, ruleId, required}`。
- `preferred`：`eligible` 且非研究處方（STREAM）者，順序 6 個月 → 9 個月 → 長程（此排序來自 WHO，見 `preferredNote`）。
- `phases[].drugs[]`（`DrDoseLine`）：`{drug, name, role:'core'|'choice'|'optional', choiceGroup?, doseMg|null, frequency, frequencyLabel, dailyMg, doseText, schedule[{weeks:[from,to], doseMg, frequency}]|null, split{amMg, pmMg}?, weeks?, tablets{strengthMg, count, text}|null, needsCompounding, basis{source, cite, rangeText}, alt[{source, doseMg, frequency, cite, note, schedule?, fromWeek?}], renal{adjusted, text, source, cite}|null, availability, adjunct?, noDoseReason?, warnings[]}`。`doseMg` 為單次劑量；頻率代碼見 `DR_FREQ_LABEL`（`daily, bid, tid, q12h, q8h, q6h, tiw, biw, biw_tiw, am_pm`）。`am_pm`＝早晚劑量不同（目前僅 delamanid 16–<30 kg：早 50 mg、晚 25 mg）：`doseMg` 為早上劑量，每日總量一律讀 `dailyMg` 與 `split{amMg, pmMg}`，不可以 `doseMg × 次數` 推算。`doseMg:null` 時必有 `noDoseReason`。
- `LONG.build`：`{groupA[], groupB[], groupC[], effectiveCount, needFromC, needFromCWho, autoSelected[], expertSelect, note, childGuidance?}`；各組為 `{label, drugs[], items[{drug, name, usable, effective, state, stateLabel, reasons[], dst, doseLine}], doseLine}`。`phases` 只含 Group A、B 中可用者；Group C 候選與其參考劑量只在 `build.groupC`。`needFromC = max(0, 4 − effectiveCount)`（台灣：起始至少 4 種有效藥）；`needFromCWho` 為 WHO 之算法。XDR：`expertSelect:true`、`totalWeeks:null`。cycloserine 與 terizidone 為同一項（同類）：`intolerant` 列其一或 `dst.cs:'R'`，兩者皆不可用且不計為有效藥。

劑量之取捨（詳見各 `basis`／`alt`／`warnings`）：台灣指引明列之劑量為主（表 12-2、STREAM 劑量表、表 12-1 之成人固定劑量）；台灣只給範圍者與所有兒童，以 WHO Annex 4 體重分級定出實際劑量，並與表 12-1／表 13-2 比對：超過台灣表列上限 → 取台灣上限、WHO 值列於 `alt`；在上限內而超出 mg/kg 範圍 → 採 WHO 值並加 `DR_DOSE_SOURCES_DIFFER`。台灣規格湊不出者 `needsCompounding:true`、`tablets:null`。未滿 3 kg 不輸出劑量。

### `auditDrTbPrescription(patient, dr, rx)`

`rx = {regimenId?: 'auto'|處方代碼, items:[{drug|code, doseMg, frequency?}], weekOfTreatment?, plannedTotalWeeks?, bdqScheme?: 'loading_tiw'|'daily', events?: [事件，不含 regimenId]}`。藥物代碼見 `DR_DRUG_CODES`，別名見 `DR_DRUG_ALIASES`（`normalizeDrDrugCode()`；`ETO`／`TBN` 視為 `PTO` 並提示台灣無 ethionamide）。`doseMg` 為單次劑量，`frequency` 預設 `daily`。早晚劑量不同者有兩種輸入法，皆以每日總量比對：`{drug:'DLM', doseMg:50, pmDoseMg:25, frequency:'am_pm'}`（`am_pm` 時 `pmDoseMg` 必填），或以每日總量輸入 `{drug:'DLM', doseMg:75, frequency:'daily'}`。同一藥物不可分成兩個項目。

回傳 `{ok, verdict:'pass'|'caution'|'fail', verdictLabel, verdictQualifier, classification, findings[{level, code, title, detail, drug?, ruleId, cite, source}], matchedRegimen{id, name, confidence:'declared'|'exact'|'none'|'reference_only', confidenceLabel, differences[]}, comparison[{drug, name, prescribed, recommended, basisSource, result, resultLabel}], effectiveDrugCount, effectiveDrugs[], eventResults[], alerts, trace, limitations, tmtc}`。

- `verdict`：有 danger → `fail`；否則有 warning → `caution`；否則 `pass`（標示為「逐項比對相符」，不是「處方正確」）。`verdictQualifier` 一律含「抗藥性結核病處方應由 TMTC 團隊決定；本結果僅為逐項比對」。
- 劑量上限：超過所有適用來源中最高之上限才是 danger（`DR_AUD_DOSE_ABOVE_MAX`）；超過主要來源上限而在另一來源之內 → warning（`DR_AUD_DOSE_ABOVE_PRIMARY_MAX`，兩者並列）。
- `DR_AUD_QT_MONITOR`：已辨識之標準處方，其組成本身之延長 QT 藥物為 info（例行心電圖追蹤），故完全正確之處方 `verdict` 為 `pass`；心臟病史、併用其他延長 QT 藥物、QTc>500 ms、處方組成以外之延長 QT 藥物，或個人化處方時為 warning。
- bedaquiline：`loading_tiw` 為 400 mg 每日 × 2 週後 200 mg 每週 3 次；`daily` 為 200 mg 每日 × 8 週後 100 mg 每日。未指定 `bdqScheme` 時由劑量與頻率推定。

### `drTbCourseEvent(patient, dr, event)`

`event = {regimenId, type, ...參數}`；`type`（`DR_EVENT_TYPES`）：`bdq_interruption{days, duringLoading?}`、`lzd_permanent_stop{week}`、`lzd_dose_reduction{week, doseMg}`、`fq_resistance_found`、`mfx_intolerant`、`smear_positive{month}`、`culture_positive{month}`、`missed_doses{days}`、`drug_permanent_stop{drug}`、`new_resistance{drug}`、`pregnancy`、`drug_interruption{drug, days}`（BDQ 等同 `bdq_interruption`；其他藥物一律 `not_covered`）。別名見 `DR_EVENT_ALIASES`（`fq_resistance` → `fq_resistance_found`）。`type` 未提供或非字串 → `ok:false`；為本工具未收載之字串 → `ok:true`、`outcome:'not_covered'`、回傳之 `type` 為 `'unknown'`。

回傳 `{ok, regimenId, regimenName, type, outcome:'continue'|'modify'|'stop_regimen'|'needs_expert'|'not_covered', outcomeLabel, title, detail, actions[], source, cite, alsoCite?, ruleId, alerts, trace}`。`alsoCite` 僅於同一事件另有第二個來源之寫法時出現（目前為 BPaLM／BPaL／BPaLC 之 `missed_doses`：WHO 2026 指引 p. 91 與「超過 7 天才補足」之寫法不同，`detail` 兩者並列）。來源無明文 → `not_covered`（規則 `DR-EVT-NONE`）；兩處條文相衝突 → `needs_expert`，`detail` 兩說並列；條文之邊界值未定義者（bedaquiline 中斷恰 14、56 天）→ `not_covered`。

### 匯出之常數

`DR_LIMITATIONS[{code, category, topic, statement, handling, refs}]`（畫面與限制文件由此產生）、`DR_REGIMEN_LIST`、`DR_DRUG_CODES`、`DR_DRUG_ALIASES`、`DR_DRUG_LIST`、`DR_DST_KEYS`、`DR_FREQ_LABEL`、`DR_SITE_LABEL`、`DR_STATUS_LABEL`、`DR_RESULT_LABEL`、`DR_VERDICT_LABEL`、`DR_OUTCOME_LABEL`、`DR_AVAIL_LABEL`、`DR_SMEAR_GRADES`、`DR_EVENT_TYPES`、`DR_EVENT_ALIASES`、`DR_AVAILABILITY`、`DR_ACCESS_ROUTES`、`normalizeDrDrugCode()`。

### 最終輪新增（皆為新增欄位／匯出；既有欄位不變）

- **`comparison[].result`** 之值：`ok`（相符）｜`info`（相符（有備註）：劑量相符但該藥有資訊層級之備註，例如採用指引並列之另一給法）｜`caution`（需注意）｜`fail`（不符合）｜`not_checked`（未比對，例如 clavulanate）；取該藥各項發現中最嚴重者，`resultLabel` 為對應文字。
- **引用物件（cite）之旗標**：台灣指引 `{source:'TW', chapter, ref, quote?, text?}`；WHO／ATS `{source, doc, chapter, ref, quote?, text?, external:true, label}`；本工具慣例 `{source:'TOOL', chapter, ref, tool:true, label}`。`text` 與 `quote` 相同（`js/ui` 之 `citeLabel()`／`CiteChip` 讀 `external`、`tool`、`label`、`text`）。`source` 新增 `'ATS'`（`doc:'ATS25'|'ATS19'`）。
- **ATS 第三層補充參考**（規則 `DR-ATS-BPAL`、`DR-ATS-LONG`、`DR-ATS-DOSE`，`source:'ATS'`）：不改變任何主要劑量、療程與適用狀態。
  - `option.atsNotes[{id, title, detail, source:'ATS', cite, ruleId}]`：僅 `BPALM`、`BPAL`、`LONG` 有此欄；另於 `option.alerts` 加一則 `info`／`DR_ATS_REFERENCE`（已排除之處方不加）。資料在 `DR_ATS_NOTES`。
  - `LONG.build.needFromCAts = max(0, 5 − effectiveCount)`：依 ATS 2019「加強期至少 5 種有效藥」計；`expertSelect`、`needFromC`、狀態皆不受其影響。
  - 檢核之劑量上限（ruling 3 之「任一適用來源」）多一個來源：`ATS19_TABLE9_MAX`，目前僅 levofloxacin 1250 mg（ATS Table 9 唯一明文之上限）；因台灣表 12-1 之上限為 1500 mg，判定結果不變，僅多列一項並於 `trace` 記 `DR-ATS-DOSE`。
- **可得性**：`DR_AVAILABILITY[drug]` 與劑量行之 `availability` 新增 `licence:'licensed'|'project_import'|'unconfirmed'|'none'`、`licenceLabel`（`DR_LICENCE_LABEL`）、`product?`、`cdc?{doc, date, url, ref, quote}`（疾管署文件之依據；不帶 `source`）。`status` 之值域不變（`DR_AVAIL_LABEL`）。`DR_ACCESS_ROUTES` 新增 `programme`、`hospital`。
- **限制**：`DR_LIMITATIONS[]` 每項新增 `category`（`DR_LIMITATION_CATEGORIES[{id,label}]`：`internal|gap|diff|avail|tool|unverified`）。`docs/mdr/LIMITATIONS.md` 由 `node tools/gen-drtb-limitations.mjs` 產生（`--check` 只檢查；單元測試會比對檔案與產生器輸出）。
- **療程事件**：
  - 回傳之 `source` 一律等於 `cite.source`（亦等於規則之來源）；規則來源與原引用不同時，原引用移至 `alsoCite`（例如 `lzd_dose_reduction` 於 BPaLM：`source:'WHO'`、`cite` 為 WHO、`alsoCite` 為台灣 12.4.1）。
  - `drug_permanent_stop{drug:'LZD', week}`：有 `week` 時改依 `lzd_permanent_stop` 之規則判定（回傳之 `type` 為 `lzd_permanent_stop`）；未給 `week` 時維持「需專家」。
  - `DR_EVENT_TYPE_LABELS[type] = {label, params[{key, label, type:'number'|'boolean'|'drug', required, min?, max?, unit?}]}`：涵蓋 `DR_EVENT_TYPES` 全部（含 `drug_interruption`）；`min`／`max` 即引擎之驗證範圍。
- **供畫面使用之匯出**：`DR_TMTC_NOTE`、`DR_COMED_LABELS`（`dr.comeds` 之鍵→標籤）、`DR_INPUT_BOUNDS{labs{hb,plt,anc,qtcMs,altUln}, heightCm, neuropathyGrade, rx{doseMg, weekOfTreatment, plannedTotalWeeks, maxItems}, event{days, week, month, doseMg}}`、`DR_PRIOR_EXPOSURE_DRUGS[{key,label}]`、`DR_LICENCE_LABEL`、`DR_LIMITATION_CATEGORIES`、`DR_ATS_NOTES`。

### 藥品許可證資料（`drtb-licences.js`，由 `tools/build-drtb-licences.mjs` 產生）

- 來源：食藥署開放資料「全部藥品許可證資料集」（`DR_LICENCE_DATASET{name, publisher, url, fileDate, downloaded, rows, licences}`）。CSV（約 44 MB）不入版本庫；更新時執行 `node tools/build-drtb-licences.mjs <csv> --file-date YYYY-MM-DD --downloaded YYYY-MM-DD`，再執行 `node tools/gen-drtb-limitations.mjs`。
- `DR_LICENCES[drug] = {active[{licenceNo, nameZh, nameEn, form, strengthText|null, holder, validUntil, expired, tbIndication}], otherFormCount, cancelledCount, cancelled[{licenceNo, nameZh, nameEn, form, cancelDate, reason}]}`：`active`＝未註銷（`expired`＝有效日期早於資料檔日期但未註銷）；`cancelled` 僅於無未註銷許可證時列出最近 5 筆；`strengthText` 只取自品名；`tbIndication`＝適應症欄是否載有結核病。只收與結核病治療相關之給藥途徑與單方（篩選條件見工具檔頭）。
- `DR_AVAILABILITY[drug]` 與劑量行 `availability` 之 `licence` 改由此資料推得：`licensed`＝有未註銷之許可證；`project_import`＝無未註銷之許可證且疾管署文件載明專案進口；`none`＝無未註銷之許可證。另新增 `licenceNos[]`、`licenceSummary`（文字）。`status`（供應管道）與 `licence`（藥證）為兩件事：prothionamide、kanamycin 為 `status:'project_import'`＋`licence:'licensed'`（兩項事實並列，見限制 AV-13）；PAS 為 `status:'uncertain'`＋`licence:'licensed'`（規格不同，見 AV-14）。

### 健保用藥品項資料（`drtb-nhi.js`，由 `tools/build-drtb-nhi.mjs` 產生；僅供參考）

- 來源：健保署開放資料「健保用藥品項查詢項目檔」（`DR_NHI_DATASET{name, publisher, rId, url, asOf, provided, rows}`）。CSV（約 96 MB）不入版本庫；該網站自建置環境無法連線，檔案由使用者提供。更新：`node tools/build-drtb-nhi.mjs <csv> --as-of YYYY-MM-DD --provided YYYY-MM-DD [--licence-csv <食藥署 csv>]`，再執行 `node tools/gen-drtb-limitations.mjs`。
- `DR_NHI[drug] = {items[{code, nameEn, nameZh, ingredient, pack|null, form, price, validFrom, validTo|null, holder, category, atc, chapters[], licId, licenceNo|null, licenceState}], zeroPriceCount, otherFormCount}`：`items`＝有效期間涵蓋 `asOf` 且支付價大於 0 之品項（篩選條件同許可證）；`zeroPriceCount`＝現行支付價為 0.00 之品項數（資料集未說明其意義，本模組不解讀為「不給付」）；`licenceState`＝`active|expired|cancelled|not_in_list|not_found|ambiguous|no_licence_id`（標籤 `DR_NHI_LICENCE_STATE_LABEL`）。
- `DR_AVAILABILITY[drug].nhi`（劑量行之 `availability.nhi` 相同）＝`{listed, itemCount, zeroPriceCount, strengths[{strength, count, min, max}], chapters[], flaggedItems[{code, licenceState, licenceNo}], licensedNotListed[許可證字號], summary}`。不影響 `status`、`licence` 或任何劑量／適用判定。顯示時請一併顯示 `DR_NHI_CAVEAT`（健保收載不代表可依健保給付用於結核病；給付規定條文內容未查證，僅有章節編號）。

### 與既有函式之關係

`recommendTbRegimen()` 之 RMP 抗藥轉介結果新增 `drtbAvailable:true`，其餘欄位與行為不變。
