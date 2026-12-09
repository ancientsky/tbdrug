// UI test for the「回報問題」flow (Playwright + axe-core).
//   node tests/ui/report.mjs
// Checks, on #/treatment and #/audit: the button opens the dialog; the report contains the inputs as JSON that,
// replayed through js/engine, reproduces the result shown on screen; the tester's note is included; the GitHub
// link targets this repo's new-issue page and stays within the URL length limit; the dialog has no axe violations.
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

const browser = await chromium.launch();
for (const [w, scheme] of [[1280, 'light'], [360, 'dark']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, colorScheme: scheme });
  const page = await ctx.newPage();
  const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  // 攔下 window.open，記錄將開啟的網址（測試不連外）
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return {}; }; });
  const tag = `${w}px ${scheme}`;

  /* ── 結核病處方 ── */
  await page.goto(`${origin}/index.html#/treatment`); await page.waitForSelector('.tx-form');
  await page.locator('.report-btn').count().then((n) => ok(n === 0, `${tag} treatment: no report button expected before any result, got ${n}`));
  await page.fill('input[name="ageYears"]', '40'); await page.fill('input[name="weightKg"]', '60');
  await page.waitForSelector('.tx-actions .report-btn');
  await page.locator('.tx-actions .report-btn').click();
  await page.waitForSelector('dialog.modal[open]');
  ok(await page.evaluate(() => document.activeElement?.id === 'report-note'), `${tag} treatment: focus should land on the note field`);
  await page.fill('#report-note', 'EMB 劑量與我預期不同');
  let body = await page.locator('.report-preview').textContent();
  ok(body.includes('EMB 劑量與我預期不同'), `${tag} treatment: note missing from report`);
  ok(body.includes('結核病處方（#/treatment）'), `${tag} treatment: page missing from report`);
  let inp = inputsOf(body);
  const rec = E.recommendTbRegimen(inp.patient, inp.disease);
  ok(rec.ok && inp.patient.ageYears === 40 && inp.patient.weightKg === 60, `${tag} treatment: inputs not captured: ${JSON.stringify(inp.patient)}`);
  ok(body.includes(rec.regimenCode), `${tag} treatment: replayed regimen ${rec.regimenCode} not in report`);
  for (const d of rec.phases[0].drugs.filter((x) => x.doseMg != null)) ok(body.replace(/,/g, '').includes(String(d.doseMg)), `${tag} treatment: dose ${d.drug} ${d.doseMg} mg not in report`);
  ok(rec.trace.every((t) => body.includes(t.ruleId)), `${tag} treatment: fired rule ids missing from report`);
  await axe(page, `${tag} treatment dialog`);
  await page.locator('dialog.modal .modal-foot button', { hasText: '前往 GitHub 提報' }).click();
  await page.waitForFunction(() => window.__opened.length === 1);
  let url = await page.evaluate(() => window.__opened[0]);
  ok(url.startsWith('https://github.com/ancientsky/tbdrug/issues/new?title='), `${tag} treatment: unexpected issue URL ${url.slice(0, 80)}`);
  ok(url.length <= 7000, `${tag} treatment: issue URL too long (${url.length})`);
  const sent = new URL(url).searchParams;
  ok(sent.get('title').startsWith('[回報] 結核病處方') && sent.get('body').includes('EMB 劑量與我預期不同'), `${tag} treatment: title/body not prefilled`);
  ok(JSON.stringify(inputsOf(sent.get('body')).patient) === JSON.stringify(inp.patient), `${tag} treatment: URL body lost the inputs`);
  ok(await page.waitForSelector('dialog.modal', { state: 'detached', timeout: 3000 }).then(() => true, () => false), `${tag} treatment: dialog should close after going to GitHub`);

  // 輸入不合理、未輸出處方時也能回報，且原始填寫值要帶進報告
  await page.fill('input[name="weightKg"]', '400'); await page.waitForTimeout(600);
  ok(await page.locator('.tx-out .report-btn').count() === 1, `${tag} treatment: report button missing when the engine refuses`);
  await page.locator('.tx-out .report-btn').click(); await page.waitForSelector('dialog.modal[open]');
  body = await page.locator('.report-preview').textContent();
  ok(Object.values(inputsOf(body).invalidFields || {}).includes('400') && body.includes('輸入有誤') && !body.includes('回報問題\n'), `${tag} treatment: invalid input not captured`);
  await page.locator('dialog.modal .modal-foot button', { hasText: '取消' }).click();

  /* ── 處方審核 ── */
  await page.goto(`${origin}/index.html#/audit`); await page.waitForSelector('.au-example');
  await page.locator('.au-example').nth(1).click(); await page.waitForSelector('.au-result-body .au-verdict, .au-result-body [class*="verdict"]');
  await page.locator('.au-result-card .report-btn').click(); await page.waitForSelector('dialog.modal[open]');
  body = await page.locator('.report-preview').textContent();
  inp = inputsOf(body);
  const res = E.auditTbPrescription(inp.patient, inp.disease, inp.rx);
  ok(res.ok && body.includes(res.verdictLabel), `${tag} audit: replayed verdict「${res.verdictLabel}」not in report`);
  ok(res.findings.length > 0 && res.findings.every((f) => !f.ruleId || body.includes(f.ruleId)), `${tag} audit: finding rule ids missing`);
  await axe(page, `${tag} audit dialog`);
  await page.locator('dialog.modal .modal-foot button', { hasText: '前往 GitHub 提報' }).click();
  await page.waitForFunction(() => window.__opened.length === 2);
  url = await page.evaluate(() => window.__opened[1]);
  ok(url.length <= 7000 && JSON.stringify(inputsOf(new URL(url).searchParams.get('body')).rx) === JSON.stringify(inp.rx), `${tag} audit: issue URL invalid (${url.length})`);

  /* ── 其他頁面：頁尾的通用回報 ── */
  ok(await page.locator('.page-report').count() === 0, `${tag} audit: generic report row should not duplicate the page's own button`);
  for (const r of ['/', '/diagnosis', '/ltbi', '/adverse', '/schedule', '/interruption', '/learn', '/rules', '/about']) {
    await page.goto(`${origin}/index.html#${r}`); await page.waitForSelector('.page-report .report-btn');
    ok(await page.locator('.report-btn').count() === 1, `${tag} ${r}: expected exactly one report button`);
    await page.locator('.page-report .report-btn').click(); await page.waitForSelector('dialog.modal[open]');
    body = await page.locator('.report-preview').textContent();
    ok(body.includes(`（#${r}）`) && body.includes('### 當時顯示的結果') && !body.includes('回報問題\n'), `${tag} ${r}: generic report incomplete`);
    if (r === '/schedule') ok('state:v1' in inputsOf(body), `${tag} ${r}: saved inputs missing`);
    const n = await page.evaluate(() => window.__opened.length);
    await page.locator('dialog.modal .modal-foot button', { hasText: '前往 GitHub 提報' }).click();
    await page.waitForFunction((k) => window.__opened.length === k + 1, n);
    url = await page.evaluate(() => window.__opened.at(-1));
    ok(url.length <= 7000 && new URL(url).searchParams.get('body').includes(`（#${r}）`), `${tag} ${r}: issue URL invalid (${url.length})`);
    await page.waitForSelector('dialog.modal', { state: 'detached' });
  }
  ok((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${tag}: horizontal overflow`);
  ok(errors.length === 0, `${tag}: console errors: ${errors.join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
