// 互動式流程圖資料（圖 3-1、圖 5-1、圖 10-1、圖 10-2）與標準治療時間軸
// 節點型別：start（next）｜decision（options[{label,next}]）｜action（next）｜result（終點）
const c = (chapter, ref) => ({ chapter, ref });

const dx = c('第三章', '圖 3-1、3.4.2');
const hep = c('第五章', '圖 5-1、5.2.2-1、表 5-1');
const lt = c('第十章', '圖 10-1');
const lft = c('第十章', '圖 10-2');

/** @type {Array<{id:string,title:string,description:string,start:string,cite:object,source:string,nodes:Object<string,object>}>} */
export const FLOWS = [
  {
    id: 'tb-diagnosis', title: '疑似肺結核病人之診斷步驟', description: '圖 3-1：由胸部 X 光出發，依塗片與 NAAT 結果判讀。', start: 'start', cite: dx, source: 'TW',
    nodes: {
      start: { id: 'start', type: 'start', text: '疑似肺結核病人（如咳嗽 2～3 星期），或健檢及其他原因', next: 'cxr', cite: dx },
      cxr: { id: 'cxr', type: 'decision', text: '胸部 X 光檢查結果？（必要時包括胸部電腦斷層）', cite: dx,
        options: [
          { label: '無明顯異常', next: 'normal' },
          { label: '異常：高度懷疑肺結核', next: 'high_tests' },
          { label: '異常：可能性不高但無法完全排除', next: 'mid_tests' },
          { label: '異常：可能性相當低（如懷疑腫瘤或其他胸腔疾病）', next: 'low_workup' },
        ] },
      normal: { id: 'normal', type: 'decision', text: '胸部 X 光無明顯異常：是否仍無法排除（如支氣管內結核）？', cite: c('第三章', '3.4.2-1、圖 3-1 註 2'),
        options: [{ label: '可排除', next: 'not_tb_other' }, { label: '無法排除，醫師認為需要', next: 'mid_tests' }] },
      not_tb_other: { id: 'not_tb_other', type: 'result', tone: 'success', text: '非肺結核（考慮其他診斷）', cite: dx },
      high_tests: { id: 'high_tests', type: 'decision', text: '立即進行痰塗片、培養（同時 2～3 次）及 NAAT。結果？', detail: '培養陽性且鑑定為結核分枝桿菌即可確診。', cite: c('第三章', '3.4.2-2-1、圖 3-1 註 3、4'),
        options: [
          { label: '塗片陽性、NAAT 陽性', next: 'tb' },
          { label: '塗片陽性、NAAT 陰性', next: 'eval_ntm' },
          { label: '塗片陰性、NAAT 陽性', next: 'high_suspect' },
          { label: '塗片陰性、NAAT 陰性', next: 'abx' },
        ] },
      tb: { id: 'tb', type: 'result', tone: 'danger', text: '肺結核', detail: '塗片陽性且 NAAT 陽性：判讀為結核分枝桿菌，符合細菌學確診定義；應通報。', cite: c('第二章', '2.1-2-1-2；第三章 表 3-1') },
      eval_ntm: { id: 'eval_ntm', type: 'result', tone: 'warning', text: '審慎評估是否為非結核分枝桿菌', detail: '先確認 PCR 是否有抑制物；依「核酸增幅試驗的判讀」並綜合臨床表現及培養結果判斷。', cite: c('第三章', '3.3.5-2、圖 3-1 註 9') },
      high_suspect: { id: 'high_suspect', type: 'result', tone: 'danger', text: '高度懷疑為肺結核', detail: '可依臨床判斷進行第二次 NAAT；塗片陰性、NAAT 陽性而培養未出者應通報。', cite: c('第三章', '3.4.2-2-1(2)；第二章 2.5-3-1') },
      abx: { id: 'abx', type: 'decision', text: '抗生素治療 1 星期（不含 fluoroquinolones 及 aminoglycoside 類）後，胸部 X 光是否改善？', cite: c('第三章', '3.4.2-2-1(3)、圖 3-1 註 7'),
        options: [{ label: '明顯改善', next: 'not_tb' }, { label: '未改善', next: 'eval_tb' }] },
      not_tb: { id: 'not_tb', type: 'result', tone: 'success', text: '非肺結核（可能為肺炎等其他診斷）', detail: '仍應追蹤培養結果。', cite: dx },
      eval_tb: { id: 'eval_tb', type: 'result', tone: 'warning', text: '審慎評估是否為肺結核', detail: '綜合臨床表現及培養結果；典型臨床與影像表現者，治療後之臨床及 X 光反應亦可作為診斷依據。', cite: c('第三章', '3.4.1-2、圖 3-1 註 8') },
      mid_tests: { id: 'mid_tests', type: 'decision', text: '進行痰塗片、培養及 NAAT（若可能性相當低則不建議 NAAT）。結果？', cite: c('第三章', '3.4.2-2-2、圖 3-1 註 5'),
        options: [
          { label: '塗片陽性、NAAT 陽性', next: 'tb' },
          { label: '塗片陽性、NAAT 陰性', next: 'eval_tb' },
          { label: '塗片陰性、NAAT 陽性', next: 'eval_tb' },
          { label: '塗片陰性、NAAT 陰性', next: 'not_tb_prefer_other' },
        ] },
      not_tb_prefer_other: { id: 'not_tb_prefer_other', type: 'result', tone: 'success', text: '非肺結核', detail: '雖然肺結核仍無法完全排除，但應優先考慮其他疾病；追蹤培養結果。', cite: c('第三章', '3.4.2-2-2(3)') },
      low_workup: { id: 'low_workup', type: 'decision', text: '進行電腦斷層、支氣管鏡或其他檢查。是否得到正確診斷？', cite: c('第三章', '3.4.2-2-3'),
        options: [{ label: '得到正確診斷（非肺結核）', next: 'not_tb_other' }, { label: '未能得到正確診斷', next: 'mid_tests' }] },
    },
  },
  {
    id: 'hepatotoxicity', title: '抗結核藥物肝毒性處置流程', description: '圖 5-1：肝炎定義、停藥與漸進式給藥試驗。', start: 'start', cite: hep, source: 'TW',
    nodes: {
      start: { id: 'start', type: 'start', text: '治療中發現肝功能異常', next: 'baseline', cite: hep },
      baseline: { id: 'baseline', type: 'decision', text: '治療前肝功能是否高於正常值的兩倍？', cite: hep,
        options: [{ label: '否（正常值兩倍以下）', next: 'def_normal' }, { label: '是（高於正常值兩倍）', next: 'def_abnormal' }] },
      def_normal: { id: 'def_normal', type: 'decision', text: '是否符合任一：無症狀而肝功能 > 正常值 5 倍；有症狀而肝功能 > 正常值 3 倍；總膽紅素 > 3 mg/dL？', cite: hep,
        options: [{ label: '是', next: 'hepatitis' }, { label: '否', next: 'mild' }] },
      def_abnormal: { id: 'def_abnormal', type: 'decision', text: '肝功能是否超過治療前的兩倍？', cite: hep,
        options: [{ label: '是', next: 'hepatitis' }, { label: '否', next: 'mild' }] },
      mild: { id: 'mild', type: 'result', tone: 'info', text: '輕微肝功能異常：追蹤肝功能，繼續治療', cite: hep },
      hepatitis: { id: 'hepatitis', type: 'action', text: '肝炎：停止原本抗結核藥物', detail: '同時評估病毒性肝炎、酒精性肝炎及其他肝毒性藥物等原因。', next: 'urgent', cite: hep },
      urgent: { id: 'urgent', type: 'decision', text: '是否需立即抗結核藥物治療？（嚴重結核病？無法控制傳染？）', cite: hep,
        options: [{ label: '不需立即治療', next: 'follow' }, { label: '需要立即治療', next: 'bridge' }] },
      bridge: { id: 'bridge', type: 'action', text: '針劑 + FQ + EMB（針劑選擇見 5.3.1）', detail: 'FQ 亦可能造成肝炎，仍須持續追蹤肝功能。成功加上足夠有效藥物後可停止針劑。', next: 'follow', cite: c('第五章', '圖 5-1、5.2.2-1-3(2)') },
      follow: { id: 'follow', type: 'action', text: '每週追蹤肝功能 1–2 次，至 < 正常值 3 倍或接近治療前的肝功能', next: 'rechallenge', cite: hep },
      rechallenge: { id: 'rechallenge', type: 'result', tone: 'success', text: '逐一加入抗結核藥物（表 5-1）：INH → RMP → PZA', detail: '第 1 天 INH 100 mg、第 2 天 200 mg、第 3–5 天足量；第 6 天加 RMP 150 mg、第 7 天 300 mg、第 8–10 天足量；第 11 天加 PZA 250 mg、第 12 天 500 mg、第 13 天足量。第 0、3–5、8–10、13 天檢測肝功能（ALT、AST、total bilirubin）。過程中可同時使用足量 EMB。肝炎嚴重或合併黃疸者，成功重新使用 INH 及 RMP 後不建議再加 PZA。', cite: c('第五章', '表 5-1') },
    },
  },
  {
    id: 'ltbi-pathway', title: '潛伏結核感染之治療流程（診療醫師使用）', description: '圖 10-1：接觸者轉介後之評估。', start: 'start', cite: lt, source: 'TW',
    nodes: {
      start: { id: 'start', type: 'start', text: '接觸者由衛生局／所轉介至 LTBI 治療指定醫療院所合作醫師', next: 'exam', cite: lt },
      exam: { id: 'exam', type: 'action', text: '臨床身體檢查（如淋巴結、四肢等肺外結核好發之處）並衛教；胸部 X 光（未滿 13 歲需完成 left lateral）', next: 'triage', cite: lt },
      triage: { id: 'triage', type: 'decision', text: '臨床與胸部 X 光判讀？', cite: lt,
        options: [
          { label: '臨床或 X 光強烈懷疑結核病', next: 'report' },
          { label: '臨床無症狀但 X 光無法排除結核病', next: 'sputum' },
          { label: 'X 光正常', next: 'age' },
        ] },
      report: { id: 'report', type: 'result', tone: 'danger', text: '通報 TB，進行相關處置', cite: lt },
      sputum: { id: 'sputum', type: 'result', tone: 'warning', text: '送 3 天痰液（無痰時抽胃液）檢驗抹片及培養以排除 TB', cite: lt },
      age: { id: 'age', type: 'decision', text: '接觸者年齡？', cite: lt,
        options: [
          { label: '新生兒', next: 'newborn' },
          { label: '未滿 2 歲（不含新生兒）', next: 'u2' },
          { label: '2 歲（含）至未滿 5 歲', next: 'u5' },
          { label: '5 歲（含）以上', next: 'o5' },
        ] },
      newborn: { id: 'newborn', type: 'result', tone: 'warning', text: '預防性治療（依兒童感染科建議）', detail: '無須 TST；完成預防性治療後依 TST 結果決定是否接種卡介苗（表 8-4）。', cite: c('第十章', '圖 10-1 註 3；第八章 表 8-4') },
      u2: { id: 'u2', type: 'decision', text: 'TST 結果？（接種過卡介苗者以 10 mm 為陽性；未接種過卡介苗者、愛滋病毒感染者、惡性疾病、免疫功能不全或接受免疫抑制劑治療者以 5 mm 為判讀標準）', cite: c('第十章', '圖 10-1 註 5'),
        options: [{ label: 'TST 陽性', next: 'treat' }, { label: 'TST 陰性', next: 'window' }] },
      u5: { id: 'u5', type: 'decision', text: 'IGRA（無法執行時得用 TST）結果？', cite: c('第十章', '圖 10-1 註 4'),
        options: [{ label: 'IGRA 陽性', next: 'treat' }, { label: 'TST 陽性（無法執行 IGRA）', next: 'treat_pending_igra' }, { label: 'IGRA 或 TST 陰性', next: 'window' }] },
      o5: { id: 'o5', type: 'decision', text: 'IGRA 結果？（終止有效暴露滿 8 週後檢驗）', cite: lt,
        options: [{ label: 'IGRA 陽性', next: 'treat' }, { label: 'IGRA 陰性', next: 'observe' }, { label: 'indeterminate（mitogen−nil < 0.5）', next: 'indet' }] },
      treat: { id: 'treat', type: 'result', tone: 'success', text: 'LTBI 治療', detail: '治療評估時應有最近 1 個月內胸部 X 光，排除活動性結核病後才予以治療。', cite: c('第十章', '圖 10-1 註 7') },
      treat_pending_igra: { id: 'treat_pending_igra', type: 'result', tone: 'warning', text: '建議開始治療，視 8 週後 IGRA 檢驗結果，醫師評估決定是否完成 LTBI 治療', detail: '圖 10-1 中，2 歲（含）至未滿 5 歲僅「IGRA 陽性」直接進入 LTBI 治療；以 TST 檢驗且陽性者為此路徑。', cite: c('第十章', '圖 10-1、註 4') },
      window: { id: 'window', type: 'result', tone: 'warning', text: '建議開始 prophylaxis 治療；8 週後 LTBI 檢驗，由醫師評估決定是否完成 LTBI 治療', detail: '若指標個案病情不明朗或家屬有疑慮，可待終止有效暴露滿 8 週後之檢驗結果再決定。', cite: c('第十章', '圖 10-1 註 6') },
      observe: { id: 'observe', type: 'result', tone: 'info', text: '觀察，出現症狀及時就醫', cite: lt },
      indet: { id: 'indet', type: 'result', tone: 'warning', text: '轉介合作醫師進行治療評估', detail: 'Nil ≤ 8 且 mitogen−nil < 0.5 可能為免疫力不佳，排除發病後建議提供 LTBI 治療；Nil > 8 建議重新採檢。', cite: c('第十章', '10.2.3、圖 10-1 註 5') },
    },
  },
  {
    id: 'ltbi-lft', title: 'LTBI 治療過程肝功能監測流程', description: '圖 10-2。', start: 'start', cite: lft, source: 'TW',
    nodes: {
      start: { id: 'start', type: 'decision', text: '治療前確認：是否有肝硬化、慢性肝炎或肝病變、酒癮、靜脈毒癮、HIV 陽性、孕婦或產後 3 個月內？', cite: lft,
        options: [{ label: '是', next: 'risk' }, { label: '否', next: 'age' }] },
      risk: { id: 'risk', type: 'result', tone: 'warning', text: '檢驗肝功能基礎值（ALT、Total bilirubin）', detail: '協助相關疾病檢查和評估，每月回診；前 2 個月每月檢驗肝功能；後續每月回診評估，視臨床情況抽血；達肝炎定義則建議停藥。', cite: lft },
      age: { id: 'age', type: 'decision', text: '年齡？', cite: lft, options: [{ label: '≥ 35 歲', next: 'labs' }, { label: '< 35 歲', next: 'young' }] },
      labs: { id: 'labs', type: 'decision', text: '檢驗肝功能基礎值、HBsAg、anti-HCV Ab、HIV Ag+Ab。是否任一異常？', cite: lft,
        options: [{ label: '任一異常', next: 'risk' }, { label: '均無異常', next: 'young' }] },
      young: { id: 'young', type: 'result', tone: 'info', text: '治療過程中每月回診評估', detail: '若有肝炎症狀或醫師認為有需要，則檢驗肝功能；達肝炎定義則建議停藥。肝炎定義：治療前肝功能 < 正常值 2 倍者，ALT > 正常值 5 倍、或有肝炎症狀且 ALT > 正常值 3 倍、或 total bilirubin > 3 mg/dL；治療前肝功能 > 正常值 2 倍者，超過治療前 2 倍。', cite: lft },
    },
  },
];

/** 標準治療（藥物敏感、新病人）時間軸：1 個月以 30 天計。day 為距開始治療之天數。 */
export const TREATMENT_TIMELINE = {
  id: 'standard-treatment', title: '標準治療時間軸（2HRZE／4HR(E)）', cite: c('第四章', '4.2；第五章 5.1.2、5.1.3'), source: 'TW',
  phases: [
    { id: 'intensive', label: '加強期', startDay: 0, endDay: 60, drugs: ['INH', 'RMP', 'PZA', 'EMB'], note: '2 個月（1 個月以 30 天計）', cite: c('第四章', '4.2') },
    { id: 'continuation', label: '持續期', startDay: 60, endDay: 180, drugs: ['INH', 'RMP', 'EMB'], note: '4 個月；INH 和 RMP 都敏感者可考慮停用 EMB。胸部 X 光有廣泛侵犯或開洞病灶、第二個月痰培養仍陽性、或加強期未全程使用 PZA 者，持續期延長為 7 個月。', cite: c('第四章', '4.2') },
  ],
  milestones: [
    { day: 0, kind: 'baseline', label: '治療前評估', detail: '胸部 X 光、痰塗片與培養、CBC、AST、ALT、bilirubin、uric acid、BUN、creatinine、飯前血糖或 HbA1c、HBsAg、anti-HCV、HIV（病人未拒絕時）、視力及辨色力基礎值', cite: c('第五章', '5.1.2') },
    { day: 14, kind: 'lab', label: '第 2 週血液及生化檢查', detail: 'CBC、AST、ALT、bilirubin、uric acid、BUN、creatinine', cite: c('第五章', '5.1.2-5') },
    { day: 28, kind: 'lab', label: '第 4 週血液及生化檢查', detail: '同上；使用 EMB 者每月檢查視力及辨色力', cite: c('第五章', '5.1.2-5、5.1.2-6') },
    { day: 56, kind: 'lab', label: '第 8 週血液及生化檢查', detail: '同上', cite: c('第五章', '5.1.2-5') },
    { day: 60, kind: 'sputum', label: '約 2 個月：痰塗片與培養、胸部 X 光', detail: '治療後 1～2 個月追蹤胸部 X 光；滿 2 個月塗片仍陽性應提高警覺；培養仍陽性者菌株須再做藥敏並送快速分子抗藥性檢測', cite: c('第五章', '5.1.2-2、5.1.2-3；第四章 4.4') },
    { day: 120, kind: 'sputum', label: '滿 4 個月：驗痰確認是否治療失敗', detail: '治療滿四個月後痰培養仍陽性為治療失敗', cite: c('第五章', '5.1.2-2；第二章 2.6.1') },
    { day: 150, kind: 'sputum', label: '約 5 個月：痰塗片與培養', detail: '', cite: c('第五章', '5.1.2-2') },
    { day: 180, kind: 'completion', label: '完治：痰塗片與培養、胸部 X 光', detail: '完治條件見 4.9.1', cite: c('第五章', '5.1.2-2、5.1.2-3；第四章 4.9.1') },
    { day: 360, kind: 'followup', label: '完治後半年追蹤', detail: '完治後第一年每半年追蹤一次（胸部 X 光；有呼吸道症狀考慮驗痰）', cite: c('第五章', '5.1.3') },
    { day: 540, kind: 'followup', label: '完治後一年追蹤', detail: '此後每年追蹤一次', cite: c('第五章', '5.1.3') },
  ],
  recurring: [
    { everyDays: 30, kind: 'sputum', label: '痰塗片或培養陽性者每月追蹤驗痰直至陰轉', cite: c('第五章', '5.1.2-2') },
    { everyDays: 30, kind: 'vision', label: '使用 EMB 者每月檢查視力及辨色力', cite: c('第五章', '5.1.2-6') },
  ],
};

export function getFlow(id) { return FLOWS.find((f) => f.id === id) || null; }

/**
 * 依選項索引走訪流程圖；回傳經過的節點 id 與終點。choices 為每個 decision 節點所選 options 的索引。
 */
export function walkFlow(flowId, choices = []) {
  const flow = getFlow(flowId);
  if (!flow) throw new Error(`Unknown flow: ${flowId}`);
  const path = []; let id = flow.start; let k = 0;
  for (let guard = 0; guard < 100; guard++) {
    const n = flow.nodes[id];
    if (!n) throw new Error(`Flow ${flowId}: missing node ${id}`);
    path.push(id);
    if (n.type === 'result') return { path, end: n, complete: true };
    if (n.type === 'decision') {
      if (k >= choices.length) return { path, end: n, complete: false };
      const opt = n.options[choices[k++]];
      if (!opt) throw new Error(`Flow ${flowId}: invalid choice at ${id}`);
      id = opt.next;
    } else id = n.next;
  }
  throw new Error(`Flow ${flowId}: loop detected`);
}
