import fs from 'node:fs';
import pg from 'pg';
import { config } from './config';

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  ssl: config.pgSsl ? { rejectUnauthorized: false } : undefined,
});

pool.on('error', (e: Error) => console.error('[pg] idle client error', e.message));

export async function migrate(): Promise<void> {
  const sql = fs.readFileSync(config.schemaPath, 'utf8');
  await pool.query(sql);
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  } finally {
    c.release();
  }
}
