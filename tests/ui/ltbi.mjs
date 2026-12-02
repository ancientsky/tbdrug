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

/** 結果區域內（含圖例與徽章）不得有任何成功樣式；kit DosePill 之 mg/kg 量尺徽章（.dose）由 kit 產生，不在此檢查 */
async function noSuccess(page, scope, label) {
  const hits = await page.locator(scope).evaluateAll((roots) => roots.flatMap((r) => [...r.querySelectorAll('.tone-success, .level-success, .lt-check.is-ok')]
    .filter((e) => !e.closest('.dose') && e.offsetParent !== null).map((e) => `${e.className}:${e.textContent.trim().slice(0, 24)}`)));
  ok(hits.length === 0, `${label}: nothing in success style in the result region → ${hits.join(' | ')}`);
}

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
  if (s.renal) await select(page, '腎功能', s.renal);
  for (const k of s.comed || []) await choice(page, (E.comedications({ conditions: { [k]: true } }, {})[0] || {}).label);
  if (s.indexDst) await choice(page, DST_LABEL[s.indexDst]);
  if (s.excluded) { await choice(page, '已排除活動性結核病'); await choice(page, '最近 1 個月內胸部'); }
  await settled(page);
  const patient = { weightKg: s.weightKg ?? null, sex: s.sex, pregnant: !!s.pregnant, breastfeeding: false, renal: s.renal || 'normal',
    hiv: { positive: !!s.hiv, art: s.hiv ? s.art : 'none' },
    conditions: { chronicLiverDisease: false, alcoholism: false, ...Object.fromEntries(['anticoagulant', 'transplant', 'epilepsy', 'methadone'].map((k) => [k, (s.comed || []).includes(k)])) } };
  if (s.ageMonths != null) patient.ageMonths = s.ageMonths; else patient.ageYears = s.ageYears;
  const ctx = { indexDst: s.indexDst || 'unknown', activeTbExcluded: !!s.excluded, cxrWithinMonth: !!s.excluded, interactingDrugs: false, tnfBlocker: false, hivPoorControl: false, fqAlternative: false };
  const rec = E.recommendLtbi(patient, ctx);
  lastSetup = { patient, ctx };
  return rec;
}
let lastSetup = null;

/** DOM 與引擎結果逐項比較。 */
async function compareWithEngine(page, rec, label) {
  const elig = rec.regimens.filter((r) => r.eligible); const inel = rec.regimens.filter((r) => !r.eligible && !r.pending);
  const pend = rec.regimens.filter((r) => !r.eligible && r.pending);
  const domPend = await page.locator('.lt-card.is-pending').evaluateAll((els) => els.map((e) => e.dataset.regimen));
  eq(domPend, pend.map((r) => r.id), `${label}: pending (待指定抗病毒藥物) regimens`);
  if (pend.length) {
    const sec = page.locator('.lt-pending');
    ok((await sec.innerText()).includes('待指定抗病毒藥物') && await sec.getByRole('button', { name: '前往「抗病毒治療（ART）」欄位' }).count() === 1
      && await sec.locator('input, [data-dose-mg]').count() === 0, `${label}: pending group with ART-field button, no doses, not selectable`);
    for (const r of pend) ok(r.drugs.length === 0 && r.pendingPrecondition?.kind === 'art_agent_specified' && (await page.locator(`.lt-card.is-pending[data-regimen="${r.id}"]`).innerText()).includes(r.reasons[0].slice(0, 10)), `${label}: ${r.id} pending shows engine reason`);
  }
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
    const fdc = await card.locator('[data-fdc]').evaluateAll((els) => els.map((e) => [e.dataset.product, Number(e.dataset.fdc)]));
    eq(fdc, r.fdc && r.fdc.tablets ? [[r.fdc.product, r.fdc.tablets]] : [], `${label}: ${r.id} fixed-dose combination tablets`);
    expected.forEach((d, i) => { if (!d.tablets || !d.tablets.length) ok(doses[i] && doses[i][2].includes('調劑'), `${label}: ${r.id} ${d.drug} without tablets says compounding/individual`); });
    const badges = await card.locator('.lt-card-badges').innerText();
    ok(!r.needsArtSpecification || badges.includes('需指定 ART'), `${label}: ${r.id} flags ART specification`);
    ok(!r.individualize || badges.includes('劑量需個別化'), `${label}: ${r.id} flags individualize`);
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
  const fdcE = r.fdc && r.fdc.tablets ? { drug: r.fdc.product, mg: null, tablets: r.fdc.tablets } : null;
  if (fdcE && r.fdc.product === 'HP-FDC') expect.push(fdcE);
  r.drugs.forEach((d) => expect.push({ drug: d.drug, mg: d.doseMg, tablets: null, d }));
  if (fdcE && r.fdc.product !== 'HP-FDC') expect.push(fdcE);
  if (r.altDrug) expect.push({ drug: r.altDrug.drug, mg: r.altDrug.doseMg, tablets: null, d: r.altDrug });
  eq(pills.map((p) => [p.drug, p.mg, p.tablets]), expect.map((p) => [p.drug, p.mg, p.tablets]), `${label}: ${id} DosePills`);
  pills.forEach((p, i) => {
    const e = expect[i]; if (!e) return;
    if (e.d) {
      ok(p.amount.replace(/\s/g, '').startsWith(e.d.doseMg.toLocaleString('zh-TW')), `${label}: ${id} ${e.drug} DosePill amount ${e.d.doseMg}`);
      for (const t of e.d.tablets || []) ok(p.tabs.includes(t.label), `${label}: ${id} ${e.drug} DosePill tablets “${t.label}”`);
      if (!e.d.tablets || !e.d.tablets.length) ok(p.tabs.includes('調劑'), `${label}: ${id} ${e.drug} no tablets → compounding note`);
    } else ok(p.amount.replace(/\s/g, '').startsWith(String(e.tablets)) && p.amount.includes('顆'), `${label}: ${id} ${e.drug} pill shows ${e.tablets} 顆`);
  });
  const facts = await page.locator('.lt-rx .lt-facts').first().innerText();
  ok(facts.includes(`${r.doses} 劑`) && facts.includes(`${r.months} 個月`), `${label}: ${id} facts doses/months`);
  ok(await page.locator('.lt-rx details.trace a.rule-link').count() === rec.trace.length, `${label}: DecisionTrace lists every rule (${rec.trace.length})`);
  ok(await page.locator('.lt-rx .lt-disclaimer').count() > 0, `${label}: disclaimer near result`);
  // 劑量列警示放在該劑量旁
  const lineCodes = await page.locator('.lt-rx .lt-dose .alert[data-code]').evaluateAll((els) => els.map((e) => e.dataset.code));
  for (const d of [...r.drugs, ...(r.altDrug ? [r.altDrug] : [])]) for (const a of d.alerts || []) ok(lineCodes.includes(a.code), `${label}: ${id} dose-line alert ${a.code} next to ${d.drug}`);
  // 排程／匯出守門（引擎 phasesFromLtbiRecommendation）
  const btns = async () => [await page.locator('.lt-rx button', { hasText: '排入行事曆' }).count(), await page.locator('.lt-rx button', { hasText: '下載 .ics' }).count()];
  const gate0 = E.phasesFromLtbiRecommendation(rec, id, {});
  if (rec.alerts.some((a) => a.level === 'danger') || !gate0.ok) await noSuccess(page, '.lt-status, .lt-compare-host, .lt-rx', `${label}: ${id} (danger/refused)`);
  const boxes = page.locator('.lt-rx .lt-ack input[type=checkbox]');
  if (gate0.ok) { eq(await btns(), [1, 1], `${label}: ${id} gate passes → schedule and .ics offered`); ok(await boxes.count() === 0, `${label}: ${id} no acknowledgement needed`); return; }
  const code = gate0.errors[0].code;
  eq(await btns(), [0, 0], `${label}: ${id} gate ${code} → no schedule/.ics`);
  ok((await page.locator('.lt-rx .lt-gated').innerText()).includes(gate0.errors[0].message.slice(0, 18)), `${label}: ${id} engine reason shown (${code})`);
  if (code === 'ACTIVE_TB_NOT_EXCLUDED') { ok(await boxes.count() === 0, `${label}: active TB not excluded cannot be acknowledged away`); return; }
  if (code !== 'DANGER_ALERT_UNACKNOWLEDGED') return;
  const codes = await boxes.evaluateAll((els) => els.map((e) => [e.dataset.code, e.checked]));
  eq(codes.map((c) => c[0]), gate0.requiresAcknowledgement, `${label}: ${id} one checkbox per alert to acknowledge`);
  ok(codes.every((c) => !c[1]), `${label}: ${id} acknowledgement checkboxes not pre-ticked`);
  for (let i = 0; i < codes.length; i += 1) {
    await boxes.nth(i).check();
    if (i < codes.length - 1) eq((await btns())[0], 0, `${label}: ${id} still gated until every item is acknowledged`);
  }
  const gate1 = E.phasesFromLtbiRecommendation(rec, id, { acknowledgedAlerts: codes.map((c) => c[0]) });
  ok(gate1.ok, `engine: ${label} ${id} passes gate after acknowledgement`);
  eq(await btns(), [1, 1], `${label}: ${id} acknowledged → schedule and .ics offered`);
}

async function checkFlags(page, rec, s, label) {
  const st = await page.locator('.lt-status').innerText();
  if (rec.referral) ok(st.includes('需轉介 TMTC'), `${label}: referral banner`);
  else if (rec.expertConsult) ok(st.includes('需與專家討論'), `${label}: expert-consult banner`);
  else ok(!st.includes('需轉介 TMTC') && !st.includes('需與專家討論'), `${label}: no referral/consult banner when engine sets none`);
  if (rec.individualize) ok(st.includes('劑量需個別化'), `${label}: individualize banner`);
  if (s.hiv && s.art !== 'none') {
    const rows = await page.locator('.lt-art table tbody tr').evaluateAll((els) => els.map((e) => e.innerText));
    eq(rows.length, 3, `${label}: ART × rifamycin table rows`);
    [['hp3', 0], ['hp1', 1], ['rmp', 2]].forEach(([k, i]) => { const n = E.artRifamycin(s.art, k).note; ok(!n || (rows[i] || '').includes(n.slice(0, 12)), `${label}: ART table ${k} note from engine`); });
  }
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
  { id: 'infant-mdr', label: '8 個月 6 kg MDR 接觸者', s: { ageMonths: 8, weightKg: 6, indexDst: 'mdr', excluded: true }, select: '6FQ' },
  { id: 'child-mdr', label: '6 歲 20 kg MDR 接觸者', s: { ageYears: 6, weightKg: 20, indexDst: 'mdr', excluded: true } },
  { id: 'hiv-rpv', label: 'HIV 使用 rilpivirine', s: { ageYears: 35, weightKg: 60, hiv: true, art: 'rpv', excluded: true } },
  { id: 'hiv-bic', label: 'HIV 使用 bictegravir', s: { ageYears: 35, weightKg: 60, hiv: true, art: 'bic', excluded: true }, select: '1HP' },
  { id: 'hiv-insti', label: 'HIV 只填 ART 類別', s: { ageYears: 35, weightKg: 60, hiv: true, art: 'insti', excluded: true }, select: '3HP' },
  { id: 'preg-mdr', label: '孕婦 MDR 接觸者', s: { ageYears: 30, weightKg: 55, sex: 'F', pregnant: true, indexDst: 'mdr', excluded: true } },
  { id: 'renal-mdr', label: '成人 CCr<30 MDR 接觸者', s: { ageYears: 50, weightKg: 62, indexDst: 'mdr', renal: 'ccr_lt30', excluded: true } },
  { id: 'anticoag', label: '成人併用抗凝血劑', s: { ageYears: 60, weightKg: 70, comed: ['anticoagulant'], excluded: true }, select: '3HP' },
  { id: 'methadone', label: '成人使用 methadone', s: { ageYears: 38, weightKg: 58, comed: ['methadone'], excluded: true }, select: '4R' },
  { id: 'child-3hr', label: '8 歲 24 kg 選 3HR（RH 可溶錠、調劑）', s: { ageYears: 8, weightKg: 24, excluded: true }, select: '3HR' },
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
      await checkFlags(page, rec, sc.s, label);
      if ((rec.limitations || []).length) ok((await page.locator('.lt-rx .lt-limits').innerText()).includes(rec.limitations[0].slice(0, 10)), `${label}: recommendation limitations shown`);
      if (sc.select && rec.regimens.find((r) => r.id === sc.select)?.eligible) {
        await page.locator(`.lt-rg .lt-card[data-regimen="${sc.select}"] label`).click(); await settled(page);
        await checkRx(page, rec, sc.select, `${label} (selected)`);
      } else if (sc.select) {
        ok(await page.locator(`.lt-card.is-inelig[data-regimen="${sc.select}"], .lt-card.is-pending[data-regimen="${sc.select}"]`).count() === 1 && await page.locator(`.lt-card[data-regimen="${sc.select}"] input`).count() === 0, `${label}: ${sc.select} not selectable (engine marks it ineligible/pending)`);
      }
      const dangerCodes = rec.alerts.filter((a) => a.level === 'danger').map((a) => a.code);
      const shown = await page.locator('.lt-status .alert[data-code]').evaluateAll((els) => els.map((e) => e.dataset.code));
      for (const c of rec.alerts.map((a) => a.code)) ok(shown.includes(c), `${label}: alert ${c} shown`);
      if (dangerCodes.includes('EXCLUDE_ACTIVE_TB')) ok((await page.locator('.lt-rx').innerText()).includes('尚未確認排除活動性結核病'), `${label}: rx flags active TB not excluded`);
      if (sc.s.indexDst === 'mdr') {
        ok((await page.locator('.lt-status').innerText()).includes('轉介 TMTC'), `${label}: conspicuous TMTC referral`);
        ok((await page.locator('.lt-rx').innerText()).includes('限 TMTC'), `${label}: rx shows TMTC-only badge`);
      }
      await common(label);
      if (sc.s.hiv && sc.s.art === 'insti') ok((await page.locator('.lt-status .alert[data-code="LTBI_ART_UNSPECIFIED"]').count()) === 1, `${label}: category-only ART → LTBI_ART_UNSPECIFIED`);
      if (sc.id === 'renal-mdr') {
        const fq = rec.regimens.find((r) => r.id === '9FQ');
        ok(fq.drugs[0].drug === 'MFX' && !fq.individualize && fq.altDrug.drug === 'LFX' && fq.altDrug.individualize, 'engine: CCr<30 → MFX primary, LFX individualize');
        const rxT = await page.locator('.lt-rx').innerText();
        const g = E.phasesFromLtbiRecommendation(rec, '9FQ', { acknowledgedAlerts: E.phasesFromLtbiRecommendation(rec, '9FQ', {}).requiresAcknowledgement });
        ok(rxT.includes('僅供參考') && g.ok && g[0].drugs.map((d) => d.drug).join() === 'MFX' && (await page.locator('.lt-rx button', { hasText: '排入行事曆' }).count()) === 1, `${label}: MFX prescribable (schedulable after acknowledgement), LFX shown as reference only`);
      }
      if (sc.s.comed) {
        const rif = rec.regimens.filter((r) => r.eligible && ['3HP', '1HP', '3HR', '4R'].includes(r.id));
        ok(rif.length > 0 && rif.every((r) => r.comedicationCaution && !r.preferred) && !rec.recommendedIds.some((x) => ['3HP', '1HP', '3HR', '4R'].includes(x)), `engine: ${label} rifamycin regimens flagged, not preferred`);
        for (const r of rif) {
          const b = await page.locator(`.lt-rg .lt-card[data-regimen="${r.id}"] .lt-card-badges`).innerText();
          ok(b.includes('併用藥物需評估') && !b.includes('建議'), `${label}: ${r.id} card flagged, not preferred`);
        }
        ok((await page.locator('.lt-status .alert[data-code="LTBI_COMEDICATION"]').count()) === 1, `${label}: LTBI_COMEDICATION shown`);
        const gx = E.phasesFromLtbiRecommendation(rec, sc.select, {});
        ok(!gx.ok && gx.requiresAcknowledgement.includes('COMEDICATION_REVIEW_REQUIRED'), `engine: ${label} ${sc.select} needs COMEDICATION_REVIEW_REQUIRED`);
      }
      if (sc.s.pregnant && sc.s.indexDst === 'mdr') ok((await page.locator('.lt-status .alert[data-code="LTBI_FQ_PREG"]').count()) === 1 && (await page.locator('.lt-rx').innerText()).includes('懷孕'), `${label}: FQ pregnancy caution`);
      if (['adult', 'mdr', 'infant18m', 'hiv-pi', 'infant-mdr', 'hiv-insti', 'renal-mdr', 'child-3hr', 'hiv-bic'].includes(sc.id)) await shot(sc.id);
    }

    /* keyboard: radiogroup with arrow keys; ineligible never focusable */
    await fresh(page);
    const recK = await setup(page, { ageYears: 40, weightKg: 62, excluded: true });
    const switchPatient = lastSetup;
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
    ok(/SUMMARY:服藥提醒/.test(ics) && !/3HP|LTBI|isoniazid|結核|tbdrug/i.test(ics), `${tag}: discreet .ics hides disease, drug and tool names`);
    ok(/SUMMARY:回診\/檢查提醒/.test(ics), `${tag}: .ics includes LTBI follow-up reminders`);
    ok(!/mg|isoniazid|rifapentine/i.test(ics), `${tag}: discreet .ics contains no drug or dose text`);
    const expectSched = E.buildSchedule({ startDate: '2026-12-01', phases: E.phasesFromLtbi('3HP'), ltbiManual: true });
    const occ = Array.isArray(evs) && evs[0] ? E.expandEventDates(evs[0]) : [];
    eq(Array.isArray(occ) ? occ.length : (occ.dates || []).length, expectSched.phases[0].doseDates.length, `${tag}: .ics has one reminder per dose`);

    /* 非隱私模式：劑量文字與引擎相同 */
    await sw(page, '隱私標題');
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下載 .ics 行事曆檔' }).click()]);
    const ics2 = await readFile(await dl2.path(), 'utf8');
    const gK = E.phasesFromLtbiRecommendation(recK, '3HP', {});
    const engEv = E.scheduleToEvents(E.buildSchedule({ startDate: '2026-12-01', phases: [...gK] }), { time: '08:00', discreet: false, title: 'LTBI 用藥提醒' }).events[0];
    const got = (E.parseIcs(ics2).events || E.parseIcs(ics2))[0];
    ok(gK.ok && !!engEv.description && got && got.description === engEv.description && /isoniazid 每次 900 mg/.test(got.description), `${tag}: non-discreet .ics dose text equals engine (“${(got?.description || '').slice(0, 40)}”)`);
    await sw(page, '隱私標題');
    /* 排入行事曆 → appState + #/schedule */
    await page.getByRole('button', { name: '排入行事曆' }).click();
    await page.waitForFunction(() => location.hash.startsWith('#/schedule'));
    const st = await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}'));
    ok(st.schedule && st.schedule.source === 'ltbi' && st.schedule.regimenId === '3HP' && st.schedule.startDate === '2026-12-01' && st.schedule.ltbiStartDate === '2026-12-01' && st.schedule.phases?.[0]?.doses === 12 && st.schedule.phases[0].gate && st.schedule.patient?.weightKg === 62 && st.schedule.ctx?.activeTbExcluded === true && Array.isArray(st.schedule.selection?.acknowledgedAlerts), `${tag}: gated schedule hand-off (patient, ctx, selection) stored in appState`);
    const reGate = E.phasesFromLtbiRecommendation(E.recommendLtbi(st.schedule.patient, st.schedule.ctx), st.schedule.regimenId, st.schedule.selection);
    ok(reGate.ok && reGate[0].doses === 12, `${tag}: #/schedule can re-run the gate from the hand-off`);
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
    ok(rs.action === 'reevaluate_then_restart' && rs.actionAfterEvaluation === 'restart' && outR.includes(rs.actionLabel), `${tag}: resume shows “${rs.actionLabel}”`);
    const verdicts = await panel(page).locator('.lt-tool-out .lt-verdict').evaluateAll((els) => els.map((e) => e.innerText));
    ok(verdicts[0] && verdicts[0].includes('先重新評估') && verdicts[1] && verdicts[1].includes('通過再評估後'), `${tag}: re-evaluation leads; restart shown as conditional`);
    ok(outR.includes(`${rs.remainingDoses} 劑`) && outR.includes('2026/11/28'), `${tag}: resume shows remaining doses and deadline`);
    ok(rs.needCxr && outR.includes('胸部 X 光'), `${tag}: resume requires CXR re-evaluation`);
    ok((await panel(page).locator('.lt-strip').first().getAttribute('aria-label')).includes(`已服 ${rs.dosesTaken} 劑、剩餘 ${rs.remainingDoses} 劑`), `${tag}: dose strip text alternative`);
    ok(outR.includes(fmtDate(rs.restart.deadlineDate)), `${tag}: restart deadline shown`);
    ok(rs.schedulable === false && rs.blockedBy === 'REEVALUATION_AFTER_GAP_REQUIRED' && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0
      && await panel(page).locator('.lt-gated[data-code="REEVALUATION_AFTER_GAP_REQUIRED"]').count() === 1, `${tag}: gap >1 month without re-evaluation → no export, reason shown`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume 3HP gap not re-evaluated`);
    ok(await panel(page).locator('label.toggle', { hasText: '已完成中斷後之重新評估' }).locator('input').isChecked() === false
      && await field(page, '中斷後胸部 X 光日期').locator('input').inputValue() === '', `${tag}: re-evaluation inputs unticked/empty by default`);
    await common(`${tag} resume`);
    await shot('resume');
    /* 填入中斷後重新評估 → 行動恢復為 restart；仍為無效療程 → 引擎拒絕匯出 */
    await sw(page, '已完成中斷後之重新評估'); await fill(page, '中斷後胸部 X 光日期', '2026-11-20'); await settled(page);
    const rsOk = E.ltbiResume({ regimenId: '3HP', startDate: '2026-08-01', dosesTaken: 6, lastDoseDate: '2026-09-05', resumeDate: '2026-12-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-11-20', patient: switchPatient.patient, ctx: switchPatient.ctx });
    ok(rsOk.action === 'restart' && rsOk.reevaluation.satisfied, 'engine: re-evaluated → restart');
    const [dlR] = await Promise.all([page.waitForEvent('download'), panel(page).getByRole('button', { name: '匯出重啟療程提醒（.ics）' }).click()]);
    const icsR = await readFile(await dlR.path(), 'utf8');
    const gR = E.phasesFromLtbiRecommendation(E.recommendLtbi(switchPatient.patient, switchPatient.ctx), '3HP', { courseType: 'restart', dosesAlreadyTaken: 0, interruption: { lastDoseDate: '2026-09-05', resumeDate: '2026-12-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-11-20', startDate: '2026-08-01' } });
    const evRall = E.parseIcs(icsR).events || E.parseIcs(icsR);
    const nR = evRall.filter((e) => /服藥提醒/.test(e.title || e.summary || '')).reduce((n, e) => n + E.expandEventDates(e).length, 0);
    ok(gR.ok && gR[0].courseType === 'restart' && nR === 12 && evRall.some((e) => e.date === '2026-11-20'), `${tag}: re-evaluated restart → full 12-dose course exported (+ re-evaluation event on the CXR date)`);
    /* 治療前的胸部 X 光（早於最後服藥日）不可作為重新評估 */
    await fill(page, '中斷後胸部 X 光日期', '2026-07-25'); await settled(page);
    const rsPre = E.ltbiReevaluation({ lastDoseDate: '2026-09-05', resumeDate: '2026-12-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-07-25' });
    ok(!rsPre.satisfied && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0, `${tag}: pre-treatment CXR cannot satisfy re-evaluation`);
    await sw(page, '已完成中斷後之重新評估'); await fill(page, '中斷後胸部 X 光日期', '');
    ok((await panel(page).locator('.lt-check').first().innerText()).includes('仍適用'), `${tag}: resume shows regimen check from engine`);
    /* 未提供最後服藥日 → 未檢核合理性 */
    await fill(page, '最後服藥日', ''); await settled(page);
    const noLast = E.ltbiResume({ regimenId: '3HP', startDate: '2026-08-01', dosesTaken: 6, resumeDate: '2026-12-01' });
    ok(noLast.needCxr === 'unknown' && /^reevaluate_then_/.test(noLast.action) && (await panel(page).locator('.lt-tool-out').first().innerText()).includes(noLast.actionLabel) && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0, `${tag}: needCxr unknown → re-evaluation required, explained, no export`);
    ok(noLast.ok && noLast.plausibilityChecked === false && (await panel(page).locator('.alert[data-code="PLAUSIBILITY_UNCHECKED"]').count()) === 1, `${tag}: resume without last-dose date says plausibility not checked`);
    /* 已服滿但超過完治期限 */
    await fill(page, '已服劑次', 12); await fill(page, '最後服藥日', '2026-12-01'); await fill(page, '預計接續日', '2026-12-02'); await settled(page);
    const late = E.ltbiResume({ regimenId: '3HP', startDate: '2026-08-01', dosesTaken: 12, lastDoseDate: '2026-12-01', resumeDate: '2026-12-02' });
    ok(late.withinDeadline === false && (await panel(page).locator('.alert[data-code="LTBI_COMPLETED_LATE"]').count()) === 1 && (await panel(page).locator('.lt-tool-out').first().innerText()).includes('不可逕視為完治'), `${tag}: completed after deadline flagged`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume completed late`);
    /* 劑次與日期不合理 */
    await fill(page, '已服劑次', 10); await fill(page, '最後服藥日', '2026-08-20'); await settled(page);
    const imp = E.ltbiResume({ regimenId: '3HP', startDate: '2026-08-01', dosesTaken: 10, lastDoseDate: '2026-08-20', resumeDate: '2026-12-02' });
    ok(!imp.ok && (await panel(page).locator('.lt-tool-out').first().innerText()).includes(imp.errors[0].message), `${tag}: implausible doses vs dates rejected`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume implausible (ok:false)`);
    ok(await panel(page).locator('.lt-tool-out .lt-strip').count() === 0, `${tag}: no result when resume input rejected`);
    /* 由中斷開始日推算 */
    await seg(page, '由中斷開始日推算');
    await fill(page, '中斷開始日', '2026-09-08'); await settled(page);
    const sch = E.buildSchedule({ startDate: '2026-08-01', phases: E.phasesFromLtbi('3HP'), ltbiManual: true }).phases[0].doseDates.filter((d) => d < '2026-09-08');
    ok((await panel(page).locator('.lt-derived').innerText()).includes(`${sch.length} 劑`), `${tag}: derived doses from interruption date (${sch.length})`);
    await common(`${tag} resume (gap mode)`);
    /* 9H 中斷 >1 個月：未／已重新評估 → 可接續並可匯出 */
    await seg(page, '直接輸入已服劑次');
    await select(page, '處方', '9H'); await fill(page, '開始治療日', '2026-09-01'); await fill(page, '已服劑次', 20); await fill(page, '最後服藥日', '2026-09-20'); await fill(page, '預計接續日', '2026-11-01'); await settled(page);
    const r9 = E.ltbiResume({ regimenId: '9H', startDate: '2026-09-01', dosesTaken: 20, lastDoseDate: '2026-09-20', resumeDate: '2026-11-01', patient: switchPatient.patient, ctx: switchPatient.ctx });
    ok(r9.action === 'reevaluate_then_continue' && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0, `${tag}: 9H gap 42 days without re-evaluation → gated`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume 9H gap not re-evaluated`);
    ok(!(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()), `${tag}: nothing renders as success while re-evaluation is pending`);
    await sw(page, '已完成中斷後之重新評估'); await fill(page, '中斷後胸部 X 光日期', '2026-10-25'); await settled(page);
    const r9b = E.ltbiResume({ regimenId: '9H', startDate: '2026-09-01', dosesTaken: 20, lastDoseDate: '2026-09-20', resumeDate: '2026-11-01', reevaluatedAfterGap: true, reevaluationCxrDate: '2026-10-25', patient: switchPatient.patient, ctx: switchPatient.ctx });
    ok(r9b.action === 'continue' && r9b.schedulable, 'engine: 9H re-evaluated → continue');
    const [dl9] = await Promise.all([page.waitForEvent('download'), panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).click()]);
    const ics9 = await readFile(await dl9.path(), 'utf8');
    ok(/SUMMARY:服藥提醒/.test(ics9) && !/isoniazid|mg/.test(ics9), `${tag}: re-evaluated 9H continuation exported (discreet)`);
    const ev9 = E.parseIcs(ics9).events || E.parseIcs(ics9);
    ok(ev9.some((e) => e.date === '2026-10-25' || String(e.dtstart || '').includes('20261025')) && ev9.length >= 2, `${tag}: pre-schedule re-evaluation recorded as a calendar event (CXR 2026-10-25)`);
    await common(`${tag} resume re-evaluated`);
    await sw(page, '已完成中斷後之重新評估'); await fill(page, '中斷後胸部 X 光日期', '');

    /* 轉換處方 9H → 4R（病人條件沿用：成人 62 kg） */
    await page.getByRole('tab', { name: '轉換處方' }).click();
    await select(page, '原處方', '9H'); await fill(page, '原處方已服劑次', 90); await select(page, '新處方', '4R');
    /* 中斷 >1 個月、未重新評估 → 不可排程（不可略過） */
    await fill(page, '原處方最後服藥日', '2026-09-01'); await fill(page, '新處方開始日', '2026-12-01'); await settled(page);
    const swGap = E.ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '4R', lastDoseDate: '2026-09-01', resumeDate: '2026-12-01', patient: switchPatient.patient, ctx: switchPatient.ctx });
    ok(swGap.schedulable === false && swGap.blockedBy === 'REEVALUATION_AFTER_GAP_REQUIRED' && (await panel(page).locator('.lt-tool-out').first().innerText()).includes('轉換前必做') && !(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()), `${tag}: switch after gap without re-evaluation → blocked`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} switch gap not re-evaluated`);
    ok(await panel(page).locator('.lt-reeval').first().isVisible() && !(await panel(page).locator('label.toggle', { hasText: '已完成中斷後之重新評估' }).locator('input').isChecked()), `${tag}: switch tool shows unticked re-evaluation inputs`);
    await fill(page, '原處方最後服藥日', '2026-11-25'); await settled(page);
    const swr = E.ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '4R', lastDoseDate: '2026-11-25', resumeDate: '2026-12-01' });
    ok(swr.schedulable === true && (await panel(page).locator('.alert[data-code="SWITCH_DEADLINE"]').innerText()).includes('完治期限') && (await panel(page).locator('.alert[data-code="SWITCH_DEADLINE"]').innerText()).includes('本工具慣例'), `${tag}: switch shows TOOL deadline note`);
    /* 轉換 → 排程：.ics 恰為轉換試算之剩餘劑次 */
    const [dlS] = await Promise.all([page.waitForEvent('download'), panel(page).getByRole('button', { name: '下載 .ics（隱私標題）' }).click()]);
    const icsS = await readFile(await dlS.path(), 'utf8');
    const evS = (E.parseIcs(icsS).events || E.parseIcs(icsS)).filter((e) => /服藥提醒/.test(e.title || e.summary || ''));
    const nS = evS.reduce((n, e) => n + E.expandEventDates(e).length, 0);
    ok(nS === swr.remainingDoses && swr.remainingDoses === 80, `${tag}: switch → .ics has exactly the switch's remaining doses (${nS}/${swr.remainingDoses})`);
    /* 處方分頁：已有進行中療程 → 提示「全新完整療程」 */
    await page.getByRole('tab', { name: '處方建議' }).click();
    ok(await page.locator('.lt-rx .lt-inprogress').isVisible() && (await page.locator('.lt-rx .lt-inprogress').innerText()).includes('全新的完整療程'), `${tag}: prescription tab warns that scheduling creates a NEW full course`);
    await page.getByRole('tab', { name: '轉換處方' }).click();
    const outS = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(outS.includes(`需再服 ${swr.remainingDoses} 劑`) && outS.includes(`${swr.remainingDoses} / ${swr.toTotalDoses} 劑`), `${tag}: switch 9H→4R remaining ${swr.remainingDoses}`);
    const swEng = E.ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '4R', lastDoseDate: '2026-11-25', resumeDate: '2026-12-01', patient: switchPatient.patient, ctx: switchPatient.ctx });
    const rmp = swEng.targetCheck.drugs[0];
    eq(await panel(page).locator('.lt-dose[data-drug]').evaluateAll((els) => els.map((e) => [e.dataset.drug, Number(e.dataset.doseMg)])), [[rmp.drug, rmp.doseMg]], `${tag}: switch shows 4R dose from engine (with patient)`);
    await select(page, '新處方', '6FQ'); await settled(page);
    const swBad = E.ltbiSwitch({ fromId: '9H', dosesTaken: 90, toId: '6FQ', patient: switchPatient.patient, ctx: switchPatient.ctx });
    const outBad = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(!swBad.ok && swBad.errors[0].code === 'INELIGIBLE_TARGET' && outBad.includes('不可轉換') && !outBad.includes('需再服'), `${tag}: switch to ineligible target refused`);
    await select(page, '原處方', '6H'); await fill(page, '原處方已服劑次', 60); await select(page, '新處方', '3HP');
    await sw(page, '指標個案對原處方抗藥'); await settled(page);
    const swFlag = E.ltbiSwitch({ fromId: '6H', dosesTaken: 60, toId: '3HP', indexResistantToOriginal: true, patient: switchPatient.patient, ctx: switchPatient.ctx });
    const outFlag = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(!swFlag.ok && outFlag.includes('不可轉換') && outFlag.includes(swFlag.errors[0].message.slice(0, 20)) && !outFlag.includes('需再服'), `${tag}: switch 6H→3HP flagged resistant → refused`);
    await sw(page, '指標個案對原處方抗藥');
    await select(page, '原處方', '9H'); await fill(page, '原處方已服劑次', 90); await select(page, '新處方', '4R'); await settled(page);
    /* tbTreatmentEquivalent */
    await choice(page, '含 RMP + PZA'); await fill(page, '已治療月數', 2); await settled(page);
    const eqr = E.tbTreatmentEquivalent({ combination: 'RZ', months: 2 });
    ok(eqr.equivalent && (await page.locator('.lt-equiv-card').innerText()).includes('等同已完成 LTBI 治療'), `${tag}: TB-treatment equivalence`);
    /* 轉換 → 排入行事曆：交接 courseType switch 與剩餘劑次 */
    await select(page, '原處方', '9H'); await fill(page, '原處方已服劑次', 90); await select(page, '新處方', '4R'); await fill(page, '原處方最後服藥日', '2026-11-25'); await fill(page, '新處方開始日', '2026-12-01'); await settled(page);
    await panel(page).locator('.lt-tool-out').getByRole('button', { name: '排入行事曆' }).click();
    await page.waitForFunction(() => location.hash.startsWith('#/schedule'));
    const stS = await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1') || '{}').schedule);
    ok(stS && stS.selection?.courseType === 'switch' && stS.selection.switchFrom?.regimenId === '9H' && stS.selection.switchFrom.dosesTaken === 90 && stS.regimenId === '4R' && stS.phases?.[0]?.doses === 80 && stS.phases[0].switchRemainingDoses === 80 && stS.ltbiStartDate === undefined && stS.dosesAlreadyTaken === undefined, `${tag}: switch hand-off uses documented switchFrom shape (80 remaining doses, no ltbiStartDate)`);
    const reS = E.phasesFromLtbiRecommendation(E.recommendLtbi(stS.patient, stS.ctx), stS.regimenId, stS.selection);
    ok(reS.ok && reS[0].doses === 80 && E.buildSchedule({ startDate: stS.startDate, phases: [...reS] }).totalPlannedDoses === 80, `${tag}: #/schedule can re-run the switch gate from the hand-off`);
    errors.length = 0;
    await page.goto(`${origin}/index.html#/ltbi`); await page.waitForSelector('.lt');
    await common(`${tag} switch`);
    await shot('switch');
    /* 指標 RMP 抗藥：4R → 9H 不採計已服，完整 270 劑；手動抗藥開關隱藏 */
    await fresh(page);
    await setup(page, { ageYears: 40, weightKg: 62, indexDst: 'rmp_r', excluded: true });
    const rP = lastSetup;
    await page.getByRole('tab', { name: '轉換處方' }).click();
    await select(page, '原處方', '4R'); await fill(page, '原處方已服劑次', 60); await select(page, '新處方', '9H');
    await fill(page, '原處方最後服藥日', '2026-11-25'); await fill(page, '新處方開始日', '2026-12-01'); await settled(page);
    const swR = E.ltbiSwitch({ fromId: '4R', dosesTaken: 60, toId: '9H', lastDoseDate: '2026-11-25', resumeDate: '2026-12-01', patient: rP.patient, ctx: rP.ctx });
    const outR2 = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(swR.ok && swR.remainingDoses === 270 && outR2.includes('須服完整 270 劑') && outR2.includes('表 10-3'), `${tag}: switch 4R→9H with RMP-resistant index → full 270 doses`);
    ok(await panel(page).locator('label.toggle', { hasText: '指標個案對原處方抗藥' }).isHidden(), `${tag}: manual resistance toggle hidden when index DST specifies resistance`);
    await select(page, '新處方', '3HR'); await settled(page);
    ok((await panel(page).locator('.lt-tool-out').first().innerText()).includes('不可轉換'), `${tag}: target relying on resisted drug refused`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} switch target refused`);
    await common(`${tag} switch rmp_r`);
    await shot('switch-rmpr');
    /* 孕婦接續 3HP → 需轉換處方，不可匯出；按鈕帶入轉換處方 */
    await fresh(page);
    await setup(page, { ageYears: 30, weightKg: 55, sex: 'F', pregnant: true, excluded: true });
    const pP = lastSetup;
    await page.getByRole('tab', { name: '中斷與接續' }).click();
    await select(page, '處方', '3HP'); await fill(page, '開始治療日', '2026-11-01'); await fill(page, '已服劑次', 4); await fill(page, '最後服藥日', '2026-11-22'); await fill(page, '預計接續日', '2026-12-01'); await settled(page);
    const rpg = E.ltbiResume({ regimenId: '3HP', startDate: '2026-11-01', dosesTaken: 4, lastDoseDate: '2026-11-22', resumeDate: '2026-12-01', patient: pP.patient, ctx: pP.ctx });
    const outP = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(rpg.action === 'switch_regimen' && outP.includes('需轉換處方') && !(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()), `${tag}: pregnant resuming 3HP → switch verdict`);
    ok(await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0 && await panel(page).locator('.lt-gated[data-code="LTBI_REGIMEN_INELIGIBLE"]').count() === 1, `${tag}: switch_regimen → no export`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume pregnant switch_regimen`);
    await common(`${tag} resume switch_regimen`);
    await shot('resume-switch');
    await panel(page).getByRole('button', { name: `以「轉換處方」試算 3HP → ${rpg.switchTo[0]}` }).click(); await settled(page);
    const swP = E.ltbiSwitch({ fromId: '3HP', dosesTaken: 4, toId: rpg.switchTo[0], patient: pP.patient, ctx: pP.ctx });
    ok((await page.getByRole('tab', { name: '轉換處方' }).getAttribute('aria-selected')) === 'true' && (await panel(page).locator('.lt-tool-out').first().innerText()).includes(`需再服 ${swP.remainingDoses} 劑`), `${tag}: switch tool opened pre-filled (3HP → ${rpg.switchTo[0]}, ${swP.remainingDoses} doses)`);
    /* 透析兒童 MDR 接觸者 → LFX 僅供參考，MFX 為唯一可排程之 FQ */
    await fresh(page);
    const recD = await setup(page, { ageYears: 10, weightKg: 30, indexDst: 'mdr', renal: 'hemodialysis', excluded: true });
    const fqD = recD.regimens.find((r) => r.id === '9FQ');
    ok(fqD.drugs.map((d) => d.drug).join() === 'MFX' && fqD.altDrug && fqD.altDrug.referenceOnly && fqD.altDrug.schedulable === false, 'engine: dialysis child → MFX only, LFX reference-only');
    ok((await page.locator('.lt-rx').innerText()).includes('替代藥物 LFX：僅供參考') && (await page.locator('.lt-rg .lt-card[data-regimen="9FQ"]').innerText()).includes('替代（僅供參考）'), `${tag}: dialysis child MDR → LFX shown as reference only`);
    await checkRx(page, recD, '9FQ', `${tag} dialysis child MDR`);
    const gD = E.phasesFromLtbiRecommendation(recD, '9FQ', { acknowledgedAlerts: E.phasesFromLtbiRecommendation(recD, '9FQ', {}).requiresAcknowledgement });
    ok(gD.ok && gD[0].drugs.map((d) => d.drug).join() === 'MFX', 'engine: gate schedules MFX only');
    await common(`${tag} dialysis child`);
    /* 年齡別體重極端 → 需明確確認 */
    await fresh(page);
    await fill(page, '年齡', 3); await fill(page, '體重', 60); await settled(page);
    const xw = E.recommendLtbi({ ageYears: 3, weightKg: 60 }, {});
    ok(!xw.ok && xw.errors[0].code === 'NEEDS_CONFIRMATION', 'engine: extreme weight-for-age needs confirmation');
    const wbox = page.getByRole('checkbox', { name: /我已再次確認此體重正確/ });
    ok(await wbox.isVisible() && !(await wbox.isChecked()) && await page.locator('.lt-dose, [data-dose-mg]').count() === 0 && (await page.locator('.lt-status').innerText()).includes(xw.errors[0].message.slice(0, 15)), `${tag}: extreme weight → message, unticked confirmation, no doses`);
    await common(`${tag} extreme weight`);
    await shot('weight-confirm');
    await wbox.check(); await settled(page);
    const xwOk = E.recommendLtbi({ ageYears: 3, weightKg: 60, weightConfirmed: true }, {});
    ok(xwOk.ok && await page.locator('.lt-rg .lt-card').count() === xwOk.regimens.filter((r) => r.eligible).length, `${tag}: confirmed weight → recommendations shown`);
    await fill(page, '體重', 61); await settled(page);
    ok(!(await wbox.isChecked()) && await page.locator('.lt-rg .lt-card').count() === 0, `${tag}: changing weight resets the confirmation`);
    /* 完成 6H 但指標個案 INH 抗藥 → 須以 4R 完整重新治療（危險，非「已完成」） */
    await fresh(page);
    await setup(page, { ageYears: 40, weightKg: 62, indexDst: 'inh_r', excluded: true });
    const iP = lastSetup;
    await page.getByRole('tab', { name: '中斷與接續' }).click();
    await select(page, '處方', '6H'); await fill(page, '開始治療日', '2026-01-01'); await fill(page, '已服劑次', 180); await fill(page, '最後服藥日', '2026-06-29'); await fill(page, '預計接續日', '2026-12-01'); await settled(page);
    const rt = E.ltbiResume({ regimenId: '6H', startDate: '2026-01-01', dosesTaken: 180, lastDoseDate: '2026-06-29', resumeDate: '2026-12-01', patient: iP.patient, ctx: iP.ctx });
    const vt = await panel(page).locator('.lt-tool-out .lt-verdict').first();
    ok(rt.action === 'retreat_full_course' && rt.retreatWith[0].regimenId === '4R' && (await vt.getAttribute('class')).includes('tone-danger') && (await vt.innerText()).includes('完整重新治療') && (await vt.innerText()).includes('4R') && (await vt.innerText()).includes(`${rt.retreatWith[0].doses} 劑`), `${tag}: completed 6H with INH-resistant index → retreat 4R (danger)`);
    ok(!(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()) && !(await panel(page).locator('.lt-tool-out').first().innerText()).includes('已完成\n') && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0, `${tag}: retreat never shows success or export`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume retreat`);
    await common(`${tag} resume retreat`);
    await shot('resume-retreat');
    await panel(page).getByRole('button', { name: '前往「處方建議」開立新處方' }).click();
    ok((await page.getByRole('tab', { name: '處方建議' }).getAttribute('aria-selected')) === 'true', `${tag}: retreat button opens prescription tab`);
    /* 接續但未輸入病人條件 → 未檢核，不顯示成功 */
    await fresh(page);
    await page.getByRole('tab', { name: '中斷與接續' }).click();
    await select(page, '處方', '3HP'); await fill(page, '開始治療日', '2026-11-01'); await fill(page, '已服劑次', 4); await fill(page, '最後服藥日', '2026-11-22'); await fill(page, '預計接續日', '2026-12-01'); await settled(page);
    const ru = E.ltbiResume({ regimenId: '3HP', startDate: '2026-11-01', dosesTaken: 4, lastDoseDate: '2026-11-22', resumeDate: '2026-12-01' });
    ok(ru.eligibilityChecked === false && !(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()) && (await panel(page).locator('.alert[data-code="RESUME_UNCHECKED"]').count()) === 1 && (await panel(page).locator('.lt-tool-out').first().innerText()).includes('未依病人條件檢核'), `${tag}: resume without patient → unchecked, no success`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume unchecked`);
    /* 已服 0 劑、開始日在過去 → 視為尚未開始（新療程） */
    await fill(page, '已服劑次', 0); await fill(page, '最後服藥日', ''); await settled(page);
    const r0 = E.ltbiResume({ regimenId: '3HP', startDate: '2026-11-01', dosesTaken: 0, resumeDate: '2026-12-01' });
    const v0 = panel(page).locator('.lt-tool-out .lt-verdict').first();
    ok(r0.action === 'start_new_course' && (await v0.innerText()).includes(r0.actionLabel.slice(0, 12)) && (await v0.getAttribute('class')).includes('tone-warning')
      && !(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()) && (await panel(page).locator('.alert[data-code="LTBI_NOT_STARTED"]').count()) === 1
      && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0 && await panel(page).getByRole('button', { name: '前往「處方建議」排入新療程' }).count() === 1, `${tag}: zero doses with past start → start_new_course (warning, no export, link to prescription)`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume start_new_course`);
    await common(`${tag} resume start_new_course`);
    /* 僅輸入 ART 類別 → 含 rifamycin 之處方不可排程／轉換／接續 */
    await fresh(page);
    const recA = await setup(page, { ageYears: 35, weightKg: 60, hiv: true, art: 'insti', excluded: true });
    const aP = lastSetup;
    const gA = E.phasesFromLtbiRecommendation(recA, '3HP', { courseType: 'new' });
    const r3A = recA.regimens.find((r) => r.id === '3HP');
    if (r3A.eligible) { // 舊引擎：可選但守門拒絕
      await page.locator('.lt-rg .lt-card[data-regimen="3HP"] label').click(); await settled(page);
      ok(gA.errors[0].code === 'LTBI_ART_UNSPECIFIED' && await page.locator('.lt-rx .lt-ack input').count() === 0 && await page.locator('.lt-rx button', { hasText: '排入行事曆' }).count() === 0 && await page.locator('.lt-rx button', { hasText: '前往「抗病毒治療（ART）」欄位' }).count() === 1, `${tag}: class-only ART → 3HP not schedulable, no acknowledgement, points to ART field`);
    } else { // 第十二輪：待指定 ART 之 rifamycin 處方列為不適用，不可選、不可排程
      const card = page.locator('.lt-card.is-pending[data-regimen="3HP"]');
      ok(r3A.pending && gA.errors[0].code === 'LTBI_ART_UNSPECIFIED' && await card.count() === 1 && await page.locator('.lt-card.is-inelig[data-regimen="3HP"]').count() === 0 && await page.locator('.lt-card[data-regimen="3HP"] input').count() === 0 && (await card.innerText()).includes(r3A.reasons[0].slice(0, 10)), `${tag}: class-only ART → 3HP in 「待指定抗病毒藥物」 group (not 不適用), not selectable or schedulable`);
      await page.locator('.lt-pending').getByRole('button', { name: '前往「抗病毒治療（ART）」欄位' }).click();
      ok(await page.evaluate(() => document.activeElement && document.activeElement.name === 'art'), `${tag}: pending group button focuses the ART field`);
    }
    await noSuccess(page, '.lt-status, .lt-compare-host, .lt-rx', `${tag} class-only ART prescription`);
    await page.getByRole('tab', { name: '轉換處方' }).click();
    await select(page, '原處方', '9H'); await fill(page, '原處方已服劑次', 30); await select(page, '新處方', '3HP'); await fill(page, '原處方最後服藥日', '2026-11-25'); await fill(page, '新處方開始日', '2026-12-01'); await settled(page);
    const swA = E.ltbiSwitch({ fromId: '9H', dosesTaken: 30, toId: '3HP', lastDoseDate: '2026-11-25', resumeDate: '2026-12-01', patient: aP.patient, ctx: aP.ctx });
    const outA = await panel(page).locator('.lt-tool-out').first().innerText();
    ok(swA.schedulable === false && swA.blockedBy === 'LTBI_ART_UNSPECIFIED' && outA.includes('先指定 ART') && !outA.includes('需再服'), `${tag}: class-only ART → switch to 3HP blocked`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} switch class-only ART`);
    await page.getByRole('tab', { name: '中斷與接續' }).click();
    await select(page, '處方', '3HP'); await fill(page, '開始治療日', '2026-11-01'); await fill(page, '已服劑次', 4); await fill(page, '最後服藥日', '2026-11-22'); await fill(page, '預計接續日', '2026-12-01'); await settled(page);
    const rA = E.ltbiResume({ regimenId: '3HP', startDate: '2026-11-01', dosesTaken: 4, lastDoseDate: '2026-11-22', resumeDate: '2026-12-01', patient: aP.patient, ctx: aP.ctx });
    ok(rA.action === 'specify_art_first' && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0 && !(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()), `${tag}: class-only ART → resume 3HP blocked`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume class-only ART`);
    await common(`${tag} class-only ART tools`);
    /* 第十一輪：重啟（無最後服藥日）——ltbiResume 判定可排程時，匯出亦可（傳入先前療程資料） */
    await fresh(page);
    await setup(page, { ageYears: 40, weightKg: 62, excluded: true });
    const kP = lastSetup;
    await page.getByRole('tab', { name: '中斷與接續' }).click();
    await select(page, '處方', '1HP'); await fill(page, '開始治療日', '2026-11-01'); await fill(page, '已服劑次', 2); await fill(page, '最後服藥日', ''); await fill(page, '預計接續日', '2026-11-30'); await settled(page);
    const r1 = E.ltbiResume({ regimenId: '1HP', startDate: '2026-11-01', dosesTaken: 2, resumeDate: '2026-11-30', patient: kP.patient, ctx: kP.ctx });
    ok(r1.action === 'restart' && r1.schedulable === true, 'engine: 1HP restart without last-dose date is schedulable');
    const [dl1] = await Promise.all([page.waitForEvent('download'), panel(page).getByRole('button', { name: '匯出重啟療程提醒（.ics）' }).click()]);
    const ics1 = await readFile(await dl1.path(), 'utf8');
    const n1 = (E.parseIcs(ics1).events || E.parseIcs(ics1)).filter((e) => /服藥提醒/.test(e.title || e.summary || '')).reduce((n, e) => n + E.expandEventDates(e).length, 0);
    ok(n1 === 28, `${tag}: restart without last-dose date exported (full 28 doses; got ${n1})`);
    /* 3HP 接續：所選星期使第一個實際服藥日距最後一劑 >30 天 → 拒絕（引擎後置條件） */
    await select(page, '處方', '3HP'); await fill(page, '開始治療日', '2026-10-01'); await fill(page, '已服劑次', 6); await fill(page, '最後服藥日', '2026-11-05'); await fill(page, '預計接續日', '2026-12-01'); await settled(page);
    const r3 = E.ltbiResume({ regimenId: '3HP', startDate: '2026-10-01', dosesTaken: 6, lastDoseDate: '2026-11-05', resumeDate: '2026-12-01', patient: kP.patient, ctx: kP.ctx });
    ok(r3.action === 'continue' && await panel(page).getByRole('button', { name: '匯出接續提醒（.ics）' }).count() === 1, `${tag}: 3HP resume with gap 26 days exportable on the resume weekday`);
    await select(page, '每週服藥日', '1'); await settled(page);
    const g3 = E.phasesFromLtbiRecommendation(E.recommendLtbi(kP.patient, kP.ctx), '3HP', { courseType: 'resume', dosesAlreadyTaken: 6, interruption: { lastDoseDate: '2026-11-05', resumeDate: '2026-12-01', startDate: '2026-10-01', dosesTaken: 6, regimenId: '3HP' } });
    const s3 = E.buildSchedule({ startDate: '2026-12-01', phases: [...g3].map((p) => ({ ...p, weekdays: [1] })), ltbiStartDate: '2026-10-01' });
    ok(!s3.ok && s3.errors[0].code === 'REEVALUATION_AFTER_GAP_REQUIRED' && await panel(page).getByRole('button', { name: /匯出.*提醒（\.ics）/ }).count() === 0
      && await panel(page).locator('.lt-export .lt-gated[data-code="REEVALUATION_AFTER_GAP_REQUIRED"]').count() === 1 && (await panel(page).locator('.lt-export').innerText()).includes(s3.errors[0].message.slice(0, 20)), `${tag}: weekday pushing first dose >30 days after last dose → refused with engine reason`);
    ok(!(await panel(page).locator('.lt-tool-out .lt-verdict.tone-success').count()) && !(await panel(page).locator('.lt-tool-out .alert.level-success').count()), `${tag}: nothing in success style beside the schedule refusal`);
    await noSuccess(page, '.tab-panel:not([hidden]) .lt-tool-out', `${tag} resume weekday refusal`);
    await common(`${tag} resume weekday refusal`);
    await shot('resume-weekday');
    await select(page, '每週服藥日', '2'); await settled(page);
    ok(await panel(page).getByRole('button', { name: '匯出接續提醒（.ics）' }).count() === 1, `${tag}: choosing the resume weekday makes it exportable again`);
    await context.close();
  }
}

function fmtDate(iso) { const [y, m, d] = iso.split('-'); return `${y}/${m}/${d}`; }

await browser.close();
server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
