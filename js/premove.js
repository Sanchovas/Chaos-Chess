// Ходы заранее (premove): предпросмотр цепочки и её поочерёдное исполнение.
// Чистые функции без DOM — покрываются консольными тестами.

import { getLegalMoves, makeMove } from './chessRules.js?v=5';

export function sameSquare(a, b) {
  return Boolean(a && b && a.r === b.r && a.c === b.c);
}

function validSquare(square) {
  return Boolean(
    square &&
      Number.isInteger(square.r) &&
      Number.isInteger(square.c) &&
      square.r >= 0 &&
      square.r < 8 &&
      square.c >= 0 &&
      square.c < 8,
  );
}

function findDisplayKey(map, square) {
  for (const [key, target] of map) {
    if (sameSquare(target, square)) return key;
  }
  return null;
}

/**
 * Цели для взятия пешкой по диагонали. Для ходов заранее разрешаем их и на
 * пустые клетки: соперник может поставить туда фигуру своим ответным ходом,
 * и тогда ход заранее станет обычным взятием.
 */
function optimisticPawnMoves(state, from) {
  const piece = state.board[from.r]?.[from.c];
  if (!piece || piece[1] !== 'P') return [];

  const dir = piece[0] === 'w' ? -1 : 1;
  const row = from.r + dir;
  if (row < 0 || row > 7) return [];

  const promotionRow = piece[0] === 'w' ? 0 : 7;
  const moves = [];
  for (const dc of [-1, 1]) {
    const col = from.c + dc;
    if (col < 0 || col > 7) continue;
    if (!state.board[row][col]) {
      moves.push({ r: row, c: col, promotion: row === promotionRow });
    }
  }
  return moves;
}

/**
 * Применяет ход заранее к предсказанной позиции. Если обычный ход невозможен,
 * пешке разрешается «оптимистично» пойти по диагонали на пустую клетку.
 */
function applyPreviewMove(sim, from, to, promotionType) {
  const result = makeMove(sim, from, to, promotionType || 'Q');
  if (result) return result;

  const piece = sim.board[from.r][from.c];
  if (!piece || piece[1] !== 'P') return null;

  const dir = piece[0] === 'w' ? -1 : 1;
  if (to.r !== from.r + dir || Math.abs(to.c - from.c) !== 1) return null;
  if (sim.board[to.r][to.c]) return null;

  sim.board[from.r][from.c] = null;
  sim.board[to.r][to.c] = piece;
  sim.turn = piece[0] === 'w' ? 'b' : 'w';
  sim.lastMove = { from: { ...from }, to: { ...to } };
  sim.enPassant = null;
  return { optimistic: true };
}

/**
 * Позиция после всех поставленных заранее ходов.
 * Возвращает { state, map }, где map: ключ видимой клетки -> клетка на предсказанной доске.
 * Ходы применяются подряд, как если бы соперник не отвечал, — так игрок может
 * ставить цепочку, а при исполнении она проверится на реальной позиции.
 */
export function buildPremovePreview(state, premoves, color) {
  const sim = structuredClone(state);
  sim.history = [];
  sim.turn = color;
  sim.status = 'playing';

  const map = new Map();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (sim.board[r][c] && sim.board[r][c][0] === color) {
        map.set(`${r},${c}`, { r, c });
      }
    }
  }

  for (const premove of premoves || []) {
    if (!validSquare(premove.from) || !validSquare(premove.to)) break;

    const displayKey = findDisplayKey(map, premove.from);
    if (!displayKey) break;

    const result = applyPreviewMove(sim, premove.from, premove.to, premove.promotion);
    if (!result) break;

    // Захваченная фигура больше не связана с видимой клеткой.
    for (const [key, target] of map) {
      if (key !== displayKey && sameSquare(target, premove.to)) map.delete(key);
    }
    map.set(displayKey, { r: premove.to.r, c: premove.to.c });
  }

  return { state: sim, map };
}

/**
 * Легальные ходы фигуры на видимой клетке с учётом уже поставленных ходов заранее.
 * Возвращает массив { r, c, ... } на предсказанной доске.
 */
export function getPremoveMoves(state, premoves, color, displayFrom) {
  if (!validSquare(displayFrom)) return [];

  const preview = buildPremovePreview(state, premoves, color);
  const predicted = preview.map.get(`${displayFrom.r},${displayFrom.c}`);
  if (!predicted) return [];

  const moves = getLegalMoves(preview.state, predicted);
  for (const move of optimisticPawnMoves(preview.state, predicted)) {
    if (!moves.some((m) => m.r === move.r && m.c === move.c)) moves.push(move);
  }
  return moves;
}

/**
 * Это возврат фигуры на её прежнюю клетку сразу после хода заранее?
 * predictedFrom — клетка фигуры на предсказанной доске, to — видимая клетка назначения.
 * Такой «обратный» ход не ставится в цепочку, а отменяет последний ход заранее.
 */
export function isPremoveReversal(premoves, predictedFrom, to) {
  const last = Array.isArray(premoves) ? premoves[premoves.length - 1] : null;
  return Boolean(last && sameSquare(predictedFrom, last.to) && sameSquare(to, last.from));
}

/**
 * Исполняет цепочку ходов заранее на реальной позиции.
 *
 * За один вызов выполняется только ход текущей очереди (как на chess.com/Lichess:
 * между нашими ходами заранее соперник успевает ответить). Если ход невозможен,
 * вся цепочка обрывается. Возвращает { played, remaining }.
 */
export function executePremoveChain(state, premoves, color) {
  const queue = Array.isArray(premoves) ? premoves.slice() : [];
  if (queue.length === 0) return { played: [], remaining: [] };

  if (state.status !== 'playing' || state.turn !== color) {
    return { played: [], remaining: queue };
  }

  const [premove, ...rest] = queue;
  if (!validSquare(premove.from) || !validSquare(premove.to)) {
    return { played: [], remaining: [] };
  }

  const ply = state.moveLog.length;
  const result = makeMove(state, premove.from, premove.to, premove.promotion || 'Q');
  if (!result) {
    // Цепочка рвётся на первом же невозможном ходе.
    return { played: [], remaining: [] };
  }

  return {
    played: [
      {
        from: { ...premove.from },
        to: { ...premove.to },
        promotion: premove.promotion || null,
        ply,
        color,
        notation: result.notation,
      },
    ],
    remaining: state.status === 'playing' ? rest : [],
  };
}
