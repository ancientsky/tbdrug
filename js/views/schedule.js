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
  h, icon, mount, Card, Alert, AlertList, Badge, Button, DataTable, DecisionTrace, Progress, toast, createStore,
  numberField, dateField, selectField, checkboxGroup, segmented, toggle, textField, formGrid, formSection, fmt,
} from '../ui/index.js';
import * as E from '../engine/index.js';
import { WEEKDAY_ZH, WEEKDAY_OPTIONS, todayIso, monthOf, debounce, refocus, overlaps, rangeDays, shortDate } from './schedule/common.js';
import { createCalendar, buildDayMap } from './schedule/calendar.js';
import { createExporter } from './schedule/export.js';

const HRZE = ['INH', 'RMP', 'PZA', 'EMB'];
const HRE = ['INH', 'RMP', 'EMB'];
const ph = (id, label, months, drugs) => ({ id, label, months, freq: 'daily', weekdays: null, drugs });
/** 手動選擇用的常見療程（僅為階段長度預設；可逐階段修改月數與服藥方式）。 */
const PRESETS = {
  std6: { label: '2HRZE / 4HR(E)：新病人標準處方（6 個月）', phases: [ph('intensive', '加強期', 2, HRZE), ph('continuation', '持續期', 4, HRE)] },
  std9: { label: '2HRZE / 7HR(E)：持續期延長（9 個月）', phases: [ph('intensive', '加強期', 2, HRZE), ph('continuation', '持續期', 7, HRE)] },
  retreat: { label: '全程 HRZE：再治、DST 未知（6–9 個月）', phases: [ph('full', '全程', 6, HRZE)] },
  custom: { label: '自訂階段', phases: [ph('phase1', '第 1 階段', 2, []), ph('phase2', '第 2 階段', 4, [])] },
};
const FREQ_OPTS = [{ value: 'daily', label: '每日 1 次' }, { value: 'tiw', label: '每週 3 次（指定星期）' }, { value: 'weekly', label: '每週 1 次（指定星期）' }];
const DRUG_ABBR = { INH: 'H', RMP: 'R', PZA: 'Z', EMB: 'E', RFB: 'Rfb', SM: 'S', LFX: 'Lfx', MFX: 'Mfx' };
const clone = (x) => JSON.parse(JSON.stringify(x));
const SOURCE_NAME = { treatment: '結核病處方', ltbi: '潛伏結核感染', interruption: '中斷與例外' };

const DEFAULTS = {
  kind: 'tb', preset: 'std6', phases: clone(PRESETS.std6.phases), handoff: null,
  ltbiId: '3HP', ltbiWeekday: 'auto', ltbiTaken: 0, start: '', asOf: '', renal: null, renalDays: [1, 3, 5],
  positive: false, conversion: '', embUntil: 'auto', postYears: 3, interruptions: [],
  tab: 'grid', month: null, selected: null, sig: null,
};
const S = createStore(DEFAULTS, { persistKey: 'schedule-view:v1' });

/** 依服藥方式把「月數」換算成劑次（1 個月＝30 天；每週 3 次／1 次按相同日曆長度換算）。 */
function dosesOf(p) {
  const days = (Number(p.months) || 0) * E.DAYS_PER_MONTH;
  if (p.freq === 'tiw') return Math.max(1, Math.round((days / 7) * 3));
  if (p.freq === 'weekly') return Math.max(1, Math.round(days / 7));
  return Math.max(1, Math.round(days));
}
const freqText = (f, wds) => `${E.FREQ_LABEL[f] || f}${wds && f !== 'daily' ? `（週${wds.slice().sort((a, b) => a - b).map((d) => WEEKDAY_ZH[d]).join('、')}）` : ''}`;
const drugsOfRegimenPhase = (p) => (p.drugs || []).filter((d) => d.role !== 'omitted' && !d.contraindicated).map((d) => d.drug);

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
      model.ltbiWeekday = Number.isInteger(rest.ltbiWeekday) ? rest.ltbiWeekday : 'auto';
    } else if (kind === 'tb') {
      const useRegimen = rest.regimen && rest.regimen.ok && (rest.source === 'treatment' || !Array.isArray(rest.phases) || !rest.phases.length);
      if (useRegimen && rest.regimen.referral) referral = true;
      else if (useRegimen) {
        const base = E.phasesFromRegimen(rest.regimen, rest.durationChoice || 'min');
        phases = base.map((b, i) => ({ id: b.id, label: b.label, months: b.months, freq: 'daily', weekdays: null, drugs: drugsOfRegimenPhase(rest.regimen.phases[i]) }));
      } else if (Array.isArray(rest.phases) && rest.phases.length) {
        phases = rest.phases.map((p, i) => ({
          id: String(p.id || `phase${i + 1}`), label: p.label || p.id || `第 ${i + 1} 階段`,
          months: Number.isFinite(p.months) ? p.months : Number.isFinite(p.doses) ? p.doses / E.DAYS_PER_MONTH : 2,
          freq: ['daily', 'tiw', 'weekly'].includes(p.frequency) ? p.frequency : 'daily', weekdays: Array.isArray(p.weekdays) ? p.weekdays : null,
          drugs: Array.isArray(p.drugs) ? p.drugs : [],
        }));
      }
      if (phases) {
        model.kind = 'tb';
        model.handoff = { label: (rest.source === 'treatment' ? (rest.regimenCode || rest.regimen?.regimenCode) : rest.title || rest.regimenCode || rest.regimen?.regimenCode) || '帶入的處方', phases: clone(phases), source: rest.source || null };
        model.preset = 'handoff'; model.phases = clone(phases);
      }
    }
    // 「結核病處方」頁不設定開始日：其帶入內容中的 startDate 可能是其他來源殘留，故不採用。
    if (E.isIsoDate(rest.startDate) && rest.source !== 'treatment') model.start = rest.startDate;
    if (rest.source === 'treatment' || rest.source === 'ltbi') model.interruptions = [];
    if (Array.isArray(rest.interruptions) && rest.source !== 'treatment') model.interruptions = rest.interruptions.filter((r) => r && E.isIsoDate(r.from) && E.isIsoDate(r.to)).map((r) => ({ from: r.from, to: r.to }));
    if (typeof rest.positiveAtBaseline === 'boolean') model.positive = rest.positiveAtBaseline;
    if (typeof rest.renalTiw === 'boolean') model.renal = rest.renalTiw;
    model.month = null; model.selected = null;
    notes.banner = referral
      ? { level: 'warning', title: '帶入的處方需轉介，未產生排程', detail: '抗藥性結核病（RR/MDR-TB）處方由專家／TMTC 個別設計，本頁不外推日期；以下為手動選擇的療程。' }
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
    if (!model.start) model.start = todayIso();
    if (!model.asOf) model.asOf = todayIso();
    if (model.preset === 'handoff' && !model.handoff) { model.preset = 'std6'; model.phases = clone(PRESETS.std6.phases); }

    const save = () => { S.set(clone(model)); };
    const formHost = h('div.sc-form.stack');
    const resultHost = h('div.sc-result.stack');
    const intMeta = new Map(); // row index → meta node (更新漏服劑次)
    const intFields = []; // row index → { from, to } 欄位（不存入 model，避免序列化 DOM）
    let binds = []; let lastSay = null; let first = true; let lastOk = null;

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
      binds = []; intMeta.clear(); intFields.length = 0;
      const kind = segmented({ label: '療程類型', name: 'kind', value: model.kind, options: [{ value: 'tb', label: '活動性結核病' }, { value: 'ltbi', label: '潛伏結核感染' }] });
      bindField(kind, (v) => { model.kind = v; }, { structural: true });
      const start = dateField({ label: '開始治療日', name: 'start', value: model.start, required: true, hint: '第一次服藥的日期' });
      bindField(start, (v) => { model.start = v; });
      const asOf = dateField({ label: '進度計算日', name: 'asOf', value: model.asOf, hint: '計算已服／剩餘劑次的基準日，預設今天；假設除中斷外皆按時服藥' });
      bindField(asOf, (v) => { model.asOf = v; });

      mount(formHost,
        formSection('療程', kind, model.kind === 'tb' ? tbFields() : ltbiFields()),
        formSection('日期', formGrid(start, asOf)),
        model.kind === 'tb' && model.phases.some((p) => p.freq === 'daily') ? renalSection() : null,
        model.kind === 'tb' ? followSection() : null,
        interruptionSection());
    }

    function tbFields() {
      const options = [
        ...(model.handoff ? [{ value: 'handoff', label: `帶入：${model.handoff.label}` }] : []),
        ...Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label })),
      ];
      const preset = selectField({ label: '處方與療程長度', name: 'preset', options, value: model.preset, hint: '從「結核病處方」帶入或手動選擇；各階段月數與服藥方式可再調整' });
      preset.on(() => {
        model.preset = preset.value;
        model.phases = clone(model.preset === 'handoff' ? model.handoff.phases : PRESETS[model.preset].phases);
        model.embUntil = 'auto';
        rebuild('preset');
      });
      const editable = model.preset === 'custom';
      const list = h('ol.sc-phases', model.phases.map((p, i) => h('li', phaseEditor(p, i, editable))));
      const add = editable && model.phases.length < 4 ? Button('新增階段', { icon: 'check', small: true, onClick: () => {
        pull(); const n = model.phases.length + 1;
        model.phases.push(ph(`phase${n}`, `第 ${n} 階段`, 2, [])); buildForm(); refocus(formHost, `p${n - 1}-label`); recompute.run();
      } }) : null;
      return [preset.el, list, add];
    }

    function phaseEditor(p, i, editable) {
      const dosesOut = h('p.sc-doses', { 'aria-live': 'off' });
      const sync = () => { mount(dosesOut, icon('pill'), ` 共 ${dosesOf(p)} 劑`, p.drugs?.length ? h('span.muted', `　${p.drugs.map((d) => DRUG_ABBR[d] || d).join('')}`) : null); };
      const label = editable ? bindField(textField({ label: '階段名稱', name: `p${i}-label`, value: p.label, required: true }), (v) => { p.label = v || `第 ${i + 1} 階段`; }) : null;
      const months = bindField(numberField({ label: '月數', name: `p${i}-months`, unit: '個月', value: p.months, min: 0.5, max: 24, required: true, hint: '1 個月以 30 天計' }), (v) => { if (Number.isFinite(v) && v >= 0.5 && v <= 24) p.months = v; sync(); });
      const freq = bindField(selectField({ label: '服藥方式', name: `p${i}-freq`, options: FREQ_OPTS, value: p.freq }), (v) => {
        if (v !== p.freq) { p.freq = v; p.weekdays = v === 'tiw' ? [1, 3, 5] : null; }
      }, { structural: true });
      let wd = null;
      if (p.freq === 'tiw') {
        wd = bindField(checkboxGroup({ label: '每週服藥的 3 天', name: `p${i}-wd`, options: WEEKDAY_OPTIONS, value: p.weekdays || [1, 3, 5], validate: (v) => (v.length === 3 ? null : `請剛好選 3 天（目前 ${v.length} 天）`) }), (v) => { p.weekdays = v; });
      } else if (p.freq === 'weekly') {
        wd = bindField(selectField({ label: '每週服藥日', name: `p${i}-wd`, options: [{ value: 'auto', label: '依階段第一天' }, ...WEEKDAY_OPTIONS], value: p.weekdays?.[0] ?? 'auto' }), (v) => { p.weekdays = v === 'auto' ? null : [v]; });
      }
      if (wd) wd.el.classList.add('span-all');
      sync();
      const remove = editable && model.phases.length > 1 ? Button(`移除${p.label}`, { icon: 'trash', small: true, variant: 'ghost', onClick: () => { pull(); model.phases.splice(i, 1); buildForm(); refocus(formHost, 'preset'); recompute.run(); } }) : null;
      return h('fieldset.sc-phase', { class: `ph-${i % 4}` },
        h('legend', h('span.sc-phase-dot', { 'aria-hidden': 'true' }), `第 ${i + 1} 階段：${p.label}`),
        formGrid(label, months, freq, wd), h('div.sc-phase-foot', dosesOut, remove));
    }

    function ltbiFields() {
      const reg = E.LTBI_REGIMENS[model.ltbiId] || E.LTBI_REGIMENS['3HP'];
      const sel = bindField(selectField({ label: 'LTBI 處方', name: 'ltbi', value: model.ltbiId, options: Object.values(E.LTBI_REGIMENS).map((r) => ({ value: r.id, label: `${r.name}${r.tmtcOnly ? '（限 TMTC）' : ''}` })) }), (v) => { if (v !== model.ltbiId) model.ltbiTaken = 0; model.ltbiId = v; }, { structural: true });
      const wd = reg.frequency === 'weekly'
        ? bindField(selectField({ label: '每週服藥日', name: 'ltbi-wd', options: [{ value: 'auto', label: '依開始日' }, ...WEEKDAY_OPTIONS], value: model.ltbiWeekday }), (v) => { model.ltbiWeekday = v; })
        : null;
      return [sel.el, wd?.el, h('p.sc-doses', icon('pill'), ` 共 ${reg.doses} 劑${model.ltbiTaken ? `（已服 ${model.ltbiTaken} 劑，排程剩餘 ${E.phasesFromLtbi(reg.id, model.ltbiTaken)[0].doses} 劑）` : ''}・${reg.frequency === 'weekly' ? '每週 1 次' : '每日 1 次'}・須於 ${reg.deadlineDays} 天內完成・${reg.dot === 'required' ? '須都治（DOT）' : '鼓勵都治'}`)];
    }

    function renalSection() {
      const on = bindField(toggle({ label: '腎功能不全：EMB／PZA 每週 3 次', name: 'renal', value: model.renal, hint: 'CCr < 30 mL/min 或血液透析：INH、RMP 仍每日服用，PZA、EMB 改於每週固定 3 天服用（透析者於透析後給藥）。月曆會以「3×」標示這些日子。' }), (v) => { model.renal = v; }, { structural: true });
      const days = model.renal ? bindField(checkboxGroup({ label: '每週 3 次藥物的服藥日', name: 'renal-days', options: WEEKDAY_OPTIONS, value: model.renalDays, validate: (v) => (v.length === 3 ? null : `請剛好選 3 天（目前 ${v.length} 天）`) }), (v) => { model.renalDays = v; }) : null;
      return formSection('劑量時程調整', on, days);
    }

    function followSection() {
      const pos = bindField(toggle({ label: '治療前痰塗片或培養陽性', name: 'positive', value: model.positive, hint: '陽性者建議每月驗痰直到陰轉' }), (v) => { model.positive = v; }, { structural: true });
      const conv = model.positive ? bindField(dateField({ label: '痰陰轉日（選填）', name: 'conversion', value: model.conversion, hint: '填入後，每月驗痰排到此日為止' }), (v) => { model.conversion = v; }) : null;
      const embOpts = [{ value: 'auto', label: '依處方判斷' }, ...model.phases.map((p) => ({ value: p.id, label: `至${p.label}結束` })), { value: 'none', label: '未使用 EMB' }];
      const emb = bindField(selectField({ label: '使用 EMB 至', name: 'emb', options: embOpts, value: embOpts.some((o) => o.value === model.embUntil) ? model.embUntil : 'auto', hint: '使用 EMB 期間每月檢查視力及辨色力' }), (v) => { model.embUntil = v; });
      const yrs = bindField(selectField({ label: '完治後追蹤', name: 'postYears', value: model.postYears, options: [1, 2, 3, 4, 5].map((y) => ({ value: y, label: `${y} 年` })) }), (v) => { model.postYears = v; });
      return formSection('追蹤檢查', pos, conv, formGrid(emb, yrs));
    }

    function interruptionSection() {
      const rows = model.interruptions.map((r, i) => {
        const from = bindField(dateField({ label: '第一天未服藥', name: `int${i}-from`, value: r.from, required: true }), (v) => { r.from = v; });
        const to = bindField(dateField({ label: '最後一天未服藥', name: `int${i}-to`, value: r.to, required: true }), (v) => { r.to = v; });
        intFields[i] = { from, to };
        const meta = h('p.sc-int-meta', { 'aria-live': 'off' });
        intMeta.set(i, meta);
        const rm = Button(`移除中斷 ${i + 1}`, { icon: 'trash', small: true, variant: 'ghost', onClick: () => {
          pull(); model.interruptions.splice(i, 1); buildForm();
          refocus(formHost, model.interruptions.length ? `int${Math.max(0, i - 1)}-from` : null, formHost.querySelector('[data-add-int]'));
          recompute.run(); ctx.announce(`已移除中斷 ${i + 1}`);
        } });
        return h('li', h('fieldset.sc-int', h('legend', icon('pause'), `中斷 ${i + 1}`), formGrid(from, to), h('div.sc-int-foot', meta, rm)));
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
    function enginePhases() {
      if (model.kind === 'ltbi') {
        return E.phasesFromLtbi(model.ltbiId, Number(model.ltbiTaken) || 0).map((p) => ({ ...p, ...(p.frequency === 'weekly' && model.ltbiWeekday !== 'auto' ? { weekdays: [Number(model.ltbiWeekday)] } : {}) }));
      }
      return model.phases.map((p) => ({ id: p.id, label: p.label, doses: dosesOf(p), frequency: p.freq, ...(p.weekdays && p.freq !== 'daily' ? { weekdays: p.weekdays } : {}) }));
    }

    function compute() {
      pull();
      const bad = validate();
      save();
      if (bad.length) {
        outputs.hidden = true; lastOk = null;
        mount(resultHost, Alert({ level: 'warning', title: '輸入有誤，排程暫停更新', detail: bad.map((f) => `${ctxLabel(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) }),
          h('div.row', bad.slice(0, 4).map((f) => Button(`前往「${ctxLabel(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }))));
        say(`輸入有誤：${bad.map(ctxLabel).join('、')}，排程暫停更新`);
        return;
      }
      const phases = enginePhases();
      const ints = model.interruptions.map((r) => ({ from: r.from, to: r.to }));
      const sched = E.buildSchedule({ startDate: model.start, phases, interruptions: ints, asOf: model.asOf || undefined });
      if (!sched.ok) {
        outputs.hidden = true; lastOk = null;
        mount(resultHost, AlertList(sched.alerts));
        say('無法產生排程，請檢查輸入');
        return;
      }
      outputs.hidden = false;
      const firstDose = sched.phases[0].startDate;
      const reg = model.kind === 'ltbi' ? E.LTBI_REGIMENS[model.ltbiId] : null;

      // 追蹤檢查（僅活動性結核病）
      let fu = null; let embEnd = null;
      if (model.kind === 'tb') {
        let embPhase = model.embUntil;
        if (embPhase === 'auto') {
          const known = model.phases.some((p) => p.drugs?.length);
          const idx = known ? model.phases.map((p) => p.drugs?.includes('EMB')).lastIndexOf(true) : model.phases.length - 1;
          embPhase = idx > -1 ? model.phases[idx].id : 'none';
        }
        embEnd = embPhase === 'none' ? null : sched.phases.find((p) => p.id === embPhase)?.endDate || null;
        fu = E.buildFollowUps({
          startDate: firstDose, endDate: sched.endDate, embEndDate: embEnd || undefined, positiveAtBaseline: model.positive,
          conversionDate: model.positive && E.isIsoDate(model.conversion) ? model.conversion : undefined, postTreatmentYears: Number(model.postYears) || 3,
        });
      }
      // 腎功能不全：每週 3 次藥物的服藥日（每日療程中的 EMB／PZA）
      let tiwDates = new Set(); let extra;
      if (model.kind === 'tb' && model.renal && model.phases.some((p) => p.freq === 'daily')) {
        const ids = model.phases.filter((p) => p.freq === 'daily' && (!p.drugs?.length || p.drugs.some((d) => d === 'PZA' || d === 'EMB'))).map((p) => p.id);
        sched.phases.filter((p) => ids.includes(p.id)).forEach((p) => E.filterByWeekdays(p.doseDates, model.renalDays).forEach((d) => tiwDates.add(d)));
        extra = ids.map((id) => ({ phaseId: id, label: '每週 3 次藥物（EMB／PZA）', weekdays: model.renalDays }));
      }
      // LTBI：完治期限與中斷後接續判定（ltbiResume）
      let ltbi = null;
      if (reg) {
        const deadline = E.addDays(firstDose, reg.deadlineDays - 1);
        ltbi = { reg, deadline, ok: sched.endDate <= deadline, over: E.diffDays(deadline, sched.endDate), resume: null };
        const inTx = ints.filter((r) => r.from <= sched.endDate && r.to >= firstDose).sort((a, b) => (a.from < b.from ? -1 : 1));
        const lastInt = inTx[inTx.length - 1];
        if (lastInt) {
          const all = sched.phases.flatMap((p) => p.doseDates);
          const before = all.filter((d) => d < lastInt.from);
          if (before.length) {
            ltbi.resume = E.ltbiResume({ regimenId: reg.id, startDate: firstDose, dosesTaken: before.length, lastDoseDate: before[before.length - 1], resumeDate: E.addDays(lastInt.to, 1) });
            ltbi.resumeFor = lastInt;
          }
        }
      }

      renderResult({ sched, fu, ltbi, firstDose, ints });
      updateIntMeta(sched);
      // 月曆
      const fuEv = fu?.ok ? fu.events : [];
      const map = buildDayMap(sched, fuEv, { interruptions: ints, tiwDates });
      const lastDate = [sched.endDate, ...fuEv.map((e) => e.date)].sort().pop();
      const today = todayIso();
      const minMonth = monthOf([model.start, firstDose].sort()[0]);
      const maxMonth = monthOf(lastDate);
      const keepSel = model.selected && model.selected >= `${minMonth}-01` && monthOf(model.selected) <= maxMonth;
      const sel = keepSel ? model.selected : (today >= model.start && today <= sched.endDate ? today : firstDose);
      const tl = timelineData(sched, ints, fuEv, firstDose);
      cal.update({ map, total: sched.totalPlannedDoses, minMonth, maxMonth, today, start: firstDose, end: sched.endDate, segments: tl.segments, markers: tl.markers, month: keepSel && model.month ? model.month : monthOf(sel), selected: sel, tab: model.tab });
      // 匯出
      const phaseDetails = {};
      model.phases.forEach((p) => { if (p.drugs?.length) phaseDetails[p.id] = `${p.label}：${p.drugs.map((d) => E.DRUGS[d]?.name || d).join('、')}`; });
      exporter.update({ sched, fuEvents: fuEv, kind: model.kind, phaseDetails, extraWeekdayReminders: extra });

      const s = `已更新排程：預計 ${fmt.date(sched.endDate)} 完成，共 ${sched.totalPlannedDoses} 劑${sched.delayDays > 0 ? `，因中斷順延 ${sched.delayDays} 天` : ''}${ltbi && !ltbi.ok ? `，超過完治期限 ${ltbi.over} 天` : ''}`;
      lastOk = sched;
      say(s);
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
        return { label: `${p.label}${n > 1 ? '（續）' : ''}`, days: s.days, start: s.start, end: s.end, detail: n === 1 ? `${freqText(p.frequency, p.weekdays)}・${p.plannedDoses} 劑` : null };
      });
      const byDate = new Map();
      fuEv.filter((e) => e.date >= firstDose && e.date <= sched.endDate).forEach((e) => { byDate.set(e.date, [...(byDate.get(e.date) || []), e.label]); });
      const markers = [...byDate.entries()].map(([date, labels]) => ({ day: E.diffDays(firstDose, date), date, label: labels.join('、') }));
      return { segments, markers };
    }

    function renderResult({ sched, fu, ltbi, firstDose, ints }) {
      const pr = sched.progress;
      const delayed = sched.delayDays > 0;
      const hero = h('div.sc-hero', { class: ltbi && !ltbi.ok ? 'is-bad' : delayed ? 'is-delayed' : '' },
        h('p.sc-hero-k', '預計完成日（最後一劑）'),
        h('p.sc-hero-date', { dataset: { iso: sched.endDate } }, fmt.date(sched.endDate)),
        h('p.sc-hero-sub', `共 ${sched.totalPlannedDoses} 劑・日曆 ${sched.calendarDays} 天・首劑 ${fmt.date(firstDose)}`),
        h('div.row',
          delayed ? Badge(`因中斷順延 ${sched.delayDays} 天`, 'warning', 'pause') : Badge('無中斷順延', 'success', 'success'),
          delayed ? h('span.small.muted', '原預定 ', h('span.nowrap', { dataset: { iso: sched.plannedEndDateWithoutInterruption } }, fmt.date(sched.plannedEndDateWithoutInterruption))) : null));

      const tiles = [
        ['總劑次', sched.totalPlannedDoses, null],
        ['已服', pr ? pr.dosesTaken : '—', pr ? `截至 ${shortDate(pr.asOf)}` : null],
        ['漏服', pr ? pr.dosesMissed : sched.totalMissedDoses, pr ? '中斷日' : null],
        ['剩餘', pr ? pr.dosesRemaining : '—', null],
        ['服藥遵從率', pr && pr.adherencePct != null ? `${pr.adherencePct}%` : '—', '至今已服比例'],
      ];
      const stats = h('ul.sc-stats', tiles.map(([k, v, sub]) => h('li', h('span.sc-stat-k', k), h('span.sc-stat-v.num', String(v)), sub ? h('span.sc-stat-sub', sub) : null)));
      const phaseLabel = pr ? ({ completed: '已完成', not_started: '尚未開始' }[pr.currentPhaseId] || sched.phases.find((p) => p.id === pr.currentPhaseId)?.label || '—') : null;
      const progress = pr ? Progress({ label: `療程進度（目前：${phaseLabel}）`, value: pr.dosesTaken, max: sched.totalPlannedDoses, text: `${pr.dosesTaken} / ${sched.totalPlannedDoses} 劑（${pr.percentComplete}%）` }) : null;

      const table = DataTable({
        caption: '各階段日期與劑次', rowHeader: 'label',
        columns: [
          { key: 'label', label: '階段' },
          { key: 'freq', label: '服藥方式', render: (r) => freqText(r.frequency, r.weekdays) },
          { key: 'startDate', label: '開始', render: (r) => h('span.nowrap', { dataset: { iso: r.startDate } }, fmt.date(r.startDate)) },
          { key: 'endDate', label: '結束', render: (r) => h('span.nowrap', { dataset: { iso: r.endDate } }, fmt.date(r.endDate)) },
          { key: 'plannedDoses', label: '劑次', numeric: true },
          { key: 'taken', label: '已服', numeric: true, render: (r) => (pr ? String(pr.perPhase.find((x) => x.id === r.id)?.taken ?? 0) : '—') },
          { key: 'missed', label: '漏服', numeric: true, render: (r) => String(r.missedDates.length) },
        ],
        rows: sched.phases,
      });

      const ltbiBlock = ltbi ? h('div.sc-deadline', { class: ltbi.ok ? 'is-ok' : 'is-bad' },
        h('span.sc-deadline-ico', { 'aria-hidden': 'true' }, icon(ltbi.ok ? 'success' : 'danger')),
        h('div',
          h('p.sc-deadline-k', `完治期限（首劑起 ${ltbi.reg.deadlineDays} 天內）`),
          h('p.sc-deadline-v', { dataset: { iso: ltbi.deadline } }, fmt.date(ltbi.deadline)),
          h('p.sc-deadline-s', ltbi.ok ? h('strong', `可於期限內完成（餘裕 ${E.diffDays(sched.endDate, ltbi.deadline)} 天）`) : h('strong', `超過期限 ${ltbi.over} 天：應評估重啟或轉換處方`)),
          h('p.small.muted', '期限依指引 10.4.4（表 10-5）：自開始治療日起計算（含當日）；此處以實際首劑日為開始日。'))) : null;

      // engine 的 SCHED_INTERRUPTION 說明含 API 名稱（assessInterruption / ltbiResume）；顯示時換成功能名稱。
      const alerts = [...sched.alerts, ...(ltbi?.resume?.ok ? ltbi.resume.alerts : [])]
        .map((a) => (typeof a.detail === 'string' ? { ...a, detail: a.detail.replace(/（assessInterruption \/ ltbiResume）/, model.kind === 'ltbi' ? '（潛伏結核感染頁的中斷與接續）' : '（中斷與例外）') } : a));
      const longGap = sched.longestInterruptionDays >= 14 && model.kind === 'tb';
      const trace = [...sched.trace, ...(fu?.trace || []), ...(ltbi?.resume?.trace || [])];

      // engine 若標示此療程無效／須重啟（LTBI 超過完治期限等），以醒目橫幅呈現（欄位名稱寬鬆比對，向後相容）。
      const invalid = sched.valid === false || sched.invalid === true || sched.restartRequired === true || sched.restartNeeded === true || sched.status === 'restart' || sched.status === 'invalid';
      const notices = [sched.notice, ...(Array.isArray(sched.notices) ? sched.notices : [])].filter(Boolean)
        .map((n) => (typeof n === 'string' ? { level: 'info', title: '排程說明', detail: n } : { level: n.level || 'info', title: n.title || '排程說明', detail: n.detail || n.message || '', cite: n.cite || null, source: n.source }));
      mount(resultHost,
        invalid ? Alert({ level: 'danger', title: sched.invalidReason || sched.statusLabel || '此療程依目前日期無法有效完成，須重新評估或重啟', detail: sched.invalidDetail || '請依提示評估是否重啟治療或轉換處方；下方日期僅供參考。' }, { headingLevel: 2 }) : null,
        notices.length ? AlertList(notices) : null,
        Card({ title: '排程結果', icon: 'calendar', tone: 'primary', class: 'sc-summary' },
          hero, ltbiBlock, stats, progress, table,
          ltbi?.resume?.ok ? h('p.sc-resume', icon('info'), h('span', `最後一次中斷（${shortDate(ltbi.resumeFor.from)}–${shortDate(ltbi.resumeFor.to)}）後接續：`, h('strong', ltbi.resume.actionLabel))) : null,
          alerts.length ? h('div.stack', h('h3.sc-sub', '提示'), AlertList(alerts)) : null,
          longGap || (ints.length && model.kind === 'tb') ? h('p.sc-assess', icon('pause'), h('span', '中斷後是否可直接接續、需補哪些檢查，請逐一按中斷旁的「評估此中斷」，或前往 ', h('a', { href: '#/interruption' }, '中斷與例外'), '。')) : null,
          model.kind === 'ltbi' && ints.length ? h('p.sc-assess', icon('shield'), h('span', 'LTBI 中斷後的接續、重啟與轉換處方，請見 ', h('a', { href: '#/ltbi' }, '潛伏結核感染'), '。')) : null,
          DecisionTrace(trace, { title: '排程決策邏輯' })));
    }

    /* ───────── 組裝 ───────── */
    const banner = notes.banner ? h('div.sc-banner', Alert(notes.banner), model.preset === 'handoff' ? Button('改用手動選擇療程', { small: true, variant: 'ghost', onClick: (e) => { model.preset = 'std6'; model.phases = clone(PRESETS.std6.phases); e.currentTarget.closest('.sc-banner').remove(); rebuild('preset'); } }) : null) : null;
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
