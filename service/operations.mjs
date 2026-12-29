// 對外開放的引擎函式清單：名稱、參數順序、是否必填、說明與範例。
// HTTP 服務（server.mjs）、批次工具（cli.mjs）與 OpenAPI 文件（tools/gen-openapi.mjs）都由這份清單產生，
// 因此新增或調整對外函式只改這裡。引擎本身（js/engine）不知道這一層的存在。
import * as E from '../js/engine/index.js';

const P = (name, schema, required = true, description = '') => ({ name, schema, required, description });
const adult = { ageYears: 45, weightKg: 60, sex: 'M' };
const drPatient = { ageYears: 40, weightKg: 60, sex: 'F', pregnant: false, heightCm: 160 };
const drInput = { dst: { rmp: 'R', inh: 'R', fq: 'S' }, site: 'pulmonary', cavity: false, bilateralCavities: false, extensive: false };

/** @type {Array<{name:string, tag:string, summary:string, doc:string, fn:Function, params:Array, example:object}>} */
export const OPERATIONS = [
  { name: 'recommendTbRegimen', tag: '活動性結核病', summary: '活動性結核病處方建議', doc: 'API.md §4',
    fn: E.recommendTbRegimen, params: [P('patient', 'Patient'), P('disease', 'Disease', false, '省略＝新病人、肺結核、藥敏未知')],
    example: { patient: adult, disease: { history: 'new', site: 'pulmonary', dst: { inh: 'S', rmp: 'S' } } } },
  { name: 'auditTbPrescription', tag: '活動性結核病', summary: '活動性結核病處方檢核', doc: 'API.md §9',
    fn: E.auditTbPrescription, params: [P('patient', 'Patient'), P('disease', 'Disease', false), P('rx', 'TbRx')],
    example: { patient: adult, disease: { history: 'new', site: 'pulmonary' }, rx: { monthOfTreatment: 1, pyridoxine: true, items: [
      { code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }], plannedTotalMonths: 6 } } },
  { name: 'calcDose', tag: '劑量', summary: '單方劑量', doc: 'API.md §2',
    fn: E.calcDose, params: [P('drugCode', 'DrugCode'), P('patient', 'Patient'), P('ctx', 'Object', false)],
    example: { drugCode: 'EMB', patient: adult } },
  { name: 'fdcDose', tag: '劑量', summary: '複方製劑顆數', doc: 'API.md §3',
    fn: E.fdcDose, params: [P('productCode', 'FdcCode'), P('patient', 'Patient')],
    example: { productCode: 'AKT-4', patient: adult } },
  { name: 'fdcOptions', tag: '劑量', summary: '某組藥物可用的複方選項', doc: 'API.md §3',
    fn: E.fdcOptions, params: [P('patient', 'Patient'), P('drugCodes', 'DrugCodeList'), P('ctx', 'Object', false)],
    example: { patient: adult, drugCodes: ['INH', 'RMP', 'PZA', 'EMB'] } },
  { name: 'intoleranceRegimen', tag: '活動性結核病', summary: '無法使用某些一線藥時的處方（表 5-3）', doc: 'API.md §4、§8',
    fn: E.intoleranceRegimen, params: [P('input', 'Object')], example: { input: { intolerant: ['Z'] } } },

  { name: 'recommendLtbi', tag: '潛伏結核感染', summary: '潛伏結核感染處方建議', doc: 'API.md §5',
    fn: E.recommendLtbi, params: [P('patient', 'Patient'), P('ctx', 'LtbiCtx', false)],
    example: { patient: adult, ctx: { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true } } },
  { name: 'auditLtbiPrescription', tag: '潛伏結核感染', summary: '潛伏結核感染處方檢核', doc: 'API.md §9',
    fn: E.auditLtbiPrescription, params: [P('patient', 'Patient'), P('ctx', 'LtbiCtx', false), P('rx', 'LtbiRx')],
    example: { patient: adult, ctx: { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true },
      rx: { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600 }] } } },
  { name: 'ltbiTestSelection', tag: '潛伏結核感染', summary: '依年齡選擇 TST 或 IGRA', doc: 'API.md §5',
    fn: E.ltbiTestSelection, params: [P('input', 'Object')], example: { input: { ageYears: 30 } } },
  { name: 'tstInterpret', tag: '潛伏結核感染', summary: 'TST 判讀', doc: 'API.md §5',
    fn: E.tstInterpret, params: [P('input', 'Object')], example: { input: { indurationMm: 12, bcgVaccinated: true } } },
  { name: 'igraInterpret', tag: '潛伏結核感染', summary: 'IGRA 判讀', doc: 'API.md §5',
    fn: E.igraInterpret, params: [P('input', 'Object')], example: { input: { result: 'positive' } } },
  { name: 'ltbiResume', tag: '潛伏結核感染', summary: '潛伏結核感染治療中斷後接續或重啟', doc: 'API.md §5',
    fn: E.ltbiResume, params: [P('input', 'Object')],
    example: { input: { regimenId: '4R', startDate: '2027-01-04', dosesTaken: 60, lastDoseDate: '2027-03-04', resumeDate: '2027-03-10' } } },
  { name: 'ltbiSwitch', tag: '潛伏結核感染', summary: '潛伏結核感染處方轉換', doc: 'API.md §5',
    fn: E.ltbiSwitch, params: [P('input', 'Object')], example: { input: { fromId: '9H', dosesTaken: 90, toId: '4R' } } },
  { name: 'infantContactPlan', tag: '潛伏結核感染', summary: '新生兒與嬰兒接觸者處置（表 8-4）', doc: 'API.md §5',
    fn: E.infantContactPlan, params: [P('input', 'Object')], example: { input: { ageDaysAtExposure: 10, bcgVaccinated: false } } },

  { name: 'buildSchedule', tag: '時程', summary: '療程排程（含中斷順延）', doc: 'API.md §6',
    fn: E.buildSchedule, params: [P('input', 'Object')],
    example: { input: { startDate: '2027-01-04', phases: [{ id: 'intensive', doses: 60 }, { id: 'continuation', doses: 120 }] } } },
  { name: 'buildFollowUps', tag: '時程', summary: '回診與檢查時程', doc: 'API.md §6',
    fn: E.buildFollowUps, params: [P('input', 'Object')], example: { input: { startDate: '2027-01-04', endDate: '2027-07-02' } } },
  { name: 'assessInterruption', tag: '時程', summary: '活動性結核病服藥中斷評估', doc: 'API.md §7',
    fn: E.assessInterruption, params: [P('input', 'Object')],
    example: { input: { phase: 'intensive', consecutiveDays: 10, dosesTakenInPhase: 30, dosesPlannedInPhase: 60 } } },

  { name: 'assessHepatitis', tag: '不良反應', summary: '藥物性肝炎處置（圖 5-1）', doc: 'API.md §8',
    fn: E.assessHepatitis, params: [P('input', 'Object')], example: { input: { context: 'tb', altXuln: 6, symptomatic: false } } },
  { name: 'assessAdr', tag: '不良反應', summary: '其他不良反應處置', doc: 'API.md §8',
    fn: E.assessAdr, params: [P('input', 'Object')], example: { input: { type: 'uric_acid', uricAcid: 10, arthritis: 'none' } } },
  { name: 'rechallengeSchedule', tag: '不良反應', summary: '重新給藥流程（表 5-1、5-2）', doc: 'API.md §8',
    fn: E.rechallengeSchedule, params: [P('input', 'Object')],
    example: { input: { type: 'hepatitis', patient: adult, startDate: '2027-02-01', includePza: false } } },

  { name: 'recommendDrTb', tag: '抗藥性結核病', summary: '抗藥性結核病處方選項（RR／MDR／pre-XDR／XDR）', doc: 'API.md「抗藥性結核病」',
    fn: E.recommendDrTb, params: [P('patient', 'Patient'), P('dr', 'DrInput')], example: { patient: drPatient, dr: drInput } },
  { name: 'auditDrTbPrescription', tag: '抗藥性結核病', summary: '抗藥性結核病處方檢核', doc: 'API.md「抗藥性結核病」',
    fn: E.auditDrTbPrescription, params: [P('patient', 'Patient'), P('dr', 'DrInput'), P('rx', 'DrRx')],
    example: { patient: drPatient, dr: drInput, rx: { regimenId: 'BPALM', weekOfTreatment: 4, bdqScheme: 'loading_tiw', items: [
      { drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }] } } },
  { name: 'drTbCourseEvent', tag: '抗藥性結核病', summary: '抗藥性結核病療程事件（中斷、培養仍陽性等）', doc: 'API.md「抗藥性結核病」',
    fn: E.drTbCourseEvent, params: [P('patient', 'Patient'), P('dr', 'DrInput'), P('event', 'DrEvent')],
    example: { patient: drPatient, dr: drInput, event: { regimenId: 'BPALM', type: 'bdq_interruption', days: 10 } } },
];

export const OPERATION_MAP = new Map(OPERATIONS.map((o) => [o.name, o]));
