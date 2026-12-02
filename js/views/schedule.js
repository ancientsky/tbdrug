// 療程與行事曆（#/schedule）：逐劑精算療程日期、中斷順延、追蹤檢查，月曆／清單／時間軸檢視，並匯出 .ics 與 Google 日曆。
// 所有日期皆由 engine（buildSchedule／buildFollowUps／scheduleToEvents／followUpsToEvents／buildIcs）計算；本檔只負責輸入、驗證與呈現。
//
// ───────── 跨頁資料約定：本頁讀取的 appState 鍵 ─────────
// appState.schedule（其他頁面「帶到療程排程」前寫入；全部選填）：
//   {
//     kind?: 'tb' | 'ltbi',                    // 省略時：有 ltbiRegimenId → 'ltbi'，否則 'tb'
//     source?: string,                         // 來源頁名稱（顯示用），如 '結核病處方'、'潛伏結核感染'
//     title?: string, regimenCode?: string,    // 處方名稱（顯示用），如 '2HRZE / 4HR(E)'
//     // 活動性結核病，二擇一：
//     regimen?: TbRegimen,                     // recommendTbRegimen() 的完整結果（ok 且 referral=false）；
//     durationChoice?: 'min' | 'max' | { [phaseId]: months },   //   以 phasesFromRegimen(regimen, durationChoice) 轉成階段，預設 'min'
//     phases?: Array<{ id: string, label?: string, months?: number, doses?: number,   // 無 regimen 時使用；months 或 doses 擇一
//                      frequency?: 'daily'|'tiw'|'weekly', weekdays?: number[] /*0=週日*/, drugs?: string[] /*如 ['INH','RMP','PZA','EMB']*/ }>,
//     // 潛伏結核感染（js/views/ltbi.js 寫入：{source:'ltbi', kind:'ltbi', regimenId, regimenName, startDate,
//     //   phases: phasesFromLtbi(id), dosesAlreadyTaken:0, updatedAt}）：
//     regimenId?: '3HP'|'1HP'|'3HR'|'4R'|'6H'|'9H'|'6FQ'|'9FQ',   // E.LTBI_REGIMENS 的 key（舊名 ltbiRegimenId 亦接受）
//     dosesAlreadyTaken?: number,              // 以 phasesFromLtbi(id, dosesAlreadyTaken) 扣除；phases 欄位不另讀取
//     ltbiWeekday?: 0..6,                      // 3HP 每週服藥日；省略＝依開始日
//     // 共用：
//     startDate?: 'YYYY-MM-DD', interruptions?: Array<{ from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' }>,
//     positiveAtBaseline?: boolean,            // 治療前痰塗片或培養陽性 → 每月驗痰至陰轉
//     renalTiw?: boolean,                      // 腎功能不全：EMB／PZA 每週 3 次
//     pendingInterruptions?: Array<{ from, to }>,  // 「中斷與例外」頁按「套用到排程」時附加；本頁加入清單後即自 appState 移除
//   }
//   js/views/treatment.js 寫入：{ ...舊值, source:'treatment', regimen: TbRegimen, regimenCode }（不含開始日）。
//   判斷順序：source==='treatment' → 用 regimen（忽略殘留的 kind/phases/startDate/interruptions）；
//            source==='ltbi' → 用 regimenId；其他來源（如 '中斷與例外'）→ 依 kind，phases 優先於 regimen。
//   除 pendingInterruptions 外的內容視為一次「帶入」：內容與上次套用的不同時才覆蓋本頁表單（以 JSON 比對）。
// appState.patient.renal（'normal'|'ccr_lt30'|'hemodialysis'）：僅作為「腎功能不全」開關的預設值。
// 本頁自己的表單狀態另存於 createStore(…, { persistKey: 'schedule-view:v1' })，不寫回 appState.schedule。
import {
  h, icon, mount, Card, Disclosure, Alert, AlertList, Badge, Button, DataTable, DecisionTrace, Progress, toast, createStore,
  numberField, dateField, selectField, checkboxGroup, radioGroup, segmented, toggle, textField, formGrid, formSection, fmt,
} from '../ui/index.js';
import * as E from '../engine/index.js';
import { WEEKDAY_ZH, WEEKDAY_OPTIONS, todayIso, monthOf, debounce, refocus, overlaps, rangeDays, shortDate } from './schedule/common.js';
import { RuleAlert, RuleAlertList } from './schedule/common.js';
import { createCalendar, buildDayMap } from './schedule/calendar.js';
import { createExporter } from './schedule/export.js';

const HRZE = ['INH', 'RMP', 'PZA', 'EMB'];
const HRE = ['INH', 'RMP', 'EMB'];
const ph = (id, label, months, drugs) => ({ id, label, months, drugs });
/** 手動選擇用的常見療程（僅為階段長度與藥物組成之預設；可逐階段修改月數）。 */
const PRESETS = {
  std6: { label: '2HRZE / 4HR(E)：新病人標準處方（6 個月）', phases: [ph('intensive', '加強期', 2, HRZE), ph('continuation', '持續期', 4, HRE)] },
  std9: { label: '2HRZE / 7HR(E)：持續期延長（9 個月）', phases: [ph('intensive', '加強期', 2, HRZE), ph('continuation', '持續期', 7, HRE)] },
  retreat: { label: '全程 HRZE：再治、DST 未知（6–9 個月）', phases: [ph('full', '全程', 6, HRZE)] },
  custom: { label: '自訂階段', phases: [ph('phase1', '第 1 階段', 2, []), ph('phase2', '第 2 階段', 4, [])] },
};
const DRUG_ABBR = { INH: 'H', RMP: 'R', PZA: 'Z', EMB: 'E', RFB: 'Rfb', SM: 'S', LFX: 'Lfx', MFX: 'Mfx' };
const clone = (x) => JSON.parse(JSON.stringify(x));
const SOURCE_NAME = { treatment: '結核病處方', ltbi: '潛伏結核感染', interruption: '中斷與例外' };

const DEFAULTS = {
  kind: 'tb', preset: 'std6', phases: clone(PRESETS.std6.phases), handoff: null,
  ltbiId: '3HP', ltbiWeekday: 'auto', ltbiTaken: 0, ltbiStart: '', ltbiMode: 'manual', ltbiHandoff: null, start: '', asOf: '', renal: null, renalDays: [1, 3, 5],
  choices: {}, hd: null, hdDays: [], positive: false, conversion: '', embUntil: 'auto', postYears: 3, lft: false, interruptions: [],
  tab: 'grid', month: null, selected: null, sig: null,
};
const S = createStore(DEFAULTS, { persistKey: 'schedule-view:v1' });

/**
 * 結果的語氣（唯一來源）：本頁所有結果區塊之樣式與安心字句皆由此決定。
 *  'danger'  ：ok:false、valid:false，或排程警示中有危險等級
 *  'warning' ：帶入處方有（已確認之）危險警示、排程有注意警示、因中斷順延、療程未定或部分排程
 *  'success' ：以上皆無——唯有此時才可出現綠色／「可於期限內完成」「無中斷順延」等安心樣式
 */
export function resultTone(sched, regimen = null) {
  if (!sched || sched.ok === false || sched.valid === false) return 'danger';
  const al = Array.isArray(sched.alerts) ? sched.alerts : [];
  if (al.some((a) => a.level === 'danger')) return 'danger';
  if ((regimen?.alerts || []).some((a) => a.level === 'danger') || al.some((a) => a.level === 'warning')
    || sched.delayDays > 0 || sched.endUndefined || sched.partial || sched.ungated) return 'warning';
  return 'success';
}

/** 階段長度＝月數 × 30 個治療日（指引 4.2；engine 慣例）。間歇給藥之藥物只影響該藥的服藥日，不改變階段長度。 */
const dosesOf = (p) => Math.max(1, Math.round((Number(p.months) || 0) * E.DAYS_PER_MONTH));
const freqText = (f, wds) => `${E.FREQ_LABEL[f] || f}${wds && f !== 'daily' ? `（週${wds.slice().sort((a, b) => a - b).map((d) => WEEKDAY_ZH[d]).join('、')}）` : ''}`;
const wdText = (wds) => `週${wds.slice().sort((a, b) => a - b).map((d) => WEEKDAY_ZH[d]).join('、')}`;
const codeOf = (d) => (typeof d === 'string' ? d : d.drug);
const TIW_DRUGS = ['PZA', 'EMB']; // 腎功能不全時改每週 3 次者（4.7；calcDose 於 CCr<30 輸出 tiw）
/** 階段藥物 → engine 之 drugs（每週 3 次與否由「腎功能不全」開關決定 PZA／EMB；其他藥物沿用處方之頻率）。 */
function engineDrugs(p, renal) {
  return (p.drugs || []).map((d) => {
    const o = typeof d === 'string' ? { drug: d } : d;
    const base = o.frequency === 'tiw' || o.frequency === 'biw_tiw' ? 'tiw' : 'daily';
    return { drug: o.drug, name: o.name || E.DRUGS[o.drug]?.name || o.drug, doseMg: o.doseMg ?? null, role: o.role || 'core',
      frequency: TIW_DRUGS.includes(o.drug) ? (renal ? 'tiw' : 'daily') : base, ...(o.onlyFirstMonths ? { onlyFirstMonths: o.onlyFirstMonths } : {}) };
  });
}

/**
 * LTBI 處方檢核所需的 recommendLtbi(patient, ctx) 輸入：
 *  1. appState.schedule.patient＋appState.schedule.ctx（或 .ltbiInput = {patient, ctx}）
 *  2. 否則依 js/views/ltbi.js readInputs() 之對應，由 appState.ltbi.form 重建
 */
function ltbiInputsFrom(rest, state) {
  if (rest.ltbiInput && rest.ltbiInput.patient && rest.ltbiInput.ctx) return { patient: rest.ltbiInput.patient, ctx: rest.ltbiInput.ctx };
  if (rest.patient && typeof rest.patient === 'object' && rest.ctx && typeof rest.ctx === 'object') return { patient: rest.patient, ctx: rest.ctx };
  const f = state.get('ltbi')?.form;
  if (!f || typeof f !== 'object') return null;
  const isF = f.sex === 'F'; const months = f.ageUnit === 'm'; const liver = Array.isArray(f.liver) ? f.liver : []; const ex = Array.isArray(f.exclusion) ? f.exclusion : [];
  const patient = {
    weightKg: f.weightKg, sex: f.sex === 'U' ? undefined : f.sex, pregnant: isF ? !!f.pregnant : false, breastfeeding: isF ? !!f.breastfeeding : false,
    renal: f.renal || 'normal', hiv: { positive: !!f.hiv, art: f.hiv ? (f.art || 'none') : 'none' },
    conditions: { chronicLiverDisease: liver.includes('chronicLiverDisease'), alcoholism: liver.includes('alcoholism') },
    ...(months ? { ageMonths: f.ageMonths } : { ageYears: f.ageYears }),
  };
  const ctx = {
    indexDst: f.indexDst || 'unknown', activeTbExcluded: ex.includes('activeTbExcluded'), cxrWithinMonth: ex.includes('cxrWithinMonth'),
    interactingDrugs: !!f.interactingDrugs, tnfBlocker: !!f.tnfBlocker, hivPoorControl: !!f.hiv && !!f.hivPoorControl,
    fqAlternative: ['inh_r', 'rmp_r'].includes(f.indexDst) && !!f.fqAlternative,
  };
  return { patient, ctx };
}

/** 讀取 appState.schedule 的「帶入」內容並套用到 model；回傳要顯示的橫幅資訊。 */
function consumeHandoff(state, model) {
  const raw = state.get('schedule') || {};
  const { pendingInterruptions, ...rest } = raw;
  const notes = { banner: null, added: 0 };
  const sig = JSON.stringify(rest);
  if (Object.keys(rest).length && sig !== model.sig) {
    model.sig = sig;
    // 寫入端會以 { ...舊值, ...新值 } 合併，因此可能殘留上一個來源的欄位：先依 source 判斷，再看 kind。
    const ltbiId = rest.regimenId || rest.ltbiRegimenId;
    const kind = rest.source === 'treatment' ? 'tb' : rest.source === 'ltbi' ? 'ltbi' : (rest.kind || (ltbiId && !rest.regimen ? 'ltbi' : 'tb'));
    let phases = null; let referral = false;
    if (kind === 'ltbi' && E.LTBI_REGIMENS[ltbiId]) {
      model.kind = 'ltbi'; model.ltbiId = ltbiId;
      model.ltbiTaken = Number.isInteger(rest.dosesAlreadyTaken) && rest.dosesAlreadyTaken > 0 ? rest.dosesAlreadyTaken : 0;
      model.ltbiStart = E.isIsoDate(rest.ltbiStartDate) ? rest.ltbiStartDate : '';
      model.ltbiWeekday = Number.isInteger(rest.ltbiWeekday) ? rest.ltbiWeekday : 'auto';
      // 經處方檢核之排程需重建 recommendLtbi：優先用帶入的 patient/ctx，否則由「潛伏結核感染」頁保存的表單（appState.ltbi.form）重建
      const inputs = ltbiInputsFrom(rest, state);
      model.ltbiHandoff = inputs ? { ...inputs, selection: rest.selection && typeof rest.selection === 'object' ? rest.selection : null } : null;
      model.ltbiMode = inputs ? 'handoff' : 'manual';
    } else if (kind === 'tb') {
      const useRegimen = rest.regimen && rest.regimen.ok && (rest.source === 'treatment' || !Array.isArray(rest.phases) || !rest.phases.length);
      if (useRegimen) {
        // 處方由 engine 守門排程：buildSchedule({regimen, durationChoice, selection})；本頁只保存原處方與使用者在此選定的「擇一」藥物
        const reg = rest.regimen;
        phases = (reg.phases || []).map((ph) => ({
          id: ph.id, label: ph.label, months: ph.months?.min ?? 0, monthsMin: ph.months?.min ?? 0, monthsMax: ph.months?.max ?? ph.months?.min ?? 0,
          drugs: (ph.drugs || []).filter((d) => d.role === 'core').map((d) => d.drug), ...(ph.pending ? { pending: true } : {}), ...(ph.note ? { note: ph.note } : {}),
        }));
        if (rest.durationChoice === 'max') phases.forEach((p) => { p.months = p.monthsMax; });
        else if (rest.durationChoice && typeof rest.durationChoice === 'object') phases.forEach((p) => { if (Number.isFinite(rest.durationChoice[p.id])) p.months = Math.min(p.monthsMax, Math.max(p.monthsMin, rest.durationChoice[p.id])); });
        model.choices = {};
        if (reg.referral) referral = true;
      } else if (Array.isArray(rest.phases) && rest.phases.length) {
        phases = rest.phases.map((p, i) => ({
          id: String(p.id || `phase${i + 1}`), label: p.label || p.id || `第 ${i + 1} 階段`,
          months: Number.isFinite(p.months) ? p.months : Number.isFinite(p.doses) ? p.doses / E.DAYS_PER_MONTH : 2,
          drugs: Array.isArray(p.drugs) ? p.drugs : [], ...(p.pending ? { pending: true, note: p.note || '' } : {}),
        }));
      }
      if (phases) {
        model.kind = 'tb';
        model.handoff = {
          label: (rest.source === 'treatment' ? (rest.regimenCode || rest.regimen?.regimenCode) : rest.title || rest.regimenCode || rest.regimen?.regimenCode) || '帶入的處方', phases: clone(phases), source: rest.source || null,
          // 原處方與 selection（{optional, choices, acknowledgedAlerts | confirmedByExpert}）原封不動交給 engine；選擇性與帶危險警示之藥物不會被本頁自行加入
          regimen: useRegimen ? rest.regimen : null, selection: useRegimen && rest.selection && typeof rest.selection === 'object' ? rest.selection : null,
        };
        model.preset = 'handoff'; model.phases = clone(phases);
      }
    }
    // 「結核病處方」頁不設定開始日：其帶入內容中的 startDate 可能是其他來源殘留，故不採用。
    if (E.isIsoDate(rest.startDate) && rest.source !== 'treatment') model.start = rest.startDate;
    if (rest.source === 'treatment' || rest.source === 'ltbi') model.interruptions = [];
    if (Array.isArray(rest.interruptions) && rest.source !== 'treatment') model.interruptions = rest.interruptions.filter((r) => r && E.isIsoDate(r.from) && E.isIsoDate(r.to)).map((r) => ({ from: r.from, to: r.to }));
    if (typeof rest.positiveAtBaseline === 'boolean') model.positive = rest.positiveAtBaseline;
    if (typeof rest.renalTiw === 'boolean') model.renal = rest.renalTiw;
    model.month = null; model.selected = null; model.hd = null; // 透析預設依新帶入之處方重新判斷
    const pp = referral && rest.regimen?.pendingPrecondition;
    notes.banner = pp
      ? { level: 'warning', title: `已帶入「${SOURCE_NAME[rest.source] || rest.source || '其他頁面'}」的結果：等待檢驗結果，目前無可排程之處方`, detail: `${pp.neededTest || ''}。原因見右側；可改用「處方與療程長度」手動選擇療程。` }
      : referral
      ? { level: 'warning', title: `已帶入「${SOURCE_NAME[rest.source] || rest.source || '其他頁面'}」的結果：此病人需轉介，無可排程之處方`, detail: '本工具不為需轉介之處方（如 RR/MDR-TB）外推日期；原因見右側。可改用「處方與療程長度」手動選擇療程。' }
      : { level: 'info', title: `已帶入${rest.source ? `「${SOURCE_NAME[rest.source] || rest.source}」的` : ''}處方：${model.kind === 'ltbi' ? E.LTBI_REGIMENS[model.ltbiId].name : model.handoff?.label || ''}`, detail: '可直接修改下方任何欄位；之後在原頁面重新帶入才會覆蓋。' };
  }
  if (Array.isArray(pendingInterruptions) && pendingInterruptions.length) {
    pendingInterruptions.forEach((r) => {
      if (!r || !E.isIsoDate(r.from) || !E.isIsoDate(r.to)) return;
      if (model.interruptions.some((x) => x.from === r.from && x.to === r.to)) return;
      model.interruptions.push({ from: r.from, to: r.to }); notes.added += 1;
    });
    state.set({ schedule: rest });
  }
  return notes;
}

export default {
  title: '療程與行事曆',
  lead: '逐劑精算療程與中斷順延後的完成日、追蹤檢查日期，並匯出病人可匯入手機的服藥與回診提醒。',
  render(container, ctx) {
    const model = { ...clone(DEFAULTS), ...clone(S.get()) };
    delete model.ex;
    const notes = consumeHandoff(ctx.state, model);
    if (model.renal == null) model.renal = ['ccr_lt30', 'hemodialysis'].includes(ctx.state.get('patient')?.renal);
    if (model.hd == null) model.hd = ctx.state.get('patient')?.renal === 'hemodialysis' || model.handoff?.regimen?.scheduling?.hemodialysis === true;
    if (!model.start) model.start = todayIso();
    // 進度計算日：使用者未自訂時每次開啟都用今天（不沿用上次儲存的「今天」）
    if (!model.asOf || !model.asOfSet) model.asOf = todayIso();
    // 匯出系列識別碼：同一裝置上重新匯出時 UID 不變，匯入後取代舊系列（engine 另以 SEQUENCE 遞增）
    if (!model.seriesId) model.seriesId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    if (model.preset === 'handoff' && !model.handoff) { model.preset = 'std6'; model.phases = clone(PRESETS.std6.phases); }

    const save = () => { S.set(clone(model)); };
    const formHost = h('div.sc-form.stack');
    const resultHost = h('div.sc-result.stack');
    const intMeta = new Map(); // row index → meta node (更新漏服劑次)
    const intFields = []; // row index → { from, to } 欄位（不存入 model，避免序列化 DOM）
    const reevals = []; // row index → { done, cxr }：LTBI 中斷後重新評估之註記，只在記憶體（不儲存）
    const reevalBoxes = new Map();
    let binds = []; let lastSay = null; let first = true; let lastOk = null; let focusAfter = null;

    const cal = createCalendar({ onState: (p) => { Object.assign(model, p); save(); } });
    const exporter = createExporter({ store: S, announce: ctx.announce });
    const calCard = Card({ title: '療程月曆', subtitle: '服藥日、中斷、階段變更與回診一目了然', icon: 'calendar', class: 'sc-calcard' }, cal.el);
    const outputs = h('div.stack-lg', calCard, exporter.el);

    const recompute = debounce(compute, 250);
    const bindField = (field, apply, { structural } = {}) => {
      binds.push({ field, apply });
      field.on(() => { apply(field.value); if (structural) rebuild(field.name); else recompute.run(); });
      return field;
    };
    const pull = () => binds.forEach((b) => { b.apply(b.field.value); });

    /* ───────── 表單 ───────── */
    function rebuild(focusName) {
      pull();
      buildForm();
      refocus(formHost, focusName, null);
      recompute.run();
    }

    function buildForm() {
      binds = []; intMeta.clear(); intFields.length = 0; reevalBoxes.clear();
      const kind = segmented({ label: '療程類型', name: 'kind', value: model.kind, options: [{ value: 'tb', label: '活動性結核病' }, { value: 'ltbi', label: '潛伏結核感染' }] });
      bindField(kind, (v) => { model.kind = v; }, { structural: true });
      const start = dateField({ label: '開始治療日', name: 'start', value: model.start, required: true, hint: '第一次服藥的日期' });
      bindField(start, (v) => { model.start = v; });
      const asOf = dateField({ label: '進度計算日', name: 'asOf', value: model.asOf, hint: '計算已服／剩餘劑次的基準日，預設今天；假設除中斷外皆按時服藥' });
      bindField(asOf, (v) => { model.asOf = v; model.asOfSet = !!v && v !== todayIso(); });

      mount(formHost,
        formSection('療程', kind, model.kind === 'tb' ? tbFields() : ltbiFields()),
        formSection('日期', formGrid(start, asOf)),
        model.kind === 'tb' ? renalSection() : null,
        model.kind === 'tb' ? followSection() : ltbiFollowSection(),
        interruptionSection());
    }

    function tbFields() {
      const options = [
        ...(model.handoff ? [{ value: 'handoff', label: `帶入：${model.handoff.label}` }] : []),
        ...Object.entries(PRESETS).map(([value, p]) => ({ value, label: `手動（未經處方檢核）：${p.label}` })),
      ];
      const preset = selectField({ label: '處方與療程長度', name: 'preset', options, value: model.preset, hint: '從「結核病處方」帶入或手動選擇；各階段月數與服藥方式可再調整' });
      preset.on(() => {
        model.preset = preset.value;
        model.phases = clone(model.preset === 'handoff' ? model.handoff.phases : PRESETS[model.preset].phases);
        model.embUntil = 'auto';
        rebuild('preset');
      });
      const editable = model.preset === 'custom';
      const manualNote = model.preset !== 'handoff' ? h('p.sc-mode.is-manual', icon('warning'), h('span', h('strong', '手動模式（未經處方檢核）'), '：階段長度與藥物組成為常見預設，未依病人條件（年齡、體重、腎功能、藥敏、共病）檢核。請到 ', h('a', { href: '#/treatment' }, '結核病處方'), ' 產生建議後再「排入療程行事曆」。')) : null;
      const list = h('ol.sc-phases', model.phases.map((p, i) => h('li', phaseEditor(p, i, editable))));
      const add = editable && model.phases.length < 4 ? Button('新增階段', { icon: 'check', small: true, onClick: () => {
        pull(); const n = model.phases.length + 1;
        model.phases.push(ph(`phase${n}`, `第 ${n} 階段`, 2, [])); buildForm(); refocus(formHost, `p${n - 1}-label`); recompute.run();
      } }) : null;
      return [preset.el, manualNote, list, add];
    }

    function phaseEditor(p, i, editable) {
      if (p.pending) {
        return h('fieldset.sc-phase.is-pending', { class: `ph-${i % 4}` },
          h('legend', h('span.sc-phase-dot', { 'aria-hidden': 'true' }), `第 ${i + 1} 階段：${p.label}`),
          h('p.sc-doses', icon('warning'), ` 處方與長度未定（約 ${p.months}${p.monthsMax && p.monthsMax !== p.months ? `–${p.monthsMax}` : ''} 個月）：不排服藥日`),
          p.note ? h('p.small.muted', p.note) : null);
      }
      const dosesOut = h('p.sc-doses', { 'aria-live': 'off' });
      const sync = () => { mount(dosesOut, icon('pill'), ` 共 ${dosesOf(p)} 個治療日（每日）`, p.drugs?.length ? h('span.muted', `　${p.drugs.map((d) => DRUG_ABBR[codeOf(d)] || codeOf(d)).join('')}`) : null); };
      const label = editable ? bindField(textField({ label: '階段名稱', name: `p${i}-label`, value: p.label, required: true }), (v) => { p.label = v || `第 ${i + 1} 階段`; }) : null;
      // 帶入之處方：月數只能在處方建議的範圍內調整（engine 以 durationChoice 夾限）；固定長度者不可改
      const lo = Number.isFinite(p.monthsMin) ? p.monthsMin : 0.5; const hi = Number.isFinite(p.monthsMax) ? p.monthsMax : 24;
      const months = lo === hi
        ? h('p.sc-fixed', h('span.field-label', '月數'), ` ${lo} 個月（處方固定）`)
        : bindField(numberField({ label: '月數', name: `p${i}-months`, unit: '個月', value: p.months, min: lo, max: hi, required: true, hint: '1 個月以 30 天計' }), (v) => { if (Number.isFinite(v) && v >= lo && v <= hi) p.months = v; sync(); });
      sync();
      const remove = editable && model.phases.length > 1 ? Button(`移除${p.label}`, { icon: 'trash', small: true, variant: 'ghost', onClick: () => { pull(); model.phases.splice(i, 1); buildForm(); refocus(formHost, 'preset'); recompute.run(); } }) : null;
      return h('fieldset.sc-phase', { class: `ph-${i % 4}` },
        h('legend', h('span.sc-phase-dot', { 'aria-hidden': 'true' }), `第 ${i + 1} 階段：${p.label}`),
        formGrid(label, months), h('div.sc-phase-foot', dosesOut, remove));
    }

    function ltbiFields() {
      const reg = E.LTBI_REGIMENS[model.ltbiId] || E.LTBI_REGIMENS['3HP'];
      const checked = model.ltbiMode === 'handoff' && !!model.ltbiHandoff;
      const modeNote = checked
        ? h('p.sc-mode.is-checked', icon('shield'), h('span', '經處方檢核：依「潛伏結核感染」頁的評估重新檢核此處方（適用性、劑量、需確認之警示）。', model.ltbiHandoff ? Button('改用手動模式', { small: true, variant: 'ghost', onClick: () => { model.ltbiMode = 'manual'; rebuild('ltbi'); } }) : null))
        : h('p.sc-mode.is-manual', icon('warning'), h('span', h('strong', '手動模式（未經處方檢核）'), '：只排出服藥日期，不含藥名與劑量，也未檢核此處方是否適用於病人。請到 ', h('a', { href: '#/ltbi' }, '潛伏結核感染'), ' 評估後再「排入行事曆」。',
          model.ltbiHandoff ? Button('改回經處方檢核', { small: true, variant: 'ghost', onClick: () => { model.ltbiMode = 'handoff'; rebuild('ltbi'); } }) : null));
      const sel = bindField(selectField({ label: 'LTBI 處方', name: 'ltbi', value: model.ltbiId, options: Object.values(E.LTBI_REGIMENS).map((r) => ({ value: r.id, label: `${r.name}${r.tmtcOnly ? '（限 TMTC）' : ''}` })) }), (v) => { if (v !== model.ltbiId) model.ltbiTaken = 0; model.ltbiId = v; }, { structural: true });
      const wd = reg.frequency === 'weekly'
        ? bindField(selectField({ label: '每週服藥日', name: 'ltbi-wd', options: [{ value: 'auto', label: '依開始日' }, ...WEEKDAY_OPTIONS], value: model.ltbiWeekday }), (v) => { model.ltbiWeekday = v; })
        : null;
      // 經處方檢核模式：已服劑次與中斷資訊由「潛伏結核感染 › 中斷與接續」帶入，本頁不收集重新評估資料
      const taken = checked
        ? h('p.sc-fixed', h('span.field-label', '先前已服劑次'), model.ltbiTaken ? ` ${model.ltbiTaken} 劑（由潛伏結核感染帶入）` : ' 0（新開始）',
          h('span.field-hint', '接續、重啟或轉換療程請用「潛伏結核感染 › 中斷與接續」，該工具會檢核中斷後之重新評估。'))
        : bindField(numberField({ label: '先前已服劑次', name: 'ltbi-taken', unit: '劑', integer: true, min: 0, max: reg.doses - 1, value: model.ltbiTaken || 0, hint: '接續先前中斷的療程時填寫；0＝新開始' }), (v) => { model.ltbiTaken = Number.isInteger(v) ? v : 0; }, { structural: true });
      const orig = model.ltbiTaken > 0 ? bindField(dateField({ label: '原始第一次服藥日', name: 'ltbi-start', value: model.ltbiStart, required: true, hint: '完治期限自原始第一次服藥日起算（表 10-5）' }), (v) => { model.ltbiStart = v; }) : null;
      return [modeNote, sel.el, wd?.el, formGrid(taken, orig), h('p.sc-doses', icon('pill'), ` 共 ${reg.doses} 劑${model.ltbiTaken ? `（已服 ${model.ltbiTaken} 劑，排程剩餘 ${E.phasesFromLtbi(reg.id, model.ltbiTaken)[0]?.doses ?? 0} 劑）` : ''}・${reg.frequency === 'weekly' ? '每週 1 次' : '每日 1 次'}・須於 ${reg.deadlineDays} 天內完成・${reg.dot === 'required' ? '須都治（DOT）' : '鼓勵都治'}`)];
    }

    /** 血液透析（4.7）：透析日之藥物於透析後服用；engine 依 dialysisWeekdays 產生提醒 */
    function dialysisFields() {
      const on = bindField(toggle({ label: '接受血液透析', name: 'hd', value: model.hd, hint: '透析當天的藥於透析後服用（4.7）。選定透析的星期，提醒會另加「透析日——今日的藥請於透析後服用」；未選擇時每則提醒加註。' }), (v) => { model.hd = v; }, { structural: true });
      const days = model.hd ? bindField(checkboxGroup({ label: '透析的星期', name: 'hd-days', options: WEEKDAY_OPTIONS, value: model.hdDays }), (v) => { model.hdDays = v; }) : null;
      return [on, days];
    }
    function renalSection() {
      if (regimenMode()) {
        // 帶入之處方已依病人腎功能決定各藥頻率（calcDose）；本頁只讓使用者指定每週 3 次藥物的星期，不改變藥物頻率
        const tiw = (model.handoff.regimen.phases || []).some((ph) => (ph.drugs || []).some((d) => d.role === 'core' && (d.frequency === 'tiw' || d.frequency === 'biw_tiw')));
        const days = tiw ? bindField(checkboxGroup({ label: '每週 3 次藥物的服藥日', name: 'renal-days', options: WEEKDAY_OPTIONS, value: model.renalDays, validate: (v) => (v.length === 3 ? null : `請剛好選 3 天（目前 ${v.length} 天）`) }), (v) => { model.renalDays = v; }) : null;
        return formSection('劑量時程調整', tiw ? h('p.field-hint', '處方中有每週 3 次之藥物（依腎功能）。') : null, days, ...dialysisFields());
      }
      const on = bindField(toggle({ label: '腎功能不全：EMB／PZA 每週 3 次', name: 'renal', value: model.renal, hint: 'CCr < 30 mL/min 或血液透析：INH、RMP 仍每日服用，PZA、EMB 只在每週固定 3 天服用（透析者於透析後給藥）。階段長度仍為月數 × 30 個治療日；月曆以「3×」標示並列出當日應服藥物。' }), (v) => { model.renal = v; }, { structural: true });
      const days = model.renal ? bindField(checkboxGroup({ label: '每週 3 次藥物的服藥日', name: 'renal-days', options: WEEKDAY_OPTIONS, value: model.renalDays, validate: (v) => (v.length === 3 ? null : `請剛好選 3 天（目前 ${v.length} 天）`) }), (v) => { model.renalDays = v; }) : null;
      return formSection('劑量時程調整', on, days, ...(model.renal ? dialysisFields() : []));
    }

    function followSection() {
      const pos = bindField(toggle({ label: '治療前痰塗片或培養陽性', name: 'positive', value: model.positive, hint: '陽性者建議每月驗痰直到陰轉' }), (v) => { model.positive = v; }, { structural: true });
      const conv = model.positive ? bindField(dateField({ label: '痰陰轉日（選填）', name: 'conversion', value: model.conversion, hint: '填入後，每月驗痰排到此日為止' }), (v) => { model.conversion = v; }) : null;
      const embOpts = [{ value: 'auto', label: '依處方判斷' }, ...model.phases.filter((p) => !p.pending).map((p) => ({ value: p.id, label: `至${p.label}結束` })), { value: 'none', label: '未使用 EMB' }];
      const emb = bindField(selectField({ label: '使用 EMB 至', name: 'emb', options: embOpts, value: embOpts.some((o) => o.value === model.embUntil) ? model.embUntil : 'auto', hint: '使用 EMB 期間每月檢查視力及辨色力' }), (v) => { model.embUntil = v; });
      const yrs = bindField(selectField({ label: '完治後追蹤', name: 'postYears', value: model.postYears, options: [1, 2, 3, 4, 5].map((y) => ({ value: y, label: `${y} 年` })) }), (v) => { model.postYears = v; });
      return formSection('追蹤檢查', pos, conv, formGrid(emb, yrs));
    }

    function ltbiFollowSection() {
      const lft = bindField(toggle({ label: '肝炎高風險：前 2 個月每月驗肝功能', name: 'lft', value: model.lft, hint: '肝硬化／慢性肝炎、酒癮、靜脈毒癮、HIV、孕婦及產後 3 個月內（圖 10-2）' }), (v) => { model.lft = v; });
      return formSection('追蹤檢查', lft);
    }

    function interruptionSection() {
      const rows = model.interruptions.map((r, i) => {
        const from = bindField(dateField({ label: '第一天未服藥', name: `int${i}-from`, value: r.from, required: true }), (v) => { r.from = v; });
        const to = bindField(dateField({ label: '最後一天未服藥', name: `int${i}-to`, value: r.to, required: true }), (v) => { r.to = v; });
        intFields[i] = { from, to };
        // LTBI：中斷 >30 天須記錄中斷後之重新評估（僅存在記憶體、預設未勾選；送給 engine 作為 interruptions[k].reevaluation）
        const rv = (reevals[i] ||= { done: false, cxr: '' });
        const rvDone = bindField(toggle({ label: '已完成中斷後之重新評估', name: `int${i}-reeval`, value: rv.done, onText: '已完成', offText: '未完成',
          hint: '此註記代表身體檢查、臨床評估與胸部 X 光三項皆已完成，且已排除活動性結核病（10.4.4-1、10.4.4-5）；治療開始前之排除不可沿用。' }), (v) => { rv.done = !!v; });
        const rvCxr = bindField(dateField({ label: '重新評估之胸部 X 光日期', name: `int${i}-cxr`, value: rv.cxr, hint: '須晚於中斷前最後一劑、不晚於接續日且在其前 30 天內' }), (v) => { rv.cxr = v; });
        const rvBox = h('div.sc-reeval', { hidden: true, dataset: { reeval: String(i) } }, h('p.sc-reeval-k', icon('warning'), h('span.sc-reeval-msg', '')), rvDone, rvCxr);
        reevalBoxes.set(i, rvBox);
        const meta = h('p.sc-int-meta', { 'aria-live': 'off' });
        intMeta.set(i, meta);
        const rm = Button(`移除中斷 ${i + 1}`, { icon: 'trash', small: true, variant: 'ghost', onClick: () => {
          pull(); model.interruptions.splice(i, 1); reevals.splice(i, 1); buildForm();
          refocus(formHost, model.interruptions.length ? `int${Math.max(0, i - 1)}-from` : null, formHost.querySelector('[data-add-int]'));
          recompute.run(); ctx.announce(`已移除中斷 ${i + 1}`);
        } });
        return h('li', h('fieldset.sc-int', h('legend', icon('pause'), `中斷 ${i + 1}`), formGrid(from, to), rvBox, h('div.sc-int-foot', meta, rm)));
      });
      const add = Button('新增中斷期間', { icon: 'pause', small: true, 'data-add-int': '', onClick: () => {
        pull();
        const last = model.interruptions[model.interruptions.length - 1];
        const base = last && E.isIsoDate(last.to) ? E.addDays(last.to, 7) : (E.isIsoDate(model.start) ? E.addDays(model.start, 14) : todayIso());
        model.interruptions.push({ from: base, to: E.addDays(base, 6) });
        buildForm(); refocus(formHost, `int${model.interruptions.length - 1}-from`); recompute.run();
        ctx.announce(`已新增中斷 ${model.interruptions.length}，請輸入日期`);
      } });
      return formSection('中斷（未服藥）期間',
        h('p.field-hint', '輸入病人未服藥的日期區間（含頭尾）。漏服劑次會補在療程最後，完成日隨之順延；是否可直接接續請用「中斷評估」。'),
        rows.length ? h('ol.sc-ints', rows) : h('p.muted.sc-noint', '目前沒有中斷。'), add);
    }

    /* ───────── 驗證 ───────── */
    function validate() {
      const errs = [];
      binds.forEach((b) => { if (!b.field.validate()) errs.push(b.field); });
      const ints = model.interruptions;
      ints.forEach((r, i) => {
        const fl = intFields[i];
        if (!fl) return;
        let msg = null; let target = fl.to;
        if (E.isIsoDate(r.from) && E.isIsoDate(r.to)) {
          if (r.to < r.from) msg = '最後一天不可早於第一天';
          else if (E.isIsoDate(model.start) && r.from < model.start) { msg = '中斷不可早於開始治療日'; target = fl.from; }
          else {
            const j = ints.findIndex((x, k) => k !== i && E.isIsoDate(x.from) && E.isIsoDate(x.to) && x.from <= x.to && overlaps(r, x));
            if (j > -1 && j < i) msg = `與中斷 ${j + 1}（${shortDate(ints[j].from)}–${shortDate(ints[j].to)}）重疊，請合併或修改`;
          }
        }
        if (msg) { target.setError(msg); errs.push(target); }
      });
      return [...new Set(errs)];
    }

    const fieldLabel = (f) => (f.el.querySelector('.field-label, legend')?.textContent || f.name || '').replace(/＊/g, '').trim();
    const ctxLabel = (f) => { const fs = f.el.parentElement?.closest('fieldset.sc-phase, fieldset.sc-int'); return `${fs ? `${fs.querySelector('legend').textContent.trim()}・` : ''}${fieldLabel(f)}`; };

    /* ───────── 計算與呈現 ───────── */
    const regimenMode = () => model.kind === 'tb' && model.preset === 'handoff' && !!model.handoff?.regimen;
    /** 帶入之 selection 原封不動，只補上使用者在本頁明確選定的「擇一」藥物 */
    // 本頁逐項確認之危險警示：只存在記憶體（不寫入儲存），重新帶入或離開頁面即失效
    const acks = new Set();
    const selectionFor = () => {
      const sel = model.handoff?.selection || {};
      const ackd = [...new Set([...(Array.isArray(sel.acknowledgedAlerts) ? sel.acknowledgedAlerts : []), ...acks])];
      return { ...sel, choices: { ...(sel.choices || {}), ...(model.choices || {}) }, ...(ackd.length ? { acknowledgedAlerts: ackd } : {}) };
    };
    const durationFor = () => Object.fromEntries(model.phases.filter((p) => !p.pending).map((p) => [p.id, Number(p.months)]));

    const ltbiChecked = () => model.kind === 'ltbi' && model.ltbiMode === 'handoff' && !!model.ltbiHandoff;
    /** 接續／重啟／轉換之 LTBI 療程（非全新）：排程前之中斷由「潛伏結核感染 › 中斷與接續／轉換處方」記錄，本頁不收集 */
    const ltbiNonNew = () => model.kind === 'ltbi' && ((Number(model.ltbiTaken) || 0) > 0 || !!model.ltbiHandoff?.selection?.interruption || ['resume', 'restart', 'switch'].includes(model.ltbiHandoff?.selection?.courseType));
    let ltbiGate = {};

    function enginePhases() {
      if (model.kind === 'ltbi') {
        const wd = (p) => (p.frequency === 'weekly' && model.ltbiWeekday !== 'auto' ? { weekdays: [Number(model.ltbiWeekday)] } : {});
        if (ltbiChecked()) {
          // 經處方檢核：recommendLtbi → phasesFromLtbiRecommendation（含守門）
          const hd = model.ltbiHandoff; const sel0 = hd.selection || {};
          const rec = E.recommendLtbi(hd.patient, hd.ctx);
          ltbiGate.rec = rec;
          if (!rec.ok) { ltbiGate.blocked = { errors: rec.errors.map((e) => ({ ...e, code: e.code || 'INVALID_INPUT' })), alerts: rec.alerts || [] }; return []; }
          const ackd = [...new Set([...(Array.isArray(sel0.acknowledgedAlerts) ? sel0.acknowledgedAlerts : []), ...acks])];
          const ph = E.phasesFromLtbiRecommendation(rec, model.ltbiId, { ...sel0, ...(ackd.length ? { acknowledgedAlerts: ackd } : {}), dosesAlreadyTaken: Number(model.ltbiTaken) || 0 });
          if (!ph.ok) { ltbiGate.blocked = { errors: ph.errors, alerts: (rec.alerts || []).filter((a) => a.level === 'danger') }; return []; }
          ltbiGate.acknowledged = ph.acknowledgedAlerts || [];
          return ph.map((p) => ({ ...p, label: `${p.ltbiRegimenId} 療程`, ...wd(p) }));
        }
        return E.phasesFromLtbi(model.ltbiId, Number(model.ltbiTaken) || 0).map((p) => ({ ...p, label: `${p.ltbiRegimenId} 療程`, ...wd(p) }));
      }
      return model.phases.filter((p) => !p.pending).map((p) => ({ id: p.id, label: p.label, doses: dosesOf(p), frequency: 'daily', drugs: engineDrugs(p, model.renal) }));
    }

    function compute() {
      pull();
      const bad = validate();
      save();
      if (bad.length) {
        outputs.hidden = true; lastOk = null;
        mount(resultHost, RuleAlert({ level: 'warning', title: '輸入有誤，排程暫停更新', detail: bad.map((f) => `${ctxLabel(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) }),
          h('div.row', bad.slice(0, 4).map((f) => Button(`前往「${ctxLabel(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }))));
        say(`輸入有誤：${bad.map(ctxLabel).join('、')}，排程暫停更新`);
        return;
      }
      const ints = model.interruptions.map((r, k) => ({ from: r.from, to: r.to,
        ...(model.kind === 'ltbi' && reevals[k]?.done ? { reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: reevals[k].cxr || undefined } } : {}) }));
      showReevalBoxes();
      const rm = regimenMode();
      ltbiGate = {};
      const phases = rm ? null : enginePhases();
      if (ltbiGate.blocked) {
        outputs.hidden = true; lastOk = null;
        renderBlocked({ errors: ltbiGate.blocked.errors, alerts: ltbiGate.blocked.alerts, blocked: true }, { alerts: ltbiGate.rec?.alerts || [], phases: [] }, 'ltbi');
        return;
      }
      if (!rm && !phases.length) {
        outputs.hidden = true; lastOk = null;
        mount(resultHost, model.kind === 'ltbi'
          ? RuleAlert({ level: 'success', title: '已服滿此處方的劑次', detail: '沒有剩餘劑次需要排程。' })
          : RuleAlert({ level: 'warning', title: '處方未定，無法排程', detail: '所有階段之處方皆待藥敏結果與專家建議決定。' }));
        say('沒有可排程的階段'); return;
      }
      const sched = E.buildSchedule({ startDate: model.start, ...(rm ? { regimen: model.handoff.regimen, durationChoice: durationFor(), selection: selectionFor() } : { phases }), interruptions: ints, asOf: model.asOf || undefined, ...(model.kind === 'tb' && (model.renal || rm) && model.renalDays?.length === 3 ? { tiwWeekdays: model.renalDays } : {}),
        ...(model.kind === 'tb' && model.hd && (rm || model.renal) ? { hemodialysis: true, ...(model.hdDays?.length ? { dialysisWeekdays: model.hdDays.map(Number) } : {}) } : {}), ...(model.kind === 'ltbi' && model.ltbiTaken > 0 && E.isIsoDate(model.ltbiStart) ? { ltbiStartDate: model.ltbiStart } : {}),
        ...(model.kind === 'ltbi' && !ltbiChecked() ? { ltbiManual: true } : {}) });
      const pendingPhases = model.kind === 'tb' ? model.phases.filter((p) => p.pending) : [];
      if (!sched.ok && (sched.blocked || (sched.alerts || []).some((a) => a.code === 'PRECONDITION_NOT_MET') || (model.kind === 'ltbi' && sched.errors?.some((e) => e.code === 'REEVALUATION_AFTER_GAP_REQUIRED' || e.code === 'PRETREATMENT_CXR_REQUIRED')))) { outputs.hidden = true; lastOk = null; renderBlocked({ ...sched, blocked: true }, model.kind === 'ltbi' ? { alerts: ltbiGate.rec?.alerts || [], phases: [] } : null, model.kind); return; }
      if (!sched.ok) {
        outputs.hidden = true; lastOk = null;
        mount(resultHost, RuleAlertList(sched.alerts));
        say('無法產生排程，請檢查輸入');
        return;
      }
      outputs.hidden = false;
      const firstDose = sched.phases[0].startDate;
      const reg = model.kind === 'ltbi' ? E.LTBI_REGIMENS[model.ltbiId] : null;

      // 追蹤檢查：活動性結核病傳入排程（治療里程碑依實際服藥日數）；LTBI 用 engine 的 LTBI 追蹤
      let fu = null;
      if (model.kind === 'tb') {
        let embPhase = model.embUntil;
        if (embPhase === 'auto') { // 依 engine 實際排入之藥物（drugSchedules）判斷 EMB 使用到哪個階段
          const known = sched.phases.some((p) => p.drugSchedules?.length);
          const idx = known ? sched.phases.map((p) => (p.drugSchedules || []).some((d) => d.drug === 'EMB')).lastIndexOf(true) : sched.phases.length - 1;
          embPhase = idx > -1 ? sched.phases[idx].id : 'none';
        }
        const embEnd = embPhase === 'none' ? null : sched.phases.find((p) => p.id === embPhase)?.endDate || null;
        fu = E.buildFollowUps({
          schedule: sched, ...(pendingPhases.length && !sched.endUndefined ? { endUndefined: true } : {}), startDate: firstDose, endDate: sched.endDate, embEndDate: embEnd || undefined, positiveAtBaseline: model.positive,
          conversionDate: model.positive && E.isIsoDate(model.conversion) ? model.conversion : undefined, postTreatmentYears: Number(model.postYears) || 3,
        });
      } else {
        fu = E.buildFollowUps({ startDate: firstDose, endDate: sched.endDate, ltbiRegimenId: model.ltbiId, lftMonthly: !!model.lft });
      }
      // 每週 3 次之藥物（engine drugSchedules）：月曆「3×」與額外提醒
      // （每週 3 次與限期藥物之提醒由 engine scheduleToEvents 依 drugSchedules 自動產生，本頁不再另加）
      const tiwDates = new Set();
      sched.phases.forEach((p) => (p.drugSchedules || []).filter((d) => d.frequency === 'tiw' && p.frequency === 'daily').forEach((d) => d.dates.forEach((x) => tiwDates.add(x))));
      const ltbi = sched.ltbi || null;

      renderResult({ sched, fu, ltbi, firstDose, ints, pendingPhases });
      if (focusAfter) { focusAfter = null; const t = resultHost.querySelector('.sc-summary .card-title'); if (t) { t.setAttribute('tabindex', '-1'); t.focus(); } }
      updateIntMeta(sched);
      // 月曆
      const fuEv = fu?.ok ? fu.events : [];
      const map = buildDayMap(sched, fuEv, { interruptions: ints, tiwDates, dialysisWeekdays: sched.dialysis?.weekdays || null });
      const lastDate = [sched.endDate, ...fuEv.map((e) => e.date)].sort().pop();
      const today = todayIso();
      const minMonth = monthOf([model.start, firstDose].sort()[0]);
      const maxMonth = monthOf(lastDate);
      const keepSel = model.selected && model.selected >= `${minMonth}-01` && monthOf(model.selected) <= maxMonth;
      const sel = keepSel ? model.selected : (today >= model.start && today <= sched.endDate ? today : firstDose);
      const tl = timelineData(sched, ints, fuEv, firstDose);
      pendingPhases.forEach((p) => tl.segments.push({ label: `${p.label}（長度未定，約 ${p.months}${p.monthsMax && p.monthsMax !== p.months ? `–${p.monthsMax}` : ''} 個月）`, days: Math.round(p.months * E.DAYS_PER_MONTH), detail: '處方未定：不排服藥日、無法推算結束日' }));
      const pd = pendingDrugText(sched);
      cal.update({ tlNote: pd.length ? `尚未排入：${pd.join('、')}；加入後療程自該日重新計算，時間軸僅含已排入之藥物。` : null, map, total: sched.totalPlannedDoses, minMonth, maxMonth, today, start: firstDose, end: sched.endDate, segments: tl.segments, markers: tl.markers, month: keepSel && model.month ? model.month : monthOf(sel), selected: sel, tab: model.tab });
      // 匯出
      exporter.update({ sched, fuEvents: fuEv, kind: model.kind, seriesId: model.seriesId, pending: pendingPhases.length > 0 || (!!sched.endUndefined && !(sched.pendingDrugs || []).length),
        pendingDrugs: pendingDrugText(sched),
        manual: sched.ungated || (model.kind === 'ltbi' && !ltbiChecked()) ? 'ltbi' : (model.kind === 'tb' && !regimenMode() ? 'tb' : null),
        acknowledged: [...(sched.acknowledgedAlerts || []).map((c) => (model.handoff?.regimen?.alerts || []).find((a) => a.code === c)?.title || c), ...(model.handoff?.selection?.confirmedByExpert ? ['已經專家確認'] : [])] });

      const s = `已更新排程：預計 ${fmt.date(sched.endDate)} 完成，共 ${sched.totalPlannedDoses} 劑${sched.delayDays > 0 ? `，因中斷順延 ${sched.delayDays} 天` : ''}${ltbi && !ltbi.valid ? `，超過完治期限 ${-ltbi.slackDays} 天，應重啟治療` : ''}${sched.mode === 'tb' && !sched.valid ? '，連續中斷 ≥2 個月須重新評估' : ''}`;
      lastOk = sched;
      say(s);
    }

    /** 顯示需要重新評估註記之中斷列：LTBI 且「中斷天數＋給藥間隔」>30 天（engine 為最終判定） */
    function showReevalBoxes() {
      const iv = E.LTBI_REGIMENS[model.ltbiId]?.intervalDays || 1;
      model.interruptions.forEach((r, k) => {
        const box = reevalBoxes.get(k); if (!box) return;
        const valid = model.kind === 'ltbi' && E.isIsoDate(r.from) && E.isIsoDate(r.to) && r.from <= r.to;
        const atStart = valid && E.isIsoDate(model.start) && r.from <= model.start;
        // 非全新療程於開始日即中斷：屬排程前之中斷，本頁不收集（改由 #/ltbi 工具）；全新療程於開始日即中斷：治療前胸部 X 光（本工具慣例）
        const need = valid && rangeDays(r) + iv > 30 && !(atStart && ltbiNonNew());
        box.hidden = !need;
        box.dataset.variant = atStart ? 'pretreatment' : 'gap';
        box.querySelector('.sc-reeval-msg').textContent = atStart
          ? '療程自開始日即中斷超過 1 個月：開始服藥前須有 1 個月內之胸部 X 光並排除活動性結核病（以實際第一劑為準係本工具慣例），否則不產生排程，也不能匯出。'
          : '此中斷超過 1 個月：接續前須重新評估並排除活動性結核病，否則不產生中斷後之排程，也不能匯出。';
        const lbl = box.querySelector('.toggle .field-label');
        if (lbl) lbl.textContent = atStart ? '已完成開始服藥前之評估（身體檢查、臨床評估與 1 個月內胸部 X 光，已排除活動性結核病）' : '已完成中斷後之重新評估';
        const cxl = box.querySelector('label.field-label[for]');
        if (cxl && cxl.closest('.field') !== lbl?.closest('.field')) cxl.firstChild.textContent = atStart ? '開始服藥前之胸部 X 光日期' : '重新評估之胸部 X 光日期';
        const hints = box.querySelectorAll('.field-hint');
        if (hints[0]) hints[0].textContent = atStart ? '此註記代表開始服藥前已完成身體檢查、臨床評估與胸部 X 光，且已排除活動性結核病（指引：治療評估時應有最近 1 個月內胸部 X 光）。' : '此註記代表身體檢查、臨床評估與胸部 X 光三項皆已完成，且已排除活動性結核病（10.4.4-1、10.4.4-5）；治療開始前之排除不可沿用。';
        if (hints[1]) hints[1].textContent = atStart ? '須在第一個實際服藥日前 30 天內' : '須晚於中斷前最後一劑、不晚於接續日且在其前 30 天內';
      });
    }

    function say(s) {
      if (first) { first = false; lastSay = s; return; }
      if (s !== lastSay) { lastSay = s; ctx.announce(s); }
    }

    function updateIntMeta(sched) {
      const missed = sched.phases.flatMap((p) => p.missedDates);
      model.interruptions.forEach((r, i) => {
        const meta = intMeta.get(i); if (!meta) return;
        if (!(E.isIsoDate(r.from) && E.isIsoDate(r.to) && r.from <= r.to)) { meta.replaceChildren(); return; }
        const n = missed.filter((d) => d >= r.from && d <= r.to).length;
        const out = r.from > sched.endDate;
        const link = model.kind === 'tb' && !out ? interruptionLink(sched, r) : null;
        meta.replaceChildren(...[
          h('span', `${rangeDays(r)} 天・`, out ? '在療程結束後，不影響排程' : `漏服 ${n} 劑`),
          link ? h('a.sc-int-assess', { href: link }, icon('arrow'), '評估此中斷', h('span.sr-only', `（中斷 ${i + 1}）`)) : null,
          model.kind === 'ltbi' ? h('a.sc-int-assess', { href: '#/ltbi' }, icon('arrow'), 'LTBI 中斷評估') : null].filter(Boolean));
      });
    }

    /** 帶參數連到「中斷與例外」頁（參數見 interruption.js 檔頭）。 */
    function interruptionLink(sched, r) {
      const p = sched.phases.find((x) => x.missedDates.some((d) => d >= r.from && d <= r.to)) || sched.phases.find((x) => x.startDate <= r.from && r.from <= x.endDate) || sched.phases[sched.phases.length - 1];
      const idx = sched.phases.indexOf(p);
      const phase = p.id === 'continuation' || (p.id !== 'intensive' && p.id !== 'full' && idx > 0) ? 'continuation' : 'intensive';
      const q = new URLSearchParams({ phase, from: r.from, resume: E.addDays(r.to, 1), taken: String(p.doseDates.filter((d) => d < r.from).length), planned: String(p.plannedDoses), phaseStart: p.startDate });
      return `#/interruption?${q}`;
    }

    function timelineData(sched, ints, fuEv, firstDose) {
      const segs = []; const seen = new Map();
      const kindOf = (d) => {
        if (ints.some((r) => d >= r.from && d <= r.to)) return 'gap';
        const i = sched.phases.findIndex((p) => d <= p.endDate);
        return i < 0 ? sched.phases.length - 1 : i;
      };
      let cur = null;
      for (let d = firstDose; d <= sched.endDate; d = E.addDays(d, 1)) {
        const k = kindOf(d);
        if (cur && cur.k === k) { cur.days += 1; cur.end = d; } else { cur = { k, days: 1, start: d, end: d }; segs.push(cur); }
      }
      const segments = segs.map((s) => {
        if (s.k === 'gap') return { label: `中斷 ${shortDate(s.start)}–${shortDate(s.end)}`, days: s.days, start: s.start, end: s.end, kind: 'gap' };
        const p = sched.phases[s.k]; const n = (seen.get(s.k) || 0) + 1; seen.set(s.k, n);
        return { phaseId: `phase-${s.k}`, label: `${p.label}${n > 1 ? '（續）' : ''}`, days: s.days, start: s.start, end: s.end, detail: n === 1 ? `${freqText(p.frequency, p.weekdays)}・${p.plannedDoses} 劑` : null };
      });
      const byDate = new Map();
      fuEv.filter((e) => e.date >= firstDose && e.date <= sched.endDate).forEach((e) => { byDate.set(e.date, [...(byDate.get(e.date) || []), e.label]); });
      const markers = [...byDate.entries()].map(([date, labels]) => ({ day: E.diffDays(firstDose, date), date, label: labels.join('、') }));
      return { segments, markers };
    }

    /** 治療中才得知之 Hr-TB：加上 LFX 者療程自加上當日起算（HR_LFX_CLOCK），排程之完成日不是最終完治日 */
    const lfxClock = () => (regimenMode() ? (model.handoff.regimen.alerts || []).find((a) => a.code === 'HR_LFX_CLOCK') : null);

    function renderResult({ sched, fu, ltbi, firstDose, ints, pendingPhases = [] }) {
      const pr = sched.progress;
      const delayed = sched.delayDays > 0;
      const tone = resultTone(sched, regimenMode() ? model.handoff.regimen : null);
      const hero = h('div.sc-hero', { class: tone === 'danger' ? 'is-bad' : tone === 'warning' ? 'is-delayed' : 'is-ok' },
        h('p.sc-hero-k', sched.endUndefined || pendingPhases.length || lfxClock() ? '已排入藥物之最後一劑（非最終完治日）' : '預計完成日（最後一劑）'),
        h('p.sc-hero-date', { dataset: { iso: sched.endDate } }, fmt.date(sched.endDate)),
        h('p.sc-hero-sub', `共 ${sched.totalPlannedDoses} 劑・日曆 ${sched.calendarDays} 天・首劑 ${fmt.date(firstDose)}`),
        h('div.row',
          delayed ? Badge(`因中斷順延 ${sched.delayDays} 天`, 'warning', 'pause') : Badge('無中斷順延', tone === 'success' ? 'success' : null, tone === 'success' ? 'success' : 'info'),
          delayed ? h('span.small.muted', '原預定 ', h('span.nowrap', { dataset: { iso: sched.plannedEndDateWithoutInterruption } }, fmt.date(sched.plannedEndDateWithoutInterruption))) : null));

      // 已服／漏服／剩餘一律取自 engine 之 progress（buildSchedule 的 asOf）；data-metric 供自動化核對
      const tiles = [
        ['total', '總劑次', sched.totalPlannedDoses, null],
        ['taken', '已服', pr ? pr.dosesTaken : '—', pr ? `截至 ${shortDate(pr.asOf)}` : null],
        ['missed', '漏服', pr ? pr.dosesMissed : sched.totalMissedDoses, pr ? `截至 ${shortDate(pr.asOf)}` : '全部中斷日'],
        ['remaining', '剩餘', pr ? pr.dosesRemaining : '—', pr ? '含補服' : null],
        ['adherence', '服藥遵從率', pr && pr.adherencePct != null ? `${pr.adherencePct}%` : '—', '已服÷（已服＋漏服）'],
      ];
      const stats = h('ul.sc-stats', { dataset: { asOf: pr?.asOf || '' } }, tiles.map(([m, k, v, sub]) => h('li', { dataset: { metric: m, value: String(v) } }, h('span.sc-stat-k', k), h('span.sc-stat-v.num', String(v)), sub ? h('span.sc-stat-sub', sub) : null)));
      const phaseLabel = pr ? ({ completed: '已完成', not_started: '尚未開始' }[pr.currentPhaseId] || sched.phases.find((p) => p.id === pr.currentPhaseId)?.label || '—') : null;
      const progress = pr ? Progress({ label: `療程進度（目前：${phaseLabel}）`, value: pr.dosesTaken, max: sched.totalPlannedDoses, text: `${pr.dosesTaken} / ${sched.totalPlannedDoses} 劑（${pr.percentComplete}%）` }) : null;

      const table = DataTable({
        caption: '各階段日期與劑次', rowHeader: 'label',
        columns: [
          { key: 'label', label: '階段' },
          { key: 'freq', label: '服藥方式', render: (r) => {
            const ds = r.drugSchedules || [];
            const t = ds.filter((d) => d.frequency === 'tiw' && r.frequency === 'daily');
            const lim = ds.filter((d) => d.frequency !== 'tiw' && d.dates.length && d.dates.length < r.doseDates.length);
            return `${freqText(r.frequency, r.weekdays)}${t.length ? `；${t.map((d) => d.drug).join('、')} ${wdText(t[0].weekdays)}` : ''}${lim.map((d) => `；${d.drug} 僅前 ${d.dates.length} 個治療日（至 ${shortDate(d.dates[d.dates.length - 1])}）`).join('')}`;
          } },
          { key: 'startDate', label: '開始', render: (r) => h('span.nowrap', { dataset: { iso: r.startDate } }, fmt.date(r.startDate)) },
          { key: 'endDate', label: '結束', render: (r) => h('span.nowrap', { dataset: { iso: r.endDate } }, fmt.date(r.endDate)) },
          { key: 'plannedDoses', label: '劑次', numeric: true },
          { key: 'taken', label: '已服', numeric: true, render: (r) => (pr ? String(pr.perPhase.find((x) => x.id === r.id)?.taken ?? 0) : '—') },
          { key: 'missed', label: pr ? '漏服（至進度日）' : '漏服', numeric: true, render: (r) => String(pr ? r.missedDates.filter((d) => d <= pr.asOf).length : r.missedDates.length) },
        ],
        rows: sched.phases,
      });

      // 「可於期限內完成」只在 engine 判定有效且無危險警示時出現；樣式依 resultTone
      const ltbiOk = ltbi && ltbi.valid && tone !== 'danger';
      const ltbiBlock = !ltbi ? null : ltbi.deadlineApplies === false
        ? h('div.sc-deadline.is-neutral', h('span.sc-deadline-ico', { 'aria-hidden': 'true' }, icon('info')),
          h('div', h('p.sc-deadline-k', '完治期限'), h('p.sc-deadline-s', h('strong', '轉換處方：不套用表 10-5 之完治期限')),
            h('p.small.muted', '轉換後之完治天數請以疾管署「LTBI 轉換處方試算表」或結核病追蹤管理系統為準（10.4.4-3）。')))
        : h('div.sc-deadline', { class: ltbiOk ? (tone === 'success' ? 'is-ok' : 'is-neutral') : 'is-bad' },
          h('span.sc-deadline-ico', { 'aria-hidden': 'true' }, icon(ltbiOk ? (tone === 'success' ? 'success' : 'info') : 'danger')),
          h('div',
            h('p.sc-deadline-k', `完治期限（首劑起 ${ltbi.deadlineDays} 天內）`),
            h('p.sc-deadline-v', { dataset: { iso: ltbi.deadlineDate } }, fmt.date(ltbi.deadlineDate)),
            h('p.sc-deadline-s', ltbiOk ? h('strong', `可於期限內完成（餘裕 ${ltbi.slackDays} 天）`) : h('strong', ltbi.valid ? '尚有危險警示，請先處理' : `超過期限 ${-ltbi.slackDays} 天：應重啟治療`)),
            h('p.small.muted', `依表 10-5，自第一個實際服藥日 ${fmt.date(ltbi.originalStartDate)} 起算（含當日）。`)));

      const invalidCode = sched.mode === 'ltbi' ? 'LTBI_SCHEDULE_INVALID' : null;
      const headAlert = !sched.valid ? sched.alerts.find((a) => a.code === invalidCode) : null;
      const cxrAlert = !sched.valid && sched.mode === 'ltbi' ? sched.alerts.find((a) => a.code === 'LTBI_CXR') : null;
      const alerts = sched.alerts.filter((a) => a !== headAlert && a !== cxrAlert && a.code !== 'SCHEDULE_END_UNDEFINED' && !(a.code === 'SCHEDULE_DRUG_PENDING' && (sched.pendingDrugs || []).length));
      const longGap = sched.longestInterruptionDays >= 14 && model.kind === 'tb';
      const trace = [...sched.trace, ...(fu?.trace || [])];

      let invalidPanel = null;
      if (!sched.valid && sched.mode === 'ltbi') {
        const inTx = ints.filter((r) => r.from <= sched.endDate && r.to >= firstDose).sort((x, y) => (x.to < y.to ? -1 : 1));
        const resume = inTx.length ? E.addDays(inTx[inTx.length - 1].to, 1) : (ltbi.cxrBeforeResumeDate || todayIso());
        // 標題取自 engine 之 LTBI_SCHEDULE_INVALID 警示（不另寫標題）
        invalidPanel = h('section.sc-invalid', { 'aria-label': headAlert?.title || '排程無效' },
          headAlert ? RuleAlert(headAlert, { headingLevel: 2 }) : null,
          cxrAlert ? RuleAlert(cxrAlert) : null,
          h('div.row',
            Button(`以 ${shortDate(resume)} 重新開始完整療程`, { icon: 'calendar', variant: 'primary', onClick: () => {
              model.start = resume; model.interruptions = []; model.month = null; model.selected = null;
              buildForm(); refocus(formHost, 'start'); recompute.now();
              ctx.announce(`已以 ${fmt.date(resume)} 為新的開始日重新排程`);
            } }),
            h('a.btn.btn-sm', { href: '#/ltbi' }, icon('shield'), '轉換處方或接續評估')),
          h('p.small.muted', '無效的排程不會匯出服藥提醒，以免病人依錯誤日期服藥。'));
      } else if (!sched.valid) {
        // 標題取自 engine 拒絕匯出之 TB_SCHEDULE_INVALID 警示（PRECONDITION_NOT_MET）
        const refusal = (E.scheduleToEvents(sched, {}).alerts || [])[0] || sched.alerts.find((a) => a.level === 'danger');
        invalidPanel = h('section.sc-invalid', { 'aria-label': refusal?.title || '排程無效' },
          refusal ? RuleAlert(refusal, { headingLevel: 2 }) : null,
          h('p', '以下日期僅供參考，不匯出服藥提醒。'),
          h('div.row', h('a.btn.btn-sm.btn-primary', { href: interruptionLink(sched, [...ints].sort((x, y) => E.diffDays(x.from, x.to) - E.diffDays(y.from, y.to)).pop()) }, icon('pause'), '進行中斷評估')));
      }
      // 後續階段未定：regimen 路徑由 engine 標示（endUndefined＋SCHEDULE_END_UNDEFINED）；手動帶入之待定階段由本頁說明
      const endAlert = sched.alerts.find((a) => a.code === 'SCHEDULE_END_UNDEFINED');
      const fuEndAlert = (fu?.alerts || []).find((a) => a.code === 'FOLLOWUP_END_UNDEFINED');
      const pendingNote = endAlert && (pendingPhases.length || !(sched.pendingDrugs || []).length) ? h('div.stack', RuleAlert(endAlert), fuEndAlert ? RuleAlert(fuEndAlert) : null)
        : endAlert ? (fuEndAlert ? RuleAlert(fuEndAlert) : null) : pendingPhases.length ? RuleAlert({ level: 'warning', title: '完成日無法推算：其後階段處方未定',
        detail: [`「${pendingPhases.map((p) => p.label).join('、')}」之藥物與長度需依藥敏結果與專家建議決定（約 ${pendingPhases.map((p) => `${p.months}${p.monthsMax && p.monthsMax !== p.months ? `–${p.monthsMax}` : ''}`).join('、')} 個月），本頁不排服藥日。`,
          '上方日期只到已定處方之階段結束；完治時與完治後追蹤待處方確定後再排。', ...pendingPhases.map((p) => p.note).filter(Boolean)] }) : null;
      const clock = lfxClock();
      mount(resultHost,
        invalidPanel,
        clock ? h('div.sc-clock', RuleAlert({ ...clock, level: clock.level === 'info' ? 'warning' : clock.level }, { headingLevel: 2 })) : null,
        pendingNote,
        Card({ title: '排程結果', icon: 'calendar', tone: 'primary', class: `sc-summary tone-${tone}` },
          hero, rxTextBlock(), ltbiManualNote(sched), ltbiBlock,
          ltbiChecked() && ltbiGate.rec?.limitations?.length ? Disclosure({ summary: `本工具未模擬之情境（${ltbiGate.rec.limitations.length}）`, icon: 'info' }, h('ul.sc-limits', ltbiGate.rec.limitations.map((t) => h('li', t)))) : null, pendingDrugsBlock(sched), stats, progress, table,
          excludedBlock(sched), choicesBlock(), acksBlock(sched), adjunctsBlock(), regimenAlertsBlock(),
          alerts.length ? h('div.stack', h('h3.sc-sub', '提示'), RuleAlertList(alerts)) : null,
          longGap || (ints.length && model.kind === 'tb') ? h('p.sc-assess', icon('pause'), h('span', '中斷後是否可直接接續、需補哪些檢查，請逐一按中斷旁的「評估此中斷」，或前往 ', h('a', { href: '#/interruption' }, '中斷與例外'), '。')) : null,
          model.kind === 'ltbi' && ints.length ? h('p.sc-assess', icon('shield'), h('span', 'LTBI 中斷後的接續、重啟與轉換處方，請見 ', h('a', { href: '#/ltbi' }, '潛伏結核感染'), '。')) : null,
          DecisionTrace(trace, { title: '排程決策邏輯' })));
    }

    /** 待前提滿足才可加入的藥物（pendingDrugs，例：RMP 抗藥未排除時之 fluoroquinolone）——與待定階段（pendingPhases）不同 */
    const pendingDrugText = (sched) => [...new Map((sched.pendingDrugs || []).map((d) => [d.drug, d])).values()]
      .map((d) => `${d.name}（${/^rmp_/.test(d.precondition || '') ? '待排除 RMP 抗藥' : '前提條件未滿足'}）`);
    function pendingDrugsBlock(sched) {
      const list = pendingDrugText(sched);
      if (!list.length) return null;
      const al = sched.alerts.find((a) => a.code === 'SCHEDULE_DRUG_PENDING');
      return h('section.sc-pending-drugs', { 'aria-labelledby': 'sc-pd-h' },
        h('h3#sc-pd-h', icon('lock'), `尚未排入：${list.join('、')}`),
        al ? h('p', al.detail) : null,
        h('p', '請在「', h('a', { href: '#/treatment' }, '結核病處方'), '」記錄 RMP 檢測結果（rpoB 分子檢測或藥敏）後重新帶入；在此確認警示或勾選都不會把它加入。療程長度將自加入後重新計算，因此下方日期並非完治日。'));
    }
    /** engine 未排入的藥物／階段（選擇性未選、帶危險警示未確認、待定階段）及原因 */
    function excludedBlock(sched) {
      // 同一藥物在多個階段被排除時合併為一列
      const ex = [...new Map((sched.excluded || []).map((x) => [`${x.drug || x.phaseId}|${x.reason}`, x])).values()];
      if (!ex.length) return null;
      const why = { optional_not_selected: '選擇性藥物，未選擇', gated: '選擇性藥物，帶危險警示', pending_phase: '階段處方未定', precondition: '前提未滿足（待排除 RMP 抗藥）' };
      return h('section.sc-excluded', { 'aria-labelledby': 'sc-ex-h' },
        h('h3#sc-ex-h.sc-sub', icon('info'), `未排入行事曆（${ex.length}）`),
        h('ul', ex.map((x) => {
          const ga = x.gatedBy && regimenMode() ? (model.handoff.regimen.alerts || []).find((al) => al.code === x.gatedBy) : null;
          return h('li', Badge(why[x.reason] || x.reason, x.reason === 'gated' || x.reason === 'precondition' ? 'danger' : x.reason === 'pending_phase' ? 'warning' : 'info'), h('span', x.message),
            x.gatedBy ? Badge(`危險警示：${ga?.title || x.gatedBy}`, 'danger', 'danger') : null);
        })),
        h('p.small.muted', '選擇性藥物與帶危險警示之藥物不會自動加入；需加入時請回「', h('a', { href: '#/treatment' }, '結核病處方'), '」選擇或確認後重新帶入。'));
    }
    /** 輔助用藥（依實際選擇重算：adjunctsFor）；不另排提醒 */
    function adjunctsBlock() {
      if (!regimenMode() || typeof E.adjunctsFor !== 'function') return null;
      let list = [];
      try { list = E.adjunctsFor(model.handoff.regimen, selectionFor(), ctx.state.get('patient') || {}) || []; } catch { list = []; }
      if (!Array.isArray(list) || !list.length) return null;
      const STR = { should: '應使用', recommended: '建議使用', consider: '可考慮' };
      return h('section.sc-adjuncts', { 'aria-labelledby': 'sc-adj-h' },
        h('h3#sc-adj-h.sc-sub', icon('pill'), '輔助用藥（未排入提醒）'),
        h('ul', list.map((a) => h('li', h('strong', a.name), a.dose ? ` ${a.dose}` : '', a.strength ? Badge(STR[a.strength] || a.strength, a.strength === 'should' ? 'warning' : 'info') : null,
          a.reasons?.length ? h('span.muted', `（${a.reasons.join('；')}）`) : null))));
    }
    /** 排入的處方（engine prescriptionText，只列實際可開立之藥物） */
    function rxTextBlock() {
      const t = regimenMode() ? model.handoff.regimen.prescriptionText : null;
      return t ? h('p.sc-rxtext', h('span.sc-rxtext-k', '排入的處方：'), t) : null;
    }
    /** LTBI 手動模式：engine 不含藥物與劑量（ungated），清楚聲明 */
    function ltbiManualNote(sched) {
      if (!(sched.ungated || (model.kind === 'ltbi' && !ltbiChecked()))) return null;
      return h('p.sc-mode.is-manual', icon('warning'), h('span', h('strong', '手動模式（未經處方檢核）'), '：只有服藥日期，不含藥名與劑量；未檢核此處方是否適用於病人。請到 ', h('a', { href: '#/ltbi' }, '潛伏結核感染'), ' 完成評估後再排入。'));
    }
    /** 帶入處方本身的警示（危險／注意），讓排程頁也看得到處方層級的提醒 */
    function regimenAlertsBlock() {
      if (!regimenMode()) return null;
      const list = (model.handoff.regimen.alerts || []).filter((a) => a.level === 'danger' || a.level === 'warning');
      if (!list.length) return null;
      return Disclosure({ summary: `帶入處方的警示（${list.length}）`, icon: 'warning', open: list.some((a) => a.level === 'danger') }, RuleAlertList(list));
    }
    /** 已確認之危險警示（來自「結核病處方」或本頁） */
    function acksBlock(sched) {
      const list = sched.acknowledgedAlerts || [];
      const expert = model.handoff?.selection?.confirmedByExpert === true;
      if (!list.length && !expert) return null;
      const reg = model.handoff?.regimen; const fromTx = new Set(model.handoff?.selection?.acknowledgedAlerts || []);
      return h('section.sc-acked', { 'aria-labelledby': 'sc-ack-h' },
        h('h3#sc-ack-h.sc-sub', icon('shield'), '已確認之危險警示'),
        expert ? h('p', Badge('已經專家確認', 'success', 'success'), '（由「結核病處方」帶入）') : null,
        list.length ? h('ul', list.map((c) => h('li', icon('check'), h('span', (reg?.alerts || []).find((a) => a.code === c)?.title || c, h('span.muted', `（${fromTx.has(c) ? '於結核病處方確認' : '於本頁確認'}）`))))) : null);
    }
    /** 使用者在本頁選定的「擇一」藥物（可更改） */
    function choicesBlock() {
      const ch = Object.entries(model.choices || {});
      if (!ch.length || !regimenMode()) return null;
      const all = model.handoff.regimen.phases.flatMap((p) => p.choices || []);
      return h('ul.sc-choices', ch.map(([id, drug]) => {
        const c = all.find((x) => x.id === id); const o = c?.options.find((x) => x.drug === drug);
        return h('li', icon('check'), h('span', `${c?.label || id}：`, h('strong', o ? `${o.name}（${o.drug}）` : drug), '（於本頁選定）'),
          Button(`更改${c?.label || ''}`, { small: true, variant: 'ghost', onClick: () => { delete model.choices[id]; focusAfter = 'choice'; recompute.now(); } }));
      }));
    }

    /** 守門失敗（buildSchedule blocked）：顯示 engine 原因；必要之「擇一」藥物可在此選定 */
    function renderBlocked(sched, src = null, kind = 'tb') {
      const reg = src || model.handoff?.regimen;
      const allChoices = reg ? reg.phases.flatMap((p) => (p.choices || []).map((c) => ({ ...c, phaseId: p.id }))) : [];
      const choiceErrs = sched.errors.filter((e) => e.code === 'CHOICE_REQUIRED');
      const ackErrs = sched.errors.filter((e) => e.code === 'DANGER_ALERT_UNACKNOWLEDGED');
      const other = sched.errors.filter((e) => e.code !== 'CHOICE_REQUIRED' && e.code !== 'DANGER_ALERT_UNACKNOWLEDGED');
      // 危險警示逐項確認：每則警示完整顯示＋各自一個「我已閱讀並確認」勾選框（不預先勾選、不提供一次全選）
      const codes = [...new Set(ackErrs.flatMap((e) => e.alertCodes || []))];
      const titleOf = Object.fromEntries(ackErrs.flatMap((e) => (e.alertCodes || []).map((c, k) => [c, e.alertTitles?.[k]])));
      // 有臨床前提之閘門（gateKind:'precondition'，如 FQ_PENDING_RMP_DST）：任何確認都不會讓該藥排入
      const precondDrugs = [...new Set((reg?.scheduling?.gatedDrugs || []).filter((g) => g.gateKind === 'precondition')
        .map((g) => (reg.phases || []).flatMap((ph) => ph.drugs || []).find((d) => d.drug === g.drug)?.name || g.drug))];
      let ackPanel = null;
      if (codes.length) {
        const pending = new Set();
        const go = Button('確認以上警示並排程', { icon: 'check', variant: 'primary', disabled: true, onClick: () => {
          codes.forEach((c) => acks.add(c)); focusAfter = 'summary'; recompute.now(); ctx.announce('已確認危險警示，排程已更新');
        } });
        const items = codes.map((code) => {
          const list = (reg?.alerts || []).filter((al) => al.code === code);
          const title = list[0]?.title || titleOf[code] || code;
          const id = `ack-${code}`;
          const cb = h('input', { type: 'checkbox', id, name: id, value: code, onchange: (ev) => { if (ev.target.checked) pending.add(code); else pending.delete(code); go.disabled = pending.size !== codes.length; } });
          return h('li.sc-ack', list.length ? list.map((al) => RuleAlert(al, { headingLevel: 3 })) : RuleAlert({ level: 'danger', code, title, detail: '' }, { headingLevel: 3 }),
            h('label.choice.sc-ack-check', { for: id }, cb, h('span', `我已閱讀並確認：${title}`)));
        });
        ackPanel = h('div.stack',
          precondDrugs.length ? h('p.sc-precond', icon('lock'), h('span', h('strong', `${precondDrugs.join('、')} 仍不會排入行事曆`), '：須先以快速分子檢測排除 RMP 抗藥（前提條件），下列任何確認都不會讓它排入；確認只讓處方中的其他藥物可以排程。請在「', h('a', { href: '#/treatment' }, '結核病處方'), '」記錄 RMP 檢測結果後重新帶入。')) : null,
          h('p', `此處方帶有 ${codes.length} 項危險警示。請逐項閱讀並勾選確認後才能排入行事曆（確認不會自動加入任何選擇性藥物）：`), h('ol.sc-acks', items), go);
      }
      const pickers = choiceErrs.map((e) => {
        const c = allChoices.find((x) => x.id === e.choiceId || x.phaseId === e.choiceId) || { label: e.choiceId, options: [] };
        const f = radioGroup({
          label: c.label, name: `choice-${e.choiceId}`, vertical: true, required: true,
          hint: c.note || (c.months ? `使用 ${c.months} 個月` : null),
          options: e.options.map((code) => { const o = c.options.find((x) => x.drug === code) || { drug: code, name: code };
            return { value: code, label: `${o.name}（${o.drug}）${o.doseMg != null ? ` ${fmt.mg(o.doseMg)}` : ''}`, description: [o.frequencyLabel, o.onlyFirstMonths ? `僅前 ${o.onlyFirstMonths} 個月` : '', o.notes?.[0]].filter(Boolean).join('・') || null }; }),
        });
        f.on((v) => { if (v) { model.choices = { ...(model.choices || {}), [e.choiceId]: v }; focusAfter = 'summary'; recompute.now(); ctx.announce(`已選定 ${v}，排程已更新`); } });
        return f;
      });
      const pp = kind === 'tb' ? reg?.pendingPrecondition
        : kind === 'ltbi' ? (ltbiGate.rec?.regimens || []).find((x) => x.id === model.ltbiId)?.pendingPrecondition || null : null;
      const ppHref = kind === 'ltbi' ? '#/ltbi' : '#/treatment'; const ppName = kind === 'ltbi' ? '潛伏結核感染' : '結核病處方';
      const ppTitle = pp?.kind === 'art_agent_specified' ? '指定抗病毒藥物後才能決定 rifamycin' : `等待檢驗結果：${pp?.neededTest || pp?.kind}`;
      const adj = kind === 'tb' && (reg?.referral || pp) ? (reg.adjuncts || []) : [];
      const ppBox = pp ? h('section.sc-await', { 'aria-labelledby': 'sc-await-h' },
        h('h3#sc-await-h', icon('lock'), ppTitle),
        h('p', pp.message), pp.reason && pp.reason !== pp.message ? h('p.small', pp.reason) : null,
        reg?.referenceCode ? h('p.small', h('strong', '指引原列處方（僅供參考，不含劑量）：'), reg.referenceCode) : null,
        reg?.referencePhases?.length ? h('ul.sc-refphases', reg.referencePhases.map((ph) => h('li', h('strong', `${ph.label}：`),
          ph.drugs.map((d, k) => [k ? '、' : '', d.pendingPrecondition ? h('span.sc-await-drug', `${d.name}（${pp.kind === 'art_agent_specified' ? '待指定抗病毒藥物' : '待檢驗'}）`) : d.name])))) : null,
        h('p', pp.kind === 'art_agent_specified' ? '請在「' : '結果出來後，請在「', h('a', { href: ppHref }, ppName), pp.kind === 'art_agent_specified' ? '」指定病人實際使用之抗愛滋病毒藥物，重新產生處方並帶入。' : '」更新藥敏／分子檢測資料，重新產生處方並帶入。')) : null;
      const adjBox = adj.length ? h('section.sc-adjuncts', { 'aria-labelledby': 'sc-adj-b-h' }, h('h3#sc-adj-b-h.sc-sub', icon('pill'), '輔助治療（處方建議所列）'),
        h('ul', adj.map((a) => h('li', h('strong', a.name), a.dose ? ` ${a.dose}` : '', a.reasons?.length ? h('span.muted', `（${a.reasons.join('；')}）`) : null)))) : null;
      // 排程內之中斷（錯誤帶 gapFrom）：在該中斷列下方記錄重新評估；帶入之接續／重啟療程：到「中斷與接續」工具
      // 排程前之中斷（先前療程最後一劑 → 第一個實際服藥日）：非全新療程由 #/ltbi 工具記錄；排程內之中斷／新療程延後開始：在該中斷列下方記錄
      const isGapErr = (e) => e.code === 'REEVALUATION_AFTER_GAP_REQUIRED' || e.code === 'PRETREATMENT_CXR_REQUIRED';
      const preSched = (e) => e.code === 'REEVALUATION_AFTER_GAP_REQUIRED' && ltbiNonNew() && (!e.gapFrom || (E.isIsoDate(model.start) && e.gapFrom < model.start));
      const gapErrs = kind === 'ltbi' ? sched.errors.filter((e) => isGapErr(e) && !preSched(e) && (e.gapFrom || e.gapTo)) : [];
      const needResume = kind === 'ltbi' && sched.errors.some((e) => isGapErr(e) && (preSched(e) || (!e.gapFrom && !e.gapTo)));
      const gapBtns = gapErrs.map((e) => {
        const from = e.gapFrom || model.start;
        const k = model.interruptions.findIndex((r) => r.from <= e.gapTo && r.to >= from);
        return k > -1 ? Button(`記錄中斷 ${k + 1} 之${e.code === 'PRETREATMENT_CXR_REQUIRED' ? '治療前胸部 X 光' : '重新評估'}`, { icon: 'pause', variant: 'primary', small: true, onClick: () => { reevalBoxes.get(k)?.querySelector('input')?.focus(); } }) : null;
      }).filter(Boolean);
      const resumeBtn = needResume ? Button(model.ltbiHandoff?.selection?.courseType === 'switch' ? '前往「轉換處方」檢核' : '前往「中斷與接續」檢核', { icon: 'pause', variant: 'primary', small: true, onClick: () => { ctx.state.update('ltbi', { tab: model.ltbiHandoff?.selection?.courseType === 'switch' ? 'switch' : 'resume' }); ctx.navigate('/ltbi'); } }) : null;
      mount(resultHost, h('section.sc-blocked.card', { 'aria-labelledby': 'sc-blk-h' },
        h('h2#sc-blk-h', icon('danger'), gapErrs.some((e) => e.code === 'PRETREATMENT_CXR_REQUIRED') ? '延後開始超過 1 個月：須先記錄開始服藥前之胸部 X 光' : gapErrs.length ? '中斷超過 1 個月：須先記錄重新評估，才能產生排程' : pp ? (pp.kind === 'art_agent_specified' ? '需先指定抗病毒藥物，目前無法排程' : '等待檢驗結果，目前無法排程') : needResume ? '接續或重啟療程須先完成中斷後之重新評估' : codes.length && !other.length ? '請先確認危險警示，才能排程' : choiceErrs.length && !other.length ? '請先選定必要藥物，才能排程' : '此處方目前無法排程'),
        ppBox,
        RuleAlertList(pp ? [...(reg?.alerts || []).filter((a) => a.code === 'REGIMEN_PENDING_PRECONDITION'), ...(sched.alerts || [])] : (sched.alerts || [])),
        ackPanel,
        // engine 錯誤訊息若與上方警示內容相同則不重複列出
        other.filter((e) => !sched.alerts?.some((a) => typeof a.detail === 'string' && a.detail.replace(/[。．]$/, '').includes(e.message.replace(/[。．]$/, '')))).length
          ? h('ul.sc-blk-reasons', other.filter((e) => !sched.alerts?.some((a) => typeof a.detail === 'string' && a.detail.replace(/[。．]$/, '').includes(e.message.replace(/[。．]$/, '')))).map((e) => h('li', e.message, e.eligibleAlternatives?.length ? h('span', `（此病人可用：${e.eligibleAlternatives.join('、')}）`) : null))) : null,
        resumeBtn ? h('div.stack', h('p.small', '此次中斷發生在本排程開始之前，重新評估之紀錄請在「潛伏結核感染」的', model.ltbiHandoff?.selection?.courseType === 'switch' ? '「轉換處方」' : '「中斷與接續」', '工具中填寫後重新排入；本頁不收集此紀錄。'), h('div.row', resumeBtn)) : null,
        gapBtns.length ? h('div.row', gapBtns) : null,
        adjBox,
        pickers.length ? h('div.stack', h('p', '以下「擇一」藥物為處方的必要部分，請選定其一（選項與劑量取自處方建議）：'), pickers) : null,
        kind === 'ltbi'
          ? h('div.row', h('a.btn.btn-sm', { href: '#/ltbi' }, icon('shield'), '回到潛伏結核感染'),
            Button('改用手動模式（未經處方檢核）', { small: true, variant: 'ghost', onClick: () => { model.ltbiMode = 'manual'; rebuild('ltbi'); } }))
          : h('div.row', h('a.btn.btn-sm', { href: '#/treatment' }, icon('pill'), '回到結核病處方'),
            Button('改用手動選擇療程', { small: true, variant: 'ghost', onClick: () => { model.preset = 'std6'; model.phases = clone(PRESETS.std6.phases); rebuild('preset'); } }))));
      say(codes.length ? `需先確認 ${codes.length} 項危險警示` : choiceErrs.length ? `需先選定：${choiceErrs.map((e) => allChoices.find((x) => x.id === e.choiceId)?.label || e.choiceId).join('、')}` : `無法排程：${sched.errors.map((e) => e.message).join('；')}`);
      if (focusAfter) { focusAfter = null; resultHost.querySelector('#sc-blk-h')?.setAttribute('tabindex', '-1'); resultHost.querySelector('#sc-blk-h')?.focus(); }
    }

    /* ───────── 組裝 ───────── */
    const banner = notes.banner ? h('div.sc-banner', RuleAlert(notes.banner), model.preset === 'handoff' ? Button('改用手動選擇療程', { small: true, variant: 'ghost', onClick: (e) => { model.preset = 'std6'; model.phases = clone(PRESETS.std6.phases); e.currentTarget.closest('.sc-banner').remove(); rebuild('preset'); } }) : null) : null;
    if (notes.added) setTimeout(() => toast(`已從中斷評估加入 ${notes.added} 個中斷期間`), 50);

    container.append(h('div.sc.stack-lg',
      banner,
      h('div.split',
        Card({ title: '療程設定', icon: 'pill', class: 'sc-setup' }, formHost),
        h('div.sticky.sc-side', resultHost)),
      outputs));
    buildForm();
    formHost.addEventListener('input', (e) => { if (e.target.matches('input[type="text"], input[type="date"], input[type="time"]')) recompute.run(); });
    compute();
    if (notes.added) ctx.announce(`已加入 ${notes.added} 個中斷期間，排程已更新`);
    return () => { recompute.cancel(); save(); };
  },
};
