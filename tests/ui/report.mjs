// UI test for the「回報問題」flow (Playwright + axe-core).
//   node tests/ui/report.mjs
// Public preview, copy and navigation must never contain case data; separate explicit synthetic consent
// preserves engine replay, and unchecking removes the detailed report. Intercept clipboard and window.open.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const E = await import(pathToFileURL(path.join(root, 'js/engine/index.js')).href);
let chromium; let axeSource;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is not installed.'); process.exit(2); }
try { axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { console.error('axe-core is missing: run `npm i --no-save axe-core`.'); process.exit(2); }

const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const origin = `http://127.0.0.1:${port}`;
for (let i = 0; i < 50; i += 1) {
  const up = await new Promise((r) => { const c = net.connect(port, '127.0.0.1', () => { c.end(); r(true); }); c.on('error', () => r(false)); });
  if (up) break; await new Promise((r) => setTimeout(r, 100));
}
const failures = []; let checks = 0;
const ok = (cond, m) => { checks += 1; if (!cond) { failures.push(m); console.error(`  ✗ ${m}`); } };
async function axe(page, label) {
  await page.evaluate(axeSource);
  const res = await page.evaluate(async () => window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }));
  checks += 1;
  for (const v of res.violations) { failures.push(`${label}: axe ${v.id}`); console.error(`  ✗ ${label}: axe ${v.id} — ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`); }
}
const inputsOf = (body) => JSON.parse(/### 輸入資料（可重現）\n```json\n([\s\S]*?)\n```/.exec(body)[1]);

const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {});
for (const [w, scheme] of [[1280, 'light'], [320, 'dark'], [390, 'light']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, colorScheme: scheme });
  const page = await ctx.newPage();
  const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  // 攔下 window.open，記錄將開啟的網址（測試不連外）
  await page.addInitScript(() => {
    window.__opened = []; window.__copies = [];
    window.open = (u, target, features) => { window.__opened.push({ url: String(u), target, features }); return null; };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__copies.push(text); } } });
  });
  const tag = `${w}px ${scheme}`;
  const publicTemplate = () => page.locator('.report-preview:not(.report-detail-preview)').textContent();
  const detail = () => page.locator('.report-detail-preview').textContent();
  async function checkPublic(route) {
    const copyBefore = await page.evaluate(() => window.__copies.length);
    const publicBody = await publicTemplate();
    ok(publicBody.includes(`（#${route}）`) && !/### 輸入資料|### 當時顯示|DUMMY_|weightKg|state:v1|EMB 劑量|### 觸發的規則/.test(publicBody), `${tag} ${route}: public template leaked case data`);
    await page.getByRole('button', {name:'複製公開範本'}).click();
    await page.waitForFunction(n => window.__copies.length === n + 1, copyBefore);
    ok(await page.evaluate(text => window.__copies.at(-1) === text, publicBody), `${tag} ${route}: public clipboard must equal safe preview`);
  }
  async function openGitHub() {
    const before = await page.evaluate(() => [window.__opened.length, window.__copies.length]);
    await page.getByRole('button', {name:'前往 GitHub 提報（另開新視窗）'}).click();
    await page.waitForFunction(n => window.__opened.length === n + 1, before[0]);
    const result = await page.evaluate(() => ({open:window.__opened.at(-1), copies:window.__copies.length}));
    ok(result.open.url === 'https://github.com/ancientsky/tbdrug/issues/new' && result.open.features.includes('noreferrer') && result.open.features.includes('noopener'), `${tag}: issue URL must have no parameters and no referrer/opener`);
    ok(result.copies === before[1], `${tag}: opening GitHub must not auto-copy anything`);
    ok(await page.locator('dialog.modal[open]').count() === 1, `${tag}: dialog must stay open after opening GitHub so the template can still be copied`);
    await page.keyboard.press('Escape'); await page.waitForSelector('dialog.modal', {state:'detached'});
  }

  /* ── 結核病處方 ── */
  await page.goto(`${origin}/index.html#/treatment`); await page.waitForSelector('.tx-form');
  await page.locator('.report-btn').count().then((n) => ok(n === 0, `${tag} treatment: no report button expected before any result, got ${n}`));
  await page.fill('input[name="ageYears"]', '40'); await page.fill('input[name="weightKg"]', '60');
  await page.waitForSelector('.tx-actions .report-btn');
  await page.locator('.tx-actions .report-btn').click();
  await page.waitForSelector('dialog.modal[open]');
  ok(await page.evaluate(() => document.activeElement?.tagName === 'H2'), `${tag}: dialog heading focus`);
  ok(await page.locator('.report-detail-preview, #report-note').count() === 0, `${tag}: full case must not be in default dialog DOM`);
  await checkPublic('/treatment');
  ok(await page.locator('#report-synthetic').evaluate(e => getComputedStyle(e).opacity === '1' && e.getBoundingClientRect().width >= 24), `${tag}: visible consent checkbox`);
  await axe(page, `${tag} public-only dialog`);
  await page.check('#report-synthetic');
  await page.fill('#report-note', 'EMB 劑量與我預期不同');
  let body = await detail();
  ok(body.includes('EMB 劑量與我預期不同'), `${tag} treatment: note missing from report`);
  ok(body.includes('結核病處方（#/treatment）'), `${tag} treatment: page missing from report`);
  let inp = inputsOf(body);
  const rec = E.recommendTbRegimen(inp.patient, inp.disease);
  ok(rec.ok && inp.patient.ageYears === 40 && inp.patient.weightKg === 60, `${tag} treatment: inputs not captured: ${JSON.stringify(inp.patient)}`);
  ok(body.includes(rec.regimenCode), `${tag} treatment: replayed regimen ${rec.regimenCode} not in report`);
  for (const d of rec.phases[0].drugs.filter((x) => x.doseMg != null)) ok(body.replace(/,/g, '').includes(String(d.doseMg)), `${tag} treatment: dose ${d.drug} ${d.doseMg} mg not in report`);
  ok(rec.trace.every((t) => body.includes(t.ruleId)), `${tag} treatment: fired rule ids missing from report`);
  await axe(page, `${tag} treatment dialog`);
  // The explicit synthetic-copy action is separate from the public preview/clipboard and GitHub URL.
  await page.locator('details:has(.report-detail-preview) > summary').click();
  const copies = await page.evaluate(() => window.__copies.length);
  await page.getByRole('button', {name:'複製完整報告（私下傳給維護者）'}).click();
  await page.waitForFunction(n => window.__copies.length === n + 1, copies);
  ok(await page.evaluate(t => window.__copies.at(-1) === t, body), `${tag}: explicit synthetic copy differs from local report`);
  await checkPublic('/treatment');
  await openGitHub();

  // 輸入不合理、未輸出處方時也能回報，且原始填寫值要帶進報告
  await page.fill('input[name="weightKg"]', '400'); await page.waitForTimeout(600);
  ok(await page.locator('.tx-out .report-btn').count() === 1, `${tag} treatment: report button missing when the engine refuses`);
  await page.locator('.tx-out .report-btn').click(); await page.waitForSelector('dialog.modal[open]');
  await page.check('#report-synthetic');
  body = await detail();
  ok(Object.values(inputsOf(body).invalidFields || {}).includes('400') && body.includes('輸入有誤') && !body.includes('回報問題\n'), `${tag} treatment: invalid input not captured`);
  await page.uncheck('#report-synthetic');
  ok(await page.locator('.report-detail-preview, #report-note').count() === 0, `${tag}: revocation must remove full report`);
  await page.getByRole('button', {name:'取消'}).click();

  /* ── 處方審核 ── */
  await page.goto(`${origin}/index.html#/audit`); await page.waitForSelector('.au-example');
  await page.locator('.au-example').nth(1).click(); await page.waitForSelector('.au-result-body .au-verdict, .au-result-body [class*="verdict"]');
  await page.locator('.au-result-card .report-btn').click(); await page.waitForSelector('dialog.modal[open]');
  await checkPublic('/audit');
  await page.check('#report-synthetic');
  body = await detail();
  inp = inputsOf(body);
  const res = E.auditTbPrescription(inp.patient, inp.disease, inp.rx);
  ok(res.ok && body.includes(res.verdictLabel), `${tag} audit: replayed verdict「${res.verdictLabel}」not in report`);
  ok(res.findings.length > 0 && res.findings.every((f) => !f.ruleId || body.includes(f.ruleId)), `${tag} audit: finding rule ids missing`);
  await axe(page, `${tag} audit dialog`);
  await openGitHub();

  /* ── 其他頁面：頁尾的通用回報 ── */
  ok(await page.locator('.page-report').count() === 0, `${tag} audit: generic report row should not duplicate the page's own button`);
  for (const r of ['/', '/diagnosis', '/ltbi', '/adverse', '/schedule', '/interruption', '/learn', '/rules', '/about']) {
    await page.goto(`${origin}/index.html#${r}`); await page.waitForSelector('.page-report .report-btn');
    ok(await page.locator('.report-btn').count() === 1, `${tag} ${r}: expected exactly one report button`);
    await page.evaluate(r => {
      const key = 'tbdrug:' + (r === '/' ? 'home' : r.slice(1)) + ':v1';
      const local = JSON.parse(localStorage.getItem(key) || '{}');
      local.dummyPrivacyRegression = 'DUMMY_ROUTE_STATE';
      localStorage.setItem(key, JSON.stringify(local));
      const state = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}');
      state.dummyPrivacyRegression = 'DUMMY_SHARED_STATE';
      localStorage.setItem('tbdrug:state:v1', JSON.stringify(state));
    }, r);
    await page.locator('.page-report .report-btn').click(); await page.waitForSelector('dialog.modal[open]');
    // A generic report may see route and shared patient state, but public export must never expose it.
    ok(await page.locator('.report-detail-preview').count() === 0, `${tag} ${r}: local case not gated`);
    await checkPublic(r);
    await page.check('#report-synthetic');
    body = await detail();
    ok(body.includes(`（#${r}）`) && body.includes('### 當時顯示的結果') && !body.includes('回報問題\n'), `${tag} ${r}: synthetic report incomplete`);
    ok(body.includes('DUMMY_ROUTE_STATE') && body.includes('DUMMY_SHARED_STATE'), `${tag} ${r}: both synthetic state markers must be exercised`);
    await openGitHub();
  }
  ok((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${tag}: horizontal overflow`);
  ok(errors.length === 0, `${tag}: console errors: ${errors.join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
