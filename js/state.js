import { positionKey } from './chessRules.js?v=6';

const INITIAL_BOARD = [
  ['bR', 'bN', 'bB', 'bQ', 'bK', 'bB', 'bN', 'bR'],
  ['bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP', 'bP'],
  [null, null, null, null, null, null, null, null],
  [null, null, null, null, null, null, null, null],
  [null, null, null, null, null, null, null, null],
  [null, null, null, null, null, null, null, null],
  ['wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP', 'wP'],
  ['wR', 'wN', 'wB', 'wQ', 'wK', 'wB', 'wN', 'wR'],
];

export const state = {
  board: [],
  turn: 'w', // 'w' — белые, 'b' — чёрные
  selected: null, // { r, c } выбранной клетки
  lastMove: null, // { from: { r, c }, to: { r, c } }
  castling: { wK: true, wQ: true, bK: true, bQ: true },
  enPassant: null, // { r, c } — клетка взятия на проходе
  halfmove: 0, // счётчик полуходов без пешек и взятий
  fullmove: 1,
  history: [], // снимки для отмены ходов
  moveLog: [], // нотация сыгранных ходов
  captured: { w: [], b: [] }, // коды съеденных фигур по цвету
  status: 'playing',
  positions: {}, // ключ позиции -> количество повторений
};

/** Сбрасывает партию к начальной позиции. */
export function resetState() {
  state.board = INITIAL_BOARD.map((row) => row.slice());
  state.turn = 'w';
  state.selected = null;
  state.lastMove = null;
  state.castling = { wK: true, wQ: true, bK: true, bQ: true };
  state.enPassant = null;
  state.halfmove = 0;
  state.fullmove = 1;
  state.history = [];
  state.moveLog = [];
  state.captured = { w: [], b: [] };
  state.status = 'playing';
  state.positions = {};
  state.positions[positionKey(state)] = 1;
}

resetState();
