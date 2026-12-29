#!/usr/bin/env node
// 可自架的最小 HTTP 服務：只用 Node 內建模組，沒有相依套件，沒有資料庫，不記錄請求內容。
// 請部署在醫院或機關的內部網路，前面由既有的閘道負責 TLS 與身分驗證；不要直接暴露在網際網路上。
//
// 環境變數：
//   PORT（預設 8787）、HOST（預設 127.0.0.1；容器內設 0.0.0.0）
//   TBDRUG_API_KEY     設定後，除 /healthz 外都需要 Authorization: Bearer <key>
//   TBDRUG_STRICT=0    不認得的欄位名稱改為警告而不拒絕（預設拒絕）
//   TBDRUG_MAX_BODY    請求大小上限（位元組，預設 2097152）
//   TBDRUG_MAX_BATCH   批次筆數上限（預設 500）
//   TBDRUG_LOG=1       於標準輸出記錄「時間 方法 路徑 狀態 毫秒」；永遠不記錄請求或回應內容
import http from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { execute, META, OPERATIONS, rule, rules } from './core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const openapi = () => readFileSync(path.join(here, 'openapi.json'), 'utf8');

export function createServer(env = process.env) {
  const strict = env.TBDRUG_STRICT !== '0';
  const maxBody = Number(env.TBDRUG_MAX_BODY) > 0 ? Number(env.TBDRUG_MAX_BODY) : 2 * 1024 * 1024;
  const maxBatch = Number(env.TBDRUG_MAX_BATCH) > 0 ? Number(env.TBDRUG_MAX_BATCH) : 500;
  const keyHash = env.TBDRUG_API_KEY ? createHash('sha256').update(env.TBDRUG_API_KEY).digest() : null;
  const log = env.TBDRUG_LOG === '1';

  const send = (res, status, body, type = 'application/json; charset=utf-8') => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(text);
  };
  const error = (res, status, code, message, extra) => send(res, status, { meta: META, error: { code, message, ...extra } });
  const authorised = (req) => {
    if (!keyHash) return true;
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    return !!m && timingSafeEqual(createHash('sha256').update(m[1]).digest(), keyHash);
  };
  const readJson = (req) => new Promise((resolve) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > maxBody) { resolve({ tooLarge: true }); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve({ value: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch { resolve({ invalid: true }); } });
    req.on('error', () => resolve({ invalid: true }));
  });

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname.replace(/\/+$/, '') || '/';
    if (p === '/healthz') return send(res, 200, { status: 'ok' });
    if (!authorised(req)) { res.setHeader('WWW-Authenticate', 'Bearer'); return error(res, 401, 'UNAUTHORIZED', '需要有效的 Authorization: Bearer 金鑰'); }

    if (req.method === 'GET') {
      if (p === '/v1/meta') return send(res, 200, { meta: META, strict, operations: OPERATIONS.map((o) => ({ name: o.name, tag: o.tag, summary: o.summary, doc: o.doc, params: o.params.map((x) => ({ name: x.name, required: x.required })), example: o.example })) });
      if (p === '/v1/openapi.json') return send(res, 200, openapi());
      if (p === '/v1/rules') return send(res, 200, { meta: META, rules: rules({ q: url.searchParams.get('q') || '', domain: url.searchParams.get('domain') || undefined, source: url.searchParams.get('source') || undefined }) });
      if (p.startsWith('/v1/rules/')) { const r = rule(decodeURIComponent(p.slice('/v1/rules/'.length))); return r ? send(res, 200, { meta: META, rule: r }) : error(res, 404, 'UNKNOWN_RULE', '沒有這個規則代碼'); }
      return error(res, 404, 'NOT_FOUND', '沒有這個路徑；功能清單見 GET /v1/meta');
    }
    if (req.method !== 'POST') return error(res, 405, 'METHOD_NOT_ALLOWED', '只接受 GET 與 POST');
    if (!p.startsWith('/v1/')) return error(res, 404, 'NOT_FOUND', '沒有這個路徑；功能清單見 GET /v1/meta');
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return error(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type 必須是 application/json');
    const body = await readJson(req);
    if (body.tooLarge) return error(res, 413, 'BODY_TOO_LARGE', `請求超過 ${maxBody} 位元組`);
    if (body.invalid) return error(res, 400, 'INVALID_JSON', '請求內容不是有效的 JSON');

    const name = p.slice('/v1/'.length);
    if (name === 'batch') {
      const list = body.value?.requests;
      if (!Array.isArray(list)) return error(res, 400, 'INVALID_BODY', '批次請求格式為 { "requests": [ { "id", "operation", "params" } ] }');
      if (list.length > maxBatch) return error(res, 413, 'BATCH_TOO_LARGE', `一次最多 ${maxBatch} 筆`);
      const responses = list.map((r, index) => {
        const out = execute(r?.operation, r?.params, { strict });
        const { meta: _meta, ...rest } = out.body;
        return { id: r?.id ?? null, index, status: out.status, ...rest };
      });
      return send(res, 200, { meta: META, responses });
    }
    const out = execute(name, body.value, { strict });
    return send(res, out.status, out.body);
  }

  return http.createServer((req, res) => {
    const t0 = Date.now();
    if (log) res.on('finish', () => console.log(`${new Date().toISOString()} ${req.method} ${new URL(req.url, 'http://localhost').pathname} ${res.statusCode} ${Date.now() - t0}ms`));
    handle(req, res).catch(() => { if (!res.headersSent) error(res, 500, 'INTERNAL_ERROR', '服務內部錯誤'); else res.end(); });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8787; const host = process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.requestTimeout = 30000; server.headersTimeout = 10000;
  server.listen(port, host, () => console.log(`tbdrug service ${META.engineVersion} (${META.guidelineEdition}, engine ${META.engineHash}) listening on http://${host}:${port}`));
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
}
