// Local UI regression: a lossy Google template must never be actionable; .ics retains excluded dates.
// No calendar website is visited. Use synthetic dates and default privacy mode.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.error('Playwright is not installed.'); process.exit(2); }
import { parseIcs, expandEventDates } from '../../js/engine/index.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const port = await new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const origin = `http://127.0.0.1:${port}`;
let browser;
let checks = 0;
const ok = (a, msg) => { assert.ok(a, msg); checks++; };
try {
  for (let i = 0; i < 50; i++) {
    const up = await new Promise(r => { const c = net.connect(port, '127.0.0.1', () => { c.end(); r(true); }); c.on('error', () => r(false)); });
    if (up) break;
    await new Promise(r => setTimeout(r, 100));
  }
  browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {});
  for (const width of [320, 390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, acceptDownloads: true, reducedMotion: 'reduce' });
    // Explicitly block all external requests; never create calendar events.
    await ctx.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const page = await ctx.newPage();
    await page.goto(`${origin}/index.html#/schedule`);
    await page.waitForSelector('.sc-hero-date');
    await page.fill('input[name="start"]', '2027-01-01');
    await page.waitForSelector('.sc-ev .sc-gcal');
    ok(await page.locator('.sc-ev .sc-gcal').count() > 0, `${width}: no-exclusion control link missing`);
    ok(await page.locator('.sc-ev-warn').count() === 0, `${width}: control incorrectly blocked`);
    await page.click('[data-add-int]');
    await page.fill('input[name="int0-from"]', '2027-01-02');
    await page.fill('input[name="int0-to"]', '2027-01-02');
    await page.locator('input[name="int0-to"]').blur();
    await page.waitForSelector('.sc-ev-warn');
    const affected = page.locator('.sc-ev').filter({ has: page.locator('.sc-ev-warn') });
    ok(await affected.count() > 0, `${width}: excluded event warning missing`);
    ok(await affected.locator('a.sc-gcal').count() === 0, `${width}: excluded event still has actionable link`);
    ok(await page.locator('.sc-ev .sc-gcal').count() > 0, `${width}: unaffected events unexpectedly blocked`);
    ok((await affected.first().innerText()).includes('.ics'), `${width}: no safe alternative`);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sc-dlbar button')]);
    const ics = await readFile(await dl.path(), 'utf8');
    const meds = parseIcs(ics).filter(e => e.summary === '服藥提醒');
    const dates = meds.flatMap(e => expandEventDates(e));
    ok(meds.length > 0 && dates.includes('2027-01-01') && dates.includes('2027-01-03') && !dates.includes('2027-01-02'), `${width}: .ics lost excluded date or adjacent reminders`);
    ok(/EXDATE[^\r\n]*20270102/.test(ics), `${width}: exclusion missing in .ics`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: horizontal overflow`);
    await ctx.close();
  }
  console.log(`${checks} schedule export UI checks passed`);
} finally {
  await browser?.close();
  server.kill();
}
