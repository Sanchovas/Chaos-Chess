import { state, resetState } from './state.js?v=6';
import {
  getLegalMoves,
  makeMove,
  undoMove,
  isInCheck,
  findKing,
  squareName,
  agreeDraw,
  resignGame,
  timeoutGame,
} from './chessRules.js?v=6';
import { OnlineGame, parseRoomCode, signalServerCandidates } from './network.js?v=7';
import {
  buildPremovePreview,
  getPremoveMoves,
  executePremoveChain,
  isPremoveReversal,
} from './premove.js?v=5';
import { oppositeColor, isCurrentRematch } from './rematch.js?v=1';
import { applyGameResult, formatWins } from './score.js?v=2';
import {
  TIME_CONTROL_GROUPS,
  DEFAULT_TIME_CONTROL,
  MIN_BASE_SECONDS,
  MAX_BASE_SECONDS,
  MAX_INCREMENT_SECONDS,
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
} from './timeControl.js?v=1';

const boardEl = document.getElementById('board');
const boardArrowsEl = document.getElementById('board-arrows');
const undoPremoveBtn = document.getElementById('undo-premove');
const drawToggleBtn = document.getElementById('draw-toggle');
const boardOverlayEl = document.getElementById('board-overlay');
const overlayTextEl = document.getElementById('overlay-text');
const overlayRematchBtn = document.getElementById('overlay-rematch');
const overlayLeaveBtn = document.getElementById('overlay-leave');
const statusEl = document.getElementById('status');
const netBadgeEl = document.getElementById('net-badge');
const friendBtn = document.getElementById('friend-btn');
const appearanceBtn = document.getElementById('appearance-btn');
const flipBoardBtn = document.getElementById('flip-board');
const appearanceModal = document.getElementById('appearance-modal');
const appearanceCloseBtn = document.getElementById('appearance-close');
const appearanceResetBtn = document.getElementById('appearance-reset');
const pieceSetOptionsEl = document.getElementById('piece-set-options');
const boardThemeOptionsEl = document.getElementById('board-theme-options');
const moveListEl = document.getElementById('move-list');
const historyPrevBtn = document.getElementById('history-prev');
const historyNextBtn = document.getElementById('history-next');
const historyPositionEl = document.getElementById('history-position');
const capturedTopEl = document.getElementById('captured-top');
const capturedBottomEl = document.getElementById('captured-bottom');
const capturedTopAdvEl = document.getElementById('captured-top-adv');
const capturedBottomAdvEl = document.getElementById('captured-bottom-adv');
const scoreTopEl = document.getElementById('score-top');
const scoreBottomEl = document.getElementById('score-bottom');
const clockTopEl = document.getElementById('clock-top');
const clockBottomEl = document.getElementById('clock-bottom');
const undoBtn = document.getElementById('undo');
const offerDrawBtn = document.getElementById('offer-draw');
const restartBtn = document.getElementById('restart');
const leaveGameBtn = document.getElementById('leave-game');
const promotionModal = document.getElementById('promotion-modal');
const promotionOptions = document.getElementById('promotion-options');
const confirmModal = document.getElementById('confirm-modal');
const confirmTitle = document.getElementById('confirm-title');
const confirmText = document.getElementById('confirm-text');
const confirmYesBtn = document.getElementById('confirm-yes');
const confirmNoBtn = document.getElementById('confirm-no');
const lobbyModal = document.getElementById('lobby-modal');
const lobbyCloseBtn = document.getElementById('lobby-close');
const lobbyStepChoose = document.getElementById('lobby-step-choose');
const lobbyStepCreate = document.getElementById('lobby-step-create');
const lobbyStepJoin = document.getElementById('lobby-step-join');
const lobbyCreateBtn = document.getElementById('lobby-create');
const lobbyJoinBtn = document.getElementById('lobby-join');
const createGameBtn = document.getElementById('create-game');
const inviteBox = document.getElementById('invite-box');
const inviteLinkEl = document.getElementById('invite-link');
const inviteCodeEl = document.getElementById('invite-code');
const inviteTimeEl = document.getElementById('invite-time');
const timeControlPickerEl = document.getElementById('time-control-picker');
const customMinutesEl = document.getElementById('custom-minutes');
const customIncrementEl = document.getElementById('custom-increment');
const createStatusEl = document.getElementById('create-status');
const joinCodeEl = document.getElementById('join-code');
const joinGameBtn = document.getElementById('join-game');
const joinStatusEl = document.getElementById('join-status');
const joinErrorEl = document.getElementById('join-error');

const rankLabels = [...document.querySelectorAll('.rank-labels span')];
const fileLabels = [...document.querySelectorAll('.file-labels span')];

const PIECE_NAMES = {
  K: 'король', Q: 'ферзь', R: 'ладья', B: 'слон', N: 'конь', P: 'пешка',
};

const PROMOTION_TYPES = ['Q', 'R', 'B', 'N'];

// ---------- Оформление ----------

const PIECE_SETS = {
  tatiana: {
    name: 'Tatiana',
    author: 'sadsnake1',
    license: 'CC BY-NC-SA 4.0',
  },
  chessnut: {
    name: 'Chessnut',
    author: 'Alexis Luengas',
    license: 'Apache 2.0',
  },
  fantasy: {
    name: 'Fantasy',
    author: 'Maurizio Monge',
    license: 'MIT',
  },
  rhosgfx: {
    name: 'RhosGFX',
    author: 'RhosGFX',
    license: 'CC0 1.0',
  },
};

const BOARD_THEMES = {
  classic: 'Классика',
  teal: 'Зелёная',
  wood: 'Дерево',
  blue: 'Синяя',
  night: 'Ночная',
};

const DEFAULT_PIECE_SET = 'tatiana';
const DEFAULT_BOARD_THEME = 'classic';
const APPEARANCE_KEY = 'chaos-chess-appearance';

const appearance = {
  pieceSet: DEFAULT_PIECE_SET,
  boardTheme: DEFAULT_BOARD_THEME,
};

function loadAppearance() {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved && PIECE_SETS[saved.pieceSet]) {
      appearance.pieceSet = saved.pieceSet;
    }
    if (saved && BOARD_THEMES[saved.boardTheme]) {
      appearance.boardTheme = saved.boardTheme;
    }
  } catch {
    // Повреждённые настройки — просто используем значения по умолчанию.
  }
}

function saveAppearance() {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
  } catch {
    // localStorage может быть недоступен (приватный режим) — не мешаем игре.
  }
}

function applyAppearance() {
  document.documentElement.dataset.boardTheme = appearance.boardTheme;
  document.documentElement.dataset.pieceSet = appearance.pieceSet;
}

function pieceSrc(piece) {
  return `assets/pieces/${appearance.pieceSet}/${piece}.svg`;
}

function createPieceImage(piece, className) {
  const img = document.createElement('img');
  img.src = pieceSrc(piece);
  img.alt = '';
  img.className = className;
  img.draggable = false;
  return img;
}

// Порядок и стоимость фигур для строки съеденных.
const CAPTURE_ORDER = ['P', 'N', 'B', 'R', 'Q', 'K'];
const PIECE_VALUES = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

function sortCaptured(pieces) {
  return [...(pieces || [])].sort(
    (a, b) => CAPTURE_ORDER.indexOf(a[1]) - CAPTURE_ORDER.indexOf(b[1]),
  );
}

function materialValue(pieces) {
  return pieces.reduce((sum, piece) => sum + (PIECE_VALUES[piece[1]] || 0), 0);
}

function renderAppearanceOptions() {
  pieceSetOptionsEl.innerHTML = '';
  for (const [id, set] of Object.entries(PIECE_SETS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'piece-set-option';
    if (id === appearance.pieceSet) button.classList.add('selected');
    button.setAttribute('aria-pressed', String(id === appearance.pieceSet));

    const preview = document.createElement('span');
    preview.className = 'piece-set-preview';
    for (const piece of ['wN', 'bK']) {
      const img = document.createElement('img');
      img.src = `assets/pieces/${id}/${piece}.svg`;
      img.alt = '';
      preview.appendChild(img);
    }

    const meta = document.createElement('span');
    meta.className = 'piece-set-meta';
    const name = document.createElement('span');
    name.className = 'piece-set-name';
    name.textContent = set.name;
    meta.append(name);
    button.append(preview, meta);

    button.addEventListener('click', () => {
      appearance.pieceSet = id;
      applyAppearance();
      saveAppearance();
      renderAppearanceOptions();
      render();
    });
    pieceSetOptionsEl.appendChild(button);
  }

  boardThemeOptionsEl.innerHTML = '';
  for (const [id, label] of Object.entries(BOARD_THEMES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'board-theme-option';
    button.dataset.theme = id;
    if (id === appearance.boardTheme) button.classList.add('selected');
    button.setAttribute('aria-pressed', String(id === appearance.boardTheme));

    const swatch = document.createElement('span');
    swatch.className = 'theme-swatch';
    for (let i = 0; i < 4; i += 1) {
      swatch.appendChild(document.createElement('span'));
    }

    const text = document.createElement('span');
    text.textContent = label;

    button.append(swatch, text);
    button.addEventListener('click', () => {
      appearance.boardTheme = id;
      applyAppearance();
      saveAppearance();
      renderAppearanceOptions();
    });
    boardThemeOptionsEl.appendChild(button);
  }
}

function openAppearance() {
  renderAppearanceOptions();
  appearanceModal.hidden = false;
}

function closeAppearance() {
  appearanceModal.hidden = true;
}

function resetAppearance() {
  appearance.pieceSet = DEFAULT_PIECE_SET;
  appearance.boardTheme = DEFAULT_BOARD_THEME;
  applyAppearance();
  saveAppearance();
  renderAppearanceOptions();
  render();
}

// --- Состояние интерфейса и сетевой игры ---
let orientation = 'w'; // какая сторона снизу
let online = null; // активная P2P-сессия (может быть ещё не подключена)
let onlineColor = null; // 'w' | 'b'
let onlineReady = false; // DataChannel открыт
let pendingUndo = null; // null | 'sent' | 'received'
let pendingDraw = null; // null | 'sent' | 'received'
let undoLocked = false; // запрос отклонён — повтор только после следующего хода
let drawLocked = false; // предложение отклонено — повтор только после следующего хода
let confirmKind = null; // null | 'undo' | 'draw' | 'resign'
let connectionLost = false;
let pendingPromotion = null; // { from, to, premove? }
let premoves = []; // ходы заранее: [{ from, to, promotion }] на предсказанной доске
let leaveSent = false;
let reviewPly = null; // null — текущая позиция; иначе номер полухода для просмотра
let gameSeq = 0; // номер партии в сетевой сессии: защита от двойного реванша

// Контроль времени: выбор в лобби, часы текущей онлайн-партии.
let onlineHost = false; // создатель комнаты присылает контроль времени
let lobbyTimeControl = normalizeTimeControl(DEFAULT_TIME_CONTROL);
let customTimeActive = false; // выбрано своё время, а не готовая категория
let hostTimeControl = null; // выбор создателя на момент создания комнаты
let timeControl = null; // контроль текущей партии (null — без таймера)
let clock = null; // часы текущей партии
let clockTimer = null;

// Счёт партий в сессии: победы привязаны к игрокам, а не к цвету,
// поэтому при реванше со сменой сторон меняется только их сопоставление цветам.
let sessionWins = { p1: 0, p2: 0 };
let sessionSides = { w: 'p1', b: 'p2' };
let sessionResultScored = false;

// ---------- Контроль времени ----------

function renderTimeControlPicker() {
  timeControlPickerEl.innerHTML = '';

  for (const group of TIME_CONTROL_GROUPS) {
    const wrap = document.createElement('div');
    wrap.className = 'time-group';

    const name = document.createElement('span');
    name.className = 'time-group-name';
    name.textContent = group.name;

    const options = document.createElement('div');
    options.className = 'time-group-options';

    for (const option of group.options) {
      const control = normalizeTimeControl(option);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'time-option';
      button.textContent = timeControlLabel(control);

      const selected = !customTimeActive && sameTimeControl(lobbyTimeControl, control);
      if (selected) button.classList.add('selected');
      button.setAttribute('aria-pressed', String(selected));

      button.addEventListener('click', () => {
        lobbyTimeControl = control;
        customTimeActive = false;
        renderTimeControlPicker();
      });
      options.appendChild(button);
    }

    wrap.append(name, options);
    timeControlPickerEl.appendChild(wrap);
  }
}

function readCustomTimeControl() {
  const minutes = Number.parseFloat(String(customMinutesEl.value).replace(',', '.'));
  const rawIncrement = String(customIncrementEl.value).trim();
  const increment = rawIncrement === '' ? 0 : Number.parseInt(rawIncrement, 10);
  if (!Number.isFinite(minutes) || !Number.isFinite(increment)) return null;

  const base = Math.round(minutes * 60);
  if (base < MIN_BASE_SECONDS || base > MAX_BASE_SECONDS) return null;
  if (increment < 0 || increment > MAX_INCREMENT_SECONDS) return null;

  return { base, increment };
}

function handleCustomTimeInput() {
  customTimeActive = true;
  const custom = readCustomTimeControl();
  if (custom) lobbyTimeControl = custom;
  renderTimeControlPicker();
}

function stopClockLoop() {
  if (clockTimer !== null) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
}

/** Создаёт часы партии и, если нужно, сразу запускает часы белых. */
function setupClock(control) {
  stopClockLoop();
  timeControl = normalizeTimeControl(control);
  clock = createClock(timeControl);

  if (clock) {
    startClock(clock, 'w', Date.now());
    clockTimer = setInterval(tickClocks, 100);
  }
  renderClocks();
}

function clearClock() {
  stopClockLoop();
  clock = null;
  timeControl = null;
  renderClocks();
}

function tickClocks() {
  if (!clock) return;

  const now = Date.now();
  const flagged = flaggedColor(clock, now);
  if (flagged && state.status === 'playing' && !connectionLost) {
    handleLocalTimeout(flagged);
    return;
  }
  renderClocks(now);
}

function renderClocks(now = Date.now()) {
  const visible = Boolean(clock) && onlineReady;
  clockTopEl.hidden = !visible;
  clockBottomEl.hidden = !visible;
  if (!visible) return;

  const topColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor = orientation === 'w' ? 'w' : 'b';
  updateClockElement(clockTopEl, topColor, now);
  updateClockElement(clockBottomEl, bottomColor, now);
}

function updateClockElement(el, color, now) {
  const remaining = clockRemaining(clock, color, now);
  el.textContent = formatClock(remaining);
  el.title = timeControlLabel(timeControl);
  el.classList.toggle('active', state.status === 'playing' && clock.running === color);
  el.classList.toggle('low', state.status === 'playing' && remaining <= 20000);
}

function applyClockAfterMove(moverColor) {
  if (!clock) return;

  if (state.status !== 'playing') {
    pauseClock(clock, Date.now());
    stopClockLoop();
  } else {
    playClockMove(clock, moverColor, Date.now());
  }
  renderClocks();
}

/** Вернуть идущие часы в соответствие с текущей стороной (после отмены хода). */
function syncClockToTurn() {
  if (!clock || state.status !== 'playing') return;
  startClock(clock, state.turn, Date.now());
  if (clockTimer === null) clockTimer = setInterval(tickClocks, 100);
  renderClocks();
}

function finishTimeout(color) {
  if (!timeoutGame(state, color)) return;

  if (clock) {
    clock.remaining[color] = 0;
    pauseClock(clock, Date.now());
  }
  stopClockLoop();
  pendingUndo = null;
  pendingDraw = null;
  pendingPromotion = null;
  promotionModal.hidden = true;
  closeConfirm();
  premoves = [];
  reviewPly = null;
  clearBoardMarks();
  render();

  if (state.status.startsWith('timeout-draw')) {
    toast('Время вышло — ничья: недостаточно материала для мата');
  } else {
    toast(color === onlineColor ? 'Время вышло — вы проиграли' : 'Время соперника вышло');
  }
}

function handleLocalTimeout(color) {
  finishTimeout(color);
  if (onlineReady && online) online.send({ type: 'timeout', color });
}

function onTimeout(color) {
  if (!onlineReady || connectionLost || state.status !== 'playing') return;
  if (color !== 'w' && color !== 'b') return;
  finishTimeout(color);
}

function applyRemoteTimeControl(control) {
  if (!onlineReady || onlineHost || connectionLost) return;

  timeControl = normalizeTimeControl(control);
  setupClock(timeControl);
  renderClocks();
  toast(`Контроль времени: ${timeControlLabel(timeControl)}`);
}

function isGameOver() {
  return state.status !== 'playing';
}

function sideName(color) {
  return color === 'w' ? 'белые' : 'чёрные';
}

function isMyTurn() {
  return !onlineReady || state.turn === onlineColor;
}

/** Цвет, фигурами которого сейчас управляет игрок (в сети — всегда свой). */
function interactionColor() {
  return onlineReady && onlineColor ? onlineColor : state.turn;
}

/** Можно ли ставить ход заранее: сетевая партия и сейчас ход соперника. */
function isPremoveMode() {
  return (
    Boolean(onlineReady && online) &&
    !connectionLost &&
    !isReviewing() &&
    !pendingPromotion &&
    pendingUndo === null &&
    state.status === 'playing' &&
    Boolean(onlineColor) &&
    state.turn !== onlineColor
  );
}

function isReviewing() {
  return reviewPly !== null;
}

/** Естественная ориентация: снизу свои фигуры. */
function defaultOrientation() {
  return onlineColor || 'w';
}

/** Доска перевёрнута вручную относительно естественной ориентации. */
function isBoardFlipped() {
  return orientation !== defaultOrientation();
}

/** Исходная клетка фигуры по её предсказанной клетке (для ходов заранее). */
function findSourceSquare(map, r, c) {
  for (const [key, target] of map) {
    if (target.r === r && target.c === c) {
      const [sr, sc] = key.split(',').map(Number);
      return { r: sr, c: sc };
    }
  }
  return null;
}

/** Позиция для отрисовки: текущая или снимок из истории. */
function getViewState() {
  if (reviewPly === null) return state;
  return state.history[reviewPly] || state;
}

/** Легальные ходы выбранной фигуры (с учётом ходов заранее). */
function getSelectedMoves() {
  if (!state.selected) return [];
  if (!isPremoveMode()) return getLegalMoves(state, state.selected);
  return getPremoveMoves(state, premoves, onlineColor, state.selected);
}

// ---------- Тексты статуса ----------

function resultText() {
  switch (state.status) {
    case 'checkmate': {
      const winner = state.turn === 'w' ? 'b' : 'w';
      if (onlineReady) {
        return winner === onlineColor ? 'Мат! Вы победили' : 'Мат! Вы проиграли';
      }
      return `Мат! Победили ${sideName(winner)}`;
    }
    case 'stalemate':
      return 'Пат — ничья';
    case 'draw-material':
      return 'Ничья: недостаточно материала';
    case 'draw-fifty':
      return 'Ничья: правило 50 ходов';
    case 'draw-repetition':
      return 'Ничья: троекратное повторение';
    case 'draw-agreed':
      return 'Ничья по договорённости';
    case 'timeout-w':
    case 'timeout-b': {
      const loser = state.status === 'timeout-w' ? 'w' : 'b';
      if (onlineReady) {
        return loser === onlineColor ? 'Время вышло — вы проиграли' : 'Время соперника вышло — вы победили';
      }
      return `Время вышло у ${sideName(loser)}`;
    }
    case 'timeout-draw-w':
    case 'timeout-draw-b': {
      if (!onlineReady) return 'Время вышло — ничья: недостаточно материала для мата';
      const flagged = state.status === 'timeout-draw-w' ? 'w' : 'b';
      return flagged === onlineColor
        ? 'Время вышло — ничья: у соперника недостаточно материала'
        : 'Время соперника вышло — ничья: у вас недостаточно материала';
    }
    case 'resign-w':
    case 'resign-b': {
      const loser = state.status === 'resign-w' ? 'w' : 'b';
      if (onlineReady) return loser === onlineColor ? 'Вы сдались' : 'Соперник сдался';
      return `Сдались ${sideName(loser)}`;
    }
    default:
      return '';
  }
}

function statusText() {
  if (connectionLost) return 'Соперник отключился';
  if (pendingUndo === 'sent') return 'Ожидание отмены хода…';
  if (pendingDraw === 'sent') return 'Ожидание ответа на ничью…';
  if (isReviewing()) {
    return reviewPly === 0
      ? 'Просмотр: начальная позиция'
      : `Просмотр: ход ${reviewPly} из ${state.moveLog.length}`;
  }
  if (isGameOver()) return resultText();

  const check = isInCheck(state.board, state.turn) ? ' · шах!' : '';

  if (onlineReady) {
    const pre = premoves.length ? ` · заранее: ${premoves.length}` : '';
    return `${isMyTurn() ? 'Ваш ход' : 'Ход соперника'} · ${sideName(state.turn)}${check}${pre}`;
  }

  return `Ход: ${sideName(state.turn)}${check}`;
}

// ---------- Отрисовка ----------

function render() {
  updateSessionScore();
  renderBoard();
  renderStatus();
  renderHeader();
  renderMoveList();
  renderCaptured();
  renderClocks();
  renderHistoryNav();
  renderOverlay();
  renderControls();
}

function renderBoard() {
  const view = getViewState();
  const interactive = !isReviewing();
  // На время ходов заранее показываем предсказанную доску: фигуры уже стоят
  // на тех клетках, куда они пойдут, — так цепочка читается нагляднее.
  const preview =
    interactive && isPremoveMode() && premoves.length
      ? buildPremovePreview(state, premoves, onlineColor)
      : null;
  const displayBoard = preview ? preview.state.board : view.board;
  const selectedMoves = interactive ? getSelectedMoves() : [];
  const moveIndex = new Map(selectedMoves.map((move) => [`${move.r},${move.c}`, move]));
  const premoveFrom = new Set();
  const premoveTo = new Set();
  if (interactive) {
    for (const premove of premoves) {
      premoveFrom.add(`${premove.from.r},${premove.from.c}`);
      premoveTo.add(`${premove.to.r},${premove.to.c}`);
    }
  }
  const checkedKing = isInCheck(view.board, view.turn)
    ? findKing(view.board, view.turn)
    : null;

  boardEl.classList.toggle('reviewing', !interactive);
  boardEl.innerHTML = '';
  cellBySquare = new Map();

  for (let dr = 0; dr < 8; dr += 1) {
    for (let dc = 0; dc < 8; dc += 1) {
      const r = orientation === 'w' ? dr : 7 - dr;
      const c = orientation === 'w' ? dc : 7 - dc;
      const piece = displayBoard[r][c];
      // Для наших фигур, уже сдвинутых ходом заранее, клик и выделение
      // привязываем к исходной клетке (под ней хранится фигура).
      let source = { r, c };
      if (preview && piece && piece[0] === onlineColor) {
        source = findSourceSquare(preview.map, r, c) || source;
      }
      const cell = document.createElement('div');
      cell.className = `cell ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
      cell.setAttribute('role', 'gridcell');

      if (
        interactive &&
        state.selected &&
        state.selected.r === source.r &&
        state.selected.c === source.c
      ) {
        cell.classList.add('selected');
      }

      if (
        view.lastMove &&
        ((view.lastMove.from.r === r && view.lastMove.from.c === c) ||
          (view.lastMove.to.r === r && view.lastMove.to.c === c))
      ) {
        cell.classList.add('last-move');
      }

      if (checkedKing && checkedKing.r === r && checkedKing.c === c) {
        cell.classList.add('check');
      }

      if (premoveFrom.has(`${r},${c}`)) cell.classList.add('premove-from');
      if (premoveTo.has(`${r},${c}`)) cell.classList.add('premove-to');

      if (drag && drag.active && drag.origin.r === r && drag.origin.c === c) {
        cell.classList.add('drag-source');
      }

      const move = moveIndex.get(`${r},${c}`);
      if (move) {
        cell.classList.add(piece || move.enPassant ? 'capture' : 'move');
      }

      if (piece) {
        cell.appendChild(createPieceImage(piece, 'piece-img'));
      }

      const square = squareName({ r, c });
      const pieceLabel = piece ? `, ${PIECE_NAMES[piece[1]]}` : '';
      cell.setAttribute('aria-label', `${square}${pieceLabel}`);
      cell.addEventListener('click', () => handleCellClick(r, c, piece, source));
      boardEl.appendChild(cell);
      cellBySquare.set(`${r},${c}`, cell);
    }
  }

  updateCoordinates();
  renderMarks();
}

function updateCoordinates() {
  rankLabels.forEach((label, index) => {
    label.textContent = String(orientation === 'w' ? 8 - index : index + 1);
  });
  fileLabels.forEach((label, index) => {
    label.textContent = 'abcdefgh'[orientation === 'w' ? index : 7 - index];
  });
}

// ---------- Стрелки и пометки на доске ----------

const SVG_NS = 'http://www.w3.org/2000/svg';
// Стиль как на chess.com: сплошная заливка, стрелки всегда зелёные.
const ARROW_COLOR = '#15781b';
const ARROW_OPACITY = 0.68;
// Геометрия в клетках: клетка = 1 единица viewBox.
const ARROW_HALF_SHAFT = 0.095;
const ARROW_HALF_HEAD = 0.235;
const ARROW_HEAD_LENGTH = 0.42;
// С этого сдвига (px) нажатие на свою фигуру превращается в перетаскивание.
const DRAG_START_PX = 8;

let boardMarks = [];
let drawMode = false;
let activeMark = null;
let drag = null;
let suppressNextClick = false;
let suppressClickTimer = null;
let cellBySquare = new Map();

function sameSquare(a, b) {
  return Boolean(a && b && a.r === b.r && a.c === b.c);
}

function createSvgElement(tag, attrs = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, String(value));
  }
  return element;
}

/** Центр клетки в координатах SVG (0..8) с учётом ориентации доски. */
function squareCenter(square) {
  const dr = orientation === 'w' ? square.r : 7 - square.r;
  const dc = orientation === 'w' ? square.c : 7 - square.c;
  return { x: dc + 0.5, y: dr + 0.5 };
}

function renderMarks() {
  boardArrowsEl.replaceChildren();
  applyCircleMarks();

  const marks = boardMarks.slice();
  if (activeMark && !sameSquare(activeMark.from, activeMark.to)) {
    marks.push({
      type: 'arrow',
      from: activeMark.from,
      to: activeMark.to,
    });
  }

  for (const mark of marks) {
    if (mark.type !== 'arrow') continue;

    const start = squareCenter(mark.from);
    const end = squareCenter(mark.to);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.01) continue;

    const ux = dx / length;
    const uy = dy / length;
    const px = -uy;
    const py = ux;
    const headLength = Math.min(ARROW_HEAD_LENGTH, length * 0.55);
    const neckX = end.x - ux * headLength;
    const neckY = end.y - uy * headLength;
    const at = (x, y) => `${x.toFixed(3)} ${y.toFixed(3)}`;

    // Хвост — ровно в центре исходной клетки, остриё — ровно в центре целевой.
    const d = [
      `M ${at(start.x + px * ARROW_HALF_SHAFT, start.y + py * ARROW_HALF_SHAFT)}`,
      `L ${at(neckX + px * ARROW_HALF_SHAFT, neckY + py * ARROW_HALF_SHAFT)}`,
      `L ${at(neckX + px * ARROW_HALF_HEAD, neckY + py * ARROW_HALF_HEAD)}`,
      `L ${at(end.x, end.y)}`,
      `L ${at(neckX - px * ARROW_HALF_HEAD, neckY - py * ARROW_HALF_HEAD)}`,
      `L ${at(neckX - px * ARROW_HALF_SHAFT, neckY - py * ARROW_HALF_SHAFT)}`,
      `L ${at(start.x - px * ARROW_HALF_SHAFT, start.y - py * ARROW_HALF_SHAFT)}`,
      'Z',
    ].join(' ');

    boardArrowsEl.appendChild(
      createSvgElement('path', {
        d,
        fill: ARROW_COLOR,
        'fill-opacity': ARROW_OPACITY,
        stroke: ARROW_COLOR,
        'stroke-opacity': ARROW_OPACITY,
        'stroke-width': 0.01,
        'stroke-linejoin': 'round',
      }),
    );
  }
}

/** Круги живут в клетках (псевдоэлемент), поэтому их рисуем классами. */
function applyCircleMarks() {
  const circled = new Set();
  for (const mark of boardMarks) {
    if (mark.type === 'circle') circled.add(`${mark.from.r},${mark.from.c}`);
  }
  if (activeMark && sameSquare(activeMark.from, activeMark.to)) {
    circled.add(`${activeMark.from.r},${activeMark.from.c}`);
  }

  for (const [key, cell] of cellBySquare) {
    cell.classList.toggle('circled', circled.has(key));
  }
}

/** Клетка под указателем с учётом текущей ориентации. */
function squareFromPoint(clientX, clientY) {
  const rect = boardEl.getBoundingClientRect();
  const size = boardEl.clientWidth;
  if (!size) return null;

  const x = clientX - rect.left - boardEl.clientLeft;
  const y = clientY - rect.top - boardEl.clientTop;
  if (x < 0 || y < 0 || x >= size || y >= size) return null;

  const dc = Math.min(7, Math.floor((x / size) * 8));
  const dr = Math.min(7, Math.floor((y / size) * 8));
  return {
    r: orientation === 'w' ? dr : 7 - dr,
    c: orientation === 'w' ? dc : 7 - dc,
  };
}

function beginMark(square, pointerId) {
  activeMark = { from: { ...square }, to: { ...square }, pointerId };
  renderMarks();
}

function suppressBoardClick() {
  suppressNextClick = true;
  if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
  suppressClickTimer = setTimeout(() => {
    suppressNextClick = false;
    suppressClickTimer = null;
  }, 350);
}

function commitMark(mark) {
  const { from, to } = mark;

  if (sameSquare(from, to)) {
    const circleIndex = boardMarks.findIndex(
      (item) => item.type === 'circle' && sameSquare(item.from, from),
    );
    if (circleIndex !== -1) {
      boardMarks.splice(circleIndex, 1);
    } else {
      boardMarks.push({ type: 'circle', from: { ...from }, to: { ...from } });
    }
    return;
  }

  // Стрелка убирается только повторным рисованием точно такой же.
  const arrowIndex = boardMarks.findIndex(
    (item) =>
      item.type === 'arrow' &&
      sameSquare(item.from, from) &&
      sameSquare(item.to, to),
  );
  if (arrowIndex !== -1) {
    boardMarks.splice(arrowIndex, 1);
    return;
  }

  boardMarks.push({ type: 'arrow', from: { ...from }, to: { ...to } });
}

function startPointerMark(event, square) {
  beginMark(square, event.pointerId);
  try {
    boardEl.setPointerCapture(event.pointerId);
  } catch {
    // Некоторые браузеры не дают захватить указатель — рисование продолжит работать.
  }
  event.preventDefault();
}

/** Фигура и её исходная клетка для точки на доске (учитывает ходы заранее). */
function displaySquareInfo(square) {
  if (isPremoveMode() && premoves.length) {
    const preview = buildPremovePreview(state, premoves, onlineColor);
    const piece = preview.state.board[square.r][square.c];
    if (piece && piece[0] === onlineColor) {
      const source = findSourceSquare(preview.map, square.r, square.c);
      if (source) return { piece, source };
    }
    return { piece, source: { ...square } };
  }
  return { piece: state.board[square.r][square.c], source: { ...square } };
}

/** Нажатие на свою фигуру: ход произойдёт, если указатель сдвинется. Иначе — обычный клик. */
function startPendingDrag(event, square) {
  if (!canInteractWithBoard()) return;

  const { piece, source } = displaySquareInfo(square);
  if (!piece || piece[0] !== interactionColor()) return;

  drag = {
    pointerId: event.pointerId,
    from: { ...source },
    origin: { ...square },
    piece,
    startX: event.clientX,
    startY: event.clientY,
    size: 0,
    active: false,
    ghost: null,
    hoverCell: null,
  };
}

function handleBoardPointerDown(event) {
  if (event.button !== 0 && event.button !== 2) return;
  if (drag) {
    if (drag.active) return;
    // Незавершённое нажатие без pointerup (уход указателя за окно) не должно блокировать доску.
    resetDrag();
  }

  const square = squareFromPoint(event.clientX, event.clientY);
  if (!square) return;

  if (event.pointerType === 'mouse') {
    const wantsMark =
      event.button === 2 || event.shiftKey || (event.button === 0 && drawMode);
    if (wantsMark) {
      startPointerMark(event, square);
      return;
    }
    if (event.button === 0) startPendingDrag(event, square);
    return;
  }

  // На тач-устройствах стрелки рисуются только в режиме карандаша.
  if (drawMode) {
    startPointerMark(event, square);
    return;
  }

  startPendingDrag(event, square);
}

function activateDrag(event) {
  drag.active = true;

  // Выделение включает подсветку легальных целей, как при обычном клике.
  state.selected = { ...drag.from };
  render();

  const size = boardEl.clientWidth / 8;
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.style.width = `${size}px`;
  ghost.style.height = `${size}px`;
  ghost.appendChild(createPieceImage(drag.piece, 'piece-img'));
  document.body.appendChild(ghost);

  drag.size = size;
  drag.ghost = ghost;
  boardEl.classList.add('dragging');

  try {
    boardEl.setPointerCapture(event.pointerId);
  } catch {
    // Без захвата перетаскивание продолжится, пока указатель над доской.
  }
  event.preventDefault();
}

function moveDragGhost(clientX, clientY) {
  if (!drag || !drag.ghost) return;

  drag.ghost.style.transform =
    `translate3d(${clientX - drag.size / 2}px, ${clientY - drag.size / 2}px, 0)`;

  const square = squareFromPoint(clientX, clientY);
  const nextCell =
    square && !sameSquare(square, drag.origin)
      ? cellBySquare.get(`${square.r},${square.c}`) ?? null
      : null;
  if (nextCell === drag.hoverCell) return;

  drag.hoverCell?.classList.remove('drag-over');
  drag.hoverCell = nextCell;
  drag.hoverCell?.classList.add('drag-over');
}

function resetDrag() {
  if (!drag) return;

  drag.ghost?.remove();
  drag.hoverCell?.classList.remove('drag-over');
  boardEl.classList.remove('dragging');
  drag = null;
}

/** Отмена перетаскивания без хода (смена режима, стирание пометок). */
function cancelActiveDrag() {
  if (!drag) return;
  const wasActive = drag.active;
  resetDrag();
  if (wasActive) render();
}

function finishDrag(event, cancelled) {
  if (!drag || drag.pointerId !== event.pointerId) return;

  const current = drag;
  resetDrag();

  // Нажатие без сдвига — обычный клик: его обработает обработчик click.
  if (!current.active) return;

  suppressBoardClick();

  const target = cancelled ? null : squareFromPoint(event.clientX, event.clientY);
  // Возврат фигуры на её исходную клетку отменяет ход заранее. При ходе заранее
  // видимая клетка (origin) отличается от исходной (from), поэтому сравниваем
  // с исходной и не блокируем такой бросок проверкой «бросили на себя».
  const isReturnDrop = sameSquare(target, current.from);
  if (
    target &&
    (isReturnDrop || !sameSquare(target, current.origin)) &&
    tryMove(current.from, target)
  ) {
    return;
  }

  // Ход не состоялся: возвращаем фигуру, клетка остаётся выбранной.
  render();
}

function handleBoardPointerMove(event) {
  if (drag && drag.pointerId === event.pointerId) {
    if (!drag.active) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      activateDrag(event);
    }

    event.preventDefault();
    moveDragGhost(event.clientX, event.clientY);
    return;
  }

  if (!activeMark || activeMark.pointerId !== event.pointerId) return;
  event.preventDefault();

  const square = squareFromPoint(event.clientX, event.clientY);
  if (!square || sameSquare(activeMark.to, square)) return;

  activeMark.to = square;
  renderMarks();
}

function handleBoardPointerUp(event) {
  if (drag && drag.pointerId === event.pointerId) {
    finishDrag(event, false);
    return;
  }

  if (!activeMark || activeMark.pointerId !== event.pointerId) return;

  const mark = activeMark;
  activeMark = null;
  commitMark(mark);
  // Правый клик не порождает click, поэтому подавляем только остальные.
  if (event.button !== 2) suppressBoardClick();
  renderMarks();
}

function handleBoardPointerCancel(event) {
  if (drag && drag.pointerId === event.pointerId) {
    finishDrag(event, true);
    return;
  }

  if (!activeMark || activeMark.pointerId !== event.pointerId) return;

  activeMark = null;
  renderMarks();
}

function clearBoardMarks() {
  if (!boardMarks.length && !activeMark) return;

  boardMarks = [];
  activeMark = null;
  renderMarks();
}

function toggleBoardOrientation() {
  orientation = orientation === 'w' ? 'b' : 'w';
  render();
}

function toggleDrawMode() {
  drawMode = !drawMode;

  if (drawMode) {
    cancelActiveDrag();
    toast('Рисование: потяните по доске. Коснитесь клетки — пометка. Ещё раз нажмите карандаш, чтобы вернуться к ходам.');
  } else {
    activeMark = null;
    renderMarks();
  }

  boardEl.classList.toggle('draw-mode', drawMode);
  drawToggleBtn.setAttribute('aria-pressed', String(drawMode));
}

function renderStatus() {
  statusEl.classList.remove('check', 'result', 'review');
  statusEl.textContent = statusText();

  if (connectionLost) {
    statusEl.classList.add('check');
  } else if (isReviewing()) {
    statusEl.classList.add('review');
  } else if (isGameOver()) {
    statusEl.classList.add('result');
  } else if (state.status === 'playing' && isInCheck(state.board, state.turn)) {
    statusEl.classList.add('check');
  }
}

function renderHeader() {
  netBadgeEl.hidden = !onlineReady;
  if (onlineReady) {
    netBadgeEl.textContent = `Вы: ${sideName(onlineColor)}`;
  }
  friendBtn.hidden = Boolean(online) || onlineReady;
  flipBoardBtn.setAttribute('aria-pressed', String(isBoardFlipped()));
}

function renderMoveList() {
  moveListEl.innerHTML = '';

  const total = state.moveLog.length;
  if (total === 0) {
    const empty = document.createElement('p');
    empty.className = 'move-empty';
    empty.textContent = 'Пока нет ходов';
    moveListEl.appendChild(empty);
    return;
  }

  // При просмотре подсвечиваем ход, после которого открыта позиция;
  // в текущей позиции — последний сделанный ход.
  const activePly = reviewPly === null ? total - 1 : reviewPly - 1;

  for (let i = 0; i < total; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';

    const number = document.createElement('span');
    number.className = 'move-num';
    number.textContent = `${i / 2 + 1}.`;

    const white = document.createElement('span');
    white.className = 'move-item';
    white.dataset.ply = String(i);
    white.textContent = state.moveLog[i] || '';
    white.title = `Показать позицию после хода ${i + 1}`;
    if (activePly === i) white.classList.add('active');

    const black = document.createElement('span');
    black.className = 'move-item';
    if (state.moveLog[i + 1]) {
      black.dataset.ply = String(i + 1);
      black.textContent = state.moveLog[i + 1];
      black.title = `Показать позицию после хода ${i + 2}`;
      if (activePly === i + 1) black.classList.add('active');
    }

    row.append(number, white, black);
    moveListEl.appendChild(row);
  }

  if (reviewPly === null) {
    moveListEl.scrollTop = moveListEl.scrollHeight;
  } else {
    const active = moveListEl.querySelector('.move-item.active');
    if (active) active.scrollIntoView({ block: 'nearest' });
    else moveListEl.scrollTop = 0;
  }
}

function renderHistoryNav() {
  const total = state.moveLog.length;
  const current = reviewPly === null ? total : reviewPly;

  historyPrevBtn.disabled = total === 0 || current === 0;
  historyNextBtn.disabled = total === 0 || reviewPly === null;
  historyPositionEl.textContent =
    reviewPly === null ? 'Текущая' : `${reviewPly} / ${total}`;
}

// ---------- Просмотр истории ----------

function goToPly(ply) {
  const total = state.moveLog.length;
  const target = Math.max(0, Math.min(total, ply));

  state.selected = null;
  // Номер полухода совпадает с текущей позицией — выходим из просмотра.
  reviewPly = target >= total ? null : target;
  render();
}

function reviewPrev() {
  const total = state.moveLog.length;
  if (total === 0) return;

  const current = reviewPly === null ? total : reviewPly;
  if (current === 0) return;
  goToPly(current - 1);
}

function reviewNext() {
  if (reviewPly === null) return;
  goToPly(reviewPly + 1);
}

function stopReview() {
  if (reviewPly === null) return;
  reviewPly = null;
  render();
}

function renderCaptured() {
  const view = getViewState();
  capturedTopEl.innerHTML = '';
  capturedBottomEl.innerHTML = '';

  // Фигуры в ряду группируются по типу: пешки → кони → слоны → ладьи → ферзь.
  // captured.b — чёрные фигуры, которых съели белые; captured.w — наоборот.
  const whiteTrophies = sortCaptured(view.captured.b);
  const blackTrophies = sortCaptured(view.captured.w);

  // Верхняя строка принадлежит стороне, которая сейчас сверху.
  const topIsWhite = orientation === 'b';
  const topTrophies = topIsWhite ? whiteTrophies : blackTrophies;
  const bottomTrophies = topIsWhite ? blackTrophies : whiteTrophies;

  fillCapturedStacks(capturedTopEl, topTrophies);
  fillCapturedStacks(capturedBottomEl, bottomTrophies);

  const diff = materialValue(whiteTrophies) - materialValue(blackTrophies);
  const topAdv = topIsWhite ? diff : -diff;
  const bottomAdv = -topAdv;
  capturedTopAdvEl.textContent = topAdv > 0 ? `+${topAdv}` : '';
  capturedBottomAdvEl.textContent = bottomAdv > 0 ? `+${bottomAdv}` : '';

  renderScorePanels(topIsWhite ? 'w' : 'b', topIsWhite ? 'b' : 'w');
}

/** Идёт партия в сессии: локальная или уже подключённая сетевая. */
function hasScoreSession() {
  return !(online && !onlineReady);
}

/** Начисляет очки за завершённую партию ровно один раз. */
function updateSessionScore() {
  if (!hasScoreSession()) return;

  if (state.status === 'playing') {
    sessionResultScored = false;
    return;
  }
  if (sessionResultScored) return;

  sessionResultScored = true;
  applyGameResult(sessionWins, sessionSides, state.status, state.turn);
}

function renderScorePanels(topColor, bottomColor) {
  const show = hasScoreSession();
  setScorePanel(scoreTopEl, topColor, show);
  setScorePanel(scoreBottomEl, bottomColor, show);
}

function setScorePanel(el, color, show) {
  el.hidden = !show;
  if (!show) return;
  const player = sessionSides[color];
  el.textContent = `Победы: ${formatWins(sessionWins[player])}`;
}

function resetSessionScore() {
  sessionWins = { p1: 0, p2: 0 };
  sessionSides = { w: 'p1', b: 'p2' };
  sessionResultScored = false;
}

function swapSessionSides() {
  sessionSides = { w: sessionSides.b, b: sessionSides.w };
}

/** Раскладывает фигуры стопками по типу, со сдвигом-наложением внутри стопки. */
function fillCapturedStacks(container, pieces) {
  for (let i = 0; i < pieces.length; ) {
    const type = pieces[i][1];
    const stack = document.createElement('span');
    stack.className = 'captured-stack';

    while (i < pieces.length && pieces[i][1] === type) {
      const node = createPieceImage(pieces[i], 'captured-piece');
      // Первая фигура стопки — сверху, следующие уходят под неё.
      node.style.zIndex = String(20 - stack.childElementCount);
      stack.appendChild(node);
      i += 1;
    }

    container.appendChild(stack);
  }
}

function renderOverlay() {
  if (connectionLost) {
    overlayTextEl.textContent = 'Соперник отключился';
    overlayRematchBtn.hidden = true;
    overlayLeaveBtn.hidden = false;
    boardOverlayEl.hidden = false;
    return;
  }

  if (isGameOver() && !isReviewing()) {
    overlayTextEl.textContent = statusText();
    overlayRematchBtn.hidden = false;
    overlayLeaveBtn.hidden = false;
    boardOverlayEl.hidden = false;
    return;
  }

  boardOverlayEl.hidden = true;
}

function renderControls() {
  const onlinePlaying = onlineReady && !connectionLost;
  const drawAvailable = onlinePlaying && !isGameOver();

  undoBtn.disabled =
    state.history.length === 0 ||
    pendingUndo !== null ||
    pendingDraw !== null ||
    undoLocked ||
    connectionLost ||
    isReviewing() ||
    (online !== null && !onlineReady);

  undoPremoveBtn.disabled = premoves.length === 0 || pendingPromotion !== null;

  offerDrawBtn.hidden = !onlinePlaying;
  offerDrawBtn.disabled =
    !drawAvailable ||
    pendingUndo !== null ||
    pendingDraw !== null ||
    drawLocked;
  offerDrawBtn.textContent =
    pendingDraw === 'sent' ? 'Ничья: ждём…' : '½ Ничья';

  if (connectionLost) {
    restartBtn.textContent = 'Новая игра';
  } else if (onlinePlaying && !isGameOver()) {
    restartBtn.textContent = 'Сдаться';
  } else {
    restartBtn.textContent = isGameOver() ? 'Реванш' : 'Новая игра';
  }
  leaveGameBtn.hidden = !(isGameOver() || connectionLost);
}

// ---------- Взаимодействие с доской ----------

function canInteractWithBoard() {
  if (isReviewing()) return false;
  if (pendingPromotion) return false;
  if (connectionLost) return false;
  if (isGameOver()) return false;
  if (online && !onlineReady) return false;
  if (pendingUndo) return false;
  if (isMyTurn()) return true;
  return isPremoveMode();
}

/**
 * @param {number} r координата клетки на доске (с учётом ходов заранее)
 * @param {number} c
 * @param {string|null} piece фигура в этой клетке
 * @param {{r:number,c:number}} source исходная клетка фигуры для выделения
 */
function handleCellClick(r, c, piece, source) {
  // ЛКМ по пустой клетке стирает все нарисованные стрелки и круги.
  if (!piece && !isReviewing()) clearBoardMarks();

  if (!canInteractWithBoard()) return;

  const myColor = interactionColor();

  if (piece && piece[0] === myColor) {
    if (
      state.selected &&
      state.selected.r === source.r &&
      state.selected.c === source.c
    ) {
      state.selected = null;
    } else {
      state.selected = { ...source };
    }
    render();
    return;
  }

  if (!state.selected) return;

  if (!tryMove(state.selected, { r, c })) {
    state.selected = null;
    render();
  }
}

/**
 * Пробует сделать ход из from в to. Общий путь для клика и drag&drop.
 * Возвращает false, если ход нелегален.
 */
function tryMove(from, to) {
  if (isPremoveMode()) return tryPremove(from, to);

  const move = getLegalMoves(state, from).find(
    (candidate) => candidate.r === to.r && candidate.c === to.c,
  );
  if (!move) return false;

  if (move.promotion) {
    pendingPromotion = {
      from: { ...from },
      to: { r: to.r, c: to.c },
    };
    showPromotionModal();
    render();
    return true;
  }

  commitMove(from, { r: to.r, c: to.c });
  return true;
}

/**
 * Ставит ход заранее: from — видимая клетка, to — видимая клетка назначения.
 * Легальность проверяется на предсказанной позиции с учётом очереди.
 */
function tryPremove(displayFrom, to) {
  const preview = buildPremovePreview(state, premoves, onlineColor);
  const predicted = preview.map.get(`${displayFrom.r},${displayFrom.c}`);
  if (!predicted) return false;

  // Возврат только что сдвинутой фигуры на её клетку отменяет этот ход заранее,
  // а не добавляет обратный ход в цепочку. Проверяем до поиска легальных ходов:
  // пешка назад не ходит, но отменить свой ход заранее всё равно можно.
  if (isPremoveReversal(premoves, predicted, to)) {
    undoLastPremove();
    return true;
  }

  const move = getPremoveMoves(state, premoves, onlineColor, displayFrom).find(
    (candidate) => candidate.r === to.r && candidate.c === to.c,
  );
  if (!move) return false;

  if (move.promotion) {
    pendingPromotion = {
      from: { ...predicted },
      to: { r: to.r, c: to.c },
      premove: true,
    };
    state.selected = null;
    showPromotionModal();
    render();
    return true;
  }

  addPremove({ from: { ...predicted }, to: { r: to.r, c: to.c }, promotion: null });
  return true;
}

function addPremove(premove) {
  const wasEmpty = premoves.length === 0;
  premoves.push(premove);
  state.selected = null;
  render();

  if (wasEmpty) {
    toast('Ход заранее поставлен — он выполнится после хода соперника');
  }
}

function clearPremoves(silent = false) {
  if (premoves.length === 0) return;
  premoves = [];
  if (!silent) render();
}

function undoLastPremove() {
  if (premoves.length === 0) return false;
  premoves.pop();
  state.selected = null;
  render();
  toast('Последний ход заранее отменён');
  return true;
}

function commitMove(from, to, promotionType = 'Q') {
  const plyBefore = state.moveLog.length;
  const moverColor = state.board[from.r]?.[from.c]?.[0];
  const result = makeMove(state, from, to, promotionType);
  if (!result) return;

  premoves = [];
  clearBoardMarks();
  reviewPly = null;
  noteMovePlayed();
  applyClockAfterMove(moverColor);

  if (onlineReady && online) {
    online.send({
      type: 'move',
      from: { r: from.r, c: from.c },
      to: { r: to.r, c: to.c },
      promotion: result.move.promotion ? promotionType : null,
      color: onlineColor,
      ply: plyBefore,
    });
  }

  if (state.status !== 'playing') pendingDraw = null;
  render();
}

function validSquare(square) {
  return (
    square &&
    Number.isInteger(square.r) &&
    Number.isInteger(square.c) &&
    square.r >= 0 &&
    square.r < 8 &&
    square.c >= 0 &&
    square.c < 8
  );
}

// ---------- Превращение пешки ----------

function showPromotionModal() {
  const color = interactionColor();
  promotionOptions.innerHTML = '';

  for (const type of PROMOTION_TYPES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'promotion-btn';
    button.title = PIECE_NAMES[type];
    button.setAttribute('aria-label', PIECE_NAMES[type]);

    button.appendChild(createPieceImage(color + type, 'piece-img'));

    button.addEventListener('click', () => choosePromotion(type));
    promotionOptions.appendChild(button);
  }

  promotionModal.hidden = false;
}

function choosePromotion(type) {
  if (!pendingPromotion) return;

  const { from, to, premove } = pendingPromotion;
  pendingPromotion = null;
  promotionModal.hidden = true;

  if (premove) {
    addPremove({ from: { ...from }, to: { ...to }, promotion: type });
    return;
  }

  commitMove(from, to, type);
}

function cancelPromotion() {
  if (!pendingPromotion) return;
  pendingPromotion = null;
  promotionModal.hidden = true;
  state.selected = null;
  render();
}

// ---------- Подтверждения ----------

function showConfirm(kind, title, text, yesLabel, noLabel) {
  confirmKind = kind;
  confirmTitle.textContent = title;
  confirmText.textContent = text;
  confirmYesBtn.textContent = yesLabel;
  confirmNoBtn.textContent = noLabel;
  confirmModal.hidden = false;
}

function closeConfirm() {
  confirmKind = null;
  confirmModal.hidden = true;
}

function handleConfirmYes() {
  if (confirmKind === 'undo') {
    acceptUndoRequest();
    return;
  }
  if (confirmKind === 'draw') {
    acceptDrawRequest();
    return;
  }
  if (confirmKind === 'resign') {
    performSurrender();
    return;
  }
  closeConfirm();
}

function handleConfirmNo() {
  if (confirmKind === 'undo') {
    declineUndoRequest();
    return;
  }
  if (confirmKind === 'draw') {
    declineDrawRequest();
    return;
  }
  closeConfirm();
  render();
}

/** Любой сыгранный ход разрешает новый запрос после отказа. */
function noteMovePlayed() {
  undoLocked = false;
  drawLocked = false;
}

// ---------- Отмена хода ----------

function requestUndo() {
  if (connectionLost || isReviewing()) return;

  // Пока ход соперника — отмена снимает поставленные заранее ходы.
  if (premoves.length) {
    clearPremoves();
    toast('Ходы заранее отменены');
    return;
  }

  if (onlineReady && online) {
    if (pendingUndo || pendingDraw || undoLocked || state.history.length === 0) return;
    if (!online.send({ type: 'undo-request' })) {
      toast('Нет соединения с соперником');
      return;
    }
    pendingUndo = 'sent';
    render();
    toast('Запрос на отмену отправлен сопернику');
    return;
  }

  if (undoMove(state)) {
    reviewPly = null;
    clearBoardMarks();
    render();
  }
}

function acceptUndoRequest() {
  if (pendingUndo !== 'received' || !online) return;

  online.send({ type: 'undo-accept' });
  pendingUndo = null;
  closeConfirm();
  reviewPly = null;
  premoves = [];
  undoMove(state);
  syncClockToTurn();
  clearBoardMarks();
  render();
  toast('Ход отменён');
}

function declineUndoRequest() {
  if (pendingUndo !== 'received' || !online) {
    closeConfirm();
    render();
    return;
  }

  online.send({ type: 'undo-decline' });
  pendingUndo = null;
  closeConfirm();
  render();
  toast('Вы отклонили отмену хода');
}

function onUndoRequest() {
  if (!onlineReady || connectionLost) return;

  if (pendingPromotion) {
    online.send({ type: 'undo-decline' });
    return;
  }
  if (pendingUndo === 'sent') {
    online.send({ type: 'undo-accept' });
    return;
  }
  if (pendingUndo === 'received') return;
  if (pendingDraw !== null || confirmKind !== null || isGameOver() || state.history.length === 0) {
    online.send({ type: 'undo-decline' });
    return;
  }

  pendingUndo = 'received';
  showConfirm(
    'undo',
    'Запрос на отмену хода',
    'Соперник просит отменить последний ход. Разрешить?',
    'Разрешить',
    'Отклонить',
  );
  render();
}

function onUndoAccept() {
  if (pendingUndo !== 'sent') return;
  pendingUndo = null;
  reviewPly = null;
  premoves = [];
  undoMove(state);
  syncClockToTurn();
  clearBoardMarks();
  render();
  toast('Соперник разрешил отмену хода');
}

function onUndoDecline() {
  if (pendingUndo !== 'sent') return;
  pendingUndo = null;
  undoLocked = true;
  render();
  toast('Соперник отклонил отмену хода. Повторить можно после следующего хода');
}

// ---------- Ничья ----------

function requestDraw() {
  if (!onlineReady || !online || connectionLost || isGameOver()) return;
  if (pendingUndo !== null || pendingDraw !== null || drawLocked) return;

  if (!online.send({ type: 'draw-request' })) {
    toast('Нет соединения с соперником');
    return;
  }
  pendingDraw = 'sent';
  render();
  toast('Предложение ничьей отправлено сопернику');
}

function finishAgreedDraw() {
  if (!agreeDraw(state)) {
    closeConfirm();
    render();
    return;
  }

  pendingUndo = null;
  pendingDraw = null;
  closeConfirm();
  premoves = [];
  reviewPly = null;
  if (clock) pauseClock(clock, Date.now());
  stopClockLoop();
  clearBoardMarks();
  render();
  toast('Ничья по договорённости');
}

function acceptDrawRequest() {
  if (pendingDraw !== 'received' || !online) return;

  online.send({ type: 'draw-accept' });
  finishAgreedDraw();
}

function declineDrawRequest() {
  if (pendingDraw !== 'received' || !online) {
    closeConfirm();
    render();
    return;
  }

  online.send({ type: 'draw-decline' });
  pendingDraw = null;
  closeConfirm();
  render();
  toast('Вы отклонили ничью');
}

function onDrawRequest() {
  if (!onlineReady || connectionLost) return;

  if (pendingDraw === 'sent') {
    online.send({ type: 'draw-accept' });
    finishAgreedDraw();
    return;
  }
  if (pendingDraw === 'received') return;
  if (pendingUndo !== null || confirmKind !== null || isGameOver()) {
    online.send({ type: 'draw-decline' });
    return;
  }

  pendingDraw = 'received';
  showConfirm(
    'draw',
    'Предложение ничьей',
    'Соперник предлагает ничью. Согласиться?',
    'Согласиться',
    'Отклонить',
  );
  render();
}

function onDrawAccept() {
  if (pendingDraw !== 'sent') return;
  finishAgreedDraw();
}

function onDrawDecline() {
  if (pendingDraw !== 'sent') return;
  pendingDraw = null;
  drawLocked = true;
  render();
  toast('Соперник отклонил ничью. Повторить можно после следующего хода');
}

// ---------- Сдача ----------

function requestSurrender() {
  if (!onlineReady || !online || connectionLost || isGameOver()) return;
  showConfirm(
    'resign',
    'Сдаться?',
    'Партия завершится победой соперника.',
    'Сдаться',
    'Отмена',
  );
}

function performSurrender() {
  if (!onlineReady || !online || !onlineColor || connectionLost || isGameOver()) {
    closeConfirm();
    render();
    return;
  }

  online.send({ type: 'resign', color: onlineColor });
  finishResignation(onlineColor);
}

function finishResignation(color) {
  if (!resignGame(state, color)) {
    closeConfirm();
    render();
    return;
  }

  pendingUndo = null;
  pendingDraw = null;
  closeConfirm();
  premoves = [];
  reviewPly = null;
  if (clock) pauseClock(clock, Date.now());
  stopClockLoop();
  clearBoardMarks();
  render();
  toast(color === onlineColor ? 'Вы сдались' : 'Соперник сдался');
}

function onResign(color) {
  if (!onlineReady || connectionLost) return;
  if ((color !== 'w' && color !== 'b') || color === onlineColor) return;
  finishResignation(color);
}

// ---------- Реванш ----------

/** Нажатие «Реванш»: начинает новую партию и меняет игроков сторонами. */
function requestRematch() {
  if (!isGameOver()) return;

  if (onlineReady && online) {
    if (!online.send({ type: 'rematch', game: gameSeq })) return;
  }

  startRematch();
}

function startRematch() {
  gameSeq += 1;

  if (onlineReady && onlineColor) {
    onlineColor = oppositeColor(onlineColor);
    orientation = onlineColor;
  } else {
    orientation = oppositeColor(orientation);
  }

  // Стороны меняются в любой партии: счёт должен остаться за игроками.
  swapSessionSides();

  pendingUndo = null;
  pendingDraw = null;
  undoLocked = false;
  drawLocked = false;
  pendingPromotion = null;
  promotionModal.hidden = true;
  closeConfirm();
  reviewPly = null;
  premoves = [];
  resetState();
  setupClock(onlineReady ? timeControl : null);
  clearBoardMarks();
  render();
}

function onRematch(game) {
  if (!onlineReady || connectionLost) return;
  if (!isGameOver()) return;
  if (!isCurrentRematch(game, gameSeq)) return;
  startRematch();
}

// ---------- Сеть ----------

/** Подсказка, если первый сигнальный сервер свой и может просыпаться после простоя. */
function signalHint() {
  const [first] = signalServerCandidates();
  return first && !first.cloud ? ' Сервер может просыпаться до минуты.' : '';
}

function networkHandlers() {
  return {
    onOpen: handleConnected,
    onClose: handleConnectionLost,
    onMessage: handleNetMessage,
  };
}

function handleConnected() {
  if (!online || onlineReady) return;

  onlineReady = true;
  connectionLost = false;
  pendingUndo = null;
  pendingDraw = null;
  undoLocked = false;
  drawLocked = false;
  pendingPromotion = null;
  promotionModal.hidden = true;
  leaveSent = false;
  gameSeq = 0;
  resetSessionScore();
  closeConfirm();
  lobbyModal.hidden = true;

  orientation = onlineColor === 'b' ? 'b' : 'w';
  reviewPly = null;
  premoves = [];
  resetState();

  if (onlineHost) {
    timeControl = normalizeTimeControl(hostTimeControl);
    setupClock(timeControl);
    if (timeControl) online.send({ type: 'time-control', control: timeControl });
  } else {
    // Приглашённый получит контроль времени от создателя комнаты.
    timeControl = null;
    setupClock(null);
  }

  clearBoardMarks();
  render();

  const controlNote = timeControl ? ` Контроль: ${timeControlLabel(timeControl)}.` : '';
  toast(
    `Соединение установлено. Вы играете за ${onlineColor === 'w' ? 'белых' : 'чёрных'}.${controlNote}`,
  );
}

function handleConnectionLost() {
  if (!online) return;

  const wasReady = onlineReady;
  online = null;
  onlineReady = false;
  onlineColor = null;
  pendingUndo = null;
  pendingDraw = null;
  undoLocked = false;
  drawLocked = false;
  pendingPromotion = null;
  promotionModal.hidden = true;
  gameSeq = 0;
  closeConfirm();
  reviewPly = null;
  premoves = [];
  clearClock();

  if (wasReady) {
    connectionLost = true;
    orientation = 'w';
    render();
    toast('Соперник отключился');
  } else {
    createStatusEl.classList.add('error');
    createStatusEl.textContent = 'Соединение не установлено.';
    joinErrorEl.textContent = 'Соединение не установлено.';
    render();
  }
}

function handleNetMessage(message) {
  switch (message.type) {
    case 'move':
      applyRemoteMove(message);
      break;
    case 'undo-request':
      onUndoRequest();
      break;
    case 'undo-accept':
      onUndoAccept();
      break;
    case 'undo-decline':
      onUndoDecline();
      break;
    case 'draw-request':
      onDrawRequest();
      break;
    case 'draw-accept':
      onDrawAccept();
      break;
    case 'draw-decline':
      onDrawDecline();
      break;
    case 'resign':
      onResign(message.color);
      break;
    case 'time-control':
      applyRemoteTimeControl(message.control);
      break;
    case 'timeout':
      onTimeout(message.color);
      break;
    case 'rematch':
      onRematch(message.game);
      break;
    case 'bye':
      onPeerBye();
      break;
    default:
      break;
  }
}

function applyRemoteMove(message) {
  if (!onlineReady || connectionLost) return;
  if (message.color === onlineColor) return;
  if (message.ply !== state.moveLog.length) {
    toast('Рассинхронизация партии. Начните новую игру.');
    return;
  }
  if (!validSquare(message.from) || !validSquare(message.to)) return;

  const promotion = PROMOTION_TYPES.includes(message.promotion) ? message.promotion : 'Q';
  const result = makeMove(state, message.from, message.to, promotion);
  if (!result) {
    toast('Не удалось применить ход соперника');
    return;
  }

  pendingPromotion = null;
  promotionModal.hidden = true;
  // Если игрок просматривал историю, возвращаем его к актуальной позиции.
  reviewPly = null;
  clearBoardMarks();
  noteMovePlayed();
  applyClockAfterMove(message.color);
  // Соперник ответил ходом, а не согласием: запрос считается отклонённым.
  if (pendingUndo === 'sent') pendingUndo = null;
  if (pendingDraw === 'sent') pendingDraw = null;

  if (state.status !== 'playing') {
    premoves = [];
    pendingDraw = null;
    render();
    return;
  }

  if (premoves.length) {
    runPremoveChain();
  } else {
    render();
  }
}

/** Выполняет первый ход из очереди заранее и отправляет его сопернику. */
function runPremoveChain() {
  if (!onlineReady || !online || !onlineColor || premoves.length === 0) return;

  const { played, remaining } = executePremoveChain(state, premoves, onlineColor);
  premoves = remaining;

  if (played.length === 0) {
    if (premoves.length === 0) toast('Ход заранее не выполнен');
    render();
    return;
  }

  noteMovePlayed();
  applyClockAfterMove(onlineColor);
  if (state.status !== 'playing') pendingDraw = null;

  for (const move of played) {
    online.send({
      type: 'move',
      from: { r: move.from.r, c: move.from.c },
      to: { r: move.to.r, c: move.to.c },
      promotion: move.promotion || null,
      color: onlineColor,
      ply: move.ply,
    });
  }

  render();
}

function onPeerBye() {
  if (online) {
    online.close();
    online = null;
  }

  const wasReady = onlineReady;
  onlineReady = false;
  onlineColor = null;
  pendingUndo = null;
  pendingDraw = null;
  undoLocked = false;
  drawLocked = false;
  pendingPromotion = null;
  promotionModal.hidden = true;
  gameSeq = 0;
  closeConfirm();
  reviewPly = null;
  premoves = [];
  clearClock();

  if (wasReady) {
    connectionLost = true;
    orientation = 'w';
    render();
    toast('Соперник покинул партию');
  } else {
    createStatusEl.textContent = 'Соперник отменил игру.';
    joinErrorEl.textContent = 'Соперник отменил игру.';
    render();
  }
}

function leaveOnline() {
  if (online) {
    online.send({ type: 'bye' });
    online.close();
    online = null;
  }
  fullReset();
}

function fullReset() {
  if (online) {
    online.close();
    online = null;
  }
  onlineReady = false;
  onlineColor = null;
  onlineHost = false;
  pendingUndo = null;
  pendingDraw = null;
  undoLocked = false;
  drawLocked = false;
  pendingPromotion = null;
  connectionLost = false;
  orientation = 'w';
  promotionModal.hidden = true;
  gameSeq = 0;
  resetSessionScore();
  closeConfirm();
  lobbyModal.hidden = true;
  reviewPly = null;
  premoves = [];
  clearClock();
  resetState();
  clearBoardMarks();
  render();
}

function handleRestartButton() {
  if (connectionLost) {
    fullReset();
    return;
  }
  if (isGameOver()) {
    requestRematch();
    return;
  }
  if (onlineReady && !connectionLost) {
    requestSurrender();
    return;
  }
  fullReset();
}

function handleLeaveButton() {
  if (onlineReady || online) {
    leaveOnline();
    return;
  }
  fullReset();
}

// ---------- Лобби ----------

function toast() {
  // Всплывающие уведомления снизу отключены.
}

async function copyText(text) {
  if (!text) return false;

  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fallback ниже
  }

  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}

function resetLobby() {
  inviteBox.hidden = true;
  inviteLinkEl.value = '';
  inviteCodeEl.value = '';
  inviteTimeEl.hidden = true;
  inviteTimeEl.textContent = '';
  createStatusEl.textContent = '';
  createStatusEl.classList.remove('error');
  joinCodeEl.value = '';
  joinStatusEl.textContent = '';
  joinErrorEl.textContent = '';
  joinGameBtn.disabled = false;
  joinGameBtn.hidden = false;
  joinCodeEl.readOnly = false;
  createGameBtn.disabled = false;
  createGameBtn.hidden = false;
}

function showLobbyStep(step) {
  lobbyStepChoose.hidden = step !== 'choose';
  lobbyStepCreate.hidden = step !== 'create';
  lobbyStepJoin.hidden = step !== 'join';
}

function openLobby(step = 'choose') {
  resetLobby();
  renderTimeControlPicker();
  showLobbyStep(step);
  lobbyModal.hidden = false;
  warmUpSignalServers();
}

/** Заранее «будит» свой сигнальный сервер, пока игрок выбирает цвет/код. */
let signalWarmedUp = false;
function warmUpSignalServers() {
  if (signalWarmedUp) return;
  signalWarmedUp = true;

  for (const server of signalServerCandidates()) {
    if (server.cloud) continue;
    const scheme = server.secure ? 'https' : 'http';
    const port = server.port ? `:${server.port}` : '';
    const url = `${scheme}://${server.host}${port}${server.path}peerjs/id?key=${encodeURIComponent(server.key)}&_=${Date.now()}`;
    fetch(url, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
  }
}

function cancelLobby() {
  if (online && !onlineReady) {
    online.close();
    online = null;
    onlineColor = null;
  }
  onlineHost = false;
  lobbyModal.hidden = true;
  render();
}

function buildInviteLink(code) {
  return `${location.origin}${location.pathname}${location.search}#join=${code}`;
}

async function createGame() {
  if (online) return;

  const control = customTimeActive ? readCustomTimeControl() : lobbyTimeControl;
  if (customTimeActive && !control) {
    createStatusEl.textContent = `Укажите время от ${MIN_BASE_SECONDS / 60} до ${MAX_BASE_SECONDS / 60} минут и инкремент до ${MAX_INCREMENT_SECONDS} секунд.`;
    createStatusEl.classList.add('error');
    return;
  }

  const choice = document.querySelector('input[name="host-color"]:checked')?.value || 'w';
  const color = choice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : choice;

  hostTimeControl = control;
  onlineHost = true;
  createGameBtn.disabled = true;
  createStatusEl.classList.remove('error');
  createStatusEl.textContent = `Создаём игру…${signalHint()}`;
  inviteBox.hidden = true;
  leaveSent = false;

  let session = null;
  try {
    session = new OnlineGame(networkHandlers());
    online = session;
    onlineColor = color;

    const code = await session.host(color);
    if (online !== session) return;

    inviteCodeEl.value = code;
    inviteLinkEl.value = buildInviteLink(code);
    inviteTimeEl.textContent = `Контроль времени: ${timeControlLabel(hostTimeControl)}`;
    inviteTimeEl.hidden = false;
    inviteBox.hidden = false;
    createGameBtn.hidden = true;
  } catch (error) {
    if (online === session) {
      online = null;
      onlineColor = null;
      onlineHost = false;
    }
    session?.close();
    createStatusEl.textContent = `Не удалось создать игру: ${error.message}`;
    createStatusEl.classList.add('error');
  } finally {
    createGameBtn.disabled = false;
  }
}

async function joinGame() {
  const parsed = parseRoomCode(joinCodeEl.value);
  if (!parsed) {
    joinErrorEl.textContent = 'Неверный код. Вставьте ссылку или код вида w7k4m2p.';
    return;
  }

  if (online) {
    online.close();
    online = null;
  }

  joinGameBtn.disabled = true;
  joinErrorEl.textContent = '';
  joinStatusEl.textContent = `Подключаемся к игре…${signalHint()}`;
  leaveSent = false;
  onlineHost = false;

  let session = null;
  try {
    session = new OnlineGame(networkHandlers());
    online = session;
    onlineColor = parsed.hostColor === 'w' ? 'b' : 'w';
    orientation = onlineColor;

    await session.join(parsed.code);
    if (online !== session) return;

    joinGameBtn.hidden = true;
    joinCodeEl.readOnly = true;
    joinStatusEl.textContent = 'Соединение установлено.';
  } catch (error) {
    if (online === session) {
      online = null;
      onlineColor = null;
    }
    session?.close();
    joinStatusEl.textContent = '';
    joinErrorEl.textContent = error.message;
  } finally {
    joinGameBtn.disabled = false;
  }
}

// ---------- События ----------

boardEl.addEventListener('pointerdown', handleBoardPointerDown);
boardEl.addEventListener('pointermove', handleBoardPointerMove);
boardEl.addEventListener('pointerup', handleBoardPointerUp);
boardEl.addEventListener('pointercancel', handleBoardPointerCancel);
window.addEventListener('pointermove', handleBoardPointerMove);
window.addEventListener('pointerup', handleBoardPointerUp);
window.addEventListener('pointercancel', handleBoardPointerCancel);
boardEl.addEventListener('contextmenu', (event) => event.preventDefault());
boardEl.addEventListener('dragstart', (event) => event.preventDefault());
boardEl.addEventListener(
  'click',
  (event) => {
    if (!suppressNextClick) return;
    suppressNextClick = false;
    if (suppressClickTimer !== null) {
      clearTimeout(suppressClickTimer);
      suppressClickTimer = null;
    }
    event.preventDefault();
    event.stopPropagation();
  },
  true,
);
drawToggleBtn.addEventListener('click', toggleDrawMode);
flipBoardBtn.addEventListener('click', toggleBoardOrientation);

undoBtn.addEventListener('click', requestUndo);
undoPremoveBtn.addEventListener('click', undoLastPremove);
offerDrawBtn.addEventListener('click', requestDraw);
restartBtn.addEventListener('click', handleRestartButton);
leaveGameBtn.addEventListener('click', handleLeaveButton);
overlayRematchBtn.addEventListener('click', requestRematch);
overlayLeaveBtn.addEventListener('click', handleLeaveButton);

historyPrevBtn.addEventListener('click', reviewPrev);
historyNextBtn.addEventListener('click', reviewNext);

moveListEl.addEventListener('click', (event) => {
  const item = event.target.closest('.move-item');
  if (!item || item.dataset.ply === undefined) return;
  const ply = Number(item.dataset.ply);
  if (!Number.isInteger(ply)) return;
  goToPly(ply + 1);
});

confirmYesBtn.addEventListener('click', handleConfirmYes);
confirmNoBtn.addEventListener('click', handleConfirmNo);

friendBtn.addEventListener('click', () => openLobby('choose'));
lobbyCloseBtn.addEventListener('click', cancelLobby);

appearanceBtn.addEventListener('click', openAppearance);
appearanceCloseBtn.addEventListener('click', closeAppearance);
appearanceResetBtn.addEventListener('click', resetAppearance);
appearanceModal.addEventListener('click', (event) => {
  if (event.target === appearanceModal) closeAppearance();
});

lobbyCreateBtn.addEventListener('click', () => showLobbyStep('create'));
lobbyJoinBtn.addEventListener('click', () => showLobbyStep('join'));

createGameBtn.addEventListener('click', createGame);
joinGameBtn.addEventListener('click', joinGame);

customMinutesEl.addEventListener('input', handleCustomTimeInput);
customIncrementEl.addEventListener('input', handleCustomTimeInput);

document.querySelectorAll('[data-back]').forEach((button) => {
  button.addEventListener('click', () => {
    if (online && !onlineReady) {
      online.close();
      online = null;
      onlineColor = null;
    }
    onlineHost = false;
    resetLobby();
    showLobbyStep('choose');
    render();
  });
});

lobbyModal.addEventListener('click', async (event) => {
  if (event.target === lobbyModal) {
    cancelLobby();
    return;
  }

  const copyButton = event.target.closest('[data-copy]');
  if (!copyButton) return;

  const field = document.getElementById(copyButton.dataset.copy);
  if (!field || !field.value) return;

  const copied = await copyText(field.value);
  toast(copied ? 'Скопировано' : 'Не удалось скопировать — выделите текст вручную');
});

promotionModal.addEventListener('click', (event) => {
  if (event.target === promotionModal) cancelPromotion();
});

function notifyPeerLeaving() {
  if (leaveSent) return;
  leaveSent = true;
  if (online) online.send({ type: 'bye' });
}

window.addEventListener('pagehide', notifyPeerLeaving);
window.addEventListener('beforeunload', notifyPeerLeaving);

document.addEventListener('keydown', (event) => {
  const target = event.target;
  const typing =
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable);

  if (event.key === 'Escape') {
    if (!confirmModal.hidden) {
      handleConfirmNo();
      return;
    }
    if (!appearanceModal.hidden) {
      closeAppearance();
      return;
    }
    if (!lobbyModal.hidden) {
      cancelLobby();
      return;
    }
    if (pendingPromotion) {
      cancelPromotion();
      return;
    }
    if (premoves.length) {
      clearPremoves();
      toast('Ходы заранее отменены');
      return;
    }
    if (boardMarks.length || activeMark) {
      clearBoardMarks();
      return;
    }
    if (isReviewing()) {
      stopReview();
      return;
    }
    if (state.selected) {
      state.selected = null;
      render();
    }
    return;
  }

  if (typing) return;

  if (!lobbyModal.hidden || !confirmModal.hidden || pendingPromotion) return;

  const key = event.key.toLowerCase();
  const isFlipKey =
    event.code === 'KeyX' || key === 'x' || key === 'х';

  if (!event.ctrlKey && !event.metaKey && !event.altKey && isFlipKey) {
    event.preventDefault();
    if (!event.repeat) toggleBoardOrientation();
    return;
  }

  const isDrawKey =
    event.code === 'KeyD' || key === 'd' || key === 'в';

  if (!event.ctrlKey && !event.metaKey && !event.altKey && isDrawKey) {
    event.preventDefault();
    if (!event.repeat) toggleDrawMode();
    return;
  }

  const isUndoPremoveKey =
    event.code === 'KeyZ' || key === 'z' || key === 'я';

  if (!event.ctrlKey && !event.metaKey && !event.altKey && isUndoPremoveKey) {
    event.preventDefault();
    if (!event.repeat) undoLastPremove();
    return;
  }

  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    reviewPrev();
    return;
  }

  if (event.key === 'ArrowRight') {
    event.preventDefault();
    reviewNext();
    return;
  }

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (!pendingPromotion) requestUndo();
  }
});

// ---------- Старт ----------

loadAppearance();
applyAppearance();
renderAppearanceOptions();
renderTimeControlPicker();

function joinCodeFromLink() {
  if (!location.hash.startsWith('#join=')) return '';
  const code = location.hash.slice('#join='.length);
  history.replaceState(null, '', location.pathname + location.search);
  return code;
}

const linkCode = joinCodeFromLink();

if (linkCode) {
  openLobby('join');
  joinCodeEl.value = linkCode;
  joinGame();
} else {
  render();
}
