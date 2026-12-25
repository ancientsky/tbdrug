// 抗藥性結核（#/drtb）— 療程事件分頁：處方＋事件類型＋參數 → drTbCourseEvent()。
// 來源有明文才有判定；兩處條文衝突時引擎回傳「需專家決定」並把兩說並列，本檔照實呈現。
import {
  h, icon, Badge, DecisionTrace, numberField, selectField, segmented, formGrid,
} from '../../ui/index.js';
import { DR_REGIMEN_LIST, DR_EVENT_TYPES, DR_EVENT_TYPE_LABELS, DR_DRUG_LIST, DR_OUTCOME_LABEL } from '../../engine/index.js';
import { ruleLink, sourceBadge, Cite, alertList } from './result.js';

/* 事件類型、標籤與各類型的參數（含必填與範圍）全部來自引擎的 DR_EVENT_TYPE_LABELS。 */
const SPEC = (t) => DR_EVENT_TYPE_LABELS[t] || { label: t, params: [] };
const TYPE_LABEL = Object.fromEntries(DR_EVENT_TYPES.map((t) => [t, SPEC(t).label]));
const REGIMENS = DR_REGIMEN_LIST.map((r) => ({ value: r.id, label: `${r.name}${r.source === 'WHO' ? '（WHO 補充）' : ''}` }));
const TYPES = DR_EVENT_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }));
const DRUGS = DR_DRUG_LIST.map((d) => ({ value: d.code, label: `${d.code}（${d.name}）` }));
const TRI = [{ value: 'U', label: '未知' }, { value: 'N', label: '否' }, { value: 'Y', label: '是' }];
/* 欄位 name：沿用簡短名稱（doseMg → dr-ev-dose、duringLoading → dr-ev-loading）。 */
const FIELD_NAME = { doseMg: 'dr-ev-dose', duringLoading: 'dr-ev-loading' };
const fieldName = (k) => FIELD_NAME[k] || `dr-ev-${k}`;

/** buildEventInputs(state, onChange) → { el, read() → { event | null, state, incomplete:string[] }, set(state), invalid() } */
export function buildEventInputs(state, onChange) {
  const F = {
    regimenId: selectField({ label: '目前使用的處方', name: 'dr-ev-regimen', options: REGIMENS, placeholder: '請選擇處方', value: state.regimenId || null }),
    type: selectField({ label: '發生的事件', name: 'dr-ev-type', options: TYPES, placeholder: '請選擇事件', value: state.type || null }),
  };
  const values = {};           // 各參數目前的值（切換事件類型時保留同名參數）
  for (const k of ['days', 'week', 'doseMg', 'month', 'drug', 'duringLoading']) if (state[k] != null) values[k] = state[k];
  let P = {}; let shown = null; // 目前事件類型的參數欄位
  const paramGrid = h('div.form-grid');
  const paramBox = h('div.dr-ev-params.tx-reveal', paramGrid);
  const el = h('div.stack.dr-ev-inputs', formGrid(F.regimenId, F.type), paramBox);

  function makeField(p) {
    const name = fieldName(p.key); const label = p.label + (p.required ? '' : '（選填）');
    if (p.type === 'number') {
      const f = numberField({ label, name, unit: p.unit, min: p.min, max: p.max, integer: p.unit !== 'mg', required: !!p.required });
      if (typeof values[p.key] === 'number') f.value = values[p.key];
      return f;
    }
    if (p.type === 'boolean') return segmented({ label, name, value: typeof values[p.key] === 'boolean' ? (values[p.key] ? 'Y' : 'N') : 'U', options: TRI });
    return selectField({ label, name, options: DRUGS, placeholder: '請選擇藥物', value: values[p.key] || null });
  }
  function capture() {
    for (const p of SPEC(shown).params) {
      const f = P[p.key]; if (!f) continue;
      if (p.type === 'boolean') { if (f.value === 'U') delete values[p.key]; else values[p.key] = f.value === 'Y'; }
      else if (f.value == null || f.value === '') delete values[p.key];
      else values[p.key] = f.value;
    }
  }
  function sync(force) {
    const type = F.type.value || null;
    if (type === shown && !force) return;
    if (shown && !force) capture();
    shown = type; P = {};
    const params = type ? SPEC(type).params : [];
    paramGrid.replaceChildren(...params.map((p) => { P[p.key] = makeField(p); return P[p.key].el; }));
    paramBox.hidden = params.length === 0;
  }
  el.addEventListener('change', () => { sync(); onChange(); });
  el.addEventListener('input', () => onChange());
  sync(true);

  function read() {
    sync();
    const type = F.type.value;
    const st = { regimenId: F.regimenId.value || '', type: type || '' };
    const incomplete = [];
    if (!st.regimenId) incomplete.push('目前使用的處方');
    if (!st.type) incomplete.push('發生的事件');
    const event = { regimenId: st.regimenId, type: st.type };
    capture();
    for (const p of (type ? SPEC(type).params : [])) {
      const v = values[p.key];
      if (v == null || v === '') { if (p.required) incomplete.push(p.label); } else { event[p.key] = v; st[p.key] = v; }
    }
    return { event: incomplete.length ? null : event, state: st, incomplete };
  }
  function set(s) {
    F.regimenId.value = s.regimenId || null; F.type.value = s.type || null;
    for (const k of Object.keys(values)) delete values[k];
    for (const k of ['days', 'week', 'doseMg', 'month', 'drug', 'duringLoading']) if (s[k] != null) values[k] = s[k];
    sync(true);
  }
  const invalid = () => Object.values(P).filter((f) => {
    if (!f.validate || !f.input) return false;
    if (f.input.value.trim() === '') { f.setError(null); return false; }
    return !f.validate();
  });
  return { el, F, read, set, invalid, label: (f) => f.el.querySelector('.field-label')?.textContent.replace(/＊/g, '') || f.name };
}

const OUTCOME = {
  continue: ['success', 'success'], modify: ['warning', 'warning'], stop_regimen: ['danger', 'danger'],
  needs_expert: ['warning', 'doctor'], not_covered: ['info', 'info'],
};

export function renderEvent(res) {
  const [tone, ic] = OUTCOME[res.outcome] || ['info', 'info'];
  const both = res.outcome === 'needs_expert';
  const two = !both && !!res.alsoCite;
  return h('div.stack.dr-event-result', { dataset: { outcome: res.outcome } },
    h('div.au-verdict', { class: `tone-${tone}`, role: 'group', 'aria-label': '療程事件判定' },
      h('span.au-verdict-icon', { 'aria-hidden': 'true' }, icon(ic)),
      h('div.au-verdict-body',
        h('p.au-verdict-kicker', `${res.regimenName}｜${TYPE_LABEL[res.type] || res.type}`),
        h('p.au-verdict-label', { dataset: { testid: 'outcome' } }, res.outcomeLabel || DR_OUTCOME_LABEL[res.outcome] || res.outcome),
        h('p.au-verdict-lead', h('strong', res.title)))),
    both ? h('p.dr-both', icon('warning'), '來源之間（或同一來源的不同條文）說法不一致：以下兩說並列，本工具不擇一，須由專家決定。') : null,
    two ? h('p.dr-both', icon('info'), '此事件另有第二個來源（或條文）的寫法：兩者並列於下方，請一併參考。') : null,
    res.outcome === 'not_covered' ? h('p.dr-both', icon('info'), '來源沒有明文規定此情況：本工具不自行推定，以下僅列出相關原文供參考。') : null,
    h('section.dr-sec', h('h3', icon('book'), '依據與說明'),
      h('div.dr-ev-detail', { dataset: { testid: 'detail' } }, String(res.detail || '').split(/(?=條文[一二三四]（)|(?=WHO（補充參考)|(?=WHO：)/).filter(Boolean).map((t) => h('p', t))),
      h('p.dr-cites', { dataset: { testid: 'cite' } }, sourceBadge(res.source), Cite(res.cite), res.ruleId ? ruleLink(res.ruleId) : null),
      res.alsoCite ? h('p.dr-cites.dr-also', { dataset: { testid: 'also-cite' } }, h('span.dr-also-k', '另一來源／條文：'), sourceBadge(res.alsoCite.source), Cite(res.alsoCite)) : null),
    res.actions?.length ? h('section.dr-sec', h('h3', icon('check'), '處置'), h('ul.dr-actions', res.actions.map((a) => h('li', a)))) : null,
    alertList((res.alerts || []).filter((a) => !/^DR_EVENT_/.test(a.code || '') && a.code !== 'DR_TMTC_REQUIRED'), '其他提示'),
    h('p.dr-note', Badge('處方調整應由 TMTC 團隊決定', 'accent', 'doctor')),
    DecisionTrace(res.trace, { title: '判定邏輯', headingLevel: 4 }));
}

export function eventText(res, event) {
  const L = ['【抗藥性結核療程事件（不取代 TMTC 團隊決定）】'];
  L.push(`處方：${REGIMENS.find((r) => r.value === event.regimenId)?.label || event.regimenId}；事件：${TYPE_LABEL[event.type] || event.type}${Object.entries(event).filter(([k]) => !['regimenId', 'type'].includes(k)).map(([k, v]) => `；${k}=${v}`).join('')}`);
  if (!res.ok) { L.push(`未能判定：${(res.errors || []).map((e) => e.message).join('；')}`); return L.join('\n'); }
  L.push(`判定：${res.outcomeLabel}—${res.title}`, res.detail);
  if (res.actions?.length) L.push(`處置：${res.actions.join('；')}`);
  L.push(`規則：${res.ruleId}`);
  return L.join('\n');
}
export const eventRuleIds = (res) => [...new Set([res.ruleId, ...(res.trace || []).map((t) => t.ruleId)].filter(Boolean))];
export { TYPE_LABEL };
