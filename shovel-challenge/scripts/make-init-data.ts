/**
 * Dev helper: produces a *properly signed* Telegram initData string for a test user,
 * so the real server-side verification can be exercised in a plain browser.
 *   BOT_TOKEN=... npm run initdata -- --id 1001 --name Alice --username alice
 * Open:  http://localhost:3000/#tgWebAppData=<output>&tgWebAppVersion=8.0
 */
import { createHmac } from 'node:crypto';

export function makeInitData(botToken: string, user: Record<string, unknown>, authDate = Math.floor(Date.now() / 1000)): string {
  const p = new URLSearchParams({ auth_date: String(authDate), query_id: 'AAH-dev', user: JSON.stringify(user) });
  const dcs = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  p.set('hash', createHmac('sha256', secret).update(dcs).digest('hex'));
  return p.toString();
}

if (process.argv[1]?.endsWith('make-init-data.ts')) {
  const arg = (n: string, d: string) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
  const token = process.env.BOT_TOKEN;
  if (!token) { console.error('Set BOT_TOKEN'); process.exit(1); }
  const user = { id: Number(arg('id', '1001')), first_name: arg('name', 'Dev'), username: arg('username', 'dev'), language_code: arg('lang', 'uk') };
  const data = makeInitData(token, user);
  console.log(data);
  console.log('\nURL hash:\n#tgWebAppData=' + encodeURIComponent(data) + '&tgWebAppVersion=8.0');
}
