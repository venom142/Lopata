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


// Telegram channel promo posts. The bot must be an admin with post/edit permissions.
const PROMO_CHANNEL = process.env.PROMO_CHANNEL_ID || '@Lopata_Challenge_top';
function promoPostText(p:any, forcedStatus?:string) {
  const ended = forcedStatus === 'disabled' || !p.active || Number(p.used_count) >= Number(p.max_uses) ||
    (p.expires_at && new Date(p.expires_at).getTime() <= Date.now());
  const progress = Math.max(0,Math.min(100,Math.floor(Number(p.used_count)/Math.max(1,Number(p.max_uses))*100)));
  const bar = '🟩'.repeat(Math.round(progress/10)) + '⬜'.repeat(10-Math.round(progress/10));
  return '🪏 <b>LOPATA CHALLENGE</b>\n' +
    '━━━━━━━━━━━━━━━━━━\n\n' +
    (ended ? '🔴 <b>ПРОМОКОД ЗАВЕРШЁН</b>' : '🎁 <b>НОВЫЙ ПРОМОКОД!</b>') + '\n\n' +
    'Забирай бесплатные монеты в игре!\n\n' +
    '🎟 Промокод: <code>'+p.code+'</code>\n' +
    '🪙 Награда: <b>+'+Number(p.reward_coins).toLocaleString('ru-RU')+' монет</b>\n' +
    '👥 Активации: <b>'+Number(p.used_count)+' / '+Number(p.max_uses)+'</b>\n' +
    bar + '\n\n' +
    (ended ? 'Промокод больше нельзя активировать.' : '🟢 <b>Промокод активен!</b> Успей забрать бонус.') +
    '\n\n━━━━━━━━━━━━━━━━━━\n🔥 <b>Играй и зарабатывай!</b>\n🎮 @Lopata_Challenge_bot';
}
export async function notifyPromoCreated(promoId:number):Promise<void>{
  try {
    const r=await pool.query('SELECT id,code,reward_coins,max_uses,used_count,active,expires_at,telegram_message_id FROM promo_codes WHERE id=$1',[promoId]);
    if(!r.rowCount)return;
    const p=r.rows[0];
    const sent:any=await tg('sendMessage',{chat_id:PROMO_CHANNEL,text:promoPostText(p),parse_mode:'HTML',disable_web_page_preview:true});
    await pool.query('UPDATE promo_codes SET telegram_message_id=$2 WHERE id=$1',[promoId,sent.message_id]);
    console.log('[bot] promo channel post created',promoId,sent.message_id);
  } catch(e:any) { console.error('[bot] promo channel publish failed:',e.message); }
}
export async function notifyPromoUpdated(promoId:number, forcedStatus?:string):Promise<void>{
  try {
    const r=await pool.query('SELECT id,code,reward_coins,max_uses,used_count,active,expires_at,telegram_message_id FROM promo_codes WHERE id=$1',[promoId]);
    if(!r.rowCount || !r.rows[0].telegram_message_id)return;
    const p=r.rows[0];
    await tg('editMessageText',{chat_id:PROMO_CHANNEL,message_id:Number(p.telegram_message_id),text:promoPostText(p,forcedStatus),parse_mode:'HTML',disable_web_page_preview:true});
  } catch(e:any) { console.error('[bot] promo channel update failed:',e.message); }
}

const adminOnly = (id: unknown) => config.adminTelegramIds.includes(String(id ?? ''));
const adminMenu = {inline_keyboard:[[{text:'🟢 Кто сейчас играет',callback_data:'adm:live'}],[{text:'📊 Статистика',callback_data:'adm:stats'}],[{text:'👥 Игроки',callback_data:'adm:players'},{text:'🏷️ Титулы',callback_data:'adm:titles'}],[{text:'🛠️ Техперерыв',callback_data:'adm:maintenance'},{text:'🎟️ Промокоды',callback_data:'adm:promos'}],[{text:'🔥 События',callback_data:'adm:event'},{text:'📢 Реклама',callback_data:'adm:ads'}],[{text:'📜 История',callback_data:'adm:history'}]]};
const backMenu = {inline_keyboard:[[{text:'⬅️ В меню',callback_data:'adm:home'}]]};
async function adminSend(chat:number,text:string,markup?:unknown){return tg('sendMessage',{chat_id:chat,text,...(markup?{reply_markup:markup}:{})});}
async function adminEdit(chat:number,msg:number,text:string,markup:unknown=backMenu){return tg('editMessageText',{chat_id:chat,message_id:msg,text,reply_markup:markup});}
async function adminUid(id:string){const r=await pool.query("INSERT INTO users(telegram_id,public_id) VALUES($1,'SC-'||upper(substr(md5($2::text||clock_timestamp()::text),1,6))) ON CONFLICT(telegram_id) DO UPDATE SET last_seen_at=now() RETURNING id",[id,id]);const uid=Number(r.rows[0].id);await pool.query('INSERT INTO user_stats(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING',[uid]);return uid;}
async function adminHome(chat:number,msg?:number){const t='🛡️ LOPATA CHALLENGE\n━━━━━━━━━━━━━━━━━━\nЦЕНТР УПРАВЛЕНИЯ\n\nВыбери нужный раздел. Все инструменты доступны только администраторам.';return msg?adminEdit(chat,msg,t,adminMenu):adminSend(chat,t,adminMenu);}
async function approveAd(chat:number,sid:number,views:number,adminId:string){
  if(!Number.isSafeInteger(sid)||sid<1||!Number.isSafeInteger(views)||views<1000||views>100000000)return adminSend(chat,'⚠️ Введи целое число от 1000 до 100 000 000.');
  const aid=await adminUid(adminId);
  const r=await pool.query("UPDATE promo_submissions SET status='approved',verified_views=$2,reward_coins=FLOOR($2/1000.0)*100,reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING user_id,reward_coins,verified_views",[sid,views]);
  if(!r.rowCount)return adminSend(chat,'Заявка не найдена или уже проверена.');
  const reward=Number(r.rows[0].reward_coins),w=await pool.query('UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 RETURNING coins',[r.rows[0].user_id]);
  if(reward>0)await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'promo_reward',$3,$4)",[aid,r.rows[0].user_id,reward,w.rows[0].coins]);
  await notifyAdResult(Number(r.rows[0].user_id),true,views,reward);
  return adminSend(chat,'✅ Заявка #'+sid+' подтверждена.\nПросмотров: '+views.toLocaleString('ru-RU')+'\nНачислено: '+reward+' 🪙\nОстаток просмотров: '+(views%1000)+' (не оплачивается).');
}
async function rejectAd(chat:number,sid:number){const r=await pool.query("UPDATE promo_submissions SET status='rejected',reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING id,user_id",[sid]);if(!r.rowCount)return adminSend(chat,'Заявка не найдена или уже проверена.');await notifyAdResult(Number(r.rows[0].user_id),false,0,0);return adminSend(chat,'❌ Заявка #'+sid+' отклонена. Игроку отправлено уведомление.');}
async function adminPromoList(chat:number,msg:number,page=0){
 const size=8,offset=Math.max(0,page)*size;
 const [count,rows]=await Promise.all([pool.query('SELECT COUNT(*)::int n,COUNT(*) FILTER(WHERE active)::int active,COUNT(*) FILTER(WHERE NOT active)::int inactive FROM promo_codes'),pool.query('SELECT id,code,reward_coins,max_uses,used_count,active,expires_at,created_at FROM promo_codes ORDER BY created_at DESC LIMIT $1 OFFSET $2',[size,offset])]);
 const total=Number(count.rows[0].n),pages=Math.max(1,Math.ceil(total/size)),kb:any[][]=[[{text:'➕ Создать промокод',callback_data:'adm:promocreate'}]];
 for(const p of rows.rows)kb.push([{text:(p.active?'🟢 ':'⚪ ')+p.code+' · '+p.used_count+'/'+p.max_uses,callback_data:'adm:promodetail:'+p.id}]);
 const nav:any[]=[];if(page>0)nav.push({text:'◀️',callback_data:'adm:promos:p:'+(page-1)});nav.push({text:(page+1)+' / '+pages,callback_data:'adm:promos:p:'+page});if(page+1<pages)nav.push({text:'▶️',callback_data:'adm:promos:p:'+(page+1)});kb.push(nav);kb.push([{text:'⬅️ В меню',callback_data:'adm:home'}]);
 return adminEdit(chat,msg,'🎟️ УПРАВЛЕНИЕ ПРОМОКОДАМИ\n\nВсего: '+total+' · Активных: '+count.rows[0].active+' · Выключено: '+count.rows[0].inactive+'\nСтраница '+(page+1)+' из '+pages+'.\n\nНажми на код, чтобы открыть его настройки.',{inline_keyboard:kb});
}
async function adminCallback(q:any){const chat=q.message?.chat?.id,msg=q.message?.message_id,d=String(q.data||'');if(!chat||!msg)return;
if(d==='adm:home')return adminHome(chat,msg);
if(d==='adm:maintenance'){const r=await pool.query('SELECT enabled,message FROM maintenance_mode WHERE id=1');const x=r.rows[0]||{enabled:false,message:'Идёт техническое обслуживание. Скоро вернёмся!'};return adminEdit(chat,msg,'🛠️ ТЕХНИЧЕСКИЙ ПЕРЕРЫВ\n━━━━━━━━━━━━━━━━━━\nСтатус: '+(x.enabled?'🔴 ВКЛЮЧЁН':'🟢 ВЫКЛЮЧЕН')+'\n\nСообщение игрокам:\n'+x.message+'\n\nИгроки не смогут войти, пока перерыв включён. Администраторы сохраняют доступ.',{inline_keyboard:[[{text:x.enabled?'🟢 Выключить перерыв':'🔴 Включить перерыв',callback_data:x.enabled?'adm:maintenance:off':'adm:maintenance:on'}],[{text:'✏️ Изменить сообщение',callback_data:'adm:maintenance:text'}],[{text:'⬅️ В меню',callback_data:'adm:home'}]]});}
if(d==='adm:maintenance:on'||d==='adm:maintenance:off'){const enabled=d.endsWith(':on');await pool.query("INSERT INTO maintenance_mode(id,enabled,message,updated_at) VALUES(1,$1,'Идёт техническое обслуживание. Скоро вернёмся!',now()) ON CONFLICT(id) DO UPDATE SET enabled=$1,updated_at=now()",[enabled]);return adminCallback({...q,data:'adm:maintenance'});}
if(d==='adm:maintenance:text')return adminSend(chat,'✏️ Отправь новое сообщение, которое увидят игроки во время технического перерыва (до 4000 символов). Ответь на это сообщение.',{force_reply:true,selective:true});
if(d==='adm:titles'){const r=await pool.query("SELECT COUNT(*)::int total,COUNT(*) FILTER(WHERE is_tester)::int testers FROM users");return adminEdit(chat,msg,'🏷️ УПРАВЛЕНИЕ ТИТУЛАМИ\n\nВсего игроков: '+r.rows[0].total+'\nТестеров: '+r.rows[0].testers+'\n\nТитул ТЕСТЕР выдаётся в карточке игрока. Остальные титулы открываются автоматически за игровые достижения.',{inline_keyboard:[[{text:'👥 Найти игрока',callback_data:'adm:playersearch'}],[{text:'⬅️ В меню',callback_data:'adm:home'}]]});}
if(d.startsWith('adm:tester:')){const id=Number(d.split(':')[2]);if(!Number.isSafeInteger(id)||id<1)return adminEdit(chat,msg,'Некорректный игрок.');const r=await pool.query("UPDATE users SET is_tester=NOT is_tester,selected_title=CASE WHEN NOT is_tester THEN COALESCE(selected_title,'tester') WHEN selected_title='tester' THEN NULL ELSE selected_title END WHERE id=$1 RETURNING is_tester",[id]);if(!r.rowCount)return adminEdit(chat,msg,'Игрок не найден.');return adminCallback({...q,data:'adm:player:'+id});}
if(d==='adm:live'){
 const r=await pool.query(`
   SELECT u.id,u.telegram_id::text,u.public_id,u.first_name,u.last_name,u.username,u.last_seen_at,
          COALESCE(ps.elo,1000)::int AS elo,
          CASE
            WHEN pm.id IS NOT NULL THEN '⚔️ PVP-дуэль'
            WHEN pq.user_id IS NOT NULL THEN '🔎 Поиск PVP'
            WHEN rr.id IS NOT NULL AND rr.paused_at IS NOT NULL THEN '⏸️ Пауза'
            WHEN rr.id IS NOT NULL THEN '⛏️ Обычная игра'
            ELSE '📱 В меню игры'
          END AS activity,
          rr.difficulty,rr.hits,rr.strikes,rr.started_at
     FROM users u
     LEFT JOIN LATERAL (
       SELECT id,difficulty,hits,strikes,started_at,paused_at
         FROM rounds WHERE user_id=u.id AND status='active'
          AND (paused_at IS NOT NULL OR last_activity_at>now()-interval '45 seconds')
        ORDER BY started_at DESC LIMIT 1
     ) rr ON TRUE
     LEFT JOIN LATERAL (
       SELECT id FROM pvp_matches
        WHERE status='active' AND ends_at>now()
          AND (player1_id=u.id OR player2_id=u.id)
        ORDER BY started_at DESC LIMIT 1
     ) pm ON TRUE
     LEFT JOIN pvp_queue pq ON pq.user_id=u.id
     LEFT JOIN pvp_stats ps ON ps.user_id=u.id
    WHERE u.last_seen_at>now()-interval '20 seconds'
    ORDER BY u.last_seen_at DESC LIMIT 20
 `);
 const rows=r.rows;
 const lines=rows.map((p:any,i:number)=>{
   const name=[p.first_name,p.last_name].filter(Boolean).join(' ')|| (p.username?'@'+p.username:'Игрок');
   const handle=p.username?' (@'+p.username+')':'';
   const extra=p.activity==='⛏️ Обычная игра'||p.activity==='⏸️ Пауза'?' · '+String(p.difficulty||'').toUpperCase()+' · '+p.hits+'/'+p.strikes:'';
   return (i+1)+'. '+p.activity+'\n'+name+handle+'\n🆔 '+p.public_id+' · TG '+p.telegram_id+extra+'\n';
 });
 const text='🟢 КТО СЕЙЧАС В ИГРЕ\n━━━━━━━━━━━━━━━━━━\nОнлайн прямо сейчас: '+rows.length+'\nОкно активности: последние 20 секунд.\n\n'+(lines.join('\n')||'Сейчас активных игроков нет.')+'\n\nОбнови список кнопкой ниже.';
 return adminEdit(chat,msg,text,{inline_keyboard:[[{text:'🔄 Обновить',callback_data:'adm:live'}],[{text:'⬅️ В меню',callback_data:'adm:home'}]]});
}
if(d==='adm:stats'){const a=await pool.query("SELECT COUNT(*)::int n,COUNT(*) FILTER(WHERE last_seen_at>now()-interval '5 minutes')::int active,COUNT(*) FILTER(WHERE created_at>=date_trunc('day',now()))::int today FROM users");const b=await pool.query('SELECT COALESCE(SUM(hits),0)::bigint h,COALESCE(SUM(misses),0)::bigint m,COALESCE(SUM(coins),0)::bigint c FROM user_stats');return adminEdit(chat,msg,'📊 СТАТИСТИКА\n\nИгроков: '+a.rows[0].n+'\nАктивны за 5 минут: '+a.rows[0].active+'\nНовых сегодня: '+a.rows[0].today+'\nПопаданий: '+b.rows[0].h+'\nПромахов: '+b.rows[0].m+'\nМонет: '+b.rows[0].c);}
if(d==='adm:players')return adminEdit(chat,msg,'👥 УПРАВЛЕНИЕ ИГРОКАМИ\n\nНайди игрока по нику, Telegram ID или SC-ID. После поиска можно открыть профиль и изменить баланс кнопками.',{inline_keyboard:[[{text:'🔎 Найти игрока',callback_data:'adm:playersearch'}],[{text:'⬅️ В меню',callback_data:'adm:home'}]]});
if(d==='adm:playersearch')return adminSend(chat,'🔎 ВВЕДИ НИК, @USERNAME, TELEGRAM ID ИЛИ SC-ID. Ответь на это сообщение.',{force_reply:true,selective:true});
if(d.startsWith('adm:player:')){const id=Number(d.split(':')[2]),r=await pool.query("SELECT u.id,u.telegram_id::text,u.public_id,u.first_name,u.username,u.is_tester,u.selected_title,u.is_banned,u.ban_reason,u.created_at,u.last_seen_at,s.coins,s.hits,s.misses,s.best_streak,s.rounds_played,COALESCE(ps.elo,1000)::int elo,COALESCE(ps.peak_elo,1000)::int peak_elo,COALESCE(ps.wins,0)::int wins,COALESCE(ps.losses,0)::int losses,COALESCE(ps.draws,0)::int draws,COALESCE(ps.matches_played,0)::int matches,(SELECT COUNT(*)::int FROM achievements a WHERE a.user_id=u.id) achievements,(SELECT COUNT(*)::int FROM user_cosmetics c WHERE c.user_id=u.id) cosmetics FROM users u JOIN user_stats s ON s.user_id=u.id LEFT JOIN pvp_stats ps ON ps.user_id=u.id WHERE u.id=$1",[id]);if(!r.rowCount)return adminEdit(chat,msg,'Игрок не найден.',{inline_keyboard:[[{text:'⬅️ К игрокам',callback_data:'adm:players'}]]});const p=r.rows[0];return adminEdit(chat,msg,'👤 КАРТОЧКА ИГРОКА\n━━━━━━━━━━━━━━━━━━\n'+(p.first_name||p.username||'Игрок')+' (@'+(p.username||'нет')+')\n\n🆔 SC-ID: '+p.public_id+'\nTelegram ID: '+p.telegram_id+'\nРегистрация: '+new Date(p.created_at).toLocaleDateString('ru-RU')+'\nПоследний вход: '+new Date(p.last_seen_at).toLocaleString('ru-RU')+'\n\n🪙 Баланс: '+Number(p.coins).toLocaleString('ru-RU')+'\n🎯 Попадания: '+p.hits+' · Промахи: '+p.misses+'\n🔥 Лучшая серия: '+p.best_streak+' · Игр: '+p.rounds_played+'\n🎒 Предметов: '+p.cosmetics+' · 🏆 Достижений: '+p.achievements+'\n\n⚔️ PVP: '+p.elo+' ELO (пик '+p.peak_elo+')\nПобеды: '+p.wins+' · Поражения: '+p.losses+' · Ничьи: '+p.draws+'\nМатчей: '+p.matches+'\n\n🏷️ Тестер: '+(p.is_tester?'🧪 да':'нет')+' · Титул: '+(p.selected_title||'не выбран')+'\nСтатус: '+(p.is_banned?'🔴 ЗАБАНЕН':'🟢 Активен')+(p.is_banned?'\nПричина: '+(p.ban_reason||'не указана'):'') ,{inline_keyboard:[[{text:'+100 🪙',callback_data:'adm:coin:'+id+':100'},{text:'+500 🪙',callback_data:'adm:coin:'+id+':500'}],[{text:'+1000 🪙',callback_data:'adm:coin:'+id+':1000'},{text:'−100 🪙',callback_data:'adm:coin:'+id+':-100'}],[{text:'✏️ Установить баланс',callback_data:'adm:coinsset:'+id}],[{text:'⚔️ ELO −100',callback_data:'adm:elo:'+id+':-100'},{text:'ELO +100',callback_data:'adm:elo:'+id+':100'}],[{text:'✏️ Установить ELO',callback_data:'adm:eloset:'+id}],[{text:p.is_tester?'🧪 Снять ТЕСТЕРА':'🧪 Выдать ТЕСТЕРА',callback_data:'adm:tester:'+id}],[{text:'🧹 Сбросить обычную статистику',callback_data:'adm:resetclassicconfirm:'+id}],[{text:'⚔️ Сбросить PVP',callback_data:'adm:resetpvpconfirm:'+id}],[{text:p.is_banned?'🔓 Разбанить':'🔨 Забанить игрока',callback_data:p.is_banned?'adm:unban:'+id:'adm:banreason:'+id}],[{text:'🔎 Другой игрок',callback_data:'adm:playersearch'}],[{text:'⬅️ К игрокам',callback_data:'adm:players'}]]});}if(d.startsWith('adm:coinsset:')){const id=Number(d.split(':')[2]);return adminSend(chat,'✏️ УСТАНОВКА БАЛАНСА ДЛЯ ИГРОКА #'+id+'\nОтправь новое количество монет (0–2 000 000 000). Ответь на это сообщение.',{force_reply:true,selective:true});}
if(d.startsWith('adm:eloset:')){const id=Number(d.split(':')[2]);return adminSend(chat,'✏️ УСТАНОВКА ELO ДЛЯ ИГРОКА #'+id+'\nОтправь новое значение ELO (0–10000). Ответь на это сообщение.',{force_reply:true,selective:true});}
if(d.startsWith('adm:banreason:')){const id=Number(d.split(':')[2]);return adminSend(chat,'🔨 ПРИЧИНА БАНА ДЛЯ ИГРОКА #'+id+'\nОтправь причину (до 200 символов). Ответь на это сообщение.',{force_reply:true,selective:true});}
if(d.startsWith('adm:elo:')){const a=d.split(':'),id=Number(a[2]),delta=Number(a[3]);if(!Number.isSafeInteger(id)||id<1||![-100,100].includes(delta))return adminEdit(chat,msg,'Некорректное изменение ELO.');await pool.query("INSERT INTO pvp_stats(user_id,elo,peak_elo) VALUES($1,GREATEST(0,1000+$2),GREATEST(1000,1000+$2)) ON CONFLICT(user_id) DO UPDATE SET elo=GREATEST(0,pvp_stats.elo+$2),peak_elo=GREATEST(pvp_stats.peak_elo,GREATEST(0,pvp_stats.elo+$2)),updated_at=now()",[id,delta]);return adminCallback({...q,data:'adm:player:'+id});}
if(d.startsWith('adm:resetclassicconfirm:')){const id=Number(d.split(':')[2]);return adminEdit(chat,msg,'⚠️ СБРОС ОБЫЧНОЙ СТАТИСТИКИ\nПопадания, промахи, серии, число игр и время игры станут нулевыми. Монеты, предметы и достижения сохранятся.',{inline_keyboard:[[{text:'🧹 Да, сбросить',callback_data:'adm:resetclassic:'+id},{text:'Отмена',callback_data:'adm:player:'+id}]]});}
if(d.startsWith('adm:resetclassic:')){const id=Number(d.split(':')[2]);const r=await pool.query('UPDATE user_stats SET hits=0,misses=0,best_streak=0,rounds_played=0,play_time_ms=0,updated_at=now() WHERE user_id=$1 RETURNING coins',[id]);if(!r.rowCount)return adminEdit(chat,msg,'Игрок не найден.');const aid=await adminUid(String(q.from?.id||''));await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'reset_classic_stats',0,$3)",[aid,id,r.rows[0].coins]);await pool.query("UPDATE rounds SET status='finished',ended_at=now() WHERE user_id=$1 AND status='active'",[id]);return adminCallback({...q,data:'adm:player:'+id});}
if(d.startsWith('adm:resetpvpconfirm:')){const id=Number(d.split(':')[2]);return adminEdit(chat,msg,'⚠️ СБРОС PVP\nELO станет 1000, победы/поражения/ничьи/матчи и серии обнулятся. Монеты и обычная статистика не изменятся. Активный матч будет отменён.',{inline_keyboard:[[{text:'⚔️ Да, сбросить PVP',callback_data:'adm:resetpvp:'+id},{text:'Отмена',callback_data:'adm:player:'+id}]]});}
if(d.startsWith('adm:resetpvp:')){const id=Number(d.split(':')[2]);const r=await pool.query('SELECT coins FROM user_stats WHERE user_id=$1',[id]);if(!r.rowCount)return adminEdit(chat,msg,'Игрок не найден.');await pool.query("INSERT INTO pvp_stats(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING",[id]);await pool.query("UPDATE pvp_stats SET elo=1000,peak_elo=1000,wins=0,losses=0,draws=0,matches_played=0,win_streak=0,best_win_streak=0,updated_at=now() WHERE user_id=$1",[id]);await pool.query("DELETE FROM pvp_queue WHERE user_id=$1",[id]);await pool.query("UPDATE pvp_matches SET status='cancelled',finished_at=now() WHERE status='active' AND (player1_id=$1 OR player2_id=$1)",[id]);const aid=await adminUid(String(q.from?.id||''));await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'reset_pvp_stats',0,$3)",[aid,id,r.rows[0].coins]);return adminCallback({...q,data:'adm:player:'+id});}
if(d.startsWith('adm:banconfirm:')){const id=Number(d.split(':')[2]);return adminEdit(chat,msg,'⚠️ ПОДТВЕРЖДЕНИЕ БАНА\n\nИгрок не сможет войти в игру, пока ты не снимешь бан. Подтверди действие.',{inline_keyboard:[[{text:'🔨 Да, забанить',callback_data:'adm:ban:'+id},{text:'Отмена',callback_data:'adm:player:'+id}]]});}
if(d.startsWith('adm:ban:')){const id=Number(d.split(':')[2]);if(!Number.isSafeInteger(id)||id<1)return adminEdit(chat,msg,'Некорректный игрок.');const p=await pool.query('SELECT u.telegram_id::text,s.coins FROM users u JOIN user_stats s ON s.user_id=u.id WHERE u.id=$1',[id]);if(!p.rowCount)return adminEdit(chat,msg,'Игрок не найден.');await pool.query("UPDATE users SET is_banned=TRUE,ban_reason='Нарушение правил',banned_at=now() WHERE id=$1",[id]);const aid=await adminUid(String(q.from?.id||''));await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'player_ban',0,$3)",[aid,id,p.rows[0].coins]);await tg('sendMessage',{chat_id:p.rows[0].telegram_id,text:'⛔ Доступ к Лопата Challenge ограничен администрацией.'}).catch(()=>{});return adminCallback({...q,data:'adm:player:'+id});}
if(d.startsWith('adm:unban:')){const id=Number(d.split(':')[2]);const p=await pool.query('SELECT telegram_id::text FROM users WHERE id=$1',[id]);if(!p.rowCount)return adminEdit(chat,msg,'Игрок не найден.');await pool.query('UPDATE users SET is_banned=FALSE,ban_reason=NULL,banned_at=NULL WHERE id=$1',[id]);const aid=await adminUid(String(q.from?.id||''));const bal=await pool.query('SELECT coins FROM user_stats WHERE user_id=$1',[id]);await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'player_unban',0,$3)",[aid,id,bal.rows[0]?.coins||0]);await tg('sendMessage',{chat_id:p.rows[0].telegram_id,text:'✅ Доступ к Лопата Challenge восстановлен.'}).catch(()=>{});return adminCallback({...q,data:'adm:player:'+id});}
if(d.startsWith('adm:coin:')){const a=d.split(':'),id=Number(a[2]),delta=Number(a[3]);if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(delta)||![-100,100,500,1000].includes(delta))return adminEdit(chat,msg,'Некорректное изменение.');const aid=await adminUid(String(q.from?.id||''));const w=await pool.query('UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 AND coins+$2>=0 RETURNING coins',[id,delta]);if(!w.rowCount)return adminEdit(chat,msg,'Игрок не найден или недостаточно монет.');await pool.query('INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,$3,$4,$5)',[aid,id,delta>0?'coins_add':'coins_remove',delta,w.rows[0].coins]);return adminCallback({...q,data:'adm:player:'+id});}
if(d==='adm:event'){const r=await pool.query("SELECT GREATEST(0,FLOOR(EXTRACT(EPOCH FROM(ends_at-now()))))::int sec FROM admin_events WHERE id=1 AND ends_at>now()");const t=r.rowCount?'🔥 АБЬЮЗ АКТИВЕН. Осталось '+Math.floor(r.rows[0].sec/60)+' мин '+(r.rows[0].sec%60)+' сек.':'🔥 АБЬЮЗ ВЫКЛЮЧЕН.';return adminEdit(chat,msg,t+'\n/event минуты — запуск\n/stop — завершить',{inline_keyboard:[[{text:'▶️ 30 минут',callback_data:'adm:event30'},{text:'⏹ Стоп',callback_data:'adm:stop'}],[{text:'💰 x2 монеты · 30 мин',callback_data:'adm:boost30'}],[{text:'⬅️ В меню',callback_data:'adm:home'}]]});}
if(d==='adm:boost30'){await pool.query("INSERT INTO admin_events(id,event_key,starts_at,ends_at) VALUES(1,'double_coins',now(),now()+interval '30 minutes') ON CONFLICT(id) DO UPDATE SET event_key='double_coins',starts_at=now(),ends_at=now()+interval '30 minutes',updated_at=now()");return adminEdit(chat,msg,'💰 Событие x2 монеты запущено на 30 минут.',{inline_keyboard:[[{text:'⬅️ К событиям',callback_data:'adm:event'}]]});}
if(d==='adm:event30'){await pool.query("INSERT INTO admin_events(id,event_key,starts_at,ends_at) VALUES(1,'kabeljon_abuse',now(),now()+interval '30 minutes') ON CONFLICT(id) DO UPDATE SET starts_at=now(),ends_at=now()+interval '30 minutes',updated_at=now()");return adminCallback({...q,data:'adm:event'});}
if(d==='adm:stop'){await pool.query('UPDATE admin_events SET ends_at=now(),updated_at=now() WHERE id=1');return adminCallback({...q,data:'adm:event'});}
if(d==='adm:promos')return adminPromoList(chat,msg,0);
if(d.startsWith('adm:promos:p:'))return adminPromoList(chat,msg,Math.max(0,Math.min(1000,Number(d.split(':')[3])||0)));
if(d==='adm:promocreate')return adminSend(chat,'➕ СОЗДАНИЕ ПРОМОКОДА\n\nОтправь одной строкой: КОД НАГРАДА ЛИМИТ\nПример: WINTER500 500 100\n\nКод: 3–32 символа, латиница/цифры/_/-. Награда и лимит: от 1 до 1 000 000.',{force_reply:true,selective:true});
if(d.startsWith('adm:promodetail:')){const id=Number(d.split(':')[2]),r=await pool.query('SELECT id,code,reward_coins,max_uses,used_count,active,expires_at,created_at FROM promo_codes WHERE id=$1',[id]);if(!r.rowCount)return adminPromoList(chat,msg,0);const p=r.rows[0];return adminEdit(chat,msg,'🎟️ ПРОМОКОД '+p.code+'\n\nID: #'+p.id+'\nНаграда: '+Number(p.reward_coins).toLocaleString('ru-RU')+' 🪙\nИспользовано: '+p.used_count+' / '+p.max_uses+'\nСтатус: '+(p.active?'🟢 Активен':'⚪ Выключен')+'\nСоздан: '+new Date(p.created_at).toLocaleString('ru-RU')+'\nИстекает: '+(p.expires_at?new Date(p.expires_at).toLocaleString('ru-RU'):'Без срока'),{inline_keyboard:[[{text:p.active?'⏸ Выключить':'▶️ Включить',callback_data:'adm:promotoggle:'+p.id}],[{text:'🗑 Удалить',callback_data:'adm:promodelete:'+p.id}],[{text:'⬅️ К списку',callback_data:'adm:promos:p:0'}]]});}
if(d.startsWith('adm:promotoggle:')){const id=Number(d.split(':')[2]);await pool.query('UPDATE promo_codes SET active=NOT active WHERE id=$1',[id]);await notifyPromoUpdated(id);return adminCallback({...q,data:'adm:promodetail:'+id});}
if(d.startsWith('adm:promodelete:')){const id=Number(d.split(':')[2]),r=await pool.query('SELECT code FROM promo_codes WHERE id=$1',[id]);if(!r.rowCount)return adminPromoList(chat,msg,0);return adminEdit(chat,msg,'⚠️ Удалить промокод '+r.rows[0].code+'?\n\nЗаписи об активациях тоже будут удалены. Уже начисленные игрокам монеты останутся.',{inline_keyboard:[[{text:'Да, удалить',callback_data:'adm:promodeleteyes:'+id},{text:'Отмена',callback_data:'adm:promodetail:'+id}]]});}
if(d.startsWith('adm:promodeleteyes:')){const id=Number(d.split(':')[2]);await notifyPromoUpdated(id,'disabled');await pool.query('DELETE FROM promo_codes WHERE id=$1',[id]);return adminPromoList(chat,msg,0);}
if(d==='adm:ads'){const r=await pool.query("SELECT p.id,p.platform,p.url,p.claimed_views,u.first_name FROM promo_submissions p JOIN users u ON u.id=p.user_id WHERE p.status='pending' ORDER BY p.created_at LIMIT 8");const rows=r.rows.map((p:any)=>'#'+p.id+' · '+p.first_name+' · '+p.platform+' · заявлено '+p.claimed_views+'\n'+p.url);const kb=r.rows.map((p:any)=>[{text:'Заявка #'+p.id,callback_data:'adm:ad:'+p.id}]);kb.push([{text:'⬅️ В меню',callback_data:'adm:home'}]);return adminEdit(chat,msg,'📢 РЕКЛАМА\n/review ID ПРОСМОТРЫ — подтвердить\n/reject ID — отклонить\n100 монет за 1000 просмотров.\n\n'+(rows.join('\n\n')||'Заявок нет.'),{inline_keyboard:kb});}
if(d.startsWith('adm:ad:')){const r=await pool.query("SELECT id,platform,url,claimed_views FROM promo_submissions WHERE id=$1 AND status='pending'",[Number(d.split(':')[2])]);if(!r.rowCount)return adminEdit(chat,msg,'Заявка уже проверена или не найдена.');const p=r.rows[0];return adminEdit(chat,msg,'📢 ЗАЯВКА #'+p.id+'\n'+p.platform+' · заявлено '+p.claimed_views+' просмотров\n'+p.url+'\n\nВыбери подтверждённые просмотры:',{inline_keyboard:[[{text:'✅ 1 000',callback_data:'adrev:approve:'+p.id+':1000'},{text:'✅ 2 000',callback_data:'adrev:approve:'+p.id+':2000'}],[{text:'✅ 5 000',callback_data:'adrev:approve:'+p.id+':5000'},{text:'✅ 10 000',callback_data:'adrev:approve:'+p.id+':10000'}],[{text:'✏️ Ввести точное число',callback_data:'adrev:custom:'+p.id}],[{text:'❌ Отклонить',callback_data:'adrev:reject:'+p.id}],[{text:'⬅️ К заявкам',callback_data:'adm:ads'}]]});}
if(d.startsWith('adrev:approve:')){const a=d.split(':');return approveAd(chat,Number(a[2]),Number(a[3]),String(q.from?.id||''));}
if(d.startsWith('adrev:reject:'))return rejectAd(chat,Number(d.split(':')[2]));
if(d.startsWith('adrev:custom:')){const sid=Number(d.split(':')[2]);return adminSend(chat,'✏️ Введите точное количество просмотров для заявки #'+sid+'. Минимум 1000. Ответьте числом на это сообщение.',{force_reply:true,selective:true});}
if(d==='adm:history'){const r=await pool.query('SELECT a.delta,a.balance_after,u.first_name FROM admin_actions a JOIN users u ON u.id=a.target_user_id ORDER BY a.created_at DESC LIMIT 15');return adminEdit(chat,msg,'📜 ИСТОРИЯ\n\n'+(r.rows.map((x:any)=>(x.delta>0?'+':'')+x.delta+' 🪙 · '+x.first_name+' · баланс '+x.balance_after).join('\n')||'Пока пусто.'));}
}
async function handlePromoCreateReply(m:any){
 const match=String(m.text||'').trim().match(/^([A-Z0-9_-]{3,32})\s+(\d+)\s+(\d+)$/i);
 if(!match)return adminSend(m.chat.id,'⚠️ Формат неверный. Отправь: КОД НАГРАДА ЛИМИТ\nНапример: WINTER500 500 100');
 const code=match[1].toUpperCase(),reward=Number(match[2]),max=Number(match[3]);
 if(!Number.isSafeInteger(reward)||reward<1||reward>1000000||!Number.isSafeInteger(max)||max<1||max>1000000)return adminSend(m.chat.id,'⚠️ Награда и лимит должны быть от 1 до 1 000 000.');
 const aid=await adminUid(String(m.from?.id||'')),r=await pool.query('INSERT INTO promo_codes(code,reward_coins,max_uses,created_by) VALUES($1,$2,$3,$4) ON CONFLICT(code) DO NOTHING RETURNING id',[code,reward,max,aid]);
 if(!r.rowCount)return adminSend(m.chat.id,'⚠️ Промокод '+code+' уже существует.');
 await notifyPromoCreated(Number(r.rows[0].id));
 return adminSend(m.chat.id,'✅ ПРОМОКОД СОЗДАН\n\n'+code+'\nНаграда: '+reward.toLocaleString('ru-RU')+' 🪙\nЛимит: '+max.toLocaleString('ru-RU'),{inline_keyboard:[[{text:'🎟️ К списку промокодов',callback_data:'adm:promos'}]]});
}
async function adminCommand(m:any){const chat=m.chat.id,id=String(m.from?.id??''),s=String(m.text||'').trim();if(!adminOnly(id))return;try{const aid=await adminUid(id);let z:RegExpMatchArray|null;
if((z=s.match(/^\/find(?:@\w+)?\s+(.+)$/i))){const q=z[1].trim().slice(0,80),like='%'+q+'%';const r=await pool.query("SELECT u.id,u.telegram_id::text,u.public_id,u.first_name,u.username,s.coins,s.hits,s.misses FROM users u JOIN user_stats s ON s.user_id=u.id WHERE u.first_name ILIKE $1 OR COALESCE(u.username,'') ILIKE $1 OR u.telegram_id::text ILIKE $1 OR u.public_id ILIKE $1 OR u.id::text=$2 ORDER BY u.last_seen_at DESC LIMIT 8",[like,q]);if(!r.rowCount)return adminSend(chat,'Игрок не найден.');for(const p of r.rows)await adminSend(chat,'👤 '+(p.first_name||p.username||'Игрок')+'\nSC-ID: '+p.public_id+'\nВнутренний ID: '+p.id+'\nTelegram: '+p.telegram_id+'\nБаланс: '+p.coins+' 🪙\nПопадания: '+p.hits+' · Промахи: '+p.misses+'\n/add '+p.id+' 500 или /remove '+p.id+' 500');return;}
if((z=s.match(/^\/(add|remove)(?:@\w+)?\s+(\d+)\s+(\d+)$/i))){const uid=Number(z[2]),n=Number(z[3]),delta=(z[1].toLowerCase()==='add'?1:-1)*n;if(!Number.isSafeInteger(uid)||uid<1||!Number.isSafeInteger(n)||n<1||n>1000000)return adminSend(chat,'Сумма: 1–1 000 000.');const r=await pool.query('UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 AND coins+$2>=0 RETURNING coins',[uid,delta]);if(!r.rowCount)return adminSend(chat,'Игрок не найден или недостаточно монет.');await pool.query('INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,$3,$4,$5)',[aid,uid,delta>0?'coins_add':'coins_remove',delta,r.rows[0].coins]);return adminSend(chat,'✅ Баланс изменён: '+delta+' 🪙\nНовый баланс: '+r.rows[0].coins);}
if((z=s.match(/^\/boost(?:@\w+)?\s+(\d+)$/i))){const n=Number(z[1]);if(!Number.isSafeInteger(n)||n<1||n>1440)return adminSend(chat,'Длительность: 1–1440 минут.');await pool.query("INSERT INTO admin_events(id,event_key,starts_at,ends_at) VALUES(1,'double_coins',now(),now()+($1::text||' minutes')::interval) ON CONFLICT(id) DO UPDATE SET event_key='double_coins',starts_at=now(),ends_at=now()+($1::text||' minutes')::interval,updated_at=now()",[String(n)]);return adminSend(chat,'💰 Событие x2 монеты запущено на '+n+' минут.');}
if((z=s.match(/^\/event(?:@\w+)?\s+(\d+)$/i))){const n=Number(z[1]);if(!Number.isSafeInteger(n)||n<1||n>525600)return adminSend(chat,'Длительность: 1–525600 минут.');await pool.query("INSERT INTO admin_events(id,event_key,starts_at,ends_at) VALUES(1,'kabeljon_abuse',now(),now()+($1::text||' minutes')::interval) ON CONFLICT(id) DO UPDATE SET starts_at=now(),ends_at=now()+($1::text||' minutes')::interval,updated_at=now()",[String(n)]);return adminSend(chat,'🔥 Админ-абьюз запущен на '+n+' минут.');}
if(/^\/stop(?:@\w+)?$/i.test(s)){await pool.query('UPDATE admin_events SET ends_at=now(),updated_at=now() WHERE id=1');return adminSend(chat,'⏹ Админ-абьюз завершён.');}
if((z=s.match(/^\/promo(?:@\w+)?\s+([A-Z0-9_-]{3,32})\s+(\d+)\s+(\d+)$/i))){const code=z[1].toUpperCase(),reward=Number(z[2]),max=Number(z[3]);if(!Number.isSafeInteger(reward)||reward<1||reward>1000000||!Number.isSafeInteger(max)||max<1||max>1000000)return adminSend(chat,'Награда и лимит: 1–1 000 000.');const r=await pool.query('INSERT INTO promo_codes(code,reward_coins,max_uses,created_by) VALUES($1,$2,$3,$4) ON CONFLICT(code) DO NOTHING RETURNING id',[code,reward,max,aid]);if(!r.rowCount)return adminSend(chat,'Такой код уже существует.');await notifyPromoCreated(Number(r.rows[0].id));return adminSend(chat,'✅ Создан '+code+' · +'+reward+' 🪙 · лимит '+max+'\nПубликация отправлена в Telegram-канал.');}
if((z=s.match(/^\/toggle(?:@\w+)?\s+(\d+)$/i))){const r=await pool.query('UPDATE promo_codes SET active=NOT active WHERE id=$1 RETURNING code,active',[Number(z[1])]);return adminSend(chat,r.rowCount?'Промокод '+r.rows[0].code+': '+(r.rows[0].active?'включён':'выключен'):'Промокод не найден.');}
if((z=s.match(/^\/delpromo(?:@\w+)?\s+(\d+)$/i))){const r=await pool.query('DELETE FROM promo_codes WHERE id=$1 RETURNING code',[Number(z[1])]);return adminSend(chat,r.rowCount?'Удалён '+r.rows[0].code+'. Начисленные монеты не забираются.':'Промокод не найден.');}
if((z=s.match(/^\/review(?:@\w+)?\s+(\d+)\s+(\d+)$/i))){const sid=Number(z[1]),views=Number(z[2]);if(!Number.isSafeInteger(views)||views<1000||views>100000000)return adminSend(chat,'Для подтверждения нужно минимум 1000 просмотров.');const r=await pool.query("UPDATE promo_submissions SET status='approved',verified_views=$2,reward_coins=FLOOR($2/1000.0)*100,reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING user_id,reward_coins,verified_views",[sid,views]);if(!r.rowCount)return adminSend(chat,'Заявка не найдена или уже проверена.');const reward=Number(r.rows[0].reward_coins),w=await pool.query('UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1 RETURNING coins',[r.rows[0].user_id,reward]);if(reward>0)await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'promo_reward',$3,$4)",[aid,r.rows[0].user_id,reward,w.rows[0].coins]);await notifyAdResult(Number(r.rows[0].user_id),true,views,reward);return adminSend(chat,'✅ Заявка подтверждена. Игроку отправлено уведомление. Начислено '+reward+' 🪙.');}
if((z=s.match(/^\/reject(?:@\w+)?\s+(\d+)$/i))){const r=await pool.query("UPDATE promo_submissions SET status='rejected',reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING id,user_id",[Number(z[1])]);if(!r.rowCount)return adminSend(chat,'Заявка не найдена или уже проверена.');await notifyAdResult(Number(r.rows[0].user_id),false,0,0);return adminSend(chat,'Заявка отклонена. Игроку отправлено уведомление.');}
if(/^\/promolist(?:@\w+)?$/i.test(s)){const r=await pool.query('SELECT id,code,reward_coins,max_uses,used_count,active FROM promo_codes ORDER BY created_at DESC LIMIT 40');return adminSend(chat,r.rows.map((p:any)=>'#'+p.id+' '+p.code+' +'+p.reward_coins+' · '+p.used_count+'/'+p.max_uses+' · '+(p.active?'ON':'OFF')).join('\n')||'Промокодов нет.');}
}catch(e:any){console.error('[bot] admin command',e.message);return adminSend(chat,'⚠️ '+String(e.message||'Ошибка').slice(0,250));}}

export async function notifyAdSubmission(submissionId: number): Promise<void> {
  const r = await pool.query("SELECT p.id,p.platform,p.url,p.claimed_views,u.first_name,u.username FROM promo_submissions p JOIN users u ON u.id=p.user_id WHERE p.id=$1",[submissionId]);
  if (!r.rowCount) return;
  const p=r.rows[0];
  const message='📢 НОВАЯ ЗАЯВКА НА РЕКЛАМУ #'+p.id+'\n\nИгрок: '+(p.first_name||p.username||'Игрок')+'\nПлатформа: '+p.platform+'\nЗаявлено просмотров: '+p.claimed_views+'\nСсылка: '+p.url+'\n\nПроверить: /review '+p.id+' ФАКТИЧЕСКИЕ_ПРОСМОТРЫ\nОтклонить: /reject '+p.id;
  await Promise.all(config.adminTelegramIds.map(id=>tg('sendMessage',{chat_id:id,text:message,disable_web_page_preview:true}).catch(e=>console.error('[bot] ad notification',e.message))));
}
export async function createCoinPurchaseInvoice(payload: string, stars: number, coins: number): Promise<string> {
  return tg<string>('createInvoiceLink', {
    title: 'Монеты Лопата Challenge',
    description: 'Покупка ' + coins.toLocaleString('ru-RU') + ' игровых монет.',
    payload, currency: 'XTR',
    prices: [{ label: coins.toLocaleString('ru-RU') + ' игровых монет', amount: stars }],
    provider_token: '',
  });
}

async function handleCoinPurchaseUpdate(update: any): Promise<boolean> {
  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const r = await pool.query(
      `SELECT o.payload FROM coin_purchase_orders o JOIN users u ON u.id=o.user_id
       WHERE o.payload=$1 AND u.telegram_id=$2 AND o.stars=$3 AND o.status='pending'`,
      [String(q.invoice_payload || ''), String(q.from?.id || ''), Number(q.total_amount)],
    );
    const valid = !!r.rowCount && q.currency === 'XTR';
    await tg('answerPreCheckoutQuery', { pre_checkout_query_id:q.id, ok:valid,
      ...(!valid ? {error_message:'Счёт недействителен или уже использован. Создай новый.'} : {}) });
    return true;
  }
  const m=update.message, payment=m?.successful_payment;
  if(!payment)return false;
  const client=await pool.connect(); let credited=0;
  try {
    await client.query('BEGIN');
    const order=await client.query(
      `UPDATE coin_purchase_orders o SET status='paid',telegram_charge_id=$4,paid_at=now()
       FROM users u WHERE o.payload=$1 AND o.user_id=u.id AND u.telegram_id=$2
       AND o.stars=$3 AND o.status='pending' RETURNING o.user_id,o.coins`,
      [String(payment.invoice_payload||''),String(m.from?.id||''),Number(payment.total_amount),String(payment.telegram_payment_charge_id||'')]);
    if(order.rowCount){
      await client.query('UPDATE user_stats SET coins=coins+$2,updated_at=now() WHERE user_id=$1',[order.rows[0].user_id,order.rows[0].coins]);
      credited=Number(order.rows[0].coins);
    }
    await client.query('COMMIT');
  } catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;} finally{client.release();}
  if(credited>0){
    await tg('sendMessage',{chat_id:m.chat.id,text:'✅ ПОКУПКА УСПЕШНА!\\n\\n+'+credited.toLocaleString('ru-RU')+' 🪙 начислено на твой игровой баланс.\\nЗаходи в Лопата Challenge и проверь кошелёк!'}).catch(e=>console.error('[coin-shop] confirmation failed:',e.message));
    console.log('[coin-shop] coins credited:',credited,'for Telegram user',m.from?.id);
  } else console.error('[coin-shop] payment did not match a pending order or was already processed:',payment.invoice_payload);
  return true;
}

export async function notifyAdResult(userId:number, approved:boolean, views:number, reward:number):Promise<void>{
  const r=await pool.query('SELECT telegram_id::text FROM users WHERE id=$1',[userId]);
  if(!r.rowCount)return;
  const message=approved?'✅ Твоя рекламная заявка проверена!\nПодтверждено просмотров: '+views+'\nНачислено: +'+reward+' 🪙':'❌ Твоя рекламная заявка отклонена. Проверь ссылку и правила рекламы.';
  await tg('sendMessage',{chat_id:r.rows[0].telegram_id,text:message}).catch(e=>console.error('[bot] player ad notification',e.message));
}
async function handleUpdate(u: any, url: string) {
  if (await handleCoinPurchaseUpdate(u)) return;
  if(u.callback_query){const q=u.callback_query;if(!adminOnly(q.from?.id)){void tg('answerCallbackQuery',{callback_query_id:q.id,text:'Нет доступа',show_alert:true}).catch(()=>{});return;}void tg('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});void adminCallback(q).catch(e=>console.error('[bot] callback',e.message));return;}
  const m=u.message;if(!m?.text)return;
  if(adminOnly(m.from?.id)&&m.reply_to_message?.text?.startsWith('🔎 ВВЕДИ НИК')){const q=String(m.text||'').trim().replace(/^@/,'').slice(0,80);if(!q){void adminSend(m.chat.id,'Введи поисковый запрос.');return;}const like='%'+q+'%';void pool.query("SELECT u.id,u.first_name,u.username,u.public_id,s.coins FROM users u JOIN user_stats s ON s.user_id=u.id WHERE u.first_name ILIKE $1 OR COALESCE(u.username,'') ILIKE $1 OR u.telegram_id::text ILIKE $1 OR u.public_id ILIKE $1 OR u.id::text=$2 ORDER BY u.last_seen_at DESC LIMIT 8",[like,q]).then(r=>{const kb=r.rows.map((p:any)=>[{text:(p.first_name||p.username||'Игрок')+' · '+p.coins+' 🪙',callback_data:'adm:player:'+p.id}]);kb.push([{text:'🔎 Искать снова',callback_data:'adm:playersearch'}],[{text:'⬅️ К игрокам',callback_data:'adm:players'}]);return adminSend(m.chat.id,r.rowCount?'🔎 РЕЗУЛЬТАТЫ ПОИСКА — выбери игрока:':'Игрок не найден.',{inline_keyboard:kb});}).catch(e=>adminSend(m.chat.id,'⚠️ Ошибка поиска: '+String(e.message||'').slice(0,150)));return;}
  if(adminOnly(m.from?.id)&&m.reply_to_message?.text?.startsWith('✏️ УСТАНОВКА БАЛАНСА ДЛЯ ИГРОКА #')){const match=String(m.reply_to_message.text).match(/игрок #(\d+)/i),id=Number(match?.[1]),raw=String(m.text||'').trim().replace(/[\s,]/g,'');if(!id||!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)>2000000000){void adminSend(m.chat.id,'⚠️ Отправь целое число от 0 до 2 000 000 000.');return;}const before=await pool.query('SELECT coins FROM user_stats WHERE user_id=$1',[id]);if(!before.rowCount){void adminSend(m.chat.id,'Игрок не найден.');return;}const balance=Number(raw),delta=balance-Number(before.rows[0].coins);await pool.query('UPDATE user_stats SET coins=$2,updated_at=now() WHERE user_id=$1',[id,balance]);const aid=await adminUid(String(m.from.id));await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'coins_set',$3,$4)",[aid,id,delta,balance]);void adminSend(m.chat.id,'✅ Баланс установлен: '+balance.toLocaleString('ru-RU')+' 🪙');return;}
  if(adminOnly(m.from?.id)&&m.reply_to_message?.text?.startsWith('✏️ УСТАНОВКА ELO ДЛЯ ИГРОКА #')){
    const prompt=String(m.reply_to_message.text);
    const match=prompt.match(/ИГРОКА\s*#\s*(\d+)/i);
    const id=Number(match?.[1]);
    const raw=String(m.text||'').trim().replace(/[\s,_]/g,'').replace(/^(elo|рейтинг)\s*[:=]?\s*/i,'');
    const value=Number(raw);
    if(!id||!Number.isSafeInteger(value)||value<0||value>10000||!/^\d+$/.test(raw)){
      void adminSend(m.chat.id,'⚠️ Введи только целое число от 0 до 10000, например: 1200.');
      return;
    }
    await pool.query("INSERT INTO pvp_stats(user_id,elo,peak_elo) VALUES($1,$2,GREATEST(1000,$2)) ON CONFLICT(user_id) DO UPDATE SET elo=$2,peak_elo=GREATEST(pvp_stats.peak_elo,$2),updated_at=now()",[id,value]);
    const aid=await adminUid(String(m.from.id));
    const bal=await pool.query('SELECT coins FROM user_stats WHERE user_id=$1',[id]);
    await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'elo_set',$3,$4)",[aid,id,value,bal.rows[0]?.coins||0]);
    void adminSend(m.chat.id,'✅ ELO игрока #'+id+' установлен: '+value+'.');
    return;
  }
  if(adminOnly(m.from?.id)&&m.reply_to_message?.text?.startsWith('🔨 ПРИЧИНА БАНА ДЛЯ ИГРОКА #')){const match=String(m.reply_to_message.text).match(/игрок #(\d+)/i),id=Number(match?.[1]),reason=String(m.text||'').trim().slice(0,200);if(!id||!reason){void adminSend(m.chat.id,'⚠️ Укажи причину бана.');return;}const p=await pool.query('SELECT telegram_id::text FROM users WHERE id=$1',[id]);if(!p.rowCount){void adminSend(m.chat.id,'Игрок не найден.');return;}await pool.query('UPDATE users SET is_banned=TRUE,ban_reason=$2,banned_at=now() WHERE id=$1',[id,reason]);const aid=await adminUid(String(m.from.id));const bal=await pool.query('SELECT coins FROM user_stats WHERE user_id=$1',[id]);await pool.query("INSERT INTO admin_actions(admin_user_id,target_user_id,action,delta,balance_after) VALUES($1,$2,'player_ban',0,$3)",[aid,id,bal.rows[0]?.coins||0]);await tg('sendMessage',{chat_id:p.rows[0].telegram_id,text:'⛔ Доступ к Лопата Challenge ограничен администрацией. Причина: '+reason}).catch(()=>{});void adminSend(m.chat.id,'🔨 Игрок #'+id+' заблокирован. Причина: '+reason);return;}
  if(adminOnly(m.from?.id)&&m.reply_to_message?.text?.startsWith('✏️ Отправь новое сообщение, которое увидят игроки')){const message=String(m.text||'').trim().slice(0,4000);if(!message){void adminSend(m.chat.id,'⚠️ Сообщение не может быть пустым.');return;}void pool.query("INSERT INTO maintenance_mode(id,enabled,message,updated_at) VALUES(1,FALSE,$1,now()) ON CONFLICT(id) DO UPDATE SET message=$1,updated_at=now()",[message]).then(()=>adminSend(m.chat.id,'✅ Сообщение техперерыва обновлено.',{inline_keyboard:[[{text:'🛠️ К техперерыву',callback_data:'adm:maintenance'}]]})).catch(e=>adminSend(m.chat.id,'⚠️ Ошибка: '+String(e.message||'').slice(0,120)));return;}
  if(adminOnly(m.from?.id)&&m.reply_to_message?.text?.startsWith('➕ СОЗДАНИЕ ПРОМОКОДА')){void handlePromoCreateReply(m).catch(e=>{const reason=String(e?.message||'Неизвестная ошибка');console.error('[bot] promo create',reason);void adminSend(m.chat.id,'⚠️ Не удалось создать промокод. Причина: '+reason.slice(0,220));});return;}
  if(adminOnly(m.from?.id)&&m.reply_to_message?.text&&m.reply_to_message.text.startsWith('✏️ Введите точное количество просмотров для заявки #')){
    const match=m.reply_to_message.text.match(/заявки #(\d+)/);const sid=Number(match?.[1]);const raw=String(m.text).replace(/[\s,._]/g,'');
    if(!/^[0-9]+$/.test(raw)){void adminSend(m.chat.id,'⚠️ Отправь только целое число, например 14825.');return;}
    void approveAd(m.chat.id,sid,Number(raw),String(m.from.id)).catch(e=>adminSend(m.chat.id,'⚠️ '+String(e.message||'Ошибка').slice(0,200)));return;
  }
  if(/^\/(find|add|remove|event|boost|stop|promo|toggle|delpromo|review|reject|promolist)(@\w+)?(?:\s|$)/i.test(m.text)){void adminCommand(m);return;}
  if(!/^\/start(@\w+)?(\s|$)/.test(m.text))return;
  const lang=m.from?.language_code==='ru'||m.from?.language_code==='be'?'ru':'uk';const startPayload=String(m.text).match(/^\/start(?:@\w+)?\s+ref_([A-Z0-9]{6,12})/i)?.[1]?.toUpperCase();const playUrl=startPayload?url+'?ref='+encodeURIComponent(startPayload):url;const keyboard:any[][]=[[{text:TEXT[lang].play,web_app:{url:playUrl}}]];if(adminOnly(m.from?.id))keyboard.push([{text:'🛡️ АДМИН-ПАНЕЛЬ',callback_data:'adm:home'}]);
  tg('sendMessage',{chat_id:m.chat.id,text:TEXT[lang].hello,reply_markup:{inline_keyboard:keyboard}}).catch(e=>console.error('[bot] sendMessage',e.message));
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
        const updates: any[] = await tg('getUpdates', { offset, timeout: 25, allowed_updates: ['message','callback_query','pre_checkout_query'] });
        for (const u of updates) { offset = u.update_id + 1; void handleUpdate(u, url).catch(e=>console.error('[bot] update handler',e?.message||e)); }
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
