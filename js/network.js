// Прямое P2P-соединение через WebRTC — без собственного сервера.
//
// Сигнализация (обмен SDP и ICE-кандидатами) выполняется вручную:
//   1. Создатель игры получает код приглашения (offer) и отправляет другу.
//   2. Друг вставляет код, получает код-ответ (answer) и отправляет обратно.
//   3. Создатель вставляет код-ответ — устанавливается прямое соединение.
//
// После этого ходы идут напрямую между браузерами по DataChannel.

const SIGNAL_VERSION = 1;

const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

function bytesToBase64Url(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text) {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function gzip(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Кодирует данные сигнализации в короткий URL-безопасный код. */
export async function encodeSignal(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify({ v: SIGNAL_VERSION, ...payload }));
  const compressed = await gzip(bytes);
  if (compressed) return `1${bytesToBase64Url(compressed)}`;
  return `0${bytesToBase64Url(bytes)}`;
}

/** Декодирует код приглашения или код-ответ. */
export async function decodeSignal(code) {
  const text = String(code || '').trim();
  if (text.length < 2) throw new Error('Код пустой или слишком короткий.');

  const prefix = text[0];
  if (prefix !== '0' && prefix !== '1') {
    throw new Error('Неизвестный формат кода. Скопируйте его целиком.');
  }

  let bytes;
  try {
    bytes = base64UrlToBytes(text.slice(1));
  } catch {
    throw new Error('Код повреждён. Скопируйте его целиком.');
  }

  let jsonBytes;
  try {
    jsonBytes = prefix === '1' ? await gunzip(bytes) : bytes;
  } catch {
    throw new Error('Не удалось распаковать код.');
  }

  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(jsonBytes));
  } catch {
    throw new Error('Не удалось прочитать код.');
  }

  if (!data || data.v !== SIGNAL_VERSION) {
    throw new Error('Код создан в несовместимой версии игры.');
  }

  return data;
}

function waitForIceGathering(pc, timeoutMs = 8000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();

  return new Promise((resolve) => {
    let timer = null;

    const finish = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      if (timer !== null) clearTimeout(timer);
      resolve();
    };

    const check = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };

    pc.addEventListener('icegatheringstatechange', check);
    timer = setTimeout(finish, timeoutMs);
  });
}

export function isWebRtcSupported() {
  return typeof RTCPeerConnection === 'function';
}

/**
 * Одна P2P-сессия. Обработчики:
 *   onOpen()          — DataChannel открыт;
 *   onMessage(message) — пришло сообщение;
 *   onClose()         — соединение потеряно.
 */
export class OnlineGame {
  constructor(handlers = {}) {
    if (!isWebRtcSupported()) {
      throw new Error('Браузер не поддерживает WebRTC.');
    }

    this.handlers = handlers;
    this.closed = false;
    this.channel = null;
    this.disconnectTimer = null;
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    this.pc.ondatachannel = (event) => this.attachChannel(event.channel);

    this.pc.onconnectionstatechange = () => this.evaluateConnectionState();
    this.pc.oniceconnectionstatechange = () => this.evaluateConnectionState();
  }

  evaluateConnectionState() {
    if (this.closed) return;

    const pcState = this.pc.connectionState;
    const iceState = this.pc.iceConnectionState;

    if (
      pcState === 'failed' ||
      pcState === 'closed' ||
      iceState === 'failed' ||
      iceState === 'closed'
    ) {
      this.notifyClosed();
      return;
    }

    if (pcState === 'disconnected' || iceState === 'disconnected') {
      if (this.disconnectTimer !== null) return;
      // Даём соединению шанс восстановиться, но не ждём стандартные 30 секунд.
      this.disconnectTimer = setTimeout(() => {
        this.disconnectTimer = null;
        if (this.closed) return;
        const currentPc = this.pc.connectionState;
        const currentIce = this.pc.iceConnectionState;
        if (
          currentPc === 'disconnected' ||
          currentPc === 'failed' ||
          currentIce === 'disconnected' ||
          currentIce === 'failed'
        ) {
          this.notifyClosed();
        }
      }, 4000);
      return;
    }

    if (this.disconnectTimer !== null) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
  }

  attachChannel(channel) {
    this.channel = channel;

    channel.onopen = () => {
      if (!this.closed) this.handlers.onOpen?.();
    };
    channel.onclose = () => this.notifyClosed();
    channel.onerror = () => {};
    channel.onmessage = (event) => {
      if (this.closed) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message && typeof message.type === 'string') {
        this.handlers.onMessage?.(message);
      }
    };
  }

  /** Создатель игры: offer + приглашение. */
  async createOffer(hostColor) {
    this.attachChannel(this.pc.createDataChannel('chess', { ordered: true }));

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitForIceGathering(this.pc);

    return encodeSignal({
      type: 'offer',
      hostColor: hostColor === 'b' ? 'b' : 'w',
      sdp: this.pc.localDescription.sdp,
    });
  }

  /** Приглашённый: принимает offer и возвращает код-ответ. */
  async acceptOffer(code) {
    const data = await decodeSignal(code);
    if (data.type !== 'offer') {
      throw new Error('Это не код приглашения. Нужен код, созданный в игре.');
    }
    if (!data.sdp) throw new Error('В коде приглашения нет данных соединения.');

    await this.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIceGathering(this.pc);

    return {
      hostColor: data.hostColor === 'b' ? 'b' : 'w',
      answerCode: await encodeSignal({
        type: 'answer',
        sdp: this.pc.localDescription.sdp,
      }),
    };
  }

  /** Создатель: применяет код-ответ друга. */
  async acceptAnswer(code) {
    const data = await decodeSignal(code);
    if (data.type !== 'answer') {
      throw new Error('Это не код-ответ. Нужен код, который прислал друг.');
    }
    if (!data.sdp) throw new Error('В коде-ответе нет данных соединения.');

    await this.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
  }

  send(message) {
    if (!this.channel || this.channel.readyState !== 'open') return false;
    try {
      this.channel.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  close() {
    this.closed = true;

    if (this.disconnectTimer !== null) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }

    if (this.channel) {
      this.channel.onopen = null;
      this.channel.onclose = null;
      this.channel.onmessage = null;
      this.channel.onerror = null;
      try {
        this.channel.close();
      } catch {
        // ignore
      }
      this.channel = null;
    }

    try {
      this.pc.close();
    } catch {
      // ignore
    }
  }

  notifyClosed() {
    if (this.closed) return;
    this.closed = true;
    if (this.disconnectTimer !== null) {
      clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
    this.handlers.onClose?.();
  }
}
