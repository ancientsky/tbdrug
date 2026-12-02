// Numeric WCAG contrast check of the design tokens (light + dark).
//   node tests/ui/contrast.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const css = readFileSync(path.join(root, 'assets/css/tokens.css'), 'utf8');

function block(selectorRe) {
  const m = selectorRe.exec(css);
  if (!m) throw new Error(`token block not found: ${selectorRe}`);
  const start = css.indexOf('{', m.index) + 1; const end = css.indexOf('}', start);
  const out = {};
  for (const mm of css.slice(start, end).matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[mm[1]] = mm[2];
  return out;
}
const light = block(/^:root\s*\{/m);
const dark = { ...light, ...block(/^:root\[data-theme="dark"\]\s*\{/m) };
const darkMedia = { ...light, ...block(/:root:not\(\[data-theme="light"\]\)\s*\{/m) };

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const TEXT = [ // [foreground, background] must be ≥ 4.5
  ['ink', 'bg'], ['ink', 'surface'], ['ink', 'surface-2'], ['ink', 'bg-sunken'],
  ['ink-2', 'bg'], ['ink-2', 'surface'], ['ink-2', 'surface-2'], ['ink-2', 'bg-sunken'],
  ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-2'], ['muted', 'bg-sunken'],
  ['primary', 'bg'], ['primary', 'surface'], ['primary', 'surface-2'], ['primary-hover', 'surface'],
  ['primary-ink', 'primary'], ['primary-ink', 'primary-hover'], ['primary-soft-ink', 'primary-soft'],
  ['accent', 'surface'], ['accent', 'surface-2'], ['accent', 'accent-soft'], ['accent', 'bg'],
  ['danger', 'surface'], ['danger', 'danger-bg'], ['danger', 'bg'], ['warning', 'warning-bg'], ['warning', 'surface'],
  ['info', 'info-bg'], ['info', 'surface'], ['success', 'success-bg'], ['success', 'surface'],
  ['ink', 'danger-bg'], ['ink', 'warning-bg'], ['ink', 'info-bg'], ['ink', 'success-bg'], ['ink', 'primary-soft'], ['ink', 'accent-soft'],
  ['ink-2', 'danger-bg'], ['ink-2', 'warning-bg'], ['ink-2', 'info-bg'], ['ink-2', 'success-bg'],
  ['bg', 'ink'], // toast / tooltip
];
const UI = [ // non-text boundaries, focus indicator, chart fills ≥ 3
  ['line-strong', 'surface'], ['line-strong', 'bg'], ['line-strong', 'bg-sunken'], ['line-strong', 'surface-2'],
  ['focus', 'surface'], ['focus', 'bg'], ['focus', 'primary-soft'], ['focus', 'bg-sunken'],
  ['primary', 'primary-soft'], ['primary', 'bg-sunken'],
  ['phase-1', 'surface'], ['phase-2', 'surface'], ['phase-3', 'surface'], ['phase-4', 'surface'],
  ['danger', 'bg-sunken'],
];

let failures = 0;
for (const [name, t] of [['light', light], ['dark', dark]]) {
  for (const [list, min] of [[TEXT, 4.5], [UI, 3]]) {
    for (const [fg, bg] of list) {
      const r = ratio(t[fg], t[bg]);
      if (r < min) { failures += 1; console.error(`✗ ${name}: --${fg} on --${bg} = ${r.toFixed(2)} (< ${min})`); }
    }
  }
}
for (const k of Object.keys(dark)) if (dark[k] !== darkMedia[k]) { failures += 1; console.error(`✗ dark token --${k} differs between @media block and [data-theme=dark]`); }
if (failures) { console.error(`${failures} contrast failure(s)`); process.exit(1); }
console.log(`✓ contrast: ${(TEXT.length + UI.length) * 2} token pairs pass (text ≥ 4.5:1, UI ≥ 3:1) in light and dark`);
