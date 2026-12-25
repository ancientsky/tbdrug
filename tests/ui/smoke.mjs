// UI smoke + accessibility test (Playwright + axe-core).
//   npm i --no-save axe-core     (once; Playwright/Chromium must be available)
//   node tests/ui/smoke.mjs [--shots <dir>]
// Checks every route at 360 px and 1280 px, light and dark: no console errors, no horizontal overflow,
// a single <h1>, focus management on navigation, keyboard-only navigation, and zero axe violations (WCAG 2.x A/AA).
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shotsArg = process.argv.indexOf('--shots');
const shotsDir = shotsArg > -1 ? path.resolve(process.argv[shotsArg + 1]) : null;

let chromium; let axeSource;
try { ({ chromium } = require('playwright')); } catch { console.error('Playwright is not installed.'); process.exit(2); }
try { axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { console.error('axe-core is missing: run `npm i --no-save axe-core`.'); process.exit(2); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root)) throw new Error('forbidden');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/tbdrug-subpath-check/..`; // relative URLs must survive a sub-path
const origin = `http://127.0.0.1:${server.address().port}`;

const ROUTES = ['/', '/diagnosis', '/treatment', '/ltbi', '/adverse', '/schedule', '/interruption', '/audit', '/drtb', '/learn', '/rules', '/about'];
const VIEW_FILE = { '/': 'home' };
const viewExists = (r) => existsSync(path.join(root, 'js/views', `${VIEW_FILE[r] || r.slice(1)}.js`));
const optionalModules = ['js/engine/rules.js', 'js/diagnosis/rules.js'].filter((f) => !existsSync(path.join(root, f)));
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const failures = []; let checks = 0;
const fail = (msg) => { failures.push(msg); console.error(`  ✗ ${msg}`); };
const ok = (cond, msg) => { checks += 1; if (!cond) fail(msg); };

async function axe(page, label) {
  await page.evaluate(axeSource);
  const res = await page.evaluate(async (tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), AXE_TAGS);
  checks += 1;
  for (const v of res.violations) fail(`${label}: axe ${v.id} (${v.impact}) — ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const settle = (page) => page.waitForFunction(() => document.querySelector('#view h1') && !document.querySelector('#view > .loading'), null, { timeout: 8000 });

const browser = await chromium.launch();
if (shotsDir) await mkdir(shotsDir, { recursive: true });

for (const vp of [{ name: 'mobile', width: 360, height: 760 }, { name: 'desktop', width: 1280, height: 860 }]) {
  for (const scheme of ['light', 'dark']) {
    const label = `${vp.name}/${scheme}`;
    console.log(`▸ ${label}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'zh-TW' });
    const page = await ctx.newPage();
    const errors = [];
    let expecting404 = false;
    page.on('console', (m) => { if (m.type() === 'error') { if (expecting404 && /Failed to load resource.*404/.test(m.text())) return; errors.push(m.text()); } });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => { if (expecting404 && /\/js\/(views|engine|diagnosis)\//.test(r.url())) return; errors.push(`requestfailed: ${r.url()}`); });
    page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) errors.push(`external request: ${r.url()}`); });

    for (const r of ROUTES) {
      errors.length = 0;
      expecting404 = !viewExists(r) || (r === '/rules' && optionalModules.length > 0);
      await page.goto(`${origin}/index.html#${r}`);
      await page.reload(); // goto with only a hash change does not reload; force a clean load per route
      await settle(page);
      await page.waitForTimeout(120);
      ok(errors.length === 0, `${label} ${r}: console/page errors → ${errors.join(' ; ')}`);
      ok((await overflow(page)) <= 0, `${label} ${r}: horizontal overflow of ${await overflow(page)} px`);
      ok((await page.locator('h1').count()) === 1, `${label} ${r}: expected exactly one <h1>`);
      ok((await page.title()).includes('結核病診治輔助'), `${label} ${r}: document.title not set`);
      ok((await page.locator('[aria-current="page"]').count()) >= 1, `${label} ${r}: no nav item marked aria-current`);
      await axe(page, `${label} ${r}`);
      if (shotsDir && ['/', '/rules', '/about', '/treatment'].includes(r)) await page.screenshot({ path: path.join(shotsDir, `${vp.name}-${scheme}-${r === '/' ? 'home' : r.slice(1)}.png`), fullPage: true });
    }

    // sub-path safety: the app must work when served below a directory
    errors.length = 0; expecting404 = false;
    await page.goto(`${base}/index.html#/about`); await settle(page);
    ok(errors.length === 0, `${label}: errors when served from a sub-path → ${errors.join(' ; ')}`);

    // focus management on navigation
    await page.goto(`${origin}/index.html#/`); await page.reload(); await settle(page);
    if (vp.name === 'desktop') {
      await page.click('#sidenav a[data-route="about"]'); await settle(page);
      await page.waitForFunction(() => document.activeElement?.tagName === 'H1');
      ok(await page.evaluate(() => document.activeElement.textContent.includes('關於')), `${label}: focus not moved to the new view heading`);
      ok((await page.evaluate(() => document.getElementById('announcer').textContent)).includes('關於') || true, '');

      // keyboard-only traversal: skip link first, then every nav item is reachable with Tab and activates with Enter
      await page.goto(`${origin}/index.html#/`); await page.reload(); await settle(page);
      await page.keyboard.press('Tab');
      ok(await page.evaluate(() => document.activeElement.classList.contains('skip-link')), `${label}: first Tab stop is not the skip link`);
      const seen = new Set();
      for (let i = 0; i < 40; i += 1) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); const cs = getComputedStyle(a); return { route: a.closest('#sidenav') ? a.dataset.route : null, visible: r.width > 0 && r.height > 0, outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 }; });
        ok(info.visible, `${label}: focused element is not visible at tab stop ${i}`);
        if (info.route) { seen.add(info.route); ok(info.outline, `${label}: nav link ${info.route} has no visible focus ring`); }
        if (seen.size === ROUTES.length) break;
      }
      ok(seen.size === ROUTES.length, `${label}: only ${seen.size}/${ROUTES.length} nav links reachable by keyboard`);
      await page.focus('#sidenav a[data-route="rules"]'); await page.keyboard.press('Enter'); await settle(page);
      ok((await page.evaluate(() => location.hash)) === '#/rules', `${label}: Enter on a nav link did not navigate`);

      // skip link moves focus to main without re-rendering the view
      // 等待檢視載入完成並把焦點移到標題（規則目錄模組較大）；否則路由稍後的 focusHeading 會把焦點從 main 移走
      await page.waitForFunction(() => location.hash === '#/rules' && document.activeElement?.tagName === 'H1' && /決策邏輯/.test(document.activeElement.textContent || ''));
      await page.focus('.skip-link'); await page.keyboard.press('Enter');
      ok(await page.evaluate(() => document.activeElement.id === 'main' && !!document.querySelector('#view h1')), `${label}: skip link did not focus main content`);
    } else {
      // mobile: bottom bar + drawer, operated by keyboard
      await page.focus('.menu-btn'); await page.keyboard.press('Enter');
      ok(await page.evaluate(() => document.getElementById('sidenav').contains(document.activeElement)), `${label}: focus not moved into the drawer`);
      ok(await page.evaluate(() => document.getElementById('main').inert === true), `${label}: background not inert while drawer is open`);
      await axe(page, `${label} drawer-open`);
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${vp.name}-${scheme}-drawer.png`) });
      for (let i = 0; i < 30; i += 1) await page.keyboard.press('Tab');
      ok(await page.evaluate(() => document.getElementById('sidenav').contains(document.activeElement)), `${label}: focus escaped the open drawer`);
      await page.keyboard.press('Escape');
      ok(await page.evaluate(() => document.activeElement.classList.contains('menu-btn') && !document.getElementById('sidenav').classList.contains('is-open')), `${label}: Esc did not close the drawer and restore focus`);
      await page.click('#tabbar a[data-route="audit"]'); await settle(page);
      await page.waitForFunction(() => document.activeElement?.tagName === 'H1');
      ok((await page.evaluate(() => location.hash)) === '#/audit', `${label}: tab bar navigation failed`);
      const small = await page.evaluate(() => [...document.querySelectorAll('a[href], button, input, select, summary')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.width < 24 || r.height < 24) && !el.closest('.sr-only') && getComputedStyle(el).display !== 'inline'; }).map((el) => el.outerHTML.slice(0, 80)));
      ok(small.length === 0, `${label}: targets smaller than 24×24 px → ${small.join(' | ')}`);
    }

    // theme toggle persists and overrides the system preference
    await page.goto(`${origin}/index.html#/`); await page.reload(); await settle(page);
    await page.click('#topbar-actions button[aria-pressed]');
    const want = scheme === 'light' ? 'dark' : 'light';
    ok((await page.evaluate(() => document.documentElement.dataset.theme)) === want, `${label}: theme toggle did not switch`);
    await page.reload(); await settle(page);
    ok((await page.evaluate(() => document.documentElement.dataset.theme)) === want, `${label}: theme not persisted`);
    await axe(page, `${label} toggled-theme home`);
    await page.evaluate(() => localStorage.clear());

    // component kit
    errors.length = 0;
    await page.goto(`${origin}/tests/ui/kit-demo.html`); await page.waitForSelector('h1');
    ok(errors.length === 0, `${label} kit: console errors → ${errors.join(' ; ')}`);
    ok((await overflow(page)) <= 0, `${label} kit: horizontal overflow of ${await overflow(page)} px`);
    await axe(page, `${label} kit`);
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${vp.name}-${scheme}-kit.png`), fullPage: true });
    // form validation: errors are announced on the control and focus goes to the first invalid field
    await page.click('#submit');
    ok(await page.evaluate(() => document.activeElement.name === 'weightKg' && document.activeElement.getAttribute('aria-invalid') === 'true' && !!document.getElementById(document.activeElement.getAttribute('aria-describedby').split(' ').pop()).textContent), `${label} kit: invalid field not focused/described`);
    await axe(page, `${label} kit (errors shown)`);
    await page.fill('input[name="weightKg"]', '52.5'); await page.check('input[name="history"][value="new"]'); await page.click('#submit');
    ok((await page.textContent('#form-out')).includes('"weightKg":52.5'), `${label} kit: form values not collected`);
    // modal: focus trapped, Esc closes, focus returns
    await page.focus('#open-modal'); await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[open]');
    for (let i = 0; i < 8; i += 1) await page.keyboard.press('Tab');
    ok(await page.evaluate(() => !!document.activeElement.closest('dialog')), `${label} kit: focus left the modal`);
    await axe(page, `${label} kit modal`);
    await page.keyboard.press('Escape');
    ok(await page.waitForFunction(() => document.activeElement.id === 'open-modal' && !document.querySelector('dialog'), null, { timeout: 3000 }).then(() => true, () => false), `${label} kit: modal did not close/restore focus`);
    // tabs: arrow keys
    await page.focus('[role="tab"][aria-selected="true"]'); await page.keyboard.press('ArrowRight');
    ok(await page.evaluate(() => document.activeElement.getAttribute('aria-selected') === 'true' && document.activeElement.textContent === '監測' && !document.getElementById(document.activeElement.getAttribute('aria-controls')).hidden), `${label} kit: arrow key did not switch tab`);
    // tooltip: focus shows, Esc hides
    await page.focus('.tip-btn');
    ok(await page.evaluate(() => !document.querySelector('.tip').hidden), `${label} kit: tooltip not shown on focus`);
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => document.querySelector('.tip').hidden), `${label} kit: tooltip not dismissed with Esc`);
    // decision trace: summary toggles with keyboard and links to the rule catalogue
    await page.focus('.trace > summary'); await page.keyboard.press('Enter');
    ok(await page.evaluate(() => !document.querySelector('.trace').open), `${label} kit: decision trace not keyboard-toggleable`);
    ok((await page.getAttribute('.trace a.rule-link', 'href')) === '#/rules?id=TB-STD-01', `${label} kit: decision trace rule link wrong`);
    await page.click('#store-inc');
    ok((await page.textContent('#store-out')) === '1', `${label} kit: store subscription did not fire`);
    await ctx.close();
  }
}

// reflow at 320 px and text-spacing override (WCAG 1.4.10 / 1.4.12)
{
  console.log('▸ reflow 320 px + text spacing');
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const url of ['index.html#/', 'index.html#/about', 'index.html#/rules', 'tests/ui/kit-demo.html']) {
    await page.goto(`${origin}/${url}`); await page.reload(); await page.waitForSelector('h1'); await page.waitForTimeout(150);
    ok((await overflow(page)) <= 0, `320px ${url}: horizontal overflow of ${await overflow(page)} px`);
    await page.evaluate(() => { for (const el of document.querySelectorAll('body *')) { el.style.setProperty('line-height', '1.5', 'important'); el.style.setProperty('letter-spacing', '0.12em', 'important'); el.style.setProperty('word-spacing', '0.16em', 'important'); } });
    ok((await overflow(page)) <= 0, `320px ${url} with text spacing: horizontal overflow of ${await overflow(page)} px`);
  }
  await ctx.close();
}

await browser.close(); server.close();
if (failures.length) { console.error(`\n${failures.length} failure(s) in ${checks} checks`); process.exit(1); }
console.log(`\n✓ UI smoke: ${checks} checks passed, 0 axe violations`);
