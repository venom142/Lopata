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

const WEB_APP_URL = "https://venom142.github.io/Lopata/";
const TELEGRAM_API = BOT_TOKEN ? "https://api.telegram.org/bot" + BOT_TOKEN : null;

async function telegramCall(method, payload, timeoutMs = 35000) {
  if (!TELEGRAM_API) throw new Error("TELEGRAM_BOT_TOKEN is not configured.");
  const response = await fetch(TELEGRAM_API + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.description || ("Telegram API error " + response.status));
  }
  return data.result;
}

async function handleTelegramUpdate(update) {
  const message = update.message;
  if (!message?.text || !message.chat?.id) return;
  const command = message.text.trim().split(/\s+/, 1)[0].split("@")[0].toLowerCase();

  if (command === "/start" || command === "/start@lopata_challenge_bot") {
    const firstName = message.from?.first_name || "Игрок";
    await telegramCall("sendMessage", {
      chat_id: message.chat.id,
      text: "Привет, " + firstName + "! 👋\n\nДобро пожаловать в «Лопата Челлендж»! 🪓\nПопадай по движущейся цели, набирай серию попаданий и соревнуйся в таблице лидеров.\n\nНажми кнопку ниже, чтобы начать игру:",
      reply_markup: {
        inline_keyboard: [[{
          text: "🎮 Играть",
          web_app: { url: WEB_APP_URL }
        }]]
      }
    });
    return;
  }

  if (command === "/help") {
    await telegramCall("sendMessage", {
      chat_id: message.chat.id,
      text: "Команды бота:\n/start — открыть игру\n/help — помощь\n\nИгру также можно открыть кнопкой «🎮 Играть»."
    });
  }
}

let shuttingDown = false;
process.once("SIGTERM", () => { shuttingDown = true; console.log("SIGTERM received; stopping Telegram polling."); });
process.once("SIGINT", () => { shuttingDown = true; console.log("SIGINT received; stopping Telegram polling."); });

async function startTelegramPolling() {
  if (!BOT_TOKEN) {
    console.warn("Telegram bot polling skipped: TELEGRAM_BOT_TOKEN is missing.");
    return;
  }

  // A PostgreSQL advisory lock guarantees that only one Render instance polls Telegram.
  // During zero-downtime deploys the old instance may still own the lock briefly.
  // Keep retrying so the new instance starts polling as soon as the old one exits.
  let lockClient;
  while (!shuttingDown) {
    try {
      lockClient = await pool.connect();
      const lockResult = await lockClient.query(
        "SELECT pg_try_advisory_lock($1) AS locked",
        [20261214]
      );
      if (lockResult.rows[0]?.locked) {
        console.log("Telegram polling lock acquired.");
        break;
      }
      console.log("Telegram polling lock is busy; retrying in 5 seconds.");
      lockClient.release();
      lockClient = null;
    } catch (error) {
      if (lockClient) lockClient.release();
      lockClient = null;
      console.error("Could not acquire Telegram polling lock:", error.message);
    }
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  if (shuttingDown) return;

  lockClient.on("error", error => {
    console.error("Telegram polling lock connection lost:", error.message);
    shuttingDown = true;
  });

  try {
    try {
      await telegramCall("setChatMenuButton", {
        menu_button: {
          type: "web_app",
          text: "Играть",
          web_app: { url: WEB_APP_URL }
        }
      }, 10000);
      console.log("Telegram Web App menu button configured.");
    } catch (error) {
      console.error("Could not configure Telegram menu button:", error.message);
    }

    let offset = 0;
    let delay = 1000;
    console.log("Telegram bot polling started.");

    while (!shuttingDown) {
      try {
        const updates = await telegramCall("getUpdates", {
          offset,
          timeout: 25,
          allowed_updates: ["message"]
        }, 35000);

        delay = 1000;
        for (const update of updates) {
          offset = update.update_id + 1;
          try {
            await handleTelegramUpdate(update);
          } catch (error) {
            console.error("Telegram update " + update.update_id + " failed:", error.message);
          }
        }
      } catch (error) {
        if (shuttingDown) break;
        console.error("Telegram polling error:", error.message);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 30000);
      }
    }
  } finally {
    try {
      await lockClient.query("SELECT pg_advisory_unlock($1)", [20261214]);
      console.log("Telegram polling lock released.");
    } catch (error) {
      console.error("Could not release Telegram polling lock:", error.message);
    }
    lockClient.release();
  }
}
initDb().then(() => {
  app.listen(PORT, "0.0.0.0", () => {
    console.log("Lopata API listening on " + PORT);
    startTelegramPolling().catch(error => console.error("Telegram bot stopped:", error.message));
  });
}).catch(error => {
  console.error("Database initialization failed:", error);
  process.exit(1);
});
