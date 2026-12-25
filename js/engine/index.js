// TB 規則引擎公開 API（詳見 js/engine/API.md）
export { GUIDELINE, normalizePatient, addDays, diffDays, weekday, isIsoDate, DAYS_PER_MONTH, ADULT_MIN_WEIGHT_KG, ART_VALUES, ART_LABEL, ART_RIFAMYCIN, artRifamycin, BOOSTED_ART, isBoostedArt, addMonths } from './util.js';
export { RULES, RULE_LIST, RULE_DOMAINS, SOURCE_LABEL, searchRules, ALERT_RULE, ruleReview, reviewSummary, REVIEW_STATUS_LABEL, EDITIONS, CURRENT_EDITION, HUMAN_REVIEWS, RETIRED_RULES, RULE_CHANGELOG, RULE_STATUS } from './rules.js';
export { DRUGS, FDC_PRODUCTS, ADULT_BANDS, FREQ_LABEL, LETTER_TO_DRUG, drugInfo, fdcInfo } from './drugs.js';
export { checkDoseAgainstRange, pickDose, tabletsFor, OVERDOSE_MARGIN, UNDERDOSE_MARGIN, RENAL_ADJUSTED, PEDS_TABLE_DIFF } from './dosing.js';
export { } from './fdc.js';
export { MIN_CORE_DRUGS, FQ_GATE, fqPrecondition, hrLateRisk, prescribableCoreCount, minCoreDrugs, adjunctsFor, normalizeDisease, parseRegimenCode, TABLE_5_3, SITES, HISTORIES } from './regimen.js';
export {
  rpt3hpDose, rpt1hpDose, inh3hpDose, LTBI_REGIMENS, INDEX_DST, HIV_LOW_CD4, RIF_REGIMENS, ltbiReevaluation, ltbiPyridoxine, LTBI_LIMITATIONS } from './ltbi.js';
export { phasesFromRegimen, requiredAcknowledgements, phasesFromLtbi, phasesFromLtbiRecommendation, LTBI_GATE, filterByWeekdays, drugsDueOn } from './schedule.js';
export { ATS_NOTICE, ATS_REFERENCE, SHORT_GAP_DAYS } from './interruption.js';
export { } from './adverse.js';
export { normalizeRxItems, rxItemFromDose, FINDING_RULE, REASSURING_FINDING_CODES } from './audit.js';
export { buildIcs, googleCalendarUrl, parseIcs, expandEventDates, escapeIcsText, foldIcsLine } from './ics.js';

// 所有回傳結果之函式：alerts 一律依 danger → warning → info → success 排序（含巢狀之 alerts；共用 sortAlertsDeep）
import { sortAlertsDeep } from './util.js';
import { calcDose as _calcDose } from './dosing.js';
import { fdcDose as _fdcDose, fdcOptions as _fdcOptions } from './fdc.js';
import { recommendTbRegimen as _recommendTbRegimen, intoleranceRegimen as _intoleranceRegimen } from './regimen.js';
import { recommendLtbi as _recommendLtbi, ltbiTestSelection as _ltbiTestSelection, tstInterpret as _tstInterpret, igraInterpret as _igraInterpret, ltbiResume as _ltbiResume, ltbiSwitch as _ltbiSwitch, tbTreatmentEquivalent as _tbTreatmentEquivalent, infantContactPlan as _infantContactPlan } from './ltbi.js';
import { buildSchedule as _buildSchedule, buildFollowUps as _buildFollowUps } from './schedule.js';
import { assessInterruption as _assessInterruption } from './interruption.js';
import { assessHepatitis as _assessHepatitis, assessAdr as _assessAdr, rechallengeSchedule as _rechallengeSchedule } from './adverse.js';
import { auditTbPrescription as _auditTbPrescription, auditLtbiPrescription as _auditLtbiPrescription } from './audit.js';
import { scheduleToEvents as _scheduleToEvents, followUpsToEvents as _followUpsToEvents } from './ics.js';
import { recommendDrTb as _recommendDrTb, auditDrTbPrescription as _auditDrTbPrescription, drTbCourseEvent as _drTbCourseEvent } from './drtb.js';
export {
  DR_LIMITATIONS, DR_REGIMEN_LIST, DR_DRUG_CODES, DR_DRUG_ALIASES, DR_DRUG_LIST, DR_FREQ_LABEL, DR_DST_KEYS, DR_SITE_LABEL, DR_STATUS_LABEL, DR_RESULT_LABEL,
  DR_VERDICT_LABEL, DR_OUTCOME_LABEL, DR_AVAIL_LABEL, DR_SMEAR_GRADES, DR_EVENT_TYPES, DR_EVENT_ALIASES, DR_EVENT_TYPE_LABELS, DR_TMTC_NOTE, DR_COMED_LABELS, DR_INPUT_BOUNDS, DR_PRIOR_EXPOSURE_DRUGS, DR_ACCESS_ROUTES, DR_AVAILABILITY, normalizeDrDrugCode,
} from './drtb.js';
export { comedications, sortAlerts, rifamycinForArt, hivRifamycinAdvice, rmpStatus, rmpResistant, CLASS_ONLY_ART } from './util.js';
const sorted = (fn) => (...args) => sortAlertsDeep(fn(...args));
export const calcDose = sorted(_calcDose);
export const fdcDose = sorted(_fdcDose);
export const fdcOptions = sorted(_fdcOptions);
export const recommendTbRegimen = sorted(_recommendTbRegimen);
export const intoleranceRegimen = sorted(_intoleranceRegimen);
export const recommendLtbi = sorted(_recommendLtbi);
export const ltbiTestSelection = sorted(_ltbiTestSelection);
export const tstInterpret = sorted(_tstInterpret);
export const igraInterpret = sorted(_igraInterpret);
export const ltbiResume = sorted(_ltbiResume);
export const ltbiSwitch = sorted(_ltbiSwitch);
export const tbTreatmentEquivalent = sorted(_tbTreatmentEquivalent);
export const infantContactPlan = sorted(_infantContactPlan);
export const buildSchedule = sorted(_buildSchedule);
export const buildFollowUps = sorted(_buildFollowUps);
export const assessInterruption = sorted(_assessInterruption);
export const assessHepatitis = sorted(_assessHepatitis);
export const assessAdr = sorted(_assessAdr);
export const rechallengeSchedule = sorted(_rechallengeSchedule);
export const auditTbPrescription = sorted(_auditTbPrescription);
export const auditLtbiPrescription = sorted(_auditLtbiPrescription);
export const scheduleToEvents = sorted(_scheduleToEvents);
export const followUpsToEvents = sorted(_followUpsToEvents);
export const recommendDrTb = sorted(_recommendDrTb);
export const auditDrTbPrescription = sorted(_auditDrTbPrescription);
export const drTbCourseEvent = sorted(_drTbCourseEvent);
export { DR_LICENCE_LABEL, DR_LIMITATION_CATEGORIES, DR_ATS_NOTES, DR_LICENCES, DR_LICENCE_DATASET, DR_NHI, DR_NHI_DATASET, DR_NHI_CAVEAT, DR_NHI_LICENCE_STATE_LABEL } from './drtb-data.js';
