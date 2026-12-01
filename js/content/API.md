# js/content — 教學內容資料 API

純資料與純計分函式（無 DOM、零相依、ES modules）。所有項目皆附 `cite:{chapter, ref}` 與 `source:'TW'`。
數值事實均對照台灣結核病診治指引第七版原文；本目錄未使用 WHO／ATS 來源（題目解析中提到「美國指引 9–12 個月」係引述指引 7.9 自身的敘述）。

## drugs.js

```ts
DrugCard = { id, abbr, name, zh, line:'first'|'second'|'ltbi',
  mechanism:string,
  dose:{ adult:string, pediatric:string|null, max:string|null, notes:string[] },
  renal:string, pregnancy:string,
  adverse:{ common:string[], rare:string[] },
  monitoring:string[], interactions:string[], pearls:string[], food:string, cite, source }
FdcCard  = { id, line:'fdc', source:'TW', names:string[], components:{[drug]:mg}, dosing:{range:string, tablets:number, note?:string}[], notes:string[], cite }
```

| export | 說明 |
|---|---|
| `DRUG_CARDS: DrugCard[]` | 13 張：`INH, RMP, PZA, EMB, SM, RFB, RPT, FQ, KM_AMK, TBN, PAS, CS, LZD` |
| `FDC_CARDS: FdcCard[]` | `AKT4, AKT3, RFT, RFN300, RFN150, RHZ_PEDS, RH_PEDS, HP_FDC`；每張 `line:'fdc'`（`DrugCard.line` 僅 `first`｜`second`｜`ltbi`；UI 的「複方」分類對應 `FDC_CARDS`） |
| `getDrugCard(id)`, `getFdcCard(id)` | 找不到回傳 `null` |
| `searchDrugCards(text)` | 全文關鍵字搜尋 |

藥物卡為教學摘要文字；實際劑量計算請用 `js/engine`。

資料註記（如實呈現指引原文的模糊處，並說明引擎的處理方式）：
- 1HP rifapentine：指引原文「< 35 kg 300 mg；35-45 kg 450 mg；≥ 45 kg 600 mg」在 45 kg 重疊；卡片照原文引用並註明引擎於剛好 45 kg 採 600 mg。
- PZA／EMB（40–55、56–75、≥ 76 kg）與 AKT-4／AKT-3（30–37、38–54、55–70、≥ 71 kg）級距之間的體重指引未定義；卡片註明引擎在達到下一級距下限前沿用較低級距。
- rifamycin 與抗愛滋病毒藥物：RMP、RFB、RPT 三張卡的 `interactions` 依表 9-1 列出（rilpivirine、doravirine、etravirine、DRV/c、EVG/c、raltegravir 與每日 rifapentine、dolutegravir、bictegravir）；RFB 卡註明 9.3.1 內文與表 9-1／9-2 註的不一致。
- INH 與 pyridoxine：依情境分別引用 4.6.2-1（結核病治療中的孕婦「應同時開給」）、10.2.4（LTBI 孕婦及哺乳婦女「可同時補充」）、4.2-4（「可以考慮」之情形）、6.1.1（「一般不建議常規使用」但孕婦等「最好同時投予」）、4.7（CCr < 30「應加開」）。

## cases.js — 分支式情境模擬（16 則，真正的決策圖）

```ts
Case   = { id, title, audience:('clinician'|'public_health'|'student')[], topics:string[], patient:string, start:string, steps:{[id]:Step} }
Step   = { id, type:'decision', text, choices:Choice[], consequence?:true /* 後果場景：因先前非最佳選擇而進入，text 以「【後果】」開頭或承接後果情節 */ }
       | { id, type:'end', outcome:'good'|'acceptable'|'adverse', outcomeLabel:'理想結局'|'可接受結局'|'不良結局',
           text /* 以「【理想結局】」等字樣開頭 */, takeaways:string[], cite, source }
Choice = { id, label, score:0|1|2, correct:boolean /* score===2 */, feedback, next:string, cite, source }
```

圖的性質（`validateCase` 與測試強制）：
- DAG；每個決策恰有一個 2 分選項；同一幕的不同選項會通往不同的下一幕（後果場景、主線或結局）。
- 每則至少 3 個結局，涵蓋 good／acceptable／adverse，且全部可抵達；每則至少 1 個後果場景，且後果場景的最佳選項（補救）不會通往不良結局。
- 「全選最佳」的路徑唯一、結局為 good，其總分即 `validateCase().maxScore`；任何其他完整路徑的總分都較低。
- **有害選擇規則**：路徑中只要有 0 分選擇（`HARMFUL_SCORE`；不符合指引或有風險，含超過指引最大劑量），最多只能到「可接受結局」。每個理想結局帶 `ifHarmful`，指向自動產生的 `<id>_after_harm` 可接受結局（`afterHarm:true`）；`scoreCasePath`、`enumerateCasePaths` 依 `resolveEnding` 判定實際結局。只含 1 分選擇的路徑仍可到理想結局。
- 後果場景中的病程為教學用假設情節；處置依據與所有數值仍引自指引。
- `hiv-coinfection` 的 `x4` 以表 9-1／9-2 為準（嵌入酶抑制劑為最佳），並把指引 9.3.1 內文（PI 配 rifabutin 減半）與表格（rifabutin 與 DRV/c 不建議同時使用、ritonavir 已無法取得）的不一致明列為教學重點。

| export | 說明 |
|---|---|
| `CASES`, `getCase(id)` | id：`new-smear-positive, cavitary-month2-positive, retreatment-ltfu, drug-induced-hepatitis, emb-optic-neuritis, renal-hemodialysis, pregnancy, child-contact, hiv-coinfection, tb-meningitis, hr-tb, rr-mdr-referral, ltbi-regimen-choice, ltbi-interruption-switch, public-health-audit, pza-hyperuricemia` |
| `OUTCOME_LABELS`, `HARMFUL_SCORE`, `resolveEnding(case, endStep, harmful)` | 結局名稱；有害選擇的分數（0）；依是否含有害選擇取得實際結局節點 |
| `validateCase(case)` | `{ok, errors[], maxScore /* 最佳路徑滿分 */, decisionCount /* 最佳路徑決策數 */, totalDecisions /* 圖中所有決策場景數 */, bestPath:string[], endings:{id,outcome,afterHarm,reachable}[], pathCount, branching}` |
| `enumerateCasePaths(case)` | 所有完整路徑：`{choiceIds[], score, decisions, allBest, harmful, endingId, outcome}[]`（`endingId`／`outcome` 已套用有害選擇規則） |
| `scoreCasePath(caseId, choiceIds[])` | `{caseId, complete, score, maxScore /* 已走決策數×2 */, percent, caseMaxScore /* 最佳路徑滿分 */, optimal, harmful, outcome, outcomeLabel, tookDetour, path:{stepId,choiceId,score,correct,harmful,feedback,cite,consequence}[], currentStep, ending /* 已套用有害選擇規則 */}`；可傳入部分路徑以取得 `currentStep`（逐步互動用） |

## quiz.js — 題庫（109 題：單選 59、複選 8、數值 19、排序 11、配對 12）

```ts
Base    = { id:'q001'…, type, topic, audience[], level:1|2|3, prompt, explanation, cite, source }
single  = Base & { options:string[], answer:number }
multi   = Base & { options:string[], answer:number[] }
numeric = Base & { answer:number, unit:string, tolerance:number, compute:object /* 測試用之計算規格 */ }
order   = Base & { items:string[], answer:number[] /* items 索引，依正確先後 */ }
match   = Base & { left:string[], right:string[], answer:number[] /* 第 i 個 left 對應的 right 索引 */ }
```

| export | 說明 |
|---|---|
| `QUIZ`, `QUIZ_TOPICS`, `AUDIENCE_LABELS` | 題庫、主題清單、對象標籤（臨床醫師／公衛人員／學生） |
| `filterQuiz({topic?, audience?, level?, type?})` | 篩選 |
| `pickQuiz({count=10, seed=1, ...filter})` | 決定性抽題（同 seed 同結果） |
| `gradeAnswer(questionOrId, answer)` | `{correct, partial(0–1), expected, explanation, cite}`；numeric 接受字串輸入 |
| `gradeQuiz(questions, responses:{[id]:answer})` | `{total, answered, correct, percent, byTopic, results[]}` |

UI 呈現 order／match 題時應自行打亂顯示順序，但回傳的 answer 必須是原始索引。

## flows.js — 互動流程圖

```ts
Flow = { id, title, description, start, cite, source, nodes:{[id]:Node} }
Node = { id, type:'start'|'action', text, detail?, next, cite }
     | { id, type:'decision', text, detail?, options:{label,next}[], cite }
     | { id, type:'result', tone:'success'|'info'|'warning'|'danger', text, detail?, cite }
```

| export | 說明 |
|---|---|
| `FLOWS`, `getFlow(id)` | `tb-diagnosis`（圖 3-1）、`hepatotoxicity`（圖 5-1＋表 5-1）、`ltbi-pathway`（圖 10-1；2 歲至未滿 5 歲節點 `u5` 有三個選項：IGRA 陽性 → `treat`、TST 陽性 → `treat_pending_igra`、陰性 → `window`）、`ltbi-lft`（圖 10-2） |
| `walkFlow(flowId, choiceIndexes[])` | `{path:string[], end:Node, complete:boolean}` |
| `TREATMENT_TIMELINE` | `{phases:{id,label,startDay,endDay,drugs[],note,cite}[], milestones:{day,kind,label,detail,cite}[], recurring:{everyDays,kind,label,cite}[]}`；1 個月 = 30 天；`kind`：`baseline|lab|sputum|completion|followup|vision` |

## glossary.js

| export | 說明 |
|---|---|
| `GLOSSARY` | `{abbr, en, zh, zhMissing:boolean, note, kind:'term', cite, source}[]`（英文簡寫與中英文對照表） |
| `DRUG_ABBREVIATIONS` | `{abbr, en, zh, zhMissing, note, kind:'drug', …}[]`（藥品縮寫對照表，含複方成分）。指引對單方藥品只列英文全名：這些項目 `zh` 為空字串、`zhMissing:true`、`note` 為 `NO_ZH_NAME_NOTE`（不自行翻譯） |
| `REGIMEN_LETTERS` | 處方代碼單字母（H、R、E、Z、B、S、Q、T、K、P） |
| `lookupGlossary(text)` | 不分大小寫搜尋 |

## 測試

`node --test tests/content/`：診斷決策表與邊界值、trace 規則存在性、情境圖可達性／無環／終止、題庫答案唯一性（複選題窮舉子集合）、數值題由測試端獨立重算、流程圖走訪、藥物卡關鍵劑量比對。
