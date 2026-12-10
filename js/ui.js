/* 三人象棋 · 移动端界面（单机 + 联机外壳） */
(function () {
  'use strict';

  const E = window.XiangqiEngine;
  const S = 34;          // 格距
  const M = 44;          // 棋盘边距
  const VIEW = 720;      // viewBox 尺寸
  const NAMES = E.NAMES;
  const COLORS = E.COLORS;
  const CAMP_FILL = {
    wei: 'rgba(70, 70, 70, 0.09)',
    shu: 'rgba(178, 52, 47, 0.09)',
    wu: 'rgba(30, 122, 70, 0.09)'
  };
  const HEX = [[360, 18], [690, 196], [690, 524], [360, 702], [30, 524], [30, 196]];

  const px = c => M + (c - 1) * S;
  const py = r => M + (r - 1) * S;

  const svg = document.getElementById('board');
  const screens = {
    home: document.getElementById('screenHome'),
    game: document.getElementById('screenGame'),
    room: document.getElementById('screenRoom')
  };

  let st = null;
  let sel = null;
  let mode = 'solo';
  let myCamp = null;
  let overShown = false;
  let firstIndex = 0;
  let roomCode = '';
  let aiTimer = null;

  const scores = {
    wei: { g: 0, w: 0, p: 0 },
    shu: { g: 0, w: 0, p: 0 },
    wu: { g: 0, w: 0, p: 0 }
  };

  /* ---------------- 页面切换 ---------------- */
  function show(name) {
    for (const key in screens) screens[key].classList.toggle('active', key === name);
  }

  /* ---------------- 渲染 ---------------- */
  function buildSvg() {
    const defs = `
      <defs>
        <linearGradient id="woodOuter" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#6d5439"/><stop offset="1" stop-color="#4b3826"/>
        </linearGradient>
        <linearGradient id="wood" x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stop-color="#e4c9a3"/>
          <stop offset="0.55" stop-color="#d2b48c"/>
          <stop offset="1" stop-color="#bd9d75"/>
        </linearGradient>
        <radialGradient id="pieceFace" cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stop-color="#fffdf3"/>
          <stop offset="0.68" stop-color="#f4ecd8"/>
          <stop offset="1" stop-color="#d9caa9"/>
        </radialGradient>
        <filter id="pcShadow" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="2.2" stdDeviation="2" flood-color="#2b1c0e" flood-opacity="0.45"/>
        </filter>
      </defs>`;

    let s = defs;
    s += `<rect width="${VIEW}" height="${VIEW}" fill="url(#woodOuter)"/>`;
    s += `<polygon points="${HEX.map(p => p.join(',')).join(' ')}" fill="url(#wood)" stroke="#6b4f36" stroke-width="3"/>`;
    s += `<polygon points="${HEX.map(p => p.join(',')).join(' ')}" fill="none" stroke="#f0dcb8" stroke-width="1" opacity="0.35" transform="translate(360 360) scale(0.985) translate(-360 -360)"/>`;

    // 三方营地色
    for (const h of E.ORDER) {
      const rc = E.CAMP[h].camp;
      s += `<rect x="${px(rc.c1) - S / 2}" y="${py(rc.r1) - S / 2}" width="${(rc.c2 - rc.c1) * S}" height="${(rc.r2 - rc.r1) * S}" rx="10" fill="${CAMP_FILL[h]}"/>`;
    }

    // 网格
    s += `<g stroke="#7a5c3d" stroke-width="1.05" stroke-linecap="round" opacity="0.9">`;
    for (let r = 1; r <= 19; r++) {
      for (let c = 1; c <= 19; c++) {
        if (!E.inBoard(c, r)) continue;
        if (E.inBoard(c + 1, r) && !(c + 1 <= 5 && r <= 10) && !(c + 1 >= 15 && r <= 10)) {
          s += `<line x1="${px(c)}" y1="${py(r)}" x2="${px(c + 1)}" y2="${py(r)}"/>`;
        }
        if (E.inBoard(c, r + 1)) {
          s += `<line x1="${px(c)}" y1="${py(r)}" x2="${px(c)}" y2="${py(r + 1)}"/>`;
        }
      }
    }
    s += `</g>`;

    // 九宫斜线
    for (const h of E.ORDER) {
      const rc = E.CAMP[h].palace;
      s += `<line x1="${px(rc.c1)}" y1="${py(rc.r1)}" x2="${px(rc.c2)}" y2="${py(rc.r2)}" stroke="#7a5c3d" stroke-width="1"/>`;
      s += `<line x1="${px(rc.c2)}" y1="${py(rc.r1)}" x2="${px(rc.c1)}" y2="${py(rc.r2)}" stroke="#7a5c3d" stroke-width="1"/>`;
    }

    // 河界文字
    s += `<text x="${px(10)}" y="${py(5) + S / 2 + 4}" font-size="10" fill="#8b6b45" text-anchor="middle">魏 · 河 界</text>`;
    s += `<text x="${px(5) + S / 2 + 2}" y="${py(15)}" font-size="10" fill="#8b6b45" text-anchor="middle" transform="rotate(-90 ${px(5) + S / 2 + 2} ${py(15)})">蜀 · 河 界</text>`;
    s += `<text x="${px(15) - S / 2 - 2}" y="${py(15)}" font-size="10" fill="#8b6b45" text-anchor="middle" transform="rotate(90 ${px(15) - S / 2 - 2} ${py(15)})">吴 · 河 界</text>`;

    // 交叉点
    for (let c = 1; c <= 19; c++) {
      for (let r = 1; r <= 19; r++) {
        if (E.inBoard(c, r)) s += `<circle cx="${px(c)}" cy="${py(r)}" r="1.6" fill="#8b6b45" opacity="0.75"/>`;
      }
    }

    // 上一手
    if (st.lastMove && st.lastMove.fc != null) {
      const { fc, fr, tc, tr } = st.lastMove;
      s += `<rect x="${px(fc) - 6}" y="${py(fr) - 6}" width="12" height="12" fill="none" stroke="#e0a83c" stroke-width="1.6" opacity="0.85"/>`;
      s += `<rect x="${px(tc) - 8}" y="${py(tr) - 8}" width="16" height="16" fill="none" stroke="#e0a83c" stroke-width="1.8"/>`;
    }

    // 被将军的帅
    for (const h of E.checkedCamps(st)) {
      const k = E.kingOf(st, h);
      if (k) s += `<circle cx="${px(k.c)}" cy="${py(k.r)}" r="21" fill="none" stroke="#e74c3c" stroke-width="2.6" stroke-dasharray="5 4"/>`;
    }

    // 选中与可走点
    if (sel) {
      s += `<circle cx="${px(sel.piece.c)}" cy="${py(sel.piece.r)}" r="20" fill="none" stroke="#f6d58b" stroke-width="2.6"/>`;
      for (const m of sel.targets) {
        if (m.cap) {
          s += `<circle cx="${px(m.c)}" cy="${py(m.r)}" r="17" fill="none" stroke="#c0392b" stroke-width="2.8"/>`;
        } else {
          s += `<circle cx="${px(m.c)}" cy="${py(m.r)}" r="6.5" fill="#2f9e6b" opacity="0.9"/>`;
        }
      }
    }

    // 棋子
    for (const p of E.alivePieces(st)) {
      const col = COLORS[p.ctrl];
      const owned = p.home !== p.ctrl;      // 被收编的棋子
      s += `<g filter="url(#pcShadow)">`;
      s += `<circle cx="${px(p.c)}" cy="${py(p.r)}" r="15" fill="url(#pieceFace)" stroke="${col}" stroke-width="2.2"/>`;
      s += `<circle cx="${px(p.c)}" cy="${py(p.r)}" r="11.2" fill="none" stroke="${col}" stroke-width="0.9" opacity="0.55"/>`;
      if (p.type === '帅' && owned) {
        s += `<circle cx="${px(p.c)}" cy="${py(p.r)}" r="15" fill="none" stroke="#e0a83c" stroke-width="1.2" stroke-dasharray="3 2"/>`;
      }
      s += `<text x="${px(p.c)}" y="${py(p.r) + 5.6}" font-size="16" text-anchor="middle" font-weight="700"
        font-family="KaiTi,STKaiti,SimSun,serif" fill="${col}">${p.type}</text>`;
      s += `</g>`;
    }

    return s;
  }

  function render() {
    svg.innerHTML = buildSvg();
    renderChrome();
  }

  function renderChrome() {
    if (!st) return;
    const title = document.getElementById('turnTitle');
    const badges = document.getElementById('badges');

    if (st.over) {
      if (st.result.type === 'win') {
        title.innerHTML = `${NAMES[st.result.winner]} 获胜`;
        title.innerHTML += `<small>共 ${st.log.length} 手</small>`;
      } else {
        title.innerHTML = '120 回合超时';
        title.innerHTML += `<small>按子力判定名次</small>`;
      }
    } else {
      const mover = E.nextMover(st);
      const chk = mover && E.inCheck(st, mover);
      const mine = (mode === 'online' && mover === myCamp) ||
        (mode === 'ai' && mover === 'wei');
      title.innerHTML = `${NAMES[mover]} 行棋${mine ? ' · 到你了' : ''}`;
      title.innerHTML += `<small>${momentText()}</small>`;

      let b = '';
      if (chk) b += '<span class="badge warn">被将军 · 插队应将</span>';
      const s = st.streaks[mover];
      if (s && s.count >= 3) b += `<span class="badge warn">连吃${NAMES[s.victim]}满3 · 转吃第三方</span>`;
      else if (s && s.count > 0) b += `<span class="badge info">连吃${NAMES[s.victim]} ${s.count}/3</span>`;
      if (!chk && (!s || !s.count)) b += '<span class="badge ok">正常行棋</span>';
      badges.innerHTML = b;
    }

    const logList = document.getElementById('logList');
    logList.innerHTML = st.log.map(e => {
      const cls = e.mate ? 'log-item mate' : 'log-item';
      const tag = e.camp ? `<b>${NAMES[e.camp]}</b> ` : '';
      return `<div class="${cls}">${e.n}. ${tag}${e.text}${e.streak ? ` <span style="color:#8ecdf7">[${e.streak}]</span>` : ''}</div>`;
    }).join('');
    logList.scrollTop = logList.scrollHeight;

    const strip = document.getElementById('scoreStrip');
    if (strip) {
      strip.innerHTML = E.ORDER.map(h =>
        `<div class="score-item"><span style="color:${COLORS[h]}">●</span>${NAMES[h]}<b>${scores[h].p}</b></div>`
      ).join('');
    }
  }

  function momentText() {
    if (mode === 'ai') return '你执魏 · 蜀吴由电脑走';
    if (mode === 'online') {
      return myCamp ? `你执 ${NAMES[myCamp]} · 房间 ${roomCode}` : `房间 ${roomCode}`;
    }
    return `魏 ${st.movesCount.wei} 手 · 蜀 ${st.movesCount.shu} 手 · 吴 ${st.movesCount.wu} 手`;
  }

  /* ---------------- 落点换算 ---------------- */
  function pointFromEvent(ev) {
    const rect = svg.getBoundingClientRect();
    const x = (ev.clientX - rect.left) / rect.width * VIEW;
    const y = (ev.clientY - rect.top) / rect.height * VIEW;
    return {
      c: Math.round((x - M) / S) + 1,
      r: Math.round((y - M) / S) + 1
    };
  }

  function onBoardClick(ev) {
    if (!st || st.over) return;
    const { c, r } = pointFromEvent(ev);
    if (!E.inBoard(c, r)) return;
    const mover = E.nextMover(st);
    const p = E.pieceAt(st, c, r);

    if (sel) {
      const target = sel.targets.find(m => m.c === c && m.r === r);
      if (target) { playMove(sel.piece, target); return; }
    }

    const canControl = mode === 'solo' ||
      (mode === 'online' && !!p && p.ctrl === myCamp) ||
      (mode === 'ai' && !!p && p.ctrl === 'wei');

    if (p && p.ctrl === mover && canControl) {
      sel = { piece: p, targets: E.legalTargets(st, p) };
    } else {
      sel = null;
    }
    render();
  }

  function playMove(piece, target) {
    sel = null;
    if (mode === 'online') {
      if (window.Net) {
        window.Net.sendMove({
          fc: piece.c, fr: piece.r, tc: target.c, tr: target.r
        });
      }
      return;
    }
    const res = E.applyMove(st, piece, {
      c: target.c, r: target.r, fc: piece.c, fr: piece.r
    });
    if (!res.ok) { render(); return; }
    render();
    settleScores();
    if (mode === 'ai') scheduleAi();
  }

  /* ---------------- 计分（单机多局） ---------------- */
  function settleScores() {
    if (!st.over || overShown) return;
    overShown = true;
    if (st.result.type === 'win') {
      const w = st.result.winner;
      scores[w].g++; scores[w].w++; scores[w].p += 5;
      const losers = st.eliminations.map(e => e.camp).filter(c => c !== w);
      if (losers[1]) { scores[losers[1]].g++; scores[losers[1]].p += 1; }
      if (losers[0]) { scores[losers[0]].g++; scores[losers[0]].p += 0; }
    } else if (st.result.type === 'timeout') {
      const rk = st.result.ranking;
      rk.forEach((x, i) => {
        scores[x.h].g++;
        scores[x.h].p += i === 0 ? 5 : i === 1 ? 1 : 0;
        if (i === 0) scores[x.h].w++;
      });
    }
  }

  /* ---------------- 开局 ---------------- */
  function startSolo() {
    mode = 'solo';
    myCamp = null;
    overShown = false;
    sel = null;
    st = E.newState(E.ORDER[firstIndex++ % 3]);
    show('game');
    render();
  }

  function startAi() {
    mode = 'ai';
    myCamp = 'wei';
    overShown = false;
    sel = null;
    st = E.newState('wei');
    show('game');
    render();
    scheduleAi();
  }

  function scheduleAi() {
    if (mode !== 'ai' || !st || st.over) return;
    const mover = E.nextMover(st);
    if (!mover || mover === 'wei') return;
    clearTimeout(aiTimer);
    aiTimer = setTimeout(() => {
      if (mode !== 'ai' || !st || st.over) return;
      const pick = window.XiangqiAI && window.XiangqiAI.chooseMove(st, E.nextMover(st));
      if (!pick) return;
      E.applyMove(st, pick.piece, {
        c: pick.move.c, r: pick.move.r, fc: pick.piece.c, fr: pick.piece.r
      });
      render();
      settleScores();
      scheduleAi();
    }, 480);
  }

  function startOnline(state, camp) {
    mode = 'online';
    myCamp = camp;
    overShown = false;
    sel = null;
    st = state;
    show('game');
    render();
  }

  function backHome() {
    show('home');
    if (window.Net) window.Net.leave();
  }

  /* ---------------- 联机房间 ---------------- */
  function showRoom(code) {
    roomCode = code;
    document.getElementById('roomCode').textContent = code;
    show('room');
  }

  function renderPlayers(players, hostCamp) {
    const el = document.getElementById('players');
    if (!players) { el.innerHTML = ''; return; }
    el.innerHTML = players.map(p => {
      const camps = p.camp ? NAMES[p.camp] : '待定';
      const mine = p.camp === myCamp;
      const empty = !p.name;
      return `<div class="player-row ${empty ? 'empty' : ''} ${mine ? 'mine' : ''}">
        <span class="player-dot" style="background:${p.camp ? COLORS[p.camp] : '#555'}"></span>
        <span class="player-name">${empty ? '等待加入…' : p.name}</span>
        <span class="player-camp">${camps}</span>
      </div>`;
    }).join('');
    const btn = document.getElementById('btnStartOnline');
    const filled = players.filter(p => p.name).length;
    btn.disabled = filled < 3;
    document.getElementById('roomHint').textContent =
      filled < 3 ? `已加入 ${filled}/3，把房间号发给同学` : '三人到齐，可以开局';
  }

  /* ---------------- 事件绑定 ---------------- */
  document.getElementById('btnSolo').addEventListener('click', startSolo);
  document.getElementById('btnAi').addEventListener('click', startAi);
  document.getElementById('btnBack').addEventListener('click', backHome);
  document.getElementById('btnRestart').addEventListener('click', () => {
    if (mode === 'solo') startSolo();
    else if (mode === 'ai') startAi();
  });
  document.getElementById('btnUndo').addEventListener('click', () => {
    if ((mode !== 'solo' && mode !== 'ai') || !st) return;
    if (!E.undo(st)) return;
    let guard = 0;
    while (mode === 'ai' && !st.over && E.nextMover(st) !== 'wei' && guard++ < 2) {
      if (!E.undo(st)) break;
    }
    overShown = false;
    sel = null;
    render();
  });
  document.getElementById('btnLog').addEventListener('click', () => {
    document.getElementById('logDrawer').classList.toggle('open');
  });
  document.getElementById('btnCloseLog').addEventListener('click', () => {
    document.getElementById('logDrawer').classList.remove('open');
  });
  document.getElementById('btnRules').addEventListener('click', () => {
    alert(
      '三人象棋（方案 A）\n\n' +
      '· 走法与二人象棋相同：车直行、马走日（蹩腿）、相走田（塞眼、不过河）、仕斜一格、帅宫內一步、炮翻山、兵过河可横。\n' +
      '· 顺序：魏→蜀→吴循环；被将军一方插队先应将。\n' +
      '· 连吃同一方 3 子后，下一手必须吃第三方。\n' +
      '· 将死或困毙一方：其帅离场，全部余子归将死方指挥。\n' +
      '· 只剩一方帅在盘上即胜；120 回合按子力定名次。'
    );
  });
  svg.addEventListener('click', onBoardClick);

  document.getElementById('btnLeaveRoom').addEventListener('click', backHome);
  document.getElementById('btnLeaveRoom2').addEventListener('click', backHome);

  // 服务地址
  const serverInput = document.getElementById('serverInput');
  try {
    const saved = localStorage.getItem('daylog_xiangqi_server') || '';
    serverInput.value = saved;
  } catch (e) { /* 忽略 */ }
  document.getElementById('btnSaveServer').addEventListener('click', () => {
    try {
      localStorage.setItem('daylog_xiangqi_server', serverInput.value.trim());
      document.getElementById('homeHint').textContent = '服务地址已保存';
    } catch (e) { /* 忽略 */ }
  });

  // 联机入口（net.js 就绪后启用）
  document.getElementById('btnCreateRoom').addEventListener('click', () => {
    if (!window.Net) return;
    window.Net.create(serverInput.value.trim());
  });
  document.getElementById('btnJoinRoom').addEventListener('click', () => {
    if (!window.Net) return;
    const code = document.getElementById('roomInput').value.trim().toUpperCase();
    if (code.length < 4) {
      document.getElementById('homeHint').textContent = '房间号是 4 位';
      return;
    }
    window.Net.join(code, serverInput.value.trim());
  });
  document.getElementById('btnStartOnline').addEventListener('click', () => {
    if (window.Net) window.Net.start();
  });
  document.getElementById('btnAddBot').addEventListener('click', () => {
    if (window.Net) window.Net.addBot();
  });

  /* ---------------- 对外接口 ---------------- */
  window.UI = {
    startOnline,
    showRoom,
    renderPlayers,
    setRoomCode(code) { roomCode = code; document.getElementById('roomCode').textContent = code; },
    setHint(text) { document.getElementById('homeHint').textContent = text; },
    onState(state, camp) {
      if (camp) myCamp = camp;
      st = state;
      if (mode !== 'online') { mode = 'online'; show('game'); }
      overShown = false;
      sel = null;
      render();
    },
    getCamp() { return myCamp; },
    showGame() { show('game'); }
  };

  // 无服务端代码时，默认单机可玩
  show('home');
  const demo = new URLSearchParams(location.search).get('demo');
  if (demo === 'solo') startSolo();
  if (demo === 'online') {
    const custom = new URLSearchParams(location.search).get('server');
    if (custom) {
      try { localStorage.setItem('daylog_xiangqi_server', custom); } catch (e) { /* 忽略 */ }
    }
    setTimeout(() => { if (window.Net) window.Net.create(); }, 200);
  }
})();