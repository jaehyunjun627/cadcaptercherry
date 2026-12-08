/* 카드체스 MVP — 간단한 휴리스틱 봇
 * 혼자 연습하기, 그리고 tools/sim.js의 자동 대전(밸런스 점검)에 쓴다.
 * 강한 AI가 아니라 '규칙대로 무난하게 두는 상대'가 목표다. */
(function (root) {
  'use strict';
  const CC = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.CC;
  const { CARDS } = CC;

  function pick(arr, st) { return arr.length ? arr[Math.floor(Math.random() * arr.length)] : null; }

  // 지금 상태에서 봇이 둘 다음 액션 하나를 돌려준다.
  function nextAction(st, side) {
    const pl = st.players[side], en = CC.other(side), cfg = st.cfg;
    if (st.phase === 'place') {
      const left = cfg.placeBudget - pl.placeSpent;
      const cands = pl.deck.filter(x => CARDS[x.id].type === 'unit' && CARDS[x.id].cost <= left && !CARDS[x.id].hero);
      const cells = CC.unitCells(st, side, true).sort((a, b) => Math.abs(a.c - CC.CENTER.c) - Math.abs(b.c - CC.CENTER.c));
      if (cands.length && cells.length) {
        const c = cands[Math.floor(Math.random() * cands.length)];
        const cell = cells[Math.min(cells.length - 1, Math.floor(Math.random() * 3))];
        return { t: 'place', uid: c.uid, c: cell.c, d: cell.d };
      }
      return { t: 'placeDone' };
    }
    if (st.phase === 'mulligan') {
      return { t: 'mulligan', idxs: pl.hand.map((x, i) => (CC.cardCost(st, CARDS[x.id]) >= 3 ? i : -1)).filter(i => i >= 0) };
    }
    if (st.phase !== 'play' || st.active !== side) return null;

    const own = st.pieces.filter(p => p.side === side), foes = st.pieces.filter(p => p.side === en);
    const myKing = CC.kingOf(st, side), enKing = CC.kingOf(st, en);
    const ap = pl.ap;
    const hand = pl.hand.map(x => ({ ...x, cd: CARDS[x.id], cost: CC.cardCost(st, CARDS[x.id]) }));
    const has = id => hand.find(h => h.id === id && h.cost <= ap);

    // 1) 왕 대피: 축소 예정 칸이거나 다음에 사라질 바깥 고리면 안쪽으로
    if (myKing && !myKing.manual && ap >= cfg.actionCost) {
      const danger = st.marked[CC.key(myKing.c, myKing.d)];
      const nextRing = CC.MAXRING - Math.max(0, st.round + 1 - cfg.shrinkStart);
      if (danger || (st.round + 2 >= cfg.shrinkStart && CC.ring(myKing.c, myKing.d) >= nextRing)) {
        const opts = CC.reachable(st, myKing).filter(x => !st.marked[CC.key(x.c, x.d)])
          .sort((a, b) => CC.ring(a.c, a.d) - CC.ring(b.c, b.d));
        if (opts.length && CC.ring(opts[0].c, opts[0].d) < CC.ring(myKing.c, myKing.d)) return { t: 'manual', pid: myKing.id, to: { c: opts[0].c, d: opts[0].d } };
      }
    }
    // 2) 마무리: 살 주고 뼈 치기!로 적 왕 처치
    const bone = has('bone');
    if (bone && enKing && CC.eff(st, enKing).hp <= 3) {
      const ex = hand.find(h => h.uid !== bone.uid);
      return { t: 'play', uid: bone.uid, pid: enKing.id, ex: ex && ex.uid };
    }
    // 3) 직접 행동으로 적 왕을 칠 수 있으면 친다
    if (enKing && ap >= cfg.actionCost) {
      for (const p of own) {
        if (p.manual || p.abil.includes('noAct') || p.king) continue;
        if (CC.attackablesFrom(st, p, { c: p.c, d: p.d, n: 0 }).includes(enKing.id) && CC.eff(st, p).atk >= 2) return { t: 'manual', pid: p.id, tid: enKing.id };
      }
    }
    // 4) 강화 조합: 링크봇을 내고 강화하거나, 숙련을 다른 아군에게 적용한다.
    const canUpgrade = CC.upgradesLeft(st, side) > 0 && ap >= CC.upgradeCost(st, side);
    const link = own.find(p => p.abil.includes('linkShare'));
    if (link && canUpgrade) return { t: 'upgrade', pid: link.id };

    const linkCard = has('linkbot');
    if (!link && linkCard && enKing) {
      const cells = CC.unitCells(st, side).sort((a, b) => CC.hexDist(a, enKing) - CC.hexDist(b, enKing));
      if (cells.length) return { t: 'play', uid: linkCard.uid, c: cells[0].c, d: cells[0].d };
    }

    const mu = has('masterup');
    if (mu && !cfg.upgradeAction && ap >= mu.cost) return { t: 'play', uid: mu.uid };
    if (mu && ap >= mu.cost + 1) return { t: 'play', uid: mu.uid };
    const coin0 = hand.find(h => h.id === 'coin');
    if (mu && coin0 && ap === mu.cost) return { t: 'play', uid: coin0.uid };
    const targets = own.filter(p => !p.king && !p.token && !p.abil.includes('noAct'));
    const target = (enKing && targets.sort((a, b) => CC.hexDist(a, enKing) - CC.hexDist(b, enKing))[0]) || myKing;
    if (pl.masterN > 0 && canUpgrade && target) return { t: 'upgrade', pid: target.id };
    // 교전 중인 기물이 있으면 행동권 하나는 강화에 쓴다(카드만 깔지 않도록)
    const fighting = targets.find(p => st.pieces.some(q => q.side !== side && CC.hexDist(p, q) <= 2));
    if (canUpgrade && ap >= 2 && fighting) return { t: 'upgrade', pid: fighting.id };

    // 4.5) 강화 카드: 강화를 잘 받는 기물(링크봇·견습 기사·강철 골렘) > 싸우는 기물 > 적 왕에 가까운 기물
    const upPool = own.filter(p => !p.king && !p.abil.includes('noAct'));
    const robots = own.filter(p => p.race === 'robot' && !p.king).length;
    const upScore = p => (p.abil.includes('linkShare') ? 6 + robots * 2 : 0) + (p.abil.includes('upTwice') ? 6 : 0) + (p.abil.includes('upHeavy') ? 4 : 0) + (p.card === 'queen' ? 4 : 0) +
      (st.pieces.some(q => q.side !== side && CC.hexDist(p, q) <= 2) ? 3 : 0) - (p.token ? 2 : 0) + CC.eff(st, p).atk * 0.3 - (enKing ? CC.hexDist(p, enKing) * 0.1 : 0);
    const upTarget = upPool.slice().sort((a, b) => upScore(b) - upScore(a))[0];
    const upCards = hand.filter(h => h.cd.type === 'spell' && h.cd.up && h.cost <= ap);
    if (upTarget && upCards.length) {
      const free = upCards.find(h => h.cost === 0 && h.id !== 'mass');
      if (free) return { t: 'play', uid: free.uid, pid: upTarget.id };
      const big = upScore(upTarget) >= 6 || !hand.some(h => h.cd.type === 'unit' && h.cost <= ap) || ap >= 3;
      const pick = upCards.filter(h => h.id !== 'mass' || upPool.length >= 3).sort((a, b) => b.cost - a.cost)[0];
      if (big && pick) return pick.id === 'mass' ? { t: 'play', uid: pick.uid } : { t: 'play', uid: pick.uid, pid: upTarget.id };
    }
    // 4.6) 중립 보조 주문·영웅 능력
    const supply = has('supply'); if (supply && hand.length < cfg.handMax) return { t: 'play', uid: supply.uid };
    const recover = has('recover'); if (recover && pl.spellHit) return { t: 'play', uid: recover.uid };
    const halt = has('halt');
    if (halt && myKing) { const th = foes.filter(p => !p.king && !p.blocked && CC.hexDist(p, myKing) <= 4).sort((a, b) => CC.eff(st, b).atk - CC.eff(st, a).atk)[0]; if (th) return { t: 'play', uid: halt.uid, pid: th.id }; }
    if (CC.HEROES[pl.hero].power === 'chain' && !pl.powerUsed && ap >= 1 && (pl.cardsPlayed || 0) >= Math.min(3, 2) && upTarget) return { t: 'power', pid: upTarget.id };
    // 5) 주문
    const quake = has('quake');
    if (quake) {
      const killE = foes.filter(p => !p.king && CC.eff(st, p).hp <= 1).length, killO = own.filter(p => !p.king && CC.eff(st, p).hp <= 1).length;
      if (killE - killO >= 2) return { t: 'play', uid: quake.uid };
    }
    const wheel = has('wheel');
    if (wheel && myKing && pl.undeadDeaths >= 3) {
      let best = -1, bestDmg = 0;
      for (let dir = 0; dir < 6; dir++) {
        const r = CC.check(st, side, { t: 'play', uid: wheel.uid, dir });
        if (!r.ok) continue;
        const dmg = r.ev.filter(e => e.fx === 'wheel').reduce((s, e) => s + e.dmg, 0);
        if (dmg > bestDmg) { bestDmg = dmg; best = dir; }
      }
      if (best >= 0 && bestDmg >= 3) return { t: 'play', uid: wheel.uid, dir: best };
    }
    const harvest = has('harvest');
    if (harvest) {
      const tok = own.find(p => p.token && !p.king);
      if (tok) return { t: 'play', uid: harvest.uid, pid: tok.id };
    }
    const sweep = has('sweep');
    if (sweep && foes.filter(p => p.token).length >= 2) return { t: 'play', uid: sweep.uid };
    for (const id of ['whirl', 'fireball']) {
      const c = has(id); if (!c) continue;
      const r = id === 'whirl' ? 1 : (pl.mastery[c.uid] || 0), dmg = id === 'whirl' ? 2 : 1;
      let best = null, bs = 0;
      for (const x of CC.ALL_CELLS) {
        if (st.removed[CC.key(x.c, x.d)]) continue;
        let sc = 0;
        for (const q of foes) if (CC.hexDist(q, x) <= r) sc += CC.eff(st, q).hp <= dmg ? 3 : 1;
        if (sc > bs) { bs = sc; best = x; }
      }
      if (best && bs >= (id === 'whirl' ? 4 : 3)) return { t: 'play', uid: c.uid, c: best.c, d: best.d };
    }
    // 벽·함정: 내 왕에 가장 가까운 적의 다음 걸음 칸을 막거나 노린다
    const threat = myKing && foes.filter(p => !p.king).sort((a, b) => CC.hexDist(a, myKing) - CC.hexDist(b, myKing))[0];
    const empty = x => CC.valid(st, x.c, x.d) && !CC.pieceAt(st, x.c, x.d) && !(st.traps || []).some(t => t.side === side && t.c === x.c && t.d === x.d);
    const stepCells = q => CC.DIRV.map(v => ({ c: q.c + v[0], d: q.d + v[1] })).filter(empty).sort((a, b) => CC.hexDist(a, myKing) - CC.hexDist(b, myKing));
    const wallup = has('wallup');
    if (wallup && threat && CC.hexDist(threat, myKing) <= 4) {
      const a1 = stepCells(threat)[0];
      if (a1) { const a2 = stepCells(a1).find(y => CC.hexDist(y, a1) === 1 && !(y.c === threat.c && y.d === threat.d)); if (a2) return { t: 'play', uid: wallup.uid, cells: [a1, a2] }; }
    }
    const spike = has('spike');
    if (spike && threat && CC.hexDist(threat, myKing) <= 7) {
      const x = stepCells(threat)[0];
      if (x) return { t: 'play', uid: spike.uid, c: x.c, d: x.d };
    }
    const gust = has('gust');
    if (gust && myKing) {
      const threat = foes.filter(p => !p.king && CC.hexDist(p, myKing) <= 2).sort((a, b) => CC.eff(st, b).atk - CC.eff(st, a).atk)[0];
      if (threat) return { t: 'play', uid: gust.uid, pid: threat.id, dir: 0 };
    }
    if (bone) {
      const t = foes.filter(p => !p.king && CC.eff(st, p).hp <= 3).sort((a, b) => CC.eff(st, b).atk - CC.eff(st, a).atk)[0];
      const ex = hand.filter(h => h.uid !== bone.uid).sort((a, b) => a.cost - b.cost)[0];
      if (t && CC.eff(st, t).atk >= 3) return { t: 'play', uid: bone.uid, pid: t.id, ex: ex && ex.uid };
    }
    // 동전: 행동권이 딱 1 모자라 못 내는 기물이 있으면 쓴다
    const coin = hand.find(h => h.id === 'coin');
    if (coin && enKing && CC.unitCells(st, side).length && hand.some(h => h.cd.type === 'unit' && h.cost === ap + 1)) return { t: 'play', uid: coin.uid };
    // 카드 순환 주문: 모병!은 손패가 적을 때, 전열 정비!는 기물을 낸 뒤
    const warband = has('warband');
    if (warband && ap >= warband.cost && own.filter(p => !p.king).length >= 6) return { t: 'play', uid: warband.uid };
    const recruit = has('recruit');
    if (recruit && hand.length <= 5) return { t: 'play', uid: recruit.uid };
    const rally = has('rally');
    if (rally && (pl.unitsPlayed || 0) > 0) return { t: 'play', uid: rally.uid };
    // 6) 기물: 비싼 것부터, 적 왕에 가까운 칸
    const units = hand.filter(h => h.cd.type === 'unit' && h.cost <= ap).sort((a, b) => b.cost - a.cost);
    if (units.length && enKing) {
      const cells = CC.unitCells(st, side);
      if (cells.length) {
        const u = units[0];
        const ranged = u.cd.rng >= 2;
        // 체스는 이어 붙일 수 있는 칸을 먼저(연결 보너스·통통 폰 행동권)
        const links = x => u.cd.race === 'chess' ? CC.DIRV.filter(v => { const q = CC.pieceAt(st, x.c + v[0], x.d + v[1]); return q && q.side === side && q.race === 'chess'; }).length
          : u.cd.race === 'robot' ? CC.DIRV.filter(v => { const q = CC.pieceAt(st, x.c + v[0], x.d + v[1]); return q && q.side === side && (u.id === 'linkbot' ? q.race === 'robot' && !q.king : q.abil.includes('linkShare')); }).length : 0;
        cells.sort((a, b) => (links(b) - links(a)) * 10 + (CC.hexDist(a, enKing) - CC.hexDist(b, enKing)) * (ranged ? -0.5 : 1) || (Math.random() - 0.5));
        const cell = cells[0];
        const a = { t: 'play', uid: u.uid, c: cell.c, d: cell.d };
        if (u.cd.deploy === 'herald') {
          const al = own.filter(p => !p.king && !p.abil.includes('noAct')).sort((x, y) => CC.hexDist(x, enKing) - CC.hexDist(y, enKing))[0];
          if (al) a.pid = al.id;
        }
        return a;
      }
    }
    // 6.5) 남은 행동권으로 직접 행동: 이동해서라도 칠 수 있는 적이 있으면 친다(처치·강한 적 우선)
    if (ap >= cfg.actionCost && !(canUpgrade && pl.masterN > 0)) {
      let best = null, bs = 0;
      for (const p of own) {
        if (p.king || p.manual || p.abil.includes('noAct') || CC.eff(st, p).atk <= 0) continue;
        const spots = [{ c: p.c, d: p.d, n: 0 }].concat(CC.reachable(st, p));
        for (const x of spots) {
          for (const tid of CC.attackablesFrom(st, p, x)) {
            const t = CC.pieceById(st, tid), te = CC.eff(st, t), atk = CC.eff(st, p).atk + (p.abil.includes('charge') ? x.n : 0);
            const sc = (t.king ? 6 : 0) + (te.hp <= atk ? 5 + te.atk : 1) - x.n * 0.1;
            if (sc > bs) { bs = sc; best = { t: 'manual', pid: p.id, tid, ...(x.n ? { to: { c: x.c, d: x.d } } : {}) }; }
          }
        }
      }
      if (best && bs >= 2) return best;
    }
    // 7) 남은 행동권: 비싼 카드가 손에 있으면 투자, 아니면 강화
    if (ap > 0) {
      const expensive = hand.some(h => h.cost > ap && h.cost <= cfg.apCap);
      const save = has('save');
      if (expensive && save && pl.invested === 0) return { t: 'play', uid: save.uid };
    }
    if (canUpgrade && target) return { t: 'upgrade', pid: target.id };
    const again = has('again');
    if (again && (pl.discard || []).some(c => c.id !== 'again')) return { t: 'play', uid: again.uid };
    if (recover && ap === 0) return { t: 'play', uid: recover.uid };
    return { t: 'end' };
  }

  // 봇 턴 전체를 진행(시뮬레이션용). 무한 루프 방지로 액션 수를 제한한다.
  function playTurn(st, side) {
    for (let i = 0; i < 25; i++) {
      if (st.phase === 'over' || st.active !== side) return;
      const a = nextAction(st, side) || { t: 'end' };
      const r = CC.apply(st, side, a);
      if (!r.ok) {
        const fallback = st.phase === 'place' ? { t: 'placeDone' } : st.phase === 'mulligan' ? { t: 'mulligan', idxs: [] } : { t: 'end' };
        const r2 = CC.apply(st, side, fallback);
        if (!r2.ok) throw new Error('bot stuck: ' + r.err + ' / ' + r2.err);
      }
      if (a.t === 'end' || a.t === 'placeDone' || a.t === 'mulligan') { if (st.active !== side) return; }
    }
    if (st.active === side && st.phase === 'play') CC.apply(st, side, { t: 'end' });
  }

  const BOT = { nextAction, playTurn };
  if (typeof module !== 'undefined' && module.exports) module.exports = BOT;
  else root.CCBot = BOT;
})(typeof window !== 'undefined' ? window : globalThis);
