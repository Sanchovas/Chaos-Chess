import { state, resetState } from './state.js';
import {
  getLegalMoves,
  makeMove,
  undoMove,
  isInCheck,
  findKing,
  squareName,
} from './chessRules.js';

const boardEl = document.getElementById('board');
const boardOverlayEl = document.getElementById('board-overlay');
const overlayTextEl = document.getElementById('overlay-text');
const overlayRestartBtn = document.getElementById('overlay-restart');
const statusEl = document.getElementById('status');
const moveListEl = document.getElementById('move-list');
const capturedWEl = document.getElementById('captured-w');
const capturedBEl = document.getElementById('captured-b');
const undoBtn = document.getElementById('undo');
const restartBtn = document.getElementById('restart');
const promotionModal = document.getElementById('promotion-modal');
const promotionOptions = document.getElementById('promotion-options');

const SYMBOLS = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
};

const PIECE_NAMES = {
  K: 'король', Q: 'ферзь', R: 'ладья', B: 'слон', N: 'конь', P: 'пешка',
};

const PROMOTION_TYPES = ['Q', 'R', 'B', 'N'];

// Ожидающее превращение пешки: { from, to }.
let pendingPromotion = null;

function isGameOver() {
  return state.status !== 'playing';
}

function sideName(color) {
  return color === 'w' ? 'белые' : 'чёрные';
}

function statusText() {
  switch (state.status) {
    case 'checkmate':
      return `Мат! Победили ${sideName(state.turn === 'w' ? 'b' : 'w')}`;
    case 'stalemate':
      return 'Пат — ничья';
    case 'draw-material':
      return 'Ничья: недостаточно материала';
    case 'draw-fifty':
      return 'Ничья: правило 50 ходов';
    case 'draw-repetition':
      return 'Ничья: троекратное повторение';
    default: {
      const check = isInCheck(state.board, state.turn);
      return `Ход: ${sideName(state.turn)}${check ? ' · шах!' : ''}`;
    }
  }
}

function render() {
  renderBoard();
  renderStatus();
  renderMoveList();
  renderCaptured();
  renderOverlay();
  undoBtn.disabled = state.history.length === 0;
}

function renderBoard() {
  const selectedMoves = state.selected ? getLegalMoves(state, state.selected) : [];
  const moveIndex = new Map(selectedMoves.map((move) => [`${move.r},${move.c}`, move]));
  const checkedKing = isInCheck(state.board, state.turn)
    ? findKing(state.board, state.turn)
    : null;

  boardEl.innerHTML = '';

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = state.board[r][c];
      const cell = document.createElement('div');
      cell.className = `cell ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
      cell.setAttribute('role', 'gridcell');

      if (state.selected && state.selected.r === r && state.selected.c === c) {
        cell.classList.add('selected');
      }

      if (
        state.lastMove &&
        ((state.lastMove.from.r === r && state.lastMove.from.c === c) ||
          (state.lastMove.to.r === r && state.lastMove.to.c === c))
      ) {
        cell.classList.add('last-move');
      }

      if (checkedKing && checkedKing.r === r && checkedKing.c === c) {
        cell.classList.add('check');
      }

      const move = moveIndex.get(`${r},${c}`);
      if (move) {
        // Взятие — либо фигура на клетке, либо взятие на проходе.
        cell.classList.add(piece || move.enPassant ? 'capture' : 'move');
      }

      if (piece) {
        const span = document.createElement('span');
        span.textContent = SYMBOLS[piece];
        span.className = piece[0] === 'w' ? 'piece-w' : 'piece-b';
        cell.appendChild(span);
      }

      const square = squareName({ r, c });
      const pieceLabel = piece ? `, ${PIECE_NAMES[piece[1]]}` : '';
      cell.setAttribute('aria-label', `${square}${pieceLabel}`);
      cell.addEventListener('click', () => handleCellClick(r, c));
      boardEl.appendChild(cell);
    }
  }
}

function renderStatus() {
  statusEl.classList.remove('check', 'result');
  statusEl.textContent = statusText();

  if (state.status === 'playing' && isInCheck(state.board, state.turn)) {
    statusEl.classList.add('check');
  } else if (isGameOver()) {
    statusEl.classList.add('result');
  }
}

function renderMoveList() {
  moveListEl.innerHTML = '';

  if (state.moveLog.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'move-empty';
    empty.textContent = 'Пока нет ходов';
    moveListEl.appendChild(empty);
    return;
  }

  for (let i = 0; i < state.moveLog.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';

    const number = document.createElement('span');
    number.className = 'move-num';
    number.textContent = `${i / 2 + 1}.`;

    const white = document.createElement('span');
    white.textContent = state.moveLog[i] || '';

    const black = document.createElement('span');
    black.textContent = state.moveLog[i + 1] || '';

    row.append(number, white, black);
    moveListEl.appendChild(row);
  }

  moveListEl.scrollTop = moveListEl.scrollHeight;
}

function renderCaptured() {
  capturedWEl.innerHTML = '';
  capturedBEl.innerHTML = '';

  // Белые захватили чёрные фигуры.
  for (const piece of state.captured.b) {
    const span = document.createElement('span');
    span.className = 'piece-b';
    span.textContent = SYMBOLS[piece];
    capturedWEl.appendChild(span);
  }

  // Чёрные захватили белые фигуры.
  for (const piece of state.captured.w) {
    const span = document.createElement('span');
    span.className = 'piece-w';
    span.textContent = SYMBOLS[piece];
    capturedBEl.appendChild(span);
  }
}

function renderOverlay() {
  if (isGameOver()) {
    overlayTextEl.textContent = statusText();
    boardOverlayEl.hidden = false;
  } else {
    boardOverlayEl.hidden = true;
  }
}

function handleCellClick(r, c) {
  if (pendingPromotion || isGameOver()) return;

  const piece = state.board[r][c];

  // Выбор своей фигуры (повторный клик снимает выбор).
  if (piece && piece[0] === state.turn) {
    if (state.selected && state.selected.r === r && state.selected.c === c) {
      state.selected = null;
    } else {
      state.selected = { r, c };
    }
    render();
    return;
  }

  if (!state.selected) return;

  const move = getLegalMoves(state, state.selected).find(
    (candidate) => candidate.r === r && candidate.c === c,
  );

  if (!move) {
    state.selected = null;
    render();
    return;
  }

  if (move.promotion) {
    pendingPromotion = {
      from: { ...state.selected },
      to: { r, c },
    };
    showPromotionModal();
    return;
  }

  makeMove(state, state.selected, { r, c });
  render();
}

function showPromotionModal() {
  const color = state.turn;
  promotionOptions.innerHTML = '';

  for (const type of PROMOTION_TYPES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'promotion-btn';
    button.title = PIECE_NAMES[type];
    button.setAttribute('aria-label', PIECE_NAMES[type]);

    const span = document.createElement('span');
    span.className = color === 'w' ? 'piece-w' : 'piece-b';
    span.textContent = SYMBOLS[color + type];
    button.appendChild(span);

    button.addEventListener('click', () => choosePromotion(type));
    promotionOptions.appendChild(button);
  }

  promotionModal.hidden = false;
}

function choosePromotion(type) {
  if (!pendingPromotion) return;

  const { from, to } = pendingPromotion;
  pendingPromotion = null;
  promotionModal.hidden = true;

  makeMove(state, from, to, type);
  render();
}

function cancelPromotion() {
  if (!pendingPromotion) return;
  pendingPromotion = null;
  promotionModal.hidden = true;
  state.selected = null;
  render();
}

function restart() {
  pendingPromotion = null;
  promotionModal.hidden = true;
  resetState();
  render();
}

undoBtn.addEventListener('click', () => {
  if (undoMove(state)) render();
});

restartBtn.addEventListener('click', restart);
overlayRestartBtn.addEventListener('click', restart);

promotionModal.addEventListener('click', (event) => {
  if (event.target === promotionModal) cancelPromotion();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (pendingPromotion) {
      cancelPromotion();
    } else if (state.selected) {
      state.selected = null;
      render();
    }
    return;
  }

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (!pendingPromotion && undoMove(state)) render();
  }
});

render();
