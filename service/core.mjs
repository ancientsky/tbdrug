// 服務層核心：版本資訊、欄位名稱檢查與單次執行。不含任何網路或檔案輸出，可直接嵌入 Node 程式使用：
//   import { execute, META } from 'tbdrug/service';
//   const { status, body } = execute('recommendTbRegimen', { patient, disease });
// 這一層不保存、不記錄任何輸入資料。
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as E from '../js/engine/index.js';
import { OPERATIONS, OPERATION_MAP } from './operations.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const engineDir = path.join(root, 'js/engine');
const engineFiles = readdirSync(engineDir).filter((f) => f.endsWith('.js')).sort();
const engineSource = engineFiles.map((f) => readFileSync(path.join(engineDir, f), 'utf8'));

export const DISCLAIMER = '本結果為臨床決策輔助，依《結核病診治指引》第七版整理，不能取代臨床判斷與專家諮詢；尚未經臨床專家完整審閱，亦非疾病管制署官方產品。';

/** 每個回應都附上：呼叫端應連同自己的紀錄一併保存，日後才能知道當時用的是哪一版規則。 */
export const META = Object.freeze({
  service: 'tbdrug',
  engineVersion: pkg.version,
  guidelineEdition: E.CURRENT_EDITION,
  guidelineLabel: E.EDITIONS[E.CURRENT_EDITION]?.label ?? E.CURRENT_EDITION,
  guidelineNote: E.EDITIONS[E.CURRENT_EDITION]?.note ?? null,
  rulesCheckedOn: E.RULE_STATUS.checkedOn,
  ruleCount: E.RULE_LIST.length,
  // 引擎全部原始碼的雜湊：任何規則、劑量表或邏輯有改動，這個值就會不同。
  engineHash: createHash('sha256').update(engineFiles.map((f, i) => `${f}\n${engineSource[i]}`).join('\n')).digest('hex').slice(0, 16),
  disclaimer: DISCLAIMER,
});

// ── 欄位名稱檢查 ──────────────────────────────────────────────────────────────
// 引擎對不認得的欄位會直接忽略。對整合來說這很危險：把 pregnant 拼成 pregnent，病人就被當成未懷孕。
// 這裡以「引擎原始碼中出現過的識別字」為字彙表，凡輸入物件的鍵不在字彙表內即視為拼錯。
// 這只是拼字檢查：鍵名正確但放錯層級（例如把 pregnant 放進 disease）不會被抓到。
const VOCAB = new Set(engineSource.join('\n').match(/[A-Za-z_$][\w$]*/g));

/** unknownFields(value) → 不在字彙表內的鍵之路徑清單，如 ['patient.pregnent']。 */
export function unknownFields(value, base = '') {
  const out = [];
  const walk = (v, p, depth) => {
    if (depth > 12 || v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${p}[${i}]`, depth + 1)); return; }
    for (const k of Object.keys(v)) {
      const q = p ? `${p}.${k}` : k;
      if (!VOCAB.has(k)) out.push(q); else walk(v[k], q, depth + 1);
    }
  };
  walk(value, base, 0);
  return out;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, code, message, extra = {}) => ({ status, body: { meta: META, error: { code, message, ...extra } } });

/**
 * execute(operation, params, { strict = true }) → { status, body }
 *   status 200：body = { meta, operation, ok, result }；ok 為引擎結果之 ok（false＝輸入無效或不適用，result.errors 有說明）。
 *   status 400／404／500：body = { meta, error:{ code, message, ... } }。
 * strict（預設）＝有不認得的欄位名稱就拒絕；strict:false 時改列於 body.warnings。
 */
export function execute(operation, params, { strict = true } = {}) {
  const op = OPERATION_MAP.get(operation);
  if (!op) return fail(404, 'UNKNOWN_OPERATION', `沒有這個功能：${String(operation).slice(0, 80)}`, { operations: OPERATIONS.map((o) => o.name) });
  if (!isPlainObject(params)) return fail(400, 'INVALID_BODY', '請求內容必須是 JSON 物件');
  const names = op.params.map((p) => p.name);
  const extra = Object.keys(params).filter((k) => !names.includes(k));
  if (extra.length) return fail(400, 'UNKNOWN_PARAM', `不認得的參數：${extra.join('、')}；此功能的參數為 ${names.join('、')}`, { params: extra, expected: names });
  const missing = op.params.filter((p) => p.required && params[p.name] === undefined).map((p) => p.name);
  if (missing.length) return fail(400, 'MISSING_PARAM', `缺少必要參數：${missing.join('、')}`, { params: missing });
  const unknown = unknownFields(params);
  if (unknown.length && strict) return fail(400, 'UNKNOWN_FIELD', `不認得的欄位名稱（可能拼錯）：${unknown.join('、')}`, { fields: unknown });
  let result;
  try { result = op.fn(...names.map((n) => params[n])); }
  catch { return fail(500, 'ENGINE_ERROR', '引擎執行失敗；請回報給維護者（勿附真實個案資料）'); }
  const body = { meta: META, operation, ok: result?.ok !== false, result };
  if (unknown.length) body.warnings = [{ code: 'UNKNOWN_FIELD', message: `已忽略不認得的欄位名稱：${unknown.join('、')}`, fields: unknown }];
  return { status: 200, body };
}

/** 規則目錄查詢（供呼叫端顯示每一則建議的出處）。 */
export function rule(id) { return E.RULES[id] ? { ...E.RULES[id], review: E.ruleReview(id) } : null; }
export function rules({ q = '', domain, source } = {}) { return E.searchRules(q, { domain, source }); }

export { OPERATIONS };
