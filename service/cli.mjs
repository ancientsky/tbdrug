#!/usr/bin/env node
// 批次工具：一行一筆 JSON（JSONL）進，一行一筆結果出。不連網，資料不離開這台機器。
//   node service/cli.mjs --list
//   node service/cli.mjs auditTbPrescription --in rx.jsonl --out findings.jsonl --slim
//   cat rx.jsonl | node service/cli.mjs auditTbPrescription --slim > findings.jsonl
// 輸入的每一行是該功能的參數物件（與 HTTP 請求內容相同），可另加 "id" 供對照，例如：
//   {"id":"A001","patient":{"ageYears":45,"weightKg":60},"rx":{"items":[{"code":"INH","doseMg":300}]}}
// --slim       只輸出判定與發現（verdict、findings、errors），省略完整建議與決策過程
// --no-strict  不認得的欄位名稱改為警告而不拒絕
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { execute, META, OPERATIONS } from './core.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const usage = () => { console.error('用法：tbdrug <功能名稱> [--in 檔案] [--out 檔案] [--slim] [--no-strict]\n      tbdrug --list'); process.exit(2); };

if (flag('--list')) { for (const o of OPERATIONS) console.log(`${o.name}\t${o.summary}\t參數：${o.params.map((p) => p.name + (p.required ? '' : '?')).join(', ')}`); process.exit(0); }
const operation = args.find((a, i) => !a.startsWith('--') && !['--in', '--out'].includes(args[i - 1]));
if (!operation || !OPERATIONS.some((o) => o.name === operation)) usage();

const input = opt('--in') ? createReadStream(opt('--in')) : process.stdin;
const output = opt('--out') ? createWriteStream(opt('--out')) : process.stdout;
const slim = flag('--slim'); const strict = !flag('--no-strict');
const engine = { version: META.engineVersion, guidelineEdition: META.guidelineEdition, hash: META.engineHash };
const tally = { total: 0, rejected: 0, notOk: 0 }; const verdicts = {};
const slimResult = (r) => (r && typeof r === 'object'
  ? { ok: r.ok, verdict: r.verdict, verdictLabel: r.verdictLabel, verdictQualifier: r.verdictQualifier, findings: r.findings, errors: r.errors?.length ? r.errors : undefined, referral: r.referral, expertConsult: r.expertConsult }
  : r);

let line = 0;
for await (const text of createInterface({ input, crlfDelay: Infinity })) {
  line++;
  if (!text.trim()) continue;
  tally.total++;
  let rec;
  try { rec = JSON.parse(text); } catch { tally.rejected++; output.write(JSON.stringify({ line, status: 400, error: { code: 'INVALID_JSON', message: '這一行不是有效的 JSON' } }) + '\n'); continue; }
  const { id = null, ...params } = rec && typeof rec === 'object' && !Array.isArray(rec) ? rec : {};
  const out = execute(operation, rec && typeof rec === 'object' && !Array.isArray(rec) ? params : rec, { strict });
  if (out.status !== 200) { tally.rejected++; output.write(JSON.stringify({ id, line, status: out.status, error: out.body.error }) + '\n'); continue; }
  if (!out.body.ok) tally.notOk++;
  const v = out.body.result?.verdict; if (v) verdicts[v] = (verdicts[v] || 0) + 1;
  output.write(JSON.stringify({ id, line, status: 200, ok: out.body.ok, engine, warnings: out.body.warnings, result: slim ? slimResult(out.body.result) : out.body.result }) + '\n');
}
if (output !== process.stdout) await new Promise((r) => output.end(r));
console.error(`${operation}：共 ${tally.total} 筆；格式或欄位被拒 ${tally.rejected} 筆；引擎判定輸入無效或不適用 ${tally.notOk} 筆` +
  (Object.keys(verdicts).length ? `；判定 ${Object.entries(verdicts).map(([k, n]) => `${k} ${n}`).join('、')}` : '') +
  `（引擎 ${engine.version}／${engine.guidelineEdition}／${engine.hash}）`);
