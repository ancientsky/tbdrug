#!/usr/bin/env node
// 由食品藥物管理署開放資料「全部藥品許可證資料集」產生 js/engine/drtb-licences.js。
//
//   node tools/build-drtb-licences.mjs <36_2.csv 之路徑> --file-date 2026-12-22 --downloaded 2026-12-25
//
// 資料集：https://data.fda.gov.tw/data/opendata/export/36/csv （下載後解壓縮得 CSV；約 44 MB，不得提交至版本庫）
// 做法（全部為機械式篩選，不含人工判斷）：
//   1. 同一許可證字號有多列（每種包裝一列），以許可證字號去重，取第一列。
//   2. 以「主成分略述」比對各藥之成分名；排除原料藥；依下方 DRUGS 之設定限制劑型（口服或注射）與是否限單方。
//   3. 「註銷狀態」為空者列為未註銷；「有效日期」早於資料檔日期者另標示 expired（逾期但未註銷）。
//   4. 含量（strengthText）只取品名中出現之數字與單位；品名未載者為 null，不推測。
//   5. tbIndication＝「適應症」欄是否出現「結核」或「癆」二字。
// 產出之檔案請勿手動編輯；資料集更新時重新執行本工具。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'js/engine/drtb-licences.js');
const DATASET = { name: '全部藥品許可證資料集', publisher: '衛生福利部食品藥物管理署', url: 'https://data.fda.gov.tw/data/opendata/export/36/csv' };

const ORAL = /錠|膠囊|顆粒/, INJ = /注射/;
// ingredient：比對主成分之樣式；exclude：排除之成分樣式；form：劑型限制；single：僅收單方；only：允許之成分（複方時全部成分須在此範圍內）
export const DRUGS = {
  BDQ: { ingredient: /BEDAQUILINE/, form: ORAL, single: true },
  DLM: { ingredient: /DELAMANID/ },
  Pa: { ingredient: /PRETOMANID/ },
  CFZ: { ingredient: /CLOFAZIMINE/ },
  TRD: { ingredient: /TERIZIDONE/ },
  PTO: { ingredient: /PROTHIONAMIDE/, form: ORAL, single: true },
  ETO: { ingredient: /ETHIONAMIDE/, exclude: /PROTHIONAMIDE/ },
  PAS: { ingredient: /AMINOSALICYL/, exclude: /META-|PASINIAZIDE|MESALA/, form: ORAL, single: true },
  LZD: { ingredient: /LINEZOLID/, form: ORAL, single: true },
  LFX: { ingredient: /LEVOFLOXACIN/, form: ORAL, single: true },
  MFX: { ingredient: /MOXIFLOXACIN/, form: ORAL, single: true },
  CS: { ingredient: /CYCLOSERINE/, form: ORAL, single: true },
  AMK: { ingredient: /AMIKACIN/, form: INJ, single: true },
  KM: { ingredient: /KANAMYCIN/, form: INJ, single: true },
  SM: { ingredient: /STREPTOMYCIN/, exclude: /DIHYDROSTREPTOMYCIN/, form: INJ, single: true },
  MPM: { ingredient: /MEROPENEM/, form: INJ, single: true },
  IPM: { ingredient: /IMIPENEM/, form: INJ, only: /IMIPENEM|CILASTATIN/ },
  AMX_CLV: { ingredient: /CLAVULAN/, form: /錠/, only: /CLAVULAN|AMOX[IY]CILLIN/ },
  EMB: { ingredient: /ETHAMBUTOL/, form: ORAL, single: true },
  PZA: { ingredient: /PYRAZINAMIDE/, form: ORAL, single: true },
  INH: { ingredient: /ISONIAZID/, exclude: /PASINIAZIDE/, form: ORAL, single: true },
};

export function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i += 1; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
export const clean = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const isoDate = (s) => { const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(clean(s)); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
function strengthOf(nameEn, nameZh) {
  const rx = /(\d+(?:\.\d+)?)\s*(mg|gm|g|毫克|公絲|公克|克)(?![a-z])(\s*\/\s*(?:ml|毫升|公撮|vial))?/gi;
  const unit = (u) => ({ 毫克: 'mg', 公絲: 'mg', 公克: 'g', 克: 'g', gm: 'g' }[u.toLowerCase()] || u.toLowerCase());
  const per = (p) => (p ? `/${p.replace(/[\s/]/g, '').toLowerCase().replace('毫升', 'mL').replace('公撮', 'mL').replace('ml', 'mL')}` : '');
  for (const src of [nameEn, nameZh]) {
    const out = []; let m;
    while ((m = rx.exec(src))) { const t = `${m[1]} ${unit(m[2])}${per(m[3])}`; if (!out.includes(t)) out.push(t); }
    if (out.length) return out.join('、');
  }
  return null;
}

export function build(csvText, fileDate, downloaded) {
  const rows = parseCsv(csvText.replace(/^\uFEFF/, '')); const head = rows[0]; const col = (n) => { const i = head.indexOf(n); if (i < 0) throw new Error(`資料集缺少欄位：${n}`); return i; };
  const C = { no: col('許可證字號'), cancel: col('註銷狀態'), cancelDate: col('註銷日期'), reason: col('註銷理由'), valid: col('有效日期'), kind: col('許可證種類'), zh: col('中文品名'), en: col('英文品名'), ind: col('適應症'), form: col('劑型'), ing: col('主成分略述'), holder: col('申請商名稱') };
  const seen = new Map();
  for (const r of rows.slice(1)) if (r.length >= head.length && r[C.no] && !seen.has(r[C.no])) seen.set(r[C.no], r);
  const out = {};
  for (const [code, cfg] of Object.entries(DRUGS)) {
    const active = [], cancelled = []; let otherForms = 0;
    for (const r of seen.values()) {
      const ings = [...new Set(clean(r[C.ing]).toUpperCase().split(';;').map((x) => x.trim()).filter(Boolean))];
      if (!ings.some((x) => cfg.ingredient.test(x) && !(cfg.exclude && cfg.exclude.test(x)))) continue;
      if (clean(r[C.kind]).replace(/\s/g, '') === '原料藥') continue;
      const base = new Set(ings.map((x) => x.replace(/\(.*$/, '').replace(/\b(HEMIHYDRATE|TRIHYDRATE|HYDRATE|HYDROCHLORIDE|HCL|SULFATE|FUMARATE|SODIUM|POTASSIUM|CALCIUM)\b/g, '').trim().split(' ')[0]));
      if (cfg.single && base.size > 1) continue;
      if (cfg.only && !ings.every((x) => cfg.only.test(x))) continue;
      const isCancelled = clean(r[C.cancel]) !== '';
      if (cfg.form && !cfg.form.test(r[C.form])) { if (!isCancelled) otherForms += 1; continue; }
      const nameZh = clean(r[C.zh]), nameEn = clean(r[C.en]);
      if (isCancelled) cancelled.push({ licenceNo: clean(r[C.no]), nameZh, nameEn, form: clean(r[C.form]), cancelDate: isoDate(r[C.cancelDate]), reason: clean(r[C.reason]) });
      else { const validUntil = isoDate(r[C.valid]); active.push({ licenceNo: clean(r[C.no]), nameZh, nameEn, form: clean(r[C.form]), strengthText: strengthOf(nameEn, nameZh), holder: clean(r[C.holder]), validUntil, expired: validUntil != null && validUntil < fileDate, tbIndication: /結核|癆/.test(r[C.ind]) }); }
    }
    active.sort((a, b) => a.licenceNo.localeCompare(b.licenceNo, 'zh-Hant'));
    cancelled.sort((a, b) => String(b.cancelDate).localeCompare(String(a.cancelDate)) || a.licenceNo.localeCompare(b.licenceNo, 'zh-Hant'));
    out[code] = { active, otherFormCount: otherForms, cancelledCount: cancelled.length, cancelled: active.length ? [] : cancelled.slice(0, 5) };
  }
  const meta = { ...DATASET, fileDate, downloaded, rows: rows.length - 1, licences: seen.size };
  const lines = ['// 本檔由 tools/build-drtb-licences.mjs 自食藥署「全部藥品許可證資料集」產生，請勿手動編輯。', '// active＝資料集中未註銷之許可證（expired＝有效日期早於資料檔日期但未註銷）；cancelled＝無未註銷許可證時列出最近註銷者（至多 5 筆）。', '// otherFormCount＝同成分但非本工具所列給藥途徑（例如口服藥之注射劑型）之未註銷許可證數；strengthText 只取自品名。', `export const DR_LICENCE_DATASET = Object.freeze(${JSON.stringify(meta)});`, 'const z = Object.freeze;', 'export const DR_LICENCES = z({'];
  for (const [code, v] of Object.entries(out)) {
    lines.push(`  ${code}: z({ otherFormCount: ${v.otherFormCount}, cancelledCount: ${v.cancelledCount},`);
    lines.push(`    active: z([${v.active.map((a) => `\n      z(${JSON.stringify(a)}),`).join('')}${v.active.length ? '\n    ' : ''}]),`);
    lines.push(`    cancelled: z([${v.cancelled.map((a) => `\n      z(${JSON.stringify(a)}),`).join('')}${v.cancelled.length ? '\n    ' : ''}]) }),`);
  }
  lines.push('});', '');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const csv = args.find((a) => !a.startsWith('--') && a.endsWith('.csv')), fileDate = opt('--file-date'), downloaded = opt('--downloaded');
  if (!csv || !/^\d{4}-\d{2}-\d{2}$/.test(fileDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(downloaded || '')) { console.error('用法：node tools/build-drtb-licences.mjs <csv> --file-date YYYY-MM-DD --downloaded YYYY-MM-DD'); process.exit(2); }
  fs.writeFileSync(OUT, build(fs.readFileSync(csv, 'utf8'), fileDate, downloaded));
  console.log(`已寫入 ${path.relative(ROOT, OUT)}`);
}
