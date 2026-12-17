import http from 'node:http';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertConfig, config } from './config';
import { migrate, pool, tx } from './db';
import { AuthError, rateLimit, signToken, validateInitData, verifyToken } from './security';
import * as svc from './service';
import { startBot, notifyAdSubmission, notifyAdResult, notifyPromoCreated, notifyPromoUpdated, createCoinPurchaseInvoice } from './bot';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.map': 'application/json',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // No X-Frame-Options / frame-ancestors on purpose: Telegram embeds the app in its own webview.
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: https:; connect-src 'self'; media-src 'self' data: blob:; base-uri 'none'; object-src 'none'",
};

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers });
  res.end(payload);
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (ch: Buffer) => {
      size += ch.length;
      if (size > 16 * 1024) { reject(new svc.ApiError(413, 'too_large')); req.destroy(); return; }
      chunks.push(ch);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new svc.ApiError(400, 'bad_json')); }
    });
    req.on('error', reject);
  });
}

const clientIp = (req: http.IncomingMessage) =>
  String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

function userFrom(req: http.IncomingMessage, body: any): number {
  const h = req.headers.authorization;
  const token = h?.startsWith('Bearer ') ? h.slice(7) : body?.token; // body.token: sendBeacon cannot set headers
  return verifyToken(token);
}

async function requireAdmin(uid: number): Promise<void> {
  if (!config.adminTelegramIds.length) throw new svc.ApiError(403, 'admin_not_configured');
  const r = await pool.query('SELECT telegram_id::text AS telegram_id FROM users WHERE id = $1', [uid]);
  if (!r.rows[0] || !config.adminTelegramIds.includes(String(r.rows[0].telegram_id))) throw new svc.ApiError(403, 'admin_only');
}

async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/status') {
    const maintenance = await pool.query('SELECT enabled,message FROM maintenance_mode WHERE id=1');
    let isAdmin = false;
    if (req.headers.authorization) {
      try {
        const uid = userFrom(req, {});
        const user = await pool.query('SELECT telegram_id::text FROM users WHERE id=$1',[uid]);
        isAdmin = !!user.rows[0] && config.adminTelegramIds.includes(String(user.rows[0].telegram_id));
      } catch { /* unauthenticated visitors are treated as regular players */ }
    }
    return send(res,200,{maintenance:!!maintenance.rows[0]?.enabled && !isAdmin,message:maintenance.rows[0]?.message||'Идёт техническое обслуживание. Скоро вернёмся!'});
  }

  if (route === 'GET /api/health') {
    await pool.query('SELECT 1');
    return send(res, 200, { ok: true });
  }

  // Public live-player counter: unique authenticated app sessions, independent of game rounds or pause state.
  if (route === 'GET /api/online') {
    const r = await pool.query(
      "SELECT COUNT(*)::int AS count FROM users WHERE last_seen_at > now() - interval '20 seconds'"
    );
    return send(res, 200, { count: Number(r.rows[0]?.count || 0) });
  }
  const body = req.method === 'POST' ? await readJson(req) : {};

  if (route === 'POST /api/auth') {
    if (!rateLimit('auth:' + clientIp(req), config.authRatePerSec, config.authBurst)) throw new svc.ApiError(429, 'rate_limited');
    const tgUser = validateInitData(body.initData, config.botToken, config.initDataMaxAgeSec);
    const { id, created } = await svc.upsertUser(tgUser);
    const admin = config.adminTelegramIds.includes(String(tgUser.id));
    const access = await pool.query('SELECT is_banned,ban_reason FROM users WHERE id=$1',[id]);
    if (access.rows[0]?.is_banned && !admin) throw new svc.ApiError(403,'account_banned',{reason:access.rows[0].ban_reason||'Доступ ограничен администрацией'});
    const maintenance = await pool.query('SELECT enabled,message FROM maintenance_mode WHERE id=1');
    if (maintenance.rows[0]?.enabled && !admin) throw new svc.ApiError(503,'maintenance',{message:maintenance.rows[0].message});
    return send(res, 200, { token: signToken(id), created, profile: await svc.getProfile(id) });
  }

  if (route === 'GET /api/leaderboard') {
    let uid: number | null = null;
    try { uid = userFrom(req, body); } catch { /* leaderboard is public; "me" only for signed-in users */ }
    if (!rateLimit('lb:' + clientIp(req), 5, 20)) throw new svc.ApiError(429, 'rate_limited');
    return send(res, 200, await svc.leaderboard(uid, (url.searchParams.get('sort') || 'hits') as svc.Sort));
  }

  const uid = userFrom(req, body);
  if (!rateLimit('u:' + uid, 25, 60)) throw new svc.ApiError(429, 'rate_limited');
  const access = await pool.query('SELECT telegram_id::text,is_banned,ban_reason FROM users WHERE id=$1',[uid]);
  const isAdmin = !!access.rows[0] && config.adminTelegramIds.includes(String(access.rows[0].telegram_id));
  if (access.rows[0]?.is_banned && !isAdmin) throw new svc.ApiError(403,'account_banned',{reason:access.rows[0].ban_reason||'Доступ ограничен администрацией'});
  const maintenance = await pool.query('SELECT enabled,message FROM maintenance_mode WHERE id=1');
  if (maintenance.rows[0]?.enabled && !isAdmin) throw new svc.ApiError(503,'maintenance',{message:maintenance.rows[0].message});


  if (route === 'POST /api/coins/purchase/invoice') {
    const stars=Number(body.stars), packs:Record<number,number>={15:1500,50:6000,100:15000}, coins=packs[stars];
    if(!coins)throw new svc.ApiError(400,'bad_coin_pack');
    const payload='coins_'+randomUUID();
    await pool.query("INSERT INTO coin_purchase_orders(payload,user_id,stars,coins,status) VALUES($1,$2,$3,$4,'pending')",[payload,uid,stars,coins]);
    try {
      const invoiceUrl=await createCoinPurchaseInvoice(payload,stars,coins);
      return send(res,200,{invoiceUrl,stars,coins});
    } catch(e:any) {
      await pool.query("UPDATE coin_purchase_orders SET status='failed' WHERE payload=$1 AND status='pending'",[payload]);
      console.error('[coin-shop] invoice creation failed:',e?.message||e);
      throw new svc.ApiError(502,'payment_unavailable');
    }
  }

  if (route === 'POST /api/title/equip') {
    const titleId = String(body.titleId || '');
    if (titleId.length > 32) throw new svc.ApiError(400,'bad_title');
    return send(res,200,{profile:await svc.equipTitle(uid,titleId)});
  }

  if (route === 'POST /api/pvp/invite/create') {
    return send(res,200,await svc.pvpCreateInvite(uid));
  }
  if (route === 'POST /api/pvp/invite/accept') {
    return send(res,200,await svc.pvpAcceptInvite(uid,String(body.code||'')));
  }
  if (route === 'POST /api/pvp/queue/join') {
    return send(res, 200, await svc.pvpJoinQueue(uid));
  }
  if (route === 'POST /api/pvp/queue/cancel') {
    return send(res, 200, await svc.pvpCancelQueue(uid));
  }
  if (route === 'GET /api/pvp/queue') {
    const r = await pool.query("SELECT id FROM pvp_matches WHERE status='active' AND (player1_id=$1 OR player2_id=$1) ORDER BY started_at DESC LIMIT 1",[uid]);
    if (r.rowCount) return send(res,200,{status:'matched',matchId:r.rows[0].id});
    const q = await pool.query('SELECT 1 FROM pvp_queue WHERE user_id=$1',[uid]);
    return send(res,200,{status:q.rowCount?'searching':'idle'});
  }
  if (route === 'GET /api/pvp/history') {\n    return send(res,200,await svc.pvpHistory(uid));\n  }\n  if (route === 'GET /api/pvp/match') {
    const matchId=String(url.searchParams.get('id')||'');
    return send(res,200,await svc.pvpMatchState(uid,matchId));
  }
  if (route === 'POST /api/pvp/match/hit') {
    return send(res,200,await svc.pvpRegisterHit(uid,String(body.matchId||'')));
  }

  // App presence heartbeat; works from every tab and while the game is paused.
  if (route === 'POST /api/presence') {
    await pool.query('UPDATE users SET last_seen_at=now() WHERE id=$1', [uid]);
    return send(res, 200, { ok: true });
  }

  if (route === 'GET /api/event') {
    const r = await pool.query("SELECT event_key, starts_at, ends_at, GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (ends_at-now()))))::int AS remaining_seconds FROM admin_events WHERE id=1 AND ends_at>now()");
    return send(res, 200, { active: !!r.rowCount, event: r.rows[0] || null });
  }

  if (route === 'POST /api/admin/event/start') {
    await requireAdmin(uid);
    const minutes = Number(body.minutes);
    if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 525600) throw new svc.ApiError(400, 'bad_duration');
    const r = await pool.query("INSERT INTO admin_events(id,event_key,starts_at,ends_at) VALUES(1,'kabeljon_abuse',now(),now()+($1::text || ' minutes')::interval) ON CONFLICT(id) DO UPDATE SET event_key='kabeljon_abuse',starts_at=now(),ends_at=now()+($1::text || ' minutes')::interval,updated_at=now() RETURNING starts_at,ends_at", [String(minutes)]);
    return send(res, 200, { ok:true, active:true, event:r.rows[0] });
  }

  if (route === 'POST /api/admin/event/end') {
    await requireAdmin(uid);
    await pool.query("UPDATE admin_events SET ends_at=now(),updated_at=now() WHERE id=1");
    return send(res, 200, { ok:true, active:false });
  }

  if (route === 'GET /api/admin/promo-codes') {
    await requireAdmin(uid);
    const r = await pool.query("SELECT id,code,reward_coins,max_uses,used_count,expires_at,active,created_at FROM promo_codes ORDER BY created_at DESC LIMIT 100");
    return send(res,200,{codes:r.rows});
  }

  if (route === 'POST /api/admin/promo-codes') {
    await requireAdmin(uid);
    const code = String(body.code || '').trim().toUpperCase();
    const reward = Number(body.rewardCoins), maxUses = Number(body.maxUses);
    const expiresAt = body.expiresAt ? new Date(String(body.expiresAt)) : null;
    if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !Number.isSafeInteger(reward) || reward < 1 || reward > 1000000 ||
        !Number.isSafeInteger(maxUses) || maxUses < 1 || maxUses > 1000000 ||
        (expiresAt && !Number.isFinite(expiresAt.getTime()))) throw new svc.ApiError(400,'bad_promo_code_input');
    const r = await pool.query("INSERT INTO promo_codes(code,reward_coins,max_uses,expires_at,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(code) DO NOTHING RETURNING id,code,reward_coins,max_uses,used_count,expires_at,active,created_at",
      [code,reward,maxUses,expiresAt,uid]);
    if (!r.rowCount) throw new svc.ApiError(409,'promo_code_exists');
    await notifyPromoCreated(Number(r.rows[0].id));
    return send(res,201,{code:r.rows[0]});
  }

  if (req.method === 'DELETE' && url.pathname === '/api/admin/promo-codes') {
    await requireAdmin(uid);
    const id = Number(url.searchParams.get('id'));
    if (!Number.isSafeInteger(id) || id <= 0) throw new svc.ApiError(400, 'bad_promo_code_id');
    await notifyPromoUpdated(id,'disabled');
    const r = await pool.query('DELETE FROM promo_codes WHERE id=$1 RETURNING id,code', [id]);
    if (!r.rowCount) throw new svc.ApiError(404, 'promo_code_not_found');
    return send(res, 200, { ok:true, deleted:r.rows[0] });
  }

  if (route === 'POST /api/admin/promo-codes/toggle') {
    await requireAdmin(uid);
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id <= 0 || typeof body.active !== 'boolean') throw new svc.ApiError(400,'bad_input');
    const r = await pool.query("UPDATE promo_codes SET active=$2 WHERE id=$1 RETURNING id,active",[id,body.active]);
    if (!r.rowCount) throw new svc.ApiError(404,'promo_code_not_found');
    await notifyPromoUpdated(id);
    return send(res,200,{ok:true});
  }

  if (route === 'GET /api/admin') {
    await requireAdmin(uid);
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
    const pattern = '%' + q + '%';
    const [counts, users, actions, promos, event] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS players, COALESCE(SUM(s.hits),0)::bigint AS hits,
        COALESCE(SUM(s.misses),0)::bigint AS misses, COALESCE(SUM(s.coins),0)::bigint AS coins,
        COUNT(*) FILTER (WHERE u.last_seen_at > now() - interval '5 minutes')::int AS active_players,
        COUNT(*) FILTER (WHERE u.created_at >= date_trunc('day', now()))::int AS new_today,
        COALESCE(SUM(s.play_time_ms + COALESCE(active.ms,0)),0)::bigint AS play_time_ms,
        (SELECT COUNT(*)::int FROM rounds WHERE status='active' AND last_activity_at > now() - interval '10 minutes') AS active_sessions,
        (SELECT COUNT(*)::int FROM achievements)::int AS achievements_unlocked
        FROM users u LEFT JOIN user_stats s ON s.user_id=u.id
        LEFT JOIN LATERAL (SELECT COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.paused_at,r.last_activity_at)-r.started_at))*1000-r.paused_total_ms)),0)::bigint AS ms
          FROM rounds r WHERE r.user_id=u.id AND r.status='active') active ON TRUE`),
      pool.query(`SELECT u.id, u.telegram_id::text AS telegram_id, u.public_id, u.first_name, u.last_name, u.username, u.is_tester,
        u.created_at, u.last_seen_at, s.coins, s.hits, s.misses, s.best_streak, s.rounds_played,
        s.play_time_ms + COALESCE(active.ms,0) AS play_time_ms,
        (SELECT COUNT(*)::int FROM achievements a WHERE a.user_id=u.id) AS achievements
        FROM users u JOIN user_stats s ON s.user_id=u.id
        LEFT JOIN LATERAL (SELECT COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(r.paused_at,r.last_activity_at)-r.started_at))*1000-r.paused_total_ms)),0)::bigint AS ms
          FROM rounds r WHERE r.user_id=u.id AND r.status='active') active ON TRUE
        WHERE $1 = '' OR u.first_name ILIKE $2 OR COALESCE(u.last_name,'') ILIKE $2
          OR COALESCE(u.username,'') ILIKE $2 OR u.telegram_id::text ILIKE $2
          OR u.public_id ILIKE $2 OR u.id::text ILIKE $2
        ORDER BY u.last_seen_at DESC LIMIT 100`, [q, pattern]),
      pool.query(`SELECT a.id, a.action, a.delta, a.balance_after, a.created_at,
        admin.first_name AS admin_name, target.first_name AS target_name, target.username AS target_username
        FROM admin_actions a JOIN users admin ON admin.id=a.admin_user_id
        JOIN users target ON target.id=a.target_user_id ORDER BY a.created_at DESC LIMIT 20`),
      pool.query(`SELECT p.id,p.platform,p.url,p.claimed_views,p.created_at,u.id AS user_id,
        u.first_name,u.username,u.public_id FROM promo_submissions p JOIN users u ON u.id=p.user_id
        WHERE p.status='pending' ORDER BY p.created_at ASC LIMIT 100`),
      pool.query("SELECT event_key,starts_at,ends_at,GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (ends_at-now()))))::int AS remaining_seconds FROM admin_events WHERE id=1 AND ends_at>now()"),
    ]);
    return send(res, 200, { stats: counts.rows[0], users: users.rows, actions: actions.rows, promos: promos.rows, event: event.rows[0] || null });
  }

  if (route === 'POST /api/admin/promo/review') {
    await requireAdmin(uid);
    const submissionId = Number(body.submissionId);
    const verifiedViews = Number(body.verifiedViews);
    const approve = body.approve === true;
    if (!Number.isSafeInteger(submissionId) || submissionId <= 0 ||
        !Number.isSafeInteger(verifiedViews) || verifiedViews < 1000 || verifiedViews > 100000000)
      throw new svc.ApiError(400, 'bad_input');
    const result = await tx(async (c) => {
      const row = await c.query("SELECT id,user_id,status FROM promo_submissions WHERE id=$1 FOR UPDATE", [submissionId]);
      if (!row.rowCount || row.rows[0].status !== 'pending') throw new svc.ApiError(409, 'already_reviewed');
      const reward = approve ? Math.floor(verifiedViews / 1000) * 100 : 0;
      await c.query("UPDATE promo_submissions SET status=$2,verified_views=$3,reward_coins=$4,reviewed_at=now() WHERE id=$1",
        [submissionId, approve ? 'approved' : 'rejected', approve ? verifiedViews : 0, reward]);
      if (reward > 0) {
        const wallet = await c.query("UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 RETURNING coins", [row.rows[0].user_id,reward]);
        await c.query("INSERT INTO admin_actions (admin_user_id,target_user_id,action,delta,balance_after) VALUES ($1,$2,'promo_reward',$3,$4)",
          [uid,row.rows[0].user_id,reward,wallet.rows[0].coins]);
      }
      return { ok:true,reward,userId:Number(row.rows[0].user_id) };
    });
    await notifyAdResult(result.userId,approve,approve?verifiedViews:0,result.reward);
    return send(res, 200, {ok:true,reward:result.reward});
  }


  if (route === 'POST /api/admin/title/tester') {
    await requireAdmin(uid);
    const targetId=Number(body.userId), enabled=body.enabled===true;
    if(!Number.isSafeInteger(targetId)||targetId<=0) throw new svc.ApiError(400,'bad_input');
    const changed=await pool.query('UPDATE users SET is_tester=$2, selected_title=CASE WHEN $2 THEN COALESCE(selected_title,\'tester\') WHEN selected_title=\'tester\' THEN NULL ELSE selected_title END WHERE id=$1 RETURNING id,is_tester',[targetId,enabled]);
    if(!changed.rowCount) throw new svc.ApiError(404,'player_not_found');
    return send(res,200,{ok:true,isTester:changed.rows[0].is_tester});
  }

  if (route === 'POST /api/admin/coins') {
    await requireAdmin(uid);
    if (!rateLimit('admin:' + uid, 2, 8)) throw new svc.ApiError(429, 'rate_limited');
    const targetId = Number(body.userId), delta = Number(body.delta);
    if (!Number.isSafeInteger(targetId) || targetId <= 0 || !Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 1000000)
      throw new svc.ApiError(400, 'bad_input');
    const changed = await pool.query(
      'UPDATE user_stats SET coins = coins + $2, updated_at=now() WHERE user_id=$1 AND coins + $2 >= 0 RETURNING coins',
      [targetId, delta]);
    if (!changed.rowCount) throw new svc.ApiError(404, 'player_not_found_or_insufficient_balance');
    await pool.query(
      'INSERT INTO admin_actions (admin_user_id,target_user_id,action,delta,balance_after) VALUES ($1,$2,$3,$4,$5)',
      [uid, targetId, delta > 0 ? 'coins_add' : 'coins_remove', delta, changed.rows[0].coins]);
    return send(res, 200, { ok: true, coins: changed.rows[0].coins });
  }

  if (route === 'GET /api/daily-bonus') {
    const r = await pool.query("SELECT last_claimed_at,streak_days FROM daily_bonus_claims WHERE user_id=$1", [uid]);
    const last = r.rows[0]?.last_claimed_at ? new Date(r.rows[0].last_claimed_at) : null;
    const next = last ? new Date(last.getTime() + 24 * 60 * 60 * 1000) : null;
    const gap = last ? Date.now() - last.getTime() : Number.POSITIVE_INFINITY;
    const streak = gap <= 48*60*60*1000 ? Number(r.rows[0]?.streak_days||0) : 0;
    const nextStreak = Math.min(7, streak + 1);
    const reward = 100 + (nextStreak-1)*50;
    return send(res, 200, { reward, streakDays:streak, nextStreak, canClaim:!next || next.getTime() <= Date.now(), lastClaimedAt:last?.toISOString() || null, nextClaimAt:next?.toISOString() || null });
  }

  if (route === 'POST /api/daily-bonus/claim') {
    const result = await tx(async (db) => {
      await db.query("SELECT user_id FROM user_stats WHERE user_id=$1 FOR UPDATE", [uid]);
      const previous = await db.query("SELECT last_claimed_at,streak_days FROM daily_bonus_claims WHERE user_id=$1 FOR UPDATE", [uid]);
      const last = previous.rows[0]?.last_claimed_at ? new Date(previous.rows[0].last_claimed_at) : null;
      const now = Date.now();
      if (last && last.getTime() + 24 * 60 * 60 * 1000 > now) throw new svc.ApiError(409, 'daily_bonus_cooldown');
      const continued = !!last && now-last.getTime() <= 48*60*60*1000;
      const streak = continued ? Math.min(7,Number(previous.rows[0].streak_days||0)+1) : 1;
      const reward = 100 + (streak-1)*50;
      await db.query("INSERT INTO daily_bonus_claims(user_id,last_claimed_at,streak_days) VALUES($1,now(),$2) ON CONFLICT(user_id) DO UPDATE SET last_claimed_at=now(),streak_days=$2", [uid,streak]);
      const wallet = await db.query("UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 RETURNING coins", [uid,reward]);
      return { reward, streakDays:streak, coins:Number(wallet.rows[0].coins), nextClaimAt:new Date(now + 24*60*60*1000).toISOString() };
    });
    return send(res, 200, result);
  }

  if (route === 'GET /api/daily-quests') {
    const today = await pool.query("SELECT COUNT(*) FILTER(WHERE hit)::int hits,COUNT(*)::int strikes FROM strikes s JOIN rounds r ON r.id=s.round_id WHERE r.user_id=$1 AND s.created_at>=date_trunc('day',now())", [uid]);
    const claims = await pool.query("SELECT quest_code FROM daily_quest_claims WHERE user_id=$1 AND quest_date=CURRENT_DATE", [uid]);
    const claimed = new Set(claims.rows.map((x:any)=>x.quest_code));
    const hits=Number(today.rows[0]?.hits||0), strikes=Number(today.rows[0]?.strikes||0);
    const quests=[{code:'hits20',title:'Сделать 20 попаданий',progress:hits,goal:20,reward:150},{code:'hits50',title:'Сделать 50 попаданий',progress:hits,goal:50,reward:300},{code:'strikes50',title:'Совершить 50 бросков',progress:strikes,goal:50,reward:200}];
    return send(res,200,{quests:quests.map(q=>({...q,claimed:claimed.has(q.code),completed:q.progress>=q.goal}))});
  }

  if (route === 'POST /api/daily-quests/claim') {
    const code=String(body.code||'');
    const defs:any={hits20:{title:'20 попаданий',goal:20,reward:150,metric:'hits'},hits50:{title:'50 попаданий',goal:50,reward:300,metric:'hits'},strikes50:{title:'50 бросков',goal:50,reward:200,metric:'strikes'}};
    const q=defs[code]; if(!q) throw new svc.ApiError(400,'bad_quest');
    const result=await tx(async db=>{
      const stats=await db.query("SELECT COUNT(*) FILTER(WHERE s.hit)::int hits,COUNT(*)::int strikes FROM strikes s JOIN rounds r ON r.id=s.round_id WHERE r.user_id=$1 AND s.created_at>=date_trunc('day',now())",[uid]);
      if(Number(stats.rows[0][q.metric])<q.goal) throw new svc.ApiError(409,'quest_incomplete');
      const claim=await db.query("INSERT INTO daily_quest_claims(user_id,quest_date,quest_code,reward_coins) VALUES($1,CURRENT_DATE,$2,$3) ON CONFLICT DO NOTHING RETURNING reward_coins",[uid,code,q.reward]);
      if(!claim.rowCount) throw new svc.ApiError(409,'quest_claimed');
      const wallet=await db.query("UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 RETURNING coins",[uid,q.reward]);
      return {reward:q.reward,coins:Number(wallet.rows[0].coins)};
    });
    return send(res,200,result);
  }

  if (route === 'GET /api/referral') {
    const r=await pool.query("SELECT referral_code FROM users WHERE id=$1",[uid]);
    const count=await pool.query("SELECT COUNT(*)::int n FROM referrals WHERE inviter_id=$1 AND reward_paid=true",[uid]);
    return send(res,200,{code:r.rows[0].referral_code,invited:Number(count.rows[0].n),reward:2500});
  }

  if (route === 'POST /api/referral/apply') {
    const code=String(body.code||'').trim().toUpperCase();
    if(!/^[A-Z0-9]{6,12}$/.test(code)) throw new svc.ApiError(400,'bad_referral_code');
    const result=await tx(async db=>{
      const inviter=await db.query("SELECT id FROM users WHERE referral_code=$1",[code]);
      if(!inviter.rowCount) throw new svc.ApiError(404,'referral_not_found');
      const inviterId=Number(inviter.rows[0].id);
      if(inviterId===uid) throw new svc.ApiError(400,'referral_self');
      const inserted=await db.query("INSERT INTO referrals(inviter_id,invited_id) VALUES($1,$2) ON CONFLICT(invited_id) DO NOTHING RETURNING id",[inviterId,uid]);
      if(!inserted.rowCount) throw new svc.ApiError(409,'referral_used');
      const invited=await db.query("UPDATE user_stats SET coins=coins+1000,updated_at=now() WHERE user_id=$1 RETURNING coins",[uid]);
      await db.query("UPDATE user_stats SET coins=coins+2500,updated_at=now() WHERE user_id=$1",[inviterId]);
      await db.query("UPDATE referrals SET reward_paid=true WHERE id=$1",[inserted.rows[0].id]);
      return {ok:true,coins:Number(invited.rows[0].coins)};
    });
    return send(res,200,result);
  }

  if (route === 'POST /api/promo/redeem') {
    const code = String(body.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw new svc.ApiError(400,'promo_code_invalid');
    const result = await tx(async (db) => {
      const found = await db.query("SELECT id,reward_coins,max_uses,used_count,active,expires_at FROM promo_codes WHERE code=$1 FOR UPDATE",[code]);
      if (!found.rowCount || !found.rows[0].active || (found.rows[0].expires_at && new Date(found.rows[0].expires_at).getTime() <= Date.now()))
        throw new svc.ApiError(404,'promo_code_invalid');
      const promo = found.rows[0];
      if (Number(promo.used_count) >= Number(promo.max_uses)) throw new svc.ApiError(409,'promo_code_exhausted');
      const previous = await db.query("SELECT 1 FROM promo_code_redemptions WHERE promo_code_id=$1 AND user_id=$2",[promo.id,uid]);
      if (previous.rowCount) throw new svc.ApiError(409,'promo_code_used');
      await db.query("INSERT INTO promo_code_redemptions(promo_code_id,user_id,reward_coins) VALUES($1,$2,$3)",[promo.id,uid,promo.reward_coins]);
      await db.query("UPDATE promo_codes SET used_count=used_count+1 WHERE id=$1",[promo.id]);
      const wallet = await db.query("UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 RETURNING coins",[uid,promo.reward_coins]);
      if (!wallet.rowCount) throw new svc.ApiError(404,'user_not_found');
      return {reward:Number(promo.reward_coins),coins:Number(wallet.rows[0].coins),promoId:Number(promo.id)};
    });
    await notifyPromoUpdated(result.promoId);
    return send(res,200,result);
  }

  switch (route) {

    case 'GET /api/promo/me': {
      const r = await pool.query("SELECT id,platform,url,claimed_views,verified_views,reward_coins,status,review_note,created_at,reviewed_at FROM promo_submissions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[uid]);
      return send(res,200,{ submissions:r.rows });
    }
    case 'POST /api/promo/submit': {
      const platform = String(body.platform || '');
      const urlText = String(body.url || '').trim();
      const claimedViews = Number(body.claimedViews || 0);
      if (!['tiktok','youtube','telegram','instagram','facebook','x'].includes(platform) ||
          !Number.isSafeInteger(claimedViews) || claimedViews < 1000 || claimedViews > 100000000 ||
          urlText.length > 500 || !/^https:\/\/(?:www\.|m\.)?(?:tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com|youtube\.com|youtu\.be|t\.me|telegram\.me|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com)\//i.test(urlText))
        throw new svc.ApiError(400,'bad_promo_submission');
      const duplicate = await pool.query("SELECT 1 FROM promo_submissions WHERE url=$1 AND status<>'rejected' LIMIT 1",[urlText]);
      if (duplicate.rowCount) throw new svc.ApiError(409,'promo_duplicate');
      const pending = await pool.query("SELECT COUNT(*)::int AS n FROM promo_submissions WHERE user_id=$1 AND status='pending'",[uid]);
      if (Number(pending.rows[0].n) >= 5) throw new svc.ApiError(429,'promo_pending_limit');
      const inserted = await pool.query("INSERT INTO promo_submissions(user_id,platform,url,claimed_views) VALUES($1,$2,$3,$4) RETURNING id,platform,url,claimed_views,verified_views,reward_coins,status,created_at",
        [uid,platform,urlText,claimedViews]);
      await notifyAdSubmission(Number(inserted.rows[0].id));
      return send(res,201,{ submission:inserted.rows[0] });
    }
    case 'GET /api/me': return send(res, 200, await svc.getProfile(uid));
    case 'POST /api/shop/buy': return send(res, 200, await svc.buyCosmetic(uid, String(body.itemId || '')));
    case 'POST /api/shop/equip': return send(res, 200, await svc.equipCosmetic(uid, String(body.itemId || '')));
    // Anti-cheat: throttle game actions independently from general API traffic.
    // Legitimate expert throws need roughly 0.7s between strikes; this leaves a safe margin.
    case 'POST /api/round/start':
      if (!rateLimit('round-start:' + uid, 0.2, 2)) throw new svc.ApiError(429, 'round_start_rate_limited');
      return send(res, 200, await svc.startRound(uid, body.difficulty));
    case 'POST /api/round/strike':
      if (!rateLimit('round-strike:' + uid, 2, 5)) throw new svc.ApiError(429, 'strike_rate_limited');
      return send(res, 200, await svc.strike(uid, body));
    case 'POST /api/round/heartbeat':
      if (!rateLimit('round-heartbeat:' + uid, 0.5, 4)) throw new svc.ApiError(429, 'heartbeat_rate_limited');
      return send(res, 200, await svc.heartbeatRound(uid, String(body.roundId || '')));
    case 'POST /api/round/pause':
    case 'POST /api/round/resume':
      if (!rateLimit('round-pause:' + uid, 0.5, 4)) throw new svc.ApiError(429, 'pause_rate_limited');
      return send(res, 200, await svc.setPaused(uid, body.roundId, route.endsWith('/pause')));
    case 'POST /api/round/finish':
      if (!rateLimit('round-finish:' + uid, 0.5, 3)) throw new svc.ApiError(429, 'finish_rate_limited');
      return send(res, 200, await svc.finishRound(uid, body.roundId));
  }
  throw new svc.ApiError(404, 'not_found');
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  let rel = decodeURIComponent(url.pathname);
  if (rel.includes('\0')) { res.writeHead(400); return res.end(); }
  let file = path.join(config.publicDir, path.normalize(rel));
  if (!file.startsWith(config.publicDir)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(config.publicDir, 'index.html'); // SPA fallback
  const ext = path.extname(file);
  const immutable = /\.(js|css|woff2|png|svg|webp)$/.test(file) && /-[A-Z0-9]{8}\./.test(path.basename(file));
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...SECURITY_HEADERS,
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, url);
  } catch (e: any) {
    if (e instanceof svc.ApiError) return send(res, e.status, { error: e.code, ...e.extra });
    if (e instanceof AuthError) return send(res, 401, { error: e.message });
    console.error('[error]', req.method, url.pathname, e);
    if (!res.headersSent) send(res, 500, { error: 'internal' });
  }
});

async function main() {
  assertConfig();
  await migrate();
  server.listen(config.port, () => console.log(`Shovel Challenge listening on :${config.port}`));
  startBot();
  const timer = setInterval(() => svc.sweepStaleRounds().catch((e) => console.error('[sweep]', e)), 60_000);
  timer.unref();
  const stop = () => { server.close(); pool.end().finally(() => process.exit(0)); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
main().catch((e) => { console.error(e); process.exit(1); });
