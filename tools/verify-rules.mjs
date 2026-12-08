#!/usr/bin/env node
// 逐條比對規則目錄與指引文字，產生每條規則的核對狀態（js/engine/rule-status.js）。
//
//   node tools/verify-rules.mjs                    檢查現行版次，只印結果（狀態檔過期時以非 0 結束）
//   node tools/verify-rules.mjs --write            檢查並更新狀態檔
//   node tools/verify-rules.mjs --edition TW-TB-8  拿新版文字（raw/text/TW-TB-8）試算，列出待複核清單，不寫檔
//   加上 --report <檔名.md> 可輸出待複核清單
//
// 規則狀態 status：
//   quote    原句逐字相符            partial  原句大部分相符（節錄或表格）
//   anchor   章節／表號仍在（內容需人工核對）   manual   無法自動比對
//   confirmed 已由人工核對（HUMAN_REVIEWS）     pending  待複核
//   tool     本工具慣例，不依指引條文          external 外部來源，未比對
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCorpus, checkRule } from './lib/rule-match.mjs';
import { RULE_LIST } from '../js/engine/rules.js';
import { DIAGNOSIS_RULES } from '../js/diagnosis/rules.js';
import { RULE_STATUS } from '../js/engine/rule-status.js';
import { EDITIONS, CURRENT_EDITION, HUMAN_REVIEWS } from '../js/engine/rule-changelog.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATUS_FILE = path.join(ROOT, 'js/engine/rule-status.js');

export function loadCorpus(edition) {
  const dir = path.join(ROOT, EDITIONS[edition]?.textDir || `raw/text/${edition}`);
  if (!fs.existsSync(dir)) throw new Error(`找不到 ${dir}。請先執行 tools/extract-guideline.sh <PDF 資料夾> ${edition}`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).sort();
  return buildCorpus(files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')));
}

export function allRules() {
  return [...RULE_LIST.map((r) => ({ id: r.id, title: r.title, cite: r.cite, source: r.source || 'TW' })),
    ...DIAGNOSIS_RULES.map((r) => ({ id: r.id, title: r.title, cite: r.cite, source: r.source || 'TW' }))];
}

/**
 * 計算每條規則的狀態。
 * previous：上一次的狀態表 {id: {s, e}}。規則上次核對的版次與 edition 相同（或從未記錄）時，
 * 視為同版次重新檢查；不同時為改版：只有原句逐字相符或已登錄人工核對者自動升到新版次，其餘列為待複核並保留舊版次。
 */
export function computeStatus(edition, corpus, previous = {}, reviews = HUMAN_REVIEWS, rules = allRules()) {
  const out = {}; const detail = {};
  for (const r of rules) {
    if (r.source === 'TOOL') { out[r.id] = { s: 'tool', e: edition }; continue; }
    if (r.source !== 'TW') { out[r.id] = { s: 'external', e: edition }; continue; }
    const res = checkRule(r, corpus); detail[r.id] = res;
    const prevEdition = previous[r.id]?.e;
    const sameEdition = !prevEdition || prevEdition === edition;
    const human = reviews[r.id]?.edition === edition;
    if (res.found === 'missing') out[r.id] = { s: 'pending', e: sameEdition ? edition : prevEdition };
    else if (human) out[r.id] = { s: 'confirmed', e: edition };
    else if (res.found === 'quote') out[r.id] = { s: 'quote', e: edition };
    else if (sameEdition) out[r.id] = { s: res.found, e: edition };
    else out[r.id] = { s: 'pending', e: prevEdition };
  }
  return { status: out, detail };
}

export function renderStatusFile(edition, checkedOn, status) {
  const ids = Object.keys(status).sort();
  const lines = ids.map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(status[id])},`);
  return `// 由 tools/verify-rules.mjs --write 產生，請勿手動修改。\n// 每條規則：s＝核對狀態，e＝最後核對通過的指引版次。\nexport const RULE_STATUS = Object.freeze({\n  edition: ${JSON.stringify(edition)},\n  checkedOn: ${JSON.stringify(checkedOn)},\n  rules: Object.freeze({\n${lines.join('\n')}\n  }),\n});\n`;
}

const same = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]])) === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const edition = arg('--edition') || CURRENT_EDITION;
  const write = argv.includes('--write');
  const today = arg('--date') || new Date().toISOString().slice(0, 10);
  const corpus = loadCorpus(edition);
  const rules = allRules();
  const { status, detail } = computeStatus(edition, corpus, RULE_STATUS.rules, HUMAN_REVIEWS, rules);
  const count = {}; for (const v of Object.values(status)) count[v.s] = (count[v.s] || 0) + 1;
  console.log(`版次 ${edition}：共 ${rules.length} 條規則`);
  console.log(Object.entries(count).map(([k, v]) => `${k} ${v}`).join('、'));
  const pending = rules.filter((r) => status[r.id].s === 'pending');
  const lines = pending.map((r) => {
    const d = detail[r.id] || {};
    const why = d.found === 'missing' ? (d.why === 'quote' ? `原句找不到（相符 ${Math.round((d.coverage || 0) * 100)}%）` : `章節／表號不存在：${d.missingAnchors.join('、')}`)
      : d.found === 'partial' ? `原句只有部分相符（${Math.round((d.coverage || 0) * 100)}%）` : d.found === 'anchor' ? '沒有原句可比對，章節編號仍在，內容需人工核對' : '無法自動比對';
    return `- ${r.id}｜${r.title}｜${r.cite.chapter} ${r.cite.ref}｜${why}`;
  });
  if (pending.length) { console.log(`\n待複核 ${pending.length} 條：`); console.log(lines.join('\n')); }
  const report = arg('--report');
  if (report) fs.writeFileSync(report, `# 規則待複核清單（${edition}，${today}）\n\n共 ${rules.length} 條規則，待複核 ${pending.length} 條。\n核對後請把結果登錄到 js/engine/rule-changelog.js 的 HUMAN_REVIEWS，再執行 node tools/verify-rules.mjs --write。\n\n${lines.join('\n')}\n`);
  const stale = RULE_STATUS.edition !== edition || !same(RULE_STATUS.rules, status);
  if (write) {
    if (stale) { fs.writeFileSync(STATUS_FILE, renderStatusFile(edition, today, status)); console.log(`\n已更新 js/engine/rule-status.js（核對日期 ${today}）`); }
    else console.log('\n狀態檔已是最新，未變更。');
    return 0;
  }
  if (edition === CURRENT_EDITION && stale) { console.error('\n狀態檔與目前規則或指引文字不一致，請執行 node tools/verify-rules.mjs --write'); return 1; }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
