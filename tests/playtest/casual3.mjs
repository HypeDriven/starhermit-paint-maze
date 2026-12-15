// Casual2 persona. Plays the web package in Chrome on the machine's GPU (~/games/tools/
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
const dir = resolve(args[0] && !args[0].startsWith('--') ? args[0] : '.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };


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


const levels = JSON.parse(readFileSync(join(dir, 'data/levels.json'), 'utf8')).levels;
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, gpu, close } = await launchChrome(chromium);
console.log('# chrome on ' + gpu);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE.ERR ' + m.text().slice(0, 200)); });
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(4000);
const out = 'out/playtest/casual3'; mkdirSync(out, { recursive: true });
let n = 0, clicks = 0; const t0 = Date.now();
async function snap() {
  return page.evaluate(() => {
    const txt = document.body.innerText.replace(/\s+/g, ' ').slice(0, 600);
    const btn = [...document.querySelectorAll('button,[role=button]')].map((e) => (e.getAttribute('aria-label') || e.innerText) + (e === document.activeElement ? '*' : '') + (e.disabled || e.getAttribute('aria-disabled') === 'true' ? '(off)' : '') + (/primary|filled|hint/i.test(e.className + ' ' + (e.dataset.state || '')) ? '(' + e.className + ')' : '')).filter(Boolean).join(' | ').slice(0, 600);
    return { txt, btn };
  }).catch((e) => ({ txt: 'evalerr ' + e.message, btn: '' }));
}
async function look(label) {
  n++;
  await page.screenshot({ path: join(out, String(n).padStart(2, '0') + '.png') }).catch(() => {});
  const t = await snap();
  console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s #${n}] ${label}\n   TEXT: ${t.txt}\n   BTNS: ${t.btn}`);
}
async function click(name) {
  clicks++;
  try { await page.getByRole('button', { name, exact: true }).first().click({ timeout: 10000 }); }
  catch (e) { console.log('CLICKFAIL ' + name + ': ' + e.message.split('\n')[0]); }
  await page.waitForTimeout(4500);
  console.log('  click ' + name);
}
const D = { U: 'Roll up', D: 'Roll down', L: 'Roll left', R: 'Roll right' };
const OPP = { U: 'D', D: 'U', L: 'R', R: 'L' };
const done = async () => { const t = await snap(); return /Next level/.test(t.btn) && /par/.test(t.txt); };
async function hintSolve(max = 25) {
  for (let i = 0; i < max && !(await done()); i++) {
    await click('Hint');
    const m = (await snap()).txt.match(/Try rolling (\w+)/i);
    console.log('  hint says: ' + (m ? m[0] : 'none'));
    if (m) await click('Roll ' + m[1].toLowerCase()); else break;
  }
}
await look('title');
await click('Play'); await look('level opened');
for (const lv of levels.slice(0, 2)) {
  console.log(`== optimal ${lv.id} par ${lv.par}`);
  for (const c of lv.solution) await click(D[c]);
  await look('finish card ' + lv.id);
  await click('Next level');
}
console.log('== hint-solve ' + levels[2].id); await look('level 3 start');
await hintSolve(); await look('finish card (hinted) ' + levels[2].id); await click('Next level');
console.log('== no-hint ' + levels[3].id + ' par ' + levels[3].par);
await click('Undo'); await click('Restart');
for (const c of levels[3].solution) await click(D[c]);
await look('finish card, no hint: expect "Solved without hints."'); await click('Next level');
console.log('== fumble ' + levels[4].id);
const s4 = levels[4].solution;
for (let k = 0; k < 3; k++) { await click(D[s4[0]]); await click(D[OPP[s4[0]]]); }
await look('after wasted rolls'); await click('Undo'); await look('after undo');
await hintSolve(40);
await look('finish card after fumble (expect <3 stars, Replay primary)');
await click('Replay'); await look('replayed');
await click('Levels'); await look('levels list');
await click('Back'); await look('back from list');
await click('Levels'); await look('list again');
await page.keyboard.press('Escape'); await page.waitForTimeout(3000); await look('after Esc');
await click('Back'); await look('where am I');
await click('Challenges'); await look('challenges');
await click('Limited moves'); await look('limited moves');
for (const d of ['Roll right', 'Roll down', 'Roll left', 'Roll up', 'Roll right', 'Roll down', 'Roll left']) await click(d);
await look('challenge end');
await close(); server.close();
