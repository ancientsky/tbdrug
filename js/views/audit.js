// 處方審核（#/audit）：供公衛護理師／個管師比對醫師處方與《結核病診治指引》第七版建議。
// 判定、發現與決策邏輯一律來自 js/engine 的 auditTbPrescription / auditLtbiPrescription；本檔只負責輸入、驗證與呈現。
import {
  h, uid, icon, mount, fmt, Card, Alert, Button, CopyButton, PrintButton, ReportButton, Disclosure, EmptyState, KeyValue, confirmDialog, toast,
  createStore, numberField, selectField, checkboxGroup, segmented, toggle, formGrid, formSection,
} from '../ui/index.js';
import { auditTbPrescription, auditLtbiPrescription, recommendTbRegimen, normalizeRxItems, LTBI_REGIMENS, DRUGS, HISTORIES, SITES, INDEX_DST } from '../engine/index.js';
import {
  EXAMPLES, HISTORY_OPTIONS, SITE_OPTIONS, INDEX_DST_OPTIONS, LTBI_OPTIONS, DST_OPTIONS, RENAL_OPTIONS, ART_OPTIONS, CONDITION_OPTIONS,
  INTOLERANT_OPTIONS, MOLECULAR_OPTIONS, MOLECULAR_RECENT_OPTIONS, freqLabel, dailyFactor,
} from './audit/catalog.js';
import { RowEditor, rowToItem } from './audit/rows.js';
import {
  VerdictBanner, verdictText, FindingsSection, ComparisonTable, ExpectedSummary, OtherAlerts, Trace, summaryText, rxLine, DISCLAIMER, GROUPS,
} from './audit/report.js';

/* 本機保存（僅臨床條件與處方內容，不含任何個人識別資料）；clearAllData() 會一併清除。 */
const DEFAULTS = {
  initialized: false,
  mode: 'tb',
  patient: { age: null, ageUnit: 'y', weightKg: null, sex: 'U', pregnant: false, breastfeeding: false, renal: 'unknown', hiv: 'neg', art: 'none', conditions: [] },
  disease: {
    history: 'new', site: 'pulmonary', cavitaryOrExtensive: false, dstInh: 'U', dstRmp: 'U', dstEmb: 'U', dstPza: 'U',
    rmpMolecular: 'not_done', rmpMolecularRecent: 'not_done', hrIdentifiedAfterStart: false, hrHighRisk: false, intolerant: [], severe: false, month2CulturePositive: false, pzaFullIntensive: true,
  },
  tbRx: { rows: [{ code: '', qty: null, strength: null, freq: 'daily' }], phaseId: '', month: null, planned: null, pyridoxine: 'unknown', poorResponse: false, addedDrugs: [] },
  ltbi: { indexDst: 'unknown', activeTbExcluded: false, cxrWithinMonth: false, interactingDrugs: false, tnfBlocker: false, hivPoorControl: false, fqAlternative: false },
  ltbiRx: { rows: [{ code: '', qty: null, strength: null, freq: 'weekly' }], regimenId: '3HP', plannedDoses: null, dot: 'unknown', pyridoxine: 'unknown' },
};
const store = createStore(DEFAULTS, { persistKey: 'audit:v1' });

const MODES = [{ value: 'tb', label: '活動性結核病處方' }, { value: 'ltbi', label: '潛伏結核感染處方' }];
const TRI = [{ value: 'yes', label: '有' }, { value: 'no', label: '沒有' }, { value: 'unknown', label: '不清楚' }];
const triBool = (v) => (v === 'yes' ? true : v === 'no' ? false : undefined);
const labelOf = (options, v) => options.find((o) => String(o.value) === String(v))?.label ?? v;
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const PICK = (obj, keys) => Object.fromEntries(keys.filter((k) => obj && obj[k] !== undefined && obj[k] !== null).map((k) => [k, obj[k]]));

/** 從共用 appState（其他頁面留下的病人／疾病條件）帶入；只接受 engine 認得的欄位與值。 */
function prefillFromShared(shared) {
  const sp = shared.get('patient') || {}; const sd = shared.get('disease') || {}; const sl = shared.get('ltbi') || {};
  const out = { patient: {}, disease: {}, ltbi: {} };
  const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  if (num(sp.weightKg)) out.patient.weightKg = sp.weightKg;
  if (num(sp.ageYears) != null) { out.patient.age = sp.ageYears; out.patient.ageUnit = 'y'; } else if (num(sp.ageMonths) != null) { out.patient.age = sp.ageMonths; out.patient.ageUnit = 'm'; }
  if (sp.sex === 'F' || sp.sex === 'M') out.patient.sex = sp.sex;
  if (typeof sp.pregnant === 'boolean') out.patient.pregnant = sp.pregnant;
  if (typeof sp.breastfeeding === 'boolean') out.patient.breastfeeding = sp.breastfeeding;
  if (RENAL_OPTIONS.some((o) => o.value === sp.renal)) out.patient.renal = sp.renal;
  if (sp.hiv && typeof sp.hiv === 'object') { out.patient.hiv = sp.hiv.positive ? 'pos' : 'neg'; if (ART_OPTIONS.some((o) => o.value === sp.hiv.art)) out.patient.art = sp.hiv.art; }
  if (sp.conditions && typeof sp.conditions === 'object') out.patient.conditions = CONDITION_OPTIONS.map((o) => o.value).filter((k) => sp.conditions[k] === true);
  if (HISTORIES[sd.history]) out.disease.history = sd.history;
  if (SITES[sd.site]) out.disease.site = sd.site;
  if (typeof sd.cavitaryOrExtensive === 'boolean') out.disease.cavitaryOrExtensive = sd.cavitaryOrExtensive;
  if (sd.dst && typeof sd.dst === 'object') for (const [k, f] of [['inh', 'dstInh'], ['rmp', 'dstRmp'], ['emb', 'dstEmb'], ['pza', 'dstPza']]) if (['S', 'R', 'U'].includes(sd.dst[k])) out.disease[f] = sd.dst[k];
  if (MOLECULAR_OPTIONS.some((o) => o.value === sd.rmpMolecular)) out.disease.rmpMolecular = sd.rmpMolecular;
  if (Array.isArray(sd.intolerant)) out.disease.intolerant = sd.intolerant.filter((x) => INTOLERANT_OPTIONS.some((o) => o.value === x));
  if (INDEX_DST[sl.indexDst]) out.ltbi.indexDst = sl.indexDst;
  for (const k of ['activeTbExcluded', 'cxrWithinMonth', 'interactingDrugs', 'tnfBlocker', 'hivPoorControl']) if (typeof sl[k] === 'boolean') out.ltbi[k] = sl[k];
  const used = Object.keys(out.patient).length + Object.keys(out.disease).length + Object.keys(out.ltbi).length;
  return used ? out : null;
}

export default {
  title: '處方審核',
  lead: '把醫師開立的處方逐項輸入，與指引第七版的建議劑量、頻率、複方顆數與療程比對，找出需要與醫師討論的地方。',
  render(container, ctx) {
    const cleanups = [];
    /* 播報（去抖動；同樣內容不重複播報） */
    let sayTimer = null; let lastSaid = '';
    const say = (msg, { assertive = false } = {}) => ctx.announce(msg, { assertive });
    const sayResult = (msg) => { clearTimeout(sayTimer); sayTimer = setTimeout(() => { if (msg !== lastSaid) { lastSaid = msg; say(msg); } }, 900); };
    cleanups.push(() => clearTimeout(sayTimer));

    let prefilled = false;
    if (!store.get('initialized')) {
      const pre = prefillFromShared(ctx.state);
      const s = store.get();
      store.set({
        initialized: true,
        patient: { ...s.patient, ...(pre?.patient || {}) }, disease: { ...s.disease, ...(pre?.disease || {}) }, ltbi: { ...s.ltbi, ...(pre?.ltbi || {}) },
      });
      prefilled = !!pre;
    }

    const root = h('div.au');
    const formHost = h('div.au-form-host');
    container.append(root);

    let view = null; // 目前表單與結果之實例
    const onReset = () => {
      store.reset(); store.set({ initialized: true });
      build({ focus: 'mode' });
      toast('已重設處方審核'); say('已重設處方審核，請重新輸入');
    };
    function build({ focus } = {}) {
      if (view) view.destroy();
      view = buildView({ say, sayResult, prefilled, onReset });
      prefilled = false;
      mount(formHost, view.el);
      if (focus === 'mode') view.focusMode();
    }

    const examples = h('ul.au-examples', EXAMPLES.map((ex) => h('li', h('button.au-example', {
      type: 'button', class: `tone-${ex.tone}`, title: ex.desc,
      onclick: () => {
        const base = JSON.parse(JSON.stringify(DEFAULTS));
        const st = ex.state;
        store.set({
          ...base, initialized: true, mode: st.mode,
          patient: { ...base.patient, ...st.patient },
          disease: { ...base.disease, ...(st.disease || {}) },
          tbRx: { ...base.tbRx, ...(st.tbRx || {}) },
          ltbi: { ...base.ltbi, ...(st.ltbi || {}) },
          ltbiRx: { ...base.ltbiRx, ...(st.ltbiRx || {}) },
        });
        build();
        view.runNow({ touched: true });
        toast(`已載入練習範例：${ex.label}`, { tone: 'info' });
        say(`已載入練習範例：${ex.label}。${ex.desc}`);
      },
    }, icon(ex.tone === 'success' ? 'success' : ex.tone === 'warning' ? 'warning' : 'danger'), h('span', ex.label)))));

    root.append(
      Alert({ level: 'info', title: '這是輔助比對工具，不是最終判定', detail: DISCLAIMER }),
      Card({ title: '練習範例（訓練用，非真實個案）', icon: 'learn', tone: 'sunken', class: 'au-examples-card no-print', subtitle: '點選即載入一組處方並立即審核，可用來熟悉各種常見的處方問題。' }, examples),
      formHost);
    build();

    cleanups.push(() => view && view.destroy());
    return () => cleanups.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  },
};

/* ═════════════════════ 表單＋結果 ═════════════════════ */
function buildView({ say, sayResult, prefilled, onReset }) {
  const s = JSON.parse(JSON.stringify(store.get()));
  const offs = [];
  let timer = null;

  /* ───────── 審核類型 ───────── */
  const mode = segmented({ label: '審核類型', name: 'au-mode', options: MODES, value: s.mode, hint: '活動性結核病治療處方，或潛伏結核感染（LTBI）預防性治療處方。' });

  /* ───────── 病人條件 ───────── */
  const P = {
    age: numberField({ label: '年齡', name: 'age', value: s.patient.age, required: true, hint: '未滿 2 歲的幼兒可改選「個月」輸入月齡' }),
    ageUnit: segmented({ label: '年齡單位', name: 'ageUnit', options: [{ value: 'y', label: '歲' }, { value: 'm', label: '個月' }], value: s.patient.ageUnit }),
    weightKg: numberField({ label: '體重', name: 'weightKg', unit: 'kg', min: 1, max: 300, required: true, value: s.patient.weightKg, hint: '請用處方開立時的體重；劑量依體重判斷' }),
    sex: segmented({ label: '性別', name: 'sex', options: [{ value: 'F', label: '女' }, { value: 'M', label: '男' }, { value: 'U', label: '不清楚' }], value: s.patient.sex }),
    pregnant: toggle({ label: '目前懷孕', name: 'pregnant', value: s.patient.pregnant, hint: '懷孕時部分藥物（如注射用 aminoglycoside）不可使用' }),
    breastfeeding: toggle({ label: '哺乳中', name: 'breastfeeding', value: s.patient.breastfeeding }),
    renal: selectField({ label: '腎功能', name: 'renal', options: RENAL_OPTIONS, value: s.patient.renal, hint: 'CCr < 30 mL/min 或透析時，EMB、PZA 等需改為每週 3 次。不清楚請選「不清楚」，審核會提醒確認腎功能。' }),
    hiv: segmented({ label: 'HIV 感染', name: 'hiv', options: [{ value: 'neg', label: '未感染或不清楚' }, { value: 'pos', label: 'HIV 感染者' }], value: s.patient.hiv }),
    art: selectField({ label: '抗愛滋病毒藥物', name: 'art', options: ART_OPTIONS, value: s.patient.art, hint: '請盡量選擇實際藥名；只知道類別時審核結果會提醒確認。使用增強型蛋白酶抑制劑時 rifampicin 需改用 rifabutin' }),
    conditions: checkboxGroup({ label: '共病與用藥狀況（可複選，沒有則不勾）', name: 'conditions', options: CONDITION_OPTIONS, value: s.patient.conditions }),
  };
  const ageRow = h('div.au-age', P.age.el, P.ageUnit.el);
  const artClassNote = h('p.au-art-note', { hidden: true }, icon('warning'), '只選了藥物類別：含 rifamycin 的處方需知道實際藥名才能判定，請盡量向醫師或病歷確認後改選具體藥名。');
  P.art.el.append(artClassNote);
  /* 體重明顯超出年齡別範圍時，引擎要求確認（NEEDS_CONFIRMATION）：預設不勾，年齡或體重變更即重設 */
  const weightConfirm = checkboxGroup({ label: '體重確認', name: 'weightConfirmed', options: [{ value: 'yes', label: '體重已確認（已核對處方單，此體重正確）' }], value: [] });
  const weightConfirmMsg = h('p.au-wc-msg', { id: 'au-wc-msg' });
  const weightConfirmWrap = h('div.au-wc', { hidden: true }, weightConfirmMsg, weightConfirm.el);
  weightConfirm.el.setAttribute('aria-describedby', 'au-wc-msg');
  let needsWeightConfirm = false;

  /* ───────── 結核病：疾病資料 ───────── */
  const D = {
    history: selectField({ label: '結核病治療史', name: 'history', options: HISTORY_OPTIONS, value: s.disease.history, hint: '新病人＝過去未曾治療或治療未滿 1 個月' }),
    site: selectField({ label: '結核病部位', name: 'site', options: SITE_OPTIONS, value: s.disease.site }),
    cavitaryOrExtensive: toggle({ label: '胸部 X 光有開洞或廣泛病灶', name: 'cavitaryOrExtensive', value: s.disease.cavitaryOrExtensive }),
    dstInh: selectField({ label: 'INH 藥敏', name: 'dstInh', options: DST_OPTIONS, value: s.disease.dstInh }),
    dstRmp: selectField({ label: 'RMP 藥敏', name: 'dstRmp', options: DST_OPTIONS, value: s.disease.dstRmp }),
    dstEmb: selectField({ label: 'EMB 藥敏', name: 'dstEmb', options: DST_OPTIONS, value: s.disease.dstEmb }),
    dstPza: selectField({ label: 'PZA 藥敏', name: 'dstPza', options: DST_OPTIONS, value: s.disease.dstPza }),
    rmpMolecular: selectField({ label: 'RMP 抗藥基因快速檢測', name: 'rmpMolecular', options: MOLECULAR_OPTIONS, value: s.disease.rmpMolecular }),
    hrIdentifiedAfterStart: toggle({ label: '治療開始後才得知 INH 抗藥', name: 'hrIdentifiedAfterStart', value: s.disease.hrIdentifiedAfterStart }),
    hrHighRisk: toggle({ label: '醫師評估續發 RMP 抗藥風險高', name: 'hrHighRisk', value: s.disease.hrHighRisk, hint: '如病灶廣泛、治療反應不佳等' }),
    rmpMolecularRecent: selectField({ label: '最新痰檢體的 RMP 抗藥基因快速檢測', name: 'rmpMolecularRecent', options: MOLECULAR_RECENT_OPTIONS, value: s.disease.rmpMolecularRecent, hint: 'INH 抗藥時，加入 levofloxacin 前需排除 RMP 抗藥；治療中才得知 INH 抗藥者須以最新檢體檢測，治療前的結果不能取代' }),
    intolerant: checkboxGroup({ label: '因不良反應已無法使用的藥物（沒有則不勾）', name: 'intolerant', options: INTOLERANT_OPTIONS, value: s.disease.intolerant }),
    severe: toggle({ label: '兒童：醫師判定為嚴重肺外結核', name: 'severe', value: s.disease.severe }),
    month2CulturePositive: toggle({ label: '治療滿 2 個月痰培養仍陽性', name: 'month2CulturePositive', value: s.disease.month2CulturePositive }),
    pzaFullIntensive: toggle({ label: '加強期全程使用 PZA', name: 'pzaFullIntensive', value: s.disease.pzaFullIntensive, hint: '若加強期未全程使用 PZA，總療程需延長' }),
  };

  /* ───────── 結核病：處方情境 ───────── */
  const X = {
    phaseId: selectField({ label: '處方屬於哪個治療階段', name: 'phaseId', required: true, options: [{ value: '', label: '請選擇治療階段' }], value: '', hint: '必選。可直接選階段、選「依治療月份判斷」並填月份，或選「不清楚」（將以第一階段審核並在結果中註明）' }),
    month: numberField({ label: '目前是治療第幾個月', name: 'month', integer: true, value: s.tbRx.month, hint: '例如開始治療後第 3 個月填 3；不清楚可留空' }),
    planned: numberField({ label: '醫師預計總療程', name: 'planned', unit: '個月', value: s.tbRx.planned, hint: '未填時不會檢核療程長度' }),
    injectableMonths: numberField({ label: '針劑預計使用月數', name: 'injectableMonths', unit: '個月', value: s.tbRx.injectableMonths, hint: '用於檢核針劑累積總劑量（不超過 120 g）；不清楚可留空' }),
    pyridoxine: segmented({ label: '是否併用 pyridoxine（維生素 B6）', name: 'pyridoxine', options: TRI, value: s.tbRx.pyridoxine, hint: '選「沒有」時才會檢核是否應併用' }),
    poorResponse: toggle({ label: '因治療反應不佳而調整處方', name: 'poorResponse', value: s.tbRx.poorResponse }),
    addedDrugs: checkboxGroup({ label: '這次新加入的藥物', name: 'addedDrugs', options: Object.keys(DRUGS).filter((c) => c !== 'RPT').map((c) => ({ value: c, label: c })), value: s.tbRx.addedDrugs }),
  };
  let wantPhase = s.tbRx.phaseId || '';

  /* ───────── LTBI：接觸者情境與處方 ───────── */
  const C = {
    indexDst: selectField({ label: '指標個案（傳染源）藥敏', name: 'indexDst', options: INDEX_DST_OPTIONS, value: s.ltbi.indexDst }),
    activeTbExcluded: toggle({ label: '已評估並排除活動性結核病', name: 'activeTbExcluded', value: s.ltbi.activeTbExcluded, hint: '症狀詢問與身體檢查' }),
    cxrWithinMonth: toggle({ label: '最近 1 個月內已照胸部 X 光', name: 'cxrWithinMonth', value: s.ltbi.cxrWithinMonth }),
    interactingDrugs: toggle({ label: '併用易與 rifamycin 交互作用的藥物', name: 'interactingDrugs', value: s.ltbi.interactingDrugs, hint: '如 warfarin、methadone、phenytoin' }),
    tnfBlocker: toggle({ label: '準備使用 TNF-α 阻斷劑', name: 'tnfBlocker', value: s.ltbi.tnfBlocker }),
    hivPoorControl: toggle({ label: 'HIV 病毒量控制不佳或免疫不全', name: 'hivPoorControl', value: s.ltbi.hivPoorControl }),
    fqAlternative: toggle({ label: '無法耐受 6H／9H 或 4R', name: 'fqAlternative', value: s.ltbi.fqAlternative, hint: '僅適用於 INH 或 RMP 抗藥指標個案之接觸者' }),
  };
  const L = {
    regimenId: selectField({ label: '醫師開立的 LTBI 處方', name: 'regimenId', options: LTBI_OPTIONS, value: s.ltbiRx.regimenId }),
    courseType: selectField({ label: '療程類型', name: 'courseType', required: true, value: s.ltbiRx.courseType || '', hint: '必選。用來判斷預計劑次應為完整療程或剩餘劑次',
      options: [{ value: '', label: '請選擇療程類型' }, { value: 'new', label: '新療程（從第 1 劑開始）' }, { value: 'resume', label: '接續原處方（中斷後繼續）' }, { value: 'switch', label: '由其他 LTBI 處方轉換' }, { value: 'restart', label: '重新開始完整療程' }, { value: '__unknown', label: '不清楚（劑次只能部分檢核）' }] }),
    dosesAlreadyTaken: numberField({ label: '原處方已服劑次', name: 'dosesAlreadyTaken', unit: '劑', integer: true, value: s.ltbiRx.dosesAlreadyTaken, hint: '接續時填寫，用來計算剩餘劑次' }),
    switchFrom: selectField({ label: '原本的 LTBI 處方', name: 'switchFrom', options: LTBI_OPTIONS, value: s.ltbiRx.switchFrom || '6H' }),
    switchDoses: numberField({ label: '原處方已服劑次', name: 'switchDoses', unit: '劑', integer: true, value: s.ltbiRx.switchDoses, hint: '轉換處方時填寫，依指引按比例換算剩餘劑次' }),
    switchResistant: toggle({ label: '因指標個案對原處方藥物抗藥而轉換', name: 'switchResistant', value: !!s.ltbiRx.switchResistant, hint: '此時新處方須服完整療程' }),
    plannedDoses: numberField({ label: '預計總劑次', name: 'plannedDoses', unit: '劑', integer: true, value: s.ltbiRx.plannedDoses, hint: '不清楚可留空' }),
    pyridoxine: segmented({ label: '是否併用 pyridoxine（維生素 B6）', name: 'ltbiPyridoxine', options: TRI, value: s.ltbiRx.pyridoxine || 'unknown', hint: '選「沒有」時才會檢核是否應併用' }),
    dot: segmented({ label: '是否加入都治（DOPT）', name: 'dot', options: [{ value: 'yes', label: '是' }, { value: 'no', label: '否' }, { value: 'unknown', label: '不清楚' }], value: s.ltbiRx.dot }),
  };

  /* ───────── 處方列 ───────── */
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 280); };
  const getWeight = () => { const w = P.weightKg.value; return typeof w === 'number' && w > 0 ? w : null; };
  const tbRows = RowEditor({ rows: s.tbRx.rows, mode: 'tb', getWeight, defaultFreq: () => 'daily', onChange: () => { totals(); schedule(); }, say });
  const ltbiRows = RowEditor({
    rows: s.ltbiRx.rows, mode: 'ltbi', getWeight,
    defaultFreq: () => LTBI_REGIMENS[L.regimenId.value]?.frequency || 'daily',
    onChange: () => { totals(); schedule(); }, say,
  });
  const totalsTb = h('div.au-totals'); const totalsLtbi = h('div.au-totals');

  /* ───────── 版面 ───────── */
  const resetBtn = Button('重設', { icon: 'trash', small: true, variant: 'ghost', onClick: async () => {
    if (!(await confirmDialog({ title: '重設處方審核', message: '將清除本頁已輸入的病人條件與處方（僅限處方審核），無法復原。', confirmLabel: '重設', danger: true }))) return;
    onReset();
  } });
  const goBtn = Button('查看審核結果', { variant: 'primary', icon: 'arrow', onClick: () => { runNow({ touched: true }); focusResult(); } });

  const prefillNote = prefilled ? Alert({ level: 'info', title: '已帶入其他頁面輸入的病人條件', detail: '病人條件取自您在本裝置其他頁面（如「結核病處方」）輸入的資料；請確認與處方單一致。' }) : null;

  const hrWrap = h('div.au-hr.stack', h('p.au-hr-title', icon('info'), 'INH 抗藥：補充資料'), D.hrIdentifiedAfterStart.el, D.hrHighRisk.el, formGrid(D.rmpMolecularRecent));
  const tbDisease = formSection('2. 疾病資料',
    formGrid(D.history, D.site), D.cavitaryOrExtensive,
    h('fieldset.form-section.au-sub', h('legend', '藥物感受性試驗（藥敏）結果'), h('p.field-hint', '尚未有結果請選「不清楚／未驗」'),
      h('div.au-grid-4', D.dstInh.el, D.dstRmp.el, D.dstEmb.el, D.dstPza.el), formGrid(D.rmpMolecular), hrWrap),
    D.intolerant,
    Disclosure({ summary: '進階條件（選填）', icon: 'more' }, h('div.stack', D.severe.el, D.month2CulturePositive.el, D.pzaFullIntensive.el)));
  const resumeWrap = h('div.au-course', formGrid(L.dosesAlreadyTaken));
  const switchWrap = h('div.au-course', formGrid(L.switchFrom, L.switchDoses), L.switchResistant.el);
  const ltbiContext = formSection('2. 接觸者與檢查',
    formGrid(C.indexDst),
    h('div.au-toggles', C.activeTbExcluded.el, C.cxrWithinMonth.el),
    Disclosure({ summary: '其他情況（選填）', icon: 'more' }, h('div.stack', C.interactingDrugs.el, C.tnfBlocker.el, C.hivPoorControl.el, C.fqAlternative.el)));

  const addedWrap = h('div.au-added', X.addedDrugs.el);
  const injWrap = h('div.au-inj', formGrid(X.injectableMonths));
  const tbRx = formSection('3. 醫師處方',
    h('fieldset.form-section.au-sub', h('legend', '處方藥品（每列一項）'), tbRows.el, totalsTb),
    formGrid(X.phaseId, X.month, X.planned), injWrap, X.pyridoxine,
    Disclosure({ summary: '治療反應不佳時的調整（選填）', icon: 'more' }, h('div.stack', X.poorResponse.el, addedWrap)));
  const ltbiRx = formSection('3. 醫師處方',
    formGrid(L.regimenId, L.courseType),
    resumeWrap, switchWrap,
    h('fieldset.form-section.au-sub', h('legend', '處方藥品（每列一項）'), ltbiRows.el, totalsLtbi),
    formGrid(L.plannedDoses), L.pyridoxine, L.dot);

  const patientSec = formSection('1. 病人條件',
    h('div.form-grid', ageRow, P.weightKg.el), weightConfirmWrap, P.sex,
    h('div.au-toggles', P.pregnant.el, P.breastfeeding.el),
    formGrid(P.renal), P.hiv, h('div.au-art', formGrid(P.art)),
    Disclosure({ summary: '共病與用藥狀況（選填）', icon: 'more' }, P.conditions.el));

  const formCard = Card({ title: '審核輸入', icon: 'audit', class: 'au-form-card no-print', subtitle: '依處方單逐項輸入；可只填已知資料，「不清楚」的項目會以指引預設情境審核。', actions: [resetBtn] },
    h('div.stack-lg', mode.el, prefillNote, patientSec, tbDisease, ltbiContext, tbRx, ltbiRx, h('div.au-go', goBtn)));

  const resultBody = h('div.au-result-body', { 'aria-busy': 'false' });
  let summary = '';
  const copyBtn = CopyButton(() => summary || '尚無審核結果', { label: '複製摘要' });
  const printBtn = PrintButton({ label: '列印審核報告' });
  let lastRes = null;
  /** 問題回報：當下的輸入（可重現）、審核結果與觸發的規則。 */
  const reportBtn = ReportButton(() => {
    const tb = isMode('tb'); const res = lastRes;
    return {
      page: `處方審核（${tb ? '結核病' : '潛伏結核感染'}）`, path: '/audit',
      headline: res ? res.verdictLabel : '尚無審核結果',
      inputs: { mode: mode.value, patient: patientInput(), ...(tb ? { disease: diseaseInput() } : { ltbi: ltbiCtx() }), rx: rxInput().rx },
      summary: summary || [...resultBody.querySelectorAll('.alert-title, .alert-detail, li')].map((n) => n.textContent.trim()).filter(Boolean).join('\n') || '尚無審核結果',
      ruleIds: [...(res?.trace || []).map((t) => t.ruleId), ...(res?.findings || []).map((f) => f.ruleId).filter(Boolean)],
      };
  });
  const resultCard = Card({ title: '審核結果', icon: 'audit', class: 'au-result-card', actions: [copyBtn, printBtn, reportBtn] }, resultBody);
  const resultHeading = resultCard.querySelector('h2'); resultHeading.tabIndex = -1; resultHeading.id = 'au-result-h';
  function focusResult() { resultCard.scrollIntoView({ block: 'start' }); resultHeading.focus({ preventScroll: true }); }

  const el = h('div.split.au-split', h('div.stack', formCard), h('div.stack', resultCard));

  /* ───────── 讀取輸入 → engine 參數 ───────── */
  const isMode = (m) => mode.value === m;
  function patientInput() {
    const age = P.age.value; const p = {};
    if (age != null) { if (P.ageUnit.value === 'm') p.ageMonths = age; else p.ageYears = age; }
    if (P.weightKg.value != null) p.weightKg = P.weightKg.value;
    if (weightConfirm.value.includes('yes')) p.weightConfirmed = true;
    if (P.sex.value === 'F' || P.sex.value === 'M') p.sex = P.sex.value;
    if (P.sex.value !== 'M') { if (P.pregnant.value) p.pregnant = true; if (P.breastfeeding.value) p.breastfeeding = true; }
    p.renal = P.renal.value || 'normal';
    if (P.hiv.value === 'pos') p.hiv = { positive: true, art: P.art.value || 'none' };
    const cond = P.conditions.value; if (cond.length) p.conditions = Object.fromEntries(cond.map((c) => [c, true]));
    return p;
  }
  function diseaseInput() {
    const d = { history: D.history.value, site: D.site.value };
    if (D.cavitaryOrExtensive.value) d.cavitaryOrExtensive = true;
    const dst = PICK({ inh: D.dstInh.value, rmp: D.dstRmp.value, emb: D.dstEmb.value, pza: D.dstPza.value }, ['inh', 'rmp', 'emb', 'pza']);
    if (Object.values(dst).some((v) => v !== 'U')) d.dst = dst;
    if (D.rmpMolecular.value !== 'not_done') d.rmpMolecular = D.rmpMolecular.value;
    if (D.dstInh.value === 'R') {
      if (D.hrIdentifiedAfterStart.value) d.hrIdentifiedAfterStart = true;
      if (D.hrHighRisk.value) d.hrHighRisk = true;
      if (D.rmpMolecularRecent.value !== 'not_done') d.rmpMolecularRecent = D.rmpMolecularRecent.value;
    }
    if (D.intolerant.value.length) d.intolerant = D.intolerant.value;
    if (D.severe.value) d.severe = true;
    if (D.month2CulturePositive.value) d.month2CulturePositive = true;
    if (!D.pzaFullIntensive.value) d.pzaFullIntensive = false;
    return d;
  }
  function ltbiCtx() {
    const c = { indexDst: C.indexDst.value };
    for (const k of ['activeTbExcluded', 'cxrWithinMonth', 'interactingDrugs', 'tnfBlocker', 'fqAlternative']) if (C[k].value) c[k] = true;
    if (P.hiv.value === 'pos' && C.hivPoorControl.value) c.hivPoorControl = true;
    return c;
  }
  /** 處方列 → items（略過未選藥品的列），並記錄 items 索引對應的列索引 */
  function itemsOf(editor) {
    const items = []; const rowIndex = [];
    editor.rows.forEach((r, i) => { const it = rowToItem(r); if (it) { items.push(it); rowIndex.push(i); } });
    return { items, rowIndex };
  }
  function rxInput() {
    const { items, rowIndex } = itemsOf(isMode('tb') ? tbRows : ltbiRows);
    if (isMode('tb')) {
      const rx = { items };
      if (X.phaseId.value && !String(X.phaseId.value).startsWith('__')) rx.phaseId = X.phaseId.value;
      if (X.month.value != null && X.phaseId.value !== '__unknown') rx.monthOfTreatment = X.month.value;
      if (X.planned.value != null) rx.plannedTotalMonths = X.planned.value;
      if (X.injectableMonths.value != null && !injWrap.hidden) rx.injectableMonths = X.injectableMonths.value;
      const b6 = triBool(X.pyridoxine.value); if (b6 !== undefined) rx.pyridoxine = b6;
      if (X.poorResponse.value) { rx.poorResponse = true; rx.addedDrugs = X.addedDrugs.value; }
      return { rx, rowIndex };
    }
    const rx = { regimenId: L.regimenId.value, items };
    if (L.plannedDoses.value != null) rx.plannedDoses = L.plannedDoses.value;
    const ct = L.courseType.value;
    if (['new', 'resume', 'switch', 'restart'].includes(ct)) rx.courseType = ct;
    if (ct === 'resume' && L.dosesAlreadyTaken.value != null) rx.dosesAlreadyTaken = L.dosesAlreadyTaken.value;
    if (ct === 'switch' && L.switchDoses.value != null) rx.switchFrom = { regimenId: L.switchFrom.value, dosesTaken: L.switchDoses.value, ...(L.switchResistant.value ? { indexResistantToOriginal: true } : {}) };
    const dot = triBool(L.dot.value); if (dot !== undefined) rx.dot = dot;
    const lb6 = triBool(L.pyridoxine.value); if (lb6 !== undefined) rx.pyridoxine = lb6;
    return { rx, rowIndex };
  }

  /* ───────── 顯示／隱藏 ───────── */
  function syncVisibility() {
    const tb = isMode('tb');
    tbDisease.hidden = !tb; tbRx.hidden = !tb; ltbiContext.hidden = tb; ltbiRx.hidden = tb;
    const male = P.sex.value === 'M';
    P.pregnant.el.hidden = male; P.breastfeeding.el.hidden = male;
    P.art.el.closest('.au-art').hidden = P.hiv.value !== 'pos';
    artClassNote.hidden = !['insti', 'nnrti', 'pi_or_cobi', 'other'].includes(P.art.value);
    C.hivPoorControl.el.hidden = P.hiv.value !== 'pos';
    resumeWrap.hidden = L.courseType.value !== 'resume';
    switchWrap.hidden = L.courseType.value !== 'switch';
    addedWrap.hidden = !X.poorResponse.value;
    hrWrap.hidden = D.dstInh.value !== 'R';
    injWrap.hidden = !tbRows.rows.some((r) => DRUGS[r.code]?.injectable);
  }

  /* ───────── 成分合計（每次） ───────── */
  function totals() {
    const editor = isMode('tb') ? tbRows : ltbiRows;
    const host = isMode('tb') ? totalsTb : totalsLtbi;
    const complete = editor.rows.map(rowToItem).filter((it) => it && ((it.tablets ?? it.doseMg) > 0));
    const w = getWeight();
    if (!complete.length) { mount(host); return; }
    const n = normalizeRxItems(complete);
    const drugs = Object.values(n.drugs);
    const tid = uid('au-tot');
    mount(host, h('section.au-totals-box', { 'aria-labelledby': tid },
      h('h3.au-totals-title', { id: tid }, '成分合計（每次）'),
      h('ul.au-totals-list', drugs.map((d) => h('li',
        h('span.au-tot-drug', d.drug),
        h('span.au-tot-mg', d.frequency === 'bid' ? `每次 ${fmt.num(d.mg, 1)} mg（每日 ${fmt.num(d.mg * 2, 1)} mg）` : d.frequency === 'bid_tid' ? `每日 ${fmt.num(d.mg, 1)} mg` : `${fmt.num(d.mg, 1)} mg`),
        h('span.au-tot-kg', w ? `${fmt.num((d.mg * dailyFactor(d.frequency)) / w, 1)} mg/kg${d.frequency === 'bid' || d.frequency === 'bid_tid' ? '/日' : ''}` : '請輸入體重以換算 mg/kg'),
        h('span.au-tot-f', d.freqConflict ? '頻率不一致' : freqLabel(d.frequency)),
        d.sources.length > 1 ? h('span.au-tot-src', `來自 ${d.sources.join(' + ')}`) : null))),
      n.ok ? null : h('p.small.muted', '部分列尚未完成，未列入合計。')));
  }

  /* ───────── 階段選項（取自 engine 的建議處方） ───────── */
  function syncPhases(p, d) {
    const sel = X.phaseId.input;
    let phases = [];
    try { const rec = recommendTbRegimen(p, d); if (rec.ok) phases = rec.phases; } catch { phases = []; }
    const opts = [['', '請選擇治療階段'], ['__month', '依治療月份判斷（請填下方月份）'], ['__unknown', '不清楚（以第一階段審核，不採用月份）'], ...phases.filter((ph) => !ph.pending).map((ph) => [ph.id, `${ph.label}（${ph.months.min === ph.months.max ? ph.months.min : `${ph.months.min}–${ph.months.max}`} 個月）`]), ...phases.filter((ph) => ph.pending).map((ph) => [ph.id, `${ph.label}（處方未定）`])];
    const sig = opts.map((o) => o.join(':')).join('|');
    if (sel.dataset.sig !== sig) {
      sel.replaceChildren(...opts.map(([v, t]) => h('option', { value: v }, t)));
      sel.dataset.sig = sig;
    }
    sel.value = opts.some(([v]) => v === wantPhase) ? wantPhase : '';
  }

  /* ───────── 保存 ───────── */
  function save() {
    store.set({
      mode: mode.value,
      patient: { age: P.age.value, ageUnit: P.ageUnit.value, weightKg: P.weightKg.value, sex: P.sex.value, pregnant: P.pregnant.value, breastfeeding: P.breastfeeding.value, renal: P.renal.value, hiv: P.hiv.value, art: P.art.value, conditions: P.conditions.value },
      disease: Object.fromEntries(Object.entries(D).map(([k, f]) => [k, f.value])),
      tbRx: { rows: tbRows.rows, phaseId: wantPhase, month: X.month.value, planned: X.planned.value, injectableMonths: X.injectableMonths.value, pyridoxine: X.pyridoxine.value, poorResponse: X.poorResponse.value, addedDrugs: X.addedDrugs.value },
      ltbi: Object.fromEntries(Object.entries(C).map(([k, f]) => [k, f.value])),
      ltbiRx: { rows: ltbiRows.rows, regimenId: L.regimenId.value, plannedDoses: L.plannedDoses.value, dot: L.dot.value, pyridoxine: L.pyridoxine.value, courseType: L.courseType.value, dosesAlreadyTaken: L.dosesAlreadyTaken.value, switchFrom: L.switchFrom.value, switchDoses: L.switchDoses.value, switchResistant: L.switchResistant.value },
    });
  }

  /* ───────── 審核 ───────── */
  const numberFields = [P.age, P.weightKg, X.month, X.planned, X.injectableMonths, L.plannedDoses, L.dosesAlreadyTaken, L.switchDoses];
  const FIELD_BY_ENGINE = {
    ageYears: P.age, ageMonths: P.age, weightKg: P.weightKg, sex: P.sex, pregnant: P.pregnant, breastfeeding: P.breastfeeding, renal: P.renal, 'hiv.art': P.art, 'hiv.positive': P.hiv, 'hiv.cd4': P.hiv, rmpMolecularRecent: D.rmpMolecularRecent,
    history: D.history, site: D.site, rmpMolecular: D.rmpMolecular, intolerant: D.intolerant,
    'dst.inh': D.dstInh, 'dst.rmp': D.dstRmp, 'dst.emb': D.dstEmb, 'dst.pza': D.dstPza,
    monthOfTreatment: X.month, plannedTotalMonths: X.planned, injectableMonths: X.injectableMonths, plannedDoses: L.plannedDoses, regimenId: L.regimenId, indexDst: C.indexDst, courseType: L.courseType, dosesAlreadyTaken: L.dosesAlreadyTaken, switchFrom: L.switchDoses, 'switchFrom.dosesTaken': L.switchDoses, 'switchFrom.regimenId': L.switchFrom,
  };
  const fieldName = (f) => (f.el.querySelector('.field-label, legend')?.textContent || '').replace(/＊/g, '').trim();
  let engineMarked = new Set();
  let lastKey = null; let first = true;

  function runNow({ touched } = {}) { clearTimeout(timer); if (touched) { (isMode('tb') ? tbRows : ltbiRows).markTouched(); } run(); }

  function run() {
    clearTimeout(timer);
    const quiet = first; first = false;
    engineMarked.forEach((f) => f.setError(null)); engineMarked = new Set();
    const editor = isMode('tb') ? tbRows : ltbiRows;
    editor.setErrors(new Map());
    const p = patientInput();
    if (isMode('tb')) syncPhases(p, diseaseInput());

    // 1. 欄位格式錯誤（非數字等）
    const bad = numberFields.filter((f) => !f.el.closest('[hidden]') && f.input.value.trim() !== '' && !f.validate());
    if (bad.length) {
      show(invalidView(bad.map((f) => ({ label: fieldName(f), msg: f.el.querySelector('.field-error')?.textContent || '格式不正確', focus: () => f.focus() }))), null);
      if (!quiet) sayResult(`輸入有誤：${bad.map(fieldName).join('、')}，審核暫停`);
      lastKey = null; return;
    }
    // 2. 尚未填寫的必要資料
    const { rx, rowIndex } = rxInput();
    const missing = [];
    if (P.age.value == null) missing.push({ label: '年齡', focus: () => P.age.focus() });
    if (P.weightKg.value == null) missing.push({ label: '體重', focus: () => P.weightKg.focus() });
    if (!rx.items.length) missing.push({ label: '至少一項處方藥品', focus: () => editor.focusRow(0, 'code') });
    if (isMode('ltbi') && !L.courseType.value) missing.push({ label: '療程類型（可選「不清楚」）', focus: () => L.courseType.focus() });
    if (isMode('ltbi') && L.courseType.value === 'switch' && L.switchDoses.value == null) missing.push({ label: '原處方已服劑次', focus: () => L.switchDoses.focus() });
    if (isMode('tb') && !X.phaseId.value) missing.push({ label: '治療階段（可選「不清楚」）', focus: () => X.phaseId.focus() });
    if (isMode('tb') && X.phaseId.value === '__month' && X.month.value == null) missing.push({ label: '目前是治療第幾個月', focus: () => X.month.focus() });
    rx.items.forEach((it, k) => { if ((it.tablets ?? it.doseMg) == null) missing.push({ label: `第 ${rowIndex[k] + 1} 項的每次數量`, focus: () => editor.focusRow(rowIndex[k]) }); });
    if (missing.length) { show(waitingView(missing), null); lastKey = null; return; }

    // 3. 呼叫 engine
    const tb = isMode('tb');
    let res;
    try { res = tb ? auditTbPrescription(p, diseaseInput(), rx) : auditLtbiPrescription(p, ltbiCtx(), rx); } catch (e) {
      console.error(e);
      show(Alert({ level: 'danger', title: '無法完成審核', detail: '審核模組發生未預期的錯誤，請檢查輸入或重新整理頁面。' }), null);
      return;
    }
    if (!res.ok) {
      const rowErr = new Map(); const list = [];
      for (const er of res.errors) {
        if (er.code === 'NEEDS_CONFIRMATION' && er.needsInput === 'weightConfirmed') {
          needsWeightConfirm = true; weightConfirmWrap.hidden = false; weightConfirmMsg.replaceChildren(icon('warning'), er.message);
          list.push({ label: '體重確認', msg: er.message, focus: () => weightConfirm.focus() });
          continue;
        }
        const m = /^items\[(\d+)\]/.exec(er.field || '');
        if (m) { const ri = rowIndex[Number(m[1])]; rowErr.set(ri, er.message); list.push({ label: `第 ${ri + 1} 項`, msg: er.message, focus: () => editor.focusRow(ri) }); continue; }
        const f = FIELD_BY_ENGINE[er.field];
        if (f) { f.setError(er.message); engineMarked.add(f); }
        list.push({ label: f ? fieldName(f) : er.field, msg: er.message, focus: f ? () => f.focus() : null });
      }
      editor.setErrors(rowErr);
      show(errorView(list, (res.alerts || []).find((a) => a.code === 'PRECONDITION_NOT_MET')), null);
      if (!quiet) sayResult(`無法審核：${list.map((x) => x.msg).join('；')}`);
      lastKey = null; return;
    }
    if (!needsWeightConfirm && !weightConfirm.value.length) weightConfirmWrap.hidden = true;
    show(resultView(res, tb), res);
    const n = GROUPS.map((g) => `${g.short} ${res.findings.filter((f) => f.level === g.level).length} 項`).join('、');
    const key = `${res.verdict}|${res.findings.map((f) => f.code).join(',')}`;
    if (!quiet && key !== lastKey) sayResult(`審核結果：${res.verdictLabel}。${res.verdictQualifier ? `另請確認：${res.verdictQualifier}。` : ''}${n}。`);
    lastKey = key;
  }

  function show(node, res) {
    mount(resultBody, node);
    lastRes = res || null;
    summary = res ? summaryText({ res, mode: mode.value, date: fmt.date(todayIso()), inputLines: inputLines(), rxLines: rxInput().rx.items.map(rxLine) }) : '';
    copyBtn.disabled = !res; printBtn.disabled = !res;
  }

  /* ───────── 結果畫面 ───────── */
  function inputLines() {
    const p = patientInput(); const out = [];
    out.push(p.ageMonths != null ? `${p.ageMonths} 個月` : `${p.ageYears} 歲`);
    out.push(`${p.weightKg} kg`);
    if (p.sex) out.push(p.sex === 'F' ? '女' : '男');
    if (p.pregnant) out.push('懷孕'); if (p.breastfeeding) out.push('哺乳');
    out.push(`腎功能：${labelOf(RENAL_OPTIONS, p.renal)}`);
    if (p.hiv) out.push(`HIV 感染者（${labelOf(ART_OPTIONS, p.hiv.art)}）`);
    if (p.conditions) out.push(`共病：${Object.keys(p.conditions).map((c) => labelOf(CONDITION_OPTIONS, c)).join('、')}`);
    if (isMode('tb')) {
      const d = diseaseInput();
      out.push(labelOf(HISTORY_OPTIONS, d.history), labelOf(SITE_OPTIONS, d.site));
      if (d.cavitaryOrExtensive) out.push('開洞或廣泛病灶');
      if (d.dst) out.push(`藥敏：${Object.entries(d.dst).map(([k, v]) => `${k.toUpperCase()} ${labelOf(DST_OPTIONS, v)}`).join('、')}`);
      if (d.rmpMolecular) out.push(`RMP 基因檢測：${labelOf(MOLECULAR_OPTIONS, d.rmpMolecular)}`);
      if (d.hrIdentifiedAfterStart) out.push(`治療中才得知 INH 抗藥${d.hrHighRisk ? '（RMP 抗藥風險高）' : ''}`);
      if (d.rmpMolecularRecent) out.push(labelOf(MOLECULAR_RECENT_OPTIONS, d.rmpMolecularRecent));
      if (d.intolerant) out.push(`無法使用：${d.intolerant.map((x) => labelOf(INTOLERANT_OPTIONS, x)).join('、')}`);
      const { rx } = rxInput();
      out.push(`階段：${X.phaseId.input.selectedOptions[0]?.textContent || '未選'}`);
      if (rx.monthOfTreatment != null) out.push(`治療第 ${rx.monthOfTreatment} 個月`);
      if (rx.plannedTotalMonths != null) out.push(`預計 ${rx.plannedTotalMonths} 個月`);
      if (rx.pyridoxine !== undefined) out.push(`B6：${rx.pyridoxine ? '有' : '沒有'}`);
    } else {
      const c = ltbiCtx(); const { rx } = rxInput();
      out.push(`指標個案藥敏：${labelOf(INDEX_DST_OPTIONS, c.indexDst)}`);
      out.push(c.activeTbExcluded && c.cxrWithinMonth ? '已排除活動性結核病（含 1 個月內胸部 X 光）' : '尚未確認排除活動性結核病');
      out.push(`處方：${rx.regimenId}`);
      out.push(`療程類型：${L.courseType.input.selectedOptions[0]?.textContent || '未選'}${rx.dosesAlreadyTaken != null ? `（已服 ${rx.dosesAlreadyTaken} 劑）` : ''}${rx.switchFrom ? `（由 ${rx.switchFrom.regimenId} 已服 ${rx.switchFrom.dosesTaken} 劑轉換）` : ''}`);
      if (rx.plannedDoses != null) out.push(`預計 ${rx.plannedDoses} 劑次`);
      if (rx.dot !== undefined) out.push(`都治：${rx.dot ? '是' : '否'}`);
      if (rx.pyridoxine !== undefined) out.push(`B6：${rx.pyridoxine ? '有' : '沒有'}`);
    }
    return out;
  }

  function resultView(res, tb) {
    const date = todayIso();
    const sec = (title, ...kids) => h('section.au-sec', h('h3.au-sec-title', title), kids);
    const items = rxInput().rx.items;
    return h('div.stack.au-result',
      h('div.print-only.au-print-head',
        h('p.au-print-title', `處方審核報告（${tb ? '活動性結核病' : '潛伏結核感染'}）`),
        h('p', `審核日期：${fmt.date(date)}・依據：衛生福利部疾病管制署《結核病診治指引》第七版・本報告不含病人識別資料`)),
      VerdictBanner(res, { action: qualifierAction(res, tb) }),
      h('p.au-note', icon('info'), '偏離指引不一定是錯誤：可能有未輸入的臨床理由。請與主治醫師或病審委員討論後再下結論。'),
      drScope(res, tb),
      sec('審核發現', FindingsSection(res.findings, 4, { items, patientInput: patientInput() })),
      sec('醫師處方 vs 指引建議', ExpectedSummary(res, tb ? 'tb' : 'ltbi'),
        (tb && res.recommendation.referral) || artPending(res, tb)
          ? h('div.au-noref-wrap', h('p.au-noref', { dataset: { state: 'no-reference' } }, icon('info'), artPending(res, tb)
            ? '必須先輸入具體的抗愛滋病毒藥物（不是只有類別），才能判定應使用 rifampicin 或 rifabutin，因此目前無法決定指引建議處方；上方「審核發現」僅列出基本檢核。'
            : res.recommendation.pendingPrecondition
            ? `指引建議處方尚待檢驗結果：${res.recommendation.pendingPrecondition.message || res.recommendation.pendingPrecondition.neededTest || ''}。在結果出來前沒有可逐項比對的處方劑量；上方「審核發現」僅列出劑量、禁忌與藥物種類等基本檢核。`
            : '此情境指引要求轉介 TMTC 或由專家個別設計處方，沒有可供逐項比對的指引處方；上方「審核發現」僅列出各藥劑量、禁忌與藥物種類等基本檢核。'),
          artPending(res, tb) ? Button('改選具體的抗愛滋病毒藥物', { small: true, icon: 'arrow', onClick: () => P.art.focus() }) : null)
          : ComparisonTable(res, tb ? 'tb' : 'ltbi')),
      (() => { const o = OtherAlerts(res); return o ? sec('其他指引提醒', o) : null; })(),
      h('section.au-sec.print-only', h('h3.au-sec-title', '審核輸入摘要'),
        KeyValue([['病人條件', inputLines().join('；')], ['處方內容', items.map(rxLine).join('；')]])),
      sec('決策邏輯', h('p.small.muted', '依序列出本次審核觸發的每一條規則、使用的資料與出處；點「查看規則」可在決策邏輯頁查詢。'), Trace(res)),
      h('p.print-only.au-print-disclaimer', DISCLAIMER));
  }

  /** 建議處方待指定抗愛滋病毒藥物（TB：處方建議層級；LTBI：所審處方） */
  function artPending(res, tb) {
    if (tb) return res.recommendation.pendingPrecondition?.kind === 'art_agent_specified';
    const reg = (res.recommendation.regimens || []).find((x) => x.id === res.expected.regimenId);
    return reg?.pendingPrecondition?.kind === 'art_agent_specified' || !!reg?.needsArtSpecification;
  }
  /** 判定限定語（未檢核）→ 橫幅內的補填按鈕 */
  function qualifierAction(res, tb) {
    if (!res.verdictQualifier) return null;
    const out = [];
    if (tb && res.phaseAssumed) out.push(h('div.au-qa', h('p', '未指定治療階段或月份，已以加強期（第一階段）審核。'), Button('指定治療階段', { small: true, icon: 'arrow', onClick: () => X.phaseId.focus() })));
    if (tb && res.durationChecked === false && !res.recommendation.referral) {
      const floor = res.recommendation.durationFloor;
      out.push(h('div.au-qa', h('p', `未填「醫師預計總療程」，因此未檢核療程是否足夠${floor && floor.months > 0 ? `（此情境最短 ${floor.months} 個月）` : ''}。`), Button('填寫預計總療程', { small: true, icon: 'arrow', onClick: () => X.planned.focus() })));
    }
    if (!tb && res.dosesChecked === false) out.push(h('div.au-qa', h('p', '未填「預計總劑次」，因此未檢核劑次是否足夠。'), Button('填寫預計總劑次', { small: true, icon: 'arrow', onClick: () => L.plannedDoses.focus() })));
    return out.length ? out : null;
  }
  /** 抗藥性／轉介情境：說明本工具的檢核範圍 */
  function drScope(res, tb) {
    const scope = res.findings.find((f) => f.code === 'DR_AUDIT_SCOPE');
    if (!tb || (!scope && !res.recommendation.referral) || (!scope && res.recommendation.pendingPrecondition)) return null;
    return h('div.au-scope', { dataset: { state: 'dr-scope' } },
      icon('people'),
      h('div', h('p.au-scope-title', scope ? '抗藥性結核病：處方設計屬 TMTC 團隊權責' : '此情境需轉介專家／TMTC'),
        h('p', scope ? scope.detail : '指引要求此情境由 TMTC 團隊或專家設計處方。', ' 本工具只做劑量、禁忌、重複用藥與藥物種類數等基本檢核，不判定處方組成是否恰當；請以 TMTC／專家意見為準。')));
  }

  function jumpList(list) {
    return h('ul.au-jump', list.map((x) => h('li',
      h('span', h('strong', x.label), x.msg ? `：${x.msg}` : ''),
      x.focus ? Button('前往', { small: true, icon: 'arrow', onClick: x.focus, 'aria-label': `前往「${x.label}」` }) : null)));
  }
  function waitingView(missing) {
    return h('div.au-waiting',
      EmptyState({ title: '尚未能審核', text: '請先輸入以下資料，結果會自動更新：', icon: 'audit', level: 3 }),
      jumpList(missing));
  }
  function errorView(list, precondition) {
    // PRECONDITION_NOT_MET＝臨床前提未滿足（如體重需確認），非輸入格式錯誤
    const head = precondition
      ? Alert({ level: 'warning', title: `需先完成：${precondition.title}`, detail: '尚未產生判定。完成下列項目後結果會自動更新。' }, { headingLevel: 3 })
      : Alert({ level: 'danger', title: '無法審核：輸入資料不完整或不合理', detail: '未產生任何判定。請修正下列欄位後，結果會自動更新。' }, { headingLevel: 3 });
    return h('div.stack', h('div.au-error', { dataset: { state: precondition ? 'precondition' : 'error' } }, head, jumpList(list)));
  }

  function invalidView(list) {
    return h('div.stack', Alert({ level: 'warning', title: '輸入格式有誤，審核暫停', detail: '請修正下列欄位：' }, { headingLevel: 3 }), jumpList(list));
  }

  /* ───────── 事件 ───────── */
  const onAny = (e) => {
    if (e && e.target === X.phaseId.input) wantPhase = X.phaseId.value || '';
    syncVisibility();
    if (e && (e.target.name === 'au-mode' || e.target.name === 'regimenId')) totals();
    if (e && e.target.name === 'weightKg') { tbRows.refreshCalc(); ltbiRows.refreshCalc(); totals(); }
    if (e && (e.target.name === 'weightKg' || e.target.name === 'age' || e.target.name === 'ageUnit') && weightConfirm.value.length) weightConfirm.value = [];
    if (e && (e.target.name === 'weightKg' || e.target.name === 'age' || e.target.name === 'ageUnit')) { needsWeightConfirm = false; }
    save(); schedule();
  };
  formCard.addEventListener('input', onAny);
  formCard.addEventListener('change', onAny);
  offs.push(() => { formCard.removeEventListener('input', onAny); formCard.removeEventListener('change', onAny); });
  offs.push(mode.on((v) => { say(`已切換為${labelOf(MODES, v)}審核`); }));

  syncVisibility(); totals(); run();

  return {
    el,
    focusMode: () => mode.focus(),
    runNow,
    destroy() { clearTimeout(timer); offs.forEach((f) => f()); },
  };
}
