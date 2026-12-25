#!/usr/bin/env node
// 由健保署開放資料「健保用藥品項查詢項目檔」產生 js/engine/drtb-nhi.js。
//
//   node tools/build-drtb-nhi.mjs <A21030000I-E41001-001.csv> --as-of 2026-12-25 --provided 2026-12-25 [--licence-csv <食藥署 36_2.csv>]
//
// 資料集：https://info.nhi.gov.tw/api/iode0000s01/Dataset?rId=A21030000I-E41001-001 （約 96 MB，不得提交至版本庫）
// 做法（全部為機械式篩選，不含人工判斷）：
//   1. 同一藥品代號有多列（歷次支付價）；「現行」＝有效起日 ≤ as-of ≤ 有效迄日 之那一列（日期為民國 yyyMMdd，9991231 表示未定迄日）。
//   2. 以「成分」比對各藥之成分名，劑型與單複方之限制與 tools/build-drtb-licences.mjs 之 DRUGS 相同。
//   3. 只列出現行支付價大於 0 之品項；現行支付價為 0.00 者只計數（zeroPriceCount）。資料集本身未說明 0.00 之意義，本工具不加解讀。
//   4. 許可證比對：取「藥品代碼超連結」之 licId 末 6 碼，與同成分之食藥署許可證字號末 6 碼比對。
//      有 --licence-csv 時可分辨 cancelled（已註銷）；否則只與 js/engine/drtb-licences.js 之未註銷清單比對。
//      licId 不足 8 碼者（藥品代號 X 開頭）記為 no_licence_id。
// 產出之檔案請勿手動編輯。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRUGS, parseCsv, clean } from './build-drtb-licences.mjs';
import { DR_LICENCES } from '../js/engine/drtb-licences.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'js/engine/drtb-nhi.js');
const DATASET = { name: '健保用藥品項查詢項目檔', publisher: '衛生福利部中央健康保險署', rId: 'A21030000I-E41001-001', url: 'https://info.nhi.gov.tw/api/iode0000s01/Dataset?rId=A21030000I-E41001-001' };
const roc = (iso) => Number(iso.slice(0, 4)) - 1911 + iso.slice(5, 7) + iso.slice(8, 10);
const iso = (r) => { const s = String(r).trim(); if (s === '9991231') return null; const m = /^(\d{2,3})(\d{2})(\d{2})$/.exec(s); return m ? `${Number(m[1]) + 1911}-${m[2]}-${m[3]}` : null; };
const tail6 = (s) => { const m = /(\d{6})\D*$/.exec(s); return m ? m[1] : null; };

export function build(csvText, asOf, provided, licenceCsvText) {
  const rows = parseCsv(csvText.replace(/^\uFEFF/, '')); const head = rows[0].map((x) => x.trim()); const col = (n) => { const i = head.indexOf(n); if (i < 0) throw new Error(`資料集缺少欄位：${n}`); return i; };
  const C = { code: col('藥品代號'), en: col('藥品英文名稱'), zh: col('藥品中文名稱'), ing: col('成分'), qty: col('規格量'), unit: col('規格單位'), single: col('單複方'), price: col('支付價'), from: col('有效起日'), to: col('有效迄日'), holder: col('藥商'), form: col('劑型'), cat: col('藥品分類'), atc: col('ATC代碼'), chap: col('給付規定章節'), link: col('藥品代碼超連結') };
  const T = Number(roc(asOf));
  // 食藥署全部許可證（含已註銷）：成分 → [{no, cancelled}]
  let allLic = null;
  if (licenceCsvText) {
    const lr = parseCsv(licenceCsvText.replace(/^\uFEFF/, '')), lh = lr[0]; const li = (n) => lh.indexOf(n); const seen = new Map();
    for (const r of lr.slice(1)) if (r.length >= lh.length && r[li('許可證字號')] && !seen.has(r[li('許可證字號')])) seen.set(r[li('許可證字號')], r);
    allLic = {};
    for (const [code, cfg] of Object.entries(DRUGS)) allLic[code] = [...seen.values()].filter((r) => cfg.ingredient.test(clean(r[li('主成分略述')]).toUpperCase())).map((r) => ({ no: clean(r[li('許可證字號')]), cancelled: clean(r[li('註銷狀態')]) !== '' }));
  }
  const out = {};
  for (const [code, cfg] of Object.entries(DRUGS)) {
    const items = []; let zero = 0, otherForms = 0, codes = new Set();
    for (const r of rows.slice(1)) {
      if (r.length < head.length) continue;
      const ingRaw = clean(r[C.ing]), ings = ingRaw.toUpperCase().split('+').map((x) => x.trim()).filter(Boolean);
      if (!ings.some((x) => cfg.ingredient.test(x) && !(cfg.exclude && cfg.exclude.test(x)))) continue;
      if (cfg.single && clean(r[C.single]) !== '單方') continue;
      if (cfg.only && !ings.every((x) => cfg.only.test(x))) continue;
      const from = Number(r[C.from].trim()), to = Number(r[C.to].trim());
      if (!(from <= T && T <= to)) continue;
      const price = Number(r[C.price].trim());
      if (cfg.form && !cfg.form.test(r[C.form])) { if (price > 0) otherForms += 1; continue; }
      codes.add(clean(r[C.code]));
      if (!(price > 0)) { zero += 1; continue; }
      const licId = (/licId=(\w+)/.exec(r[C.link]) || [])[1] || null;
      let licenceNo = null, licenceState;
      if (!licId || licId.length < 8) licenceState = 'no_licence_id';
      else {
        const t = licId.slice(-6), act = DR_LICENCES[code].active.filter((a) => tail6(a.licenceNo) === t);
        if (act.length === 1) { licenceNo = act[0].licenceNo; licenceState = act[0].expired ? 'expired' : 'active'; }
        else if (act.length > 1) licenceState = 'ambiguous';
        else if (allLic) { const m = allLic[code].filter((a) => tail6(a.no) === t); if (m.length === 1) { licenceNo = m[0].no; licenceState = m[0].cancelled ? 'cancelled' : 'not_in_list'; } else licenceState = m.length ? 'ambiguous' : 'not_found'; }
        else licenceState = 'not_in_list';
      }
      const qty = clean(r[C.qty]), unit = clean(r[C.unit]);
      items.push({ code: clean(r[C.code]), nameEn: clean(r[C.en]), nameZh: clean(r[C.zh]), ingredient: ingRaw, pack: qty ? `${qty} ${unit}`.trim() : null, form: clean(r[C.form]), price, validFrom: iso(r[C.from]), validTo: iso(r[C.to]), holder: clean(r[C.holder]), category: clean(r[C.cat]), atc: clean(r[C.atc]), chapters: clean(r[C.chap]).split(',').map((x) => x.trim()).filter(Boolean), licId, licenceNo, licenceState });
    }
    items.sort((a, b) => a.code.localeCompare(b.code));
    out[code] = { items, zeroPriceCount: zero, otherFormCount: otherForms };
  }
  const meta = { ...DATASET, asOf, provided, rows: rows.length - 1 };
  const lines = ['// 本檔由 tools/build-drtb-nhi.mjs 自健保署「健保用藥品項查詢項目檔」產生，請勿手動編輯。', '// items＝現行（有效期間涵蓋 asOf）且支付價大於 0 之品項；zeroPriceCount＝現行支付價為 0.00 之品項數（資料集未說明其意義）；', '// otherFormCount＝同成分、現行支付價大於 0 但非本工具所列給藥途徑之品項數。licenceState：active｜expired（許可證有效日期已過但未註銷）｜cancelled｜not_in_list｜not_found｜ambiguous｜no_licence_id。', `export const DR_NHI_DATASET = Object.freeze(${JSON.stringify(meta)});`, 'const z = Object.freeze;', 'const i = (o) => z({ ...o, chapters: z(o.chapters) });', 'export const DR_NHI = z({'];
  for (const [code, v] of Object.entries(out)) {
    lines.push(`  ${code}: z({ zeroPriceCount: ${v.zeroPriceCount}, otherFormCount: ${v.otherFormCount},`);
    lines.push(`    items: z([${v.items.map((a) => `\n      i(${JSON.stringify(a)}),`).join('')}${v.items.length ? '\n    ' : ''}]) }),`);
  }
  lines.push('});', '');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (n) => { const k = args.indexOf(n); return k >= 0 ? args[k + 1] : null; };
  const csv = args[0], asOf = opt('--as-of'), provided = opt('--provided'), lic = opt('--licence-csv'), okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  if (!csv || csv.startsWith('--') || !okDate(asOf) || !okDate(provided)) { console.error('用法：node tools/build-drtb-nhi.mjs <csv> --as-of YYYY-MM-DD --provided YYYY-MM-DD [--licence-csv <csv>]'); process.exit(2); }
  fs.writeFileSync(OUT, build(fs.readFileSync(csv, 'utf8'), asOf, provided, lic ? fs.readFileSync(lic, 'utf8') : null));
  console.log(`已寫入 ${path.relative(ROOT, OUT)}`);
}
