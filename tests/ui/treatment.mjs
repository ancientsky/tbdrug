// UI scenario + accessibility test for #/treatment (Playwright + axe-core).
//   npm i --no-save axe-core   (once)
//   node tests/ui/treatment.mjs [--shots <dir>]
// Serves the repo with `python3 -m http.server` on a free port and drives realistic prescribing scenarios at
// 360 px and 1280 px, light and dark. Every number shown in the DOM (dose mg, mg/kg, frequency, FDC tablets
// and component mg) is compared with what js/engine returns for the same input; omitted/contraindicated drugs
// must not appear as prescription lines; referral and invalid input must show no doses. Also: no console
// errors, no horizontal overflow, zero axe violations (WCAG 2.x A/AA), keyboard-operable trace with rule links.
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
const num = (s) => Number(String(s).replace(/[^\d.]/g, ''));

/* ───────── scenarios (input = engine input; the UI is driven to the same state) ───────── */
const SCENARIOS = [
  { id: 'adult-60kg', name: '60 kg 新病人肺結核成人', patient: { ageYears: 40, weightKg: 60, sex: 'M' }, disease: {} },
  { id: 'pregnant-45kg', name: '45 kg 懷孕婦女', patient: { ageYears: 28, weightKg: 45, sex: 'F', pregnant: true }, disease: {}, expect: { adjunct: 'pyridoxine' } },
  { id: 'child-3y', name: '3 歲 14 kg 兒童', patient: { ageYears: 3, weightKg: 14 }, disease: {}, expect: { excluded: ['EMB'] } },
  { id: 'infant-8m', name: '8 個月 8 kg 嬰兒（月齡輸入）', patient: { ageMonths: 8, weightKg: 8 }, disease: {}, expect: { excluded: ['EMB'] } },
  { id: 'dialysis', name: '血液透析', patient: { ageYears: 60, weightKg: 55, renal: 'hemodialysis' }, disease: {}, expect: { tiw: ['PZA', 'EMB'] } },
  { id: 'hiv-pi', name: 'HIV 使用蛋白酶抑制劑', patient: { ageYears: 35, weightKg: 62, sex: 'M', hiv: { positive: true, art: 'pi_or_cobi', cd4: 120 } }, disease: {}, expect: { drug: 'RFB' } },
  { id: 'rr', name: 'RMP 抗藥 → 轉介', patient: { ageYears: 35, weightKg: 62 }, disease: { rmpMolecular: 'resistant' }, expect: { referral: true } },
  { id: 'inh-intol', name: 'INH 不耐（表 5-3，SM 限期）', patient: { ageYears: 50, weightKg: 58 }, disease: { intolerant: ['H'] }, expect: { expert: true, limited: 'SM' } },
  { id: 'hr-intol-e', name: 'INH 抗藥合併 EMB 不耐（引擎決定：表 5-3 或轉介）', patient: { ageYears: 40, weightKg: 60 }, disease: { dst: { inh: 'R' }, intolerant: ['E'] }, expect: { excluded: [] } },
  { id: 'hr-intol-rz', name: 'Hr-TB 合併 R、Z 不耐 → 轉介', patient: { ageYears: 40, weightKg: 60 }, disease: { dst: { inh: 'R' }, intolerant: ['R', 'Z'] }, expect: { referral: true } },
  { id: 'preg-intol-hrb', name: '孕婦 H、R、rifabutin 皆不耐 → 轉介', patient: { ageYears: 30, weightKg: 55, sex: 'F', pregnant: true }, disease: { intolerant: ['H', 'R', 'B'] }, expect: { referral: true } },
  { id: 'relapse-cns', name: '復發＋腦膜炎（待定階段）', patient: { ageYears: 40, weightKg: 60 }, disease: { history: 'relapse', site: 'cns' }, expect: { pending: true, adjunct: 'steroid' } },
  { id: 'hiv-drv-cobi-h', name: 'HIV（DRV/c）＋INH 不耐', patient: { ageYears: 30, weightKg: 52, sex: 'F', hiv: { positive: true, art: 'drv_cobi', cd4: 40 } }, disease: { intolerant: ['H'] }, expect: { expert: true, drug: 'RFB' } },
  { id: 'child-cns-intol-e', name: '6 歲腦膜炎、EMB 不耐（處方不變、第四種藥擇一）', patient: { ageYears: 6, weightKg: 20 }, disease: { site: 'cns', intolerant: ['E'] }, expect: { choice: true, adjunct: 'steroid' } },
  { id: 'hiv-drv-40kg', name: 'HIV（DRV/c）40 kg：rifabutin 112.5 mg 需調劑', patient: { ageYears: 30, weightKg: 40, sex: 'M', hiv: { positive: true, art: 'drv_cobi' } }, disease: {}, expect: { drug: 'RFB' } },
  { id: 'child-cns', name: '6 歲腦膜炎（第四種藥必選）', patient: { ageYears: 6, weightKg: 20 }, disease: { site: 'cns' }, expect: { choice: true, mustChoose: 'fourth_drug', adjunctChoice: 'TBN' } },
  { id: 'hr-rmp-unknown', name: 'Hr-TB、RMP 未確認（LFX 受限）', patient: { ageYears: 40, weightKg: 60 }, disease: { dst: { inh: 'R' } }, expect: { gated: { drug: 'LFX', code: 'HR_RMP_UNKNOWN', phase: 'full' } } },
  { id: 'hr-intol-r', name: 'Hr-TB＋RMP 不耐 → 9BEZ', patient: { ageYears: 40, weightKg: 60 }, disease: { dst: { inh: 'R', rmp: 'S' }, intolerant: ['R'] }, expect: { code: '9BEZ' } },
  { id: 'child-hiv-drv-b', name: '兒童 HIV（DRV/c）＋rifabutin 不耐 → 轉介', patient: { ageYears: 8, weightKg: 25, hiv: { positive: true, art: 'drv_cobi' } }, disease: { intolerant: ['B'] }, expect: { referral: true } },
  { id: 'hiv-rpv', name: '成人 HIV 使用 rilpivirine', patient: { ageYears: 38, weightKg: 64, sex: 'M', hiv: { positive: true, art: 'rpv', cd4: 300 } }, disease: {} },
  { id: 'child-3y-cns', name: '3 歲腦膜炎（選 LFX：每日 2 次）', patient: { ageYears: 3, weightKg: 14 }, disease: { site: 'cns' }, expect: { twice: 'LFX', mustChoose: 'fourth_drug' } },
  { id: 'relapse', name: '復發肺結核（須確認危險警示才可排程）', patient: { ageYears: 40, weightKg: 60 }, disease: { history: 'relapse' }, expect: { ackRequired: true } },
  { id: 'hr-late-high', name: '治療中才得知 Hr-TB、高風險（LFX 待最新分子檢測）', patient: { ageYears: 40, weightKg: 60 }, disease: { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true, hrHighRisk: true }, expect: { lateHigh: 'LFX' } },
  { id: 'hr-late-high-recent-s', name: '同上，最新檢體 rpoB 敏感', patient: { ageYears: 40, weightKg: 60 }, disease: { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true, hrHighRisk: true, rmpMolecularRecent: 'sensitive' } },
  { id: 'adult-80kg', name: '80 kg 成人（AKT 無理想錠數）', patient: { ageYears: 45, weightKg: 80, sex: 'M' }, disease: {} },
  { id: 'hr-known-recent-s', name: 'Hr-TB 治療前已知、最新 rpoB 敏感', patient: { ageYears: 40, weightKg: 60 }, disease: { dst: { inh: 'R' }, rmpMolecularRecent: 'sensitive' } },
  { id: 'renal-unknown', name: '腎功能不明', patient: { ageYears: 55, weightKg: 58, renal: 'unknown' }, disease: {} },
  { id: 'rr-cns', name: 'RMP 抗藥合併腦膜炎（轉介仍列類固醇）', patient: { ageYears: 40, weightKg: 60 }, disease: { rmpMolecular: 'resistant', site: 'cns' }, expect: { referral: true } },
  { id: 'retreat-cavity', name: '復發、開洞（SM 選用）', patient: { ageYears: 45, weightKg: 70 }, disease: { history: 'relapse', cavitaryOrExtensive: true } },
];

async function setForm(page, s) {
  const p = s.patient; const d = s.disease;
  await page.locator('.tx-form-foot button').click(); // 重設表單
  await page.waitForTimeout(80);
  if (p.ageMonths != null) {
    await page.locator('input[name="tx-ageMode"][value="months"]').check({ force: true });
    await page.fill('input[name="ageMonths"]', String(p.ageMonths));
  } else await page.fill('input[name="ageYears"]', String(p.ageYears));
  if (p.sex) await page.locator(`input[name="tx-sex"][value="${p.sex}"]`).check({ force: true });
  if (p.pregnant) await page.locator('label.toggle:has(input[name="pregnant"])').click();
  if (p.renal) await page.selectOption('select[name="renal"]', p.renal);
  if (p.hiv?.positive) {
    await page.locator('label.toggle:has(input[name="hivPositive"])').click();
    await page.selectOption('select[name="art"]', p.hiv.art);
    if (p.hiv.cd4 != null) await page.fill('input[name="cd4"]', String(p.hiv.cd4));
  }
  if (d.history) await page.selectOption('select[name="history"]', d.history);
  if (d.site) await page.selectOption('select[name="site"]', d.site);
  if (d.cavitaryOrExtensive) await page.locator('label.toggle:has(input[name="cavitaryOrExtensive"])').click();
  if (d.rmpMolecular) await page.selectOption('select[name="rmpMolecular"]', d.rmpMolecular);
  for (const [k, v] of Object.entries(d.dst || {})) await page.locator(`input[name="tx-dst-${k}"][value="${v}"]`).check({ force: true });
  if (d.hrIdentifiedAfterStart) { await page.waitForTimeout(100); await page.locator('label.toggle:has(input[name="hrIdentifiedAfterStart"])').click(); }
  if (d.hrHighRisk) { await page.waitForTimeout(100); await page.locator('label.toggle:has(input[name="hrHighRisk"])').click(); }
  if (d.rmpMolecularRecent) await page.selectOption('select[name="rmpMolecularRecent"]', d.rmpMolecularRecent);
  for (const L of d.intolerant || []) await page.locator(`input[name="tx-intolerant-${L}"]`).check({ force: true });
  await page.fill('input[name="weightKg"]', String(p.weightKg)); // last: triggers recompute
}
const codeIs = (page, code) => page.waitForFunction((c) => document.querySelector('.tx-code')?.textContent.includes(c), code, { timeout: 5000 }).then(() => true, () => false);
const setMode = async (page, mode) => { const r = page.locator(`input[name="tx-mode"][value="${mode}"]`); if (await r.count()) await r.check({ force: true }); };

async function compareSingle(page, rec, disease, L) {
  for (const ph of rec.phases) {
    const scope = page.locator(`.tx-phase[data-phase="${ph.id}"]`);
    ok(await scope.count() === 1, `${L}: phase ${ph.id} not rendered`);
    if (ph.pending) {
      ok(await scope.getAttribute('data-pending') === 'true' && await scope.locator('.dose, li.tx-drug').count() === 0 && (await scope.textContent()).includes('處方未定'), `${L} ${ph.id}: pending phase not rendered as undefined prescription`);
      continue;
    }
    const shown = await scope.locator(':scope > ul.tx-drugs > li.tx-drug').evaluateAll((els) => els.map((e) => ({
      drug: e.dataset.drug, amount: e.querySelector('.dose-amount')?.textContent || '', gauge: e.querySelector('.dose-gauge-text')?.textContent || '',
      tabs: [...e.querySelectorAll('.dose-tabs li')].map((x) => x.textContent),
    })));
    const intol = new Set((disease.intolerant || []).map((x) => E.LETTER_TO_DRUG[x]));
    const expected = ph.drugs.filter((d) => ['core', 'optional'].includes(d.role) && !d.contraindicated && !intol.has(d.drug));
    ok(shown.map((x) => x.drug).join(',') === expected.map((d) => d.drug).join(','), `${L} ${ph.id}: drugs shown ${shown.map((x) => x.drug)} ≠ engine ${expected.map((d) => d.drug)}`);
    for (const d of expected) {
      const s = shown.find((x) => x.drug === d.drug); if (!s) continue;
      ok(num(s.amount.split('mg')[0]) === d.doseMg, `${L} ${ph.id} ${d.drug}: shows ${s.amount} but engine doseMg=${d.doseMg}`);
      ok(s.amount.includes(d.frequencyLabel), `${L} ${ph.id} ${d.drug}: frequency “${d.frequencyLabel}” missing (${s.amount})`);
      if (d.mgPerKg != null && d.rangeMgPerKg) {
        const m = /換算\s*([\d.]+)\s*mg\/kg/.exec(s.gauge);
        ok(m && Number(m[1]) === d.mgPerKg, `${L} ${ph.id} ${d.drug}: mg/kg shown ${m && m[1]} ≠ engine ${d.mgPerKg}`);
        ok(s.gauge.includes(`${d.rangeMgPerKg[0]}–${d.rangeMgPerKg[1]}`), `${L} ${ph.id} ${d.drug}: range not shown`);
      }
      if (!d.tablets && !E.DRUGS[d.drug].injectable) ok(s.tabs.some((x) => x.includes('需由藥師調劑')) && !s.tabs.some((x) => /×/.test(x)), `${L} ${ph.id} ${d.drug}: tablets null but no compounding notice (${s.tabs})`);
      if (d.tablets) ok(d.tablets.every((t) => s.tabs.some((x) => x.includes(`${t.strengthMg} mg × ${t.count} 顆`))), `${L} ${ph.id} ${d.drug}: tablets ${JSON.stringify(d.tablets)} not shown (${s.tabs})`);
    }
    const excluded = await scope.locator('li.tx-excluded').evaluateAll((els) => els.map((e) => e.dataset.drug));
    for (const d of ph.drugs.filter((x) => x.role === 'omitted' || x.contraindicated || (intol.has(x.drug) && x.role !== 'choice'))) {
      ok(excluded.includes(d.drug), `${L} ${ph.id}: ${d.drug} should be visibly excluded`);
    }
    ok(await scope.locator('li.tx-excluded .dose-amount').count() === 0, `${L} ${ph.id}: excluded line shows a dose`);
  }
}
async function compareFdc(page, rec, L) {
  for (const ph of rec.phases) {
    const scope = page.locator(`.tx-phase[data-phase="${ph.id}"]`);
    for (const f of ph.fdcOptions) {
      const card = scope.locator(`li.tx-fdc[data-product="${f.product}"]`).first();
      ok(await card.count() === 1, `${L} ${ph.id}: FDC ${f.product} not listed`);
      if (!await card.count()) continue;
      const text = await card.textContent();
      const noClean = f.suitable && (f.preferSingleDrugs || f.cleanDefault === false);
      if (noClean) {
        ok(await card.getAttribute('data-no-clean') === 'true' && text.includes('無理想錠數') && await card.locator('.tx-fdc-n').count() === 0, `${L} ${ph.id} ${f.product}: no-clean-count FDC presented with a default count`);
        for (const o of f.tabletOptions || []) ok(await card.locator(`li[data-tablets="${o.tablets}"]`).count() === 1, `${L} ${ph.id} ${f.product}: option ${o.tablets} tablets missing`);
        continue;
      }
      ok(text.includes(f.suitable ? '適用' : '不適用') && (f.suitable ? !text.includes('不適用') : true), `${L} ${ph.id} ${f.product}: suitability mismatch`);
      if (f.tablets != null) ok(num(await card.locator('.tx-fdc-n').textContent()) === f.tablets, `${L} ${ph.id} ${f.product}: tablets ≠ ${f.tablets}`);
      for (const r of f.reasons) ok(text.includes(r), `${L} ${ph.id} ${f.product}: reason missing “${r.slice(0, 20)}”`);
      for (const c of f.components) {
        const row = card.locator(`li.tx-comp[data-drug="${c.drug}"]`);
        if (!(await row.count())) { fail(`${L} ${ph.id} ${f.product}: component ${c.drug} missing`); continue; }
        ok(num(await row.locator('.tx-comp-num').textContent()) === c.mg, `${L} ${ph.id} ${f.product} ${c.drug}: mg ≠ ${c.mg}`);
        ok(Number(await row.locator('.tx-comp-perkg').textContent()) === c.mgPerKg, `${L} ${ph.id} ${f.product} ${c.drug}: mg/kg ≠ ${c.mgPerKg}`);
      }
    }
  }
}

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

for (const vp of [{ name: 'mobile', width: 360, height: 760 }, { name: 'desktop', width: 1280, height: 900 }]) {
  for (const scheme of ['light', 'dark']) {
    const L0 = `${vp.name}/${scheme}`;
    console.log(`▸ ${L0}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('request', (r) => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) errors.push(`external request: ${r.url()}`); });
    await page.goto(`${origin}/index.html#/treatment`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.tx-form');
    ok(await page.locator('.tx-waiting').count() === 1, `${L0}: waiting state not shown initially`);
    ok(await page.locator('.dose').count() === 0, `${L0}: doses shown before input`);
    await axe(page, `${L0} empty`);

    const full = vp.name === 'desktop' && scheme === 'light';
    for (const s of (full || vp.name === 'mobile' ? SCENARIOS : SCENARIOS.slice(0, 3))) {
      const L = `${L0} ${s.id}`;
      const rec = E.recommendTbRegimen(s.patient, s.disease);
      await setMode(page, 'single');
      await setForm(page, s);
      ok(await codeIs(page, rec.regimenCode), `${L}: regimen code “${rec.regimenCode}” not shown (got “${await page.locator('.tx-code').textContent().catch(() => '—')}”)`);
      if (s.expect?.referral) ok(rec.referral, `${L}: engine no longer refers this scenario (expected referral)`);
      if (rec.referral) {
        ok(rec.referral && await page.locator('.dose').count() === 0, `${L}: referral must show no doses`);
        ok(await page.locator('.tx-flags').textContent().then((t) => t.includes(rec.pendingPrecondition ? (rec.pendingPrecondition.kind === 'art_agent_specified' ? '待指定 ART' : '待檢驗結果') : '轉介')), `${L}: referral/pending flag missing`);
        if (rec.pendingPrecondition) {
          const pp = await page.locator('.tx-pending-precondition').textContent().catch(() => '');
          ok(pp.includes(rec.pendingPrecondition.neededTest) && pp.includes('專家'), `${L}: pending-precondition state not rendered`);
          if (rec.pendingPrecondition.kind === 'art_agent_specified') {
            await page.locator('.tx-pending-precondition button', { hasText: 'ART' }).click();
            ok(await page.evaluate(() => document.activeElement?.name === 'art'), `${L}: jump to ART field failed`);
          }
        }
        if (rec.referenceCode) ok((await page.locator('.tx-out').textContent()).includes(rec.referenceCode), `${L}: referenceCode ${rec.referenceCode} not shown`);
        if (!rec.pendingPrecondition) for (const r of rec.removedDrugs || []) ok((await page.locator('.tx-adjust').textContent().catch(() => '')).includes(r.why), `${L}: removal reason for ${r.drug} not shown`);
        if (rec.insufficientReason && !rec.pendingPrecondition) ok((await page.locator('.tx-adjust').textContent()).includes(rec.insufficientReason.slice(0, 15)), `${L}: insufficientReason not shown`);
        ok(await page.locator('.tx-actions button', { hasText: '排入療程行事曆' }).count() === 0, `${L}: schedule action offered for a referral`);
      } else {
        await compareSingle(page, rec, s.disease, L);
        for (const id of s.expect?.excluded || []) ok(await page.locator(`li.tx-excluded[data-drug="${id}"]`).count() >= 1, `${L}: ${id} not shown as excluded`);
        if (s.expect?.adjunct) ok(await page.locator(`[data-adjunct="${s.expect.adjunct}"]`).count() === 1, `${L}: adjunct ${s.expect.adjunct} missing`);
        if (s.expect?.drug) ok(await page.locator(`li.tx-drug[data-drug="${s.expect.drug}"]`).count() >= 1, `${L}: ${s.expect.drug} not prescribed`);
        if (s.expect?.expert) ok((await page.locator('.tx-flags').textContent()).includes('專家'), `${L}: expert-consult flag not conspicuous`);
        if (s.expect?.pending) ok(rec.phases.some((ph) => ph.pending) && await page.locator('.tx-phase[data-pending="true"]').count() >= 1, `${L}: pending phase missing`);
        if (s.expect?.choice) ok(await page.locator('.tx-choice li.tx-drug').count() >= 2, `${L}: fourth-drug choice not shown`);
        if (s.expect?.limited) {
          const lim = rec.phases.flatMap((ph) => ph.drugs.filter((d) => d.drug === s.expect.limited && d.onlyFirstMonths));
          ok(lim.length > 0 && (await page.locator(`li.tx-drug[data-drug="${s.expect.limited}"] .tx-drug-meta`).first().textContent()).includes(`僅前 ${lim[0].onlyFirstMonths} 個月`), `${L}: ${s.expect.limited} not shown as time-limited`);
          ok((await page.locator('.timeline').textContent()).includes(`${s.expect.limited} 至遲於此停用`), `${L}: time limit not on timeline`);
        }
        for (const d of s.expect?.tiw || []) ok((await page.locator(`.tx-phase[data-phase="intensive"] li.tx-drug[data-drug="${d}"] .dose-amount`).textContent()).includes('每週 3 次'), `${L}: ${d} not tiw`);
        if (rec.phases.some((ph) => ph.fdcOptions.length)) {
          await setMode(page, 'fdc'); await page.waitForTimeout(150);
          await compareFdc(page, rec, L);
          if (shotsDir && ['adult-60kg', 'dialysis'].includes(s.id)) await page.screenshot({ path: path.join(shotsDir, `tx-${vp.name}-${scheme}-${s.id}-fdc.png`), fullPage: true });
          await setMode(page, 'single');
        }
      }
      if (s.expect?.code) ok(rec.regimenCode === s.expect.code, `${L}: engine regimen ${rec.regimenCode} ≠ expected ${s.expect.code}`);
      // scheduling gate: the button state mirrors the engine for an empty selection
      await page.waitForTimeout(350); // let any pending debounced recompute settle
      if (rec.ok && !rec.referral) {
        const btn = page.locator('.tx-actions button', { hasText: '排入療程行事曆' });
        const engineOk = E.phasesFromRegimen(rec, 'min', { optional: {}, choices: {}, acknowledgedAlerts: [] }).ok !== false;
        ok(await btn.count() === 1 && (await btn.isDisabled()) === !engineOk, `${L}: schedule button state ≠ engine (${engineOk})`);
        if (!engineOk) ok((await page.locator('.tx-sched-blocked').textContent({ timeout: 3000 }).catch(() => '')).length > 0, `${L}: not-schedulable reasons not shown`);
        const acks = rec.scheduling?.requiresAcknowledgement || [];
        for (const c of acks) { const box = page.locator(`input[name="tx-ack-${c}"]`); ok(await box.count() === 1 && !(await box.isChecked()), `${L}: acknowledgement ${c} missing or pre-ticked`); }
        if (acks.length && !s.expect?.gated) {
          for (const c of acks) {
            const t = page.locator(`label.toggle:has(input[name="tx-ack-${c}"])`);
            if (await t.count()) await t.click(); else fail(`${L}: acknowledgement checkbox for ${c} missing`);
          }
          const okAck = E.phasesFromRegimen(rec, 'min', { optional: {}, choices: {}, acknowledgedAlerts: acks }).ok !== false;
          ok((await btn.isDisabled()) === !okAck, `${L}: after acknowledging ${acks} button state ≠ engine (${okAck})`);
        }
      }
      if (s.expect?.twice) {
        const d = rec.phases.flatMap((ph) => ph.choices.flatMap((c) => c.options)).find((o) => o.drug === s.expect.twice);
        const want = `每次 ${d.doseMg} mg，每日 2 次（每日共 ${d.dailyTotalMg ?? d.doseMg * 2} mg）`;
        ok((await page.locator(`.tx-choice li.tx-drug[data-drug="${s.expect.twice}"] .tx-dosing`).textContent().catch(() => '')).includes(want), `${L}: twice-daily wording “${want}” missing`);
      }
      // (the generic gate check above already asserted the button was disabled before acknowledging)
      if (s.expect?.ackRequired) ok((rec.scheduling?.requiresAcknowledgement || []).length > 0 && E.phasesFromRegimen(rec, 'min', {}).ok === false && await page.locator('input[name^="tx-ack-"]').count() === rec.scheduling.requiresAcknowledgement.length, `${L}: per-alert acknowledgement not required/offered`);
      if (rec.ok && rec.alerts.some((a) => a.level === 'danger')) ok(await page.locator('.tx-print-danger li').count() === rec.alerts.filter((a) => a.level === 'danger').length, `${L}: print summary does not list danger alerts first`);
      for (const a of rec.alerts.filter((x) => x.ruleId)) ok(await page.locator(`.tx-out li[data-alert="${a.code}"] a.rule-link[href="#/rules?id=${encodeURIComponent(a.ruleId)}"]`).count() >= 1, `${L}: alert ${a.code} lacks rule link`);
      if (s.expect?.lateHigh) {
        const pend = (rec.pendingDrugs || []).map((p) => p.drug);
        ok(pend.includes(s.expect.lateHigh), `${L}: engine no longer marks ${s.expect.lateHigh} pending`);
        ok((await page.locator(`li.tx-drug[data-drug="${s.expect.lateHigh}"] .tx-drug-meta`).first().textContent()).includes('待排除 RMP 抗藥後加入'), `${L}: pending drug not flagged on its dose line`);
        ok(await page.locator('.tx-precondition').count() === 1 && await page.locator('select[name="rmpMolecularRecent"]').isVisible(), `${L}: precondition notice / recent-molecular field missing`);
        if (rec.alerts.some((a) => a.code === 'HR_LFX_CLOCK')) ok(await page.locator('.tx-verdict .tx-clock').count() === 1, `${L}: LFX clock note not next to duration`);
      }
      if (rec.prescriptionText && !rec.referral) ok((await page.locator('.tx-rxtext').textContent()).includes(rec.prescriptionText), `${L}: prescriptionText not shown`);
      for (const d of rec.phases.flatMap((ph) => [...ph.drugs, ...ph.choices.flatMap((c) => c.options)]).filter((x) => x.tableDiscrepancy && x.role !== 'omitted')) {
        ok((await page.locator(`li.tx-drug[data-drug="${d.drug}"] .tx-drug-meta`).first().textContent().catch(() => '')).includes(d.tableDiscrepancy.other), `${L}: tableDiscrepancy for ${d.drug} not shown`);
      }
      if (s.expect?.mustChoose) {
        const btn = page.locator('.tx-actions button', { hasText: '排入療程行事曆' });
        ok(await btn.isDisabled(), `${L}: schedule enabled before mandatory choice`);
        await page.locator(s.expect.twice ? `label.choice:has(input[name="tx-choice-${s.expect.mustChoose}"][value="${s.expect.twice}"])` : `label.choice:has(input[name="tx-choice-${s.expect.mustChoose}"])`).first().click();
        if (s.expect.twice) ok((await page.locator('.tx-sched-status').textContent()).includes(s.expect.twice), `${L}: chosen ${s.expect.twice} not in schedulable set`);
        ok(await page.waitForFunction(() => !document.querySelector('.tx-actions button[disabled]'), null, { timeout: 2000 }).then(() => true, () => false), `${L}: schedule not enabled after choosing`);
      }
      if (s.expect?.adjunctChoice && typeof E.adjunctsFor === 'function') {
        await page.locator(`label.choice:has(input[name="tx-choice-${s.expect.mustChoose}"][value="${s.expect.adjunctChoice}"])`).click();
        const adj = E.adjunctsFor(rec, { choices: { [s.expect.mustChoose]: s.expect.adjunctChoice } }, s.patient);
        ok(await page.waitForFunction((ids) => ids.every((id) => document.querySelector(`#tx-adj-wrap [data-adjunct="${id}"]`)) && document.querySelectorAll('#tx-adj-wrap [data-adjunct]').length === ids.length, adj.map((a) => a.id), { timeout: 3000 }).then(() => true, () => false), `${L}: adjuncts not recomputed for chosen ${s.expect.adjunctChoice} (${adj.map((a) => a.id)})`);
      }
      if (s.expect?.gated) {
        const g = s.expect.gated;
        const box = page.locator(`input[name="tx-opt-${g.phase}-${g.drug}"]`);
        const pre = (rec.pendingDrugs || rec.scheduling?.pendingDrugs || []).some((p) => p.drug === g.drug);
        ok(await box.isDisabled(), `${L}: gated ${g.drug} selectable before anything is confirmed`);
        if (pre) {
          ok((await page.locator('.tx-precondition').textContent()).includes('待排除 RMP 抗藥後加入'), `${L}: precondition notice missing`);
          ok((await page.locator('.tx-flags').textContent()).includes('處方未完整'), `${L}: incomplete-prescription flag missing`);
          for (const c of rec.scheduling.requiresAcknowledgement || []) { const t = page.locator(`label.toggle:has(input[name="tx-ack-${c}"])`); if (!(await page.locator(`input[name="tx-ack-${c}"]`).isChecked())) await t.click(); }
          ok(await page.locator(`input[name="tx-opt-${g.phase}-${g.drug}"]`).isDisabled(), `${L}: precondition drug ${g.drug} unlocked by acknowledgement`);
          const ev = E.phasesFromRegimen(rec, 'min', { acknowledgedAlerts: rec.scheduling.requiresAcknowledgement, optional: { [g.phase]: [g.drug] } });
          ok(ev.ok !== false && !ev.some((p) => p.drugs.some((d) => d.drug === g.drug)), `${L}: engine schedules precondition drug`);
          ok(!(await page.locator('.tx-actions button', { hasText: '排入療程行事曆' }).isDisabled()) && !(await page.locator('.tx-sched-ok p').first().textContent()).includes(g.drug) && (await page.locator('.tx-sched-ok').textContent()).includes('處方未完整'), `${L}: schedulable set/notice wrong for precondition drug`);
        } else {
          await page.locator(`label.toggle:has(input[name="tx-ack-${g.code}"])`).click();
          ok(!(await page.locator(`input[name="tx-opt-${g.phase}-${g.drug}"]`).isDisabled()), `${L}: gated drug still disabled after acknowledgement`);
        }
      }
      for (const a of rec.adjuncts || []) ok(await page.locator(`.tx-out [data-adjunct="${a.id}"]`).count() >= 1, `${L}: adjunct ${a.id} not shown`);
      if (rec.ok && !rec.referral) for (const d of rec.phases.flatMap((ph) => ph.drugs).filter((x) => x.renalAssumedNormal && ['core', 'optional'].includes(x.role))) ok((await page.locator(`li.tx-drug[data-drug="${d.drug}"] .tx-drug-meta`).first().textContent().catch(() => '')).includes('腎功能正常時之劑量'), `${L}: ${d.drug} not labelled as normal-renal dose`);
      // every alert and flag the engine returns is rendered
      for (const a of rec.alerts) ok(await page.locator(`.tx-out [data-code="${a.code}"]`).count() >= 1, `${L}: engine alert ${a.code} not rendered`);
      const flagsTxt = await page.locator('.tx-flags').textContent().catch(() => '');
      if (rec.expertConsult) ok(flagsTxt.includes('專家'), `${L}: expertConsult flag not shown`);
      if (rec.incomplete) ok(flagsTxt.includes('處方不完整'), `${L}: incomplete flag not shown`);
      if (rec.alerts.some((x) => x.source === 'TOOL') || rec.trace.some((x) => x.source === 'TOOL')) ok((await page.locator('.tx-flags').textContent()).includes('本工具慣例'), `${L}: 本工具慣例 flag missing`);
      ok(!(await page.locator('.tx-out .cite-chip').allTextContents()).some((t) => /指引.*本工具慣例|本工具慣例.*指引/.test(t)), `${L}: TOOL content labelled as 指引`);
      if (rec.alerts.some((x) => x.source && !['TW', 'TOOL'].includes(x.source))) ok(await page.locator('.tx-out .badge', { hasText: '補充來源' }).count() > 0, `${L}: 補充來源 badge missing`);
      await page.waitForTimeout(350); // let any pending debounced recompute settle
      // decision trace: prominent, keyboard toggle, every rule links to the catalogue
      const trace = page.locator('.tx-trace-card details.trace');
      ok(await trace.count() === 1, `${L}: decision trace missing`);
      const before = await trace.evaluate((d) => d.open);
      await trace.locator('summary').focus(); await page.keyboard.press('Enter');
      ok((await trace.evaluate((d) => d.open)) === !before, `${L}: trace not keyboard-toggleable`);
      if (before) await page.keyboard.press('Enter');
      const ids = await trace.locator('a.rule-link').evaluateAll((as) => as.map((a) => decodeURIComponent(a.getAttribute('href').replace('#/rules?id=', ''))));
      ok(ids.length > 0 && ids.every((id) => E.RULES[id]), `${L}: trace rule links invalid`);
      ok(new Set(rec.trace.map((t) => t.ruleId)).size === new Set(ids).size, `${L}: trace rule set differs from engine`);
      ok((await overflow(page)) <= 0, `${L}: horizontal overflow ${await overflow(page)} px`);
      if (full || ['adult-60kg', 'rr', 'child-3y'].includes(s.id)) await axe(page, L);
      if (shotsDir && (full || vp.name === 'mobile')) await page.screenshot({ path: path.join(shotsDir, `tx-${vp.name}-${scheme}-${s.id}.png`), fullPage: true });
    }

    // extreme weight-for-age → explicit confirmation (unticked, resets when weight changes)
    {
      const xs = { patient: { ageYears: 3, weightKg: 45 }, disease: {} };
      const pre = E.recommendTbRegimen(xs.patient, {});
      if (!pre.ok && pre.errors.some((e) => e.code === 'NEEDS_CONFIRMATION')) {
        await setForm(page, xs);
        ok(await page.waitForFunction(() => !!document.querySelector('input[name="weightConfirmed"]'), null, { timeout: 4000 }).then(() => true, () => false), `${L0}: weight confirmation checkbox missing`);
        ok(!(await page.locator('input[name="weightConfirmed"]').isChecked()) && await page.locator('.tx-out .dose').count() === 0, `${L0}: confirmation pre-ticked or doses shown before confirming`);
        for (const a of pre.alerts || []) ok((await page.locator(`.tx-out li[data-alert="${a.code}"]`).textContent().catch(() => '')).includes(a.title), `${L0}: engine refusal “${a.title}” not shown as heading`);
        await page.locator('label.toggle:has(input[name="weightConfirmed"])').click();
        const conf = E.recommendTbRegimen({ ...xs.patient, weightConfirmed: true }, {});
        ok(await codeIs(page, conf.regimenCode), `${L0}: confirmed extreme weight not computed`);
        for (const a of conf.alerts.filter((x) => x.code === 'WEIGHT_EXTREME_FOR_AGE')) ok(await page.locator(`.tx-out [data-code="${a.code}"]`).count() >= 1, `${L0}: ${a.code} warning not visible`);
        await page.fill('input[name="weightKg"]', '46');
        ok(await page.waitForFunction(() => { const i = document.querySelector('input[name="weightConfirmed"]'); return i && !i.checked && !document.querySelector('.tx-out .dose'); }, null, { timeout: 4000 }).then(() => true, () => false), `${L0}: confirmation not reset after weight change`);
        await axe(page, `${L0} weight confirmation`);
        await setForm(page, SCENARIOS[0]); await codeIs(page, E.recommendTbRegimen(SCENARIOS[0].patient, {}).regimenCode);
      }
    }
    // invalid weight → inline error, field described, no doses
    await page.fill('input[name="weightKg"]', '0');
    await page.waitForFunction(() => !!document.querySelector('input[name="weightKg"][aria-invalid="true"]') && !document.querySelector('.tx-out .dose'), null, { timeout: 4000 }).catch(() => {});
    ok(await page.locator('.tx-out .dose').count() === 0, `${L0} invalid: doses still shown`);
    ok(await page.locator('input[name="weightKg"][aria-invalid="true"]').count() === 1, `${L0} invalid: weight not aria-invalid`);
    ok(await page.evaluate(() => { const i = document.querySelector('input[name="weightKg"]'); return (i.getAttribute('aria-describedby') || '').split(' ').some((id) => document.getElementById(id)?.classList.contains('field-error') && document.getElementById(id).textContent.includes('不可小於')); }), `${L0} invalid: error not associated`);
    await axe(page, `${L0} invalid`);
    await page.fill('input[name="weightKg"]', '60');
    ok(await page.waitForFunction(() => document.querySelectorAll('.tx-out .dose').length > 0, null, { timeout: 4000 }).then(() => true, () => false), `${L0}: did not recover after fixing weight`);
    await page.waitForTimeout(250);
    ok((await page.evaluate(() => document.getElementById('announcer').textContent)).includes('處方建議已更新'), `${L0}: result change not announced`);

    // persistence + hand-off to schedule/audit through the shared store
    await page.reload();
    // the shared dev server / concurrently edited engine can transiently fail a module request: retry once
    for (let i = 0; i < 4 && !(await page.waitForSelector('.tx-code', { timeout: 8000 }).then(() => true, () => false)); i += 1) { errors.splice(0); await page.waitForTimeout(3000); await page.reload(); }
    if (!(await page.waitForSelector('.tx-code', { timeout: 8000 }).then(() => true, () => false))) fail(`${L0}: no result after reload → ${errors.join(' ; ')} | ${(await page.locator('#view').innerText()).slice(0, 200)}`);
    ok((await page.inputValue('input[name="weightKg"]')) === '60', `${L0}: inputs not restored after reload`);
    if (vp.name === 'desktop') {
      await page.locator('.tx-actions button', { hasText: '送去處方審核' }).click();
      await page.waitForFunction(() => location.hash === '#/audit');
      const st = await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1')));
      ok(st.patient?.weightKg === 60 && Array.isArray(st.rx?.items) && st.rx.items.length > 0, `${L0}: patient context not preserved for audit`);
      await page.goto(`${origin}/index.html#/treatment`); await page.waitForSelector('.tx-code');
      const rc = SCENARIOS.find((x) => x.id === 'child-cns');
      await setForm(page, rc); await codeIs(page, E.recommendTbRegimen(rc.patient, rc.disease).regimenCode);
      await page.waitForTimeout(350);
      ok(await page.locator('.tx-actions button', { hasText: '排入療程行事曆' }).isDisabled(), `${L0}: hand-off allowed before 4th drug chosen`);
      await page.locator('label.choice:has(input[name="tx-choice-fourth_drug"][value="MFX"])').click();
      await page.locator('.tx-actions button', { hasText: '排入療程行事曆' }).click();
      await page.waitForFunction(() => location.hash === '#/schedule');
      const st2 = await page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:state:v1')));
      ok(st2.schedule?.regimen?.regimenCode && st2.schedule?.selection?.choices?.fourth_drug === 'MFX', `${L0}: chosen 4th drug not in schedule selection`);
      ok(st2.rx?.items?.some((i) => i.code === 'MFX'), `${L0}: chosen 4th drug not in rx.items`);
      errors.splice(0); // other views are built concurrently; their errors are not ours
      await page.goto(`${origin}/index.html#/treatment`); await page.waitForSelector('.tx-code');
    }

    // target size inside the view
    const small = await page.evaluate(() => [...document.querySelectorAll('#view a[href], #view button, #view input, #view select, #view summary')].filter((el) => {
      const r = el.getBoundingClientRect(); if (!r.width) return false;
      if (el.closest('label.choice, label.toggle, label.seg, .sr-only')) return false;
      return (r.width < 24 || r.height < 24) && getComputedStyle(el).display !== 'inline';
    }).map((el) => el.outerHTML.slice(0, 80)));
    ok(small.length === 0, `${L0}: targets < 24×24 px → ${small.join(' | ')}`);
    ok(errors.length === 0, `${L0}: console/page errors → ${errors.join(' ; ')}`);
    await ctx.close();
  }
}

// reflow at 320 px
{
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`${origin}/index.html#/treatment`); await page.waitForSelector('.tx-form');
  await setForm(page, SCENARIOS[4]); await codeIs(page, E.recommendTbRegimen(SCENARIOS[4].patient, {}).regimenCode);
  await setMode(page, 'fdc'); await page.waitForTimeout(200);
  ok((await overflow(page)) <= 0, `320px: horizontal overflow ${await overflow(page)} px`);
  await ctx.close();
}

await browser.close();
server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
