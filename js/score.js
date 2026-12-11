/** Цвет победителя по статусу партии; null — ничья. */
export function winningColor(status, turn) {
  if (status === 'checkmate') return turn === 'w' ? 'b' : 'w';
  if (status === 'resign-w') return 'b';
  if (status === 'resign-b') return 'w';
  if (status === 'timeout-w') return 'b';
  if (status === 'timeout-b') return 'w';
  if (status === 'timeout-draw-w' || status === 'timeout-draw-b') return null;
  return null;
}

/**
 * Начисляет очки за завершённую партию: победа +1, поражение +0,
 * ничья +½ каждому. Ключи в sides/wins — игроки, поэтому смена сторон
 * не путает их личный счёт.
 */
export function applyGameResult(wins, sides, status, turn) {
  const winner = winningColor(status, turn);
  if (winner) {
    wins[sides[winner]] += 1;
  } else {
    wins[sides.w] += 0.5;
    wins[sides.b] += 0.5;
  }
}

/** 1.5 -> «1½»; половина очка показывается шахматным символом. */
export function formatWins(value) {
  const whole = Math.floor(value);
  const half = value - whole >= 0.5;
  if (!half) return String(whole);
  return whole ? `${whole}½` : '½';
}
