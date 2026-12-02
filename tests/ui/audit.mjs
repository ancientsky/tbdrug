// UI scenario + accessibility test for #/audit 處方審核 (Playwright + axe-core).
//   npm i --no-save axe-core   (once)
//   node tests/ui/audit.mjs [--shots <dir>]
// Serves the repo with `python3 -m http.server` on a free port, enters prescriptions through the UI at
// 360 px and 1280 px in light and dark, and asserts that the verdict and findings shown are exactly what the
// engine returns for the same input (the engine is imported here and called independently). Also checks:
// no console errors, no horizontal overflow, zero axe violations (WCAG 2.x A/AA), engine errors → no verdict,
// keyboard row editing (Enter adds a row, removing moves focus), verdict announcement, examples.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as E from '../../js/engine/index.js';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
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

/* ───────── UI drivers ───────── */
const form = (page) => page.locator('.au-form-card');
const fieldByLabel = (page, re) => form(page).locator('.field', { has: page.locator('label.field-label', { hasText: re }) }).first();
const fill = (page, re, v) => fieldByLabel(page, re).locator('input').first().fill(String(v));
const seg = (page, legend, option) => form(page).locator('fieldset', { has: page.locator('legend', { hasText: legend }) }).first().locator('label.seg', { hasText: option }).first().click();
const sw = (page, label) => form(page).locator('label.toggle', { hasText: label }).first().click();
const selectByLabel = (page, re, value) => fieldByLabel(page, re).locator('select').first().selectOption(value);

/** 新增一列處方：若最後一列是空白列則直接使用，否則在最後一列按 Enter（測試鍵盤新增）。 */
async function addRow(page, { code, qty, strength, freq }) {
  const editor = page.locator('.au-editor:visible');
  let rows = editor.locator('.au-row');
  let n = await rows.count();
  let last = rows.nth(n - 1);
  if (n === 0 || (await last.locator('select[id$="-p"]').inputValue()) !== '') {
    if (n === 0) await editor.locator('.au-add').click();
    else { await last.locator('select[id$="-p"]').focus(); await page.keyboard.press('Enter'); }
    rows = editor.locator('.au-row'); n = await rows.count(); last = rows.nth(n - 1);
    ok(await last.locator('select[id$="-p"]').evaluate((el) => el === document.activeElement), 'Enter/新增: focus moves to the new row product select');
  }
  await last.locator('select[id$="-p"]').selectOption(code);
  if (strength != null) await last.locator('select[id$="-s"]').selectOption(String(strength));
  await last.locator('input[id$="-q"]').fill(String(qty));
  if (freq) await last.locator('select[id$="-f"]').selectOption(freq);
}

async function fresh(page) {
  await page.evaluate(() => { localStorage.removeItem('tbdrug:audit:v1'); localStorage.removeItem('tbdrug:state:v1'); });
  await page.goto(`${origin}/index.html#/audit`); await page.reload();
  await page.waitForSelector('.au-form-card');
}
async function patient(page, { age, ageUnit, weight, sex, pregnant, renal = 'normal' }) {
  if (ageUnit === 'm') await seg(page, '年齡單位', '個月');
  await fill(page, /^年齡/, age);
  await fill(page, /^體重/, weight);
  if (sex) await seg(page, '性別', sex === 'F' ? '女' : '男');
  if (pregnant) await sw(page, '目前懷孕');
  if (renal !== null) await selectByLabel(page, /^腎功能/, renal || 'normal'); // default form value is 'unknown'
}
async function condition(page, label) {
  const d = form(page).locator('details', { hasText: '共病與用藥狀況' });
  if (!(await d.getAttribute('open') !== null)) await d.locator('summary').click();
  await form(page).locator('label.choice', { hasText: label }).click();
}
async function submit(page) {
  // 治療階段為必選：測試依情境選「依治療月份判斷」（有填月份）或「不清楚」（engine 不給 phaseId／monthOfTreatment）
  const course = form(page).locator('select[name="courseType"]');
  if (await course.isVisible() && (await course.inputValue()) === '') await course.selectOption('__unknown'); // engine: no courseType
  const phase = form(page).locator('select[name="phaseId"]');
  if (await phase.isVisible() && (await phase.inputValue()) === '') {
    const month = await fieldByLabel(page, /^目前是治療第幾個月/).locator('input').inputValue();
    await phase.selectOption(month ? '__month' : '__unknown');
  }
  await page.getByRole('button', { name: '查看審核結果' }).click();
  await page.waitForSelector('.au-result-body .au-verdict, .au-result-body .au-error, .au-result-body .au-waiting', { timeout: 5000 });
}

/** UI 呈現的判定與發現（依 DOM 順序） */
async function shown(page) {
  return page.evaluate(() => ({
    verdict: document.querySelector('.au-verdict')?.dataset.verdict || null,
    label: document.querySelector('.au-verdict-label')?.textContent || null,
    qualifier: document.querySelector('.au-verdict')?.dataset.qualifier || '',
    qualParts: (() => { const q = document.querySelector('.au-verdict-q'); return q ? `${q.querySelector('.au-verdict-q-lead').textContent}|${[...q.querySelectorAll('li')].map((li) => li.textContent).join('；')}` : ''; })(),
    findings: [...document.querySelectorAll('.au-finding')].map((li) => { const t = li.querySelector('.au-finding-title').cloneNode(true); t.querySelector('.au-finding-level')?.remove(); t.querySelector('.au-flag')?.remove(); return { code: li.dataset.code, level: li.dataset.level, title: t.textContent }; }),
    noReference: !!document.querySelector('[data-state="no-reference"]'),
    drScope: !!document.querySelector('[data-state="dr-scope"]'),
    ruleLinksOk: [...document.querySelectorAll('.au-finding')].map((li) => li.querySelector('a.rule-link')?.getAttribute('href') || null),
    toolBadges: [...document.querySelectorAll('.au-finding')].filter((li) => li.querySelector('.au-finding-meta')?.textContent.includes('本工具慣例（非指引條文）')).length,
    flagged: document.querySelectorAll('.au-finding.is-unchecked .au-flag').length,
    traceCount: document.querySelectorAll('.trace .trace-step').length,
    ruleLinks: document.querySelectorAll('.trace a.rule-link[href^="#/rules?id="]').length,
    table: !!document.querySelector('.au-compare table caption'),
    supplementary: [...document.querySelectorAll('.au-finding .badge.tone-accent')].filter((b) => b.textContent.includes('補充來源')).length,
  }));
}
function compare(L, name, ui, res) {
  ok(res.ok, `${L} ${name}: engine returned ok:false (${JSON.stringify(res.errors)})`);
  ok(ui.verdict === res.verdict, `${L} ${name}: verdict shown ${ui.verdict} ≠ engine ${res.verdict}`);
  ok(ui.label === res.verdictLabel, `${L} ${name}: verdict label “${ui.label}” ≠ “${res.verdictLabel}”`);
  ok(ui.qualParts === (res.verdictQualifier ? `另請確認：|${res.verdictQualifier}` : ''), `${L} ${name}: qualifier block “${ui.qualParts}” ≠ engine “${res.verdictQualifier}”`);
  ok(ui.qualifier === (res.verdictQualifier || ''), `${L} ${name}: verdict qualifier not shown`);
  for (const f of res.findings.filter((x) => x.code === 'TABLE_CONFORMANT_NOTE')) ok(!res.findings.some((x) => x.level === 'danger' && x.drug === f.drug), `${L} ${name}: TABLE_CONFORMANT_NOTE beside a danger finding for ${f.drug}`);
  ok(ui.toolBadges === res.findings.filter((f) => f.source === 'TOOL').length, `${L} ${name}: 本工具慣例 badges do not match TOOL findings`);
  ok(JSON.stringify(ui.ruleLinksOk) === JSON.stringify(res.findings.map((f) => (f.ruleId ? `#/rules?id=${encodeURIComponent(f.ruleId)}` : null))), `${L} ${name}: finding rule links do not match ruleId`);
  ok(ui.flagged === res.findings.filter((f) => f.code === 'ITEM_NOT_CHECKED').length, `${L} ${name}: ITEM_NOT_CHECKED must be flagged 未能檢核`);
  ok(ui.drScope === (res.findings.some((f) => f.code === 'DR_AUDIT_SCOPE') || (!!res.recommendation?.referral && !res.recommendation?.pendingPrecondition)) || res.expected.regimenId != null, `${L} ${name}: DR/referral scope notice mismatch`);
  const a = ui.findings.map((f) => `${f.level}:${f.code}:${f.title}`); const b = res.findings.map((f) => `${f.level}:${f.code}:${f.title}`);
  ok(JSON.stringify(a) === JSON.stringify(b), `${L} ${name}: findings differ\n    UI:     ${a.join(' | ')}\n    engine: ${b.join(' | ')}`);
  ok(ui.traceCount === res.trace.length, `${L} ${name}: trace steps ${ui.traceCount} ≠ engine ${res.trace.length}`);
  ok(ui.ruleLinks === res.trace.length, `${L} ${name}: every trace step must deep-link to #/rules?id=`);
  const ltbiReg = res.expected.regimenId != null ? (res.recommendation.regimens || []).find((x) => x.id === res.expected.regimenId) : null;
  const tbReferral = (res.expected.regimenId == null && res.recommendation.referral) || !!(ltbiReg && (ltbiReg.pendingPrecondition?.kind === 'art_agent_specified' || ltbiReg.needsArtSpecification));
  ok(tbReferral ? (ui.noReference && !ui.table) : ui.table, `${L} ${name}: ${tbReferral ? 'referral should say there is no regimen to compare' : 'comparison table with caption missing'}`);
  ok(ui.supplementary === res.findings.filter((f) => f.source && f.source !== 'TW' && f.source !== 'TOOL').length, `${L} ${name}: 補充來源 badges do not match non-TW findings`);
}

/* ───────── 情境（UI 操作 + 同一輸入之 engine 呼叫） ───────── */
const SCENARIOS = [
  {
    name: 'standard-60kg', shot: true,
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60 , renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'pass',
  },
  {
    name: 'inh100-70kg',
    ui: async (page) => { await patient(page, { age: 50, weight: 70 }); await addRow(page, { code: 'INH', strength: 100, qty: 1 }); },
    engine: () => E.auditTbPrescription({ ageYears: 50, weightKg: 70 , renal: 'normal' }, {}, { items: [{ code: 'INH', doseMg: 100 }] }),
    expect: 'fail',
  },
  {
    name: 'akt4-2tabs-60kg',
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await addRow(page, { code: 'AKT-4', qty: 2 }); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60 , renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 2 }] }),
    expect: 'fail',
  },
  {
    name: 'renal-daily-emb-pza', shot: true,
    ui: async (page) => {
      await patient(page, { age: 68, weight: 60, renal: 'ccr_lt30' });
      await addRow(page, { code: 'INH', strength: 100, qty: 3 }); await addRow(page, { code: 'RMP', strength: 300, qty: 2 });
      await addRow(page, { code: 'EMB', strength: 400, qty: 3 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 });
    },
    engine: () => E.auditTbPrescription({ ageYears: 68, weightKg: 60, renal: 'ccr_lt30' }, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 600 }, { code: 'EMB', doseMg: 1200 }, { code: 'PZA', doseMg: 1500 }] }),
    expect: 'fail',
  },
  {
    name: 'streptomycin-pregnancy',
    ui: async (page) => {
      await patient(page, { age: 30, weight: 55, sex: 'F', pregnant: true });
      await addRow(page, { code: 'INH', strength: 100, qty: 3 }); await addRow(page, { code: 'RMP', strength: 150, qty: 3 });
      await addRow(page, { code: 'PZA', strength: 500, qty: 2 }); await addRow(page, { code: 'SM', strength: 'mg', qty: 750 });
    },
    engine: () => E.auditTbPrescription({ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true , renal: 'normal' }, {}, { items: [{ code: 'INH', doseMg: 300 }, { code: 'RMP', doseMg: 450 }, { code: 'PZA', doseMg: 1000 }, { code: 'SM', doseMg: 750 }] }),
    expect: 'fail', code: 'CONTRAINDICATED',
  },
  {
    name: 'ltbi-3hp-1year', shot: true,
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方');
      await patient(page, { age: 12, ageUnit: 'm', weight: 10 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '3HP');
      await addRow(page, { code: 'INH', strength: 'mg', qty: 250, freq: 'weekly' }); await addRow(page, { code: 'RPT', strength: 150, qty: 2, freq: 'weekly' });
      await fill(page, /^預計總劑次/, 12);
    },
    engine: () => E.auditLtbiPrescription({ ageMonths: 12, weightKg: 10 , renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '3HP', items: [{ code: 'INH', doseMg: 250, frequency: 'weekly' }, { code: 'RPT', doseMg: 300, frequency: 'weekly' }], plannedDoses: 12 }),
    expect: 'fail', code: 'LTBI_INELIGIBLE',
  },
  {
    name: 'renal-unknown-default',
    ui: async (page) => { await patient(page, { age: 45, weight: 60, renal: null }); await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'unknown' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], plannedTotalMonths: 6 }),
    expect: null,
  },
  {
    name: 'meningitis-6-months', shot: true,
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^結核病部位/, 'cns'); await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { site: 'cns' }, { items: [{ code: 'AKT-4', tablets: 4 }], plannedTotalMonths: 6 }),
    expect: 'fail', code: 'DURATION_SHORT',
  },
  {
    name: 'hr-tb-lfx-before-rr-excluded',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 });
      await addRow(page, { code: 'EMB', strength: 400, qty: 3 }); await addRow(page, { code: 'LFX', strength: 750, qty: 1 });
      await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R' } }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }, { code: 'LFX', doseMg: 750 }], plannedTotalMonths: 6 }),
    expect: 'fail', code: 'FQ_BEFORE_RR_EXCLUDED',
  },
  {
    name: 'infant-mdr-contact-lfx250', shot: true,
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方');
      await patient(page, { age: 4, ageUnit: 'm', weight: 6 });
      await selectByLabel(page, /^指標個案/, 'mdr');
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '6FQ');
      await addRow(page, { code: 'LFX', strength: 250, qty: 1, freq: 'daily' });
    },
    engine: () => E.auditLtbiPrescription({ ageMonths: 4, weightKg: 6, renal: 'normal' }, { indexDst: 'mdr', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '6FQ', items: [{ code: 'LFX', doseMg: 250, frequency: 'daily' }] }),
    expect: 'fail',
  },
  {
    name: 'lfx-bid-divided',
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await addRow(page, { code: 'AKT-4', qty: 4 }); await addRow(page, { code: 'LFX', strength: 'mg', qty: 375, freq: 'bid' }); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }, { code: 'LFX', doseMg: 375, frequency: 'bid' }] }),
    expect: null,
    extra: async (page, L) => { const t = await page.locator('.au-totals:visible').textContent(); ok(t.includes('每日 750 mg') && t.includes('12.5 mg/kg/日'), `${L}: bid total should read 每次 375 mg（每日 750 mg）, 12.5 mg/kg/日 → ${t}`); },
  },
  {
    name: 'rmp-plus-rifabutin',
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await addRow(page, { code: 'AKT-4', qty: 4 }); await addRow(page, { code: 'RFB', strength: 150, qty: 2 }); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }, { code: 'RFB', doseMg: 300 }], plannedTotalMonths: 6 }),
    expect: 'fail', code: 'DUPLICATE_CLASS',
  },
  {
    name: 'duplicate-source-no-duration',
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await addRow(page, { code: 'AKT-4', qty: 4 }); await addRow(page, { code: 'INH', strength: 100, qty: 1 }); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }, { code: 'INH', doseMg: 100 }] }),
    expect: 'fail', code: 'DUPLICATE_SOURCE',
  },
  {
    name: 'child-meningitis-hrz-only', shot: true,
    ui: async (page) => { await patient(page, { age: 6, weight: 20 }); await selectByLabel(page, /^結核病部位/, 'cns'); await addRow(page, { code: 'RHZ-DT', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 12); },
    engine: () => E.auditTbPrescription({ ageYears: 6, weightKg: 20, renal: 'normal' }, { site: 'cns' }, { items: [{ code: 'RHZ-DT', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 12 }),
    expect: 'fail', code: 'MISSING_CHOICE_DRUG',
  },
  {
    name: 'rr-tb-two-drugs', shot: true,
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^RMP 藥敏/, 'R'); await addRow(page, { code: 'LFX', strength: 750, qty: 1 }); await addRow(page, { code: 'LZD', strength: 600, qty: 1 }); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { rmp: 'R' } }, { items: [{ code: 'LFX', doseMg: 750 }, { code: 'LZD', doseMg: 600 }] }),
    expect: 'fail', code: 'DR_AUDIT_SCOPE',
  },
  {
    name: '9fq-emb-5000',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await selectByLabel(page, /^指標個案/, 'mdr'); await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '9FQ');
      await addRow(page, { code: 'LFX', strength: 750, qty: 1, freq: 'daily' }); await addRow(page, { code: 'EMB', strength: 'mg', qty: 5000, freq: 'daily' });
      await fill(page, /^預計總劑次/, 270);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'mdr', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 750, frequency: 'daily' }, { code: 'EMB', doseMg: 5000, frequency: 'daily' }], plannedDoses: 270 }),
    expect: 'fail',
  },
  {
    name: 'ltbi-3hp-no-planned-doses',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await addRow(page, { code: 'HP-FDC', qty: 3, freq: 'weekly' });
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '3HP', items: [{ code: 'HP-FDC', tablets: 3, frequency: 'weekly' }] }),
    expect: null,
  },
  {
    name: 'insufficient-regimen-pregnant',
    ui: async (page) => {
      await patient(page, { age: 30, weight: 55, sex: 'F', pregnant: true });
      for (const x of ['RMP', 'rifabutin', 'PZA']) await form(page).locator('fieldset', { has: page.locator('legend', { hasText: '因不良反應已無法使用' }) }).locator('label.choice', { hasText: x }).first().click();
      await form(page).locator('select[name="phaseId"]').selectOption('__unknown');
      await addRow(page, { code: 'INH', strength: 100, qty: 3 }); await addRow(page, { code: 'EMB', strength: 400, qty: 2 });
    },
    engine: () => E.auditTbPrescription({ ageYears: 30, weightKg: 55, sex: 'F', pregnant: true, renal: 'normal' }, { intolerant: ['R', 'B', 'Z'] }, { items: [{ code: 'INH', doseMg: 300 }, { code: 'EMB', doseMg: 800 }] }),
    expect: 'fail', code: 'INSUFFICIENT_REGIMEN',
  },
  {
    name: 'hr-tb-high-dose-inh',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^RMP 藥敏/, 'S');
      await addRow(page, { code: 'INH', strength: 300, qty: 3 }); await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 });
      await addRow(page, { code: 'EMB', strength: 400, qty: 3 }); await addRow(page, { code: 'LFX', strength: 750, qty: 1 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R', rmp: 'S' } }, { items: [{ code: 'INH', doseMg: 900 }, { code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }, { code: 'LFX', doseMg: 750 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'caution', code: 'HIGH_DOSE_INH_HR',
  },
  {
    name: 'hr-tb-emb-intolerant-6-months',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^RMP 藥敏/, 'S');
      await form(page).locator('fieldset', { has: page.locator('legend', { hasText: '因不良反應已無法使用' }) }).locator('label.choice', { hasText: 'EMB' }).first().click();
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 }); await addRow(page, { code: 'LFX', strength: 750, qty: 1 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R', rmp: 'S' }, intolerant: ['E'] }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'LFX', doseMg: 750 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'fail', code: 'DURATION_SHORT',
  },
  {
    name: 'child-meningitis-renal-amikacin',
    ui: async (page) => {
      await patient(page, { age: 8, weight: 25, renal: 'ccr_lt30' }); await selectByLabel(page, /^結核病部位/, 'cns');
      await addRow(page, { code: 'RHZ-DT', qty: 4 }); await addRow(page, { code: 'AMK', strength: 500, qty: 1 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 12);
    },
    engine: () => E.auditTbPrescription({ ageYears: 8, weightKg: 25, renal: 'ccr_lt30' }, { site: 'cns' }, { items: [{ code: 'RHZ-DT', tablets: 4 }, { code: 'AMK', doseMg: 500 }], monthOfTreatment: 1, plannedTotalMonths: 12 }),
    expect: 'fail', code: 'RENAL_INDIVIDUALIZE',
  },
  {
    name: 'akt4-5tabs-80kg',
    ui: async (page) => { await patient(page, { age: 45, weight: 80 }); await addRow(page, { code: 'AKT-4', qty: 5 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 80, renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 5 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'caution', code: 'FDC_BAND_NOTE',
  },
  {
    name: 'ltbi-3hp-rpt-off-band',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await addRow(page, { code: 'INH', strength: 300, qty: 3, freq: 'weekly' }); await addRow(page, { code: 'RPT', strength: 150, qty: 5, freq: 'weekly' });
      await fill(page, /^預計總劑次/, 12);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '3HP', items: [{ code: 'INH', doseMg: 900, frequency: 'weekly' }, { code: 'RPT', doseMg: 750, frequency: 'weekly' }], plannedDoses: 12 }),
    expect: 'fail',
  },
  {
    name: 'standard-phase-unspecified',
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await addRow(page, { code: 'AKT-4', qty: 4 }); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }] }),
    expect: 'pass', code: 'PHASE_NOT_SPECIFIED',
  },
  {
    name: 'dtg-standard-regimen',
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await seg(page, 'HIV 感染', 'HIV 感染者'); await selectByLabel(page, /^抗愛滋病毒藥物/, 'dtg'); await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 9); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal', hiv: { positive: true, art: 'dtg' } }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 9 }),
    expect: 'caution', code: 'ART_DOSE_ADJUST',
  },
  {
    name: 'pediatric-hr-tb-hrze',
    ui: async (page) => {
      await patient(page, { age: 8, weight: 25 }); await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^RMP 藥敏/, 'S');
      await addRow(page, { code: 'INH', strength: 100, qty: 2.5 }); await addRow(page, { code: 'RMP', strength: 300, qty: 1 }); await addRow(page, { code: 'PZA', strength: 500, qty: 1.5 }); await addRow(page, { code: 'EMB', strength: 400, qty: 1.5 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 8, weightKg: 25, renal: 'normal' }, { dst: { inh: 'R', rmp: 'S' } }, { items: [{ code: 'INH', doseMg: 250 }, { code: 'RMP', doseMg: 300 }, { code: 'PZA', doseMg: 750 }, { code: 'EMB', doseMg: 600 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'pass',
  },
  {
    name: 'late-hr-rez-pass',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^RMP 藥敏/, 'S'); await sw(page, '治療開始後才得知 INH 抗藥');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 }); await addRow(page, { code: 'EMB', strength: 400, qty: 3 });
      await fill(page, /^目前是治療第幾個月/, 3); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }], monthOfTreatment: 3, plannedTotalMonths: 6 }),
    expect: 'pass',
  },
  {
    name: 'late-hr-lfx-without-recent-molecular',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^RMP 藥敏/, 'S'); await sw(page, '治療開始後才得知 INH 抗藥');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 }); await addRow(page, { code: 'EMB', strength: 400, qty: 3 }); await addRow(page, { code: 'LFX', strength: 750, qty: 1 });
      await fill(page, /^目前是治療第幾個月/, 3); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }, { code: 'LFX', doseMg: 750 }], monthOfTreatment: 3, plannedTotalMonths: 6 }),
    expect: 'fail', code: 'FQ_BEFORE_RR_EXCLUDED',
  },
  {
    name: 'late-hr-lfx-recent-molecular-sensitive',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^RMP 藥敏/, 'S'); await sw(page, '治療開始後才得知 INH 抗藥');
      await selectByLabel(page, /^最新痰檢體/, 'sensitive');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 }); await addRow(page, { code: 'EMB', strength: 400, qty: 3 }); await addRow(page, { code: 'LFX', strength: 750, qty: 1 });
      await fill(page, /^目前是治療第幾個月/, 3); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R', rmp: 'S' }, hrIdentifiedAfterStart: true, rmpMolecularRecent: 'sensitive' }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }, { code: 'LFX', doseMg: 750 }], monthOfTreatment: 3, plannedTotalMonths: 6 }),
    expect: 'pass',
  },
  {
    name: 'akt4-4tabs-73kg',
    ui: async (page) => { await patient(page, { age: 45, weight: 73 }); await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 73, renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'pass',
  },
  {
    name: 'akt4-4tabs-80kg-component-low', shot: true,
    ui: async (page) => { await patient(page, { age: 45, weight: 80 }); await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 80, renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'caution', code: 'FDC_COMPONENT_LOW',
    extra: async (page, L) => {
      const t = await page.locator('.au-finding[data-code="FDC_COMPONENT_LOW"] .au-fb').textContent().catch(() => '');
      ok(/EMB\s*1,?100 mg\s*13\.8 mg\/kg\s*範圍 15–20 mg\/kg/.test(t) && t.includes('ethambutol 400 mg') && t.includes('已達單方每日上限 300 mg，故可接受') && t.includes('低於範圍'), `${L}: component breakdown/suggestion missing → ${t}`);
      ok((await page.locator('.au-compare tbody tr', { hasText: 'EMB' }).textContent()).includes('需注意') && !(await page.locator('.au-compare tbody tr', { hasText: 'INH' }).textContent()).includes('需注意') && !(await page.locator('.au-compare tbody tr', { hasText: 'PZA' }).textContent()).includes('需注意'), `${L}: FDC_COMPONENT_LOW should mark only EMB in the comparison table`);
    },
  },
  {
    name: 'rifater-table-conformant',
    ui: async (page) => { await patient(page, { age: 45, weight: 55 }); await addRow(page, { code: 'RFT', qty: 5 }); await addRow(page, { code: 'EMB', strength: 400, qty: 2 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 55, renal: 'normal' }, {}, { items: [{ code: 'RFT', tablets: 5 }, { code: 'EMB', doseMg: 800 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'pass', code: 'FDC_BAND_NOTE',
  },
  {
    name: 'methadone-standard',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 });
      await form(page).locator('details', { hasText: '共病與用藥狀況' }).locator('summary').click();
      await form(page).locator('label.choice', { hasText: 'methadone' }).click();
      await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal', conditions: { methadone: true } }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'caution', code: 'COMED_METHADONE',
  },
  {
    name: 'child-renal-qualifier',
    ui: async (page) => {
      await patient(page, { age: 8, weight: 25, renal: 'ccr_lt30' });
      await addRow(page, { code: 'INH', strength: 100, qty: 2.5 }); await addRow(page, { code: 'RMP', strength: 300, qty: 1 }); await addRow(page, { code: 'PZA', strength: 500, qty: 1.5, freq: 'tiw' });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 8, weightKg: 25, renal: 'ccr_lt30' }, {}, { items: [{ code: 'INH', doseMg: 250 }, { code: 'RMP', doseMg: 300 }, { code: 'PZA', doseMg: 750, frequency: 'tiw' }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'fail',
  },
  {
    name: 'ltbi-3hr-rifinah',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '3HR');
      await addRow(page, { code: 'RFN300', qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 90);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '3HR', items: [{ code: 'RFN300', tablets: 2, frequency: 'daily' }], plannedDoses: 90 }),
    expect: 'pass', code: 'LTBI_FDC_BAND',
  },
  {
    name: 'ltbi-1hp-45kg-rpt450',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 45 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '1HP');
      await addRow(page, { code: 'INH', strength: 300, qty: 1, freq: 'daily' }); await addRow(page, { code: 'RPT', strength: 150, qty: 3, freq: 'daily' }); await fill(page, /^預計總劑次/, 28);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 45, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '1HP', items: [{ code: 'INH', doseMg: 300, frequency: 'daily' }, { code: 'RPT', doseMg: 450, frequency: 'daily' }], plannedDoses: 28 }),
    expect: 'pass',
  },
  {
    name: 'hr-pending-precondition-insufficient',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R');
      await form(page).locator('fieldset', { has: page.locator('legend', { hasText: '因不良反應已無法使用' }) }).locator('label.choice', { hasText: 'EMB' }).first().click();
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 9);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R' }, intolerant: ['E'] }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }], monthOfTreatment: 1, plannedTotalMonths: 9 }),
    expect: 'fail', code: 'INSUFFICIENT_REGIMEN',
    extra: async (page, L) => { const t = await page.locator('[data-state="no-reference"]').textContent().catch(() => ''); ok(t.includes('尚待檢驗結果'), `${L}: pending-precondition text missing → ${t}`); },
  },
  {
    name: 'myasthenia-lfx',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await condition(page, '重症肌無力');
      await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^RMP 藥敏/, 'S');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 }); await addRow(page, { code: 'EMB', strength: 400, qty: 3 }); await addRow(page, { code: 'LFX', strength: 750, qty: 1 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal', conditions: { myastheniaGravis: true } }, { dst: { inh: 'R', rmp: 'S' } }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }, { code: 'LFX', doseMg: 750 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'caution', code: 'DRUG_ALERT_FQ_MYASTHENIA',
  },
  {
    name: 'hr-known-recent-molecular-lfx',
    ui: async (page) => {
      await patient(page, { age: 45, weight: 60 }); await selectByLabel(page, /^INH 藥敏/, 'R'); await selectByLabel(page, /^最新痰檢體/, 'sensitive');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'PZA', strength: 500, qty: 3 }); await addRow(page, { code: 'EMB', strength: 400, qty: 3 }); await addRow(page, { code: 'LFX', strength: 750, qty: 1 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { dst: { inh: 'R' }, rmpMolecularRecent: 'sensitive' }, { items: [{ code: 'RMP', doseMg: 600 }, { code: 'PZA', doseMg: 1500 }, { code: 'EMB', doseMg: 1200 }, { code: 'LFX', doseMg: 750 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'pass',
  },
  {
    name: 'child-inh-28kg-discontinuity',
    ui: async (page) => {
      await patient(page, { age: 9, weight: 28 });
      await addRow(page, { code: 'INH', strength: 100, qty: 1.5 }); await addRow(page, { code: 'RMP', strength: 150, qty: 3 }); await addRow(page, { code: 'PZA', strength: 500, qty: 2 }); await addRow(page, { code: 'EMB', strength: 400, qty: 1.5 });
      await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    },
    engine: () => E.auditTbPrescription({ ageYears: 9, weightKg: 28, renal: 'normal' }, {}, { items: [{ code: 'INH', doseMg: 150 }, { code: 'RMP', doseMg: 450 }, { code: 'PZA', doseMg: 1000 }, { code: 'EMB', doseMg: 600 }], monthOfTreatment: 1, plannedTotalMonths: 6 }),
    expect: 'caution', code: 'INH_TABLE_DISCONTINUITY',
  },
  {
    name: 'ltbi-9fq-pregnancy',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 30, weight: 60, sex: 'F', pregnant: true });
      await selectByLabel(page, /^指標個案/, 'mdr'); await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '9FQ'); await addRow(page, { code: 'LFX', strength: 750, qty: 1, freq: 'daily' }); await fill(page, /^預計總劑次/, 270);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true, renal: 'normal' }, { indexDst: 'mdr', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '9FQ', items: [{ code: 'LFX', doseMg: 750, frequency: 'daily' }], plannedDoses: 270 }),
    expect: 'caution',
  },
  {
    name: 'ltbi-6h-epilepsy',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 }); await condition(page, '癲癇');
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '6H'); await addRow(page, { code: 'INH', strength: 300, qty: 1, freq: 'daily' }); await fill(page, /^預計總劑次/, 180);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal', conditions: { epilepsy: true } }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '6H', items: [{ code: 'INH', doseMg: 300, frequency: 'daily' }], plannedDoses: 180 }),
    expect: 'caution', code: 'INH_ANTIEPILEPTIC',
  },
  {
    name: 'hiv-class-only-art', shot: true,
    ui: async (page) => { await patient(page, { age: 45, weight: 60 }); await seg(page, 'HIV 感染', 'HIV 感染者'); await selectByLabel(page, /^抗愛滋病毒藥物/, 'insti'); await addRow(page, { code: 'AKT-4', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 9); },
    engine: () => E.auditTbPrescription({ ageYears: 45, weightKg: 60, renal: 'normal', hiv: { positive: true, art: 'insti' } }, {}, { items: [{ code: 'AKT-4', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 9 }),
    expect: null,
    extra: async (page, L) => {
      const t = await page.locator('[data-state="no-reference"]').textContent().catch(() => '');
      ok(t.includes('具體的抗愛滋病毒藥物'), `${L}: class-only ART should say the regimen cannot be determined → ${t}`);
      ok(await page.getByRole('button', { name: '改選具體的抗愛滋病毒藥物' }).count() === 1 && await page.locator('.au-art-note').isVisible(), `${L}: ART steering missing`);
    },
  },
  {
    name: 'ltbi-6h-pregnant-no-b6',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 30, weight: 60, sex: 'F', pregnant: true });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '6H'); await addRow(page, { code: 'INH', strength: 300, qty: 1, freq: 'daily' }); await fill(page, /^預計總劑次/, 180);
      await form(page).locator('fieldset', { has: page.locator('legend', { hasText: '是否併用 pyridoxine' }) }).locator('label.seg', { hasText: '沒有' }).filter({ visible: true }).first().click();
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 30, weightKg: 60, sex: 'F', pregnant: true, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '6H', items: [{ code: 'INH', doseMg: 300, frequency: 'daily' }], plannedDoses: 180, pyridoxine: false }),
    expect: 'caution', code: 'B6_MISSING',
  },
  {
    name: 'ltbi-4r-resume-remainder-76',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '4R'); await selectByLabel(page, /^療程類型/, 'resume'); await fill(page, /^原處方已服劑次/, 44);
      await addRow(page, { code: 'RMP', strength: 300, qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 76);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600, frequency: 'daily' }], plannedDoses: 76, courseType: 'resume', dosesAlreadyTaken: 44 }),
    expect: null, code: 'LTBI_COUNT_REMAINDER',
    extra: async (page, L) => { ok(await page.locator('.au-finding[data-code="LTBI_COUNT_SHORT"]').count() === 0, `${L}: resumed remainder must not be a count failure`); },
  },
  {
    name: 'ltbi-4r-76-course-unknown',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '4R'); await selectByLabel(page, /^療程類型/, '__unknown');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 76);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600, frequency: 'daily' }], plannedDoses: 76 }),
    expect: 'caution', code: 'LTBI_COUNT_SHORT',
    extra: async (page, L) => { ok(((await page.locator('.au-verdict').getAttribute('data-qualifier')) || '').length > 0, `${L}: unknown course type must carry a qualifier`); },
  },
  {
    name: 'ltbi-4r-76-new-course',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '4R'); await selectByLabel(page, /^療程類型/, 'new');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 76);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600, frequency: 'daily' }], plannedDoses: 76, courseType: 'new' }),
    expect: 'fail', code: 'LTBI_COUNT_SHORT',
  },
  {
    name: 'ltbi-switch-6h-to-4r',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '4R'); await selectByLabel(page, /^療程類型/, 'switch');
      await selectByLabel(page, /^原本的 LTBI 處方/, '6H'); await form(page).locator('input[name="switchDoses"]').fill('90');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 60);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600, frequency: 'daily' }], plannedDoses: 60, courseType: 'switch', switchFrom: { regimenId: '6H', dosesTaken: 90 } }),
    expect: null,
  },
  {
    name: 'ltbi-4r-restart-full-course',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '4R'); await selectByLabel(page, /^療程類型/, 'restart');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 76);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600, frequency: 'daily' }], plannedDoses: 76, courseType: 'restart' }),
    expect: 'fail', code: 'LTBI_COUNT_SHORT',
  },
  {
    name: 'ltbi-4r-class-only-art',
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await seg(page, 'HIV 感染', 'HIV 感染者'); await selectByLabel(page, /^抗愛滋病毒藥物/, 'nnrti');
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '4R'); await selectByLabel(page, /^療程類型/, 'new');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 120);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal', hiv: { positive: true, art: 'nnrti' } }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600, frequency: 'daily' }], plannedDoses: 120, courseType: 'new' }),
    expect: 'fail', code: 'LTBI_ART_UNSPECIFIED',
    extra: async (page, L) => { const t = await page.locator('[data-state="no-reference"]').textContent().catch(() => ''); ok(t.includes('具體的抗愛滋病毒藥物') && await page.locator('.au-compare').count() === 0, `${L}: LTBI class-only ART should show the pending wording instead of a comparison → ${t}`); },
  },
  {
    name: 'ltbi-4r-restart-120-qualifier', shot: true,
    ui: async (page) => {
      await seg(page, '審核類型', '潛伏結核感染處方'); await patient(page, { age: 45, weight: 60 });
      await sw(page, '已評估並排除活動性結核病'); await sw(page, '最近 1 個月內已照胸部 X 光');
      await selectByLabel(page, /^醫師開立的 LTBI 處方/, '4R'); await selectByLabel(page, /^療程類型/, 'restart');
      await addRow(page, { code: 'RMP', strength: 300, qty: 2, freq: 'daily' }); await fill(page, /^預計總劑次/, 120);
    },
    engine: () => E.auditLtbiPrescription({ ageYears: 45, weightKg: 60, renal: 'normal' }, { indexDst: 'unknown', activeTbExcluded: true, cxrWithinMonth: true }, { regimenId: '4R', items: [{ code: 'RMP', doseMg: 600, frequency: 'daily' }], plannedDoses: 120, courseType: 'restart' }),
    expect: 'pass',
  },
  {
    name: 'pediatric-conforming',
    ui: async (page) => { await patient(page, { age: 5, weight: 18 }); await addRow(page, { code: 'RHZ-DT', qty: 4 }); await addRow(page, { code: 'EMB', strength: 400, qty: 1 }); await fill(page, /^目前是治療第幾個月/, 1); },
    engine: () => E.auditTbPrescription({ ageYears: 5, weightKg: 18 , renal: 'normal' }, {}, { items: [{ code: 'RHZ-DT', tablets: 4 }, { code: 'EMB', doseMg: 400 }], monthOfTreatment: 1 }),
    expect: 'pass',
  },
];

const EXAMPLE_VERDICTS = { '符合指引：成人標準處方': 'pass', '劑量不足': 'fail', '複方顆數與體重分級不符': 'fail', '腎功能不全頻率錯誤': 'fail', '符合指引：兒童可溶錠': 'pass', 'LTBI 處方不適用（1 歲用 3HP）': 'fail', '腦膜炎卻只規劃 6 個月': 'fail', 'Hr-TB：未排除 RMP 抗藥即加 LFX': 'fail', '6 kg 嬰兒 MDR 接觸者 LFX 250 mg': 'fail', 'RMP 與 rifabutin 同時開立': 'fail', '兒童腦膜炎只開 HRZ': 'fail', '9FQ 合併 EMB 5000 mg': 'fail', '符合指引：兒童 INH 抗藥 HRZE': 'pass', 'HIV（DTG）＋標準處方：需注意': 'caution' }; // re-checked against the engine in every run below

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

for (const vp of [{ name: 'mobile', width: 360, height: 780 }, { name: 'desktop', width: 1280, height: 900 }]) {
  for (const scheme of ['light', 'dark']) {
    const L = `${vp.name}/${scheme}`;
    console.log(`▸ ${L}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW' });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('request', (r) => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) errors.push(`external request: ${r.url()}`); });
    await page.goto(`${origin}/index.html#/audit`);
    const pageChecks = async (tag) => {
      ok((await overflow(page)) <= 0, `${L} ${tag}: horizontal overflow ${await overflow(page)} px`);
      ok((await page.locator('h1').count()) === 1, `${L} ${tag}: expected exactly one <h1>`);
      await page.evaluate(() => window.scrollTo(0, 0)); // the fixed mobile tab bar can sit over whatever was scrolled to
      await axe(page, `${L} ${tag}`);
    };

    // 空白狀態
    await fresh(page);
    ok(await page.locator('.au-result-body .au-waiting').count() === 1, `${L}: empty form should show the waiting state`);
    ok(await page.locator('.au-verdict').count() === 0, `${L}: no verdict before input`);
    await pageChecks('empty');

    for (const sc of SCENARIOS) {
      errors.length = 0;
      await fresh(page);
      await sc.ui(page);
      await submit(page);
      const res = sc.engine();
      ok(sc.expect == null || res.verdict === sc.expect, `${L} ${sc.name}: engine verdict ${res.verdict}, scenario expects ${sc.expect}`);
      if (sc.code) ok(res.findings.some((f) => f.code === sc.code), `${L} ${sc.name}: engine has no ${sc.code}`);
      compare(L, sc.name, await shown(page), res);
      if (sc.extra) await sc.extra(page, L);
      const want = [res.phaseAssumed ? '指定治療階段' : null, (res.durationChecked === false && !res.recommendation.referral) ? '填寫預計總療程' : null, res.dosesChecked === false ? '填寫預計總劑次' : null].filter(Boolean);
      const got = await page.locator('.au-verdict-action button').allTextContents();
      ok(JSON.stringify(got.map((t) => t.trim())) === JSON.stringify(want), `${L} ${sc.name}: qualifier jump buttons ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
      if (res.expected && res.expected.eligible === false) ok((await page.locator('.au-alts li').count()) === (res.expected.eligibleAlternatives || []).length, `${L} ${sc.name}: eligible alternatives not all shown`);
      ok(await page.evaluate(() => document.activeElement?.id === 'au-result-h'), `${L} ${sc.name}: focus not moved to the result heading after 查看審核結果`);
      // 播報（去抖動後）
      await page.waitForFunction((label) => document.getElementById('announcer').textContent.includes(label), res.verdictLabel, { timeout: 4000 }).then(() => ok(true, ''), () => fail(`${L} ${sc.name}: verdict not announced`));
      // 複製摘要
      await page.getByRole('button', { name: '複製摘要' }).click();
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      ok(clip.includes(`審核判定：${res.verdictLabel}${res.verdictQualifier ? `（${res.verdictQualifier}）` : ""}`) && clip.includes('病審'), `${L} ${sc.name}: copied summary incomplete → ${clip.slice(0, 80)}`);
      ok(errors.length === 0, `${L} ${sc.name}: console/page errors → ${errors.join(' ; ')}`);
      await pageChecks(sc.name);
      if (shotsDir && sc.shot) await page.screenshot({ path: path.join(shotsDir, `audit-${vp.name}-${scheme}-${sc.name}.png`), fullPage: true });
    }

    // engine ok:false → 顯示錯誤、不顯示判定、錯誤與欄位關聯
    await fresh(page);
    await patient(page, { age: 65, weight: 60, sex: 'F', pregnant: true });
    await addRow(page, { code: 'AKT-4', qty: 4 });
    await submit(page);
    const bad = E.auditTbPrescription({ ageYears: 65, weightKg: 60, sex: 'F', pregnant: true , renal: 'normal' }, {}, { items: [{ code: 'AKT-4', tablets: 4 }] });
    ok(!bad.ok, `${L}: expected engine ok:false for pregnancy at 65`);
    ok(await page.locator('.au-result-body .au-error').count() === 1 && await page.locator('.au-verdict').count() === 0, `${L}: ok:false must show errors and no verdict`);
    ok((await page.locator('.au-result-body').textContent()).includes(bad.errors[0].message), `${L}: engine error message not shown`);
    await fresh(page);
    await patient(page, { age: 45, weight: 14 });
    await addRow(page, { code: 'INH', strength: 100, qty: 1 });
    await submit(page);
    const bad2 = E.auditTbPrescription({ ageYears: 45, weightKg: 14, renal: 'normal' }, {}, { items: [{ code: 'INH', doseMg: 100 }] });
    ok(!bad2.ok && await page.locator('.au-verdict').count() === 0 && (await page.locator('.au-result-body').textContent()).includes(bad2.errors[0].message), `${L}: adult <15 kg must show engine message and no verdict`);
    ok(await fieldByLabel(page, /^體重/).locator('input').getAttribute('aria-invalid') === 'true', `${L}: engine error not attached to the weight field`);
    // 年齡別極端體重：需勾選確認（預設不勾；改年齡/體重即重設）
    await fresh(page);
    await patient(page, { age: 3, weight: 45 });
    await addRow(page, { code: 'RHZ-DT', qty: 4 }); await fill(page, /^目前是治療第幾個月/, 1); await fill(page, /^醫師預計總療程/, 6);
    await submit(page);
    const wc = E.auditTbPrescription({ ageYears: 3, weightKg: 45, renal: 'normal' }, {}, { items: [{ code: 'RHZ-DT', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 6 });
    const box = form(page).locator('input[name="weightConfirmed-yes"]');
    ok(!wc.ok && wc.errors[0].code === 'NEEDS_CONFIRMATION' && await page.locator('.au-verdict').count() === 0 && await box.isVisible() && !(await box.isChecked()), `${L}: weight confirmation not requested`);
    ok((await page.locator('.au-result-body').textContent()).includes(wc.errors[0].message), `${L}: NEEDS_CONFIRMATION message not shown`);
    const pre = wc.alerts.find((a) => a.code === 'PRECONDITION_NOT_MET');
    ok(pre && await page.locator('[data-state="precondition"]').count() === 1 && (await page.locator('[data-state="precondition"]').textContent()).includes(pre.title), `${L}: PRECONDITION_NOT_MET should be shown as a precondition, not an input error`);
    await box.check(); await submit(page); await page.waitForSelector('.au-verdict');
    const wc2 = E.auditTbPrescription({ ageYears: 3, weightKg: 45, renal: 'normal', weightConfirmed: true }, {}, { items: [{ code: 'RHZ-DT', tablets: 4 }], monthOfTreatment: 1, plannedTotalMonths: 6 });
    compare(L, 'weight-confirmed', await shown(page), wc2);
    await fill(page, /^體重/, 44); await page.waitForTimeout(500);
    ok(!(await box.isChecked()), `${L}: weight confirmation must reset when weight changes`);
    await pageChecks('engine-error');

    // 數量錯誤：列內錯誤訊息須以 aria-describedby 與輸入關聯
    await fresh(page);
    await patient(page, { age: 40, weight: 60 });
    await addRow(page, { code: 'AKT-4', qty: 1.3 });
    await page.locator('.au-editor:visible input[id$="-q"]').first().blur();
    await page.waitForTimeout(400);
    const assoc = await page.evaluate(() => { const i = document.querySelector('.au-editor input[id$="-q"]'); const ids = (i.getAttribute('aria-describedby') || '').split(' '); const e = ids.map((x) => document.getElementById(x)).find((n) => n && n.classList.contains('field-error') && !n.hidden); return i.getAttribute('aria-invalid') === 'true' && !!e; });
    ok(assoc, `${L}: invalid row quantity error not associated with its input`);
    ok(await page.locator('.au-verdict').count() === 0, `${L}: invalid row should not produce a verdict`);

    // 鍵盤：移除列後焦點移到下一列；每列的控制項都有可及名稱
    await fresh(page);
    await patient(page, { age: 40, weight: 60 });
    await addRow(page, { code: 'INH', strength: 100, qty: 3 }); await addRow(page, { code: 'RMP', strength: 300, qty: 2 }); await addRow(page, { code: 'EMB', strength: 400, qty: 3 });
    const names = await page.evaluate(() => [...document.querySelectorAll('.au-editor .au-row select, .au-editor .au-row input, .au-editor .au-row button')].filter((n) => n.offsetParent).map((n) => (n.labels?.[0]?.textContent || n.getAttribute('aria-label') || '').trim()));
    ok(names.every((n) => n.length > 0) && names.some((n) => n.includes('第 2 項')), `${L}: every row control needs a name including its row number → ${names.join(' | ')}`);
    await page.locator('.au-editor:visible .au-remove').nth(1).click();
    ok(await page.locator('.au-editor:visible .au-row').count() === 2, `${L}: row not removed`);
    ok(await page.evaluate(() => document.activeElement?.matches('select[id$="-p"]') && document.activeElement.value === 'EMB'), `${L}: focus not moved to the next row after removal`);
    const sizes = await page.evaluate(() => [...document.querySelectorAll('.au-form-card button, .au-form-card select, .au-form-card input, .au-form-card summary, .au-example')].filter((n) => n.offsetParent).map((n) => { const r = n.getBoundingClientRect(); return [r.width, r.height]; }));
    ok(sizes.every(([w, hh]) => w >= 24 && hh >= 24), `${L}: interactive targets smaller than 24 px`);

    // 練習範例
    for (const [label, verdict] of Object.entries(EXAMPLE_VERDICTS)) {
      await page.locator('.au-example', { hasText: label }).click();
      await page.waitForSelector('.au-verdict');
      ok((await page.locator('.au-verdict').getAttribute('data-verdict')) === verdict, `${L}: example “${label}” → ${await page.locator('.au-verdict').getAttribute('data-verdict')}, expected ${verdict}`);
    }
    await page.waitForFunction(() => !document.querySelector('#toasts .toast'), null, { timeout: 8000 }); // transient toast may overlap targets
    await pageChecks('examples');

    // 重設
    await page.locator('.au-form-card').getByRole('button', { name: '重設' }).click();
    await page.locator('dialog.modal').getByRole('button', { name: '重設' }).click();
    await page.waitForSelector('.au-result-body .au-waiting');
    ok(await page.locator('.au-editor:visible .au-row').count() === 1, `${L}: reset should leave one blank row`);
    ok(errors.length === 0, `${L}: console/page errors → ${errors.join(' ; ')}`);

    // 列印樣式：輸入表單隱藏、報告標頭與免責聲明出現
    await page.locator('.au-example', { hasText: '劑量不足' }).click(); await page.waitForSelector('.au-verdict');
    await page.emulateMedia({ media: 'print' });
    const pr = await page.evaluate(() => ({ form: getComputedStyle(document.querySelector('.au-form-card')).display, head: getComputedStyle(document.querySelector('.au-print-head')).display, disc: getComputedStyle(document.querySelector('.au-print-disclaimer')).display, inputs: getComputedStyle(document.querySelector('.au-sec.print-only')).display }));
    ok(pr.form === 'none' && pr.head !== 'none' && pr.disc !== 'none' && pr.inputs !== 'none', `${L}: print layout wrong → ${JSON.stringify(pr)}`);
    if (shotsDir && vp.name === 'desktop' && scheme === 'light') await page.pdf?.({ path: path.join(shotsDir, 'audit-report.pdf') }).catch(() => {});
    await page.emulateMedia({ media: 'screen' });
    await ctx.close();
  }
}

await browser.close();
server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
