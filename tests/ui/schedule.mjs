// UI scenario + accessibility test for #/schedule (Playwright + axe-core).
//   npm i --no-save axe-core   (once)
//   node tests/ui/schedule.mjs [--shots <dir>]
// Serves the repo with `python3 -m http.server` on a free port and drives the view like a user.
// Every date shown in the DOM (completion date, phase start/end, every dose day in the month grid) is compared with
// the engine's buildSchedule() for the same input; the downloaded .ics is parsed with parseIcs/expandEventDates and its
// dose dates must equal the schedule's dose dates; discreet mode must not leak disease or drug words.
// Layout/a11y: 360 px and 1280 px, light and dark — no console errors, no horizontal overflow, zero axe violations.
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
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: expected ${JSON.stringify(b).slice(0, 200)}, got ${JSON.stringify(a).slice(0, 200)}`);

async function axe(page, label) {
  await page.evaluate(axeSource);
  const res = await page.evaluate(async (tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), AXE_TAGS);
  checks += 1;
  for (const v of res.violations) fail(`${label}: axe ${v.id} (${v.impact}) — ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const LEAK = ['結核', 'tbdrug', '肺', 'TB', 'LTBI', '潛伏', 'INH', 'RMP', 'PZA', 'EMB', 'RPT', 'HRZE', '3HP', 'isoniazid', 'rifamp', 'rifapentine', 'pyrazinamide', 'ethambutol', '異菸', '利福', '吡嗪', '乙胺'];

/* ───────── page helpers ───────── */
async function fresh(page) {
  await page.goto('about:blank'); // unload the app first: the view saves its state on cleanup
  await page.goto(`${origin}/index.html#/about`);
  await page.evaluate(() => localStorage.clear());
  await page.reload(); await page.waitForSelector('#view h1'); // fresh in-memory stores
  await page.goto(`${origin}/index.html#/schedule`);
  await page.waitForSelector('.sc-hero-date');
}
const heroIso = (page) => page.getAttribute('.sc-hero-date', 'data-iso');
async function waitHero(page, iso, label, sched = null) {
  try { await page.waitForFunction((v) => document.querySelector('.sc-hero-date')?.dataset.iso === v, iso, { timeout: 5000 }); ok(true, label); }
  catch { fail(`${label}: completion date shown ${await heroIso(page).catch(() => '?')} ≠ engine ${iso}`); }
  await toneCheck(page, label, sched);
}
/**
 * Tone invariant (every scenario): when the engine result is not ok / valid:false / carries a danger alert, or the page
 * renders any danger alert in the result, nothing in the result may use success styling or a reassuring sentence.
 * Also: the progress tiles equal the engine's progress for the same input.
 */
const REASSURING = ['可於期限內完成', '無中斷順延'];
async function toneCheck(page, label, sched) {
  const engineDanger = !!sched && (sched.ok === false || sched.valid === false || (sched.alerts || []).some((a) => a.level === 'danger'));
  const st = await page.evaluate((words) => {
    const root = document.querySelector('.sc-result');
    if (!root) return null;
    const success = [...root.querySelectorAll('.tone-success, .sc-hero.is-ok, .sc-deadline.is-ok, .badge.tone-success, .alert.level-success')].map((e) => e.className.toString());
    const reassuring = words.filter((w) => [...root.querySelectorAll('.badge.tone-success, .sc-deadline.is-ok, .sc-hero.is-ok')].some((e) => e.textContent.includes(w)) || (w === '可於期限內完成' && root.textContent.includes(w)));
    return { danger: !!root.querySelector('.alert.level-danger, .sc-invalid, .sc-blocked'), success, reassuring };
  }, REASSURING);
  if (!st) return;
  if (engineDanger || st.danger) {
    ok(st.success.length === 0, `${label}: success styling beside a danger/invalid result → ${st.success.join(' | ')}`);
    ok(st.reassuring.length === 0, `${label}: reassuring text beside a danger/invalid result → ${st.reassuring.join('、')}`);
  }
  if (sched?.ok && sched.progress) {
    const shown = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.sc-stats [data-metric]')].map((li) => [li.dataset.metric, li.dataset.value])));
    const p = sched.progress;
    ok(shown.taken === String(p.dosesTaken) && shown.missed === String(p.dosesMissed) && shown.remaining === String(p.dosesRemaining), `${label}: progress tiles ${JSON.stringify(shown)} ≠ engine taken ${p.dosesTaken} / missed ${p.dosesMissed} / remaining ${p.dosesRemaining} (asOf ${p.asOf})`);
  }
}
async function setStart(page, iso) { await page.fill('input[name="start"]', iso); }
async function addInterruption(page, from, to) {
  const n = await page.locator('fieldset.sc-int').count();
  await page.click('[data-add-int]');
  await page.fill(`input[name="int${n}-from"]`, from);
  await page.fill(`input[name="int${n}-to"]`, to);
  await page.locator(`input[name="int${n}-to"]`).blur();
}
/** Pages through the whole month grid and returns every dose day shown (data-date of cells with a dose number). */
async function gridDoseDates(page) {
  await page.click('.sc-cal [role="tab"]:has-text("月曆")');
  await page.click('.sc-calnav-jump button:has-text("療程開始")');
  const all = [];
  for (let guard = 0; guard < 120; guard += 1) {
    all.push(...await page.$$eval('.sc-grid td[data-date]', (tds) => tds.filter((t) => t.dataset.dose).map((t) => [t.dataset.date, Number(t.dataset.dose)])));
    const next = page.locator('.sc-calnav button[aria-label="下個月"]');
    if (await next.isDisabled()) break;
    await next.click();
  }
  return all;
}
async function downloadIcs(page) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sc-dlbar button')]);
  return readFile(await dl.path(), 'utf8');
}
function engineSchedule(startDate, phases, interruptions = []) {
  // LTBI phases from phasesFromLtbi() are ungated: the view's standalone LTBI picker is the engine's manual mode
  const manual = phases.some((p) => p.ltbiRegimenId && !p.gate);
  return E.buildSchedule({ startDate, phases, interruptions, ...(manual ? { ltbiManual: true } : {}) });
}
const allDoses = (s) => s.phases.flatMap((p) => p.doseDates);
// the view's default 「進度計算日」 is the local today
const TODAY = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

/** Common verification: hero date, phase table, grid dose days, .ics dose dates, discreet leak check. */
async function verify(page, label, expected, { followUps = true, extraTiw = null, fuInput = null } = {}) {
  await waitHero(page, expected.endDate, `${label} completion date`, expected);
  const phaseIsos = await page.$$eval('.sc-summary table [data-iso]', (els) => els.map((e) => e.dataset.iso));
  eq(phaseIsos, expected.phases.flatMap((p) => [p.startDate, p.endDate]), `${label} phase start/end dates in table`);
  if (expected.delayDays > 0) {
    ok((await page.textContent('.sc-hero')).includes(`順延 ${expected.delayDays} 天`), `${label}: delay of ${expected.delayDays} days not shown`);
  }
  const grid = await gridDoseDates(page);
  eq(grid.map(([d]) => d), allDoses(expected), `${label} dose days in month grid`);
  eq(grid.map(([, n]) => n), allDoses(expected).map((_, i) => i + 1), `${label} dose numbering in grid`);

  const ics = await downloadIcs(page);
  const evs = E.parseIcs(ics);
  const meds = evs.filter((e) => e.summary === '服藥提醒');
  const medDates = [...new Set(meds.flatMap((e) => E.expandEventDates(e)))].sort();
  if (extraTiw) {
    const base = meds.filter((e) => !e.rrule?.BYDAY || e.rrule.FREQ !== 'WEEKLY' || expected.phases.some((p) => p.frequency !== 'daily'));
    ok(base.length > 0, `${label}: no medication events in .ics`);
    const tiwDates = meds.filter((e) => e.rrule?.FREQ === 'WEEKLY').flatMap((e) => E.expandEventDates(e)).sort();
    eq(tiwDates, extraTiw, `${label} .ics thrice-weekly (EMB/PZA) reminder dates = filterByWeekdays(doseDates)`);
    eq(meds.filter((e) => e.rrule?.FREQ === 'DAILY').flatMap((e) => E.expandEventDates(e)).sort(), allDoses(expected), `${label} .ics daily dose dates`);
  } else {
    eq(medDates, allDoses(expected), `${label} .ics dose dates = schedule dose dates`);
  }
  ok(meds.every((e) => e.time === '08:00' && e.tzid === 'Asia/Taipei' && e.hasAlarm), `${label}: medication events not 08:00 Asia/Taipei with alarm`);
  // stable UIDs + increasing SEQUENCE: a re-export replaces the earlier series instead of duplicating it
  const again = E.parseIcs(await downloadIcs(page));
  eq(again.map((e) => e.uid), evs.map((e) => e.uid), `${label}: UIDs not stable across exports`);
  ok(evs.every((e) => Number.isInteger(e.sequence)) && again[0].sequence >= evs[0].sequence, `${label}: SEQUENCE missing or decreasing`);
  const leaks = LEAK.filter((w) => ics.includes(w));
  ok(leaks.length === 0, `${label}: discreet .ics leaks ${leaks.join(', ')}`);
  if (followUps) {
    // follow-ups anchored to the doses actually taken (engine receives the schedule)
    const fu = E.buildFollowUps(fuInput || { schedule: expected, startDate: expected.phases[0].startDate, endDate: expected.endDate, embEndDate: expected.phases[expected.phases.length - 1].endDate, positiveAtBaseline: false, postTreatmentYears: 3 });
    ok(fu.ok && fu.events.length > 0, `${label}: engine returned no follow-ups`);
    const fuIcs = evs.filter((e) => e.summary === '回診/檢查提醒').map((e) => e.date).sort();
    eq(fuIcs, fu.events.map((e) => e.date).sort(), `${label} .ics follow-up dates = buildFollowUps`);
  }
  return ics;
}

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

/* ───────── functional scenarios (desktop, light) ───────── */
{
  console.log('▸ scenarios');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', locale: 'zh-TW', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const STD6 = [{ id: 'intensive', label: '加強期', doses: 60, frequency: 'daily' }, { id: 'continuation', label: '持續期', doses: 120, frequency: 'daily' }];
  const STD9 = [STD6[0], { id: 'continuation', label: '持續期', doses: 210, frequency: 'daily' }];

  // 1. 2+4 daily, leap-day adjacent start
  await fresh(page); await setStart(page, '2028-02-28');
  await verify(page, '2+4 from 2028-02-28', engineSchedule('2028-02-28', STD6));

  // 2. 2+4 daily across a year boundary; non-discreet export carries the drug-free default title
  await fresh(page); await setStart(page, '2027-12-30');
  const s2 = engineSchedule('2027-12-30', STD6);
  await verify(page, '2+4 from 2027-12-30', s2);
  await page.click('label.toggle:has-text("隱私模式")');
  await page.waitForFunction(() => document.querySelector('.sc-preview')?.textContent.includes('結核病用藥提醒'));
  const ics2 = await downloadIcs(page);
  ok(ics2.includes('結核病用藥提醒'), '2+4 non-discreet: title should name the disease when privacy mode is off');
  await page.click('label.toggle:has-text("隱私模式")');

  // 3. 2+7 with two interruptions (crossing a year boundary)
  await fresh(page); await setStart(page, '2027-11-20');
  await page.selectOption('select[name="preset"]', 'std9');
  const ints = [{ from: '2027-12-24', to: '2028-01-02' }, { from: '2028-03-01', to: '2028-03-14' }];
  for (const r of ints) await addInterruption(page, r.from, r.to);
  const s3 = engineSchedule('2027-11-20', STD9, ints);
  await verify(page, '2+7 with 2 interruptions', s3);
  eq(await page.getAttribute('.sc-hero .nowrap[data-iso]', 'data-iso'), s3.plannedEndDateWithoutInterruption, '2+7: planned date without interruption');
  // interruption links carry the engine-derived phase data to #/interruption
  const href = await page.getAttribute('.sc-int-assess', 'href');
  ok(/phase=intensive/.test(href) && /taken=34/.test(href) && /planned=60/.test(href) && /resume=2028-01-03/.test(href), `2+7: interruption assessment link wrong: ${href}`);
  // missed days are marked with text, not colour alone
  await page.click('.sc-calnav-jump button:has-text("療程開始")');
  await page.click('.sc-calnav button[aria-label="下個月"]');
  ok((await page.textContent('.sc-grid td[data-date="2027-12-25"]')).includes('中斷'), '2+7: missed day has no text description');

  // 4. validation: ordering and overlap
  await addInterruption(page, '2028-03-10', '2028-03-05');
  await page.waitForSelector('input[name="int2-to"][aria-invalid="true"]');
  ok((await page.textContent('.sc-result')).includes('最後一天不可早於第一天'), 'reversed interruption not reported');
  await page.fill('input[name="int2-to"]', '2028-03-20');
  try { await page.waitForFunction(() => document.querySelector('.sc-result')?.textContent.includes('重疊'), null, { timeout: 4000 }); ok(true, ''); } catch { fail('overlapping interruption not reported'); }
  ok(await page.locator('input[name="int2-to"][aria-invalid="true"]').count() === 1, 'overlap error not on the field');
  const errId = (await page.getAttribute('input[name="int2-to"]', 'aria-describedby')) || '';
  ok(errId.split(' ').some((id) => id.endsWith('-err')), 'interruption error not associated via aria-describedby');
  await axe(page, 'validation errors');
  await page.click('fieldset.sc-int >> nth=2 >> button:has-text("移除")');
  await waitHero(page, s3.endDate, 'after removing invalid interruption', s3);

  // 5. thrice-weekly drugs (renal, default Mon/Wed/Fri): phase length stays months × 30; drugs due listed per day
  await fresh(page); await setStart(page, '2026-12-01');
  await page.click('label.toggle:has-text("腎功能不全")');
  await page.waitForSelector('input[name="renal-days-1"]');
  const rx = (codes, renal) => codes.map((c) => ({ drug: c, frequency: renal && ['PZA', 'EMB'].includes(c) ? 'tiw' : 'daily' }));
  const s5 = E.buildSchedule({ startDate: '2026-12-01', tiwWeekdays: [1, 3, 5], phases: [{ ...STD6[0], drugs: rx(['INH', 'RMP', 'PZA', 'EMB'], true) }, { ...STD6[1], drugs: rx(['INH', 'RMP', 'EMB'], true) }] });
  ok(s5.endDate === engineSchedule('2026-12-01', STD6).endDate, 'thrice-weekly drugs must not change the phase length (engine)');
  await waitHero(page, s5.endDate, 'thrice-weekly: completion date', s5);
  await page.click('.sc-calnav-jump button:has-text("療程開始")');
  await page.waitForFunction(() => document.querySelector('.sc-grid td[data-date="2026-12-07"] .m-tiw'));
  await page.click('.sc-grid td[data-date="2026-12-07"]'); // Monday
  for (const d of E.drugsDueOn(s5, '2026-12-07')) ok((await page.textContent('.sc-detail')).includes(d.drug), `thrice-weekly: ${d.drug} not listed as due on Monday`);
  await page.click('.sc-grid td[data-date="2026-12-08"]'); // Tuesday
  const tue = E.drugsDueOn(s5, '2026-12-08').map((d) => d.drug);
  ok(!tue.includes('PZA') && !(await page.textContent('.sc-detail')).includes('PZA'), 'thrice-weekly: PZA listed on a non-dosing weekday');
  ok((await page.textContent('.sc-summary table')).includes('EMB'), 'thrice-weekly: phase table should name the thrice-weekly drugs');
  await verify(page, 'thrice-weekly (Mon/Wed/Fri)', s5, { extraTiw: s5.phases.flatMap((p) => p.drugSchedules.find((d) => d.drug === 'EMB').dates).sort() });
  // weekday validation: exactly three days
  await page.uncheck('input[name="renal-days-1"]');
  await page.waitForFunction(() => document.querySelector('.sc-result')?.textContent.includes('請剛好選 3 天'));
  ok(true, 'tiw requires exactly three weekdays');

  // 6. renal: daily HR with EMB/PZA thrice weekly (Tue/Thu/Sat)
  await fresh(page); await setStart(page, '2026-12-01');
  await page.click('label.toggle:has-text("腎功能不全")');
  await page.waitForSelector('input[name="renal-days-1"]');
  await page.uncheck('input[name="renal-days-1"]'); await page.uncheck('input[name="renal-days-3"]'); await page.uncheck('input[name="renal-days-5"]');
  await page.check('input[name="renal-days-2"]'); await page.check('input[name="renal-days-4"]'); await page.check('input[name="renal-days-6"]');
  const s6 = engineSchedule('2026-12-01', STD6);
  await page.waitForFunction(() => document.querySelector('.sc-grid td[data-date="2026-12-03"] .m-tiw'));
  ok(await page.locator('.sc-grid td[data-date="2026-12-02"] .m-tiw').count() === 0, 'renal: 3× marker on a non-selected weekday');
  await verify(page, 'renal EMB/PZA tiw', s6, { extraTiw: E.filterByWeekdays(allDoses(s6), [2, 4, 6]).sort() });

  // 7. 3HP weekly on Fridays + completion deadline
  await fresh(page); await setStart(page, '2026-12-01');
  await page.click('label.seg:has-text("潛伏結核感染")');
  await page.waitForSelector('select[name="ltbi"]');
  await page.selectOption('select[name="ltbi-wd"]', '5');
  const s7 = engineSchedule('2026-12-01', E.phasesFromLtbi('3HP').map((p) => ({ ...p, weekdays: [5] })));
  await verify(page, '3HP weekly', s7, { fuInput: { startDate: s7.phases[0].startDate, endDate: s7.endDate, ltbiRegimenId: '3HP', lftMonthly: false } });
  eq(await page.getAttribute('.sc-deadline-v', 'data-iso'), E.addDays(s7.phases[0].startDate, 119), '3HP deadline (first dose + 120 days − 1)');
  ok(allDoses(s7).every((d) => E.weekday(d) === 5) && allDoses(s7).length === 12, '3HP engine sanity');
  // a long interruption pushes 3HP past its deadline → engine marks the schedule invalid; no export; one-click restart
  await addInterruption(page, '2026-12-20', '2027-02-20');
  // 70-day gap: first the engine requires the re-evaluation record (refused, nothing reassuring)
  await page.waitForSelector('.sc-blocked');
  await toneCheck(page, '3HP 70-day gap without record', engineSchedule('2026-12-01', E.phasesFromLtbi('3HP').map((p) => ({ ...p, weekdays: [5] })), [{ from: '2026-12-20', to: '2027-02-20' }]));
  ok(await page.locator('.sc-export').isHidden(), '3HP 70-day gap: export hidden until re-evaluation is recorded');
  await page.click('label.toggle:has-text("已完成中斷後之重新評估")');
  await page.fill('input[name="int0-cxr"]', '2027-02-20'); await page.locator('input[name="int0-cxr"]').blur();
  const s7b = E.buildSchedule({ startDate: '2026-12-01', phases: E.phasesFromLtbi('3HP').map((p) => ({ ...p, weekdays: [5] })), interruptions: [{ from: '2026-12-20', to: '2027-02-20', reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2027-02-20' } }], ltbiManual: true });
  await page.waitForSelector('.sc-hero-date');
  ok(s7b.valid === false && s7b.ltbi?.action === 'restart', '3HP overrun: engine should mark the schedule invalid');
  await waitHero(page, s7b.endDate, '3HP with interruption', s7b);
  ok((await page.textContent('.sc-deadline')).includes('超過期限'), '3HP: deadline overrun not shown');
  ok(await page.locator('.sc-invalid h2').count() === 1, '3HP: invalid-schedule panel missing');
  ok(await page.locator('.sc-dlbar button').isDisabled(), '3HP invalid: download should be disabled');
  ok((await page.textContent('.sc-preview')).includes('不匯出'), '3HP invalid: export explanation missing');
  ok(E.scheduleToEvents(s7b, { discreet: true }).errors?.[0]?.code === 'LTBI_SCHEDULE_INVALID', 'engine refuses to export an invalid LTBI schedule');
  await axe(page, '3HP invalid');
  await page.click('.sc-invalid button');
  const s7c = engineSchedule('2027-02-21', E.phasesFromLtbi('3HP').map((p) => ({ ...p, weekdays: [5] })));
  await waitHero(page, s7c.endDate, '3HP restart from the resume date', s7c);
  ok(await page.locator('fieldset.sc-int').count() === 0 && (await page.inputValue('input[name="start"]')) === '2027-02-21', '3HP restart: form not reset to the resume date');
  ok(!(await page.locator('.sc-dlbar button').isDisabled()), '3HP restart: export should be available again');

  // TB: a consecutive gap ≥ 60 days → valid:false, no export, link to the interruption assessment
  await fresh(page); await setStart(page, '2026-12-01');
  await addInterruption(page, '2027-01-10', '2027-03-20');
  const sLtfu = engineSchedule('2026-12-01', STD6, [{ from: '2027-01-10', to: '2027-03-20' }]);
  ok(sLtfu.valid === false, 'engine: TB gap ≥60 days should be invalid');
  await waitHero(page, sLtfu.endDate, 'TB ≥60-day gap', sLtfu);
  ok(await page.locator('.sc-invalid a[href^="#/interruption?"]').count() === 1, 'TB ≥60-day gap: assessment link missing');
  ok(await page.locator('.sc-dlbar button').isDisabled(), 'TB ≥60-day gap: download should be disabled');

  // 8. keyboard operation of the month grid
  await fresh(page); await setStart(page, '2026-12-01');
  await waitHero(page, engineSchedule('2026-12-01', STD6).endDate, 'keyboard setup');
  await page.click('.sc-calnav-jump button:has-text("療程開始")');
  await page.focus('.sc-grid td[tabindex="0"]');
  const at = () => page.evaluate(() => document.activeElement.dataset.date);
  eq(await at(), '2026-12-01', 'grid: initial focus');
  await page.keyboard.press('ArrowRight'); eq(await at(), '2026-12-02', 'grid: ArrowRight');
  await page.keyboard.press('ArrowDown'); eq(await at(), '2026-12-09', 'grid: ArrowDown');
  await page.keyboard.press('End'); eq(await at(), '2026-12-12', 'grid: End');
  await page.keyboard.press('PageDown'); eq(await at(), '2027-01-12', 'grid: PageDown changes month');
  ok((await page.textContent('.sc-month-title')) === '2027 年 1 月', 'grid: month title after PageDown');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); eq(await at(), '2026-12-29', 'grid: ArrowUp crosses back');
  await page.keyboard.press('Enter');
  ok((await page.textContent('.sc-detail')).includes('2026 年 12 月 29 日'), 'grid: Enter shows the day detail');
  ok((await page.textContent('.sc-detail')).includes('第 29 / 180 劑'), 'grid: detail dose number');
  ok(await page.locator('.sc-grid td[tabindex="0"]').count() === 1, 'grid: roving tabindex');

  // 9. hand-off from another view via appState.schedule (documented contract)
  await page.evaluate(() => localStorage.setItem('tbdrug:state:v1', JSON.stringify({ patient: {}, disease: {}, ltbi: {}, rx: {}, schedule: { kind: 'tb', source: '結核病處方', title: '2HRZE / 7HR(E)', startDate: '2027-01-04', phases: [{ id: 'intensive', label: '加強期', months: 2 }, { id: 'continuation', label: '持續期', months: 7 }] } })));
  await page.reload(); await page.waitForSelector('.sc-hero-date');
  await waitHero(page, engineSchedule('2027-01-04', STD9).endDate, 'hand-off via appState.schedule');
  ok((await page.textContent('.sc-banner')).includes('結核病處方'), 'hand-off banner missing');
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('tbdrug:state:v1')); s.schedule.pendingInterruptions = [{ from: '2027-02-01', to: '2027-02-10' }]; localStorage.setItem('tbdrug:state:v1', JSON.stringify(s)); });
  await page.reload(); await page.waitForSelector('.sc-hero-date');
  await waitHero(page, engineSchedule('2027-01-04', STD9, [{ from: '2027-02-01', to: '2027-02-10' }]).endDate, 'pendingInterruptions consumed');
  ok(!(await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1')).schedule.pendingInterruptions)), 'pendingInterruptions not removed after use');

  ok(errors.length === 0, `scenario console errors → ${errors.join(' ; ')}`);

  const handoff = async (reg, extra = {}) => {
    await fresh(page);
    await page.evaluate(([r, x]) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'treatment', regimen: r, regimenCode: r.regimenCode, ...x }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, [reg, extra]);
    await page.reload(); await page.waitForSelector('.sc-result > *');
  };

  // 9b. relapse + CNS: pending phase → engine schedules only the defined part (partial/endUndefined)
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60 }, { history: 'relapse', site: 'cns' });
    ok(reg.phases.some((p) => p.pending), 'engine: relapse + CNS should yield a pending phase');
    await handoff(reg, { selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement } });
    const start = await page.inputValue('input[name="start"]');
    const sp = E.buildSchedule({ startDate: start, regimen: reg, durationChoice: { full: 6 }, selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement } });
    ok(sp.ok && sp.endUndefined && sp.partial, 'engine: relapse + CNS schedule should be partial/endUndefined');
    await waitHero(page, sp.endDate, 'pending phase: last dose of the defined part', sp);
    ok((await page.textContent('.sc-hero')).includes('非最終完治日'), 'pending phase: hero must not call it the completion date');
    ok(await page.locator('.sc-result [data-code="SCHEDULE_END_UNDEFINED"]').count() === 1, 'pending phase: engine SCHEDULE_END_UNDEFINED alert not shown');
    ok(await page.locator('.sc-result [data-code="FOLLOWUP_END_UNDEFINED"]').count() === 1, 'pending phase: engine FOLLOWUP_END_UNDEFINED alert not shown');
    ok((await page.textContent('.sc-excluded')).includes('階段處方未定'), 'pending phase: excluded phase not listed');
    ok(await page.locator('fieldset.sc-phase.is-pending').count() === 1 && await page.locator('input[name="p1-months"]').count() === 0, 'pending phase: should be shown without editable doses');
    eq((await page.$$eval('.sc-summary table [data-iso]', (els) => els.map((e) => e.dataset.iso))), sp.phases.flatMap((p) => [p.startDate, p.endDate]), 'pending phase: only defined phases scheduled');
    await page.click('.sc-cal [role="tab"]:has-text("時間軸")');
    ok((await page.textContent('.sc-tlhost')).includes('長度未定'), 'pending phase: timeline lacks the undefined-length segment');
    const evs = E.parseIcs(await downloadIcs(page));
    const fu = E.buildFollowUps({ schedule: sp, startDate: sp.phases[0].startDate, endDate: sp.endDate, embEndDate: sp.endDate, postTreatmentYears: 3 });
    ok(fu.endUndefined && !fu.events.some((e) => e.type === 'post'), 'engine: no post-treatment follow-ups when endUndefined');
    eq(evs.filter((e) => e.summary === '回診/檢查提醒').map((e) => e.date).sort(), fu.events.map((e) => e.date).sort(), 'pending phase: follow-ups exported = engine');
    ok(evs.filter((e) => e.date === sp.endDate && /回診/.test(e.summary || '')).length === fu.events.filter((e) => e.date === sp.endDate).length, 'pending phase: no duplicated end-of-course visit');
    ok((await page.textContent('.sc-acked')).includes('於結核病處方確認'), 'pending phase: acknowledged alerts (from treatment) not listed');
    eq([...new Set(evs.filter((e) => e.summary === '服藥提醒').flatMap((e) => E.expandEventDates(e)))].sort(), allDoses(sp), 'pending phase: exported doses = defined part only');
    await axe(page, 'pending phase');
  }

  // 9e. child TB meningitis without a 4th-drug choice → blocked with an engine-labelled choice; schedulable after choosing
  {
    const reg = E.recommendTbRegimen({ ageYears: 6, weightKg: 20 }, { history: 'new', site: 'cns' });
    const choice = reg.phases.flatMap((p) => p.choices || []).find((c) => c.mandatory);
    ok(!!choice, 'engine: child meningitis should have a mandatory choice');
    await handoff(reg);
    await page.waitForSelector('.sc-blocked');
    ok(await page.locator('.sc-blocked [data-code="NOT_SCHEDULABLE"]').count() === 1, 'meningitis: NOT_SCHEDULABLE alert missing');
    ok(await page.locator('.sc-calcard').isHidden(), 'meningitis: calendar must be hidden while blocked');
    const legend = await page.textContent(`.sc-blocked fieldset[id] legend`);
    ok(legend.includes(choice.label), `meningitis: choice not labelled from the engine (${legend})`);
    const shown = await page.$$eval(`.sc-blocked input[name="choice-${choice.id}"]`, (els) => els.map((e) => e.value));
    eq(shown, E.buildSchedule({ startDate: '2026-12-01', regimen: reg }).errors.find((e) => e.code === 'CHOICE_REQUIRED').options, 'meningitis: choice options = engine options');
    ok(await page.locator('.sc-blocked a[href="#/treatment"]').count() === 1, 'meningitis: link back to #/treatment missing');
    await axe(page, 'meningitis blocked');
    await page.click(`.sc-blocked input[name="choice-${choice.id}"][value="LFX"]`);
    await page.waitForSelector('.sc-hero-date');
    const start = await page.inputValue('input[name="start"]');
    const sm = E.buildSchedule({ startDate: start, regimen: reg, selection: { choices: { [choice.id]: 'LFX' } }, durationChoice: Object.fromEntries(reg.phases.map((p) => [p.id, p.months.min])) });
    await waitHero(page, sm.endDate, 'meningitis after choosing LFX', sm);
    const lfx = sm.phases[0].drugSchedules.find((d) => d.drug === 'LFX');
    ok(lfx && lfx.dates.length === Math.round(choice.months * 30), 'engine: chosen LFX limited to the choice period');
    ok(await page.evaluate(() => document.activeElement?.classList.contains('card-title')), 'meningitis: focus should move to the result heading after choosing');
    ok((await page.textContent('.sc-choices')).includes('LFX'), 'meningitis: chosen drug not shown');
  }

  // 9f. Hr-TB + intolerant Z with RMP unconfirmed: the table 5-3 row needs LFX, which awaits an RMP test →
  //     engine returns a pending-precondition referral: nothing schedulable, the awaited test is named, link back to #/treatment.
  //     Recording RMP sensitive in the hand-off makes the regimen schedulable with LFX.
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60 }, { history: 'new', dst: { inh: 'R' }, intolerant: ['Z'] });
    ok(reg.referral && reg.pendingPrecondition && reg.referencePhases?.length, 'engine: Hr-TB + Z with RMP unconfirmed should be a pending-precondition referral');
    await handoff(reg);
    await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-await h3')).includes(reg.pendingPrecondition.neededTest), 'pending precondition: awaited test not named');
    ok((await page.textContent('.sc-await')).includes(reg.pendingPrecondition.message), 'pending precondition: engine message not shown');
    ok((await page.textContent('.sc-await')).includes('levofloxacin（待檢驗）'), 'pending precondition: reference regimen should mark the awaited FQ');
    ok(!/\d+ mg/.test(await page.textContent('.sc-await')), 'pending precondition: reference phases must not show doses');
    ok(await page.locator('.sc-blocked input[type="checkbox"]').count() === 0, 'pending precondition: no acknowledgement can unlock it');
    ok(await page.locator('.sc-await a[href="#/treatment"]').count() === 1, 'pending precondition: link back to #/treatment missing');
    ok(await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), 'pending precondition: nothing schedulable/exportable');
    ok((await page.textContent('.sc-banner')).includes('等待檢驗結果'), 'pending precondition: banner should say a test result is awaited');
    await axe(page, 'pending precondition');
    const regS = E.recommendTbRegimen({ ageYears: 40, weightKg: 60 }, { history: 'new', dst: { inh: 'R', rmp: 'S' }, intolerant: ['Z'] });
    await handoff(regS, { selection: { acknowledgedAlerts: regS.scheduling.requiresAcknowledgement } });
    await page.waitForSelector('.sc-hero-date');
    await setStart(page, '2026-12-01');
    const ss = E.buildSchedule({ startDate: '2026-12-01', regimen: regS, selection: { acknowledgedAlerts: regS.scheduling.requiresAcknowledgement }, durationChoice: Object.fromEntries(regS.phases.map((p) => [p.id, p.months.min])) });
    ok(ss.phases.some((p) => p.drugSchedules.some((d) => d.drug === 'LFX')) && !(ss.pendingDrugs || []).length, 'engine: LFX scheduled once RMP is sensitive');
    await waitHero(page, ss.endDate, 'Hr-TB + Z (RMP sensitive)', ss);
    ok(await page.locator('.sc-pending-drugs').count() === 0, 'Hr-TB RMP-S: pending block should disappear');
    await page.click('.sc-calnav-jump button:has-text("療程開始")');
    await page.click('.sc-grid td[data-date="2026-12-01"]');
    ok((await page.textContent('.sc-detail')).includes('LFX'), 'Hr-TB RMP-S: LFX not listed as due');
  }

  // 9h. retreatment: RETREAT_MOLECULAR must be acknowledged here, per alert, before scheduling
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60 }, { history: 'relapse' });
    const codes = reg.scheduling.requiresAcknowledgement;
    ok(codes.includes('RETREAT_MOLECULAR'), 'engine: retreatment requires acknowledging RETREAT_MOLECULAR');
    await handoff(reg);
    await page.waitForSelector('.sc-blocked');
    ok(E.buildSchedule({ startDate: '2026-12-01', regimen: reg }).errors[0].code === 'DANGER_ALERT_UNACKNOWLEDGED', 'engine: unacknowledged retreatment blocked');
    const boxes = await page.$$eval('.sc-acks input[type="checkbox"]', (els) => els.map((e) => [e.value, e.checked]));
    eq(boxes.map(([v]) => v), codes, 'retreatment: one checkbox per alert code');
    ok(boxes.every(([, c]) => !c), 'retreatment: checkboxes must not be pre-ticked');
    for (const c of codes) ok(await page.locator(`.sc-acks [data-code="${c}"]`).count() >= 1, `retreatment: alert ${c} not shown in full`);
    ok(await page.locator('.sc-acks .rule-link').count() >= codes.length, 'retreatment: alerts not linked to their rules');
    const go = page.locator('.sc-blocked button:has-text("確認以上警示並排程")');
    ok(await go.isDisabled(), 'retreatment: schedule button must be disabled before acknowledging');
    ok(await page.locator('.sc-calcard').isHidden(), 'retreatment: no calendar before acknowledging');
    await axe(page, 'retreatment acknowledgement');
    for (const c of codes) await page.check(`.sc-acks input[value="${c}"]`);
    ok(!(await go.isDisabled()), 'retreatment: button should enable once every alert is ticked');
    await go.click();
    await page.waitForSelector('.sc-hero-date');
    const start = await page.inputValue('input[name="start"]');
    const sr = E.buildSchedule({ startDate: start, regimen: reg, selection: { acknowledgedAlerts: codes }, durationChoice: Object.fromEntries(reg.phases.map((p) => [p.id, p.months.min])) });
    await waitHero(page, sr.endDate, 'retreatment after acknowledgement', sr);
    ok((await page.textContent('.sc-acked')).includes('於本頁確認'), 'retreatment: acknowledged alerts not listed on the summary');
    ok((await page.textContent('.sc-export-acks')).includes(reg.alerts.find((a) => a.code === 'RETREAT_MOLECULAR').title), 'retreatment: export summary must state the acknowledged alert');
    // a fresh render (e.g. a new hand-off) does not keep the acknowledgement
    await page.reload(); await page.waitForSelector('.sc-blocked');
    ok(await page.locator('.sc-acks input[type="checkbox"]:checked').count() === 0, 'retreatment: acknowledgement must not persist');
  }

  // 9i. HIV: rilpivirine → rifabutin regimen that needs EXPERT_CONSULT_REQUIRED acknowledged here; bictegravir → referral
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'rpv' } }, { history: 'new' });
    ok(reg.scheduling.requiresAcknowledgement.includes('EXPERT_CONSULT_REQUIRED'), 'engine: RPV regimen requires EXPERT_CONSULT_REQUIRED');
    await handoff(reg);
    await page.waitForSelector('.sc-blocked');
    ok(await page.locator('.sc-acks input[value="EXPERT_CONSULT_REQUIRED"]:not(:checked)').count() === 1, 'RPV: EXPERT_CONSULT_REQUIRED checkbox missing or pre-ticked');
    ok(!(await page.textContent('.sc-blocked')).includes('selection.'), 'RPV: technical field names leaked into the message');
    for (const c of reg.scheduling.requiresAcknowledgement) await page.check(`.sc-acks input[value="${c}"]`);
    await page.click('.sc-blocked button:has-text("確認以上警示並排程")');
    await page.waitForSelector('.sc-hero-date');
    await setStart(page, '2026-12-01');
    const s1 = E.buildSchedule({ startDate: '2026-12-01', regimen: reg, selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement }, durationChoice: Object.fromEntries(reg.phases.map((p) => [p.id, p.months.min])) });
    await waitHero(page, s1.endDate, 'RPV (rifabutin regimen)', s1);
    ok(!s1.phases.some((p) => p.drugSchedules.some((d) => d.drug === 'RMP')), 'engine: RPV regimen must not schedule rifampin');
    ok(await page.locator('.sc-result [data-code="HIV_ART_AGENT"]').count() >= 1, 'RPV: HIV_ART_AGENT alert not shown');
    await page.click('.sc-calnav-jump button:has-text("療程開始")');
    await page.click('.sc-grid td[data-date="2026-12-01"]');
    const det = await page.textContent('.sc-detail');
    ok(det.includes('RFB') && !det.includes('RMP'), 'RPV: day detail should list rifabutin, never rifampin');
    const bic = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'bic' } }, { history: 'new' });
    const rb = E.buildSchedule({ startDate: '2026-12-01', regimen: bic });
    ok(bic.referral && rb.blocked, 'engine: bictegravir should be a referral (not schedulable)');
    await handoff(bic);
    await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-blocked')).includes(rb.errors[0].message), 'BIC: engine reason not shown');
    ok(await page.locator('.sc-acks input').count() === 0 && await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), 'BIC: nothing schedulable — no acknowledgement can unlock a referral');
  }

  // 9j. child < 5 y with LFX: twice-daily dosing visible in UI and .ics, same daily total as the recommendation
  {
    const reg = E.recommendTbRegimen({ ageYears: 3, weightKg: 14 }, { history: 'new', site: 'cns' });
    const ch = reg.phases.flatMap((p) => p.choices || []).find((c) => c.mandatory);
    const opt = ch.options.find((o) => o.drug === 'LFX');
    ok(opt.frequency === 'bid', 'engine: LFX for a child < 5 y should be twice daily');
    await handoff(reg);
    await page.waitForSelector('.sc-blocked');
    await page.click(`.sc-blocked input[name="choice-${ch.id}"][value="LFX"]`);
    await page.waitForSelector('.sc-hero-date');
    await setStart(page, '2026-12-01');
    const sl = E.buildSchedule({ startDate: '2026-12-01', regimen: reg, selection: { choices: { [ch.id]: 'LFX' } }, durationChoice: Object.fromEntries(reg.phases.map((p) => [p.id, p.months.min])) });
    await waitHero(page, sl.endDate, 'child LFX', sl);
    const ds = sl.phases[0].drugSchedules.find((d) => d.drug === 'LFX');
    ok(ds.timesPerDay === 2 && ds.dailyTotalMg === opt.doseMg * 2, `engine: LFX daily total ${ds.dailyTotalMg} ≠ 2 × ${opt.doseMg}`);
    await page.click('.sc-calnav-jump button:has-text("療程開始")');
    ok(await page.locator('.sc-grid td[data-date="2026-12-01"] .m-multi').count() === 1, 'child LFX: calendar cell lacks the twice-daily marker');
    await page.click('.sc-grid td[data-date="2026-12-01"]');
    const det = await page.textContent('.sc-detail');
    ok(det.includes(ds.doseText) && det.includes('一日 2 次'), `child LFX: detail lacks “${ds.doseText}”`);
    await page.click('.sc-cal [role="tab"]:has-text("清單")');
    ok((await page.textContent('.sc-listhost')).includes(ds.doseText), 'child LFX: list view lacks the dose text');
    await page.click('.sc-cal [role="tab"]:has-text("月曆")');
    await page.click('label.toggle:has-text("隱私模式")');
    await page.waitForFunction((t) => document.querySelector('.sc-preview')?.textContent.includes(t), ds.doseText);
    const evs = E.parseIcs(await downloadIcs(page));
    ok(evs.some((e) => (e.description || '').includes(ds.doseText) && (e.description || '').includes(`每日共 ${opt.doseMg * 2} mg`)), 'child LFX: .ics lacks the twice-daily dose text / daily total');
    await page.click('label.toggle:has-text("隱私模式")');
    await axe(page, 'child LFX');
  }

  // 9k. haemodialysis: dialysis weekdays → engine adds 透析後服藥 reminders
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, renal: 'hemodialysis' }, { history: 'new' });
    ok(reg.scheduling.hemodialysis, 'engine: hemodialysis flagged in scheduling');
    await handoff(reg, { selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement } });
    await page.waitForSelector('input[name="hd-days-1"]');
    ok(await page.locator('input[name="hd"]').isChecked(), 'dialysis: toggle should default on for a dialysis regimen');
    await setStart(page, '2026-12-01');
    for (const d of [2, 4, 6]) await page.check(`input[name="hd-days-${d}"]`);
    await page.waitForFunction(() => document.querySelector('.sc-grid td[data-date="2026-12-03"] .m-hd'));
    ok(await page.locator('.sc-grid td[data-date="2026-12-02"] .m-hd').count() === 0, 'dialysis: marker on a non-dialysis day');
    await page.click('.sc-grid td[data-date="2026-12-03"]');
    ok((await page.textContent('.sc-detail')).includes('透析後'), 'dialysis: detail lacks the after-dialysis note');
    ok(await page.locator('.sc-result [data-code="DIALYSIS_TIMING"]').count() === 1, 'dialysis: DIALYSIS_TIMING alert missing');
    await page.click('label.toggle:has-text("隱私模式")');
    await page.waitForFunction(() => document.querySelector('.sc-preview')?.textContent.includes('透析日'));
    const evs = E.parseIcs(await downloadIcs(page));
    const hd = evs.filter((e) => /透析日/.test(e.summary || ''));
    ok(hd.length > 0 && hd.every((e) => e.rrule?.BYDAY === 'TU,TH,SA'), `dialysis: .ics dialysis reminders wrong (${hd.map((e) => e.rrule?.BYDAY)})`);
    await page.click('label.toggle:has-text("隱私模式")');
  }

  // 9g. referral regimen (RMP resistant) → nothing schedulable
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60 }, { history: 'new', dst: { rmp: 'R' } });
    ok(reg.referral, 'engine: RR-TB is a referral');
    await handoff(reg);
    await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-blocked')).includes(E.buildSchedule({ startDate: '2026-12-01', regimen: reg }).errors[0].message), 'referral: engine reason not shown');
    ok(await page.locator('.sc-blocked input[type="radio"]').count() === 0 && await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), 'referral: nothing should be schedulable/exportable');
    ok((await page.textContent('.sc-banner')).includes('需轉介'), 'referral: banner missing');
  }

  // 9c. time-limited injectable (KM ≤ 4 months within a 6-month phase): listed only for its own period
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60 }, { history: 'new', intolerant: ['R', 'B', 'Z'] });
    await fresh(page);
    await page.evaluate((r) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'treatment', regimen: r, regimenCode: r.regimenCode, selection: { acknowledgedAlerts: r.scheduling.requiresAcknowledgement } }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, reg);
    await page.reload(); await page.waitForSelector('.sc-hero-date');
    await setStart(page, '2026-12-01');
    const sk = E.buildSchedule({ startDate: '2026-12-01', regimen: reg, selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement }, durationChoice: Object.fromEntries(reg.phases.map((p) => [p.id, p.months.min])) });
    await waitHero(page, sk.endDate, 'limited injectable: completion date', sk);
    const km = sk.phases[0].drugSchedules.find((d) => d.drug === 'KM');
    ok(km && km.dates.length === 120, 'engine: KM limited to 120 treatment days');
    const lastKm = km.dates[km.dates.length - 1]; const after = sk.phases[0].doseDates[120];
    await page.click('.sc-calnav-jump button:has-text("療程開始")');
    await page.click('.sc-grid td[data-date="2026-12-01"]');
    ok((await page.textContent('.sc-detail')).includes('KM'), 'limited injectable: KM missing on day 1');
    for (const [d, want] of [[lastKm, true], [after, false]]) {
      while (!(await page.locator(`.sc-grid td[data-date="${d}"]`).count())) await page.click('.sc-calnav button[aria-label="下個月"]');
      await page.click(`.sc-grid td[data-date="${d}"]`);
      ok((await page.textContent('.sc-detail')).includes('KM') === want, `limited injectable: KM ${want ? 'missing' : 'still listed'} on ${d}`);
    }
    ok((await page.textContent('.sc-summary table')).includes('KM 僅前 120 個治療日'), 'limited injectable: phase table should state the KM period');
  }

  // 9d. resumed LTBI course in manual mode: the engine re-derives the possible gap and requires re-evaluation → refused,
  //     with a button to the 中斷與接續 tool (this view does not collect re-evaluation data)
  {
    const se = E.buildSchedule({ startDate: '2026-12-04', phases: E.phasesFromLtbi('3HP', 4), ltbiStartDate: '2026-10-02', ltbiManual: true });
    ok(!se.ok && se.errors[0].code === 'REEVALUATION_AFTER_GAP_REQUIRED', 'engine: resumed manual LTBI with a possible gap > 1 month must need re-evaluation');
    await fresh(page);
    await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'ltbi', kind: 'ltbi', regimenId: '3HP', startDate: '2026-12-04', dosesAlreadyTaken: 4 }; st.ltbi = {}; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); });
    await page.reload(); await page.waitForSelector('input[name="ltbi-start"]');
    await page.fill('input[name="ltbi-start"]', '2026-10-02');
    await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-blocked')).includes(se.errors[0].message), 'manual LTBI resume: engine refusal not shown');
    ok(await page.locator('.sc-blocked button:has-text("中斷與接續")').count() === 1, 'manual LTBI resume: no button to the resume tool');
    ok(!(await page.textContent('.sc')).includes('不需胸部 X 光'), 'manual LTBI resume: must never claim no chest X-ray is needed');
  }

  // 9l. LTBI hand-off with active TB not excluded → refused by the engine gate (no acknowledgement can lift it)
  {
    await fresh(page);
    const patient = { ageYears: 40, weightKg: 62 }; const lctx = { indexDst: 'susceptible', activeTbExcluded: false, cxrWithinMonth: false };
    const rec = E.recommendLtbi(patient, lctx);
    const g = E.phasesFromLtbiRecommendation(rec, '3HP', { confirmedByExpert: true });
    ok(!g.ok && g.errors[0].code === 'ACTIVE_TB_NOT_EXCLUDED', 'engine: LTBI without active-TB exclusion must be refused');
    await page.evaluate(([p, c]) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'ltbi', kind: 'ltbi', regimenId: '3HP', startDate: '2027-01-05', patient: p, ctx: c }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, [patient, lctx]);
    await page.reload(); await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-blocked')).includes(g.errors[0].message), 'LTBI refusal: engine reason not shown');
    ok(await page.locator('.sc-blocked input[type="checkbox"]').count() === 0, 'LTBI refusal: must not offer an acknowledgement');
    ok(await page.locator('.sc-blocked a[href="#/ltbi"]').count() === 1 && await page.locator('.sc-calcard').isHidden(), 'LTBI refusal: link to #/ltbi missing or calendar shown');
    await axe(page, 'LTBI refused');
  }

  // 9m. standalone LTBI picker = manual mode: no drug/dose text, visible disclaimer on screen and in the export preview
  {
    await fresh(page); await setStart(page, '2026-12-01');
    await page.click('label.seg:has-text("潛伏結核感染")');
    await page.waitForSelector('.sc-form .sc-mode.is-manual');
    const sm = engineSchedule('2026-12-01', E.phasesFromLtbi('3HP'));
    ok(sm.ok && sm.ungated && sm.phases.every((p) => !p.drugSchedules.length), 'engine: manual LTBI schedule is ungated without drugs');
    await waitHero(page, sm.endDate, 'manual LTBI', sm);
    ok((await page.textContent('.sc-summary')).includes('手動模式（未經處方檢核）'), 'manual LTBI: disclaimer missing on the summary');
    ok((await page.textContent('.sc-export-manual')).includes('不含藥名與劑量'), 'manual LTBI: disclaimer missing in the export preview');
    await page.click('.sc-calnav-jump button:has-text("療程開始")');
    await page.click(`.sc-grid td[data-date="${sm.phases[0].startDate}"]`);
    ok(!/mg|INH|RPT|isoniazid|rifapentine/i.test(await page.textContent('.sc-detail')), 'manual LTBI: dose/drug text in the day detail');
    await page.click('label.toggle:has-text("隱私模式")');
    const ics = await downloadIcs(page);
    ok(!/\d+ mg/.test(ics), 'manual LTBI: dose text in the .ics');
    await page.click('label.toggle:has-text("隱私模式")');
  }

  // 9n. child EMB dose change on treatment day 61 (dose periods) in UI and .ics
  {
    const reg = E.recommendTbRegimen({ ageYears: 10, weightKg: 30 }, { history: 'relapse' });
    await handoff(reg, { selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement } });
    await page.waitForSelector('.sc-hero-date');
    await setStart(page, '2026-12-01');
    const se = E.buildSchedule({ startDate: '2026-12-01', regimen: reg, selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement }, durationChoice: Object.fromEntries(reg.phases.map((p) => [p.id, p.months.min])) });
    const emb = se.phases.flatMap((p) => p.drugSchedules).find((d) => d.drug === 'EMB' && d.dosePeriods?.length > 1);
    ok(!!emb && emb.dosePeriods[1].fromDay === 61, 'engine: child EMB should change dose on treatment day 61');
    await waitHero(page, se.endDate, 'child EMB dose periods', se);
    const chg = emb.dosePeriods[1].startDate || emb.dosePeriods[1].dates[0];
    while (!(await page.locator(`.sc-grid td[data-date="${chg}"]`).count())) await page.click('.sc-calnav button[aria-label="下個月"]');
    ok(await page.locator(`.sc-grid td[data-date="${chg}"] .m-chg`).count() === 1, 'EMB: no dose-change marker on day 61');
    ok(await page.locator(`.sc-grid td[data-date="${E.addDays(chg, -1)}"] .m-chg`).count() === 0, 'EMB: dose-change marker on the wrong day');
    await page.click(`.sc-grid td[data-date="${chg}"]`);
    const det = await page.textContent('.sc-detail');
    ok(det.includes(`劑量變更：EMB`) && det.includes(emb.dosePeriods[1].doseText) && det.includes(emb.dosePeriods[0].doseText), 'EMB: day-61 detail lacks the old/new dose');
    await page.click('.sc-cal [role="tab"]:has-text("清單")');
    ok((await page.textContent('.sc-listhost')).includes(`劑量變更：EMB 改為 ${emb.dosePeriods[1].doseText}`), 'EMB: list view lacks the dose change');
    await page.click('.sc-cal [role="tab"]:has-text("月曆")');
    await page.click('label.toggle:has-text("隱私模式")');
    await page.waitForFunction(() => document.querySelector('.sc-preview')?.textContent.includes('ethambutol'));
    const evs = E.parseIcs(await downloadIcs(page));
    for (const pr of emb.dosePeriods) {
      const ev = evs.find((e) => (e.description || '').includes(`ethambutol ${pr.doseText}`) && E.expandEventDates(e)[0] === pr.dates[0]);
      ok(!!ev && JSON.stringify(E.expandEventDates(ev)) === JSON.stringify(pr.dates), `EMB: .ics event for ${pr.doseText} does not cover exactly its period`);
    }
    await page.click('label.toggle:has-text("隱私模式")');
  }

  // 9o. INH resistance found after start (low risk): LFX pending until a recent molecular test; the clock alert is prominent
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60 }, { history: 'new', dst: { inh: 'R' }, hrIdentifiedAfterStart: true });
    ok(reg.alerts.some((a) => a.code === 'HR_LFX_CLOCK'), 'engine: HR_LFX_CLOCK expected');
    await handoff(reg, { selection: { acknowledgedAlerts: reg.scheduling.requiresAcknowledgement, optional: ['LFX'] } });
    await page.waitForSelector('.sc-hero-date');
    ok(await page.locator('.sc-clock [data-code="HR_LFX_CLOCK"] h2').count() === 1, 'HR late: HR_LFX_CLOCK not shown prominently');
    ok((await page.textContent('.sc-hero')).includes('非最終完治日'), 'HR late: completion date presented as final');
    ok((await page.textContent('.sc-pending-drugs')).includes('levofloxacin'), 'HR late: LFX not listed as pending');
  }

  // 9p. resumed LTBI course after a gap > 1 month without re-evaluation → refused by the engine; no acknowledgement offered
  {
    const patient = { ageYears: 40, weightKg: 62 }; const lctx = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
    const interruption = { lastDoseDate: '2026-10-02', resumeDate: '2026-12-04' };
    const rec = E.recommendLtbi(patient, lctx);
    const g = E.phasesFromLtbiRecommendation(rec, '3HP', { interruption, dosesAlreadyTaken: 4, confirmedByExpert: true });
    ok(!g.ok && g.errors.some((e) => e.code === 'REEVALUATION_AFTER_GAP_REQUIRED'), 'engine: LTBI resume after >1 month without re-evaluation must be refused');
    await fresh(page);
    await page.evaluate(([p, c, i]) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'ltbi', kind: 'ltbi', regimenId: '3HP', startDate: '2026-12-04', ltbiStartDate: '2026-09-04', dosesAlreadyTaken: 4, patient: p, ctx: c, selection: { interruption: i, dosesAlreadyTaken: 4 } }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, [patient, lctx, interruption]);
    await page.reload(); await page.waitForSelector('.sc-blocked');
    const msg = g.errors.find((e) => e.code === 'REEVALUATION_AFTER_GAP_REQUIRED').message;
    ok((await page.textContent('.sc-blocked')).includes(msg), 'LTBI resume: re-evaluation reason not shown');
    ok(await page.locator('.sc-blocked input[type="checkbox"]').count() === 0 && await page.locator('.sc-blocked a[href="#/ltbi"]').count() === 1, 'LTBI resume: must not offer acknowledgement; link to #/ltbi expected');
    // with the re-evaluation recorded (CXR after the last dose, ≤30 days before resuming) the course is schedulable
    const okSel = { interruption: { ...interruption, reevaluatedAfterGap: true, reevaluationCxrDate: '2026-11-25' }, dosesAlreadyTaken: 4 };
    const g2 = E.phasesFromLtbiRecommendation(rec, '3HP', okSel);
    if (g2.ok) {
      await page.evaluate((sel) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1')); st.schedule = { ...st.schedule, selection: sel, updatedAt: 'x' }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, okSel);
      await page.reload(); await page.waitForSelector('.sc-hero-date');
      ok(true, 'LTBI resume: schedulable after re-evaluation');
    } else ok(false, `engine: re-evaluated LTBI resume still refused: ${JSON.stringify(g2.errors)}`);
  }

  // 9q. checked LTBI hand-off with doses already taken and no interruption info → refused; button opens the resume tool
  {
    const patient = { ageYears: 40, weightKg: 62 }; const lctx = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
    const g = E.phasesFromLtbiRecommendation(E.recommendLtbi(patient, lctx), '3HP', { dosesAlreadyTaken: 4, confirmedByExpert: true });
    ok(!g.ok && g.errors[0].code === 'REEVALUATION_AFTER_GAP_REQUIRED', 'engine: resumed checked LTBI without interruption info must be refused');
    await fresh(page);
    await page.evaluate(([p, c]) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'ltbi', kind: 'ltbi', regimenId: '3HP', startDate: '2026-12-04', ltbiStartDate: '2026-10-02', dosesAlreadyTaken: 4, patient: p, ctx: c, selection: { dosesAlreadyTaken: 4 } }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, [patient, lctx]);
    await page.reload(); await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-blocked')).includes(g.errors[0].message), 'checked LTBI resume: refusal not shown');
    ok(await page.locator('.sc-form input[name="ltbi-taken"]').count() === 0, 'checked LTBI: doses taken must not be editable here');
    ok(await page.locator('.sc-blocked input[type="checkbox"]').count() === 0, 'checked LTBI resume: no acknowledgement may lift it');
    await axe(page, 'checked LTBI resume refused');
    await page.click('.sc-blocked button:has-text("中斷與接續")');
    await page.waitForFunction(() => location.hash === '#/ltbi');
    ok((await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1')).ltbi?.tab)) === 'resume', 'resume button should open the 中斷與接續 tab');
  }

  // 9r. class-only ART (e.g. "NNRTI") → pending panel: specify the ART agent before deciding the rifamycin
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, hiv: { positive: true, art: 'nnrti' } }, { history: 'new' });
    ok(reg.referral && reg.pendingPrecondition?.kind === 'art_agent_specified', 'engine: class-only ART should be a pending precondition');
    await handoff(reg);
    await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-await h3')).includes('指定抗病毒藥物後才能決定 rifamycin'), 'class-only ART: panel wording');
    ok(await page.locator('.sc-await a[href="#/treatment"]').count() === 1 && await page.locator('.sc-blocked input[type="checkbox"]').count() === 0, 'class-only ART: link to #/treatment, no checkbox');
    ok(!/\d+ mg/.test(await page.textContent('.sc-await')), 'class-only ART: no doses in the reference');
    ok(await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), 'class-only ART: nothing schedulable');
  }

  // 9s. renal function unknown → RENAL_UNKNOWN must be acknowledged before scheduling
  {
    const reg = E.recommendTbRegimen({ ageYears: 40, weightKg: 60, renal: 'unknown' }, { history: 'new' });
    const codes = E.requiredAcknowledgements(reg, {});
    ok(codes.includes('RENAL_UNKNOWN'), 'engine: renal unknown requires RENAL_UNKNOWN');
    await handoff(reg);
    await page.waitForSelector('.sc-acks');
    ok(await page.locator('.sc-acks input[value="RENAL_UNKNOWN"]:not(:checked)').count() === 1, 'renal unknown: unticked RENAL_UNKNOWN checkbox expected');
    ok(await page.locator('.sc-acks [data-code="RENAL_UNKNOWN"]').count() >= 1, 'renal unknown: alert not shown in full');
    for (const c of codes) await page.check(`.sc-acks input[value="${c}"]`);
    await page.click('.sc-blocked button:has-text("確認以上警示並排程")');
    await page.waitForSelector('.sc-hero-date');
    ok((await page.textContent('.sc-acked')).includes(reg.alerts.find((a) => a.code === 'RENAL_UNKNOWN').title), 'renal unknown: acknowledgement not listed');
  }

  // 9t. LTBI 9H (checked) with a 37-day interruption: refused without the re-evaluation record (no calendar, no export,
  //     nothing reassuring); with the record the schedule exports incl. the re-evaluation event. A 20-day interruption exports.
  {
    const patient = { ageYears: 40, weightKg: 62 }; const lctx = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
    const ph = E.phasesFromLtbiRecommendation(E.recommendLtbi(patient, lctx), '9H', {});
    ok(ph.ok, 'engine: 9H gated phases');
    const long = { from: '2027-01-10', to: '2027-02-15' };
    const sNo = E.buildSchedule({ startDate: '2026-12-01', phases: ph, interruptions: [long] });
    ok(!sNo.ok && sNo.errors[0].code === 'REEVALUATION_AFTER_GAP_REQUIRED', 'engine: 37-day LTBI gap without record must be refused');
    await fresh(page);
    await page.evaluate(([p, c]) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'ltbi', kind: 'ltbi', regimenId: '9H', startDate: '2026-12-01', ltbiStartDate: '2026-12-01', dosesAlreadyTaken: 0, patient: p, ctx: c, selection: { dosesAlreadyTaken: 0 } }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, [patient, lctx]);
    await page.reload(); await page.waitForSelector('.sc-hero-date');
    await addInterruption(page, long.from, long.to);
    await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-blocked')).includes(sNo.errors[0].message.slice(0, 40)), '9H 37 days: engine refusal not shown');
    ok(await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), '9H 37 days: calendar/export must be hidden');
    ok(!(await page.textContent('.sc-result')).includes('可於期限內完成') && await page.locator('.sc-result .tone-success, .sc-result .badge.tone-success').count() === 0, '9H 37 days: nothing reassuring');
    const box = page.locator('.sc-reeval[data-reeval="0"]');
    ok(await box.isVisible(), '9H 37 days: re-evaluation inputs not shown under the interruption');
    ok(!(await page.locator('input[name="int0-reeval"]').isChecked()) && (await page.inputValue('input[name="int0-cxr"]')) === '', '9H 37 days: re-evaluation inputs must default to unticked/empty');
    await axe(page, '9H 37-day refusal');
    await page.click('.sc-blocked button:has-text("記錄中斷 1 之重新評估")');
    ok(await page.evaluate(() => document.activeElement?.name === 'int0-reeval'), '9H: button should focus the re-evaluation toggle');
    await page.click('label.toggle:has-text("已完成中斷後之重新評估")');
    await page.fill('input[name="int0-cxr"]', '2027-02-10');
    await page.locator('input[name="int0-cxr"]').blur();
    const sYes = E.buildSchedule({ startDate: '2026-12-01', phases: ph, interruptions: [{ ...long, reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2027-02-10' } }], asOf: TODAY });
    ok(sYes.ok && sYes.ltbi.reevaluations?.length === 1, 'engine: recorded re-evaluation accepted');
    await page.waitForSelector('.sc-hero-date');
    await waitHero(page, sYes.endDate, '9H with re-evaluation', sYes);
    await page.click('label.toggle:has-text("隱私模式")');
    const evs = E.parseIcs(await downloadIcs(page));
    ok(evs.some((e) => e.date === '2027-02-10' && /重新評估/.test(e.summary || '')), '9H: .ics lacks the re-evaluation event on the CXR date');
    eq([...new Set(evs.filter((e) => /用藥提醒/.test(e.summary || '') && !/重新評估/.test(e.summary || '')).flatMap((e) => E.expandEventDates(e)))].sort(), allDoses(sYes), '9H: exported dose dates');
    await page.click('label.toggle:has-text("隱私模式")');
    // re-evaluation is not persisted: reload → refused again
    await page.reload(); await page.waitForSelector('.sc-blocked');
    ok(true, '9H: re-evaluation record not persisted across reloads');
    // a 20-day interruption needs no record and exports
    await page.fill('input[name="int0-to"]', '2027-01-29'); await page.locator('input[name="int0-to"]').blur();
    const s20 = E.buildSchedule({ startDate: '2026-12-01', phases: ph, interruptions: [{ from: '2027-01-10', to: '2027-01-29' }], asOf: TODAY });
    ok(s20.ok, 'engine: 20-day LTBI gap schedulable');
    await page.waitForSelector('.sc-hero-date');
    await waitHero(page, s20.endDate, '9H 20-day interruption', s20);
    ok(await page.locator('.sc-reeval[data-reeval="0"]').isHidden(), '9H 20 days: re-evaluation inputs should be hidden');
    const ev20 = E.parseIcs(await downloadIcs(page));
    ok(ev20.length > 0, '9H 20 days: export should work');
  }

  // 9u. TB progress numbers with an "as of" date and interruptions = engine progress
  {
    await fresh(page); await setStart(page, '2026-10-01');
    await addInterruption(page, '2026-10-20', '2026-11-05');
    for (const asOf of ['2026-10-25', '2026-11-20', '2027-06-30']) {
      await page.fill('input[name="asOf"]', asOf); await page.locator('input[name="asOf"]').blur();
      const sp = E.buildSchedule({ startDate: '2026-10-01', phases: [{ id: 'intensive', label: '加強期', doses: 60, frequency: 'daily', drugs: [{ drug: 'INH' }, { drug: 'RMP' }, { drug: 'PZA' }, { drug: 'EMB' }] }, { id: 'continuation', label: '持續期', doses: 120, frequency: 'daily', drugs: [{ drug: 'INH' }, { drug: 'RMP' }, { drug: 'EMB' }] }], interruptions: [{ from: '2026-10-20', to: '2026-11-05' }], asOf });
      try { await page.waitForFunction((a) => document.querySelector('.sc-stats')?.dataset.asOf === a, asOf, { timeout: 4000 }); } catch { fail(`progress: page did not recompute for asOf ${asOf}`); }
      await toneCheck(page, `progress asOf ${asOf}`, sp);
      const rows = await page.$$eval('.sc-summary table tbody tr', (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].slice(-2).map((td) => td.textContent)));
      eq(rows, sp.phases.map((p) => [String(sp.progress.perPhase.find((x) => x.id === p.id).taken), String(p.missedDates.filter((d) => d <= asOf).length)]), `progress asOf ${asOf}: per-phase taken/missed`);
    }
  }

  // 9v–9x. reachable >30-day gaps around the first actual dose (round 11): refused with no calendar/export/success styling;
  //         valid variants with the record export the re-evaluation / CXR event.
  {
    const patient = { ageYears: 40, weightKg: 62 }; const lctx = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
    const rec = E.recommendLtbi(patient, lctx);
    const ltbiHandoff = async (sched) => {
      await fresh(page);
      await page.evaluate(([p, c, x]) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'ltbi', kind: 'ltbi', patient: p, ctx: c, ...x }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, [patient, lctx, sched]);
      await page.reload(); await page.waitForSelector('.sc-result > *');
    };
    const refusedChecks = async (label, sched) => {
      await page.waitForSelector('.sc-blocked');
      ok(await page.locator('.sc-blocked [data-code="PRECONDITION_NOT_MET"]').count() === 1, `${label}: PRECONDITION_NOT_MET alert (engine title) not shown`);
      ok((await page.textContent('.sc-blocked [data-code="PRECONDITION_NOT_MET"]')).includes(sched.alerts.find((a) => a.code === 'PRECONDITION_NOT_MET').title), `${label}: engine precondition title not shown`);
      ok(await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), `${label}: calendar/export must be hidden`);
      await toneCheck(page, label, sched);
      ok(await page.locator('.sc-result .tone-success, .sc-result .badge.tone-success, .sc-result .is-ok').count() === 0, `${label}: success styling present`);
    };
    const reevalEvent = async (label, date) => {
      await page.click('label.toggle:has-text("隱私模式")');
      const evs = E.parseIcs(await downloadIcs(page));
      ok(evs.some((e) => e.date === date && /重新評估|胸部 X 光/.test(e.summary || '')), `${label}: .ics lacks the re-evaluation/CXR event on ${date}`);
      await page.click('label.toggle:has-text("隱私模式")');
    };

    // 9v. 4R resume (30 doses, last dose 2027-01-30, resume 2027-02-05) + interruption 2027-02-05…2027-03-09
    const sel4 = { dosesAlreadyTaken: 30, courseType: 'resume', interruption: { lastDoseDate: '2027-01-30', resumeDate: '2027-02-05' } };
    const int4 = { from: '2027-02-05', to: '2027-03-09' };
    const e4 = E.buildSchedule({ startDate: '2027-02-05', phases: E.phasesFromLtbiRecommendation(rec, '4R', sel4), ltbiStartDate: '2026-12-31', interruptions: [int4] });
    ok(!e4.ok && e4.errors[0].code === 'REEVALUATION_AFTER_GAP_REQUIRED', 'engine: 4R resume + interruption at resume must be refused');
    await ltbiHandoff({ regimenId: '4R', startDate: '2027-02-05', ltbiStartDate: '2026-12-31', dosesAlreadyTaken: 30, selection: sel4 });
    await addInterruption(page, int4.from, int4.to);
    await refusedChecks('4R resume', e4);
    ok(await page.locator('.sc-blocked button:has-text("中斷與接續")').count() === 1, '4R resume: button to the resume tool expected');
    ok(await page.locator('.sc-reeval[data-reeval="0"]').isHidden(), '4R resume: this page must not collect the pre-schedule record');
    const sel4ok = { ...sel4, interruption: { ...sel4.interruption, reevaluatedAfterGap: true, reevaluationCxrDate: '2027-03-05' } };
    const v4 = E.buildSchedule({ startDate: '2027-02-05', phases: E.phasesFromLtbiRecommendation(rec, '4R', sel4ok), ltbiStartDate: '2026-12-31', interruptions: [int4] });
    ok(v4.ok && v4.ltbi.reevaluations.some((r) => r.preSchedule), 'engine: 4R with the resume-tool record is valid');
    await ltbiHandoff({ regimenId: '4R', startDate: '2027-02-05', ltbiStartDate: '2026-12-31', dosesAlreadyTaken: 30, selection: sel4ok, interruptions: [int4] });
    await page.waitForSelector('.sc-hero-date');
    await waitHero(page, v4.endDate, '4R resume with record', v4);
    await reevalEvent('4R resume with record', '2027-03-05');

    // 9w. 3HP resume (last dose 2027-01-04, resume 2027-02-02) with weekday Monday
    const sel3 = { dosesAlreadyTaken: 4, courseType: 'resume', interruption: { lastDoseDate: '2027-01-04', resumeDate: '2027-02-02' } };
    const e3 = E.buildSchedule({ startDate: '2027-02-02', phases: E.phasesFromLtbiRecommendation(rec, '3HP', sel3).map((p) => ({ ...p, weekdays: [1] })), ltbiStartDate: '2026-12-14' });
    ok(!e3.ok && e3.errors[0].code === 'REEVALUATION_AFTER_GAP_REQUIRED', 'engine: 3HP resume delayed to Monday must be refused');
    await ltbiHandoff({ regimenId: '3HP', startDate: '2027-02-02', ltbiStartDate: '2026-12-14', dosesAlreadyTaken: 4, selection: sel3 });
    await page.waitForSelector('select[name="ltbi-wd"]');
    await page.selectOption('select[name="ltbi-wd"]', '1');
    await refusedChecks('3HP resume Monday', e3);
    ok(await page.locator('.sc-blocked button:has-text("中斷與接續")').count() === 1, '3HP resume Monday: button to the resume tool expected');
    const sel3ok = { ...sel3, interruption: { ...sel3.interruption, reevaluatedAfterGap: true, reevaluationCxrDate: '2027-02-01' } };
    const v3 = E.buildSchedule({ startDate: '2027-02-02', phases: E.phasesFromLtbiRecommendation(rec, '3HP', sel3ok).map((p) => ({ ...p, weekdays: [1] })), ltbiStartDate: '2026-12-14' });
    ok(v3.ok, 'engine: 3HP Monday with record is valid');
    await ltbiHandoff({ regimenId: '3HP', startDate: '2027-02-02', ltbiStartDate: '2026-12-14', dosesAlreadyTaken: 4, selection: sel3ok, ltbiWeekday: 1 });
    await page.waitForSelector('.sc-hero-date');
    await waitHero(page, v3.endDate, '3HP Monday with record', v3);
    await reevalEvent('3HP Monday with record', '2027-02-01');

    // 9x. new 9H with an interruption from day 1 for 40 days → pre-treatment CXR record under that row
    const ph9 = E.phasesFromLtbiRecommendation(rec, '9H', {});
    const int9 = { from: '2026-12-01', to: '2027-01-09' };
    const e9 = E.buildSchedule({ startDate: '2026-12-01', phases: ph9, interruptions: [int9] });
    ok(!e9.ok && e9.errors[0].code === 'PRETREATMENT_CXR_REQUIRED', 'engine: new 9H delayed 40 days needs a pre-treatment CXR');
    await ltbiHandoff({ regimenId: '9H', startDate: '2026-12-01', ltbiStartDate: '2026-12-01', dosesAlreadyTaken: 0, selection: {} });
    await page.waitForSelector('.sc-hero-date');
    await addInterruption(page, int9.from, int9.to);
    await refusedChecks('9H delayed start', e9);
    const box = page.locator('.sc-reeval[data-reeval="0"]');
    ok(await box.isVisible() && (await box.getAttribute('data-variant')) === 'pretreatment', '9H delayed start: pre-treatment CXR inputs not shown under the row');
    ok((await box.textContent()).includes('本工具慣例') && !(await page.locator('input[name="int0-reeval"]').isChecked()) && (await page.inputValue('input[name="int0-cxr"]')) === '', '9H delayed start: inputs must be labelled and unticked/empty');
    ok(await page.locator('.sc-blocked button:has-text("治療前胸部 X 光")').count() === 1, '9H delayed start: button to the record inputs expected');
    await axe(page, '9H delayed start refused');
    await page.click('label.toggle:has-text("已完成開始服藥前之評估")');
    await page.fill('input[name="int0-cxr"]', '2027-01-05'); await page.locator('input[name="int0-cxr"]').blur();
    const v9 = E.buildSchedule({ startDate: '2026-12-01', phases: ph9, interruptions: [{ ...int9, reevaluation: { reevaluatedAfterGap: true, reevaluationCxrDate: '2027-01-05' } }] });
    ok(v9.ok && v9.ltbi.reevaluations.some((r) => r.pretreatment), 'engine: 9H with pre-treatment record is valid');
    await page.waitForSelector('.sc-hero-date');
    await waitHero(page, v9.endDate, '9H delayed start with record', v9);
    await reevalEvent('9H delayed start with record', '2027-01-05');
  }

  // 9y. round 12: a passing gate (preScheduleGapPending) never enables calendar/export by itself — buildSchedule decides;
  //     a hand-off declared 'new' but carrying a prior last dose is non-new; class-only ART for LTBI → pending panel
  {
    const patient = { ageYears: 40, weightKg: 62 }; const lctx = { indexDst: 'susceptible', activeTbExcluded: true, cxrWithinMonth: true };
    const rec = E.recommendLtbi(patient, lctx);
    const put = async (sched) => {
      await fresh(page);
      await page.evaluate((x) => { const st = JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'); st.schedule = { source: 'ltbi', kind: 'ltbi', ...x }; localStorage.setItem('tbdrug:state:v1', JSON.stringify(st)); }, sched);
      await page.reload(); await page.waitForSelector('.sc-result > *');
    };
    // (a) resume without last dose date: gate passes (pending), post-condition refuses (original start 2026-10-01)
    const selA = { dosesAlreadyTaken: 4, courseType: 'resume', interruption: { resumeDate: '2027-02-02' } };
    const gA = E.phasesFromLtbiRecommendation(rec, '3HP', selA);
    ok(gA.ok && gA[0].preScheduleGapPending, 'engine: gate passes with preScheduleGapPending');
    const sA = E.buildSchedule({ startDate: '2027-02-02', phases: gA, ltbiStartDate: '2026-10-01' });
    ok(!sA.ok, 'engine: post-condition refuses the derived gap');
    await put({ regimenId: '3HP', startDate: '2027-02-02', ltbiStartDate: '2026-10-01', dosesAlreadyTaken: 4, patient, ctx: lctx, selection: selA });
    await page.waitForSelector('.sc-blocked');
    ok(await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), 'gate pending: calendar/export must stay hidden when buildSchedule refuses');
    await toneCheck(page, 'gate pending refused', sA);
    ok((await page.textContent('.sc-blocked')).includes('最長可能') || (await page.textContent('.sc-blocked')).includes(sA.errors[0].message.slice(0, 20)), 'gate pending: engine reason (derived gap) not shown');
    ok(await page.locator('.sc-blocked button:has-text("中斷與接續")').count() === 1, 'gate pending: resume-tool button expected');
    // (b) declared 'new' but with a prior last dose → treated as restart; its pre-schedule gap goes through the resume tool
    const selB = { courseType: 'new', interruption: { lastDoseDate: '2026-11-01', resumeDate: '2027-01-04' } };
    const gB = E.phasesFromLtbiRecommendation(rec, '3HP', selB);
    const sB = gB.ok ? E.buildSchedule({ startDate: '2027-01-04', phases: gB }) : gB;
    ok(!sB.ok, 'engine: "new" with a prior last dose 2 months earlier must be refused');
    await put({ regimenId: '3HP', startDate: '2027-01-04', dosesAlreadyTaken: 0, patient, ctx: lctx, selection: selB });
    await page.waitForSelector('.sc-blocked');
    ok(await page.locator('.sc-calcard').isHidden() && await page.locator('.sc-export').isHidden(), '"new" + prior dose: nothing exported');
    ok(await page.locator('.sc-reeval:not([hidden])').count() === 0, '"new" + prior dose: this page must not collect the record');
    // (c) class-only ART → LTBI pending panel linking to #/ltbi
    const artP = { ...patient, hiv: { positive: true, art: 'nnrti' } };
    const recC = E.recommendLtbi(artP, lctx);
    ok(recC.regimens.find((r) => r.id === '3HP')?.pendingPrecondition?.kind === 'art_agent_specified', 'engine: class-only ART LTBI regimen pending');
    await put({ regimenId: '3HP', startDate: '2027-01-04', dosesAlreadyTaken: 0, patient: artP, ctx: lctx, selection: {} });
    await page.waitForSelector('.sc-blocked');
    ok((await page.textContent('.sc-await h3')).includes('指定抗病毒藥物後才能決定 rifamycin'), 'LTBI class-only ART: pending panel wording');
    ok(await page.locator('.sc-await a[href="#/ltbi"]').count() === 1 && await page.locator('.sc-blocked input[type="checkbox"]').count() === 0, 'LTBI class-only ART: link to #/ltbi, no checkbox');
    ok(await page.locator('.sc-calcard').isHidden(), 'LTBI class-only ART: nothing scheduled');
    await axe(page, 'LTBI class-only ART');
  }

  // 10. end-to-end: #/ltbi 「排入行事曆」 → #/schedule (shape written by js/views/ltbi.js)
  {
    await fresh(page);
    await page.goto(`${origin}/index.html#/ltbi`); await page.waitForSelector('.lt .lt-compare-card');
    const fld = (label) => page.locator('.field', { has: page.locator('label.field-label', { hasText: label }) }).first().locator('input').first();
    await fld('年齡').fill('40'); await fld('體重').fill('62');
    await page.locator('label.choice', { hasText: '已排除活動性結核病' }).first().click();
    await page.locator('label.choice', { hasText: '最近 1 個月內胸部' }).first().click();
    await page.waitForTimeout(450);
    await page.locator('.lt-rg .lt-card[data-regimen="3HP"] label').click(); await page.waitForTimeout(300);
    await fld('預計開始治療日').fill('2027-01-05'); await page.waitForTimeout(450);
    await page.getByRole('button', { name: '排入行事曆' }).click();
    await page.waitForFunction(() => location.hash === '#/schedule' && document.querySelector('.sc-hero-date'));
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1')).schedule);
    ok(st.source === 'ltbi' && st.regimenId === '3HP', `LTBI hand-off shape unexpected: ${JSON.stringify(st).slice(0, 160)}`);
    const exp = engineSchedule('2027-01-05', E.phasesFromLtbi('3HP'));
    await waitHero(page, exp.endDate, 'LTBI → schedule hand-off: completion date', exp);
    ok((await page.inputValue('select[name="ltbi"]')) === '3HP' && (await page.inputValue('input[name="start"]')) === '2027-01-05', 'LTBI → schedule: form not filled from hand-off');
    eq(await page.getAttribute('.sc-deadline-v', 'data-iso'), E.addDays(exp.phases[0].startDate, 119), 'LTBI → schedule: deadline');
    ok((await page.textContent('.sc-banner')).includes('潛伏結核感染'), 'LTBI → schedule: banner should name the source view');
    ok(await page.locator('.sc-form .sc-mode.is-checked').count() === 1, 'LTBI → schedule: hand-off should be checked against the recommendation (not manual)');
    await page.click('.sc-calnav-jump button:has-text("療程開始")');
    await page.click(`.sc-grid td[data-date="${exp.phases[0].startDate}"]`);
    ok(/mg/.test(await page.textContent('.sc-detail')), 'LTBI → schedule: checked schedule should carry dose text');

    // then #/treatment 「排入療程行事曆」 (spreads over the LTBI hand-off: stale kind/phases/startDate must be ignored)
    await page.goto(`${origin}/index.html#/treatment`); await page.waitForSelector('input[name="weightKg"]');
    await page.fill('input[name="ageYears"]', '45'); await page.fill('input[name="weightKg"]', '60');
    await page.waitForSelector('.tx-actions button:has-text("排入療程行事曆")', { timeout: 6000 });
    await page.locator('.tx-actions button', { hasText: '排入療程行事曆' }).click();
    await page.waitForFunction(() => location.hash === '#/schedule' && document.querySelector('.sc-hero-date'));
    const st2 = await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1')).schedule);
    ok(st2.source === 'treatment' && st2.regimen?.ok, 'treatment hand-off shape unexpected');
    const tbPhases = E.phasesFromRegimen(st2.regimen, 'min').map((p) => ({ id: p.id, label: p.label, doses: p.doses, frequency: 'daily' }));
    const start2 = await page.inputValue('input[name="start"]');
    ok(await page.locator('select[name="preset"]').count() === 1 && (await page.inputValue('select[name="preset"]')) === 'handoff', 'treatment → schedule: should switch to active TB with the handed-off regimen');
    await waitHero(page, engineSchedule(start2, tbPhases).endDate, 'treatment → schedule: completion date (regimen via phasesFromRegimen)');
    { const bt = await page.textContent('.sc-banner'); ok(bt.includes(st2.regimen.regimenCode), `treatment → schedule: banner should show the regimen code ${st2.regimen.regimenCode}: ${bt}`); }
  }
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
    await fresh(page); await setStart(page, '2027-11-20');
    await page.selectOption('select[name="preset"]', 'std9');
    await addInterruption(page, '2027-12-24', '2028-01-02');
    await page.click('label.toggle:has-text("治療前痰塗片")');
    await waitHero(page, engineSchedule('2027-11-20', STD9_(), [{ from: '2027-12-24', to: '2028-01-02' }]).endDate, `${L} setup`);
    await page.click('.sc-calnav button[aria-label="下個月"]');
    for (const tab of ['月曆', '清單', '時間軸']) {
      await page.click(`.sc-cal [role="tab"]:has-text("${tab}")`);
      ok((await overflow(page)) <= 0, `${L} ${tab}: horizontal overflow ${await overflow(page)} px`);
      ok((await page.locator('h1').count()) === 1, `${L}: expected one <h1>`);
      ok(!/\b(null|undefined|NaN)\b/.test(await page.innerText('.sc')), `${L} ${tab}: literal null/undefined/NaN rendered`);
      // Playwright's clicks can leave an unrelated link half under the sticky top bar, which axe reports as an obscured
      // target; position the page the way in-page navigation does (scroll-padding-top) before auditing.
      await page.evaluate(() => document.querySelector('.sc-calcard').scrollIntoView({ block: 'start' }));
      await axe(page, `${L} ${tab}`);
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `schedule-${vp.name}-${scheme}-${tab === '月曆' ? 'grid' : tab === '清單' ? 'list' : 'timeline'}.png`), fullPage: true });
    }
    if (vp.name === 'mobile') {
      const small = await page.evaluate(() => [...document.querySelectorAll('.sc a[href], .sc button, .sc input, .sc select, .sc summary, .sc td[role="gridcell"][data-date]')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.width < 24 || r.height < 24) && !el.closest('.sr-only') && getComputedStyle(el).display !== 'inline' && !(el.type === 'checkbox' || el.type === 'radio'); }).map((el) => el.outerHTML.slice(0, 80)));
      ok(small.length === 0, `${L}: targets smaller than 24×24 px → ${small.join(' | ')}`);
    }
    ok(errors.length === 0, `${L}: console errors → ${errors.join(' ; ')}`);
    await ctx.close();
  }
}
function STD9_() { return [{ id: 'intensive', label: '加強期', doses: 60, frequency: 'daily' }, { id: 'continuation', label: '持續期', doses: 210, frequency: 'daily' }]; }

// reflow at 320 px
{
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await fresh(page); await setStart(page, '2028-02-28'); await page.waitForTimeout(400);
  ok((await overflow(page)) <= 0, `320px: horizontal overflow ${await overflow(page)} px`);
  await ctx.close();
}

await browser.close(); server.kill();
if (failures.length) { console.error(`\n${failures.length} failure(s) in ${checks} checks`); process.exit(1); }
console.log(`\n✓ schedule UI: ${checks} checks passed, 0 axe violations`);
