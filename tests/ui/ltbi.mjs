// UI scenario + accessibility test for #/ltbi (Playwright + axe-core).
//   npm i --no-save axe-core   (once)
//   node tests/ui/ltbi.mjs [--shots <dir>]
// Serves the repo with `python3 -m http.server` on a free port and drives realistic LTBI scenarios at 360 px and
// 1280 px in light and dark. Every dose / tablet count / regimen list shown in the DOM is compared with what the
// engine returns for the same input (the engine is imported here). Also: no console errors, no horizontal overflow,
// zero axe violations (WCAG 2.x A/AA), keyboard operation of the regimen radiogroup, .ics download, schedule hand-off.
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
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);

async function axe(page, label) {
  // content scrolled beneath the shell's fixed mobile tab bar is reported as an obscured target; test from the top
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(axeSource);
  const res = await page.evaluate(async (tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), AXE_TAGS);
  checks += 1;
  for (const v of res.violations) fail(`${label}: axe ${v.id} (${v.impact}) — ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + (n.html || '').slice(0, 140)).join(' | ')}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/* ───────── form helpers ───────── */
const panel = (page) => page.locator('.tab-panel:not([hidden])');
const field = (page, label) => panel(page).locator('.field', { has: page.locator('label.field-label', { hasText: label }) }).first();
const fill = (page, label, v) => field(page, label).locator('input').first().fill(String(v));
const choice = (page, text) => panel(page).locator('label.choice', { hasText: text }).first().click();
const seg = (page, text) => panel(page).locator('label.seg', { hasText: text }).first().click();
const sw = (page, text) => panel(page).locator('label.toggle', { hasText: text }).first().click();
const select = (page, label, value) => field(page, label).locator('select').selectOption(value);
const settled = (page) => page.waitForTimeout(450);

async function fresh(page) {
  await page.goto(`${origin}/index.html#/`);
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* ignore */ } });
  await page.reload(); // fresh in-memory stores (hash navigation alone keeps the old document alive)
  await page.waitForSelector('#view h1');
  await page.goto(`${origin}/index.html#/ltbi`);
  await page.waitForSelector('.lt .lt-compare-card');
}

const DST_LABEL = { susceptible: '全敏感', unknown: '未知/尚無藥敏', inh_r: '單一 INH 抗藥', rmp_r: '單一 RMP 抗藥', mdr: 'MDR-TB（FQ 敏感）', mdr_fq_r: 'MDR-TB 且 FQ 抗藥' };

/** 依情境填表；回傳送進引擎的同一組輸入。 */
async function setup(page, s) {
  if (s.ageMonths != null) { await seg(page, '以月齡計'); await fill(page, '月齡', s.ageMonths); } else await fill(page, '年齡', s.ageYears);
  if (s.weightKg != null) await fill(page, '體重', s.weightKg);
  if (s.sex === 'F') await seg(page, '女');
  if (s.pregnant) await sw(page, '懷孕中');
  if (s.hiv) { await sw(page, 'HIV 感染'); await select(page, '抗病毒治療', s.art); }
  if (s.indexDst) await choice(page, DST_LABEL[s.indexDst]);
  if (s.excluded) { await choice(page, '已排除活動性結核病'); await choice(page, '最近 1 個月內胸部'); }
  await settled(page);
  const patient = { weightKg: s.weightKg ?? null, sex: s.sex, pregnant: !!s.pregnant, breastfeeding: false, renal: 'normal',
    hiv: { positive: !!s.hiv, art: s.hiv ? s.art : 'none' }, conditions: { chronicLiverDisease: false, alcoholism: false } };
  if (s.ageMonths != null) patient.ageMonths = s.ageMonths; else patient.ageYears = s.ageYears;
  const ctx = { indexDst: s.indexDst || 'unknown', activeTbExcluded: !!s.excluded, cxrWithinMonth: !!s.excluded, interactingDrugs: false, tnfBlocker: false, hivPoorControl: false, fqAlternative: false };
  return E.recommendLtbi(patient, ctx);
}

/** DOM 與引擎結果逐項比較。 */
async function compareWithEngine(page, rec, label) {
  const elig = rec.regimens.filter((r) => r.eligible); const inel = rec.regimens.filter((r) => !r.eligible);
  const domElig = await page.locator('.lt-rg .lt-card').evaluateAll((els) => els.map((e) => e.dataset.regimen));
  const domInel = await page.locator('.lt-card.is-inelig').evaluateAll((els) => els.map((e) => e.dataset.regimen));
  eq(domElig, elig.map((r) => r.id), `${label}: eligible regimens`);
  eq(domInel, inel.map((r) => r.id), `${label}: ineligible regimens`);
  ok(await page.locator('.lt-card.is-inelig input').count() === 0, `${label}: ineligible cards must not be selectable`);
  ok(await page.locator('.lt-card.is-inelig [data-dose-mg]').count() === 0, `${label}: ineligible cards must show no doses`);
  for (const r of inel) {
    const txt = await page.locator(`.lt-card.is-inelig[data-regimen="${r.id}"]`).innerText();
    for (const reason of r.reasons) ok(txt.includes(reason), `${label}: ${r.id} shows reason “${reason}”`);
  }
  for (const r of elig) {
    const card = page.locator(`.lt-rg .lt-card[data-regimen="${r.id}"]`);
    const doses = await card.locator('li[data-drug]').evaluateAll((els) => els.map((e) => [e.dataset.drug, Number(e.dataset.doseMg), e.innerText]));
    const expected = [...r.drugs, ...(r.altDrug ? [r.altDrug] : [])];
    eq(doses.map(([d, mg]) => [d, mg]), expected.map((d) => [d.drug, d.doseMg]), `${label}: ${r.id} card doses`);
    expected.forEach((d, i) => {
      ok(doses[i] && doses[i][2].includes(`${d.doseMg.toLocaleString('zh-TW')} mg`), `${label}: ${r.id} card shows ${d.drug} ${d.doseMg} mg`);
      for (const t of d.tablets || []) ok(doses[i] && doses[i][2].includes(`${t.strengthMg} mg × ${t.count} 顆`), `${label}: ${r.id} ${d.drug} tablet count ${t.strengthMg}×${t.count}`);
    });
    const fdc = await card.locator('[data-fdc]').evaluateAll((els) => els.map((e) => Number(e.dataset.fdc)));
    eq(fdc, r.fdc && r.fdc.tablets ? [r.fdc.tablets] : [], `${label}: ${r.id} HP-FDC tablets`);
    const meta = await card.locator('.lt-card-meta').innerText();
    ok(meta.includes(`${r.months} 個月`) && meta.includes(`${r.deadlineDays} 天內`) && meta.includes(r.dot === 'required' ? '必須都治' : '鼓勵都治'), `${label}: ${r.id} duration/deadline/DOT`);
    ok((await card.locator('.lt-card-name').innerText()).includes(`共 ${r.doses} 劑`), `${label}: ${r.id} total doses`);
  }
}

async function checkRx(page, rec, id, label) {
  const r = rec.regimens.find((x) => x.id === id);
  await page.locator(`.lt-rx .lt-rx-title`).filter({ hasText: id }).first().waitFor({ timeout: 3000 }).catch(() => {});
  ok((await page.locator('.lt-rx .lt-rx-title').innerText()).startsWith(id), `${label}: prescription shows ${id}`);
  const pills = await page.locator('.lt-rx .lt-dose[data-drug]').evaluateAll((els) => els.map((e) => ({ drug: e.dataset.drug, mg: e.dataset.doseMg ? Number(e.dataset.doseMg) : null, tablets: e.dataset.tablets ? Number(e.dataset.tablets) : null, amount: e.querySelector('.dose-amount')?.textContent || '', tabs: e.querySelector('.dose-tabs')?.textContent || '' })));
  const expect = [];
  if (r.fdc && r.fdc.tablets) expect.push({ drug: 'HP-FDC', mg: null, tablets: r.fdc.tablets });
  r.drugs.forEach((d) => expect.push({ drug: d.drug, mg: d.doseMg, tablets: null, d }));
  if (r.altDrug) expect.push({ drug: r.altDrug.drug, mg: r.altDrug.doseMg, tablets: null, d: r.altDrug });
  eq(pills.map((p) => [p.drug, p.mg, p.tablets]), expect.map((p) => [p.drug, p.mg, p.tablets]), `${label}: ${id} DosePills`);
  pills.forEach((p, i) => {
    const e = expect[i]; if (!e) return;
    if (e.d) {
      ok(p.amount.replace(/\s/g, '').startsWith(e.d.doseMg.toLocaleString('zh-TW')), `${label}: ${id} ${e.drug} DosePill amount ${e.d.doseMg}`);
      for (const t of e.d.tablets || []) ok(p.tabs.includes(t.label), `${label}: ${id} ${e.drug} DosePill tablets “${t.label}”`);
      if (!e.d.tablets || !e.d.tablets.length) ok(p.tabs.includes('需個別調配'), `${label}: ${id} ${e.drug} no tablets → individualize note`);
    } else ok(p.amount.replace(/\s/g, '').startsWith(String(e.tablets)) && p.amount.includes('顆'), `${label}: ${id} HP-FDC pill shows ${e.tablets} 顆`);
  });
  const facts = await page.locator('.lt-rx .lt-facts').first().innerText();
  ok(facts.includes(`${r.doses} 劑`) && facts.includes(`${r.months} 個月`), `${label}: ${id} facts doses/months`);
  ok(await page.locator('.lt-rx details.trace a.rule-link').count() === rec.trace.length, `${label}: DecisionTrace lists every rule (${rec.trace.length})`);
  ok(await page.locator('.lt-rx .lt-disclaimer').count() > 0, `${label}: disclaimer near result`);
}

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

const SCENARIOS = [
  { id: 'adult', label: '成人 62 kg 接觸者', s: { ageYears: 40, weightKg: 62, indexDst: 'susceptible', excluded: true }, select: '4R' },
  { id: 'child8', label: '8 歲 24 kg', s: { ageYears: 8, weightKg: 24, excluded: true } },
  { id: 'infant18m', label: '18 個月 11 kg', s: { ageMonths: 18, weightKg: 11, excluded: true } },
  { id: 'pregnant', label: '孕婦', s: { ageYears: 30, weightKg: 55, sex: 'F', pregnant: true, excluded: true } },
  { id: 'hiv-pi', label: 'HIV 使用 PI', s: { ageYears: 35, weightKg: 60, hiv: true, art: 'pi_or_cobi', excluded: true } },
  { id: 'inh-r', label: '指標 INH 抗藥', s: { ageYears: 45, weightKg: 70, indexDst: 'inh_r', excluded: true } },
  { id: 'rmp-r', label: '指標 RMP 抗藥', s: { ageYears: 45, weightKg: 70, indexDst: 'rmp_r' } },
  { id: 'mdr', label: '指標 MDR-TB', s: { ageYears: 28, weightKg: 58, indexDst: 'mdr', excluded: true } },
];

for (const vp of [{ name: 'mobile', width: 360, height: 780 }, { name: 'desktop', width: 1280, height: 900 }]) {
  for (const scheme of ['light', 'dark']) {
    const tag = `${vp.name}/${scheme}`;
    console.log(`▸ ${tag}`);
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW', acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    const shot = async (name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `ltbi-${name}-${vp.name}-${scheme}.png`), fullPage: true }); };
    const common = async (label) => {
      ok(errors.length === 0, `${label}: console/page errors → ${errors.join(' ; ')}`); errors.length = 0;
      const o = await overflow(page); ok(o <= 0, `${label}: horizontal overflow ${o}px`);
      await axe(page, label);
    };

    /* empty state */
    await fresh(page);
    ok(await page.locator('.lt-waiting').count() > 0, `${tag}: waiting notice before input`);
    ok(await page.locator('[data-dose-mg]').count() === 0, `${tag}: no doses before input`);

    /* ok:false → errors, no doses */
    await fill(page, '年齡', 40); await settled(page);
    const bad = E.recommendLtbi({ ageYears: 40 }, {});
    ok(!bad.ok, 'engine rejects missing weight');
    ok((await page.locator('.lt-compare-card').innerText()).includes(bad.errors[0].message), `${tag}: engine error shown (missing weight)`);
    ok(await page.locator('[data-dose-mg], .lt-dose').count() === 0, `${tag}: ok:false shows NO doses`);
    await common(`${tag} missing weight`);

    for (const sc of SCENARIOS) {
      const label = `${tag} ${sc.label}`;
      await fresh(page);
      const rec = await setup(page, sc.s);
      ok(rec.ok, `${label}: engine ok`);
      await compareWithEngine(page, rec, label);
      const elig = rec.regimens.filter((r) => r.eligible);
      const def = rec.recommendedIds[0] || elig[0]?.id;
      if (def) await checkRx(page, rec, def, label);
      if (sc.select) {
        await page.locator(`.lt-rg .lt-card[data-regimen="${sc.select}"] label`).click(); await settled(page);
        await checkRx(page, rec, sc.select, `${label} (selected)`);
      }
      const dangerCodes = rec.alerts.filter((a) => a.level === 'danger').map((a) => a.code);
      const shown = await page.locator('.lt-status .alert[data-code]').evaluateAll((els) => els.map((e) => e.dataset.code));
      for (const c of rec.alerts.map((a) => a.code)) ok(shown.includes(c), `${label}: alert ${c} shown`);
      if (dangerCodes.includes('EXCLUDE_ACTIVE_TB')) ok((await page.locator('.lt-rx').innerText()).includes('尚未確認排除活動性結核病'), `${label}: rx flags active TB not excluded`);
      if (sc.s.indexDst === 'mdr') {
        ok((await page.locator('.lt-status .lt-verdict').innerText()).includes('轉介 TMTC'), `${label}: conspicuous TMTC referral`);
        ok((await page.locator('.lt-rx').innerText()).includes('限 TMTC'), `${label}: rx shows TMTC-only badge`);
      }
      await common(label);
      if (['adult', 'mdr', 'infant18m', 'hiv-pi'].includes(sc.id)) await shot(sc.id);
    }

    /* keyboard: radiogroup with arrow keys; ineligible never focusable */
    await fresh(page);
    const recK = await setup(page, { ageYears: 40, weightKg: 62, excluded: true });
    const ids = recK.regimens.filter((r) => r.eligible).map((r) => r.id);
    await page.locator('.lt-rg input[type=radio]:checked').focus();
    await page.keyboard.press('ArrowDown'); await settled(page);
    const now = await page.locator('.lt-rg input[type=radio]:checked').getAttribute('value');
    eq(now, ids[1], `${tag}: ArrowDown moves selection to next eligible regimen`);
    ok((await page.locator('.lt-rx .lt-rx-title').innerText()).startsWith(ids[1]), `${tag}: prescription follows keyboard selection`);
    ok(await page.locator('.lt-rg[role], fieldset.lt-rg').count() === 1, `${tag}: regimen radiogroup is a fieldset`);

    /* .ics download (discreet by default) */
    await page.locator('.lt-rg .lt-card[data-regimen="3HP"] label').click(); await settled(page);
    await fill(page, '預計開始治療日', '2026-12-01'); await settled(page);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下載 .ics 行事曆檔' }).click()]);
    const ics = await readFile(await dl.path(), 'utf8');
    const parsed = E.parseIcs(ics);
    const evs = parsed.events || parsed;
    ok(/SUMMARY:服藥提醒/.test(ics) && !/3HP|isoniazid|結核/.test(ics.replace(/PRODID:.*\r\n/, '')), `${tag}: discreet .ics hides disease and drug names`);
    const expectSched = E.buildSchedule({ startDate: '2026-12-01', phases: E.phasesFromLtbi('3HP') });
    const occ = Array.isArray(evs) && evs[0] ? E.expandEventDates(evs[0]) : [];
    eq(Array.isArray(occ) ? occ.length : (occ.dates || []).length, expectSched.phases[0].doseDates.length, `${tag}: .ics has one reminder per dose`);

    /* 排入行事曆 → appState + #/schedule */
    await page.getByRole('button', { name: '排入行事曆' }).click();
    await page.waitForFunction(() => location.hash.startsWith('#/schedule'));
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'));
    ok(st.schedule && st.schedule.regimenId === '3HP' && st.schedule.startDate === '2026-12-01' && st.schedule.phases?.[0]?.doses === 12, `${tag}: schedule hand-off stored in appState`);
    ok(!JSON.stringify(st).match(/姓名|身分證|name":"[^"]*[A-Z]\d{9}/), `${tag}: no personal identifiers stored`);
    errors.length = 0;

    /* 中斷與接續：3HP 中斷後已無法於期限內完成 */
    await page.goto(`${origin}/index.html#/ltbi`); await page.waitForSelector('.lt');
    await page.getByRole('tab', { name: '中斷與接續' }).click();
    await select(page, '處方', '3HP');
    await fill(page, '開始治療日', '2026-08-01');
    await fill(page, '已服劑次', 6);
    await fill(page, '最後服藥日', '2026-09-05');
    await fill(page, '預計接續日', '2026-12-01');
    await settled(page);
    const rs = E.ltbiResume({ regimenId: '3HP', startDate: '2026-08-01', dosesTaken: 6, lastDoseDate: '2026-09-05', resumeDate: '2026-12-01' });
    const outR = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(rs.action === 'restart' && outR.includes(rs.actionLabel), `${tag}: resume shows “${rs.actionLabel}”`);
    ok(outR.includes(`${rs.remainingDoses} 劑`) && outR.includes('2026/11/28'), `${tag}: resume shows remaining doses and deadline`);
    ok(rs.needCxr && outR.includes('胸部 X 光'), `${tag}: resume requires CXR re-evaluation`);
    ok((await panel(page).locator('.lt-strip').first().getAttribute('aria-label')).includes(`已服 ${rs.dosesTaken} 劑、剩餘 ${rs.remainingDoses} 劑`), `${tag}: dose strip text alternative`);
    ok(outR.includes(fmtDate(rs.restart.deadlineDate)), `${tag}: restart deadline shown`);
    await common(`${tag} resume`);
    await shot('resume');
    /* 由中斷開始日推算 */
    await seg(page, '由中斷開始日推算');
    await fill(page, '中斷開始日', '2026-09-08'); await settled(page);
    const sch = E.buildSchedule({ startDate: '2026-08-01', phases: E.phasesFromLtbi('3HP') }).phases[0].doseDates.filter((d) => d < '2026-09-08');
    ok((await panel(page).locator('.lt-derived').innerText()).includes(`${sch.length} 劑`), `${tag}: derived doses from interruption date (${sch.length})`);
    await common(`${tag} resume (gap mode)`);

    /* 轉換處方 9H → 4R（病人條件沿用：成人 62 kg） */
    await page.getByRole('tab', { name: '轉換處方' }).click();
    await select(page, '原處方', '9H'); await fill(page, '原處方已服劑次', 90); await select(page, '新處方', '4R'); await settled(page);
    const swr = E.ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '4R' });
    const outS = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(outS.includes(`需再服 ${swr.remainingDoses} 劑`) && outS.includes(`${swr.remainingDoses} / ${swr.toTotalDoses} 劑`), `${tag}: switch 9H→4R remaining ${swr.remainingDoses}`);
    const rmp = E.recommendLtbi({ ageYears: 40, weightKg: 62, sex: undefined, pregnant: false, breastfeeding: false, renal: 'normal', hiv: { positive: false, art: 'none' }, conditions: {} }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }).regimens.find((r) => r.id === '4R').drugs[0];
    eq(await panel(page).locator('.lt-dose[data-drug]').evaluateAll((els) => els.map((e) => [e.dataset.drug, Number(e.dataset.doseMg)])), [[rmp.drug, rmp.doseMg]], `${tag}: switch shows 4R dose from engine`);
    /* tbTreatmentEquivalent */
    await choice(page, '含 RMP + PZA'); await fill(page, '已治療月數', 2); await settled(page);
    const eqr = E.tbTreatmentEquivalent({ combination: 'RZ', months: 2 });
    ok(eqr.equivalent && (await page.locator('.lt-equiv-card').innerText()).includes('等同已完成 LTBI 治療'), `${tag}: TB-treatment equivalence`);
    await common(`${tag} switch`);
    await shot('switch');
    await context.close();
  }
}

function fmtDate(iso) { const [y, m, d] = iso.split('-'); return `${y}/${m}/${d}`; }

await browser.close();
server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
