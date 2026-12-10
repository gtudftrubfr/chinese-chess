/**
 * 三人象棋规则引擎（UMD：浏览器挂 window.XiangqiEngine，Node 可 require）。
 * 规则对齐 docs/三人象棋规则文档.md 方案 A，与 app/三人象棋.html 原型一致。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XiangqiEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ORDER = ['wei', 'shu', 'wu'];
  const NAMES = { wei: '魏', shu: '蜀', wu: '吴' };
  const COLORS = { wei: '#242424', shu: '#c0392b', wu: '#1e8449' };
  const VALUES = { 车: 9, 马: 4, 炮: 4.5, 相: 2, 仕: 2, 兵: 1, 帅: 0 };

  const CAMP = {
    wei: {
      fwd: [0, 1],
      camp: { c1: 6, c2: 14, r1: 1, r2: 5 },
      palace: { c1: 9, c2: 11, r1: 1, r2: 3 },
      crossed: p => p.r >= 6
    },
    shu: {
      fwd: [1, 0],
      camp: { c1: 1, c2: 5, r1: 11, r2: 19 },
      palace: { c1: 1, c2: 3, r1: 14, r2: 16 },
      crossed: p => p.c >= 6
    },
    wu: {
      fwd: [-1, 0],
      camp: { c1: 15, c2: 19, r1: 11, r2: 19 },
      palace: { c1: 17, c2: 19, r1: 14, r2: 16 },
      crossed: p => p.c <= 14
    }
  };

  function inBoard(c, r) {
    if (!Number.isInteger(c) || !Number.isInteger(r)) return false;
    if (c < 1 || c > 19 || r < 1 || r > 19) return false;
    if (c <= 5 && r <= 10) return false;
    if (c >= 15 && r <= 10) return false;
    return true;
  }

  function inRect(p, rc) {
    return p.c >= rc.c1 && p.c <= rc.c2 && p.r >= rc.r1 && p.r <= rc.r2;
  }

  function initPieces() {
    const defs = {
      wei: {
        车: [[6, 1], [14, 1]], 马: [[7, 1], [13, 1]], 相: [[8, 1], [12, 1]],
        仕: [[9, 1], [11, 1]], 帅: [[10, 1]], 炮: [[7, 3], [13, 3]],
        兵: [[6, 4], [8, 4], [10, 4], [12, 4], [14, 4]]
      },
      shu: {
        车: [[1, 11], [1, 19]], 马: [[1, 12], [1, 18]], 相: [[1, 13], [1, 17]],
        仕: [[1, 14], [1, 16]], 帅: [[1, 15]], 炮: [[3, 12], [3, 18]],
        兵: [[4, 11], [4, 13], [4, 15], [4, 17], [4, 19]]
      },
      wu: {
        车: [[19, 11], [19, 19]], 马: [[19, 12], [19, 18]], 相: [[19, 13], [19, 17]],
        仕: [[19, 14], [19, 16]], 帅: [[19, 15]], 炮: [[17, 12], [17, 18]],
        兵: [[16, 11], [16, 13], [16, 15], [16, 17], [16, 19]]
      }
    };
    const list = [];
    let id = 0;
    for (const h of ORDER) {
      for (const t in defs[h]) {
        for (const [c, r] of defs[h][t]) {
          list.push({ id: id++, type: t, home: h, ctrl: h, c, r, alive: true });
        }
      }
    }
    return list;
  }

  function newState(first) {
    const f = ORDER.includes(first) ? first : 'wei';
    return {
      pieces: initPieces(),
      idx: ORDER.indexOf(f),
      lastMover: null,
      streaks: {
        wei: { victim: null, count: 0 },
        shu: { victim: null, count: 0 },
        wu: { victim: null, count: 0 }
      },
      movesCount: { wei: 0, shu: 0, wu: 0 },
      eliminations: [],
      over: false,
      result: null,
      log: [],
      history: [],
      lastMove: null,
      first: f
    };
  }

  function pieceAt(st, c, r) {
    return st.pieces.find(p => p.alive && p.c === c && p.r === r) || null;
  }

  function alivePieces(st) {
    return st.pieces.filter(p => p.alive);
  }

  function aliveCamps(st) {
    return ORDER.filter(h => st.pieces.some(p => p.alive && p.type === '帅' && p.home === h));
  }

  function kingOf(st, camp) {
    return st.pieces.find(p => p.alive && p.type === '帅' && p.ctrl === camp) || null;
  }

  function campOfCtrl(st, camp) {
    return alivePieces(st).filter(p => p.ctrl === camp);
  }

  function targets(st, p) {
    const q = [];
    const caps = [];
    const push = (c, r) => {
      if (!inBoard(c, r)) return false;
      const t = pieceAt(st, c, r);
      if (!t) { q.push({ c, r }); return true; }
      if (t.ctrl !== p.ctrl) caps.push({ c, r, piece: t });
      return false;
    };
    const ray = (dc, dr) => {
      let c = p.c + dc;
      let r = p.r + dr;
      while (inBoard(c, r)) {
        const t = pieceAt(st, c, r);
        if (!t) q.push({ c, r });
        else {
          if (t.ctrl !== p.ctrl) caps.push({ c, r, piece: t });
          break;
        }
        c += dc;
        r += dr;
      }
    };
    const C = CAMP[p.home];
    switch (p.type) {
      case '车':
        ray(1, 0); ray(-1, 0); ray(0, 1); ray(0, -1);
        break;
      case '炮': {
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          let c = p.c + dc;
          let r = p.r + dr;
          let screen = false;
          while (inBoard(c, r)) {
            const t = pieceAt(st, c, r);
            if (!screen) {
              if (!t) q.push({ c, r });
              else screen = true;
            } else if (t) {
              if (t.ctrl !== p.ctrl) caps.push({ c, r, piece: t });
              break;
            }
            c += dc;
            r += dr;
          }
        }
        break;
      }
      case '马': {
        const off = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
        for (const [dc, dr] of off) {
          const leg = Math.abs(dr) === 2 ? [0, Math.sign(dr)] : [Math.sign(dc), 0];
          const lc = p.c + leg[0];
          const lr = p.r + leg[1];
          if (inBoard(lc, lr) && pieceAt(st, lc, lr)) continue;
          const tc = p.c + dc;
          const tr = p.r + dr;
          if (!inBoard(tc, tr)) continue;
          const t = pieceAt(st, tc, tr);
          if (!t) q.push({ c: tc, r: tr });
          else if (t.ctrl !== p.ctrl) caps.push({ c: tc, r: tr, piece: t });
        }
        break;
      }
      case '相': {
        for (const [dc, dr] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
          const tc = p.c + dc;
          const tr = p.r + dr;
          if (!inBoard(tc, tr)) continue;
          if (!inRect({ c: tc, r: tr }, C.camp)) continue;
          const eye = { c: p.c + dc / 2, r: p.r + dr / 2 };
          if (pieceAt(st, eye.c, eye.r)) continue;
          const t = pieceAt(st, tc, tr);
          if (!t) q.push({ c: tc, r: tr });
          else if (t.ctrl !== p.ctrl) caps.push({ c: tc, r: tr, piece: t });
        }
        break;
      }
      case '仕': {
        for (const [dc, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const tc = p.c + dc;
          const tr = p.r + dr;
          if (!inRect({ c: tc, r: tr }, C.palace)) continue;
          const t = pieceAt(st, tc, tr);
          if (!t) q.push({ c: tc, r: tr });
          else if (t.ctrl !== p.ctrl) caps.push({ c: tc, r: tr, piece: t });
        }
        break;
      }
      case '帅': {
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const tc = p.c + dc;
          const tr = p.r + dr;
          if (!inRect({ c: tc, r: tr }, C.palace)) continue;
          const t = pieceAt(st, tc, tr);
          if (!t) q.push({ c: tc, r: tr });
          else if (t.ctrl !== p.ctrl) caps.push({ c: tc, r: tr, piece: t });
        }
        break;
      }
      case '兵': {
        const [fwdC, fwdR] = C.fwd;
        push(p.c + fwdC, p.r + fwdR);
        if (C.crossed(p)) {
          push(p.c + 1, p.r);
          push(p.c - 1, p.r);
        }
        break;
      }
    }
    return { q, caps };
  }

  function attacked(st, c, r, byCamp, exclude) {
    for (const p of alivePieces(st)) {
      if (p.ctrl !== byCamp) continue;
      if (exclude && exclude.id === p.id) continue;
      const t = targets(st, p);
      if (t.caps.some(m => m.c === c && m.r === r)) return true;
    }
    return false;
  }

  function inCheck(st, camp) {
    const k = kingOf(st, camp);
    if (!k) return false;
    for (const h of ORDER) {
      if (h === camp) continue;
      if (aliveCamps(st).includes(h) && attacked(st, k.c, k.r, h)) return true;
    }
    return false;
  }

  function checkedCamps(st) {
    return aliveCamps(st).filter(h => inCheck(st, h));
  }

  function faceExpose(st, camp) {
    const k = kingOf(st, camp);
    if (!k) return false;
    for (const e of alivePieces(st)) {
      if (e.type !== '帅' || e.ctrl === camp) continue;
      if (e.c !== k.c && e.r !== k.r) continue;
      let blocked = false;
      if (e.c === k.c) {
        const a = Math.min(e.r, k.r);
        const b = Math.max(e.r, k.r);
        for (let r = a + 1; r < b; r++) if (pieceAt(st, e.c, r)) { blocked = true; break; }
      } else {
        const a = Math.min(e.c, k.c);
        const b = Math.max(e.c, k.c);
        for (let c = a + 1; c < b; c++) if (pieceAt(st, c, e.r)) { blocked = true; break; }
      }
      if (!blocked) return true;
    }
    return false;
  }

  function safeAfter(st, p, mv, capturedPiece) {
    if (capturedPiece) capturedPiece.alive = false;
    const oc = p.c;
    const orr = p.r;
    p.c = mv.c;
    p.r = mv.r;
    const k = kingOf(st, p.ctrl);
    let bad = false;
    if (k) {
      for (const h of ORDER) {
        if (h === p.ctrl) continue;
        if (aliveCamps(st).includes(h) && attacked(st, k.c, k.r, h)) { bad = true; break; }
      }
      if (!bad) bad = faceExpose(st, p.ctrl);
    }
    p.c = oc;
    p.r = orr;
    if (capturedPiece) capturedPiece.alive = true;
    return !bad;
  }

  function captureAllowedByStreak(st, p, victim) {
    const s = st.streaks[p.ctrl];
    if (!s || s.count < 3 || s.victim !== victim) return true;
    const third = ORDER.filter(h => h !== p.ctrl && h !== victim);
    return !third.some(h => alivePieces(st).some(x => x.ctrl === h));
  }

  function legalTargets(st, p) {
    const t = targets(st, p);
    const out = [];
    for (const m of t.q) {
      if (safeAfter(st, p, m, { alive: true, id: -1 })) out.push({ c: m.c, r: m.r, cap: null });
    }
    for (const m of t.caps) {
      if (captureAllowedByStreak(st, p, m.piece.ctrl) && safeAfter(st, p, m, m.piece)) {
        out.push({ c: m.c, r: m.r, cap: m.piece });
      }
    }
    return out;
  }

  function hasAnyLegalMove(st, camp) {
    for (const p of campOfCtrl(st, camp)) if (legalTargets(st, p).length) return true;
    return false;
  }

  function nextMover(st) {
    const alive = aliveCamps(st);
    if (alive.length === 0) return null;
    const start = st.lastMover ? (ORDER.indexOf(st.lastMover) + 1) % 3 : st.idx;
    for (let i = 0; i < 3; i++) {
      const h = ORDER[(start + i) % 3];
      if (alive.includes(h) && inCheck(st, h)) return h;
    }
    for (let i = 0; i < 3; i++) {
      const h = ORDER[(st.idx + i) % 3];
      if (alive.includes(h)) return h;
    }
    return null;
  }

  function snapshot(st) {
    const o = Object.assign({}, st, { history: [] });
    return JSON.stringify(o);
  }

  function applyMove(st, p, mv) {
    if (st.over) return { ok: false, error: '对局已结束' };
    const mover = nextMover(st);
    if (!mover) return { ok: false, error: '没有可行动方' };
    if (p.ctrl !== mover) return { ok: false, error: '还没轮到该方' };
    if (p.type === '帅' && p.home !== p.ctrl) return { ok: false, error: '收编的帅不能行动' };
    if (!Number.isInteger(mv.c) || !Number.isInteger(mv.r)) {
      return { ok: false, error: '目标坐标非法' };
    }
    if (mv.fc != null && (mv.fc !== p.c || mv.fr !== p.r)) {
      return { ok: false, error: '起点与棋子位置不一致' };
    }

    const legal = legalTargets(st, p);
    const target = legal.find(m => m.c === mv.c && m.r === mv.r);
    if (!target) return { ok: false, error: '不合法的走法' };

    st.history.push(snapshot(st));
    const captured = target.cap;
    let txt = `${NAMES[p.ctrl]}${p.type} (${p.c},${p.r})→(${mv.c},${mv.r})`;
    if (captured) {
      txt += ` 吃${NAMES[captured.ctrl]}${captured.type}`;
      captured.alive = false;
      const s = st.streaks[p.ctrl];
      if (s.victim === captured.ctrl) s.count++;
      else { s.victim = captured.ctrl; s.count = 1; }
    } else {
      st.streaks[p.ctrl] = { victim: null, count: 0 };
    }
    p.c = mv.c;
    p.r = mv.r;
    st.lastMove = { fc: mv.fc != null ? mv.fc : null, fr: mv.fr != null ? mv.fr : null, tc: mv.c, tr: mv.r };
    st.movesCount[p.ctrl]++;
    st.idx = (ORDER.indexOf(p.ctrl) + 1) % 3;
    st.lastMover = p.ctrl;

    const checked = checkedCamps(st);
    if (checked.length) txt += ` ⚔将${checked.map(h => NAMES[h]).join('、')}`;

    st.log.push({
      n: st.log.length + 1,
      camp: p.ctrl,
      text: txt,
      streak: st.streaks[p.ctrl].count > 0 ? `${st.streaks[p.ctrl].count}/3` : ''
    });

    settleEliminations(st);
    checkTimeout(st);
    return { ok: true, captured: captured ? captured.type : null };
  }

  function settleEliminations(st) {
    let guard = 0;
    while (!st.over && guard++ < 10) {
      const mover = nextMover(st);
      if (!mover) return;
      if (hasAnyLegalMove(st, mover)) return;
      const how = inCheck(st, mover) ? '将死' : '困毙';
      doEliminate(st, mover, st.lastMover, how);
    }
  }

  function doEliminate(st, camp, by, how) {
    const k = st.pieces.find(p => p.alive && p.type === '帅' && p.home === camp);
    if (k) k.alive = false;
    for (const p of st.pieces) {
      if (p.alive && p.home === camp && p.type !== '帅') p.ctrl = by;
    }
    st.eliminations.push({ camp, by, how });
    st.log.push({
      n: st.log.length + 1,
      camp: by,
      text: `★ ${NAMES[by]}将${NAMES[camp]}（${how}）——余子收编`,
      mate: true
    });
    if (aliveCamps(st).length === 1) {
      const w = aliveCamps(st)[0];
      st.over = true;
      st.result = { type: 'win', winner: w };
      st.log.push({ n: st.log.length + 1, camp: null, text: `${NAMES[w]} 获胜`, win: true });
    }
  }

  function checkTimeout(st) {
    if (st.over) return;
    const alive = aliveCamps(st);
    const minMoves = Math.min.apply(null, alive.map(h => st.movesCount[h]));
    if (minMoves >= 120) {
      const ranked = alive
        .map(h => ({ h, v: campOfCtrl(st, h).reduce((s, p) => s + VALUES[p.type], 0) }))
        .sort((a, b) => b.v - a.v);
      st.over = true;
      st.result = { type: 'timeout', ranking: ranked };
      st.log.push({ n: st.log.length + 1, camp: null, text: '⏱ 120 回合到，按子力分判定名次', win: true });
    }
  }

  function undo(st) {
    if (!st.history.length) return false;
    const prev = JSON.parse(st.history.pop());
    for (const k of Object.keys(prev)) st[k] = prev[k];
    return true;
  }

  function cloneState(st) {
    return JSON.parse(JSON.stringify(st));
  }

  return {
    ORDER, NAMES, COLORS, VALUES, CAMP,
    inBoard, inRect, initPieces, newState,
    pieceAt, alivePieces, aliveCamps, kingOf, campOfCtrl,
    targets, attacked, inCheck, checkedCamps, faceExpose,
    safeAfter, captureAllowedByStreak, legalTargets, hasAnyLegalMove,
    nextMover, snapshot, applyMove, settleEliminations, doEliminate, checkTimeout, undo, cloneState
  };
});