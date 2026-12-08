/* 카드체스 MVP — 규칙 엔진
 * 순수 함수 + 직렬화 가능한 상태(JSON). 브라우저와 Node 양쪽에서 돈다.
 * 로블록스 이식 시 이 파일을 Luau ModuleScript로 1:1 옮기는 것을 전제로 짰다.
 *
 * 좌표: 위아래가 평평한(flat-top) 육각, '이중 높이(doubled height)' 좌표 (c, d).
 *   c = 열 0..8, d는 열의 홀짝과 같은 수(0..16). 열마다 범위는 COL_RANGE(좌우가 둥근 69칸), 중심 (4,8).
 *   A 진영은 아래(d 큼), B 진영은 위(d 작음). 방향은 진영 기준, 12시 = 상대 쪽.
 */
(function (root) {
  'use strict';
  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.CCDATA;
  const { CARDS, HEROES, DEFAULT_CFG } = DATA;

  const COLS = 9, MAXD = 16;
  const CENTER = { c: 4, d: 8 };
  const DIR_NAMES = ['12시', '2시', '4시', '6시', '8시', '10시'];
  const DIRV = [[0, -2], [1, -1], [1, 1], [0, 2], [-1, 1], [-1, -1]]; // A 기준
  const MOVE_TIE = [0, 1, 5, 2, 4, 3]; // 이동 동점 우선순위: 12 → 2 → 10 → 4 → 8 → 6

  const other = s => (s === 'A' ? 'B' : 'A');
  const key = (c, d) => c + ',' + d;
  // 클래식 보드(넓힘): 9열. 좌우 바깥 열의 위아래를 잘라 좌우가 둥근 69칸. 열마다 d 범위.
  const COL_RANGE = [[4, 12], [1, 15], [0, 16], [1, 15], [0, 16], [1, 15], [0, 16], [1, 15], [4, 12]];
  function inGrid(c, d) {
    if (c < 0 || c >= COLS || d % 2 !== c % 2) return false;
    const [lo, hi] = COL_RANGE[c];
    return d >= lo && d <= hi;
  }
  const ALL_CELLS = [];
  for (let c = 0; c < COLS; c++) for (let d = 0; d <= MAXD; d++) if (inGrid(c, d)) ALL_CELLS.push({ c, d });

  // 기물이 설 수 있는 칸: 보드 안, 축소되지 않음, 나무 아님
  const valid = (st, c, d) => inGrid(c, d) && !st.removed[key(c, d)] && !(st.trees && st.trees[key(c, d)]);
  const dirVec = (side, i) => { const v = DIRV[i]; return side === 'A' ? v : [-v[0], -v[1]]; };
  function hexDist(a, b) { const dc = Math.abs(a.c - b.c), dd = Math.abs(a.d - b.d); return dc + Math.max(0, (dd - dc) / 2); }
  const depth = (side, d) => (side === 'A' ? Math.floor((MAXD - d) / 2) : Math.floor(d / 2));
  const ring = (c, d) => hexDist({ c, d }, CENTER);
  const MAXRING = Math.max(...ALL_CELLS.map(x => ring(x.c, x.d)));
  const mirror = x => ({ c: COLS - 1 - x.c, d: MAXD - x.d });
  // 나무 후보: 양 진영의 최전방 두 줄(진영 바로 앞 줄 + 가운데 줄). 위쪽 절반만 고르고 점대칭으로 아래쪽에 복사한다.
  const TREE_HALF = ALL_CELLS.filter(x => (depth('B', x.d) === 3) || (x.d === CENTER.d && x.c < CENTER.c));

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
    if (p.race === 'robot') {
      const rb = st.players[p.side].rb;
      atk += rb.atk; hp += rb.hp; for (let i = 0; i < 6; i++) dir[i] += rb.dir[i];
    }
    if (p.abil.includes('charge')) atk += p.moved;
    if (p.abil.includes('army')) { const n = st.pieces.filter(q => q !== p && q.side === p.side && !q.king && q.race === 'chess').length; atk += n; hp += n; }
    if (p.abil.includes('giant')) { const n = st.players[p.side].deaths || 0; atk += n; hp += n; }
    if (inSudden(st)) atk *= st.cfg.suddenAtkMult || 1;
    return { atk, maxHp: hp, hp: hp - p.dmg, rng, dir, mv, link };
  }

  // 서든데스: 이 라운드부터 공격력 배수 + 턴을 마칠 때마다 그 쪽 왕 피해
  const inSudden = st => st.phase === 'play' && st.round >= st.cfg.suddenStart;
  const suddenDamage = st => st.cfg.suddenDmg + Math.max(0, st.round - st.cfg.suddenStart) * st.cfg.suddenInc;
  const upgradeCost = (st, side) => st.players[side].nextUpgradeOne ? 1 : st.cfg.upgradeCost;
  const upgradesLeft = (st, side) => {
    if (!st.cfg.upgradeAction) return 0;
    const pl = st.players[side];
    return 1 + (pl.extraUpgrades || 0) - (pl.usedUpgrades || 0);
  };
  function inRange(st, p, q, pos, e) {
    pos = pos || p; e = e || eff(st, p);
    const dist = hexDist(pos, q);
    if (dist < 1) return false;
    if (CARDS[p.card].line12) { // 죽창맨: 12시 일직선만
      const v = dirVec(p.side, 0);
      if (q.c !== pos.c || Math.sign(q.d - pos.d) !== Math.sign(v[1])) return false;
      return dist <= e.rng + e.dir[0];
    }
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
    if (p.abil.includes('deathAp')) { pl.apGift = (pl.apGift || 0) + 1; log(st, `유언: ${sideName(st, p.side)} 다음 턴 행동권 +1`); }
    if (p.abil.includes('deathDraw')) { draw(st, p.side, 1); log(st, '유언: 카드 1장을 뽑음'); }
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
      // 버린 덱(보통 여기 있음)이나 뽑을 덱에서 찾아 뽑을 덱 맨 위로
      for (const pile of [discardOf(pl), pl.deck]) {
        const i = pile.findIndex(x => x.uid === p.cardUid);
        if (i >= 0) { pl.deck.unshift(pile.splice(i, 1)[0]); log(st, `유언: ${CARDS[p.card].name}이(가) 덱 맨 위로`); break; }
      }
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
    else trapCheck(st, p, ev);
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

  // 왕 기본 스탯: 룰 설정값, 영웅에 king 덮어쓰기가 있으면 그 값
  const kingBase = (cfg, heroId) => Object.assign({ atk: cfg.kingAtk, hp: cfg.kingHp, rng: cfg.kingRng }, HEROES[heroId].king || {});

  // ── 게임 생성 ──
  function newGame(opt) {
    const cfg = Object.assign({}, DEFAULT_CFG, opt.cfg || {});
    const seed = (opt.seed >>> 0) || ((Date.now() ^ (Math.random() * 1e9)) >>> 0) || 1;
    const st = {
      v: 1, cfg, seed, rng: seed, seq: 0, phase: 'place', round: 1, first: 'A', active: 'A', turnSide: null,
      pieces: [], nextId: 1, removed: {}, marked: {}, trees: {}, treeMarked: {}, traps: [], log: [], lastEvents: [], lastSide: null,
      winner: null, reason: '', miniDeaths: 0, deadThisTurn: [], kingDead: {}, kingHpAt: {}, turnSecs: 0,
      stats: { played: { A: {}, B: {} }, upgrades: { A: 0, B: 0 }, invests: { A: 0, B: 0 }, manuals: { A: 0, B: 0 }, turns: 0, sudden: { A: 0, B: 0 } },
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
        discard: [], shuffles: 0, mastery: {}, masterN: 0, cardUpgrades: {}, rb: { atk: 0, hp: 0, dir: [0, 0, 0, 0, 0, 0] },
        deaths: 0, undeadDeaths: 0, placeSpent: 0,
      };
      addPiece(st, side, 'king', CENTER.c, side === 'A' ? MAXD : 0, {
        king: true, race: 'kingRace' in hero ? hero.kingRace : hero.race === 'undead' ? null : hero.race, ...kingBase(cfg, heroId), mv: 0,
      });
    }
    plantTrees(st, Math.max(0, Math.min(TREE_HALF.length, Math.floor((cfg.treeCount || 0) / 2))));
    if (cfg.shrinkStart <= 1) markRing(st, MAXRING);
    log(st, `게임 시작 — 선공: ${sideName(st, st.first)}. 초기 배치를 시작합니다.`);
    return st;
  }

  // 나무 n쌍을 무작위로 심는다. 서로 붙지 않고, 두 왕 사이 길이 끊기지 않는 배치만 쓴다.
  function plantTrees(st, n) {
    st.trees = {};
    if (!n) return;
    for (let tries = 0; tries < 300; tries++) {
      const pool = TREE_HALF.slice(), pick = [];
      while (pick.length < n && pool.length) pick.push(pool.splice(Math.floor(rnd(st) * pool.length), 1)[0]);
      const all = pick.concat(pick.map(mirror));
      if (all.some((a, i) => all.some((b, j) => j > i && hexDist(a, b) <= 1))) continue;
      const t = {}; all.forEach(x => (t[key(x.c, x.d)] = true));
      // 연결 확인: A 왕에서 B 왕까지 나무를 피해 갈 수 있어야 한다
      const ka = kingOf(st, 'A'), kb = kingOf(st, 'B'), seen = { [key(ka.c, ka.d)]: 1 }, q = [ka];
      while (q.length) { const f = q.shift(); for (const v of DIRV) { const c = f.c + v[0], d = f.d + v[1], k = key(c, d); if (!inGrid(c, d) || t[k] || seen[k]) continue; seen[k] = 1; q.push({ c, d }); } }
      if (!seen[key(kb.c, kb.d)]) continue;
      st.trees = t; return;
    }
  }

  // ── 턴 흐름 ──
  // 쓴 카드는 버린 덱으로 간다. 뽑을 덱이 비면 버린 덱을 섞어 새 뽑을 덱으로 만든다.
  const discardOf = pl => (pl.discard || (pl.discard = []));
  function reshuffle(st, side) {
    const pl = st.players[side], dis = discardOf(pl);
    if (!dis.length) return false;
    pl.deck = shuffle(st, dis.splice(0));
    pl.shuffles = (pl.shuffles || 0) + 1;
    log(st, `${sideName(st, side)} 버린 덱 ${pl.deck.length}장을 섞어 뽑을 덱으로`);
    return true;
  }
  function draw(st, side, n) {
    const pl = st.players[side];
    for (let i = 0; i < n; i++) {
      if (!pl.deck.length && !reshuffle(st, side)) { log(st, `${sideName(st, side)} 뽑을 카드가 없어 드로우를 건너뜀`); return; }
      const c = pl.deck.shift();
      pl.drawn = (pl.drawn || 0) + 1;
      if (pl.hand.length >= st.cfg.handMax) { discardOf(pl).push(c); log(st, `${sideName(st, side)} 손패가 가득 차 ${CARDS[c.id].name}이(가) 버린 덱으로`); }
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
    pl.ap += pl.apGift || 0; pl.apGift = 0;
    pl.apBonus = 0; pl.invested = 0; pl.usedUpgrades = 0; pl.extraUpgrades = 0; pl.unitsPlayed = 0; pl.smithDrew = false; pl.freeActs = st.cfg.freeActions || 0; pl.cardsPlayed = 0; pl.spellHit = false; pl.powerUsed = false;
    for (const q of st.pieces) if (q.side === side) q.apGot = 0;
    for (const p of st.pieces) if (p.side === side) { p.moved = 0; p.manual = false; }
    st.deadThisTurn = [];
    draw(st, side, base + (HEROES[pl.hero].drawBonus || 0));
    st.turnSecs = base * st.cfg.secPerAp;
    st.stats.turns++;
    log(st, `${st.round}라운드 · ${sideName(st, side)} ${pl.turn}턴 — 행동권 ${pl.ap}`);
  }
  // 축소 예고: 고리 rg는 사라지고, 두 고리 안쪽(rg-2)의 나무는 부서진다(평지가 됨).
  // 왕이 안쪽으로 피할 길이 축소보다 먼저 열리도록 한 고리 앞서 부순다.
  function markRing(st, rg) {
    if (rg < 1) return;
    st.treeMarked = st.treeMarked || {};
    for (const x of ALL_CELLS) {
      const k = key(x.c, x.d), r = ring(x.c, x.d);
      if (r === rg && !st.removed[k]) st.marked[k] = true;
      if (r === rg - 2 && st.trees[k]) st.treeMarked[k] = true;
    }
  }
  function endRound(st, ev) {
    const r = st.round, cfg = st.cfg;
    if (r >= cfg.shrinkStart) {
      const cells = Object.keys(st.marked);
      if (cells.length) {
        for (const k of cells) st.removed[k] = true;
        st.traps = (st.traps || []).filter(t => !st.removed[key(t.c, t.d)]);
        const broken = Object.keys(st.treeMarked || {}).filter(k => st.trees[k]);
        for (const k of broken) delete st.trees[k];
        st.treeMarked = {};
        if (broken.length) { ev.push({ k: 'treebreak', cells: broken }); log(st, `나무 ${broken.length}그루가 부서짐`); }
        st.marked = {};
        ev.push({ k: 'shrink', cells });
        log(st, `맵 축소 — ${cells.length}칸이 사라짐`);
        for (const p of st.pieces.slice()) {
          if (!st.removed[key(p.c, p.d)]) continue;
          // 왕은 즉사하지 않고 가장 가까운 빈칸으로 밀려나며 피해를 입는다
          const spot = p.king && ALL_CELLS.filter(x => !st.removed[key(x.c, x.d)] && !pieceAt(st, x.c, x.d) && !st.trees[key(x.c, x.d)])
            .sort((x, y) => hexDist(p, x) - hexDist(p, y) || ring(x.c, x.d) - ring(y.c, y.d))[0];
          if (spot && cfg.shrinkKingDmg) {
            const from = { c: p.c, d: p.d };
            p.c = spot.c; p.d = spot.d; p.dmg += cfg.shrinkKingDmg;
            ev.push({ k: 'move', pid: p.id, side: p.side, path: [from, { c: p.c, d: p.d }] });
            ev.push({ k: 'sudden', tid: p.id, at: { c: p.c, d: p.d }, dmg: cfg.shrinkKingDmg });
            log(st, `${nameOf(st, p)} 축소에 밀려남 — ${cfg.shrinkKingDmg} 피해`);
            if (eff(st, p).hp <= 0) kill(st, p, ev, 'shrink');
          } else kill(st, p, ev, 'shrink');
        }
        resolveDeaths(st, ev);
      }
    }
    if (r + 1 >= cfg.shrinkStart) { const rg = MAXRING - (r + 1 - cfg.shrinkStart); if (rg > (cfg.shrinkMinRing || 0)) markRing(st, rg); }
    if (r + 1 === cfg.suddenStart) log(st, `다음 라운드부터 서든데스 — 공격력 ×${cfg.suddenAtkMult}, 턴을 마칠 때마다 자기 왕 피해`);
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

  // 뛰어넘는 이동(유령): 기물·나무는 넘지만 벽(solid)은 못 넘는다. 끝 칸은 빈 칸이어야 한다.
  function jumpCells(st, p, max) {
    const out = [], seen = { [key(p.c, p.d)]: 0 };
    let fr = [{ c: p.c, d: p.d }];
    for (let n = 1; n <= max; n++) {
      const nx = [];
      for (const f of fr) for (const v of DIRV) {
        const c = f.c + v[0], d = f.d + v[1], k = key(c, d);
        if (k in seen || !inGrid(c, d) || st.removed[k]) continue;
        const q = pieceAt(st, c, d);
        if (q && q.abil.includes('solid')) continue;
        seen[k] = n; nx.push({ c, d });
        if (!q && valid(st, c, d)) out.push({ c, d, n });
      }
      fr = nx;
    }
    return out;
  }
  // 가시 함정: 적 기물이 그 칸에 들어서면 피해(한 번). 함정은 주인에게만 보인다.
  function trapCheck(st, p, ev) {
    if (!st.traps || !st.traps.length || !st.pieces.includes(p)) return false;
    const i = st.traps.findIndex(t => t.c === p.c && t.d === p.d && t.side !== p.side);
    if (i < 0) return false;
    const t = st.traps.splice(i, 1)[0];
    ev.push({ k: 'trap', at: { c: t.c, d: t.d }, side: t.side });
    hit(st, p, t.dmg, null, ev, { fx: 'spike' });
    log(st, `가시 함정! ${nameOf(st, p)} ${t.dmg} 피해`);
    return true;
  }

  // 걸음 거리: 나무·사라진 칸을 돌아서 target까지 몇 걸음인지(기물은 무시). 자동 이동이 나무 앞에서 멈추지 않게 한다.
  function walkDist(st, target) {
    const dist = { [key(target.c, target.d)]: 0 }, q = [target];
    for (let i = 0; i < q.length; i++) {
      const f = q[i], n = dist[key(f.c, f.d)] + 1;
      for (const v of DIRV) {
        const c = f.c + v[0], d = f.d + v[1], k = key(c, d);
        if (k in dist || !valid(st, c, d)) continue;
        dist[k] = n; q.push({ c, d });
      }
    }
    return x => { const v = dist[key(x.c, x.d)]; return v === undefined ? hexDist(x, target) + 50 : v; };
  }

  // ── 자동 행동 ──
  function autoMove(st, p, ev) {
    const e = eff(st, p), ek = kingOf(st, other(p.side)), cd = CARDS[p.card];
    if (!ek) return;
    const wd = walkDist(st, ek);
    const lim = st.cfg.autoMoveMax == null ? 99 : st.cfg.autoMoveMax;
    let steps = Math.min(e.mv, p.abil.includes('jump') ? lim + 1 : lim);
    const path = [{ c: p.c, d: p.d }];
    if (p.abil.includes('jump')) {
      // 유령: 이동거리 안의 빈 칸 중 상대 왕에 가장 가까운 칸으로 뛰어넘어 간다
      if (steps > 0 && !enemiesInRange(st, p, p).length) {
        let best = null, bd = wd(p), bn = 99;
        for (const x of jumpCells(st, p, steps)) {
          const dd = wd(x);
          if (dd < bd || (best && dd === bd && x.n < bn)) { best = x; bd = dd; bn = x.n; }
        }
        if (best) {
          p.c = best.c; p.d = best.d; p.moved += bn; path.push({ c: p.c, d: p.d });
          ev.push({ k: 'move', pid: p.id, side: p.side, path: path.splice(0, path.length, { c: p.c, d: p.d }) });
          if (trapCheck(st, p, ev)) resolveDeaths(st, ev);
        }
      }
    } else while (steps > 0) {
      if (enemiesInRange(st, p, p).length) break;
      let best = null;
      if (cd.straight) {
        const v = dirVec(p.side, 0), c = p.c + v[0], d = p.d + v[1];
        if (valid(st, c, d) && !pieceAt(st, c, d)) best = { c, d };
      } else {
        // 방향이 정해진 기물(비숍)은 전진만 하므로 거리가 같아도 나아간다
        // 비숍(방향 고정)은 직선 거리 기준으로 전진만 한다
        const dfn = cd.moveDirs ? (x => hexDist(x, ek)) : wd;
        const cur = dfn(p), dirs = cd.moveDirs ? MOVE_TIE.filter(i => cd.moveDirs.includes(i)) : MOVE_TIE;
        let bestD = cd.moveDirs ? cur + 0.5 : cur;
        for (const i of dirs) {
          const v = dirVec(p.side, i), c = p.c + v[0], d = p.d + v[1];
          if (!valid(st, c, d) || pieceAt(st, c, d)) continue;
          const dd = dfn({ c, d });
          if (dd < bestD) { best = { c, d }; bestD = dd; }
        }
      }
      if (!best) break;
      p.c = best.c; p.d = best.d; p.moved++; steps--;
      path.push({ c: p.c, d: p.d });
      if (st.traps && st.traps.some(t => t.c === p.c && t.d === p.d && t.side !== p.side)) {
        ev.push({ k: 'move', pid: p.id, side: p.side, path: path.splice(0, path.length, { c: p.c, d: p.d }) });
        trapCheck(st, p, ev); resolveDeaths(st, ev);
        if (!st.pieces.includes(p)) return;
      }
    }
    if (path.length > 1) ev.push({ k: 'move', pid: p.id, side: p.side, path });
  }
  function attack(st, p, primary, ev, bonus) {
    const e = Object.assign({}, eff(st, p)); e.atk += bonus || 0;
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
    if (!tg.length && !p.king && !p.hold) { autoMove(st, p, ev); if (!st.pieces.includes(p)) return; tg = sortTargets(st, p, enemiesInRange(st, p, p), p); }
    if (tg.length && eff(st, p).atk > 0) attack(st, p, tg[0], ev);
  }
  function autoPhase(st, side, ev) {
    // 1단계: 모든 기물이 먼저 이동한다. 2단계: 그다음 모든 기물이 공격한다(체스 연결이 공격 전에 갖춰진다)
    const order = st.pieces.filter(p => p.side === side).sort(procCmp(side));
    for (const p of order) {
      if (!st.pieces.includes(p) || p.abil.includes('noAct') || p.king || p.hold) continue;
      if (p.blocked) { p.blocked = false; log(st, `${nameOf(st, p)} 길이 막혀 이동하지 않음`); continue; }
      if (!enemiesInRange(st, p, p).length) autoMove(st, p, ev);
      if (st.kingDead.A || st.kingDead.B) return;
    }
    for (const p of order) {
      if (!st.pieces.includes(p) || p.abil.includes('noAct')) continue;
      const tg = sortTargets(st, p, enemiesInRange(st, p, p), p);
      if (tg.length && eff(st, p).atk > 0) attack(st, p, tg[0], ev);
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
    if (inSudden(st) && !st.kingDead.A && !st.kingDead.B) {
      const k = kingOf(st, side), dmg = suddenDamage(st);
      if (k) {
        dealDamage(st, k, dmg); ev.push({ k: 'sudden', tid: k.id, at: { c: k.c, d: k.d }, dmg });
        st.stats.sudden[side] = (st.stats.sudden[side] || 0) + dmg;
        log(st, `서든데스 — ${sideName(st, side)} 왕 ${dmg} 피해`);
        resolveDeaths(st, ev);
      }
    }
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
    if (p.abil.includes('jump')) return jumpCells(st, p, max);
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
  const placementRows = (st, side) => st.cfg.placeRows || 1;
  function unitCells(st, side, initialPlacement = false) {
    const rows = initialPlacement ? placementRows(st, side) : 3;
    return ALL_CELLS.filter(x => valid(st, x.c, x.d) && !pieceAt(st, x.c, x.d) && depth(side, x.d) < rows);
  }

  // 손패 카드 한 장의 대상 정보(UI 하이라이트용)
  // 빈 칸(나무·축소·기물·내 함정 없는 칸)
  const emptyCells = (st, side) => ALL_CELLS.filter(x => valid(st, x.c, x.d) && !pieceAt(st, x.c, x.d) && !(st.traps || []).some(t => t.side === side && t.c === x.c && t.d === x.d));
  const isEmptyFor = (st, side, x) => x && emptyCells(st, side).some(y => y.c === x.c && y.d === x.d);
  // '선언' 대상 고르기: 배치 칸(at) 기준 후보. 기물(pids) 또는 칸(cells)
  function pickCands(st, side, id, at) {
    const pk = CARDS[id].pick, near = (q, r) => at && hexDist(q, at) <= r && !(q.c === at.c && q.d === at.d);
    const out = { pids: [], cells: [] };
    if (pk === 'ally') out.pids = st.pieces.filter(p => p.side === side && !p.king && !p.abil.includes('noAct')).map(p => p.id);
    if (pk === 'adjRobot') out.pids = st.pieces.filter(p => p.side === side && !p.king && p.race === 'robot' && near(p, 1)).map(p => p.id);
    if (pk === 'enemy2') out.pids = st.pieces.filter(p => p.side !== side && !p.king && near(p, 2)).map(p => p.id);
    if (pk === 'enemy3') out.pids = st.pieces.filter(p => p.side !== side && !p.king && near(p, 3)).map(p => p.id);
    if (pk === 'adjCell') out.cells = DIRV.map(v => ({ c: at.c + v[0], d: at.d + v[1] })).filter(x => valid(st, x.c, x.d) && !pieceAt(st, x.c, x.d));
    return out;
  }
  function targetsFor(st, side, uid) {
    const pl = st.players[side], card = pl.hand.find(x => x.uid === uid);
    if (!card) return null;
    const cd = CARDS[card.id];
    const own = st.pieces.filter(p => p.side === side), en = st.pieces.filter(p => p.side !== side);
    if (cd.type === 'unit') return { kind: 'cell', cells: unitCells(st, side), ally: !!cd.pick, pick: cd.pick || null };
    switch (cd.target) {
      case 'ownChess': return { kind: 'piece', pids: own.filter(p => !p.king && p.race === 'chess').map(p => p.id) };
      case 'ownNonKing': return { kind: 'piece', pids: own.filter(p => !p.king).map(p => p.id) };
      case 'enemyNonKing': return { kind: 'piece', pids: en.filter(p => !p.king).map(p => p.id) };
      case 'enemyUnitDir': return { kind: 'pieceDir', pids: en.filter(p => !p.king).map(p => p.id) };
      case 'anyPieceExhaust': return { kind: 'pieceEx', pids: st.pieces.map(p => p.id) };
      case 'dir': return { kind: 'dir' };
      case 'anyCell': return { kind: 'anyCell' };
      case 'cells2': return { kind: 'cells2', cells: emptyCells(st, side) };
      case 'emptyCell': return { kind: 'emptyCell', cells: emptyCells(st, side) };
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
        const rows = placementRows(st, side);
        if (!valid(st, a.c, a.d) || pieceAt(st, a.c, a.d) || depth(side, a.d) >= rows) return `뒤 ${rows}줄의 빈 칸에만 배치할 수 있습니다`;
        pl.deck.splice(idx, 1); discardOf(pl).push(card);
        pl.placeSpent += cd.cost;
        createUnit(st, side, card.id, a.c, a.d, ev, 0, card.uid, null);
        resolveDeaths(st, ev);
        return null;
      }
      if (a.t === 'placeDone') {
        log(st, `${sideName(st, side)} 초기 배치 완료`);
        if (side === st.first) st.active = other(side);
        else {
          st.phase = 'mulligan';
          for (const s of [st.first, other(st.first)]) draw(st, s, cfg.handStart + (s === st.first ? 0 : (cfg.secondExtraDraw || 0)));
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
      if (out.length) shuffle(st, pl.deck); // 바꾼 카드는 뽑을 덱에 섞어 넣는다
      log(st, `${sideName(st, side)} 멀리건 ${out.length}장 교체`);
      if (side === st.first) st.active = other(side);
      else {
        st.phase = 'play';
        if (cfg.secondCoin) {
          // 후공 보상: 멀리건이 끝난 뒤 받으므로 멀리건으로 바꿀 수 없다
          st.players[side].hand.push({ uid: side + 'coin', id: 'coin' });
          log(st, `${sideName(st, side)} 후공 보상으로 동전을 받음`);
        }
        startTurn(st, st.first);
      }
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
      case 'power': {
        const H = HEROES[pl.hero];
        if (H.power !== 'chain') return '영웅 능력이 없습니다';
        if (pl.powerUsed) return '영웅 능력은 턴당 1번입니다';
        if (pl.ap < 1) return '행동권이 부족합니다';
        const p = pieceById(st, a.pid);
        if (!p || p.side !== side || p.king) return '왕이 아닌 아군 기물을 고르세요';
        const n = Math.min(st.cfg.chainMax || 3, pl.cardsPlayed || 0);
        if (n < 1) return '이번 턴에 손에서 쓴 카드가 없습니다';
        pl.ap -= 1; pl.powerUsed = true;
        log(st, `${sideName(st, side)} 연쇄 개조 — ${nameOf(st, p)} ${n}회 강화`);
        for (let i = 0; i < n && st.pieces.includes(p); i++) upgradeUnit(st, p, { atk: 1, hp: 1 }, ev);
        return null;
      }
      case 'hold': {
        const p = pieceById(st, a.pid);
        if (!p || p.side !== side || p.king) return '왕이 아닌 내 기물을 고르세요';
        p.hold = !p.hold;
        log(st, `${nameOf(st, p)} ${p.hold ? '제자리 지키기(자동 이동 안 함)' : '제자리 지키기 해제'}`);
        return null;
      }
      case 'end': endTurn(st, side, ev); return null;
    }
    return '알 수 없는 액션';
  }

  function createUnit(st, side, id, c, d, ev, N, uid, a) {
    const p = addPiece(st, side, id, c, d);
    p.cardUid = uid || null;
    const upgrades = st.players[side].cardUpgrades?.[uid];
    if (upgrades) {
      p.atk += upgrades.atk;
      p.hp += upgrades.hp;
      p.dir = upgrades.dir.slice();
    }
    ev.push({ k: 'deploy', pid: p.id, side, at: { c, d } });
    log(st, `${sideName(st, side)} ${CARDS[id].name} 배치`);
    trapCheck(st, p, ev);
    if (st.phase === 'place') return;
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
    if (dep === 'pawnTok') { const cell = (a && a.tc && valid(st, a.tc.c, a.tc.d) && !pieceAt(st, a.tc.c, a.tc.d) && hexDist(a.tc, p) === 1 && a.tc) || firstEmptyAdj(st, p); if (cell) { summon(st, side, 'pawntok', cell.c, cell.d, ev); log(st, '선언: 통통 폰 소환'); } }
    if (dep === 'spanner') {
      const rs = st.pieces.filter(q => q.side === side && q !== p && q.race === 'robot' && !q.king && hexDist(q, p) === 1);
      if (rs.length) {
        const r = (a && a.pid != null && rs.find(q => q.id === a.pid)) || rs.find(q => q.abil.includes('linkShare')) || rs[Math.floor(rnd(st) * rs.length)];
        st.players[side].ap += 1;
        log(st, '선언: 인접 로봇 강화, 행동권 +1');
        upgradeUnit(st, r, { atk: 1, hp: 1 }, ev);
      }
    }
    if (dep === 'magnet') {
      const t = (a && a.pid != null && pieceById(st, a.pid)) || sortTargets(st, p, st.pieces.filter(q => q.side !== side && !q.king && hexDist(q, p) <= 3), p)[0];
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
          trapCheck(st, t, ev);
        }
      }
    }
    if (dep === 'pawnAp' && linkCount(st, p) > 0) { st.players[side].ap += 1; log(st, '선언: 아군 체스와 이어져 행동권 +1'); }
    if (dep === 'draw1') { draw(st, side, 1); log(st, '선언: 카드 1장을 뽑음'); }
    if (dep === 'block') {
      const t = (a && a.pid != null && pieceById(st, a.pid)) || st.pieces.filter(q => q.side !== side && !q.king && hexDist(q, p) <= 2).sort((x, y) => eff(st, y).atk - eff(st, x).atk)[0];
      if (t) { t.blocked = true; log(st, `선언: ${nameOf(st, t)}의 다음 자동 이동을 막음`); }
    }
    if (dep === 'apUp') { st.players[side].ap += 1; log(st, '선언: 행동권 +1'); }
    if (dep === 'heal2') {
      for (const q of st.pieces) if (q.side === side && q !== p && hexDist(q, p) === 1 && q.dmg > 0) { q.dmg = Math.max(0, q.dmg - 2); }
      log(st, '선언: 인접한 아군 체력 2 회복');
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
      if (cd.pick && (a.pid != null || a.tc)) { const pc = pickCands(st, side, card.id, a); if (a.tc ? !pc.cells.some(x => x.c === a.tc.c && x.d === a.tc.d) : !pc.pids.includes(a.pid)) return '고를 수 없는 대상입니다'; }
    } else {
      switch (cd.target) {
        case 'ownChess': tgt = pieceById(st, a.pid); if (!tgt || tgt.side !== side || tgt.king || tgt.race !== 'chess') return '아군 체스 기물을 고르세요'; if (!kingOf(st, side)) return '왕이 없습니다'; break;
        case 'ownNonKing': tgt = pieceById(st, a.pid); if (!tgt || tgt.side !== side || tgt.king) return '왕이 아닌 아군 기물을 고르세요'; break;
        case 'enemyNonKing': tgt = pieceById(st, a.pid); if (!tgt || tgt.side !== en || tgt.king) return '왕이 아닌 적 기물을 고르세요'; break;
        case 'enemyUnitDir': tgt = pieceById(st, a.pid); if (!tgt || tgt.side !== en || tgt.king) return '왕이 아닌 적 기물을 고르세요'; if (!(a.dir >= 0 && a.dir < 6)) return '방향을 고르세요'; break;
        case 'anyPieceExhaust': {
          tgt = pieceById(st, a.pid); if (!tgt) return '기물을 고르세요';
          const rest = pl.hand.filter(x => x.uid !== card.uid);
          if (rest.length) { exIdx = pl.hand.findIndex(x => x.uid === a.ex && x.uid !== card.uid); if (exIdx < 0) return '함께 소멸시킬 손패 한 장을 고르세요'; }
          break;
        }
        case 'dir': if (!(a.dir >= 0 && a.dir < 6)) return '방향을 고르세요'; if (!kingOf(st, side)) return '왕이 없습니다'; break;
        case 'anyCell': if (!inGrid(a.c, a.d) || st.removed[key(a.c, a.d)]) return '보드 위의 칸을 고르세요'; break;
        case 'emptyCell': if (!isEmptyFor(st, side, a)) return '빈 칸을 고르세요'; break;
        case 'cells2': {
          if (!Array.isArray(a.cells) || a.cells.length !== 2) return '이어진 빈 칸 두 곳을 고르세요';
          const [x, y] = a.cells;
          if (!isEmptyFor(st, side, x) || !isEmptyFor(st, side, y)) return '빈 칸에만 세울 수 있습니다';
          if (hexDist(x, y) !== 1) return '두 칸이 서로 이어져야 합니다';
          break;
        }
      }
    }
    // ── 여기서부터 상태 변경 ──
    pl.ap -= cost;
    pl.hand.splice(hi, 1);
    const N = (pl.mastery[card.uid] || 0) + 1;
    if (cd.mastery) pl.mastery[card.uid] = N;
    st.stats.played[side][card.id] = (st.stats.played[side][card.id] || 0) + 1;
    let exhaust = !!cd.exhaust;
    if (card.id !== 'coin') pl.cardsPlayed = (pl.cardsPlayed || 0) + 1;
    const evBefore = ev.length, enemyIds = new Set(st.pieces.filter(q => q.side !== side).map(q => q.id));
    if (cd.type === 'unit') { pl.unitsPlayed = (pl.unitsPlayed || 0) + 1; createUnit(st, side, card.id, a.c, a.d, ev, N, card.uid, a); }
    else {
      log(st, `${sideName(st, side)} ${cd.name} 사용`);
      switch (card.id) {
        case 'castling': {
          const k = kingOf(st, side), kc = { c: k.c, d: k.d };
          k.c = tgt.c; k.d = tgt.d; tgt.c = kc.c; tgt.d = kc.d;
          ev.push({ k: 'move', pid: k.id, side, path: [kc, { c: k.c, d: k.d }] });
          ev.push({ k: 'move', pid: tgt.id, side, path: [{ c: k.c, d: k.d }, kc] });
          trapCheck(st, k, ev); trapCheck(st, tgt, ev);
          break;
        }
        case 'masterup':
          pl.masterN = N;
          if (st.cfg.upgradeAction) { pl.extraUpgrades = (pl.extraUpgrades || 0) + 1; pl.nextUpgradeOne = true; }
          log(st, `이후 강화마다 무작위 수치 +1을 ${N}회 더 적용`);
          break;
        case 'emergency': case 'boost':
          for (let i = 0; i < (cd.upTimes || 1) && st.pieces.includes(tgt); i++) upgradeUnit(st, tgt, cd.up, ev);
          if (cd.draw) draw(st, side, cd.draw);
          break;
        case 'supply': draw(st, side, 1); break;
        case 'halt': tgt.blocked = true; log(st, `${nameOf(st, tgt)}의 다음 자동 이동을 막음`); break;
        case 'again': {
          const dc = discardOf(pl);
          for (let i = dc.length - 1; i >= 0; i--) if (dc[i].id !== 'again') { const c = dc.splice(i, 1)[0]; pl.hand.push(c); log(st, `${CARDS[c.id].name}을(를) 손으로 가져옴`); break; }
          break;
        }
        case 'recover': if (pl.spellHit) { pl.ap += 1; log(st, '주문으로 피해를 줬으므로 행동권 +1'); } else log(st, '조건 미충족(행동권 없음)'); break;
        case 'save': {
          const n = pl.ap; if (n > 0) { pl.ap = 0; pl.invested += n; pl.apBonus = pl.invested + 1; st.stats.invests[side] += n; }
          log(st, n > 0 ? `행동권 ${n}을(를) 넘김 → 다음 턴 +${pl.apBonus}` : '넘길 행동권이 없음');
          break;
        }
        case 'mass': {
          const pool = st.pieces.filter(q => q.side === side && !q.king);
          for (let i = 0; i < (cd.upCount || 3) && pool.length; i++) upgradeUnit(st, pool.splice(Math.floor(rnd(st) * pool.length), 1)[0], cd.up, ev);
          break;
        }
        case 'harvest': {
          kill(st, tgt, ev, 'harvest');
          const k = kingOf(st, side);
          if (k) { k.atk++; k.hp++; k.rng++; log(st, '왕의 공격력·체력·사거리 +1'); }
          draw(st, side, 1); pl.ap += 1;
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
            if (st.traps.some(t => t.c === c && t.d === d && t.side !== tgt.side)) break; // 함정을 밟으면 멈춘다
          }
          if (path.length > 1) ev.push({ k: 'move', pid: tgt.id, side: tgt.side, path, fx: 'push' });
          trapCheck(st, tgt, ev);
          log(st, `${nameOf(st, tgt)}을(를) ${DIR_NAMES[a.dir]} 방향으로 ${path.length - 1}칸 밀어냄`);
          break;
        }
        case 'bone': {
          hit(st, tgt, cd.dmg || 3, null, ev, { fx: 'spell' });
          if (exIdx >= 0) {
            const exIdxNow = pl.hand.findIndex(x => x.uid === a.ex);
            const exCard = pl.hand.splice(exIdxNow, 1)[0];
            if (exCard.id !== 'coin') pl.exhausted.push(exCard); // 동전은 1회용이라 소멸 더미에도 남지 않음
            log(st, `${CARDS[exCard.id].name} 소멸`);
          }
          exhaust = true;
          break;
        }
        case 'quake': {
          for (const q of st.pieces.slice()) if (!q.king) hit(st, q, cd.dmg || 1, null, ev, { fx: 'spell' });
          break;
        }
        case 'fireball': {
          const r = N - 1, at = { c: a.c, d: a.d };
          ev.push({ k: 'blast', at, r });
          for (const q of st.pieces.slice()) if (q.side !== side && hexDist(q, at) <= r) hit(st, q, cd.dmg || 1, null, ev, { fx: 'spell' });
          log(st, `반경 ${r}칸 폭발 (N=${N})`);
          break;
        }
        case 'whirl': {
          const at = { c: a.c, d: a.d };
          ev.push({ k: 'blast', at, r: 1, fx: 'whirl' });
          for (const q of st.pieces.slice()) if (q.side !== side && hexDist(q, at) <= 1) hit(st, q, cd.dmg || 2, null, ev, { fx: 'spell' });
          break;
        }
        case 'sweep': {
          for (const q of st.pieces.slice()) if (q.side !== side && q.token) hit(st, q, cd.dmg || 2, null, ev, { fx: 'spell' });
          break;
        }
        case 'coin': pl.ap += 1; log(st, '이번 턴 행동권 +1'); break;
        case 'rally': draw(st, side, 1); if (pl.unitsPlayed > 0) { pl.ap += 1; log(st, '카드 1장, 이번 턴에 기물을 내서 행동권 +1'); } else log(st, '카드 1장을 뽑음'); break;
        case 'recruit': draw(st, side, 2); log(st, '카드 2장을 뽑음'); break;
        case 'warband': { let n = 0; for (const q of st.pieces) if (q.side === side && !q.king) { q.atk += 1; q.hp += 1; n++; } log(st, `아군 기물 ${n}기 공격력 +1, 최대 체력 +1`); break; }
        case 'wallup': for (const x of a.cells) summon(st, side, 'walltok', x.c, x.d, ev); break;
        case 'spike': st.traps.push({ side, c: a.c, d: a.d, dmg: cd.dmg || 3 }); break; // 위치는 기록·이벤트에 남기지 않는다
      }
    }
    if (cd.type === 'spell' && ev.slice(evBefore).some(e => e.k === 'atk' && e.dmg > 0 && enemyIds.has(e.tid))) pl.spellHit = true;
    if (card.id === 'coin') { /* 1회용: 덱으로 돌아가지 않고 사라진다 */ }
    else if (exhaust) { pl.exhausted.push(card); log(st, `${cd.name} 소멸`); } else discardOf(pl).push(card);
    resolveDeaths(st, ev);
    checkOver(st);
    return null;
  }

  function doManual(st, side, pl, a, ev) {
    const p = pieceById(st, a.pid);
    if (!p || p.side !== side) return '내 기물을 고르세요';
    if (p.abil.includes('noAct')) return '이 기물은 행동할 수 없습니다';
    if (st.cfg.manualOncePerPiece && p.manual) return '이 기물은 이번 턴에 이미 행동했습니다';
    const free = (pl.freeActs || 0) > 0, acost = free ? 0 : st.cfg.actionCost;
    if (pl.ap < acost) return '행동권이 부족합니다';
    let dest = null;
    if (a.to) { dest = reachable(st, p).find(x => x.c === a.to.c && x.d === a.to.d); if (!dest) return '갈 수 없는 칸입니다'; }
    let tgt = null;
    if (a.tid != null) {
      tgt = pieceById(st, a.tid);
      if (!tgt || tgt.side === side) return '적 기물을 고르세요';
      if (!attackablesFrom(st, p, dest || { c: p.c, d: p.d, n: 0 }).includes(tgt.id)) return '사거리 밖입니다';
    }
    if (!dest && !tgt) return '이동할 칸이나 공격 대상을 고르세요';
    pl.ap -= acost; if (free) pl.freeActs--; p.manual = true; st.stats.manuals[side]++;
    if (dest) {
      const from = { c: p.c, d: p.d };
      p.c = dest.c; p.d = dest.d; p.moved += dest.n;
      ev.push({ k: 'move', pid: p.id, side, path: [from, { c: p.c, d: p.d }] });
      log(st, `${nameOf(st, p)} 행동: ${dest.n}칸 이동`);
      if (trapCheck(st, p, ev)) resolveDeaths(st, ev);
    }
    if (tgt && st.pieces.includes(p)) attack(st, p, tgt, ev, st.cfg.manualAtkBonus || 0);
    checkOver(st);
    return null;
  }

  function applyUpgradeTo(obj, stat, amt, dir) { if (stat === 'rng') obj.dir[dir] += amt; else obj[stat] += amt; }
  function applyUpgrade(st, p, stat, dir) {
    const pl = st.players[p.side];
    if (p.abil.includes('linkShare') && st.cfg.linkbotFuture) {
      applyUpgradeTo(pl.rb, stat, 1, dir);
      return;
    }
    if (p.cardUid) {
      const upgrades = pl.cardUpgrades ||= {};
      const saved = upgrades[p.cardUid] ||= { atk: 0, hp: 0, dir: [0, 0, 0, 0, 0, 0] };
      applyUpgradeTo(saved, stat, 1, dir);
    }
    applyUpgradeTo(p, stat, 1, dir);
    if (p.abil.includes('linkShare')) {
      for (const q of st.pieces) {
        if (q !== p && q.side === p.side && q.race === 'robot' && (!st.cfg.linkShareRange || hexDist(p, q) <= st.cfg.linkShareRange)) applyUpgradeTo(q, stat, 1, dir);
      }
    }
  }
  const STAT_KO = { atk: '공격력', hp: '최대 체력', rng: '사거리' };
  // 강화(카드 효과): 기물 하나를 영구히 키운다. 링크봇 공유·숙련 보너스·강화 시너지 기물이 모두 여기서 터진다.
  // gain = { atk, hp, rng } (rng는 모든 방향 사거리 +1)
  function upgradeUnit(st, p, gain, ev) {
    const pl = st.players[p.side], reps = p.abil.includes('upTwice') ? 2 : 1, parts = [];
    for (let r = 0; r < reps; r++) {
      const g = Object.assign({ atk: 0, hp: 0, rng: 0 }, gain);
      if (p.abil.includes('upHeavy')) { g.atk++; g.hp++; }
      for (let i = 0; i < g.atk; i++) applyUpgrade(st, p, 'atk');
      for (let i = 0; i < g.hp; i++) applyUpgrade(st, p, 'hp');
      for (let i = 0; i < g.rng; i++) for (let d = 0; d < 6; d++) applyUpgrade(st, p, 'rng', d);
      const t = [];
      if (g.atk) t.push('공격력 +' + g.atk);
      if (g.hp) t.push('최대 체력 +' + g.hp);
      if (g.rng) t.push('사거리 +' + g.rng);
      for (let i = 0; i < (pl.masterN || 0); i++) {
        const stat = ['atk', 'hp', 'rng'][Math.floor(rnd(st) * 3)], dir = stat === 'rng' ? Math.floor(rnd(st) * 6) : null;
        applyUpgrade(st, p, stat, dir);
        t.push('숙련 ' + STAT_KO[stat] + (dir === null ? '' : '(' + DIR_NAMES[dir] + ')') + ' +1');
      }
      parts.push(t.join(', '));
      if (p.abil.includes('upAp') && st.active === p.side && (p.apGot || 0) < 2) { p.apGot = (p.apGot || 0) + 1; pl.ap += 1; t.push('행동권 +1'); parts[parts.length - 1] = t.join(', '); }
    }
    st.stats.upgrades[p.side]++;
    let txt = `${nameOf(st, p)} 강화: ${parts.join(' / 한 번 더: ')}`;
    if (p.abil.includes('linkShare')) txt += st.cfg.linkShareRange ? ` → ${st.cfg.linkShareRange}칸 안의 로봇에 공유` : ' → 모든 로봇에 공유';
    log(st, txt);
    ev.push({ k: 'upgrade', pid: p.id, at: { c: p.c, d: p.d } });
    if (!pl.smithDrew && st.pieces.some(q => q.side === p.side && q.abil.includes('upDraw'))) {
      pl.smithDrew = true; draw(st, p.side, 1); log(st, '떠돌이 대장장이: 카드 1장을 뽑음');
    }
  }
  function doUpgrade(st, side, pl, a, ev) {
    if (!st.cfg.upgradeAction) return '강화는 강화 카드로만 할 수 있습니다';
    const p = pieceById(st, a.pid);
    if (!p || p.side !== side) return '내 기물을 고르세요';
    if (upgradesLeft(st, side) <= 0) return '이번 턴에 강화 횟수를 모두 썼습니다';
    const range = a.stat === 'rng';
    if (a.stat != null && a.stat !== 'both' && !range) return '공격력·최대 체력 또는 사거리 강화를 고르세요';
    if (range && pl.masterN <= 0) return '숙련된 강화!를 사용하면 사거리를 강화할 수 있습니다';
    if (range && (!Number.isInteger(a.dir) || a.dir < 0 || a.dir >= 6)) return '사거리를 늘릴 방향을 고르세요';
    const uc = upgradeCost(st, side);
    if (pl.ap < uc) return '행동권이 부족합니다';
    pl.ap -= uc;
    pl.usedUpgrades = (pl.usedUpgrades || 0) + 1;
    pl.nextUpgradeOne = false;
    st.stats.upgrades[side]++;
    let txt = `${nameOf(st, p)} 강화: `;
    if (range) {
      applyUpgrade(st, p, 'rng', a.dir);
      txt += `사거리(${DIR_NAMES[a.dir]}) +1`;
    } else {
      const hpUp = st.cfg.upgradeHp || 1;
      applyUpgrade(st, p, 'atk');
      for (let i = 0; i < hpUp; i++) applyUpgrade(st, p, 'hp');
      txt += `공격력 +1, 최대 체력 +${hpUp}`;
    }
    const bonuses = [];
    for (let i = 0; i < pl.masterN; i++) {
      const stat = ['atk', 'hp', 'rng'][Math.floor(rnd(st) * 3)];
      const dir = stat === 'rng' ? Math.floor(rnd(st) * 6) : null;
      applyUpgrade(st, p, stat, dir);
      bonuses.push(STAT_KO[stat] + (dir === null ? '' : '(' + DIR_NAMES[dir] + ')') + ' +1');
    }
    if (bonuses.length) txt += ', 숙련 보너스 ' + bonuses.join(' · ');
    if (p.abil.includes('linkShare')) txt += st.cfg.linkShareRange ? ` → ${st.cfg.linkShareRange}칸 안의 로봇에 공유` : ' → 모든 로봇에 공유';
    log(st, txt);
    ev.push({ k: 'upgrade', pid: p.id, at: { c: p.c, d: p.d } });
    resolveDeaths(st, ev);
    return null;
  }

  // 턴 종료 미리보기: 같은 정산 코드를 복제본에 돌린다.
  // viewer를 주면 그 쪽이 모르는 상대 함정은 빼고 계산한다(미리보기로 함정이 드러나지 않게).
  function preview(st, side, viewer) {
    if (st.phase !== 'play') return [];
    const s = clone(st); s.log = [];
    if (viewer) s.traps = (s.traps || []).filter(t => t.side === viewer);
    const ev = [];
    try { autoPhase(s, side, ev); } catch (e) { return []; }
    return ev;
  }

  const ENGINE = {
    CARDS, HEROES, DEFAULT_CFG, DIR_NAMES, DIRV, ALL_CELLS, CENTER, MAXRING, COLS, MAXD,
    DECK_RULES: DATA.DECK_RULES, poolFor: DATA.poolFor, deckLimit: DATA.deckLimit, validateDeck: DATA.validateDeck,
    other, key, inGrid, valid, dirVec, hexDist, depth, ring, sectors,
    newGame, apply, check, preview, eff, inRange, enemiesInRange, reachable, attackablesFrom,
    _endRound: endRound, upgradeUnit, pickCands, targetsFor, kingBase, unitCells, placementRows, cardCost, upgradeCost, upgradesLeft, inSudden, suddenDamage, pieceAt, pieceById, kingOf, nameOf, heroName, sideName, clone, linkCount, manualMoveRange,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = ENGINE;
  else root.CC = ENGINE;
})(typeof window !== 'undefined' ? window : globalThis);
