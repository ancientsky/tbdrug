// 診斷輔助（#/diagnosis）：活動性結核病逐步評估、LTBI 診斷工具、互動式流程圖（圖 3-1、圖 10-1）。
// 所有判定皆由 js/diagnosis 的純函式產生；本檔只負責輸入、驗證與呈現（含出處與決策邏輯），不自行判斷。
import {
  h, icon, mount, Card, Alert, AlertList, Badge, CiteChip, Tabs, Disclosure, DecisionTrace, Button, CopyButton,
  PrintButton, KeyValue, confirmDialog, toast, createStore, numberField, selectField, radioGroup, checkboxGroup,
  segmented, toggle, formGrid, collect,
} from '../ui/index.js';
import {
  assessTbDiagnosis, interpretSmearNaat, interpretRifMolecular, MOLECULAR_DST_INDICATION_LABELS, EXTRAPULMONARY_SITES,
  COUGH_THRESHOLD_NOTE,
} from '../diagnosis/tb.js';
import {
  riskGroupScreening, contactInvestigationPlan, chooseLtbiTest, interpretTst, interpretIgra, assessLtbiPathway,
  infantContactPlan, ltbiLiverMonitoring, LTBI_RISK_GROUPS, LTBI_PLANNED_GROUPS, LTBI_TEST_RESULT_OPTIONS,
  PRIOR_REGIMEN_OPTIONS, LTBI_DECISION_LABELS, IGRA_FOLLOW_UP_LABELS,
} from '../diagnosis/ltbi.js';
import { getFlow, walkFlow } from '../content/flows.js';

/* 本機保存的表單狀態（僅臨床條件，不含任何個人識別資料）。clearAllData() 會一併清除。 */
const store = createStore({
  tab: 'tb', step: 0, tb: {}, sn: { smear: 'positive', naat: 'positive' }, rif: {}, shared: {}, tool: 'pathway', lt: {},
  flow: { id: 'tb-diagnosis', choices: {} },
}, { persistKey: 'diagnosis:v1' });

/* ───────── 選項標籤（僅為模組列舉值的顯示名稱） ───────── */
const opts = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));
const TRI = [{ value: 'not_done', label: '未做' }, { value: 'positive', label: '陽性' }, { value: 'negative', label: '陰性' }];
const CXR = [
  { value: 'not_done', label: '尚未檢查' },
  { value: 'normal', label: '無明顯異常' },
  { value: 'high', label: '異常：高度懷疑肺結核' },
  { value: 'intermediate', label: '異常：可能性不高但無法完全排除' },
  { value: 'low', label: '異常：可能性相當低', description: '如懷疑腫瘤或其他胸腔疾病' },
];
const CULTURE = [
  { value: 'not_done', label: '未送培養' },
  { value: 'pending', label: '培養中（結果未出）' },
  { value: 'negative', label: '培養陰性' },
  { value: 'mtbc', label: '培養陽性：鑑定為結核分枝桿菌群（MTBC）' },
  { value: 'ntm', label: '培養陽性：鑑定為非結核分枝桿菌（NTM）' },
];
const ABX = [{ value: 'not_done', label: '未進行' }, { value: 'improved', label: '明顯改善' }, { value: 'not_improved', label: '未改善' }];
const SYMPTOMS = opts({ hemoptysis: '咳血', fever: '發燒', weightLoss: '體重減輕', nightSweats: '夜間盜汗', chestPain: '胸痛', dyspnea: '呼吸困難', anorexia: '食慾不振', fatigue: '倦怠' });
const CLASS_TONE = {
  confirmed: 'danger', clinical: 'danger', highly_suspected: 'danger', presumptive_smear_positive: 'warning',
  evaluate_ntm: 'warning', evaluate_tb: 'warning', presumptive: 'warning', ntm: 'info', unlikely: 'info', insufficient: 'info',
  reportable_suspect: 'danger',
};
const RIF_STATUS_TONE = { presumed_sensitive: 'success', resistant: 'danger', needs_confirmation: 'warning', discordant: 'danger' };
const DECISION_TONE = {
  report_tb: 'danger', exclude_tb_first: 'warning', already_treated_equivalent: 'info', prophylaxis_complete: 'warning', treat: 'success',
  window_prophylaxis: 'warning', stop_prophylaxis: 'info', test_and_prophylaxis: 'warning', observe: 'info', retest_at_8_weeks: 'info',
  wait_8_weeks: 'info', test: 'info', treat_pending_igra: 'warning', cxr_required: 'danger',
};
/** 圖 10-1 判定中意味開始用藥者：提供前往 LTBI 處方的按鈕。 */
const STARTS_DRUGS = new Set(['treat', 'treat_pending_igra', 'window_prophylaxis', 'test_and_prophylaxis', 'prophylaxis_complete']);
const BCG_OPTIONS = [{ value: true, label: '是' }, { value: false, label: '否' }, { value: 'unknown', label: '不明' }];
const bcgField = (label) => radioGroup({ label, name: 'bcgStatus', required: true, options: BCG_OPTIONS, hint: '請選擇；接種史不明時選「不明」，工具會並列兩種判讀' });
const TEST_NAME = { TST: '結核菌素皮膚測驗（TST）', IGRA: '丙型干擾素釋放試驗（IGRA）', none: '無須檢驗' };
const LIVER_RISKS = opts({ cirrhosis: '肝硬化', chronic_hepatitis: '慢性肝炎或肝病變', alcoholism: '酒癮', ivdu: '靜脈毒癮', hiv: 'HIV 陽性', pregnant: '孕婦', postpartum_3m: '產後 3 個月內' });
const TONE_ICON = { danger: 'danger', warning: 'warning', info: 'info', success: 'success' };
const yesNo = (v) => (v ? '是' : '否');

/* ───────── 小型呈現元件 ───────── */
const ruleLink = (id) => (id ? h('a.rule-link', { href: `#/rules?id=${encodeURIComponent(id)}` }, `規則 ${id}`) : null);
const cites = (cite, source) => h('span.dx-cites', CiteChip(cite, source));
function sec(title, ...children) { return h('section.dx-sec', h('h3.dx-sec-title', title), children); }
function verdict({ tone = 'info', kicker, label, extra }) {
  return h('div.dx-verdict', { class: `tone-${tone}` },
    h('span.dx-verdict-icon', { 'aria-hidden': 'true' }, icon(TONE_ICON[tone] || 'info')),
    h('div.dx-verdict-body',
      kicker ? h('p.dx-kicker', kicker) : null,
      h('p.dx-verdict-label', label),
      extra || null));
}
function facts(items) {
  return h('ul.dx-facts', items.filter(Boolean).map((f) => h('li.dx-fact', { class: `tone-${f.tone || 'neutral'}` },
    h('span.dx-fact-k', f.k), h('span.dx-fact-v', icon(f.icon || TONE_ICON[f.tone] || 'info'), f.v))));
}
function stepsList(items) {
  if (!items.length) return h('p.muted', '模組未列出其他步驟。');
  return h('ol.dx-next', items.map((s) => (typeof s === 'string'
    ? h('li', h('span.dx-next-text', s))
    : h('li', h('span.dx-next-text', s.text), h('span.dx-next-meta', CiteChip(s.cite, s.source), ruleLink(s.ruleId))))));
}
function chips(list) { return list.length ? h('ul.dx-chips', list.map((t) => h('li', Badge(t, 'primary')))) : null; }
const fieldLabel = (f) => (f.el.querySelector('.field-label')?.textContent || f.name || '').replace(/＊/g, '').trim();

/* 數字欄位：非空值即時驗證（顯示欄位錯誤），回傳無效欄位。 */
function invalidNumbers(fields) {
  return fields.filter((f) => {
    if (!f.input || f.input.tagName !== 'INPUT' || f.input.type !== 'text' || f.el.hidden) return false;
    if (f.input.value.trim() === '') { if (f.input.getAttribute('aria-invalid')) f.setError(null); return false; }
    return !f.validate();
  });
}
function invalidNotice(bad) {
  return h('div.stack',
    Alert({ level: 'warning', title: '輸入有誤，結果暫停更新', detail: bad.map((f) => `${fieldLabel(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) }),
    h('div.row', bad.map((f) => Button(`前往「${fieldLabel(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }))));
}
function waitingNotice(missing) {
  return h('div.dx-waiting', icon('info'), h('p', '請先輸入：', h('strong', missing.join('、')), '，即會自動產生結果。'));
}
function errorNotice(err) {
  return Alert({ level: 'danger', title: '無法產生結果', detail: ['輸入組合不符合判斷模組的要求，請檢查欄位。', `技術訊息：${err && err.message ? err.message : String(err)}`] });
}

/**
 * 即時計算：欄位變更 → 驗證 → 呼叫模組 → 呈現；結果摘要有變化時以 live region 播報。
 */
function liveRunner(env, { fields, target, compute, render, summary, missing, onResult }) {
  let timer = null; let last = null; let first = true;
  const run = () => {
    clearTimeout(timer);
    const quiet = first; first = false;
    const bad = invalidNumbers(fields());
    if (bad.length) { mount(target, invalidNotice(bad)); last = null; if (!quiet) env.say(`輸入有誤：${bad.map(fieldLabel).join('、')}，結果暫停更新`); return; }
    const miss = missing ? missing() : [];
    if (miss.length) { mount(target, waitingNotice(miss)); last = null; return; }
    let res;
    try { res = compute(); } catch (e) { mount(target, errorNotice(e)); last = null; if (!quiet) env.say('無法產生結果，請檢查輸入', true); return; }
    mount(target, render(res));
    if (onResult) onResult(res);
    const s = summary(res);
    if (s !== last) { last = s; if (!quiet) env.say(s); }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 220); };
  env.cleanups.push(() => clearTimeout(timer));
  return { run, schedule };
}
function watch(el, fn) { el.addEventListener('input', fn); el.addEventListener('change', fn); }

/** 欄位值保存到 store（key 或 key[sub]）並於下次開啟時還原。回傳預設值以供重設。 */
function persist(env, fields, key, sub) {
  const defaults = new Map(fields.map((f) => [f, f.value]));
  const all = store.get(key) || {};
  const saved = sub ? (all[sub] || {}) : all;
  fields.forEach((f) => { if (f.name && saved[f.name] !== undefined && saved[f.name] !== null) f.value = saved[f.name]; });
  const save = () => { const v = collect(fields); store.update(key, sub ? { [sub]: v } : v); };
  fields.forEach((f) => { env.cleanups.push(f.on(save)); f.el.addEventListener('input', save); });
  return {
    defaults,
    reset() { fields.forEach((f) => { f.value = defaults.get(f); f.setError(null); }); save(); },
    isDefault(list) { return list.every((f) => JSON.stringify(f.value) === JSON.stringify(defaults.get(f))); },
  };
}

/* ═════════════════════ 活動性結核病 ═════════════════════ */

function tbTab(ctx, env) {
  const F = {
    ageYears: numberField({ label: '年齡', name: 'ageYears', unit: '歲', min: 0, max: 120, hint: '可留空；未滿 18 歲會加上兒童相關提示' }),
    hiv: toggle({ label: '愛滋病毒感染者', name: 'hiv' }),
    pregnant: toggle({ label: '懷孕', name: 'pregnant' }),
    screening: toggle({ label: '經健檢或其他原因發現', name: 'screening' }),
    priorTbTreatment: toggle({ label: '曾接受結核病治療', name: 'priorTbTreatment' }),
    reopenedCase: toggle({ label: '重開個案', name: 'reopenedCase' }),
    coughWeeks: numberField({ label: '咳嗽持續時間', name: 'coughWeeks', unit: '週', min: 0, max: 520, hint: '沒有咳嗽可留空' }),
    otherSymptoms: checkboxGroup({ label: '其他症狀', name: 'otherSymptoms', options: SYMPTOMS }),
    cxr: radioGroup({ label: '胸部 X 光結果', name: 'cxr', vertical: true, value: 'not_done', options: CXR, hint: '必要時包括胸部電腦斷層（圖 3-1）' }),
    smear: segmented({ label: '痰塗片耐酸性染色', name: 'smear', options: TRI }),
    naat: segmented({ label: '核酸增幅檢驗（NAAT）', name: 'naat', options: TRI }),
    naatInhibitorChecked: toggle({ label: '已確認 PCR 反應是否含核酸複製抑制物', name: 'naatInhibitorChecked' }),
    culture: radioGroup({ label: '分枝桿菌培養與鑑定', name: 'culture', vertical: true, value: 'not_done', options: CULTURE }),
    antibioticTrial: radioGroup({ label: '抗生素治療 1 星期後之胸部 X 光', name: 'antibioticTrial', value: 'not_done', options: ABX, hint: '不含 fluoroquinolones 及 aminoglycoside 類（圖 3-1 註 7）' }),
    pathologyCaseatingGranuloma: toggle({ label: '病理報告：伴隨乾酪性壞死之肉芽腫', name: 'pathologyCaseatingGranuloma' }),
    riskFactors: checkboxGroup({ label: '快速分子抗藥性檢測適用族群', name: 'riskFactors', vertical: true, options: opts(MOLECULAR_DST_INDICATION_LABELS), hint: '指引 3.3.5-3；可複選，沒有則不勾選' }),
    extrapulmonarySite: selectField({ label: '肺外結核部位', name: 'extrapulmonarySite', options: [{ value: '', label: '無／不適用' }, ...opts(EXTRAPULMONARY_SITES)] }),
    clinicianHighSuspicion: toggle({ label: '醫師高度懷疑結核病', name: 'clinicianHighSuspicion' }),
    clinicianDecidesFullCourse: toggle({ label: '醫師決定給予完整抗結核療程', name: 'clinicianDecidesFullCourse' }),
    diedBeforeTreatment: toggle({ label: '病人於治療前死亡', name: 'diedBeforeTreatment' }),
  };
  const all = Object.values(F);
  const p = persist(env, all, 'tb');

  const STEPS = [
    { title: '病人與特殊族群', short: '族群', fields: [F.ageYears, F.hiv, F.pregnant, F.screening, F.priorTbTreatment, F.reopenedCase],
      body: () => [formGrid(F.ageYears), h('div.dx-toggles', F.hiv.el, F.pregnant.el, F.screening.el, F.priorTbTreatment.el, F.reopenedCase.el)] },
    { title: '症狀', short: '症狀', fields: [F.coughWeeks, F.otherSymptoms],
      body: () => [formGrid(F.coughWeeks), Disclosure({ summary: '咳嗽門檻說明（指引用語不一致）', icon: 'info' }, h('p', COUGH_THRESHOLD_NOTE)), F.otherSymptoms.el] },
    { title: '胸部 X 光', short: 'X 光', fields: [F.cxr], body: () => [F.cxr.el] },
    { title: '細菌學與病理', short: '細菌學', fields: [F.smear, F.naat, F.naatInhibitorChecked, F.culture, F.antibioticTrial, F.pathologyCaseatingGranuloma],
      body: () => [h('div.dx-seg-pair', F.smear.el, F.naat.el), F.naatInhibitorChecked.el, F.culture.el, F.antibioticTrial.el, F.pathologyCaseatingGranuloma.el] },
    { title: '抗藥性風險', short: '抗藥', fields: [F.riskFactors], body: () => [F.riskFactors.el] },
    { title: '肺外結核', short: '肺外', fields: [F.extrapulmonarySite], body: () => [formGrid(F.extrapulmonarySite)] },
    { title: '醫師判斷', short: '判斷', fields: [F.clinicianHighSuspicion, F.clinicianDecidesFullCourse, F.diedBeforeTreatment],
      body: () => [h('div.dx-toggles', F.clinicianHighSuspicion.el, F.clinicianDecidesFullCourse.el, F.diedBeforeTreatment.el)] },
  ];

  let current = Math.min(Math.max(0, Number(store.get('step')) || 0), STEPS.length - 1);
  const navBtns = []; const sections = []; const heads = [];
  const nav = h('nav.dx-steps-nav', { 'aria-label': '評估步驟' }, h('ol.dx-steps', STEPS.map((s, i) => {
    const dot = h('span.dx-step-dot', { hidden: true }, icon('check'));
    const state = h('span.sr-only');
    const b = h('button.dx-step', { type: 'button', onclick: () => go(i, true) },
      h('span.dx-step-num', { 'aria-hidden': 'true' }, String(i + 1), dot),
      h('span.sr-only', `第 ${i + 1} 步 `), h('span.dx-step-label', s.short), state);
    b.dot = dot; b.state = state;
    navBtns.push(b);
    return h('li', b);
  })));
  STEPS.forEach((s, i) => {
    const head = h('h3.dx-step-title', { tabindex: '-1' }, h('span.dx-step-count', `${i + 1}／${STEPS.length}`), s.title);
    heads.push(head);
    sections.push(h('section.dx-step-body', { hidden: i !== current }, head, h('div.stack', s.body())));
  });
  const prev = Button('上一步', { onClick: () => go(current - 1, true) });
  const next = Button('下一步', { variant: 'primary', icon: 'arrow', onClick: () => (current === STEPS.length - 1 ? focusResult() : go(current + 1, true)) });
  next.classList.add('dx-next-btn');
  const nextLabel = h('span', '下一步'); next.replaceChildren(nextLabel, icon('arrow'));
  const progress = h('span.dx-progress.small.muted');
  const mini = h('div.dx-mini');

  function syncNav() {
    STEPS.forEach((s, i) => {
      const filled = !p.isDefault(s.fields);
      const b = navBtns[i];
      // 就地更新（不重建子節點，避免欄位 blur 時重繪吃掉同一次點擊）
      b.dot.hidden = !filled;
      b.state.textContent = `：${s.title}${filled ? '（已填寫）' : ''}`;
      if (i === current) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.classList.toggle('is-filled', filled);
    });
    prev.disabled = current === 0;
    nextLabel.textContent = current === STEPS.length - 1 ? '查看評估結果' : '下一步';
    progress.textContent = `第 ${current + 1} 步，共 ${STEPS.length} 步`;
  }
  function go(i, focus) {
    current = Math.max(0, Math.min(STEPS.length - 1, i));
    sections.forEach((s, k) => { s.hidden = k !== current; });
    store.set({ step: current });
    syncNav();
    if (focus) { heads[current].focus(); env.say(`第 ${current + 1} 步，共 ${STEPS.length} 步：${STEPS[current].title}`); }
  }

  const resultBody = h('div.dx-result-body');
  const copyBtn = CopyButton(() => summaryText, { label: '複製摘要' });
  const resultCard = Card({ title: '即時評估結果', icon: 'diagnosis', class: 'dx-result-card', actions: [copyBtn, PrintButton()] }, resultBody);
  const resultHeading = resultCard.querySelector('h2'); resultHeading.tabIndex = -1;
  function focusResult() { resultCard.scrollIntoView({ block: 'start' }); resultHeading.focus({ preventScroll: true }); }
  let summaryText = '';

  const resetBtn = Button('清除此評估', { variant: 'ghost', icon: 'trash', small: true, onClick: async () => {
    if (!(await confirmDialog({ title: '清除活動性結核病評估', message: '將清除本頁已輸入的條件（僅限本評估），並回到第 1 步。', confirmLabel: '清除', danger: true }))) return;
    p.reset(); go(0, false); runner.run(); toast('已清除評估條件'); env.say('已清除評估條件');
  } });

  const wizardCard = Card({ title: '逐步輸入', icon: 'doctor', subtitle: '可依任意順序點選步驟；每次變更都會即時更新評估結果。', actions: [resetBtn] },
    nav, h('div.dx-step-wrap', sections), h('div.dx-wizard-foot', prev, progress, next), mini);

  function input() {
    const v = collect(all);
    const symptoms = {};
    if (typeof v.coughWeeks === 'number') symptoms.coughWeeks = v.coughWeeks;
    (v.otherSymptoms || []).forEach((k) => { symptoms[k] = true; });
    const out = { ...v, symptoms, extrapulmonarySite: Object.hasOwn(EXTRAPULMONARY_SITES, v.extrapulmonarySite || '') ? v.extrapulmonarySite : null };
    delete out.coughWeeks; delete out.otherSymptoms;
    if (out.ageYears == null) delete out.ageYears;
    return out;
  }
  function conditional() {
    F.naatInhibitorChecked.el.hidden = !(F.smear.value === 'positive' && F.naat.value === 'negative');
    F.antibioticTrial.el.hidden = !(F.smear.value === 'negative' && F.naat.value === 'negative' && F.cxr.value === 'high');
  }

  const runner = liveRunner(env, {
    fields: () => all, target: resultBody,
    compute: () => assessTbDiagnosis(input()),
    summary: (r) => `評估已更新：${r.classification.label}；${r.reporting.required ? '應通報' : '未達通報條件'}`,
    render: renderTb,
    onResult: (r) => {
      const tone = CLASS_TONE[r.classification.code] || 'info';
      mount(mini, h('span.small.muted', '目前分類'), Badge(r.classification.label, tone, TONE_ICON[tone]),
        Button('查看結果', { small: true, variant: 'ghost', icon: 'arrow', onClick: focusResult }));
      summaryText = [
        `【結核病診斷評估摘要】分類：${r.classification.label}`,
        `通報：${r.reporting.required ? '應通報' : '未達通報條件'}（${r.reporting.note}）`,
        ...r.nextSteps.map((s, i) => `下一步 ${i + 1}：${s.text}（${citeText(s.cite)}）`),
        ...r.alerts.map((a) => `提醒［${a.code}］${a.title}`),
        r.molecularDst.indicated ? `快速分子抗藥性檢測：符合適用族群（${r.molecularDst.reasons.map((x) => x.label).join('；')}）` : null,
        r.disclaimer,
      ].filter(Boolean).join('\n');
    },
  });

  function renderTb(r) {
    const tone = CLASS_TONE[r.classification.code] || 'info';
    const rep = r.reporting;
    return h('div.stack',
      verdict({ tone, kicker: '診斷分類', label: r.classification.label }),
      // 分類因符合通報條件而提升時，一併顯示檢驗流程原本的評估，讓使用者知道原因。
      r.workupAssessment && r.workupAssessment.label ? h('p.muted.small', `依檢驗流程之評估：${r.workupAssessment.label}（因已符合通報條件，分類以通報判定為準）`) : null,
      facts([
        { k: '通報', v: rep.required ? '應通報' : '未達通報條件', tone: rep.required ? 'danger' : 'neutral', icon: rep.required ? 'danger' : 'info' },
        { k: '快速分子抗藥性檢測', v: r.molecularDst.indicated ? (r.molecularDst.applicableNow === false ? '符合適用族群（確診後應送驗）' : '符合適用族群') : '尚未符合（其餘族群請於「抗藥」步驟勾選）', tone: r.molecularDst.indicated ? 'warning' : 'neutral', icon: r.molecularDst.indicated ? 'warning' : 'info' },
        { k: '疑似症狀', v: r.symptomatic ? '有' : '未填寫', tone: 'neutral', icon: r.symptomatic ? 'check' : 'info' },
      ]),
      sec('下一步（依序）', stepsList(r.nextSteps)),
      sec('通報', h('p', rep.note),
        rep.basis.length ? h('ul.dx-basis', rep.basis.map((b) => h('li', h('span', b.text), h('span.dx-next-meta', CiteChip(b.cite, 'TW'), ruleLink(b.ruleId))))) : null),
      sec(`提醒與警示（${r.alerts.length}）`, AlertList(r.alerts, { empty: '沒有提醒。' })),
      r.molecularDst.indicated ? sec('快速分子抗藥性檢測', h('ul', r.molecularDst.reasons.map((x) => h('li', x.label))), cites(r.molecularDst.cite, 'TW')) : null,
      r.extrapulmonary ? sec(`肺外結核：${r.extrapulmonary.label || r.extrapulmonary.site}`,
        r.extrapulmonary.specimens.length ? [h('h4', '建議檢體'), h('ul', r.extrapulmonary.specimens.map((s) => h('li', s)))] : null,
        r.extrapulmonary.notes.length ? [h('h4', '注意事項'), h('ul', r.extrapulmonary.notes.map((s) => h('li', s)))] : null,
        cites(r.extrapulmonary.cite, 'TW')) : null,
      DecisionTrace(r.trace, { title: '決策邏輯：觸發的規則', headingLevel: 3 }),
      h('p.small.muted.dx-disclaimer', icon('info'), r.disclaimer));
  }

  watch(wizardCard, () => { conditional(); syncNav(); runner.schedule(); });
  conditional(); syncNav();
  runner.run();

  return h('div.stack-lg',
    h('div.split', wizardCard, h('div.sticky', resultCard)),
    quickTools(env));
}

function citeText(c) { return c ? `指引 ${c.chapter || ''} ${c.ref || ''}`.trim() : ''; }

/* 快速判讀：表 3-1 四象限與 rifampin 分子檢測 */
function quickTools(env) {
  // 表 3-1：四格皆由 interpretSmearNaat 產生
  const VALS = [['positive', '陽性'], ['negative', '陰性']];
  const state = { ...store.get('sn') };
  const cells = new Map();
  const out = h('div.dx-sn-out', { 'aria-live': 'off' });
  const table = h('table.dx-quad',
    h('caption', '表 3-1 NAAT 判讀原則（點選格子）'),
    h('thead', h('tr', h('td'), VALS.map(([, l]) => h('th', { scope: 'col' }, `NAAT ${l}`)))),
    h('tbody', VALS.map(([s, sl]) => h('tr', h('th', { scope: 'row' }, `塗片 ${sl}`), VALS.map(([n, nl]) => {
      const r = interpretSmearNaat(s, n);
      const b = h('button.dx-quad-btn', { type: 'button', onclick: () => pick(s, n, true) },
        h('span.sr-only', `塗片${sl}、NAAT ${nl}：`), h('span', r.interpretation), h('span.dx-quad-mark', icon('check'), '目前選擇'));
      cells.set(`${s}/${n}`, b);
      return h('td', b);
    })))));
  function pick(s, n, say) {
    state.smear = s; state.naat = n; store.set({ sn: { smear: s, naat: n } });
    cells.forEach((b, k) => b.setAttribute('aria-pressed', String(k === `${s}/${n}`)));
    let r;
    try { r = interpretSmearNaat(s, n); } catch (e) { mount(out, errorNotice(e)); return; }
    mount(out, verdict({ tone: 'info', kicker: `塗片${s === 'positive' ? '陽性' : '陰性'}、NAAT ${n === 'positive' ? '陽性' : '陰性'}`, label: r.interpretation, extra: h('p.dx-next-meta', CiteChip(r.cite, r.source), ruleLink(r.ruleId)) }),
      DecisionTrace(r.trace, { headingLevel: 4 }));
    if (say) env.say(`表 3-1 判讀：${r.interpretation}`);
  }
  pick(state.smear || 'positive', state.naat || 'positive', false);

  // rifampin 分子檢測（3.3.5-4）
  const R = {
    first: segmented({ label: '第一次分子檢測 rifampin', name: 'first', options: [{ value: 'sensitive', label: '敏感' }, { value: 'resistant', label: '抗藥' }] }),
    highRisk: toggle({ label: '屬抗藥高危險群', name: 'highRisk' }),
    second: segmented({ label: '第二次分子檢測', name: 'second', options: [{ value: 'not_done', label: '未做' }, { value: 'sensitive', label: '敏感' }, { value: 'resistant', label: '抗藥' }] }),
    conventional: segmented({ label: '傳統藥物感受性試驗', name: 'conventional', options: [{ value: 'pending', label: '未出' }, { value: 'sensitive', label: '敏感' }, { value: 'resistant', label: '抗藥' }] }),
    veryLowBacterialLoad: toggle({ label: '分子檢測報告菌量極低（very low）', name: 'veryLowBacterialLoad' }),
  };
  const rf = Object.values(R);
  persist(env, rf, 'rif');
  const rifOut = h('div');
  const rifForm = h('div.stack', R.first.el, R.highRisk.el, R.second.el, R.conventional.el, R.veryLowBacterialLoad.el);
  const runner = liveRunner(env, {
    fields: () => rf, target: rifOut,
    compute: () => interpretRifMolecular(collect(rf)),
    summary: (r) => `rifampin 判讀：${r.label}`,
    render: (r) => h('div.stack',
      verdict({ tone: RIF_STATUS_TONE[r.status] || 'info', kicker: 'rifampin 分子檢測判讀', label: r.label }),
      r.nextSteps.length ? sec('下一步', stepsList(r.nextSteps)) : null,
      AlertList(r.alerts),
      DecisionTrace(r.trace, { headingLevel: 4 })),
  });
  watch(rifForm, runner.schedule);
  runner.run();

  return h('section.stack', { 'aria-labelledby': 'dx-quick-h' },
    h('h2#dx-quick-h', '快速判讀工具'),
    h('div.grid-2',
      Card({ title: '塗片與 NAAT 四象限', subtitle: '指引 第三章 表 3-1', icon: 'search', level: 3 }, h('div.dx-quad-wrap', table), out),
      Card({ title: 'Rifampin 分子抗藥性檢測判讀', subtitle: '指引 第三章 3.3.5-4', icon: 'shield', level: 3 }, rifForm, h('hr'), rifOut)));
}

/* ═════════════════════ 潛伏結核感染 ═════════════════════ */

function ltbiTab(ctx, env) {
  const S = {
    ageYears: numberField({ label: '受檢者年齡', name: 'ageYears', unit: '歲', min: 0, max: 120, hint: '可輸入小數，如 1.5 歲' }),
    hiv: toggle({ label: '愛滋病毒感染者', name: 'hiv' }),
    pregnant: toggle({ label: '懷孕', name: 'pregnant' }),
  };
  const sf = Object.values(S);
  persist(env, sf, 'shared');
  const age = () => S.ageYears.value;
  const needAge = () => (age() == null ? ['受檢者年齡'] : []);

  const tools = [
    riskTool(), contactTool(), testTool(), tstTool(), igraTool(), pathwayTool(), infantTool(), liverTool(),
  ];
  const panels = new Map(); const tiles = new Map();
  const stage = h('div.dx-tool-stage');
  let active = tools.some((t) => t.id === store.get('tool')) ? store.get('tool') : 'pathway';

  function panelFor(t) {
    if (panels.has(t.id)) return panels.get(t.id);
    const out = h('div.dx-result-body');
    const formCard = Card({ title: t.title, subtitle: t.cite, icon: t.icon }, t.form);
    const resultCard = Card({ title: `結果：${t.short}`, icon: 'logic', class: 'dx-result-card' }, out);
    const el = h('div.split.dx-tool', { dataset: { tool: t.id } }, formCard, h('div.sticky', resultCard));
    persist(env, t.fields, 'lt', t.id);
    const runner = liveRunner(env, { fields: () => [...sf, ...t.fields], target: out, compute: t.compute, render: t.render, summary: t.summary, missing: t.missing });
    watch(formCard, () => { if (t.conditional) t.conditional(); runner.schedule(); });
    if (t.conditional) t.conditional();
    runner.run();
    const panel = { el, runner };
    panels.set(t.id, panel); stage.append(el);
    return panel;
  }
  function choose(id, say) {
    active = id; store.set({ tool: id });
    tiles.forEach((b, k) => b.setAttribute('aria-pressed', String(k === id)));
    const panel = panelFor(tools.find((t) => t.id === id));
    panels.forEach((pn, k) => { pn.el.hidden = k !== id; });
    panel.runner.run();
    if (say) env.say(`已開啟：${tools.find((t) => t.id === id).title}`);
  }
  const sharedCard = Card({ title: '共用條件', icon: 'people', subtitle: '以下工具共用；請勿輸入姓名等可識別個人的資料。' },
    h('div.dx-shared', S.ageYears.el, h('div.dx-toggles', S.hiv.el, S.pregnant.el)));
  watch(sharedCard, () => { const pn = panels.get(active); if (pn) pn.runner.schedule(); });

  const picker = h('ul.dx-tools', tools.map((t, i) => {
    const b = h('button.dx-tool-btn', { type: 'button', 'aria-pressed': 'false', 'aria-controls': 'dx-tool-stage', onclick: () => choose(t.id, true) },
      h('span.dx-tool-ico', { 'aria-hidden': 'true' }, icon(t.icon)),
      h('span.dx-tool-text', h('span.dx-tool-name', h('span.dx-tool-n', { 'aria-hidden': 'true' }, `${i + 1}`), t.short), h('span.dx-tool-desc', t.desc)));
    tiles.set(t.id, b);
    return h('li', b);
  }));
  stage.id = 'dx-tool-stage';
  choose(active, false);

  return h('div.stack-lg',
    sharedCard,
    h('section.stack', { 'aria-labelledby': 'dx-tools-h' }, h('h2#dx-tools-h', '選擇工具'),
      h('p.muted.small', '依一般流程排列：篩檢對象 → 接觸者檢查 → 選擇與判讀檢驗 → 治療評估。'), picker),
    stage);

  /* ── 個別工具 ── */
  function riskTool() {
    const policy = checkboxGroup({ label: '政策推動對象（10.2.1）', name: 'policy', vertical: true, options: opts(LTBI_RISK_GROUPS) });
    const planned = checkboxGroup({ label: '規劃推動對象', name: 'planned', vertical: true, options: opts(LTBI_PLANNED_GROUPS) });
    return {
      id: 'risk', short: '風險族群', title: '風險族群篩檢對象', desc: '是否屬 LTBI 檢驗及治療推動對象', icon: 'people', cite: '指引 第十章 10.2.1',
      fields: [policy, planned], form: h('div.stack', policy.el, planned.el),
      compute: () => riskGroupScreening([...policy.value, ...planned.value]),
      summary: (r) => `篩檢對象判定：${r.statusLabel}`,
      render: (r) => h('div.stack',
        verdict({ tone: r.status === 'individual_assessment' ? 'info' : 'success', kicker: '族群判定', label: r.statusLabel, extra: h('p.dx-next-meta', CiteChip(r.cite, 'TW')) }),
        r.policy.length ? sec('政策推動對象', chips(r.policy.map((x) => x.label))) : null,
        r.planned.length ? sec('規劃推動對象', chips(r.planned.map((x) => x.label))) : null,
        AlertList(r.alerts), DecisionTrace(r.trace, { headingLevel: 3 })),
    };
  }

  function contactTool() {
    const f = {
      type: radioGroup({ label: '指標個案類型', name: 'type', vertical: true, value: 'pulmonary_culture_mtbc', options: [
        { value: 'pulmonary_culture_mtbc', label: '肺結核：培養鑑定為結核分枝桿菌群' },
        { value: 'pulmonary_culture_negative', label: '肺結核：培養陰性' },
        { value: 'extrapulmonary_only', label: '單純肺外結核' },
        { value: 'culture_pending', label: '培養結果未出' }] }),
      smearPositive: toggle({ label: '指標個案痰塗片陽性', name: 'smearPositive' }),
      naat: segmented({ label: '指標個案 NAAT', name: 'naat', options: TRI }),
      indexAge: numberField({ label: '指標個案年齡', name: 'indexAge', unit: '歲', min: 0, max: 120, hint: '可留空' }),
      resistance: segmented({ label: '指標個案抗藥性', name: 'resistance', options: [{ value: 'none', label: '非 MDR／RR' }, { value: 'mdr_rr', label: 'MDR-TB／RR-TB' }] }),
      chronicInfectious: toggle({ label: '指標個案為慢性傳染性結核病', name: 'chronicInfectious' }),
      household: toggle({ label: '接觸者為同住者', name: 'household' }),
      chronicDisease: toggle({ label: '接觸者具慢性疾病', name: 'chronicDisease' }),
      cxrNormal: toggle({ label: '接觸者 3 個月內胸部 X 光正常', name: 'cxrNormal' }),
      weeks: numberField({ label: '距終止有效暴露', name: 'weeks', unit: '週', min: 0, max: 520, hint: '可留空' }),
    };
    const list = Object.values(f);
    return {
      id: 'contact', short: '接觸者檢查', title: '接觸者檢查規劃', desc: '表 10-2：胸部 X 光、LTBI 檢驗與追蹤', icon: 'search', cite: '指引 第十章 表 10-2',
      fields: list,
      form: h('div.stack',
        h('fieldset.form-section.dx-group', h('legend', '指標個案'), f.type.el, f.smearPositive.el, f.naat.el, formGrid(f.indexAge), f.resistance.el, f.chronicInfectious.el),
        h('fieldset.form-section.dx-group', h('legend', '接觸者（年齡、懷孕見共用條件）'), h('div.dx-toggles', f.household.el, f.chronicDisease.el, f.cxrNormal.el), formGrid(f.weeks))),
      missing: needAge,
      compute: () => contactInvestigationPlan({
        index: { type: f.type.value, smearPositive: f.smearPositive.value, naat: f.naat.value, ageYears: f.indexAge.value, resistance: f.resistance.value, chronicInfectious: f.chronicInfectious.value },
        contact: { ageYears: age(), household: f.household.value, chronicDisease: f.chronicDisease.value, pregnant: S.pregnant.value, cxrNormalWithin3Months: f.cxrNormal.value, weeksSinceExposureEnded: f.weeks.value },
      }),
      summary: (r) => `接觸者檢查：${r.columnLabel}；LTBI 檢驗${r.ltbi.indicated ? '列為對象' : '未列為對象'}`,
      render: (r) => {
        const ready = r.ltbi.readyNow === true ? '已滿 8 週' : r.ltbi.readyNow === false ? '尚未滿 8 週' : null;
        const fu = r.extendedFollowUp;
        return h('div.stack',
          verdict({ tone: r.deferred ? 'warning' : 'info', kicker: '表 10-2 適用欄位', label: r.columnLabel, extra: h('p.dx-verdict-sub', `目的：${r.purpose}`) }),
          facts([
            { k: '胸部 X 光', v: r.cxr.required ? `${r.cxr.withinMonths} 個月內完成` : '暫緩', tone: r.cxr.required ? 'warning' : 'neutral', icon: 'calendar' },
            { k: 'LTBI 檢驗', v: r.ltbi.indicated ? (r.ltbi.test || '是') : '未列為對象', tone: r.ltbi.indicated ? 'warning' : 'neutral', icon: r.ltbi.indicated ? 'check' : 'info' },
            ready ? { k: '檢驗時點', v: ready, tone: 'neutral', icon: 'calendar' } : null,
          ]),
          KeyValue([
            ['暫緩接觸者檢查', yesNo(r.deferred)],
            ['3 個月內胸部 X 光正常', yesNo(r.cxr.waivedByRecentNormal)],
            r.ltbi.timing ? ['LTBI 檢驗時機', r.ltbi.timing] : null,
            ['第 12 個月胸部 X 光', r.month12Cxr.rule],
            fu ? ['延長追蹤', `每 ${fu.intervalMonths} 個月，至終止有效暴露後最長 ${fu.maxYearsAfterExposureEnd} 年${fu.referral ? `；${fu.referral}` : ''}`] : null,
          ]),
          cites(r.cite, 'TW'),
          AlertList(r.alerts), DecisionTrace(r.trace, { headingLevel: 3 }));
      },
    };
  }

  function testTool() {
    const igraFeasible = toggle({ label: '可執行 IGRA', name: 'igraFeasible', value: true });
    const newborn = toggle({ label: '新生兒暴露（胎兒時期至出生 30 日內）', name: 'newbornExposure' });
    return {
      id: 'test', short: '檢驗選擇', title: '依年齡選擇 LTBI 檢驗', desc: 'TST 或 IGRA（10.4.2）', icon: 'diagnosis', cite: '指引 第十章 10.4.2',
      fields: [igraFeasible, newborn], form: h('div.dx-toggles', igraFeasible.el, newborn.el), missing: needAge,
      compute: () => chooseLtbiTest({ ageYears: age(), igraFeasible: igraFeasible.value, newbornExposure: newborn.value }),
      summary: (r) => `建議檢驗：${r.label}`,
      render: (r) => h('div.stack',
        verdict({ tone: 'info', kicker: '建議檢驗工具', label: r.label, extra: h('p.dx-next-meta', CiteChip(r.cite, 'TW')) }),
        r.note ? Alert({ level: 'info', title: '說明', detail: r.note, cite: r.cite, source: 'TW' }) : null,
        DecisionTrace(r.trace, { headingLevel: 3 })),
    };
  }

  function tstTool() {
    const f = {
      indurationMm: numberField({ label: 'TST 硬結直徑', name: 'indurationMm', unit: 'mm', min: 0, max: 100, required: true }),
      bcg: bcgField('曾接種卡介苗'),
      immunosuppressed: toggle({ label: '免疫不全或接受免疫抑制治療', name: 'immunosuppressed' }),
      yearsSinceBcg: numberField({ label: '距卡介苗接種', name: 'yearsSinceBcg', unit: '年', min: 0, max: 120, hint: '用於第八章 8.3 比較；可留空' }),
      tbRiskFactors: toggle({ label: '具結核病危險因子（第八章 8.3）', name: 'tbRiskFactors' }),
    };
    const list = Object.values(f);
    return {
      id: 'tst', short: 'TST 判讀', title: '結核菌素皮膚測驗（TST）判讀', desc: '第十章與第八章臨界值比較', icon: 'audit', cite: '指引 第十章 10.2.3；第八章 8.3',
      fields: list, form: h('div.stack', formGrid(f.indurationMm, f.yearsSinceBcg), f.bcg.el, h('div.dx-toggles', f.immunosuppressed.el, f.tbRiskFactors.el)),
      missing: () => [...(f.indurationMm.value == null ? ['TST 硬結直徑'] : []), ...(f.bcg.value == null ? ['曾接種卡介苗'] : [])],
      compute: () => {
        const i = { indurationMm: f.indurationMm.value, bcgVaccinated: f.bcg.value, hiv: S.hiv.value, immunosuppressed: f.immunosuppressed.value, tbRiskFactors: f.tbRiskFactors.value };
        if (age() != null) i.ageYears = age();
        if (f.yearsSinceBcg.value != null) i.yearsSinceBcg = f.yearsSinceBcg.value;
        return interpretTst(i);
      },
      summary: (r) => `TST 判讀：${r.label}${r.alerts.some((x) => x.code === 'LT-TST-DISCREPANCY') ? '；第八章與第十章結論不同' : ''}`,
      render: (r) => h('div.stack',
        verdict({ tone: r.positive === false ? 'info' : 'warning', kicker: r.cutoffMm != null ? '依第十章判讀' : '卡介苗接種史不明', label: r.label,
          extra: h('p.dx-verdict-sub', r.cutoffMm != null ? `硬結 ${f.indurationMm.value} mm；臨界值 ${r.cutoffMm} mm` : `硬結 ${f.indurationMm.value} mm；兩種判讀並列如下`) }),
        AlertList(r.alerts),
        tstReadings(r),
        tstGauge(f.indurationMm.value, r),
        r.ch8 ? KeyValue([['第八章 8.3', `臨界值 ${r.ch8.cutoffMm} mm → ${r.ch8.positive ? '陽性' : '陰性'}`]]) : h('p.small.muted', '第八章 8.3 判讀：資料不足以套用（需確知接種史，以及年齡與距接種年數或危險因子）。'),
        h('p.dx-next-meta', CiteChip(r.cite, 'TW'), r.ch8 ? CiteChip(r.ch8.cite, 'TW') : null),
        typeof r.positive === 'boolean' ? carryButton(() => (r.positive ? 'tst_positive' : 'negative'), 'TST') : null,
        DecisionTrace(r.trace, { headingLevel: 3 })),
    };
  }

  function igraTool() {
    const f = {
      result: radioGroup({ label: 'IGRA 結果', name: 'result', required: true, options: [{ value: 'positive', label: '陽性' }, { value: 'negative', label: '陰性' }, { value: 'indeterminate', label: '無法判讀（indeterminate）' }] }),
      nil: numberField({ label: 'Nil', name: 'nil', unit: 'IU/mL', min: 0, max: 100, hint: 'indeterminate 時填寫' }),
      mitogenMinusNil: numberField({ label: 'Mitogen − Nil', name: 'mitogenMinusNil', unit: 'IU/mL', min: -100, max: 100, hint: 'indeterminate 時填寫' }),
      immunosuppressed: toggle({ label: '免疫不全或接受免疫抑制治療', name: 'immunosuppressed' }),
      cd4: numberField({ label: 'CD4', name: 'cd4', unit: 'cells/µL', min: 0, max: 5000, hint: '愛滋感染者可填；可留空' }),
      isContact: radioGroup({ label: '是否為結核病接觸者', name: 'isContact', options: [{ value: true, label: '是' }, { value: false, label: '否' }], hint: '陰性結果的後續處置依此而定（年齡見共用條件）' }),
      weeks: numberField({ label: '距終止有效暴露', name: 'weeks', unit: '週', min: 0, max: 520, hint: '接觸者陰性結果必填' }),
    };
    const list = Object.values(f);
    const jump = { isContact: f.isContact, ageYears: S.ageYears, weeksSinceExposureEnded: f.weeks };
    const FU_TONE = { refer_for_treatment_evaluation: 'warning', treat_after_excluding_tb: 'warning', repeat_test: 'warning', window_prophylaxis_retest: 'warning', retest_at_8_weeks: 'warning', stop_prophylaxis: 'info', observe: 'info', risk_group_negative: 'info' };
    return {
      id: 'igra', short: 'IGRA 判讀', title: '丙型干擾素釋放試驗（IGRA）判讀', desc: '含 indeterminate 處理', icon: 'audit', cite: '指引 第十章 10.2.3',
      fields: list, form: h('div.stack', f.result.el, formGrid(f.nil, f.mitogenMinusNil), h('fieldset.form-section.dx-group', h('legend', '陰性結果之情境'), f.isContact.el, formGrid(f.weeks)), f.immunosuppressed.el, formGrid(f.cd4)),
      conditional: () => { const ind = f.result.value === 'indeterminate'; f.nil.el.hidden = !ind; f.mitogenMinusNil.el.hidden = !ind; f.weeks.el.hidden = f.isContact.value === false; },
      missing: () => (f.result.value == null ? ['IGRA 結果'] : []),
      compute: () => interpretIgra({ result: f.result.value, nil: f.nil.value, mitogenMinusNil: f.mitogenMinusNil.value, hiv: S.hiv.value, immunosuppressed: f.immunosuppressed.value, cd4: f.cd4.value,
        isContact: typeof f.isContact.value === 'boolean' ? f.isContact.value : undefined,
        ageYears: age() ?? undefined, weeksSinceExposureEnded: f.isContact.value === false ? undefined : (f.weeks.value ?? undefined) }),
      summary: (r) => (r.status === 'needs_input' ? `IGRA 陰性，資料不足：請補充 ${r.missing.map((m) => m.label).join('、')}` : `IGRA 判讀：${r.followUpLabel}；${r.action}`),
      render: (r) => h('div.stack',
        r.status === 'needs_input'
          ? verdict({ tone: 'warning', kicker: `IGRA 陰性：${r.followUpLabel}`, label: '尚無法給出處置建議',
            extra: [h('p.dx-verdict-sub', '請補充下列資料：'), h('ul.dx-missing', r.missing.map((m) => h('li', h('span', m.label),
              jump[m.field] ? Button(`前往「${fieldLabel(jump[m.field])}」`, { small: true, icon: 'arrow', onClick: () => jump[m.field].focus() }) : null)))] })
          : verdict({ tone: FU_TONE[r.followUp] || 'info', kicker: `IGRA ${{ positive: '陽性', negative: '陰性', indeterminate: '無法判讀' }[r.result]}：${r.followUpLabel}`, label: r.action }),
        r.status === 'needs_input' ? null : facts([
          { k: '後續處置', v: r.followUpLabel, tone: 'neutral', icon: 'arrow' },
          { k: '視為陽性', v: yesNo(r.treatAsPositive), tone: 'neutral', icon: r.treatAsPositive ? 'check' : 'info' },
          { k: '需再檢驗或重新採檢', v: yesNo(r.repeat), tone: 'neutral', icon: r.repeat ? 'check' : 'info' },
        ]),
        AlertList(r.alerts), cites(r.cite, 'TW'),
        igraCarry(r) ? carryButton(() => igraCarry(r), 'IGRA') : null,
        DecisionTrace(r.trace, { headingLevel: 3 })),
    };
  }

  function pathwayTool() {
    const f = {
      clinical: radioGroup({ label: '臨床與胸部 X 光判讀', name: 'clinical', vertical: true, required: true, options: [
        { value: 'suspect_tb', label: '臨床或 X 光強烈懷疑結核病' },
        { value: 'cannot_exclude', label: '臨床無症狀但 X 光無法排除結核病' },
        { value: 'normal', label: 'X 光正常' }] }),
      cxrWithin1Month: toggle({ label: '有最近 1 個月內胸部 X 光', name: 'cxrWithin1Month' }),
      testResult: radioGroup({ label: 'LTBI 檢驗結果（TST／IGRA）', name: 'testResult', vertical: true, value: 'not_done', options: opts(LTBI_TEST_RESULT_OPTIONS), hint: 'IGRA 無法判定（indeterminate）請先用「IGRA 判讀」確認' }),
      weeks: numberField({ label: '距終止有效暴露', name: 'weeks', unit: '週', min: 0, max: 520, hint: '可留空' }),
      newbornExposure: toggle({ label: '新生兒暴露', name: 'newbornExposure' }),
      igraFeasible: toggle({ label: '可執行 IGRA', name: 'igraFeasible', value: true }),
      indexUnclear: toggle({ label: '指標個案病情不明朗或家屬有疑慮', name: 'indexUnclear' }),
      priorRegimen: selectField({ label: '先前已接受之處方', name: 'priorRegimen', options: [{ value: '', label: '無' }, ...Object.entries(PRIOR_REGIMEN_OPTIONS).map(([value, o]) => ({ value, label: o.label }))] }),
    };
    env.pathway = f;
    const list = Object.values(f);
    return {
      id: 'pathway', short: '治療評估', title: '接觸者 LTBI 治療評估流程', desc: '圖 10-1：是否進入 LTBI 治療', icon: 'shield', cite: '指引 第十章 圖 10-1',
      fields: list,
      form: h('div.stack', f.clinical.el, f.cxrWithin1Month.el, f.testResult.el, formGrid(f.weeks, f.priorRegimen), h('div.dx-toggles', f.newbornExposure.el, f.igraFeasible.el, f.indexUnclear.el)),
      missing: () => [...needAge(), ...(f.clinical.value == null ? ['臨床與胸部 X 光判讀'] : [])],
      compute: () => assessLtbiPathway({
        ageYears: age(), clinical: f.clinical.value, cxrWithin1Month: f.cxrWithin1Month.value, testResult: Object.hasOwn(LTBI_TEST_RESULT_OPTIONS, f.testResult.value ?? '') ? f.testResult.value : 'not_done',
        weeksSinceExposureEnded: f.weeks.value, newbornExposure: f.newbornExposure.value, igraFeasible: f.igraFeasible.value,
        pregnant: S.pregnant.value, hiv: S.hiv.value, indexUnclearOrFamilyHesitant: f.indexUnclear.value, priorRegimen: Object.hasOwn(PRIOR_REGIMEN_OPTIONS, f.priorRegimen.value || '') ? f.priorRegimen.value : null,
      }),
      summary: (r) => `治療評估：${r.decision.label}${r.blocked && r.pendingDecision ? `；完成胸部 X 光後：${r.pendingDecision.label}` : ''}`,
      render: (r) => h('div.stack',
        verdict({ tone: DECISION_TONE[r.decision.code] || 'info', kicker: `圖 10-1 判定：${LTBI_DECISION_LABELS[r.decision.code] || '判定'}`, label: r.decision.label }),
        facts([
          { k: '檢驗結果', v: r.testResultLabel, tone: 'neutral', icon: 'audit' },
          r.resolvedTest ? { k: '判讀依據之檢驗', v: r.resolvedTest, tone: 'neutral', icon: 'diagnosis' } : null,
          r.recommendedTest ? { k: '建議檢驗', v: TEST_NAME[r.recommendedTest] || r.recommendedTest, tone: 'neutral', icon: 'search' } : null,
          r.priorRegimenLabel ? { k: '先前處方', v: r.priorRegimenLabel, tone: 'neutral', icon: 'pill' } : null,
        ]),
        r.blocked && r.pendingDecision ? verdict({ tone: DECISION_TONE[r.pendingDecision.code] || 'info', kicker: `完成胸部 X 光後之判定：${LTBI_DECISION_LABELS[r.pendingDecision.code] || ''}`, label: r.pendingDecision.label }) : null,
        !r.blocked && STARTS_DRUGS.has(r.decision.code) ? h('div.dx-cta',
          h('p', h('strong', '下一步：選擇 LTBI 處方'), h('br'), h('span.small', r.regimenNote)),
          Button('前往 LTBI 處方', { variant: 'primary', icon: 'pill', onClick: () => ctx.navigate('/ltbi') })) : h('p.small.muted', r.regimenNote),
        r.nextSteps.length ? sec('下一步', stepsList(r.nextSteps)) : null,
        AlertList(r.alerts), cites(r.cite, 'TW'),
        DecisionTrace(r.trace, { headingLevel: 3 })),
    };
  }

  function infantTool() {
    const f = {
      exposureAge: segmented({ label: '暴露時年齡', name: 'exposureAge', options: [{ value: 'newborn', label: '新生兒（出生 30 日內）' }, { value: 'infant', label: '30 日至 2 歲' }], hint: '新生兒含胎兒時期之暴露' }),
      bcg: bcgField('已接種卡介苗'),
      immunocompromised: toggle({ label: '免疫不全', name: 'immunocompromised' }),
      tst1Mm: numberField({ label: '第 1 次 TST', name: 'tst1Mm', unit: 'mm', min: 0, max: 100, hint: '30 日至 2 歲；未做可留空' }),
      tst1At8: toggle({ label: '第 1 次 TST 時已終止有效暴露滿 8 週', name: 'tst1At8' }),
      tst2Mm: numberField({ label: '第 2 次 TST（新生兒：完成預防性治療後）', name: 'tst2Mm', unit: 'mm', min: 0, max: 100, hint: '未做可留空' }),
    };
    const list = Object.values(f);
    return {
      id: 'infant', short: '嬰幼兒接觸者', title: '嬰幼兒接觸者處置', desc: '表 8-4：TST 與卡介苗', icon: 'people', cite: '指引 第八章 表 8-4',
      fields: list,
      form: h('div.stack', f.exposureAge.el, f.bcg.el, f.immunocompromised.el, formGrid(f.tst1Mm, f.tst2Mm), f.tst1At8.el),
      missing: () => (f.bcg.value == null ? ['已接種卡介苗'] : []),
      conditional: () => { const inf = f.exposureAge.value === 'infant'; f.tst1Mm.el.hidden = !inf; f.tst1At8.el.hidden = !inf; f.immunocompromised.el.hidden = !inf; },
      compute: () => infantContactPlan({ exposureAge: f.exposureAge.value, bcgVaccinated: f.bcg.value, immunocompromised: f.immunocompromised.value, tst1Mm: f.tst1Mm.value, tst1AtOrAfter8WeeksFromExposureEnd: f.tst1At8.value, tst2Mm: f.tst2Mm.value }),
      summary: (r) => `嬰幼兒處置：${r.ltbi.label}`,
      render: (r) => h('div.stack',
        verdict({ tone: 'warning', kicker: 'LTBI 處置', label: r.ltbi.label, extra: r.ltbi.cutoffMm != null ? h('p.dx-verdict-sub', `TST 臨界值 ${r.ltbi.cutoffMm} mm`) : null }),
        verdict({ tone: r.bcg.give === true ? 'warning' : 'info', kicker: `卡介苗：${r.bcg.give === true ? '建議接種' : r.bcg.give === false ? '無須接種' : '尚待判定'}`, label: r.bcg.label }),
        AlertList(r.alerts),
        sec('處置步驟（表 8-4）', stepStates(r.steps)),
        cites(r.cite, 'TW'), DecisionTrace(r.trace, { headingLevel: 3 })),
    };
  }

  function liverTool() {
    const f = {
      riskConditions: checkboxGroup({ label: '肝病風險因子', name: 'riskConditions', options: LIVER_RISKS, hint: '沒有則不勾選' }),
      baselineAbnormalAny: segmented({ label: '35 歲以上基礎檢驗', name: 'baselineAbnormalAny', options: [{ value: 'unknown', label: '尚未檢驗' }, { value: 'abnormal', label: '任一異常' }, { value: 'normal', label: '均無異常' }] }),
      baselineUlnMultiple: numberField({ label: '治療前 ALT', name: 'baselineUlnMultiple', unit: '× ULN', min: 0, max: 100, hint: '正常值上限之倍數；可留空' }),
      currentUlnMultiple: numberField({ label: '目前 ALT', name: 'currentUlnMultiple', unit: '× ULN', min: 0, max: 100, hint: '可留空' }),
      currentVsBaselineMultiple: numberField({ label: '目前為治療前之倍數', name: 'currentVsBaselineMultiple', unit: '倍', min: 0, max: 100, hint: '可留空' }),
      totalBilirubin: numberField({ label: 'Total bilirubin', name: 'totalBilirubin', unit: 'mg/dL', min: 0, max: 60, hint: '可留空' }),
      hepatitisSymptoms: toggle({ label: '有肝炎症狀', name: 'hepatitisSymptoms' }),
    };
    const list = Object.values(f);
    const BASE = { unknown: null, abnormal: true, normal: false };
    return {
      id: 'liver', short: '肝功能監測', title: 'LTBI 治療肝功能監測', desc: '圖 10-2：基礎檢驗與肝炎定義', icon: 'warning', cite: '指引 第十章 圖 10-2、10.2.6',
      fields: list,
      form: h('div.stack', f.riskConditions.el, f.baselineAbnormalAny.el,
        h('fieldset.form-section.dx-group', h('legend', '治療中檢驗（判斷是否符合肝炎定義）'), formGrid(f.baselineUlnMultiple, f.currentUlnMultiple, f.currentVsBaselineMultiple, f.totalBilirubin), f.hepatitisSymptoms.el)),
      missing: needAge,
      compute: () => ltbiLiverMonitoring({
        ageYears: age(), riskConditions: f.riskConditions.value, baselineAbnormalAny: BASE[f.baselineAbnormalAny.value] ?? null,
        baselineUlnMultiple: f.baselineUlnMultiple.value, currentUlnMultiple: f.currentUlnMultiple.value, currentVsBaselineMultiple: f.currentVsBaselineMultiple.value,
        hepatitisSymptoms: f.hepatitisSymptoms.value, totalBilirubin: f.totalBilirubin.value,
      }),
      summary: (r) => `肝功能監測：${r.plan.label}${r.hepatitis ? `；${r.hepatitis.meetsDefinition ? '符合肝炎定義' : '未達肝炎定義'}` : ''}`,
      render: (r) => h('div.stack',
        verdict({ tone: r.plan.group === 'under35' || r.plan.group === 'age35' ? 'info' : 'warning', kicker: '監測分組', label: r.plan.label, extra: [h('p.dx-verdict-sub', r.plan.schedule), h('p.dx-next-meta', CiteChip(r.plan.cite, 'TW'))] }),
        r.plan.baselineTests.length ? sec('治療前基礎檢驗', chips(r.plan.baselineTests)) : null,
        r.hepatitis ? verdict({ tone: r.hepatitis.meetsDefinition ? 'danger' : 'success', kicker: '肝炎定義', label: r.hepatitis.meetsDefinition ? '符合肝炎定義' : '未達肝炎定義',
          extra: [r.hepatitis.reasons.length ? h('ul.dx-reasons', r.hepatitis.reasons.map((x) => h('li', x))) : null, h('p.dx-verdict-sub', r.hepatitis.action)] }) : null,
        cites(r.cite, 'TW'), DecisionTrace(r.trace, { headingLevel: 3 })),
    };
  }

  /** 將檢驗判讀結果帶入「治療評估」（只帶入陰／陽性，不帶入任何識別資料）。 */
  function carryButton(get, what) {
    return h('div.row.no-print', Button(`將 ${what} 結果帶入治療評估`, { small: true, icon: 'arrow', onClick: () => {
      const v = get(); if (!v) return;
      choose('pathway', false);
      env.pathway.testResult.value = v;
      env.pathway.testResult.el.dispatchEvent(new Event('change', { bubbles: true }));
      tiles.get('pathway').focus();
      env.say(`已將 ${what} ${v === 'positive' ? '陽性' : '陰性'} 帶入治療評估`);
    } }));
  }
}

const IGRA_CARRY = { positive: 'igra_positive', negative: 'negative' };
/** IGRA 判讀 → 圖 10-1 之 testResult（依 API：indeterminate 且 treatAsPositive → indeterminate_low_mitogen）。 */
function igraCarry(r) {
  if (r.status === 'needs_input') return null;
  if (r.result === 'indeterminate') return r.treatAsPositive ? 'indeterminate_low_mitogen' : null;
  return IGRA_CARRY[r.result] || null;
}
const STEP_STATE = { done: ['check', '已完成'], current: ['arrow', '目前'], pending: ['calendar', '待辦'], skipped: ['close', '不適用'] };
function stepStates(steps) {
  return h('ol.dx-states', steps.map((x) => { const [ico, txt] = STEP_STATE[x.state] || ['info', '']; return h('li', { class: `is-${x.state}` }, h('span.dx-state', icon(ico), txt), h('span.dx-state-text', x.text)); }));
}
/** TST 兩種卡介苗判讀並列（接種史不明時不把 null 當陰性）。 */
function tstReadings(r) {
  const applies = (k) => (r.bcgStatus === true && k === 'vaccinated') || (r.bcgStatus === false && k === 'unvaccinated');
  return h('div.dx-readings', { role: 'group', 'aria-label': '依卡介苗接種史之兩種判讀' }, ['vaccinated', 'unvaccinated'].map((k) => {
    const x = r.readings[k];
    return h('div.dx-reading', { class: `${x.positive ? 'is-pos' : 'is-neg'}${applies(k) ? ' is-applied' : ''}` },
      h('span.dx-reading-k', `若${x.label}`), h('span.dx-reading-v', icon(x.positive ? 'warning' : 'info'), x.positive ? '陽性' : '陰性'),
      h('span.small.muted', `臨界值 ${x.cutoffMm} mm`), applies(k) ? h('span.badge.tone-primary', icon('check'), '適用') : null);
  }));
}

/** TST 量尺：硬結與臨界值（接種史不明時畫出兩種臨界值）；文字替代見 aria-label 與圖說。 */
function tstGauge(mm, r) {
  const solid = r.cutoffMm != null
    ? [{ v: r.cutoffMm, t: `第十章 ${r.cutoffMm}` }]
    : [{ v: r.readings.vaccinated.cutoffMm, t: `已接種 ${r.readings.vaccinated.cutoffMm}` }, { v: r.readings.unvaccinated.cutoffMm, t: `未接種 ${r.readings.unvaccinated.cutoffMm}` }];
  const all = [mm, ...solid.map((c) => c.v), r.ch8?.cutoffMm || 0];
  const max = Math.max(20, Math.ceil((Math.max(...all) + 5) / 5) * 5);
  const W = 320; const x = (v) => 12 + (Math.min(v, max) / max) * (W - 24);
  const ticks = []; for (let t = 0; t <= max; t += 5) ticks.push(t);
  const label = `量尺：硬結 ${mm} mm；${solid.map((c) => `${c.t} mm`).join('；')}${r.ch8 ? `；第八章 ${r.ch8.cutoffMm} mm` : ''}`;
  const showCh8Label = r.ch8 && !solid.some((c) => c.v === r.ch8.cutoffMm);
  return h('figure.dx-gauge',
    h('svg', { viewBox: `0 0 ${W} 74`, role: 'img', 'aria-label': label },
      h('rect.dx-g-track', { x: 12, y: 30, width: W - 24, height: 10, rx: 5 }),
      h('rect.dx-g-fill', { x: 12, y: 30, width: Math.max(0, x(mm) - 12), height: 10, rx: 5 }),
      ticks.map((t) => h('text.dx-g-tick', { x: x(t), y: 56, 'text-anchor': 'middle' }, String(t))),
      solid.map((c) => [h('line.dx-g-cut10', { x1: x(c.v), x2: x(c.v), y1: 18, y2: 46 }), h('text.dx-g-lab', { x: x(c.v), y: 13, 'text-anchor': 'middle' }, c.t)]),
      r.ch8 ? h('line.dx-g-cut8', { x1: x(r.ch8.cutoffMm), x2: x(r.ch8.cutoffMm), y1: 22, y2: 48 }) : null,
      showCh8Label ? h('text.dx-g-lab', { x: x(r.ch8.cutoffMm), y: 70, 'text-anchor': 'middle' }, `第八章 ${r.ch8.cutoffMm}`) : null,
      h('circle.dx-g-dot', { cx: x(mm), cy: 35, r: 7 })),
    h('figcaption.small.muted', `● 硬結 ${mm} mm　｜　實線：${r.cutoffMm != null ? '第十章臨界值' : '已接種／未接種之臨界值'}${r.ch8 ? '　｜　虛線：第八章臨界值' : ''}（單位 mm）`));
}

/* ═════════════════════ 互動流程圖 ═════════════════════ */

const FLOW_CHOICES = [{ value: 'tb-diagnosis', label: '圖 3-1 疑似肺結核' }, { value: 'ltbi-pathway', label: '圖 10-1 LTBI 治療評估' }];
const NODE_TYPE = { start: '起點', decision: '判斷', action: '處置', result: '結果' };
const kids = (n) => (n.type === 'decision' ? n.options.map((o) => o.next) : n.next ? [n.next] : []);

function layout(flow) {
  // 最長路徑分層（流程圖為 DAG），層內依首次走訪順序。
  const order = []; const seen = new Set();
  const visit = (id) => { if (seen.has(id)) return; seen.add(id); kids(flow.nodes[id]).forEach(visit); order.push(id); };
  visit(flow.start); order.reverse();
  const depth = { [flow.start]: 0 };
  order.forEach((id) => kids(flow.nodes[id]).forEach((k) => { depth[k] = Math.max(depth[k] ?? 0, depth[id] + 1); }));
  const bfs = []; const q = [flow.start]; const qs = new Set(q);
  while (q.length) { const id = q.shift(); bfs.push(id); kids(flow.nodes[id]).forEach((k) => { if (!qs.has(k)) { qs.add(k); q.push(k); } }); }
  const layers = [];
  bfs.forEach((id) => { (layers[depth[id]] ||= []).push(id); });
  const edges = [];
  order.forEach((id) => { const uniq = new Set(kids(flow.nodes[id])); uniq.forEach((k) => edges.push([id, k])); });
  return { layers: layers.filter(Boolean), edges };
}

function flowTab(ctx, env) {
  const chooser = segmented({ label: '選擇流程圖', name: 'flowId', options: FLOW_CHOICES, value: store.get('flow')?.id || 'tb-diagnosis' });
  const holder = h('div.stack');
  let ro = null;
  env.cleanups.push(() => ro?.disconnect());

  function build(flowId) {
    ro?.disconnect();
    const flow = getFlow(flowId);
    const saved = store.get('flow') || {};
    let choices = Array.isArray(saved.choices?.[flowId]) ? saved.choices[flowId] : [];
    try { walkFlow(flowId, choices); } catch { choices = []; }
    const { layers, edges } = layout(flow);
    const btns = new Map();
    const svg = h('svg.flow-edges', { 'aria-hidden': 'true', focusable: 'false' });
    const map = h('div.flow-map', svg, layers.map((ids) => h('div.flow-layer', ids.map((id) => {
      const n = flow.nodes[id];
      const b = h('button.flow-node', { type: 'button', class: `type-${n.type}${n.tone ? ` tone-${n.tone}` : ''}`, dataset: { id }, onclick: () => jump(id) },
        h('span.flow-node-type', NODE_TYPE[n.type] || n.type, h('span.sr-only', '：')), h('span.flow-node-text', n.text),
        h('span.flow-node-state'));
      btns.set(id, b);
      return b;
    }))));
    const current = h('div.flow-current');
    const pathList = h('ol.flow-path');
    const pathCount = h('span.trace-count');
    const back = Button('上一步', { small: true, onClick: () => set(choices.slice(0, -1), true) });
    const restart = Button('重新開始', { small: true, variant: 'ghost', onClick: () => set([], true) });
    const curHead = h('h3.flow-cur-head', { tabindex: '-1' }, '目前步驟');

    function set(next, focus) {
      choices = next;
      const all = { ...(store.get('flow')?.choices || {}) }; all[flowId] = choices;
      store.set({ flow: { id: flowId, choices: all } });
      update();
      if (focus) curHead.focus();
    }
    function decisionsBefore(path, idx) { return path.slice(0, idx).filter((id) => flow.nodes[id].type === 'decision').length; }
    function bfsFrom(startId, prefix, target) {
      const q = [[startId, prefix]]; const seenIds = new Set([startId]);
      while (q.length) {
        const [id, ch] = q.shift();
        if (id === target) return ch;
        const n = flow.nodes[id];
        const nexts = n.type === 'decision' ? n.options.map((o, i) => [o.next, [...ch, i]]) : n.next ? [[n.next, ch]] : [];
        nexts.forEach(([k, c]) => { if (!seenIds.has(k)) { seenIds.add(k); q.push([k, c]); } });
      }
      return null;
    }
    function jump(id) {
      const { path, end } = walkFlow(flowId, choices);
      const idx = path.indexOf(id);
      let next;
      if (idx >= 0) next = choices.slice(0, decisionsBefore(path, idx));
      else next = bfsFrom(end.id, choices, id) || bfsFrom(flow.start, [], id);
      if (next) set(next, false);
    }

    let quiet = true;
    function update() {
      const w = walkFlow(flowId, choices);
      const onPath = new Set(w.path);
      btns.forEach((b, id) => {
        const cur = id === w.end.id; const passed = onPath.has(id) && !cur;
        b.classList.toggle('is-path', passed); b.classList.toggle('is-current', cur);
        if (cur) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
        b.querySelector('.flow-node-state').replaceChildren(
          cur ? h('span.flow-badge', icon('arrow'), '目前', h('span.sr-only', '位置')) : passed ? h('span.flow-badge.is-passed', icon('check'), h('span.sr-only', '已經過')) : '');
      });
      // 目前步驟
      const n = w.end;
      const body = [];
      if (n.type === 'decision') {
        body.push(h('p.flow-q', n.text), n.detail ? h('p.small.muted', n.detail) : null,
          h('ul.flow-options', n.options.map((o, i) => h('li', h('button.btn.flow-opt', { type: 'button', onclick: () => set([...choices, i], true) }, h('span', o.label), icon('arrow'))))));
      } else {
        body.push(h('div.dx-verdict', { class: `tone-${n.tone || 'info'}` }, h('span.dx-verdict-icon', { 'aria-hidden': 'true' }, icon(TONE_ICON[n.tone] || 'info')),
          h('div.dx-verdict-body', h('p.dx-kicker', '流程終點'), h('p.dx-verdict-label', n.text), n.detail ? h('p.dx-verdict-sub', n.detail) : null)));
      }
      body.push(h('p.dx-next-meta', CiteChip(n.cite, flow.source)));
      mount(current, curHead, body, h('div.row.no-print', back, restart));
      back.disabled = choices.length === 0;
      // 已走路徑（文字版）
      let k = 0;
      mount(pathList, w.path.map((id, i) => {
        const node = flow.nodes[id];
        let chosen = null; let rewind = null;
        if (node.type === 'decision' && i < w.path.length - 1) {
          const ci = choices[k]; const at = k; k += 1;
          chosen = h('span.flow-chosen', icon('arrow'), `選擇：${node.options[ci].label}`);
          rewind = Button('改選此步', { small: true, variant: 'ghost', onClick: () => set(choices.slice(0, at), true) });
        }
        return h('li', { class: i === w.path.length - 1 ? 'is-current' : '' }, h('span.flow-path-type', NODE_TYPE[node.type]), h('span.flow-path-text', node.text), chosen, rewind);
      }));
      pathCount.textContent = `共 ${w.path.length} 個節點`;
      requestAnimationFrame(drawEdges);
      if (!quiet) env.say(n.type === 'result' ? `流程終點：${n.text}` : `目前步驟：${n.text}`);
      quiet = false;
    }

    function drawEdges() {
      if (!map.isConnected || !map.offsetParent) return;
      const W = map.clientWidth; const H = map.clientHeight;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
      const mr = map.getBoundingClientRect();
      const w = walkFlow(flowId, choices);
      const pairs = new Set(w.path.slice(1).map((id, i) => `${w.path[i]}>${id}`));
      const pathEls = [];
      edges.forEach(([a, b]) => {
        const ra = btns.get(a).getBoundingClientRect(); const rb = btns.get(b).getBoundingClientRect();
        const x1 = ra.left + ra.width / 2 - mr.left; const y1 = ra.bottom - mr.top;
        const x2 = rb.left + rb.width / 2 - mr.left; const y2 = rb.top - mr.top - 2;
        const dy = Math.max(14, (y2 - y1) / 2);
        const on = pairs.has(`${a}>${b}`);
        const cls = on ? 'is-path' : '';
        pathEls.push(h('path', { class: `flow-edge ${cls}`, d: `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}` }),
          h('polygon', { class: `flow-arrow ${cls}`, points: `${x2 - 5},${y2 - 8} ${x2 + 5},${y2 - 8} ${x2},${y2}` }));
      });
      // 路徑上的邊畫在最上層
      pathEls.sort((p, q) => Number(p.classList.contains('is-path')) - Number(q.classList.contains('is-path')));
      svg.replaceChildren(...pathEls);
    }

    const textAlt = Disclosure({ summary: '流程圖文字版（所有節點與分支）', icon: 'book' },
      h('ol.flow-alt', layers.flat().map((id) => {
        const n = flow.nodes[id];
        return h('li',
          h('strong', `${NODE_TYPE[n.type]}：`), n.text, n.detail ? h('span.small.muted', `（${n.detail}）`) : null,
          n.type === 'decision' ? h('ul', n.options.map((o) => h('li', `${o.label} → ${flow.nodes[o.next].text}`)))
            : n.next ? h('ul', h('li', `→ ${flow.nodes[n.next].text}`)) : null);
      })));

    mount(holder,
      h('div.flow-head', h('p', h('strong', flow.title), '　', h('span.muted', flow.description)), cites(flow.cite, flow.source)),
      h('div.flow-grid',
        Card({ title: '逐步走訪', icon: 'logic', level: 3, class: 'flow-cur-card' }, current),
        Card({ title: '已走路徑', subtitle: '可回到任一判斷點改選', icon: 'check', level: 3 }, h('p.small.muted', pathCount), pathList)),
      Card({ title: '流程圖', subtitle: '點選任一節點可直接跳到該處；粗線為目前路徑', icon: 'diagnosis', level: 3, class: 'flow-map-card' },
          h('div.flow-legend.small', h('span', h('span.flow-key.k-cur'), '目前位置'), h('span', h('span.flow-key.k-path'), '已經過（✓）'), h('span', h('span.flow-key.k-node'), '其他節點')),
          map),
      textAlt);
    update();
    ro = new ResizeObserver(() => requestAnimationFrame(drawEdges));
    ro.observe(map);
  }

  chooser.on((id) => { store.set({ flow: { ...(store.get('flow') || {}), id } }); build(id); env.say(`已切換流程圖：${getFlow(id).title}`); });
  build(chooser.value);
  return h('div.stack-lg',
    Card({ title: '互動流程圖', icon: 'logic', subtitle: '以鍵盤或滑鼠逐步走訪指引流程圖；所有內容皆有文字版。' }, chooser.el),
    holder);
}

/* ═════════════════════ View ═════════════════════ */

export default {
  title: '診斷輔助',
  lead: '疑似結核病的逐步評估、潛伏結核感染（LTBI）檢驗判讀與指引流程圖；每項結果都附出處與可查詢的決策邏輯。',
  render(container, ctx) {
    const env = { cleanups: [], pathway: null, t: null };
    env.say = (msg, assertive = false) => { clearTimeout(env.t); env.t = setTimeout(() => ctx.announce(msg, { assertive }), 500); };
    env.cleanups.push(() => clearTimeout(env.t));

    const TABS = [
      { id: 'tb', label: '活動性結核病', content: () => tbTab(ctx, env) },
      { id: 'ltbi', label: '潛伏結核感染（LTBI）', content: () => ltbiTab(ctx, env) },
      { id: 'flow', label: '互動流程圖', content: () => flowTab(ctx, env) },
    ];
    const q = ctx.query?.get('tab');
    const selected = TABS.some((t) => t.id === q) ? q : (TABS.some((t) => t.id === store.get('tab')) ? store.get('tab') : 'tb');
    const tabs = Tabs({ label: '診斷輔助功能', tabs: TABS, selected, onChange: (id) => { store.set({ tab: id }); } });

    container.append(h('div.stack-lg.dx',
      h('p.dx-privacy.small', icon('lock', { size: 16 }), '輸入內容只保存在這台裝置的瀏覽器；請勿輸入姓名、病歷號等可識別個人的資料。結果為依指引整理之輔助資訊，不能取代臨床判斷。'),
      tabs));
    return () => env.cleanups.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  },
};
