import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const LV = JSON.parse(readFileSync(join(dir,'data/levels.json'),'utf8')).levels;
const DK = {U:'ArrowUp',D:'ArrowDown',L:'ArrowLeft',R:'ArrowRight'};
const OUT = 'out/playtest/desktop3'; mkdirSync(OUT, { recursive: true });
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
    const b=[...document.querySelectorAll('button')].map((e)=>(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,20)+'['+(e.className||'').toString().slice(0,40)+(e.disabled?' OFF':'')+']').slice(0,14);return { t, a, b };
  }).catch(() => ({ t: '?', a: [] }));
  console.log(`[${String(n).padStart(2, '0')}] ${label} | TEXT: ${dom.t} | ARIA: ${dom.a.join('; ')} | BTNS: ${(dom.b||[]).join(' ')}`);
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

async function playSol(label, sol) { for (const c of sol) await key(DK[c], 3200); await page.waitForTimeout(2500); await snap(label + ' finish card (' + sol.length + ' rolls)'); }
const card = async (l) => console.log('  CARD', l, 'solvedNoHints=', await has('Solved without hints'), 'newBest=', await has('New best'));
await snap('title');
await btn('Play', 2500); await snap('first level');
await key('ArrowUp', 1500); await snap('bump into wall');
for (let lv = 1; lv <= 10; lv++) {
  const L = LV[lv - 1];
  if (lv === 6) {
    for (const k of ['ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','ArrowUp','ArrowDown']) await key(k, 3000);
    await snap('sloppy moves L6');
    await solve('L6 over par (hint)', 26); await card('L6 over par');
    await snap('L6 finish card (Replay should be primary)');
    await btn('Replay', 2500); await snap('replay clicked');
    await playSol('L6 replay no hint', L.solution); await card('L6 replay');
  } else if (lv === 8) {
    await solve('L8 WITH hint', 26); await card('L8 hint');
  } else { await playSol(`level ${lv} no hint par ${L.par}`, L.solution); await card('L' + lv); }
  if (!(await has('Next level'))) { await snap('no next button'); break; }
  await btn('Next level', 2000);
}
await key('Escape', 1500); await snap('level list'); await key('Escape', 1500);
if (!(await has('Challenges'))) await key('Escape', 1500);
await snap('title again');
const toCh = async () => { if (!(await has('Time rush'))) await key('Escape', 2000); if (!(await has('Time rush'))) await btn('Challenges', 2500); };
await btn('Challenges', 2500); await snap('challenges screen');
for (const name of ['Limited moves', 'Time rush', 'Crusher tiles']) {
  await btn(name, 2500); await snap(`challenge ${name} start`);
  await solve(name, 12); await snap(`${name} WIN result`);
  await key('Escape', 2500); await toCh(); await snap(`${name} back at challenges`);
}
await btn('Limited moves', 2500);
for (const k of ['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','ArrowRight','ArrowDown','ArrowLeft','ArrowUp']) await key(k, 3000);
await snap('Limited moves LOSE'); await key('KeyU',2000); await snap('undo after lose');
await key('Escape', 2500); await toCh();
await btn('Time rush', 2500); await key('ArrowRight', 3000); await key('ArrowDown', 3000);
await page.waitForTimeout(28000); await snap('Time rush LOSE (timeout)');
await key('Escape', 2500); await toCh();
await btn('Crusher tiles', 2500);
for (const k of ['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','ArrowRight','ArrowDown']) await key(k, 3000);
await snap('Crusher tiles try-to-lose'); await key('KeyH', 2000); await snap('crusher hint');
await close(); server.close();
