// 抗藥性結核（#/drtb）— 三個分頁共用的病人與抗藥性條件表單。
// 欄位與值域對應 docs/mdr/DESIGN.md §2 與 js/engine/API.md「抗藥性結核病」；本檔不做任何臨床判斷。
// 未填者一律不送入引擎（＝未知），不以「正常」代替。
import {
  h, numberField, selectField, segmented, toggle, checkboxGroup, formGrid, Disclosure,
} from '../../ui/index.js';
import * as ENG from '../../engine/index.js';
import { RENAL_OPTIONS, ART_OPTIONS_SUPPORTED } from '../treatment/form.js';

const { DR_DST_KEYS, DR_DRUG_LIST, DR_DRUG_CODES, DR_SITE_LABEL, DR_SMEAR_GRADES, DR_COMED_LABELS, DR_INPUT_BOUNDS, DR_PRIOR_EXPOSURE_DRUGS } = ENG;
const B = DR_INPUT_BOUNDS; const LB = B.labs;

export const drugName = (code) => DR_DRUG_LIST.find((d) => d.code === code)?.name || code;
export const drugLabel = (code) => `${code}（${drugName(code)}）`;

const TRI = [{ value: 'U', label: '未知' }, { value: 'N', label: '無' }, { value: 'Y', label: '有' }];
const DST_OPTS = [{ value: 'U', label: '未知' }, { value: 'S', label: '敏感 S' }, { value: 'R', label: '抗藥 R' }];
const triOut = (v) => (v === 'Y' ? true : v === 'N' ? false : undefined);
const triIn = (v) => (v === true ? 'Y' : v === false ? 'N' : 'U');

export const DST_LABEL = {
  rmp: 'RMP（rifampin）', inh: 'INH（isoniazid）', fq: 'Fluoroquinolone（levofloxacin／moxifloxacin）',
  bdq: 'Bedaquiline（BDQ）', lzd: 'Linezolid（LZD）', cfz: 'Clofazimine（CFZ）', dlm: 'Delamanid（DLM）', pa: 'Pretomanid（Pa）',
  pza: 'Pyrazinamide（PZA）', emb: 'Ethambutol（EMB）', amk: 'Amikacin（AMK）', sm: 'Streptomycin（SM）',
  pto: 'Prothionamide（PTO）', cs: 'Cycloserine（CS）', pas: 'PAS',
};
const DST_MAIN = ['fq'];
const DST_MORE = DR_DST_KEYS.filter((k) => k !== 'rmp' && !DST_MAIN.includes(k));

const RMP_BASIS = [
  { value: 'dst', label: '傳統藥敏為抗藥' },
  { value: 'molecular', label: '分子檢測為抗藥（rpoB 突變），傳統藥敏未知' },
  { value: 'both', label: '傳統藥敏與分子檢測皆為抗藥' },
];
const INH_MUTATION = [
  { value: 'unknown', label: '未知／未檢測' }, { value: 'none', label: '未偵測到突變' },
  { value: 'inhA', label: 'inhA 突變' }, { value: 'katG', label: 'katG 突變' }, { value: 'both', label: 'inhA 與 katG 皆突變' },
];
const SMEAR_LABEL = { neg: '陰性', scanty: 'scanty', '1+': '1+', '2+': '2+', '3+': '3+', unknown: '未知／未驗' };
const SMEAR_OPTIONS = [...DR_SMEAR_GRADES].sort((a, b) => (a === 'unknown' ? -1 : b === 'unknown' ? 1 : 0)).map((g) => ({ value: g, label: SMEAR_LABEL[g] || g }));
const EXPOSURE_MODE = [
  { value: 'unknown', label: '未提供（未知）' },
  { value: 'none', label: '已確認：沒有任何二線藥使用達 1 個月' },
  { value: 'some', label: '有：勾選曾使用達 1 個月的藥物' },
];
const EXPOSURE_DRUGS = DR_PRIOR_EXPOSURE_DRUGS.map((d) => ({ value: d.key, label: d.key === 'fq' ? d.label : `${d.key}（${d.label}）` }));
const INTOLERANT_DRUGS = DR_DRUG_CODES.map((c) => ({ value: c, label: drugLabel(c) }));
const NEURO = [{ value: '', label: '未評估（未知）' }, ...Array.from({ length: B.neuropathyGrade.max - B.neuropathyGrade.min + 1 }, (_, i) => B.neuropathyGrade.min + i).map((g) => ({ value: String(g), label: g === 0 ? 'Grade 0（無）' : `Grade ${g}` }))];
const CONDITIONS = [
  { value: 'chronicLiverDisease', label: '慢性肝病／病毒性肝炎' },
  { value: 'alcoholism', label: '酗酒' },
  { value: 'psychiatric', label: '精神疾病' },
  { value: 'epilepsy', label: '癲癇' },
  { value: 'hearingImpairment', label: '聽力障礙' },
  { value: 'myastheniaGravis', label: '重症肌無力' },
];
/* 併用藥之鍵與標籤來自引擎；提示文字為畫面補充說明。 */
const COMED_HINT = { cyp3aInducer: '例如 phenytoin、carbamazepine' };
const COMEDS = Object.entries(DR_COMED_LABELS).map(([k, label]) => [k, label, COMED_HINT[k]]);
const SITE_OPTIONS = Object.entries(DR_SITE_LABEL).map(([value, label]) => ({ value, label }));
/* 一般處方頁的部位代碼 → 本模組的部位代碼（無對應者歸為「其他肺外結核」）。 */
const SITE_FROM_TB = { genitourinary: 'ep_other', abdominal: 'ep_other', other_ep: 'ep_other' };
const INTOL_FROM_TB = { H: 'INH', E: 'EMB', Z: 'PZA' };

/**
 * 由一般處方頁（appState.patient / appState.disease）帶入可沿用的條件。
 * 只帶入兩邊定義相同的欄位；「廣泛病灶或開洞」在一般處方頁是合併的一個選項，無法分辨，故不帶入（維持未知）。
 */
export function fromTreatment(p = {}, d = {}) {
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const patient = {};
  if (isNum(p.ageYears)) patient.ageYears = p.ageYears; else if (isNum(p.ageMonths)) patient.ageMonths = p.ageMonths;
  if (isNum(p.weightKg)) patient.weightKg = p.weightKg;
  if (p.sex === 'M' || p.sex === 'F') patient.sex = p.sex;
  patient.pregnant = !!p.pregnant; patient.breastfeeding = !!p.breastfeeding;
  if (RENAL_OPTIONS.some((o) => o.value === p.renal)) patient.renal = p.renal;
  if (p.hiv && typeof p.hiv === 'object') patient.hiv = { positive: !!p.hiv.positive, art: p.hiv.art || 'none', cd4: isNum(p.hiv.cd4) ? p.hiv.cd4 : null };
  if (p.conditions && typeof p.conditions === 'object') patient.conditions = Object.fromEntries(CONDITIONS.map((o) => [o.value, p.conditions[o.value] === true]));
  const dr = { dst: {} };
  const ds = d.dst || {};
  for (const k of DR_DST_KEYS) if (['S', 'R'].includes(ds[k])) dr.dst[k] = ds[k];
  if (d.rmpMolecular === 'resistant') dr.rmpMolecular = 'resistant';
  if (dr.dst.rmp !== 'R' && dr.rmpMolecular !== 'resistant') dr.dst.rmp = 'R';
  if (d.site) dr.site = DR_SITE_LABEL[d.site] ? d.site : (SITE_FROM_TB[d.site] || undefined);
  if (d.bilateralCavities === true && d.cavitaryOrExtensive === true) { dr.cavity = true; dr.bilateralCavities = true; }
  const intol = (d.intolerant || []).map((x) => INTOL_FROM_TB[x]).filter(Boolean);
  if (intol.length) dr.intolerant = intol;
  const notes = [];
  if (d.cavitaryOrExtensive === true && !dr.cavity) notes.push('「胸部 X 光廣泛病灶或開洞」在一般處方頁是同一個選項，無法分辨，請於「病灶與嚴重度」分別填寫空洞與廣泛病灶。');
  if (ds.rmp === 'S' && d.rmpMolecular === 'resistant') { delete dr.dst.rmp; notes.push('一般處方頁填的是「RMP 傳統藥敏敏感、rpoB 分子檢測抗藥」（結果不一致）：本頁以分子檢測抗藥為依據帶入，傳統藥敏敏感未帶入，請由 TMTC 專家判讀。'); }
  if ((d.intolerant || []).some((x) => x === 'R' || x === 'B')) notes.push('rifampin／rifabutin 不耐不適用於本模組（本模組以 RMP 抗藥為前提），未帶入。');
  return { patient, dr, notes };
}

/**
 * buildForm(prefs) → { el, F, read(), restore(patient, dr), reset(), sync(), invalid(), label(f), focusFirst() }
 *   read() → { patient, dr, missing:string[], ageMode }（patient/dr 為引擎輸入形狀；未填者不出現在物件中）
 */
export function buildForm(prefs = {}) {
  const F = {
    ageMode: segmented({ label: '年齡輸入方式', name: 'dr-ageMode', value: prefs.ageMode || 'years', options: [{ value: 'years', label: '歲' }, { value: 'months', label: '月齡（未滿 2 歲）' }] }),
    ageYears: numberField({ label: '年齡', name: 'dr-ageYears', unit: '歲', min: 0, max: 120, required: true, hint: '可輸入小數；多個處方以 14 歲、18 歲為界' }),
    ageMonths: numberField({ label: '月齡', name: 'dr-ageMonths', unit: '個月', min: 0, max: 23, integer: true, required: true }),
    weightKg: numberField({ label: '體重', name: 'dr-weightKg', unit: 'kg', min: 1, max: 300, required: true, hint: '以最新實測體重計算' }),
    heightCm: numberField({ label: '身高', name: 'dr-heightCm', unit: 'cm', min: B.heightCm.min, max: B.heightCm.max, hint: '選填；用於計算 BMI（linezolid 起始避免條件之一）。未填＝BMI 未知' }),
    sex: segmented({ label: '生理性別', name: 'dr-sex', value: '', options: [{ value: '', label: '未填' }, { value: 'F', label: '女' }, { value: 'M', label: '男' }] }),
    pregnant: toggle({ label: '懷孕', name: 'dr-pregnant', hint: '僅適用 10–60 歲女性' }),
    breastfeeding: toggle({ label: '哺乳中', name: 'dr-breastfeeding' }),
    renal: selectField({ label: '腎功能', name: 'dr-renal', options: RENAL_OPTIONS, value: RENAL_OPTIONS.some((o) => o.value === 'unknown') ? 'unknown' : 'normal', hint: '不明時以腎功能正常之劑量計算並加上警示' }),
    hiv: toggle({ label: 'HIV 感染', name: 'dr-hiv' }),
    art: selectField({ label: '目前使用的 ART 藥物', name: 'dr-art', options: ART_OPTIONS_SUPPORTED, value: 'none', hint: 'efavirenz 與含 ritonavir／cobicistat 之處方會影響 bedaquiline 濃度' }),
    cd4: numberField({ label: 'CD4', name: 'dr-cd4', unit: 'cells/μL', min: 0, max: 5000, integer: true, hint: '選填' }),
    conditions: checkboxGroup({ label: '已知共病', name: 'dr-cond', options: CONDITIONS, hint: '影響針劑、cycloserine／terizidone 與肝功能之提示；未勾選＝未標示' }),

    rmpBasis: selectField({ label: 'RMP 抗藥的依據', name: 'dr-rmpBasis', options: RMP_BASIS, value: 'dst', hint: '本模組只處理 RMP 抗藥之結核病；RMP 非抗藥請使用「結核病處方」' }),
    inhMutation: selectField({ label: 'INH 抗藥基因突變', name: 'dr-inhMutation', options: INH_MUTATION, value: 'unknown', hint: '影響高劑量 INH 與 prothionamide 是否仍可能有效' }),

    site: selectField({ label: '病灶部位', name: 'dr-site', options: SITE_OPTIONS, value: 'pulmonary' }),
    cavity: segmented({ label: '胸部 X 光空洞', name: 'dr-cavity', value: 'U', options: TRI }),
    bilateral: segmented({ label: '雙側空洞', name: 'dr-bilateral', value: 'U', options: TRI }),
    extensive: segmented({ label: '廣泛病灶', name: 'dr-extensive', value: 'U', options: TRI }),
    smearGrade: selectField({ label: '痰塗片分級', name: 'dr-smear', options: SMEAR_OPTIONS, value: 'unknown' }),

    exposureMode: selectField({ label: '既往二線藥使用史（曾使用 1 個月以上）', name: 'dr-exposureMode', options: EXPOSURE_MODE, value: 'unknown' }),
    exposure: checkboxGroup({ label: '曾使用 1 個月以上的藥物', name: 'dr-exp', options: EXPOSURE_DRUGS, hint: '未勾選者視為未曾使用達 1 個月' }),
    priorFailure: segmented({ label: '最近一次 MDR／RR-TB 治療失敗', name: 'dr-priorFailure', value: 'U', options: TRI }),
    intolerant: checkboxGroup({ label: '無法使用的藥物（不良反應、過敏或禁忌）', name: 'dr-intol', options: INTOLERANT_DRUGS, hint: '勾選者不會出現在任何處方中，也不計為有效藥' }),

    hb: numberField({ label: '血色素 Hb', name: 'dr-hb', unit: 'g/dL', min: LB.hb.min, max: LB.hb.max }),
    plt: numberField({ label: '血小板', name: 'dr-plt', unit: '×10³/µL', min: LB.plt.min, max: LB.plt.max, hint: '例如 150,000/µL 請填 150' }),
    anc: numberField({ label: '嗜中性球絕對值 ANC', name: 'dr-anc', unit: 'cells/µL', min: LB.anc.min, max: LB.anc.max }),
    qtcMs: numberField({ label: 'QTcF', name: 'dr-qtc', unit: 'ms', min: LB.qtcMs.min, max: LB.qtcMs.max, integer: true }),
    altUln: numberField({ label: 'ALT', name: 'dr-alt', unit: '倍正常上限', min: LB.altUln.min, max: LB.altUln.max, hint: '例如 ALT 為正常上限的 2.5 倍請填 2.5' }),
    neuropathy: selectField({ label: '治療前周邊神經病變分級', name: 'dr-neuro', options: NEURO, value: '' }),
    cardiacRisk: segmented({ label: '心臟病史（暈厥、心律不整、先天性長 QT、心肌病變等）', name: 'dr-cardiac', value: 'U', options: TRI }),
  };
  const dst = {};
  [...DST_MAIN, ...DST_MORE].forEach((k) => { dst[k] = segmented({ label: `${DST_LABEL[k] || k} 藥敏`, name: `dr-dst-${k}`, value: 'U', options: DST_OPTS }); });
  const comeds = {};
  COMEDS.forEach(([k, label, hint]) => { comeds[k] = segmented({ label, name: `dr-co-${k}`, value: 'U', options: TRI, hint }); });
  [F.art, F.cd4, F.bilateral, F.exposure].forEach((f) => f.el.classList.add('tx-sub'));

  const count = () => h('span.dr-filled', { hidden: true });
  const mk = (summary, iconName, body) => {
    const badge = count();
    const d = Disclosure({ summary, icon: iconName }, body);
    d.classList.add('dr-form-more');
    d.querySelector('summary > span').append(' ', badge);
    return { el: d, badge };
  };

  const rmpFixed = h('p.dr-rmp-fixed', h('span.badge.tone-danger', 'RMP 抗藥 R'), ' 本模組之前提，固定為抗藥；依據請於「藥敏與分子檢測」選擇。');
  const core = h('fieldset.form-section',
    h('legend', '必要條件'),
    h('div.tx-age', F.ageMode, F.ageYears, F.ageMonths),
    formGrid(F.weightKg, F.sex),
    h('div.tx-toggles', F.pregnant, F.breastfeeding),
    rmpFixed,
    dst.fq);

  const secPatient = mk('病人其他條件（身高、腎功能、HIV、共病）', 'doctor',
    h('div.stack', formGrid(F.heightCm, F.renal), h('div.tx-group', F.hiv, h('div.tx-reveal', formGrid(F.art, F.cd4))), F.conditions));
  const secDst = mk('藥敏與分子檢測（INH、新藥與二線藥）', 'shield',
    h('div.stack', F.rmpBasis, dst.inh, F.inhMutation, h('div.tx-dst', DST_MORE.filter((k) => k !== 'inh').map((k) => dst[k]))));
  const secSite = mk('病灶與嚴重度', 'diagnosis',
    h('div.stack', F.site, h('div.tx-dst', F.cavity, F.bilateral, F.extensive), F.smearGrade));
  const secHistory = mk('治療史與無法使用的藥物', 'calendar',
    h('div.stack', F.exposureMode, F.exposure, F.priorFailure, F.intolerant));
  const secLabs = mk('檢驗、心電圖與神經病變', 'audit',
    h('div.stack', h('p.small.muted', '未填＝未知；工具不會把未填當成正常，而是提示「開立前請確認」。'), formGrid(F.hb, F.plt, F.anc, F.qtcMs, F.altUln), F.neuropathy, F.cardiacRisk));
  const secComeds = mk('合併用藥', 'pill',
    h('div.stack', h('p.small.muted', '未知者維持「未知」。已於上方選擇 efavirenz 或含 ritonavir／cobicistat 之 ART 時，引擎會自動納入。'), h('div.tx-dst', COMEDS.map(([k]) => comeds[k]))));

  const el = h('div.tx-form.dr-form.stack-lg', core,
    h('div.dr-form-moregroup', { role: 'group', 'aria-label': '其他條件（選填，未填＝未知）' },
      h('p.dr-form-morehint.small', '以下皆為選填。未填的項目以「未知」處理，結果會列出哪些條件尚待確認。'),
      secPatient.el, secDst.el, secSite.el, secHistory.el, secLabs.el, secComeds.el));
  const fields = [...Object.values(F), ...Object.values(dst), ...Object.values(comeds)];
  const numberFields = [F.ageYears, F.ageMonths, F.weightKg, F.heightCm, F.cd4, F.hb, F.plt, F.anc, F.qtcMs, F.altUln];
  const show = (f, on) => { f.el.hidden = !on; };
  const setCount = (sec, n) => { sec.badge.hidden = n === 0; sec.badge.textContent = n ? `已填 ${n} 項` : ''; };

  function ageValue() {
    if (F.ageMode.value === 'months') { const m = F.ageMonths.value; return m == null ? null : m / 12; }
    return F.ageYears.value;
  }
  function sync() {
    const months = F.ageMode.value === 'months';
    show(F.ageYears, !months); show(F.ageMonths, months);
    const age = ageValue();
    const fertile = F.sex.value === 'F' && (age == null || (age >= 10 && age <= 60));
    show(F.pregnant, fertile); show(F.breastfeeding, fertile);
    F.art.el.closest('.tx-reveal').hidden = !F.hiv.value;
    show(F.bilateral, F.cavity.value !== 'N');
    show(F.exposure, F.exposureMode.value === 'some');
    setCount(secPatient, [F.heightCm.value != null, F.renal.value !== 'unknown', F.hiv.value, F.conditions.value.length > 0].filter(Boolean).length);
    setCount(secDst, [F.rmpBasis.value !== 'dst', F.inhMutation.value !== 'unknown', ...DST_MORE.map((k) => dst[k].value !== 'U')].filter(Boolean).length);
    setCount(secSite, [F.site.value !== 'pulmonary', F.cavity.value !== 'U', F.cavity.value !== 'N' && F.bilateral.value !== 'U', F.extensive.value !== 'U', F.smearGrade.value !== 'unknown'].filter(Boolean).length);
    setCount(secHistory, [F.exposureMode.value !== 'unknown', F.priorFailure.value !== 'U', F.intolerant.value.length > 0].filter(Boolean).length);
    setCount(secLabs, [F.hb, F.plt, F.anc, F.qtcMs, F.altUln].filter((f) => f.value != null).length + (F.neuropathy.value ? 1 : 0) + (F.cardiacRisk.value !== 'U' ? 1 : 0));
    setCount(secComeds, COMEDS.filter(([k]) => comeds[k].value !== 'U').length);
  }

  function read() {
    sync();
    const months = F.ageMode.value === 'months';
    const vis = (f) => !f.el.hidden && !f.el.closest('[hidden]');
    const conds = Object.fromEntries(CONDITIONS.map((o) => [o.value, F.conditions.value.includes(o.value)]));
    const hivOn = F.hiv.value;
    const patient = {
      ageYears: months ? null : F.ageYears.value,
      ageMonths: months ? F.ageMonths.value : null,
      weightKg: F.weightKg.value,
      sex: F.sex.value || null,
      pregnant: vis(F.pregnant) ? F.pregnant.value : false,
      breastfeeding: vis(F.breastfeeding) ? F.breastfeeding.value : false,
      renal: F.renal.value || 'unknown',
      hiv: { positive: hivOn, art: hivOn ? (F.art.value || 'none') : 'none', cd4: hivOn ? F.cd4.value : null },
      conditions: conds,
    };
    if (F.heightCm.value != null) patient.heightCm = F.heightCm.value;

    const basis = F.rmpBasis.value || 'dst';
    const dstVal = { rmp: basis === 'molecular' ? 'U' : 'R' };
    [...DST_MAIN, ...DST_MORE].forEach((k) => { dstVal[k] = dst[k].value || 'U'; });
    const dr = { dst: dstVal, rmpMolecular: basis === 'dst' ? 'not_done' : 'resistant', inhMutation: F.inhMutation.value || 'unknown', site: F.site.value || 'pulmonary', smearGrade: F.smearGrade.value || 'unknown' };
    const put = (k, v) => { if (v !== undefined && v !== null) dr[k] = v; };
    const cav = triOut(F.cavity.value);
    put('cavity', cav);
    put('bilateralCavities', cav === false ? false : triOut(F.bilateral.value));
    put('extensive', triOut(F.extensive.value));
    if (F.exposureMode.value === 'none') dr.priorExposure = {};
    else if (F.exposureMode.value === 'some') dr.priorExposure = Object.fromEntries(F.exposure.value.map((k) => [k, true]));
    put('priorFailure', triOut(F.priorFailure.value));
    if (F.intolerant.value.length) dr.intolerant = F.intolerant.value;
    const labs = {};
    for (const k of ['hb', 'plt', 'anc', 'qtcMs', 'altUln']) if (F[k].value != null) labs[k] = F[k].value;
    if (Object.keys(labs).length) dr.labs = labs;
    if (F.neuropathy.value !== '' && F.neuropathy.value != null) dr.neuropathyGrade = Number(F.neuropathy.value);
    put('cardiacRisk', triOut(F.cardiacRisk.value));
    const co = {};
    COMEDS.forEach(([k]) => { const v = triOut(comeds[k].value); if (v !== undefined) co[k] = v; });
    if (Object.keys(co).length) dr.comeds = co;

    const missing = [];
    if ((months ? F.ageMonths.value : F.ageYears.value) == null) missing.push(months ? '月齡' : '年齡');
    if (F.weightKg.value == null) missing.push('體重');
    return { patient, dr, missing, ageMode: F.ageMode.value };
  }

  function clearAll() {
    F.ageMode.value = 'years'; F.sex.value = '';
    numberFields.forEach((f) => { f.value = null; });
    F.pregnant.value = false; F.breastfeeding.value = false; F.hiv.value = false; F.art.value = 'none';
    F.renal.value = RENAL_OPTIONS.some((o) => o.value === 'unknown') ? 'unknown' : 'normal';
    F.conditions.value = []; F.rmpBasis.value = 'dst'; F.inhMutation.value = 'unknown'; F.site.value = 'pulmonary';
    [F.cavity, F.bilateral, F.extensive, F.priorFailure, F.cardiacRisk, ...Object.values(comeds)].forEach((f) => { f.value = 'U'; });
    F.smearGrade.value = 'unknown'; F.exposureMode.value = 'unknown'; F.exposure.value = []; F.intolerant.value = []; F.neuropathy.value = '';
    Object.values(dst).forEach((f) => { f.value = 'U'; });
    fields.forEach((f) => f.setError(null));
  }

  function restore(p = {}, d = {}) {
    clearAll();
    const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
    if (isNum(p.ageMonths) && !isNum(p.ageYears)) { F.ageMode.value = 'months'; F.ageMonths.value = p.ageMonths; }
    else if (isNum(p.ageYears)) F.ageYears.value = p.ageYears;
    if (isNum(p.weightKg)) F.weightKg.value = p.weightKg;
    if (isNum(p.heightCm)) F.heightCm.value = p.heightCm;
    if (p.sex === 'M' || p.sex === 'F') F.sex.value = p.sex;
    F.pregnant.value = !!p.pregnant; F.breastfeeding.value = !!p.breastfeeding;
    if (RENAL_OPTIONS.some((o) => o.value === p.renal)) F.renal.value = p.renal;
    const c = p.conditions || {};
    F.conditions.value = CONDITIONS.map((o) => o.value).filter((k) => c[k] === true);
    const hv = p.hiv || {};
    F.hiv.value = !!hv.positive; if (hv.art && ART_OPTIONS_SUPPORTED.some((o) => o.value === hv.art)) F.art.value = hv.art; if (isNum(hv.cd4)) F.cd4.value = hv.cd4;

    const ds = d.dst || {};
    Object.keys(dst).forEach((k) => { if (['S', 'R', 'U'].includes(ds[k])) dst[k].value = ds[k]; });
    F.rmpBasis.value = d.rmpMolecular === 'resistant' ? (ds.rmp === 'R' ? 'both' : 'molecular') : 'dst';
    if (INH_MUTATION.some((o) => o.value === d.inhMutation)) F.inhMutation.value = d.inhMutation;
    if (DR_SITE_LABEL[d.site]) F.site.value = d.site;
    F.cavity.value = triIn(d.cavity); F.bilateral.value = triIn(d.bilateralCavities); F.extensive.value = triIn(d.extensive);
    if (DR_SMEAR_GRADES.includes(d.smearGrade)) F.smearGrade.value = d.smearGrade;
    if (d.priorExposure && typeof d.priorExposure === 'object') {
      const on = Object.keys(d.priorExposure).filter((k) => d.priorExposure[k] === true);
      F.exposureMode.value = on.length ? 'some' : 'none'; F.exposure.value = on;
    }
    F.priorFailure.value = triIn(d.priorFailure);
    if (Array.isArray(d.intolerant)) F.intolerant.value = d.intolerant.filter((x) => DR_DRUG_CODES.includes(x));
    const labs = d.labs || {};
    for (const k of ['hb', 'plt', 'anc', 'qtcMs', 'altUln']) if (isNum(labs[k])) F[k].value = labs[k];
    if ([0, 1, 2, 3, 4].includes(d.neuropathyGrade)) F.neuropathy.value = String(d.neuropathyGrade);
    F.cardiacRisk.value = triIn(d.cardiacRisk);
    const co = d.comeds || {};
    COMEDS.forEach(([k]) => { comeds[k].value = triIn(co[k]); });
    sync();
  }

  function reset() { clearAll(); sync(); }

  /** 驗證可見的數字欄位（空白不視為錯誤，由 missing 處理）；回傳無效欄位。 */
  function invalid() {
    return numberFields.filter((f) => {
      if (f.el.hidden || f.el.closest('[hidden]')) { f.setError(null); return false; }
      if (f.input.value.trim() === '') { if (f.input.getAttribute('aria-invalid')) f.setError(null); return false; }
      return !f.validate();
    });
  }
  /** 把焦點移到指定欄位（必要時展開所在的區塊）。 */
  function focusField(f) { f.el.closest('details')?.setAttribute('open', ''); f.el.scrollIntoView({ block: 'center' }); f.focus(); }

  sync();
  return {
    el, F, dst, comeds, fields, read, restore, reset, sync, invalid, focusField,
    label: (f) => (f.el.querySelector('.field-label')?.textContent || f.name || '').replace(/＊/g, '').trim(),
  };
}
