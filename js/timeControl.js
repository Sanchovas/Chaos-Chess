// Контроль времени: готовые категории (пуля/блиц/рапид/классика),
// настройка своего времени и часы партии.
//
// Чистые функции без DOM — покрываются консольными тестами.

export const MIN_BASE_SECONDS = 30;
export const MAX_BASE_SECONDS = 180 * 60;
export const MAX_INCREMENT_SECONDS = 300;

/**
 * Готовые категории. В каждой (кроме «без таймера») — три популярных варианта,
 * часть с добавлением времени за ход (инкрементом).
 */
export const TIME_CONTROL_GROUPS = [
  {
    id: 'bullet',
    name: 'Пуля',
    options: [
      { base: 60, increment: 0 },
      { base: 120, increment: 1 },
      { base: 60, increment: 2 },
    ],
  },
  {
    id: 'blitz',
    name: 'Блиц',
    options: [
      { base: 180, increment: 0 },
      { base: 180, increment: 2 },
      { base: 300, increment: 0 },
    ],
  },
  {
    id: 'rapid',
    name: 'Рапид',
    options: [
      { base: 600, increment: 0 },
      { base: 600, increment: 5 },
      { base: 900, increment: 10 },
    ],
  },
  {
    id: 'classic',
    name: 'Классика',
    options: [
      { base: 1800, increment: 0 },
      { base: 1800, increment: 20 },
      { base: 3600, increment: 0 },
    ],
  },
  {
    id: 'none',
    name: 'Без таймера',
    options: [null],
  },
];

export const DEFAULT_TIME_CONTROL = { base: 600, increment: 0 };

/** Приводит контроль времени к { base, increment } в секундах; null — без таймера. */
export function normalizeTimeControl(value) {
  if (!value) return null;

  const base = Math.round(Number(value.base));
  const increment = Math.round(Number(value.increment));
  if (!Number.isFinite(base) || !Number.isFinite(increment)) return null;
  if (base <= 0) return null;

  return {
    base: Math.min(MAX_BASE_SECONDS, Math.max(1, base)),
    increment: Math.min(MAX_INCREMENT_SECONDS, Math.max(0, increment)),
  };
}

/** Совпадают ли два контроля времени (null — «без таймера»). */
export function sameTimeControl(a, b) {
  const left = normalizeTimeControl(a);
  const right = normalizeTimeControl(b);
  if (!left || !right) return left === right;
  return left.base === right.base && left.increment === right.increment;
}

/** Подпись вида «5+3» или «Без таймера». */
export function timeControlLabel(control) {
  const normalized = normalizeTimeControl(control);
  if (!normalized) return 'Без таймера';
  return `${formatMinutes(normalized.base)}+${normalized.increment}`;
}

function formatMinutes(seconds) {
  if (seconds % 60 === 0) return String(seconds / 60);
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes}:${String(rest).padStart(2, '0')}` : String(minutes);
}

/**
 * Часы партии. remaining — миллисекунды каждого цвета, running — чьи часы идут.
 * Время всегда считается от отметки since, поэтому фоновые вкладки не «теряют» секунды.
 */
export function createClock(control) {
  const normalized = normalizeTimeControl(control);
  if (!normalized) return null;

  const baseMs = normalized.base * 1000;
  return {
    baseMs,
    incrementMs: normalized.increment * 1000,
    remaining: { w: baseMs, b: baseMs },
    running: null,
    since: 0,
  };
}

/** Списывает прошедшее время с идущих часов. */
export function settleClock(clock, now) {
  if (!clock || !clock.running) return;

  const elapsed = Math.max(0, now - clock.since);
  clock.remaining[clock.running] = Math.max(0, clock.remaining[clock.running] - elapsed);
  clock.since = now;
}

/** Запускает часы указанного цвета. */
export function startClock(clock, color, now) {
  if (!clock || (color !== 'w' && color !== 'b')) return;
  settleClock(clock, now);
  clock.running = color;
  clock.since = now;
}

/** Останавливает часы (конец партии, потеря связи). */
export function pauseClock(clock, now) {
  if (!clock) return;
  settleClock(clock, now);
  clock.running = null;
}

/** Остаток времени цвета с учётом идущих часов. */
export function clockRemaining(clock, color, now) {
  if (!clock) return 0;
  const stored = clock.remaining[color] || 0;
  if (clock.running !== color) return Math.max(0, stored);
  return Math.max(0, stored - Math.max(0, now - clock.since));
}

/** Сделан ход: добавить инкремент игравшему и передать часы сопернику. */
export function playClockMove(clock, mover, now) {
  if (!clock || (mover !== 'w' && mover !== 'b')) return;

  settleClock(clock, now);
  clock.remaining[mover] = Math.max(0, clock.remaining[mover] + clock.incrementMs);
  clock.running = mover === 'w' ? 'b' : 'w';
  clock.since = now;
}

/** Цвет, у которого вышло время, или null. */
export function flaggedColor(clock, now) {
  if (!clock || !clock.running) return null;
  return clockRemaining(clock, clock.running, now) <= 0 ? clock.running : null;
}

/** «5:00», а на последних 20 секундах — «0:09.4». */
export function formatClock(ms) {
  const safe = Math.max(0, Number(ms) || 0);

  if (safe < 20000) {
    const tenths = Math.floor(safe / 100);
    const seconds = Math.floor(tenths / 10);
    const tenth = tenths % 10;
    return `0:${String(seconds).padStart(2, '0')}.${tenth}`;
  }

  const totalSeconds = Math.ceil(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
