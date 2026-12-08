// Автотесты сетевого слоя на фейковом PeerJS (без браузера).

import test from 'node:test';
import assert from 'node:assert/strict';

import { OnlineGame } from '../js/network.js';

class Emitter {
  constructor() {
    this.listeners = new Map();
  }

  on(event, handler) {
    const list = this.listeners.get(event) || [];
    list.push(handler);
    this.listeners.set(event, list);
  }

  emit(event, ...args) {
    for (const handler of this.listeners.get(event) || []) handler(...args);
  }
}

let peers = new Map();
let peerSeq = 0;

class FakeConn extends Emitter {
  constructor() {
    super();
    this.open = false;
    this.closed = false;
    this.remote = null;
  }

  send(data) {
    if (!this.open || this.closed || !this.remote) return;
    const remote = this.remote;
    queueMicrotask(() => {
      if (!remote.closed) remote.emit('data', data);
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    this.emit('close');

    const remote = this.remote;
    if (remote && !remote.closed) {
      remote.closed = true;
      remote.open = false;
      remote.emit('close');
    }
  }
}

class FakePeer extends Emitter {
  constructor(id, options = {}) {
    super();
    this.id = id || `guest${++peerSeq}`;
    this.options = options;
    this.destroyed = false;
    this.conns = [];
    peers.set(this.id, this);
    queueMicrotask(() => {
      if (this.destroyed) return;
      if (options.host === 'dead.example.com') {
        this.emit('error', { type: 'network' });
        return;
      }
      this.emit('open', this.id);
    });
  }

  connect(id) {
    const host = peers.get(id);
    const guestConn = new FakeConn();

    if (!host) {
      queueMicrotask(() => {
        if (!this.destroyed) this.emit('error', { type: 'peer-unavailable' });
      });
      return guestConn;
    }

    const hostConn = new FakeConn();
    hostConn.remote = guestConn;
    guestConn.remote = hostConn;
    host.conns.push(hostConn);
    this.conns.push(guestConn);
    host.emit('connection', hostConn);

    queueMicrotask(() => {
      if (!hostConn.closed) {
        hostConn.open = true;
        hostConn.emit('open');
      }
      if (!guestConn.closed) {
        guestConn.open = true;
        guestConn.emit('open');
      }
    });

    return guestConn;
  }

  reconnect() {}

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (peers.get(this.id) === this) peers.delete(this.id);
    for (const conn of this.conns) conn.close();
    this.conns = [];
    this.emit('close');
  }
}

async function withFakePeer(run) {
  const previousPeer = globalThis.Peer;
  const previousRtc = globalThis.RTCPeerConnection;
  peers = new Map();
  peerSeq = 0;
  globalThis.Peer = FakePeer;
  globalThis.RTCPeerConnection = function RTCPeerConnection() {};

  try {
    await run();
  } finally {
    globalThis.Peer = previousPeer;
    globalThis.RTCPeerConnection = previousRtc;
  }
}

test('OnlineGame: хост и гость соединяются, ходы доходят в обе стороны', async () => {
  await withFakePeer(async () => {
    const hostMessages = [];
    const guestMessages = [];
    let hostOpened = 0;
    let guestOpened = 0;

    const host = new OnlineGame({
      onOpen: () => {
        hostOpened += 1;
      },
      onMessage: (message) => hostMessages.push(message),
    });
    const guest = new OnlineGame({
      onOpen: () => {
        guestOpened += 1;
      },
      onMessage: (message) => guestMessages.push(message),
    });

    const code = await host.host('w');
    assert.match(code, /^w[a-z2-9]{6}$/);

    await guest.join(code);
    assert.equal(hostOpened, 1);
    assert.equal(guestOpened, 1);

    assert.equal(guest.send({ type: 'move', ply: 0 }), true);
    assert.equal(host.send({ type: 'undo-request' }), true);
    await new Promise((resolve) => queueMicrotask(resolve));

    assert.deepEqual(hostMessages, [{ type: 'move', ply: 0 }]);
    assert.deepEqual(guestMessages, [{ type: 'undo-request' }]);

    host.close();
    guest.close();
  });
});

test('OnlineGame.join: неверный код отклоняется без подключения', async () => {
  await withFakePeer(async () => {
    const game = new OnlineGame();
    await assert.rejects(() => game.join('hello'), /Неверный код/);
    game.close();
  });
});

test('OnlineGame.join: несуществующая комната даёт понятную ошибку', async () => {
  await withFakePeer(async () => {
    const game = new OnlineGame();
    await assert.rejects(() => game.join('wabcd23'), /не найдена/);
    game.close();
  });
});

test('OnlineGame: недоступный сигнальный сервер пропускается', async () => {
  await withFakePeer(async () => {
    const previousLocation = globalThis.location;
    globalThis.location = {
      search: '?signal=wss://dead.example.com&signal=wss://good.example.com',
    };

    try {
      const game = new OnlineGame();
      const code = await game.host('w');
      assert.match(code, /^w[a-z2-9]{6}$/);
      assert.equal(game.currentServer.host, 'good.example.com');
      game.close();
    } finally {
      globalThis.location = previousLocation;
    }
  });
});

test('OnlineGame: закрытие соединения вызывает onClose', async () => {
  await withFakePeer(async () => {
    let closed = 0;
    const host = new OnlineGame({ onClose: () => { closed += 1; } });
    const guest = new OnlineGame();

    const code = await host.host('b');
    await guest.join(code);

    guest.close();
    assert.equal(closed, 1);
    host.close();
  });
});
