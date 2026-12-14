import { createContext, useContext } from 'react';

export type Lang = 'uk' | 'ru';

const uk = {
  hits: 'Влучань', streak: 'Серія', misses: 'Промахів', sound: 'Звук', restart: 'Рестарт', strike: 'Вдарити',
  difficulty: 'Складність', easy: 'Легко', normal: 'Нормально', hard: 'Складно', expert: 'Експерт',
  pause: 'Пауза', resume: 'Продовжити', paused: 'ПАУЗА', loading: 'Завантаження…', left: 'Ліворуч', right: 'Праворуч',
  navGame: 'ГРА', navRating: 'РЕЙТИНГ', navProfile: 'ПРОФІЛЬ', navAch: 'ДОСЯГНЕННЯ',
  guestTitle: 'Гостьовий режим', guestText: 'Відкрийте гру в Telegram, щоб зберігати прогрес і потрапити в рейтинг.',
  offline: 'Немає зв’язку з сервером. Повторюємо…', desync: 'Синхронізація з сервером — розпочато новий раунд.',
  authFailed: 'Не вдалося увійти через Telegram', retry: 'Повторити',
  ratingTitle: 'Світовий рейтинг', sortHits: 'Влучання', sortStreak: 'Серія', sortAccuracy: 'Точність',
  yourPosition: 'Ваша позиція', notRanked: 'Зробіть кілька ударів, щоб потрапити в рейтинг',
  accuracyNote: 'У рейтингу точності — гравці з 20+ ударами', empty: 'Поки що нікого немає. Будьте першим!',
  bestStreak: 'Найкраща серія', accuracy: 'Точність', total: 'Всього ударів', rounds: 'Зіграно раундів',
  registered: 'Дата реєстрації', playerId: 'ID гравця', copied: 'Скопійовано', language: 'Мова',
  backToTg: 'Повернутися в Telegram', loginNeeded: 'Профіль створюється автоматично при вході через Telegram.',
  achievementsTitle: 'Досягнення', unlocked: 'Відкрито', newAch: 'Нове досягнення',
  first_hit: 'Перше влучання', first_hit_d: 'Влучити вперше',
  hits_10: '10 влучань', hits_10_d: 'Влучити 10 разів',
  hits_50: '50 влучань', hits_50_d: 'Влучити 50 разів',
  hits_100: '100 влучань', hits_100_d: 'Влучити 100 разів',
  streak_5: 'Серія 5', streak_5_d: '5 влучань поспіль',
  streak_10: 'Серія 10', streak_10_d: '10 влучань поспіль',
  streak_25: 'Серія 25', streak_25_d: '25 влучань поспіль',
  rounds_100: '100 раундів', rounds_100_d: 'Зіграти 100 раундів (10+ ударів у кожному)',
  tapToPlay: 'Торкніться, щоб увімкнути звук', roundNote: 'Раунд зараховується від 10 ударів',
  error: 'Помилка', reload: 'Оновити',
};
const ru: typeof uk = {
  hits: 'Попаданий', streak: 'Серия', misses: 'Промахов', sound: 'Звук', restart: 'Рестарт', strike: 'Ударить',
  difficulty: 'Сложность', easy: 'Легко', normal: 'Нормально', hard: 'Сложно', expert: 'Эксперт',
  pause: 'Пауза', resume: 'Продолжить', paused: 'ПАУЗА', loading: 'Загрузка…', left: 'Влево', right: 'Вправо',
  navGame: 'ИГРА', navRating: 'РЕЙТИНГ', navProfile: 'ПРОФИЛЬ', navAch: 'ДОСТИЖЕНИЯ',
  guestTitle: 'Гостевой режим', guestText: 'Откройте игру в Telegram, чтобы сохранять прогресс и попасть в рейтинг.',
  offline: 'Нет связи с сервером. Повторяем…', desync: 'Синхронизация с сервером — начат новый раунд.',
  authFailed: 'Не удалось войти через Telegram', retry: 'Повторить',
  ratingTitle: 'Мировой рейтинг', sortHits: 'Попадания', sortStreak: 'Серия', sortAccuracy: 'Точность',
  yourPosition: 'Ваша позиция', notRanked: 'Сделайте несколько ударов, чтобы попасть в рейтинг',
  accuracyNote: 'В рейтинге точности — игроки с 20+ ударами', empty: 'Пока никого нет. Будьте первым!',
  bestStreak: 'Лучшая серия', accuracy: 'Точность', total: 'Всего ударов', rounds: 'Сыграно раундов',
  registered: 'Дата регистрации', playerId: 'ID игрока', copied: 'Скопировано', language: 'Язык',
  backToTg: 'Вернуться в Telegram', loginNeeded: 'Профиль создаётся автоматически при входе через Telegram.',
  achievementsTitle: 'Достижения', unlocked: 'Открыто', newAch: 'Новое достижение',
  first_hit: 'Первое попадание', first_hit_d: 'Попасть впервые',
  hits_10: '10 попаданий', hits_10_d: 'Попасть 10 раз',
  hits_50: '50 попаданий', hits_50_d: 'Попасть 50 раз',
  hits_100: '100 попаданий', hits_100_d: 'Попасть 100 раз',
  streak_5: 'Серия 5', streak_5_d: '5 попаданий подряд',
  streak_10: 'Серия 10', streak_10_d: '10 попаданий подряд',
  streak_25: 'Серия 25', streak_25_d: '25 попаданий подряд',
  rounds_100: '100 раундов', rounds_100_d: 'Сыграть 100 раундов (10+ ударов в каждом)',
  tapToPlay: 'Нажмите, чтобы включить звук', roundNote: 'Раунд засчитывается от 10 ударов',
  error: 'Ошибка', reload: 'Обновить',
};

export const DICT = { uk, ru };
export type Key = keyof typeof uk;

export function detectLang(tgLang?: string | null): Lang {
  try {
    const saved = localStorage.getItem('sc_lang');
    if (saved === 'uk' || saved === 'ru') return saved;
  } catch { /* storage may be unavailable */ }
  if (tgLang === 'ru' || tgLang === 'be') return 'ru';
  return 'uk';
}

export const LangCtx = createContext<{ lang: Lang; t: (k: Key) => string; setLang: (l: Lang) => void }>({
  lang: 'uk', t: (k) => uk[k], setLang: () => {},
});
export const useT = () => useContext(LangCtx);
