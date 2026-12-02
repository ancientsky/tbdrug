// UI scenario + accessibility test for #/interruption (Playwright + axe-core).
//   npm i --no-save axe-core   (once)
//   node tests/ui/interruption.mjs [--shots <dir>]
// Drives the view (manual input, one-click examples, URL hand-off from #/schedule) and compares the shown
// Taiwan-guideline conclusion, required tests and rule trace with assessInterruption() for the same input.
// ATS (supplementary) content must appear only in the separate 「補充參考（非台灣指引）」 block with the 補充來源 badge.
// Layout/a11y: 360 px and 1280 px, light and dark — no console errors, no horizontal overflow, zero axe violations.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const E = await import(pathToFileURL(path.join(root, 'js/engine/index.js')).href);
const shotsArg = process.argv.indexOf('--shots');
const shotsDir = shotsArg > -1 ? path.resolve(process.argv[shotsArg + 1]) : null;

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

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const failures = []; let checks = 0;
const fail = (m) => { failures.push(m); console.error(`  ✗ ${m}`); };
const ok = (cond, m) => { checks += 1; if (!cond) fail(m); };

async function axe(page, label) {
  await page.evaluate(axeSource);
  const res = await page.evaluate(async (tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), AXE_TAGS);
  checks += 1;
  for (const v of res.violations) fail(`${label}: axe ${v.id} (${v.impact}) — ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function fresh(page, hash = '#/interruption') {
  await page.goto('about:blank');
  await page.goto(`${origin}/index.html#/about`);
  await page.evaluate(() => localStorage.clear());
  await page.reload(); await page.waitForSelector('#view h1');
  await page.goto(`${origin}/index.html${hash}`);
  await page.waitForSelector('.ir-form input');
}
async function verdict(page, label, timeout = 4000) {
  try { await page.waitForFunction((l) => document.querySelector('.ir-verdict-label')?.textContent === l, label, { timeout }); return true; } catch { return false; }
}
/** Shown result must match the engine: Taiwan conclusion, tests, trace length, ATS separation. */
async function check(page, name, input) {
  const r = E.assessInterruption(input);
  ok(r.ok, `${name}: engine rejected the test input`);
  const shown = await verdict(page, r.actionLabel);
  ok(shown, `${name}: verdict “${await page.textContent('.ir-verdict-label').catch(() => '—')}” ≠ engine “${r.actionLabel}”`);
  const tests = await page.$$eval('.ir-card .ir-tests li', (li) => li.map((x) => x.textContent.trim()));
  ok(JSON.stringify(tests) === JSON.stringify(r.requiredTests), `${name}: required tests ${JSON.stringify(tests)} ≠ ${JSON.stringify(r.requiredTests)}`);
  const count = await page.textContent('.ir-card .trace .trace-count');
  ok(count.includes(String(r.trace.length)), `${name}: trace count “${count}” ≠ ${r.trace.length}`);
  const ruleLinks = await page.$$eval('.ir-card .trace a.rule-link', (a) => a.map((x) => x.getAttribute('href')));
  ok(JSON.stringify(ruleLinks) === JSON.stringify(r.trace.map((t) => `#/rules?id=${encodeURIComponent(t.ruleId)}`)), `${name}: trace rule links do not match engine trace`);
  // Taiwan alerts in the main card = engine alerts with source TW (minus the one repeating the verdict text); none from ATS
  const shownCodes = (await page.$$eval('.ir-card .alert[data-code]', (els) => els.map((e) => e.dataset.code))).sort();
  const wantCodes = r.alerts.filter((a) => (a.source || 'TW') !== 'ATS' && a.detail !== r.taiwan.detail).map((a) => a.code).sort();
  ok(JSON.stringify(shownCodes) === JSON.stringify(wantCodes), `${name}: main-card alerts ${shownCodes} ≠ engine ${wantCodes}`);
  const main = await page.textContent('.ir-card .ir-verdict');
  if (r.supplementary) {
    ok(await page.locator('.ir-supp h2', { hasText: '補充參考（非台灣指引）' }).count() === 1, `${name}: supplementary block missing`);
    ok((await page.textContent('.ir-supp')).includes('補充來源：ATS/CDC/IDSA'), `${name}: 補充來源 badge missing`);
    ok((await page.textContent('.ir-supp')).includes(r.supplementary.label), `${name}: ATS label not in supplementary block`);
    ok(!main.includes(r.supplementary.label) || r.supplementary.label === r.taiwan.label, `${name}: ATS conclusion leaked into the main verdict`);
    ok(await page.locator('.ir-card [data-code="INT_ATS"]').count() === 0, `${name}: ATS alert rendered inside the main result card`);
    // verification status, notice and reference are shown prominently at the top of the block
    const order = await page.$$eval('.ir-supp > *', (els) => els.map((e) => e.className));
    ok(order[1] === 'ir-supp-verify', `${name}: verification notice is not the first item of the supplementary block (${order.join(',')})`);
    const v = await page.textContent('.ir-supp-verify');
    ok(r.supplementary.verification !== 'unverified_against_source' || (v.includes('未能逐字對照') && (await page.textContent('.ir-supp-head')).includes('未逐字對照原文')), `${name}: unverified status not shown`);
    ok(v.includes(r.supplementary.notice) && v.includes(r.supplementary.reference.doi) && v.includes(r.supplementary.reference.citation), `${name}: notice/reference not shown`);
    for (const t of r.supplementary.requiredTests || []) {
      ok((await page.textContent('.ir-supp')).includes(t) && !tests.includes(t), `${name}: ATS test “${t}” must be in the supplementary block only`);
    }
  } else ok(await page.locator('.ir-supp').count() === 0, `${name}: unexpected supplementary block`);
  return r;
}

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

/* ───────── functional scenarios ───────── */
{
  console.log('▸ scenarios');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', locale: 'zh-TW' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  // empty form: a prompt, not a wall of errors
  await fresh(page);
  ok((await page.textContent('.ir-result')).includes('請輸入'), 'empty form should show a waiting prompt');
  ok(await page.locator('.ir-form [aria-invalid="true"]').count() === 0, 'empty form should not mark fields invalid');

  // A0. 5-day interruption, rpoB not done, no retreatment/poor response/suspected resistance → continue (short gap, tool convention)
  await page.click('.ir-ex-list button:has-text("中斷 5 天")');
  const r5 = await check(page, '5-day gap', { phase: 'intensive', consecutiveDays: 5, cumulativeMissedDays: 5, dosesTakenInPhase: 20, dosesPlannedInPhase: 60, daysTreatedBefore: 20, initialSmearPositive: true, rpoB: 'not_done' });
  ok(r5.action === 'continue' && r5.shortGap, 'engine: 5-day gap without flags should be continue/shortGap');
  ok((await page.textContent('.ir-verdict')).includes('本工具慣例'), '5-day gap: short-gap threshold not labelled as a tool convention');
  ok(await page.locator('.ir-card .trace a[href="#/rules?id=INT-TW-SHORT-GAP"]').count() === 1, '5-day gap: INT-TW-SHORT-GAP rule not linked');
  // same gap in a retreatment patient → rpoB first
  await page.click('label.choice:has-text("再治病人")');
  await check(page, '5-day gap, retreatment', { phase: 'intensive', consecutiveDays: 5, cumulativeMissedDays: 5, dosesTakenInPhase: 20, dosesPlannedInPhase: 60, daysTreatedBefore: 20, initialSmearPositive: true, rpoB: 'not_done', retreatment: true });
  await axe(page, '5-day gap');
  await fresh(page);

  // A. 10 days in the intensive phase, typed in by hand (dates mode)
  await page.fill('input[name="from"]', '2026-11-01');
  await page.fill('input[name="resume"]', '2026-11-11');
  await page.fill('input[name="taken"]', '30');
  await page.fill('input[name="phaseStart"]', '2026-10-02');
  await page.click('label.choice:has-text("陽性")');
  await page.click('label.choice:has-text("敏感")');
  await check(page, '10 days intensive', { phase: 'intensive', consecutiveDays: 10, dosesTakenInPhase: 30, dosesPlannedInPhase: 60, initialSmearPositive: true, rpoB: 'sensitive', phaseStartDate: '2026-10-02', resumeDate: '2026-11-11' });
  const proj = E.buildSchedule({ startDate: '2026-11-11', phases: [{ id: 'intensive', doses: 30 }] });
  ok((await page.getAttribute('.ir-proj [data-iso]', 'data-iso')) === proj.endDate, 'projection of the remaining intensive doses ≠ engine buildSchedule');
  await axe(page, 'A result');
  // apply → schedule picks the interruption up via appState.schedule.pendingInterruptions
  await page.click('.ir-apply button');
  await page.waitForFunction(() => location.hash === '#/schedule' && document.querySelector('input[name="int0-from"]'));
  ok((await page.inputValue('input[name="int0-from"]')) === '2026-11-01' && (await page.inputValue('input[name="int0-to"]')) === '2026-11-10', 'apply: interruption range not added to the schedule');

  // B. 6 weeks in the continuation phase (one-click example), rpoB not done → test then continue
  await fresh(page);
  await page.click('.ir-ex-list button:has-text("持續期中斷 6 週")');
  await check(page, '6 weeks continuation', { phase: 'continuation', consecutiveDays: 42, cumulativeMissedDays: 42, dosesTakenInPhase: 50, dosesPlannedInPhase: 120, daysTreatedBefore: 110, initialSmearPositive: true, rpoB: 'not_done' });
  ok((await page.textContent('.ir-apply')).includes('輸入日期'), 'B: days-only input should explain that dates are needed to apply');

  // C. ≥ 2 months (loss to follow-up) → re-evaluate as retreatment; no ATS block
  await page.click('.ir-ex-list button:has-text("失落再治")');
  await check(page, '≥2 months', { phase: 'intensive', consecutiveDays: 75, dosesTakenInPhase: 40, dosesPlannedInPhase: 60, daysTreatedBefore: 40, initialSmearPositive: true, rpoB: 'not_done', phaseStartDate: '2026-06-22', resumeDate: '2026-10-15' });
  ok((await page.textContent('.ir-verdict')).includes('失落'), 'C: classification badge missing');
  await axe(page, 'C result');
  await page.click('.ir-apply button:has-text("再治")');
  await page.waitForFunction(() => location.hash === '#/schedule' && document.querySelector('.sc-hero-date'));
  ok((await page.inputValue('input[name="start"]')) === '2026-10-15', 'C apply: retreatment schedule should start on the resume date');
  ok((await page.textContent('.sc-banner')).includes('中斷與例外'), 'C apply: hand-off banner missing');

  // C2. ≥ 2 months with rpoB resistant → refer (RMP resistance checked first), danger alert, no apply button
  await fresh(page);
  await page.click('.ir-ex-list button:has-text("失落再治")');
  await page.waitForSelector('.ir-verdict-label');
  await page.click('label.choice:has-text("抗藥")');
  const rr = await check(page, '≥2 months, rpoB resistant', { phase: 'intensive', consecutiveDays: 75, dosesTakenInPhase: 40, dosesPlannedInPhase: 60, daysTreatedBefore: 40, initialSmearPositive: true, rpoB: 'resistant', phaseStartDate: '2026-06-22', resumeDate: '2026-10-15' });
  ok(rr.action === 'refer_dr' && rr.alerts.some((a) => a.level === 'danger'), 'engine: ≥2 months + rpoB resistant should refer with a danger alert');
  ok(await page.locator('.ir-apply button').count() === 0, '≥2 months + rpoB resistant: no apply button');
  ok(!/HRZE|6–9 個月/.test(await page.textContent('.ir-verdict')), '≥2 months + rpoB resistant: verdict must not suggest a first-line regimen');

  // D. same length typed in days (manual), < 4 weeks treated → restart as a new patient
  await fresh(page);
  await page.click('label.seg:has-text("只知天數")');
  await page.fill('input[name="days"]', '65');
  await page.fill('input[name="taken"]', '20');
  await page.fill('input[name="before"]', '20');
  await check(page, '≥2 months, <4 weeks treated', { phase: 'intensive', consecutiveDays: 65, dosesTakenInPhase: 20, dosesPlannedInPhase: 60, daysTreatedBefore: 20, rpoB: 'not_done' });

  // E. RMP resistance → refer, nothing to apply
  await page.click('.ir-ex-list button:has-text("rpoB 抗藥")');
  await check(page, 'rpoB resistant', { phase: 'continuation', consecutiveDays: 21, cumulativeMissedDays: 21, dosesTakenInPhase: 30, dosesPlannedInPhase: 120, daysTreatedBefore: 90, initialSmearPositive: true, rpoB: 'resistant' });
  ok(await page.locator('.ir-apply button').count() === 0, 'E: refer_dr must not offer to apply a schedule');

  // F. validation: resume before first missed day; taken > planned
  await fresh(page);
  await page.fill('input[name="from"]', '2026-11-10');
  await page.fill('input[name="resume"]', '2026-11-01');
  await page.fill('input[name="taken"]', '70');
  await page.locator('input[name="taken"]').blur();
  await page.waitForFunction(() => document.querySelector('.ir-result')?.textContent.includes('輸入有誤'));
  ok(await page.locator('input[name="resume"][aria-invalid="true"]').count() === 1, 'F: resume-before-start not flagged');
  ok(await page.locator('input[name="taken"][aria-invalid="true"]').count() === 1, 'F: taken > planned not flagged');
  await axe(page, 'F errors');

  // G. URL hand-off from #/schedule (評估此中斷)
  await fresh(page, '#/interruption?phase=continuation&from=2027-03-01&resume=2027-03-15&taken=40&planned=120&phaseStart=2027-01-29');
  ok((await page.inputValue('input[name="from"]')) === '2027-03-01', 'G: query not applied');
  await check(page, 'URL hand-off', { phase: 'continuation', consecutiveDays: 14, dosesTakenInPhase: 40, dosesPlannedInPhase: 120, daysTreatedBefore: 31, rpoB: 'not_done', phaseStartDate: '2027-01-29', resumeDate: '2027-03-15' });

  ok(await page.locator('a[href="#/ltbi"]').count() >= 1, 'link to the LTBI interruption tool missing');
  ok(errors.length === 0, `scenario console errors → ${errors.join(' ; ')}`);
  await ctx.close();
}

/* ───────── layout + accessibility matrix ───────── */
for (const vp of [{ name: 'mobile', width: 360, height: 780 }, { name: 'desktop', width: 1280, height: 900 }]) {
  for (const scheme of ['light', 'dark']) {
    const L = `${vp.name}/${scheme}`;
    console.log(`▸ ${L}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('request', (r) => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) errors.push(`external request: ${r.url()}`); });
    await fresh(page);
    for (const [i, ex] of [[0, 'short5'], [1, 'int10'], [2, 'cont6w'], [3, 'ltfu']]) {
      await page.locator('.ir-ex-list button').nth(i).click();
      await page.waitForSelector('.ir-verdict-label');
      await page.waitForTimeout(150);
      ok((await overflow(page)) <= 0, `${L} ${ex}: horizontal overflow ${await overflow(page)} px`);
      ok((await page.locator('h1').count()) === 1, `${L}: expected one <h1>`);
      ok(!/\b(null|undefined|NaN)\b/.test(await page.innerText('.ir')), `${L} ${ex}: literal null/undefined/NaN rendered`);
      await axe(page, `${L} ${ex}`);
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `interruption-${vp.name}-${scheme}-${ex}.png`), fullPage: true });
    }
    if (vp.name === 'mobile') {
      const small = await page.evaluate(() => [...document.querySelectorAll('.ir a[href], .ir button, .ir input, .ir select, .ir summary')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.width < 24 || r.height < 24) && !el.closest('.sr-only') && getComputedStyle(el).display !== 'inline' && !(el.type === 'checkbox' || el.type === 'radio'); }).map((el) => el.outerHTML.slice(0, 80)));
      ok(small.length === 0, `${L}: targets smaller than 24×24 px → ${small.join(' | ')}`);
    }
    ok(errors.length === 0, `${L}: console errors → ${errors.join(' ; ')}`);
    await ctx.close();
  }
}
{
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await fresh(page); await page.locator('.ir-ex-list button').nth(2).click(); await page.waitForSelector('.ir-verdict-label');
  ok((await overflow(page)) <= 0, `320px: horizontal overflow ${await overflow(page)} px`);
  await ctx.close();
}

await browser.close(); server.kill();
if (failures.length) { console.error(`\n${failures.length} failure(s) in ${checks} checks`); process.exit(1); }
console.log(`\n✓ interruption UI: ${checks} checks passed, 0 axe violations`);
