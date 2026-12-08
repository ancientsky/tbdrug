// 規則版次與核對狀態的畫面測試（Playwright + axe-core）。
//   node tests/ui/review.mjs
// 平時（沒有待複核規則）：不顯示提醒，決策邏輯頁列出版次、核對狀態與改版紀錄。
// 模擬指引改版後（把兩條規則改成待複核）：每一頁上方出現提醒，決策邏輯頁可篩出待複核規則。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let chromium; let axeSource;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is not installed.'); process.exit(2); }
try { axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { console.error('axe-core is missing: run `npm i --no-save axe-core`.'); process.exit(2); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root)) throw new Error('forbidden');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }); res.end(await readFile(file));
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

let checks = 0; const failures = [];
const ok = (cond, msg) => { checks += 1; if (!cond) { failures.push(msg); console.error(`✗ ${msg}`); } };
async function axe(page, label) {
  await page.evaluate(axeSource);
  const r = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })).violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`));
  ok(r.length === 0, `${label}: axe violations ${r.join(' | ')}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const settle = async (page) => { await page.waitForSelector('#view h1'); await page.waitForTimeout(250); };

const { RULE_STATUS } = await import('../../js/engine/rule-status.js');
const { RULE_LIST } = await import('../../js/engine/rules.js');
const total = Object.keys(RULE_STATUS.rules).length;
const quoteCount = Object.values(RULE_STATUS.rules).filter((s) => s.s === 'quote').length;

const browser = await chromium.launch();
try {
  for (const vp of [{ name: '360', width: 360, height: 800 }, { name: '1280', width: 1280, height: 900 }]) {
    /* ---------- 平時：沒有待複核 ---------- */
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${origin}/index.html#/`); await settle(page);
    ok(await page.locator('#review-notice').isHidden(), `${vp.name}: 沒有待複核規則時不應顯示提醒`);
    await page.goto(`${origin}/index.html#/rules?id=DOSE-ADULT-INH`); await page.waitForSelector('article.rule');
    const overview = await page.locator('.card', { hasText: '依據版次與核對情形' }).first().innerText();
    ok(overview.includes('台灣結核病診治指引第七版') && overview.includes(`共 ${total} 條規則`) && overview.includes(RULE_STATUS.checkedOn), `${vp.name}: 核對摘要缺版次、總數或比對日期`);
    ok(overview.includes(`逐字相符：${quoteCount} 條`) && overview.includes('待複核：0 條'), `${vp.name}: 核對摘要的條數不正確`);
    const card = await page.locator('#rule-DOSE-ADULT-INH').innerText();
    ok(/依據版次\s*台灣結核病診治指引第七版/.test(card), `${vp.name}: 規則卡片缺依據版次`);
    ok(card.includes('原句與指引逐字相符') && card.includes(RULE_STATUS.checkedOn) && card.includes('人工核對：尚未登錄'), `${vp.name}: 規則卡片缺核對狀態`);
    ok(!card.includes('待複核'), `${vp.name}: 現行規則不應標示待複核`);
    const ch12 = RULE_LIST.find((r) => r.source === 'TW' && r.cite.chapter === '第十二章');
    ok((await page.locator(`#rule-${ch12.id}`).innerText()).includes('本章為 2024/10/18 修訂版'), `${vp.name}: 第十二章規則未標示修訂版`);
    const tool = RULE_LIST.find((r) => r.source === 'TOOL');
    const toolCard = await page.locator(`#rule-${tool.id}`).innerText();
    ok(!toolCard.includes('依據版次') && toolCard.includes('本工具慣例（不依指引條文）'), `${vp.name}: 本工具慣例不應標示指引版次`);
    await page.selectOption('select[name=review]', 'quote'); await page.waitForTimeout(200);
    ok((await page.locator('#view p[role=status]').innerText()).includes(`顯示 ${quoteCount} 條規則`), `${vp.name}: 「原句逐字相符」篩選條數不對`);
    await page.selectOption('select[name=review]', 'needsReview'); await page.waitForTimeout(200);
    ok((await page.locator('#view p[role=status]').innerText()).includes('顯示 0 條規則'), `${vp.name}: 平時待複核應為 0 條`);
    await page.selectOption('select[name=review]', '');
    await page.locator('details.disclosure summary', { hasText: '改版紀錄' }).click();
    ok((await page.locator('details.disclosure', { hasText: '改版紀錄' }).first().innerText()).includes('依第七版建立規則目錄'), `${vp.name}: 改版紀錄未顯示`);
    await page.locator('details.disclosure summary', { hasText: '已停用的規則' }).click();
    ok((await page.locator('details.disclosure', { hasText: '已停用的規則' }).last().innerText()).includes('目前沒有已停用的規則'), `${vp.name}: 已停用規則區塊未顯示`);
    ok((await overflow(page)) <= 0, `${vp.name}: 決策邏輯頁水平溢出`);
    await axe(page, `${vp.name} rules`);
    ok(errors.length === 0, `${vp.name}: console errors ${errors.join(' | ')}`);
    await ctx.close();

    /* ---------- 模擬改版後：兩條規則待複核（一條仍停在舊版次） ---------- */
    const ctx2 = await browser.newContext({ viewport: vp });
    const page2 = await ctx2.newPage();
    const errors2 = []; page2.on('pageerror', (e) => errors2.push(String(e)));
    await page2.route('**/js/engine/rule-status.js', async (route) => {
      const rules = { ...RULE_STATUS.rules, 'DOSE-ADULT-INH': { s: 'pending', e: 'TW-TB-7' }, 'DOSE-ADULT-RMP': { s: 'pending', e: 'TW-TB-7' } };
      await route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: `export const RULE_STATUS = ${JSON.stringify({ ...RULE_STATUS, rules })};` });
    });
    for (const r of ['/', '/treatment', '/audit', '/rules']) {
      await page2.goto(`${origin}/index.html#${r}`); await settle(page2);
      await page2.waitForSelector('#review-notice:not([hidden])');
      const t = await page2.locator('#review-notice').innerText();
      ok(t.includes('有 2 條規則尚未依台灣結核病診治指引第七版核對'), `${vp.name} ${r}: 待複核提醒文字不對：${t}`);
    }
    await page2.locator('#review-notice a').click(); await page2.waitForSelector('article.rule');
    await page2.waitForFunction(() => /顯示 2 條規則/.test(document.querySelector('#view p[role=status]')?.textContent || ''));
    const pend = await page2.locator('#rule-DOSE-ADULT-INH').innerText();
    ok(pend.includes('待複核'), `${vp.name}: 待複核規則未標示`);
    ok((await page2.locator('.card', { hasText: '依據版次與核對情形' }).first().innerText()).includes('待複核：2 條'), `${vp.name}: 摘要未反映待複核條數`);
    ok((await overflow(page2)) <= 0, `${vp.name}: 待複核狀態下水平溢出`);
    await axe(page2, `${vp.name} rules pending`);
    ok(errors2.length === 0, `${vp.name}: page errors ${errors2.join(' | ')}`);
    await ctx2.close();
  }
} finally {
  await browser.close(); server.close();
}
if (failures.length) { console.error(`\n${failures.length} failure(s) in ${checks} checks`); process.exit(1); }
console.log(`\n✓ UI review status: ${checks} checks passed`);
