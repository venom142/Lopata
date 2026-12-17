-- Shovel Challenge schema (PostgreSQL 13+). Idempotent: safe to run on every start.

CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  telegram_id   BIGINT      NOT NULL UNIQUE,          -- one Telegram ID = one profile
  public_id     TEXT        NOT NULL UNIQUE,          -- player-facing ID, e.g. SC-7K2M9Q
  first_name    TEXT        NOT NULL DEFAULT '',
  last_name     TEXT,
  username      TEXT,
  photo_url     TEXT,
  language_code TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_stats (
  user_id       BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hits          INTEGER NOT NULL DEFAULT 0,
  misses        INTEGER NOT NULL DEFAULT 0,
  best_streak   INTEGER NOT NULL DEFAULT 0,
  rounds_played INTEGER NOT NULL DEFAULT 0,
  coins         INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
  coin_bonus_remainder NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (coin_bonus_remainder >= 0 AND coin_bonus_remainder < 1),
  play_time_ms BIGINT NOT NULL DEFAULT 0 CHECK (play_time_ms >= 0),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE user_stats ADD COLUMN IF NOT EXISTS coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0);
ALTER TABLE user_stats ADD COLUMN IF NOT EXISTS coin_bonus_remainder NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (coin_bonus_remainder >= 0 AND coin_bonus_remainder < 1);
ALTER TABLE user_stats ADD COLUMN IF NOT EXISTS play_time_ms BIGINT NOT NULL DEFAULT 0 CHECK (play_time_ms >= 0);
CREATE INDEX IF NOT EXISTS user_stats_hits_idx   ON user_stats (hits DESC, best_streak DESC);
CREATE INDEX IF NOT EXISTS user_stats_streak_idx ON user_stats (best_streak DESC, hits DESC);

-- One row per game session ("round"). All counters are computed by the server.
CREATE TABLE IF NOT EXISTS rounds (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  difficulty       TEXT   NOT NULL CHECK (difficulty IN ('easy','normal','hard','expert')),
  seed             INTEGER NOT NULL,                  -- seeds the deterministic target path
  status           TEXT   NOT NULL DEFAULT 'active' CHECK (status IN ('active','finished')),
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at         TIMESTAMPTZ,
  paused_at        TIMESTAMPTZ,
  paused_total_ms  BIGINT  NOT NULL DEFAULT 0,
  strikes          INTEGER NOT NULL DEFAULT 0,
  hits             INTEGER NOT NULL DEFAULT 0,
  misses           INTEGER NOT NULL DEFAULT 0,
  streak           INTEGER NOT NULL DEFAULT 0,
  best_streak      INTEGER NOT NULL DEFAULT 0,
  last_t           INTEGER NOT NULL DEFAULT 0,        -- game-time of last strike, ms
  last_x           REAL    NOT NULL DEFAULT 0.5       -- shovel position at last strike
);
CREATE INDEX IF NOT EXISTS rounds_user_idx   ON rounds (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS rounds_active_idx ON rounds (status, last_activity_at) WHERE status = 'active';

-- Full history of every strike with the server's verdict.
CREATE TABLE IF NOT EXISTS strikes (
  id         BIGSERIAL PRIMARY KEY,
  round_id   UUID    NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  idx        INTEGER NOT NULL,
  t_ms       INTEGER NOT NULL,
  shovel_x   REAL    NOT NULL,
  impact_x   REAL    NOT NULL,                        -- where the target was at impact
  hit        BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (round_id, idx)                              -- a strike can never be counted twice
);

CREATE TABLE IF NOT EXISTS achievements (
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code        TEXT   NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code)
);

-- Cosmetic ownership and equipped appearance. Safe to run on every server start.
CREATE TABLE IF NOT EXISTS user_cosmetics (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  purchased_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);
CREATE TABLE IF NOT EXISTS equipped_cosmetics (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('shovel','character','background')),
  item_id TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, category)
);
-- Upgrade existing databases that were created before background cosmetics.
ALTER TABLE equipped_cosmetics DROP CONSTRAINT IF EXISTS equipped_cosmetics_category_check;
ALTER TABLE equipped_cosmetics ADD CONSTRAINT equipped_cosmetics_category_check CHECK (category IN ('shovel','character','background'));


-- Idempotent ledger: each achievement can pay its coin reward only once.
CREATE TABLE IF NOT EXISTS achievement_rewards (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  coins_awarded INTEGER NOT NULL CHECK (coins_awarded >= 0),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code)
);


-- Admin action history for transparent balance management.
CREATE TABLE IF NOT EXISTS admin_actions (
  id BIGSERIAL PRIMARY KEY,
  admin_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_actions_created_idx ON admin_actions (created_at DESC);


-- Player-submitted promotion links; rewards are paid only after admin verifies public views.
CREATE TABLE IF NOT EXISTS promo_submissions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok','youtube','telegram','instagram','facebook','x')),
  url TEXT NOT NULL,
  claimed_views INTEGER NOT NULL DEFAULT 0 CHECK (claimed_views >= 0),
  verified_views INTEGER NOT NULL DEFAULT 0 CHECK (verified_views >= 0),
  reward_coins INTEGER NOT NULL DEFAULT 0 CHECK (reward_coins >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS promo_submissions_user_idx ON promo_submissions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS promo_submissions_pending_idx ON promo_submissions(status, created_at ASC);

ALTER TABLE promo_submissions DROP CONSTRAINT IF EXISTS promo_submissions_platform_check;
ALTER TABLE promo_submissions ADD CONSTRAINT promo_submissions_platform_check
  CHECK (platform IN ('tiktok','youtube','telegram','instagram','facebook','x'));


-- Admin-controlled limited-time event. One durable row; purchases remain in user_cosmetics forever.
CREATE TABLE IF NOT EXISTS admin_events (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  event_key TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Promo codes: one redemption per player, atomic usage limits.
CREATE TABLE IF NOT EXISTS promo_codes (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  reward_coins INTEGER NOT NULL CHECK (reward_coins > 0 AND reward_coins <= 1000000),
  max_uses INTEGER NOT NULL CHECK (max_uses > 0 AND max_uses <= 1000000),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  telegram_message_id BIGINT
);
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS telegram_message_id BIGINT;
CREATE TABLE IF NOT EXISTS promo_code_redemptions (
  promo_code_id BIGINT NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_coins INTEGER NOT NULL CHECK (reward_coins > 0),
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (promo_code_id, user_id)
);
CREATE INDEX IF NOT EXISTS promo_codes_created_idx ON promo_codes(created_at DESC);


-- Daily reward claim history. One claim per player per rolling 24-hour period.
CREATE TABLE IF NOT EXISTS daily_bonus_claims (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_claimed_at TIMESTAMPTZ NOT NULL
);


-- Daily streak and repeatable daily quests.
ALTER TABLE daily_bonus_claims ADD COLUMN IF NOT EXISTS streak_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE users ALTER COLUMN referral_code SET DEFAULT ('LC' || upper(substr(md5(random()::text || clock_timestamp()::text),1,8)));
UPDATE users SET referral_code='LC' || upper(substr(md5(telegram_id::text),1,8)) WHERE referral_code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_idx ON users(referral_code);
CREATE TABLE IF NOT EXISTS referrals (
  id BIGSERIAL PRIMARY KEY,
  inviter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  reward_paid BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (inviter_id <> invited_id)
);
CREATE TABLE IF NOT EXISTS daily_quest_claims (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quest_date DATE NOT NULL DEFAULT CURRENT_DATE,
  quest_code TEXT NOT NULL,
  reward_coins INTEGER NOT NULL CHECK (reward_coins > 0),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,quest_date,quest_code)
);


-- PVP Arena profile statistics. Separate from the classic game stats and coin economy.
CREATE TABLE IF NOT EXISTS pvp_stats (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  elo INTEGER NOT NULL DEFAULT 1000 CHECK (elo >= 0),
  peak_elo INTEGER NOT NULL DEFAULT 1000 CHECK (peak_elo >= 0),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  draws INTEGER NOT NULL DEFAULT 0 CHECK (draws >= 0),
  matches_played INTEGER NOT NULL DEFAULT 0 CHECK (matches_played >= 0),
  win_streak INTEGER NOT NULL DEFAULT 0 CHECK (win_streak >= 0),
  best_win_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_win_streak >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pvp_stats_elo_idx ON pvp_stats (elo DESC, wins DESC, matches_played ASC);


-- PVP Arena matchmaking and server-authoritative duel state.
CREATE TABLE IF NOT EXISTS pvp_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player1_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player2_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','finished','cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '90 seconds',
  overtime_rounds INTEGER NOT NULL DEFAULT 0 CHECK (overtime_rounds >= 0),
  hits1 INTEGER NOT NULL DEFAULT 0 CHECK (hits1 >= 0),
  hits2 INTEGER NOT NULL DEFAULT 0 CHECK (hits2 >= 0),
  last_hit1_at TIMESTAMPTZ,
  last_hit2_at TIMESTAMPTZ,
  winner_id BIGINT REFERENCES users(id),
  elo_delta1 INTEGER,
  elo_delta2 INTEGER,
  finished_at TIMESTAMPTZ,
  CHECK (player1_id <> player2_id)
);
CREATE INDEX IF NOT EXISTS pvp_matches_players_idx ON pvp_matches(player1_id, player2_id, started_at DESC);
CREATE TABLE IF NOT EXISTS pvp_queue (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pvp_queue_joined_idx ON pvp_queue(joined_at ASC);


-- Player titles. Tester status is controlled only by the admin API.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_tester BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS selected_title TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_banned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_reason TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS maintenance_mode (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  message TEXT NOT NULL DEFAULT 'Идёт техническое обслуживание. Скоро вернёмся!',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO maintenance_mode(id,enabled,message) VALUES(1,FALSE,'Идёт техническое обслуживание. Скоро вернёмся!') ON CONFLICT(id) DO NOTHING;


-- Voluntary Telegram Stars donations. Payment is confirmed only by Telegram updates.
CREATE TABLE IF NOT EXISTS donation_orders (
  id BIGSERIAL PRIMARY KEY,
  payload TEXT NOT NULL UNIQUE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stars INTEGER NOT NULL CHECK (stars IN (15,50,100)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed')),
  telegram_charge_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS donation_orders_user_idx ON donation_orders(user_id, created_at DESC);


-- Purchases of in-game coins via Telegram Stars. Credit only after successful_payment.
CREATE TABLE IF NOT EXISTS coin_purchase_orders (
  id BIGSERIAL PRIMARY KEY,
  payload TEXT NOT NULL UNIQUE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stars INTEGER NOT NULL CHECK (stars IN (15,50,100)),
  coins INTEGER NOT NULL CHECK (coins IN (1500,6000,15000)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed')),
  telegram_charge_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS coin_purchase_orders_user_idx ON coin_purchase_orders(user_id,created_at DESC);


-- Private friend duel invitations. Codes are single-use and expire automatically.
CREATE TABLE IF NOT EXISTS pvp_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  inviter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','expired','cancelled')),
  match_id UUID REFERENCES pvp_matches(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '10 minutes',
  accepted_at TIMESTAMPTZ,
  CHECK (invitee_id IS NULL OR inviter_id<>invitee_id)
);
CREATE INDEX IF NOT EXISTS pvp_invites_inviter_idx ON pvp_invites(inviter_id,created_at DESC);
CREATE INDEX IF NOT EXISTS pvp_invites_expiry_idx ON pvp_invites(status,expires_at);
