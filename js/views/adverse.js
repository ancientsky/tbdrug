// 不良反應（#/adverse）：肝毒性判定、其他不良反應處置、重新給藥／減敏時程（表 5-1、5-2）、替代處方（表 5-3）。
// 判定與劑量皆來自 js/engine（assessHepatitis、assessAdr、rechallengeSchedule、intoleranceRegimen、TABLE_5_3）。
import {
  h, icon, mount, fmt, Card, Alert, AlertList, Badge, CiteChip, Tabs, DecisionTrace, DataTable, Button, CopyButton, PrintButton,
  KeyValue, downloadFile, createStore, numberField, dateField, selectField, radioGroup, checkboxGroup, segmented, toggle,
  formGrid, formSection, collect,
} from '../ui/index.js';
import * as ENG from '../engine/index.js';
import {
  assessHepatitis, assessAdr, rechallengeSchedule, intoleranceRegimen, TABLE_5_3, buildIcs, LETTER_TO_DRUG, DRUGS,
} from '../engine/index.js';

const today = () => new Date().toISOString().slice(0, 10);
const store = createStore({ tab: 'hep', hep: {}, adr: {}, re: {}, t53: {} }, { persistKey: 'adverse:v1' });

const TONE = { clinical_evaluation: 'danger', stop_suspected: 'danger', recheck_after_measures: 'warning', continue: 'success', stop_all: 'danger', stop_and_bridge: 'danger', stop: 'danger', stop_drug: 'warning' };
const TONE_ICON = { success: 'success', danger: 'danger', warning: 'warning', info: 'info' };
const ADR_TYPES = [
  { value: 'rash', label: '皮疹／搔癢', description: '輕微可觀察或抗組織胺；嚴重（SJS/TEN）立即停藥' },
  { value: 'vision', label: '視力模糊／辨色力異常', description: 'EMB 視神經炎' },
  { value: 'uric_acid', label: '高尿酸／痛風', description: 'PZA 相關' },
  { value: 'cytopenia', label: '血球減少', description: '貧血、血小板低下、白血球低下' },
  { value: 'renal', label: '腎功能惡化（creatinine 上升）' },
  { value: 'gi', label: '腸胃不適', description: '噁心、嘔吐、食慾不振' },
  { value: 'hearing', label: '聽力／平衡障礙', description: '針劑藥物' },
  { value: 'neuropathy', label: '末梢神經麻木' },
  { value: 'flu_like', label: '類流感症狀' },
];
const SEVERITY = [{ value: 'mild', label: '輕微' }, { value: 'moderate', label: '中度' }, { value: 'severe', label: '嚴重' }];
const SEV_HINT = {
  rash: '嚴重＝無法緩解之皮疹、搔癢，或併發 SJS、TEN',
  vision: '輕微＝輕微視力模糊；中度以上＝視力明顯惡化',
  gi: '嚴重＝無法進食、持續嘔吐等',
  cytopenia: '嚴重＝嚴重貧血、血小板下降、紫斑、白血球低下或泛血球寡少',
  neuropathy: '中度以上＝麻木疼痛影響功能或持續惡化',
  flu_like: '嚴重＝高燒、寒顫、呼吸困難或血壓下降等',
};
/** 引擎動作之語氣；結果帶危險警示時一律為 danger（不得呈現為放心）。 */
const toneOf = (r) => ((r.alerts || []).some((a) => a.level === 'danger') ? 'danger' : (TONE[r.action] || 'info'));
const ART_OPTS = [{ value: 'none', label: '未使用 ART／未感染 HIV' }, ...(ENG.ART_VALUES || []).filter((v) => v !== 'none').map((v) => ({ value: v, label: (ENG.ART_LABEL || {})[v] || v }))];
const DRUG_LABEL = (code) => `${code} ${DRUGS[code]?.name || ''}`.trim();

/* ───────── shared bits ───────── */
function verdict({ tone = 'info', kicker, label, sub }) {
  return h('div.ae-verdict', { class: `tone-${tone}` },
    h('span.ae-verdict-ico', { 'aria-hidden': 'true' }, icon(TONE_ICON[tone] || 'info')),
    h('div.ae-verdict-body', kicker ? h('p.ae-kicker', kicker) : null, h('p.ae-verdict-label', label), sub ? h('p.ae-verdict-sub', sub) : null));
}
/** AlertList＋每則警示之規則連結（alert.ruleId → #/rules?id=）。 */
function alertsWithRules(alerts = []) {
  if (!alerts.length) return null;
  const order = { danger: 0, warning: 1, info: 2, success: 3 };
  return h('ul.alert-list', [...alerts].sort((a, b) => (order[a.level] ?? 2) - (order[b.level] ?? 2)).map((a) => h('li', Alert(a),
    a.ruleId ? h('p.ae-alert-rule', h('a.rule-link', { href: `#/rules?id=${encodeURIComponent(a.ruleId)}` }, `規則 ${a.ruleId}`)) : null)));
}
/** 由共用 appState.rx.regimen 取得目前處方之一線藥（INH/RMP/EMB/PZA）。 */
function regimenDrugs(state) {
  const reg = state.get('rx')?.regimen;
  if (!reg?.phases?.length) return null;
  const set = new Set(reg.phases.flatMap((ph) => ph.drugs.filter((d) => ['core', 'optional'].includes(d.role) && d.doseMg != null).map((d) => d.drug)));
  const out = ['INH', 'RMP', 'EMB', 'PZA'].filter((c) => set.has(c));
  return out.length ? out : null;
}
function steps(list) { return list?.length ? h('ol.ae-steps', list.map((s) => h('li', s))) : null; }
function sec(title, ...children) { return h('section.ae-sec', h('h3.ae-sec-title', title), children); }
function traceBlock(trace) {
  return h('div.ae-trace', h('p.small.ae-trace-lead', icon('logic'), `此結果由 ${trace.length} 條規則推導；點選規則代碼可查看完整條件與出處。`),
    DecisionTrace(trace, { title: '決策邏輯', headingLevel: 3 }));
}
function disclaimer() {
  return h('p.ae-disclaimer', { role: 'note' }, icon('info'), h('span', h('strong', '決策輔助，不取代臨床判斷。'), '請合併臨床表現判讀，必要時照會結核病專家或相關專科。'));
}
const fieldLabel = (f) => (f.el.querySelector('.field-label')?.textContent || f.name || '').replace(/＊/g, '').trim();
function invalidNumbers(fields) {
  return fields.filter((f) => {
    if (!f.input || f.input.tagName !== 'INPUT' || f.input.type !== 'text' || f.el.hidden || f.el.closest('[hidden]')) { if (f.setError) f.setError(null); return false; }
    if (f.input.value.trim() === '') { if (f.input.getAttribute('aria-invalid')) f.setError(null); return false; }
    return !f.validate();
  });
}
function invalidNotice(bad) {
  return h('div.stack', Alert({ level: 'warning', title: '輸入有誤，結果暫停更新', detail: bad.map((f) => `${fieldLabel(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) }),
    h('div.row', bad.map((f) => Button(`前往「${fieldLabel(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }))));
}
function waiting(missing) { return h('div.ae-waiting', icon('info'), h('p', '請先輸入：', h('strong', missing.join('、')), '，即會自動產生結果。')); }

/** 欄位 → store[key]；變更時重算（debounce），結果摘要改變才播報。 */
function live(env, { key, fields, form, out, compute, render, summary, missing, onSync }) {
  const saved = store.get(key) || {};
  fields.forEach((f) => { if (f.name && saved[f.name] != null) f.value = saved[f.name]; });
  let timer = null; let last = null; let first = true;
  const run = () => {
    clearTimeout(timer);
    if (onSync) onSync();
    store.set({ [key]: collect(fields) });
    const quiet = first; first = false;
    const bad = invalidNumbers(fields);
    if (bad.length) { mount(out, invalidNotice(bad)); const s = `輸入有誤：${bad.map(fieldLabel).join('、')}`; if (s !== last && !quiet) env.announce(s); last = s; return; }
    const miss = missing ? missing() : [];
    if (miss.length) { mount(out, waiting(miss)); last = null; return; }
    const res = compute();
    mount(out, render(res));
    const s = summary(res);
    if (s !== last && !quiet) env.announce(s, { assertive: !res.ok });
    last = s;
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
  form.addEventListener('input', () => { if (onSync) onSync(); schedule(); });
  form.addEventListener('change', () => { if (onSync) onSync(); schedule(); });
  env.cleanups.push(() => clearTimeout(timer));
  run();
  return { run };
}
function layout(formCard, resultTitle, out, id) {
  const head = h(`h2#${id}.card-title`, { tabindex: '-1' }, resultTitle);
  return h('div.split.ae-tool', formCard,
    h('section.card.ae-result', { 'aria-labelledby': id }, h('div.card-head', h('span.card-icon', { 'aria-hidden': 'true' }, icon('logic')), head), out));
}

/* ═════════ 1. 肝毒性 ═════════ */
function hepatitisTool(env) {
  const F = {
    context: segmented({ label: '治療情境', name: 'context', value: 'tb', options: [{ value: 'tb', label: '活動性結核病' }, { value: 'ltbi', label: '潛伏結核感染（LTBI）' }] }),
    altUln: numberField({ label: 'ALT 正常上限', name: 'altUln', unit: 'U/L', min: 1, max: 200, value: 40, required: true }),
    astUln: numberField({ label: 'AST 正常上限', name: 'astUln', unit: 'U/L', min: 1, max: 200, value: 40, required: true }),
    alt: numberField({ label: '目前 ALT', name: 'alt', unit: 'U/L', min: 0, max: 20000, required: true }),
    ast: numberField({ label: '目前 AST', name: 'ast', unit: 'U/L', min: 0, max: 20000, hint: '選填；LTBI 情境依 ALT 判定' }),
    baseAlt: numberField({ label: '治療前 ALT', name: 'baseAlt', unit: 'U/L', min: 0, max: 20000, hint: '選填；未填視為正常' }),
    baseAst: numberField({ label: '治療前 AST', name: 'baseAst', unit: 'U/L', min: 0, max: 20000, hint: '選填' }),
    bili: numberField({ label: 'Total bilirubin', name: 'bili', unit: 'mg/dL', min: 0, max: 80, hint: '選填' }),
    symptomatic: toggle({ label: '有肝炎症狀', name: 'symptomatic', hint: '噁心、嘔吐、腹痛、食慾不振、倦怠、黃疸等' }),
    severeTb: toggle({ label: '結核病情嚴重或具高傳染力且無法隔離', name: 'severeTbOrInfectious', hint: '如併發 ARDS、結核性腦膜炎' }),
    severeJ: toggle({ label: '藥物性肝炎嚴重或合併黃疸', name: 'severeOrJaundice' }),
  };
  const fields = Object.values(F);
  const tbOnly = h('div.ae-toggles', F.severeTb, F.severeJ);
  const form = h('div.stack-lg',
    F.context,
    formSection('肝功能數值', formGrid(F.altUln, F.astUln), formGrid(F.alt, F.ast), formGrid(F.baseAlt, F.baseAst), formGrid(F.bili)),
    formSection('臨床狀況', F.symptomatic, tbOnly));
  const out = h('div');
  const xu = (v, u) => (v == null || !u ? null : Math.round((v / u) * 100) / 100);
  const input = () => {
    const base = [xu(F.baseAlt.value, F.altUln.value), xu(F.baseAst.value, F.astUln.value)].filter((x) => x != null);
    return {
      context: F.context.value, altXuln: xu(F.alt.value, F.altUln.value),
      astXuln: F.ast.value == null ? undefined : xu(F.ast.value, F.astUln.value),
      baselineXuln: base.length ? Math.max(...base) : undefined,
      totalBilirubin: F.bili.value == null ? undefined : F.bili.value,
      symptomatic: F.symptomatic.value,
      severeTbOrInfectious: F.context.value === 'tb' ? F.severeTb.value : false,
      severeOrJaundice: F.context.value === 'tb' ? F.severeJ.value : false,
    };
  };
  const render = (r) => {
    if (!r.ok) return h('div.stack', alertsWithRules(r.alerts));
    const i = input();
    const tone = toneOf(r);
    const kv = KeyValue([
      ['ALT', `${fmt.num(i.altXuln, 2)} × ULN`],
      i.astXuln != null ? ['AST', `${fmt.num(i.astXuln, 2)} × ULN${i.context === 'ltbi' ? '（LTBI 依 ALT 判定）' : ''}`] : null,
      ['治療前', i.baselineXuln != null ? `${fmt.num(i.baselineXuln, 2)} × ULN` : '未填（視為正常）'],
      i.totalBilirubin != null ? ['Total bilirubin', `${i.totalBilirubin} mg/dL`] : null,
    ]);
    const cta = r.hepatitis && r.context === 'tb' ? h('div.ae-cta', h('p', '肝功能恢復後，可依表 5-1 產生逐日重新給藥時程。'),
      Button('產生表 5-1 重新給藥時程', { icon: 'calendar', small: true, onClick: () => env.goRechallenge({ type: 'hepatitis', includePza: r.includePza !== false }) })) : null;
    return h('div.stack', verdict({ tone, kicker: r.hepatitis ? `符合肝炎定義：${r.basis}` : '未達肝炎定義', label: r.actionLabel }),
      disclaimer(), sec('換算（正常上限倍數）', kv),
      r.includePza === false ? Alert({ level: 'warning', title: '重新給藥時不建議再試 PZA', detail: '成功加回 INH、RMP 後不加入 PZA，療程改為 9 個月（表 5-3：無法使用 Z）。', cite: r.cite }) : null,
      sec('處置步驟', steps(r.steps)), alertsWithRules(r.alerts), cta, h('div.row', CiteChip(r.cite)), traceBlock(r.trace));
  };
  const sync = () => { tbOnly.hidden = F.context.value !== 'tb'; };
  const formCard = Card({ title: '肝毒性判定', subtitle: '指引 第五章 圖 5-1；LTBI：第十章 圖 10-2', icon: 'diagnosis', level: 2 }, form);
  live(env, {
    key: 'hep', fields, form, out, onSync: sync,
    missing: () => [F.altUln.value == null ? 'ALT 正常上限' : null, F.alt.value == null ? '目前 ALT' : null].filter(Boolean),
    compute: () => assessHepatitis(input()), render,
    summary: (r) => (r.ok ? `肝毒性判定：${r.actionLabel}` : '輸入資料有誤'),
  });
  return layout(formCard, '判定結果', out, 'ae-hep-h');
}

/* ═════════ 2. 其他不良反應 ═════════ */
function adrTool(env) {
  const F = {
    type: radioGroup({ label: '不良反應類型', name: 'adrType', options: ADR_TYPES, value: 'rash', vertical: true, required: true }),
    severity: segmented({ label: '嚴重程度', name: 'severity', options: SEVERITY, value: 'mild' }),
    uricAcid: numberField({ label: '血清尿酸', name: 'uricAcid', unit: 'mg/dL', min: 0, max: 40, required: true }),
    arthritis: segmented({ label: '關節症狀', name: 'arthritis', value: 'none', options: [{ value: 'none', label: '無' }, { value: 'mild', label: '輕度痛風／關節痠痛' }, { value: 'severe', label: '嚴重無法緩解' }] }),
    aki: toggle({ label: '合併急性腎功能惡化', name: 'aki' }),
    hydrated: toggle({ label: '已攝取足夠水分並採低普林飲食後複驗', name: 'afterHydrationAndDiet', hint: '尿酸 >13 mg/dL 時，須於上述處置後仍 >13 才停用 PZA' }),
    crBase: numberField({ label: '用藥前 creatinine', name: 'crBase', unit: 'mg/dL', min: 0, max: 30, required: true }),
    crNow: numberField({ label: '目前 creatinine', name: 'crNow', unit: 'mg/dL', min: 0, max: 30, required: true }),
  };
  const fields = Object.values(F);
  const sevHint = h('p.field-hint.ae-sev-hint');
  const sevWrap = h('div', F.severity, sevHint);
  const uric = h('div.stack', formGrid(F.uricAcid), F.arthritis, F.hydrated, F.aki);
  const renal = h('div.stack', formGrid(F.crBase, F.crNow));
  const form = h('div.stack-lg', F.type, formSection('詳細資料', sevWrap, uric, renal, h('p.small.muted.ae-none', '此類型不需其他資料。')));
  const out = h('div');
  const sync = () => {
    const t = F.type.value;
    sevWrap.hidden = !['rash', 'vision', 'gi', 'cytopenia', 'neuropathy', 'flu_like'].includes(t);
    sevHint.textContent = SEV_HINT[t] || '';
    uric.hidden = t !== 'uric_acid'; renal.hidden = t !== 'renal';
    form.querySelector('.ae-none').hidden = !['hearing'].includes(t);
  };
  const input = () => {
    const t = F.type.value; const o = { type: t };
    if (!sevWrap.hidden) o.severity = F.severity.value;
    if (t === 'uric_acid') Object.assign(o, { uricAcid: F.uricAcid.value, arthritis: F.arthritis.value, aki: F.aki.value, afterHydrationAndDiet: F.hydrated.value });
    if (t === 'renal') o.creatinineRise = Math.round((F.crNow.value - F.crBase.value) * 100) / 100;
    return o;
  };
  const render = (r) => {
    if (!r.ok) return alertsWithRules(r.alerts);
    const stop = r.stopDrugs || [];
    const first = stop.filter((d) => ['INH', 'RMP', 'EMB', 'PZA'].includes(d));
    const letters = first.map((d) => Object.keys(LETTER_TO_DRUG).find((k) => LETTER_TO_DRUG[k] === d)).filter(Boolean);
    const cta = letters.length ? h('div.ae-cta', h('p', `停用 ${first.join('、')} 後的替代處方，可依表 5-3 查詢。`),
      Button('查詢表 5-3 替代處方', { icon: 'search', small: true, onClick: () => env.goTable53(letters) })) : null;
    const rechal = ['rash'].includes(r.type) && r.action === 'stop_all' ? h('div.ae-cta', h('p', '症狀完全解除後，可依表 5-2 進行減敏。'),
      Button('產生表 5-2 減敏時程', { icon: 'calendar', small: true, onClick: () => env.goRechallenge({ type: 'rash', includePza: true }) })) : null;
    const extra = r.type === 'renal' ? KeyValue([['creatinine 上升', `${fmt.num(input().creatinineRise, 2)} mg/dL`]]) : null;
    return h('div.stack', verdict({ tone: toneOf(r), kicker: ADR_TYPES.find((x) => x.value === r.type)?.label, label: r.actionLabel }),
      stop.length ? h('div.ae-stop', h('p.ae-stop-k', icon('close'), '需停用的藥物'), h('ul.ae-chips', stop.map((d) => h('li', Badge(DRUG_LABEL(d), 'danger', 'close'))))) : null,
      disclaimer(), extra, sec('處置步驟', steps(r.steps)), alertsWithRules(r.alerts), cta, rechal, h('div.row', CiteChip(r.cite)), traceBlock(r.trace));
  };
  const formCard = Card({ title: '其他不良反應', subtitle: '指引 第五章 5.2.1、5.2.2', icon: 'warning', level: 2 }, form);
  live(env, {
    key: 'adr', fields, form, out, onSync: sync,
    missing: () => {
      const t = F.type.value;
      if (t === 'uric_acid' && F.uricAcid.value == null) return ['血清尿酸'];
      if (t === 'renal') return [F.crBase.value == null ? '用藥前 creatinine' : null, F.crNow.value == null ? '目前 creatinine' : null].filter(Boolean);
      return [];
    },
    compute: () => assessAdr(input()), render,
    summary: (r) => (r.ok ? `建議：${r.actionLabel}` : '輸入資料有誤'),
  });
  return layout(formCard, '處置建議', out, 'ae-adr-h');
}

/* ═════════ 3. 重新給藥／減敏 ═════════ */
function rechallengeTool(env) {
  const pt = env.state.get('patient') || {};
  const F = {
    type: segmented({ label: '流程', name: 'reType', value: 'hepatitis', options: [{ value: 'hepatitis', label: '肝炎後重新給藥（表 5-1）' }, { value: 'rash', label: '皮疹減敏（表 5-2）' }] }),
    startDate: dateField({ label: '起始日（第 0 天）', name: 'startDate', value: today(), required: true, hint: '肝炎：檢測肝功能確認恢復之日；皮疹：症狀完全解除之日' }),
    weightKg: numberField({ label: '體重', name: 'weightKg', unit: 'kg', min: 1, max: 300, required: true, value: pt.weightKg ?? '', hint: '用來計算各藥足量（full dose）' }),
    ageYears: numberField({ label: '年齡', name: 'ageYears', unit: '歲', min: 0, max: 120, required: true, value: pt.ageYears ?? '' }),
    renal: selectField({ label: '腎功能', name: 'renal', value: pt.renal || 'normal', options: [{ value: 'normal', label: '正常（CCr ≥30 mL/min）' }, { value: 'ccr_lt30', label: 'CCr <30 mL/min' }, { value: 'hemodialysis', label: '血液透析' }] }),
    art: selectField({ label: 'HIV 抗病毒藥物（ART）', name: 'reArt', value: pt.hiv?.positive ? (pt.hiv.art || 'none') : 'none', options: ART_OPTS,
      hint: '決定重新給藥時可用 rifampicin 或 rifabutin（表 9-1）；未感染 HIV 請選「未使用 ART」' }),
    includePza: toggle({ label: '流程包含 PZA', name: 'includePza', value: true, hint: '藥物性肝炎嚴重或合併黃疸者，不建議再試 PZA' }),
    discreet: toggle({ label: '行事曆標題不顯示藥名（隱私模式）', name: 'discreet', value: true }),
    drugs: checkboxGroup({ label: '病人原處方中的一線藥', name: 'reDrugs', value: regimenDrugs(env.state) || ['INH', 'RMP', 'EMB', 'PZA'],
      options: ['INH', 'RMP', 'EMB', 'PZA'].map((c) => ({ value: c, label: DRUG_LABEL(c) })),
      hint: regimenDrugs(env.state) ? '已依「結核病處方」帶入之處方預選；只會重新給予勾選之藥物' : '只會重新給予勾選之藥物（未滿 4 歲不列 EMB）' }),
  };
  const fields = Object.values(F);
  const form = h('div.stack-lg', F.type, formSection('病人與日期', formGrid(F.startDate), formGrid(F.weightKg, F.ageYears), F.renal, F.art), F.drugs, formSection('選項', F.includePza, F.discreet));
  const out = h('div');
  const input = () => ({ type: F.type.value, startDate: F.startDate.value, includePza: F.includePza.value, drugs: F.drugs.value,
    patient: { weightKg: F.weightKg.value, ageYears: F.ageYears.value, renal: F.renal.value,
      ...(F.art.value && F.art.value !== 'none' ? { hiv: { positive: true, art: F.art.value } } : (pt.hiv?.positive ? { hiv: { positive: true, art: 'none' } } : {})) } });
  let lastRes = null;
  const events = (r) => {
    const discreet = F.discreet.value; const ev = [];
    r.steps.forEach((s) => {
      const days = s.dayTo - s.dayFrom + 1;
      if (s.drug) {
        ev.push({ title: discreet ? '服藥提醒' : `${r.type === 'hepatitis' ? '重新給藥' : '減敏'}：${s.doseLabel}`, date: s.dateFrom,
          description: discreet ? '請依醫囑服藥；如有不適請聯絡醫療團隊。' : `第 ${s.dayFrom}${days > 1 ? `–${s.dayTo}` : ''} 天。${s.frequencyNote || ''}`.trim(),
          rrule: days > 1 ? { freq: 'DAILY', count: days } : undefined, alarmMinutesBefore: null });
      }
      if (s.lft) ev.push({ title: discreet ? '回診/檢查提醒' : '檢驗肝功能（ALT、AST、bilirubin）', date: s.dateTo, description: discreet ? '請依約回診。' : (s.note || '肝功能再度惡化即停止最後加入之藥物。'), alarmMinutesBefore: null });
    });
    return ev;
  };
  const exportIcs = () => {
    if (!lastRes?.ok) return;
    const res = buildIcs({ events: events(lastRes), discreet: !!F.discreet.value, calendarName: F.discreet.value ? '服藥提醒' : (lastRes.type === 'hepatitis' ? '重新給藥（表 5-1）' : '減敏（表 5-2）') });
    if (!res.ok) { env.announce('無法產生行事曆檔', { assertive: true }); return; }
    downloadFile(F.discreet.value ? 'reminders.ics' : (lastRes.type === 'hepatitis' ? 'rechallenge-5-1.ics' : 'desensitisation-5-2.ics'), res.ics, 'text/calendar');
  };
  const asText = (r) => [
    `【${r.type === 'hepatitis' ? '表 5-1 肝炎後重新給藥' : '表 5-2 皮疹減敏'}】（決策輔助，不取代臨床判斷）`,
    `足量：${Object.entries(r.fullDose).map(([k, v]) => `${k} ${v} mg`).join('、')}`,
    ...r.steps.map((s) => `${fmt.date(s.dateFrom)}${s.dateTo !== s.dateFrom ? ` – ${fmt.date(s.dateTo)}` : ''}（第 ${s.dayFrom}${s.dayTo !== s.dayFrom ? `–${s.dayTo}` : ''} 天）：${s.drug ? s.doseLabel : (s.note || '')}${s.lft ? '；檢驗肝功能' : ''}`),
    ...r.notes.map((n) => `※ ${n}`)].join('\n');
  const render = (r) => {
    lastRes = r;
    if (!r.ok) return alertsWithRules(r.alerts);
    const table = DataTable({
      caption: `${r.type === 'hepatitis' ? '表 5-1 重新給藥' : '表 5-2 減敏'}逐日時程（起始日 ${fmt.date(F.startDate.value)}）`, rowHeader: 'date',
      columns: [
        { key: 'date', label: '日期（第幾天）', render: (s) => h('span', h('span.nowrap', fmt.date(s.dateFrom)), s.dateTo !== s.dateFrom ? h('span.ae-to', `至 ${fmt.date(s.dateTo)}`) : null, h('span.ae-to', s.dayFrom === s.dayTo ? `第 ${s.dayFrom} 天` : `第 ${s.dayFrom}–${s.dayTo} 天`)) },
        { key: 'dose', label: '藥物與每日劑量', render: (s) => (s.drug ? h('span', h('strong', s.doseLabel), s.full ? [' ', Badge('足量', 'success', 'check')] : null, s.drug === 'RFB' ? [' ', Badge('本工具慣例', 'accent', 'info')] : null, s.frequencyNote ? h('span.ae-note', s.frequencyNote) : null) : h('span', s.note || '—')) },
        { key: 'lft', label: '肝功能', render: (s) => (s.lft ? Badge('檢驗', 'info', 'diagnosis') : '—') },
      ],
      rows: r.steps,
    });
    return h('div.stack',
      verdict({ tone: (r.alerts || []).some((a) => a.level === 'danger') ? 'danger' : (r.expertConsult ? 'warning' : 'info'), kicker: r.type === 'hepatitis' ? '表 5-1 肝炎後重新給藥' : '表 5-2 皮疹減敏', label: `${fmt.date(r.steps[0].dateFrom)} 起，${fmt.date(r.endDate)} 完成`, sub: `共 ${r.steps.length} 個步驟；各步驟不超過依體重計算之足量。` }),
      disclaimer(),
      r.rifamycin === 'RFB' ? Alert({ level: 'warning', title: '依 ART 以 rifabutin 取代 rifampicin（本工具調整，非表 5-1／5-2 原文）', detail: '表中標示 rifabutin 之步驟為本工具依表 9-1 之調整，請與愛滋病專科及結核病專家確認。', source: 'TOOL', cite: { tool: true, label: '本工具慣例' } }) : null,
      r.skippedDrugs?.length ? Alert({ level: 'info', title: '未列入此流程的藥物', detail: r.skippedDrugs.map((x) => `${x.drug}：${x.reason}`) }) : null,
      sec('依體重計算之足量（full dose）', h('ul.ae-full', Object.entries(r.fullDose).filter(([k]) => !(k === 'RMP' && r.rifamycin !== undefined && r.rifamycin !== 'RMP')).filter(([k]) => (k !== 'PZA' || F.includePza.value) && (F.drugs.value.includes(k) || (k === 'RFB' && r.rifamycin === 'RFB')) && (k !== 'RFB' || r.rifamycin === 'RFB') && !(r.skippedDrugs || []).some((x) => x.drug === k)).map(([k, v]) => h('li', h('span.ae-full-k', DRUG_LABEL(k)), h('span.ae-full-v', v == null ? '—' : `${v.toLocaleString('zh-TW')} mg`))))),
      h('div.ae-actions.no-print', { role: 'group', 'aria-label': '時程動作' },
        Button('下載行事曆（.ics）', { icon: 'download', small: true, onClick: exportIcs }), CopyButton(() => asText(r), { label: '複製時程' }), PrintButton({ label: '列印' })),
      table, alertsWithRules(r.alerts), sec('注意事項', h('ul.ae-notes', r.notes.map((n) => h('li', n)))), h('div.row', CiteChip(r.cite)), traceBlock(r.trace));
  };
  const formCard = Card({ title: '重新給藥／減敏時程', subtitle: '指引 第五章 表 5-1、表 5-2', icon: 'calendar', level: 2 }, form);
  const ctl = live(env, {
    key: 're', fields, form, out,
    missing: () => [F.startDate.value ? null : '起始日', F.weightKg.value == null ? '體重' : null, F.ageYears.value == null ? '年齡' : null, F.drugs.value.length ? null : '至少一種原處方藥物'].filter(Boolean),
    compute: () => rechallengeSchedule(input()), render,
    summary: (r) => (r.ok ? `已產生 ${r.steps.length} 個步驟，${r.endDate} 完成` : '輸入資料有誤'),
  });
  env.setRechallenge = ({ type, includePza }) => { F.type.value = type; F.includePza.value = includePza; ctl.run(); };
  return layout(formCard, '逐日時程', out, 'ae-re-h');
}

/* ═════════ 4. 表 5-3 ═════════ */
function table53Tool(env) {
  const F = {
    cannotUse: checkboxGroup({ label: '因不良反應無法使用的一線藥', name: 'cannotUse', options: [{ value: 'H', label: 'INH（H）' }, { value: 'R', label: 'RMP（R）' }, { value: 'E', label: 'EMB（E）' }, { value: 'Z', label: 'PZA（Z）' }] }),
    rfb: toggle({ label: 'rifabutin 可以使用', name: 'rifabutinUsable', value: true, hint: '無法使用 RMP 時，除非有其他禁忌，應先嘗試 rifabutin' }),
    dst: segmented({ label: '藥敏結果', name: 'dstKnown', value: false, options: [{ value: false, label: '無藥敏結果' }, { value: true, label: '藥敏結果已知' }] }),
  };
  const fields = Object.values(F);
  const form = h('div.stack-lg', F.cannotUse, F.rfb, F.dst);
  const out = h('div');
  const sync = () => { F.rfb.el.hidden = !F.cannotUse.value.includes('R'); };
  const name = (L) => { const c = LETTER_TO_DRUG[L]; return c ? `${L}＝${DRUGS[c].name}` : L; };
  const letters = (code) => [...new Set(code.replace(/[^A-Z]/g, '').split(''))];
  const phaseChips = (parsed) => h('ol.ae-phases', parsed.map((seg, i) => h('li.ae-phase',
    h('span.ae-phase-m', `${seg.months} 個月`), h('span.sr-only', `第 ${i + 1} 階段：`),
    h('span.ae-phase-d', seg.core.map((L) => h('abbr', { title: name(L) }, L)), seg.optional.length ? ['（', seg.optional.map((L) => h('abbr', { title: name(L) }, L)), '）'] : null))));
  const render = (r) => {
    if (!r.found) return h('div.stack', verdict({ tone: 'danger', kicker: '表 5-3 查詢', label: '表 5-3 未涵蓋此組合：需專家個別化', sub: r.key ? `無法使用 ${r.key}` : '請勾選無法使用的藥物' }), alertsWithRules(r.alerts), traceBlock(r.trace));
    const other = F.dst.value ? r.noDst : r.dst;
    return h('div.stack',
      verdict({ tone: 'warning', kicker: `無法使用 ${r.key}${r.variant === 'nb' ? '（rifabutin 亦無法使用）' : r.variant === 'b' ? '（以 rifabutin 取代）' : ''}・${F.dst.value ? '藥敏已知' : '無藥敏結果'}`, label: r.code }),
      phaseChips(r.parsed),
      h('p.small.ae-legend', '代號：', letters(r.code).map((L) => h('span.ae-legend-i', name(L))).reduce((a, x) => (a.length ? [...a, '、', x] : [x]), [])),
      h('p.small', `另一欄（${F.dst.value ? '無藥敏結果' : '藥敏結果已知'}）：`, h('strong.ae-mono', other)),
      disclaimer(),
      sec('註解', h('ul.ae-notes', r.notes.map((n) => h('li', n)))), alertsWithRules(r.alerts),
      h('p.small', '如需依體重計算各藥劑量，請至「結核病處方」並勾選無法使用的藥物。 ', h('a', { href: '#/treatment' }, '前往結核病處方')),
      h('div.row', CiteChip(r.cite)), traceBlock(r.trace));
  };
  const ref = () => {
    const rows = Object.entries(TABLE_5_3).flatMap(([key, row]) => Object.entries(row).map(([variant, e]) => ({ key, variant, ...e })));
    const cur = env.t53Current || {};
    return DataTable({
      caption: '表 5-3 全表（因不良反應無法使用一線藥時之建議處方）', rowHeader: 'key',
      columns: [
        { key: 'key', label: '無法使用', render: (x) => h('span', h('strong.ae-mono', x.key), x.key === cur.key && x.variant === cur.variant ? [' ', Badge('目前查詢', 'primary', 'check')] : null) },
        { key: 'variant', label: 'rifabutin', render: (x) => ({ any: '—', b: '可用', nb: '亦無法使用' }[x.variant]) },
        { key: 'noDst', label: '無藥敏結果', render: (x) => h('span.ae-mono', x.noDst) },
        { key: 'dst', label: '藥敏結果已知', render: (x) => h('span.ae-mono', x.dst, x.star ? ' *' : '', x.hash ? ' #' : '', x.dagger ? ' †' : '') },
      ],
      rows,
    });
  };
  const refWrap = h('div.ae-ref');
  const formCard = Card({ title: '替代處方查詢', subtitle: '指引 第五章 表 5-3', icon: 'search', level: 2 }, form);
  const ctl = live(env, {
    key: 't53', fields, form, out, onSync: sync,
    missing: () => (F.cannotUse.value.length ? [] : ['無法使用的藥物']),
    compute: () => {
      const r = intoleranceRegimen({ cannotUse: F.cannotUse.value, rifabutinUsable: F.cannotUse.value.includes('R') ? F.rfb.value : true, dstKnown: !!F.dst.value });
      env.t53Current = r.found ? { key: r.key, variant: r.variant } : null; mount(refWrap, ref());
      return r;
    },
    render, summary: (r) => (r.found ? `表 5-3 建議：${r.code}` : '表 5-3 未涵蓋此組合'),
  });
  if (!F.cannotUse.value.length) mount(refWrap, ref());
  env.setTable53 = (L) => { F.cannotUse.value = L; sync(); ctl.run(); };
  return h('div.stack', layout(formCard, '建議處方', out, 'ae-t53-h'),
    Card({ title: '表 5-3 參考全表', subtitle: '* 縮短療程請提交免費藥物審查；# 4 個月後未陰轉延長針劑；† 可考慮加入 clofazimine', icon: 'book', level: 2, class: 'ae-ref-card' }, refWrap));
}

export default {
  title: '不良反應',
  lead: '抗結核藥物不良反應的判定與處置：肝毒性、其他不良反應、重新給藥／減敏時程，以及無法使用藥物時的替代處方（表 5-3）。',
  render(container, ctx) {
    const env = { cleanups: [], announce: ctx.announce, state: ctx.state };
    const q = ctx.query.get('tab');
    const ids = ['hep', 'adr', 're', 't53'];
    let tabs;
    const panels = {};
    const lazy = (id, fn) => () => { panels[id] = fn(env); return panels[id]; };
    const focusResult = (id) => setTimeout(() => { const el = document.getElementById(id); if (el) { el.scrollIntoView({ block: 'start' }); el.focus({ preventScroll: true }); } }, 50);
    env.goRechallenge = (o) => { tabs.select('re'); env.setRechallenge(o); focusResult('ae-re-h'); };
    env.goTable53 = (L) => { tabs.select('t53'); env.setTable53(L); focusResult('ae-t53-h'); };
    tabs = Tabs({
      label: '不良反應工具',
      selected: ids.includes(q) ? q : (ids.includes(store.get('tab')) ? store.get('tab') : 'hep'),
      onChange: (id) => store.set({ tab: id }),
      tabs: [
        { id: 'hep', label: '肝毒性', content: lazy('hep', hepatitisTool) },
        { id: 'adr', label: '其他不良反應', content: lazy('adr', adrTool) },
        { id: 're', label: '重新給藥／減敏', content: lazy('re', rechallengeTool) },
        { id: 't53', label: '替代處方（表 5-3）', content: lazy('t53', table53Tool) },
      ],
    });
    container.append(h('div.ae',
      h('p.ae-privacy.small', icon('lock'), '請勿輸入個人識別資料；輸入值僅存於本機瀏覽器。'),
      tabs.el));
    return () => env.cleanups.forEach((fn) => fn());
  },
};
