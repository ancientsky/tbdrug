// Accessible form field builders. Every builder returns a Field object:
//   { el, input, name, value (get/set), validate() → boolean, setError(msg|null), on(fn) → off, focus() }
// and dispatches a bubbling `change` CustomEvent-compatible native event from `el`
// whenever the value changes (so a parent <form>/<div> can listen once).

import { h, uid, icon } from './dom.js';

function baseField({ label, hint, required, id, control, describedTarget, wrapClass = '' }) {
  const hintId = hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  const err = h('p.field-error', { id: errId, hidden: true });
  const labelEl = h('label.field-label', { for: id }, label, required ? h('span.field-req', { 'aria-hidden': 'true' }, '＊') : null);
  const el = h('div.field', { class: wrapClass }, labelEl, hint ? h('p.field-hint', { id: hintId }, hint) : null, control, err);
  const target = describedTarget;
  const describe = (hasErr) => {
    const ids = [hintId, hasErr ? errId : null].filter(Boolean).join(' ');
    if (ids) target.setAttribute('aria-describedby', ids); else target.removeAttribute('aria-describedby');
  };
  describe(false);
  if (required) target.setAttribute('aria-required', 'true');
  const setError = (msg) => {
    err.replaceChildren();
    if (msg) {
      err.append(icon('danger'), document.createTextNode(msg));
      err.hidden = false; target.setAttribute('aria-invalid', 'true'); describe(true);
    } else { err.hidden = true; target.removeAttribute('aria-invalid'); describe(false); }
  };
  return { el, labelEl, setError, errEl: err };
}

function finish(field, { getValue, setValue, validate, input, name, eventTarget }) {
  const listeners = new Set();
  const api = {
    el: field.el, input, name,
    get value() { return getValue(); },
    set value(v) { setValue(v); },
    setError: field.setError,
    validate() { const msg = validate ? validate(getValue()) : null; field.setError(msg || null); return !msg; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    focus() { (input || field.el.querySelector('input,select,textarea'))?.focus(); },
  };
  (eventTarget || field.el).addEventListener('change', () => { listeners.forEach((fn) => fn(getValue(), api)); });
  return api;
}

/**
 * numberField({ label, name, unit, min, max, step, required, hint, value, placeholder, integer })
 * value → number | null. Validates on blur/change: required, numeric, min/max, integer.
 */
export function numberField(o) {
  const id = o.id || uid('f');
  const input = h('input.input', {
    id, name: o.name || id, type: 'text', inputmode: o.integer ? 'numeric' : 'decimal', autocomplete: 'off',
    placeholder: o.placeholder, value: o.value ?? '',
  });
  const unitId = `${id}-unit`;
  const control = o.unit ? h('div.input-wrap', input, h('span.input-unit', { id: unitId }, o.unit)) : input;
  const rangeHint = o.min != null && o.max != null ? `可輸入範圍 ${o.min}–${o.max}${o.unit ? ` ${o.unit}` : ''}` : null;
  const field = baseField({ ...o, id, hint: [o.hint, rangeHint].filter(Boolean).join('；') || null, control, describedTarget: input });
  if (o.unit) input.setAttribute('aria-label', `${o.label}（${o.unit}）`);
  const parse = () => { const raw = input.value.trim().replace(/，/g, '').replace(/[０-９．]/g, (c) => (c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0))); if (raw === '') return null; const n = Number(raw); return Number.isFinite(n) ? n : NaN; };
  const validate = (v) => {
    if (v === null) return o.required ? `請輸入${o.label}` : null;
    if (Number.isNaN(v)) return `${o.label}必須是數字`;
    if (o.integer && !Number.isInteger(v)) return `${o.label}必須是整數`;
    if (o.min != null && v < o.min) return `${o.label}不可小於 ${o.min}${o.unit ? ` ${o.unit}` : ''}`;
    if (o.max != null && v > o.max) return `${o.label}不可大於 ${o.max}${o.unit ? ` ${o.unit}` : ''}`;
    return o.validate ? o.validate(v) : null;
  };
  const api = finish(field, {
    input, name: o.name,
    getValue: () => { const v = parse(); return Number.isNaN(v) ? null : v; },
    setValue: (v) => { input.value = v ?? ''; },
    validate: () => validate(parse()),
  });
  input.addEventListener('input', () => { if (input.getAttribute('aria-invalid')) api.validate(); });
  input.addEventListener('blur', () => { if (input.value !== '' || input.getAttribute('aria-invalid')) api.validate(); });
  return api;
}

/** textField({ label, name, value, required, hint, placeholder, type='text', validate }) → string */
export function textField(o) {
  const id = o.id || uid('f');
  const input = h(o.multiline ? 'textarea.input' : 'input.input', { id, name: o.name || id, type: o.multiline ? null : (o.type || 'text'), placeholder: o.placeholder, autocomplete: o.autocomplete || 'off', rows: o.multiline ? (o.rows || 3) : null });
  input.value = o.value ?? '';
  const field = baseField({ ...o, id, control: input, describedTarget: input });
  return finish(field, {
    input, name: o.name,
    getValue: () => input.value.trim(),
    setValue: (v) => { input.value = v ?? ''; },
    validate: (v) => (o.required && !v ? `請輸入${o.label}` : (o.validate ? o.validate(v) : null)),
  });
}

/** dateField({ label, name, value:'YYYY-MM-DD', min, max, required, hint }) → ISO string | '' */
export function dateField(o) {
  const id = o.id || uid('f');
  const input = h('input.input', { id, name: o.name || id, type: 'date', min: o.min, max: o.max, value: o.value ?? '' });
  const field = baseField({ ...o, id, control: input, describedTarget: input });
  return finish(field, {
    input, name: o.name,
    getValue: () => input.value,
    setValue: (v) => { input.value = v ?? ''; },
    validate: (v) => {
      if (!v) return o.required ? `請選擇${o.label}` : null;
      if (o.min && v < o.min) return `${o.label}不可早於 ${o.min}`;
      if (o.max && v > o.max) return `${o.label}不可晚於 ${o.max}`;
      return o.validate ? o.validate(v) : null;
    },
  });
}

const normOptions = (options) => options.map((op) => (typeof op === 'object' ? op : { value: op, label: String(op) }));

/** selectField({ label, name, options:[{value,label,disabled}], value, required, hint, placeholder }) */
export function selectField(o) {
  const id = o.id || uid('f');
  const options = normOptions(o.options);
  const select = h('select.select', { id, name: o.name || id },
    o.placeholder ? h('option', { value: '' }, o.placeholder) : null,
    options.map((op) => h('option', { value: String(op.value), disabled: op.disabled }, op.label)));
  select.value = o.value != null ? String(o.value) : (o.placeholder ? '' : String(options[0]?.value ?? ''));
  const field = baseField({ ...o, id, control: select, describedTarget: select });
  const typed = (raw) => { const hit = options.find((op) => String(op.value) === raw); return hit ? hit.value : (raw === '' ? null : raw); };
  return finish(field, {
    input: select, name: o.name,
    getValue: () => typed(select.value),
    setValue: (v) => { select.value = v == null ? '' : String(v); },
    validate: (v) => (o.required && (v == null || v === '') ? `請選擇${o.label}` : (o.validate ? o.validate(v) : null)),
  });
}

function groupField(o, { type, className, buildChoice }) {
  const id = o.id || uid('f');
  const name = o.name || id;
  const options = normOptions(o.options);
  const hintId = o.hint ? `${id}-hint` : null;
  const errId = `${id}-err`;
  const err = h('p.field-error', { id: errId, hidden: true });
  const inputs = [];
  const group = h('div', { class: className });
  options.forEach((op, i) => {
    const iid = `${id}-${i}`;
    const input = h('input', { type, id: iid, name: type === 'radio' ? name : `${name}-${op.value}`, value: String(op.value), disabled: op.disabled });
    inputs.push(input);
    group.append(buildChoice(op, input, iid));
  });
  const fieldset = h('fieldset.field', { id },
    h('legend.field-label', o.label, o.required ? h('span.field-req', { 'aria-hidden': 'true' }, '＊') : null),
    o.hint ? h('p.field-hint', { id: hintId }, o.hint) : null, group, err);
  if (type === 'radio') { fieldset.setAttribute('role', 'radiogroup'); if (o.required) fieldset.setAttribute('aria-required', 'true'); }
  const describe = (hasErr) => { const ids = [hintId, hasErr ? errId : null].filter(Boolean).join(' '); if (ids) fieldset.setAttribute('aria-describedby', ids); else fieldset.removeAttribute('aria-describedby'); };
  describe(false);
  const setError = (msg) => {
    err.replaceChildren();
    if (msg) { err.append(icon('danger'), document.createTextNode(msg)); err.hidden = false; if (type === 'radio') fieldset.setAttribute('aria-invalid', 'true'); describe(true); }
    else { err.hidden = true; fieldset.removeAttribute('aria-invalid'); describe(false); }
  };
  const typed = (raw) => options.find((op) => String(op.value) === raw)?.value ?? raw;
  return { field: { el: fieldset, setError }, inputs, options, typed, name };
}

const labelBody = (op) => h('span', op.label, op.description ? h('span.choice-desc', op.description) : null);

/** radioGroup({ label, name, options:[{value,label,description}], value, required, hint, vertical }) → value | null */
export function radioGroup(o) {
  const g = groupField(o, { type: 'radio', className: `choices${o.vertical ? ' vertical' : ''}`, buildChoice: (op, input, iid) => h('label.choice', { for: iid }, input, labelBody(op)) });
  const set = (v) => g.inputs.forEach((i) => { i.checked = v != null && i.value === String(v); });
  set(o.value);
  return finish(g.field, {
    input: g.inputs[0], name: g.name,
    getValue: () => { const c = g.inputs.find((i) => i.checked); return c ? g.typed(c.value) : null; },
    setValue: set,
    validate: (v) => (o.required && v == null ? `請選擇${o.label}` : (o.validate ? o.validate(v) : null)),
  });
}

/** checkboxGroup({ label, name, options, value:[...], hint, vertical }) → array of selected values */
export function checkboxGroup(o) {
  const g = groupField(o, { type: 'checkbox', className: `choices${o.vertical ? ' vertical' : ''}`, buildChoice: (op, input, iid) => h('label.choice', { for: iid }, input, labelBody(op)) });
  const set = (v) => { const arr = (v || []).map(String); g.inputs.forEach((i) => { i.checked = arr.includes(i.value); }); };
  set(o.value);
  return finish(g.field, {
    input: g.inputs[0], name: g.name,
    getValue: () => g.inputs.filter((i) => i.checked).map((i) => g.typed(i.value)),
    setValue: set,
    validate: (v) => (o.required && !v.length ? `請至少選擇一項${o.label}` : (o.validate ? o.validate(v) : null)),
  });
}

/** segmented({ label, name, options, value, hint }) — radio group styled as a segmented control. */
export function segmented(o) {
  const g = groupField(o, { type: 'radio', className: 'segmented', buildChoice: (op, input, iid) => h('label.seg', { for: iid }, input, h('span', op.label)) });
  const set = (v) => g.inputs.forEach((i) => { i.checked = v != null && i.value === String(v); });
  set(o.value ?? g.options[0]?.value);
  return finish(g.field, {
    input: g.inputs[0], name: g.name,
    getValue: () => { const c = g.inputs.find((i) => i.checked); return c ? g.typed(c.value) : null; },
    setValue: set,
    validate: (v) => (o.required && v == null ? `請選擇${o.label}` : null),
  });
}

/** toggle({ label, name, value:boolean, hint, onText='是', offText='否' }) → boolean (role="switch") */
export function toggle(o) {
  const id = o.id || uid('f');
  const hintId = o.hint ? `${id}-hint` : null;
  const input = h('input', { type: 'checkbox', role: 'switch', id, name: o.name || id, 'aria-describedby': hintId });
  input.checked = !!o.value;
  const stateText = h('span.toggle-state', { 'aria-hidden': 'true' });
  const sync = () => { stateText.textContent = input.checked ? (o.onText || '是') : (o.offText || '否'); };
  sync();
  const el = h('div.field', h('label.toggle', { for: id }, input, h('span.toggle-track', { 'aria-hidden': 'true' }), h('span', h('span.field-label', o.label), ' ', stateText)), o.hint ? h('p.field-hint', { id: hintId }, o.hint) : null);
  input.addEventListener('change', sync);
  return finish({ el, setError() {} }, {
    input, name: o.name,
    getValue: () => input.checked,
    setValue: (v) => { input.checked = !!v; sync(); },
  });
}

/** formGrid(...fields) → responsive grid wrapper. Pass { span: field } via field.el.classList.add('span-all') for full width. */
export function formGrid(...fields) { return h('div.form-grid', fields.map((f) => f?.el || f)); }

/** formSection(legend, ...children) → <fieldset> with a visible legend (for grouping related fields). */
export function formSection(legend, ...children) { return h('fieldset.form-section', h('legend', legend), children.map((c) => c?.el || c)); }

/**
 * collect(fields) → plain object of values keyed by field.name.
 * validateAll(fields) → boolean; focuses the first invalid field.
 * bind(fields, store, key) → restores values from store[key] and writes back on change.
 */
export function collect(fields) { const out = {}; fields.forEach((f) => { if (f.name) out[f.name] = f.value; }); return out; }
export function validateAll(fields) {
  let first = null;
  fields.forEach((f) => { if (!f.validate() && !first) first = f; });
  if (first) first.focus();
  return !first;
}
export function bind(fields, store, key) {
  const saved = store.get(key) || {};
  fields.forEach((f) => { if (f.name && saved[f.name] !== undefined && saved[f.name] !== null) f.value = saved[f.name]; });
  const offs = fields.map((f) => f.on(() => store.update(key, collect(fields))));
  return () => offs.forEach((off) => off());
}
