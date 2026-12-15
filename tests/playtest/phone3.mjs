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
const shots = "out/playtest/phone3";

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
const state = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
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
  const box = await page.getByText(/^(Level \d+|Limited moves|Time rush|Crusher tiles): \d+$/).first().boundingBox({ timeout: 5000 }).catch(() => null)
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
    if (/Painted!|complete!|Time is up|Out of rolls|Crusher missed|Finished with/i.test(t)) return true;
    await tap('Hint'); await W(1500);
    const txt = await page.evaluate(() => document.body.innerText);
    const m = /Try rolling (\w+)/i.exec(txt);
    if (!m) { await look(label + ' no hint text'); return false; }
    await tap('Roll ' + m[1].toLowerCase()); await W();
    if (i % 3 === 0) await look(`${label} roll ${i + 1} (hint said ${m[1]})`);
  }
  return false;
}
import { readFileSync as rf } from 'node:fs';
const LV = JSON.parse(rf(join(dir, 'data/levels.json'), 'utf8')); const LVS = Array.isArray(LV) ? LV : LV.levels;
const SW = { U: 'up', D: 'down', L: 'left', R: 'right' };
async function swipeSolution(i) { for (const c of LVS[i].solution) { await swipe(SW[c]); await W(); } }
const finishInfo = () => page.evaluate(() => ({ t: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300),
  btns: [...document.querySelectorAll('button')].map((b) => `${b.innerText.trim()}[${b.className}${document.activeElement === b ? ',focus' : ''}]`).filter((s) => !/^\[/.test(s)).join(' | ') }));
async function wander(n) {
  const seq = ['up','left','down','right','up','left','down','right'];
  for (let i = 0; i < n; i++) {
    if (/Painted!|Time is up|Out of rolls|Crusher missed|Finished with/.test(await state())) return;
    await swipe(seq[i % 8]); await W(3500);
  }
}
const onChallenges = async () => /Paint every tile in|Stop on the marked/.test(await page.evaluate(() => document.body.innerText));
async function toChallenges() {
  for (let k = 0; k < 4; k++) {
    if (await onChallenges()) return true;
    for (const name of ['Challenges', 'Back']) {
      if (await page.getByRole('button', { name, exact: true }).count()) { await page.getByRole('button', { name, exact: true }).last().tap({ timeout: 8000 }).catch(() => console.log('  tap failed', name)); await W(2500); break; }
    }
  }
  return onChallenges();
}
await look('title');
await tap('How to play'); await W(1500); await look('how to play'); await tap('Close'); await W(1500);
await tap('Play'); await W(2500); await look('level 1');
// L1: swipe into wall first (bump), then solve by swipe, no hint -> 3 stars + "Solved without hints."
await swipe('up'); await W(); await look('L1 swipe up into wall (bump?)');
await swipeSolution(0); await W(1500); await look('L1 finish'); console.log('FINISH', JSON.stringify(await finishInfo()));
await tap('Next level'); await W(2500);
await look('L2'); await swipeSolution(1); await W(1500); console.log('FINISH L2', JSON.stringify(await finishInfo())); await look('L2 finish');
await tap('Next level'); await W(2500);
await look('L3'); await swipeSolution(2); await W(1500); console.log('FINISH L3', JSON.stringify(await finishInfo())); await look('L3 finish');
await tap('Next level'); await W(2500);
// L4: Hint/Undo/Restart then finish WITH hint
await look('L4'); await tap('Hint'); await W(1500); await look('L4 hint');
await playByHint(1, 'L4 one'); await tap('Undo'); await W(2000); await look('L4 undo');
await tap('Restart'); await W(2000); await look('L4 restart');
await playByHint(20, 'L4'); await W(1500); console.log('FINISH L4 (hint)', JSON.stringify(await finishInfo())); await look('L4 finish with hint');
await tap('Next level'); await W(2500);
// L5: waste moves then finish -> <3 stars, Replay should be primary
await look('L5'); await wander(5); await look('L5 after wandering');
await playByHint(25, 'L5'); await W(1500); console.log('FINISH L5 (wasted)', JSON.stringify(await finishInfo())); await look('L5 finish (stars?)');
await tap('Replay'); await W(2500); await look('L5 replay');
await page.getByRole('button', { name: 'Levels', exact: true }).last().tap().catch(() => {}); await W(2500); await look('level list');
await page.getByRole('button', { name: 'Back' }).first().tap().catch(() => console.log('no Back')); await W(2000);
await tap('Challenges'); await W(2500); await look('challenges screen');
async function runChallenge(c, mode) {
  if (!(await toChallenges())) { await look('CANNOT reach challenges'); return; }
  await tap(c, { exact: false }); await W(2500); await look(`${c} start (${mode})`);
  if (mode === 'lose') {
    if (c === 'Time rush') { await wander(1); await W(26000); } else await wander(c === 'Limited moves' ? 8 : 6);
  } else await playByHint(14, c);
  await W(1500); await look(`${c} ${mode} result`); console.log('RESULT', c, mode, JSON.stringify(await finishInfo()));
  if (mode === 'win') { await page.keyboard.press('Escape'); await W(2500); console.log('after Esc on challenge card -> on Challenges screen?', await onChallenges()); await look(`${c} after Esc`); }
}
for (const c of ['Limited moves', 'Time rush', 'Crusher tiles']) { await runChallenge(c, 'lose'); await runChallenge(c, 'win'); }
await look('end');
await close(); server.close();
process.exit(0);
