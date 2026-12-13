"use strict";

const express = require("express");
const crypto = require("node:crypto");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const DATABASE_URL = process.env.DATABASE_URL;

if (!BOT_TOKEN) console.warn("TELEGRAM_BOT_TOKEN is not configured; Telegram authentication will be unavailable.");
if (!DATABASE_URL) throw new Error("DATABASE_URL is required.");

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowed = new Set([
    "https://venom142.github.io",
    "https://lopata-challenge.onrender.com",
    "http://localhost:3000",
    "http://127.0.0.1:5500"
  ]);
  if (origin && allowed.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS players (
      telegram_id TEXT PRIMARY KEY,
      username TEXT,
      first_name TEXT NOT NULL DEFAULT 'Игрок',
      nickname TEXT NOT NULL DEFAULT 'Игрок',
      total_hits INTEGER NOT NULL DEFAULT 0 CHECK (total_hits >= 0),
      total_misses INTEGER NOT NULL DEFAULT 0 CHECK (total_misses >= 0),
      best_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS players_leaderboard_idx ON players (total_hits DESC, best_streak DESC)");
}

function verifyTelegramInitData(initData) {
  if (!BOT_TOKEN || typeof initData !== "string" || !initData) {
    const error = new Error("Telegram authentication is not configured. Open the game from the Telegram bot.");
    error.status = 401;
    throw error;
  }

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!receivedHash || !Number.isFinite(authDate)) {
    const error = new Error("Invalid Telegram initData.");
    error.status = 401;
    throw error;
  }

  const ageSeconds = Math.floor(Date.now() / 1000) - authDate;
  if (ageSeconds < -60 || ageSeconds > 86400) {
    const error = new Error("Telegram session expired. Reopen the game from the bot.");
    error.status = 401;
    throw error;
  }

  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + "=" + value)
    .join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const calculatedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest();
  const suppliedHash = Buffer.from(receivedHash, "hex");
  if (suppliedHash.length !== calculatedHash.length || !crypto.timingSafeEqual(suppliedHash, calculatedHash)) {
    const error = new Error("Telegram signature check failed.");
    error.status = 401;
    throw error;
  }

  let user;
  try { user = JSON.parse(params.get("user") || "{}"); } catch {
    const error = new Error("Invalid Telegram user data.");
    error.status = 401;
    throw error;
  }
  if (!user.id) {
    const error = new Error("Telegram user is missing.");
    error.status = 401;
    throw error;
  }
  return user;
}

function requireTelegram(req, res, next) {
  try {
    req.telegramUser = verifyTelegramInitData(req.body?.initData || req.query?.initData);
    next();
  } catch (error) {
    res.status(error.status || 401).json({ error: error.message });
  }
}

app.get("/health", (_req, res) => res.json({ ok: true, service: "lopata-challenge-api" }));

app.get("/api/leaderboard", async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT nickname, first_name, username, total_hits, total_misses, best_streak FROM players ORDER BY total_hits DESC, best_streak DESC, updated_at ASC LIMIT 50"
    );
    res.json({ players: result.rows });
  } catch (error) {
    console.error("leaderboard:", error.message);
    res.status(500).json({ error: "Could not load leaderboard." });
  }
});

app.post("/api/me", requireTelegram, async (req, res) => {
  try {
    const user = req.telegramUser;
    const result = await pool.query(
      "SELECT telegram_id, username, first_name, nickname, total_hits, total_misses, best_streak FROM players WHERE telegram_id = $1",
      [String(user.id)]
    );
    res.json({ user: result.rows[0] || null, telegram: { id: String(user.id), first_name: user.first_name || "Игрок", username: user.username || null } });
  } catch (error) {
    console.error("me:", error.message);
    res.status(500).json({ error: "Could not load profile." });
  }
});

app.post("/api/sync", requireTelegram, async (req, res) => {
  const user = req.telegramUser;
  const stats = req.body?.stats || {};
  const nickname = String(stats.nickname || user.first_name || "Игрок").trim().slice(0, 20) || "Игрок";
  const totalHits = Math.max(0, Math.min(100000000, Math.floor(Number(stats.hits) || 0)));
  const totalMisses = Math.max(0, Math.min(100000000, Math.floor(Number(stats.misses) || 0)));
  const bestStreak = Math.max(0, Math.min(1000000, Math.floor(Number(stats.best) || 0)));

  try {
    const result = await pool.query(
      `INSERT INTO players (telegram_id, username, first_name, nickname, total_hits, total_misses, best_streak, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
       ON CONFLICT (telegram_id) DO UPDATE SET
         username = EXCLUDED.username,
         first_name = EXCLUDED.first_name,
         nickname = EXCLUDED.nickname,
         total_hits = GREATEST(players.total_hits, EXCLUDED.total_hits),
         total_misses = GREATEST(players.total_misses, EXCLUDED.total_misses),
         best_streak = GREATEST(players.best_streak, EXCLUDED.best_streak),
         updated_at = NOW()
       RETURNING telegram_id, nickname, total_hits, total_misses, best_streak`,
      [String(user.id), user.username || null, user.first_name || "Игрок", nickname, totalHits, totalMisses, bestStreak]
    );
    res.json({ ok: true, player: result.rows[0] });
  } catch (error) {
    console.error("sync:", error.message);
    res.status(500).json({ error: "Could not save progress." });
  }
});

app.use((error, _req, res, _next) => {
  console.error("server:", error.message);
  res.status(500).json({ error: "Internal server error." });
});

initDb().then(() => {
  app.listen(PORT, "0.0.0.0", () => console.log("Lopata API listening on " + PORT));
}).catch(error => {
  console.error("Database initialization failed:", error);
  process.exit(1);
});
