# Сигнальный сервер (PeerServer)

Нужен только для рукопожатия WebRTC. Публичный PeerJS Cloud (`0.peerjs.com`)
иногда блокируется (Cloudflare отвечает 403), из-за чего игра пишет
«Нет связи с сервером подключения». Этот сервер заменяет облако.

Сайт остаётся статическим: `server/` — отдельный маленький Node-процесс,
он не входит в сборку GitHub Pages.

Текущий боевой сервер: `wss://chaos-chess-signal.onrender.com`
(прописан в `SIGNAL_SERVERS` в `js/network.js`).

## Локальный запуск

```bash
cd server
npm install
npm start
# [peer] listening on :9000, path "/", key "peerjs"
```

Проверка в браузере: откройте статический сайт локально (например,
`python -m http.server` или `npx serve .` в корне репозитория) и добавьте
параметр к адресу

```
index.html?signal=ws://localhost:9000
```

`ws://` работает, только если страница открыта по `http://` или как файл.
На GitHub Pages (https) браузер заблокирует незашифрованный WebSocket —
для боевого сервера нужен `wss://` (у Render и аналогов он есть из коробки).

## Бесплатный хостинг (пример: Render)

1. Запушьте репозиторий на GitHub.
2. Render → New → **Web Service** → выберите репозиторий.
3. Root Directory: `server`
   Build Command: `npm install`
   Start Command: `npm start`
   Instance Type: Free
4. После деплоя получите адрес вида `chaos-chess-signal.onrender.com`.
   Он работает по HTTPS/WSS, порт 443.

Проверка, что сервер жив:

```
https://chaos-chess-signal.onrender.com/peerjs/id?key=peerjs
```

Должна вернуться случайная строка ID (а не 403/404).

## Подключение игры к серверу

Любой из способов:

1. **Без правки кода** — открыть игру со ссылкой:
   `https://<сайт>/index.html?signal=wss://chaos-chess-signal.onrender.com`
   Ссылка-приглашение собирается из `location.search`, поэтому `?signal=`
   автоматически попадает в неё — другу достаточно открыть приглашение.
2. **В коде** — `js/network.js`, массив `SIGNAL_SERVERS`:

```js
const SIGNAL_SERVERS = [
  'wss://chaos-chess-signal.onrender.com',
];
```

Порядок попыток: `?signal=` из ссылки → `SIGNAL_SERVERS` → PeerJS Cloud.

Важно: оба игрока должны попасть на один и тот же сигнальный сервер.
Если один создал комнату на своём сервере, а второй ищет её в облаке —
он получит «Игра не найдена». Поэтому лучше прописать адрес в
`SIGNAL_SERVERS` (п. 2), чтобы он применялся у всех.

## Нюансы бесплатных тарифов

- Render Free засыпает после ~15 минут простоя; первый запрос после сна
  может идти 30–60 с. Поэтому в проекте:
  - таймаут своего сервера увеличен до 60 с (`CUSTOM_SIGNAL_TIMEOUT`),
    а в лобби показывается подсказка «Сервер может просыпаться до минуты»;
  - при открытии лобби отправляется прогрев запроса (`warmUpSignalServers`);
  - GitHub Actions `.github/workflows/signal-keepalive.yml` пингует сервер
    каждые 10 минут, чтобы он не засыпал.
  Альтернатива — недорогой инстанс без сна или cron-job.org.
- Трафик мизерный: через сервер идут только SDP/ICE при подключении.
