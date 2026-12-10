/* 网页版 P2P 联机：PeerJS 云信令 + WebRTC 数据通道，不需要任何服务器。
   默认启用；如需旧的 WebSocket 服务端模式，在地址后加 ?net=ws。 */
(function () {
  'use strict';

  if (new URLSearchParams(location.search).get('net') === 'ws') return;
  if (!window.Peer) {
    console.warn('PeerJS 未加载，联机不可用');
    return;
  }

  const E = window.XiangqiEngine;
  const AI = window.XiangqiAI;
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const NAME_KEY = 'xiangqi_name';
  const ICE = {
    iceServers: [
      { urls: 'stun:stun.miwifi.com:3478' },
      { urls: 'stun:stun.chat.bilibili.com:3478' },
      { urls: 'stun:stun.l.google.com:19302' }
    ]
  };

  let peer = null;
  let isHost = false;
  let roomCode = '';
  let myCamp = null;
  let connToHost = null;
  let joinTimer = null;
  let room = null;
  let startedSeen = false;

  function hint(text) {
    if (window.UI && window.UI.setHint) window.UI.setHint(text);
  }

  function playerName() {
    let value = '';
    try { value = localStorage.getItem(NAME_KEY) || ''; } catch (e) { /* 忽略 */ }
    if (!value) {
      value = '玩家' + Math.floor(Math.random() * 90 + 10);
      try { localStorage.setItem(NAME_KEY, value); } catch (e) { /* 忽略 */ }
    }
    return value;
  }

  function code4() {
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return out;
  }

  function freeCamp() {
    if (!room) return null;
    const used = new Set(room.players.map(p => p.camp));
    return ['wei', 'shu', 'wu'].find(c => !used.has(c)) || null;
  }

  function view() {
    if (!room) return [];
    return room.players.map(p => ({
      name: p.name,
      camp: p.camp,
      bot: !!p.bot,
      online: p.isHost ? true : (p.bot ? true : !!(p.conn && p.conn.open))
    }));
  }

  function sendTo(conn, obj) {
    if (conn && conn.open) {
      try { conn.send(obj); } catch (e) { /* 忽略 */ }
    }
  }

  function broadcast(obj) {
    if (!room) return;
    for (const p of room.players) sendTo(p.conn, obj);
  }

  function broadcastRoom() {
    if (!room) return;
    const payload = { type: 'room', code: room.code, players: view() };
    broadcast(payload);
    if (window.UI) window.UI.renderPlayers(payload.players);
  }

  function reset() {
    clearTimeout(joinTimer);
    joinTimer = null;
    if (peer) {
      try { peer.destroy(); } catch (e) { /* 忽略 */ }
    }
    peer = null;
    isHost = false;
    roomCode = '';
    myCamp = null;
    connToHost = null;
    room = null;
    startedSeen = false;
  }

  /* ---------------- 房主 ---------------- */
  function create() {
    reset();
    isHost = true;
    roomCode = code4();
    room = {
      code: roomCode,
      players: [{ name: playerName(), camp: 'wei', isHost: true, conn: null, bot: false }],
      state: null,
      started: false,
      firstIndex: 0
    };

    peer = new Peer('xq-' + roomCode, { config: ICE });
    peer.on('connection', attach);
    peer.on('open', () => {
      if (window.UI) {
        window.UI.showRoom(roomCode);
        window.UI.renderPlayers(view());
      }
      hint('房间已创建，把房间号发给同学');
    });
    peer.on('error', err => {
      if (err && err.type === 'unavailable-id') {
        hint('房间号被占用，正在换一个…');
        setTimeout(create, 300);
      } else {
        hint('联机失败：' + ((err && (err.type || err.message)) || '未知错误'));
      }
    });
  }

  function attach(conn) {
    conn.on('data', data => onClientData(conn, data));
    conn.on('close', () => {
      if (!room) return;
      room.players = room.players.filter(p => p.conn !== conn);
      broadcastRoom();
    });
    conn.on('error', () => { /* 忽略 */ });
  }

  function onClientData(conn, data) {
    if (!data || !room) return;

    if (data.type === 'hello') {
      if (room.started) {
        sendTo(conn, { type: 'error', message: '对局已开始，无法加入' });
        return;
      }
      if (room.players.length >= 3) {
        sendTo(conn, { type: 'error', message: '房间已满（3 人）' });
        return;
      }
      const camp = freeCamp();
      if (!camp) {
        sendTo(conn, { type: 'error', message: '没有空位' });
        return;
      }
      conn.player = {
        name: String(data.name || '玩家').trim().slice(0, 12) || '玩家',
        camp,
        conn,
        bot: false,
        isHost: false
      };
      room.players.push(conn.player);
      sendTo(conn, { type: 'joined', camp, code: room.code });
      broadcastRoom();
      if (room.state) sendTo(conn, { type: 'state', state: room.state });
      return;
    }

    if (data.type === 'move') {
      if (conn.player) handleHostMove(conn.player, data);
      return;
    }

    if (data.type === 'start') {
      startHost();
      return;
    }

    if (data.type === 'addBot') {
      addBot();
    }
  }

  function handleHostMove(player, data) {
    if (!room || !room.started || !room.state || room.state.over) return;
    const mover = E.nextMover(room.state);
    if (mover !== player.camp) {
      sendTo(player.conn, { type: 'error', message: '还没轮到你' });
      return;
    }
    const fc = Number(data.fc);
    const fr = Number(data.fr);
    const piece = E.pieceAt(room.state, fc, fr);
    if (!piece || piece.ctrl !== player.camp) {
      sendTo(player.conn, { type: 'error', message: '请选择自己的棋子' });
      return;
    }
    const result = E.applyMove(room.state, piece, {
      c: Number(data.tc), r: Number(data.tr), fc, fr
    });
    if (!result.ok) {
      sendTo(player.conn, { type: 'error', message: result.error || '走法不合法' });
      return;
    }
    sync();
  }

  function sync() {
    if (!room || !room.state) return;
    if (window.UI) window.UI.onState(room.state, isHost ? 'wei' : myCamp);
    broadcast({ type: 'state', state: room.state });
    scheduleBot();
  }

  /* ---------------- 电脑补位（房主端） ---------------- */
  function addBot() {
    if (!isHost) return hint('只有房主能加电脑');
    if (!room || room.started) return;
    if (room.players.length >= 3) return hint('房间已满');
    const camp = freeCamp();
    if (!camp) return;
    room.players.push({ name: '电脑', camp, bot: true, conn: null, isHost: false });
    broadcastRoom();
  }

  function scheduleBot() {
    if (!isHost || !room || !room.started || !room.state || room.state.over) return;
    const mover = E.nextMover(room.state);
    const bot = room.players.find(p => p.bot && p.camp === mover);
    if (!bot || !AI) return;

    setTimeout(() => {
      if (!room || !room.state || room.state.over) return;
      if (E.nextMover(room.state) !== mover) return;
      const pick = AI.chooseMove(room.state, mover);
      if (!pick) return;
      E.applyMove(room.state, pick.piece, {
        c: pick.move.c, r: pick.move.r, fc: pick.piece.c, fr: pick.piece.r
      });
      if (window.UI) window.UI.onState(room.state, 'wei');
      broadcast({ type: 'state', state: room.state });
      scheduleBot();
    }, 600);
  }

  /* ---------------- 开局 ---------------- */
  function start() {
    if (isHost) {
      startHost();
    } else if (connToHost) {
      sendTo(connToHost, { type: 'start' });
    }
  }

  function startHost() {
    if (!room || room.started) return;
    if (room.players.length < 3) {
      hint('需要 3 人，可点「加一个电脑补位」');
      return;
    }
    const offline = room.players.filter(p => !p.bot && !p.isHost && (!p.conn || !p.conn.open));
    if (offline.length > 0) {
      hint('有玩家掉线，等待重连');
      return;
    }
    room.state = E.newState(['wei', 'shu', 'wu'][room.firstIndex % 3]);
    room.started = true;
    broadcast({ type: 'started', state: room.state });
    if (window.UI) window.UI.onState(room.state, 'wei');
    broadcastRoom();
    scheduleBot();
  }

  /* ---------------- 加入 ---------------- */
  function join(code) {
    reset();
    roomCode = String(code || '').toUpperCase().trim();
    peer = new Peer({ config: ICE });
    peer.on('open', () => {
      const conn = peer.connect('xq-' + roomCode, { reliable: true });
      connToHost = conn;
      conn.on('open', () => sendTo(conn, { type: 'hello', name: playerName() }));
      conn.on('data', onHostData);
      conn.on('close', () => hint('与房主断开连接'));
      conn.on('error', () => hint('连接出错'));
      joinTimer = setTimeout(() => {
        hint('连不上房主：确认房间号，且房主网页还开着');
      }, 15000);
    });
    peer.on('error', err => {
      if (err && err.type === 'peer-unavailable') hint('房间不存在，检查房间号');
      else hint('联机失败：' + ((err && (err.type || err.message)) || '未知错误'));
    });
  }

  function onHostData(data) {
    if (!data) return;

    if (data.type === 'joined') {
      clearTimeout(joinTimer);
      myCamp = data.camp;
      roomCode = data.code || roomCode;
      if (window.UI) window.UI.showRoom(roomCode);
      hint('已加入房间 ' + roomCode + '，等待房主开始');
      return;
    }
    if (data.type === 'room') {
      roomCode = data.code || roomCode;
      if (window.UI) {
        if (!startedSeen) window.UI.showRoom(roomCode);
        window.UI.renderPlayers(data.players || []);
      }
      return;
    }
    if (data.type === 'started') {
      startedSeen = true;
      if (window.UI) window.UI.onState(data.state, myCamp);
      return;
    }
    if (data.type === 'state') {
      if (window.UI) window.UI.onState(data.state, myCamp);
      return;
    }
    if (data.type === 'error') {
      hint(data.message || '操作失败');
    }
  }

  /* ---------------- 走子 / 退出 ---------------- */
  function sendMove(move) {
    if (isHost) {
      if (!room) return;
      const me = room.players.find(p => p.isHost);
      if (me) handleHostMove(me, move);
    } else if (connToHost) {
      sendTo(connToHost, {
        type: 'move',
        fc: move.fc, fr: move.fr, tc: move.tc, tr: move.tr
      });
    }
  }

  function leave() {
    reset();
  }

  window.Net = {
    create,
    join,
    start,
    addBot,
    sendMove,
    leave,
    camp() { return myCamp; },
    room() { return roomCode; }
  };
})();