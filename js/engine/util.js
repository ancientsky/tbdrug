// 共用工具：日期（UTC）、數值、警示、決策軌跡（trace）、病人資料正規化
// 純函式、無 DOM、瀏覽器與 Node 皆可執行。
import { RULES } from './rules.js';

export const GUIDELINE = Object.freeze({
  id: 'TW-TB-7',
  name: '結核病診治指引（第七版）',
  publisher: '衛生福利部疾病管制署',
  note: '第十二章為 2024/10/18 修訂版',
});

/* ---------- 日期（一律 ISO YYYY-MM-DD，UTC 計算） ---------- */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isIsoDate(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
export function toEpochDay(iso) {
  const m = ISO_RE.exec(iso);
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
}
export function fromEpochDay(n) {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}
export function addDays(iso, n) { return fromEpochDay(toEpochDay(iso) + n); }
export function diffDays(a, b) { return toEpochDay(b) - toEpochDay(a); } // b - a
/** 0=週日 … 6=週六 */
export function weekday(iso) { return ((toEpochDay(iso) % 7) + 11) % 7; }
export const DAYS_PER_MONTH = 30; // 指引 4.2：1 個月以 30 天計算

/* ---------- 數值 ---------- */
export const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
export const round1 = (x) => Math.round(x * 10) / 10;
export const round2 = (x) => Math.round(x * 100) / 100;
export function roundToStep(x, step) { return Math.round(x / step + 1e-9) * step; }

/* ---------- 警示與引用 ---------- */
export function cite(chapter, ref, quote) {
  const c = { chapter, ref };
  if (quote) c.quote = quote;
  return c;
}
export function alert(level, code, title, detail, citation = null, source = 'TW') {
  return { level, code, title, detail, cite: citation, source };
}

/* ---------- 決策軌跡 ---------- */
/** 所有曾觸發的規則（供測試確認規則目錄皆可到達）。 */
export const firedRuleIds = new Set();
/**
 * 觸發一條規則並寫入 trace。ruleId 必須存在於 RULES，否則丟出錯誤（開發期錯誤）。
 */
export function fire(trace, ruleId, inputs = {}, outcome = '') {
  const r = RULES[ruleId];
  if (!r) throw new Error(`未登錄的規則：${ruleId}`);
  firedRuleIds.add(ruleId);
  trace.push({
    ruleId,
    title: r.title,
    when: r.condition,
    inputs,
    outcome: outcome || r.action,
    cite: r.cite,
    source: r.source,
  });
  return r;
}

/* ---------- 病人資料 ---------- */
const CONDITION_KEYS = [
  'diabetes', 'malnutrition', 'alcoholism', 'chronicLiverDisease', 'peripheralNeuropathy',
  'gout', 'visualImpairment', 'anticoagulant', 'transplant', 'epilepsy', 'psychiatric',
  'hearingImpairment', 'myastheniaGravis',
];
export const RENAL_VALUES = ['normal', 'ccr_lt30', 'hemodialysis'];
export const ART_VALUES = ['none', 'insti', 'pi_or_cobi', 'pi_ritonavir', 'drv_cobi', 'evg_cobi', 'nnrti', 'other'];
/** ritonavir 或 cobicistat 增強之 ART（強 CYP3A4 抑制劑）：'pi_or_cobi'（未細分）、'pi_ritonavir'、'drv_cobi'、'evg_cobi' */
export const BOOSTED_ART = ['pi_or_cobi', 'pi_ritonavir', 'drv_cobi', 'evg_cobi'];
export const isBoostedArt = (art) => BOOSTED_ART.includes(art);

function err(field, message) { return { field, code: 'INVALID_INPUT', message }; }

/**
 * 驗證並正規化病人輸入。不丟例外；回傳 {ok, errors, patient}。
 */
export function normalizePatient(input) {
  const errors = [];
  const p = input && typeof input === 'object' ? input : {};
  let age = p.ageYears;
  if (isNum(p.ageMonths) && (!isNum(age) || age < 2)) {
    if (p.ageMonths < 0 || p.ageMonths > 1440) errors.push(err('ageMonths', '月齡需介於 0–1440'));
    else if (!isNum(age)) age = p.ageMonths / 12;
    else age = Math.floor(age) + (p.ageMonths % 12) / 12;
  }
  if (!isNum(age)) errors.push(err('ageYears', '請輸入年齡（歲）'));
  else if (age < 0 || age > 120) errors.push(err('ageYears', '年齡需介於 0–120 歲'));
  const w = p.weightKg;
  if (!isNum(w)) errors.push(err('weightKg', '請輸入體重（公斤）；無體重無法計算劑量，需個別化評估'));
  else if (w < 1 || w > 300) errors.push(err('weightKg', '體重需介於 1–300 公斤'));
  const sex = p.sex === 'F' || p.sex === 'M' ? p.sex : null;
  if (p.sex != null && sex === null) errors.push(err('sex', "性別需為 'M' 或 'F'"));
  const renal = p.renal == null ? 'normal' : p.renal;
  if (!RENAL_VALUES.includes(renal)) errors.push(err('renal', `腎功能需為 ${RENAL_VALUES.join(' / ')}`));
  const hivIn = p.hiv && typeof p.hiv === 'object' ? p.hiv : {};
  const art = hivIn.art == null ? 'none' : hivIn.art;
  if (!ART_VALUES.includes(art)) errors.push(err('hiv.art', `ART 類別需為 ${ART_VALUES.join(' / ')}`));
  if (hivIn.cd4 != null && (!isNum(hivIn.cd4) || hivIn.cd4 < 0 || hivIn.cd4 > 5000)) errors.push(err('hiv.cd4', 'CD4 需介於 0–5000'));
  const pregnant = !!p.pregnant;
  const breastfeeding = !!p.breastfeeding;
  if (pregnant && sex === 'M') errors.push(err('pregnant', '男性不可勾選懷孕'));
  if (pregnant && isNum(age) && (age < 10 || age > 60)) errors.push(err('pregnant', '懷孕年齡不合理（需 10–60 歲）'));
  const cIn = p.conditions && typeof p.conditions === 'object' ? p.conditions : {};
  const conditions = {};
  for (const k of CONDITION_KEYS) conditions[k] = !!cIn[k];
  const patient = {
    ageYears: isNum(age) ? age : null,
    weightKg: isNum(w) ? w : null,
    sex,
    pregnant,
    breastfeeding,
    renal: RENAL_VALUES.includes(renal) ? renal : 'normal',
    hiv: { positive: !!hivIn.positive, art: ART_VALUES.includes(art) ? art : 'none', cd4: isNum(hivIn.cd4) ? hivIn.cd4 : null, boosted: !!hivIn.positive && BOOSTED_ART.includes(art) },
    conditions,
    isChild: isNum(age) ? age < 18 : false, // 指引 8.1：兒童指未滿 18 歲
    renalImpaired: renal === 'ccr_lt30' || renal === 'hemodialysis',
  };
  return { ok: errors.length === 0, errors, patient };
}

export function failure(errors, extra = {}) {
  return {
    ok: false,
    errors,
    alerts: [alert('danger', 'INVALID_INPUT', '輸入資料不完整或不合理',
      errors.map((e) => e.message).join('；') + '。未輸出任何劑量或處方，請修正後再試，或個別化評估。', null)],
    trace: [],
    ...extra,
  };
}

export function fmtKg(w) { return `${round1(w)} kg`; }
export function ageLabel(age) {
  if (age < 2) return `${Math.round(age * 12)} 個月`;
  return `${Math.floor(age)} 歲`;
}
