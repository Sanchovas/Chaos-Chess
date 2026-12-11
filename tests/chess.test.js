// Консольные автотесты шахматного ядра и сетевых хелперов.
// Запуск: npm test  (или node --test tests/)

import test from 'node:test';
import assert from 'node:assert/strict';

import { state, resetState } from '../js/state.js';
import {
  squareName,
  positionKey,
  findKing,
  isSquareAttacked,
  isInCheck,
  getLegalMoves,
  hasAnyLegalMove,
  computeStatus,
  makeMove,
  undoMove,
  agreeDraw,
  resignGame,
  timeoutGame,
  hasMatingMaterial,
} from '../js/chessRules.js';
import { makeRoomCode, parseRoomCode, parseSignalUrl, signalServerCandidates } from '../js/network.js';
import { oppositeColor, isCurrentRematch } from '../js/rematch.js';
import { winningColor, applyGameResult, formatWins } from '../js/score.js';
import {
  buildPremovePreview,
  getPremoveMoves,
  executePremoveChain,
  isPremoveReversal,
} from '../js/premove.js';
import {
  TIME_CONTROL_GROUPS,
  normalizeTimeControl,
  sameTimeControl,
  timeControlLabel,
  createClock,
  startClock,
  pauseClock,
  clockRemaining,
  playClockMove,
  flaggedColor,
  formatClock,
} from '../js/timeControl.js';

// ---------- Вспомогательные функции ----------

const emptyBoard = () => Array.from({ length: 8 }, () => Array(8).fill(null));

/** Имя клетки ("e4") -> { r, c }. */
function sq(name) {
  return { r: 8 - Number(name[1]), c: 'abcdefgh'.indexOf(name[0]) };
}

/** Собирает состояние из карты { "e1": "wK", ... }. */
function makeState({
  pieces = {},
  turn = 'w',
  castling = {},
  enPassant = null,
  halfmove = 0,
} = {}) {
  const board = emptyBoard();
  for (const [name, code] of Object.entries(pieces)) {
    const { r, c } = sq(name);
    board[r][c] = code;
  }

  const s = {
    board,
    turn,
    selected: null,
    lastMove: null,
    castling: { wK: false, wQ: false, bK: false, bQ: false, ...castling },
    enPassant,
    halfmove,
    fullmove: 1,
    history: [],
    moveLog: [],
    captured: { w: [], b: [] },
    status: 'playing',
    positions: {},
  };
  s.positions[positionKey(s)] = 1;
  return s;
}

const targets = (s, from) => getLegalMoves(s, sq(from)).map((m) => squareName(m)).sort();

// ---------- Стартовая позиция и нотация ----------

test('Стартовая позиция: 32 фигуры, ход белых', () => {
  resetState();
  assert.equal(state.board.flat().filter(Boolean).length, 32);
  assert.equal(state.turn, 'w');
  assert.equal(state.board[6][4], 'wP'); // e2
  assert.equal(state.board[0][4], 'bK'); // e8
  assert.equal(state.status, 'playing');
});

test('makeMove: нотация, смена хода, en passant, счётчик ходов', () => {
  resetState();

  const first = makeMove(state, sq('e2'), sq('e4'));
  assert.ok(first);
  assert.equal(first.notation, 'e2–e4');
  assert.equal(state.turn, 'b');
  assert.equal(state.fullmove, 1);
  assert.deepEqual(state.enPassant, { r: 5, c: 4 });
  assert.equal(state.halfmove, 0);

  const second = makeMove(state, sq('e7'), sq('e5'));
  assert.equal(second.notation, 'e7–e5');
  assert.equal(state.turn, 'w');
  assert.equal(state.fullmove, 2);
});

test('squareName: координаты -> нотация', () => {
  assert.equal(squareName({ r: 7, c: 4 }), 'e1');
  assert.equal(squareName({ r: 0, c: 0 }), 'a8');
  assert.equal(squareName({ r: 4, c: 3 }), 'd4');
});

test('positionKey: зависит от хода и прав рокировки', () => {
  const base = makeState({ pieces: { e1: 'wK', e8: 'bK' } });
  const otherTurn = makeState({ pieces: { e1: 'wK', e8: 'bK' }, turn: 'b' });
  const withCastling = makeState({
    pieces: { e1: 'wK', e8: 'bK' },
    castling: { wK: true },
  });

  assert.notEqual(positionKey(base), positionKey(otherTurn));
  assert.notEqual(positionKey(base), positionKey(withCastling));
});

// ---------- Ходы фигур ----------

test('Пешка: заблокирована своей/чужой фигурой впереди', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK', e2: 'wP', e3: 'bN' } });
  assert.deepEqual(targets(s, 'e2'), []);
});

test('Конь: перепрыгивает фигуры и не бьёт своих', () => {
  const s = makeState({
    pieces: {
      e1: 'wK',
      e8: 'bK',
      b1: 'wN',
      a2: 'wP',
      b2: 'wP',
      c2: 'wP',
      d2: 'wP',
    },
  });
  assert.deepEqual(targets(s, 'b1'), ['a3', 'c3']);
});

test('Ладья: упирается в свои фигуры, бьёт чужие', () => {
  const blocked = makeState({
    pieces: { e1: 'wK', e8: 'bK', a1: 'wR', a2: 'wP' },
  });
  assert.deepEqual(targets(blocked, 'a1'), ['b1', 'c1', 'd1']);

  const capture = makeState({
    pieces: { e1: 'wK', e8: 'bK', a1: 'wR', a3: 'bP' },
  });
  assert.deepEqual(targets(capture, 'a1'), ['a2', 'a3', 'b1', 'c1', 'd1']);
});

// ---------- Спецходы ----------

test('Взятие на проходе: выполняется и снимает пешку', () => {
  resetState();
  makeMove(state, sq('e2'), sq('e4'));
  makeMove(state, sq('a7'), sq('a6'));
  makeMove(state, sq('e4'), sq('e5'));

  const black = makeMove(state, sq('d7'), sq('d5'));
  assert.equal(black.notation, 'd7–d5');
  assert.deepEqual(state.enPassant, { r: 2, c: 3 });

  const capture = makeMove(state, sq('e5'), sq('d6'));
  assert.equal(capture.notation, 'e5xd6');
  assert.equal(state.board[3][3], null); // d5 пуста
  assert.equal(state.board[2][3], 'wP'); // пешка на d6
  assert.deepEqual(state.captured.b, ['bP']);
});

test('Превращение пешки: выбранная фигура и нотация', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK', b7: 'wP' } });
  const result = makeMove(s, sq('b7'), sq('b8'), 'N');

  assert.equal(result.notation, 'b7–b8=К');
  assert.equal(s.board[0][1], 'wN');
});

test('Превращение пешки: неверный тип откатывается к ферзю', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK', b7: 'wP' } });
  makeMove(s, sq('b7'), sq('b8'), 'X');
  assert.equal(s.board[0][1], 'wQ');
});

test('Рокировка: обе стороны и перемещение ладьи', () => {
  const s = makeState({
    pieces: { e1: 'wK', a1: 'wR', h1: 'wR', e8: 'bK' },
    castling: { wK: true, wQ: true },
  });

  const castles = getLegalMoves(s, sq('e1')).filter((m) => m.castle);
  assert.equal(castles.length, 2);

  const result = makeMove(s, sq('e1'), sq('g1'));
  assert.equal(result.notation, 'O-O');
  assert.equal(s.board[7][6], 'wK');
  assert.equal(s.board[7][5], 'wR');
  assert.equal(s.board[7][7], null);
  assert.equal(s.castling.wK, false);
  assert.equal(s.castling.wQ, false);
});

test('Рокировка: запрещена через атакованную клетку', () => {
  const s = makeState({
    pieces: { e1: 'wK', h1: 'wR', a8: 'bK', f8: 'bR' },
    castling: { wK: true, wQ: true },
  });

  const castles = getLegalMoves(s, sq('e1')).filter((m) => m.castle);
  assert.deepEqual(castles, []);
});

// ---------- Шах, мат, пат, ничьи ----------

test('Связанная фигура не может уйти с линии шаха', () => {
  const s = makeState({
    pieces: { e1: 'wK', e2: 'wR', e8: 'bR', a8: 'bK' },
  });

  const moves = targets(s, 'e2');
  assert.ok(moves.includes('e7')); // вдоль линии связки можно
  assert.ok(!moves.includes('d2')); // в сторону — нельзя
});

test('Король под шахом не идёт на атакованную клетку', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bR', a8: 'bK' } });

  assert.equal(isInCheck(s.board, 'w'), true);
  const moves = targets(s, 'e1');
  assert.ok(moves.includes('d1'));
  assert.ok(!moves.includes('e2'));
});

test('Мат: статус checkmate и решётка в нотации', () => {
  const s = makeState({
    pieces: { e1: 'wK', h8: 'bK', g7: 'bP', h7: 'bP', a1: 'wR' },
  });

  const result = makeMove(s, sq('a1'), sq('a8'));
  assert.equal(result.notation, 'Лa1–a8#');
  assert.equal(s.status, 'checkmate');
});

test('Пат: нет ходов, но нет и шаха', () => {
  const s = makeState({
    pieces: { a8: 'bK', c6: 'wK', b6: 'wQ' },
    turn: 'b',
  });

  assert.equal(isInCheck(s.board, 'b'), false);
  assert.equal(hasAnyLegalMove(s, 'b'), false);
  assert.equal(computeStatus(s), 'stalemate');
});

test('Ничья: недостаточно материала', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK' } });
  assert.equal(computeStatus(s), 'draw-material');
});

test('Ничья: правило 50 ходов', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK' }, halfmove: 100 });
  assert.equal(computeStatus(s), 'draw-fifty');
});

test('Ничья: троекратное повторение позиции', () => {
  resetState();
  const shuffle = [
    ['g1', 'f3'],
    ['g8', 'f6'],
    ['f3', 'g1'],
    ['f6', 'g8'],
  ];

  for (let cycle = 0; cycle < 2; cycle += 1) {
    for (const [from, to] of shuffle) {
      const result = makeMove(state, sq(from), sq(to));
      assert.ok(result, `ход ${from}-${to} должен быть легальным`);
    }
  }

  assert.equal(state.status, 'draw-repetition');
});

// ---------- Атаки и отмена ----------

test('isSquareAttacked: пешки атакуют только вперёд', () => {
  const board = emptyBoard();
  board[4][4] = 'wP'; // e4

  assert.equal(isSquareAttacked(board, 3, 3, 'w'), true); // d5
  assert.equal(isSquareAttacked(board, 3, 5, 'w'), true); // f5
  assert.equal(isSquareAttacked(board, 5, 3, 'w'), false); // назад
});

test('findKing: находит короля и возвращает null при отсутствии', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK' } });
  assert.deepEqual(findKing(s.board, 'w'), { r: 7, c: 4 });
  assert.deepEqual(findKing(s.board, 'b'), { r: 0, c: 4 });

  const empty = makeState({});
  assert.equal(findKing(empty.board, 'w'), null);
});

test('Ничья по договорённости: партия завершается и ходы блокируются', () => {
  resetState();
  assert.equal(agreeDraw(state), true);
  assert.equal(state.status, 'draw-agreed');
  assert.equal(makeMove(state, sq('e2'), sq('e4')), null);
  assert.equal(agreeDraw(state), false);
});

test('Сдача: победа достаётся сопернику, ходы блокируются', () => {
  resetState();
  assert.equal(resignGame(state, 'b'), true);
  assert.equal(state.status, 'resign-b');
  assert.equal(makeMove(state, sq('e2'), sq('e4')), null);
  assert.equal(resignGame(state, 'w'), false);

  resetState();
  assert.equal(resignGame(state, 'x'), false);
  assert.equal(state.status, 'playing');
  assert.equal(resignGame(state, 'w'), true);
  assert.equal(state.status, 'resign-w');
});

test('Просрочка времени: победитель определяется по цвету проигравшего', () => {
  resetState();
  assert.equal(timeoutGame(state, 'w'), true);
  assert.equal(state.status, 'timeout-w');
  assert.equal(winningColor('timeout-w', 'w'), 'b');
  assert.equal(makeMove(state, sq('e2'), sq('e4')), null);

  resetState();
  assert.equal(timeoutGame(state, 'x'), false);
  assert.equal(state.status, 'playing');
  assert.equal(timeoutGame(state, 'b'), true);
  assert.equal(state.status, 'timeout-b');
  assert.equal(winningColor('timeout-b', 'b'), 'w');
});

test('Таймаут: недостаточно материала у соперника — ничья', () => {
  const drawCases = [
    { e1: 'wK', e8: 'bK' }, // король против короля
    { e1: 'wK', e8: 'bK', c8: 'bB' }, // король и слон
    { e1: 'wK', e8: 'bK', b8: 'bN' }, // король и конь
    { e1: 'wK', e8: 'bK', c8: 'bB', b1: 'wN' }, // один слон против коня
    { e1: 'wK', e8: 'bK', c8: 'bB', g8: 'bB' }, // два слона одного цвета
  ];

  for (const pieces of drawCases) {
    const s = makeState({ pieces });
    assert.equal(timeoutGame(s, 'w'), true);
    assert.equal(s.status, 'timeout-draw-w');
    assert.equal(winningColor(s.status, s.turn), null);
    assert.equal(hasMatingMaterial(s.board, 'b'), false);
  }
});

test('Таймаут: материала хватает — победа соперника', () => {
  const winCases = [
    { e1: 'wK', e8: 'bK', a7: 'bP' }, // пешка
    { e1: 'wK', e8: 'bK', a8: 'bR' }, // ладья
    { e1: 'wK', e8: 'bK', d8: 'bQ' }, // ферзь
    { e1: 'wK', e8: 'bK', c8: 'bB', b8: 'bN' }, // слон и конь
    { e1: 'wK', e8: 'bK', b8: 'bN', g8: 'bN' }, // два коня
    { e1: 'wK', e8: 'bK', c8: 'bB', f8: 'bB' }, // слоны разного цвета
  ];

  for (const pieces of winCases) {
    const s = makeState({ pieces });
    assert.equal(hasMatingMaterial(s.board, 'b'), true);
    assert.equal(timeoutGame(s, 'w'), true);
    assert.equal(s.status, 'timeout-w');
    assert.equal(winningColor(s.status, s.turn), 'b');
  }
});

test('Таймаут: просрочка чёрных тоже может дать ничью', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK', c1: 'wB' } });
  assert.equal(timeoutGame(s, 'b'), true);
  assert.equal(s.status, 'timeout-draw-b');
  assert.equal(winningColor(s.status, s.turn), null);
});

test('Реванш: игроки меняются сторонами, старое сообщение игнорируется', () => {
  assert.equal(oppositeColor('w'), 'b');
  assert.equal(oppositeColor('b'), 'w');

  assert.equal(isCurrentRematch(0, 0), true);
  assert.equal(isCurrentRematch(1, 1), true);
  // Ответ на прошлую партию не должен менять стороны повторно.
  assert.equal(isCurrentRematch(0, 1), false);
  assert.equal(isCurrentRematch(1, 0), false);
  assert.equal(isCurrentRematch('0', 0), false);
  assert.equal(isCurrentRematch(undefined, 0), false);
});

test('Счёт партии (локальной и сетевой): победа +1, поражение +0, ничья +½', () => {
  const wins = { p1: 0, p2: 0 };
  const sides = { w: 'p1', b: 'p2' };

  assert.equal(winningColor('checkmate', 'b'), 'w');
  assert.equal(winningColor('checkmate', 'w'), 'b');
  assert.equal(winningColor('resign-w', 'w'), 'b');
  assert.equal(winningColor('resign-b', 'b'), 'w');
  assert.equal(winningColor('timeout-w', 'w'), 'b');
  assert.equal(winningColor('timeout-b', 'b'), 'w');
  assert.equal(winningColor('stalemate', 'w'), null);

  applyGameResult(wins, sides, 'checkmate', 'b');
  assert.deepEqual(wins, { p1: 1, p2: 0 });

  applyGameResult(wins, sides, 'resign-w', 'w');
  assert.deepEqual(wins, { p1: 1, p2: 1 });

  applyGameResult(wins, sides, 'draw-material', 'w');
  assert.deepEqual(wins, { p1: 1.5, p2: 1.5 });

  // После реванша стороны меняются, но очки остаются у игроков.
  const swapped = { w: 'p2', b: 'p1' };
  applyGameResult(wins, swapped, 'resign-b', 'b');
  assert.deepEqual(wins, { p1: 1.5, p2: 2.5 });
});

test('formatWins: целые очки и половина', () => {
  assert.equal(formatWins(0), '0');
  assert.equal(formatWins(1), '1');
  assert.equal(formatWins(0.5), '½');
  assert.equal(formatWins(1.5), '1½');
  assert.equal(formatWins(3), '3');
});

test('undoMove: полностью восстанавливает позицию', () => {
  resetState();
  makeMove(state, sq('e2'), sq('e4'));

  assert.equal(undoMove(state), true);
  assert.equal(state.turn, 'w');
  assert.equal(state.board[6][4], 'wP');
  assert.equal(state.board[4][4], null);
  assert.equal(state.history.length, 0);
  assert.equal(state.moveLog.length, 0);
  assert.equal(state.status, 'playing');

  assert.equal(undoMove(state), false);
});

test('makeMove: нелегальный ход отклоняется', () => {
  resetState();
  assert.equal(makeMove(state, sq('e2'), sq('e5')), null);
  assert.equal(state.turn, 'w');
  assert.equal(state.moveLog.length, 0);
});

// ---------- Коды комнат ----------

test('makeRoomCode: цвет в первом символе и 6 случайных', () => {
  assert.equal(makeRoomCode('w', () => 0), 'waaaaaa');
  assert.equal(makeRoomCode('b', () => 0.999999), 'b999999');
  assert.match(makeRoomCode('w'), /^w[a-z2-9]{6}$/);
  assert.match(makeRoomCode('b'), /^b[a-z2-9]{6}$/);
});

test('parseRoomCode: сырой код приводится к нижнему регистру', () => {
  assert.deepEqual(parseRoomCode('W7K4M2P'), {
    code: 'w7k4m2p',
    roomId: 'w7k4m2p',
    hostColor: 'w',
  });
  assert.equal(parseRoomCode('  bAbC234  ').hostColor, 'b');
});

test('parseRoomCode: ссылка с #join= и ?join=', () => {
  assert.equal(parseRoomCode('https://example.com/#join=w7k4m2p').code, 'w7k4m2p');
  assert.equal(parseRoomCode('https://example.com/play?join=babc234').code, 'babc234');
  assert.equal(parseRoomCode('?join=wabc234').code, 'wabc234');
  assert.equal(parseRoomCode('#join=wabc234').hostColor, 'w');
});

test('parseRoomCode: мусор и неверная длина отклоняются', () => {
  assert.equal(parseRoomCode(''), null);
  assert.equal(parseRoomCode('hello'), null);
  assert.equal(parseRoomCode('w12345'), null);
  assert.equal(parseRoomCode('x1234567'), null);
  assert.equal(parseRoomCode('w12345678'), null);
});

test('parseSignalUrl: wss по умолчанию, порт 443, path /', () => {
  assert.deepEqual(parseSignalUrl('wss://signal.example.com'), {
    host: 'signal.example.com',
    port: 443,
    path: '/',
    secure: true,
    key: 'peerjs',
    label: 'wss://signal.example.com/',
  });
  const bare = parseSignalUrl('signal.example.com');
  assert.equal(bare.host, 'signal.example.com');
  assert.equal(bare.port, 443);
  assert.equal(bare.secure, true);
});

test('parseSignalUrl: порт, путь и ключ', () => {
  const server = parseSignalUrl('wss://example.com:8443/myapp?key=secret');
  assert.equal(server.port, 8443);
  assert.equal(server.path, '/myapp/');
  assert.equal(server.key, 'secret');
  assert.equal(server.label, 'wss://example.com:8443/myapp/');

  const http = parseSignalUrl('ws://localhost:9000/peer/');
  assert.equal(http.secure, false);
  assert.equal(http.port, 9000);
  assert.equal(http.path, '/peer/');
  assert.equal(parseSignalUrl('http://localhost:9000').port, 9000);
});

test('parseSignalUrl: мусор отклоняется', () => {
  assert.equal(parseSignalUrl(''), null);
  assert.equal(parseSignalUrl('   '), null);
  assert.equal(parseSignalUrl('ftp://example.com'), null);
  assert.equal(parseSignalUrl('wss://'), null);
});

test('signalServerCandidates: ?signal= впереди, PeerJS Cloud последним', () => {
  const list = signalServerCandidates('?signal=wss://signal.example.com', []);
  assert.equal(list.length, 2);
  assert.equal(list[0].host, 'signal.example.com');
  assert.equal(list[1].label, 'PeerJS Cloud');
});

test('signalServerCandidates: порядок, повторы и пустой search', () => {
  const list = signalServerCandidates(
    '?signal=wss://a.example.com&signal=wss://b.example.com:9443',
    ['wss://c.example.com'],
  );
  assert.deepEqual(
    list.map((server) => server.host),
    ['a.example.com', 'b.example.com', 'c.example.com', '0.peerjs.com'],
  );

  const deduped = signalServerCandidates('?signal=wss://0.peerjs.com', []);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].host, '0.peerjs.com');

  const fallback = signalServerCandidates('', []);
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].port, 443);
  assert.equal(fallback[0].secure, true);
  assert.equal(fallback[0].cloud, true);
});

test('signalServerCandidates: свой сервер из конфига идёт перед облаком', () => {
  const list = signalServerCandidates('', ['wss://chaos-chess-signal.onrender.com']);
  assert.equal(list.length, 2);
  assert.equal(list[0].host, 'chaos-chess-signal.onrender.com');
  assert.equal(list[0].port, 443);
  assert.equal(list[0].secure, true);
  assert.equal(list[0].path, '/');
  assert.equal(list[1].cloud, true);
});

// ---------- Ходы заранее (premove) ----------

const premoveTargets = (s, premoves, color, from) =>
  getPremoveMoves(s, premoves, color, sq(from)).map((m) => squareName(m)).sort();

test('buildPremovePreview: ход заранее меняет предсказанную позицию и карту клеток', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e2: 'wP' },
    turn: 'b', // сейчас ход соперника
  });

  const preview = buildPremovePreview(s, [{ from: sq('e2'), to: sq('e4') }], 'w');
  assert.equal(preview.state.board[4][4], 'wP');
  assert.deepEqual(preview.map.get('6,4'), sq('e4'));
  assert.deepEqual(premoveTargets(s, [{ from: sq('e2'), to: sq('e4') }], 'w', 'e2'), ['d5', 'e5', 'f5']);
});

test('buildPremovePreview: цепочка ходов заранее строится по порядку', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e2: 'wP' },
    turn: 'b',
  });
  const premoves = [
    { from: sq('e2'), to: sq('e4') },
    { from: sq('e4'), to: sq('e5') },
  ];

  const preview = buildPremovePreview(s, premoves, 'w');
  assert.equal(preview.state.board[3][4], 'wP'); // пешка уже на e5
  assert.deepEqual(preview.map.get('6,4'), sq('e5'));
  assert.deepEqual(premoveTargets(s, premoves, 'w', 'e2'), ['d6', 'e6', 'f6']);
  // Исходное состояние не изменилось.
  assert.equal(s.board[6][4], 'wP');
  assert.equal(s.turn, 'b');
});

test('buildPremovePreview: битая в цепочке фигура теряет связь с клеткой', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', d1: 'wB', b3: 'bP' },
    turn: 'b',
  });
  const premoves = [{ from: sq('d1'), to: sq('b3') }];
  const preview = buildPremovePreview(s, premoves, 'w');

  assert.equal(preview.state.board[5][1], 'wB'); // слон на b3
  assert.deepEqual(preview.map.get('7,3'), sq('b3'));
  assert.equal(preview.map.has('5,1'), false); // клетка битой чёрной пешки
});

test('executePremoveChain: выполняется один ход за вызов, остаток ждёт ответа', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e2: 'wP', d7: 'bP' },
    turn: 'w',
  });
  const premoves = [
    { from: sq('e2'), to: sq('e4') },
    { from: sq('e4'), to: sq('e5') },
  ];

  const first = executePremoveChain(s, premoves, 'w');
  assert.equal(first.played.length, 1);
  assert.equal(first.played[0].notation, 'e2–e4');
  assert.equal(first.played[0].ply, 0);
  assert.equal(first.remaining.length, 1);
  assert.equal(s.board[4][4], 'wP');
  assert.equal(s.turn, 'b');

  // Соперник отвечает — очередь продолжается.
  assert.ok(makeMove(s, sq('d7'), sq('d5')));
  const second = executePremoveChain(s, first.remaining, 'w');
  assert.equal(second.played.length, 1);
  assert.equal(second.played[0].notation, 'e4–e5');
  assert.equal(second.remaining.length, 0);
  assert.equal(s.board[3][4], 'wP');
});

test('executePremoveChain: невозможный ход обрывает всю цепочку', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e2: 'wP', e7: 'bP' },
    turn: 'w',
  });
  const premoves = [
    { from: sq('e2'), to: sq('e4') },
    { from: sq('e4'), to: sq('e5') },
  ];

  const first = executePremoveChain(s, premoves, 'w');
  assert.equal(first.played.length, 1);
  assert.equal(first.remaining.length, 1);

  // Соперник запирает поле e5 — второй ход заранее невозможен.
  assert.ok(makeMove(s, sq('e7'), sq('e5')));
  const second = executePremoveChain(s, first.remaining, 'w');
  assert.equal(second.played.length, 0);
  assert.deepEqual(second.remaining, []);
  assert.equal(s.turn, 'w'); // ход остался за нами
});

test('executePremoveChain: битая по пути фигура рвёт цепочку', () => {
  const s = makeState({
    pieces: { a1: 'wK', e4: 'wN', h8: 'bK', e8: 'bR' },
    turn: 'b',
  });

  // Соперник бьёт коня, который должен был пойти заранее.
  assert.ok(makeMove(s, sq('e8'), sq('e4')));
  const result = executePremoveChain(s, [{ from: sq('e4'), to: sq('f6') }], 'w');
  assert.equal(result.played.length, 0);
  assert.deepEqual(result.remaining, []);
});

test('executePremoveChain: не свой ход — очередь не тратится', () => {
  const s = makeState({ pieces: { e1: 'wK', e8: 'bK', e2: 'wP' }, turn: 'b' });
  const premoves = [{ from: sq('e2'), to: sq('e4') }];

  const result = executePremoveChain(s, premoves, 'w');
  assert.equal(result.played.length, 0);
  assert.equal(result.remaining.length, 1);
  assert.equal(s.board[6][4], 'wP');
});

test('getPremoveMoves: для пустой/чужой клетки ходов нет', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e2: 'wP' },
    turn: 'b',
  });

  assert.deepEqual(getPremoveMoves(s, [], 'w', sq('e4')), []);
  assert.deepEqual(getPremoveMoves(s, [], 'w', sq('e8')), []);
});

test('buildPremovePreview: одна фигура может идти в цепочке несколько раз', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', g1: 'wN', a2: 'wP', a7: 'bP' },
    turn: 'b',
  });
  const premoves = [
    { from: sq('g1'), to: sq('f3') },
    { from: sq('f3'), to: sq('g5') },
  ];

  const preview = buildPremovePreview(s, premoves, 'w');
  assert.equal(preview.state.board[3][6], 'wN'); // конь на g5
  assert.deepEqual(preview.map.get('7,6'), sq('g5'));
  assert.deepEqual(premoveTargets(s, premoves, 'w', 'g1'), [
    'e4', 'e6', 'f3', 'f7', 'h3', 'h7',
  ]);
});

test('isPremoveReversal: возврат фигуры отменяет последний ход заранее', () => {
  const premoves = [{ from: sq('e2'), to: sq('e4') }];
  assert.equal(isPremoveReversal(premoves, sq('e4'), sq('e2')), true);
  // Другой ход той же фигуры — это не возврат.
  assert.equal(isPremoveReversal(premoves, sq('e4'), sq('e5')), false);
  // Не та фигура.
  assert.equal(isPremoveReversal(premoves, sq('d4'), sq('d2')), false);
  assert.equal(isPremoveReversal([], sq('e4'), sq('e2')), false);
});

test('isPremoveReversal: отменяется только последний ход цепочки', () => {
  const premoves = [
    { from: sq('e2'), to: sq('e4') },
    { from: sq('g1'), to: sq('f3') },
  ];
  assert.equal(isPremoveReversal(premoves, sq('f3'), sq('g1')), true);
  // Пешка двигалась раньше — её возврат не снимает последний ход коня.
  assert.equal(isPremoveReversal(premoves, sq('e4'), sq('e2')), false);
});

test('isPremoveReversal: в цепочке одной фигуры возврат снимает один шаг', () => {
  const premoves = [
    { from: sq('g1'), to: sq('f3') },
    { from: sq('f3'), to: sq('g5') },
  ];
  assert.equal(isPremoveReversal(premoves, sq('g5'), sq('f3')), true);
  assert.equal(isPremoveReversal(premoves, sq('g5'), sq('g1')), false);
});

test('getPremoveMoves: пешка может пойти заранее по диагонали на пустую клетку', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e4: 'wP' },
    turn: 'b',
  });

  assert.deepEqual(premoveTargets(s, [], 'w', 'e4'), ['d5', 'e5', 'f5']);
});

test('buildPremovePreview: диагональный ход пешки на пустую клетку строится в цепочку', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e2: 'wP' },
    turn: 'b',
  });
  const premoves = [
    { from: sq('e2'), to: sq('e4') },
    { from: sq('e4'), to: sq('d5') },
    { from: sq('d5'), to: sq('d6') },
  ];

  const preview = buildPremovePreview(s, premoves, 'w');
  assert.equal(preview.state.board[2][3], 'wP'); // пешка уже на d6
  assert.deepEqual(preview.map.get('6,4'), sq('d6'));
  assert.deepEqual(premoveTargets(s, premoves, 'w', 'e2'), ['c7', 'd7', 'e7']);
  assert.equal(s.board[6][4], 'wP'); // исходная позиция не изменилась
});

test('executePremoveChain: диагональный ход пешки заранее бьёт фигуру соперника', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e4: 'wP', d7: 'bP' },
    turn: 'b',
  });
  const premoves = [{ from: sq('e4'), to: sq('d5') }];

  // Соперник сам ставит пешку на d5 — ход заранее становится взятием.
  assert.ok(makeMove(s, sq('d7'), sq('d5')));
  const result = executePremoveChain(s, premoves, 'w');

  assert.equal(result.played.length, 1);
  assert.equal(result.played[0].notation, 'e4xd5');
  assert.equal(s.board[3][3], 'wP');
});

test('executePremoveChain: диагональный ход пешки на пустую клетку не выполняется', () => {
  const s = makeState({
    pieces: { e1: 'wK', e8: 'bK', e4: 'wP' },
    turn: 'w',
  });
  const result = executePremoveChain(s, [{ from: sq('e4'), to: sq('d5') }], 'w');

  assert.equal(result.played.length, 0);
  assert.equal(result.remaining.length, 0);
  assert.equal(s.board[4][4], 'wP');
});

// ---------- Контроль времени ----------

test('Контроль времени: готовые категории и популярные варианты', () => {
  assert.deepEqual(
    TIME_CONTROL_GROUPS.map((group) => group.id),
    ['bullet', 'blitz', 'rapid', 'classic', 'none'],
  );

  for (const group of TIME_CONTROL_GROUPS) {
    if (group.id === 'none') {
      assert.deepEqual(group.options, [null]);
      continue;
    }
    assert.equal(group.options.length, 3);
    assert.ok(group.options.some((option) => option.increment > 0));
    assert.ok(group.options.every((option) => option.base > 0));
  }
});

test('Контроль времени: нормализация, подписи и сравнение', () => {
  assert.deepEqual(normalizeTimeControl({ base: 300, increment: 0 }), {
    base: 300,
    increment: 0,
  });
  assert.deepEqual(normalizeTimeControl({ base: 5.4, increment: 2.6 }), {
    base: 5,
    increment: 3,
  });
  assert.equal(normalizeTimeControl(null), null);
  assert.equal(normalizeTimeControl({ base: 0, increment: 5 }), null);
  assert.equal(normalizeTimeControl({ base: 'abc', increment: 0 }), null);

  assert.equal(sameTimeControl({ base: 600, increment: 0 }, { base: 600, increment: 0 }), true);
  assert.equal(sameTimeControl({ base: 600, increment: 0 }, { base: 600, increment: 5 }), false);
  assert.equal(sameTimeControl(null, null), true);
  assert.equal(sameTimeControl(null, { base: 60, increment: 0 }), false);

  assert.equal(timeControlLabel({ base: 300, increment: 2 }), '5+2');
  assert.equal(timeControlLabel({ base: 90, increment: 0 }), '1:30+0');
  assert.equal(timeControlLabel(null), 'Без таймера');
});

test('Часы: списание времени, инкремент и передача хода', () => {
  const clock = createClock({ base: 300, increment: 5 });
  assert.equal(clock.remaining.w, 300000);
  assert.equal(clock.remaining.b, 300000);

  const start = 1_000_000;
  startClock(clock, 'w', start);
  assert.equal(clock.running, 'w');
  assert.equal(clockRemaining(clock, 'w', start + 65000), 235000);
  assert.equal(clockRemaining(clock, 'b', start + 65000), 300000);

  playClockMove(clock, 'w', start + 65000);
  assert.equal(clock.running, 'b');
  assert.equal(clock.remaining.w, 240000); // 235 с + 5 с инкремента
  assert.equal(clockRemaining(clock, 'b', start + 70000), 295000);

  pauseClock(clock, start + 70000);
  assert.equal(clock.running, null);
  assert.equal(clock.remaining.b, 295000);
  assert.equal(clockRemaining(clock, 'b', start + 90000), 295000);

  const finished = createClock({ base: 3, increment: 0 });
  startClock(finished, 'w', 0);
  assert.equal(flaggedColor(finished, 2999), null);
  assert.equal(flaggedColor(finished, 3000), 'w');
});

test('Часы: формат времени', () => {
  assert.equal(formatClock(300000), '5:00');
  assert.equal(formatClock(65000), '1:05');
  assert.equal(formatClock(20000), '0:20');
  assert.equal(formatClock(19999), '0:19.9');
  assert.equal(formatClock(9400), '0:09.4');
  assert.equal(formatClock(0), '0:00.0');
  assert.equal(formatClock(3600000), '60:00');
});
