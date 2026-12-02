// 結核病處方（#/treatment）— 病人與疾病條件表單。
// 欄位與值域完全對應 js/engine 的 Patient / Disease（見 js/engine/API.md）；本檔不做任何臨床判斷。
import {
  h, icon, numberField, selectField, segmented, toggle, checkboxGroup, formGrid, formSection, Disclosure,
} from '../../ui/index.js';
import * as ENG from '../../engine/index.js';

const { HISTORIES, SITES, normalizePatient } = ENG;

const opts = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));

export const RENAL_OPTIONS = [
  { value: 'normal', label: '正常（CCr ≥30 mL/min）' },
  { value: 'ccr_lt30', label: 'CCr <30 mL/min（未透析）' },
  { value: 'hemodialysis', label: '血液透析' },
  { value: 'unknown', label: '不明（未檢驗）' },
].filter((o) => normalizePatient({ ageYears: 30, weightKg: 60, renal: o.value }).ok);
export const ART_OPTIONS = [
  { value: 'none', label: '尚未使用 ART' },
  { value: 'insti', label: '嵌入酶抑制劑（DTG、RAL 等）' },
  { value: 'pi_ritonavir', label: 'ritonavir 增強之蛋白酶抑制劑' },
  { value: 'drv_cobi', label: 'darunavir/cobicistat' },
  { value: 'evg_cobi', label: 'elvitegravir/cobicistat' },
  { value: 'pi_or_cobi', label: '蛋白酶抑制劑或含 cobicistat（未細分）' },
  { value: 'nnrti', label: 'NNRTI（EFV、RPV 等）' },
  { value: 'other', label: '其他' },
];
/* 引擎提供 ART_VALUES/ART_LABEL 時以之為準（含個別藥物）；只列出引擎接受的值。 */
const ART_CATEGORY = ['insti', 'nnrti', 'pi_or_cobi', 'other'];
const ART_SRC = Array.isArray(ENG.ART_VALUES) && ENG.ART_LABEL
  ? [...ENG.ART_VALUES.filter((v) => !ART_CATEGORY.includes(v)), ...ENG.ART_VALUES.filter((v) => ART_CATEGORY.includes(v))]
    .map((v) => ({ value: v, label: `${ENG.ART_LABEL[v] || ART_OPTIONS.find((o) => o.value === v)?.label || v}${ART_CATEGORY.includes(v) ? '—請盡量改選個別藥物' : ''}` }))
  : ART_OPTIONS;
export const ART_OPTIONS_SUPPORTED = ART_SRC.filter((o) => normalizePatient({ ageYears: 30, weightKg: 60, hiv: { positive: true, art: o.value } }).ok);
export const COMORBID = [
  { value: 'diabetes', label: '糖尿病' },
  { value: 'malnutrition', label: '營養不良' },
  { value: 'peripheralNeuropathy', label: '末梢神經病變' },
  { value: 'gout', label: '痛風／高尿酸血症' },
  { value: 'visualImpairment', label: '既有視力問題' },
  { value: 'hearingImpairment', label: '聽力障礙' },
  { value: 'epilepsy', label: '癲癇' },
  { value: 'psychiatric', label: '精神疾病' },
  { value: 'myastheniaGravis', label: '重症肌無力' },
  { value: 'uremia', label: '尿毒症' },
];
export const LIVER = [
  { value: 'chronicLiverDisease', label: '慢性肝病／病毒性肝炎' },
  { value: 'alcoholism', label: '酗酒' },
];
export const COMEDS = [
  { value: 'anticoagulant', label: '口服抗凝血劑', description: 'warfarin、NOAC' },
  { value: 'transplant', label: '器官移植後服用抗排斥藥' },
];
export const DST_DRUGS = [
  ['inh', 'INH（isoniazid）'], ['rmp', 'RMP（rifampicin）'], ['emb', 'EMB（ethambutol）'], ['pza', 'PZA（pyrazinamide）'],
];
export const DST_DRUGS_2 = [['fq', 'Fluoroquinolone'], ['lzd', 'Linezolid'], ['bdq', 'Bedaquiline']];
const DST_OPTS = [{ value: 'U', label: '未知' }, { value: 'S', label: '敏感 S' }, { value: 'R', label: '抗藥 R' }];
export const RMP_MOLECULAR = [
  { value: 'not_done', label: '未做／結果未出' },
  { value: 'sensitive', label: 'rpoB 未偵測到突變（敏感）' },
  { value: 'resistant', label: 'rpoB 突變（RMP 抗藥）' },
];
export const INTOLERANT = [
  { value: 'H', label: 'INH（H）' }, { value: 'R', label: 'RMP（R）' }, { value: 'E', label: 'EMB（E）' },
  { value: 'Z', label: 'PZA（Z）' }, { value: 'B', label: 'rifabutin（B）亦無法使用' },
];
const SUPPORTS_RECENT = ENG.normalizeDisease ? ENG.normalizeDisease({ rmpMolecularRecent: 'sensitive' }).ok : false;
const CONDITION_KEYS = [...COMORBID, ...LIVER, ...COMEDS].map((o) => o.value);

/**
 * buildForm() → { el, fields, numberFields, read(), restore(patient, disease), sync(), focusFirst() }
 *   read() → { patient, disease, ageMode, missing:string[] }（patient/disease 為引擎輸入形狀）
 */
export function buildForm(prefs) {
  const F = {
    ageMode: segmented({ label: '年齡輸入方式', name: 'tx-ageMode', value: prefs.ageMode || 'years', options: [{ value: 'years', label: '歲' }, { value: 'months', label: '月齡（未滿 2 歲）' }] }),
    ageYears: numberField({ label: '年齡', name: 'ageYears', unit: '歲', min: 0, max: 120, required: true, hint: '可輸入小數；未滿 18 歲依兒童建議' }),
    ageMonths: numberField({ label: '月齡', name: 'ageMonths', unit: '個月', min: 0, max: 23, integer: true, required: true }),
    weightKg: numberField({ label: '體重', name: 'weightKg', unit: 'kg', min: 1, max: 300, required: true, hint: '以最新實測體重計算；每次回診應重新評估' }),
    sex: segmented({ label: '生理性別', name: 'tx-sex', value: '', options: [{ value: '', label: '未填' }, { value: 'F', label: '女' }, { value: 'M', label: '男' }] }),
    pregnant: toggle({ label: '懷孕', name: 'pregnant', hint: '僅適用 10–60 歲女性' }),
    breastfeeding: toggle({ label: '哺乳中', name: 'breastfeeding' }),
    renal: selectField({ label: '腎功能', name: 'renal', options: RENAL_OPTIONS, value: 'normal', hint: 'CCr <30 mL/min 或透析時，EMB、PZA 改每週 3 次' }),
    liver: checkboxGroup({ label: '肝臟狀況', name: 'tx-liver', options: LIVER }),
    hiv: toggle({ label: 'HIV 感染', name: 'hivPositive' }),
    art: selectField({ label: '目前使用的 ART 藥物', name: 'art', options: ART_OPTIONS_SUPPORTED, value: 'none', hint: '請選擇個別藥物：與 rifamycin 之交互作用依藥物而異（表 9-1）；只選類別時本工具無法判定，會要求指定藥物' }),
    cd4: numberField({ label: 'CD4', name: 'cd4', unit: 'cells/μL', min: 0, max: 5000, integer: true, hint: '選填；影響 ART 開始時機建議' }),
    comorbid: checkboxGroup({ label: '共病', name: 'tx-comorbid', options: COMORBID }),
    comeds: checkboxGroup({ label: '合併用藥', name: 'tx-comeds', options: COMEDS }),

    history: selectField({ label: '治療史分類', name: 'history', options: opts(HISTORIES), value: 'new' }),
    site: selectField({ label: '病灶部位', name: 'site', options: opts(SITES), value: 'pulmonary' }),
    severe: toggle({ label: '醫師判定為嚴重肺外結核（兒童）', name: 'severe', hint: '兒童非肺部、非中樞神經之肺外結核時適用' }),
    cavitary: toggle({ label: '胸部 X 光廣泛病灶或開洞', name: 'cavitaryOrExtensive' }),
    bilateral: toggle({ label: '雙側空洞病灶', name: 'bilateralCavities', hint: '僅影響抗藥性結核處方選項之排除條件' }),
    month2: toggle({ label: '第 2 個月痰培養仍陽性', name: 'month2CulturePositive' }),
    pzaFull: toggle({ label: '加強期全程使用 PZA', name: 'pzaFullIntensive', value: true, hint: '關閉＝加強期未能全程使用 PZA（持續期需延長）' }),
    rmpMolecular: selectField({ label: 'RMP 快速分子檢測（rpoB）', name: 'rmpMolecular', options: RMP_MOLECULAR, value: 'not_done' }),
    hrLate: toggle({ label: '治療一段時間後才得知 INH 抗藥', name: 'hrIdentifiedAfterStart' }),
    rmpRecent: selectField({ label: '最新痰檢體之 RMP 快速分子檢測', name: 'rmpMolecularRecent', options: RMP_MOLECULAR, value: 'not_done', hint: '治療中才得知 INH 抗藥時，須以最新檢體排除續發 RMP 抗藥（12.3.1）；治療起始時之結果不能取代' }),
    hrHighRisk: toggle({ label: '續發 RMP 抗藥風險高', name: 'hrHighRisk', hint: 'EMB 抗藥、廣泛病灶、痰陰轉慢或藥物種類不足' }),
    intolerant: checkboxGroup({ label: '因不良反應無法使用的藥物', name: 'tx-intolerant', options: INTOLERANT, hint: '勾選後依表 5-3 建議替代處方' }),
  };
  const dst = {};
  [...DST_DRUGS, ...DST_DRUGS_2].forEach(([k, label]) => { dst[k] = segmented({ label, name: `tx-dst-${k}`, value: 'U', options: DST_OPTS }); });
  F.art.el.classList.add('tx-sub'); F.cd4.el.classList.add('tx-sub'); F.bilateral.el.classList.add('tx-sub');
  F.hrLate.el.classList.add('tx-sub'); F.hrHighRisk.el.classList.add('tx-sub'); F.rmpRecent.el.classList.add('tx-sub');

  const patientSec = formSection('病人條件',
    h('div.tx-age', F.ageMode, F.ageYears, F.ageMonths),
    formGrid(F.weightKg, F.sex),
    h('div.tx-toggles', F.pregnant, F.breastfeeding),
    F.renal, F.liver,
    h('div.tx-group', F.hiv, h('div.tx-reveal', formGrid(F.art, F.cd4))),
    Disclosure({ summary: '共病與合併用藥', icon: 'doctor', open: false }, h('div.stack', F.comorbid, F.comeds)));
  const diseaseSec = formSection('疾病條件',
    formGrid(F.history, F.site),
    h('div.tx-toggles', F.severe, F.cavitary, F.bilateral, F.month2, F.pzaFull));
  const dstSec = formSection('藥物感受性與分子檢測',
    F.rmpMolecular,
    h('div.tx-dst', DST_DRUGS.map(([k]) => dst[k])),
    h('div.tx-toggles', F.hrLate, F.hrHighRisk, F.rmpRecent),
    Disclosure({ summary: '二線藥藥敏（FQ、LZD、BDQ）', icon: 'shield' }, h('div.tx-dst', DST_DRUGS_2.map(([k]) => dst[k]))));
  const intolSec = formSection('藥物不耐', F.intolerant);

  const el = h('div.tx-form.stack-lg', patientSec, diseaseSec, dstSec, intolSec);
  const fields = [...Object.values(F), ...Object.values(dst)];
  const show = (f, on) => { f.el.hidden = !on; };

  function ageValue() {
    if (F.ageMode.value === 'months') { const m = F.ageMonths.value; return m == null ? null : m / 12; }
    return F.ageYears.value;
  }
  function sync() {
    const months = F.ageMode.value === 'months';
    show(F.ageYears, !months); show(F.ageMonths, months);
    const age = ageValue();
    const female = F.sex.value === 'F';
    const fertile = female && (age == null || (age >= 10 && age <= 60));
    show(F.pregnant, fertile); show(F.breastfeeding, fertile);
    const hiv = F.hiv.value;
    F.art.el.closest('.tx-reveal').hidden = !hiv;
    const child = age != null && age < 18;
    show(F.severe, child && !['pulmonary', 'cns'].includes(F.site.value));
    show(F.bilateral, F.cavitary.value);
    const inhR = dst.inh.value === 'R';
    show(F.hrLate, inhR); show(F.hrHighRisk, inhR && F.hrLate.value); show(F.rmpRecent, inhR);
    F.hrLate.el.parentElement.hidden = !inhR;
    F.rmpRecent.input.closest('.field')?.querySelector('.field-hint') && (F.rmpRecent.el.querySelector('.field-hint').textContent = F.hrLate.value
      ? '治療中才得知 INH 抗藥：須以最新檢體排除續發 RMP 抗藥（12.3.1）；治療起始時之結果不能取代'
      : 'INH 抗藥：證實 RMP 敏感（rpoB 未突變）後才可加入 fluoroquinolone（12.3.1）');
  }

  function read() {
    sync();
    const months = F.ageMode.value === 'months';
    const vis = (f) => !f.el.hidden && !f.el.closest('[hidden]');
    const conds = Object.fromEntries(CONDITION_KEYS.map((k) => [k, false]));
    [...F.comorbid.value, ...F.liver.value, ...F.comeds.value].forEach((k) => { conds[k] = true; });
    const hivOn = F.hiv.value;
    const patient = {
      ageYears: months ? null : F.ageYears.value,
      ageMonths: months ? F.ageMonths.value : null,
      weightKg: F.weightKg.value,
      sex: F.sex.value || null,
      pregnant: vis(F.pregnant) ? F.pregnant.value : false,
      breastfeeding: vis(F.breastfeeding) ? F.breastfeeding.value : false,
      renal: F.renal.value || 'normal',
      hiv: { positive: hivOn, art: hivOn ? (F.art.value || 'none') : 'none', cd4: hivOn ? F.cd4.value : null },
      conditions: conds,
    };
    const dstVal = {};
    [...DST_DRUGS, ...DST_DRUGS_2].forEach(([k]) => { dstVal[k] = dst[k].value || 'U'; });
    const disease = {
      history: F.history.value || 'new',
      site: F.site.value || 'pulmonary',
      cavitaryOrExtensive: F.cavitary.value,
      bilateralCavities: vis(F.bilateral) ? F.bilateral.value : false,
      month2CulturePositive: F.month2.value,
      pzaFullIntensive: F.pzaFull.value,
      severe: vis(F.severe) ? F.severe.value : false,
      dst: dstVal,
      rmpMolecular: F.rmpMolecular.value || 'not_done',
      intolerant: F.intolerant.value,
      hrIdentifiedAfterStart: vis(F.hrLate) ? F.hrLate.value : false,
      hrHighRisk: vis(F.hrHighRisk) ? F.hrHighRisk.value : false,
    };
    if (vis(F.rmpRecent) && SUPPORTS_RECENT) disease.rmpMolecularRecent = F.rmpRecent.value || 'not_done';
    const missing = [];
    if ((months ? F.ageMonths.value : F.ageYears.value) == null) missing.push(months ? '月齡' : '年齡');
    if (F.weightKg.value == null) missing.push('體重');
    return { patient, disease, ageMode: F.ageMode.value, missing };
  }

  function restore(p = {}, d = {}) {
    const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
    if (isNum(p.ageMonths) && !isNum(p.ageYears)) { F.ageMode.value = 'months'; F.ageMonths.value = p.ageMonths; }
    else if (isNum(p.ageYears)) { F.ageMode.value = prefs.ageMode === 'months' && p.ageYears < 2 ? 'months' : 'years'; F.ageYears.value = p.ageYears; if (F.ageMode.value === 'months') F.ageMonths.value = Math.round(p.ageYears * 12); }
    if (isNum(p.weightKg)) F.weightKg.value = p.weightKg;
    if (p.sex === 'M' || p.sex === 'F') F.sex.value = p.sex;
    F.pregnant.value = !!p.pregnant; F.breastfeeding.value = !!p.breastfeeding;
    if (p.renal) F.renal.value = p.renal;
    const c = p.conditions || {};
    F.comorbid.value = COMORBID.map((o) => o.value).filter((k) => c[k]);
    F.liver.value = LIVER.map((o) => o.value).filter((k) => c[k]);
    F.comeds.value = COMEDS.map((o) => o.value).filter((k) => c[k]);
    const hv = p.hiv || {};
    F.hiv.value = !!hv.positive; if (hv.art) F.art.value = hv.art; if (isNum(hv.cd4)) F.cd4.value = hv.cd4;
    if (d.history) F.history.value = d.history;
    if (d.site) F.site.value = d.site;
    F.cavitary.value = !!d.cavitaryOrExtensive; F.bilateral.value = !!d.bilateralCavities;
    F.month2.value = !!d.month2CulturePositive; F.pzaFull.value = d.pzaFullIntensive !== false;
    F.severe.value = !!d.severe;
    if (d.rmpMolecular) F.rmpMolecular.value = d.rmpMolecular;
    const ds = d.dst || {};
    Object.keys(dst).forEach((k) => { if (['S', 'R', 'U'].includes(ds[k])) dst[k].value = ds[k]; });
    if (Array.isArray(d.intolerant)) F.intolerant.value = d.intolerant;
    F.hrLate.value = !!d.hrIdentifiedAfterStart; F.hrHighRisk.value = !!d.hrHighRisk;
    if (d.rmpMolecularRecent) F.rmpRecent.value = d.rmpMolecularRecent;
    sync();
  }

  function reset() {
    restore({ sex: null }, {});
    F.ageYears.value = null; F.ageMonths.value = null; F.weightKg.value = null; F.ageMode.value = 'years'; F.sex.value = '';
    F.cd4.value = null; F.art.value = 'none'; F.renal.value = 'normal'; F.history.value = 'new'; F.site.value = 'pulmonary';
    F.rmpMolecular.value = 'not_done'; F.rmpRecent.value = 'not_done'; F.intolerant.value = [];
    Object.values(dst).forEach((f) => { f.value = 'U'; });
    fields.forEach((f) => f.setError(null));
    sync();
  }

  const numberFields = [F.ageYears, F.ageMonths, F.weightKg, F.cd4];
  /** 驗證可見的數字欄位（空白不視為錯誤，由 missing 處理）；回傳無效欄位。 */
  function invalid() {
    return numberFields.filter((f) => {
      if (f.el.hidden || f.el.closest('[hidden]')) { f.setError(null); return false; }
      if (f.input.value.trim() === '') { if (f.input.getAttribute('aria-invalid')) f.setError(null); return false; }
      return !f.validate();
    });
  }
  sync();
  return {
    el, F, dst, fields, numberFields, read, restore, reset, sync, invalid,
    label: (f) => (f.el.querySelector('.field-label')?.textContent || f.name || '').replace(/＊/g, '').trim(),
    icon,
  };
}
