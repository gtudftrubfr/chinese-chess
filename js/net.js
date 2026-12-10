/* 联机客户端：房间创建/加入、走子发送、状态接收 */
(function () {
  'use strict';

  const TOKEN_KEY = 'xiangqi_token';
  const NAME_KEY = 'xiangqi_name';
  const SERVER_KEY = 'daylog_xiangqi_server';

  let ws = null;
  let myCamp = null;
  let currentRoom = '';
  let players = [];

  function stored(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
  }

  function setStored(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* 忽略 */ }
  }

  function playerName() {
    let name = stored(NAME_KEY, '');
    if (!name) {
      name = '玩家' + Math.floor(Math.random() * 90 + 10);
      setStored(NAME_KEY, name);
    }
    return name;
  }

  function serverUrl() {
    const custom = stored(SERVER_KEY, '').trim();
    if (custom) return custom;
    const native = !!(window.Capacitor && window.Capacitor.isNativePlatform &&
      window.Capacitor.isNativePlatform());
    // 装成 App 后页面地址是 localhost，必须手动填电脑/服务器的地址
    if (native) return '';
    const host = location.host;
    if (!host) return '';
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + host;
  }

  function hint(text) {
    if (window.UI && window.UI.setHint) window.UI.setHint(text);
  }

  function connect(onReady) {
    if (ws && ws.readyState === 1) { onReady(); return; }
    if (ws) { try { ws.close(); } catch (e) { /* 忽略 */ } }

    const url = serverUrl();
    try {
      ws = new WebSocket(url);
    } catch (e) {
      hint('联机地址无效：' + url);
      return;
    }
    ws.onopen = () => onReady();
    ws.onmessage = ev => handleMessage(ev.data);
    ws.onerror = () => hint('连不上联机服务，检查地址，或先启动 server');
    ws.onclose = () => {
      if (currentRoom) hint('与联机服务断开，可重新加入房间 ' + currentRoom);
    };
    hint('正在连接 ' + url + ' …');
  }

  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function handleMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    switch (msg.type) {
      case 'joined':
        myCamp = msg.camp;
        currentRoom = msg.code;
        setStored(TOKEN_KEY, msg.token);
        if (window.UI) window.UI.showRoom(msg.code);
        break;
      case 'room':
        currentRoom = msg.code;
        players = msg.players || [];
        if (window.UI) {
          window.UI.showRoom(msg.code);
          window.UI.renderPlayers(players);
        }
        break;
      case 'started':
      case 'state':
        if (msg.state && window.UI) window.UI.onState(msg.state, myCamp);
        break;
      case 'error':
        hint(msg.message || '操作失败');
        break;
      case 'pong':
        break;
      default:
        break;
    }
  }

  const Net = {
    create() {
      if (!serverUrl()) {
        hint('请先在首页展开「联机服务地址」，填写 ws://电脑IP:8080');
        return;
      }
      connect(() => send({ type: 'create', name: playerName() }));
    },
    join(code) {
      if (!serverUrl()) {
        hint('请先在首页展开「联机服务地址」，填写 ws://电脑IP:8080');
        return;
      }
      connect(() => send({
        type: 'join',
        room: code,
        name: playerName(),
        token: stored(TOKEN_KEY, '')
      }));
    },
    start() {
      send({ type: 'start' });
    },
    addBot() {
      send({ type: 'addBot' });
    },
    restart() {
      send({ type: 'restart' });
    },
    sendMove(move) {
      send({ type: 'move', fc: move.fc, fr: move.fr, tc: move.tc, tr: move.tr });
    },
    leave() {
      if (ws && ws.readyState === 1) send({ type: 'leave' });
      currentRoom = '';
      players = [];
      myCamp = null;
      try { if (ws) ws.close(); } catch (e) { /* 忽略 */ }
      ws = null;
    },
    camp() { return myCamp; },
    room() { return currentRoom; }
  };

  window.Net = Net;
})();