/**
 * 三人象棋 AI（UMD）：浏览器挂 window.XiangqiAI，Node 可 require。
 * 策略为单步启发式：优先吃大子、将死、将军，避开明显送吃。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.XiangqiAI = factory(root.XiangqiEngine);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  const VALUE = E.VALUES;

  /** 模拟走子后的局面（不改动原 state）。 */
  function simulate(state, piece, move) {
    const clone = E.cloneState(state);
    const p = clone.pieces.find(x => x.id === piece.id);
    if (!p) return null;
    E.applyMove(clone, p, { c: move.c, r: move.r, fc: piece.c, fr: piece.r });
    return clone;
  }

  function scoreMove(state, piece, move) {
    let score = 0;

    if (move.cap) score += VALUE[move.cap.type] * 10;

    // 落点是否在敌方火力下（近似，不模拟遮挡变化）
    for (const h of E.ORDER) {
      if (h === piece.ctrl) continue;
      if (!E.aliveCamps(state).includes(h)) continue;
      if (E.attacked(state, move.c, move.r, h, piece)) {
        score -= VALUE[piece.type] * 6;
        break;
      }
    }

    // 只对吃子或将死候选做完整模拟，控制耗时
    if (move.cap || piece.type === '车' || piece.type === '炮') {
      const next = simulate(state, piece, move);
      if (next) {
        if (next.over && next.result && next.result.type === 'win' && next.result.winner === piece.ctrl) {
          score += 5000;
        } else {
          const checked = E.checkedCamps(next);
          if (checked.length) score += checked.includes(piece.ctrl) ? 0 : 40;
        }
        const moved = next.pieces.find(x => x.id === piece.id);
        if (moved && moved.alive) {
          for (const h of E.ORDER) {
            if (h === piece.ctrl) continue;
            if (!E.aliveCamps(next).includes(h)) continue;
            if (E.attacked(next, moved.c, moved.r, h, moved)) {
              score -= VALUE[piece.type] * 4;
              break;
            }
          }
        }
      }
    }

    // 轻微随机，避免每局完全一样
    score += Math.random() * 3;
    return score;
  }

  /** 在给定阵营里选一步棋；没有合法步返回 null。 */
  function chooseMove(state, camp) {
    if (!state || state.over) return null;
    const mover = E.nextMover(state);
    if (!mover) return null;
    const side = camp || mover;
    if (mover !== side) return null;

    let best = null;
    let bestScore = -Infinity;
    for (const piece of E.campOfCtrl(state, side)) {
      if (piece.type === '帅' && piece.home !== piece.ctrl) continue;
      const moves = E.legalTargets(state, piece);
      for (const move of moves) {
        const score = scoreMove(state, piece, move);
        if (score > bestScore) {
          bestScore = score;
          best = { piece, move };
        }
      }
    }
    return best;
  }

  return { chooseMove, scoreMove, simulate };
});