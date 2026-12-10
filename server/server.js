/**
 * 三人象棋联机服务：静态托管 web/ + WebSocket 房间。
 * 启动：cd server && npm install && node server.js
 * 环境变量：PORT（默认 8080）、HOST（默认 0.0.0.0）
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');
const E = require('../web/js/engine.js');
const AI = require('../web/js/ai.js');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const WEB_ROOT = path.resolve(__dirname, '..', 'web');
const CAMPS = E.ORDER;
const IDLE_ROOM_MS = 10 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

/* ---------------- 静态文件 ---------------- */
const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (e) {
    res.writeHead(400);
    return res.end('bad request');
  }
  if (urlPath === '/' || urlPath === '') urlPath = '/index.html';
  const file = path.normalize(path.join(WEB_ROOT, urlPath));
  if (!file.startsWith(WEB_ROOT)) {
    res.writeHead(403);
    return res.end('forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 页面不存在');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
});

/* ---------------- 房间 ---------------- */
const rooms = new Map();

function randomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function newRoom() {
  const room = {
    code: randomCode(),
    players: [],        // { token, name, camp, ws, lastSeen }
    state: null,
    started: false,
    firstIndex: 0,
    lastActive: Date.now()
  };
  rooms.set(room.code, room);
  return room;
}

function roomView(room) {
  return {
    code: room.code,
    players: room.players.map(p => ({
      name: p.name,
      camp: p.camp,
      online: !!p.ws && p.ws.readyState === 1,
      bot: !!p.bot
    })),
    started: room.started
  };
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (e) { /* 忽略发送失败 */ }
  }
}

function broadcast(room, obj, except) {
  for (const p of room.players) {
    if (p.ws && p.ws !== except) send(p.ws, obj);
  }
}

function broadcastRoom(room) {
  broadcast(room, { type: 'room', ...roomView(room) });
}

/** 广播局面，并在轮到电脑时安排它自动应招。 */
function broadcastState(room) {
  broadcast(room, { type: 'state', state: room.state });
  scheduleBot(room);
}

function scheduleBot(room) {
  if (!room.started || !room.state || room.state.over) return;
  const mover = E.nextMover(room.state);
  if (!mover) return;
  const player = room.players.find(p => p.camp === mover);
  if (!player || !player.bot) return;

  setTimeout(() => {
    const current = rooms.get(room.code);
    if (!current || !current.started || !current.state || current.state.over) return;
    if (E.nextMover(current.state) !== mover) return;
    const pick = AI.chooseMove(current.state, mover);
    if (!pick) return;
    E.applyMove(current.state, pick.piece, {
      c: pick.move.c,
      r: pick.move.r,
      fc: pick.piece.c,
      fr: pick.piece.r
    });
    touch(current);
    broadcast(current, { type: 'state', state: current.state });
    broadcastRoom(current);
    scheduleBot(current);
  }, 550);
}

function findPlayer(room, token) {
  return room.players.find(p => p.token === token) || null;
}

function occupiedCamps(room) {
  return new Set(room.players.map(p => p.camp));
}

function freeCamp(room) {
  return CAMPS.find(c => !occupiedCamps(room).has(c)) || null;
}

function touch(room) {
  room.lastActive = Date.now();
}

/* ---------------- 连接 ---------------- */
const wss = new WebSocket.Server({ server, maxPayload: 64 * 1024 });

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.room = null;
  ws.token = null;
  ws.rate = { count: 0, since: Date.now() };

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    // 简单限流：每秒最多 20 条
    const now = Date.now();
    if (now - ws.rate.since > 1000) { ws.rate.count = 0; ws.rate.since = now; }
    if (++ws.rate.count > 20) return;

    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
    if (!msg || typeof msg.type !== 'string') return;
    handle(ws, msg);
  });

  ws.on('close', () => {
    const room = ws.room;
    const token = ws.token;
    if (!room) return;
    const player = findPlayer(room, token);
    if (player && player.ws === ws) player.ws = null;
    broadcastRoom(room);
    setTimeout(() => {
      const current = rooms.get(room.code);
      if (!current) return;
      const p = findPlayer(current, token);
      if (p && !p.ws) {
        current.players = current.players.filter(x => x.token !== token);
        if (current.players.length === 0) rooms.delete(current.code);
        else broadcastRoom(current);
      }
    }, 60 * 1000);
  });
});

function handle(ws, msg) {
  switch (msg.type) {
    case 'create': return createRoom(ws, msg);
    case 'join': return joinRoom(ws, msg);
    case 'start': return startGame(ws);
    case 'move': return applyClientMove(ws, msg);
    case 'restart': return restartGame(ws);
    case 'addBot': return addBot(ws);
    case 'leave': return leaveRoom(ws);
    case 'ping': return send(ws, { type: 'pong' });
    default: return send(ws, { type: 'error', message: '未知消息类型' });
  }
}

function cleanName(name) {
  const value = String(name || '玩家').trim().slice(0, 12);
  return value || '玩家';
}

function createRoom(ws, msg) {
  if (ws.room) leaveRoom(ws);
  const room = newRoom();
  const token = crypto.randomUUID();
  const player = { token, name: cleanName(msg.name), camp: 'wei', ws, lastSeen: Date.now() };
  room.players.push(player);
  ws.room = room;
  ws.token = token;
  touch(room);
  send(ws, { type: 'joined', token, camp: player.camp, code: room.code });
  broadcastRoom(room);
}

function joinRoom(ws, msg) {
  const code = String(msg.room || '').toUpperCase().trim();
  const room = rooms.get(code);
  if (!room) return send(ws, { type: 'error', message: '房间不存在，检查房间号' });
  if (ws.room && ws.room !== room) leaveRoom(ws);

  const token = String(msg.token || '');
  let player = token ? findPlayer(room, token) : null;

  if (player) {
    player.ws = ws;
    player.lastSeen = Date.now();
    if (msg.name) player.name = cleanName(msg.name);
  } else {
    if (room.started) return send(ws, { type: 'error', message: '对局已开始，无法加入' });
    const camp = freeCamp(room);
    if (!camp) return send(ws, { type: 'error', message: '房间已满（3 人）' });
    player = {
      token: crypto.randomUUID(),
      name: cleanName(msg.name),
      camp,
      ws,
      lastSeen: Date.now()
    };
    room.players.push(player);
  }

  ws.room = room;
  ws.token = player.token;
  touch(room);
  send(ws, { type: 'joined', token: player.token, camp: player.camp, code: room.code });
  if (room.state) send(ws, { type: 'state', state: room.state });
  broadcastRoom(room);
}

function isHost(ws, room) {
  const host = room.players.find(p => !p.bot);
  return !!host && host.token === ws.token;
}

function addBot(ws) {
  const room = ws.room;
  if (!room) return;
  if (!isHost(ws, room)) return send(ws, { type: 'error', message: '只有房主能加电脑' });
  if (room.started) return send(ws, { type: 'error', message: '对局已开始，不能再加电脑' });
  if (room.players.length >= 3) return send(ws, { type: 'error', message: '房间已满' });
  const camp = freeCamp(room);
  if (!camp) return send(ws, { type: 'error', message: '没有空位' });

  room.players.push({
    token: 'bot-' + crypto.randomUUID(),
    name: '电脑' + CAMPS.indexOf(camp),
    camp,
    ws: null,
    bot: true,
    lastSeen: Date.now()
  });
  touch(room);
  broadcastRoom(room);
}

function startGame(ws) {
  const room = ws.room;
  if (!room) return;
  if (!isHost(ws, room)) return send(ws, { type: 'error', message: '只有房主能开始' });
  if (room.players.length < 3) return send(ws, { type: 'error', message: '需要 3 位玩家，可点「加一个电脑补位」' });
  if (room.started) return;

  const humans = room.players.filter(p => !p.bot);
  const offline = humans.filter(p => !p.ws || p.ws.readyState !== 1);
  if (offline.length > 0) return send(ws, { type: 'error', message: '有玩家掉线，等待重连' });

  const first = CAMPS[room.firstIndex % 3];
  room.state = E.newState(first);
  room.started = true;
  touch(room);
  broadcast(room, { type: 'started', state: room.state, first });
  broadcastRoom(room);
  scheduleBot(room);
}

function applyClientMove(ws, msg) {
  const room = ws.room;
  if (!room || !room.started || !room.state) return;
  if (room.state.over) return send(ws, { type: 'error', message: '对局已结束' });

  const player = findPlayer(room, ws.token);
  if (!player) return;

  const mover = E.nextMover(room.state);
  if (mover !== player.camp) return send(ws, { type: 'error', message: '还没轮到你' });

  const fc = Number(msg.fc);
  const fr = Number(msg.fr);
  const tc = Number(msg.tc);
  const tr = Number(msg.tr);
  const piece = E.pieceAt(room.state, fc, fr);
  if (!piece || piece.ctrl !== player.camp) {
    return send(ws, { type: 'error', message: '请选择自己的棋子' });
  }

  const result = E.applyMove(room.state, piece, { c: tc, r: tr, fc, fr });
  if (!result.ok) return send(ws, { type: 'error', message: result.error || '走法不合法' });

  touch(room);
  broadcastState(room);
}

function restartGame(ws) {
  const room = ws.room;
  if (!room || !room.started) return;
  if (!isHost(ws, room)) return send(ws, { type: 'error', message: '只有房主能重开' });
  if (room.state && !room.state.over) return send(ws, { type: 'error', message: '对局还没结束' });

  room.firstIndex++;
  room.state = E.newState(CAMPS[room.firstIndex % 3]);
  room.started = true;
  broadcast(room, { type: 'started', state: room.state });
  scheduleBot(room);
}

function leaveRoom(ws) {
  const room = ws.room;
  if (!room) return;
  room.players = room.players.filter(p => p.token !== ws.token);
  ws.room = null;
  ws.token = null;
  const humansLeft = room.players.filter(p => !p.bot);
  if (humansLeft.length === 0) {
    rooms.delete(room.code);
  } else {
    broadcastRoom(room);
  }
}

/* ---------------- 心跳与回收 ---------------- */
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) { /* 忽略 */ }
  }
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const hasOnline = room.players.some(p => p.ws && p.ws.readyState === 1);
    if (!hasOnline && now - room.lastActive > IDLE_ROOM_MS) rooms.delete(room.code);
  }
}, 30 * 1000);

server.listen(PORT, HOST, () => {
  console.log(`三人象棋联机服务已启动：http://0.0.0.0:${PORT}`);
  console.log(`本机访问：http://localhost:${PORT}`);
  console.log('手机与电脑同一 WiFi 时，用电脑的局域网 IP 访问；公网需部署后访问。');
});

module.exports = { server, wss, rooms };