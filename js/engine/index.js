// TB 規則引擎公開 API（詳見 js/engine/API.md）
export { GUIDELINE, normalizePatient, addDays, diffDays, weekday, isIsoDate, DAYS_PER_MONTH, ADULT_MIN_WEIGHT_KG, ART_VALUES, ART_LABEL, ART_RIFAMYCIN, artRifamycin, BOOSTED_ART, isBoostedArt, addMonths } from './util.js';
export { RULES, RULE_LIST, RULE_DOMAINS, SOURCE_LABEL, searchRules, ALERT_RULE } from './rules.js';
export { DRUGS, FDC_PRODUCTS, ADULT_BANDS, FREQ_LABEL, LETTER_TO_DRUG, drugInfo, fdcInfo } from './drugs.js';
export { calcDose, checkDoseAgainstRange, pickDose, tabletsFor, OVERDOSE_MARGIN, UNDERDOSE_MARGIN, RENAL_ADJUSTED } from './dosing.js';
export { fdcDose, fdcOptions } from './fdc.js';
export { MIN_CORE_DRUGS, FQ_GATE, recommendTbRegimen, normalizeDisease, intoleranceRegimen, parseRegimenCode, TABLE_5_3, SITES, HISTORIES } from './regimen.js';
export {
  recommendLtbi, ltbiTestSelection, tstInterpret, igraInterpret, ltbiResume, ltbiSwitch, tbTreatmentEquivalent,
  infantContactPlan, rpt3hpDose, rpt1hpDose, inh3hpDose, LTBI_REGIMENS, INDEX_DST, HIV_LOW_CD4,
} from './ltbi.js';
export { buildSchedule, buildFollowUps, phasesFromRegimen, phasesFromLtbi, phasesFromLtbiRecommendation, LTBI_GATE, filterByWeekdays, drugsDueOn } from './schedule.js';
export { assessInterruption, ATS_NOTICE, ATS_REFERENCE, SHORT_GAP_DAYS } from './interruption.js';
export { assessHepatitis, assessAdr, rechallengeSchedule } from './adverse.js';
export { auditTbPrescription, auditLtbiPrescription, normalizeRxItems, rxItemFromDose, FINDING_RULE } from './audit.js';
export { buildIcs, scheduleToEvents, followUpsToEvents, googleCalendarUrl, parseIcs, expandEventDates, escapeIcsText, foldIcsLine } from './ics.js';
