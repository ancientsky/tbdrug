// 不良反應判斷與重新給藥流程（第五章 5.2、表 5-1、5-2、圖 5-1；第十章 10.2.6、圖 10-2）
import { calcDose } from './dosing.js';
import { normalizePatient, failure, fire, alert, cite, isNum, isIsoDate, addDays, rifamycinForArt, hivRifamycinAdvice } from './util.js';
export { intoleranceRegimen, TABLE_5_3 } from './regimen.js';

const C5 = (r) => cite('第五章', r);
const C10 = (r) => cite('第十章', r);

/**
 * 肝炎判定與處置。
 * @param {{context?:'tb'|'ltbi', astXuln?:number, altXuln:number, baselineXuln?:number, symptomatic?:boolean,
 *   totalBilirubin?:number, severeTbOrInfectious?:boolean, severeOrJaundice?:boolean}} input
 *   astXuln/altXuln：目前數值為正常上限之倍數；baselineXuln：治療前肝功能為正常上限之倍數（預設 1）。
 */
export function assessHepatitis(input) {
  const i = input || {};
  const ctx = i.context || 'tb';
  const errors = [];
  if (!['tb', 'ltbi'].includes(ctx)) errors.push({ field: 'context', code: 'INVALID_INPUT', message: "context 需為 'tb' 或 'ltbi'" });
  if (!isNum(i.altXuln) || i.altXuln < 0 || i.altXuln > 500) errors.push({ field: 'altXuln', code: 'INVALID_INPUT', message: '請輸入 ALT 為正常上限的倍數（0–500）' });
  if (i.astXuln != null && (!isNum(i.astXuln) || i.astXuln < 0 || i.astXuln > 500)) errors.push({ field: 'astXuln', code: 'INVALID_INPUT', message: 'AST 倍數不合理' });
  if (i.baselineXuln != null && (!isNum(i.baselineXuln) || i.baselineXuln < 0 || i.baselineXuln > 500)) errors.push({ field: 'baselineXuln', code: 'INVALID_INPUT', message: '治療前肝功能倍數不合理' });
  if (i.totalBilirubin != null && (!isNum(i.totalBilirubin) || i.totalBilirubin < 0 || i.totalBilirubin > 80)) errors.push({ field: 'totalBilirubin', code: 'INVALID_INPUT', message: 'total bilirubin 數值不合理' });
  if (errors.length) return failure(errors);
  const trace = [], alerts = [], steps = [];
  const peak = ctx === 'ltbi' ? i.altXuln : Math.max(i.altXuln, isNum(i.astXuln) ? i.astXuln : 0);
  const base = isNum(i.baselineXuln) ? i.baselineXuln : 1;
  const bili = isNum(i.totalBilirubin) ? i.totalBilirubin : null;
  const sym = !!i.symptomatic;
  const inputs = { peakXuln: peak, baselineXuln: base, symptomatic: sym, totalBilirubin: bili };
  let hepatitis = false, basis = '', bilirubinCaution = false;
  if (base <= 2) {
    if (!sym && peak > 5) { hepatitis = true; basis = '無症狀，肝功能 > 正常值 5 倍'; fire(trace, 'ADR-HEP-ASYM5', inputs, '符合肝炎定義'); }
    else if (sym && peak > 3) { hepatitis = true; basis = '有肝炎症狀，肝功能 > 正常值 3 倍'; fire(trace, 'ADR-HEP-SYMP3', inputs, '符合肝炎定義'); }
    if (bili != null && bili > 3) { hepatitis = true; basis = basis ? basis + '；total bilirubin > 3 mg/dL' : 'total bilirubin > 3 mg/dL'; fire(trace, 'ADR-HEP-BILI3', inputs, '符合肝炎定義'); }
  } else {
    if (peak > 2 * base) { hepatitis = true; basis = '治療前肝功能 > 正常值 2 倍，目前超過治療前 2 倍'; fire(trace, 'ADR-HEP-BASE-ABN-2X', inputs, '符合肝炎定義'); }
    else if (bili != null && bili > 3) {
      bilirubinCaution = true;
      alerts.push(alert('danger', 'HEP_BILI_ABN_BASE', 'total bilirubin >3 mg/dL：需立即臨床評估（本工具之警示）', '圖 5-1 與 5.2.2 1-1 對治療前肝功能高於正常值 2 倍者，僅以「肝功能超過治療前 2 倍」定義肝炎，total bilirubin >3 mg/dL 僅列於治療前肝功能正常者之定義，故本工具未自動判定為肝炎。惟明顯高膽紅素血症可能代表嚴重肝損傷或膽道阻塞：請立即由醫師評估是否停藥、複驗肝功能/凝血功能並會診肝膽腸胃科（此為本工具之安全警示，非指引原文）。', C5('圖 5-1、5.2.2 1-1'), 'TOOL'));
    }
  }
  const out = { ok: true, context: ctx, hepatitis, basis, bilirubinCaution, alerts, trace, steps, errors: [] };
  if (ctx === 'ltbi' && !hepatitis && isNum(i.astXuln) && (i.astXuln > 5 || (sym && i.astXuln > 3))) {
    fire(trace, 'ADR-LTBI-AST', { astXuln: i.astXuln, altXuln: i.altXuln, symptomatic: sym }, 'AST 明顯升高：警示並建議複驗');
    out.astWarning = true;
    alerts.push(alert('warning', 'LTBI_AST_ELEVATED', `AST 為正常上限 ${i.astXuln} 倍，但 ALT 未達圖 10-2 之肝炎定義`, '圖 10-2 以 ALT（GPT）與 total bilirubin 定義 LTBI 治療中之肝炎，故本工具未判定為肝炎；惟 AST 明顯升高仍不可忽略，請儘速複驗肝功能、評估肝炎症狀與其他原因（飲酒、病毒性肝炎、肌肉來源等），並由醫師判斷是否暫停用藥。', C10('圖 10-2、10.2.6')));
  }
  if (ctx === 'ltbi') {
    if (hepatitis) {
      fire(trace, 'ADR-LTBI-HEP', inputs, '建議停藥，支持療法，追蹤至 ≤ 正常值上限 2 倍');
      out.action = 'stop'; out.actionLabel = '符合肝炎定義：建議停藥';
      steps.push('先停藥並衛教病人；了解是否有其他肝炎風險（如慢性病毒性肝炎）並予以治療，給予支持療法。');
      steps.push('通常 2 週後肝指數會下降 1/2；若無不適或危險因子，可 2 週甚至 1 個月後再追蹤，直到回到正常值上限 2 倍之內。');
      steps.push('若符合過敏定義，不建議同樣處方 re-challenge，可嘗試轉換其他處方。');
      alerts.push(alert('danger', 'LTBI_HEPATITIS', 'LTBI 治療中肝炎：建議停藥', `${basis}。`, C10('10.2.6、圖 10-2')));
    } else if (bilirubinCaution) {
      { // 圖 5-1 未定義此情況：不得輸出「繼續治療／不必停藥」
      fire(trace, 'ADR-HEP-BILI-EVAL', inputs, 'total bilirubin >3 mg/dL（治療前肝功能已異常）：圖 5-1 未定義，需立即臨床評估');
      out.action = 'clinical_evaluation'; out.actionLabel = 'total bilirubin >3 mg/dL：圖 5-1 未定義此情況，需立即臨床評估（不可逕行繼續用藥）';
      steps.push('治療前肝功能已高於正常值 2 倍者，圖 5-1 僅以「肝功能超過治療前 2 倍」定義肝炎，未說明 total bilirubin >3 mg/dL 而肝功能未達此標準時之處置；本工具無法判定可否繼續用藥。');
      steps.push('請立即由主治醫師評估（症狀、黃疸、凝血功能、其他肝膽疾病與藥物），決定是否暫停肝毒性藥物，並於短期內複驗肝功能與 bilirubin；必要時照會肝膽腸胃科及結核病專家。');
      out.cite = C10('10.2.6、圖 10-2');
      return out;
      }
    } else {
      fire(trace, 'ADR-LTBI-HEP-NONE', inputs, '未達肝炎定義：繼續治療並每月回診評估');
      out.action = 'continue'; out.actionLabel = '未達肝炎定義：可繼續治療';
      steps.push('治療過程每月回診評估；有肝炎症狀或醫師認為有需要時檢驗肝功能，達肝炎定義則建議停藥。');
    }
    out.cite = C10('10.2.6、圖 10-2');
    return out;
  }
  if (!hepatitis) {
    if (bilirubinCaution) { // 圖 5-1 未定義此情況：不得輸出「繼續治療／不必停藥」
      fire(trace, 'ADR-HEP-BILI-EVAL', inputs, 'total bilirubin >3 mg/dL（治療前肝功能已異常）：圖 5-1 未定義，需立即臨床評估');
      out.action = 'clinical_evaluation'; out.actionLabel = 'total bilirubin >3 mg/dL：圖 5-1 未定義此情況，需立即臨床評估（不可逕行繼續用藥）';
      steps.push('治療前肝功能已高於正常值 2 倍者，圖 5-1 僅以「肝功能超過治療前 2 倍」定義肝炎，未說明 total bilirubin >3 mg/dL 而肝功能未達此標準時之處置；本工具無法判定可否繼續用藥。');
      steps.push('請立即由主治醫師評估（症狀、黃疸、凝血功能、其他肝膽疾病與藥物），決定是否暫停肝毒性藥物，並於短期內複驗肝功能與 bilirubin；必要時照會肝膽腸胃科及結核病專家。');
      out.cite = C5('5.2.1-1-1、圖 5-1');
      return out;
    }
    fire(trace, 'ADR-HEP-NONE', inputs, '輕微肝功能異常：不必停藥，追蹤肝功能、繼續治療');
    out.action = 'continue'; out.actionLabel = '未達肝炎定義：追蹤肝功能，繼續治療';
    steps.push('密切觀察或症狀治療即可，不必停藥；追蹤肝功能。');
    steps.push('建議病人避免飲酒、自行服用其他藥物、補品或健康食品。');
    out.cite = C5('5.2.1-1-1、圖 5-1');
    return out;
  }
  fire(trace, 'ADR-HEP-STOP-ALL', inputs, '停止原本抗結核藥物');
  alerts.push(alert('danger', 'HEPATITIS', '符合肝炎定義：停止原本抗結核藥物', `${basis}。除非非常確定由某一特定藥物所致，否則建議停止所有抗結核藥物，並鑑別病毒性、酒精性及其他原因。`, C5('5.2.1-2、5.2.2-1、圖 5-1')));
  steps.push('鑑別診斷：藥物性（INH、RMP、PZA、FQ）、病毒性肝炎（B、C 型肝炎發作，檢測病毒量）、酒精性、其他肝毒性藥物。');
  if (i.severeTbOrInfectious) {
    fire(trace, 'ADR-HEP-URGENT-REGIMEN', { severeTbOrInfectious: true }, '針劑 + FQ + EMB');
    out.action = 'stop_and_bridge'; out.actionLabel = '停止原處方，改以 針劑 + FQ + EMB 治療';
    steps.push('結核病情嚴重（如併發 ARDS、結核性腦膜炎）或具高傳染力且無法適當隔離：以一種針劑（其他藥物為一線藥時選 SM；併用 FQ 時建議 KM）、EMB、加上一種 FQ 治療；FQ 也可能造成肝炎，仍須持續追蹤肝功能。');
  } else {
    out.action = 'stop_all'; out.actionLabel = '停止所有抗結核藥物，待肝功能恢復後逐一加藥';
  }
  fire(trace, 'ADR-HEP-FOLLOW', {}, '每週追蹤肝功能 1–2 次至 < 正常值 3 倍或接近治療前');
  steps.push('肝功能未恢復正常或未下降至正常上限 3 倍以下時，每週追蹤肝功能 1–2 次。');
  fire(trace, 'ADR-HEP-RECHALLENGE', { severeOrJaundice: !!i.severeOrJaundice }, '依 INH→RMP→PZA 順序漸進式給藥（表 5-1）');
  steps.push('肝功能恢復或下降至正常上限 3 倍以下（或接近治療前）後，依 INH→RMP→PZA 順序進行小量漸進式給藥試驗（表 5-1）；過程中可同時使用足夠劑量的 EMB，成功加上足夠有效藥物後可停止針劑。');
  out.includePza = true;
  if (i.severeOrJaundice || (bili != null && bili > 3)) {
    fire(trace, 'ADR-HEP-NO-PZA', { severeOrJaundice: !!i.severeOrJaundice, totalBilirubin: bili }, '成功加回 INH、RMP 後不建議再試 PZA');
    out.includePza = false;
    steps.push('藥物性肝炎嚴重或合併黃疸：成功重新使用 INH 及 RMP 之後，不建議嘗試加入 PZA（療程改為 9 個月，參考表 5-3）。');
  }
  steps.push('如確定為 B 型肝炎急性發作，且 PT 延長超過 3 秒或 bilirubin >2 mg/dL，可照會肝膽腸胃科開立抗 B 型肝炎病毒藥物。');
  out.cite = C5('5.2.2-1、圖 5-1、表 5-1');
  return out;
}

const ADR_TYPES = ['uric_acid', 'renal', 'vision', 'rash', 'gi', 'cytopenia', 'neuropathy', 'flu_like', 'hearing'];

/**
 * 其他不良反應處置（5.2.1、5.2.2）。
 * @param {{type:string, uricAcid?:number, arthritis?:'none'|'mild'|'severe', creatinineRise?:number, severity?:'mild'|'moderate'|'severe'}} input
 */
export function assessAdr(input) {
  const i = input || {};
  if (!ADR_TYPES.includes(i.type)) return failure([{ field: 'type', code: 'INVALID_INPUT', message: `不良反應類型需為 ${ADR_TYPES.join(' / ')}` }]);
  const trace = [], alerts = [], steps = [];
  const out = { ok: true, type: i.type, alerts, trace, steps, errors: [] };
  const set = (action, label) => { out.action = action; out.actionLabel = label; };
  const sev = i.severity || 'mild';
  if (i.severity != null && !['mild', 'moderate', 'severe'].includes(i.severity)) return failure([{ field: 'severity', code: 'INVALID_INPUT', message: 'severity 需為 mild / moderate / severe' }]);
  switch (i.type) {
    case 'uric_acid': {
      if (!isNum(i.uricAcid) || i.uricAcid < 0 || i.uricAcid > 40) return failure([{ field: 'uricAcid', code: 'INVALID_INPUT', message: '請輸入血清尿酸值（mg/dL）' }]);
      const arth = i.arthritis || 'none';
      if (i.aki) {
        // 5.2.1 2-4、5.2.2-7：高尿酸血症併急性腎功能惡化 → 停止抗結核藥物、安排檢查或照會腎臟科；不建議 NSAID（腎毒性）
        fire(trace, 'ADR-URIC-AKI', { uricAcid: i.uricAcid, arthritis: arth, aki: true }, '停止抗結核藥物並鑑別腎功能惡化原因；照會腎臟科；不使用 NSAID');
        set('stop_all', '高尿酸血症併急性腎功能惡化：停止抗結核藥物並鑑別原因'); out.stopDrugs = ['ALL'];
        steps.push('高尿酸血症併急性腎功能惡化（5.2.1 2-4）：停止抗結核藥物治療（PZA 尤應停用），並安排進一步檢查或照會腎臟科醫師鑑別診斷（高尿酸造成 crystal uropathy、RMP 導致 interstitial nephritis，或其他原因之急性腎損傷；5.2.2-7）。');
        steps.push('腎功能惡化時不建議使用非類固醇抗發炎藥物（NSAID）止痛；亦不建議使用 allopurinol（與 PZA 有交互作用）。止痛方式請與腎臟科討論。');
        steps.push('待腎功能恢復或穩定後，再逐一上藥；PZA 是否重新使用請與專家討論（停用 PZA 之處方見表 5-3）。');
        alerts.push(alert('danger', 'URIC_AKI', '高尿酸血症併急性腎功能惡化：停止抗結核藥物並照會腎臟科', '一旦發現腎功能惡化，除了停止抗結核藥物治療以外，也應安排進一步檢查或照會腎臟科醫師鑑別診斷；待腎功能恢復或穩定後再逐一上藥。此時不可使用 NSAID。', C5('5.2.1-2-4、5.2.2-7')));
      } else if (i.uricAcid > 13 && arth !== 'severe' && i.afterHydrationAndDiet !== true) {
        // 5.2.1 2-4／5.2.2-6：須「已經攝取足夠水分且接受低普林飲食之後」尿酸仍 >13 mg/dL 才停用 PZA
        fire(trace, 'ADR-URIC-RECHECK', { uricAcid: i.uricAcid, afterHydrationAndDiet: i.afterHydrationAndDiet ?? null }, '先補充水分與低普林飲食後複驗；仍 >13 mg/dL 則停用 PZA');
        set('recheck_after_measures', '尿酸 >13 mg/dL：先確認已攝取足夠水分並採低普林飲食後複驗；仍 >13 mg/dL 即停用 PZA');
        out.needsInput = ['afterHydrationAndDiet'];
        steps.push('指引之停藥條件為「已經攝取足夠水分且接受低普林飲食之後，血清尿酸值仍高於 13 mg/dL」（5.2.1 2-4、5.2.2-6）。請先確認病人已足量飲水並採低普林飲食，短期內複驗尿酸。');
        steps.push('複驗仍高於 13 mg/dL，或出現嚴重無法緩解之痛風症狀、急性腎功能惡化：停用 PZA（或依情況停止抗結核藥物）。');
        alerts.push(alert('warning', 'URIC_RECHECK', '尿酸 >13 mg/dL：請確認水分與飲食措施後複驗', '尚未確認已採足夠水分與低普林飲食之措施；若措施後仍 >13 mg/dL 應停用 PZA。', C5('5.2.1-2-4、5.2.2-6')));
      } else if (i.uricAcid > 13 || arth === 'severe') {
        fire(trace, 'ADR-URIC-STOP', { uricAcid: i.uricAcid, arthritis: arth, aki: !!i.aki }, '停用 PZA；NSAID 緩解；不用 allopurinol');
        set('stop_drug', '停止使用 PZA'); out.stopDrugs = ['PZA'];
        steps.push('已攝取足夠水分並接受低普林飲食後，仍症狀嚴重或尿酸 >13 mg/dL：停止使用 PZA。');
        steps.push('可給予一般非類固醇止痛藥緩解症狀；因與 PZA 有交互作用，不建議使用 allopurinol（第五章 5.2.2-6）。');
        steps.push('若需長期使用 PZA，可考慮採用 benzbromarone 類降尿酸藥治療高尿酸血症（出處：第六章 6.1.3 4-2）。');
        steps.push('停用 PZA 後療程需調整（參考表 5-3：無法使用 Z → 9HRE / 9HR(E)）。');
        alerts.push(alert('warning', 'URIC_STOP', '停止使用 PZA', '嚴重無法緩解之痛風、尿酸仍高於 13 mg/dL、或高尿酸血症併急性腎功能惡化。', C5('5.2.1-2-4、5.2.2-6')));
      } else {
        fire(trace, arth === 'mild' ? 'ADR-ARTHRALGIA' : 'ADR-URIC', { uricAcid: i.uricAcid, arthritis: arth }, '不停藥：多喝水、低普林飲食');
        set('continue', '不必停藥');
        steps.push('尿酸 ≤13 mg/dL、無關節炎症狀：請病人多喝水並攝取低普林飲食，暫不停藥也不使用降尿酸藥物。');
        if (arth === 'mild') steps.push('輕度痛風、關節酸痛：先以短暫 NSAID 作症狀處理；仍須鑑別其他關節炎原因。');
      }
      out.cite = C5('5.2.1、5.2.2-6'); break;
    }
    case 'renal': {
      if (!isNum(i.creatinineRise) || i.creatinineRise < -20 || i.creatinineRise > 30) return failure([{ field: 'creatinineRise', code: 'INVALID_INPUT', message: '請輸入 creatinine 較用藥前上升值（mg/dL）' }]);
      if (i.creatinineRise > 0.5) {
        fire(trace, 'ADR-RENAL-STOP', { creatinineRise: i.creatinineRise }, '停止抗結核藥物並鑑別原因');
        set('stop_all', '停止抗結核藥物治療，鑑別腎功能惡化原因');
        steps.push('使用抗結核藥物後 creatinine 上升超過 0.5 mg/dL：停止抗結核藥物；鑑別高尿酸 crystal uropathy、RMP 間質性腎炎、腎前/腎後因素。');
        steps.push('安排進一步檢查或照會腎臟科；待腎功能恢復或穩定後再逐一上藥。');
        alerts.push(alert('danger', 'RENAL_STOP', '腎功能惡化：停藥並鑑別診斷', 'creatinine 上升超過 0.5 mg/dL。', C5('5.2.1-2-6、5.2.2-7')));
      } else {
        fire(trace, 'ADR-RENAL-WATCH', { creatinineRise: i.creatinineRise }, '未達停藥標準：追蹤腎功能');
        set('continue', '未達停藥標準，持續追蹤腎功能');
        steps.push('creatinine 上升未超過 0.5 mg/dL：持續追蹤，留意其他腎功能惡化原因；CCr <30 mL/min 時依 4.7 調整 EMB、PZA 頻率。');
      }
      out.cite = C5('5.2.1-2-6、5.2.2-7'); break;
    }
    case 'vision': {
      if (sev === 'mild') {
        fire(trace, 'ADR-VISION-MILD', { severity: sev }, '先停 EMB，密切觀察，照會眼科');
        set('stop_drug', '先停止 EMB，密切觀察'); out.stopDrugs = ['EMB'];
        steps.push('輕微視力模糊：先停止 EMB，之後密切觀察；照會眼科醫師。');
      } else {
        fire(trace, 'ADR-VISION-STOP', { severity: sev }, '立即停止所有可能具視神經毒性之藥物');
        set('stop_drug', '立即停止可能產生視神經毒性的藥物'); out.stopDrugs = ['EMB', 'INH', 'RFB', 'TBN', 'LZD'];
        steps.push('嚴重視力傷害：立即停止可能產生視神經毒性的藥物（EMB、INH、rifabutin、ethionamide/prothionamide、clofazimine、linezolid 等）；注意處方是否有藥物種類不足的問題。');
        steps.push('照會眼科醫師。');
        alerts.push(alert('danger', 'VISION', '視力惡化：須停藥', '視力惡化屬須停藥之不良反應。', C5('5.2.1-2-3、5.2.2-3')));
      }
      if (sev === 'mild') steps.push('停用 EMB 後處方調整參考表 5-3（無法使用 E：2HRZ/4HR）。');
      else steps.push('停用之藥物不只 EMB（含 INH、rifabutin、prothionamide、linezolid 等）：務必注意處方藥物種類是否不足（5.2.2-3-2），不可僅以「無法使用 EMB」之表 5-3 處方接續；請依實際停用之藥物查表 5-3（如同時停用 INH 與 EMB：2RZKQT/7RZQ 或 9RZQ），並與結核病專家討論。');
      out.cite = C5('5.2.2-3'); break;
    }
    case 'rash': {
      if (sev === 'severe') {
        fire(trace, 'ADR-RASH-SEVERE', { severity: sev }, '立即停止所有抗結核藥物；緩解後依表 5-2 減敏');
        set('stop_all', '立即停止所有抗結核藥物');
        steps.push('嚴重無法緩解之皮疹、搔癢或併發 TEN、Stevens-Johnson syndrome：立即停止所有抗結核藥物。');
        steps.push('待症狀完全解除後，依 INH→RMP→EMB→PZA 順序，由小劑量至足夠劑量進行減敏試驗（表 5-2）；過程應儘量縮短，菌量大時可輔以針劑。');
        steps.push('只有在出現較嚴重的過敏反應時，才可考慮使用類固醇（如每天 prednisolone 10–15 mg 分 2–3 次口服）。');
        alerts.push(alert('danger', 'RASH_SEVERE', '嚴重皮膚反應：停止所有抗結核藥物', '第一線藥物中每種藥物都可能產生皮疹。', C5('5.2.1-2-2、5.2.2-2')));
      } else {
        fire(trace, 'ADR-RASH-MILD', { severity: sev }, '不必停藥：觀察或抗組織胺');
        set('continue', '不必停藥');
        steps.push('輕微皮膚搔癢/皮疹：觀察即可（多於 2 週內自行減輕或消失），或開立抗組織胺緩解。');
        if (sev === 'moderate') steps.push('症狀較明顯者使用抗組織胺；鎮靜效果越強者效果越佳，但須注意頭暈、嗜睡。');
      }
      out.cite = C5('5.2.2-2'); break;
    }
    case 'gi': {
      if (sev === 'severe') {
        fire(trace, 'ADR-GI-SEVERE', { severity: sev }, '停止所有抗結核藥物；改善後依 INH→RMP→EMB→PZA 逐一加回');
        set('stop_all', '立即停止所有抗結核藥物');
        steps.push('症狀嚴重：立即停止所有抗結核藥物，待症狀改善後依 INH→RMP→EMB→PZA 順序逐一加入足夠之抗結核藥物。務必先檢驗肝功能以排除肝炎。');
      } else {
        fire(trace, 'ADR-GI-MILD', { severity: sev }, '不必停藥：改飯後/睡前服用或併用腸胃藥');
        set('continue', '不必停藥');
        steps.push('腸胃不適約 2 週內會自行減緩；可改為飯後或與食物一起服用、睡前給藥，或併用腸胃道藥物。');
      }
      out.cite = C5('5.2.1-1-5、5.2.2-4'); break;
    }
    case 'cytopenia': {
      if (sev === 'severe') {
        fire(trace, 'ADR-CYTOPENIA', { severity: sev }, '立即停止所有抗結核藥物；恢復後依 INH→EMB→PZA 漸進給藥');
        set('stop_all', '立即停止所有抗結核藥物');
        steps.push('嚴重貧血、血小板下降、紫斑、白血球低下或泛血球寡少：立即停止所有抗結核藥物。');
        steps.push('最常見引發藥物為 rifabutin，其次為 RMP；待血球恢復後依 INH→EMB→PZA 順序漸進式給藥，並儘可能確認 PZA 藥物敏感性。');
        alerts.push(alert('danger', 'CYTOPENIA', '嚴重血球減少：停止所有抗結核藥物', '', C5('5.2.1-2-5、5.2.2-5')));
      } else {
        fire(trace, 'ADR-CYTOPENIA-WATCH', { severity: sev }, '未達嚴重程度：密切追蹤 CBC');
        set('continue', '密切追蹤 CBC');
        steps.push('未達嚴重程度：密切追蹤 CBC；使用 rifabutin 者尤須注意白血球低下。');
      }
      out.cite = C5('5.2.2-5'); break;
    }
    case 'neuropathy':
      if (sev === 'severe' || sev === 'moderate') {
        // 5.2.1-1-6 僅就「輕微」末梢神經麻木說明不必停藥；較嚴重者依 5.2.1-2 之原則處理（確定由特定藥物所致可直接停止該藥）
        fire(trace, 'ADR-SEVERE-OTHER', { type: 'neuropathy', severity: sev }, '非輕微之周邊神經病變：停用可疑藥物並評估');
        set('stop_suspected', sev === 'severe' ? '嚴重周邊神經病變：停用可疑藥物並立即評估' : '中度周邊神經病變：評估並考慮停用可疑藥物'); out.stopDrugs = ['INH'];
        steps.push('指引僅說明「輕微」末梢神經麻木可使用 pyridoxine 改善（5.2.1-1-6）；症狀非輕微時不可僅以 pyridoxine 處理而繼續原處方。');
        steps.push('停用最可能之藥物（INH；處方含 linezolid、cycloserine 者亦須考慮），給予 pyridoxine，並鑑別其他原因（糖尿病、酒精、營養不良、腎功能不全）；必要時照會神經科。停藥後之處方見表 5-3。');
        alerts.push(alert(sev === 'severe' ? 'danger' : 'warning', 'NEUROPATHY_SEVERE', '周邊神經病變非輕微：不可僅補充 pyridoxine 而繼續用藥', '須停藥之原則（5.2.1-2）：若確定不良反應由某一特定藥物所致可直接停止該藥，否則建議停止所有抗結核藥物，俟改善後逐一嘗試。', C5('5.2.1-2、5.2.1-1-6'), 'TOOL'));
        out.cite = C5('5.2.1-2、5.2.1-1-6'); break;
      }
      fire(trace, 'ADR-NEUROPATHY', {}, '輕微末梢神經麻木：使用 pyridoxine');
      set('continue', '不必停藥，給予 pyridoxine');
      steps.push('輕微的末梢神經麻木，可以使用 pyridoxine 改善。');
      out.cite = C5('5.2.1-1-6'); break;
    case 'flu_like':
      if (sev === 'severe') {
        fire(trace, 'ADR-SEVERE-OTHER', { type: 'flu_like', severity: sev }, '嚴重類流感症狀／發燒：評估並考慮停藥');
        set('clinical_evaluation', '嚴重類流感症狀：需立即臨床評估，考慮停用可疑藥物');
        steps.push('指引所述為一般類流感症狀之處理（心理支持、睡前服藥、退燒藥；5.2.1-1-7、5.2.2-8）。症狀嚴重（如呼吸短促、持續高燒、無法規則服藥）時不可僅觀察：請立即評估是否為藥物熱、過敏反應或其他原因（含免疫重建、合併感染）。');
        steps.push('若判斷為藥物所致且無法緩解：依 5.2.1-2 停止可疑藥物（常為 RMP）或所有抗結核藥物，俟改善後逐一嘗試用藥。');
        alerts.push(alert('danger', 'FLU_SEVERE', '嚴重類流感症狀：不可僅觀察', '請立即臨床評估；必要時停藥並逐一嘗試用藥以找出致病藥物（5.2.1-2）。', C5('5.2.1-2、5.2.2-8'), 'TOOL'));
        out.cite = C5('5.2.1-2、5.2.2-8'); break;
      }
      fire(trace, 'ADR-FLU', {}, '心理支持、睡前服藥或 acetaminophen');
      set('continue', '不必停藥');
      steps.push('類流感症狀（多與 RMP/INH 有關）：給予心理支持或改為睡前服藥，或使用 acetaminophen 退燒、止痛；一般會自行恢復。');
      out.cite = C5('5.2.1-1-7、5.2.2-8'); break;
    case 'hearing':
      fire(trace, 'ADR-HEARING', {}, '停用針劑藥物');
      set('stop_drug', '停用針劑藥物'); out.stopDrugs = ['SM', 'KM', 'AMK'];
      steps.push('聽力、平衡功能障礙：停用針劑藥物。');
      out.cite = C5('5.2.2-9'); break;
    default:
  }
  return out;
}

const HEP_PZA_NOTE = '__HEP_PZA_NOTE__';
const T51 = [
  [1, 1, 'INH', 100], [2, 2, 'INH', 200], [3, 5, 'INH', 'full', true],
  [6, 6, 'RMP', 150], [7, 7, 'RMP', 300], [8, 10, 'RMP', 'full', true],
  [11, 11, 'PZA', 250], [12, 12, 'PZA', 500], [13, 13, 'PZA', 'full', true],
];
const T52 = [
  [1, 1, 'INH', 50], [2, 2, 'INH', 100], [3, 3, 'INH', 300],
  [4, 4, 'RMP', 150], [5, 5, 'RMP', 300], [6, 6, 'RMP', 'full'],
  [7, 7, 'EMB', 200], [8, 8, 'EMB', 400], [9, 9, 'EMB', 'full'],
  [10, 10, 'PZA', 250], [11, 11, 'PZA', 500], [12, 12, 'PZA', 'full'],
];

/**
 * 重新給藥/減敏流程（表 5-1 肝炎、表 5-2 皮疹），依病人體重計算 full dose 並標上日期。
 * @param {{type:'hepatitis'|'rash', patient:object, startDate:string, includePza?:boolean}} input
 *   startDate 為表中第 0 天（肝炎：檢測肝功能之日）。
 */
export function rechallengeSchedule(input) {
  const i = input || {};
  const errors = [];
  if (!['hepatitis', 'rash'].includes(i.type)) errors.push({ field: 'type', code: 'INVALID_INPUT', message: "type 需為 'hepatitis' 或 'rash'" });
  if (!isIsoDate(i.startDate)) errors.push({ field: 'startDate', code: 'INVALID_INPUT', message: '起始日格式需為 YYYY-MM-DD' });
  const n = normalizePatient(i.patient);
  errors.push(...n.errors);
  if (errors.length) return failure(errors, { steps: [] });
  const p = n.patient, trace = [], alerts = [];
  const full = {};
  for (const d of ['INH', 'RMP', 'RFB', 'EMB', 'PZA']) { full[d] = calcDose(d, p); if (d === 'RFB') continue; for (const a of full[d].alerts) if (!alerts.some((x) => x.code === a.code && x.title === a.title)) alerts.push(a); }
  const table = i.type === 'hepatitis' ? T51 : T52;
  // 僅對「適合此病人且屬其處方」之藥物重新給藥：未滿 4 歲不用 EMB（表 8-1 註）；禁忌或無劑量者略過；可傳入 drugs（病人處方中之藥物代碼）
  const inRegimen = Array.isArray(i.drugs) && i.drugs.length ? i.drugs.filter((x) => typeof x === 'string') : null;
  const skipped = [];
  // Maj5：rifamycin 之選擇與處方建議共用 rifamycinForArt()；病人之處方為 rifabutin 時以 rifabutin 重新給藥（表 5-1、5-2 僅列 RMP → 本工具之調整）
  const artRif = rifamycinForArt(p.hiv);
  const regimenHasRfb = !!inRegimen && inRegimen.includes('RFB') && !inRegimen.includes('RMP');
  let rif = regimenHasRfb || !artRif.rmpAllowed ? 'RFB' : 'RMP';
  let expertConsult = false;
  if (artRif.classOnly) {
    // M5：僅輸入 ART 類別 → 與處方建議相同，未指定藥物前不列 rifamycin 之步驟（危險警示由共用函式產生）
    rif = null; expertConsult = true;
    skipped.push({ drug: 'RMP', reason: '僅輸入抗愛滋病毒藥物之類別：各藥物與 rifampin、rifabutin 之相容性不同，指定藥物前不列 rifamycin 之重新給藥步驟' });
    for (const it of hivRifamycinAdvice(p.hiv, {}, { always: true, tail: '本重新給藥流程因此不列 rifampin／rifabutin 之步驟；請輸入確切之 ART 藥物後重新產生流程，並與愛滋病專科醫師共同決定。' }).items) { fire(trace, it.ruleId, it.inputs, it.outcome); alerts.push(it.alert); }
  } else if (rif === 'RFB' && !artRif.rfbAllowed) {
    rif = null; expertConsult = true;
    skipped.push({ drug: 'RMP', reason: '併用之抗愛滋病毒藥物與 rifampin、rifabutin 皆不建議併用（表 9-1）' });
    alerts.push(alert('danger', 'RECH_ART_NO_RIFAMYCIN', '併用之 ART 與 rifampin、rifabutin 皆不建議併用：本流程不列 rifamycin', '請先與愛滋病專科醫師檢視並調整 ART（9.3.1、表 9-1、表 9-2 註二），再決定 rifamycin 之重新給藥。', cite('第九章', '9.3.1、表 9-1'), 'TW'));
  } else if (rif === 'RFB') {
    expertConsult = true;
    if (full.RFB.alerts) for (const q of full.RFB.alerts) if (!alerts.some((x) => x.code === q.code && x.title === q.title)) alerts.push(q);
    alerts.push(alert('warning', 'RECH_RFB', '以 rifabutin 重新給藥：表 5-1／5-2 僅列 rifampin 之步驟', `${!artRif.rmpAllowed ? '併用之抗愛滋病毒藥物不可使用 rifampin（表 9-1、9.3.1），' : ''}病人之 rifamycin 為 rifabutin。表 5-1、5-2 未列 rifabutin 之漸進劑量；本工具比照 rifampin 之步驟，以足量之 1/4、1/2 再至足量（${full.RFB.doseMg} mg）排列——此為本工具之調整，請與結核病專家討論後使用，並監測白血球。`, C5('表 5-1、5-2'), 'TOOL'));
  }
  if (rif && !artRif.classOnly) for (const it of hivRifamycinAdvice(p.hiv, { RMP: rif === 'RMP', RFB: rif === 'RFB' }, { subject: '本重新給藥流程' }).items) { fire(trace, it.ruleId, it.inputs, it.outcome); alerts.push(it.alert); }
  const usable = (drug) => { if (inRegimen && !inRegimen.includes(drug) && !(drug === 'RFB' && inRegimen.includes('RMP'))) { if (!skipped.some((q) => q.drug === drug)) skipped.push({ drug, reason: '不在病人之處方內' }); return false; } if (drug === 'EMB' && p.ageYears < 4) { if (!skipped.some((q) => q.drug === drug)) skipped.push({ drug, reason: '未滿 4 歲不建議使用 EMB（表 8-1 註）' }); return false; } if (full[drug].contraindicated || full[drug].doseMg == null) { if (!skipped.some((q) => q.drug === drug)) skipped.push({ drug, reason: '對此病人為禁忌或無可用劑量' }); return false; } return true; };
  const includePza = i.includePza !== false;
  const steps = [];
  if (i.type === 'hepatitis') steps.push({ dayFrom: 0, dayTo: 0, dateFrom: i.startDate, dateTo: i.startDate, drug: null, doseMg: null, doseLabel: '—', lft: true, note: '檢測肝功能（ALT、AST、total bilirubin）；確認已 < 正常上限 3 倍或接近治療前' });
  for (const [a, b, drug0, dose0, lft] of table) {
    let drug = drug0, dose = dose0;
    if (drug0 === 'RMP') { if (rif === null) continue; if (rif === 'RFB') { drug = 'RFB'; dose = dose0 === 'full' ? 'full' : dose0 / 2; } }
    if (drug === 'PZA' && !includePza) continue;
    if (!usable(drug)) continue;
    const fd = full[drug].doseMg;
    const isFull = dose === 'full' || dose >= fd;
    const mg = isFull ? fd : dose;
    steps.push({
      dayFrom: a, dayTo: b, dateFrom: addDays(i.startDate, a), dateTo: addDays(i.startDate, b),
      drug, doseMg: mg, doseLabel: `${drug === 'INH' ? '' : '+'}${drug} ${mg} mg/day${isFull ? '（full dose）' : ''}`,
      full: isFull, lft: !!lft,
      frequencyNote: full[drug].frequency !== 'daily' ? `足量後依腎功能調整為${full[drug].frequencyLabel}` : '',
    });
  }
  if (rif !== 'RMP') fire(trace, 'RECH-RFB', { art: p.hiv.art, rifamycin: rif, regimenHasRfb }, rif ? '以 rifabutin 取代 rifampin 之步驟（工具之調整）' : '不列 rifamycin：須先檢視 ART');
  fire(trace, i.type === 'hepatitis' ? 'RECH-HEP-51' : 'RECH-RASH-52', { weightKg: p.weightKg, includePza, fullDose: { INH: full.INH.doseMg, RMP: full.RMP.doseMg, EMB: full.EMB.doseMg, PZA: full.PZA.doseMg } }, `${steps.length} 個步驟`);
  const notes = i.type === 'hepatitis'
    ? [...(p.ageYears >= 4 && (!inRegimen || inRegimen.includes('EMB')) && full.EMB.doseMg ? ['逐一加藥的過程中，可以同時使用足夠劑量的 EMB（' + `${full.EMB.doseMg} mg，${full.EMB.frequencyLabel}` + '）。'] : p.ageYears < 4 ? ['未滿 4 歲不建議使用 EMB（表 8-1 註）：表 5-1「可同時使用足量 EMB」之作法不適用，請會診兒童感染科決定過渡期用藥。'] : []), HEP_PZA_NOTE, '每次肝功能檢測建議包含 ALT、AST 及 total bilirubin；肝功能再度惡化即停止最後加入之藥物。']
    : ['減敏治療過程應儘量縮短；若菌量仍大（開洞病灶或痰塗片強陽性），可考慮於過程中輔以針劑，以避免產生抗藥菌。', '出現較嚴重過敏反應時才考慮使用類固醇。'];
  { // 說明文字由實際步驟產生
    const done = [...new Set(steps.filter((x) => x.drug && x.drug !== 'PZA' && x.drug !== 'EMB').map((x) => (x.drug === 'RFB' ? 'rifabutin' : x.drug)))];
    const k = notes.indexOf(HEP_PZA_NOTE);
    if (k >= 0) notes[k] = `若藥物性肝炎嚴重或合併黃疸，成功重新使用 ${done.join(' 及 ') || '前述藥物'} 之後，不建議嘗試加入 PZA。`;
  }
  if (!includePza) notes.push('本流程已依輸入排除 PZA。');
  for (const q of skipped) notes.push(`本流程未列 ${q.drug}：${q.reason}。`);
  if (!steps.some((x) => x.drug)) return failure([{ field: 'drugs', code: 'INVALID_INPUT', message: '沒有可重新給藥之藥物（請確認病人處方中之藥物）' }], { steps: [] });
  if (p.isChild || p.weightKg < 40) alerts.push(alert('warning', 'RECH_LOWWT', '兒童或低體重者需個別化', '表 5-1/5-2 之起始劑量以成人為對象；本工具已將各步驟劑量上限設為依體重計算之足量，兒童請會診兒童感染科調整。', C5('表 5-1、5-2')));
  return { ok: true, type: i.type, steps, fullDose: { INH: full.INH.doseMg, RMP: full.RMP.doseMg, RFB: full.RFB.doseMg, EMB: full.EMB.doseMg, PZA: full.PZA.doseMg }, endDate: steps[steps.length - 1].dateTo, rifamycin: rif, expertConsult, skippedDrugs: skipped, notes, alerts, trace, cite: C5(i.type === 'hepatitis' ? '表 5-1' : '表 5-2'), errors: [] };
}
