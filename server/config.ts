import path from 'node:path';

export const config = {
  port: Number(process.env.PORT || 3000),
  adminTelegramIds: (process.env.ADMIN_TELEGRAM_IDS || '').split(',').map((x) => x.trim()).filter(Boolean),
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/shovel',
  pgSsl: process.env.PGSSL === 'true',
  /** Telegram bot token. Used ONLY on the server to verify initData signatures. */
  botToken: process.env.BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || '',
  /** Secret for signing our own session tokens. */
  sessionSecret: process.env.SESSION_SECRET || '',
  initDataMaxAgeSec: Number(process.env.INIT_DATA_MAX_AGE || 24 * 3600),
  sessionTtlSec: 7 * 24 * 3600,
  publicDir: path.resolve(process.env.PUBLIC_DIR || 'dist/public'),
  schemaPath: path.resolve(process.env.SCHEMA_PATH || 'db/schema.sql'),
  /** per-IP limit for /api/auth: refill per second / burst (many players can share one mobile-carrier IP) */
  authRatePerSec: Number(process.env.AUTH_RATE_PER_SEC || 5),
  authBurst: Number(process.env.AUTH_BURST || 30),
  roundIdleMs: 10 * 60 * 1000,
  maxStrikesPerRound: 1000,
};

export function assertConfig(): void {
  const missing: string[] = [];
  if (!config.botToken) missing.push('BOT_TOKEN');
  if (config.sessionSecret.length < 16) missing.push('SESSION_SECRET (min 16 chars)');
  if (missing.length) {
    console.error('Missing/invalid environment variables: ' + missing.join(', '));
    process.exit(1);
  }
}
