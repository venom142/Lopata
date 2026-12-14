// Browser test of the shovel controls (guest mode is enough).
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://127.0.0.1:3300';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.route('https://telegram.org/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
await page.goto(BASE + '/'); await page.waitForSelector('[data-testid=strike]:not([disabled])');
const X = () => page.evaluate(() => document.querySelector('canvas').__engine.shovel);
const phase = () => page.evaluate(() => document.querySelector('canvas').__engine.phase);
const btn = (n) => page.locator('.round-btn').nth(n);
const press = async (loc, ms) => { const bb = await loc.boundingBox(); await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); };
let x0 = await X();
await press(btn(0), 20); await page.waitForTimeout(150); let x1 = await X();
ok(x0 - x1 > 0.07, `short tap moves visibly (${(x0 - x1).toFixed(3)})`);
x0 = await X(); await press(btn(1), 400); await page.waitForTimeout(100); x1 = await X();
ok(x1 - x0 > 0.22 && x1 - x0 < 0.4, `hold 400ms moves ~0.3 (${(x1 - x0).toFixed(3)})`);
await page.waitForTimeout(300); const rest = await X(); await page.waitForTimeout(300);
ok(Math.abs((await X()) - rest) < 1e-6, 'stops when released');
// hold a button THROUGH a strike: keeps moving afterwards
await page.evaluate(() => document.querySelector('canvas').__engine.setAim(0.5)); await page.waitForTimeout(1500); await page.evaluate(() => document.querySelector('canvas').__engine.setAim(null));
const bb = await btn(1).boundingBox(); await page.mouse.move(bb.x + 20, bb.y + 20); await page.mouse.down();
await page.evaluate(() => document.querySelector('canvas').__engine.strike()); await page.waitForTimeout(150);
const during = await X(); await page.waitForTimeout(1300);
const after = await X(); await page.mouse.up();
ok(after > during + 0.1 || after >= 0.93, `held direction survives a strike (${during.toFixed(2)} -> ${after.toFixed(2)}, phase ${await phase()})`);
await page.waitForFunction(() => !document.querySelector('[data-testid=strike]').disabled, null, { timeout: 8000 });
// keyboard on a non-latin layout: physical key codes (KeyA/KeyD)
await page.evaluate(() => document.querySelector('canvas').__engine.setAim(0.5)); await page.waitForTimeout(1300); await page.evaluate(() => document.querySelector('canvas').__engine.setAim(null));
let k0 = await X(); await page.keyboard.down('KeyA'); await page.waitForTimeout(300); await page.keyboard.up('KeyA'); let k1 = await X();
ok(k0 - k1 > 0.12, `physical KeyA moves left (layout independent) ${(k0 - k1).toFixed(3)}`);
// two keys: release one while the other is held -> keeps moving in the held direction
k0 = await X(); await page.keyboard.down('ArrowRight'); await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(150); await page.keyboard.up('ArrowLeft'); await page.waitForTimeout(300); k1 = await X(); await page.keyboard.up('ArrowRight');
ok(k1 - k0 > 0.05, `ArrowRight still works after releasing ArrowLeft (${(k1 - k0).toFixed(3)})`);
// focus loss never leaves the shovel running
await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(100); await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.waitForTimeout(100);
const s1 = await X(); await page.waitForTimeout(300); ok(Math.abs((await X()) - s1) < 1e-6, 'blur stops movement'); await page.keyboard.up('ArrowLeft');
// leaving the game tab while a key is held
await page.keyboard.down('ArrowRight'); await page.tap('[data-testid=nav-rating]'); await page.keyboard.up('ArrowRight'); await page.tap('[data-testid=nav-game]'); const t1 = await X(); await page.waitForTimeout(300);
ok(Math.abs((await X()) - t1) < 1e-6, 'no stuck movement after tab switch');
await page.screenshot({ path: (process.env.OUT || '.') + '/shot-soldier.png' });
await b.close();
