// UI scenario + accessibility test for #/adverse (Playwright + axe-core).
//   npm i --no-save axe-core   (once)
//   node tests/ui/adverse.mjs [--shots <dir>]
// Drives the four tools (hepatotoxicity, other ADRs, rechallenge/desensitisation schedule, table 5-3) at 360 px and
// 1280 px in light and dark. Verdicts, dated steps and doses shown in the DOM are compared with js/engine for the
// same input; the .ics export is parsed back. Also: no console errors, no horizontal overflow, zero axe violations.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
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
  for (const v of res.violations) fail(`${label}: axe ${v.id} (${v.impact}) — ${v.help} → ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${(n.html || '').slice(0, 120)}`).join(' | ')}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const panel = (page) => page.locator('.tab-panel:not([hidden])');
const verdictIs = (page, text) => page.waitForFunction((t) => document.querySelector('.tab-panel:not([hidden]) .ae-verdict-label')?.textContent.includes(t), text, { timeout: 5000 }).then(() => true, () => false);
const label = (page, sel) => page.locator(`label:has(${sel})`).first().click();
const tab = (page, name) => page.locator('[role="tab"]', { hasText: name }).click();
const traceOk = async (page, L, trace) => {
  const ids = await panel(page).locator('.ae-trace a.rule-link').evaluateAll((as) => as.map((a) => decodeURIComponent(a.getAttribute('href').replace('#/rules?id=', ''))));
  ok(ids.length === trace.length && ids.every((id, i) => id === trace[i].ruleId), `${L}: trace rule links differ from engine (${ids} vs ${trace.map((t) => t.ruleId)})`);
};

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

for (const vp of [{ name: 'mobile', width: 360, height: 760 }, { name: 'desktop', width: 1280, height: 900 }]) {
  for (const scheme of ['light', 'dark']) {
    const L = `${vp.name}/${scheme}`;
    console.log(`▸ ${L}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW', acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('request', (r) => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) errors.push(`external request: ${r.url()}`); });
    const shot = async (n) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `ae-${vp.name}-${scheme}-${n}.png`), fullPage: true }); };
    const checksAt = async (tag) => { await page.evaluate(() => window.scrollTo(0, 0)); // fixed top/tab bars otherwise overlap controls and trip axe target-size
      ok((await overflow(page)) <= 0, `${L} ${tag}: horizontal overflow ${await overflow(page)} px`); await axe(page, `${L} ${tag}`); };

    await page.goto(`${origin}/index.html#/adverse`);
    await page.evaluate(() => localStorage.clear());
    await page.reload(); await page.waitForSelector('.ae [role="tab"]');

    /* ── 1. hepatotoxicity ── */
    ok(await panel(page).locator('.ae-waiting').count() === 1, `${L}: hep waiting state missing`);
    await page.fill('input[name="alt"]', '260'); await page.fill('input[name="ast"]', '150');
    let r = E.assessHepatitis({ context: 'tb', altXuln: 6.5, astXuln: 3.75, symptomatic: false, severeTbOrInfectious: false, severeOrJaundice: false });
    ok(await verdictIs(page, r.actionLabel), `${L} hep asymptomatic 6.5×: expected “${r.actionLabel}”`);
    ok((await panel(page).locator('.kv').textContent()).includes('6.5 × ULN'), `${L} hep: ×ULN conversion not shown`);
    await traceOk(page, L, r.trace);
    await checksAt('hep stop');
    await shot('hep');

    await page.fill('input[name="alt"]', '100'); await label(page, 'input[name="symptomatic"]'); await page.fill('input[name="ast"]', '');
    r = E.assessHepatitis({ context: 'tb', altXuln: 2.5, symptomatic: true });
    ok(await verdictIs(page, r.actionLabel), `${L} hep symptomatic 2.5×: expected “${r.actionLabel}”`);
    await page.locator('input[name="context"][value="ltbi"]').check({ force: true }); await page.fill('input[name="alt"]', '220');
    r = E.assessHepatitis({ context: 'ltbi', altXuln: 5.5, symptomatic: true });
    ok(await verdictIs(page, r.actionLabel), `${L} hep LTBI 5.5×: expected “${r.actionLabel}”`);
    ok(await panel(page).locator('input[name="severeOrJaundice"]').isHidden(), `${L} hep: TB-only toggles visible in LTBI context`);
    // abnormal baseline + bilirubin >3 → bilirubinCaution (danger, 本工具慣例), not hepatitis by figure 5-1
    await page.locator('input[name="context"][value="tb"]').check({ force: true });
    await page.fill('input[name="baseAlt"]', '120'); await page.fill('input[name="alt"]', '200'); await page.fill('input[name="bili"]', '4');
    r = E.assessHepatitis({ context: 'tb', altXuln: 5, baselineXuln: 3, symptomatic: true, totalBilirubin: 4 });
    ok(await verdictIs(page, r.actionLabel), `${L} hep abnormal baseline: expected “${r.actionLabel}”`);
    if (r.action === 'clinical_evaluation') ok(await panel(page).locator('.ae-verdict.tone-danger').count() === 1, `${L} hep: clinical_evaluation not shown as danger`);
    if (r.bilirubinCaution) {
      ok(await panel(page).locator('[data-code="HEP_BILI_ABN_BASE"]').count() === 1, `${L} hep: bilirubinCaution alert missing`);
      ok((await panel(page).locator('[data-code="HEP_BILI_ABN_BASE"]').textContent()).includes('本工具慣例'), `${L} hep: TOOL badge missing on bilirubinCaution`);
    }
    for (const a of r.alerts) ok(await panel(page).locator(`[data-code="${a.code}"]`).count() >= 1, `${L} hep: alert ${a.code} not rendered`);
    await page.fill('input[name="baseAlt"]', ''); await page.fill('input[name="alt"]', '220');
    // severe + bilirubin → PZA excluded, then generate table 5-1 schedule from the CTA
    await page.fill('input[name="bili"]', '4'); await label(page, 'input[name="severeOrJaundice"]');
    r = E.assessHepatitis({ context: 'tb', altXuln: 5.5, symptomatic: true, totalBilirubin: 4, severeOrJaundice: true });
    ok(await verdictIs(page, r.actionLabel) && r.includePza === false, `${L} hep jaundice: expected “${r.actionLabel}”`);
    ok((await panel(page).textContent()).includes('不建議再試 PZA'), `${L} hep jaundice: PZA warning missing`);
    await page.fill('input[name="bili"]', 'x');
    ok(await page.waitForFunction(() => document.querySelector('input[name="bili"]')?.getAttribute('aria-invalid') === 'true', null, { timeout: 4000 }).then(() => true, () => false), `${L} hep: invalid bilirubin not flagged`);
    ok(await panel(page).locator('.ae-verdict').count() === 0, `${L} hep: verdict shown for invalid input`);
    await checksAt('hep invalid');
    await page.fill('input[name="bili"]', '4');
    await verdictIs(page, r.actionLabel);
    await panel(page).locator('.ae-cta button').click();
    ok(await page.locator('[role="tab"][aria-selected="true"]').textContent() === '重新給藥／減敏', `${L}: CTA did not switch to the rechallenge tab`);
    ok(await page.waitForFunction(() => document.activeElement?.id === 'ae-re-h', null, { timeout: 2000 }).then(() => true, () => false), `${L}: focus not moved to schedule heading`);

    /* ── 3. rechallenge (table 5-1 without PZA) ── */
    await page.fill('input[name="startDate"]', '2026-12-01');
    await page.fill('input[name="ageYears"]', '40'); await page.fill('input[name="weightKg"]', '60');
    let rs = E.rechallengeSchedule({ type: 'hepatitis', startDate: '2026-12-01', includePza: false, drugs: ['INH', 'RMP', 'EMB', 'PZA'], patient: { weightKg: 60, ageYears: 40, renal: 'normal' } });
    ok(await page.waitForFunction((n) => document.querySelectorAll('.tab-panel:not([hidden]) .ae-result tbody tr').length === n, rs.steps.length, { timeout: 5000 }).then(() => true, () => false), `${L} 5-1: expected ${rs.steps.length} rows`);
    const rows = await panel(page).locator('.ae-result tbody tr').evaluateAll((trs) => trs.map((tr) => tr.textContent));
    rs.steps.forEach((s, i) => {
      const [y, m, d] = s.dateFrom.split('-');
      ok(rows[i]?.includes(`${y}/${m}/${d}`) && (!s.drug || rows[i].includes(s.doseLabel.replace('（full dose）', ''))), `${L} 5-1 row ${i}: “${rows[i]?.slice(0, 60)}” vs ${s.dateFrom} ${s.doseLabel}`);
    });
    ok(!rows.some((t) => t.includes('PZA')), `${L} 5-1: PZA present although excluded`);
    const fullTxt = await panel(page).locator('.ae-full').textContent();
    ok(fullTxt.includes(`${rs.fullDose.INH} mg`) && fullTxt.includes(`${rs.fullDose.RMP.toLocaleString('en')} mg`), `${L} 5-1: full doses not shown`);
    await traceOk(page, L, rs.trace);
    // switch to table 5-2 and export the calendar
    await page.locator('input[name="reType"][value="rash"]').check({ force: true });
    await label(page, 'input[name="includePza"]');
    rs = E.rechallengeSchedule({ type: 'rash', startDate: '2026-12-01', includePza: true, drugs: ['INH', 'RMP', 'EMB', 'PZA'], patient: { weightKg: 60, ageYears: 40, renal: 'normal' } });
    ok(await page.waitForFunction((n) => document.querySelectorAll('.tab-panel:not([hidden]) .ae-result tbody tr').length === n, rs.steps.length, { timeout: 5000 }).then(() => true, () => false), `${L} 5-2: expected ${rs.steps.length} rows`);
    ok(await page.locator('input[name="reDrugs-EMB"]').isChecked(), `${L}: original-regimen drugs not preselected`);
    const [dl] = await Promise.all([page.waitForEvent('download'), panel(page).locator('button', { hasText: '下載行事曆' }).click()]);
    const ics = await readFile(await dl.path(), 'utf8');
    const parsed = E.parseIcs(ics);
    const evs = parsed.events || parsed;
    ok(dl.suggestedFilename().endsWith('.ics') && Array.isArray(evs) && evs.length === rs.steps.filter((s) => s.drug).length, `${L} 5-2: ics events ${evs?.length} ≠ ${rs.steps.length}`);
    const firstDate = rs.steps.find((x) => x.drug).dateFrom.replace(/-/g, '');
    ok(ics.includes(firstDate), `${L} 5-2: ics first dose date ${firstDate} missing`);
    // privacy mode is ON by default: neutral file name and no disease/drug words anywhere in the file
    ok(await page.locator('input[name="discreet"]').isChecked(), `${L}: privacy toggle not ON by default`);
    ok(!/tb|結核|drug/i.test(dl.suggestedFilename()), `${L}: discreet file name not neutral (${dl.suggestedFilename()})`);
    const banned = /\bTB\b|tbdrug|結核|isoniazid|rifamp|ethambutol|pyrazinamide|\bINH\b|\bRMP\b|\bEMB\b|\bPZA\b|減敏|重新給藥|肝/i;
    ok(!banned.test(ics), `${L}: discreet .ics leaks “${(ics.match(banned) || [])[0]}”`);
    await label(page, 'input[name="discreet"]');
    await page.waitForTimeout(400);
    const [dl2] = await Promise.all([page.waitForEvent('download'), panel(page).locator('button', { hasText: '下載行事曆' }).click()]);
    const ics2 = await readFile(await dl2.path(), 'utf8');
    ok(/INH/.test(ics2), `${L}: non-discreet .ics lacks drug names`);
    await label(page, 'input[name="discreet"]');
    // only the drugs the patient was on are rechallenged
    await label(page, 'input[name="reDrugs-EMB"]');
    const rsNoE = E.rechallengeSchedule({ type: 'rash', startDate: '2026-12-01', includePza: true, drugs: ['INH', 'RMP', 'PZA'], patient: { weightKg: 60, ageYears: 40, renal: 'normal' } });
    ok(await page.waitForFunction((n) => document.querySelectorAll('.tab-panel:not([hidden]) .ae-result tbody tr').length === n, rsNoE.steps.length, { timeout: 5000 }).then(() => true, () => false)
      && !(await panel(page).locator('.ae-result tbody').textContent()).includes('EMB'), `${L} 5-2 without EMB: rows ≠ engine (${rsNoE.steps.length})`);
    await label(page, 'input[name="reDrugs-EMB"]');
    // per-ART rifamycin: ritonavir-boosted PI → rifabutin steps flagged as a tool adaptation
    await page.selectOption('select[name="reArt"]', 'pi_ritonavir');
    const rsRfb = E.rechallengeSchedule({ type: 'rash', startDate: '2026-12-01', includePza: true, drugs: ['INH', 'RMP', 'EMB', 'PZA'], patient: { weightKg: 60, ageYears: 40, renal: 'normal', hiv: { positive: true, art: 'pi_ritonavir' } } });
    if (rsRfb.rifamycin === 'RFB') {
      ok(await page.waitForFunction(() => (document.querySelector('.tab-panel:not([hidden]) .ae-result tbody')?.textContent || '').includes('RFB'), null, { timeout: 5000 }).then(() => true, () => false), `${L}: rifabutin steps not shown`);
      ok((await panel(page).locator('.ae-result tbody').textContent()).includes('本工具慣例'), `${L}: rifabutin steps lack 本工具慣例 badge`);
    }
    await page.selectOption('select[name="reArt"]', 'drv_cobi');
    const rsNone = E.rechallengeSchedule({ type: 'rash', startDate: '2026-12-01', includePza: true, drugs: ['INH', 'RMP', 'EMB', 'PZA'], patient: { weightKg: 60, ageYears: 40, renal: 'normal', hiv: { positive: true, art: 'drv_cobi' } } });
    await page.waitForTimeout(700); // debounced recompute after changing the ART
    if (rsNone.ok && rsNone.alerts.some((x) => x.level === 'danger')) {
      ok(await page.waitForFunction(() => !!document.querySelector('.tab-panel:not([hidden]) .ae-result .ae-verdict.tone-danger'), null, { timeout: 5000 }).then(() => true, () => false), `${L}: no-rifamycin rechallenge not shown as danger`);
      for (const x of rsNone.alerts) ok(await panel(page).locator(`.ae-result [data-code="${x.code}"]`).count() >= 1, `${L}: rechallenge alert ${x.code} not rendered`);
    }
    await page.selectOption('select[name="reArt"]', 'insti');
    const rsCls = E.rechallengeSchedule({ type: 'rash', startDate: '2026-12-01', includePza: true, drugs: ['INH', 'RMP', 'EMB', 'PZA'], patient: { weightKg: 60, ageYears: 40, renal: 'normal', hiv: { positive: true, art: 'insti' } } });
    if (rsCls.ok) {
      await page.waitForTimeout(600);
      for (const x of rsCls.alerts) ok(await panel(page).locator(`.ae-result [data-code="${x.code}"]`).count() >= 1, `${L}: class-only ART alert ${x.code} not rendered`);
      if (rsCls.rifamycin == null) ok(!/RMP|RFB/.test(await panel(page).locator('.ae-result tbody').textContent()), `${L}: rifamycin steps shown for class-only ART`);
    }
    await page.selectOption('select[name="reArt"]', 'none');
    await checksAt('rechallenge');
    await shot('rechallenge');

    /* ── 2. other ADRs ── */
    await tab(page, '其他不良反應');
    await label(page, 'input[name="adrType"][value="uric_acid"]');
    await page.fill('input[name="uricAcid"]', '14');
    let a = E.assessAdr({ type: 'uric_acid', uricAcid: 14, arthritis: 'none', aki: false, afterHydrationAndDiet: false });
    ok(await verdictIs(page, a.actionLabel), `${L} uric 14 before measures: expected “${a.actionLabel}”`);
    ok(a.action === 'stop_drug' || await panel(page).locator('.ae-stop').count() === 0, `${L} uric 14: PZA stop shown before hydration/diet`);
    await label(page, 'input[name="afterHydrationAndDiet"]');
    a = E.assessAdr({ type: 'uric_acid', uricAcid: 14, arthritis: 'none', aki: false, afterHydrationAndDiet: true });
    ok(await verdictIs(page, a.actionLabel), `${L} uric 14 after measures: expected “${a.actionLabel}”`);
    if (a.stopDrugs?.length) ok((await panel(page).locator('.ae-stop').textContent()).includes('PZA'), `${L} uric: stop-drug PZA not listed`);
    await traceOk(page, L, a.trace);
    await checksAt('adr uric');
    await label(page, 'input[name="aki"]');
    a = E.assessAdr({ type: 'uric_acid', uricAcid: 14, arthritis: 'none', aki: true, afterHydrationAndDiet: true });
    ok(await verdictIs(page, a.actionLabel), `${L} uric + AKI: expected “${a.actionLabel}”`);
    if (a.alerts.some((x) => x.level === 'danger')) ok(await panel(page).locator('.ae-verdict.tone-danger').count() === 1, `${L} uric + AKI: danger result not shown as danger`);
    for (const [type, sev] of [['neuropathy', 'severe'], ['flu_like', 'severe']]) {
      await label(page, `input[name="adrType"][value="${type}"]`);
      await page.locator(`input[name="severity"][value="${sev}"]`).check({ force: true });
      a = E.assessAdr({ type, severity: sev });
      ok(await verdictIs(page, a.actionLabel), `${L} ${type} ${sev}: expected “${a.actionLabel}”`);
      if (a.alerts.some((x) => x.level === 'danger')) ok(await panel(page).locator('.ae-verdict.tone-danger').count() === 1, `${L} ${type} ${sev}: danger result looks reassuring`);
    }
    await page.locator('input[name="severity"][value="mild"]').check({ force: true });
    await label(page, 'input[name="adrType"][value="renal"]');
    await page.fill('input[name="crBase"]', '1.0'); await page.fill('input[name="crNow"]', '1.7');
    a = E.assessAdr({ type: 'renal', creatinineRise: 0.7 });
    ok(await verdictIs(page, a.actionLabel), `${L} renal +0.7: expected “${a.actionLabel}”`);
    await label(page, 'input[name="adrType"][value="rash"]');
    await page.locator('input[name="severity"][value="severe"]').check({ force: true });
    a = E.assessAdr({ type: 'rash', severity: 'severe' });
    ok(await verdictIs(page, a.actionLabel), `${L} rash severe: expected “${a.actionLabel}”`);
    await label(page, 'input[name="adrType"][value="vision"]');
    a = E.assessAdr({ type: 'vision', severity: 'severe' });
    ok(await verdictIs(page, a.actionLabel), `${L} vision severe: expected “${a.actionLabel}”`);
    await shot('adr');
    await panel(page).locator('.ae-cta button', { hasText: '表 5-3' }).click();

    /* ── 4. table 5-3 (from the vision CTA: first-line drugs to stop cannot be used) ── */
    const stopL = a.stopDrugs.map((d) => Object.keys(E.LETTER_TO_DRUG).find((k) => E.LETTER_TO_DRUG[k] === d)).filter((x) => 'HREZ'.includes(x));
    let t = E.intoleranceRegimen({ cannotUse: stopL, rifabutinUsable: true, dstKnown: false });
    ok(await verdictIs(page, t.code), `${L} 5-3 ${stopL}: expected ${t.code}`);
    for (const k of stopL) await label(page, `input[name="cannotUse-${k}"]`);
    await label(page, 'input[name="cannotUse-R"]');
    await label(page, 'input[name="rifabutinUsable"]');
    await page.locator('input[name="dstKnown"][value="true"]').check({ force: true });
    t = E.intoleranceRegimen({ cannotUse: ['R'], rifabutinUsable: false, dstKnown: true });
    ok(await verdictIs(page, t.code), `${L} 5-3 R/no-RFB/DST: expected ${t.code}`);
    for (const n of t.notes) ok((await panel(page).locator('.ae-result').textContent()).includes(n.slice(0, 18)), `${L} 5-3: footnote missing “${n.slice(0, 18)}”`);
    ok(await panel(page).locator('.ae-ref-card tr:has(.badge)').count() === 1, `${L} 5-3: current row not marked in reference table`);
    await traceOk(page, L, t.trace);
    for (const k of ['H', 'E', 'Z']) await label(page, `input[name="cannotUse-${k}"]`);
    ok(await verdictIs(page, '表 5-3 未涵蓋'), `${L} 5-3 HRZE: unlisted combination not flagged`);
    await checksAt('table53');
    await shot('table53');

    // persistence of tab + values
    await page.reload(); await page.waitForSelector('.ae [role="tab"]');
    ok((await page.locator('[role="tab"][aria-selected="true"]').textContent()).includes('5-3'), `${L}: selected tab not restored`);
    // keyboard: arrow keys move between tabs
    await page.locator('[role="tab"][aria-selected="true"]').focus(); await page.keyboard.press('Home');
    ok((await page.evaluate(() => document.activeElement.textContent)) === '肝毒性', `${L}: Home key did not select first tab`);

    const small = await page.evaluate(() => [...document.querySelectorAll('#view a[href], #view button, #view input, #view select, #view summary')].filter((el) => {
      const r = el.getBoundingClientRect(); if (!r.width) return false;
      if (el.closest('label.choice, label.toggle, label.seg, .sr-only')) return false;
      return (r.width < 24 || r.height < 24) && getComputedStyle(el).display !== 'inline';
    }).map((el) => el.outerHTML.slice(0, 80)));
    ok(small.length === 0, `${L}: targets < 24×24 px → ${small.join(' | ')}`);
    ok(errors.length === 0, `${L}: console/page errors → ${errors.join(' ; ')}`);
    await ctx.close();
  }
}

{ // reflow at 320 px
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const tb of ['hep', 'adr', 're', 't53']) {
    await page.goto(`${origin}/index.html#/adverse?tab=${tb}`); await page.reload(); await page.waitForSelector('.ae [role="tab"]'); await page.waitForTimeout(400);
    ok((await overflow(page)) <= 0, `320px ${tb}: horizontal overflow ${await overflow(page)} px`);
  }
  await ctx.close();
}

await browser.close();
server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
