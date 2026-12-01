import assert from 'node:assert/strict';
import { RULES } from '../../js/engine/index.js';

export const adult = (w, extra = {}) => ({ ageYears: 40, weightKg: w, sex: 'M', ...extra });
export const child = (age, w, extra = {}) => ({ ageYears: age, weightKg: w, weightConfirmed: true, sex: 'F', ...extra });

/** 遞迴檢查輸出中沒有 NaN / undefined / Infinity */
export function assertClean(obj, path = 'result') {
  if (obj === undefined) assert.fail(`${path} is undefined`);
  if (typeof obj === 'number') { assert.ok(Number.isFinite(obj), `${path} is not finite: ${obj}`); return; }
  if (obj === null || typeof obj !== 'object') return;
  if (Array.isArray(obj)) { obj.forEach((v, i) => assertClean(v, `${path}[${i}]`)); return; }
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue; // optional property explicitly absent in JSON terms
    assertClean(v, `${path}.${k}`);
  }
}
/** JSON 序列化後不得含 NaN/undefined 字樣，且可還原 */
export function assertSerializable(obj) {
  const s = JSON.stringify(obj);
  assert.ok(!/\bNaN\b|undefined/.test(s), 'output contains NaN/undefined text');
  JSON.parse(s);
}
export function assertTrace(res, { allowEmpty = false } = {}) {
  assert.ok(Array.isArray(res.trace), 'trace missing');
  if (!allowEmpty) assert.ok(res.trace.length > 0, 'trace empty');
  for (const t of res.trace) {
    assert.ok(RULES[t.ruleId], `unknown ruleId ${t.ruleId}`);
    assert.ok(t.title && t.when && t.outcome, `trace entry incomplete: ${t.ruleId}`);
    assert.ok(t.cite && t.cite.chapter && t.cite.ref, `trace cite missing: ${t.ruleId}`);
    assert.ok(['TW', 'ATS', 'WHO', 'TOOL'].includes(t.source));
  }
}
export function assertAlerts(res) {
  { const ORD = { danger: 0, warning: 1, info: 2, success: 3 }; const lv = (res.alerts || []).map((a) => ORD[a.level]); assert.ok(lv.every((v, k) => k === 0 || lv[k - 1] <= v), 'alerts 未依 danger→warning→info→success 排序: ' + (res.alerts || []).map((a) => a.level).join(',')); }
  for (const a of res.alerts || []) {
    assert.ok(['danger', 'warning', 'info', 'success'].includes(a.level), `bad level ${a.level}`);
    assert.ok(a.code && a.title, 'alert code/title');
    assert.ok(['TW', 'ATS', 'WHO', 'TOOL'].includes(a.source));
    assert.ok(typeof a.ruleId === 'string' && RULES[a.ruleId], `alert ${a.code} 無有效 ruleId`);
  }
}
export const ids = (res) => res.trace.map((t) => t.ruleId);
export const hasAlert = (res, code) => (res.alerts || []).some((a) => a.code === code);
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
