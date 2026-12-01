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
  ageMonths?: number,          // 選填；未滿 2 歲時可只給月齡
  weightKg: number,            // 1–300，必填
  sex?: 'M'|'F',
  pregnant?: boolean,          // 男性或 <10/>60 歲會被拒絕
  breastfeeding?: boolean,
  renal?: 'normal'|'ccr_lt30'|'hemodialysis',   // 預設 normal
  hiv?: { positive?:boolean, art?:'none'|'insti'|'pi_or_cobi'|'nnrti'|'other', cd4?:number },
  conditions?: { diabetes, malnutrition, alcoholism, chronicLiverDisease, peripheralNeuropathy, gout,
                 visualImpairment, anticoagulant, transplant, epilepsy, psychiatric,
                 hearingImpairment, myastheniaGravis }   // 皆 boolean，預設 false
}
```
`E.normalizePatient(input)` → `{ok, errors, patient}`；`patient` 另含 `isChild`、`renalImpaired`。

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
  notes:string[], alerts:Alert[], trace:Trace[], cite
}
```
範例：`E.calcDose('PZA', {ageYears:40, weightKg:62, renal:'ccr_lt30'})` → `doseMg:1500, frequency:'tiw'`。

`E.checkDoseAgainstRange(drugCode, doseMg, normalizedPatient, ctx?)` → `{status:'ok'|'low'|'high'|'over_max'|'contraindicated', mgPerKg, range, maxMg, recommendedMg, ref:DoseResult}`（需傳 `normalizePatient().patient`）。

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
| `tstInterpret({indurationMm, bcgVaccinated?, hiv?, immunosuppressed?})` | | `{cutoffMm:5|10, positive, detail, notes, trace}` |
| `igraInterpret({result:'positive'|'negative'|'indeterminate', nil?, mitogenMinusNil?})` | | `{action:'evaluate_treatment'|'no_treatment'|'repeat'|'treat_after_exclusion', detail, trace}` |
| `ltbiResume({regimenId, startDate, dosesTaken, lastDoseDate?, resumeDate})` | 完治期限＝開始日起第 `deadlineDays` 天（含開始日） | `{action:'continue'|'restart'|'completed', actionLabel, remainingDoses, deadlineDate, projectedEndDate, slackDays?, gapDays, needCxr, restart?:{startDate,doses,projectedEndDate,deadlineDate}, alerts, trace}` |
| `ltbiSwitch({fromId, dosesTaken, toId, indexResistantToOriginal?})` | | `{proportionCompleted, remainingDoses, toTotalDoses, frequency, alerts, trace}` |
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
- `buildIcs({events, calendarName?, now?})` → `{ok, ics:string, filename, eventCount}`（CRLF、75 octets 折行、`VTIMEZONE Asia/Taipei`、穩定 UID、`VALARM`）。下載：`new Blob([ics], {type:'text/calendar;charset=utf-8'})`。
- `googleCalendarUrl(IcsEvent)` → `{ok, url, hasExdates}`（Google 範本網址不支援 EXDATE；有中斷日請改用 .ics 匯入）。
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
