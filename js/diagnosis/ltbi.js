// 潛伏結核感染（LTBI）診斷決策邏輯（指引第八、九、十章）
// 僅處理「誰該檢驗、用什麼檢驗、如何判讀、是否可進入治療評估」；
// 處方選擇與劑量屬 js/engine，不在此重複。
import { createTracer, alertFromRule, getRule } from './rules.js';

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

/** 10.2.1：是否屬 LTBI 檢驗及治療之政策／規劃推動對象。 */
export function riskGroupScreening(groups = []) {
  const t = createTracer();
  const policy = groups.filter((g) => g in LTBI_RISK_GROUPS).map((g) => ({ key: g, label: LTBI_RISK_GROUPS[g] }));
  const planned = groups.filter((g) => g in LTBI_PLANNED_GROUPS).map((g) => ({ key: g, label: LTBI_PLANNED_GROUPS[g] }));
  const unknown = groups.filter((g) => !(g in LTBI_RISK_GROUPS) && !(g in LTBI_PLANNED_GROUPS));
  if (unknown.length) throw new Error(`Unknown risk group: ${unknown.join(', ')}`);
  const alerts = [];
  let status;
  if (policy.length) { status = 'policy_target'; t.fire('LT-RISK-GROUP', { groups }, '屬政策推動之 LTBI 檢驗及治療對象'); }
  else if (planned.length) { status = 'planned_target'; t.fire('LT-RISK-GROUP', { groups }, '屬規劃推動對象'); }
  else { status = 'individual_assessment'; t.fire('LT-NON-CONTACT', { groups }); alerts.push(alertFromRule('LT-NON-CONTACT', 'info')); }
  if (groups.includes('anti_tnf')) { t.fire('LT-TNF-4WK', {}); alerts.push(alertFromRule('LT-TNF-4WK', 'warning')); }
  if (groups.includes('hiv')) { t.fire('LT-HIV-ANNUAL-CXR', {}); alerts.push(alertFromRule('LT-HIV-ANNUAL-CXR', 'info')); }
  return { status, policy, planned, alerts, trace: t.trace };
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
    alerts.push({ level: 'info', code: 'LT-CONTACT-PENDING', title: '指標個案培養結果未出', detail: '表 10-2 依培養與鑑定結果分欄；請先完成接觸者胸部 X 光，LTBI 檢驗對象待培養結果確定。', cite: { chapter: '第十章', ref: '表 10-2' }, source: 'TW' });
  } else if (ix.type === 'extrapulmonary_only' || indexUnder5) {
    column = 'extrapulmonary_or_index_under5'; purpose = '尋找感染源';
    t.fire('LT-CONTACT-EP-OR-CHILD-INDEX', { type: ix.type, indexAge: ix.ageYears });
    if (ct.ageYears < 5) alerts.push({ level: 'info', code: 'LT-CONTACT-SOURCE-AGE', title: '尋找感染源以 5 歲以上接觸者為主', detail: '單純肺外以 5 歲以上同住接觸者、未滿 5 歲確診個案以 5 歲以上家戶或密切接觸者為主。', cite: { chapter: '第十章', ref: '表 10-2' }, source: 'TW' });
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
    t.trace.push(...tc.trace);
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

  return { column, purpose, deferred, cxr, ltbi, month12Cxr, extendedFollowUp, alerts, trace: t.trace, cite: { chapter: '第十章', ref: '表 10-2' } };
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

/**
 * TST 判讀。預設依第十章（及表 8-4）之 5／10 mm 標準；同時回傳第八章 8.3 三級標準之結果並提示差異。
 */
export function interpretTst(input = {}) {
  const i = { indurationMm: null, bcgVaccinated: true, hiv: false, immunosuppressed: false, ageYears: null, yearsSinceBcg: null, tbRiskFactors: false, ...input };
  if (!num(i.indurationMm) || i.indurationMm < 0) throw new Error('indurationMm is required');
  const t = createTracer();
  const alerts = [];
  const lowCut = !i.bcgVaccinated || i.hiv || i.immunosuppressed;
  const cutoffMm = lowCut ? 5 : 10;
  t.fire(lowCut ? 'LT-TST-5MM' : 'LT-TST-10MM', { bcgVaccinated: i.bcgVaccinated, hiv: i.hiv, immunosuppressed: i.immunosuppressed, indurationMm: i.indurationMm }, `臨界值 ${cutoffMm} mm`);
  const positive = i.indurationMm >= cutoffMm;

  // 第八章 8.3 三級標準
  let ch8 = null;
  if (lowCut) {
    ch8 = { cutoffMm: 5, ruleId: 'LT-TST-CH8-5MM' };
  } else if (i.tbRiskFactors) {
    ch8 = { cutoffMm: 10, ruleId: 'LT-TST-CH8-10MM' };
  } else if (num(i.ageYears) && num(i.yearsSinceBcg)) {
    ch8 = (i.ageYears > 6 && i.yearsSinceBcg > 6) ? { cutoffMm: 10, ruleId: 'LT-TST-CH8-10MM' } : { cutoffMm: 15, ruleId: 'LT-TST-CH8-15MM' };
  } else if (num(i.ageYears) && i.ageYears <= 6) {
    ch8 = { cutoffMm: 15, ruleId: 'LT-TST-CH8-15MM' };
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
  if (!positive && (i.hiv || i.immunosuppressed)) { t.fire('LT-IMMUNOCOMPROMISED-FALSE-NEG', {}); alerts.push(alertFromRule('LT-IMMUNOCOMPROMISED-FALSE-NEG', 'warning')); }
  return { positive, cutoffMm, scheme: 'ch10', ch8, alerts, trace: t.trace, cite: getRule(lowCut ? 'LT-TST-5MM' : 'LT-TST-10MM').cite };
}

/** IGRA 判讀（10.2.3）。result：'positive'|'negative'|'indeterminate'。 */
export function interpretIgra(input = {}) {
  const i = { result: null, nil: null, mitogenMinusNil: null, hiv: false, immunosuppressed: false, cd4: null, ...input };
  if (!['positive', 'negative', 'indeterminate'].includes(i.result)) throw new Error('result must be positive|negative|indeterminate');
  const t = createTracer();
  const alerts = [];
  let action; let treatAsPositive = false; let repeat = false;
  if (i.result === 'positive') {
    t.fire('LT-IGRA-POSITIVE', {}); treatAsPositive = true;
    action = '轉介合作醫師進行治療評估（須有最近 1 個月內胸部 X 光以排除結核病）';
  } else if (i.result === 'negative') {
    t.fire('LT-IGRA-NEGATIVE', {});
    action = '陰性：觀察，出現症狀及時就醫';
    if (i.hiv || i.immunosuppressed) { t.fire('LT-IMMUNOCOMPROMISED-FALSE-NEG', {}); alerts.push(alertFromRule('LT-IMMUNOCOMPROMISED-FALSE-NEG', 'warning')); }
    if (i.hiv && num(i.cd4) && i.cd4 < 200) { t.fire('LT-HIV-RETEST', { cd4: i.cd4 }); alerts.push(alertFromRule('LT-HIV-RETEST', 'warning')); repeat = true; }
  } else if (num(i.nil) && i.nil > 8) {
    t.fire('LT-IGRA-INDET-NIL', { nil: i.nil }); repeat = true;
    action = 'Nil > 8：通常為人為操作不當，建議重新採檢';
  } else if (num(i.nil) && num(i.mitogenMinusNil) && i.mitogenMinusNil < 0.5) {
    t.fire('LT-IGRA-INDET-MITOGEN', { nil: i.nil, mitogenMinusNil: i.mitogenMinusNil }); treatAsPositive = true;
    action = '可能為免疫力不佳：排除結核病發病後建議提供 LTBI 治療；如有疑義可重新採檢';
    alerts.push(alertFromRule('LT-IGRA-INDET-MITOGEN', 'warning'));
  } else {
    t.fire('LT-IGRA-INDET-OTHER', { nil: i.nil, mitogenMinusNil: i.mitogenMinusNil }); repeat = true;
    action = '請提供 Nil 與 mitogen−nil 數值以判讀；指引未就其他情形另訂處置，建議重新採檢或與實驗室確認';
  }
  return { result: i.result, treatAsPositive, repeat, action, alerts, trace: t.trace, cite: { chapter: '第十章', ref: '10.2.3' } };
}

/**
 * 圖 10-1：接觸者 LTBI 治療評估流程（診療醫師使用）。
 * clinical：'suspect_tb' | 'cannot_exclude' | 'normal'（臨床與胸部 X 光綜合判讀）
 * testResult：'not_done'|'positive'|'negative'（TST／IGRA 已判讀之陰陽性；indeterminate 請先以 interpretIgra 處理）
 */
export function assessLtbiPathway(input = {}) {
  const i = { ageYears: null, newbornExposure: false, clinical: null, cxrWithin1Month: false, testResult: 'not_done', weeksSinceExposureEnded: null, igraFeasible: true, pregnant: false, hiv: false, indexUnclearOrFamilyHesitant: false, priorRegimen: null, ...input };
  if (!num(i.ageYears)) throw new Error('ageYears is required');
  if (!['suspect_tb', 'cannot_exclude', 'normal'].includes(i.clinical)) throw new Error('clinical must be suspect_tb|cannot_exclude|normal');
  if (!['not_done', 'positive', 'negative'].includes(i.testResult)) throw new Error('testResult must be not_done|positive|negative');
  const t = createTracer();
  const alerts = [];
  const nextSteps = [];
  let decision;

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
    nextSteps.push('補做（或取得）最近 1 個月內胸部 X 光');
  }
  if (i.priorRegimen === 'rmp_pza_2m' || i.priorRegimen === 'inh_rmp_3m') {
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
  t.trace.push(...test.trace);

  if (i.ageYears < 5) {
    if (i.testResult === 'positive') {
      t.fire(i.ageYears < 2 ? 'LT-PATH-UNDER2-POS' : 'LT-PATH-2TO5-POS', { testResult: i.testResult });
      return done('treat', `${test.test} 陽性：給予 LTBI 治療`);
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
  if (i.testResult === 'positive') {
    t.fire('LT-PATH-5PLUS-POS', {});
    return done('treat', 'IGRA 陽性：排除活動性結核病後給予 LTBI 治療');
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

  function done(code, label) {
    decision = { code, label };
    if (i.indexUnclearOrFamilyHesitant && (code === 'window_prophylaxis' || code === 'test_and_prophylaxis')) {
      t.fire('LT-PATH-INDEX-UNCLEAR', {}); alerts.push(alertFromRule('LT-PATH-INDEX-UNCLEAR', 'info'));
    }
    return { decision, recommendedTest: code === 'report_tb' || code === 'exclude_tb_first' ? null : (i.newbornExposure ? 'none' : chooseLtbiTest({ ageYears: i.ageYears, igraFeasible: i.igraFeasible }).test), nextSteps, alerts, trace: t.trace, cite: { chapter: '第十章', ref: '圖 10-1' }, regimenNote: '處方選擇與劑量請使用「LTBI 處方」功能（指引 10.4.3、表 10-3、表 10-5）。' };
  }
}

/**
 * 表 8-4：嬰幼兒接觸者之處置建議。
 * exposureAge：'newborn'（胎兒時期至出生 30 日內）| 'infant'（出生 30 日至 2 歲）
 */
export function infantContactPlan(input = {}) {
  const i = { exposureAge: null, bcgVaccinated: false, tst1Mm: null, tst1AtOrAfter8WeeksFromExposureEnd: false, tst2Mm: null, immunocompromised: false, ...input };
  if (!['newborn', 'infant'].includes(i.exposureAge)) throw new Error('exposureAge must be newborn|infant');
  const t = createTracer();
  const steps = [];
  let ltbi; let bcg;
  if (i.exposureAge === 'newborn') {
    t.fire('LT-INFANT-NEWBORN', { bcgVaccinated: i.bcgVaccinated });
    ltbi = { tstNeeded: false, action: 'complete_prophylaxis', label: '無須執行 TST；胸部 X 光正常並排除結核病後，完成預防性治療' };
    if (i.bcgVaccinated) bcg = { tstAfterTreatment: false, label: '已接種卡介苗：無須執行' };
    else if (num(i.tst2Mm)) bcg = { tstAfterTreatment: true, give: i.tst2Mm < 5, label: i.tst2Mm >= 5 ? 'TST ≥ 5 mm：無須接種卡介苗' : 'TST < 5 mm：完成預防性治療後儘早接種卡介苗' };
    else bcg = { tstAfterTreatment: true, give: null, label: '完成預防性治療後儘早執行 TST：≥ 5 mm 無須接種；< 5 mm 儘早接種卡介苗' };
    return { exposureAge: i.exposureAge, ltbi, bcg, steps, trace: t.trace, cite: { chapter: '第八章', ref: '表 8-4' } };
  }
  t.fire('LT-INFANT-30D-2Y', { bcgVaccinated: i.bcgVaccinated, tst1Mm: i.tst1Mm, tst2Mm: i.tst2Mm });
  const cutoff = (!i.bcgVaccinated || i.immunocompromised) ? 5 : 10;
  t.fire(cutoff === 5 ? 'LT-TST-5MM' : 'LT-TST-10MM', { bcgVaccinated: i.bcgVaccinated, immunocompromised: i.immunocompromised }, `臨界值 ${cutoff} mm`);
  if (!num(i.tst1Mm)) {
    ltbi = { tstNeeded: true, cutoffMm: cutoff, action: 'do_tst1', label: '暴露後儘速執行 TST（最晚 1 個月內）' };
  } else if (i.tst1Mm >= cutoff) {
    ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'complete_ltbi_treatment', label: `第 1 次 TST ≥ ${cutoff} mm：胸部 X 光正常者應完成 LTBI 治療` };
  } else if (i.tst1AtOrAfter8WeeksFromExposureEnd) {
    ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'stop', label: `第 1 次 TST 執行時已終止有效暴露滿 8 週且 < ${cutoff} mm：無須第 2 次 TST，不需（或停止）預防性治療` };
  } else if (!num(i.tst2Mm)) {
    ltbi = { tstNeeded: true, cutoffMm: cutoff, action: 'prophylaxis_then_tst2', label: `第 1 次 TST < ${cutoff} mm：進行預防性治療，與第 1 次間隔 8 週後執行第 2 次 TST` };
  } else if (i.tst2Mm >= cutoff) {
    ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'complete_ltbi_treatment', label: `第 2 次 TST ≥ ${cutoff} mm：繼續完成 LTBI 治療` };
  } else {
    ltbi = { tstNeeded: false, cutoffMm: cutoff, action: 'stop', label: `第 2 次 TST < ${cutoff} mm：停止治療` };
  }
  if (i.bcgVaccinated) bcg = { give: false, label: '已接種卡介苗：無須執行' };
  else {
    t.fire('LT-INFANT-BCG', {});
    const final = num(i.tst2Mm) ? i.tst2Mm : (i.tst1AtOrAfter8WeeksFromExposureEnd && num(i.tst1Mm) ? i.tst1Mm : null);
    bcg = final === null
      ? { give: null, label: '依終止有效暴露 8 週 TST 結果判定：≥ 5 mm 無須接種；< 5 mm 於停止治療後儘早接種' }
      : { give: final < 5, label: final >= 5 ? '終止有效暴露 8 週 TST ≥ 5 mm：無須接種卡介苗' : '終止有效暴露 8 週 TST < 5 mm：停止治療後儘早接種卡介苗' };
  }
  return { exposureAge: i.exposureAge, ltbi, bcg, steps, trace: t.trace, cite: { chapter: '第八章', ref: '表 8-4' } };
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
  return { plan, hepatitis, trace: t.trace, cite: { chapter: '第十章', ref: '圖 10-2、10.2.6' } };
}
