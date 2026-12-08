// P2P-соединение через WebRTC с автоматической сигнализацией.
//
// Для рукопожатия (обмена SDP и ICE-кандидатами) используется публичный
// PeerJS Cloud — бесплатно и без собственного сервера. После рукопожатия
// ходы идут напрямую между браузерами по DataChannel.
//
// Создатель получает короткий код комнаты вида "w7k4m2p": первая буква —
// цвет создателя (w/b), остальное — случайный ID. Друг открывает ссылку
// или вводит код, и соединение устанавливается автоматически.
//
// STUN помогает браузерам узнать внешний адрес и обычно достаточен для
// домашних сетей. Для строгого NAT (мобильный интернет, корпоративный Wi-Fi,
// некоторые провайдеры) нужен TURN-ретранслятор. Бесплатные 20 ГБ/мес даёт
// Metered Open Relay: создайте там credential и вставьте его в TURN_SERVERS.
// Формат:
//   { urls: 'turn:standard.relay.metered.ca:80', username: '...', credential: '...' }
const TURN_SERVERS = [];

const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const ROOM_RANDOM_LENGTH = 6;
const PEER_OPEN_TIMEOUT = 25000;
const CONNECT_TIMEOUT = 25000;

const ICE_SERVERS = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun.cloudflare.com:3478',
    ],
  },
  ...TURN_SERVERS,
];

function getPeerCtor() {
  const PeerCtor = globalThis.Peer;
  if (typeof PeerCtor !== 'function') {
    throw new Error('Библиотека PeerJS не загружена. Обновите страницу.');
  }
  return PeerCtor;
}

/**
 * Генерирует код комнаты. Первый символ — цвет создателя ('w' или 'b').
 * @param {'w'|'b'} hostColor
 * @param {() => number} random
 */
export function makeRoomCode(hostColor, random = Math.random) {
  let suffix = '';
  for (let i = 0; i < ROOM_RANDOM_LENGTH; i += 1) {
    const value = Number(random());
    const index = Number.isFinite(value)
      ? Math.min(ROOM_ALPHABET.length - 1, Math.max(0, Math.floor(value * ROOM_ALPHABET.length)))
      : 0;
    suffix += ROOM_ALPHABET[index];
  }
  return `${hostColor === 'b' ? 'b' : 'w'}${suffix}`;
}

/**
 * Разбирает код комнаты, ссылку с #join=... или ?join=...
 * @returns {{ code: string, roomId: string, hostColor: 'w'|'b' } | null}
 */
export function parseRoomCode(input) {
  const text = String(input || '').trim();
  if (!text) return null;

  let candidate = text;

  if (!/^[wb][a-z0-9]{6}$/i.test(text)) {
    const hashPart = text.includes('#') ? text.split('#')[1] : '';
    const queryPart = text.includes('?') ? text.slice(text.indexOf('?') + 1).split('#')[0] : '';
    const fromHash = hashPart ? new URLSearchParams(hashPart).get('join') : null;
    const fromQuery = queryPart ? new URLSearchParams(queryPart).get('join') : null;
    if (fromHash) {
      candidate = fromHash;
    } else if (fromQuery) {
      candidate = fromQuery;
    } else {
      const inline = text.match(/[#?&]join=([0-9A-Za-z_-]+)/);
      if (inline) candidate = inline[1];
    }
  }

  const code = candidate.replace(/\s+/g, '').toLowerCase();
  if (!/^[wb][a-z0-9]{6}$/.test(code)) return null;

  return {
    code,
    roomId: code,
    hostColor: code[0] === 'b' ? 'b' : 'w',
  };
}

export function isWebRtcSupported() {
  return typeof RTCPeerConnection === 'function';
}

/**
 * Одна P2P-сессия. Обработчики:
 *   onOpen()           — DataChannel открыт;
 *   onMessage(message) — пришло сообщение;
 *   onClose()          — соединение потеряно.
 */
export class OnlineGame {
  constructor(handlers = {}) {
    if (!isWebRtcSupported()) {
      throw new Error('Браузер не поддерживает WebRTC.');
    }

    this.handlers = handlers;
    this.closed = false;
    this.ready = false;
    this.peer = null;
    this.conn = null;
    this.connectTimer = null;
    this.pendingConnect = null;
  }

  /** Создатель игры: ждёт открытия PeerJS и возвращает код комнаты. */
  async host(hostColor) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const roomId = makeRoomCode(hostColor);
      try {
        await this.openPeer(roomId);
        if (!this.peer) throw new Error('Соединение прервано. Попробуйте ещё раз.');
        return roomId;
      } catch (error) {
        this.destroyPeer();
        if (error && error.type === 'unavailable-id') continue;
        throw error;
      }
    }
    throw new Error('Не удалось создать комнату. Попробуйте ещё раз.');
  }

  /** Приглашённый: подключается к комнате и ждёт открытия DataChannel. */
  async join(roomCode) {
    const parsed = parseRoomCode(roomCode);
    if (!parsed) {
      throw new Error('Неверный код игры. Проверьте ссылку или код.');
    }

    await this.openPeer(null);
    if (!this.peer) throw new Error('Соединение прервано. Попробуйте ещё раз.');

    const conn = this.peer.connect(parsed.roomId, { reliable: true });
    this.attachConnection(conn);

    await this.waitForConnection();
    return { hostColor: parsed.hostColor };
  }

  openPeer(id) {
    const PeerCtor = getPeerCtor();

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;

      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        fn(value);
      };

      let peer;
      try {
        peer = new PeerCtor(id, {
          debug: 0,
          config: { iceServers: ICE_SERVERS },
        });
      } catch (error) {
        reject(error);
        return;
      }

      this.peer = peer;

      peer.on('open', (openId) => {
        if (this.closed || this.peer !== peer) return;
        finish(resolve, openId);
      });

      peer.on('connection', (conn) => {
        if (this.closed || this.peer !== peer) return;
        this.attachConnection(conn);
      });

      peer.on('error', (error) => {
        if (this.closed || this.peer !== peer) return;
        if (!settled) {
          finish(reject, this.describeError(error));
          return;
        }
        this.handlePeerError(error);
      });

      peer.on('disconnected', () => {
        if (this.closed || this.peer !== peer) return;
        try {
          this.peer.reconnect();
        } catch {
          // PeerJS сам попробует переподключиться.
        }
      });

      peer.on('close', () => {
        if (this.closed || this.peer !== peer) return;
        if (!settled) {
          finish(reject, new Error('Сервер подключения закрыл соединение.'));
          return;
        }
        this.notifyClosed();
      });

      timer = setTimeout(() => {
        finish(reject, new Error('Сервер подключения не отвечает. Проверьте интернет.'));
      }, PEER_OPEN_TIMEOUT);
    });
  }

  attachConnection(conn) {
    if (this.closed) {
      try {
        conn.close();
      } catch {
        // ignore
      }
      return;
    }

    if (this.conn && this.conn !== conn) {
      try {
        conn.close();
      } catch {
        // ignore
      }
      return;
    }

    this.conn = conn;

    conn.on('open', () => this.markOpen());
    conn.on('close', () => this.notifyClosed());
    conn.on('error', () => this.notifyClosed());
    conn.on('data', (data) => this.handleData(data));

    if (conn.open) this.markOpen();
  }

  handleData(data) {
    if (this.closed) return;

    let message = data;
    if (typeof data === 'string') {
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
    }

    if (message && typeof message.type === 'string') {
      this.handlers.onMessage?.(message);
    }
  }

  markOpen() {
    if (this.closed || this.ready) return;
    this.ready = true;

    if (this.connectTimer !== null) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }

    const pending = this.pendingConnect;
    this.pendingConnect = null;
    pending?.resolve();

    this.handlers.onOpen?.();
  }

  waitForConnection() {
    if (this.ready) return Promise.resolve();

    return new Promise((resolve, reject) => {
      this.pendingConnect = { resolve, reject };
      this.connectTimer = setTimeout(() => {
        this.pendingConnect = null;
        this.connectTimer = null;
        if (!this.ready) {
          reject(new Error('Не удалось установить соединение. Попробуйте ещё раз.'));
          this.close();
        }
      }, CONNECT_TIMEOUT);
    });
  }

  describeError(error) {
    const type = error && error.type;
    const described = this.describeErrorByType(type, error);
    described.type = type;
    return described;
  }

  describeErrorByType(type, error) {
    if (type === 'peer-unavailable') {
      return new Error('Игра не найдена. Проверьте код или попросите друга создать её заново.');
    }
    if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
      return new Error('Нет связи с сервером подключения. Проверьте интернет.');
    }
    if (type === 'browser-incompatible') {
      return new Error('Браузер не поддерживает WebRTC.');
    }
    if (error && error.message) return new Error(error.message);
    return new Error('Не удалось подключиться к серверу.');
  }

  handlePeerError(error) {
    const type = error && error.type;
    // Потеря связи с сигнальным сервером не рвёт уже открытый DataChannel.
    if (type === 'peer-unavailable' || type === 'network' || type === 'socket-error') {
      if (!this.ready) this.notifyClosed(this.describeError(error));
    }
  }

  send(message) {
    if (!this.conn || !this.conn.open) return false;
    try {
      this.conn.send(message);
      return true;
    } catch {
      return false;
    }
  }

  destroyPeer() {
    if (!this.peer) return;
    const peer = this.peer;
    this.peer = null;
    try {
      peer.destroy();
    } catch {
      // ignore
    }
  }

  close() {
    this.closed = true;
    this.ready = false;

    if (this.connectTimer !== null) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }

    const pending = this.pendingConnect;
    this.pendingConnect = null;
    pending?.reject(new Error('Соединение отменено.'));

    if (this.conn) {
      const conn = this.conn;
      this.conn = null;
      try {
        conn.close();
      } catch {
        // ignore
      }
    }

    this.destroyPeer();
  }

  notifyClosed(error) {
    if (this.closed) return;
    this.closed = true;
    this.ready = false;

    if (this.connectTimer !== null) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }

    const pending = this.pendingConnect;
    this.pendingConnect = null;
    pending?.reject(error || new Error('Соединение не установлено.'));

    this.destroyPeer();
    this.handlers.onClose?.();
  }
}
