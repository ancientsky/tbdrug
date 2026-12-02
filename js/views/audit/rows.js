// 處方列編輯器：逐列選擇藥品（單方／複方）、規格、每次數量與頻率；即時顯示每列換算 mg 與 mg/kg。
// 鍵盤：任一列的輸入欄按 Enter 新增一列並將焦點移到新列；刪除後焦點移到下一列（或上一列／新增按鈕）。
import { h, uid, icon, fmt } from '../../ui/index.js';
import { productGroups, FREQ_OPTIONS, isFdc, isDrug, strengthsOf, unitOf, componentsOf, drugName, dailyFactor } from './catalog.js';
import { DRUGS } from '../../engine/index.js';

const toHalfWidth = (s) => String(s).replace(/，/g, '').replace(/[０-９．]/g, (c) => (c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
export function parseNum(raw) {
  const t = toHalfWidth(raw ?? '').trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** 由列資料推得 engine RxItem；無藥品者回傳 null，數量未填者 doseMg/tablets 為 undefined。 */
export function rowToItem(r) {
  if (!r.code) return null;
  const q = typeof r.qty === 'number' && Number.isFinite(r.qty) ? r.qty : undefined;
  const item = { code: r.code, frequency: r.freq || 'daily' };
  if (isFdc(r.code)) item.tablets = q;
  else if (r.strength === 'mg' || r.strength == null) item.doseMg = q;
  else item.doseMg = q == null ? undefined : Math.round(q * Number(r.strength) * 100) / 100;
  return item;
}
/** 每列各成分 mg（未完成時為 null） */
export function rowComponents(r) {
  const it = rowToItem(r);
  if (!it) return null;
  if (isFdc(r.code)) return it.tablets ? Object.fromEntries(Object.entries(componentsOf(r.code)).map(([d, mg]) => [d, mg * it.tablets])) : null;
  return it.doseMg ? { [r.code]: it.doseMg } : null;
}

/**
 * RowEditor({ rows, mode, getWeight, defaultFreq, onChange, say })
 * → { el, rows (live array), addRow(focus), setRows(rows), setErrors(Map<rowIndex,string>), markTouched(), refreshCalc(), focusRow(i) }
 */
export function RowEditor({ rows: initial = [], mode, getWeight, defaultFreq, onChange, say }) {
  const list = h('ol.au-rows', { 'aria-label': '處方藥品列表' });
  const empty = h('p.au-rows-empty.muted', icon('pill'), '尚未加入藥品。按「新增藥品」或在任一欄位按 Enter 新增一列。');
  const addBtn = h('button.btn.au-add', { type: 'button' }, icon('pill'), '新增藥品');
  const el = h('div.au-editor', list, empty, h('div.au-editor-foot', addBtn,
    h('p.small.muted.au-kbd-hint', '提示：在列中按 ', h('kbd', 'Enter'), ' 可直接新增下一列；以 ', h('kbd', 'Tab'), ' 依序移動欄位。')));
  let rows = [];
  const views = [];

  const emit = () => { if (onChange) onChange(rows); };

  function buildRow(r) {
    const id = uid('rx');
    const num = h('span.au-row-num', { 'aria-hidden': 'true' });
    const srNum = () => h('span.sr-only', `第 ${views.indexOf(v) + 1} 項 `);

    // 藥品
    const prodLabel = h('label.field-label', { for: `${id}-p` });
    const prod = h('select.select', { id: `${id}-p`, name: `${id}-p` },
      h('option', { value: '' }, '請選擇藥品或複方'),
      productGroups(mode).map((g) => h('optgroup', { label: g.label }, g.options.map((o) => h('option', { value: o.value }, o.label)))));
    prod.value = r.code || '';

    // 規格
    const strLabel = h('label.field-label', { for: `${id}-s` });
    const strength = h('select.select', { id: `${id}-s`, name: `${id}-s` });
    const strField = h('div.field.au-f-str', strLabel, strength);

    // 數量
    const qtyLabel = h('label.field-label', { for: `${id}-q` });
    const qty = h('input.input', { id: `${id}-q`, name: `${id}-q`, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: r.qty ?? '' });
    const unit = h('span.input-unit', { 'aria-hidden': 'true' });
    const qtyHint = h('p.field-hint', { id: `${id}-qh` });
    const err = h('p.field-error', { id: `${id}-e`, hidden: true });

    // 頻率
    const freqLabel = h('label.field-label', { for: `${id}-f` });
    const freq = h('select.select', { id: `${id}-f`, name: `${id}-f` }, FREQ_OPTIONS.map((o) => h('option', { value: o.value }, o.label)));
    freq.value = r.freq || 'daily';

    const calc = h('p.au-row-calc', { id: `${id}-c` });
    const note = h('p.au-row-note.small', { hidden: true });
    const remove = h('button.btn.btn-ghost.btn-icon.au-remove', { type: 'button' }, icon('trash'));

    const li = h('li.au-row',
      h('div.au-row-head', num, h('span.au-row-title'), remove),
      h('div.au-row-grid',
        h('div.field.au-f-prod', prodLabel, prod),
        strField,
        h('div.field.au-f-qty', qtyLabel, h('div.input-wrap', qty, unit), qtyHint),
        h('div.field.au-f-freq', freqLabel, freq)),
      err, calc, note);

    const v = { li, r, prod, strength, qty, freq, remove, err, calc, note, touched: false };
    v.title = li.querySelector('.au-row-title');

    v.sync = () => {
      const i = views.indexOf(v) + 1;
      num.textContent = String(i);
      prodLabel.replaceChildren(srNum(), '藥品');
      strLabel.replaceChildren(srNum(), isDrug(r.code) ? `每${unitOf(r.code)}規格` : '規格');
      freqLabel.replaceChildren(srNum(), '頻率');
      const fdc = isFdc(r.code); const drug = isDrug(r.code);
      // 規格選項
      const strs = drug ? strengthsOf(r.code) : [];
      strField.hidden = !drug || strs.length === 0;
      if (drug && strs.length) {
        const want = r.strength == null ? String(strs[0]) : String(r.strength);
        strength.replaceChildren(...strs.map((s) => h('option', { value: String(s) }, `${s} mg`)), h('option', { value: 'mg' }, '輸入 mg'));
        strength.value = [...strs.map(String), 'mg'].includes(want) ? want : String(strs[0]);
        r.strength = strength.value === 'mg' ? 'mg' : Number(strength.value);
      } else if (drug) r.strength = 'mg';
      else r.strength = null;
      // 數量標籤與單位
      const byCount = fdc || (drug && r.strength !== 'mg');
      const per = r.freq === 'bid_tid' ? '每日總' : '每次';
      const what = fdc ? `${per}錠數` : (byCount ? `${per}${unitOf(r.code)}數` : `${per === '每次' ? '每次劑量' : '每日總劑量'}`);
      const u = fdc ? '錠' : (byCount ? unitOf(r.code) : 'mg');
      qtyLabel.replaceChildren(srNum(), what);
      unit.textContent = u;
      qty.setAttribute('aria-label', `第 ${i} 項 ${what}（${u}）`);
      qtyHint.textContent = fdc ? '可輸入 0.5 的倍數' : (byCount ? '可輸入半顆（0.5）' : '單位 mg');
      qty.disabled = !r.code;
      remove.setAttribute('aria-label', `移除第 ${i} 項${r.code ? `：${drugName(r.code)}` : ''}`);
      remove.title = '移除此列';
      v.title.textContent = r.code ? drugName(r.code) : '未選擇藥品';
      // 300 mg INH 等規格附註（取自 drugs.js strengthNotes）
      const sn = drug && r.strength !== 'mg' ? DRUGS[r.code].strengthNotes?.[r.strength] : null;
      note.hidden = !sn; note.replaceChildren(sn ? icon('info') : '', sn || '');
      v.refreshCalc();
    };

    v.refreshCalc = () => {
      const w = getWeight();
      const comps = rowComponents(r);
      const raw = qty.value.trim();
      const bad = raw !== '' && (Number.isNaN(r.qty) || !(r.qty > 0));
      let msg = null;
      if (bad) msg = '請輸入大於 0 的數字';
      else if (isFdc(r.code) && typeof r.qty === 'number' && Math.abs(r.qty * 2 - Math.round(r.qty * 2)) > 1e-9) msg = '複方錠數需為 0.5 的倍數';
      else if (v.engineError && (v.touched || raw !== '')) msg = v.engineError;
      else if (v.touched && r.code && raw === '') msg = '請輸入每次數量';
      v.setError(msg);
      if (!r.code) { calc.replaceChildren(h('span.muted', '選擇藥品後輸入每次數量。')); return; }
      if (!comps) { calc.replaceChildren(h('span.muted', '輸入數量後顯示換算劑量。')); return; }
      calc.replaceChildren(h('span.sr-only', '換算：'), h('span.au-eq', { 'aria-hidden': 'true' }, '＝'),
        ...Object.entries(comps).map(([d, mg]) => {
          const day = mg * dailyFactor(r.freq);
          const txt = r.freq === 'bid' ? ` 每次 ${fmt.num(mg, 1)} mg × 2＝每日 ${fmt.num(day, 1)} mg` : (r.freq === 'bid_tid' ? ` 每日 ${fmt.num(day, 1)} mg（分次）` : ` ${fmt.num(mg, 1)} mg`);
          return h('span.au-comp', h('strong', d), txt, w ? h('span.muted', `（${fmt.num(day / w, 1)} mg/kg${r.freq === 'bid' || r.freq === 'bid_tid' ? '/日' : ''}）`) : null);
        }));
    };

    v.setError = (msg) => {
      err.replaceChildren();
      const ids = [`${id}-qh`, `${id}-c`];
      if (msg) {
        err.append(icon('danger'), document.createTextNode(msg)); err.hidden = false;
        qty.setAttribute('aria-invalid', 'true'); ids.unshift(`${id}-e`);
      } else { err.hidden = true; qty.removeAttribute('aria-invalid'); }
      qty.setAttribute('aria-describedby', ids.join(' '));
    };

    prod.addEventListener('change', () => {
      const was = r.code; r.code = prod.value; r.strength = null; v.engineError = null;
      if (!was && mode === 'ltbi' && defaultFreq) r.freq = defaultFreq();
      if (r.code === 'HP-FDC') r.freq = 'weekly';
      freq.value = r.freq || 'daily';
      v.sync(); emit();
    });
    strength.addEventListener('change', () => { r.strength = strength.value === 'mg' ? 'mg' : Number(strength.value); v.engineError = null; v.sync(); emit(); });
    qty.addEventListener('input', () => { r.qty = parseNum(qty.value); v.engineError = null; v.refreshCalc(); emit(); });
    qty.addEventListener('blur', () => { if (r.code) { v.touched = true; v.refreshCalc(); } });
    freq.addEventListener('change', () => { r.freq = freq.value; v.sync(); emit(); });
    remove.addEventListener('click', () => removeRow(v));
    li.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.target.tagName === 'BUTTON') return;
      e.preventDefault();
      addRow(true);
    });
    return v;
  }

  function renumber() { views.forEach((v) => v.sync()); empty.hidden = views.length > 0; }

  function addRow(focus, data) {
    const r = data || { code: '', qty: null, strength: null, freq: defaultFreq ? defaultFreq() : 'daily' };
    rows.push(r);
    const v = buildRow(r);
    views.push(v); list.append(v.li);
    renumber();
    if (focus) { v.prod.focus(); say(`已新增第 ${views.length} 項，請選擇藥品`); }
    emit();
    return v;
  }
  function removeRow(v) {
    const i = views.indexOf(v);
    if (i < 0) return;
    const name = v.r.code ? drugName(v.r.code) : '空白列';
    views.splice(i, 1); rows.splice(i, 1); v.li.remove();
    renumber();
    const next = views[i] || views[i - 1];
    (next ? next.prod : addBtn).focus();
    say(`已移除第 ${i + 1} 項：${name}。目前共 ${views.length} 項。`);
    emit();
  }
  function setRows(next) {
    rows = []; views.length = 0; list.replaceChildren();
    (next || []).forEach((r) => {
      const copy = { code: r.code || '', qty: r.qty ?? null, strength: r.strength ?? null, freq: r.freq || 'daily' };
      rows.push(copy); const v = buildRow(copy); views.push(v); list.append(v.li);
    });
    renumber();
  }
  addBtn.addEventListener('click', () => addRow(true));
  setRows(initial);

  return {
    el,
    get rows() { return rows; },
    addRow, setRows,
    refreshCalc() { views.forEach((v) => v.refreshCalc()); },
    /** errors: Map(rowIndex → message)；只顯示於已互動或已填寫之列 */
    setErrors(map) { views.forEach((v, i) => { v.engineError = map.get(i) || null; v.refreshCalc(); }); },
    markTouched() { views.forEach((v) => { if (v.r.code) v.touched = true; v.refreshCalc(); }); },
    focusRow(i, part = 'qty') { const v = views[i]; if (v) (part === 'code' || v.qty.disabled ? v.prod : v.qty).focus(); },
  };
}
