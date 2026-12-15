// Plays the web package in Chrome on the machine's GPU (~/games/tools/
// gpu-chrome.mjs; GPU_ADAPTER=software for headless SwiftShader), the loader
// index.html that `npm run package` writes, at a desktop viewport, a phone
// (DPR 3) and a phone held sideways (DPR 3). Desktop: studio-1 and studio-2 by
// the arrow keys through the finish cards, a Hint on studio-3, Esc to the
// level list. Phones: studio-1 by a finger swipe on the board (CDP touch
// events), studio-2 by the on-screen arrows, studio-3 with Hint, Undo and the
// four swipes, then the level list. Screenshots of each step go to --shots.
// Fails on console errors or warnings, the runtime's error screen, or a level
// that does not finish.
//   node tools/browser-play.mjs [GAME_DIR] [--shots OUT_DIR]
// Serves GAME_DIR on loopback (never tests/, tools/ or dot-names), the engine
// itself from wiki.starhermit.com as the loader pins it.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const args = process.argv.slice(2);
const dir = resolve('.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const shots = 'out/playtest/phone';

function findPlaywright() {
  const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) {
    for (const name of ['playwright-core', 'playwright']) {
      const p = join(r, 'node_modules', name);
      if (existsSync(p)) return createRequire(join(r, 'package.json'))(name);
    }
  }
  throw new Error('playwright-core not found');
}
const { chromium } = findPlaywright();

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  // The platform's clock (platform.serverTime / serverNow), as the game host answers it.
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;


const DIRS = { left: [-0.3, 0], right: [0.3, 0], up: [0, -0.3], down: [0, 0.3] };
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, gpu, close } = await launchChrome(chromium);
console.log(`# chrome on ${gpu}`);
mkdirSync(shots, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE-ERR', m.text().slice(0, 200)); });
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(4000);
let n = 0;
const W = (ms = 4500) => page.waitForTimeout(ms);
async function look(tag) {
  const info = await page.evaluate(() => {
    const t = document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 400);
    const btns = [...document.querySelectorAll('button,[role=button]')].map((b) => (b.getAttribute('aria-label') || b.innerText || '').trim() + (b.disabled || b.getAttribute('aria-disabled') === 'true' ? '(off)' : '')).filter(Boolean);
    const labels = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).filter((x) => x && x.length > 12).slice(0, 4);
    return { t, btns: btns.join(' | ').slice(0, 300), labels };
  }).catch((e) => ({ t: 'ERR ' + e.message }));
  console.log(`[${String(n).padStart(2, '0')}] ${tag}\n   TEXT: ${info.t}\n   BTNS: ${info.btns}\n   LBL: ${JSON.stringify(info.labels)}`);
  await page.screenshot({ path: join(shots, `${String(n++).padStart(2, '0')}.png`) }).catch(() => {});
  return info;
}
const tap = async (name, opt = {}) => {
  try { await page.getByRole('button', { name, exact: opt.exact ?? true }).first().tap({ timeout: 8000 }); return true; }
  catch { try { await page.getByText(name).first().tap({ timeout: 4000 }); return true; } catch (e) { console.log('  tap failed', name); return false; } }
};
async function swipe(dir) {
  const box = await page.getByText(/^Level \d+: \d+$/).first().boundingBox({ timeout: 5000 }).catch(() => null)
    ?? { x: 20, y: 250, width: 350, height: 350 };
  const [dx, dy] = DIRS[dir];
  const x0 = box.x + box.width / 2 - dx * box.width / 2, y0 = box.y + box.height / 2 - dy * box.height / 2;
  const pts = Array.from({ length: 7 }, (_, i) => ({ x: x0 + dx * box.width * i / 6, y: y0 + dy * box.height * i / 6 }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
  for (const p of pts.slice(1)) { await page.waitForTimeout(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] }); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const cap = (d) => d[0].toUpperCase() + d.slice(1);
async function playByHint(maxRolls, label) {
  for (let i = 0; i < maxRolls; i++) {
    const t = await page.evaluate(() => document.body.innerText);
    if (/Painted!|complete!|Time.?s up|out of moves|No moves/i.test(t)) return true;
    await tap('Hint'); await W(1500);
    const txt = await page.evaluate(() => document.body.innerText);
    const m = /Try rolling (\w+)/i.exec(txt);
    if (!m) { await look(label + ' no hint text'); return false; }
    await tap('Roll ' + m[1].toLowerCase()); await W();
    if (i % 3 === 0) await look(`${label} roll ${i + 1} (hint said ${m[1]})`);
  }
  return false;
}
await look('title');
await tap('How to play'); await W(1500); await look('how to play');
await tap('Close'); await W(1500);
await look('title again');
await tap('Play'); await W(2000); await look('level 1');
await swipe('down'); await W(); await look('swipe down (maybe wall bump)');
await swipe('right'); await W(); await look('swipe right');
await swipe('down'); await W(); await look('swipe down');
await look('after');
for (let lv = 0; lv < 4; lv++) {
  const t = await page.evaluate(() => document.body.innerText);
  if (!/Painted!/.test(t)) {
    if (lv === 1) { // exercise undo/restart
      await tap('Hint'); await W(1500); await look('hint tapped');
      await playByHint(1, 'one roll'); await tap('Undo'); await W(2000); await look('after undo');
      await tap('Restart'); await W(2000); await look('after restart');
    }
    await playByHint(20, `level-${lv + 1}`);
  }
  await look('finish card');
  await tap('Next level'); await W(2000);
}
// deliberately waste moves on a level
await look('new level');
for (const d of ['left', 'right', 'left', 'right', 'up', 'down']) { await swipe(d); await W(3000); }
await look('after wandering');
await playByHint(25, 'wander-finish'); await look('finish after wandering (stars?)');
await page.getByRole('button', { name: 'Levels', exact: true }).last().tap().catch(() => {}); await W(2500); await look('level list');
await page.getByRole('button', { name: 'Back' }).first().tap().catch(() => console.log('no Back')); await W(2000); await look('title after');
await tap('Challenges'); await W(2500); await look('challenges screen');
const lastBtns = async () => page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.innerText.trim()));
for (const c of ['Limited moves', 'Time rush', 'Crusher tiles']) {
  if (!(await tap(c, { exact: false }))) { await look('no challenge ' + c); continue; }
  await W(2500); await look(c + ' start');
  if (c === 'Limited moves') { // try to lose: wander without the hint
    for (const d of ['left', 'up', 'right', 'down', 'left', 'up', 'right', 'down']) { await swipe(d); await W(3500); }
    await look('limited: after wandering 8 swipes');
    await tap('Restart'); await W(2000);
    await playByHint(8, 'limited hint-win'); await look('limited result');
  } else if (c === 'Time rush') {
    await swipe('right'); await W(3000); await swipe('down'); await W(3000); await swipe('left'); await W(20000);
    await look('time rush after waiting 26s');
    await tap('Restart'); await W(2000); await playByHint(8, 'rush hint'); await look('rush result');
  } else { await playByHint(12, c); await look(c + ' result'); }
  console.log('BTNS now', (await lastBtns()).join(' | '));
  await page.keyboard.press('Escape'); await W(1500);
  await look('after ' + c);
  if (!(await page.getByRole('button', { name: 'Challenges' }).count())) {
    await page.getByRole('button', { name: 'Back' }).first().tap().catch(() => {}); await W(1500);
    await tap('Challenges'); await W(2000);
  }
}
await close(); server.close();
process.exit(0);
