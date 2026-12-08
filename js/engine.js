/* 카드체스 MVP — 규칙 엔진
 * 순수 함수 + 직렬화 가능한 상태(JSON). 브라우저와 Node 양쪽에서 돈다.
 * 로블록스 이식 시 이 파일을 Luau ModuleScript로 1:1 옮기는 것을 전제로 짰다.
 *
 * 좌표: 위아래가 평평한(flat-top) 육각, '이중 높이(doubled height)' 좌표 (c, d).
 *   c = 열 0..6, d는 열의 홀짝과 같은 수. 열마다 범위는 COL_RANGE(좌우가 둥근 45칸), 중심 (3,7).
 *   A 진영은 아래(d 큼), B 진영은 위(d 작음). 방향은 진영 기준, 12시 = 상대 쪽.
 */
(function (root) {
  'use strict';
  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.CCDATA;
  const { CARDS, HEROES, DEFAULT_CFG } = DATA;

  const COLS = 7;
  const CENTER = { c: 3, d: 7 };
  const DIR_NAMES = ['12시', '2시', '4시', '6시', '8시', '10시'];
  const DIRV = [[0, -2], [1, -1], [1, 1], [0, 2], [-1, 1], [-1, -1]]; // A 기준
  const MOVE_TIE = [0, 1, 5, 2, 4, 3]; // 이동 동점 우선순위: 12 → 2 → 10 → 4 → 8 → 6

  const other = s => (s === 'A' ? 'B' : 'A');
  const key = (c, d) => c + ',' + d;
  // 클래식 보드: 좌우 바깥 열의 위아래를 잘라 타원형으로 만든 45칸. 열마다 d 범위.
  const COL_RANGE = [[4, 10], [1, 13], [0, 14], [1, 13], [0, 14], [1, 13], [4, 10]];
  // 나무(장애물): 중앙 대각선 두 칸. 회전 대칭이라 양 진영 조건이 같다.
  const TREES = [{ c: 2, d: 6 }, { c: 4, d: 8 }];
  function inGrid(c, d) {
    if (c < 0 || c >= COLS || d % 2 !== c % 2) return false;
    const [lo, hi] = COL_RANGE[c];
    return d >= lo && d <= hi;
  }
  const ALL_CELLS = [];
  for (let c = 0; c < COLS; c++) for (let d = 0; d <= 14; d++) if (inGrid(c, d)) ALL_CELLS.push({ c, d });

  // 기물이 설 수 있는 칸: 보드 안, 축소되지 않음, 나무 아님
  const valid = (st, c, d) => inGrid(c, d) && !st.removed[key(c, d)] && !(st.trees && st.trees[key(c, d)]);
  const dirVec = (side, i) => { const v = DIRV[i]; return side === 'A' ? v : [-v[0], -v[1]]; };
  function hexDist(a, b) { const dc = Math.abs(a.c - b.c), dd = Math.abs(a.d - b.d); return dc + Math.max(0, (dd - dc) / 2); }
  const depth = (side, d) => (side === 'A' ? Math.floor((14 - d) / 2) : Math.floor(d / 2));
  const ring = (c, d) => hexDist({ c, d }, CENTER);
  const MAXRING = Math.max(...ALL_CELLS.map(x => ring(x.c, x.d)));

  // 대상이 놓인 방향 구역(0~5). 정확히 두 방향 사이면 둘 다 돌려준다.
  function sectors(side, from, to) {
    let x = (to.c - from.c) * 1.5, y = (to.d - from.d) * 0.8660254;
    if (side === 'B') { x = -x; y = -y; }
    let th = Math.atan2(x, -y) * 180 / Math.PI; if (th < 0) th += 360;
    const s = th / 60, f = Math.floor(s);
    if (Math.abs(s - f - 0.5) < 1e-6) return [f % 6, (f + 1) % 6];
    return [Math.round(s) % 6];
  }

  // ── 시드 난수 ──
  function rnd(st) {
    let t = st.rng = (st.rng + 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffle(st, arr) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd(st) * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }

  const clone = o => JSON.parse(JSON.stringify(o));
  const heroName = (st, side) => HEROES[st.players[side].hero].name;
  const sideName = (st, side) => (side === 'A' ? '아래' : '위') + '(' + heroName(st, side) + ')';
  function nameOf(st, p) { return p.king ? heroName(st, p.side) + ' 왕' : CARDS[p.card].name; }
  function log(st, txt) { st.log.push({ r: st.round, t: txt }); if (st.log.length > 120) st.log.splice(0, st.log.length - 120); }

  function addPiece(st, side, cardId, c, d, over) {
    const cd = CARDS[cardId];
    const p = {
      id: st.nextId++, card: cardId, side, c, d,
      atk: cd.atk, hp: cd.hp, rng: cd.rng, mv: cd.mv, dir: [0, 0, 0, 0, 0, 0], dmg: 0,
      race: cd.race || null, abil: (cd.abil || []).slice(), token: !!cd.token, king: false, moved: 0, manual: false,
    };
    Object.assign(p, over || {});
    st.pieces.push(p);
    return p;
  }
  const pieceAt = (st, c, d) => st.pieces.find(p => p.c === c && p.d === d) || null;
  const kingOf = (st, side) => st.pieces.find(p => p.king && p.side === side) || null;
  const pieceById = (st, id) => st.pieces.find(p => p.id === id) || null;

  // ── 유효 스탯 (기본 + 강화 + 연결 보너스 + 링크봇 공유 + 돌격) ──
  function linkCount(st, p) {
    let n = 0;
    for (const v of DIRV) { const q = pieceAt(st, p.c + v[0], p.d + v[1]); if (q && q.side === p.side && q.race === 'chess') n++; }
    return n;
  }
  function eff(st, p) {
    let atk = p.atk, hp = p.hp, rng = p.rng, mv = p.mv;
    const dir = p.dir.slice();
    let link = 0;
    if (p.race === 'chess') {
      link = linkCount(st, p);
      const b = p.king ? HEROES[st.players[p.side].hero].kingLink : CARDS[p.card].link;
      if (link && b) {
        const m = st.pieces.some(q => q.side === p.side && q !== p && q.abil.includes('banner') && hexDist(q, p) === 1) ? 2 : 1;
        atk += m * link * (b.atk || 0); hp += m * link * (b.hp || 0); rng += m * link * (b.rng || 0); mv += m * link * (b.mv || 0);
      }
    }
    if (p.race === 'robot' && !p.king) {
      const rb = st.players[p.side].rb;
      atk += rb.atk; hp += rb.hp; for (let i = 0; i < 6; i++) dir[i] += rb.dir[i];
    }
    if (p.abil.includes('charge')) atk += p.moved;
    if (p.abil.includes('giant')) { const n = (st.miniDeaths || 0); atk += n; hp += n; }
    return { atk, maxHp: hp, hp: hp - p.dmg, rng, dir, mv, link };
  }

  function inRange(st, p, q, pos, e) {
    pos = pos || p; e = e || eff(st, p);
    const dist = hexDist(pos, q);
    if (dist < 1) return false;
    const secs = sectors(p.side, pos, q), only = CARDS[p.card].atkSectors;
    if (only && !secs.some(s => only.includes(s))) return false;
    let bonus = 0;
    for (const s of secs) bonus = Math.max(bonus, e.dir[s]);
    return dist <= e.rng + bonus;
  }
  function enemiesInRange(st, p, pos) {
    pos = pos || p; const e = eff(st, p);
    return st.pieces.filter(q => q.side !== p.side && inRange(st, p, q, pos, e));
  }
  function leftCmp(side, a, b) {
    return side === 'A' ? (a.c - b.c) || (a.d - b.d) : (b.c - a.c) || (b.d - a.d);
  }
  // 대상 선택: 사거리 안의 왕 → 체력 낮은 적 → 가까운 적 → 왼쪽
  function sortTargets(st, p, list, pos) {
    pos = pos || p;
    return list.slice().sort((a, b) => (b.king - a.king) || (eff(st, a).hp - eff(st, b).hp) ||
      (hexDist(pos, a) - hexDist(pos, b)) || leftCmp(p.side, a, b) || (a.id - b.id));
  }
  // 처리 순서: 상대 진영에 가까운 기물부터, 같은 줄이면 왼쪽부터
  function procCmp(side) {
    return (a, b) => side === 'A' ? (a.d - b.d) || (a.c - b.c) : (b.d - a.d) || (b.c - a.c);
  }

  // ── 피해·사망 ──
  function dealDamage(st, t, amt, src) { if (amt > 0) { t.dmg += amt; t.lastHit = src ? src.id : null; } }
  // 피해를 실제로 받을 기물: 방패봇(인접 아군 로봇 대신), 철통 근위병(인접한 왕을 노린 공격 대신)
  function redirect(st, t, isAttack) {
    if (isAttack && t.king) {
      const g = st.pieces.find(q => q.side === t.side && q !== t && q.abil.includes('guard') && hexDist(q, t) === 1);
      if (g) return g;
    }
    if (t.race === 'robot' && !t.king && !t.abil.includes('shield')) {
      const sh = st.pieces.find(q => q.side === t.side && q !== t && q.abil.includes('shield') && hexDist(q, t) === 1);
      if (sh) return sh;
    }
    return t;
  }
  function hit(st, t, amt, src, ev, extra, isAttack) {
    const r = redirect(st, t, isAttack);
    dealDamage(st, r, amt, src);
    ev.push(Object.assign({ k: 'atk', tid: r.id, to: { c: r.c, d: r.d }, dmg: amt }, extra || {}));
    return r;
  }

  function resolveDeaths(st, ev) {
    for (let guard = 0; guard < 300; guard++) {
      const dead = st.pieces.filter(p => eff(st, p).hp <= 0);
      if (!dead.length) return;
      const act = st.active || 'A';
      dead.sort((a, b) => (a.side === b.side ? procCmp(a.side)(a, b) : (a.side === act ? -1 : 1)));
      kill(st, dead[0], ev, 'dmg');
    }
  }

  function kill(st, p, ev, cause) {
    if (!st.pieces.includes(p)) return;
    const e0 = eff(st, p), hpNow = e0.hp;
    st.pieces = st.pieces.filter(q => q !== p);
    ev.push({ k: 'die', pid: p.id, side: p.side, at: { c: p.c, d: p.d }, name: nameOf(st, p), card: p.card, king: p.king, token: p.token, cause });
    const why = cause === 'shrink' ? ' (맵 축소)' : cause === 'overflow' ? ' (토큰 상한 초과)' : cause === 'harvest' ? ' (영혼 수확)' : '';
    log(st, `${sideName(st, p.side)}의 ${nameOf(st, p)} 사망${why}`);
    if (p.king) {
      st.kingDead[p.side] = true; st.kingHpAt[p.side] = hpNow;
      return;
    }
    if (cause === 'overflow') return; // 토큰 상한 초과는 '소멸': 사망 효과·집계 없음 (무덤 무한 소환 방지)
    const pl = st.players[p.side];
    pl.deaths++;
    if (p.race === 'undead') pl.undeadDeaths++;
    if (p.card === 'minisk') st.miniDeaths = (st.miniDeaths || 0) + 1;
    for (const q of st.pieces) if (q.side === p.side && q.abil.includes('mourn')) q.atk += 1;
    st.deadThisTurn.push({ side: p.side, c: p.c, d: p.d });
    const killer = p.lastHit != null ? pieceById(st, p.lastHit) : null;
    if (killer && killer.side !== p.side) {
      if (killer.abil.includes('absorb') && e0.atk > 0) { killer.atk += e0.atk; log(st, `${nameOf(st, killer)}이(가) 공격력 ${e0.atk} 흡수`); }
      if (p.abil.includes('deathRat')) { killer.atk = Math.max(0, killer.atk - 1); log(st, `유언: ${nameOf(st, killer)} 공격력 -1`); }
    }
    for (const t of st.pieces.filter(q => q.side === p.side && q.abil.includes('tomb') && hexDist(q, p) === 1)) {
      const cell = firstEmptyAdj(st, t);
      if (cell) { summon(st, p.side, 'minisk', cell.c, cell.d, ev); log(st, '무덤에서 꼬마 해골이 기어 나옴'); }
    }
    if (p.abil.includes('deathSkull')) summonBehindEnemyKing(st, p.side, ev);
    if (p.abil.includes('deathBomb')) {
      for (const q of st.pieces.slice()) if (q.side !== p.side && hexDist(q, p) <= 2) hit(st, q, 1, p, ev, { from: { c: p.c, d: p.d }, fx: 'bomb' });
    }
    if (p.abil.includes('deathBoom')) {
      for (const q of st.pieces.slice()) if (hexDist(q, p) === 1) hit(st, q, 2, p, ev, { from: { c: p.c, d: p.d }, fx: 'bomb' });
    }
    if (p.abil.includes('deathScrap')) {
      const al = st.pieces.filter(q => q.side === p.side && q.race === 'robot' && !q.king);
      if (al.length) { const r = al[Math.floor(rnd(st) * al.length)]; r.atk += p.atk; r.hp += p.hp; log(st, `유언: ${nameOf(st, r)}에 공 +${p.atk}, 체 +${p.hp}`); }
    }
    if (p.abil.includes('deathTop') && p.cardUid) {
      const i = pl.deck.findIndex(x => x.uid === p.cardUid);
      if (i >= 0) { pl.deck.unshift(pl.deck.splice(i, 1)[0]); log(st, `유언: ${CARDS[p.card].name}이(가) 덱 맨 위로`); }
    }
  }

  function firstEmptyAdj(st, p) {
    for (const i of MOVE_TIE) { const v = dirVec(p.side, i), c = p.c + v[0], d = p.d + v[1]; if (valid(st, c, d) && !pieceAt(st, c, d)) return { c, d }; }
    return null;
  }
  function summon(st, side, cardId, c, d, ev) {
    if (!valid(st, c, d) || pieceAt(st, c, d)) return null;
    const n = st.pieces.filter(q => q.side === side && q.token).length;
    const p = addPiece(st, side, cardId, c, d);
    ev.push({ k: 'summon', pid: p.id, side, at: { c, d } });
    if (n >= st.cfg.tokenCap) kill(st, p, ev, 'overflow');
    return p;
  }
  function summonBehindEnemyKing(st, side, ev) {
    const en = other(side), k = kingOf(st, en);
    if (!k) return;
    for (const i of [3, 2, 4, 1, 5, 0]) { // 적 기준 6시 우선, 막히면 주변 빈칸
      const v = dirVec(en, i), c = k.c + v[0], d = k.d + v[1];
      if (valid(st, c, d) && !pieceAt(st, c, d)) { summon(st, side, 'minisk', c, d, ev); log(st, '꼬마 해골이 적 왕 뒤에 나타남'); return; }
    }
  }

  // ── 게임 생성 ──
  function newGame(opt) {
    const cfg = Object.assign({}, DEFAULT_CFG, opt.cfg || {});
    const seed = (opt.seed >>> 0) || ((Date.now() ^ (Math.random() * 1e9)) >>> 0) || 1;
    const st = {
      v: 1, cfg, seed, rng: seed, seq: 0, phase: 'place', round: 1, first: 'A', active: 'A', turnSide: null,
      pieces: [], nextId: 1, removed: {}, marked: {}, trees: {}, log: [], lastEvents: [], lastSide: null,
      winner: null, reason: '', miniDeaths: 0, deadThisTurn: [], kingDead: {}, kingHpAt: {}, turnSecs: 0,
      stats: { played: { A: {}, B: {} }, upgrades: { A: 0, B: 0 }, invests: { A: 0, B: 0 }, manuals: { A: 0, B: 0 }, turns: 0 },
      players: {},
    };
    st.first = opt.first === 'A' || opt.first === 'B' ? opt.first : (rnd(st) < 0.5 ? 'A' : 'B');
    st.active = st.first;
    for (const side of ['A', 'B']) {
      const heroId = side === 'A' ? opt.heroA : opt.heroB;
      const hero = HEROES[heroId];
      let list = opt.decks && opt.decks[side];
      if (!list || DATA.validateDeck(heroId, list)) list = hero.deck;
      const deck = shuffle(st, list.map((id, i) => ({ uid: side + i, id })));
      st.players[side] = {
        hero: heroId, deck, hand: [], exhausted: [], ap: 0, baseAp: 0, apBonus: 0, invested: 0, turn: 0,
        mastery: {}, masterN: 0, rb: { atk: 0, hp: 0, dir: [0, 0, 0, 0, 0, 0] },
        deaths: 0, undeadDeaths: 0, placeSpent: 0,
      };
      addPiece(st, side, 'king', 3, side === 'A' ? 13 : 1, {
        king: true, race: hero.race === 'chess' ? 'chess' : null, atk: cfg.kingAtk, hp: cfg.kingHp, rng: cfg.kingRng, mv: 0,
      });
    }
    if (cfg.trees) for (const t of TREES) st.trees[key(t.c, t.d)] = true;
    if (cfg.shrinkStart <= 1) markRing(st, MAXRING);
    log(st, `게임 시작 — 선공: ${sideName(st, st.first)}. 초기 배치를 시작합니다.`);
    return st;
  }

  // ── 턴 흐름 ──
  function draw(st, side, n) {
    const pl = st.players[side];
    for (let i = 0; i < n; i++) {
      if (!pl.deck.length) { log(st, `${sideName(st, side)} 덱이 비어 드로우를 건너뜀`); return; }
      const c = pl.deck.shift();
      if (pl.hand.length >= st.cfg.handMax) { pl.deck.push(c); log(st, `${sideName(st, side)} 손패가 가득 차 ${CARDS[c.id].name}이(가) 덱 맨 아래로`); }
      else pl.hand.push(c);
    }
  }
  function startTurn(st, side) {
    st.turnSide = side; st.active = side;
    const pl = st.players[side];
    pl.turn++;
    const a = st.cfg.apByTurn, base = a[Math.min(pl.turn, a.length) - 1];
    pl.baseAp = base;
    pl.ap = Math.min(st.cfg.apCap, base + pl.apBonus);
    pl.apBonus = 0; pl.invested = 0;
    for (const p of st.pieces) if (p.side === side) { p.moved = 0; p.manual = false; }
    st.deadThisTurn = [];
    draw(st, side, base);
    st.turnSecs = base * st.cfg.secPerAp;
    st.stats.turns++;
    log(st, `${st.round}라운드 · ${sideName(st, side)} ${pl.turn}턴 — 행동권 ${pl.ap}`);
  }
  function markRing(st, rg) {
    if (rg < 1) return;
    for (const x of ALL_CELLS) if (ring(x.c, x.d) === rg && !st.removed[key(x.c, x.d)]) st.marked[key(x.c, x.d)] = true;
  }
  function endRound(st, ev) {
    const r = st.round, cfg = st.cfg;
    if (r >= cfg.shrinkStart) {
      const cells = Object.keys(st.marked);
      if (cells.length) {
        for (const k of cells) st.removed[k] = true;
        st.marked = {};
        ev.push({ k: 'shrink', cells });
        log(st, `맵 축소 — ${cells.length}칸이 사라짐`);
        for (const p of st.pieces.slice()) if (st.removed[key(p.c, p.d)]) kill(st, p, ev, 'shrink');
        resolveDeaths(st, ev);
      }
    }
    if (r + 1 >= cfg.shrinkStart) markRing(st, MAXRING - (r + 1 - cfg.shrinkStart));
    if (r >= cfg.suddenStart) {
      const dmg = cfg.suddenDmg + (r - cfg.suddenStart) * cfg.suddenInc;
      for (const s of ['A', 'B']) { const k = kingOf(st, s); if (k) { dealDamage(st, k, dmg); ev.push({ k: 'sudden', tid: k.id, at: { c: k.c, d: k.d }, dmg }); } }
      log(st, `서든데스 — 양쪽 왕에게 ${dmg} 피해`);
      resolveDeaths(st, ev);
    }
  }
  function checkOver(st) {
    if (st.phase === 'over') return true;
    const kd = st.kingDead;
    if (!kd.A && !kd.B) return false;
    if (kd.A && kd.B) {
      const ha = st.kingHpAt.A, hb = st.kingHpAt.B;
      if (ha !== hb) st.winner = ha > hb ? 'A' : 'B';
      else {
        const na = st.pieces.filter(p => p.side === 'A').length, nb = st.pieces.filter(p => p.side === 'B').length;
        st.winner = na === nb ? 'draw' : (na > nb ? 'A' : 'B');
      }
      st.reason = '양쪽 왕 동시 사망 — 남은 왕 체력, 남은 기물 수로 판정';
    } else {
      st.winner = kd.A ? 'B' : 'A';
      st.reason = '상대 왕 처치';
    }
    st.phase = 'over';
    log(st, st.winner === 'draw' ? '무승부' : `${sideName(st, st.winner)} 승리 — ${st.reason}`);
    return true;
  }

  // ── 자동 행동 ──
  function autoMove(st, p, ev) {
    const e = eff(st, p), ek = kingOf(st, other(p.side)), cd = CARDS[p.card];
    if (!ek) return;
    let steps = e.mv;
    const path = [{ c: p.c, d: p.d }];
    if (p.abil.includes('jump')) {
      // 유령: 이동거리 안의 빈 칸 중 상대 왕에 가장 가까운 칸으로 뛰어넘어 간다
      if (steps > 0 && !enemiesInRange(st, p, p).length) {
        let best = null, bd = hexDist(p, ek), bn = 99;
        for (const x of ALL_CELLS) {
          const n = hexDist(p, x);
          if (n < 1 || n > steps || !valid(st, x.c, x.d) || pieceAt(st, x.c, x.d)) continue;
          const dd = hexDist(x, ek);
          if (dd < bd || (best && dd === bd && n < bn)) { best = x; bd = dd; bn = n; }
        }
        if (best) { p.c = best.c; p.d = best.d; p.moved += bn; path.push({ c: p.c, d: p.d }); }
      }
    } else while (steps > 0) {
      if (enemiesInRange(st, p, p).length) break;
      let best = null;
      if (cd.straight) {
        const v = dirVec(p.side, 0), c = p.c + v[0], d = p.d + v[1];
        if (valid(st, c, d) && !pieceAt(st, c, d)) best = { c, d };
      } else {
        // 방향이 정해진 기물(비숍)은 전진만 하므로 거리가 같아도 나아간다
        const cur = hexDist(p, ek), dirs = cd.moveDirs ? MOVE_TIE.filter(i => cd.moveDirs.includes(i)) : MOVE_TIE;
        let bestD = cd.moveDirs ? cur + 0.5 : cur;
        for (const i of dirs) {
          const v = dirVec(p.side, i), c = p.c + v[0], d = p.d + v[1];
          if (!valid(st, c, d) || pieceAt(st, c, d)) continue;
          const dd = hexDist({ c, d }, ek);
          if (dd < bestD) { best = { c, d }; bestD = dd; }
        }
      }
      if (!best) break;
      p.c = best.c; p.d = best.d; p.moved++; steps--;
      path.push({ c: p.c, d: p.d });
    }
    if (path.length > 1) ev.push({ k: 'move', pid: p.id, side: p.side, path });
  }
  function attack(st, p, primary, ev) {
    const e = eff(st, p);
    let targets = [primary];
    if (p.abil.includes('multi3')) targets = targets.concat(sortTargets(st, p, enemiesInRange(st, p, p).filter(q => q !== primary), p).slice(0, 2));
    if (p.abil.includes('cleave')) targets = targets.concat(st.pieces.filter(q => q.side !== p.side && q !== primary && hexDist(q, p) === 1));
    for (const t of targets) {
      if (!st.pieces.includes(t)) continue;
      const r = hit(st, t, e.atk, p, ev, { pid: p.id, from: { c: p.c, d: p.d } }, true);
      log(st, `${nameOf(st, p)} → ${nameOf(st, r)} ${e.atk} 피해${r !== t ? ' (' + nameOf(st, t) + ' 대신)' : ''}`);
    }
    resolveDeaths(st, ev);
  }
  function autoAct(st, p, ev) {
    if (p.abil.includes('noAct')) return;
    let tg = sortTargets(st, p, enemiesInRange(st, p, p), p);
    if (!tg.length) { autoMove(st, p, ev); tg = sortTargets(st, p, enemiesInRange(st, p, p), p); }
    if (tg.length && eff(st, p).atk > 0) attack(st, p, tg[0], ev);
  }
  function autoPhase(st, side, ev) {
    const order = st.pieces.filter(p => p.side === side).sort(procCmp(side));
    for (const p of order) {
      if (!st.pieces.includes(p)) continue;
      autoAct(st, p, ev);
      if (st.kingDead.A || st.kingDead.B) return;
    }
    // 뼈다귀 마법사: 이번 턴에 죽은 아군 하나를 그 자리에 꼬마 해골로
    for (const m of st.pieces.filter(q => q.side === side && q.abil.includes('revive'))) {
      const x = st.deadThisTurn.find(y => y.side === side && !y.used && valid(st, y.c, y.d) && !pieceAt(st, y.c, y.d));
      if (!x) continue;
      x.used = true;
      summon(st, side, 'minisk', x.c, x.d, ev);
      log(st, `${nameOf(st, m)}이(가) 꼬마 해골을 되살림`);
    }
    resolveDeaths(st, ev);
  }
  function endTurn(st, side, ev) {
    autoPhase(st, side, ev);
    st.lastSide = side;
    if (checkOver(st)) return;
    if (side !== st.first) { endRound(st, ev); if (checkOver(st)) return; st.round++; }
    startTurn(st, other(side));
  }

  // ── 이동 가능 칸 ('행동'용) ──
  function manualMoveRange(st, p) {
    if (p.abil.includes('noAct')) return 0;
    const mv = eff(st, p).mv;
    return p.king ? Math.max(mv, st.cfg.kingManualMove) : mv;
  }
  function reachable(st, p) {
    const max = manualMoveRange(st, p), out = [], cd = CARDS[p.card];
    if (max <= 0) return out;
    if (p.abil.includes('jump')) {
      return ALL_CELLS.filter(x => { const n = hexDist(p, x); return n >= 1 && n <= max && valid(st, x.c, x.d) && !pieceAt(st, x.c, x.d); })
        .map(x => ({ c: x.c, d: x.d, n: hexDist(p, x) }));
    }
    if (cd.straight) {
      const v = dirVec(p.side, 0); let c = p.c, d = p.d;
      for (let n = 1; n <= max; n++) { c += v[0]; d += v[1]; if (!valid(st, c, d) || pieceAt(st, c, d)) break; out.push({ c, d, n }); }
      return out;
    }
    const dirs = cd.moveDirs || [0, 1, 2, 3, 4, 5], seen = { [key(p.c, p.d)]: 0 };
    let frontier = [{ c: p.c, d: p.d }];
    for (let n = 1; n <= max; n++) {
      const nxt = [];
      for (const f of frontier) for (const i of dirs) {
        const v = dirVec(p.side, i), c = f.c + v[0], d = f.d + v[1], k = key(c, d);
        if (k in seen || !valid(st, c, d) || pieceAt(st, c, d)) continue;
        seen[k] = n; out.push({ c, d, n }); nxt.push({ c, d });
      }
      frontier = nxt;
    }
    return out;
  }
  function attackablesFrom(st, p, pos) {
    const save = { c: p.c, d: p.d, moved: p.moved };
    const n = pos.n || 0;
    p.c = pos.c; p.d = pos.d; p.moved += n;
    const res = eff(st, p).atk > 0 && !p.abil.includes('noAct') ? enemiesInRange(st, p, p).map(q => q.id) : [];
    p.c = save.c; p.d = save.d; p.moved = save.moved;
    return res;
  }

  // ── 카드 대상 ──
  const cardCost = (st, cd) => (cd.cost === 'cfg' ? st.cfg.masterUpCost : cd.cost);
  function unitCells(st, side, backOnly) {
    return ALL_CELLS.filter(x => valid(st, x.c, x.d) && !pieceAt(st, x.c, x.d) && (backOnly ? depth(side, x.d) === 0 : depth(side, x.d) <= 2));
  }
  function robotsConnected(st, ps) {
    let edges = 0;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (hexDist(ps[i], ps[j]) === 1) edges++;
    return edges >= 2;
  }
  // 손패 카드 한 장의 대상 정보(UI 하이라이트용)
  function targetsFor(st, side, uid) {
    const pl = st.players[side], card = pl.hand.find(x => x.uid === uid);
    if (!card) return null;
    const cd = CARDS[card.id];
    const own = st.pieces.filter(p => p.side === side), en = st.pieces.filter(p => p.side !== side);
    if (cd.type === 'unit') return { kind: 'cell', cells: unitCells(st, side), ally: cd.deploy === 'herald' };
    switch (cd.target) {
      case 'ownChess': return { kind: 'piece', pids: own.filter(p => !p.king && p.race === 'chess').map(p => p.id) };
      case 'ownNonKing': return { kind: 'piece', pids: own.filter(p => !p.king).map(p => p.id) };
      case 'enemyUnitDir': return { kind: 'pieceDir', pids: en.filter(p => !p.king).map(p => p.id) };
      case 'anyPieceExhaust': return { kind: 'pieceEx', pids: st.pieces.map(p => p.id) };
      case 'robots3': return { kind: 'multi', n: 3, pids: own.filter(p => !p.king && p.race === 'robot').map(p => p.id) };
      case 'dir': return { kind: 'dir' };
      case 'anyCell': return { kind: 'anyCell' };
      default: return { kind: 'none' };
    }
  }

  // ── 액션 적용 ──
  // 모든 핸들러는 검증을 끝낸 뒤에만 상태를 바꾼다. 실패하면 오류 문자열을 돌려준다.
  function apply(st, side, a) {
    try {
      const ev = [];
      const err = doApply(st, side, a, ev);
      if (err) return { ok: false, err };
      st.lastEvents = ev;
      st.seq++;
      return { ok: true, ev };
    } catch (e) {
      return { ok: false, err: '내부 오류: ' + (e && e.message) };
    }
  }
  function check(st, side, a) { return apply(clone(st), side, a); }

  function doApply(st, side, a, ev) {
    if (!a || typeof a.t !== 'string') return '잘못된 액션';
    if (st.phase === 'over') return '게임이 끝났습니다';
    if (side !== 'A' && side !== 'B') return '잘못된 진영';
    if (a.t === 'concede') {
      st.phase = 'over'; st.winner = other(side); st.reason = '항복';
      log(st, `${sideName(st, side)} 항복`); return null;
    }
    if (st.active !== side) return '내 차례가 아닙니다';
    const pl = st.players[side], cfg = st.cfg;

    if (st.phase === 'place') {
      if (a.t === 'place') {
        const idx = pl.deck.findIndex(x => x.uid === a.uid);
        if (idx < 0) return '덱에 없는 카드';
        const card = pl.deck[idx], cd = CARDS[card.id];
        if (cd.type !== 'unit') return '초기 배치에는 기물만 낼 수 있습니다';
        if (pl.placeSpent + cd.cost > cfg.placeBudget) return `초기 배치 비용 합계는 ${cfg.placeBudget}까지입니다`;
        if (!valid(st, a.c, a.d) || pieceAt(st, a.c, a.d) || depth(side, a.d) !== 0) return '맨 뒷열의 빈 칸에만 배치할 수 있습니다';
        pl.deck.splice(idx, 1); pl.deck.push(card);
        pl.placeSpent += cd.cost;
        const N = (pl.mastery[card.uid] || 0) + 1; if (cd.mastery) pl.mastery[card.uid] = N;
        createUnit(st, side, card.id, a.c, a.d, ev, N, card.uid, null);
        resolveDeaths(st, ev);
        return null;
      }
      if (a.t === 'placeDone') {
        log(st, `${sideName(st, side)} 초기 배치 완료`);
        if (side === st.first) st.active = other(side);
        else {
          st.phase = 'mulligan';
          for (const s of [st.first, other(st.first)]) draw(st, s, cfg.handStart);
          st.active = st.first;
          log(st, '멀리건 단계 — 바꿀 카드를 고르세요');
        }
        return null;
      }
      return '초기 배치 단계입니다';
    }

    if (st.phase === 'mulligan') {
      if (a.t !== 'mulligan') return '멀리건 단계입니다';
      const idxs = Array.isArray(a.idxs) ? [...new Set(a.idxs)] : [];
      if (cfg.mulligan < 1 && idxs.length) return '멀리건이 꺼져 있습니다';
      if (idxs.some(i => !Number.isInteger(i) || i < 0 || i >= pl.hand.length)) return '잘못된 카드 선택';
      const out = idxs.sort((x, y) => y - x).map(i => pl.hand.splice(i, 1)[0]);
      draw(st, side, out.length);
      for (const c of out.reverse()) pl.deck.push(c);
      log(st, `${sideName(st, side)} 멀리건 ${out.length}장 교체`);
      if (side === st.first) st.active = other(side);
      else { st.phase = 'play'; startTurn(st, st.first); }
      return null;
    }

    // play 단계
    switch (a.t) {
      case 'play': return doPlay(st, side, pl, a, ev);
      case 'manual': return doManual(st, side, pl, a, ev);
      case 'upgrade': return doUpgrade(st, side, pl, a, ev);
      case 'invest': {
        const n = a.n | 0;
        if (n < 1 || n > pl.ap) return '투자할 행동권이 부족합니다';
        pl.ap -= n; pl.invested += n; pl.apBonus = pl.invested + 1;
        st.stats.invests[side] += n;
        log(st, `${sideName(st, side)} 행동권 ${n} 투자 → 다음 턴 +${pl.apBonus} (상한 ${cfg.apCap})`);
        return null;
      }
      case 'end': endTurn(st, side, ev); return null;
    }
    return '알 수 없는 액션';
  }

  function createUnit(st, side, id, c, d, ev, N, uid, a) {
    const p = addPiece(st, side, id, c, d);
    p.cardUid = uid || null;
    ev.push({ k: 'deploy', pid: p.id, side, at: { c, d } });
    log(st, `${sideName(st, side)} ${CARDS[id].name} 배치`);
    if (CARDS[id].deploy === 'summonN') {
      let left = N;
      for (const i of MOVE_TIE) {
        if (left <= 0) break;
        const v = dirVec(side, i), nc = c + v[0], nd = d + v[1];
        if (valid(st, nc, nd) && !pieceAt(st, nc, nd)) { summon(st, side, 'minisk', nc, nd, ev); left--; }
      }
      log(st, `선언: 꼬마 해골 ${N - left}마리 소환 (N=${N})`);
    }
    const dep = CARDS[id].deploy;
    if (dep === 'pawnTok') { const cell = firstEmptyAdj(st, p); if (cell) { summon(st, side, 'pawntok', cell.c, cell.d, ev); log(st, '선언: 통통 폰 소환'); } }
    if (dep === 'spanner') {
      const rs = st.pieces.filter(q => q.side === side && q !== p && q.race === 'robot' && !q.king && hexDist(q, p) === 1);
      if (rs.length) {
        const r = rs[Math.floor(rnd(st) * rs.length)], stt = ['atk', 'hp', 'rng'][Math.floor(rnd(st) * 3)], dd = Math.floor(rnd(st) * 6);
        applyUpgradeTo(r, stt, 1, dd);
        log(st, `선언: ${nameOf(st, r)} ${STAT_KO[stt]}${stt === 'rng' ? '(' + DIR_NAMES[dd] + ')' : ''} +1`);
      }
    }
    if (dep === 'magnet') {
      const t = sortTargets(st, p, enemiesInRange(st, p, p), p)[0];
      if (t) {
        let best = null, bd = hexDist(t, p);
        for (const i of MOVE_TIE) {
          const v = dirVec(side, i), nc = t.c + v[0], nd = t.d + v[1];
          if (!valid(st, nc, nd) || pieceAt(st, nc, nd)) continue;
          const dd = hexDist({ c: nc, d: nd }, p);
          if (dd < bd) { best = { c: nc, d: nd }; bd = dd; }
        }
        if (best) {
          ev.push({ k: 'move', pid: t.id, side: t.side, path: [{ c: t.c, d: t.d }, best], fx: 'push' });
          t.c = best.c; t.d = best.d;
          log(st, `선언: ${nameOf(st, t)}을(를) 1칸 끌어옴`);
        }
      }
    }
    if (dep === 'digger') { const n = st.players[side].deaths; p.atk += n; log(st, `선언: 공격력 +${n}`); }
    if (dep === 'herald' && a && a.pid != null) {
      const al = pieceById(st, a.pid);
      if (al && al.side === side && al !== p) { log(st, `선언: ${nameOf(st, al)} 즉시 행동`); autoAct(st, al, ev); }
    }
    return p;
  }

  function doPlay(st, side, pl, a, ev) {
    const hi = pl.hand.findIndex(x => x.uid === a.uid);
    if (hi < 0) return '손패에 없는 카드';
    const card = pl.hand[hi], cd = CARDS[card.id], cost = cardCost(st, cd);
    if (pl.ap < cost) return '행동권이 부족합니다';
    const en = other(side);
    let tgt = null, list = null, exIdx = -1;
    if (cd.type === 'unit') {
      if (!valid(st, a.c, a.d) || pieceAt(st, a.c, a.d) || depth(side, a.d) > 2) return '내 진영(뒤 3줄)의 빈 칸에만 배치할 수 있습니다';
      if (cd.deploy === 'herald' && a.pid != null) { const al = pieceById(st, a.pid); if (!al || al.side !== side) return '즉시 행동할 아군 기물을 고르세요'; }
    } else {
      switch (cd.target) {
        case 'ownChess': tgt = pieceById(st, a.pid); if (!tgt || tgt.side !== side || tgt.king || tgt.race !== 'chess') return '아군 체스 기물을 고르세요'; if (!kingOf(st, side)) return '왕이 없습니다'; break;
        case 'ownNonKing': tgt = pieceById(st, a.pid); if (!tgt || tgt.side !== side || tgt.king) return '왕이 아닌 아군 기물을 고르세요'; break;
        case 'enemyUnitDir': tgt = pieceById(st, a.pid); if (!tgt || tgt.side !== en || tgt.king) return '왕이 아닌 적 기물을 고르세요'; if (!(a.dir >= 0 && a.dir < 6)) return '방향을 고르세요'; break;
        case 'anyPieceExhaust': {
          tgt = pieceById(st, a.pid); if (!tgt) return '기물을 고르세요';
          const rest = pl.hand.filter(x => x.uid !== card.uid);
          if (rest.length) { exIdx = pl.hand.findIndex(x => x.uid === a.ex && x.uid !== card.uid); if (exIdx < 0) return '함께 소멸시킬 손패 한 장을 고르세요'; }
          break;
        }
        case 'robots3': {
          if (!Array.isArray(a.pids) || new Set(a.pids).size !== 3) return '로봇 셋을 고르세요';
          list = a.pids.map(id => pieceById(st, id));
          if (list.some(p => !p || p.side !== side || p.king || p.race !== 'robot')) return '아군 로봇 셋을 고르세요';
          if (!robotsConnected(st, list)) return '서로 이어진 로봇 셋이어야 합니다';
          break;
        }
        case 'dir': if (!(a.dir >= 0 && a.dir < 6)) return '방향을 고르세요'; if (!kingOf(st, side)) return '왕이 없습니다'; break;
        case 'anyCell': if (!inGrid(a.c, a.d) || st.removed[key(a.c, a.d)]) return '보드 위의 칸을 고르세요'; break;
      }
    }
    // ── 여기서부터 상태 변경 ──
    pl.ap -= cost;
    pl.hand.splice(hi, 1);
    const N = (pl.mastery[card.uid] || 0) + 1;
    if (cd.mastery) pl.mastery[card.uid] = N;
    st.stats.played[side][card.id] = (st.stats.played[side][card.id] || 0) + 1;
    let exhaust = false;
    if (cd.type === 'unit') createUnit(st, side, card.id, a.c, a.d, ev, N, card.uid, a);
    else {
      log(st, `${sideName(st, side)} ${cd.name} 사용`);
      switch (card.id) {
        case 'castling': {
          const k = kingOf(st, side), kc = { c: k.c, d: k.d };
          k.c = tgt.c; k.d = tgt.d; tgt.c = kc.c; tgt.d = kc.d;
          ev.push({ k: 'move', pid: k.id, side, path: [kc, { c: k.c, d: k.d }] });
          ev.push({ k: 'move', pid: tgt.id, side, path: [{ c: k.c, d: k.d }, kc] });
          break;
        }
        case 'masterup': pl.masterN = N; log(st, `이후 강화마다 무작위 스탯 +${N}`); break;
        case 'merge': {
          const at = { c: list[0].c, d: list[0].d };
          const abil = [...new Set(list.flatMap(p => p.abil))];
          const m = {
            atk: Math.ceil(list.reduce((s, p) => s + p.atk, 0) * st.cfg.mergeMult),
            hp: Math.ceil(list.reduce((s, p) => s + p.hp, 0) * st.cfg.mergeMult),
            dmg: list.reduce((s, p) => s + p.dmg, 0),
            rng: 3, mv: Math.min(...list.map(p => p.mv)), abil, token: false, race: 'robot',
          };
          st.pieces = st.pieces.filter(p => !list.includes(p));
          const np = addPiece(st, side, 'mergebot', at.c, at.d, m);
          ev.push({ k: 'deploy', pid: np.id, side, at });
          log(st, `합체봇 탄생 — 공 ${m.atk} / 체 ${m.hp - m.dmg}`);
          break;
        }
        case 'harvest': {
          kill(st, tgt, ev, 'harvest');
          const k = kingOf(st, side);
          if (k) { k.atk++; k.hp++; k.rng++; log(st, '왕의 공격력·체력·사거리 +1'); }
          draw(st, side, 1);
          break;
        }
        case 'wheel': {
          const k = kingOf(st, side), v = dirVec(side, a.dir);
          let dmg = pl.undeadDeaths, c = k.c, d = k.d;
          const path = [{ c, d }];
          log(st, `수레바퀴 피해 ${dmg}로 ${DIR_NAMES[a.dir]} 방향 출발`);
          while (dmg > 0) {
            c += v[0]; d += v[1];
            if (!valid(st, c, d)) break;
            path.push({ c, d });
            const q = pieceAt(st, c, d);
            if (q && q.side !== side) {
              const r = redirect(st, q, false);
              const dealt = Math.min(dmg, Math.max(0, eff(st, r).hp));
              dealDamage(st, r, dealt, null); dmg -= dealt;
              ev.push({ k: 'atk', from: path[path.length - 2], to: { c: r.c, d: r.d }, tid: r.id, dmg: dealt, fx: 'wheel' });
              log(st, `수레바퀴 → ${nameOf(st, r)} ${dealt} 피해`);
            }
          }
          ev.push({ k: 'roll', path });
          break;
        }
        case 'gust': {
          const v = dirVec(side, a.dir), path = [{ c: tgt.c, d: tgt.d }];
          for (let i = 0; i < 3; i++) {
            const c = tgt.c + v[0], d = tgt.d + v[1];
            if (!valid(st, c, d) || pieceAt(st, c, d)) break;
            tgt.c = c; tgt.d = d; path.push({ c, d });
          }
          if (path.length > 1) ev.push({ k: 'move', pid: tgt.id, side: tgt.side, path, fx: 'push' });
          log(st, `${nameOf(st, tgt)}을(를) ${DIR_NAMES[a.dir]} 방향으로 ${path.length - 1}칸 밀어냄`);
          break;
        }
        case 'bone': {
          hit(st, tgt, 3, null, ev, { fx: 'spell' });
          if (exIdx >= 0) {
            const exIdxNow = pl.hand.findIndex(x => x.uid === a.ex);
            const exCard = pl.hand.splice(exIdxNow, 1)[0];
            pl.exhausted.push(exCard);
            log(st, `${CARDS[exCard.id].name} 소멸`);
          }
          exhaust = true;
          break;
        }
        case 'quake': {
          for (const q of st.pieces.slice()) if (!q.king) hit(st, q, 1, null, ev, { fx: 'spell' });
          break;
        }
        case 'fireball': {
          const r = N - 1, at = { c: a.c, d: a.d };
          ev.push({ k: 'blast', at, r });
          for (const q of st.pieces.slice()) if (q.side !== side && hexDist(q, at) <= r) hit(st, q, 1, null, ev, { fx: 'spell' });
          log(st, `반경 ${r}칸 폭발 (N=${N})`);
          break;
        }
        case 'whirl': {
          const at = { c: a.c, d: a.d };
          ev.push({ k: 'blast', at, r: 1, fx: 'whirl' });
          for (const q of st.pieces.slice()) if (q.side !== side && hexDist(q, at) <= 1) hit(st, q, 2, null, ev, { fx: 'spell' });
          break;
        }
        case 'sweep': {
          for (const q of st.pieces.slice()) if (q.side !== side && q.token) hit(st, q, 2, null, ev, { fx: 'spell' });
          break;
        }
      }
    }
    if (exhaust) { pl.exhausted.push(card); log(st, `${cd.name} 소멸`); } else pl.deck.push(card);
    resolveDeaths(st, ev);
    checkOver(st);
    return null;
  }

  function doManual(st, side, pl, a, ev) {
    const p = pieceById(st, a.pid);
    if (!p || p.side !== side) return '내 기물을 고르세요';
    if (p.abil.includes('noAct')) return '이 기물은 행동할 수 없습니다';
    if (st.cfg.manualOncePerPiece && p.manual) return '이 기물은 이번 턴에 이미 행동했습니다';
    if (pl.ap < st.cfg.actionCost) return '행동권이 부족합니다';
    let dest = null;
    if (a.to) { dest = reachable(st, p).find(x => x.c === a.to.c && x.d === a.to.d); if (!dest) return '갈 수 없는 칸입니다'; }
    let tgt = null;
    if (a.tid != null) {
      tgt = pieceById(st, a.tid);
      if (!tgt || tgt.side === side) return '적 기물을 고르세요';
      if (!attackablesFrom(st, p, dest || { c: p.c, d: p.d, n: 0 }).includes(tgt.id)) return '사거리 밖입니다';
    }
    if (!dest && !tgt) return '이동할 칸이나 공격 대상을 고르세요';
    pl.ap -= st.cfg.actionCost; p.manual = true; st.stats.manuals[side]++;
    if (dest) {
      const from = { c: p.c, d: p.d };
      p.c = dest.c; p.d = dest.d; p.moved += dest.n;
      ev.push({ k: 'move', pid: p.id, side, path: [from, { c: p.c, d: p.d }] });
      log(st, `${nameOf(st, p)} 행동: ${dest.n}칸 이동`);
    }
    if (tgt) attack(st, p, tgt, ev);
    checkOver(st);
    return null;
  }

  function applyUpgradeTo(obj, stat, amt, dir) { if (stat === 'rng') obj.dir[dir] += amt; else obj[stat] += amt; }
  function applyUpgrade(st, side, p, stat, amt, dir) {
    const pl = st.players[side];
    if (p.race === 'robot' && p.abil.includes('linkShare')) {
      if (st.cfg.linkbotFuture) applyUpgradeTo(pl.rb, stat, amt, dir);
      else for (const q of st.pieces) if (q.side === side && q.race === 'robot' && !q.king) applyUpgradeTo(q, stat, amt, dir);
      return true;
    }
    applyUpgradeTo(p, stat, amt, dir);
    return false;
  }
  const STAT_KO = { atk: '공격력', hp: '체력', rng: '사거리' };
  function doUpgrade(st, side, pl, a, ev) {
    const p = pieceById(st, a.pid);
    if (!p || p.side !== side) return '내 기물을 고르세요';
    if (!['atk', 'hp', 'rng'].includes(a.stat)) return '스탯을 고르세요';
    if (a.stat === 'rng' && !(a.dir >= 0 && a.dir < 6)) return '사거리를 늘릴 방향을 고르세요';
    if (pl.ap < st.cfg.upgradeCost) return '행동권이 부족합니다';
    pl.ap -= st.cfg.upgradeCost; st.stats.upgrades[side]++;
    const shared = applyUpgrade(st, side, p, a.stat, 1, a.dir);
    let txt = `${nameOf(st, p)} 강화: ${STAT_KO[a.stat]}${a.stat === 'rng' ? '(' + DIR_NAMES[a.dir] + ')' : ''} +1`;
    if (pl.masterN > 0) {
      const s2 = ['atk', 'hp', 'rng'][Math.floor(rnd(st) * 3)], d2 = Math.floor(rnd(st) * 6);
      applyUpgrade(st, side, p, s2, pl.masterN, d2);
      txt += `, 숙련 보너스 ${STAT_KO[s2]}${s2 === 'rng' ? '(' + DIR_NAMES[d2] + ')' : ''} +${pl.masterN}`;
    }
    if (shared) txt += ' → 모든 로봇에 공유';
    log(st, txt);
    ev.push({ k: 'upgrade', pid: p.id, at: { c: p.c, d: p.d } });
    resolveDeaths(st, ev);
    return null;
  }

  // 턴 종료 미리보기: 같은 정산 코드를 복제본에 돌린다.
  function preview(st, side) {
    if (st.phase !== 'play') return [];
    const s = clone(st); s.log = [];
    const ev = [];
    try { autoPhase(s, side, ev); } catch (e) { return []; }
    return ev;
  }

  const ENGINE = {
    CARDS, HEROES, DEFAULT_CFG, DIR_NAMES, DIRV, ALL_CELLS, CENTER, MAXRING, TREES,
    DECK_RULES: DATA.DECK_RULES, poolFor: DATA.poolFor, validateDeck: DATA.validateDeck,
    other, key, inGrid, valid, dirVec, hexDist, depth, ring, sectors,
    newGame, apply, check, preview, eff, inRange, enemiesInRange, reachable, attackablesFrom,
    targetsFor, unitCells, cardCost, pieceAt, pieceById, kingOf, nameOf, heroName, sideName, clone, linkCount, manualMoveRange,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = ENGINE;
  else root.CC = ENGINE;
})(typeof window !== 'undefined' ? window : globalThis);
