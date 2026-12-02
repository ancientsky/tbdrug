// 潛伏結核感染處方（#/ltbi）：病人條件 → 8 種指引處方比較 → 選定處方之完整內容、決策邏輯與輸出；
// 另有「中斷與接續」「轉換處方」兩個工具分頁（見 ./ltbi/tools.js）。
// 臨床判斷全部來自 js/engine（recommendLtbi 等）；本檔只負責輸入、驗證與呈現，不自行推論。
//
// 排程／行事曆一律經引擎守門 E.phasesFromLtbiRecommendation(recommendation, regimenId, selection)：
//   未排除活動性結核病（含 1 個月內胸部 X 光）→ 不提供排程與匯出（無法以確認略過）；
//   其他危險警示與 EXPERT_CONSULT_REQUIRED → 每項一個未預先勾選的核取方塊，代碼放入 selection.acknowledgedAlerts；條件變更即重設。
//
// 交接給 #/schedule 的 appState.schedule（「排入行事曆」寫入）：
//   { source:'ltbi', kind:'ltbi', regimenId:'3HP', regimenName, startDate:'YYYY-MM-DD', ltbiStartDate:'YYYY-MM-DD',
//     dosesAlreadyTaken:0,
//     patient:{…recommendLtbi 的 patient 輸入…}, ctx:{…recommendLtbi 的 ctx 輸入…},
//     selection:{ courseType:'new', acknowledgedAlerts:[code…], dosesAlreadyTaken:0 },
//     phases:[…phasesFromLtbiRecommendation 的結果（已通過守門，含 gate 與 drugs）…], updatedAt }
//   #/schedule 可用 E.phasesFromLtbiRecommendation(E.recommendLtbi(patient, ctx), regimenId, selection) 自行重算。
//   「轉換處方」分頁之交接（API 第十輪 m4）：同上，但 selection 為
//     { courseType:'switch', switchFrom:{ regimenId, dosesTaken, indexResistantToOriginal? }, interruption:{ lastDoseDate, resumeDate, reevaluatedAfterGap?, reevaluationCxrDate? }, acknowledgedAlerts }，
//     startDate＝新處方開始日，不帶 ltbiStartDate／dosesAlreadyTaken（轉換後之療程不需原始首次服藥日，亦不套用表 10-5 完治期限）；
//     phases[0] 帶 courseType:'switch'、switchFrom、switchRemainingDoses（＝ltbiSwitch 之剩餘劑次）。
import {
  h, icon, mount, fmt, uid, appState, Card, Alert, AlertList, Badge, CiteChip, Tabs, DecisionTrace, DosePill, Button,
  CopyButton, KeyValue, DataTable, Disclosure, downloadFile, toast, numberField, selectField, radioGroup, checkboxGroup, segmented, toggle,
  formSection, formGrid, dateField, textField,
} from '../ui/index.js';
import * as E from '../engine/index.js';
import {
  gateTitleOf, ackPanel, gateBlocked, reassuringTone,
  FREQ, todayIso, isIso, doseText, fdcText, fdcName, fdcComponents, tabletFallback, tabletShort, lineNeedsIndividual, artTable,
  facts, verdict, disclaimer, waiting, windowBar, fieldLabel, invalidNumbers, announcer, watch,
} from './ltbi/common.js';
import { resumeTool, switchTool, limitationsNote } from './ltbi/tools.js';

/* ───────── 選項（僅為引擎列舉值的顯示名稱） ───────── */
const SEX = [{ value: 'U', label: '未指定' }, { value: 'M', label: '男' }, { value: 'F', label: '女' }];
const AGE_UNIT = [{ value: 'y', label: '以歲計' }, { value: 'm', label: '以月齡計' }];
// ART：先列個別藥物（可依表 9-1 判定），類別值放最後（引擎會要求指定藥物）。標籤取自引擎 ART_LABEL。
const ART_ORDER = ['none', 'dtg', 'ral', 'bic', 'efv', 'rpv', 'dor', 'etr', 'pi_ritonavir', 'drv_cobi', 'evg_cobi', 'insti', 'nnrti', 'pi_or_cobi', 'other'];
const ART_CATEGORY = ['insti', 'nnrti', 'pi_or_cobi', 'other'];
const ART = [...ART_ORDER.filter((v) => E.ART_VALUES.includes(v)), ...E.ART_VALUES.filter((v) => !ART_ORDER.includes(v))]
  .map((v) => ({ value: v, label: `${E.ART_LABEL[v] || v}${ART_CATEGORY.includes(v) ? '：僅類別' : ''}` }));
const RENAL = [{ value: 'normal', label: '正常' }, { value: 'ccr_lt30', label: 'CCr <30 mL/min' }, { value: 'hemodialysis', label: '血液透析' }, { value: 'unknown', label: '不明（尚未檢驗）' }];
const DST_DESC = {
  susceptible: '指標個案藥敏全敏感', unknown: '藥敏結果尚未出，暫以全敏感評估', inh_r: 'INH 抗藥、RMP 敏感', rmp_r: 'RMP 抗藥、INH 敏感',
  mdr: 'INH 與 RMP 皆抗藥，FQ 敏感', mdr_fq_r: 'MDR-TB 且對 FQ 抗藥',
};
const DST = Object.entries(E.INDEX_DST).map(([value, label]) => ({ value, label, description: DST_DESC[value] }));
// 併用藥物（與 rifamycin 交互作用）：標籤取自引擎 E.comedications()（共用判定），不自行撰寫
const COMED_KEYS = ['anticoagulant', 'transplant', 'epilepsy', 'methadone'];
const COMED = COMED_KEYS.map((k) => ({ value: k, label: (E.comedications({ conditions: { [k]: true } }, {})[0] || {}).label || k }));
const LIVER = [{ value: 'chronicLiverDisease', label: '慢性肝炎、肝硬化或肝病變' }, { value: 'alcoholism', label: '酒癮' }];
const EXCL = [
  { value: 'activeTbExcluded', label: '已排除活動性結核病', description: '症狀詢問、身體檢查' },
  { value: 'cxrWithinMonth', label: '最近 1 個月內胸部 X 光無活動性結核病' },
];
/** 非臺灣指引之來源標示（與 kit CiteChip 一致）：TOOL＝本工具慣例，其他＝補充來源 */
const srcNote = (src, l, r) => (!src || src === 'TW' ? '' : src === 'TOOL' ? `${l}本工具慣例（非指引條文）${r}` : `${l}補充來源：${E.SOURCE_LABEL?.[src] || src}${r}`);
/** 替代藥物是否僅供參考（引擎 referenceOnly／schedulable:false，或需個別化） */
const altRef = (d) => !!d && (d.referenceOnly === true || d.schedulable === false || lineNeedsIndividual(d));
const ERR_FIELD = { ageYears: 'age', ageMonths: 'ageMonths', weightKg: 'weight', pregnant: 'pregnant', sex: 'sex', indexDst: 'dst', renal: 'renal', 'hiv.art': 'art' };

export default {
  title: '潛伏結核感染處方',
  lead: '依病人條件與指標個案藥敏，比較指引所列 LTBI 處方的適用性、每次劑量與顆數、劑次與完治期限；並可試算中斷接續與處方轉換。',
  render(container, ctx) {
    const cleanups = [];
    const say = announcer(ctx);
    cleanups.push(say.cancel);
    const saved = appState.get('ltbi') || {};
    const savedForm = saved.form || {};
    const sharedPatient = appState.get('patient') || {};
    const shared = {
      rec: null, // 目前有效的 recommendLtbi 結果（ok:true 時）
      listeners: new Set(),
      onRec(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
    };

    /* ───────── 表單 ───────── */
    const pick = (k, fallback) => (savedForm[k] !== undefined && savedForm[k] !== null ? savedForm[k] : fallback);
    const ageUnit = segmented({ label: '年齡單位', name: 'ageUnit', options: AGE_UNIT, value: pick('ageUnit', (sharedPatient.ageYears == null && sharedPatient.ageMonths != null) ? 'm' : 'y') });
    const age = numberField({ label: '年齡', name: 'ageYears', unit: '歲', min: 0, max: 120, required: true, value: pick('ageYears', sharedPatient.ageYears ?? null), hint: '可填小數（如 1.5）' });
    const ageMonths = numberField({ label: '月齡', name: 'ageMonths', unit: '個月', min: 0, max: 1440, integer: true, required: true, value: pick('ageMonths', sharedPatient.ageMonths ?? null), hint: '適用於嬰幼兒（例：18 個月）' });
    const weight = numberField({ label: '體重', name: 'weightKg', unit: 'kg', min: 1, max: 300, required: true, value: pick('weightKg', sharedPatient.weightKg ?? null), hint: '劑量依體重計算' });
    // 年齡別體重超出常見範圍（引擎 NEEDS_CONFIRMATION）：明確確認，預設未勾選，年齡或體重變更即重設
    const weightOk = checkboxGroup({ label: '體重確認', name: 'weightConfirmed', options: [{ value: 'yes', label: '我已再次確認此體重正確（年齡別體重超出常見範圍）' }], value: [] });
    weightOk.el.hidden = true;
    const sex = segmented({ label: '生理性別', name: 'sex', options: SEX, value: pick('sex', sharedPatient.sex || 'U') });
    const pregnant = toggle({ label: '懷孕中', name: 'pregnant', value: pick('pregnant', !!sharedPatient.pregnant), hint: '孕婦不使用 3HP／1HP' });
    const breastfeeding = toggle({ label: '哺乳中', name: 'breastfeeding', value: pick('breastfeeding', !!sharedPatient.breastfeeding) });
    const hiv = toggle({ label: 'HIV 感染', name: 'hiv', value: pick('hiv', !!sharedPatient.hiv?.positive) });
    const art = selectField({ label: '抗病毒治療（ART）類別', name: 'art', options: ART, value: pick('art', sharedPatient.hiv?.art || 'none'), hint: '請選病人實際使用的藥物；只選類別時無法依表 9-1 判定，含 rifamycin 之處方不列為優先' });
    const hivPoor = toggle({ label: '病毒量控制不佳或免疫不全', name: 'hivPoorControl', value: pick('hivPoorControl', false), hint: '採 INH 處方時可考慮 9H' });
    const liver = checkboxGroup({ label: '肝臟相關', name: 'liver', options: LIVER, value: pick('liver', LIVER.map((o) => o.value).filter((k) => sharedPatient.conditions?.[k])), hint: '影響肝功能監測與 INH 處方的注意事項' });
    const renal = selectField({ label: '腎功能', name: 'renal', options: RENAL, value: pick('renal', sharedPatient.renal || 'normal') });
    const comed = checkboxGroup({ label: '併用藥物（與 rifamycin 交互作用）', name: 'comedications', options: COMED, value: pick('comedications', COMED_KEYS.filter((k) => sharedPatient.conditions?.[k])), hint: '勾選者：含 rifamycin 之處方（3HP、1HP、3HR、4R）不列為優先，排程前須逐項確認', vertical: true });
    const interacting = toggle({ label: '其他易與 rifamycin 交互作用的藥物', name: 'interactingDrugs', value: pick('interactingDrugs', false), hint: '上方未列者，如口服避孕藥、部分抗黴菌藥等' });
    const tnf = toggle({ label: '即將使用 TNF-α 阻斷劑（或其他生物製劑）', name: 'tnfBlocker', value: pick('tnfBlocker', false) });
    const dst = radioGroup({ label: '指標個案藥物感受性', name: 'indexDst', options: DST, value: pick('indexDst', 'unknown'), vertical: true, required: true });
    const fqAlt = toggle({ label: '無法耐受 4R／6H／9H，考慮以 FQ 替代', name: 'fqAlternative', value: pick('fqAlternative', false), hint: '僅適用單一 INH 或 RMP 抗藥指標之接觸者；限 TMTC 或約定院所' });
    const excl = checkboxGroup({ label: '排除活動性結核病', name: 'exclusion', options: EXCL, value: pick('exclusion', []), vertical: true, hint: '兩項皆完成才可開始 LTBI 治療' });

    const fields = { ageUnit, age, ageMonths, weight, sex, pregnant, breastfeeding, hiv, art, hivPoor, liver, renal, comed, interacting, tnf, dst, fqAlt, excl };
    const allFields = [...Object.values(fields), weightOk];
    const numeric = [age, ageMonths, weight];

    const pregWrap = h('div.lt-cond', pregnant.el, breastfeeding.el);
    const hivWrap = h('div.lt-cond', art.el, hivPoor.el);
    const fqWrap = h('div.lt-cond', fqAlt.el);
    const linkReveal = (ctrl, wrap) => { wrap.id = uid('cond'); ctrl.input.setAttribute('aria-controls', wrap.id); };
    linkReveal(hiv, hivWrap);

    function syncVisibility() {
      const months = ageUnit.value === 'm';
      age.el.hidden = months; ageMonths.el.hidden = !months;
      pregWrap.hidden = sex.value !== 'F';
      hivWrap.hidden = !hiv.value;
      fqWrap.hidden = !['inh_r', 'rmp_r'].includes(dst.value);
    }

    const formCard = Card({ title: '病人與接觸情境', icon: 'people', class: 'lt-form-card', subtitle: '只需臨床條件；不要輸入姓名、身分證號等個人識別資料。' },
      h('form.lt-form', { novalidate: true, 'aria-label': '潛伏結核感染處方條件', onsubmit: (e) => { e.preventDefault(); recompute(true); } },
        formSection('基本資料',
          formGrid(h('div.span-all', ageUnit.el), age, ageMonths, weight), weightOk,
          sex, pregWrap),
        formSection('共病與併用藥物',
          hiv, hivWrap,
          formGrid(liver, renal),
          comed, interacting, tnf),
        formSection('指標個案與活動性結核病排除',
          dst, fqWrap, excl),
        h('div.lt-form-foot.no-print',
          Button('重設條件', { icon: 'trash', variant: 'ghost', small: true, onClick: resetForm }),
          h('p.small.muted', icon('lock', { size: 14 }), ' 條件只存於這台裝置的瀏覽器。'))));

    /* ───────── 結果區 ───────── */
    const startField = dateField({ label: '預計開始治療日', name: 'startDate', value: saved.startDate && isIso(saved.startDate) ? saved.startDate : todayIso(), required: true, hint: '用來換算完治期限與行事曆' });
    const statusHost = h('div.lt-status', { id: uid('status') });
    const compareHost = h('div.lt-compare-host');
    const rxHost = h('div.lt-rx-host');
    const compareCard = Card({ title: '處方比較', icon: 'shield', class: 'lt-compare-card' },
      h('div.lt-compare-top', h('div.lt-start', startField.el), disclaimer()),
      statusHost, compareHost);

    let rec = null; let selected = saved.regimenId || null; let lastInputs = null;
    let userPicked = !!saved.regimenPicked; // 使用者明確選擇過才保留；否則跟隨引擎建議的第一順位

    function readInputs() {
      const months = ageUnit.value === 'm';
      const isF = sex.value === 'F';
      const patient = {
        weightKg: weight.value,
        sex: sex.value === 'U' ? undefined : sex.value,
        pregnant: isF ? !!pregnant.value : false,
        breastfeeding: isF ? !!breastfeeding.value : false,
        renal: renal.value || 'normal',
        hiv: { positive: !!hiv.value, art: hiv.value ? (art.value || 'none') : 'none' },
        conditions: { chronicLiverDisease: liver.value.includes('chronicLiverDisease'), alcoholism: liver.value.includes('alcoholism'),
          ...Object.fromEntries(COMED_KEYS.map((k) => [k, comed.value.includes(k)])) },
      };
      if (months) patient.ageMonths = ageMonths.value; else patient.ageYears = age.value;
      if (weightOk.value.includes('yes')) patient.weightConfirmed = true;
      const ex = excl.value;
      const c = {
        indexDst: dst.value || 'unknown',
        activeTbExcluded: ex.includes('activeTbExcluded'),
        cxrWithinMonth: ex.includes('cxrWithinMonth'),
        interactingDrugs: !!interacting.value,
        tnfBlocker: !!tnf.value,
        hivPoorControl: !!hiv.value && !!hivPoor.value,
        fqAlternative: ['inh_r', 'rmp_r'].includes(dst.value) && !!fqAlt.value,
      };
      return { patient, ctx: c };
    }

    function persist() {
      const form = {
        ageUnit: ageUnit.value, ageYears: age.value, ageMonths: ageMonths.value, weightKg: weight.value, sex: sex.value,
        pregnant: pregnant.value, breastfeeding: breastfeeding.value, hiv: hiv.value, art: art.value, hivPoorControl: hivPoor.value,
        liver: liver.value, renal: renal.value, comedications: comed.value, interactingDrugs: interacting.value, tnfBlocker: tnf.value, indexDst: dst.value,
        fqAlternative: fqAlt.value, exclusion: excl.value,
      };
      const { patient } = readInputs();
      const prevP = appState.get('patient') || {};
      const nextPatient = {
        ...prevP, ...patient,
        ageYears: patient.ageYears ?? (patient.ageMonths != null ? null : prevP.ageYears ?? null),
        ageMonths: patient.ageMonths ?? null,
        conditions: { ...(prevP.conditions || {}), ...patient.conditions },
      };
      appState.set({ ltbi: { ...(appState.get('ltbi') || {}), form, regimenId: selected, regimenPicked: userPicked, startDate: startField.value || null }, patient: nextPatient });
    }

    let ageWeightKey = null;
    function syncWeightConfirm() {
      const { patient } = readInputs();
      const key = JSON.stringify([ageUnit.value, age.value, ageMonths.value, weight.value]);
      if (ageWeightKey !== null && key !== ageWeightKey) weightOk.value = []; // 年齡／體重變更：確認失效
      ageWeightKey = key;
      const needs = E.normalizePatient({ ...patient, weightConfirmed: false }).errors.some((e) => e.code === 'NEEDS_CONFIRMATION');
      weightOk.el.hidden = !needs;
      if (!needs) weightOk.value = [];
    }
    function clearEngineErrors() { numeric.forEach((f) => { if (!f.input.value.trim()) f.setError(null); }); }

    function recompute(fromSubmit = false) {
      syncVisibility();
      syncWeightConfirm();
      persist();
      clearEngineErrors();
      const bad = invalidNumbers(numeric);
      const inputs = readInputs();
      const months = ageUnit.value === 'm';
      const ageMissing = months ? ageMonths.value == null : age.value == null;
      if (!bad.length && ageMissing && weight.value == null && !fromSubmit) {
        rec = null; shared.rec = null; shared.inputs = null; shared.listeners.forEach((fn) => fn(null));
        mount(statusHost);
        mount(compareHost, waiting('請先在「病人與接觸情境」輸入年齡與體重，即會列出各處方的適用性與劑量。'));
        mount(rxHost);
        return;
      }
      rec = E.recommendLtbi(inputs.patient, inputs.ctx);
      acks = new Set(); // 條件變更：確認須重新進行
      lastInputs = inputs;
      if (!rec.ok && (rec.errors || []).some((e) => e.code === 'NEEDS_CONFIRMATION')) {
        shared.rec = null; shared.inputs = null; shared.listeners.forEach((fn) => fn(null));
        const e = rec.errors.find((x) => x.code === 'NEEDS_CONFIRMATION');
        mount(statusHost, h('div.stack',
          Alert({ level: 'warning', code: 'NEEDS_CONFIRMATION', title: '請確認體重', detail: e.message }),
          h('div.row', Button('前往體重確認', { small: true, icon: 'arrow', onClick: () => weightOk.focus() }))));
        mount(compareHost); mount(rxHost);
        say(`請確認體重：${e.message}。確認前不輸出任何劑量。`);
        return;
      }
      if (!rec.ok) {
        shared.rec = null; shared.inputs = null; shared.listeners.forEach((fn) => fn(null));
        (rec.errors || []).forEach((e) => { const f = fields[ERR_FIELD[e.field]]; if (f && !f.el.hidden && f.input?.tagName === 'INPUT' && f.input.type === 'text') f.setError(e.message); });
        mount(statusHost, h('div.stack',
          AlertList(rec.alerts),
          h('ul.lt-errors', (rec.errors || []).map((e) => {
            const f = fields[ERR_FIELD[e.field]];
            return h('li', h('span', e.message), f && !f.el.hidden && !f.el.closest('[hidden]') ? Button(`前往「${fieldLabel(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }) : null);
          }))));
        mount(compareHost); mount(rxHost);
        say(`輸入資料不完整或不合理：${(rec.errors || []).map((e) => e.message).join('；')}。未輸出任何劑量。`, { assertive: false });
        return;
      }
      shared.rec = rec; shared.inputs = inputs; shared.listeners.forEach((fn) => fn(rec, inputs));
      const eligible = rec.regimens.filter((r) => r.eligible);
      if (selected && !eligible.some((r) => r.id === selected)) {
        const was = selected; selected = null; userPicked = false;
        say(`原選擇的 ${was} 依目前條件已不適用，請重新選擇處方。`);
      }
      if (!userPicked) selected = null;
      if (!selected && eligible.length) selected = (rec.recommendedIds[0] && eligible.some((r) => r.id === rec.recommendedIds[0])) ? rec.recommendedIds[0] : eligible[0].id;
      persist();
      renderStatus(); renderCompare(); renderRx(false);
      const pref = rec.recommendedIds.length ? `建議 ${rec.recommendedIds.join('、')}` : '無建議處方';
      say(`已更新處方比較：適用 ${eligible.length} 種，${pref}${selected ? `；目前選擇 ${selected}` : ''}。${rec.alerts.some((a) => a.level === 'danger') ? `重要提醒：${rec.alerts.filter((a) => a.level === 'danger').map((a) => a.title).join('；')}。` : ''}`);
    }

    /* 結果頂部：轉介／排除活動性結核等醒目狀態 + 引擎 alerts */
    function renderStatus() {
      const idx = rec.indexDst;
      const eligible = rec.regimens.filter((r) => r.eligible);
      // 與處方區相同之阻擋判定：任何危險警示，或目前選定處方之排程守門被拒
      const recBlocked = rec.alerts.some((a) => a.level === 'danger') || (selected ? !E.phasesFromLtbiRecommendation(rec, selected, { courseType: 'new' }).ok : false);
      const blocks = [];
      const flagTitles = rec.alerts.filter((a) => (a.level === 'danger' || a.level === 'warning') && a.code !== 'EXCLUDE_ACTIVE_TB').map((a) => a.title);
      // 醒目狀態一律取自引擎旗標 referral / expertConsult / individualize
      if (rec.referral) {
        blocks.push(verdict({ tone: eligible.length ? 'warning' : 'danger', kicker: '需轉介 TMTC', headingLevel: 3,
          label: eligible.length ? '轉介 TMTC 團隊（含聯盟醫院）或約定院所評估與提供處方' : '指引所列 LTBI 處方皆不適用：轉介 TMTC 或專家個別評估',
          sub: eligible.length ? '以下處方內容供轉介時參考，由 TMTC 團隊決定是否及如何開立。' : '並依表 10-2 定期追蹤胸部 X 光。',
          extra: flagTitles.length ? h('ul.lt-checklist', flagTitles.map((t) => h('li', t))) : null }));
      } else if (rec.expertConsult) {
        blocks.push(verdict({ tone: 'warning', kicker: '需與專家討論', headingLevel: 3, label: '開立前請與專家（愛滋病專科、TMTC 等）討論',
          extra: flagTitles.length ? h('ul.lt-checklist', flagTitles.map((t) => h('li', t))) : null }));
      }
      const indivIds = rec.regimens.filter((r) => r.eligible && r.individualize).map((r) => r.id);
      if (rec.individualize && indivIds.length) {
        const ids = indivIds;
        blocks.push(verdict({ tone: 'danger', kicker: '劑量需個別化', headingLevel: 3, label: `${ids.join('、')} 的劑量需個別化，不可直接開立`, sub: '請由 TMTC／專家確認劑量；本頁對這些處方只顯示參考劑量，不提供排程與行事曆匯出。' }));
      }
      const p = lastInputs.patient;
      if (p.hiv.positive && p.hiv.art !== 'none') blocks.push(h('section.lt-art', h('h3.lt-sub', 'ART 與 rifamycin 交互作用（表 9-1）'), artTable(p.hiv.art, recBlocked)));
      const counts = h('ul.lt-counts', { 'aria-label': '摘要' },
        h('li', Badge(`適用 ${eligible.length} 種`, reassuringTone(recBlocked), 'check')),
        h('li', Badge(`不適用 ${rec.regimens.filter((r) => !r.eligible && !r.pending).length} 種`, 'danger', 'close')),
        rec.regimens.some((r) => r.pending) ? h('li', Badge(`待指定 ART ${rec.regimens.filter((r) => r.pending).length} 種`, 'warning', 'pause')) : null,
        rec.recommendedIds.length ? h('li', Badge(`建議：${rec.recommendedIds.join('、')}`, 'primary', 'shield')) : null,
        h('li', Badge(`指標個案：${E.INDEX_DST[idx]}`, 'info', 'people')));
      const adj = rec.adjuncts.length ? h('div.lt-adjuncts', rec.adjuncts.map((a) => Alert({ level: 'info', code: 'ADJ', title: `可考慮併用 ${a.name}`, detail: [...a.reasons, `劑量：${a.dose}`], cite: a.cite, source: a.source || 'TW' }))) : null;
      mount(statusHost, h('div.stack', blocks, counts, h('h3.lt-sub', '提醒事項'), AlertList(rec.alerts, { empty: '沒有額外提醒。' }), adj));
    }

    /* ───────── 比較：適用者為原生 radio group，不適用者為不可選的清單 ───────── */
    let radios = [];
    function renderCompare() {
      const eligible = rec.regimens.filter((r) => r.eligible);
      const pending = rec.regimens.filter((r) => !r.eligible && r.pending); // 待指定抗病毒藥物（第十二輪 m-A）：非「不適用」
      const ineligible = rec.regimens.filter((r) => !r.eligible && !r.pending);
      const start = isIso(startField.value) ? startField.value : null;
      const name = uid('rg');
      radios = [];
      const eligibleList = eligible.length ? h('fieldset.lt-rg', { 'aria-describedby': `${name}-hint` },
        h('legend.lt-rg-legend', h('span', '適用的處方'), h('span.lt-rg-count', `${eligible.length} 種，可擇一`)),
        h('p.small.muted.lt-rg-hint', { id: `${name}-hint` }, '以方向鍵或點選卡片切換；選定後下方顯示完整處方。「建議」為指引建議優先使用。'),
        h('div.lt-cards', eligible.map((r) => regimenCard(r, name, start)))) : null;
      const ineligibleList = ineligible.length ? h('section.lt-inelig', { 'aria-labelledby': `${name}-x` },
        h('h3.lt-sub', { id: `${name}-x` }, `不適用的處方（${ineligible.length}）`, h('span.small.muted', ' 不可開立，僅列出原因供參考')),
        h('ul.lt-cards.lt-cards-x', ineligible.map((r) => h('li', inelCard(r))))) : null;
      const pendingList = pending.length ? h('section.lt-pending', { 'aria-labelledby': `${name}-p` },
        h('h3.lt-sub', { id: `${name}-p` }, `待指定抗病毒藥物（${pending.length}）`, h('span.small.muted', ' 指定確切的 ART 藥物後才能判定與計算劑量')),
        h('p.small', pending[0].pendingPrecondition && pending[0].pendingPrecondition.neededTest ? `尚待：${pending[0].pendingPrecondition.neededTest}` : '尚待：確切的抗愛滋病毒藥物'),
        h('div.row', Button('前往「抗病毒治療（ART）」欄位', { small: true, icon: 'arrow', onClick: () => fields.art.focus() })),
        h('ul.lt-cards.lt-cards-x', pending.map((r) => h('li', pendingCard(r))))) : null;
      mount(compareHost, h('div.stack', eligibleList, pendingList, ineligibleList));
    }

    function regimenCard(r, name, start) {
      const id = `${name}-${r.id}`;
      const input = h('input.lt-radio', { type: 'radio', name, id, value: r.id, 'aria-describedby': `${id}-d` });
      input.checked = r.id === selected;
      input.addEventListener('change', () => { if (input.checked) choose(r.id); });
      radios.push(input);
      const deadline = start ? E.addDays(start, r.deadlineDays - 1) : null;
      const usesFdc = r.fdc && r.fdc.tablets;
      const flags = (d) => [d.needsCompounding ? Badge('需調劑', 'warning', 'pill') : null, lineNeedsIndividual(d) ? Badge('需個別化', 'danger', 'danger') : null];
      return h('div.lt-card', { class: r.preferred ? 'is-preferred' : '', dataset: { regimen: r.id }, onclick: (e) => { if (e.target !== input && !e.target.closest('label, a, button')) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); input.focus(); } } },
        h('div.lt-card-head',
          input,
          h('label.lt-card-label', { for: id },
            h('span.lt-card-id', r.id),
            h('span.lt-card-name', `${FREQ[r.frequency]}・共 ${r.doses} 劑`)),
          h('span.lt-card-badges',
            r.preferred ? Badge('建議', 'primary', 'shield') : null,
            r.needsArtSpecification ? Badge('需指定 ART', 'warning', 'warning') : null,
            r.individualize ? Badge('劑量需個別化', 'danger', 'danger') : null,
            r.comedicationCaution ? Badge('併用藥物需評估', 'warning', 'warning') : null,
            h('span.lt-chosen', Badge('已選擇', reassuringTone(rec.alerts.some((a) => a.level === 'danger') || !E.phasesFromLtbiRecommendation(rec, r.id, { courseType: 'new' }).ok), 'check')))),
        h('div.lt-card-body', { id: `${id}-d` },
          h('ul.lt-card-doses', { 'aria-label': '每次劑量' },
            r.drugs.map((d) => h('li', { dataset: { drug: d.drug, doseMg: String(d.doseMg) } }, h('strong', `${d.drug} ${fmt.mg(d.doseMg)}`, ' ', flags(d)), h('span.muted', tabletShort(d)))),
            usesFdc ? h('li.lt-or', { dataset: { fdc: String(r.fdc.tablets), product: r.fdc.product } }, h('strong', `或 ${fdcName(r.fdc)} ${r.fdc.tablets} 顆`), h('span.muted', fdcComponents(r.fdc))) : null,
            r.altDrug ? h('li.lt-or', { dataset: { drug: r.altDrug.drug, doseMg: String(r.altDrug.doseMg) } }, h('strong', `${altRef(r.altDrug) ? '替代（僅供參考）' : '或'} ${r.altDrug.drug} ${fmt.mg(r.altDrug.doseMg)}`, ' ', flags(r.altDrug)), h('span.muted', tabletShort(r.altDrug))) : null),
          h('dl.lt-card-meta',
            h('div', h('dt', '療程'), h('dd', `${r.months} 個月`)),
            h('div', h('dt', '完治期限'), h('dd', `${r.deadlineDays} 天內`, deadline ? h('span.lt-date', fmt.date(deadline)) : null)),
            h('div', h('dt', '都治'), h('dd', r.dot === 'required' ? Badge('必須都治', 'warning', 'people') : Badge('鼓勵都治', 'info', 'people')))),
          r.cautions.length ? h('ul.lt-card-cautions', r.cautions.map((c) => h('li', icon('warning'), h('span', c)))) : null));
    }

    function inelCard(r) {
      return h('article.lt-card.is-inelig', { dataset: { regimen: r.id }, 'aria-label': `${r.id}（不適用）` },
        h('div.lt-card-head',
          h('span.lt-x', { 'aria-hidden': 'true' }, icon('close')),
          h('p.lt-card-label', h('span.lt-card-id', r.id), h('span.lt-card-name', `${FREQ[r.frequency]}・共 ${r.doses} 劑・${r.months} 個月`)),
          h('span.lt-card-badges', Badge('不適用', 'danger', 'danger'))),
        h('ul.lt-reasons', r.reasons.map((x) => h('li', x))),
        r.tmtcOnly ? h('p.small.muted', '限 TMTC 團隊（含聯盟醫院）或約定院所提供') : null);
    }

    function pendingCard(r) {
      return h('article.lt-card.is-pending', { dataset: { regimen: r.id }, 'aria-label': `${r.id}（待指定抗病毒藥物）` },
        h('div.lt-card-head',
          h('span.lt-x.is-pending', { 'aria-hidden': 'true' }, icon('pause')),
          h('p.lt-card-label', h('span.lt-card-id', r.id), h('span.lt-card-name', `${FREQ[r.frequency]}・共 ${r.doses} 劑・${r.months} 個月`)),
          h('span.lt-card-badges', Badge('待指定 ART', 'warning', 'warning'))),
        h('ul.lt-reasons', r.reasons.map((x) => h('li', x))));
    }

    function choose(id) {
      if (selected === id) return;
      selected = id; userPicked = true; persist(); renderStatus(); renderRx(true);
      const r = rec.regimens.find((x) => x.id === id);
      say(`已選擇 ${id}：${r.drugs.map((d) => `${d.drug} ${d.doseMg} 毫克`).join('、')}，${FREQ[r.frequency]}，共 ${r.doses} 劑。`);
    }

    /* ───────── 選定處方之完整內容 ───────── */
    function renderRx() {
      const r = rec && selected ? rec.regimens.find((x) => x.id === selected && x.eligible) : null;
      if (!r) { mount(rxHost, rec && rec.regimens.some((x) => x.eligible) ? waiting('請在上方「適用的處方」選擇一種處方。') : null); return; }
      const start = isIso(startField.value) ? startField.value : null;
      // 僅供顯示日期：手動模式（不含藥物／劑量）。實際排程與匯出一律經守門（見 evalGate）。
      const sched = start ? E.buildSchedule({ startDate: start, phases: E.phasesFromLtbi(r.id), ltbiManual: true }) : null;
      acks = new Set();
      const deadline = sched && sched.ok ? (sched.ltbi ? sched.ltbi.deadlineDate : E.addDays(start, r.deadlineDays - 1)) : null;
      const gated = r.individualize || r.needsArtSpecification; // 需專家確認：守門要求逐項確認後才可排程
      const rxBlocked = rec.alerts.some((a) => a.level === 'danger') || !E.phasesFromLtbiRecommendation(rec, r.id, { courseType: 'new' }).ok;
      const excluded = lastInputs.ctx.activeTbExcluded && lastInputs.ctx.cxrWithinMonth;
      const headId = uid('rx');
      const pill = (d, badge) => h('div.lt-dose', { dataset: { drug: d.drug, doseMg: String(d.doseMg) } }, DosePill({
        drug: d.drug, name: d.name, doseMg: d.doseMg, frequency: d.frequency, mgPerKg: d.mgPerKg, rangeMgPerKg: d.rangeMgPerKg,
        targetMgPerKg: d.targetMgPerKg, maxMg: d.maxMg, tablets: d.tablets && d.tablets.length ? d.tablets : [tabletFallback(d)],
        notes: d.notes, badge: lineNeedsIndividual(d) ? '劑量需個別化' : d.needsCompounding ? '需藥師調劑' : badge,
      }), d.alerts && d.alerts.length ? AlertList(d.alerts) : null);
      const singles = h('div.lt-doses', r.drugs.map((d) => pill(d, d.choice ? '擇一' : null)));
      const fdcPill = r.fdc && r.fdc.tablets ? h('div.lt-dose', { dataset: { drug: r.fdc.product, tablets: String(r.fdc.tablets) } }, DosePill({ drug: fdcName(r.fdc), name: fdcComponents(r.fdc) || r.fdc.label, doseMg: r.fdc.tablets, unit: '顆', frequency: r.frequency, tablets: [`${r.fdc.label} × ${r.fdc.tablets} 顆`], notes: [r.fdc.note] })) : null;
      let options;
      if (fdcPill && r.fdc.product === 'HP-FDC') {
        options = h('div.lt-options',
          h('section.lt-option.is-rec', { 'aria-labelledby': `${headId}-b` },
            h('h4.lt-option-title', { id: `${headId}-b` }, Badge('方案 A', 'primary'), ' 複方（指引建議優先）'), fdcPill),
          h('section.lt-option', { 'aria-labelledby': `${headId}-a` },
            h('h4.lt-option-title', { id: `${headId}-a` }, Badge('方案 B', 'info'), ' 單方合併'), singles));
      } else if (fdcPill) {
        options = h('div.lt-options',
          h('section.lt-option', { 'aria-labelledby': `${headId}-a` },
            h('h4.lt-option-title', { id: `${headId}-a` }, Badge('方案 A', 'info'), ' 單方合併'), singles),
          h('section.lt-option', { 'aria-labelledby': `${headId}-b` },
            h('h4.lt-option-title', { id: `${headId}-b` }, Badge('方案 B', 'info'), ` 二合一複方（${fdcName(r.fdc)}，可替代）`), fdcPill));
      } else {
        options = h('div.stack', singles,
          r.fdc ? Alert({ level: 'info', code: 'FDC', title: `可使用 ${fdcName(r.fdc)}`, detail: r.fdc.note, cite: r.cite }) : null,
          r.altDrug ? h('div.stack', h('p.lt-or-label', h('span', altRef(r.altDrug) ? `替代藥物 ${r.altDrug.drug}：僅供參考（需個別化，不可直接開立或排程）` : '或改用')),
            h('div.lt-doses.lt-ref', { class: altRef(r.altDrug) ? 'is-ref' : '' }, pill(r.altDrug, '擇一'))) : null);
      }
      const gate = gated ? verdict({ tone: r.individualize ? 'danger' : 'warning', headingLevel: 3,
        kicker: r.individualize ? '劑量需個別化' : '需指定 ART 藥物',
        label: r.individualize ? '以下為參考劑量，不可直接開立' : '請先在條件中指定病人使用的 ART 藥物',
        sub: r.individualize ? '請由 TMTC／專家依病人狀況確認劑量後再開立；經專家確認並於下方逐項勾選後，才可排程與匯出。' : '未指定藥物前無法依表 9-1 判定此處方與 ART 的交互作用；指定確切藥物前不可排程或轉換（此前提無法以確認略過）。' }) : null;
      const lft = !!(lastInputs.patient.conditions.chronicLiverDisease || lastInputs.patient.conditions.alcoholism || lastInputs.patient.hiv.positive || lastInputs.patient.pregnant);
      const fu = start && sched && sched.ok ? E.buildFollowUps({ startDate: start, endDate: sched.endDate, ltbiRegimenId: r.id, lftMonthly: lft }) : null;
      const fuTable = fu && fu.ok && fu.events.length ? Disclosure({ summary: `回診與追蹤檢查（${fu.events.length} 項，將一併匯出至行事曆）`, icon: 'calendar' }, h('div.lt-fu', DataTable({
        caption: `回診與追蹤檢查（${fu.events.length} 項）`, rowHeader: 'date',
        columns: [{ key: 'date', label: '日期', render: (e) => fmt.date(e.date) }, { key: 'label', label: '項目' }, { key: 'detail', label: '說明' }, { key: 'cite', label: '出處', render: (e) => h('span.lt-cites', CiteChip(e.cite, e.source)) }],
        rows: fu.events,
      }))) : null;
      const altList = r.alternatives.filter((a) => !(r.altDrug && a.startsWith(`或 ${r.altDrug.name}`)));
      const altNotes = altList.length ? h('ul.lt-notes', altList.map((a) => h('li', a))) : null;

      const timing = start && sched && sched.ok ? h('div.stack',
        facts([
          { k: '開始', v: fmt.date(start) },
          { k: '不中斷時預計完成', v: fmt.date(sched.endDate), sub: `第 ${sched.calendarDays} 天` },
          { k: '完治期限', v: fmt.date(deadline), sub: `第一個實際服藥日起 ${r.deadlineDays} 天內（含當日）`, tone: 'warning', icon: 'calendar' },
          { k: '可容許延遲', v: `${E.diffDays(sched.endDate, deadline)} 天`, sub: '超過期限需重啟治療' },
        ]),
        windowBar({ start, deadline, marks: [{ date: sched.endDate, label: '不中斷時預計完成', kind: 'a' }], label: `${r.id} 完治期限時間窗` })) : waiting('輸入「預計開始治療日」即可換算完成日與完治期限。');

      const section = h('section.card.lt-rx', { 'aria-labelledby': headId },
        h('div.lt-rx-head',
          h('div',
            h('p.lt-kicker', '選定處方'),
            h('h2.lt-rx-title', { id: headId, tabindex: '-1' }, r.id, h('span.lt-rx-name', r.name.replace(/^[^（]*/, ''))),
            h('div.row.lt-rx-badges',
              r.preferred ? Badge('指引建議優先', 'primary', 'shield') : Badge('適用（非優先）', 'info', 'info'),
              r.dot === 'required' ? Badge('必須都治（DOPT）', 'warning', 'people') : Badge('鼓勵都治', 'info', 'people'),
              r.tmtcOnly ? Badge('限 TMTC／約定院所', 'danger', 'warning') : null,
              r.individualize ? Badge('劑量需個別化', 'danger', 'danger') : null,
              r.needsArtSpecification ? Badge('需指定 ART 藥物', 'warning', 'warning') : null,
              r.comedicationCaution ? Badge('併用藥物需評估', 'warning', 'warning') : null,
              excluded ? Badge('已排除活動性結核病', reassuringTone(rxBlocked), 'check') : Badge('尚未確認排除活動性結核病', 'danger', 'danger'))),
          h('div.lt-rx-cites', CiteChip(r.cite, r.source || 'TW'))),
        h('div.print-only', KeyValue([
          ['病人條件', patientSummary()],
          ['指標個案', E.INDEX_DST[lastInputs.ctx.indexDst]],
          ['提醒事項', rec.alerts.length ? h('ul', rec.alerts.map((a) => h('li', `${a.level === 'danger' ? '重要' : a.level === 'warning' ? '注意' : '說明'}：${a.title}${srcNote(a.source, '（', '）')}`))) : '無'],
        ])),
        !excluded ? Alert({ level: 'danger', code: 'EXCLUDE_ACTIVE_TB', title: '開始治療前必須先排除活動性結核病', detail: '請完成症狀詢問、身體檢查與最近 1 個月內胸部 X 光；本處方僅在排除活動性結核病後適用。', cite: { chapter: '第十章', ref: '10.2.2、10.4.4-1' }, source: 'TW' }) : null,
        gate,
        h('h3.lt-sub', r.individualize ? '每次參考劑量（需個別化，不可直接開立）' : '每次劑量與顆數'),
        options, altNotes,
        h('h3.lt-sub', '療程'),
        facts([
          { k: '頻率', v: FREQ[r.frequency] },
          { k: '總劑次', v: `${r.doses} 劑` },
          { k: '療程', v: `${r.months} 個月` },
          { k: '都治', v: r.dotLabel },
        ]),
        timing,
        fuTable,
        r.cautions.length ? [h('h3.lt-sub', '注意事項'), h('ul.lt-cautions', r.cautions.map((c) => h('li', icon('warning'), h('span', c))))] : null,
        disclaimer(),
        limitationsNote(rec.limitations),
        actions(r, start, sched, fu),
        DecisionTrace(rec.trace, { title: '決策邏輯（本次評估觸發的規則）', headingLevel: 4 }));
      mount(rxHost, section);
    }

    /* ───────── 輸出：列印、複製、排入行事曆、.ics ───────── */
    const icsTime = textField({ label: '提醒時間', name: 'icsTime', type: 'time', value: saved.icsTime || '08:00', hint: '每次服藥日的提醒時間' });
    const discreet = toggle({ label: '隱私標題（不顯示疾病與藥名）', name: 'discreet', value: saved.discreet ?? true, hint: '行事曆事件標題固定為「服藥提醒」' });
    const includeFu = toggle({ label: '一併匯出回診與檢查提醒', name: 'includeFollowUps', value: saved.includeFollowUps ?? true, hint: '每月回診、肝功能、心電圖（FQ）等' });
    includeFu.on((v) => appState.update('ltbi', { includeFollowUps: v }));
    watch(icsTime.input, () => appState.update('ltbi', { icsTime: icsTime.value }));
    discreet.on((v) => appState.update('ltbi', { discreet: v }));

    let acks = new Set();
    /* 已有進行中療程（接續／轉換工具曾輸入已服劑次 > 0）：此處只排「全新完整療程」——引擎無法辨識被當成新療程排入的重啟或轉換 */
    const inProgressHost = h('div.lt-inprogress-host');
    function drawInProgress() {
      const lt = appState.get('ltbi') || {};
      const items = [];
      if (Number(lt.resume?.dosesTaken) > 0 && lt.resume?.regimenId) items.push({ tab: 'resume', label: `「中斷與接續」：${lt.resume.regimenId} 已服 ${lt.resume.dosesTaken} 劑` });
      if (Number(lt.switch?.dosesTaken) > 0 && lt.switch?.fromId) items.push({ tab: 'switch', label: `「轉換處方」：${lt.switch.fromId} 已服 ${lt.switch.dosesTaken} 劑` });
      if (!items.length) { mount(inProgressHost); return; }
      mount(inProgressHost, h('div.lt-inprogress', { role: 'note' }, icon('warning'), h('div.stack',
        h('p', h('strong', '此病人可能已有進行中的療程：在這裡排程會建立「全新的完整療程」')),
        h('p.small', '若是中斷後接續、重啟或轉換處方，請改用對應工具排程；否則劑次、完治期限與中斷後之重新評估都不會被正確處理（引擎無法辨識被當成新療程排入的重啟或轉換）。'),
        h('ul.small', items.map((x) => h('li', x.label))),
        h('div.row', items.map((x) => Button(x.tab === 'resume' ? '改用「中斷與接續」' : '改用「轉換處方」', { small: true, icon: 'arrow', onClick: () => shared.openTab && shared.openTab(x.tab) }))))));
    }
    // 處方分頁只排「全新療程」（courseType:'new'）；接續／重啟／轉換由各工具分頁帶入 courseType 與 interruption
    const evalGate = (r) => E.phasesFromLtbiRecommendation(rec, r.id, { courseType: 'new', acknowledgedAlerts: [...acks] });

    function actions(r, start, sched, fu) {
      const id = uid('act');
      const msg = h('div.lt-ics-msg', { role: 'status' });
      const exportHost = h('div.lt-export');
      const gate0 = evalGate(r);
      const codes = !gate0.ok && (gate0.errors || []).some((e) => e.code === 'DANGER_ALERT_UNACKNOWLEDGED') ? (gate0.requiresAcknowledgement || []) : [];
      const activeTb = (gate0.errors || []).some((e) => e.code === 'ACTIVE_TB_NOT_EXCLUDED');
      const titleOf = gateTitleOf(rec, r, gate0);
      const drawExport = () => {
        const gate = evalGate(r);
        if (!gate.ok) {
          const e0 = (gate.errors || [])[0] || {};
          mount(exportHost, gateBlocked(gate, e0.code === 'ACTIVE_TB_NOT_EXCLUDED'
            ? Button('前往「排除活動性結核病」', { small: true, icon: 'arrow', onClick: () => { tabs.select('rx'); fields.excl.focus(); } })
            : e0.code === 'LTBI_ART_UNSPECIFIED' ? Button('前往「抗病毒治療（ART）」欄位', { small: true, icon: 'arrow', onClick: () => { tabs.select('rx'); fields.art.focus(); } }) : null));
          return gate;
        }
        // 守門通過不足以匯出：後置條件（實際服藥日；preScheduleGapPending）只由 buildSchedule 判定
        const post = start ? E.buildSchedule({ startDate: start, phases: [...gate] }) : null;
        if (post && !post.ok) {
          const e1 = (post.errors || [])[0] || {};
          mount(exportHost, h('div.lt-gated', { dataset: { code: e1.code || '' } }, icon('lock'), h('div', h('p', h('strong', '無法排程或匯出')), (post.errors || []).map((x) => h('p.small', x.message)))));
          return { ...gate, ok: false, errors: post.errors };
        }
        mount(exportHost,
          h('div.row', Button('排入行事曆', { icon: 'calendar', variant: 'primary', onClick: () => toSchedule(r, start) })),
          h('div.lt-ics',
            h('p.lt-ics-title', icon('download'), ' 直接下載 .ics（可匯入 Google／Apple／Outlook 行事曆）'),
            formGrid(icsTime, discreet, includeFu),
            Button('下載 .ics 行事曆檔', { icon: 'download', onClick: () => downloadIcs(r, start, sched, fu, msg) }),
            msg));
        return gate;
      };
      drawExport();
      drawInProgress();
      return h('section.lt-actions.no-print', { 'aria-labelledby': id },
        h('h3.lt-sub', { id }, '輸出與排程'),
        inProgressHost,
        h('div.row',
          Button(gated(r) ? '列印參考摘要' : '列印處方摘要', { icon: 'print', onClick: () => printRx() }),
          CopyButton(() => rxText(r, start, sched), { label: '複製為文字', small: false })),
        !activeTb && codes.length ? ackPanel({ codes, titleOf, acked: acks, onChange: () => {
          const g = drawExport();
          ctx.announce(g.ok ? '已完成逐項確認，可排入行事曆或匯出提醒。' : `尚有 ${(g.errors?.[0]?.alertCodes || []).length} 項需確認。`);
        } }) : null,
        exportHost);
    }
    const gated = (r) => r.individualize || r.needsArtSpecification;

    function printRx() {
      root.dataset.print = 'rx';
      const done = () => { delete root.dataset.print; window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      window.print();
      setTimeout(done, 1500);
    }

    function toSchedule(r, start) {
      if (!start) { startField.validate(); startField.focus(); toast('請先輸入預計開始治療日', { tone: 'danger' }); return; }
      const gate = evalGate(r);
      if (!gate.ok) { toast(gate.errors?.[0]?.message || '無法排程', { tone: 'danger' }); return; }
      const post = E.buildSchedule({ startDate: start, phases: [...gate] });
      if (!post.ok) { toast(post.errors?.[0]?.message || '無法排程', { tone: 'danger' }); return; }
      const selection = { courseType: 'new', acknowledgedAlerts: [...(gate.acknowledgedAlerts || [])], dosesAlreadyTaken: 0 };
      appState.set({
        ltbi: { ...(appState.get('ltbi') || {}), regimenId: r.id, startDate: start },
        schedule: { ...(appState.get('schedule') || {}), source: 'ltbi', kind: 'ltbi', regimenId: r.id, regimenName: r.name, startDate: start, ltbiStartDate: start,
          dosesAlreadyTaken: 0, patient: lastInputs.patient, ctx: lastInputs.ctx, selection, phases: [...gate], updatedAt: todayIso() },
      });
      toast(`已將 ${r.id} 排入療程與行事曆`);
      ctx.navigate('/schedule');
    }

    function downloadIcs(r, start, sched, fu, msg) {
      mount(msg);
      if (!start || !sched || !sched.ok) { startField.validate(); startField.focus(); toast('請先輸入有效的預計開始治療日', { tone: 'danger' }); return; }
      const t = icsTime.value || '08:00';
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) { icsTime.setError('時間格式需為 HH:MM'); icsTime.focus(); return; }
      icsTime.setError(null);
      const isDiscreet = !!discreet.value;
      const gate = evalGate(r);
      if (!gate.ok) { mount(msg, Alert({ level: 'danger', code: gate.errors?.[0]?.code, title: '未匯出服藥提醒', detail: (gate.errors || []).map((e) => e.message) })); return; }
      const gsched = E.buildSchedule({ startDate: start, phases: [...gate] }); // 經守門：事件含劑量文字（隱私模式則無）
      const ev = gsched.ok ? E.scheduleToEvents(gsched, { time: t, discreet: isDiscreet, title: 'LTBI 用藥提醒' }) : gsched;
      if (!ev.ok) { // 例：LTBI_SCHEDULE_INVALID（無法於完治期限內完成）→ 不匯出提醒並說明原因
        mount(msg, Alert({ level: 'danger', code: ev.errors?.[0]?.code, title: '未匯出服藥提醒', detail: (ev.errors || []).map((e) => e.message) }));
        ctx.announce(`未匯出服藥提醒：${(ev.errors || []).map((e) => e.message).join('；')}`, { assertive: true });
        return;
      }
      const fuEv = includeFu.value && fu && fu.ok ? E.followUpsToEvents(fu, { discreet: isDiscreet, time: t }) : null;
      const events = [...ev.events, ...(fuEv && fuEv.ok ? fuEv.events : [])];
      const ics = E.buildIcs({ events, discreet: isDiscreet, calendarName: isDiscreet ? undefined : `LTBI ${r.id} 用藥與回診提醒` });
      if (!ics.ok) { mount(msg, Alert({ level: 'danger', title: '無法產生 .ics 檔', detail: (ics.errors || []).map((e) => e.message) })); return; }
      downloadFile(isDiscreet ? ics.filename : `ltbi-${r.id}.ics`, ics.ics, 'text/calendar');
      const n = fuEv && fuEv.ok ? fuEv.events.length : 0;
      mount(msg, Alert({ level: 'success', title: `已下載 .ics：${gsched.totalPlannedDoses} 次服藥提醒${n ? `、${n} 項回診／檢查` : ''}`, detail: isDiscreet ? '已使用隱私標題，事件不含疾病與藥名。' : '' }));
    }

    function patientSummary() {
      const p = lastInputs.patient; const c = lastInputs.ctx;
      const ageTxt = p.ageMonths != null ? `${p.ageMonths} 個月` : `${p.ageYears} 歲`;
      return [`年齡 ${ageTxt}`, `體重 ${p.weightKg} kg`, p.pregnant && '懷孕', p.breastfeeding && '哺乳',
        p.hiv.positive && `HIV（ART：${E.ART_LABEL[p.hiv.art] || p.hiv.art}）`, p.conditions.chronicLiverDisease && '慢性肝病',
        p.conditions.alcoholism && '酒癮', p.renal !== 'normal' && RENAL.find((x) => x.value === p.renal)?.label,
        ...E.comedications(p, c).map((m) => `併用 ${m.label}`), c.tnfBlocker && '即將使用 TNF-α 阻斷劑'].filter(Boolean).join('、');
    }

    function rxText(r, start, sched) {
      const c = lastInputs.ctx;
      const lines = [
        `【潛伏結核感染處方摘要】${r.id}`,
        `條件：${patientSummary()}；指標個案：${E.INDEX_DST[c.indexDst]}`,
        `處方：${r.name}`,
        '每次劑量：',
        ...r.drugs.map((d) => `  - ${doseText(d)} ${FREQ[d.frequency] || d.frequency}`),
        r.individualize ? '  ［以上劑量需個別化，不可直接開立；請由 TMTC／專家確認］' : null,
        r.fdc && r.fdc.tablets ? `  - 或 ${fdcText(r.fdc)}${r.fdc.product === 'HP-FDC' ? '（建議優先）' : ''}` : null,
        r.altDrug ? `  - 或 ${doseText(r.altDrug)}` : null,
        `頻率：${FREQ[r.frequency]}；總劑次 ${r.doses} 劑；療程 ${r.months} 個月；${r.dotLabel}`,
        start && sched && sched.ok ? `開始 ${start}；不中斷預計完成 ${sched.endDate}；完治期限 ${sched.ltbi ? sched.ltbi.deadlineDate : E.addDays(start, r.deadlineDays - 1)}（${r.deadlineDays} 天內）` : `完治期限：第一個實際服藥日起 ${r.deadlineDays} 天內`,
        ...r.cautions.map((x) => `注意：${x}`),
        ...rec.alerts.map((a) => `提醒（${a.level === 'danger' ? '重要' : a.level === 'warning' ? '注意' : '說明'}）：${a.title}${srcNote(a.source, '［', '］')}`),
        ...rec.adjuncts.map((a) => `可考慮併用：${a.name}（${a.reasons.join('；')}）`),
        `出處：《結核病診治指引》第七版 ${r.cite.chapter} ${r.cite.ref}`,
        '本摘要為臨床決策輔助，開立前請依臨床判斷確認。',
      ];
      return lines.filter(Boolean).join('\n');
    }

    /* ───────── 事件 ───────── */
    let timer = null;
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => recompute(false), 220); };
    cleanups.push(() => clearTimeout(timer));
    allFields.forEach((f) => watch(f.el, schedule));
    watch(startField.input, () => { if (startField.input.value) startField.setError(null); persist(); if (rec && rec.ok) { renderCompare(); renderRx(); } });

    function resetForm() {
      Object.entries({ ageUnit: 'y', age: null, ageMonths: null, weight: null, sex: 'U', pregnant: false, breastfeeding: false, hiv: false, art: 'none', hivPoor: false, liver: [], renal: 'normal', comed: [], interacting: false, tnf: false, dst: 'unknown', fqAlt: false, excl: [] })
        .forEach(([k, v]) => { fields[k].value = v; fields[k].setError?.(null); });
      selected = null; userPicked = false;
      recompute(false);
      age.focus();
      ctx.announce('已重設條件');
    }

    /* ───────── 版面：三個分頁 ───────── */
    const rxTab = h('div.lt-pane.lt-pane-rx', formCard, h('div.stack-lg.lt-results', compareCard, rxHost));
    const tabs = Tabs({
      label: 'LTBI 功能',
      selected: saved.tab || 'rx',
      tabs: [
        { id: 'rx', label: '處方建議', content: rxTab },
        { id: 'resume', label: '中斷與接續', content: () => resumeTool({ ctx, shared, cleanups }) },
        { id: 'switch', label: '轉換處方', content: () => switchTool({ ctx, shared, cleanups }) },
      ],
      onChange: (id) => { appState.update('ltbi', { tab: id }); if (id === 'rx') drawInProgress(); },
    });
    shared.openTab = (id) => { tabs.select(id); const head = root.querySelector('.tab-panel:not([hidden]) .card-title, .tab-panel:not([hidden]) h2'); if (head) { head.setAttribute('tabindex', '-1'); head.focus(); } };
    shared.openSwitch = (pf) => {
      appState.update('ltbi', { switch: { ...((appState.get('ltbi') || {}).switch || {}), fromId: pf.fromId, dosesTaken: pf.dosesTaken, toId: pf.toId, lastDoseDate: pf.lastDoseDate || '', switchStart: pf.resumeDate || '', indexResistantToOriginal: false } });
      tabs.select('switch');
      if (shared.switchApi) shared.switchApi.prefill(pf);
      const head = root.querySelector('.tab-panel:not([hidden]) .card-title');
      if (head) { head.setAttribute('tabindex', '-1'); head.focus(); }
      ctx.announce(`已開啟轉換處方：${pf.fromId} → ${pf.toId}，已帶入已服 ${pf.dosesTaken} 劑。`);
    };
    const root = h('div.lt', tabs.el);
    container.append(root);
    syncVisibility();
    recompute(false);
    return () => cleanups.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  },
};
