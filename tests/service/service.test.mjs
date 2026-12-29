// 服務層測試：對外介面與引擎直接呼叫的結果必須完全一致；不認得的欄位不可被默默忽略；服務不得洩漏內部錯誤細節。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as E from '../../js/engine/index.js';
import { execute, unknownFields, META, OPERATIONS } from '../../service/core.mjs';
import { createServer } from '../../service/server.mjs';
import { OPENAPI_TEXT } from '../../tools/gen-openapi.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const plain = (v) => JSON.parse(JSON.stringify(v));

async function withServer(env, fn) {
  const server = createServer(env);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, headers = {}, raw } = {}) => {
    const res = await fetch(base + p, { method, headers: { ...(body !== undefined || raw !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* 非 JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  };
  try { await fn(call); } finally { await new Promise((r) => server.close(r)); }
}

test('每個對外功能的範例都能執行，且結果與直接呼叫引擎完全相同', () => {
  assert.ok(OPERATIONS.length >= 20);
  for (const o of OPERATIONS) {
    assert.equal(typeof E[o.name], 'function', `${o.name} 必須是引擎的公開函式`);
    const out = execute(o.name, o.example);
    assert.equal(out.status, 200, `${o.name}: ${JSON.stringify(out.body.error)}`);
    assert.equal(out.body.ok, true, `${o.name} 的範例應為有效輸入`);
    assert.deepEqual(plain(out.body.result), plain(E[o.name](...o.params.map((p) => o.example[p.name]))), `${o.name} 的結果不得被服務層改動`);
    assert.deepEqual(out.body.meta, META);
  }
});

test('檢核範例：正確處方為 pass，改錯劑量後為 fail（確認範例不是剛好通過）', () => {
  const tb = OPERATIONS.find((o) => o.name === 'auditTbPrescription').example;
  assert.equal(execute('auditTbPrescription', tb).body.result.verdict, 'pass');
  const low = plain(tb); low.rx.items.find((i) => i.code === 'RMP').doseMg = 300;
  assert.equal(execute('auditTbPrescription', low).body.result.verdict, 'fail');
  const dr = OPERATIONS.find((o) => o.name === 'auditDrTbPrescription').example;
  assert.equal(execute('auditDrTbPrescription', dr).body.result.verdict, 'pass');
  const high = plain(dr); high.rx.items.find((i) => i.drug === 'LZD').doseMg = 2400;
  assert.equal(execute('auditDrTbPrescription', high).body.result.verdict, 'fail');
});

test('版本資訊：引擎版本、指引版次與引擎雜湊', () => {
  assert.equal(META.engineVersion, JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version);
  assert.match(META.engineVersion, /^\d+\.\d+\.\d+$/);
  assert.equal(META.guidelineEdition, E.CURRENT_EDITION);
  assert.match(META.engineHash, /^[0-9a-f]{16}$/);
  assert.equal(META.ruleCount, E.RULE_LIST.length);
});

test('不認得的欄位名稱（拼錯）預設拒絕，不會被默默忽略', () => {
  const typo = { patient: { ageYears: 30, weightKg: 55, sex: 'F', pregnent: true } };
  const strict = execute('recommendTbRegimen', typo);
  assert.equal(strict.status, 400);
  assert.equal(strict.body.error.code, 'UNKNOWN_FIELD');
  assert.deepEqual(strict.body.error.fields, ['patient.pregnent']);
  assert.equal(strict.body.result, undefined, '被拒絕時不得附帶任何處方');
  const loose = execute('recommendTbRegimen', typo, { strict: false });
  assert.equal(loose.status, 200);
  assert.deepEqual(loose.body.warnings[0].fields, ['patient.pregnent']);
  assert.deepEqual(unknownFields({ rx: { items: [{ code: 'INH', dosemg: 300 }] }, patient: { hiv: { cd44: 1 } } }), ['rx.items[0].dosemg', 'patient.hiv.cd44']);
});

test('文件與範例中出現的欄位都在字彙表內（不會誤擋正確的請求）', () => {
  for (const o of OPERATIONS) assert.deepEqual(unknownFields(o.example), [], o.name);
  const doc = JSON.parse(OPENAPI_TEXT);
  const keys = new Set();
  const walk = (s) => { if (!s || typeof s !== 'object') return; if (s.properties) for (const [k, v] of Object.entries(s.properties)) { keys.add(k); walk(v); } if (s.items) walk(s.items); };
  for (const n of ['Patient', 'Disease', 'RxItem', 'TbRx', 'LtbiCtx', 'LtbiRx', 'DrInput', 'DrRx', 'DrEvent']) walk(doc.components.schemas[n]);
  assert.ok(keys.size > 80);
  assert.deepEqual(unknownFields(Object.fromEntries([...keys].map((k) => [k, 1]))), []);
});

test('參數檢查：未知功能、未知參數、缺少必要參數、非物件', () => {
  assert.equal(execute('noSuchThing', {}).status, 404);
  assert.equal(execute('recommendTbRegimen', { patient: { ageYears: 30, weightKg: 55 }, extra: 1 }).body.error.code, 'UNKNOWN_PARAM');
  assert.equal(execute('auditTbPrescription', { patient: { ageYears: 30, weightKg: 55 } }).body.error.code, 'MISSING_PARAM');
  for (const bad of [null, [], 'x', 3]) assert.equal(execute('recommendTbRegimen', bad).body.error.code, 'INVALID_BODY');
});

test('引擎判定輸入無效時：HTTP 200、ok:false、不含劑量', () => {
  const out = execute('recommendTbRegimen', { patient: { ageYears: 30 } });
  assert.equal(out.status, 200);
  assert.equal(out.body.ok, false);
  assert.ok(out.body.result.errors.length > 0);
  assert.deepEqual(out.body.result.phases, []);
  assert.doesNotMatch(JSON.stringify(out.body.result), /doseMg/);
});

test('service/openapi.json 與產生器輸出一致，且每個功能都有路徑與範例', () => {
  assert.equal(readFileSync(path.join(root, 'service/openapi.json'), 'utf8'), OPENAPI_TEXT, '請執行 node tools/gen-openapi.mjs');
  const doc = JSON.parse(OPENAPI_TEXT);
  for (const o of OPERATIONS) assert.deepEqual(doc.paths[`/v1/${o.name}`].post.requestBody.content['application/json'].example, plain(o.example));
  const refs = OPENAPI_TEXT.match(/#\/components\/schemas\/(\w+)/g).map((r) => r.split('/').pop());
  for (const r of refs) assert.ok(doc.components.schemas[r], `缺少 schema ${r}`);
  assert.deepEqual(doc.components.schemas.Patient.properties.hiv.properties.art.enum, [...E.ART_VALUES]);
});

test('HTTP：功能、批次、規則查詢與錯誤處理', async () => {
  await withServer({}, async (call) => {
    assert.deepEqual((await call('/healthz')).json, { status: 'ok' });
    const meta = await call('/v1/meta');
    assert.equal(meta.json.meta.engineHash, META.engineHash);
    assert.equal(meta.json.operations.length, OPERATIONS.length);
    assert.equal(meta.headers.get('cache-control'), 'no-store');
    assert.equal((await call('/v1/openapi.json')).json.openapi, '3.1.0');

    const o = OPERATIONS.find((x) => x.name === 'recommendTbRegimen');
    const ok = await call('/v1/recommendTbRegimen', { method: 'POST', body: o.example });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json.result, plain(E.recommendTbRegimen(o.example.patient, o.example.disease)));
    const ruleId = ok.json.result.trace[0].ruleId;
    assert.equal((await call(`/v1/rules/${encodeURIComponent(ruleId)}`)).json.rule.id, ruleId);
    assert.equal((await call('/v1/rules/NO-SUCH')).status, 404);
    assert.ok((await call('/v1/rules?q=rifabutin')).json.rules.length > 0);

    assert.equal((await call('/v1/recommendTbRegimen', { method: 'POST', raw: '{not json' })).json.error.code, 'INVALID_JSON');
    assert.equal((await call('/v1/recommendTbRegimen', { method: 'POST', raw: '{}', headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await call('/v1/nope', { method: 'POST', body: {} })).status, 404);
    assert.equal((await call('/v1/meta', { method: 'DELETE' })).status, 405);
    assert.equal((await call('/v1/recommendTbRegimen', { method: 'POST', body: { patient: { ageYears: 30, weigthKg: 55 } } })).json.error.code, 'UNKNOWN_FIELD');

    const batch = await call('/v1/batch', { method: 'POST', body: { requests: [
      { id: 'a', operation: 'calcDose', params: { drugCode: 'EMB', patient: { ageYears: 45, weightKg: 60 } } },
      { id: 'b', operation: 'calcDose', params: { drugCode: 'EMB', patient: { ageYears: 45, weigthKg: 60 } } },
      { id: 'c', operation: 'nope', params: {} }, null] } });
    assert.deepEqual(batch.json.responses.map((r) => [r.id, r.status]), [['a', 200], ['b', 400], ['c', 404], [null, 404]]);
    assert.equal(batch.json.responses[0].result.doseMg, E.calcDose('EMB', { ageYears: 45, weightKg: 60 }).doseMg);
    assert.equal(batch.json.responses[0].meta, undefined, '版本資訊只在批次最外層出現一次');
  });
});

test('HTTP：金鑰、大小上限、批次上限、寬鬆模式', async () => {
  await withServer({ TBDRUG_API_KEY: 'k-test', TBDRUG_MAX_BODY: '300', TBDRUG_MAX_BATCH: '1', TBDRUG_STRICT: '0' }, async (call) => {
    assert.equal((await call('/healthz')).status, 200);
    assert.equal((await call('/v1/meta')).status, 401);
    assert.equal((await call('/v1/meta', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const auth = { Authorization: 'Bearer k-test' };
    assert.equal((await call('/v1/meta', { headers: auth })).status, 200);
    const loose = await call('/v1/calcDose', { method: 'POST', headers: auth, body: { drugCode: 'EMB', patient: { ageYears: 45, weightKg: 60, zzz: 1 } } });
    assert.equal(loose.status, 200);
    assert.deepEqual(loose.json.warnings[0].fields, ['patient.zzz']);
    assert.equal((await call('/v1/batch', { method: 'POST', headers: auth, body: { requests: [{}, {}] } })).json.error.code, 'BATCH_TOO_LARGE');
    const big = await call('/v1/calcDose', { method: 'POST', headers: auth, body: { drugCode: 'EMB', patient: { ageYears: 45, weightKg: 60 }, ctx: { note: 'x'.repeat(400) } } }).catch(() => ({ status: 413 }));
    assert.equal(big.status, 413);
  });
});

test('批次工具：JSONL 進出、--slim、拼錯欄位與壞資料各自成行、不中斷', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tbdrug-cli-'));
  const tb = OPERATIONS.find((o) => o.name === 'auditTbPrescription').example;
  const low = plain(tb); low.rx.items[1].doseMg = 300;
  const inFile = path.join(dir, 'in.jsonl'); const outFile = path.join(dir, 'out.jsonl');
  writeFileSync(inFile, [JSON.stringify({ id: 'P1', ...tb }), '', JSON.stringify({ id: 'P2', ...low }), JSON.stringify({ id: 'P3', patient: { ageYears: 45, weigthKg: 60 }, rx: { items: [] } }), 'not json'].join('\n') + '\n');
  const run = spawnSync(process.execPath, [path.join(root, 'service/cli.mjs'), 'auditTbPrescription', '--in', inFile, '--out', outFile, '--slim'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const rows = readFileSync(outFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => [r.id ?? null, r.line, r.status, r.result?.verdict ?? r.error.code]), [['P1', 1, 200, 'pass'], ['P2', 3, 200, 'fail'], ['P3', 4, 400, 'UNKNOWN_FIELD'], [null, 5, 400, 'INVALID_JSON']]);
  assert.equal(rows[0].engine.hash, META.engineHash);
  assert.equal(rows[0].result.recommendation, undefined, '--slim 不輸出完整建議');
  assert.ok(rows[1].result.findings.some((f) => f.level === 'danger'));
  assert.match(run.stderr, /共 4 筆；格式或欄位被拒 2 筆/);
  assert.equal(spawnSync(process.execPath, [path.join(root, 'service/cli.mjs'), 'nope'], { encoding: 'utf8' }).status, 2);
});
