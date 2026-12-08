// Сигнальный сервер PeerJS для Chaos Chess.
// Нужен только для обмена SDP/ICE при рукопожатии: ходы потом идут напрямую
// между браузерами по DataChannel и через сервер не проходят.
//
// Запуск: npm install && npm start
// Переменные окружения:
//   PORT      — порт (по умолчанию 9000, на хостинге обычно выдаётся сам);
//   PEER_PATH — префикс пути (по умолчанию '/');
//   PEER_KEY  — ключ PeerJS (по умолчанию 'peerjs').
import { PeerServer } from 'peer';

const port = Number(process.env.PORT || 9000);
const path = process.env.PEER_PATH || '/';
const key = process.env.PEER_KEY || 'peerjs';

const server = PeerServer({
  port,
  path,
  key,
  proxied: true,
  allow_discovery: false,
});

server.on('connection', (client) => {
  console.log(`[peer] connected ${client.getId()}`);
});

server.on('disconnect', (client) => {
  console.log(`[peer] disconnected ${client.getId()}`);
});

console.log(`[peer] listening on :${port}, path "${path}", key "${key}"`);
