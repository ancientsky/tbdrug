import * as E from '../../js/engine/index.js';
export const WEIRD = [undefined, null, NaN, Infinity, -Infinity, 2 ** 53, -1, 0, '', 'toString', 'constructor', '__proto__', 'hasOwnProperty', {}, [], Object.create(null), 'x'.repeat(10000), true, 'INH', '3HP', '2026-02-30', [null], [{}], { code: Object.create(null) }];
const BAD = /undefined|NaN|\[object |function |Infinity|\bnull\b/;
export function scan(o, path, out, depth = 0, seen = new Set()) {
  if (o == null || depth > 14) return;
  if (typeof o === 'number') { if (!Number.isFinite(o)) out.push(path + '=' + o); return; }
  if (typeof o === 'string') { if (BAD.test(o)) out.push(path + ': ' + o.slice(0, 160)); return; }
  if (typeof o !== 'object' || seen.has(o)) return; seen.add(o);
  if (Array.isArray(o)) { o.forEach((x, i) => scan(x, `${path}[${i}]`, out, depth + 1, seen)); for (const k of Object.keys(o)) if (!/^\d+$/.test(k)) scan(o[k], `${path}.${k}`, out, depth + 1, seen); }
  else for (const k of Object.keys(o)) { if (k === 'inputs') continue; scan(o[k], `${path}.${k}`, out, depth + 1, seen); }
}
const P = { ageYears: 40, weightKg: 60 }, KID = { ageYears: 6, weightKg: 20 };
const okLtbi = { activeTbExcluded: true, cxrWithinMonth: true };
// 每個匯出函式 × 每個參數位置／欄位代入怪異值
export const CALLS = {
  calcDose: (v) => [E.calcDose(v, P), E.calcDose('INH', v), E.calcDose('LFX', P, v), E.calcDose('INH', { ageYears: v, weightKg: 60 }), E.calcDose('INH', { ageYears: 40, weightKg: v }), E.calcDose('EMB', { ...P, renal: v, hiv: v, conditions: v, sex: v, pregnant: v })],
  checkDoseAgainstRange: (v) => [E.checkDoseAgainstRange(v, 300, P), E.checkDoseAgainstRange('INH', v, P), E.checkDoseAgainstRange('INH', 300, v), E.checkDoseAgainstRange('INH', 300, P, v, v)],
  pickDose: (v) => [E.pickDose(v, 5, [4, 6], 50, 300), E.pickDose(60, v, v, v, v)],
  tabletsFor: (v) => [E.tabletsFor(v, [100, 300], 'x'), E.tabletsFor(300, v, v, v, v)],
  fdcDose: (v) => [E.fdcDose(v, P), E.fdcDose('AKT-4', v), E.fdcDose('AKT-4', P, v)],
  fdcOptions: (v) => [E.fdcOptions(v, ['INH', 'RMP']), E.fdcOptions(P, v), E.fdcOptions(P, ['INH', 'RMP', 'PZA', 'EMB'], v), E.fdcOptions(P, [v, 'INH'])],
  recommendTbRegimen: (v) => [E.recommendTbRegimen(v, {}), E.recommendTbRegimen(P, v), ...['history', 'site', 'dst', 'intolerant', 'rmpMolecular', 'cavitaryOrExtensive'].map((k) => E.recommendTbRegimen(P, { [k]: v })), E.recommendTbRegimen(P, { dst: { inh: v, rmp: v, emb: v, pza: v, fq: v } }), E.recommendTbRegimen(P, { intolerant: [v] }), E.recommendTbRegimen({ ...P, hiv: { positive: true, art: v, cd4: v } }, {})],
  normalizeDisease: (v) => [E.normalizeDisease(v), E.normalizeDisease({ site: v, history: v })],
  normalizePatient: (v) => [E.normalizePatient(v), E.normalizePatient({ ageYears: v, ageMonths: v, weightKg: v })],
  intoleranceRegimen: (v) => [E.intoleranceRegimen(v), E.intoleranceRegimen({ cannotUse: v }), E.intoleranceRegimen({ cannotUse: [v] }), E.intoleranceRegimen({ cannotUse: ['H'], dstKnown: v, rifabutinUsable: v })],
  parseRegimenCode: (v) => [E.parseRegimenCode(v)],
  recommendLtbi: (v) => [E.recommendLtbi(v, okLtbi), E.recommendLtbi(P, v), ...['indexDst', 'activeTbExcluded', 'fqAlternative', 'priorTbTreatment'].map((k) => E.recommendLtbi(P, { ...okLtbi, [k]: v })), E.recommendLtbi({ ...P, hiv: { positive: true, art: v } }, okLtbi)],
  ltbiTestSelection: (v) => [E.ltbiTestSelection(v), E.ltbiTestSelection({ ageYears: v, ageMonths: v })],
  tstInterpret: (v) => [E.tstInterpret(v), E.tstInterpret({ indurationMm: v, bcgVaccinated: v, hiv: v })],
  igraInterpret: (v) => [E.igraInterpret(v), E.igraInterpret({ result: v, nil: v, mitogenMinusNil: v, ageYears: v, weeksSinceExposureEnd: v })],
  ltbiResume: (v) => [E.ltbiResume(v), ...['regimenId', 'startDate', 'dosesTaken', 'lastDoseDate', 'resumeDate', 'patient'].map((k) => E.ltbiResume({ regimenId: '3HP', startDate: '2026-01-01', dosesTaken: 3, lastDoseDate: '2026-01-15', resumeDate: '2026-02-01', [k]: v }))],
  ltbiSwitch: (v) => [E.ltbiSwitch(v), ...['fromId', 'toId', 'dosesTaken', 'ctx', 'patient', 'indexResistantToOriginal'].map((k) => E.ltbiSwitch({ fromId: '3HP', toId: '4R', dosesTaken: 3, [k]: v })), E.ltbiSwitch({ fromId: '3HP', toId: '4R', dosesTaken: 3, ctx: { indexDst: v } })],
  tbTreatmentEquivalent: (v) => [E.tbTreatmentEquivalent(v), E.tbTreatmentEquivalent({ combination: v, months: v })],
  infantContactPlan: (v) => [E.infantContactPlan(v), E.infantContactPlan({ ageDaysAtExposure: v, bcgVaccinated: v, tst1Mm: v, tst2Mm: v })],
  rptDoses: (v) => [E.rpt3hpDose(v), E.rpt1hpDose(v), E.inh3hpDose(v), E.inh3hpDose({ ageYears: v, weightKg: v }), E.rpt3hpDose({ ageYears: 10, weightKg: v }), E.rpt1hpDose({ ageYears: v, weightKg: 50 })],
  buildSchedule: (v) => [E.buildSchedule(v), ...['startDate', 'phases', 'interruptions', 'asOf', 'ltbiStartDate', 'tiwWeekdays', 'regimen', 'selection', 'durationChoice'].map((k) => E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'a', doses: 10 }], [k]: v })), E.buildSchedule({ startDate: '2026-01-01', phases: [v] }), E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: v, label: v, doses: 5, frequency: 'daily', drugs: [{ drug: 'INH', name: v, doseMg: v, frequency: v, onlyFirstMonths: v }, v] }] }), E.buildSchedule({ startDate: '2026-01-01', phases: [{ id: 'a', doses: v, frequency: v, weekdays: v }] }), E.buildSchedule({ startDate: '2026-01-01', regimen: E.recommendTbRegimen(KID, { site: 'cns' }), selection: { choices: v, optional: v, acknowledgedAlerts: v, confirmedByExpert: v } }), E.buildSchedule({ startDate: '2026-01-01', regimen: E.recommendTbRegimen(KID, { site: 'cns' }), selection: { choices: { fourth_drug: v } } })],
  phasesFromRegimen: (v) => [E.phasesFromRegimen(v), E.phasesFromRegimen(E.recommendTbRegimen(P, {}), v, v), E.phasesFromRegimen({ ok: true, phases: v }), E.phasesFromRegimen({ ok: true, phases: [v] }), E.phasesFromRegimen({ ok: true, phases: [{ id: v, label: v, months: v, drugs: v }] }), E.phasesFromRegimen({ ok: true, phases: [{ id: 'a', label: 'a', months: { min: v, max: v }, drugs: [v, { drug: v, role: 'core', doseMg: v, name: v }], choices: v }] }), E.phasesFromRegimen({ ok: true, scheduling: v, alerts: v, phases: [{ id: 'a', label: 'a', months: { min: 1, max: 1 }, drugs: [], choices: [v, { options: v }, { options: [v] }] }] })],
  phasesFromLtbi: (v) => [E.phasesFromLtbi(v), E.phasesFromLtbi('3HP', v)],
  drugsDueOn: (v) => [E.drugsDueOn(v, '2026-01-01'), E.drugsDueOn(E.buildSchedule({ startDate: '2026-01-01', regimen: E.recommendTbRegimen(P, {}) }), v), E.drugsDueOn({ ok: true, phases: [v, { drugSchedules: v }, { drugSchedules: [v] }] }, '2026-01-01')],
  filterByWeekdays: (v) => [E.filterByWeekdays(v), E.filterByWeekdays(['2026-01-01'], v)],
  buildFollowUps: (v) => [E.buildFollowUps(v), ...['startDate', 'endDate', 'embEndDate', 'conversionDate', 'ltbiRegimenId', 'schedule', 'postTreatmentYears', 'positiveAtBaseline'].map((k) => E.buildFollowUps({ startDate: '2026-01-01', endDate: '2026-07-01', [k]: v })), E.buildFollowUps({ schedule: { ok: true, startDate: '2026-01-01', endDate: '2026-02-01', phases: [v] } })],
  assessInterruption: (v) => [E.assessInterruption(v), ...['phase', 'consecutiveDays', 'cumulativeMissedDays', 'dosesTakenInPhase', 'dosesPlannedInPhase', 'daysTreatedBefore', 'rpoB', 'initialSmearPositive'].map((k) => E.assessInterruption({ phase: 'intensive', consecutiveDays: 20, dosesTakenInPhase: 30, dosesPlannedInPhase: 60, [k]: v }))],
  assessHepatitis: (v) => [E.assessHepatitis(v), ...['context', 'altXuln', 'astXuln', 'baselineXuln', 'symptomatic', 'totalBilirubin'].map((k) => E.assessHepatitis({ altXuln: 4, [k]: v }))],
  assessAdr: (v) => [E.assessAdr(v), E.assessAdr({ type: v }), ...['uric_acid', 'renal', 'vision', 'rash', 'gi', 'cytopenia', 'neuropathy', 'hearing'].map((t) => E.assessAdr({ type: t, severity: v, uricAcid: v, patient: v }))],
  rechallengeSchedule: (v) => [E.rechallengeSchedule(v), ...['type', 'patient', 'startDate', 'includePza'].map((k) => E.rechallengeSchedule({ type: 'hepatitis', patient: P, startDate: '2026-01-01', [k]: v }))],
  auditTb: (v) => [E.auditTbPrescription(v, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }] }), E.auditTbPrescription(P, v, { items: [{ code: 'INH', doseMg: 300 }] }), E.auditTbPrescription(P, {}, v), E.auditTbPrescription(P, {}, { items: v }), E.auditTbPrescription(P, {}, { items: [v] }), ...['code', 'doseMg', 'frequency', 'tablets'].map((k) => E.auditTbPrescription(P, {}, { items: [{ code: 'INH', doseMg: 300, [k]: v }, { code: 'AKT-4', tablets: 4, [k]: v }] })), ...['phaseId', 'monthOfTreatment', 'plannedTotalMonths', 'injectableMonths', 'pyridoxine', 'addedDrugs', 'poorResponse'].map((k) => E.auditTbPrescription(P, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'SM', doseMg: 900 }], [k]: v }))],
  auditLtbi: (v) => [E.auditLtbiPrescription(v, okLtbi, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }] }), E.auditLtbiPrescription(P, v, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }] }), E.auditLtbiPrescription(P, okLtbi, v), ...['regimenId', 'items', 'plannedDoses', 'dot'].map((k) => E.auditLtbiPrescription(P, okLtbi, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }], [k]: v })), E.auditLtbiPrescription(P, okLtbi, { regimenId: '3HP', items: [{ code: v, doseMg: v, frequency: v }, { code: 'HP-FDC', tablets: v }] }), E.auditLtbiPrescription(P, { ...okLtbi, indexDst: v }, { regimenId: '6FQ', items: [{ code: 'LFX', doseMg: 750 }] })],
  normalizeRxItems: (v) => [E.normalizeRxItems(v), E.normalizeRxItems([v]), E.normalizeRxItems([{ code: v, doseMg: v, tablets: v, frequency: v }])],
  rxItemFromDose: (v) => [E.rxItemFromDose(v), E.rxItemFromDose({ drug: v, doseMg: v, frequency: v })],
  searchRules: (v) => [E.searchRules(v), E.searchRules('INH', v), E.searchRules('INH', { domain: v, source: v })],
  buildIcs: (v) => [E.buildIcs(v), E.buildIcs({ events: v }), E.buildIcs({ events: [v] }), E.buildIcs({ events: [{ title: v, date: v, time: v, description: v, rrule: v, exdates: v, alarmMinutesBefore: v, uidLocal: v }], calendarName: v, uidDomain: v })],
  scheduleToEvents: (v) => [E.scheduleToEvents(v), E.scheduleToEvents(E.buildSchedule({ startDate: '2026-01-01', regimen: E.recommendTbRegimen(P, {}) }), v), ...['time', 'title', 'discreet', 'seriesId', 'alarmMinutesBefore'].map((k) => E.scheduleToEvents(E.buildSchedule({ startDate: '2026-01-01', regimen: E.recommendTbRegimen(P, {}) }), { [k]: v })), E.scheduleToEvents({ ok: true, phases: [v] }), E.scheduleToEvents({ ok: true, startDate: v, phases: [{ id: v, label: v, doseDates: v, drugSchedules: v }] })],
  followUpsToEvents: (v) => [E.followUpsToEvents(v), E.followUpsToEvents({ ok: true, events: v }), E.followUpsToEvents({ ok: true, events: [v] }), E.followUpsToEvents(E.buildFollowUps({ startDate: '2026-01-01', endDate: '2026-07-01' }), v)],
  googleCalendarUrl: (v) => [E.googleCalendarUrl(v), E.googleCalendarUrl({ title: v, date: v, time: v, description: v })],
  parseIcs: (v) => [E.parseIcs(v)],
  expandEventDates: (v) => [E.expandEventDates(v), E.expandEventDates({ date: v, rrule: v, exdates: v }), E.expandEventDates({ date: '2026-01-01', rrule: { freq: v, until: v, byDay: v, count: v }, exdates: [v] })],
  dates: (v) => [E.addDays(v, 1), E.addDays('2026-01-01', v), E.addMonths(v, 1), E.addMonths('2026-01-31', v), E.diffDays(v, '2026-01-01'), E.diffDays('2026-01-01', v), E.weekday(v), E.isIsoDate(v)],
  misc: (v) => [E.artRifamycin(v, 'rmp'), E.artRifamycin('dtg', v), E.isBoostedArt(v), E.drugInfo(v), E.fdcInfo(v), E.escapeIcsText(v), E.foldIcsLine(v)],
};
