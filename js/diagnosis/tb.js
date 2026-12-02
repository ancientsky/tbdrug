// 活動性結核病診斷決策邏輯（台灣結核病診治指引第七版 第二、三、七、八、九章）
// 純函式、無 DOM。所有結論皆附 trace（可回查 rules.js 規則目錄）。
import { createTracer, alertFromRule, getRule, sortAlerts } from './rules.js';

export const TB_CLASSIFICATION = {
  confirmed: { code: 'confirmed', label: '細菌學確診之結核個案' },
  clinical: { code: 'clinical', label: '臨床診斷之結核個案' },
  highly_suspected: { code: 'highly_suspected', label: '高度懷疑肺結核' },
  presumptive_smear_positive: { code: 'presumptive_smear_positive', label: '塗片陽性（可先診斷為肺結核，待 NAAT 鑑別）' },
  evaluate_ntm: { code: 'evaluate_ntm', label: '審慎評估是否為非結核分枝桿菌' },
  ntm: { code: 'ntm', label: '非結核分枝桿菌（非結核病）' },
  evaluate_tb: { code: 'evaluate_tb', label: '審慎評估是否為肺結核' },
  presumptive: { code: 'presumptive', label: '疑似個案（檢查進行中）' },
  reportable_suspect: { code: 'reportable_suspect', label: '疑似結核病（符合通報條件，待確定診斷）' },
  unlikely: { code: 'unlikely', label: '不像肺結核（優先考慮其他診斷）' },
  insufficient: { code: 'insufficient', label: '資料不足，需先完成胸部 X 光' },
};

/** 令人安心（傾向排除或無需立即處置）的分類代碼；此類分類不得與 danger 警示或應通報並存。 */
export const REASSURING_CLASSIFICATIONS = ['unlikely', 'ntm', 'insufficient'];
const REASSURING = ['unlikely', 'insufficient'];

const MOLECULAR_DST_INDICATIONS = {
  retreatment: '結核病再治個案（治療失落、失敗及復發）',
  mdr_rr_contact: '多重抗藥性或 rifampin 抗藥結核病個案之接觸者轉為個案',
  domestic_high_risk_area: '疾病管制署公告之國內高風險地區新發生個案',
  high_burden_country_stay: '曾停留 WHO 公布之結核病或多重抗藥結核病高負擔國家，一年內累積達 1 個月以上',
  rapid_rif_resistant: '臨床經快速分子檢測為 rifampin 抗藥',
  culture_positive_month2: '治療 2 個月之痰培養仍為陽性',
  inh_resistant_second_line: 'isoniazid 抗藥，擬使用（申請）二線藥',
  adverse_effect_second_line: '因藥物副作用，擬使用（申請）二線藥',
  livestock_or_animal_contact: '通報結核病之畜牧／屠檢相關人員或具動物接觸史',
  bovis_contact: 'M. bovis 牛結核病個案之接觸者轉為個案',
  ltbi_treated: '潛伏結核感染（LTBI）治療個案結核病發病',
};
export const MOLECULAR_DST_INDICATION_LABELS = MOLECULAR_DST_INDICATIONS;

/**
 * assessTbDiagnosis 既有輸入中，已足以確立 3.3.5-3 所列族群者（不需使用者另行勾選 riskFactors）。
 * 其餘族群（抗藥個案接觸者、高風險地區／高負擔國家、分子檢測 RMP 抗藥、治療 2 個月培養陽性、擬用二線藥、
 * 畜牧／動物接觸、M. bovis 接觸者、LTBI 治療後發病）在本函式沒有對應的輸入欄位，仍須以 riskFactors 明確提供。
 */
export const MOLECULAR_DST_DERIVED_FROM_INPUT = {
  priorTbTreatment: { key: 'retreatment', label: '曾接受抗結核藥物治療（再治個案：治療失落、失敗及復發）' },
  reopenedCase: { key: 'retreatment', label: '重開個案（曾通報／治療之個案再次評估，屬再治個案）' },
};

/** 圖 3-1／3.4.2 使用之症狀門檻說明（指引內部用語不一致，如實呈現）。 */
export const COUGH_THRESHOLD_NOTE =
  '指引 3.1.1 稱「3 星期以上的慢性咳嗽」，3.4.2 與圖 3-1 以「咳嗽 2～3 星期」為疑似肺結核，第九章對愛滋感染者稱「咳嗽超過 2 週」。本工具以咳嗽滿 2 週即提示評估。';

const EP_ADVICE = {
  miliary: { label: '粟粒性（散播性）結核', specimens: ['痰', '血液', '骨髓或肝切片（依侵犯器官）', '腦脊髓液'],
    notes: ['胸部 X 光 50%～90% 可見粟粒性小點', '最好抽取脊髓液以確定有無腦膜炎', '死亡率 22%～38%，主因為延遲診斷、延遲治療或腦膜炎'], ref: '7.1' },
  lymph: { label: '結核性淋巴腺炎', specimens: ['淋巴腺切除或切片（病理、耐酸性染色、培養）'],
    notes: ['常見於下頸部無痛性淋巴腺腫大', '曾有報告高達 70% 會有肺部結核病變'], ref: '7.2' },
  pleural: { label: '結核性肋膜炎', specimens: ['肋膜液（鑑別診斷、核酸檢測）', '肋膜切片（病理、培養）', '痰（胸部 X 光有肺實質病變時）'],
    notes: ['胸部 X 光 20%～50% 有肺實質病變', '肋膜積液核酸檢測敏感性僅約 50.9%、特異性 99.2%，陰性不能排除'], ref: '7.3、7.10' },
  genitourinary: { label: '生殖泌尿道結核', specimens: ['尿液（耐酸性染色、培養、核酸檢測）', '組織病理切片'],
    notes: ['尿化膿但一般細菌培養陰性時即須懷疑', '40%～75% 胸部 X 光有結核性病變'], ref: '7.4' },
  bone_joint: { label: '骨與關節結核', specimens: ['手術取得之骨頭、關節膜標本或關節液（耐酸性染色、培養、核酸檢測）'],
    notes: ['懷疑時應施行電腦斷層或核磁共振', '脊椎結核診斷太慢常造成嚴重且不可逆的神經損傷'], ref: '7.5' },
  cns: { label: '中樞神經系統結核', specimens: ['腦脊髓液（鑑別診斷、耐酸性染色、培養、核酸檢測）', '結核瘤：組織或抽膿'],
    notes: ['有腦壓上升可能時，抽脊髓液前最好先做頭部電腦斷層', '過半數病人胸部 X 光有結核病灶', '腦脊髓液核酸檢測敏感性約 71.1%、特異性 98%，陰性不能排除'], ref: '7.6、7.10' },
  abdominal: { label: '腹部結核', specimens: ['內視鏡或手術切片', '腹腔鏡切片（結核性腹膜炎）', '腹水', '糞便培養'],
    notes: ['腹水檢查通常無法確診結核性腹膜炎，須進一步做腹腔鏡切片', '82% 胸部 X 光有肺結核變化'], ref: '7.7' },
  pericardial: { label: '結核性心包膜炎', specimens: ['心包液（心包膜穿刺）', '心包膜切片'],
    notes: ['注意心填塞與窄縮性心包膜炎'], ref: '7.8' },
};
export const EXTRAPULMONARY_SITES = Object.fromEntries(Object.entries(EP_ADVICE).map(([k, v]) => [k, v.label]));

/** 肺外結核檢體與診斷建議（第七章）。 */
export function extrapulmonaryAdvice(site, { ageYears } = {}) {
  const t = createTracer();
  const a = EP_ADVICE[site];
  if (!a) {
    t.fire('DX-EP-SPECIMEN', { site });
    t.fire('DX-EP-CXR', { site });
    return { site, known: false, label: null, specimens: [], notes: ['指引第七章未列此部位之個別說明；原則為儘可能取得肺外檢體之細菌學與病理證據。'], alerts: [alertFromRule('DX-EP-CXR', 'warning')], trace: t.trace, cite: { chapter: '第七章', ref: '前言' } };
  }
  const alerts = [];
  t.fire('DX-EP-SPECIMEN', { site });
  t.fire('DX-EP-CXR', { site });
  alerts.push(alertFromRule('DX-EP-CXR', 'warning'));
  if (site === 'miliary') { t.fire('DX-MILIARY-LP', { site }); alerts.push(alertFromRule('DX-MILIARY-LP', 'warning')); }
  if (site === 'pleural' || site === 'cns') { t.fire('DX-EP-NAAT-NEG', { site }); alerts.push(alertFromRule('DX-EP-NAAT-NEG', 'info')); }
  if (typeof ageYears === 'number' && ageYears < 5) { t.fire('DX-EP-UNDER5-BCG', { ageYears }); alerts.push(alertFromRule('DX-EP-UNDER5-BCG', 'warning')); }
  return { site, known: true, label: a.label, specimens: a.specimens, notes: a.notes, alerts: sortAlerts(alerts), trace: t.trace, cite: { chapter: '第七章', ref: a.ref } };
}

/** 是否符合快速分子抗藥性檢測之適用族群（3.3.5-3）。 */
export function molecularDstIndication(riskFactors = [], derivedInputs = {}) {
  const t = createTracer();
  if (!Array.isArray(riskFactors)) throw new Error('riskFactors must be an array');
  const unknown = riskFactors.filter((k) => !(k in MOLECULAR_DST_INDICATIONS));
  if (unknown.length) throw new Error(`Unknown molecular DST risk factor: ${unknown.join(', ')}`);
  const reasons = [...new Set(riskFactors)].map((k) => ({ key: k, label: MOLECULAR_DST_INDICATIONS[k], derivedFrom: [] }));
  // 由既有輸入推得的族群（例如 priorTbTreatment → 再治個案）
  for (const [field, m] of Object.entries(MOLECULAR_DST_DERIVED_FROM_INPUT)) {
    if (!derivedInputs[field]) continue;
    let r = reasons.find((x) => x.key === m.key);
    if (!r) { r = { key: m.key, label: MOLECULAR_DST_INDICATIONS[m.key], derivedFrom: [] }; reasons.push(r); }
    r.derivedFrom.push({ field, label: m.label });
  }
  const indicated = reasons.length > 0;
  if (indicated) t.fire('DST-MOLECULAR-INDICATED', { riskFactors, derived: reasons.filter((r) => r.derivedFrom.length).map((r) => r.derivedFrom.map((d) => d.field)).flat() }, '應進行快速分子抗藥性檢測（不論痰塗片是否陽性）');
  const cite = { chapter: '第三章', ref: '3.3.5-3、3.4.2 抗藥性診斷原則 2；第四章 4.1、4.3-1' };
  return { indicated, reasons, derived: reasons.some((r) => r.derivedFrom.length > 0), cite, trace: t.trace };
}

/**
 * rifampin 分子抗藥性檢測判讀（3.3.5-4）。
 * @param {{first:'sensitive'|'resistant', highRisk?:boolean, second?:'not_done'|'sensitive'|'resistant',
 *          conventional?:'pending'|'sensitive'|'resistant', veryLowBacterialLoad?:boolean}} input
 */
export function interpretRifMolecular(input) {
  const { first, highRisk = false, second = 'not_done', conventional = 'pending', veryLowBacterialLoad = false } = input || {};
  if (!['sensitive', 'resistant'].includes(first)) throw new Error('first must be sensitive|resistant');
  const t = createTracer();
  const alerts = [];
  const nextSteps = [];
  let status; let label;
  if (first === 'sensitive') {
    t.fire('DST-RIF-MOL-SENSITIVE', { first, conventional });
    if (conventional === 'resistant') { status = 'resistant'; label = '依傳統藥敏視為 rifampin 抗藥個案'; }
    else { status = 'presumed_sensitive'; label = 'rifampin 可能有效'; if (conventional === 'pending') nextSteps.push('等待傳統藥物感受性試驗結果'); }
  } else {
    if (veryLowBacterialLoad || !highRisk) {
      t.fire('DST-XPERT-VERY-LOW', { veryLowBacterialLoad, highRisk });
      alerts.push(alertFromRule('DST-XPERT-VERY-LOW', 'warning'));
    }
    if (conventional === 'sensitive') {
      t.fire('DST-RIF-DISCORDANT', { first, conventional });
      status = 'discordant'; label = '分子檢測抗藥但傳統藥敏敏感（結果不一致）';
      alerts.push(alertFromRule('DST-RIF-DISCORDANT', 'danger'));
      nextSteps.push('菌株送疾病管制署參考實驗室確認抗藥基因位點定序', '轉「抗藥性結核病醫療照護體系」(TMTC) 就醫');
    } else if (highRisk) {
      t.fire('DST-RIF-MOL-RESISTANT-HIGHRISK', { first, highRisk });
      status = 'resistant'; label = '可先診斷為 rifampin 抗藥';
    } else {
      t.fire('DST-RIF-MOL-RESISTANT-LOWRISK', { first, highRisk, second });
      if (second === 'resistant') { status = 'resistant'; label = '第二次分子檢測仍抗藥，可診斷為 rifampin 抗藥'; }
      else if (second === 'sensitive') { status = 'presumed_sensitive'; label = '第二次分子檢測敏感，先視為 rifampin 敏感'; nextSteps.push('等待傳統藥物感受性試驗結果'); }
      else { status = 'needs_confirmation'; label = '低危險群：宜以分子檢測再次確認'; nextSteps.push('再做一次分子檢測確認 rifampin 抗藥'); }
    }
    if (status === 'resistant') {
      alerts.push(alertFromRule('DST-RESISTANT-REFER', 'danger'));
      t.fire('DST-RESISTANT-REFER', {});
    }
    if (status === 'resistant' || status === 'needs_confirmation') {
      nextSteps.push('痰檢體送疾管署指定實驗室進行其他一線（如 isoniazid）及二線藥物之快速分子抗藥性檢測', '後續菌株送疾病管制署參考實驗室執行抗藥基因序列分析');
    }
  }
  return { status, label, nextSteps, alerts: sortAlerts(alerts), trace: t.trace };
}

function reportingAssessment(i, cls, t) {
  const basis = [];
  const add = (id) => { t.fire(id, {}); basis.push({ ruleId: id, text: getRule(id).condition, cite: getRule(id).cite }); };
  if (cls === 'ntm') { t.fire('RPT-NTM-NO', {}); return { required: false, basis: [], note: getRule('RPT-NTM-NO').action }; }
  if (cls === 'confirmed') { add('RPT-TREATED'); if (i.diedBeforeTreatment) add('RPT-CONFIRMED-DIED'); }
  if (cls === 'clinical') add('RPT-TREATED');
  if (i.smear === 'negative' && i.naat === 'positive' && !['mtbc', 'negative', 'ntm'].includes(i.culture)) add('RPT-SMEARNEG-NAATPOS');
  if (i.clinicianHighSuspicion && (i.cxr === 'high' || i.cxr === 'intermediate' || hasSymptoms(i))) add('RPT-HIGH-SUSPICION');
  if (i.smear === 'positive' && i.naat === 'not_done' && i.clinicianHighSuspicion) add('RPT-SMEARPOS-NO-NAAT');
  if (i.pathologyCaseatingGranuloma) add('RPT-PATHOLOGY');
  const required = basis.length > 0;
  return { required, basis, note: required ? '依傳染病防治法通報結核病（第三類法定傳染病）；通報後若排除診斷可銷案。' : '目前不符合指引 2.5 所列通報條件；若醫師高度懷疑或決定給予完整療程即應通報。' };
}

function hasSymptoms(i) {
  const s = i.symptoms || {};
  return (typeof s.coughWeeks === 'number' && s.coughWeeks >= 2) || !!(s.hemoptysis || s.fever || s.weightLoss || s.nightSweats || s.chestPain || s.dyspnea || s.anorexia || s.fatigue);
}

const ENUMS = {
  cxr: ['not_done', 'normal', 'high', 'intermediate', 'low'],
  smear: ['not_done', 'positive', 'negative'],
  naat: ['not_done', 'positive', 'negative'],
  culture: ['not_done', 'pending', 'negative', 'mtbc', 'ntm'],
  antibioticTrial: ['not_done', 'improved', 'not_improved'],
};

/**
 * 疑似肺結核病人之診斷評估（圖 3-1、3.4、表 3-1、第二章定義與通報）。
 * 見 js/diagnosis/API.md 之輸入／輸出說明。
 */
export function assessTbDiagnosis(input = {}) {
  const i = {
    ageYears: null, hiv: false, pregnant: false, symptoms: {}, screening: false,
    cxr: 'not_done', smear: 'not_done', naat: 'not_done', naatInhibitorChecked: false,
    culture: 'not_done', antibioticTrial: 'not_done', pathologyCaseatingGranuloma: false,
    priorTbTreatment: false, reopenedCase: false, clinicianHighSuspicion: false,
    clinicianDecidesFullCourse: false, diedBeforeTreatment: false, extrapulmonarySite: null,
    riskFactors: [], ...input,
  };
  for (const [k, allowed] of Object.entries(ENUMS)) {
    if (!allowed.includes(i[k])) throw new Error(`Invalid ${k}: ${i[k]} (allowed: ${allowed.join('|')})`);
  }
  if (i.extrapulmonarySite === '') i.extrapulmonarySite = null;
  if (i.extrapulmonarySite != null && !(i.extrapulmonarySite in EP_ADVICE)) {
    throw new Error(`Invalid extrapulmonarySite: ${i.extrapulmonarySite} (allowed: ${Object.keys(EP_ADVICE).join('|')})`);
  }
  const t = createTracer();
  const alerts = [];
  const nextSteps = [];
  const step = (text, ruleId) => { const r = getRule(ruleId); nextSteps.push({ text, ruleId, cite: r.cite, source: r.source }); };
  let cls;
  let discrepancy = null;
  // 圖 3-1：胸部 X 光非「高度懷疑」時（可能性不高；或可能性相當低／無明顯異常而仍送檢，皆匯入同一檢驗方塊），
  // 塗片與 NAAT 不一致的兩種組合，終點皆為「審慎評估是否為肺結核」（註 8）。
  const nonHighBranch = ['intermediate', 'low', 'normal'].includes(i.cxr);
  const noteFigureBranch = (combo) => {
    t.fire('DX-FIG31-NONHIGH-DISCORDANT', { cxr: i.cxr, smear: i.smear, naat: i.naat }, '依圖 3-1：審慎評估是否為肺結核');
    const text = combo === 'smear_pos_naat_neg'
      ? '內文 3.4.2-2-2(1) 與表 3-1：塗片陽性者依 NAAT 結果確認是否為結核分枝桿菌或非結核分枝桿菌——塗片陽性而 NAAT 陰性，應審慎評估是否為非結核分枝桿菌。'
      : '內文 3.4.2-2-2(2) 與表 3-1：塗片陰性、NAAT 陽性，高度懷疑為肺結核，或可依臨床判斷再進行第二次 NAAT。';
    discrepancy = { figure: '圖 3-1（肺結核可能性不高分支）：審慎評估是否為肺結核（註 8）', text, cite: getRule('DX-FIG31-NONHIGH-DISCORDANT').cite };
    alerts.push(alertFromRule('DX-FIG31-NONHIGH-DISCORDANT', 'warning', `圖與內文的寫法不同，兩者並列供參：圖 3-1 於此分支的終點為「審慎評估是否為肺結核」（依「核酸增幅試驗的判讀」並綜合臨床表現及培養結果判斷）。${text}`));
  };

  const symptomatic = hasSymptoms(i);
  if (typeof i.symptoms.coughWeeks === 'number' && i.symptoms.coughWeeks >= 2) {
    t.fire('DX-SYM-COUGH', { coughWeeks: i.symptoms.coughWeeks }, '視為疑似肺結核病人');
  }

  // ── 主分類（依證據強度由高至低） ──
  if (i.culture === 'mtbc') {
    cls = 'confirmed';
    t.fire('DX-CULTURE-MTBC', { culture: i.culture }, '細菌學確診');
    t.fire('DST-FIRST-ISOLATE', {});
    step('第一次培養陽性菌株進行第一線藥物感受性試驗（INH、RMP、EMB 等）', 'DST-FIRST-ISOLATE');
  } else if (i.smear === 'positive' && i.naat === 'positive' && i.culture !== 'ntm') {
    cls = 'confirmed';
    t.fire('DX-SMEARPOS-NAATPOS', { smear: i.smear, naat: i.naat }, '細菌學確診（塗片陽性且 NAAT 陽性）');
    if (i.culture === 'not_done') step('仍須同時送分枝桿菌培養（鑑定與藥敏所需）', 'DX-SMEAR-NEG-NOT-EXCLUDE');
  } else if (i.culture === 'ntm') {
    if (i.clinicianDecidesFullCourse || i.pathologyCaseatingGranuloma) {
      cls = i.clinicianDecidesFullCourse ? 'clinical' : 'evaluate_tb';
      if (i.clinicianDecidesFullCourse) t.fire('DX-CLINICAL', { clinicianDecidesFullCourse: true }, '臨床診斷之結核個案');
      t.fire('DX-NTM-CONFLICT-EVIDENCE', { culture: i.culture, naat: i.naat, pathologyCaseatingGranuloma: i.pathologyCaseatingGranuloma, clinicianDecidesFullCourse: i.clinicianDecidesFullCourse });
      alerts.push(alertFromRule('DX-NTM-CONFLICT-EVIDENCE', 'warning'));
      if (i.naat === 'positive') { t.fire('DX-NAAT-CONFLICT-NTM', { naat: i.naat, culture: i.culture }); alerts.push(alertFromRule('DX-NAAT-CONFLICT-NTM', 'warning')); }
      step('綜合臨床、影像、病理與所有檢體結果判斷；建議聯絡疾管署區管中心安排專家諮詢', 'DX-EXPERT-CONSULT');
    } else if (i.naat === 'positive') {
      cls = 'evaluate_tb';
      t.fire('DX-NAAT-CONFLICT-NTM', { naat: i.naat, culture: i.culture });
      alerts.push(alertFromRule('DX-NAAT-CONFLICT-NTM', 'warning'));
      step('綜合臨床、影像與所有培養結果判斷；建議聯絡疾管署區管中心安排專家諮詢', 'DX-EXPERT-CONSULT');
    } else {
      cls = 'ntm';
      t.fire('DX-CULTURE-NTM', { culture: i.culture }, '非結核分枝桿菌；不需通報，已通報者排除診斷');
      alerts.push(alertFromRule('DX-CULTURE-NTM', 'info'));
    }
  } else if (i.clinicianDecidesFullCourse) {
    cls = 'clinical';
    t.fire('DX-CLINICAL', { clinicianDecidesFullCourse: true }, '臨床診斷之結核個案');
  } else if (i.smear === 'positive' && i.naat === 'negative') {
    cls = nonHighBranch ? 'evaluate_tb' : 'evaluate_ntm';
    if (nonHighBranch) noteFigureBranch('smear_pos_naat_neg');
    t.fire('DX-SMEARPOS-NAATNEG', { smear: i.smear, naat: i.naat, naatInhibitorChecked: i.naatInhibitorChecked });
    if (!i.naatInhibitorChecked) step('確認 PCR 反應是否含核酸複製抑制物', 'DX-SMEARPOS-NAATNEG');
    step('等待培養與菌種鑑定；必要時可用另一套檢體再次進行 NAAT', 'DX-SMEARPOS-NAATNEG');
    alerts.push(alertFromRule('DX-SMEARPOS-NAATNEG', 'warning', '塗片陽性不等於結核病：不宜貿然診斷為肺結核，應鑑別非結核分枝桿菌。'));
  } else if (i.smear === 'negative' && i.naat === 'positive') {
    if (i.reopenedCase && i.culture === 'negative') {
      cls = 'evaluate_tb';
      t.fire('DX-REOPEN-EXCLUDE', { reopenedCase: true, culture: i.culture });
      alerts.push(alertFromRule('DX-REOPEN-EXCLUDE', 'info'));
    } else {
      cls = nonHighBranch ? 'evaluate_tb' : 'highly_suspected';
      if (nonHighBranch) noteFigureBranch('smear_neg_naat_pos');
      t.fire('DX-SMEARNEG-NAATPOS', { smear: i.smear, naat: i.naat });
      step('可依臨床判斷以另一套檢體進行第二次 NAAT；綜合臨床表現及培養結果確定診斷', 'DX-SMEARNEG-NAATPOS');
    }
  } else if (i.smear === 'positive' && i.naat === 'not_done') {
    cls = 'presumptive_smear_positive';
    t.fire('DX-SMEARPOS-NO-NAAT', { smear: i.smear, cxr: i.cxr });
    step('進行 NAAT 以鑑別結核分枝桿菌與非結核分枝桿菌', 'DX-SMEARPOS-NO-NAAT');
    if (i.cxr !== 'high') alerts.push(alertFromRule('DX-SMEARPOS-NO-NAAT', 'warning', '胸部 X 光不符合肺結核典型變化但塗片陽性者，務必進行 NAAT，儘速鑑別是否為非結核分枝桿菌。'));
  } else if (i.smear === 'negative' && i.naat === 'negative') {
    if (i.cxr === 'high') {
      if (i.antibioticTrial === 'improved') {
        cls = 'unlikely'; t.fire('DX-ABX-IMPROVED', { antibioticTrial: i.antibioticTrial });
      } else if (i.antibioticTrial === 'not_improved') {
        cls = 'evaluate_tb'; t.fire('DX-ABX-NOT-IMPROVED', { antibioticTrial: i.antibioticTrial });
        t.fire('DX-BACT-NEG-NOT-EXCLUDE', {}); alerts.push(alertFromRule('DX-BACT-NEG-NOT-EXCLUDE', 'info', '若病人有典型臨床表現及胸部 X 光變化，經完整評估後可投予抗結核藥物；即使塗片、NAAT 及培養均陰性，治療後之臨床及胸部 X 光反應仍足以作為診斷依據。'));
      } else {
        cls = 'presumptive'; t.fire('DX-SMEARNEG-NAATNEG-HIGH', { cxr: i.cxr });
        step('給予抗生素（不含 fluoroquinolones 及 aminoglycoside 類）治療 1 星期後複查胸部 X 光', 'DX-SMEARNEG-NAATNEG-HIGH');
        alerts.push(alertFromRule('DX-SMEARNEG-NAATNEG-HIGH', 'danger', '試驗性抗生素不可使用 fluoroquinolones 或 aminoglycoside 類（具抗結核活性，會掩蓋診斷並可能誘發抗藥）。'));
      }
    } else if (i.cxr === 'intermediate') {
      cls = 'unlikely'; t.fire('DX-SMEARNEG-NAATNEG-INTERMEDIATE', { cxr: i.cxr });
    } else if (i.cxr === 'low' || i.cxr === 'normal') {
      cls = 'unlikely'; t.fire(i.cxr === 'low' ? 'DX-CXR-LOW' : 'DX-CXR-NORMAL', { cxr: i.cxr });
    } else {
      cls = 'insufficient'; t.fire('DX-CXR-REQUIRED', { cxr: i.cxr });
      step('安排胸部 X 光檢查', 'DX-CXR-REQUIRED');
    }
    t.fire('DX-SMEAR-NEG-NOT-EXCLUDE', {});
    if (i.culture === 'not_done') step('塗片陰性不能排除結核病，須同時送培養', 'DX-SMEAR-NEG-NOT-EXCLUDE');
    else if (i.culture === 'pending') step('追蹤培養結果（固體培養陰性報告需 8 星期、液體 6 星期）', 'DX-SMEAR-NEG-NOT-EXCLUDE');
  } else {
    // 細菌學檢查尚未齊備：依胸部 X 光決定下一步
    if (i.cxr === 'not_done') {
      cls = 'insufficient';
      t.fire('DX-CXR-REQUIRED', { cxr: i.cxr, symptomatic, screening: i.screening });
      step('安排胸部 X 光檢查，並儘可能與過去的胸部 X 光比較', 'DX-CXR-REQUIRED');
    } else if (i.cxr === 'normal') {
      cls = 'unlikely';
      t.fire('DX-CXR-NORMAL', { cxr: i.cxr });
      step('必要時（如無法排除支氣管內結核）仍可進行痰塗片、NAAT 及培養', 'DX-CXR-NORMAL');
    } else if (i.cxr === 'high') {
      cls = 'presumptive';
      t.fire('DX-CXR-HIGH', { cxr: i.cxr });
      step('立即送痰塗片與培養 2～3 次（至少 1 次清晨痰），其中 1 套同時執行 NAAT', 'DX-CXR-HIGH');
    } else if (i.cxr === 'intermediate') {
      cls = 'presumptive';
      t.fire('DX-CXR-INTERMEDIATE', { cxr: i.cxr });
      step('送痰塗片與培養 2～3 次及 NAAT', 'DX-CXR-INTERMEDIATE');
    } else {
      cls = 'unlikely';
      t.fire('DX-CXR-LOW', { cxr: i.cxr });
      t.fire('DX-NAAT-NOT-INDICATED', { cxr: i.cxr });
      step('依病情進行胸部電腦斷層、支氣管鏡或其他檢查；未能得到正確診斷時可送痰塗片及培養（不建議常規 NAAT）', 'DX-CXR-LOW');
    }
    // 單項已有結果的補充
    if (i.smear === 'negative') { t.fire('DX-SMEAR-NEG-NOT-EXCLUDE', {}); if (i.naat === 'not_done' && (i.cxr === 'high' || i.cxr === 'intermediate')) step('塗片陰性不能排除結核病；完成 NAAT 與培養', 'DX-SMEAR-NEG-NOT-EXCLUDE'); }
    if (i.naat === 'positive' && i.smear === 'not_done') {
      cls = 'highly_suspected';
      t.fire('DX-SMEARNEG-NAATPOS', { smear: i.smear, naat: i.naat }, 'NAAT 陽性但尚無塗片結果：高度懷疑，須完成塗片與培養並綜合判斷');
      step('完成痰塗片與培養；綜合臨床表現及培養結果確定診斷', 'DX-SMEARNEG-NAATPOS');
    }
  }

  // ── 共通修飾 ──
  if (i.naat === 'positive' && i.priorTbTreatment && i.culture !== 'mtbc') {
    t.fire('DX-NAAT-PRIOR-TREATMENT', { priorTbTreatment: true });
    alerts.push(alertFromRule('DX-NAAT-PRIOR-TREATMENT', 'warning'));
  }
  if (i.naat !== 'not_done' && i.cxr === 'low' && cls !== 'confirmed') {
    alerts.push(alertFromRule('DX-NAAT-NOT-INDICATED', 'info'));
  }
  if (cls !== 'confirmed' && cls !== 'ntm' && cls !== 'clinical' && i.pathologyCaseatingGranuloma) {
    alerts.push(alertFromRule('RPT-PATHOLOGY', 'warning', '已有伴隨乾酪性壞死之肉芽腫等典型病理報告：應通報，並以組織進行耐酸性染色與培養。'));
  }
  if (cls === 'unlikely' || cls === 'evaluate_tb' || cls === 'evaluate_ntm') {
    if (i.culture === 'pending' || i.culture === 'not_done') { t.fire('DX-BACT-NEG-NOT-EXCLUDE', {}); alerts.push(alertFromRule('DX-BACT-NEG-NOT-EXCLUDE', 'info', '細菌學檢查陰性並不能完全排除肺結核（近年確診肺結核痰塗片陽性僅約 40%、培養陽性約 80%）；請追蹤培養並持續臨床評估。')); }
  }
  if (i.hiv) {
    t.fire('DX-HIV-WORKUP', { hiv: true }); t.fire('DX-HIV-ATYPICAL', { hiv: true });
    alerts.push(alertFromRule('DX-HIV-WORKUP', 'warning'));
    alerts.push(alertFromRule('DX-HIV-ATYPICAL', 'info'));
  } else if (cls === 'confirmed' || cls === 'clinical' || cls === 'highly_suspected') {
    t.fire('DX-HIV-TEST', {});
    step('治療前檢驗 HBsAg、anti-HCV；若病人未拒絕，建議同時檢測愛滋病毒', 'DX-HIV-TEST');
  }
  if (typeof i.ageYears === 'number' && i.ageYears < 18) {
    t.fire('DX-PEDS-CONTACT', { ageYears: i.ageYears }); t.fire('DX-PEDS-TST-NEG', { ageYears: i.ageYears });
    alerts.push(alertFromRule('DX-PEDS-CONTACT', 'info'));
    alerts.push(alertFromRule('DX-PEDS-TST-NEG', 'info'));
  }
  if (i.pregnant && i.cxr === 'not_done') {
    t.fire('DX-PREGNANT-CXR', { pregnant: true });
    alerts.push(alertFromRule('DX-PREGNANT-CXR', 'warning'));
  }
  alerts.push(alertFromRule('DX-TST-IGRA-NOT-DIAGNOSTIC', 'info'));
  t.fire('DX-TST-IGRA-NOT-DIAGNOSTIC', {});

  // 肺外
  let extrapulmonary = null;
  if (i.extrapulmonarySite) {
    extrapulmonary = extrapulmonaryAdvice(i.extrapulmonarySite, { ageYears: i.ageYears });
    alerts.push(...extrapulmonary.alerts);
    t.merge(extrapulmonary.trace);
    t.fire('DX-SITE-CLASSIFY', { extrapulmonarySite: i.extrapulmonarySite });
  }

  // 分子抗藥性檢測
  const molecularDst = molecularDstIndication(i.riskFactors, { priorTbTreatment: i.priorTbTreatment, reopenedCase: i.reopenedCase });
  t.merge(molecularDst.trace);

  const reporting = reportingAssessment(i, cls, t);
  // 分類不得與個案定義／通報結果矛盾：已符合 2.5 通報條件者，不以「不像肺結核」或「資料不足」作結。
  let workupAssessment = null;
  if (reporting.required && REASSURING.includes(cls)) {
    workupAssessment = TB_CLASSIFICATION[cls];
    t.fire('DX-REPORTABLE-OVERRIDE', { workup: cls, basis: reporting.basis.map((b) => b.ruleId) });
    alerts.push(alertFromRule('DX-REPORTABLE-OVERRIDE', 'warning', `依檢驗流程（圖 3-1）之評估為「${workupAssessment.label}」，但已符合通報條件（${reporting.basis.map((b) => b.text).join('；')}）。請通報並完成診斷評估（含取得細菌學與病理證據）；通報後若排除診斷可銷案。`));
    cls = 'reportable_suspect';
  }
  // 分子抗藥性檢測警示（以最終分類判定是否現在即應送驗）
  if (molecularDst.indicated && cls !== 'ntm' && cls !== 'unlikely' && cls !== 'insufficient') {
    alerts.push(alertFromRule('DST-MOLECULAR-INDICATED', 'warning', `符合快速分子抗藥性檢測適用族群：${molecularDst.reasons.map((r) => r.label).join('；')}。不論痰塗片是否陽性，應儘早送驗（再治個案 INH 抗藥風險約為新病人 2 倍、RMP 約 8 倍）。`));
  }
  if (reporting.required) { t.fire('RPT-REQUIRED', { basis: reporting.basis.map((b) => b.ruleId) }); alerts.unshift(alertFromRule('RPT-REQUIRED', 'danger', reporting.basis.map((b) => b.text).join('；'))); }

  const seenAlert = new Set();
  const uniqueAlerts = alerts.filter((a) => { const k = `${a.code}|${a.detail}`; if (seenAlert.has(k)) return false; seenAlert.add(k); return true; });
  alerts.length = 0; alerts.push(...uniqueAlerts);

  return {
    classification: TB_CLASSIFICATION[cls],
    reassuring: REASSURING.includes(cls),
    workupAssessment,
    discrepancy,
    symptomatic,
    coughThresholdNote: COUGH_THRESHOLD_NOTE,
    nextSteps,
    reporting,
    molecularDst: {
      indicated: molecularDst.indicated, reasons: molecularDst.reasons, derived: molecularDst.derived, cite: molecularDst.cite,
      // 若最終確定為結核個案才需送驗；分類屬不像肺結核／NTM／資料不足時僅列出族群、不發警示
      applicableNow: molecularDst.indicated && cls !== 'ntm' && cls !== 'unlikely' && cls !== 'insufficient',
      note: molecularDst.indicated ? '已符合 3.3.5-3 所列快速分子抗藥性檢測適用族群；一旦診斷為結核病，應儘早送驗。' : '依目前輸入未符合 3.3.5-3 所列族群；其餘族群（抗藥個案接觸者、高風險地區或高負擔國家、分子檢測 RMP 抗藥、治療 2 個月培養仍陽性、擬用二線藥、畜牧／動物接觸、M. bovis 接觸者、LTBI 治療後發病）請以 riskFactors 明確提供。',
    },
    extrapulmonary,
    alerts: sortAlerts(alerts),
    trace: t.trace,
    disclaimer: '本結果為依指引整理之輔助資訊，診斷仍須由醫師綜合臨床、影像與細菌學結果判斷。',
  };
}

/** 表 3-1 NAAT 判讀原則（四象限）。 */
export function interpretSmearNaat(smear, naat) {
  if (!['positive', 'negative'].includes(smear) || !['positive', 'negative'].includes(naat)) throw new Error('smear/naat must be positive|negative');
  const map = {
    'positive/positive': ['DX-SMEARPOS-NAATPOS', '結核分枝桿菌'],
    'positive/negative': ['DX-SMEARPOS-NAATNEG', '審慎評估是否為非結核分枝桿菌'],
    'negative/positive': ['DX-SMEARNEG-NAATPOS', '高度懷疑為結核分枝桿菌'],
    'negative/negative': ['DX-SMEAR-NEG-NOT-EXCLUDE', '審慎評估是否無結核分枝桿菌（痰中應無結核分枝桿菌或菌量極低）'],
  };
  const [ruleId, text] = map[`${smear}/${naat}`];
  const t = createTracer();
  t.fire(ruleId, { smear, naat }, text);
  return { interpretation: text, ruleId, cite: { chapter: '第三章', ref: '表 3-1' }, source: 'TW', trace: t.trace };
}
