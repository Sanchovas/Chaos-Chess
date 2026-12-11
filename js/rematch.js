/** Противоположный цвет: при реванше игроки меняются сторонами. */
export function oppositeColor(color) {
  return color === 'w' ? 'b' : 'w';
}

/**
 * Сообщение о реванше применяется только к текущей партии.
 * Номер партии защищает от повторного обмена сторонами, если оба игрока
 * нажали «Реванш» одновременно.
 */
export function isCurrentRematch(messageGame, currentGame) {
  return Number.isInteger(messageGame) && messageGame === currentGame;
}
