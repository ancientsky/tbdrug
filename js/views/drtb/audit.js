// 抗藥性結核（#/drtb）— 處方檢核分頁：宣稱處方、治療週次、處方列 → auditDrTbPrescription()。
// 判定、發現與比對一律來自引擎；本檔只負責輸入、驗證與呈現。
import {
  h, uid, icon, Badge, DecisionTrace, numberField, selectField, formGrid,
} from '../../ui/index.js';
import { DR_REGIMEN_LIST, DR_DRUG_LIST, DR_FREQ_LABEL, DR_INPUT_BOUNDS } from '../../engine/index.js';
import { ruleLink, sourceBadge, Cite, alertList } from './result.js';

export const REGIMEN_OPTIONS = [{ value: 'auto', label: '自動判定（由處方組成推定）' }, ...DR_REGIMEN_LIST.map((r) => ({ value: r.id, label: `${r.name}${r.source === 'WHO' ? '（WHO 補充）' : ''}` }))];
const BDQ_SCHEME = [
  { value: '', label: '未指定（由劑量與頻率推定）' },
  { value: 'loading_tiw', label: '400 mg 每日 × 2 週，之後 200 mg 每週 3 次' },
  { value: 'daily', label: '200 mg 每日 × 8 週，之後 100 mg 每日' },
];
const FREQ_OPTIONS = Object.entries(DR_FREQ_LABEL).map(([value, label]) => ({ value, label }));
const GROUPS = [...new Set(DR_DRUG_LIST.map((d) => d.groupLabel))];
const RXB = DR_INPUT_BOUNDS.rx;
const doseOk = (n) => typeof n === 'number' && !Number.isNaN(n) && (RXB.doseMg.exclusiveMin ? n > RXB.doseMg.min : n >= RXB.doseMg.min) && n <= RXB.doseMg.max;

const toHalf = (s) => String(s).replace(/，/g, '').replace(/[０-９．]/g, (c) => (c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
function parseNum(raw) { const t = toHalf(raw ?? '').trim(); if (t === '') return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; }

/**
 * 處方列編輯器。rows = [{ drug, doseMg, frequency }]（live）。
 * 鍵盤：欄位內按 Enter 新增一列；刪除後焦點移到相鄰列或「新增藥物」。
 */
function RowEditor({ rows: initial, onChange }) {
  const list = h('ol.au-rows.dr-rows', { 'aria-label': '處方藥物列表' });
  const addBtn = h('button.btn.btn-sm', { type: 'button', dataset: { act: 'add-row' } }, icon('pill'), '新增藥物');
  const el = h('div.au-editor', list, h('div.dr-rows-foot', addBtn, h('p.small.muted', '每次劑量以 mg 填寫（單次劑量，不是每日總量）；早晚劑量不同者請將頻率選為「早晚各 1 次（劑量不同）」並分別填寫早、晚劑量，或以每日總量、每日 1 次輸入。在劑量欄內按 Enter 可新增下一列。')));
  let rows = []; const views = [];
  const emit = () => onChange && onChange(rows);

  function buildRow(r) {
    const id = uid('drx');
    const drug = h('select.select', { id: `${id}-d`, name: 'dr-rx-drug' }, h('option', { value: '' }, '請選擇藥物'),
      GROUPS.map((g) => h('optgroup', { label: g }, DR_DRUG_LIST.filter((d) => d.groupLabel === g).map((d) => h('option', { value: d.code }, `${d.code}（${d.name}）`)))));
    drug.value = r.drug || '';
    const dose = h('input.input', { id: `${id}-m`, name: 'dr-rx-dose', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: r.doseMg ?? '', 'aria-describedby': `${id}-e` });
    const freq = h('select.select', { id: `${id}-f`, name: 'dr-rx-freq' }, FREQ_OPTIONS.map((o) => h('option', { value: o.value }, o.label)));
    freq.value = r.frequency || 'daily';
    const pm = h('input.input', { id: `${id}-p`, name: 'dr-rx-pm', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: r.pmDoseMg ?? '', 'aria-describedby': `${id}-e` });
    const pmField = h('div.field.dr-rx-pm', { hidden: true }, h('label.field-label', { for: `${id}-p` }), h('div.input-wrap', pm, h('span.input-unit', { 'aria-hidden': 'true' }, 'mg')));
    const err = h('p.field-error', { id: `${id}-e`, hidden: true });
    const remove = h('button.btn.btn-ghost.btn-icon.au-remove', { type: 'button' }, icon('trash'));
    const num = h('span.au-row-num', { 'aria-hidden': 'true' });
    const labels = { d: h('label.field-label', { for: `${id}-d` }), m: h('label.field-label', { for: `${id}-m` }), f: h('label.field-label', { for: `${id}-f` }) };
    const li = h('li.au-row', { dataset: { row: '' } },
      h('div.au-row-head', num, h('span.au-row-title'), remove),
      h('div.au-row-grid',
        h('div.field', labels.d, drug),
        h('div.field', labels.m, h('div.input-wrap', dose, h('span.input-unit', { 'aria-hidden': 'true' }, 'mg'))),
        h('div.field', labels.f, freq),
        pmField),
      err);
    const v = { li, r, drug, dose, freq, pm, remove };
    v.sync = () => {
      const i = views.indexOf(v) + 1;
      num.textContent = String(i);
      const sr = () => h('span.sr-only', `第 ${i} 項 `);
      const split = r.frequency === 'am_pm';
      labels.d.replaceChildren(sr(), '藥物'); labels.m.replaceChildren(sr(), split ? '早上劑量' : '每次劑量'); labels.f.replaceChildren(sr(), '頻率');
      pmField.hidden = !split; pmField.querySelector('label').replaceChildren(sr(), '晚上劑量');
      dose.setAttribute('aria-label', `第 ${i} 項 ${split ? '早上劑量' : '每次劑量'}（mg）`); pm.setAttribute('aria-label', `第 ${i} 項 晚上劑量（mg）`);
      const name = DR_DRUG_LIST.find((d) => d.code === r.drug)?.name;
      li.querySelector('.au-row-title').textContent = r.drug ? `${r.drug}（${name || ''}）` : '未選擇藥物';
      remove.setAttribute('aria-label', `移除第 ${i} 項${r.drug ? `：${r.drug}` : ''}`); remove.title = '移除此列';
      const raw = dose.value.trim();
      const bad = raw !== '' && !doseOk(r.doseMg);
      const badPm = split && pm.value.trim() !== '' && !doseOk(r.pmDoseMg);
      err.replaceChildren(); err.hidden = !(bad || badPm);
      if (bad || badPm) err.append(icon('danger'), `請輸入大於 ${RXB.doseMg.min}、不超過 ${RXB.doseMg.max} 的數字`);
      if (bad) dose.setAttribute('aria-invalid', 'true'); else dose.removeAttribute('aria-invalid');
      if (badPm) pm.setAttribute('aria-invalid', 'true'); else pm.removeAttribute('aria-invalid');
    };
    drug.addEventListener('change', () => { r.drug = drug.value; v.sync(); emit(); });
    dose.addEventListener('input', () => { r.doseMg = parseNum(dose.value); v.sync(); emit(); });
    pm.addEventListener('input', () => { r.pmDoseMg = parseNum(pm.value); v.sync(); emit(); });
    freq.addEventListener('change', () => { r.frequency = freq.value; v.sync(); emit(); });
    remove.addEventListener('click', () => {
      const i = views.indexOf(v);
      views.splice(i, 1); rows.splice(i, 1); li.remove();
      views.forEach((x) => x.sync());
      const next = views[i] || views[i - 1];
      if (next) next.drug.focus(); else addBtn.focus();
      emit();
    });
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target === dose || e.target === pm)) { e.preventDefault(); addRow(true); } });
    return v;
  }
  function addRow(focus, data) {
    const r = { drug: '', doseMg: null, frequency: 'daily', ...(data || {}) };
    rows.push(r);
    const v = buildRow(r); views.push(v); list.append(v.li); v.sync();
    if (focus) v.drug.focus();
    if (!data) emit();
  }
  function setRows(next) {
    rows = []; views.length = 0; list.replaceChildren();
    (next?.length ? next : [{}]).forEach((r) => addRow(false, r));
  }
  addBtn.addEventListener('click', () => { if (rows.length < RXB.maxItems) addRow(true); });
  setRows(initial);
  return { el, get rows() { return rows; }, setRows, focusFirst: () => views[0]?.drug.focus() };
}

/**
 * buildAuditInputs(state, onChange) → { el, read(), set(state), invalid(), focusFirst() }
 *   read() → { rx (引擎輸入) | null, state (保存用), incomplete:string[] }
 */
export function buildAuditInputs(state, onChange) {
  const F = {
    regimenId: selectField({ label: '醫師宣稱的處方', name: 'dr-au-regimen', options: REGIMEN_OPTIONS, value: state.regimenId || 'auto', hint: '不確定時選「自動判定」，由處方組成推定最接近者' }),
    week: numberField({ label: '目前治療週次', name: 'dr-au-week', unit: '週', min: RXB.weekOfTreatment.min, max: RXB.weekOfTreatment.max, integer: true, hint: '選填；用於判定 bedaquiline 是否仍在起始劑量、linezolid 使用期間等' }),
    planned: numberField({ label: '預定總療程', name: 'dr-au-planned', unit: '週', min: RXB.plannedTotalWeeks.min, max: RXB.plannedTotalWeeks.max, integer: true, hint: '選填' }),
    bdqScheme: selectField({ label: 'Bedaquiline 給藥方案', name: 'dr-au-bdq', options: BDQ_SCHEME, value: state.bdqScheme || '' }),
  };
  if (state.week != null) F.week.value = state.week;
  if (state.planned != null) F.planned.value = state.planned;
  const editor = RowEditor({ rows: state.rows, onChange: () => onChange() });
  const el = h('div.stack.dr-au-inputs',
    formGrid(F.regimenId, F.bdqScheme, F.week, F.planned),
    h('fieldset.form-section', h('legend', '處方內容'), editor.el));
  el.addEventListener('change', () => onChange());
  el.addEventListener('input', () => onChange());

  function read() {
    const rows = editor.rows.map((r) => ({ drug: r.drug || '', doseMg: r.doseMg, frequency: r.frequency || 'daily', ...(r.frequency === 'am_pm' ? { pmDoseMg: r.pmDoseMg ?? null } : {}) }));
    const used = rows.filter((r) => r.drug);
    const incomplete = [];
    if (!used.length) incomplete.push('至少一項處方藥物');
    else if (used.some((r) => !doseOk(r.doseMg))) incomplete.push('每項藥物的每次劑量（mg）');
    else if (used.some((r) => r.frequency === 'am_pm' && !doseOk(r.pmDoseMg))) incomplete.push('早晚劑量不同之藥物的晚上劑量（mg）');
    const st = { regimenId: F.regimenId.value || 'auto', week: F.week.value, planned: F.planned.value, bdqScheme: F.bdqScheme.value || '', rows: rows.map((r) => ({ ...r, doseMg: Number.isNaN(r.doseMg) ? null : r.doseMg, ...('pmDoseMg' in r ? { pmDoseMg: Number.isNaN(r.pmDoseMg) ? null : r.pmDoseMg } : {}) })) };
    const rx = { regimenId: st.regimenId, items: used.map((r) => ({ drug: r.drug, doseMg: r.doseMg, frequency: r.frequency, ...(r.frequency === 'am_pm' ? { pmDoseMg: r.pmDoseMg } : {}) })) };
    if (st.week != null) rx.weekOfTreatment = st.week;
    if (st.planned != null) rx.plannedTotalWeeks = st.planned;
    if (st.bdqScheme) rx.bdqScheme = st.bdqScheme;
    return { rx: incomplete.length ? null : rx, state: st, incomplete };
  }
  function set(s) {
    F.regimenId.value = s.regimenId || 'auto'; F.week.value = s.week ?? null; F.planned.value = s.planned ?? null; F.bdqScheme.value = s.bdqScheme || '';
    editor.setRows(s.rows || []);
  }
  const invalid = () => [F.week, F.planned].filter((f) => (f.input.value.trim() === '' ? (f.setError(null), false) : !f.validate()));
  return { el, F, read, set, invalid, focusFirst: () => F.regimenId.focus(), label: (f) => f.el.querySelector('.field-label')?.textContent || f.name };
}

/* ───────── 結果 ───────── */

const VERDICT = { pass: ['success', 'success'], caution: ['warning', 'warning'], fail: ['danger', 'danger'] };
const LEVELS = [['danger', '不符合／重要', 'danger'], ['warning', '需注意', 'warning'], ['info', '說明', 'info']];
const CMP = { ok: ['success', 'success'], caution: ['warning', 'warning'], fail: ['danger', 'danger'], info: ['success', 'info'], not_checked: [null, 'info'] };

export function renderAudit(res) {
  const [tone, ic] = VERDICT[res.verdict] || ['info', 'info'];
  const mr = res.matchedRegimen || {};
  const counts = LEVELS.map(([lv, label]) => `${label} ${res.findings.filter((f) => f.level === lv).length}`).join('・');
  return h('div.stack.dr-audit-result', { dataset: { verdict: res.verdict } },
    h('div.au-verdict', { class: `tone-${tone}`, role: 'group', 'aria-label': '檢核結果' },
      h('span.au-verdict-icon', { 'aria-hidden': 'true' }, icon(ic)),
      h('div.au-verdict-body',
        h('p.au-verdict-kicker', '逐項比對結果'),
        h('p.au-verdict-label', { dataset: { testid: 'verdict' } }, res.verdictLabel),
        h('p.au-verdict-q', { dataset: { testid: 'qualifier' } }, h('span.au-verdict-q-lead', res.verdictQualifier), res.verdict === 'pass' ? '「相符」只表示逐項比對未發現不符，不代表處方正確或適合此病人。' : null),
        h('p.au-verdict-counts', counts))),
    h('dl.kv.dr-au-kv',
      h('dt', '分類'), h('dd', res.classification || '—'),
      h('dt', '比對之處方'), h('dd', { dataset: { testid: 'matched' } }, mr.name || '—', ' ', mr.confidenceLabel ? Badge(mr.confidenceLabel, mr.confidence === 'none' ? 'warning' : 'info', 'info') : null,
        mr.differences?.length ? h('ul.dr-reasons', mr.differences.map((d) => h('li', typeof d === 'string' ? d : (d.text || d.detail || JSON.stringify(d))))) : null),
      h('dt', '有效藥數'), h('dd', { dataset: { testid: 'effective' } }, `${res.effectiveDrugCount} 種`, res.effectiveDrugs?.length ? `（${res.effectiveDrugs.join('、')}）` : '')),
    h('section.au-sec', h('h3.au-sec-title', '發現事項'),
      res.findings.length ? h('div.au-groups', LEVELS.map(([lv, label, lic]) => {
        const items = res.findings.filter((f) => f.level === lv);
        if (!items.length) return null;
        return h('div.au-group', { class: `level-${lv}` },
          h('h4.au-group-title', icon(lic), label, h('span.au-group-count', `${items.length} 項`)),
          h('ul.au-findings', items.map((f) => h('li.au-finding', { class: `level-${lv}`, dataset: { code: f.code } },
            h('span.au-finding-icon', { 'aria-hidden': 'true' }, icon(lic)),
            h('div.au-finding-body',
              h('p.au-finding-title', h('span.au-finding-level', `${label}：`), f.title),
              f.detail ? h('p.au-finding-detail', f.detail) : null,
              h('div.au-finding-meta', sourceBadge(f.source), Cite(f.cite, f.source), f.ruleId ? ruleLink(f.ruleId) : null))))));
      })) : h('div.au-none', icon('success'), h('p', '逐項比對未發現需提出的事項。'))),
    h('section.au-sec', h('h3.au-sec-title', '逐藥比對'),
      h('div.dr-table-wrap', h('table.table.dr-dose-table.dr-cmp-table', { role: 'table' },
        h('caption', '處方劑量 對照 建議劑量（單次劑量）'),
        h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ['藥物', '處方', '建議', '依據', '比對'].map((t) => h('th', { role: 'columnheader', scope: 'col' }, t)))),
        h('tbody', { role: 'rowgroup' }, res.comparison.length ? res.comparison.map((c) => {
          const [ct, ci] = CMP[c.result] || [null, 'info'];
          return h('tr', { role: 'row', dataset: { drug: c.drug, result: c.result } },
            h('th', { role: 'rowheader', scope: 'row' }, h('span.dr-drug-code', c.drug), ' ', h('span.dr-drug-name', c.name)),
            h('td', { role: 'cell', dataset: { label: '處方' } }, c.prescribed || '—'),
            h('td', { role: 'cell', dataset: { label: '建議' } }, c.recommended || '—'),
            h('td', { role: 'cell', dataset: { label: '依據' } }, c.basisSource ? sourceBadge(c.basisSource) : '—'),
            h('td', { role: 'cell', dataset: { label: '比對' } }, Badge(c.resultLabel || c.result, ct, ci)));
        }) : h('tr', { role: 'row' }, h('td', { role: 'cell', colspan: '5' }, '沒有可比對的藥物')))))),
    res.eventResults?.length ? h('section.au-sec', h('h3.au-sec-title', '療程事件'), h('ul.dr-mods', res.eventResults.map((e) => h('li', h('p', h('strong', e.title)), h('p.dr-note', e.detail))))) : null,
    alertList((res.alerts || []).filter((a) => a.code !== 'DR_TMTC_REQUIRED'), '其他提示'),
    DecisionTrace(res.trace, { title: '檢核邏輯', headingLevel: 4 }));
}

export function auditText(res, rx) {
  const L = ['【抗藥性結核處方檢核（逐項比對；不取代 TMTC 團隊決定）】'];
  L.push(`宣稱處方：${REGIMEN_OPTIONS.find((o) => o.value === rx.regimenId)?.label || rx.regimenId}${rx.weekOfTreatment != null ? `；第 ${rx.weekOfTreatment} 週` : ''}${rx.plannedTotalWeeks != null ? `；預定 ${rx.plannedTotalWeeks} 週` : ''}`);
  L.push(`處方：${rx.items.map((i) => (i.frequency === 'am_pm' ? `${i.drug} 早 ${i.doseMg} mg、晚 ${i.pmDoseMg} mg` : `${i.drug} ${i.doseMg} mg ${DR_FREQ_LABEL[i.frequency] || i.frequency}`)).join('；')}`);
  if (!res.ok) { L.push(`未能檢核：${(res.errors || []).map((e) => e.message).join('；')}`); return L.join('\n'); }
  L.push(`結果：${res.verdictLabel}。${res.verdictQualifier}`);
  L.push(`分類：${res.classification}；比對之處方：${res.matchedRegimen?.name}（${res.matchedRegimen?.confidenceLabel}）；有效藥 ${res.effectiveDrugCount} 種`);
  for (const f of res.findings) L.push(`［${f.level}］${f.title}—${f.detail}（${f.ruleId}）`);
  for (const c of res.comparison) L.push(`  ${c.drug}：處方 ${c.prescribed}｜建議 ${c.recommended}｜${c.resultLabel}`);
  return L.join('\n');
}
export const auditRuleIds = (res) => [...new Set([...(res.trace || []).map((t) => t.ruleId), ...(res.findings || []).map((f) => f.ruleId), ...(res.alerts || []).map((a) => a.ruleId)].filter(Boolean))];
