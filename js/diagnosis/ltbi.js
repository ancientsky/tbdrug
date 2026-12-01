// 潛伏結核感染（LTBI）診斷決策邏輯（指引第八、九、十章）
// 僅處理「誰該檢驗、用什麼檢驗、如何判讀、是否可進入治療評估」；
// 處方選擇與劑量屬 js/engine，不在此重複。
import { createTracer, alertFromRule, getRule, sortAlerts } from './rules.js';

/** 令人安心（觀察、停止、無需治療）的決定代碼；不得與 danger 警示並存。 */
export const REASSURING_LTBI_DECISIONS = ['observe', 'stop_prophylaxis', 'already_treated_equivalent', 'wait_8_weeks', 'retest_at_8_weeks', 'test'];
export const REASSURING_IGRA_FOLLOW_UPS = ['observe', 'stop_prophylaxis', 'risk_group_negative'];

const num = (v) => typeof v === 'number' && Number.isFinite(v);

export const LTBI_RISK_GROUPS = {
  tb_contact: '結核病接觸者',
  indigenous_mountain: '山地原鄉住民',
  healthcare_worker: '醫療從業人員',
  correctional: '矯正機關收容人及工作人員',
  long_term_care: '長照機構住民及工作人員',
  new_immigrant_high_burden: '來自結核病高負擔國家新住民',
  hiv: '愛滋感染者',
  drug_use: '藥癮者',
  dialysis: '慢性腹膜或血液透析',
  copd_60plus: '60 歲以上慢性阻塞性肺病',
  dm_poor_control_45plus: '45 歲以上血糖控制不佳的糖尿病（HbA1c ≥ 9%）',
  silicosis: '矽肺症',
  anti_tnf: '風濕免疫疾病接受抗腫瘤壞死因子治療者',
  transplant: '準備做器官或骨髓移植的待移植者與捐贈者',
  county_program: '縣市自提風險族群並經疾管署核備者',
};
export const LTBI_PLANNED_GROUPS = {
  homeless: '遊民',
  migrant_worker_high_burden: '來自結核病高負擔國家的移工',
};

export const SCREEN_STATUS_LABELS = {
  policy_target: '政策推動之 LTBI 檢驗及治療對象',
  planned_target: '規劃推動對象',
  individual_assessment: '非政策對象：依風險與免疫力個別評估',
};
export const CONTACT_COLUMN_LABELS = {
  smear_positive_all_ages: '痰塗片陽性且培養為結核分枝桿菌之肺結核：全年齡層接觸者',
  smear_negative_under13: '痰塗片陰性且培養為結核分枝桿菌之肺結核：未滿 13 歲接觸者',
  smear_negative_13plus_household_or_chronic: '痰塗片陰性且培養為結核分枝桿菌之肺結核：13 歲以上共同居住或慢性病患者',
  smear_negative_13plus_other: '痰塗片陰性且培養為結核分枝桿菌之肺結核：13 歲以上其他接觸者',
  culture_negative: '痰培養陰性之肺結核（5 歲以上確診個案）',
  extrapulmonary_or_index_under5: '單純肺外或未滿 5 歲之確診個案（尋找感染源）',
  smear_positive_naat_negative_pending: '指標痰塗片陽性但 NAAT 陰性：待培養及鑑定結果',
  culture_pending: '指標個案培養結果未出',
};
export const LIVER_GROUP_LABELS = {
  risk: '具肝炎風險狀況（肝硬化、慢性肝炎或肝病變、酒癮、靜脈毒癮、HIV 陽性、孕婦及產後 3 個月內）',
  age35_abnormal: '35 歲以上，基礎檢驗任一異常',
  age35: '35 歲以上，無上述風險狀況',
  under35: '未滿 35 歲，無上述風險狀況',
};
export const PRIOR_REGIMEN_OPTIONS = {
  rmp_pza_2m: { label: '已接受含 RMP＋PZA 處方 2 個月以上', cite: { chapter: '第十章', ref: '10.4.4-7' } },
  inh_rmp_3m: { label: '已接受 INH＋RMP 處方 3 個月以上', cite: { chapter: '第十章', ref: '10.4.4-7' } },
};
export const LTBI_TEST_RESULT_OPTIONS = {
  not_done: '尚未檢驗',
  positive: '陽性（未指明檢驗工具；依年齡與是否可執行 IGRA 推定）',
  igra_positive: 'IGRA 陽性',
  tst_positive: 'TST 陽性',
  negative: '陰性',
  indeterminate_low_mitogen: 'IGRA 無法判定（Nil ≤ 8 且 mitogen−nil < 0.5）',
};
const CITE_10_2_1 = { chapter: '第十章', ref: '10.2.1' };
const CITE_T10_2 = { chapter: '第十章', ref: '表 10-2' };
const CITE_F10_2 = { chapter: '第十章', ref: '圖 10-2' };

/** 10.2.1：是否屬 LTBI 檢驗及治療之政策／規劃推動對象。 */
export function riskGroupScreening(groups = []) {
  const t = createTracer();
  const policy = groups.filter((g) => g in LTBI_RISK_GROUPS).map((g) => ({ key: g, label: LTBI_RISK_GROUPS[g], cite: CITE_10_2_1 }));
  const planned = groups.filter((g) => g in LTBI_PLANNED_GROUPS).map((g) => ({ key: g, label: LTBI_PLANNED_GROUPS[g], cite: CITE_10_2_1 }));
  const unknown = groups.filter((g) => !(g in LTBI_RISK_GROUPS) && !(g in LTBI_PLANNED_GROUPS));
  if (unknown.length) throw new Error(`Unknown risk group: ${unknown.join(', ')}`);
  const alerts = [];
  let status;
  if (policy.length) { status = 'policy_target'; t.fire('LT-RISK-GROUP', { groups }, '屬政策推動之 LTBI 檢驗及治療對象'); }
  else if (planned.length) { status = 'planned_target'; t.fire('LT-RISK-GROUP', { groups }, '屬規劃推動對象'); }
  else { status = 'individual_assessment'; t.fire('LT-NON-CONTACT', { groups }); alerts.push(alertFromRule('LT-NON-CONTACT', 'info')); }
  if (groups.includes('anti_tnf')) { t.fire('LT-TNF-4WK', {}); alerts.push(alertFromRule('LT-TNF-4WK', 'warning')); }
  if (groups.includes('hiv')) { t.fire('LT-HIV-ANNUAL-CXR', {}); alerts.push(alertFromRule('LT-HIV-ANNUAL-CXR', 'info')); }
  return { status, statusLabel: SCREEN_STATUS_LABELS[status], label: SCREEN_STATUS_LABELS[status], policy, planned, alerts: sortAlerts(alerts), trace: t.trace, cite: CITE_10_2_1 };
}

/**
 * 表 10-2：依指標個案傳染性與接觸者特性決定接觸者檢查。
 * index.type：'pulmonary_culture_mtbc' | 'pulmonary_culture_negative' | 'extrapulmonary_only' | 'culture_pending'
 */
export function contactInvestigationPlan({ index = {}, contact = {} } = {}) {
  const ix = { type: 'pulmonary_culture_mtbc', smearPositive: false, naat: 'not_done', ageYears: null, resistance: 'none', chronicInfectious: false, ...index };
  const ct = { ageYears: null, household: false, chronicDisease: false, pregnant: false, cxrNormalWithin3Months: false, weeksSinceExposureEnded: null, ...contact };
  if (!num(ct.ageYears)) throw new Error('contact.ageYears is required');
  const types = ['pulmonary_culture_mtbc', 'pulmonary_culture_negative', 'extrapulmonary_only', 'culture_pending'];
  if (!types.includes(ix.type)) throw new Error(`Invalid index.type: ${ix.type}`);
  const t = createTracer();
  const alerts = [];
  const indexUnder5 = num(ix.ageYears) && ix.ageYears < 5;

  let column; let ltbiTest = false; let deferred = false; let purpose = '找出已發病之接觸者並評估潛伏結核感染';
  if (ix.smearPositive && ix.naat === 'negative' && ix.type !== 'pulmonary_culture_mtbc') {
    column = 'smear_positive_naat_negative_pending'; deferred = true;
    t.fire('LT-CONTACT-SPOS-NAATNEG', { smearPositive: true, naat: ix.naat });
    alerts.push(alertFromRule('LT-CONTACT-SPOS-NAATNEG', 'info'));
  } else if (ix.type === 'culture_pending') {
    column = 'culture_pending'; deferred = false;
    t.fire('LT-CONTACT-PENDING', { type: ix.type });
    alerts.push(alertFromRule('LT-CONTACT-PENDING', 'info'));
  } else if (ix.type === 'extrapulmonary_only' || indexUnder5) {
    column = 'extrapulmonary_or_index_under5'; purpose = '尋找感染源';
    t.fire('LT-CONTACT-EP-OR-CHILD-INDEX', { type: ix.type, indexAge: ix.ageYears });
    if (ct.ageYears < 5) { t.fire('LT-CONTACT-SOURCE-AGE', { contactAge: ct.ageYears }); alerts.push(alertFromRule('LT-CONTACT-SOURCE-AGE', 'info')); }
  } else if (ix.type === 'pulmonary_culture_negative') {
    column = 'culture_negative'; t.fire('LT-CONTACT-CNEG', { type: ix.type });
  } else if (ix.smearPositive) {
    column = 'smear_positive_all_ages'; ltbiTest = true; t.fire('LT-CONTACT-SPOS', { smearPositive: true });
  } else if (ct.ageYears < 13) {
    column = 'smear_negative_under13'; ltbiTest = true; t.fire('LT-CONTACT-SNEG-ELIGIBLE', { contactAge: ct.ageYears });
  } else if (ct.household || ct.chronicDisease) {
    column = 'smear_negative_13plus_household_or_chronic'; ltbiTest = true;
    t.fire('LT-CONTACT-SNEG-ELIGIBLE', { contactAge: ct.ageYears, household: ct.household, chronicDisease: ct.chronicDisease });
  } else {
    column = 'smear_negative_13plus_other'; t.fire('LT-CONTACT-SNEG-OTHER', { contactAge: ct.ageYears });
    if (ct.ageYears >= 65) alerts.push(alertFromRule('LT-CONTACT-SNEG-OTHER', 'info', '65 歲以上接觸者發病風險仍高於未滿 65 歲族群，建議納入常規風險族群胸部 X 光篩檢計畫。'));
  }

  // 胸部 X 光
  const cxr = { required: !deferred, withinMonths: 1, waivedByRecentNormal: !!ct.cxrNormalWithin3Months };
  if (!deferred) t.fire('LT-CONTACT-CXR', { cxrNormalWithin3Months: ct.cxrNormalWithin3Months });

  // LTBI 檢驗時機
  let ltbi = { indicated: ltbiTest, test: null, timing: null };
  if (ltbiTest) {
    const tc = chooseLtbiTest({ ageYears: ct.ageYears });
    t.merge(tc.trace);
    if (ct.ageYears < 5) {
      t.fire('LT-CONTACT-UNDER5-PROMPT', { contactAge: ct.ageYears });
      ltbi = { indicated: true, test: tc.test, timing: '儘速檢驗並先給予預防性治療；陰性者於終止有效暴露滿 8 週後再次檢驗' };
      alerts.push(alertFromRule('LT-CONTACT-UNDER5-PROMPT', 'warning'));
    } else {
      t.fire('LT-CONTACT-8WK', { contactAge: ct.ageYears, weeksSinceExposureEnded: ct.weeksSinceExposureEnded });
      const ready = num(ct.weeksSinceExposureEnded) ? ct.weeksSinceExposureEnded >= 8 : null;
      ltbi = { indicated: true, test: tc.test, timing: '與指標個案終止有效暴露滿 8 週後檢驗', readyNow: ready };
    }
  }

  // 第 12 個月胸部 X 光
  const month12Cxr = ltbiTest
    ? { applies: true, rule: '應執行 LTBI 檢驗未執行、應加入 LTBI 治療未加入或中斷治療者：第 12 個月胸部 X 光；LTBI 檢驗陰性或持續／完成 LTBI 治療者不需。' }
    : { applies: false, rule: '表 10-2 此欄不需第 12 個月胸部 X 光。' };
  if (ltbiTest) t.fire('LT-CONTACT-12M-CXR', {});

  // 抗藥／慢性傳染性指標
  let extendedFollowUp = null;
  if (ix.resistance === 'mdr_rr') {
    t.fire('LT-CONTACT-MDR', { resistance: ix.resistance });
    alerts.push(alertFromRule('LT-CONTACT-MDR', 'danger'));
    extendedFollowUp = { intervalMonths: 6, maxYearsAfterExposureEnd: 2, referral: 'TMTC 團隊（含聯盟醫院）或約定院所' };
  } else if (ix.chronicInfectious) {
    t.fire('LT-CONTACT-CHRONIC-INDEX', {});
    alerts.push(alertFromRule('LT-CONTACT-CHRONIC-INDEX', 'warning'));
    extendedFollowUp = { intervalMonths: 12, maxYearsAfterExposureEnd: 2, referral: null };
  }
  if (ct.pregnant) { t.fire('LT-CONTACT-PREGNANT', {}); alerts.push(alertFromRule('LT-CONTACT-PREGNANT', 'warning')); }

  return { column, columnLabel: CONTACT_COLUMN_LABELS[column], purpose, deferred, cxr, ltbi, month12Cxr, extendedFollowUp, alerts: sortAlerts(alerts), trace: t.trace, cite: CITE_T10_2 };
}

/** 10.4.2：依年齡選擇 LTBI 檢驗工具。ageYears 可為小數（如 1.5）。 */
export function chooseLtbiTest({ ageYears, igraFeasible = true, newbornExposure = false } = {}) {
  if (!num(ageYears) || ageYears < 0) throw new Error('ageYears is required');
  const t = createTracer();
  if (newbornExposure) {
    t.fire('LT-TEST-NEWBORN', { newbornExposure });
    return { test: 'none', label: '無須檢驗，直接預防性治療', trace: t.trace, cite: getRule('LT-TEST-NEWBORN').cite };
  }
  if (ageYears < 2) { t.fire('LT-TEST-UNDER2', { ageYears }); return { test: 'TST', label: '結核菌素皮膚測驗（TST）', trace: t.trace, cite: getRule('LT-TEST-UNDER2').cite }; }
  if (ageYears < 5 && !igraFeasible) { t.fire('LT-TEST-2TO5-TST', { ageYears, igraFeasible }); return { test: 'TST', label: '結核菌素皮膚測驗（TST；無法執行 IGRA）', trace: t.trace, cite: getRule('LT-TEST-2TO5-TST').cite }; }
  t.fire('LT-TEST-2PLUS', { ageYears });
  const out = { test: 'IGRA', label: '丙型干擾素釋放試驗（IGRA）', trace: t.trace, cite: getRule('LT-TEST-2PLUS').cite };
  if (!igraFeasible) out.note = '指引僅允許 2 歲（含）至未滿 5 歲無法執行 IGRA 者改用 TST；5 歲以上「極少數無法完成 IGRA 檢驗的民眾」方使用 TST（10.2.3）。';
  return out;
}

/** 解析卡介苗接種史：必須明確提供 true｜false｜'unknown'，不設預設值。 */
function parseBcg(v, fn) {
  if (v === true || v === false || v === 'unknown') return v;
  throw new Error(`${fn}: bcgVaccinated is required (true | false | 'unknown')`);
}

/**
 * TST 判讀。預設依第十章（及表 8-4）之 5／10 mm 標準；同時回傳第八章 8.3 三級標準之結果並提示差異。
 * bcgVaccinated 為必填：true｜false｜'unknown'。'unknown' 時同時回傳兩種判讀（readings），
 * 兩者結論不同則 positive 與 cutoffMm 為 null。
 */
export function interpretTst(input = {}) {
  const i = { indurationMm: null, bcgVaccinated: undefined, hiv: false, immunosuppressed: false, ageYears: null, yearsSinceBcg: null, tbRiskFactors: false, ...input };
  if (!num(i.indurationMm) || i.indurationMm < 0) throw new Error('indurationMm is required');
  const bcg = parseBcg(i.bcgVaccinated, 'interpretTst');
  const t = createTracer();
  const alerts = [];
  const immuno = i.hiv || i.immunosuppressed;
  const readings = {
    vaccinated: { cutoffMm: immuno ? 5 : 10, positive: i.indurationMm >= (immuno ? 5 : 10), label: '已接種卡介苗' },
    unvaccinated: { cutoffMm: 5, positive: i.indurationMm >= 5, label: '未接種卡介苗' },
  };
  let cutoffMm; let positive; let lowCut;
  if (bcg === 'unknown' && !immuno) {
    t.fire('LT-BCG-UNKNOWN', { indurationMm: i.indurationMm });
    t.fire('LT-TST-10MM', { bcgVaccinated: true, indurationMm: i.indurationMm }, '若已接種：臨界值 10 mm');
    t.fire('LT-TST-5MM', { bcgVaccinated: false, indurationMm: i.indurationMm }, '若未接種：臨界值 5 mm');
    const agree = readings.vaccinated.positive === readings.unvaccinated.positive;
    positive = agree ? readings.vaccinated.positive : null; cutoffMm = null; lowCut = null;
    alerts.push(alertFromRule('LT-BCG-UNKNOWN', agree ? 'info' : 'warning', agree
      ? `卡介苗接種史不明；本結果以 5 mm 或 10 mm 判讀皆為${positive ? '陽性' : '陰性'}。`
      : `卡介苗接種史不明：以 10 mm（已接種）判讀為陰性、以 5 mm（未接種）判讀為陽性。請查證接種紀錄後再判讀。`));
  } else {
    lowCut = bcg !== true || immuno;
    cutoffMm = lowCut ? 5 : 10;
    t.fire(lowCut ? 'LT-TST-5MM' : 'LT-TST-10MM', { bcgVaccinated: bcg, hiv: i.hiv, immunosuppressed: i.immunosuppressed, indurationMm: i.indurationMm }, `臨界值 ${cutoffMm} mm`);
    positive = i.indurationMm >= cutoffMm;
  }

  // 第八章 8.3 三級標準（接種史不明且非免疫不全時不計算）
  let ch8 = null;
  if (lowCut === true) {
    ch8 = { cutoffMm: 5, ruleId: 'LT-TST-CH8-5MM' };
  } else if (lowCut === false) {
    if (i.tbRiskFactors) ch8 = { cutoffMm: 10, ruleId: 'LT-TST-CH8-10MM' };
    else if (num(i.ageYears) && num(i.yearsSinceBcg)) ch8 = (i.ageYears > 6 && i.yearsSinceBcg > 6) ? { cutoffMm: 10, ruleId: 'LT-TST-CH8-10MM' } : { cutoffMm: 15, ruleId: 'LT-TST-CH8-15MM' };
    else if (num(i.ageYears) && i.ageYears <= 6) ch8 = { cutoffMm: 15, ruleId: 'LT-TST-CH8-15MM' };
  }
  if (ch8) {
    ch8.positive = i.indurationMm >= ch8.cutoffMm;
    ch8.cite = getRule(ch8.ruleId).cite;
    t.fire(ch8.ruleId, { ageYears: i.ageYears, yearsSinceBcg: i.yearsSinceBcg, tbRiskFactors: i.tbRiskFactors }, `第八章 8.3 臨界值 ${ch8.cutoffMm} mm`);
    if (ch8.positive !== positive) {
      t.fire('LT-TST-DISCREPANCY', { ch10Cutoff: cutoffMm, ch8Cutoff: ch8.cutoffMm, indurationMm: i.indurationMm });
      alerts.push(alertFromRule('LT-TST-DISCREPANCY', 'warning', `本結果依第十章（${cutoffMm} mm）為${positive ? '陽性' : '陰性'}，依第八章 8.3（${ch8.cutoffMm} mm）為${ch8.positive ? '陽性' : '陰性'}。接觸者及 LTBI 政策對象依第十章／表 8-4 判讀。`));
    }
  }
  t.fire('LT-TST-READ-TIME', {});
  if (positive === false && immuno) { t.fire('LT-IMMUNOCOMPROMISED-FALSE-NEG', {}); alerts.push(alertFromRule('LT-IMMUNOCOMPROMISED-FALSE-NEG', 'warning')); }
  const label = positive === null ? '無法判定（卡介苗接種史不明）' : positive ? 'TST 陽性' : 'TST 陰性';
  return { positive, cutoffMm, label, bcgStatus: bcg, readings, scheme: 'ch10', ch8, alerts: sortAlerts(alerts), trace: t.trace, cite: getRule(lowCut === false ? 'LT-TST-10MM' : 'LT-TST-5MM').cite };
}

/** interpretIgra 陰性結果所需之情境欄位（供 UI 產生表單與缺漏提示）。 */
export const IGRA_NEGATIVE_CONTEXT_FIELDS = {
  isContact: '是否為結核病接觸者（true｜false）',
  ageYears: '年齡（歲；接觸者必填）',
  weeksSinceExposureEnded: '距與指標個案終止有效暴露之週數（接觸者必填）',
};
export const IGRA_FOLLOW_UP_LABELS = {
  refer_for_treatment_evaluation: '轉介治療評估',
  window_prophylaxis_retest: '預防性治療，滿 8 週複驗',
  stop_prophylaxis: '可停止預防性治療',
  retest_at_8_weeks: '滿 8 週後再檢驗',
  observe: '觀察',
  risk_group_negative: '陰性（非接觸者）',
  repeat_test: '重新採檢',
  treat_after_excluding_tb: '排除發病後建議 LTBI 治療',
  needs_input: '資料不足',
};

/**
 * IGRA 判讀（10.2.3、圖 10-1、表 10-2）。result：'positive'|'negative'|'indeterminate'。
 * 陰性結果必須提供情境：isContact（boolean）；接觸者另需 ageYears 與 weeksSinceExposureEnded。
 * 缺漏時回傳 status:'needs_input' 與 missing 清單，不下結論（僅型別錯誤才 throw）。
 */
export function interpretIgra(input = {}) {
  const i = { result: null, nil: null, mitogenMinusNil: null, hiv: false, immunosuppressed: false, cd4: null, isContact: undefined, ageYears: undefined, weeksSinceExposureEnded: undefined, ...input };
  if (!['positive', 'negative', 'indeterminate'].includes(i.result)) throw new Error('result must be positive|negative|indeterminate');
  if (i.isContact != null && typeof i.isContact !== 'boolean') throw new Error('isContact must be boolean');
  for (const k of ['ageYears', 'weeksSinceExposureEnded']) if (i[k] != null && (!num(i[k]) || i[k] < 0)) throw new Error(`${k} must be a non-negative number`);
  const t = createTracer();
  const alerts = [];
  const cite = { chapter: '第十章', ref: '10.2.3' };
  let action; let treatAsPositive = false; let repeat = false; let followUp; let status = 'final'; let missing = [];
  const out = () => ({ result: i.result, status, missing, followUp, followUpLabel: IGRA_FOLLOW_UP_LABELS[followUp], treatAsPositive, repeat, action, alerts: sortAlerts(alerts), trace: t.trace, cite });

  if (i.result === 'positive') {
    t.fire('LT-IGRA-POSITIVE', {}); treatAsPositive = true; followUp = 'refer_for_treatment_evaluation';
    action = '轉介合作醫師進行治療評估（須有最近 1 個月內胸部 X 光以排除結核病）';
    return out();
  }
  if (i.result === 'indeterminate') {
    if (num(i.nil) && i.nil > 8) {
      t.fire('LT-IGRA-INDET-NIL', { nil: i.nil }); repeat = true; followUp = 'repeat_test';
      action = 'Nil > 8：通常為人為操作不當，建議重新採檢';
    } else if (num(i.nil) && num(i.mitogenMinusNil) && i.mitogenMinusNil < 0.5) {
      t.fire('LT-IGRA-INDET-MITOGEN', { nil: i.nil, mitogenMinusNil: i.mitogenMinusNil }); treatAsPositive = true; followUp = 'treat_after_excluding_tb';
      action = '可能為免疫力不佳：排除結核病發病後建議提供 LTBI 治療；如有疑義可重新採檢';
      alerts.push(alertFromRule('LT-IGRA-INDET-MITOGEN', 'warning'));
    } else {
      t.fire('LT-IGRA-INDET-OTHER', { nil: i.nil, mitogenMinusNil: i.mitogenMinusNil }); repeat = true; followUp = 'repeat_test';
      action = '請提供 Nil 與 mitogen−nil 數值以判讀；指引未就其他情形另訂處置，建議重新採檢或與實驗室確認';
    }
    return out();
  }

  // ── 陰性：依情境判讀 ──
  if (i.hiv || i.immunosuppressed) { t.fire('LT-IMMUNOCOMPROMISED-FALSE-NEG', {}); alerts.push(alertFromRule('LT-IMMUNOCOMPROMISED-FALSE-NEG', 'warning')); }
  if (i.hiv && num(i.cd4) && i.cd4 < 200) { t.fire('LT-HIV-RETEST', { cd4: i.cd4 }); alerts.push(alertFromRule('LT-HIV-RETEST', 'warning')); repeat = true; }
  if (i.isContact == null) missing.push('isContact');
  else if (i.isContact) { if (!num(i.ageYears)) missing.push('ageYears'); if (!num(i.weeksSinceExposureEnded)) missing.push('weeksSinceExposureEnded'); }
  if (missing.length) {
    status = 'needs_input'; followUp = 'needs_input';
    missing = missing.map((field) => ({ field, label: IGRA_NEGATIVE_CONTEXT_FIELDS[field] }));
    t.fire('LT-IGRA-NEG-NEEDS-CONTEXT', { missing: missing.map((m) => m.field) });
    alerts.push(alertFromRule('LT-IGRA-NEG-NEEDS-CONTEXT', 'warning'));
    action = `IGRA 陰性，但尚無法給出處置建議：請補充 ${missing.map((m) => m.label).join('、')}`;
    return out();
  }
  if (!i.isContact) {
    t.fire('LT-IGRA-NEG-NONCONTACT', {}); followUp = 'risk_group_negative';
    action = '陰性：目前無潛伏結核感染之檢驗證據；陰性不能排除結核病，出現疑似症狀仍應就醫評估';
    return out();
  }
  const reached = i.weeksSinceExposureEnded >= 8;
  if (i.ageYears < 2) { t.fire('LT-PATH-TEST-NOT-STANDARD', { ageYears: i.ageYears }); alerts.push(alertFromRule('LT-PATH-TEST-NOT-STANDARD', 'warning')); }
  if (i.ageYears < 5) {
    if (reached) {
      t.fire('LT-PATH-UNDER5-NEG-8WK', { weeksSinceExposureEnded: i.weeksSinceExposureEnded }); followUp = 'stop_prophylaxis';
      action = '未滿 5 歲接觸者，終止有效暴露滿 8 週之檢驗為陰性：可停止預防性治療；出現症狀及時就醫';
    } else {
      t.fire('LT-PATH-UNDER5-NEG', { weeksSinceExposureEnded: i.weeksSinceExposureEnded }); followUp = 'window_prophylaxis_retest'; repeat = true;
      alerts.push(alertFromRule('LT-PATH-UNDER5-NEG', 'warning'));
      action = '未滿 5 歲接觸者，尚未滿終止有效暴露後 8 週：陰性不可結案——建議開始（或持續）預防性治療，滿 8 週後再次檢驗，由醫師評估決定是否完成 LTBI 治療';
    }
  } else if (reached) {
    t.fire('LT-IGRA-NEGATIVE', {}); followUp = 'observe';
    action = '5 歲以上接觸者，終止有效暴露滿 8 週之 IGRA 陰性：觀察，出現症狀及時就醫';
  } else {
    t.fire('LT-PATH-5PLUS-TOO-EARLY', { weeksSinceExposureEnded: i.weeksSinceExposureEnded }); followUp = 'retest_at_8_weeks'; repeat = true;
    alerts.push(alertFromRule('LT-PATH-5PLUS-TOO-EARLY', 'warning', '表 10-2 之 LTBI 檢驗時點為與指標個案終止有效暴露滿 8 週；未滿 8 週之陰性結果尚非定論。'));
    action = '5 歲以上接觸者，檢驗時距終止有效暴露未滿 8 週：陰性尚非定論，滿 8 週後再檢驗';
  }
  return out();
}

/**
 * 圖 10-1：接觸者 LTBI 治療評估流程（診療醫師使用）。
 * clinical：'suspect_tb' | 'cannot_exclude' | 'normal'（臨床與胸部 X 光綜合判讀）
 * testResult：見 LTBI_TEST_RESULT_OPTIONS。
 *   'positive' 未指明檢驗工具時：未滿 2 歲視為 TST；2 歲（含）以上依 igraFeasible 推定（true → IGRA、false → TST）。
 *   'indeterminate_low_mitogen'：IGRA 無法判定且 Nil ≤ 8、mitogen−nil < 0.5（interpretIgra 之 treatAsPositive）。
 */
export function assessLtbiPathway(input = {}) {
  const i = { ageYears: null, newbornExposure: false, clinical: null, cxrWithin1Month: false, testResult: 'not_done', weeksSinceExposureEnded: null, igraFeasible: true, pregnant: false, hiv: false, indexUnclearOrFamilyHesitant: false, priorRegimen: null, ...input };
  if (!num(i.ageYears)) throw new Error('ageYears is required');
  if (!['suspect_tb', 'cannot_exclude', 'normal'].includes(i.clinical)) throw new Error('clinical must be suspect_tb|cannot_exclude|normal');
  if (!(i.testResult in LTBI_TEST_RESULT_OPTIONS)) throw new Error(`testResult must be ${Object.keys(LTBI_TEST_RESULT_OPTIONS).join('|')}`);
  if (i.priorRegimen === '') i.priorRegimen = null;
  if (i.priorRegimen != null && !(i.priorRegimen in PRIOR_REGIMEN_OPTIONS)) throw new Error(`priorRegimen must be ${Object.keys(PRIOR_REGIMEN_OPTIONS).join('|')} or null`);
  const t = createTracer();
  const alerts = [];
  const nextSteps = [];
  let resolvedTest = null; // 實際據以判讀之檢驗工具

  const TREATMENT_CODES = ['treat', 'treat_pending_igra', 'window_prophylaxis', 'test_and_prophylaxis', 'prophylaxis_complete'];
  const done = (code0, label0) => {
    let code = code0; let label = label0; let pendingDecision = null;
    if (!i.cxrWithin1Month && TREATMENT_CODES.includes(code0)) {
      // 圖 10-1 註 7：須有最近 1 個月內胸部 X 光並排除活動性結核病後，才予以 LTBI 治療
      pendingDecision = { code: code0, label: label0 };
      code = 'cxr_required';
      label = '尚不可開始 LTBI 治療或預防性治療：須先有最近 1 個月內胸部 X 光並排除活動性結核病';
      t.fire('LT-CXR-REQUIRED-BEFORE-TREATMENT', { cxrWithin1Month: false, pending: code0 });
      alerts.unshift(alertFromRule('LT-CXR-REQUIRED-BEFORE-TREATMENT', 'danger'));
    }
    if (i.indexUnclearOrFamilyHesitant && (code === 'window_prophylaxis' || code === 'test_and_prophylaxis' || code === 'treat_pending_igra')) {
      t.fire('LT-PATH-INDEX-UNCLEAR', {}); alerts.push(alertFromRule('LT-PATH-INDEX-UNCLEAR', 'info'));
    }
    const noTest = code === 'report_tb' || code === 'exclude_tb_first';
    const recommendedTest = noTest ? null : (i.newbornExposure ? 'none' : chooseLtbiTest({ ageYears: i.ageYears, igraFeasible: i.igraFeasible }).test);
    return {
      decision: { code, label }, pendingDecision, blocked: code === 'cxr_required', recommendedTest, resolvedTest,
      testResultLabel: LTBI_TEST_RESULT_OPTIONS[i.testResult],
      priorRegimenLabel: i.priorRegimen ? PRIOR_REGIMEN_OPTIONS[i.priorRegimen].label : null,
      nextSteps, alerts: sortAlerts(alerts), trace: t.trace, cite: { chapter: '第十章', ref: '圖 10-1' },
      regimenNote: '處方選擇與劑量請使用「LTBI 處方」功能（指引 10.4.3、表 10-3、表 10-5）。',
    };
  };

  t.fire('LT-EXCLUDE-ACTIVE', { clinical: i.clinical, cxrWithin1Month: i.cxrWithin1Month });
  if (i.clinical === 'suspect_tb') {
    t.fire('LT-PATH-SUSPECT-TB', {});
    alerts.push(alertFromRule('LT-PATH-SUSPECT-TB', 'danger'));
    return done('report_tb', '通報結核病並進行相關處置；不可給予 LTBI 處方');
  }
  if (i.clinical === 'cannot_exclude') {
    t.fire('LT-PATH-CANNOT-EXCLUDE', {});
    alerts.push(alertFromRule('LT-PATH-CANNOT-EXCLUDE', 'warning'));
    return done('exclude_tb_first', '送 3 天痰液（無痰時抽胃液）抹片及培養以排除結核病，排除後再評估 LTBI 治療');
  }
  if (!i.cxrWithin1Month) {
    alerts.push(alertFromRule('LT-EXCLUDE-ACTIVE', 'warning', '治療評估時應有最近 1 個月內胸部 X 光檢查結果。'));
    nextSteps.push('補做（或取得）最近 1 個月內胸部 X 光，排除活動性結核病');
  }
  if (i.priorRegimen) {
    t.fire('LT-PRIOR-TB-REGIMEN-EQUIV', { priorRegimen: i.priorRegimen });
    alerts.push(alertFromRule('LT-PRIOR-TB-REGIMEN-EQUIV', 'info'));
    return done('already_treated_equivalent', '等同已完成 LTBI 治療，排除活動性結核病後不需重複治療');
  }
  if (i.pregnant) { t.fire('LT-CONTACT-PREGNANT', {}); alerts.push(alertFromRule('LT-CONTACT-PREGNANT', 'info')); }
  if (i.hiv) { t.fire('LT-HIV-ANNUAL-CXR', {}); alerts.push(alertFromRule('LT-HIV-ANNUAL-CXR', 'info')); }

  const reached8wk = num(i.weeksSinceExposureEnded) ? i.weeksSinceExposureEnded >= 8 : null;

  if (i.newbornExposure) {
    t.fire('LT-PATH-NEWBORN', {});
    t.fire('LT-TEST-NEWBORN', {});
    return done('prophylaxis_complete', '新生兒：無須 TST，給予並完成預防性治療；完成後做 TST 判定是否接種卡介苗');
  }
  const test = chooseLtbiTest({ ageYears: i.ageYears, igraFeasible: i.igraFeasible });
  t.merge(test.trace);

  // 解析陽性結果所依據之檢驗工具
  const band = i.ageYears < 2 ? 'u2' : i.ageYears < 5 ? 'u5' : 'o5';
  if (i.testResult === 'igra_positive' || i.testResult === 'indeterminate_low_mitogen') resolvedTest = 'IGRA';
  else if (i.testResult === 'tst_positive') resolvedTest = 'TST';
  else if (i.testResult === 'positive') resolvedTest = band === 'u2' ? 'TST' : (i.igraFeasible ? 'IGRA' : 'TST');
  const isPositive = ['positive', 'igra_positive', 'tst_positive'].includes(i.testResult);
  const offLabel = (band === 'u2' && resolvedTest === 'IGRA' && i.testResult !== 'positive') || (band === 'o5' && resolvedTest === 'TST');
  if (offLabel) { t.fire('LT-PATH-TEST-NOT-STANDARD', { ageYears: i.ageYears, resolvedTest }); alerts.push(alertFromRule('LT-PATH-TEST-NOT-STANDARD', 'warning')); }

  // IGRA 無法判定且 mitogen−nil < 0.5：排除發病後建議提供 LTBI 治療（10.2.3、圖 10-1 註 5）
  if (i.testResult === 'indeterminate_low_mitogen') {
    t.fire('LT-IGRA-INDET-MITOGEN', { testResult: i.testResult });
    alerts.push(alertFromRule('LT-IGRA-INDET-MITOGEN', 'warning'));
    nextSteps.push('如有疑義可重新採檢');
    return done('treat', 'IGRA 無法判定（mitogen−nil < 0.5，可能為免疫力不佳）：排除活動性結核病後建議提供 LTBI 治療');
  }

  if (band !== 'o5') {
    if (isPositive) {
      if (band === 'u2') {
        t.fire('LT-PATH-UNDER2-POS', { testResult: i.testResult });
        return done('treat', `${resolvedTest} 陽性：給予 LTBI 治療`);
      }
      if (resolvedTest === 'IGRA') {
        t.fire('LT-PATH-2TO5-POS', { testResult: i.testResult, resolvedTest });
        return done('treat', 'IGRA 陽性：給予 LTBI 治療');
      }
      t.fire('LT-PATH-2TO5-TST-POS', { testResult: i.testResult, resolvedTest, igraFeasible: i.igraFeasible });
      alerts.push(alertFromRule('LT-PATH-2TO5-TST-POS', 'warning'));
      nextSteps.push('8 週後進行 IGRA 檢驗，由醫師評估決定是否完成 LTBI 治療');
      return done('treat_pending_igra', 'TST 陽性（2 歲至未滿 5 歲）：建議開始治療，視 8 週後 IGRA 檢驗結果，醫師評估決定是否完成 LTBI 治療');
    }
    if (i.testResult === 'negative') {
      if (reached8wk === true) {
        t.fire('LT-PATH-UNDER5-NEG-8WK', { weeksSinceExposureEnded: i.weeksSinceExposureEnded });
        return done('stop_prophylaxis', '終止有效暴露滿 8 週檢驗仍陰性：可停止預防性治療');
      }
      t.fire('LT-PATH-UNDER5-NEG', { weeksSinceExposureEnded: i.weeksSinceExposureEnded });
      alerts.push(alertFromRule('LT-PATH-UNDER5-NEG', 'warning'));
      nextSteps.push('終止有效暴露滿 8 週後再次 LTBI 檢驗');
      return done('window_prophylaxis', '開始預防性治療（window prophylaxis），8 週後複驗決定是否完成治療');
    }
    t.fire('LT-CONTACT-UNDER5-PROMPT', {});
    nextSteps.push(`儘速執行 ${test.test}`);
    return done('test_and_prophylaxis', '未滿 5 歲：儘速檢驗並先給予預防性治療');
  }

  // 5 歲（含）以上
  if (isPositive) {
    t.fire('LT-PATH-5PLUS-POS', { resolvedTest });
    return done('treat', `${resolvedTest} 陽性：排除活動性結核病後給予 LTBI 治療`);
  }
  if (i.testResult === 'negative') {
    if (reached8wk === false) {
      t.fire('LT-PATH-5PLUS-TOO-EARLY', { weeksSinceExposureEnded: i.weeksSinceExposureEnded });
      nextSteps.push('終止有效暴露滿 8 週後再檢驗（表 10-2：LTBI 檢驗時點為終止有效暴露滿 8 週）');
      return done('retest_at_8_weeks', '檢驗時距終止有效暴露未滿 8 週：陰性結果尚不能定論，滿 8 週後再檢驗');
    }
    t.fire('LT-PATH-5PLUS-NEG', {});
    return done('observe', 'IGRA 陰性：觀察，出現症狀及時就醫');
  }
  if (reached8wk === false) {
    t.fire('LT-PATH-5PLUS-TOO-EARLY', { weeksSinceExposureEnded: i.weeksSinceExposureEnded });
    return done('wait_8_weeks', '終止有效暴露滿 8 週後再進行 IGRA 檢驗');
  }
  if (i.indexUnclearOrFamilyHesitant) { t.fire('LT-PATH-INDEX-UNCLEAR', {}); alerts.push(alertFromRule('LT-PATH-INDEX-UNCLEAR', 'info')); }
  t.fire('LT-CONTACT-8WK', {});
  nextSteps.push('進行 IGRA 檢驗');
  return done('test', '進行 IGRA 檢驗，依結果決定治療');
}

/** assessLtbiPathway().decision.code 之顯示名稱。 */
export const LTBI_DECISION_LABELS = {
  cxr_required: '先完成 1 個月內胸部 X 光（暫不可治療）', report_tb: '通報結核病', exclude_tb_first: '先排除結核病', already_treated_equivalent: '視同已完成 LTBI 治療',
  prophylaxis_complete: '完成預防性治療（新生兒）', treat: '給予 LTBI 治療', treat_pending_igra: '開始治療，8 週後 IGRA 再評估',
  window_prophylaxis: '預防性治療，8 週後複驗', stop_prophylaxis: '停止預防性治療', test_and_prophylaxis: '儘速檢驗並先預防性治療',
  observe: '觀察', retest_at_8_weeks: '滿 8 週後再檢驗', wait_8_weeks: '等待滿 8 週再檢驗', test: '進行 IGRA 檢驗',
};

/**
 * 表 8-4：嬰幼兒接觸者之處置建議。
 * exposureAge：'newborn'（胎兒時期至出生 30 日內）| 'infant'（出生 30 日至 2 歲）
 * bcgVaccinated 為必填：true｜false｜'unknown'（不設預設值）。
 * 回傳 ltbi:{tstNeeded, cutoffMm, action, label}、bcg:{tstAfterTreatment, give, label}、steps:[{text, state}]
 *   state：'done'｜'current'｜'pending'｜'skipped'
 */
export function infantContactPlan(input = {}) {
  const i = { exposureAge: null, bcgVaccinated: undefined, tst1Mm: null, tst1AtOrAfter8WeeksFromExposureEnd: false, tst2Mm: null, immunocompromised: false, ...input };
  if (!['newborn', 'infant'].includes(i.exposureAge)) throw new Error('exposureAge must be newborn|infant');
  const bcgStatus = parseBcg(i.bcgVaccinated, 'infantContactPlan');
  const t = createTracer();
  const alerts = [];
  const cite = { chapter: '第八章', ref: '表 8-4' };
  const S = (text, state) => ({ text, state });
  let ltbi; let bcg; let steps;

  if (i.exposureAge === 'newborn') {
    t.fire('LT-INFANT-NEWBORN', { bcgVaccinated: bcgStatus });
    ltbi = { tstNeeded: false, cutoffMm: null, action: 'complete_prophylaxis', label: '無須執行 TST；胸部 X 光正常並排除結核病後，完成預防性治療' };
    if (bcgStatus === true) bcg = { tstAfterTreatment: false, give: false, label: '已接種卡介苗：無須執行 TST，也無須再接種' };
    else if (bcgStatus === 'unknown' && num(i.tst2Mm) && i.tst2Mm >= 5) { t.fire('LT-BCG-UNKNOWN', {}); bcg = { tstAfterTreatment: true, give: false, label: '完成預防性治療後 TST ≥ 5 mm：無論是否曾接種，皆無須（再）接種卡介苗' }; }
    else if (bcgStatus === 'unknown') { t.fire('LT-BCG-UNKNOWN', {}); bcg = { tstAfterTreatment: null, give: null, label: '卡介苗接種史不明：請先查證接種紀錄；未接種者於完成預防性治療後儘早執行 TST 以判定是否接種' }; alerts.push(alertFromRule('LT-BCG-UNKNOWN', 'warning', '卡介苗接種史不明：表 8-4 依是否已接種分列處置，請查證接種紀錄。')); }
    else if (num(i.tst2Mm)) bcg = { tstAfterTreatment: true, give: i.tst2Mm < 5, label: i.tst2Mm >= 5 ? '完成預防性治療後 TST ≥ 5 mm：無須接種卡介苗' : '完成預防性治療後 TST < 5 mm：儘早接種卡介苗' };
    else bcg = { tstAfterTreatment: true, give: null, label: '完成預防性治療後儘早執行 TST：≥ 5 mm 無須接種；< 5 mm 儘早接種卡介苗' };
    const tstDone = num(i.tst2Mm);
    steps = [
      S('胸部 X 光正常並排除結核病（含先天性結核病）', 'current'),
      S('無須執行 TST（避免偽陰性），開始並完成預防性治療', 'pending'),
      S('完成預防性治療後儘早執行 TST（僅未接種卡介苗者）', bcgStatus === true ? 'skipped' : tstDone ? 'done' : 'pending'),
      S('依 TST 結果決定是否接種卡介苗：≥ 5 mm 無須接種；< 5 mm 儘早接種', bcgStatus === true ? 'skipped' : tstDone ? 'current' : 'pending'),
    ];
    return { exposureAge: i.exposureAge, bcgStatus, ltbi, bcg, steps, alerts: sortAlerts(alerts), trace: t.trace, cite };
  }

  t.fire('LT-INFANT-30D-2Y', { bcgVaccinated: bcgStatus, tst1Mm: i.tst1Mm, tst2Mm: i.tst2Mm });
  // 臨界值：未接種或免疫不全 5 mm；已接種 10 mm；接種史不明 → 5–9 mm 無法判定
  const cutoff = (bcgStatus === false || i.immunocompromised) ? 5 : bcgStatus === true ? 10 : null;
  if (cutoff === 5) t.fire('LT-TST-5MM', { bcgVaccinated: bcgStatus, immunocompromised: i.immunocompromised }, '臨界值 5 mm');
  else if (cutoff === 10) t.fire('LT-TST-10MM', { bcgVaccinated: bcgStatus }, '臨界值 10 mm');
  else { t.fire('LT-BCG-UNKNOWN', {}); alerts.push(alertFromRule('LT-BCG-UNKNOWN', 'warning')); }
  // 回傳 true 陽性｜false 陰性｜null 無法判定（接種史不明且 5–9 mm）
  const read = (mm) => (cutoff != null ? mm >= cutoff : mm >= 10 ? true : mm < 5 ? false : null);
  const cutTxt = cutoff != null ? `${cutoff} mm` : '5 mm（未接種）或 10 mm（已接種）';
  const needBcg = { tstNeeded: false, cutoffMm: null, action: 'bcg_status_needed', label: 'TST 介於 5–9 mm 而卡介苗接種史不明：無法判讀，請查證接種紀錄（未接種以 5 mm、已接種以 10 mm 為陽性）' };

  const r1 = num(i.tst1Mm) ? read(i.tst1Mm) : undefined;
  const r2 = num(i.tst2Mm) ? read(i.tst2Mm) : undefined;
  if (r1 === undefined) ltbi = { tstNeeded: true, cutoffMm: cutoff, action: 'do_tst1', label: '暴露後儘速執行 TST（最晚 1 個月內完成）' };
  else if (r1 === null) ltbi = needBcg;
  else if (r1 === true) ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'complete_ltbi_treatment', label: `第 1 次 TST 陽性（臨界值 ${cutTxt}）：暴露後 1 個月內胸部 X 光正常者應完成 LTBI 治療` };
  else if (i.tst1AtOrAfter8WeeksFromExposureEnd) ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'stop', label: `第 1 次 TST 執行時已終止有效暴露滿 8 週且為陰性（臨界值 ${cutTxt}）：無須第 2 次 TST，停止（不需）預防性治療` };
  else if (r2 === undefined) ltbi = { tstNeeded: true, cutoffMm: cutoff, action: 'prophylaxis_then_tst2', label: `第 1 次 TST 陰性（臨界值 ${cutTxt}）：進行預防性治療，與第 1 次間隔 8 週後執行第 2 次 TST` };
  else if (r2 === null) ltbi = needBcg;
  else if (r2 === true) ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'complete_ltbi_treatment', label: `第 2 次 TST 陽性（臨界值 ${cutTxt}）：繼續完成 LTBI 治療` };
  else ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'stop', label: `第 2 次 TST 陰性（臨界值 ${cutTxt}）：停止治療` };

  // 卡介苗（表 8-4）：已接種 → 無須執行；未接種 → 依 TST：≥ 5 mm 無須接種（第 1 次即 ≥ 5 mm 者不會再做第 2 次，
  // 已可判定）；< 5 mm 者須為終止有效暴露滿 8 週之結果，才於停止治療後儘早接種。
  const tstValues = [i.tst1Mm, i.tst2Mm].filter(num);
  const anyGe5 = tstValues.some((v) => v >= 5);
  const final8wk = num(i.tst2Mm) ? i.tst2Mm : (i.tst1AtOrAfter8WeeksFromExposureEnd && num(i.tst1Mm) ? i.tst1Mm : null);
  if (bcgStatus === true) bcg = { tstAfterTreatment: false, give: false, label: '已接種卡介苗：無須執行' };
  else if (anyGe5) {
    if (bcgStatus === false) t.fire('LT-INFANT-BCG', { tst: tstValues });
    bcg = { tstAfterTreatment: false, give: false, label: bcgStatus === 'unknown' ? 'TST ≥ 5 mm：無論是否曾接種，皆無須（再）接種卡介苗' : 'TST ≥ 5 mm：無須接種卡介苗' };
  } else if (bcgStatus === 'unknown') bcg = { tstAfterTreatment: null, give: null, label: '卡介苗接種史不明：請先查證接種紀錄；未接種者依終止有效暴露 8 週 TST 結果（≥ 5 mm 無須接種；< 5 mm 停止治療後儘早接種）' };
  else {
    t.fire('LT-INFANT-BCG', { tst: tstValues });
    bcg = final8wk === null
      ? { tstAfterTreatment: false, give: null, label: '依終止有效暴露 8 週 TST 結果判定：≥ 5 mm 無須接種；< 5 mm 於停止治療後儘早接種' }
      : { tstAfterTreatment: false, give: true, label: '終止有效暴露 8 週 TST < 5 mm：停止治療後儘早接種卡介苗' };
  }
  const a = ltbi.action;
  const secondNeeded = r1 === false && !i.tst1AtOrAfter8WeeksFromExposureEnd;
  steps = [
    S('暴露後儘速執行第 1 次 TST（最晚 1 個月內完成）', r1 === undefined ? 'current' : 'done'),
    S('暴露後 1 個月內胸部 X 光，排除結核病', r1 === undefined ? 'pending' : 'current'),
    S('第 1 次 TST 陰性：進行預防性治療（prophylaxis）', r1 === undefined ? 'pending' : secondNeeded ? (r2 === undefined ? 'current' : 'done') : 'skipped'),
    S('與第 1 次間隔 8 週後執行第 2 次 TST', r1 === undefined ? 'pending' : secondNeeded ? (r2 === undefined ? 'pending' : 'done') : 'skipped'),
    S(a === 'complete_ltbi_treatment' ? 'TST 陽性：完成 LTBI 治療' : a === 'stop' ? 'TST 陰性：停止治療' : a === 'bcg_status_needed' ? '查證卡介苗接種紀錄後再判讀 TST' : '依 TST 結果：陽性者完成 LTBI 治療；陰性者停止治療', ['complete_ltbi_treatment', 'stop', 'bcg_status_needed'].includes(a) ? 'current' : 'pending'),
    S('卡介苗（僅未接種者）：依終止有效暴露 8 週 TST 結果，≥ 5 mm 無須接種；< 5 mm 停止治療後儘早接種', bcgStatus === true ? 'skipped' : bcg.give === null ? 'pending' : 'current'),
  ];
  return { exposureAge: i.exposureAge, bcgStatus, ltbi, bcg, steps, alerts: sortAlerts(alerts), trace: t.trace, cite };
}

/**
 * 圖 10-2：LTBI 治療前與治療中肝功能監測。
 * baselineUlnMultiple／currentUlnMultiple：ALT 為正常值上限之倍數；currentVsBaselineMultiple：目前為治療前之倍數。
 */
export function ltbiLiverMonitoring(input = {}) {
  const i = { ageYears: null, riskConditions: [], baselineAbnormalAny: null, baselineUlnMultiple: null, currentUlnMultiple: null, currentVsBaselineMultiple: null, hepatitisSymptoms: false, totalBilirubin: null, ...input };
  if (!num(i.ageYears)) throw new Error('ageYears is required');
  const allowed = ['cirrhosis', 'chronic_hepatitis', 'alcoholism', 'ivdu', 'hiv', 'pregnant', 'postpartum_3m'];
  const bad = i.riskConditions.filter((r) => !allowed.includes(r));
  if (bad.length) throw new Error(`Unknown riskConditions: ${bad.join(', ')}`);
  const t = createTracer();
  let plan;
  if (i.riskConditions.length) {
    t.fire('LT-LFT-BASELINE-RISK', { riskConditions: i.riskConditions });
    plan = { group: 'risk', baselineTests: ['ALT', 'Total bilirubin'], schedule: '每月回診；前 2 個月每月檢驗肝功能，後續每月回診評估，視臨床情況抽血' };
  } else if (i.ageYears >= 35) {
    t.fire('LT-LFT-AGE35', { ageYears: i.ageYears, baselineAbnormalAny: i.baselineAbnormalAny });
    plan = i.baselineAbnormalAny === true
      ? { group: 'age35_abnormal', baselineTests: ['ALT', 'Total bilirubin', 'HBsAg', 'anti-HCV Ab', 'HIV Ag+Ab'], schedule: '任一異常：比照具風險者，每月回診；前 2 個月每月檢驗肝功能' }
      : { group: 'age35', baselineTests: ['ALT', 'Total bilirubin', 'HBsAg', 'anti-HCV Ab', 'HIV Ag+Ab'], schedule: i.baselineAbnormalAny === false ? '均無異常：每月回診評估；有肝炎症狀或醫師認為需要時檢驗肝功能' : '先完成基礎檢驗；任一異常則每月回診並前 2 個月每月驗肝功能，均無異常則每月回診評估' };
  } else {
    t.fire('LT-LFT-UNDER35', { ageYears: i.ageYears });
    plan = { group: 'under35', baselineTests: [], schedule: '每月回診評估；有肝炎症狀或醫師認為需要時檢驗肝功能' };
  }
  // 肝炎定義
  let hepatitis = null;
  if (num(i.currentUlnMultiple) || num(i.currentVsBaselineMultiple) || num(i.totalBilirubin)) {
    const reasons = [];
    const baseHigh = num(i.baselineUlnMultiple) && i.baselineUlnMultiple > 2;
    if (baseHigh) {
      if (num(i.currentVsBaselineMultiple) && i.currentVsBaselineMultiple > 2) reasons.push('治療前肝功能 > 正常值 2 倍，且目前超過治療前 2 倍');
      else if (num(i.currentUlnMultiple) && num(i.baselineUlnMultiple) && i.currentUlnMultiple > 2 * i.baselineUlnMultiple) reasons.push('治療前肝功能 > 正常值 2 倍，且目前超過治療前 2 倍');
    } else {
      if (num(i.currentUlnMultiple) && i.currentUlnMultiple > 5) reasons.push('ALT > 正常值 5 倍');
      if (num(i.currentUlnMultiple) && i.hepatitisSymptoms && i.currentUlnMultiple > 3) reasons.push('有肝炎症狀且 ALT > 正常值 3 倍');
      if (num(i.totalBilirubin) && i.totalBilirubin > 3) reasons.push('Total bilirubin > 3 mg/dL');
    }
    const meets = reasons.length > 0;
    t.fire('LT-LFT-HEPATITIS-DEF', { baselineUlnMultiple: i.baselineUlnMultiple, currentUlnMultiple: i.currentUlnMultiple, hepatitisSymptoms: i.hepatitisSymptoms, totalBilirubin: i.totalBilirubin }, meets ? '符合肝炎定義：建議停藥' : '未達肝炎定義');
    hepatitis = { meetsDefinition: meets, reasons, action: meets ? '建議停藥並衛教，評估其他肝炎風險；追蹤至回到正常值上限 2 倍之內。符合過敏定義者不建議同處方 re-challenge。' : '未達肝炎定義：依監測計畫持續追蹤' };
  }
  plan.label = LIVER_GROUP_LABELS[plan.group]; plan.cite = CITE_F10_2;
  return { plan, hepatitis, trace: t.trace, cite: { chapter: '第十章', ref: '圖 10-2、10.2.6' } };
}
