import { config } from './config';
import { pool } from './db';

/**
 * Minimal Telegram bot (long polling):
 *  - registers the Mini App as the bot's menu button
 *  - answers /start with a game-themed welcome and a button that opens the Mini App
 * Enabled when WEBAPP_URL (or Render's RENDER_EXTERNAL_URL) is set.
 * A PostgreSQL advisory lock guarantees only one instance polls at a time (rolling deploys).
 */
const API = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
const LOCK_KEY = 7_312_001; // arbitrary app-wide constant
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tg<T = any>(method: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API}/bot${config.botToken}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`telegram ${method}: ${data.description || res.status}`);
  return data.result as T;
}

const TEXT: Record<string, { hello: string; play: string }> = {
  uk: {
    hello: `⛏️ ЛОПАТА CHALLENGE

🔥 Ласкаво просимо на арену!

Влучай лопатою по персонажу, заробляй монети та прокачуйся!

🪙 Заробляй монети за влучання.
⛏️ Купуй нові лопати з бонусами.
🎨 Відкривай унікальні фони.
🏆 Виконуй досягнення та отримуй нагороди.
👑 Змагайся за місце в ТОПі!

Готовий перевірити свою влучність?
Тисни кнопку нижче та починай гру! `,
    play: '⛏️ ГРАТИ',
  },
  ru: {
    hello: `⛏️ ЛОПАТА CHALLENGE

🔥 Добро пожаловать на арену!

Попадай лопатой по персонажу, зарабатывай монеты и прокачивайся!

🪙 Зарабатывай монеты за попадания.
⛏️ Покупай новые лопаты с бонусами.
🎨 Открывай уникальные фоны.
🏆 Выполняй достижения и получай награды.
👑 Соревнуйся за место в ТОПе!

Готов проверить свою меткость?
Жми кнопку ниже и начинай игру!`,
    play: '⛏️ ИГРАТЬ',
  },
};

function handleUpdate(u: any, url: string) {
  const m = u.message;
  if (!m?.text || !/^\/start(@\w+)?(\s|$)/.test(m.text)) return;
  const lang = m.from?.language_code === 'ru' || m.from?.language_code === 'be' ? 'ru' : 'uk';
  const isAdmin = config.adminTelegramIds.includes(String(m.from?.id ?? ''));
  const keyboard: any[][] = [[{ text: TEXT[lang].play, web_app: { url } }]];
  if (isAdmin) keyboard.push([{ text: '🛡️ АДМИН-ПАНЕЛЬ', web_app: { url: `${url}?tab=admin` } }]);
  tg('sendMessage', {
    chat_id: m.chat.id, text: TEXT[lang].hello,
    reply_markup: { inline_keyboard: keyboard },
  }).catch((e) => console.error('[bot] sendMessage', e.message));
}

export function startBot(): void {
  const url = process.env.WEBAPP_URL || process.env.RENDER_EXTERNAL_URL;
  if (!url || !/^https?:\/\//.test(url)) { console.log('[bot] WEBAPP_URL not set — bot disabled (Mini App can still be set in BotFather)'); return; }
  void loop(url.replace(/\/+$/, ''));
}

async function loop(url: string) {
  for (;;) {
    const client = await pool.connect().catch(() => null);
    if (!client) { await sleep(5000); continue; }
    try {
      const got = (await client.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])).rows[0].ok;
      if (!got) { client.release(); await sleep(5000); continue; } // another instance is polling
      console.log('[bot] polling as the active instance');
      await tg('deleteWebhook', {}).catch(() => {});
      await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: '⛏️ Играть', web_app: { url } } })
        .catch((e) => console.error('[bot] menu button', e.message));
      let offset = 0;
      for (;;) {
        const updates: any[] = await tg('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
        for (const u of updates) { offset = u.update_id + 1; handleUpdate(u, url); }
        if (!updates.length && API.includes('127.0.0.1')) await sleep(100); // keeps fake test servers calm
      }
    } catch (e: any) {
      console.error('[bot] polling error:', e.message);
      try { await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]); } catch { /* connection may be gone */ }
      client.release();
      await sleep(5000);
    }
  }
}
