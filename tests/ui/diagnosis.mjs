// UI scenario + accessibility test for #/diagnosis (Playwright + axe-core).
//   npm i --no-save axe-core   (once)
//   node tests/ui/diagnosis.mjs [--shots <dir>]
// Serves the repo with `python3 -m http.server` on a free port, then drives realistic scenarios at
// 360 px and 1280 px in light and dark: expected classifications appear, no console errors,
// no horizontal overflow, zero axe violations (WCAG 2.x A/AA), keyboard operation of the flowchart.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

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
const settle = (page) => page.waitForFunction(() => document.querySelector('#view h1') && document.querySelector('.dx'), null, { timeout: 8000 });

/** Wait until `locator` contains `text` (the views debounce recomputation ~220 ms). */
async function sees(locator, text, label) {
  try { await locator.filter({ hasText: text }).first().waitFor({ timeout: 4000 }); ok(true, label); }
  catch { fail(`${label}: expected “${text}”, got “${((await locator.first().textContent().catch(() => '')) || '').slice(0, 160)}”`); }
}
const panel = (page) => page.locator('.tab-panel:not([hidden])');
const group = (scope, legend) => scope.locator('fieldset', { has: scope.page().locator('legend', { hasText: legend }) }).first();
const pick = (scope, legend, option) => group(scope, legend).locator('label', { hasText: option }).first().click();
const sw = (scope, label) => scope.locator('label.toggle', { hasText: label }).first().click();
const fill = (scope, label, value) => scope.locator('.field', { has: scope.page().locator('label.field-label', { hasText: label }) }).locator('input').first().fill(value);
const stepTo = (page, n) => page.locator('.dx-step').nth(n - 1).click();
const tbResult = (page) => page.locator('.tab-panel:not([hidden]) .split .dx-result-card .dx-result-body');

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

for (const vp of [{ name: 'mobile', width: 360, height: 760 }, { name: 'desktop', width: 1280, height: 900 }]) {
  for (const scheme of ['light', 'dark']) {
    const L = `${vp.name}/${scheme}`;
    console.log(`▸ ${L}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW' });
    const page = await ctx.newPage();
    const errors = [];
    let expect404 = false; // #/ltbi is built separately; its module may not exist yet (the shell then shows 「尚未就緒」)
    page.on('console', (m) => { if (m.type() === 'error' && !(expect404 && /404/.test(m.text()))) errors.push(m.text()); });
    page.on('response', (r) => { if (r.status() === 404 && !(expect404 && r.url().endsWith('/js/views/ltbi.js'))) errors.push(`404: ${r.url()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('request', (r) => { if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) errors.push(`external request: ${r.url()}`); });
    const shot = async (name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `dx-${vp.name}-${scheme}-${name}.png`), fullPage: true }); };
    const pageChecks = async (tag) => {
      ok((await overflow(page)) <= 0, `${L} ${tag}: horizontal overflow ${await overflow(page)} px`);
      ok((await page.locator('h1').count()) === 1, `${L} ${tag}: expected exactly one <h1>`);
      // axe's target-size check counts controls partly covered by the fixed top bar at the current scroll
      // position as too small; check from the top of the page so only real target sizes are measured.
      await page.evaluate(() => window.scrollTo(0, 0));
      await axe(page, `${L} ${tag}`);
    };

    await page.goto(`${origin}/index.html#/diagnosis`);
    await settle(page);
    await page.evaluate(() => { Object.keys(localStorage).filter((k) => k.startsWith('tbdrug:diagnosis')).forEach((k) => localStorage.removeItem(k)); });
    await page.reload(); await settle(page);
    const P = panel(page);

    // ── 1. initial state: CXR not yet done ──
    await sees(tbResult(page), '資料不足，需先完成胸部 X 光', `${L} tb initial`);
    await pageChecks('tb initial');

    // ── 2. high suspicion CXR, smear+ NAAT+ → bacteriologically confirmed, must notify ──
    await stepTo(page, 2); await fill(P, '咳嗽持續時間', '3');
    await stepTo(page, 3); await pick(P, '胸部 X 光結果', '高度懷疑肺結核');
    await sees(tbResult(page), '疑似個案（檢查進行中）', `${L} tb CXR high → presumptive`);
    await stepTo(page, 4);
    ok(await page.evaluate(() => document.activeElement?.classList.contains('dx-step-title')), `${L}: focus not moved to step heading`);
    await pick(P, '痰塗片', '陽性'); await pick(P, '核酸增幅', '陽性');
    await sees(tbResult(page), '細菌學確診之結核個案', `${L} tb smear+/NAAT+ → confirmed`);
    ok(await tbResult(page).locator('[data-code="RPT-REQUIRED"]').count() === 1, `${L}: RPT-REQUIRED alert missing`);
    ok(await tbResult(page).locator('a.rule-link[href^="#/rules?id="]').count() > 0, `${L}: no rule deep links in result`);
    await shot('tb-confirmed');
    await pageChecks('tb confirmed');

    // ── 3. smear+ NAAT− → evaluate NTM; inhibitor toggle appears ──
    ok(await P.locator('label.toggle', { hasText: '核酸複製抑制物' }).isHidden(), `${L}: inhibitor toggle visible too early`);
    await pick(P, '核酸增幅', '陰性');
    await sees(tbResult(page), '審慎評估是否為非結核分枝桿菌', `${L} tb smear+/NAAT− → evaluate NTM`);
    ok(await P.locator('label.toggle', { hasText: '核酸複製抑制物' }).isVisible(), `${L}: inhibitor toggle not revealed`);

    // ── 4. culture NTM → not TB, no notification ──
    await pick(P, '分枝桿菌培養', '非結核分枝桿菌');
    await sees(tbResult(page), '非結核分枝桿菌（非結核病）', `${L} tb culture NTM`);
    ok(await tbResult(page).locator('[data-code="RPT-REQUIRED"]').count() === 0, `${L}: NTM should not require notification`);

    // ── 5. child + HIV + extrapulmonary (CNS) + DST risk ──
    await pick(P, '分枝桿菌培養', '結核分枝桿菌群');
    await stepTo(page, 1); await fill(P, '年齡', '4'); await sw(P, '愛滋病毒感染者');
    await stepTo(page, 5); await pick(P, '快速分子抗藥性檢測適用族群', '再治個案');
    await stepTo(page, 6); await P.locator('select').first().selectOption('cns');
    await sees(tbResult(page), '中樞神經系統結核', `${L} tb extrapulmonary CNS advice`);
    for (const code of ['DX-PEDS-CONTACT', 'DX-HIV-WORKUP', 'DST-MOLECULAR-INDICATED', 'DX-EP-UNDER5-BCG']) {
      ok(await tbResult(page).locator(`[data-code="${code}"]`).count() >= 1, `${L}: alert ${code} missing`);
    }
    await sees(tbResult(page), '快速分子抗藥性檢測', `${L} tb molecular DST section`);
    await tbResult(page).locator('details.trace > summary').click();
    ok(await tbResult(page).locator('.trace-step').count() > 5, `${L}: decision trace not expanded`);
    await pageChecks('tb full');

    // ── 6. invalid input → accessible inline message, no crash ──
    await stepTo(page, 1); await fill(P, '年齡', 'abc');
    await sees(tbResult(page), '輸入有誤，結果暫停更新', `${L} invalid age message`);
    ok(await P.locator('input[aria-invalid="true"]').count() >= 1, `${L}: invalid field not marked aria-invalid`);
    await pageChecks('tb invalid');
    await fill(P, '年齡', '40');
    await sees(tbResult(page), '細菌學確診之結核個案', `${L} recovers after fixing input`);

    // ── 7. persistence across reload ──
    await page.waitForTimeout(300);
    await page.reload(); await settle(page);
    await sees(tbResult(page), '細菌學確診之結核個案', `${L} state restored after reload`);

    // ── 8. quick tools ──
    await P.locator('.dx-quad-btn', { hasText: '高度懷疑為結核分枝桿菌' }).click();
    await sees(P.locator('.dx-sn-out'), '高度懷疑為結核分枝桿菌', `${L} 表 3-1 quadrant`);
    ok(await P.locator('.dx-quad-btn[aria-pressed="true"]').count() === 1, `${L}: quadrant aria-pressed`);
    await pick(P, '第一次分子檢測', '抗藥');
    await sees(P.locator('.card').filter({ hasText: 'rifampin 分子檢測判讀' }), '低危險群：宜以分子檢測再次確認', `${L} rifampin low-risk resistant`);
    await sw(P, '屬抗藥高危險群');
    await sees(P.locator('.card').filter({ hasText: 'rifampin 分子檢測判讀' }), '可先診斷為 rifampin 抗藥', `${L} rifampin high-risk resistant`);

    // ── 9. LTBI: TST discrepancy, IGRA carry-over, pathway → treat → #/ltbi ──
    await page.getByRole('tab', { name: '潛伏結核感染（LTBI）' }).click();
    const LP = panel(page);
    await fill(LP, '受檢者年齡', '10');
    await LP.locator('.dx-tool-btn', { hasText: 'TST 判讀' }).click();
    const tool = (id) => LP.locator(`.dx-tool[data-tool="${id}"]`);
    await fill(tool('tst'), 'TST 硬結直徑', '12'); await fill(tool('tst'), '距卡介苗接種', '3');
    await sees(tool('tst'), '曾接種卡介苗', `${L} TST waits for BCG status (no silent default)`);
    ok(await tool('tst').locator('.dx-waiting').count() === 1, `${L}: TST must not interpret before BCG status is chosen`);
    await pick(tool('tst'), '曾接種卡介苗', '是');
    await sees(tool('tst'), 'TST 陽性', `${L} TST ch10 positive`);
    ok(await tool('tst').locator('[data-code="LT-TST-DISCREPANCY"]').count() === 1, `${L}: TST ch8/ch10 discrepancy alert not shown`);
    await pageChecks('ltbi tst');
    await shot('ltbi-tst');

    // BCG unknown with discordant readings: never shown as 陰性
    await pick(tool('tst'), '曾接種卡介苗', '不明'); await fill(tool('tst'), 'TST 硬結直徑', '7');
    await sees(tool('tst'), '無法判定（卡介苗接種史不明）', `${L} TST BCG unknown → undetermined`);
    ok(await tool('tst').locator('[data-code="LT-BCG-UNKNOWN"]').count() === 1, `${L}: LT-BCG-UNKNOWN alert missing`);
    ok((await tool('tst').locator('.dx-reading').allTextContents()).join('|').match(/陽性.*\|.*陰性|陰性.*\|.*陽性/) !== null, `${L}: both BCG readings must be shown`);
    ok(!(await tool('tst').locator('.dx-verdict-label').first().textContent()).includes('陰性'), `${L}: undetermined TST displayed as 陰性`);
    ok(await tool('tst').getByRole('button', { name: /帶入治療評估/ }).count() === 0, `${L}: undetermined TST must not be carried into the pathway`);
    await pageChecks('ltbi tst unknown');
    await shot('ltbi-tst-unknown');

    await LP.locator('.dx-tool-btn', { hasText: '接觸者檢查' }).click();
    await sw(tool('contact'), '指標個案痰塗片陽性');
    await sees(tool('contact'), '痰塗片陽性且培養為結核分枝桿菌之肺結核：全年齡層接觸者', `${L} contact plan column label`);

    await LP.locator('.dx-tool-btn', { hasText: '嬰幼兒接觸者' }).click();
    await pick(tool('infant'), '暴露時年齡', '30 日至 2 歲'); await fill(tool('infant'), '第 1 次 TST', '3');
    await sees(tool('infant'), '已接種卡介苗', `${L} infant plan waits for BCG status`);
    await pick(tool('infant'), '已接種卡介苗', '否');
    await sees(tool('infant'), '進行預防性治療', `${L} infant plan`);
    ok(await tool('infant').locator('.dx-states > li').count() >= 4, `${L}: infant steps not rendered`);
    ok(await tool('infant').locator('.dx-states > li.is-current').count() >= 1, `${L}: infant current step not marked`);

    await LP.locator('.dx-tool-btn', { hasText: '肝功能監測' }).click();
    await fill(tool('liver'), '目前 ALT', '6');
    await sees(tool('liver'), '符合肝炎定義', `${L} liver hepatitis definition`);

    // 3-year-old, TST positive → treat_pending_igra (+ prescribing button)
    await fill(LP, '受檢者年齡', '3');
    await LP.locator('.dx-tool-btn', { hasText: 'TST 判讀' }).click();
    await pick(tool('tst'), '曾接種卡介苗', '是'); await fill(tool('tst'), 'TST 硬結直徑', '12');
    await sees(tool('tst'), 'TST 陽性', `${L} 3-year-old TST positive`);
    await tool('tst').getByRole('button', { name: '將 TST 結果帶入治療評估' }).click();
    await sees(tool('pathway'), '請先輸入', `${L} pathway waits for clinical triage`);
    await pick(tool('pathway'), '臨床與胸部 X 光判讀', 'X 光正常');
    // no CXR within 1 month → blocked; the pending decision is shown but no prescribing button
    await sees(tool('pathway'), '先完成 1 個月內胸部 X 光', `${L} pathway without CXR → blocked`);
    await sees(tool('pathway'), '完成胸部 X 光後之判定', `${L} pending decision shown while blocked`);
    ok(await tool('pathway').locator('[data-code="LT-CXR-REQUIRED-BEFORE-TREATMENT"]').count() === 1, `${L}: CXR-required alert missing`);
    ok(await tool('pathway').getByRole('button', { name: '前往 LTBI 處方' }).count() === 0, `${L}: prescribing button must not appear while blocked`);
    await shot('ltbi-cxr-blocked');
    await sw(tool('pathway'), '有最近 1 個月內胸部 X 光');
    await sees(tool('pathway'), '建議開始治療，視 8 週後 IGRA', `${L} pathway → treat_pending_igra`);
    ok(await tool('pathway').locator('input[value="tst_positive"]').isChecked(), `${L}: TST positive not carried as tst_positive`);
    ok(await tool('pathway').getByRole('button', { name: '前往 LTBI 處方' }).waitFor({ timeout: 4000 }).then(() => true, () => false), `${L}: prescribing button missing for treat_pending_igra`);
    await shot('ltbi-pending-igra');

    // negative IGRA needs context: missing → needs input (no bare 「觀察」)
    await LP.locator('.dx-tool-btn', { hasText: 'IGRA 判讀' }).click();
    await pick(tool('igra'), 'IGRA 結果', '陰性');
    await sees(tool('igra'), '尚無法給出處置建議', `${L} IGRA negative without context → needs input`);
    ok(await tool('igra').getByRole('button', { name: /前往「是否為結核病接觸者」/ }).count() === 1, `${L}: jump-to-field button for missing context`);
    ok(!(await tool('igra').locator('.dx-result-body').innerText()).includes('觀察'), `${L}: bare 「觀察」 shown without context`);
    ok(await tool('igra').getByRole('button', { name: /帶入治療評估/ }).count() === 0, `${L}: needs-input result must not be carried`);
    await pageChecks('ltbi igra needs input');
    // 3-year-old contact, 3 weeks after exposure → window prophylaxis + retest
    await pick(tool('igra'), '是否為結核病接觸者', '是');
    await sees(tool('igra'), '距與指標個案終止有效暴露之週數', `${L} IGRA still needs weeks`);
    await fill(tool('igra'), '距終止有效暴露', '3');
    await sees(tool('igra'), '預防性治療，滿 8 週複驗', `${L} 3-year-old negative IGRA at 3 weeks → window prophylaxis`);
    await shot('ltbi-igra-window');
    // adult contact, 4 weeks → retest at 8 weeks
    await fill(LP, '受檢者年齡', '30'); await fill(tool('igra'), '距終止有效暴露', '4');
    await sees(tool('igra'), '滿 8 週後再檢驗', `${L} adult negative IGRA at 4 weeks → retest`);
    ok(!/^觀察$/.test((await tool('igra').locator('.dx-verdict-label').first().textContent()).trim()), `${L}: adult early negative shown as bare 觀察`);

    // indeterminate IGRA (mitogen−nil < 0.5) carried into the pathway
    await pick(tool('igra'), 'IGRA 結果', '無法判讀'); await fill(tool('igra'), 'Nil', '1'); await fill(tool('igra'), 'Mitogen − Nil', '0.2');
    await sees(tool('igra'), '可能為免疫力不佳', `${L} IGRA indeterminate low mitogen`);
    await tool('igra').getByRole('button', { name: '將 IGRA 結果帶入治療評估' }).click();
    await sees(tool('pathway'), 'IGRA 無法判定', `${L} pathway with indeterminate_low_mitogen`);
    ok(await tool('pathway').locator('input[value="indeterminate_low_mitogen"]').isChecked(), `${L}: indeterminate not carried as indeterminate_low_mitogen`);
    ok(await tool('pathway').getByRole('button', { name: '前往 LTBI 處方' }).count() === 1, `${L}: prescribing button missing (indeterminate → treat)`);

    await LP.locator('.dx-tool-btn', { hasText: 'IGRA 判讀' }).click();
    await pick(tool('igra'), 'IGRA 結果', '陽性');
    await sees(tool('igra'), '轉介合作醫師進行治療評估', `${L} IGRA positive`);
    await tool('igra').getByRole('button', { name: '將 IGRA 結果帶入治療評估' }).click();
    await sees(tool('pathway'), 'IGRA 陽性：排除活動性結核病後給予 LTBI 治療', `${L} pathway → treat`);
    ok(await tool('pathway').locator('input[value="igra_positive"]').isChecked(), `${L}: IGRA positive not carried as igra_positive`);
    ok(!/\b(treat|igra_positive|tst_positive|policy_target|smear_positive_all_ages)\b/.test(await LP.innerText()), `${L}: raw code displayed in LTBI tab`);
    await pageChecks('ltbi pathway');
    await shot('ltbi-treat');
    expect404 = !existsSync(path.join(root, 'js/views/ltbi.js'));
    await tool('pathway').getByRole('button', { name: '前往 LTBI 處方' }).click();
    await page.waitForFunction(() => location.hash.startsWith('#/ltbi'));
    ok((await page.evaluate(() => location.hash)) === '#/ltbi', `${L}: treat button must navigate to #/ltbi with nothing in the URL`);

    // ── 10. flowchart explorer (keyboard) ──
    await page.goto(`${origin}/index.html#/diagnosis?tab=flow`); await settle(page);
    expect404 = false;
    const FP = panel(page);
    await FP.getByRole('button', { name: '重新開始' }).click();
    const opt = FP.locator('.flow-opt', { hasText: '異常：高度懷疑肺結核' });
    await opt.focus(); await page.keyboard.press('Enter');
    ok(await page.evaluate(() => document.activeElement?.classList.contains('flow-cur-head')), `${L}: focus not moved to current flow step`);
    await page.keyboard.press('Tab'); // first option of the new decision
    await FP.locator('.flow-opt', { hasText: '塗片陽性、NAAT 陽性' }).focus(); await page.keyboard.press('Enter');
    await sees(FP.locator('.flow-current'), '流程終點', `${L} flow reaches an end node`);
    await sees(FP.locator('.flow-current'), '肺結核', `${L} flow 圖 3-1 smear+/NAAT+ → 肺結核`);
    ok(await FP.locator('.flow-node.is-path').count() === 3, `${L}: highlighted path should have 3 passed nodes`);
    ok(await FP.locator('.flow-node[aria-current="step"]').count() === 1, `${L}: current node not marked`);
    ok(await FP.locator('.flow-edge.is-path').count() === 3, `${L}: highlighted edges`);
    await FP.locator('.flow-node', { hasText: '抗生素治療 1 星期' }).click();
    await sees(FP.locator('.flow-current'), '抗生素治療 1 星期', `${L} jump to node by clicking the map`);
    await pick(FP, '選擇流程圖', '圖 10-1');
    await sees(FP.locator('.flow-current'), '臨床與胸部 X 光判讀', `${L} flow 圖 10-1 loaded`);
    await FP.locator('.flow-opt', { hasText: 'X 光正常' }).click();
    await FP.locator('.flow-opt', { hasText: '5 歲（含）以上' }).click();
    await FP.locator('.flow-opt', { hasText: 'IGRA 陽性' }).click();
    await sees(FP.locator('.flow-current'), 'LTBI 治療', `${L} flow 圖 10-1 → treat`);
    await FP.locator('details.disclosure summary', { hasText: '流程圖文字版' }).click();
    ok(await FP.locator('.flow-alt > li').count() >= 10, `${L}: text alternative incomplete`);
    await pageChecks('flow');
    await shot('flow');

    // target size (WCAG 2.5.8) inside the view; checkboxes/radios inside a large label are exempt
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

await browser.close();
server.kill();
console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
