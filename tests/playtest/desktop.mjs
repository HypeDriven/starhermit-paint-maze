import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const OUT = 'out/playtest/desktop'; mkdirSync(OUT, { recursive: true });
function findPW() { const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) for (const n of ['playwright-core', 'playwright']) { const p = join(r, 'node_modules', n); if (existsSync(p)) return createRequire(join(r, 'package.json'))(n); } throw new Error('no pw'); }
const { chromium } = findPW();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, close } = await launchChrome(chromium);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(4000);
let n = 0;
const snap = async (label) => {
  n++; const f = `${OUT}/${String(n).padStart(2, '0')}.png`;
  await page.screenshot({ path: f }).catch(() => {});
  const dom = await page.evaluate(() => {
    const t = (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 400);
    const a = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') + (e.disabled || e.getAttribute('aria-disabled') === 'true' ? '(off)' : '')).slice(0, 40);
    return { t, a };
  }).catch(() => ({ t: '?', a: [] }));
  console.log(`[${String(n).padStart(2, '0')}] ${label} | TEXT: ${dom.t} | ARIA: ${dom.a.join('; ')}`);
};
const key = async (k, w = 3500) => { await page.keyboard.down(k); await page.waitForTimeout(80); await page.keyboard.up(k); await page.waitForTimeout(w); };
const btn = async (name, w = 1500) => { try { await page.getByRole('button', { name, exact: false }).first().click({ timeout: 6000 }); } catch (e) { console.log('NOBTN', name); } await page.waitForTimeout(w); };
const has = async (t) => (await page.getByText(t).count().catch(() => 0)) > 0 || (await page.getByLabel(t).count().catch(() => 0)) > 0;
const KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
async function hintText() {
  await key('KeyH', 1500);
  return page.evaluate(() => { const m = (document.body.innerText + ' ' + [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' ')).match(/Try rolling (\w+)/i); return m ? m[1].toLowerCase() : null; }).catch(() => null);
}
// solve current level by following hints; returns rolls used
async function solve(label, maxRolls = 22) {
  let rolls = 0;
  for (; rolls < maxRolls; rolls++) {
    if (await has('Painted!')) break;
    const d = await hintText();
    if (!d || !KEYS[d]) { console.log('no hint dir', d); await snap(label + ' nohint'); break; }
    await key(KEYS[d], 3500);
    if (rolls % 3 === 2) await snap(`${label} roll ${rolls + 1}`);
  }
  await page.waitForTimeout(2500);
  await snap(`${label} done after ${rolls}`);
  return rolls;
}
await snap('title');
await btn('Play', 2500); await snap('first level');
// Level 1: try a wall bump, undo, restart
await key('ArrowUp', 1500); await snap('bump into wall');

for (let lv = 4; lv <= 19; lv++) {
  await solve(`level ${lv}`, 22);
  if (!(await has('Next level'))) { await snap('no next button'); break; }
  await btn('Next level', 2000);
}
await snap('after playing');
// deliberately suboptimal play then replay for 3 stars
for (const k of ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight']) await key(k, 3000);
await snap('sloppy moves'); await key('KeyR', 1500); await snap('restart');
await key('Escape', 1500); await snap('level list');
await btn('Level 2 ', 2500).catch(() => {}); await snap('replay level 2');
await solve('replay 2'); await key('Escape', 1500); await key('Escape', 1500); await snap('title');
await btn('Challenges', 2500); await snap('challenges screen');
for (const name of ['Limited moves', 'Time rush', 'Crusher tiles']) {
  await btn(name, 2500); await snap(`challenge ${name}`);
  await solve(name, 10);
  await snap(`${name} result`);
  await key('Escape', 1500); await snap(`${name} after esc`);
  if (!(await has('Crusher tiles'))) await key('Escape', 1500);
}
await btn('Limited moves', 2500);
for (const k of ['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','ArrowRight','ArrowDown','ArrowLeft','ArrowUp']) await key(k, 3000);
await snap('limited moves lose attempt');
await key('Escape', 1500); if (!(await has('Time rush'))) await key('Escape', 1500);
await btn('Time rush', 2500); await key('ArrowRight', 3000); await key('ArrowDown', 3000);
await page.waitForTimeout(25000); await snap('time rush timeout');
await close(); server.close();
