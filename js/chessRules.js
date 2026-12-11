// Полные правила шахмат: генерация ходов, шах/мат/пат, рокировка,
// взятие на проходе, превращение, ничьи и отмена ходов.

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const KNIGHT_MOVES = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING_MOVES = [...ORTHO, ...DIAG];

const PIECE_LETTERS = { K: 'Кр', Q: 'Ф', R: 'Л', B: 'С', N: 'К', P: '' };
const PROMOTION_TYPES = ['Q', 'R', 'B', 'N'];

const inBounds = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const opponent = (color) => (color === 'w' ? 'b' : 'w');

/** Имя клетки в шахматной нотации: {r: 7, c: 4} -> "e1". */
export function squareName({ r, c }) {
  return 'abcdefgh'[c] + (8 - r);
}

/** Ключ позиции для правила троекратного повторения. */
export function positionKey(state) {
  const boardKey = state.board
    .map((row) => row.map((piece) => piece || '.').join(''))
    .join('/');
  const castling = [state.castling.wK, state.castling.wQ, state.castling.bK, state.castling.bQ]
    .map((value) => (value ? '1' : '0'))
    .join('');
  const enPassant = state.enPassant ? `${state.enPassant.r},${state.enPassant.c}` : '-';
  return `${boardKey}|${state.turn}|${castling}|${enPassant}`;
}

export function findKing(board, color) {
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (board[r][c] === `${color}K`) return { r, c };
    }
  }
  return null;
}

/** Атакована ли клетка (r, c) фигурами цвета by. */
export function isSquareAttacked(board, r, c, by) {
  // Пешки: белые атакуют вверх, поэтому стоят на ряд ниже цели.
  const pawnDir = by === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const pr = r + pawnDir;
    const pc = c + dc;
    if (inBounds(pr, pc) && board[pr][pc] === `${by}P`) return true;
  }

  // Кони.
  for (const [dr, dc] of KNIGHT_MOVES) {
    const nr = r + dr;
    const nc = c + dc;
    if (inBounds(nr, nc) && board[nr][nc] === `${by}N`) return true;
  }

  // Король.
  for (const [dr, dc] of KING_MOVES) {
    const nr = r + dr;
    const nc = c + dc;
    if (inBounds(nr, nc) && board[nr][nc] === `${by}K`) return true;
  }

  // Ладья и ферзь.
  for (const [dr, dc] of ORTHO) {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      const piece = board[nr][nc];
      if (piece) {
        if (piece[0] === by && (piece[1] === 'R' || piece[1] === 'Q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // Слон и ферзь.
  for (const [dr, dc] of DIAG) {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      const piece = board[nr][nc];
      if (piece) {
        if (piece[0] === by && (piece[1] === 'B' || piece[1] === 'Q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isInCheck(board, color) {
  const king = findKing(board, color);
  if (!king) return false;
  return isSquareAttacked(board, king.r, king.c, opponent(color));
}

/**
 * Псевдолегальные ходы фигуры (без проверки, что король останется под шахом).
 * Возвращает объекты { r, c, promotion?, enPassant?, castle? }.
 */
function pseudoMoves(state, from) {
  const { board } = state;
  const piece = board[from.r][from.c];
  if (!piece) return [];

  const color = piece[0];
  const type = piece[1];
  const moves = [];

  if (type === 'P') {
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    const promotionRow = color === 'w' ? 0 : 7;
    const oneRow = from.r + dir;

    // Ход вперёд.
    if (inBounds(oneRow, from.c) && !board[oneRow][from.c]) {
      moves.push({ r: oneRow, c: from.c, promotion: oneRow === promotionRow });

      const twoRow = from.r + 2 * dir;
      if (
        from.r === startRow &&
        inBounds(twoRow, from.c) &&
        !board[twoRow][from.c]
      ) {
        moves.push({ r: twoRow, c: from.c });
      }
    }

    // Взятия по диагонали и взятие на проходе.
    for (const dc of [-1, 1]) {
      const nr = from.r + dir;
      const nc = from.c + dc;
      if (!inBounds(nr, nc)) continue;

      const target = board[nr][nc];
      if (target && target[0] !== color) {
        moves.push({ r: nr, c: nc, promotion: nr === promotionRow });
      } else if (
        !target &&
        state.enPassant &&
        state.enPassant.r === nr &&
        state.enPassant.c === nc
      ) {
        moves.push({ r: nr, c: nc, enPassant: true });
      }
    }

    return moves;
  }

  if (type === 'N') {
    for (const [dr, dc] of KNIGHT_MOVES) {
      const nr = from.r + dr;
      const nc = from.c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target[0] !== color) moves.push({ r: nr, c: nc });
    }
    return moves;
  }

  if (type === 'K') {
    for (const [dr, dc] of KING_MOVES) {
      const nr = from.r + dr;
      const nc = from.c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target[0] !== color) moves.push({ r: nr, c: nc });
    }

    // Рокировка.
    const row = color === 'w' ? 7 : 0;
    const enemy = opponent(color);
    if (from.r === row && from.c === 4) {
      const kingSide = color === 'w' ? state.castling.wK : state.castling.bK;
      const queenSide = color === 'w' ? state.castling.wQ : state.castling.bQ;

      if (
        kingSide &&
        board[row][7] === `${color}R` &&
        !board[row][5] &&
        !board[row][6] &&
        !isSquareAttacked(board, row, 4, enemy) &&
        !isSquareAttacked(board, row, 5, enemy) &&
        !isSquareAttacked(board, row, 6, enemy)
      ) {
        moves.push({ r: row, c: 6, castle: 'K' });
      }

      if (
        queenSide &&
        board[row][0] === `${color}R` &&
        !board[row][1] &&
        !board[row][2] &&
        !board[row][3] &&
        !isSquareAttacked(board, row, 4, enemy) &&
        !isSquareAttacked(board, row, 3, enemy) &&
        !isSquareAttacked(board, row, 2, enemy)
      ) {
        moves.push({ r: row, c: 2, castle: 'Q' });
      }
    }

    return moves;
  }

  // Ладья, слон, ферзь.
  const directions = type === 'R' ? ORTHO : type === 'B' ? DIAG : [...ORTHO, ...DIAG];

  for (const [dr, dc] of directions) {
    let nr = from.r + dr;
    let nc = from.c + dc;
    while (inBounds(nr, nc)) {
      const target = board[nr][nc];
      if (!target) {
        moves.push({ r: nr, c: nc });
      } else {
        if (target[0] !== color) moves.push({ r: nr, c: nc });
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return moves;
}

/** Копия доски с применённым ходом. */
function applyMoveToBoard(board, from, to, move, promotionType) {
  const next = board.map((row) => row.slice());
  const piece = next[from.r][from.c];

  next[from.r][from.c] = null;
  next[to.r][to.c] = move.promotion ? piece[0] + (promotionType || 'Q') : piece;

  if (move.enPassant) {
    // Съеденная пешка стоит на той же горизонтали, что и бьющая.
    next[from.r][to.c] = null;
  }

  if (move.castle) {
    const row = from.r;
    if (move.castle === 'K') {
      next[row][5] = next[row][7];
      next[row][7] = null;
    } else {
      next[row][3] = next[row][0];
      next[row][0] = null;
    }
  }

  return next;
}

/** Все легальные ходы фигуры из клетки from. */
export function getLegalMoves(state, from) {
  const piece = state.board[from.r]?.[from.c];
  if (!piece) return [];

  return pseudoMoves(state, from).filter((move) => {
    const nextBoard = applyMoveToBoard(
      state.board,
      from,
      move,
      move,
      move.promotion ? 'Q' : null,
    );
    return !isInCheck(nextBoard, piece[0]);
  });
}

/** Есть ли у цвета color хотя бы один легальный ход. */
export function hasAnyLegalMove(state, color) {
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = state.board[r][c];
      if (!piece || piece[0] !== color) continue;
      if (getLegalMoves(state, { r, c }).length > 0) return true;
    }
  }
  return false;
}

/** Недостаточно материала для мата. */
function insufficientMaterial(board) {
  const pieces = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (piece && piece[1] !== 'K') pieces.push({ piece, r, c });
    }
  }

  if (pieces.length === 0) return true;

  // Король + один легкий офицер против короля.
  if (pieces.length === 1) {
    return pieces[0].piece[1] === 'B' || pieces[0].piece[1] === 'N';
  }

  // По слону у каждой стороны на полях одного цвета.
  if (
    pieces.length === 2 &&
    pieces[0].piece[1] === 'B' &&
    pieces[1].piece[1] === 'B' &&
    pieces[0].piece[0] !== pieces[1].piece[0]
  ) {
    return (pieces[0].r + pieces[0].c) % 2 === (pieces[1].r + pieces[1].c) % 2;
  }

  return false;
}

/**
 * Хватает ли стороне color материала, чтобы в принципе поставить мат:
 * пешка/ладья/ферзь, слон+конь, два коня или два слона разного цвета.
 * Один слон или конь — недостаточно (мат не форсируется).
 */
export function hasMatingMaterial(board, color) {
  if (color !== 'w' && color !== 'b') return false;

  let lightBishops = 0;
  let darkBishops = 0;
  let knights = 0;

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece || piece[0] !== color) continue;

      if (piece[1] === 'P' || piece[1] === 'R' || piece[1] === 'Q') return true;
      if (piece[1] === 'N') {
        knights += 1;
      } else if (piece[1] === 'B') {
        if ((r + c) % 2 === 0) lightBishops += 1;
        else darkBishops += 1;
      }
    }
  }

  if (lightBishops > 0 && darkBishops > 0) return true;
  if (lightBishops + darkBishops > 0 && knights > 0) return true;
  return knights >= 2;
}

/**
 * 'playing' | 'checkmate' | 'stalemate' | 'draw-material' | 'draw-fifty' |
 * 'draw-repetition' | 'draw-agreed' | 'resign-w' | 'resign-b' |
 * 'timeout-w' | 'timeout-b' | 'timeout-draw-w' | 'timeout-draw-b'
 */
export function computeStatus(state) {
  const side = state.turn;

  if (!hasAnyLegalMove(state, side)) {
    return isInCheck(state.board, side) ? 'checkmate' : 'stalemate';
  }
  if (state.halfmove >= 100) return 'draw-fifty';
  if (insufficientMaterial(state.board)) return 'draw-material';
  if ((state.positions[positionKey(state)] || 0) >= 3) return 'draw-repetition';

  return 'playing';
}

/** Завершает партию ничьей по договорённости. */
export function agreeDraw(state) {
  if (state.status !== 'playing') return false;
  state.status = 'draw-agreed';
  state.selected = null;
  return true;
}

/** Завершает партию сдачей указанной стороны. */
export function resignGame(state, color) {
  if (state.status !== 'playing' || (color !== 'w' && color !== 'b')) return false;
  state.status = color === 'w' ? 'resign-w' : 'resign-b';
  state.selected = null;
  return true;
}

/**
 * Просрочка времени. Обычно проигрыш, но если у соперника недостаточно
 * материала для мата — ничья (правило ФИДЕ 6.9).
 */
export function timeoutGame(state, color) {
  if (state.status !== 'playing' || (color !== 'w' && color !== 'b')) return false;

  const winner = color === 'w' ? 'b' : 'w';
  if (hasMatingMaterial(state.board, winner)) {
    state.status = color === 'w' ? 'timeout-w' : 'timeout-b';
  } else {
    state.status = color === 'w' ? 'timeout-draw-w' : 'timeout-draw-b';
  }

  state.selected = null;
  return true;
}

/** Снимок состояния для отмены хода (без истории). */
function snapshot(state) {
  const copy = {};
  for (const [key, value] of Object.entries(state)) {
    if (key === 'history') continue;
    copy[key] = structuredClone(value);
  }
  return copy;
}

/**
 * Выполняет легальный ход. Возвращает { notation, captured, move } или null.
 */
export function makeMove(state, from, to, promotionType = 'Q') {
  if (state.status !== 'playing') return null;

  const move = getLegalMoves(state, from).find(
    (candidate) => candidate.r === to.r && candidate.c === to.c,
  );
  if (!move) return null;

  state.history.push(snapshot(state));

  const board = state.board;
  const piece = board[from.r][from.c];
  const color = piece[0];
  const targetPiece = board[to.r][to.c];
  const capturedPiece = move.enPassant
    ? color === 'w'
      ? 'bP'
      : 'wP'
    : targetPiece;
  const promotion = move.promotion
    ? PROMOTION_TYPES.includes(promotionType)
      ? promotionType
      : 'Q'
    : null;

  // Нотация хода (до изменения доски).
  let notation;
  if (move.castle) {
    notation = move.castle === 'K' ? 'O-O' : 'O-O-O';
  } else {
    notation =
      PIECE_LETTERS[piece[1]] +
      squareName(from) +
      (capturedPiece ? 'x' : '–') +
      squareName(to);
    if (promotion) notation += `=${PIECE_LETTERS[promotion]}`;
  }

  // Права на рокировку.
  if (piece === 'wK') {
    state.castling.wK = false;
    state.castling.wQ = false;
  }
  if (piece === 'bK') {
    state.castling.bK = false;
    state.castling.bQ = false;
  }

  const clearRookRight = (code, r, c) => {
    if (code === 'wR' && r === 7 && c === 0) state.castling.wQ = false;
    if (code === 'wR' && r === 7 && c === 7) state.castling.wK = false;
    if (code === 'bR' && r === 0 && c === 0) state.castling.bQ = false;
    if (code === 'bR' && r === 0 && c === 7) state.castling.bK = false;
  };
  clearRookRight(piece, from.r, from.c);
  if (capturedPiece) clearRookRight(capturedPiece, to.r, to.c);

  state.board = applyMoveToBoard(board, from, to, move, promotion);

  if (capturedPiece) state.captured[capturedPiece[0]].push(capturedPiece);

  state.halfmove = piece[1] === 'P' || capturedPiece ? 0 : state.halfmove + 1;

  state.enPassant = null;
  if (piece[1] === 'P' && Math.abs(to.r - from.r) === 2) {
    state.enPassant = { r: (from.r + to.r) / 2, c: to.c };
  }

  if (color === 'b') state.fullmove += 1;
  state.turn = opponent(color);
  state.lastMove = { from: { ...from }, to: { ...to } };

  const key = positionKey(state);
  state.positions[key] = (state.positions[key] || 0) + 1;

  state.status = computeStatus(state);

  if (state.status === 'checkmate') notation += '#';
  else if (isInCheck(state.board, state.turn)) notation += '+';

  state.moveLog.push(notation);
  state.selected = null;

  return { notation, captured: capturedPiece, move };
}

/** Отменяет последний ход. Возвращает true, если было что отменять. */
export function undoMove(state) {
  if (state.history.length === 0) return false;

  const history = state.history;
  const previous = history.pop();

  for (const key of Object.keys(state)) {
    if (key === 'history') continue;
    delete state[key];
  }
  Object.assign(state, previous);
  state.history = history;
  state.selected = null;

  return true;
}
