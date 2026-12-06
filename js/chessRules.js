function isPathClear(board, r1, c1, r2, c2) {
  const dr = Math.sign(r2 - r1);
  const dc = Math.sign(c2 - c1);
  let r = r1 + dr;
  let c = c1 + dc;

  while (r !== r2 || c !== c2) {
    if (board[r][c] !== null) return false;
    r += dr;
    c += dc;
  }
  return true;
}

export function isValidMove(board, from, to) {
  const { r: r1, c: c1 } = from;
  const { r: r2, c: c2 } = to;
  if (r1 === r2 && c1 === c2) return false;

  const piece = board[r1][c1];
  const target = board[r2][c2];
  if (!piece) return false;

  const color = piece[0];
  const type = piece[1];

  // Нельзя бить свои фигуры
  if (target && target[0] === color) return false;

  const dr = r2 - r1;
  const dc = c2 - c1;
  const absDr = Math.abs(dr);
  const absDc = Math.abs(dc);

  switch (type) {
    case 'P': { // Пешка
      const dir = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      // Шаг вперед
      if (dc === 0 && !target) {
        if (dr === dir) return true;
        if (r1 === startRow && dr === 2 * dir && !board[r1 + dir][c1]) return true;
      }
      // Взятие по диагонали
      if (absDc === 1 && dr === dir && target) return true;
      return false;
    }
    case 'R': // Ладья
      return (dr === 0 || dc === 0) && isPathClear(board, r1, c1, r2, c2);
    case 'B': // Слон
      return absDr === absDc && isPathClear(board, r1, c1, r2, c2);
    case 'Q': // Ферзь
      return (dr === 0 || dc === 0 || absDr === absDc) && isPathClear(board, r1, c1, r2, c2);
    case 'N': // Конь
      return (absDr === 2 && absDc === 1) || (absDr === 1 && absDc === 2);
    case 'K': // Король
      return absDr <= 1 && absDc <= 1;
    default:
      return false;
  }
}
