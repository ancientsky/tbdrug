// UI test for #/learn（互動教學）: Playwright + axe-core.
//   npm i --no-save axe-core     (once; Playwright/Chromium must be available)
//   node tests/ui/learn.mjs [--shots <dir>]
// Serves the repo with `python3 -m http.server` on a free port, then at 360 px and 1280 px in light and dark:
// plays a full branching case to its end (incl. going back to try another branch), answers one quiz question of
// every type by keyboard only, uses the drug compare + self-test, walks a flowchart and the treatment timeline,
// and searches the glossary. Every major state is checked for console errors, horizontal overflow and axe (WCAG A/AA).
import { spawn } from 'node:child_process';
import net from 'node:net';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shotsArg = process.argv.indexOf('--shots');
const shotsDir = shotsArg > -1 ? path.resolve(process.argv[shotsArg + 1]) : null;

let chromium; let axeSource;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is not installed.'); process.exit(2); }
try { axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { console.error('axe-core is missing: run `npm i --no-save axe-core`.'); process.exit(2); }
const { QUIZ } = await import(pathToFileURL(path.join(root, 'js/content/quiz.js')).href);
const { getCase } = await import(pathToFileURL(path.join(root, 'js/content/cases.js')).href);

/* ───────── static server (python3 -m http.server on a free port) ───────── */
const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const origin = `http://127.0.0.1:${port}`;
for (let i = 0; i < 50; i += 1) { // wait until it answers
  const up = await new Promise((res) => { const c = net.connect(port, '127.0.0.1', () => { c.end(); res(true); }); c.on('error', () => res(false)); });
  if (up) break; await new Promise((r) => setTimeout(r, 100));
}

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const failures = []; let checks = 0;
const fail = (msg) => { failures.push(msg); console.error(`  ✗ ${msg}`); };
const ok = (cond, msg) => { checks += 1; if (!cond) fail(msg); };

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

try {
  for (const vp of [{ name: 'mobile', width: 360, height: 780 }, { name: 'desktop', width: 1280, height: 900 }]) {
    for (const scheme of ['light', 'dark']) {
      const label = `${vp.name}/${scheme}`;
      if (process.env.LEARN_ONLY && process.env.LEARN_ONLY !== label) continue;
      console.log(`▸ ${label}`);
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: scheme === 'dark' ? 'reduce' : 'no-preference', locale: 'zh-TW' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('requestfailed', (r) => { if (!/\/js\/views\/(?!learn)/.test(r.url())) errors.push(`requestfailed: ${r.url()}`); });

      const shot = async (name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `learn-${vp.name}-${scheme}-${name}.png`), fullPage: true }); };
      const state = async (name, { axe = true } = {}) => {
        await page.waitForTimeout(120);
        ok(errors.length === 0, `${label} ${name}: console/page errors → ${errors.join(' ; ')}`); errors.length = 0;
        const of = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        ok(of <= 0, `${label} ${name}: horizontal overflow of ${of} px`);
        if (axe) {
          await page.evaluate(axeSource);
          const res = await page.evaluate(async (tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), AXE_TAGS);
          checks += 1;
          for (const v of res.violations) fail(`${label} ${name}: axe ${v.id} (${v.impact}) — ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
        }
        if (vp.name === 'mobile') {
          const small = await page.evaluate(() => [...document.querySelectorAll('#view a[href], #view button, #view input, #view select, #view summary')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.width < 24 || r.height < 24) && !el.closest('.sr-only') && getComputedStyle(el).display !== 'inline' && el.type !== 'radio' && el.type !== 'checkbox'; }).map((el) => el.outerHTML.slice(0, 80)));
          ok(small.length === 0, `${label} ${name}: targets smaller than 24×24 px → ${small.join(' | ')}`);
        }
      };
      const active = async () => { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); return page.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, text: (a.textContent || '').trim().slice(0, 60), type: a.type || '', cls: a.className && a.className.baseVal === undefined ? a.className : '' }; }); };
      const tabUntil = async (pred, max = 40) => { for (let i = 0; i < max; i += 1) { await page.keyboard.press('Tab'); if (pred(await active())) return true; } return false; };
      const announced = async (re = /\S{2}/) => { try { await page.waitForFunction((src) => new RegExp(src).test(`${document.getElementById('announcer').textContent} ${document.getElementById('announcer-assertive').textContent}`), re.source, { timeout: 2000 }); } catch { /* checked below */ } return page.evaluate(() => `${document.getElementById('announcer').textContent} ${document.getElementById('announcer-assertive').textContent}`); };

      await page.goto(`${origin}/index.html#/learn`); await page.reload();
      await page.waitForSelector('.ln-hub [role="tablist"]');
      ok((await page.locator('h1').count()) === 1, `${label}: expected exactly one <h1>`);
      ok((await page.locator('[role="tab"]').count()) === 5, `${label}: expected 5 section tabs`);
      await state('hub (cases list)'); await shot('cases-list');

      /* ───── 情境演練：play a full case, try another branch, reach the debrief ───── */
      const caseId = 'new-smear-positive'; const kase = getCase(caseId);
      await page.focus(`button[data-case="${caseId}"]`); await page.keyboard.press('Enter');
      await page.waitForSelector('.ln-scene');
      ok((await active()).tag === 'H3', `${label} case: focus not moved to the scene heading`);
      ok((await page.locator('.ln-options[role="radiogroup"] input[type="radio"]').count()) >= 2, `${label} case: choices are not a radiogroup of radios`);
      // confirm without choosing → error announced
      await page.locator('.ln-scene .ln-actions button').focus(); await page.keyboard.press('Enter');
      ok(await page.locator('.ln-scene .field-error:not([hidden])').count() === 1, `${label} case: missing-choice error not shown`);
      let scene = 0; let rewound = false;
      while (await page.locator('.ln-scene .ln-options[role="radiogroup"]').count()) {
        scene += 1;
        const stepText = await page.locator('.ln-scene-title > span:last-child').textContent();
        const step = Object.values(kase.steps).find((s) => s.text === stepText);
        const wrongIdx = step.choices.findIndex((c) => c.score !== 2);
        // keyboard: focus first radio, ArrowDown to the wanted option (first scene picks a sub-optimal one), Tab to confirm
        await page.locator('.ln-scene input[type="radio"]').first().focus();
        const want = scene === 1 && !rewound ? wrongIdx : step.choices.findIndex((c) => c.score === 2);
        if (want === 0) await page.keyboard.press('Space'); else for (let k = 0; k < want; k += 1) await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Tab'); ok((await active()).text.includes('確定選擇'), `${label} case: Tab after radios does not reach the confirm button`);
        await page.keyboard.press('Enter');
        await page.waitForSelector('.ln-feedback', { timeout: 5000 }).catch(async () => { fail(`${label} case: no feedback; scene=${scene}; active=${JSON.stringify(await active())}; html=${(await page.locator('.ln-scene').innerHTML()).slice(0, 600)}`); });
        ok((await active()).tag === 'H4', `${label} case: focus not moved to the feedback`);
        ok(await page.locator('.ln-feedback .ln-tag svg').count() >= 1 && /最符合指引|可接受|不符合/.test(await page.locator('.ln-feedback .ln-tag').first().textContent()), `${label} case: verdict lacks icon + text`);
        ok((await page.locator('.ln-feedback .cite-chip').count()) >= 1, `${label} case: feedback has no citation chip`);
        ok((await announced()).length > 2, `${label} case: feedback not announced`);
        if (scene === 1 && !rewound) {
          rewound = true;
          await state('case feedback (sub-optimal)'); await shot('case-feedback');
          // go back and try another branch
          await page.getByRole('button', { name: '改選這一幕' }).focus(); await page.keyboard.press('Enter');
          await page.waitForSelector('.ln-scene .ln-options[role="radiogroup"]');
          ok((await page.locator('.ln-path-item.is-best, .ln-path-item.is-ok, .ln-path-item.is-bad').count()) === 0, `${label} case: rewind did not clear the path`);
          scene = 0; continue;
        }
        await page.locator('.ln-scene .ln-actions .btn-primary').focus(); await page.keyboard.press('Enter');
        if (scene > 10) break;
      }
      await page.waitForSelector('.ln-debrief');
      ok((await page.locator('.ln-debrief .ln-ring[role="img"]').getAttribute('aria-label')).includes('100%'), `${label} case: debrief score is not 100% after choosing the best options`);
      ok((await page.locator('.ln-review > li').count()) === 4, `${label} case: debrief should review 4 scenes`);
      ok((await page.locator('.ln-takeaways li').count()) === kase.steps.e1.takeaways.length, `${label} case: takeaways missing`);
      ok((await page.locator('.ln-debrief a[href="#/treatment"]').count()) >= 1, `${label} case: no deep link to #/treatment`);
      await state('case debrief'); await shot('case-debrief');
      // filters on the list
      await page.getByRole('button', { name: '回情境列表' }).click();
      await page.locator('label.seg:has-text("公衛人員")').click();
      ok(/共 \d+ 個情境/.test(await page.locator('.ln-cases .ln-count').textContent()) && (await page.locator('.ln-case-card').count()) < 16, `${label} case: audience filter had no effect`);

      /* ───── 測驗：one question of every type, keyboard only ───── */
      await page.locator('[role="tab"][aria-selected="true"]').focus();
      await page.keyboard.press('ArrowRight');
      ok((await active()).text.includes('測驗'), `${label} quiz: ArrowRight did not move to the quiz tab`);
      await page.waitForSelector('.ln-quiz-setup');
      await state('quiz setup');
      await page.getByRole('button', { name: '題型體驗：每種題型各一題' }).focus(); await page.keyboard.press('Enter');
      const seenTypes = new Set();
      for (let n = 0; n < 5; n += 1) {
        await page.waitForSelector('.ln-question');
        const { qid, type } = await page.locator('.ln-question').evaluate((el) => ({ qid: el.dataset.qid, type: el.dataset.type }));
        const q = QUIZ.find((x) => x.id === qid); seenTypes.add(type);
        ok((await active()).tag === 'H3', `${label} quiz ${type}: focus not on the question heading`);
        let expectCorrect = false;
        if (type === 'single') {
          await page.keyboard.press('Tab'); ok((await active()).type === 'radio', `${label} quiz single: Tab does not reach a radio`);
          for (let k = 0; k < q.answer; k += 1) await page.keyboard.press('ArrowDown');
          if (q.answer === 0) await page.keyboard.press('Space');
          await page.keyboard.press('Tab'); expectCorrect = true;
          ok(await page.locator('.ln-question [role="radiogroup"]').count() === 1, `${label} quiz single: no radiogroup`);
        } else if (type === 'multi') {
          // submit empty first → error
          ok(await tabUntil((a) => a.text.includes('送出答案')), `${label} quiz multi: submit not reachable`);
          await page.keyboard.press('Enter');
          ok(await page.locator('.ln-question .field-error:not([hidden])').count() === 1, `${label} quiz multi: empty-answer error not shown`);
          ok((await active()).type === 'checkbox', `${label} quiz multi: focus not returned to the first checkbox`);
          for (let k = 0; k < q.options.length; k += 1) { if (q.answer.includes(k)) await page.keyboard.press('Space'); if (k < q.options.length - 1) await page.keyboard.press('Tab'); }
          await page.keyboard.press('Tab'); expectCorrect = true;
        } else if (type === 'numeric') {
          await page.keyboard.press('Tab'); ok((await active()).tag === 'INPUT', `${label} quiz numeric: Tab does not reach the input`);
          await page.keyboard.type(String(q.answer + (q.tolerance ? q.tolerance / 2 : 0)));
          expectCorrect = true;
        } else if (type === 'order') {
          // selection sort with the up buttons (focus stays on the moved item's up button)
          for (let pos = 0; pos < q.answer.length; pos += 1) {
            const textNow = await page.locator('.ln-order-text').allTextContents();
            let cur = textNow.indexOf(q.items[q.answer[pos]]);
            if (cur === pos) continue;
            await page.locator('.ln-order-item').nth(cur).locator('.ln-up-btn').focus();
            while (cur > pos) { await page.keyboard.press('Enter'); cur -= 1; }
          }
          ok(/已移到第/.test(await page.locator('.ln-order-wrap [aria-live]').textContent()), `${label} quiz order: move not announced`);
          expectCorrect = true;
        } else if (type === 'match') {
          const sels = page.locator('.ln-match select');
          for (let k = 0; k < q.left.length; k += 1) {
            const opts = await sels.nth(k).locator('option').evaluateAll((os) => os.map((o) => o.value));
            const target = opts.indexOf(String(q.answer[k]));
            await sels.nth(k).focus();
            for (let s = 0; s < target; s += 1) await page.keyboard.press('ArrowDown');
          }
          expectCorrect = true;
        }
        if ((await active()).text !== '送出答案') ok(await tabUntil((a) => a.text.includes('送出答案')), `${label} quiz ${type}: submit not reachable by Tab`);
        await page.keyboard.press('Enter');
        await page.waitForSelector('.ln-feedback');
        ok((await active()).tag === 'H4', `${label} quiz ${type}: focus not moved to the explanation`);
        const verdict = await page.locator('.ln-feedback .ln-tag').first().textContent();
        if (expectCorrect) ok(verdict.includes('答對了'), `${label} quiz ${type} (${qid}): expected 答對了, got ${verdict}`);
        ok((await page.locator('.ln-feedback .cite-chip').count()) >= 1, `${label} quiz ${type}: no citation chip`);
        ok((await page.locator('.ln-feedback').textContent()).includes(q.explanation), `${label} quiz ${type}: explanation not shown verbatim`);
        ok(/答對了|答錯了|部分正確/.test(await announced(/答對了|答錯了|部分正確/)), `${label} quiz ${type}: verdict not announced`);
        await state(`quiz ${type} answered`, { axe: n < 5 }); if (n === 0 || type === 'order' || type === 'match') await shot(`quiz-${type}`);
        await page.locator('.ln-question .ln-actions .btn-primary').focus(); await page.keyboard.press('Enter');
      }
      ok(seenTypes.size === 5, `${label} quiz: saw only ${[...seenTypes].join(',')}`);
      await page.waitForSelector('.ln-debrief');
      ok((await page.locator('.ln-debrief .ln-ring').getAttribute('aria-label')).includes('100%'), `${label} quiz: summary not 100%`);
      await state('quiz summary'); await shot('quiz-summary');
      await page.getByRole('button', { name: '調整出題條件' }).click();
      ok((await page.locator('.ln-stats').textContent()).includes('5'), `${label} quiz: progress not tracked`);

      /* ───── 藥物卡：compare, expand, self-test, search ───── */
      await page.locator('[role="tab"]:has-text("藥物卡")').click();
      await page.waitForSelector('.ln-drug');
      await page.locator('.ln-compare-pick select').first().selectOption('EMB');
      await page.locator('.ln-compare-pick select').nth(1).selectOption('LZD');
      ok((await page.locator('.ln-compare-table caption').textContent()).includes('EMB') && (await page.locator('.ln-compare-table caption').textContent()).includes('LZD'), `${label} drugs: compare table caption wrong`);
      ok((await page.locator('.ln-compare-table tbody tr').count()) >= 10, `${label} drugs: compare table rows missing`);
      await page.locator('.ln-drug').first().getByRole('button', { name: '翻開完整卡片' }).click();
      ok((await page.locator('.ln-drug').first().locator('.ln-flip-btn').getAttribute('aria-expanded')) === 'true', `${label} drugs: expand state not exposed`);
      await page.locator('.ln-drill-bar label.toggle').click();
      const reveal = page.locator('.ln-reveal').first();
      ok(await reveal.count() === 1, `${label} drugs: self-test did not hide a field`);
      await reveal.focus(); await page.keyboard.press('Enter');
      ok((await page.locator('.ln-revealed').count()) >= 1, `${label} drugs: reveal did not show the answer`);
      await state('drugs compare + self-test'); await shot('drugs');
      await page.locator('input[name="drug-q"]').fill('視神經');
      await page.waitForTimeout(150);
      ok((await page.locator('.ln-drug').count()) >= 1 && (await page.locator('.ln-drug mark').count()) >= 1, `${label} drugs: search highlight missing`);

      /* ───── 流程圖：walk to a result, map view, timeline ───── */
      await page.locator('[role="tab"]:has-text("流程圖")').click();
      await page.waitForSelector('.ln-chain');
      for (let k = 0; k < 10 && await page.locator('.ln-node.is-current .ln-node-opt').count(); k += 1) {
        await page.locator('.ln-node.is-current .ln-node-opt').nth(k === 0 ? 1 : 0).focus(); await page.keyboard.press('Enter');
        await page.waitForTimeout(60);
      }
      ok((await page.locator('.ln-node.is-current.type-result').count()) === 1, `${label} flows: walk did not reach a result`);
      ok((await active()).tag === 'H4', `${label} flows: focus not on the newest node`);
      ok((await page.locator('.ln-node-chosen').count()) >= 1, `${label} flows: chosen options not shown`);
      await state('flow walked to result'); await shot('flow-walk');
      await page.locator('label.seg:has-text("全圖文字版")').click();
      ok((await page.locator('.ln-map-node').count()) >= 10 && (await page.locator('.ln-map-node.is-visited').count()) >= 3, `${label} flows: map view incomplete`);
      await state('flow map');
      await page.getByRole('button', { name: '下一個時間點' }).click();
      await page.getByRole('button', { name: '下一個時間點' }).click();
      ok((await page.locator('.ln-tl-readout').textContent()).includes('第 28 天'), `${label} timeline: stepping did not reach day 28`);
      await page.locator('.ln-tl-range').focus(); await page.keyboard.press('End');
      ok((await page.locator('.ln-tl-range').getAttribute('aria-valuetext')).includes('第 540 天'), `${label} timeline: slider valuetext not updated`);
      await page.getByRole('button', { name: '播放' }).click(); await page.waitForTimeout(300);
      await state('timeline'); await shot('flows-timeline');

      /* ───── 名詞縮寫 ───── */
      await page.locator('[role="tab"]:has-text("名詞縮寫")').click();
      await page.locator('input[name="gl-q"]').fill('igra');
      await page.waitForTimeout(100);
      ok((await page.locator('.ln-gloss-item').count()) >= 1 && (await page.locator('.ln-gloss-item mark').count()) >= 1, `${label} glossary: search failed`);
      await state('glossary'); await shot('glossary');

      // deep link restores the sub-state
      await page.goto(`${origin}/index.html#/learn?tab=flows&flow=hepatotoxicity`); await page.reload(); await page.waitForSelector('.ln-chain');
      ok((await page.locator('#flow-title').textContent()).includes('肝毒性'), `${label}: deep link to a flow not restored`);
      ok(errors.length === 0, `${label}: errors on deep link → ${errors.join(' ; ')}`); errors.length = 0;
      await ctx.close();
    }
  }

  // reflow at 320 px
  {
    console.log('▸ reflow 320 px');
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    for (const tab of ['cases', 'quiz', 'drugs', 'flows', 'glossary']) {
      await page.goto(`${origin}/index.html#/learn?tab=${tab}`); await page.reload(); await page.waitForSelector('.ln-panel'); await page.waitForTimeout(150);
      const of = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(of <= 0, `320px ${tab}: horizontal overflow of ${of} px`);
    }
    await page.goto(`${origin}/index.html#/learn?tab=cases&case=public-health-audit`); await page.reload(); await page.waitForSelector('.ln-scene');
    ok((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, '320px case player: horizontal overflow');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}

console.log(`\n${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
