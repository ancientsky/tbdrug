// 抗藥性結核（#/drtb）— 療程事件分頁：處方＋事件類型＋參數 → drTbCourseEvent()。
// 來源有明文才有判定；兩處條文衝突時引擎回傳「需專家決定」並把兩說並列，本檔照實呈現。
import {
  h, icon, Badge, DecisionTrace, numberField, selectField, segmented, formGrid,
} from '../../ui/index.js';
import { DR_REGIMEN_LIST, DR_EVENT_TYPES, DR_DRUG_LIST, DR_OUTCOME_LABEL } from '../../engine/index.js';
import { ruleLink, sourceBadge, Cite, alertList } from './result.js';

const TYPE_LABEL = {
  bdq_interruption: 'Bedaquiline 中斷後補服',
  lzd_permanent_stop: 'Linezolid 永久停用',
  lzd_dose_reduction: 'Linezolid 減量',
  fq_resistance_found: '治療中得知 fluoroquinolone 抗藥',
  mfx_intolerant: '無法使用 moxifloxacin',
  smear_positive: '痰塗片仍為陽性',
  culture_positive: '痰培養仍為陽性或陽轉',
  missed_doses: '漏服／中斷服藥',
  drug_permanent_stop: '某一藥物永久停用',
  new_resistance: '治療中新增抗藥',
  pregnancy: '治療中懷孕',
};
const PARAMS = {
  bdq_interruption: ['days', 'duringLoading'], missed_doses: ['days'], lzd_permanent_stop: ['week'], lzd_dose_reduction: ['week', 'doseMg'],
  smear_positive: ['month'], culture_positive: ['month'], drug_permanent_stop: ['drug'], new_resistance: ['drug'],
};
const REGIMENS = DR_REGIMEN_LIST.map((r) => ({ value: r.id, label: `${r.name}${r.source === 'WHO' ? '（WHO 補充）' : ''}` }));
const TYPES = DR_EVENT_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] || t }));
const DRUGS = DR_DRUG_LIST.map((d) => ({ value: d.code, label: `${d.code}（${d.name}）` }));
const TRI = [{ value: 'U', label: '未知' }, { value: 'N', label: '否' }, { value: 'Y', label: '是' }];

/** buildEventInputs(state, onChange) → { el, read() → { event | null, state, incomplete:string[] }, set(state), invalid() } */
export function buildEventInputs(state, onChange) {
  const F = {
    regimenId: selectField({ label: '目前使用的處方', name: 'dr-ev-regimen', options: REGIMENS, placeholder: '請選擇處方', value: state.regimenId || null }),
    type: selectField({ label: '發生的事件', name: 'dr-ev-type', options: TYPES, placeholder: '請選擇事件', value: state.type || null }),
    days: numberField({ label: '中斷或漏服天數', name: 'dr-ev-days', unit: '天', min: 1, max: 730, integer: true, required: true }),
    duringLoading: segmented({ label: '中斷發生在 bedaquiline 起始高劑量（loading）期間', name: 'dr-ev-loading', value: 'U', options: TRI }),
    week: numberField({ label: '事件發生的治療週次', name: 'dr-ev-week', unit: '週', min: 1, max: 160, integer: true, required: true }),
    doseMg: numberField({ label: '減量後的每日劑量', name: 'dr-ev-dose', unit: 'mg', min: 1, max: 1200, required: true }),
    month: numberField({ label: '治療第幾個月', name: 'dr-ev-month', unit: '個月', min: 1, max: 30, integer: true, required: true }),
    drug: selectField({ label: '藥物', name: 'dr-ev-drug', options: DRUGS, placeholder: '請選擇藥物', value: state.drug || null }),
  };
  const params = ['days', 'duringLoading', 'week', 'doseMg', 'month', 'drug'];
  for (const k of ['days', 'week', 'doseMg', 'month']) if (state[k] != null) F[k].value = state[k];
  if (typeof state.duringLoading === 'boolean') F.duringLoading.value = state.duringLoading ? 'Y' : 'N';
  const paramBox = h('div.dr-ev-params.tx-reveal', formGrid(...params.map((k) => F[k])));
  const el = h('div.stack.dr-ev-inputs', formGrid(F.regimenId, F.type), paramBox);
  function sync() {
    const want = PARAMS[F.type.value] || [];
    params.forEach((k) => { F[k].el.hidden = !want.includes(k); });
    paramBox.hidden = want.length === 0;
  }
  el.addEventListener('change', () => { sync(); onChange(); });
  el.addEventListener('input', () => onChange());
  sync();

  function read() {
    sync();
    const type = F.type.value; const want = PARAMS[type] || [];
    const st = { regimenId: F.regimenId.value || '', type: type || '' };
    const incomplete = [];
    if (!st.regimenId) incomplete.push('目前使用的處方');
    if (!st.type) incomplete.push('發生的事件');
    const event = { regimenId: st.regimenId, type: st.type };
    for (const k of want) {
      if (k === 'duringLoading') { const v = F.duringLoading.value; if (v !== 'U') { event.duringLoading = v === 'Y'; st.duringLoading = event.duringLoading; } continue; }
      const v = F[k].value;
      if (v == null || v === '') incomplete.push(F[k].el.querySelector('.field-label').textContent.replace(/＊/g, ''));
      else { event[k] = v; st[k] = v; }
    }
    return { event: incomplete.length ? null : event, state: st, incomplete };
  }
  function set(s) {
    F.regimenId.value = s.regimenId || null; F.type.value = s.type || null;
    for (const k of ['days', 'week', 'doseMg', 'month']) F[k].value = s[k] ?? null;
    F.drug.value = s.drug || null;
    F.duringLoading.value = typeof s.duringLoading === 'boolean' ? (s.duringLoading ? 'Y' : 'N') : 'U';
    sync();
  }
  const invalid = () => ['days', 'week', 'doseMg', 'month'].map((k) => F[k]).filter((f) => {
    if (f.el.hidden || f.input.value.trim() === '') { f.setError(null); return false; }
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
  return h('div.stack.dr-event-result', { dataset: { outcome: res.outcome } },
    h('div.au-verdict', { class: `tone-${tone}`, role: 'group', 'aria-label': '療程事件判定' },
      h('span.au-verdict-icon', { 'aria-hidden': 'true' }, icon(ic)),
      h('div.au-verdict-body',
        h('p.au-verdict-kicker', `${res.regimenName}｜${TYPE_LABEL[res.type] || res.type}`),
        h('p.au-verdict-label', { dataset: { testid: 'outcome' } }, res.outcomeLabel || DR_OUTCOME_LABEL[res.outcome] || res.outcome),
        h('p.au-verdict-lead', h('strong', res.title)))),
    both ? h('p.dr-both', icon('warning'), '來源之間（或同一來源的不同條文）說法不一致：以下兩說並列，本工具不擇一，須由專家決定。') : null,
    res.outcome === 'not_covered' ? h('p.dr-both', icon('info'), '來源沒有明文規定此情況：本工具不自行推定，以下僅列出相關原文供參考。') : null,
    h('section.dr-sec', h('h3', icon('book'), '依據與說明'),
      h('div.dr-ev-detail', { dataset: { testid: 'detail' } }, String(res.detail || '').split(/(?=條文[一二三四]（)|(?=WHO（補充參考)|(?=WHO：)/).filter(Boolean).map((t) => h('p', t))),
      h('p.dr-cites', sourceBadge(res.source), Cite(res.cite, res.cite?.source), res.ruleId ? ruleLink(res.ruleId) : null)),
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
