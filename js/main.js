import { state } from './state.js';
import { isValidMove } from './chessRules.js';

const boardEl = document.getElementById('board');
const statusEl = document.getElementById('status');

const SYMBOLS = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟'
};

function render() {
  boardEl.innerHTML = '';
  statusEl.textContent = `Ход: ${state.turn === 'w' ? 'Белые' : 'Черные'}`;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = document.createElement('div');
      cell.className = `cell ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;

      if (state.selected && state.selected.r === r && state.selected.c === c) {
        cell.classList.add('selected');
      }

      const piece = state.board[r][c];
      if (piece) {
        const span = document.createElement('span');
        span.textContent = SYMBOLS[piece];
        span.className = piece[0] === 'w' ? 'piece-w' : 'piece-b';
        cell.appendChild(span);
      }

      cell.addEventListener('click', () => handleCellClick(r, c));
      boardEl.appendChild(cell);
    }
  }
}

function handleCellClick(r, c) {
  const clickedPiece = state.board[r][c];

  // 1. Выбор своей фигуры
  if (clickedPiece && clickedPiece[0] === state.turn) {
    state.selected = { r, c };
    render();
    return;
  }

  // 2. Попытка сделать ход выбранной фигурой
  if (state.selected) {
    const { r: fromR, c: fromC } = state.selected;

    if (isValidMove(state.board, state.selected, { r, c })) {
      const movingPiece = state.board[fromR][fromC];

      // Превращение пешки в ферзя на последней горизонтали
      if (movingPiece === 'wP' && r === 0) state.board[r][c] = 'wQ';
      else if (movingPiece === 'bP' && r === 7) state.board[r][c] = 'bQ';
      else state.board[r][c] = movingPiece;

      state.board[fromR][fromC] = null;
      state.turn = state.turn === 'w' ? 'b' : 'w';
    }

    state.selected = null;
    render();
  }
}

render();
