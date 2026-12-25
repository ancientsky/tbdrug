// UI scenario + accessibility test for #/drtb（抗藥性結核：處方建議／處方檢核／療程事件）. Playwright + axe-core.
//   node tests/ui/drtb.mjs [--shots <dir>]
// The form is driven like a user would; the inputs the page saved (localStorage) are then replayed through
// js/engine in Node and every status, dose text, verdict, finding and outcome in the DOM is compared with it.
// Also: RR-referral handoff from #/treatment, report button content, keyboard operation, persistence, print,
// no console errors / CSP violations / external requests, no horizontal overflow, zero axe violations
// (WCAG 2.x A/AA) at 1280 px and 390 px in light and dark.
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
process.on('exit', () => server.kill());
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
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('tbdrug:drtb:v1') || '{}'));
const WAIT = 480; // 表單去抖動 300 ms ＋ 重繪

/* ───────── scenarios：ui = 要在畫面上操作的欄位；expect = 臨床上必須成立的事（另與引擎逐項比對） ───────── */
const SCENARIOS = [
  { id: 'adult-fq-s', name: '成人 60 kg、FQ 敏感（最短路徑）', ui: { age: 40, weight: 60, sex: 'M', dst: { fq: 'S' } },
    expect: { classification: 'RR-TB', eligible: ['BPALM'], first: 'BPALM' } },
  { id: 'pregnant', name: '懷孕 28 歲 55 kg、FQ 敏感', ui: { age: 28, weight: 55, sex: 'F', pregnant: true, dst: { fq: 'S' } },
    expect: { excluded: ['BPALM', 'BPAL', 'BPALC'], noPa: true } },
  { id: 'child-8y', name: '8 歲 22 kg 兒童、FQ 敏感', ui: { age: 8, weight: 22, dst: { fq: 'S' } },
    expect: { excluded: ['BPALM', 'BPAL', 'BPALC'], noPa: true } },
  { id: 'pre-xdr', name: 'pre-XDR：INH、FQ 抗藥', ui: { age: 45, weight: 62, sex: 'M', dst: { fq: 'R', inh: 'R' } },
    expect: { classification: 'pre-XDR-TB', excluded: ['BPALM'] } },
  { id: 'xdr', name: 'XDR：FQ＋LZD 抗藥', ui: { age: 50, weight: 58, sex: 'M', dst: { fq: 'R', inh: 'R', lzd: 'R' } },
    expect: { classification: 'XDR-TB', expertSelect: true } },
  { id: 'renal', name: 'CCr <30、FQ 抗藥（長程處方之腎功能調整）', ui: { age: 60, weight: 55, sex: 'M', renal: 'ccr_lt30', dst: { fq: 'R' } },
    expect: { renalAdjusted: true } },
  { id: 'child-18kg', name: '5 歲 18 kg 兒童、FQ 敏感（delamanid 早晚劑量不同）', ui: { age: 5, weight: 18, dst: { fq: 'S' } },
    expect: { eligible: ['BDLLFXC'], split: { option: 'BDLLFXC', drug: 'DLM', am: 50, pm: 25, daily: 75 } } },
  { id: 'pa-under-30kg', name: '15 歲 28 kg、FQ 敏感（pretomanid 體重分級）', ui: { age: 15, weight: 28, sex: 'F', dst: { fq: 'S' } },
    expect: { criterion: { option: 'BPALM', id: 'pa_weight', result: 'caution' } } },
  { id: 'labs-lzd', name: 'Hb 7、身高 170、SSRI 併用', ui: { age: 40, weight: 60, sex: 'M', height: 170, dst: { fq: 'S' }, labs: { hb: 7 }, comeds: { ssriOrMaoi: 'Y' } }, expect: {} },
];

async function openForm(page) { await page.evaluate(() => document.querySelectorAll('.dr-form details').forEach((d) => { d.open = true; })); }
async function setForm(page, ui) {
  await page.click('[data-act="reset"]');
  await page.waitForTimeout(60);
  await openForm(page);
  await page.fill('input[name="dr-ageYears"]', String(ui.age));
  await page.fill('input[name="dr-weightKg"]', String(ui.weight));
  if (ui.height) await page.fill('input[name="dr-heightCm"]', String(ui.height));
  if (ui.sex) await page.locator(`input[name="dr-sex"][value="${ui.sex}"]`).check({ force: true });
  if (ui.pregnant) await page.locator('label.toggle:has(input[name="dr-pregnant"])').click();
  if (ui.renal) await page.selectOption('select[name="dr-renal"]', ui.renal);
  for (const [k, v] of Object.entries(ui.dst || {})) await page.locator(`input[name="dr-dst-${k}"][value="${v}"]`).check({ force: true });
  for (const [k, v] of Object.entries(ui.labs || {})) await page.fill(`input[name="dr-${k}"]`, String(v));
  for (const [k, v] of Object.entries(ui.comeds || {})) await page.locator(`input[name="dr-co-${k}"][value="${v}"]`).check({ force: true });
  await page.waitForTimeout(WAIT);
}

/** 畫面上的處方建議 ↔ 引擎輸出（以頁面保存的輸入重算）。 */
async function compareRecommendation(page, s, label) {
  const st = await stored(page);
  ok(st.patient?.ageYears === s.ui.age && st.patient?.weightKg === s.ui.weight, `${label}: saved patient does not match the form (${JSON.stringify(st.patient)})`);
  for (const [k, v] of Object.entries(s.ui.dst || {})) ok(st.dr?.dst?.[k] === v, `${label}: saved dst.${k} is ${st.dr?.dst?.[k]}, expected ${v}`);
  ok(st.dr?.dst?.rmp === 'R', `${label}: rmp must be fixed to R`);
  // 未填者不得被當成正常：未操作的三態欄位不應出現在引擎輸入中
  ok(!('cavity' in st.dr) && !('priorExposure' in st.dr) && !('cardiacRisk' in st.dr) && (s.ui.labs ? true : !('labs' in st.dr)), `${label}: untouched tri-state inputs must stay unknown (${JSON.stringify(st.dr)})`);
  const rec = E.recommendDrTb(st.patient, st.dr);
  ok(rec.ok, `${label}: engine rejected the saved inputs → ${JSON.stringify(rec.errors)}`);
  if (!rec.ok) return null;
  const dom = await page.evaluate(() => ({
    classification: document.querySelector('[data-testid="classification"]')?.textContent,
    tmtc: document.querySelector('[data-testid="tmtc"]')?.textContent || '',
    preferred: [...document.querySelectorAll('[data-testid="preferred"] ol > li strong')].map((n) => n.textContent),
    groups: [...document.querySelectorAll('.dr-group')].map((g) => g.dataset.group),
    options: [...document.querySelectorAll('.dr-opt')].map((o) => ({
      id: o.dataset.option, status: o.dataset.status, source: o.dataset.source, open: o.open, group: o.closest('.dr-group')?.dataset.group,
      summary: o.querySelector('summary').textContent,
      whoBadge: !!o.querySelector('summary [data-source="WHO"]'),
      criteria: [...o.querySelectorAll('.dr-crit')].map((c) => ({ id: c.dataset.criterion, result: c.dataset.result, badge: c.querySelector('.badge')?.textContent, hasIcon: !!c.querySelector('.badge svg'), rule: c.querySelector('a.rule-link')?.getAttribute('href') })),
      phases: [...o.querySelectorAll('.dr-opt-body > .dr-sec .dr-phase')].map((ph) => ({ id: ph.dataset.phase, rows: [...ph.querySelectorAll('tbody tr')].map((r) => ({ drug: r.dataset.drug, dose: r.querySelector('.dr-dose')?.textContent, doseMg: r.querySelector('.dr-dose')?.dataset.dose, avail: r.querySelector('.dr-avail')?.dataset.avail, licence: r.querySelector('.dr-avail')?.dataset.licence, cdcDate: r.querySelector('.dr-cdc')?.dataset.cdcDate, split: r.querySelector('.dr-split') ? { ...r.querySelector('.dr-split').dataset, text: r.querySelector('.dr-split').textContent } : null, text: r.textContent })) })),
      ats: [...o.querySelectorAll('.dr-ats [data-ats]')].map((n) => ({ id: n.dataset.ats, text: n.textContent, badge: n.querySelector('[data-source="ATS"]')?.textContent, rule: n.querySelector('a.rule-link')?.getAttribute('href') })),
      needs: Object.fromEntries([...o.querySelectorAll('.dr-need li')].map((n) => [n.dataset.needSource, { n: n.dataset.need, badge: n.querySelector('.badge')?.dataset.source }])),
      build: o.querySelector('.dr-build') ? { need: o.querySelector('.dr-build').dataset.needFromC, expert: o.querySelector('.dr-build').dataset.expertSelect, text: o.querySelector('.dr-build').textContent } : null,
      anyDose: [...o.querySelectorAll('.dr-dose')].some((n) => n.dataset.dose !== ''),
      useBtn: !!o.querySelector('[data-use]'),
    })),
  }));
  ok(dom.classification === rec.classification, `${label}: classification shows "${dom.classification}", engine ${rec.classification}`);
  ok(dom.tmtc.includes(rec.tmtc.note) && rec.tmtc.note === E.DR_TMTC_NOTE, `${label}: TMTC notice missing or not the engine text`);
  const byId = Object.fromEntries(rec.options.map((o) => [o.id, o]));
  ok(JSON.stringify(dom.preferred) === JSON.stringify(rec.preferred.map((id) => byId[id].name)), `${label}: preferred order differs → ${dom.preferred.join(' > ')}`);
  ok(dom.options.length === rec.options.length, `${label}: ${dom.options.length} option cards, engine has ${rec.options.length}`);
  for (const d of dom.options) {
    const o = byId[d.id];
    if (!o) { fail(`${label}: unknown option card ${d.id}`); continue; }
    ok(d.status === o.status && d.group === o.status, `${label} ${d.id}: card status ${d.status}/group ${d.group}, engine ${o.status}`);
    ok(d.summary.includes(o.statusLabel) && d.summary.includes(o.name) && d.summary.includes(o.shortCode), `${label} ${d.id}: summary lacks name/code/status text`);
    ok(d.source === o.source && d.whoBadge === (o.source === 'WHO'), `${label} ${d.id}: source badge wrong (${d.source}, WHO badge ${d.whoBadge})`);
    ok(d.criteria.length === o.criteria.length, `${label} ${d.id}: ${d.criteria.length} criteria shown, engine ${o.criteria.length}`);
    o.criteria.forEach((c, i) => {
      const x = d.criteria[i] || {};
      ok(x.id === c.id && x.result === c.result && x.badge === c.resultLabel && x.hasIcon, `${label} ${d.id}: criterion ${c.id} shows ${x.result}/${x.badge} (icon ${x.hasIcon}), engine ${c.result}`);
      ok(x.rule === `#/rules?id=${encodeURIComponent(c.ruleId)}`, `${label} ${d.id}: criterion ${c.id} rule link ${x.rule}`);
    });
    if (o.status === 'excluded') { ok(!d.anyDose && !d.useBtn && !d.open, `${label} ${d.id}: excluded option must be collapsed and show no dose/prefill`); continue; }
    ok(d.phases.length === o.phases.length, `${label} ${d.id}: ${d.phases.length} phases shown, engine ${o.phases.length}`);
    o.phases.forEach((ph, i) => {
      const rows = d.phases[i]?.rows || [];
      ok(rows.length === ph.drugs.length, `${label} ${d.id}/${ph.id}: ${rows.length} dose rows, engine ${ph.drugs.length}`);
      ph.drugs.forEach((dr, j) => {
        const r = rows[j] || {};
        ok(r.drug === dr.drug && norm(r.dose) === norm(dr.doseText) && r.doseMg === (dr.doseMg == null ? '' : String(dr.doseMg)), `${label} ${d.id}/${ph.id}: ${dr.drug} shows "${r.dose}", engine "${dr.doseText}"`);
        ok(r.avail === dr.availability.status, `${label} ${d.id}: ${dr.drug} availability ${r.avail}, engine ${dr.availability.status}`);
        if (dr.tablets?.text) ok(norm(r.text).includes(norm(dr.tablets.text)), `${label} ${d.id}: ${dr.drug} tablets text missing`);
        if (dr.basis?.rangeText) ok(norm(r.text).includes(norm(dr.basis.rangeText)), `${label} ${d.id}: ${dr.drug} basis text missing`);
        for (const a of dr.alt || []) if (a.note) ok(norm(r.text).includes(norm(a.note)), `${label} ${d.id}: ${dr.drug} alternative-source note missing`);
        if (dr.renal) ok(norm(r.text).includes(norm(dr.renal.text)), `${label} ${d.id}: ${dr.drug} renal note missing`);
        const av = dr.availability;
        ok(r.licence === (av.licence || '') && r.text.includes(av.licenceLabel || E.DR_LICENCE_LABEL[av.licence]) && (av.licenceNos || []).every((n) => r.text.includes(n)) && (!av.licenceSummary || r.text.includes(av.licenceSummary)), `${label} ${d.id}: ${dr.drug} licence label / numbers / summary missing (${r.licence})`);
        if (av.nhi) ok(/健保給付品項/.test(r.text) && (typeof (av.nhi.summary ?? av.nhi) !== 'string' || r.text.includes(av.nhi.summary ?? av.nhi)), `${label} ${d.id}: ${dr.drug} NHI summary missing`);
        if (av.product) ok(r.text.includes(av.product), `${label} ${d.id}: ${dr.drug} product missing`);
        if (av.access) ok(norm(r.text).includes(norm(av.access)), `${label} ${d.id}: ${dr.drug} access route missing`);
        if (av.cdc) ok(r.cdcDate === av.cdc.date && r.text.includes(av.cdc.doc) && r.text.includes(av.cdc.quote), `${label} ${d.id}: ${dr.drug} CDC document/date/quote missing`);
        if (dr.split) ok(r.split && r.split.am === String(dr.split.amMg) && r.split.pm === String(dr.split.pmMg) && r.split.daily === String(dr.dailyMg) && r.split.text.includes(`早上 ${dr.split.amMg} mg`) && r.split.text.includes(`晚上 ${dr.split.pmMg} mg`) && r.split.text.includes(`每日總量 ${dr.dailyMg} mg`), `${label} ${d.id}: ${dr.drug} 早／晚 doses and daily total not shown`);
        else ok(!r.split, `${label} ${d.id}: ${dr.drug} shows a split dose the engine did not give`);
      });
    });
    ok(d.ats.length === (o.atsNotes || []).length && (o.atsNotes || []).every((n, i) => d.ats[i].id === n.id && d.ats[i].text.includes(n.title) && d.ats[i].text.includes(n.detail) && d.ats[i].badge === 'ATS 補充｜台灣指引未收載' && d.ats[i].text.includes(n.cite.label) && d.ats[i].rule === `#/rules?id=${encodeURIComponent(n.ruleId)}`), `${label} ${d.id}: ATS notes differ from engine (${d.ats.length} shown)`);
    if (o.build) {
      ok(d.needs.TW?.n === String(o.build.needFromC) && d.needs.WHO?.n === String(o.build.needFromCWho) && d.needs.ATS?.n === String(o.build.needFromCAts) && ['TW', 'WHO', 'ATS'].every((k) => d.needs[k].badge === k), `${label} LONG: need-from-C by source shows ${JSON.stringify(d.needs)}`);
      ok(d.build && d.build.need === String(o.build.needFromC) && d.build.expert === String(!!o.build.expertSelect), `${label} LONG: build panel need=${d.build?.need}, engine ${o.build.needFromC}`);
      ok(d.build.text.includes('由專家') && d.build.text.includes(`目前計為有效藥：${o.build.effectiveCount} 種`), `${label} LONG: build panel wording`);
      for (const g of [...o.build.groupA, ...o.build.groupB, ...o.build.groupC]) for (const it of g.items) ok(d.build.text.includes(it.name) && d.build.text.includes(it.stateLabel), `${label} LONG: ${it.drug} state missing`);
    }
  }
  const ex = s.expect || {};
  if (ex.classification) ok(rec.classification === ex.classification, `${label}: expected ${ex.classification}, engine ${rec.classification}`);
  for (const id of ex.eligible || []) ok(byId[id].status === 'eligible', `${label}: ${id} should be eligible, is ${byId[id].status}`);
  for (const id of ex.excluded || []) ok(byId[id].status === 'excluded', `${label}: ${id} should be excluded, is ${byId[id].status}`);
  if (ex.first) ok(rec.preferred[0] === ex.first && dom.options.find((o) => o.id === ex.first)?.open, `${label}: ${ex.first} should be first and expanded`);
  if (ex.split) { const row = dom.options.find((o) => o.id === ex.split.option)?.phases.flatMap((ph) => ph.rows).find((x) => x.drug === ex.split.drug); ok(row?.split?.am === String(ex.split.am) && row.split.pm === String(ex.split.pm) && row.split.daily === String(ex.split.daily), `${label}: ${ex.split.drug} should show 早 ${ex.split.am}／晚 ${ex.split.pm}`); }
  if (ex.criterion) { const c = dom.options.find((o) => o.id === ex.criterion.option)?.criteria.find((x) => x.id === ex.criterion.id); ok(c?.result === ex.criterion.result, `${label}: criterion ${ex.criterion.id} should be ${ex.criterion.result}, shows ${c?.result}`); }
  if (ex.noPa) ok(!dom.options.some((o) => o.status !== 'excluded' && o.phases.some((ph) => ph.rows.some((r) => r.drug === 'Pa' && r.doseMg !== ''))), `${label}: a pretomanid dose is shown`);
  if (ex.expertSelect) { const L = dom.options.find((o) => o.id === 'LONG'); ok(L?.build?.expert === 'true' && L.build.text.includes('處方須由專家個別設計'), `${label}: XDR must be expert-select`); }
  if (ex.renalAdjusted) ok(await page.evaluate(() => [...document.querySelectorAll('.dr-opt[data-option="LONG"] .dr-c-renal')].some((n) => n.textContent.includes('已依腎功能調整'))), `${label}: no renal-adjusted dose line shown`);
  return rec;
}

const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {});
if (shotsDir) await mkdir(shotsDir, { recursive: true });
const t0 = Date.now();

async function newPage(vp, scheme) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) errors.push(`external request: ${r.url()}`); });
  await page.goto(`${origin}/index.html#/drtb`);
  await page.waitForSelector('.dr-result-card');
  return { ctx, page, errors };
}
const shot = async (page, name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage: true }); };
const tab = (page, name) => page.click(`.dr-tabs [role="tab"]:has-text("${name}")`);

/* ───────── 1. desktop / light：全部情境＋互動 ───────── */
{
  const label = 'desktop/light';
  console.log(`▸ ${label}`);
  const { ctx, page, errors } = await newPage({ width: 1280, height: 900 }, 'light');

  // 初始：只有等待訊息，沒有任何劑量；TMTC 提示已在
  ok((await page.locator('.dr-dose').count()) === 0 && (await page.locator('[data-out="recommend"] .tx-waiting').count()) === 1, `${label}: empty form should show a waiting message and no dose`);
  ok((await page.textContent('[data-testid="tmtc"]')).includes(E.DR_TMTC_NOTE), `${label}: TMTC notice (engine DR_TMTC_NOTE) not visible before any input`);
  ok((await page.locator('#sidenav a[data-route="drtb"]').textContent()).includes('抗藥性結核'), `${label}: nav entry missing`);
  ok(await page.evaluate(() => { const ids = [...document.querySelectorAll('#sidenav a[data-route]')].map((a) => a.dataset.route); return ids.indexOf('drtb') > ids.indexOf('treatment') && ids.indexOf('drtb') === ids.indexOf('audit') + 1; }), `${label}: nav entry is not placed after treatment/audit`);
  ok(await page.evaluate((x) => Object.entries(x.co).every(([k, lab]) => document.querySelector(`input[name="dr-co-${k}"]`)?.closest('fieldset, .field')?.textContent.includes(lab)) && JSON.stringify([...document.querySelectorAll('input[name^="dr-exp-"]')].map((i) => i.value)) === JSON.stringify(x.ex), { co: E.DR_COMED_LABELS, ex: E.DR_PRIOR_EXPOSURE_DRUGS.map((d) => d.key) }), `${label}: comed labels / prior-exposure drugs are not the engine's`);
  await axe(page, `${label} empty`);

  for (const s of SCENARIOS) {
    await setForm(page, s.ui);
    await compareRecommendation(page, s, `${label} [${s.id}]`);
    ok((await overflow(page)) <= 0, `${label} [${s.id}]: horizontal overflow of ${await overflow(page)} px`);
    if (['adult-fq-s', 'xdr'].includes(s.id)) { await page.evaluate(() => document.querySelectorAll('.dr-form details').forEach((d) => { d.open = false; })); await shot(page, `desktop-light-recommend-${s.id}`); }
    if (s.id === 'labs-lzd') {
      const st = await stored(page);
      ok(st.dr.labs?.hb === 7 && st.dr.comeds?.ssriOrMaoi === true && st.patient.heightCm === 170, `${label}: labs/comeds/height not saved as entered`);
      ok(await page.evaluate(() => document.querySelector('.dr-opt[data-option="BPALM"] .dr-crit[data-criterion="lzd_avoid"]')?.dataset.result === 'fail'), `${label}: Hb 7 should fail the linezolid-avoid criterion of BPaLM`);
    }
  }
  ok(errors.length === 0, `${label}: console/page errors → ${errors.join(' ; ')}`);

  // 輸入驗證：格式錯誤時不顯示任何劑量
  await setForm(page, SCENARIOS[0].ui);
  await page.fill('input[name="dr-weightKg"]', '999'); await page.locator('input[name="dr-weightKg"]').blur(); await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-dose').count()) === 0 && (await page.getAttribute('input[name="dr-weightKg"]', 'aria-invalid')) === 'true', `${label}: invalid weight must suppress all doses and mark the field`);
  await page.fill('input[name="dr-weightKg"]', '60'); await page.waitForTimeout(WAIT);

  // 鍵盤：分頁方向鍵、處方卡 Enter 展開、規則連結
  await page.focus('.dr-tabs [role="tab"][aria-selected="true"]'); await page.keyboard.press('ArrowRight');
  ok(await page.evaluate(() => document.activeElement.getAttribute('aria-selected') === 'true' && document.activeElement.textContent === '處方檢核'), `${label}: ArrowRight did not move to 處方檢核`);
  await page.keyboard.press('ArrowLeft');
  const exSel = '.dr-opt[data-status="excluded"]';
  await page.focus(`${exSel} > summary`);
  ok(await page.evaluate(() => { const cs = getComputedStyle(document.activeElement); return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2; }), `${label}: option summary has no visible focus ring`);
  await page.keyboard.press('Enter');
  ok(await page.evaluate((sel) => document.querySelector(sel).open && !!document.querySelector(`${sel} .dr-crit.is-fail`), exSel), `${label}: excluded option not expandable by keyboard / no fail reason`);
  const href = await page.getAttribute(`${exSel} .dr-crit.is-fail a.rule-link`, 'href');
  ok(/^#\/rules\?id=DR-/.test(href || ''), `${label}: fail criterion rule link is ${href}`);
  ok(E.RULES[decodeURIComponent((href || '').split('id=')[1] || '')] != null, `${label}: rule link ${href} is not in the rule catalogue`);
  // 展開狀態在重新計算後保留
  await page.fill('input[name="dr-weightKg"]', '61'); await page.waitForTimeout(WAIT);
  ok(await page.evaluate((sel) => document.querySelector(sel).open, exSel), `${label}: expanded option collapsed after recalculation`);
  await page.fill('input[name="dr-weightKg"]', '60'); await page.waitForTimeout(WAIT);

  // 回報問題（處方建議）
  await page.click('[data-out="recommend"] .report-btn');
  await page.waitForSelector('dialog[open]');
  await page.check('#report-synthetic');
  let report = await page.textContent('dialog .report-detail-preview');
  ok(report.includes('抗藥性結核｜處方建議（#/drtb）') && report.includes('recommendDrTb(patient, dr)') && report.includes('"weightKg": 60') && report.includes('"fq": "S"'), `${label}: report lacks replayable recommend inputs`);
  ok(report.includes('### 觸發的規則') && report.includes('DR-CLASS') && report.includes('BPaLM') && report.includes('400 mg'), `${label}: report lacks summary / rule ids`);
  ok(!/姓名|病歷號碼：/.test(report.split('### 環境')[0].replace(/請勿.*$/m, '')), `${label}: report seems to contain personal-data fields`);
  { // 報告中的輸入可直接重跑引擎
    const json = report.split('### 輸入資料（可重現）')[1].split('```json')[1].split('```')[0];
    const inp = JSON.parse(json); const again = E.recommendDrTb(inp.patient, inp.dr);
    ok(again.ok && again.classification === 'RR-TB', `${label}: report inputs are not engine-replayable`);
  }
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog', { state: 'detached' });

  // 處方檢核：由建議處方帶入 → 逐項比對相符（無 danger）
  await page.evaluate(() => { document.querySelector('.dr-opt[data-option="BPALM"]').open = true; });
  await page.click('[data-use="BPALM"]'); await page.waitForTimeout(WAIT);
  ok(await page.evaluate(() => document.querySelector('.dr-tabs [role="tab"][aria-selected="true"]').textContent === '處方檢核' && document.activeElement.classList.contains('dr-tab-h')), `${label}: prefill did not switch to the audit tab / move focus`);
  const auditOf = async () => { const st = await stored(page); const a = st.audit; const rx = { regimenId: a.regimenId, items: a.rows.filter((r) => r.drug).map((r) => ({ drug: r.drug, doseMg: r.doseMg, frequency: r.frequency, ...(r.frequency === 'am_pm' ? { pmDoseMg: r.pmDoseMg } : {}) })) }; if (a.week != null) rx.weekOfTreatment = a.week; if (a.planned != null) rx.plannedTotalWeeks = a.planned; if (a.bdqScheme) rx.bdqScheme = a.bdqScheme; return { rx, res: E.auditDrTbPrescription(st.patient, st.dr, rx) }; };
  const auditDom = () => page.evaluate(() => ({
    verdict: document.querySelector('.dr-audit-result')?.dataset.verdict, label: document.querySelector('[data-testid="verdict"]')?.textContent, qualifier: document.querySelector('[data-testid="qualifier"]')?.textContent || '',
    matched: document.querySelector('[data-testid="matched"]')?.textContent || '', effective: document.querySelector('[data-testid="effective"]')?.textContent || '',
    findings: [...document.querySelectorAll('.au-finding')].map((f) => ({ code: f.dataset.code, level: [...f.classList].find((c) => c.startsWith('level-'))?.slice(6), title: f.querySelector('.au-finding-title').textContent, rule: f.querySelector('a.rule-link')?.getAttribute('href'), hasIcon: !!f.querySelector('.au-finding-icon svg'), cite: !!f.querySelector('.cite-chip, .badge') })),
    rows: [...document.querySelectorAll('.dr-cmp-table tbody tr')].map((r) => ({ drug: r.dataset.drug, result: r.dataset.result, cells: [...r.querySelectorAll('td')].map((c) => c.textContent) })),
  }));
  const checkAudit = async (name) => {
    const { rx, res } = await auditOf(); const d = await auditDom();
    ok(res.ok, `${label} audit ${name}: engine rejected rx → ${JSON.stringify(res.errors)}`); if (!res.ok) return res;
    ok(d.verdict === res.verdict && d.label === res.verdictLabel, `${label} audit ${name}: verdict shows ${d.label}, engine ${res.verdictLabel}`);
    ok(d.qualifier.includes(res.verdictQualifier) && d.qualifier.includes('TMTC 團隊決定'), `${label} audit ${name}: qualifier sentence missing`);
    ok(d.matched.includes(res.matchedRegimen.name) && d.effective.startsWith(`${res.effectiveDrugCount} 種`), `${label} audit ${name}: matched regimen / effective count wrong`);
    ok(JSON.stringify(d.findings.map((f) => [f.level, f.code]).sort()) === JSON.stringify(res.findings.map((f) => [f.level, f.code]).sort()), `${label} audit ${name}: findings differ → ${d.findings.map((f) => f.code).join(',')} vs ${res.findings.map((f) => f.code).join(',')}`);
    for (const f of d.findings) ok(f.hasIcon && f.cite && /^#\/rules\?id=/.test(f.rule || '') && /(不符合／重要|需注意|說明)：/.test(f.title), `${label} audit ${name}: finding ${f.code} lacks icon/text level/citation/rule link`);
    ok(d.rows.length === res.comparison.length && res.comparison.every((c, i) => d.rows[i].drug === c.drug && d.rows[i].result === c.result && norm(d.rows[i].cells[0]) === norm(c.prescribed) && norm(d.rows[i].cells[1]) === norm(c.recommended) && d.rows[i].cells[3].includes(c.resultLabel)), `${label} audit ${name}: comparison table differs from engine`);
    ok(rx.items.length > 0, `${label} audit ${name}: no rows`);
    return res;
  };
  const pass = await checkAudit('prefilled BPaLM');
  ok(pass.verdict === 'caution' && pass.matchedRegimen.id === 'BPALM' && pass.comparison.every((c) => ['ok', 'info'].includes(c.result)) && pass.findings.some((f) => f.code === 'DR_AUD_RENAL_UNKNOWN') && !pass.findings.some((f) => f.level === 'danger'), `${label}: prefilled BPaLM with renal unknown should be "caution" for the unknown only (verdict ${pass.verdict})`);
  // 腎功能填為正常後 → 相符
  await openForm(page); await page.selectOption('select[name="dr-renal"]', 'normal'); await page.waitForTimeout(WAIT);
  const pass2 = await checkAudit('prefilled BPaLM, renal normal');
  ok(pass2.verdict === 'pass' && (await page.textContent('[data-testid="verdict"]')) === E.DR_VERDICT_LABEL.pass, `${label}: prefilled BPaLM should pass (verdict ${pass2.verdict})`);
  await shot(page, 'desktop-light-audit-pass');
  await axe(page, `${label} audit pass`);

  // 處方檢核：不符（LZD 1200 mg、第 5 週 BDQ 仍 400 mg 每日、加入 FQ 抗藥後仍用 MFX）
  await page.fill('input[name="dr-au-week"]', '5');
  const lzdRow = page.locator('.dr-rows li', { has: page.locator('select[name="dr-rx-drug"]') }).nth(2);
  ok((await lzdRow.locator('select[name="dr-rx-drug"]').inputValue()) === 'LZD', `${label}: third prefilled row is not LZD`);
  await lzdRow.locator('input[name="dr-rx-dose"]').fill('1200');
  await page.waitForTimeout(WAIT);
  const bad = await checkAudit('BDQ loading prolonged + LZD 1200');
  ok(bad.verdict === 'fail' && bad.findings.some((f) => f.level === 'danger'), `${label}: expected a failing audit, engine says ${bad.verdict}`);
  ok((await page.textContent('[data-testid="verdict"]')) === E.DR_VERDICT_LABEL.fail, `${label}: fail verdict label not shown`);
  await shot(page, 'desktop-light-audit-fail');
  await axe(page, `${label} audit fail`);
  // 鍵盤新增／刪除處方列
  const before = await page.locator('.dr-rows > li').count();
  await lzdRow.locator('input[name="dr-rx-dose"]').focus(); await page.keyboard.press('Enter');
  ok((await page.locator('.dr-rows > li').count()) === before + 1 && await page.evaluate(() => document.activeElement.name === 'dr-rx-drug'), `${label}: Enter did not add a row and focus it`);
  await page.locator('.dr-rows > li').last().locator('.au-remove').focus(); await page.keyboard.press('Enter');
  ok((await page.locator('.dr-rows > li').count()) === before, `${label}: row not removable by keyboard`);
  // 處方列不完整 → 不檢核
  await lzdRow.locator('input[name="dr-rx-dose"]').fill(''); await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-audit-result').count()) === 0 && (await page.locator('[data-out="audit"] .tx-waiting').count()) === 1, `${label}: incomplete row should pause the audit`);
  await lzdRow.locator('input[name="dr-rx-dose"]').fill('1200'); await page.waitForTimeout(WAIT);
  // 回報問題（處方檢核）
  await page.click('[data-out="audit"] .report-btn'); await page.waitForSelector('dialog[open]');
  await page.check('#report-synthetic');
  report = await page.textContent('dialog .report-detail-preview');
  ok(report.includes('抗藥性結核｜處方檢核') && report.includes('auditDrTbPrescription(patient, dr, rx)') && report.includes('"weekOfTreatment": 5') && report.includes('"doseMg": 1200') && report.includes('DR-AUD'), `${label}: audit report lacks replayable inputs / rule ids`);
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog', { state: 'detached' });

  // ATS 補充（第三層）在 BPaLM 卡片上可見，並標示來源
  await tab(page, '處方建議');
  await page.evaluate(() => { document.querySelector('.dr-opt[data-option="BPALM"]').open = true; });
  ok(await page.isVisible('.dr-opt[data-option="BPALM"] .dr-ats') && (await page.locator('.dr-opt[data-option="BPALM"] .dr-ats [data-source="ATS"]').first().textContent()) === 'ATS 補充｜台灣指引未收載', `${label}: ATS note with its source badge not visible on BPaLM`);
  ok((await page.locator('.dr-opt[data-option="BPALM"] [data-alert="DR_ATS_REFERENCE"]').count()) === 1, `${label}: DR_ATS_REFERENCE alert missing on BPaLM`);

  // 兒童 18 kg：BDLLfxC 之 delamanid 早 50／晚 25 → 帶入處方檢核（am_pm 第二個劑量欄），兩種輸入法皆相符
  const adultState = await stored(page);
  await setForm(page, SCENARIOS.find((x) => x.id === 'child-18kg').ui);
  await page.evaluate(() => { document.querySelector('.dr-opt[data-option="BDLLFXC"]').open = true; });
  await page.click('[data-use="BDLLFXC"]'); await page.waitForTimeout(WAIT);
  const dlmRow = page.locator('.dr-rows > li', { has: page.locator('.au-row-title', { hasText: 'DLM' }) }).first();
  ok((await dlmRow.locator('select[name="dr-rx-freq"]').inputValue()) === 'am_pm' && await dlmRow.locator('input[name="dr-rx-pm"]').isVisible() && (await dlmRow.locator('input[name="dr-rx-dose"]').inputValue()) === '50' && (await dlmRow.locator('input[name="dr-rx-pm"]').inputValue()) === '25', `${label}: DLM am_pm row should be prefilled 早 50／晚 25 with a second dose field`);
  ok((await page.locator('input[name="dr-rx-pm"]:visible').count()) === 1, `${label}: only the am_pm row should show the evening-dose field`);
  let ch = await checkAudit('child BDLLfxC, DLM 早50/晚25');
  ok(ch.ok && ch.comparison.find((c) => c.drug === 'DLM')?.result === 'ok' && ch.comparison.find((c) => c.drug === 'DLM').prescribed.includes('早 50 mg、晚 25 mg') && !ch.findings.some((f) => f.level === 'danger'), `${label}: DLM 早50/晚25 should compare as matching`);
  await shot(page, 'desktop-light-audit-child-ampm');
  await axe(page, `${label} audit child am_pm`);
  // 晚上劑量空白 → 暫停（不送出不完整的 am_pm）
  await dlmRow.locator('input[name="dr-rx-pm"]').fill(''); await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-audit-result').count()) === 0 && (await page.textContent('[data-out="audit"] .tx-waiting')).includes('晚上劑量'), `${label}: am_pm row without an evening dose should pause the audit`);
  // 另一種輸入法：每日總量 75 mg、每日 1 次
  await dlmRow.locator('select[name="dr-rx-freq"]').selectOption('daily');
  ok(!(await dlmRow.locator('input[name="dr-rx-pm"]').isVisible()), `${label}: evening-dose field should hide when frequency is not am_pm`);
  await dlmRow.locator('input[name="dr-rx-dose"]').fill('75'); await page.waitForTimeout(WAIT);
  ch = await checkAudit('child BDLLfxC, DLM 75 daily');
  ok(ch.ok && ch.comparison.find((c) => c.drug === 'DLM')?.result === 'ok', `${label}: DLM 75 mg daily total should also compare as matching`);
  // 錯誤的早晚劑量 → 不相符
  await dlmRow.locator('select[name="dr-rx-freq"]').selectOption('am_pm');
  await dlmRow.locator('input[name="dr-rx-dose"]').fill('50'); await dlmRow.locator('input[name="dr-rx-pm"]').fill('50'); await page.waitForTimeout(WAIT);
  ch = await checkAudit('child BDLLfxC, DLM 早50/晚50');
  ok(ch.ok && ch.comparison.find((c) => c.drug === 'DLM')?.result !== 'ok', `${label}: DLM 早50/晚50 (100 mg/day) should not compare as matching`);
  ok(ch.comparison.every((c) => ['ok', 'info', 'caution', 'fail', 'not_checked'].includes(c.result)), `${label}: unexpected comparison result value`);

  // 藥品可得性與取得管道
  await tab(page, '處方建議');
  await page.click('[data-out="recommend"] [data-act="avail"]');
  ok(await page.evaluate(() => document.activeElement.id === 'dr-avail-h' && document.querySelector('.dr-avail-details').open), `${label}: availability link did not open/focus the table`);
  const avRows = await page.$$eval('.dr-avail-table tbody tr', (rows) => rows.map((r) => ({ drug: r.dataset.drug, avail: r.dataset.avail, licence: r.dataset.licence, tmtc: r.dataset.tmtc, text: r.textContent, nhi: !!r.querySelector('.dr-nhi'), flagIcon: !!r.querySelector('.dr-av-flag svg'), flagText: r.querySelector('.dr-av-flag')?.textContent || '', badgeIcon: !!r.querySelector('.dr-av-status .badge svg') })));
  ok(avRows.length === Object.keys(E.DR_AVAILABILITY).length, `${label}: availability table has ${avRows.length} rows, engine ${Object.keys(E.DR_AVAILABILITY).length}`);
  for (const r of avRows) {
    const av = E.DR_AVAILABILITY[r.drug];
    ok(av && r.avail === av.status && r.licence === av.licence && r.tmtc === String(!!av.tmtcOnly) && r.badgeIcon, `${label}: availability row ${r.drug} status/licence/TMTC differ from engine`);
    if (!av) continue;
    ok((av.licenceNos || []).every((n) => r.text.includes(n)) && (!av.licenceSummary || r.text.includes(av.licenceSummary)), `${label}: availability row ${r.drug} lacks licence numbers / dataset summary`);
    ok(!!av.nhi === r.nhi && (!av.nhi || typeof (av.nhi.summary ?? av.nhi) !== 'string' || r.text.includes(av.nhi.summary ?? av.nhi)), `${label}: availability row ${r.drug} NHI block ${r.nhi ? 'shown without' : 'missing despite'} engine nhi`);
    ok(r.text.includes(av.licenceLabel || E.DR_LICENCE_LABEL[av.licence]) && (av.strengths || []).every((x) => r.text.includes(`${x} mg`)) && r.text.includes(av.confidence) && (!av.access || norm(r.text).includes(norm(av.access))) && (!av.tmtcOnly || r.text.includes('限 TMTC')), `${label}: availability row ${r.drug} lacks licence/strengths/access/confidence`);
    ok(['not_in_taiwan', 'uncertain'].includes(av.status) === (r.flagIcon && r.flagText.length > 0), `${label}: availability row ${r.drug} flag (icon + text) wrong`);
  }
  const pas = avRows.find((r) => r.drug === 'PAS'); const eto = avRows.find((r) => r.drug === 'ETO');
  ok(E.DR_AVAILABILITY.BDQ.licenceNos?.length > 0 && avRows.find((r) => r.drug === 'BDQ').text.includes(E.DR_AVAILABILITY.BDQ.licenceNos[0]), `${label}: BDQ licence number not shown in the availability table`);
  // 健保欄位為後加：以假資料驗證有／無 nhi 時元件都能呈現（不改動引擎）
  ok(await page.evaluate(async () => { const m = await import('./js/views/drtb/result.js'); const a = m.nhiInfo({ listed: true, summary: '測試摘要', items: [{ code: 'X1' }] }); const b = m.nhiInfo('只有文字'); return m.nhiInfo(undefined) === null && m.nhiInfo({}) === null && a.dataset.nhiListed === 'true' && a.textContent.includes('測試摘要') && a.textContent.includes('X1') && !!a.querySelector('.badge svg') && b.textContent.includes('只有文字'); }), `${label}: NHI summary renderer is not robust to present/absent/variant shapes`);
  ok(pas?.avail === 'uncertain' && pas.text.includes('供應不確定') && pas.flagIcon, `${label}: PAS should be shown as 供應不確定 with an icon`);
  ok(eto?.avail === 'not_in_taiwan' && eto.flagText.includes('台灣沒有此藥') && eto.text.includes('台灣無此藥'), `${label}: ETO should be shown as not available in Taiwan`);
  ok((await page.textContent('[data-testid="avail-flagged"]')).includes('PAS'), `${label}: flagged-drug summary lacks PAS`);
  ok((await overflow(page)) <= 0, `${label} availability: horizontal overflow`);
  await shot(page, 'desktop-light-availability');
  await axe(page, `${label} availability table`);
  // 回到成人情境
  await page.evaluate((st) => localStorage.setItem('tbdrug:drtb:v1', JSON.stringify({ ...st, tab: 'event' })), adultState);
  await page.reload(); await page.waitForSelector('.dr-result-card'); await page.waitForTimeout(WAIT);

  // 療程事件：BPaL 第 5 個月培養陽性 → 需專家決定（兩說並列）；BPaLM 之 BDQ 中斷 → 指引未規定
  await tab(page, '療程事件');
  const eventCase = async (regimenId, type, params, name) => {
    await page.selectOption('select[name="dr-ev-regimen"]', regimenId);
    await page.selectOption('select[name="dr-ev-type"]', type);
    for (const [k, v] of Object.entries(params)) { if (k === 'drug') await page.selectOption('select[name="dr-ev-drug"]', v); else await page.fill(`input[name="dr-ev-${k}"]`, String(v)); }
    await page.waitForTimeout(WAIT);
    const st = await stored(page);
    const res = E.drTbCourseEvent(st.patient, st.dr, { regimenId, type, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k === 'dose' ? 'doseMg' : k, v])) });
    ok(res.ok, `${label} event ${name}: engine error ${JSON.stringify(res.errors)}`); if (!res.ok) return res;
    const d = await page.evaluate(() => ({ outcome: document.querySelector('.dr-event-result')?.dataset.outcome, label: document.querySelector('[data-testid="outcome"]')?.textContent, detail: document.querySelector('[data-testid="detail"]')?.textContent, text: document.querySelector('.dr-event-result')?.textContent || '', rule: document.querySelector('.dr-event-result .dr-sec a.rule-link')?.getAttribute('href'), both: !!document.querySelector('.dr-both') }));
    ok(d.outcome === res.outcome && d.label === res.outcomeLabel && norm(d.detail) === norm(res.detail), `${label} event ${name}: shows ${d.label}, engine ${res.outcomeLabel}`);
    ok(res.actions.every((a) => d.text.includes(a)) && d.text.includes(res.title) && d.rule === `#/rules?id=${encodeURIComponent(res.ruleId)}`, `${label} event ${name}: actions/title/rule link missing`);
    return { res, d };
  };
  ok(JSON.stringify(await page.$$eval('select[name="dr-ev-type"] option', (o) => o.filter((x) => x.value).map((x) => [x.value, x.textContent]))) === JSON.stringify(E.DR_EVENT_TYPES.map((t) => [t, E.DR_EVENT_TYPE_LABELS[t].label])), `${label}: event types/labels are not the engine's DR_EVENT_TYPE_LABELS`);
  ok(E.DR_EVENT_TYPES.includes('drug_interruption'), `${label}: engine no longer lists drug_interruption`);
  const e1 = await eventCase('BPAL', 'culture_positive', { month: 5 }, 'BPaL culture+ m5');
  ok(e1.res?.outcome === 'needs_expert' && e1.d.both && e1.d.detail.includes('條文一') && e1.d.detail.includes('條文二'), `${label}: conflicting clauses must be shown side by side`);
  await shot(page, 'desktop-light-event');
  await axe(page, `${label} event`);
  const e2 = await eventCase('ORAL9', 'smear_positive', { month: 4 }, 'ORAL9 smear+ m4');
  ok(e2.res?.outcome === 'modify', `${label}: ORAL9 smear+ at month 4 should be "modify", engine ${e2.res?.outcome}`);
  // 指定藥物之中斷：LZD → 指引未規定；BDQ → 與 bedaquiline 中斷相同之判定
  const e3 = await eventCase('BPALM', 'drug_interruption', { drug: 'LZD', days: 10 }, 'LZD interruption 10 d');
  ok(e3.res?.outcome === 'not_covered' && e3.d.both, `${label}: LZD interruption should be "not covered" with the notice, engine ${e3.res?.outcome}`);
  const e4 = await eventCase('BPALM', 'drug_interruption', { drug: 'BDQ', days: 20 }, 'BDQ interruption 20 d');
  ok(e4.res?.outcome === E.drTbCourseEvent(adultState.patient, adultState.dr, { regimenId: 'BPALM', type: 'bdq_interruption', days: 20 }).outcome, `${label}: BDQ via drug_interruption should match bdq_interruption`);
  // 兩個來源並列：alsoCite 顯示為第二個出處
  const e5 = await eventCase('BPALM', 'missed_doses', { days: 10 }, 'BPaLM missed 10 d');
  ok(e5.res?.alsoCite && await page.evaluate((lab) => { const n = document.querySelector('[data-testid="also-cite"]'); return !!n && n.textContent.includes(lab.also) && document.querySelector('[data-testid="cite"]').textContent.includes(lab.main) && !!n.querySelector('[data-source]'); }, { also: e5.res.alsoCite.label, main: e5.res.cite.label }), `${label}: alsoCite not shown as a second citation`);
  await shot(page, 'desktop-light-event-alsocite');
  await axe(page, `${label} event with alsoCite`);
  await eventCase('BPAL', 'culture_positive', { month: 5 }, 'no alsoCite');
  ok((await page.locator('[data-testid="also-cite"]').count()) === 0, `${label}: second citation shown when the engine gave none`);
  // 選填參數（linezolid 之治療週次）不擋判定
  await page.selectOption('select[name="dr-ev-type"]', 'drug_permanent_stop'); await page.selectOption('select[name="dr-ev-drug"]', 'LZD'); await page.fill('input[name="dr-ev-week"]', ''); await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-event-result').count()) === 1 && await page.isVisible('input[name="dr-ev-week"]'), `${label}: optional week should not block drug_permanent_stop`);
  await page.selectOption('select[name="dr-ev-type"]', 'bdq_interruption'); await page.waitForTimeout(WAIT);
  ok(await page.isVisible('input[name="dr-ev-days"]') && !(await page.isVisible('input[name="dr-ev-month"]')) && (await page.locator('input[name="dr-ev-loading"]').count()) === 3, `${label}: event parameters did not switch`);
  await page.fill('input[name="dr-ev-days"]', ''); await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-event-result').count()) === 0, `${label}: result shown without the required days`);
  await page.fill('input[name="dr-ev-days"]', '9999'); await page.locator('input[name="dr-ev-days"]').blur(); await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-event-result').count()) === 0 && (await page.getAttribute('input[name="dr-ev-days"]', 'aria-invalid')) === 'true', `${label}: days above the engine bound (${E.DR_INPUT_BOUNDS.event.days.max}) should be rejected`);
  await page.fill('input[name="dr-ev-days"]', '10'); await page.waitForTimeout(WAIT);
  await page.click('[data-out="event"] .report-btn'); await page.waitForSelector('dialog[open]');
  await page.check('#report-synthetic');
  report = await page.textContent('dialog .report-detail-preview');
  ok(report.includes('抗藥性結核｜療程事件') && report.includes('drTbCourseEvent(patient, dr, event)') && report.includes('"type": "bdq_interruption"'), `${label}: event report lacks inputs`);
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog', { state: 'detached' });

  // 限制與但書：由結果連過去、只看相關、搜尋
  await tab(page, '處方建議');
  await page.click('[data-out="recommend"] [data-act="limits"]');
  ok(await page.evaluate(() => document.activeElement.id === 'dr-limits-h'), `${label}: limits link did not move focus to the section`);
  const rel = (await stored(page).then((st) => E.recommendDrTb(st.patient, st.dr))).limitations;
  ok((await page.locator('.dr-lim').count()) === rel.length && JSON.stringify(await page.$$eval('.dr-lim', (n) => n.map((x) => x.dataset.code).sort())) === JSON.stringify([...rel].sort()), `${label}: relevant limitations differ from engine`);
  await page.locator('label.toggle:has(input[name="dr-lim-only"])').click();
  ok((await page.locator('.dr-lim').count()) === E.DR_LIMITATIONS.length, `${label}: not all ${E.DR_LIMITATIONS.length} limitations listed`);
  ok(JSON.stringify(await page.$$eval('.dr-lim-group', (g) => g.map((x) => [x.dataset.group, x.querySelectorAll('.dr-lim').length]))) === JSON.stringify(E.DR_LIMITATION_CATEGORIES.map((c) => [c.id, E.DR_LIMITATIONS.filter((l) => l.category === c.id).length]).filter(([, n]) => n > 0)), `${label}: limitations are not grouped by DR_LIMITATION_CATEGORIES in order`);
  ok(JSON.stringify(await page.$$eval('.dr-lim-group > summary', (s) => s.map((x) => x.textContent.replace(/\s*\d+ 項$/, '').trim()))) === JSON.stringify(E.DR_LIMITATION_CATEGORIES.map((c) => c.label)), `${label}: limitation category labels differ`);
  const L0 = E.DR_LIMITATIONS[0];
  ok(await page.evaluate((l) => { const t = document.querySelector(`.dr-lim[data-code="${l.code}"]`).textContent; return t.includes(l.topic) && t.includes(l.statement) && t.includes(l.handling); }, L0), `${label}: limitation ${L0.code} text incomplete`);
  await page.fill('input[name="dr-lim-q"]', 'linezolid');
  const expectHits = E.DR_LIMITATIONS.filter((l) => [l.code, l.topic, l.statement, l.handling, ...(l.refs || [])].join(' ').toLowerCase().includes('linezolid')).length;
  ok((await page.locator('.dr-lim').count()) === expectHits && expectHits > 0 && expectHits < E.DR_LIMITATIONS.length, `${label}: search shows ${await page.locator('.dr-lim').count()} items, expected ${expectHits}`);
  await shot(page, 'desktop-light-limits');
  await axe(page, `${label} limits`);
  await page.fill('input[name="dr-lim-q"]', '');

  // 保存：重新整理後條件、處方列與分頁仍在
  await tab(page, '處方檢核');
  await page.reload(); await page.waitForSelector('.dr-result-card'); await page.waitForTimeout(WAIT);
  ok((await page.inputValue('input[name="dr-ageYears"]')) === '40' && (await page.inputValue('input[name="dr-weightKg"]')) === '60' && await page.isChecked('input[name="dr-dst-fq"][value="S"]'), `${label}: form not restored after reload`);
  ok(await page.evaluate(() => document.querySelector('.dr-tabs [role="tab"][aria-selected="true"]').textContent === '處方檢核') && (await page.locator('.dr-rows > li').count()) === 4 && (await page.locator('.dr-audit-result').count()) === 1, `${label}: audit tab/rows not restored after reload`);

  // 列印：隱藏表單與按鈕，只印目前分頁，收合的內容展開
  await tab(page, '處方建議');
  await page.emulateMedia({ media: 'print' });
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.dr-form-card')).display === 'none' && getComputedStyle(document.querySelector('[data-out="audit"]').closest('.tab-panel')).display === 'none' && getComputedStyle(document.querySelector('.dr-print-head')).display !== 'none' && getComputedStyle(document.querySelector('.dr-opt:not([open]) .dr-opt-body')).display === 'none' && getComputedStyle(document.querySelector('.dr-opt[open] .dr-opt-body')).display !== 'none' && getComputedStyle(document.querySelector('.dr-opt[open] details:not([open]) > *:not(summary)')).display !== 'none'), `${label}: print layout wrong (form hidden, current tab only, only expanded option cards printed in full)`);
  // 全站 beforeprint 會打開所有 details：本頁仍只印原本已展開的處方卡與清單分組
  ok(await page.evaluate(async () => { const id = document.querySelector('.dr-opt:not([open])').dataset.option; const openId = document.querySelector('.dr-opt[open]').dataset.option; window.dispatchEvent(new Event('beforeprint')); await new Promise((r) => setTimeout(r, 60)); const el = document.querySelector(`.dr-opt[data-option="${id}"]`); const hidden = el.open && getComputedStyle(el.querySelector('.dr-opt-body')).display === 'none' && getComputedStyle(document.querySelector(`.dr-opt[data-option="${openId}"] .dr-opt-body`)).display !== 'none' && getComputedStyle(document.querySelector('.dr-lim-group > .disclosure-body')).display === 'none' && getComputedStyle(document.querySelector('.dr-avail-details > .disclosure-body')).display === 'none'; window.dispatchEvent(new Event('afterprint')); await new Promise((r) => setTimeout(r, 400)); return hidden && !document.querySelector(`.dr-opt[data-option="${id}"]`).open && !document.querySelector(`.dr-opt[data-option="${id}"]`).classList.contains('dr-user-open'); }), `${label}: collapsed option cards / lists should stay collapsed in print after the global beforeprint handler`);
  await page.emulateMedia({ media: 'screen' });
  ok(errors.length === 0, `${label}: console/page errors → ${errors.join(' ; ')}`);

  // 一般處方頁的 RR 轉介 → 帶入本頁
  errors.length = 0;
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${origin}/index.html#/treatment`); await page.reload(); await page.waitForSelector('.tx-form');
  await page.fill('input[name="ageYears"]', '52'); await page.fill('input[name="weightKg"]', '47');
  await page.locator('input[name="tx-sex"][value="F"]').check({ force: true });
  ok((await page.locator('[data-testid="drtb-link"]').count()) === 0, `${label}: handoff link shown for a non-RR result`);
  await page.selectOption('select[name="rmpMolecular"]', 'resistant');
  await page.evaluate(() => document.querySelectorAll('.tx-form details').forEach((d) => { d.open = true; }));
  await page.locator('input[name="tx-dst-fq"][value="R"]').check({ force: true });
  await page.locator('input[name="tx-dst-inh"][value="R"]').check({ force: true });
  await page.waitForTimeout(WAIT);
  const link = page.locator('[data-testid="drtb-link"] a');
  ok((await link.count()) === 1 && norm(await link.textContent()) === '前往抗藥性結核處方輔助', `${label}: handoff link missing on the RR referral`);
  await axe(page, `${label} treatment referral with handoff link`);
  await link.focus(); await page.keyboard.press('Enter');
  await page.waitForSelector('.dr-result-card'); await page.waitForTimeout(WAIT);
  ok((await page.evaluate(() => location.hash)) === '#/drtb', `${label}: handoff did not land on #/drtb (hash ${await page.evaluate(() => location.hash)})`);
  ok((await page.inputValue('input[name="dr-ageYears"]')) === '52' && (await page.inputValue('input[name="dr-weightKg"]')) === '47' && await page.isChecked('input[name="dr-sex"][value="F"]'), `${label}: patient fields not carried over`);
  ok(await page.isChecked('input[name="dr-dst-fq"][value="R"]') && await page.isChecked('input[name="dr-dst-inh"][value="R"]') && (await page.inputValue('select[name="dr-rmpBasis"]')) === 'molecular', `${label}: known DST not carried over`);
  ok((await page.textContent('[data-testid="classification"]')) === 'pre-XDR-TB' && (await page.locator('[data-testid="handoff"]').count()) === 1, `${label}: handoff result/notice missing`);
  { const st = await stored(page); ok(st.dr.rmpMolecular === 'resistant' && st.dr.dst.rmp === 'U' && !('cavity' in st.dr), `${label}: handoff inputs wrong → ${JSON.stringify(st.dr)}`); }
  await page.reload(); await page.waitForSelector('.dr-result-card'); await page.waitForTimeout(WAIT);
  ok((await page.inputValue('input[name="dr-weightKg"]')) === '47' && (await page.locator('[data-testid="handoff"]').count()) === 0, `${label}: handoff not persisted / re-imported on reload`);
  ok(errors.length === 0, `${label} handoff: console/page errors → ${errors.join(' ; ')}`);
  await ctx.close();
}

/* ───────── 2. 其餘視窗／主題：代表情境、三個分頁、axe、溢出、觸控目標 ───────── */
for (const [vp, scheme] of [[{ name: 'mobile', width: 390, height: 800 }, 'dark'], [{ name: 'mobile', width: 390, height: 800 }, 'light'], [{ name: 'desktop', width: 1280, height: 900 }, 'dark']]) {
  const label = `${vp.name}/${scheme}`;
  console.log(`▸ ${label}`);
  const { ctx, page, errors } = await newPage(vp, scheme);
  const s = scheme === 'dark' ? SCENARIOS[5] : SCENARIOS[0];
  await setForm(page, s.ui);
  await compareRecommendation(page, s, `${label} [${s.id}]`);
  await page.evaluate(() => document.querySelectorAll('.dr-opt').forEach((d) => { d.open = true; }));
  ok((await overflow(page)) <= 0, `${label}: horizontal overflow of ${await overflow(page)} px with every option expanded`);
  ok(await page.evaluate(() => [...document.querySelectorAll('.dr-table-wrap')].every((w) => w.scrollWidth <= w.clientWidth + 1)), `${label}: a dose table is wider than its container`);
  await axe(page, `${label} recommend (all options expanded)`);
  if (vp.name === 'mobile') {
    ok(await page.evaluate(() => { const a = document.querySelector('#tabbar a[data-route="drtb"]'); if (!a) return false; const r = a.getBoundingClientRect(); const all = [...document.querySelectorAll('#tabbar a')]; return a.getAttribute('aria-current') === 'page' && r.width >= 44 && r.height >= 44 && all.every((x) => x.scrollWidth <= x.clientWidth + 1) && document.getElementById('tabbar').scrollWidth <= window.innerWidth; }), `${label}: bottom tab bar entry for 抗藥性結核 missing, too small or overflowing`);
    ok(await page.evaluate(() => getComputedStyle(document.querySelector('.dr-dose-table tbody tr')).display === 'block'), `${label}: dose table rows are not stacked on a narrow screen`);
    const small = await page.evaluate(() => [...document.querySelectorAll('.dr a[href], .dr button, .dr input, .dr select, .dr summary')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.width < 24 || r.height < 24) && !el.closest('.sr-only') && getComputedStyle(el).display !== 'inline' && getComputedStyle(el).opacity !== '0'; }).map((el) => el.outerHTML.slice(0, 90)));
    ok(small.length === 0, `${label}: targets smaller than 24×24 px → ${small.slice(0, 4).join(' | ')}`);
  }
  await page.evaluate(() => document.querySelectorAll('.dr-opt').forEach((d, i) => { d.open = i === 0; }));
  await page.evaluate(() => document.querySelectorAll('.dr-form details').forEach((d) => { d.open = false; }));
  await shot(page, `${vp.name}-${scheme}-recommend`);
  await page.evaluate(() => { const o = document.querySelector('.dr-opt:has([data-use])'); o.open = true; o.querySelector('[data-use]').click(); });
  await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-audit-result').count()) === 1, `${label}: prefilled audit did not run`);
  ok((await overflow(page)) <= 0, `${label} audit: horizontal overflow of ${await overflow(page)} px`);
  await axe(page, `${label} audit`);
  await shot(page, `${vp.name}-${scheme}-audit`);
  await tab(page, '療程事件');
  await page.selectOption('select[name="dr-ev-regimen"]', 'LONG'); await page.selectOption('select[name="dr-ev-type"]', 'pregnancy'); await page.waitForTimeout(WAIT);
  ok((await page.locator('.dr-event-result').count()) === 1 && (await overflow(page)) <= 0, `${label} event: no result or overflow`);
  await axe(page, `${label} event`);
  await shot(page, `${vp.name}-${scheme}-event`);
  ok(errors.length === 0, `${label}: console/page errors → ${errors.join(' ; ')}`);
  await ctx.close();
}

/* ───────── 3. 320 px 重排 ───────── */
{
  console.log('▸ reflow 320 px');
  const { ctx, page } = await newPage({ width: 320, height: 640 }, 'light');
  await setForm(page, SCENARIOS[0].ui);
  await page.evaluate(() => document.querySelectorAll('.dr details').forEach((d) => { d.open = true; }));
  ok((await overflow(page)) <= 0, `320px: horizontal overflow of ${await overflow(page)} px`);
  ok(await page.evaluate(() => [...document.querySelectorAll('#tabbar a')].every((x) => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().width >= 44)), '320px: bottom tab bar entries overflow or are narrower than 44 px with five entries');
  await ctx.close();
}

await browser.close(); server.kill();
const secs = Math.round((Date.now() - t0) / 1000);
if (failures.length) { console.error(`\n${failures.length} failure(s) in ${checks} checks (${secs} s)`); process.exit(1); }
console.log(`\n✓ DR-TB UI: ${checks} checks passed, 0 axe violations (${secs} s)`);
