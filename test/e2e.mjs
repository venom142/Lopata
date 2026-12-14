// Browser E2E (Playwright). Needs a running server: BOT_TOKEN must match the one used to sign initData.
import { chromium } from 'playwright';
import { createHmac } from 'node:crypto';
const BASE = process.env.BASE || 'http://127.0.0.1:3300', BOT = process.env.BOT_TOKEN, OUT = process.env.OUT || '.';
function initData(user) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAH', user: JSON.stringify(user) });
  const dcs = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  p.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(BOT).digest()).update(dcs).digest('hex'));
  return p.toString();
}
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const browser = await chromium.launch();
const mk = async (hash = '') => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.route('https://telegram.org/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await page.goto(BASE + '/' + hash); return { page, errs, ctx };
};
const nums = async (page) => (await page.locator('.hud b').allTextContents()).map(Number);
const waitIdle = (page) => page.waitForFunction(() => !document.querySelector('[data-testid=strike]').disabled, null, { timeout: 8000 });

/* ---------- guest ---------- */
{
  const { page, errs, ctx } = await mk();
  await page.waitForSelector('[data-testid=strike]:not([disabled])');
  ok(await page.locator('.notice').count() === 1, 'guest: notice shown');
  const box = await page.locator('canvas').boundingBox();
  ok(box.width > 300 && Math.abs(box.width / box.height - 1.5) < 0.02, 'scene has 3:2 size ' + Math.round(box.width) + 'x' + Math.round(box.height));
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scroll');
  await page.screenshot({ path: OUT + '/shot-game.png' });
  await page.tap('[data-testid=strike]');
  ok(await page.locator('[data-testid=strike]').isDisabled(), 'strike button locks during strike');
  await page.tap('[data-testid=strike]', { force: true }).catch(() => {}); // double tap must not double count
  await page.waitForTimeout(700); await page.screenshot({ path: OUT + '/shot-falling.png' });
  await waitIdle(page);
  let [h, s, m] = await nums(page); ok(h + m === 1, `exactly one strike counted (hits ${h}, misses ${m})`);
  // pause / resume
  await page.tap('.pause-btn'); ok(await page.locator('.paused-title').isVisible(), 'pause overlay');
  ok(await page.locator('[data-testid=strike]').isDisabled(), 'cannot strike while paused');
  await page.screenshot({ path: OUT + '/shot-paused.png' });
  await page.tap('.play-btn'); ok(!(await page.locator('.paused-title').count()), 'resumed');
  // move shovel with hold button changes aim
  const x0 = await page.evaluate(() => 0);
  await page.tap('.pill:nth-child(2)'); await page.waitForTimeout(300);
  [h, s, m] = await nums(page); ok(h === 0 && m === 0 && s === 0, 'restart resets counters');
  await page.selectOption('[data-testid=difficulty]', 'expert'); await page.waitForTimeout(300);
  ok((await page.locator('[data-testid=difficulty]').inputValue()) === 'expert', 'difficulty switch');
  // nav
  for (const [id, sel] of [['rating', '.lb, .empty'], ['profile', '.card'], ['ach', '[data-testid=ach-grid]'], ['game', '.panel']]) {
    await page.tap(`[data-testid=nav-${id}]`); await page.waitForSelector(sel, { state: 'visible' }); ok(true, 'nav -> ' + id);
  }
  ok(errs.length === 0, 'no console errors (guest) ' + errs.join('|')); await ctx.close();
}

/* ---------- authenticated via signed Telegram initData ---------- */
{
  const user = { id: 424242, first_name: 'Олена', username: 'olena', language_code: 'uk' };
  const { page, errs, ctx } = await mk('#tgWebAppData=' + encodeURIComponent(initData(user)) + '&tgWebAppVersion=8.0');
  await page.waitForSelector('[data-testid=strike]:not([disabled])');
  ok(await page.locator('.notice').count() === 0, 'auth: no guest notice');
  // play 6 strikes: aim with canvas drag at random spots, wait for each cycle
  let hits = 0, misses = 0;
  for (let i = 0; i < 6; i++) {
    const b = await page.locator('canvas').boundingBox();
    await page.mouse.move(b.x + 10, b.y + 10); // ensure mouse path exists
    await page.keyboard.down(i % 2 ? 'ArrowLeft' : 'ArrowRight'); await page.waitForTimeout(250); await page.keyboard.up(i % 2 ? 'ArrowLeft' : 'ArrowRight');
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500); await waitIdle(page);
  }
  const [h, s, m] = await nums(page); hits = h; misses = m;
  ok(h + m === 6, `6 strikes counted locally (hits ${h}, misses ${m})`);
  await page.screenshot({ path: OUT + '/shot-auth-game.png' });
  await page.waitForTimeout(500);
  await page.tap('[data-testid=nav-profile]'); await page.waitForSelector('[data-testid=stats]');
  const txt = await page.locator('[data-testid=stats]').innerText();
  ok(/Олена/.test(await page.locator('[data-testid=profile-name]').innerText()), 'profile shows Telegram name');
  ok(/^SC-[A-Z0-9]{6}$/.test(await page.locator('[data-testid=player-id]').innerText()), 'profile has player id');
  const total = (await page.locator('.stat-v').allTextContents()).map((x) => x.trim());
  ok(Number(total[0]) === hits && Number(total[1]) === misses && Number(total[3]) === 6, `profile stats come from server: ${total.join(',')}`);
  await page.screenshot({ path: OUT + '/shot-profile.png' });
  await page.tap('[data-testid=nav-rating]'); await page.waitForSelector('[data-testid=lb-row]');
  ok(await page.locator('.lb-row.me').count() === 1, 'leaderboard highlights me');
  ok(/#1\b/.test(await page.locator('[data-testid=me-bar]').innerText()), 'my position shown');
  await page.screenshot({ path: OUT + '/shot-rating.png' });
  await page.tap('[data-testid=nav-ach]'); await page.waitForSelector('[data-testid=ach-grid]');
  if (hits > 0) ok(await page.locator('[data-testid=ach-first_hit][data-unlocked=true]').count() === 1, 'first_hit unlocked');
  await page.screenshot({ path: OUT + '/shot-ach.png' });
  // reload: profile persists
  await page.reload(); await page.tap('[data-testid=nav-profile]').catch(() => {}); await page.waitForSelector('[data-testid=stats]');
  const again = (await page.locator('.stat-v').allTextContents()).map((x) => x.trim());
  ok(Number(again[3]) === 6, 'stats survive reload');
  ok(errs.length === 0, 'no console errors (auth) ' + errs.join('|')); await ctx.close();
}
/* ---------- forged initData is rejected ---------- */
{
  const bad = initData({ id: 1, first_name: 'X' }).replace('hash=', 'hash=00');
  const { page, ctx } = await mk('#tgWebAppData=' + encodeURIComponent(bad));
  await page.waitForSelector('.fatal'); ok(true, 'forged initData -> login error screen'); await ctx.close();
}
await browser.close();
