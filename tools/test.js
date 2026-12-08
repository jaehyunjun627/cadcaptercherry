#!/usr/bin/env node
/* 카드 효과 회귀 테스트 — node tools/test.js */
const CC = require('../js/engine.js');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) pass++; else { fail++; console.log('  ✗ ' + name); } }

// 왕만 남긴 빈 판. A 차례, A 행동권 9.
function blank(heroA = 'chessking', heroB = 'engineer') {
  const st = CC.newGame({ heroA, heroB, seed: 7, first: 'A' });
  st.phase = 'play'; st.active = 'A'; st.turnSide = 'A';
  for (const s of ['A', 'B']) { st.players[s].hand = []; st.players[s].turn = 3; st.players[s].ap = 9; }
  st.pieces = st.pieces.filter(p => p.king);
  st.trees = {}; st.traps = [];
  return st;
}
function put(st, side, id, c, d) {
  const cd = CC.CARDS[id];
  const p = { id: st.nextId++, card: id, side, c, d, atk: cd.atk, hp: cd.hp, rng: cd.rng, mv: cd.mv, dir: [0, 0, 0, 0, 0, 0], dmg: 0, race: cd.race || null, abil: (cd.abil || []).slice(), token: !!cd.token, king: false, moved: 0, manual: false };
  st.pieces.push(p); return p;
}
function give(st, side, id) { const uid = 'T' + (st.nextId++); st.players[side].hand.push({ uid, id }); return uid; }
function endB(st) { st.active = 'B'; st.turnSide = 'B'; return CC.apply(st, 'B', { t: 'end' }); }
function endA(st) { st.first = 'A'; st.active = 'A'; return CC.apply(st, 'A', { t: 'end' }); }
const alive = (st, p) => st.pieces.includes(p);
const hpOf = (st, p) => CC.eff(st, p).hp;

// ── 덱 규칙 ──
{
  ok(CC.validateDeck('chessking', CC.HEROES.chessking.deck) === null, '추천 덱은 유효');
  ok(!CC.validateDeck('chessking', ['gust', 'gust', 'pawn', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'queen', 'bone']), '주문 2장·기물 3장은 허용');
  ok(!!CC.validateDeck('chessking', ['gust', 'gust', 'gust', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'queen', 'bone']), '주문 3장은 거부');
  ok(!!CC.validateDeck('chessking', ['pawn', 'pawn', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'queen', 'bone', 'gust']), '기물 4장은 거부');
  ok(!!CC.validateDeck('chessking', ['queen', 'queen', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'wall', 'bone', 'gust']), '영웅 전용 카드 2장은 거부');
  ok(!CC.validateDeck('engineer', ['spearman', 'spearman', 'spearman', 'wallup', 'wallup', 'spike', 'linkbot', 'masterup', 'laserbot', 'laserbot', 'smashbot', 'bone']), '중립 카드는 모든 영웅이 사용');
  ok(!!CC.validateDeck('acrobat', ['linkbot', 'skeleton', 'skeleton', 'summoner', 'summoner', 'summoner', 'ghoul', 'ghoul', 'giant', 'bone', 'quake', 'gust']), '링크봇은 기술자 전용');
  ok(!CC.CARDS.merge && !CC.CARDS.mergebot, '합체 프로토콜 삭제');
  ok(!!CC.validateDeck('chessking', ['linkbot', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'wall', 'queen', 'queen', 'bone', 'gust']), '다른 종족 기물은 거부');
  ok(!!CC.validateDeck('engineer', ['harvest', 'linkbot', 'linkbot', 'smashbot', 'smashbot', 'laserbot', 'laserbot', 'vroombot', 'vroombot', 'cannon', 'cannon', 'gust']), '다른 영웅 전용 카드는 거부');
  ok(!!CC.validateDeck('chessking', ['pawn']), '장수 부족은 거부');
  const bad = ['gust', 'gust', 'gust', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'queen', 'bone'];
  const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', decks: { A: bad } });
  ok(st.players.A.deck.length === 12 && st.players.A.deck.filter(x => x.id === 'gust').length <= 2, '잘못된 덱은 추천 덱으로 대체');
}
// ── 체스 ──
{
  const st = blank();
  const pawn = put(st, 'A', 'pawn', 2, 10); put(st, 'A', 'knight', 2, 12);
  ok(CC.eff(st, pawn).maxHp === 4, '연결 보너스 1');
  put(st, 'A', 'banner', 1, 9);
  ok(CC.eff(st, pawn).maxHp === 7, '펄럭 기수 인접 시 연결 보너스 2배');
}
{
  const st = blank();
  const g = put(st, 'A', 'guard', 2, 12), k = CC.kingOf(st, 'A');
  put(st, 'B', 'laserbot', 3, 11);
  endB(st);
  ok(g.dmg === 3 && k.dmg === 0, '철통 근위병이 왕 대신 공격받음');
}
{
  const st = blank();
  const b = put(st, 'A', 'bishop', 3, 11);
  const r = endA(st), mv = r.ev.find(e => e.k === 'move' && e.pid === b.id);
  ok(mv && mv.path.slice(1).every((x, i) => Math.abs(x.c - mv.path[i].c) === 1 && mv.path[i].d - x.d === 1), '비숍은 사선(2시·10시)으로만 전진');
  const st2 = blank();
  const b2 = put(st2, 'A', 'bishop', 3, 11); const w = put(st2, 'B', 'wall', 3, 9);
  ok(!CC.inRange(st2, b2, w), '비숍은 정면 적을 공격하지 않음');
  const w2 = put(st2, 'B', 'wall', 4, 10);
  ok(CC.inRange(st2, b2, w2), '비숍은 사선 적을 공격');
}
{
  const st = blank();
  const r = put(st, 'A', 'rook', 3, 11); const w = put(st, 'B', 'wall', 3, 5);
  endA(st);
  ok(r.c === 3 && r.d === 7 && w.dmg === 5, '룩은 직진하다 막히면 멈추고 공격');
}
{
  const st = blank();
  const pawn = put(st, 'A', 'pawn', 3, 11);
  const uid = give(st, 'A', 'herald');
  const res = CC.apply(st, 'A', { t: 'play', uid, c: 1, d: 13, pid: pawn.id });
  ok(res.ok && pawn.d === 9, '슝슝 전령 선언: 아군 즉시 행동');
}
{
  const st = blank();
  const uid = give(st, 'A', 'trumpeter');
  CC.apply(st, 'A', { t: 'play', uid, c: 2, d: 12 });
  ok(st.pieces.some(p => p.card === 'pawntok' && p.side === 'A' && p.token), '뿌뿌 나팔수 선언: 폰 토큰');
}
// ── 로봇 ──
{
  const st = blank('engineer', 'chessking');
  const l = put(st, 'A', 'laserbot', 3, 9), sh = put(st, 'A', 'shieldbot', 3, 11);
  put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(l.dmg === 0 && sh.dmg === 2, '방패봇이 인접 로봇 대신 피해');
}
{
  const st = blank('engineer', 'chessking');
  put(st, 'A', 'spinbot', 3, 9);
  const ws = [put(st, 'B', 'wall', 3, 7), put(st, 'B', 'wall', 2, 8), put(st, 'B', 'wall', 4, 10)];
  endA(st);
  ok(ws.every(w => w.dmg === CC.CARDS.spinbot.atk), '빙글빙글봇은 인접 적 모두 공격');
}
{
  const st = blank('engineer', 'chessking');
  const bb = put(st, 'A', 'boombot', 3, 9); bb.hp = 1; const w = put(st, 'A', 'wall', 2, 10); const pw = put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(pw.dmg === 2 && w.dmg === 2, '쾅쾅봇 유언: 인접 모든 칸 2 피해');
}
{
  const st = blank('engineer', 'chessking');
  const sc = put(st, 'A', 'scrapbot', 3, 9); sc.hp = 1; const lb = put(st, 'A', 'laserbot', 5, 11);
  put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(!alive(st, sc) && lb.atk === CC.CARDS.laserbot.atk + sc.atk && lb.hp === CC.CARDS.laserbot.hp + 1, '고철봇 유언: 아군 로봇에 공·체');
}
{
  const st = blank('engineer', 'chessking');
  put(st, 'A', 'laserbot', 3, 11);
  const uid = give(st, 'A', 'spanner');
  const before = (p => p.atk + p.hp + p.dir.reduce((a, b) => a + b, 0))(st.pieces.find(p => p.card === 'laserbot'));
  CC.apply(st, 'A', { t: 'play', uid, c: 2, d: 12 });
  const lb = st.pieces.find(p => p.card === 'laserbot');
  ok(lb.atk + lb.hp + lb.dir.reduce((a, b) => a + b, 0) === before + 1, '스패너봇 선언: 인접 로봇 스탯 +1');
}
{
  const st2 = blank('engineer', 'chessking');
  const w2 = put(st2, 'B', 'wall', 1, 9);
  const uid2 = give(st2, 'A', 'magnet');
  CC.apply(st2, 'A', { t: 'play', uid: uid2, c: 1, d: 13 });
  ok(CC.hexDist(w2, { c: 1, d: 13 }) === 1, '자석봇 선언: 사거리 안 적을 1칸 끌어옴');
}
{
  const st = blank('engineer', 'chessking');
  const cn = put(st, 'A', 'cannon', 3, 11);
  endA(st);
  ok(cn.c === 3 && cn.d === 11, '대포봇은 이동하지 않음');
}
// ── 언데드 ──
{
  const st = blank('acrobat', 'chessking');
  const rat = put(st, 'A', 'rat', 3, 9); rat.hp = 1; const pw = put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(!alive(st, rat) && pw.atk === 1, '콜록 쥐 유언: 죽인 적 공격력 -1');
}
{
  const st = blank('acrobat', 'chessking');
  put(st, 'A', 'tomb', 2, 10); const sk = put(st, 'A', 'skeleton', 3, 9); sk.hp = 1; put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(st.pieces.filter(p => p.card === 'minisk' && p.side === 'A').length >= 1, '으스스 무덤: 인접 아군 사망 시 꼬마 해골');
}
{
  // 토큰 상한에서 무덤 소환 → 상한 초과 소멸 → 다시 무덤… 무한 반복이 없어야 한다
  const st = blank('acrobat', 'chessking'); st.cfg.tokenCap = 0;
  put(st, 'A', 'tomb', 2, 10); const sk = put(st, 'A', 'skeleton', 3, 9); sk.hp = 1; put(st, 'B', 'pawn', 3, 7);
  const r = endB(st);
  ok(r.ok && !alive(st, sk) && !st.pieces.some(p => p.card === 'minisk'), '무덤 + 토큰 상한: 무한 반복 없이 소멸');
  ok(st.miniDeaths === 0, '상한 초과 소멸은 꼬마 해골 사망으로 세지 않음');
}
{
  const st = blank('acrobat', 'chessking');
  const v = put(st, 'A', 'vampire', 3, 9); put(st, 'B', 'laserbot', 3, 7);
  endA(st);
  ok(v.atk === 4 + 3, '쪽쪽 뱀파이어: 처치한 적 공격력 흡수');
}
{
  const st = blank('acrobat', 'chessking');
  const uid = give(st, 'A', 'ghost');
  st.players.A.deck.push({ uid, id: 'dummy' }); st.players.A.deck.pop();
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 11 });
  const gh = st.pieces.find(p => p.card === 'ghost');
  ok(st.players.A.deck[st.players.A.deck.length - 1].uid === uid, '유령 카드는 사용 후 덱 맨 아래');
  gh.dmg = gh.hp - 1; gh.c = 3; gh.d = 9; put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(!alive(st, gh) && (st.players.A.deck[0].uid === uid || st.players.A.hand.some(x => x.uid === uid)), '유령 유언: 덱 맨 위로(다음 드로우로 손에 옴)');
}
{
  const st = blank('acrobat', 'chessking');
  const gh = put(st, 'A', 'ghost', 3, 11);
  put(st, 'A', 'wall', 3, 9); put(st, 'A', 'wall', 2, 10); put(st, 'A', 'wall', 4, 10);
  endA(st);
  ok(CC.hexDist(gh, { c: 3, d: 11 }) === 2, '유령은 기물을 뛰어넘어 이동');
}
{
  const st = blank('acrobat', 'chessking');
  put(st, 'A', 'bonemage', 1, 13); const sk = put(st, 'A', 'skeleton', 3, 9);
  const uid = give(st, 'A', 'bone'); give(st, 'A', 'gust');
  CC.apply(st, 'A', { t: 'play', uid, pid: sk.id, ex: st.players.A.hand[1].uid });
  ok(!alive(st, sk), '테스트 준비: 아군 사망');
  endA(st);
  ok(st.pieces.some(p => p.card === 'minisk' && p.side === 'A' && p.c === 3 && p.d === 9), '뼈다귀 마법사: 죽은 자리에 꼬마 해골');
}
{
  const st = blank('acrobat', 'chessking');
  st.players.A.deaths = 3;
  const uid = give(st, 'A', 'digger');
  CC.apply(st, 'A', { t: 'play', uid, c: 2, d: 12 });
  ok(st.pieces.find(p => p.card === 'digger').atk === 5, '삽질 묘지기 선언: 죽은 아군 수만큼 공격력');
}
// ── 범용 주문 ──
{
  const st = blank();
  const a = put(st, 'B', 'wall', 3, 7), b = put(st, 'B', 'wall', 3, 5), own = put(st, 'A', 'wall', 3, 9);
  const uid = give(st, 'A', 'fireball');
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 7 });
  ok(a.dmg === 1 && b.dmg === 0, '파이어볼 N=1은 한 칸');
  st.players.A.hand.push(st.players.A.deck.pop());
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 7 });
  ok(a.dmg === 2 && b.dmg === 1 && own.dmg === 0, '파이어볼 N=2는 반경 1, 아군 제외');
}
{
  const st = blank();
  const a = put(st, 'B', 'wall', 3, 7), b = put(st, 'B', 'wall', 3, 5), far = put(st, 'B', 'wall', 3, 3), own = put(st, 'A', 'wall', 3, 9);
  const uid = give(st, 'A', 'whirl');
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 7 });
  ok(a.dmg === 2 && b.dmg === 2 && far.dmg === 0 && own.dmg === 0, '빙글 회오리: 고른 칸과 인접 적 2 피해');
}
{
  const st = blank('chessking', 'acrobat');
  const t = put(st, 'B', 'minisk', 3, 7), n = put(st, 'B', 'wall', 3, 5);
  const uid = give(st, 'A', 'sweep');
  CC.apply(st, 'A', { t: 'play', uid });
  ok(!alive(st, t) && n.dmg === 0, '싹쓸이 청소: 적 토큰만');
}
// ── 무작위 대전에서 오류가 없는지 ──
{
  const BOT = require('../js/bot.js');
  let errs = 0;
  for (let i = 0; i < 200; i++) {
    const hs = Object.keys(CC.HEROES);
    const ha = hs[i % 3], hb = hs[(i + 1) % 3];
    const deck = h => { const pool = CC.poolFor(h); const out = []; const cnt = {}; let g = 0; while (out.length < 12 && g++ < 500) { const id = pool[Math.floor(Math.random() * pool.length)]; const max = CC.CARDS[id].type === 'spell' ? 1 : 2; if ((cnt[id] || 0) < max) { cnt[id] = (cnt[id] || 0) + 1; out.push(id); } } return out; };
    const st = CC.newGame({ heroA: ha, heroB: hb, decks: { A: deck(ha), B: deck(hb) } });
    try { let g = 0; while (st.phase !== 'over' && g++ < 400) BOT.playTurn(st, st.active); if (st.phase !== 'over') errs++; } catch (e) { errs++; if (errs < 3) console.log(e.stack); }
  }
  ok(errs === 0, '무작위 덱 200판 오류 없음');
}
// ── 보드·나무 ──
{
  ok(CC.ALL_CELLS.length === 69, '넓힌 보드 69칸');
  for (let seed = 1; seed <= 40; seed++) {
    const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', seed });
    const ks = Object.keys(st.trees);
    if (ks.length !== 8) { ok(false, '나무 8그루 (seed ' + seed + ')'); break; }
    const sym = ks.every(k => { const [c, d] = k.split(',').map(Number); return st.trees[(CC.COLS - 1 - c) + ',' + (CC.MAXD - d)]; });
    const front = ks.every(k => { const d = +k.split(',')[1]; return CC.depth('A', d) >= 3 && CC.depth('B', d) >= 3; });
    if (!sym || !front) { ok(false, '나무 점대칭·최전방 (seed ' + seed + ')'); break; }
    if (seed === 40) ok(true, '나무 8그루 · 점대칭 · 최전방 두 줄 (40판)');
  }
  const st0 = CC.newGame({ heroA: 'chessking', heroB: 'engineer', seed: 3, cfg: { treeCount: 0 } });
  ok(Object.keys(st0.trees).length === 0, '나무 수 0 설정');
}
{
  // 축소: 고리 R이 사라질 때 R-2 고리의 나무가 부서져 평지가 된다
  const st = blank(); st.cfg.shrinkStart = 2; st.cfg.suddenStart = 99;
  const ka = CC.kingOf(st, 'A'), kb = CC.kingOf(st, 'B'); ka.c = 4; ka.d = 8; kb.c = 3; kb.d = 7;
  st.trees = { '2,6': true, '4,10': true };
  const seen = [];
  for (let r = 1; r <= 4; r++) { endA(st); endB(st); seen.push([!!st.trees['2,6'], !!st.trees['4,10']].join('/')); }
  ok(seen.join(' ') === 'true/true true/true false/true false/false' && !st.removed['4,10'], '축소에 맞춰 나무가 안쪽 고리부터 차례로 부서짐 (' + seen.join(' ') + ')');
}
// ── 중립 카드 ──
{
  const st = blank();
  const sp = put(st, 'A', 'spearman', 4, 12); const f = put(st, 'B', 'wall', 4, 8); const side1 = put(st, 'B', 'wall', 5, 11);
  ok(CC.inRange(st, sp, f) && !CC.inRange(st, sp, side1), '죽창맨: 12시 두 칸만 공격');
  const far = put(st, 'B', 'wall', 4, 6);
  ok(!CC.inRange(st, sp, far), '죽창맨: 세 칸은 닿지 않음');
}
{
  const st = blank();
  const uid = give(st, 'A', 'wallup');
  ok(!CC.apply(st, 'A', { t: 'play', uid, cells: [{ c: 4, d: 8 }, { c: 4, d: 12 }] }).ok, '벽 세우기: 떨어진 두 칸은 거부');
  const r = CC.apply(st, 'A', { t: 'play', uid, cells: [{ c: 4, d: 8 }, { c: 5, d: 9 }] });
  const ws = st.pieces.filter(p => p.card === 'walltok');
  ok(r.ok && ws.length === 2 && ws.every(p => p.side === 'A' && CC.eff(st, p).hp === 6), '벽 세우기: 체력 6 벽 둘');
  // 유령은 벽을 못 넘는다: 벽 두 개 + 나무로 막힌 통로
  const st2 = blank('acrobat', 'chessking');
  const g = put(st2, 'A', 'ghost', 0, 8);
  const reach = CC.reachable(st2, g).length;
  put(st2, 'B', 'walltok', 1, 7); put(st2, 'B', 'walltok', 1, 9); put(st2, 'B', 'walltok', 0, 6); put(st2, 'B', 'walltok', 0, 10);
  st2.pieces.filter(p => p.card === 'walltok').forEach(p => p.abil = ['noAct', 'solid']);
  ok(reach > 0 && CC.reachable(st2, g).length === 0, '스르륵 유령도 벽은 뛰어넘지 못함');
  const st3 = blank('acrobat', 'chessking');
  const g3 = put(st3, 'A', 'ghost', 0, 8);
  put(st3, 'B', 'pawn', 1, 7); put(st3, 'B', 'pawn', 1, 9); put(st3, 'B', 'pawn', 0, 6); put(st3, 'B', 'pawn', 0, 10);
  ok(CC.reachable(st3, g3).length > 0, '유령은 일반 기물은 뛰어넘음');
}
{
  const st = blank('chessking', 'engineer');
  const uid = give(st, 'A', 'spike');
  ok(CC.apply(st, 'A', { t: 'play', uid, c: 4, d: 6 }).ok && st.traps.length === 1, '가시 함정 설치');
  const pv = CC.preview(st, 'B', 'B');
  ok(!pv.some(e => e.k === 'trap'), '상대 미리보기에는 함정이 안 보임');
  const v = put(st, 'B', 'vroombot', 4, 4);
  st.active = 'B'; st.turnSide = 'B';
  const r = CC.apply(st, 'B', { t: 'end' });
  ok(r.ok && r.ev.some(e => e.k === 'trap') && v.dmg === 3 && st.traps.length === 0, '가시 함정: 밟으면 3 피해, 한 번');
}
{
  const st = blank('chessking', 'engineer');
  const uid = give(st, 'A', 'spike');
  CC.apply(st, 'A', { t: 'play', uid, c: 4, d: 6 });
  const sk = put(st, 'B', 'laserbot', 4, 4); sk.hp = 3;
  st.active = 'B'; st.turnSide = 'B';
  const r = CC.apply(st, 'B', { t: 'end' });
  ok(r.ok && !alive(st, sk), '가시 함정으로 죽은 기물은 공격하지 않음');
}

// ── 숙련: 카드 한 장마다 따로 ──
{
  const st = blank('acrobat', 'chessking');
  const u1 = give(st, 'A', 'summoner'), u2 = give(st, 'A', 'summoner');
  const cnt = () => st.pieces.filter(p => p.card === 'minisk').length;
  CC.apply(st, 'A', { t: 'play', uid: u1, c: 2, d: 14 }); const a1 = cnt();
  // 같은 카드(u1)를 다시 손에 넣어 두 번째 사용
  const pl = st.players.A; const back = pl.deck.findIndex(x => x.uid === u1); pl.hand.push(pl.deck.splice(back, 1)[0]);
  CC.apply(st, 'A', { t: 'play', uid: u1, c: 6, d: 14 }); const a2 = cnt() - a1;
  CC.apply(st, 'A', { t: 'play', uid: u2, c: 4, d: 12 }); const a3 = cnt() - a1 - a2;
  ok(a1 === 1 && a2 === 2 && a3 === 1 && pl.mastery[u1] === 2 && pl.mastery[u2] === 1, `소환사 숙련은 카드마다 따로 (1장째 ${a1}, 같은 카드 두 번째 ${a2}, 다른 카드 ${a3})`);
}
// ── 링크봇 공유 강화: 링크봇이 죽어도, 나중에 내는 로봇에도 영구 적용 ──
{
  const st = blank('engineer', 'chessking');
  const lb = put(st, 'A', 'linkbot', 4, 12);
  CC.apply(st, 'A', { t: 'upgrade', pid: lb.id, stat: 'hp' });
  st.pieces = st.pieces.filter(p => p !== lb); // 링크봇 사망
  const u = give(st, 'A', 'laserbot');
  CC.apply(st, 'A', { t: 'play', uid: u, c: 3, d: 13 });
  const lz = st.pieces.find(p => p.card === 'laserbot');
  ok(CC.eff(st, lz).maxHp === CC.CARDS.laserbot.hp + 1, '링크봇 체력 강화: 링크봇이 죽은 뒤 새로 낸 로봇도 체력 +1');
}
// ── 숙련된 강화!: 이번 턴 강화 비용 -1 ──
{
  const st = blank('engineer', 'chessking');
  const r = put(st, 'A', 'laserbot', 4, 12);
  const u = give(st, 'A', 'masterup'); st.players.A.ap = 2;
  CC.apply(st, 'A', { t: 'play', uid: u });
  const ap0 = st.players.A.ap;
  CC.apply(st, 'A', { t: 'upgrade', pid: r.id, stat: 'atk' });
  ok(ap0 === 1 && st.players.A.ap === 1, '숙련된 강화!: 이번 턴 강화 비용 0 (기본 1 - 1)');
  endA(st); st.active = 'A'; st.players.A.ap = 3; st.players.A.upgDisc = 0; // 다음 턴 시작 시 초기화
  ok(CC.upgradeCost(st, 'A') === 1, '다음 턴에는 강화 비용이 돌아옴');
}
// ── 서든데스 ──
{
  const st = blank(); st.round = st.cfg.suddenStart;
  const p = put(st, 'A', 'knight', 4, 12);
  ok(CC.eff(st, p).atk === CC.CARDS.knight.atk * 2, '서든데스: 공격력 2배');
  const ka = CC.kingOf(st, 'A'), kb = CC.kingOf(st, 'B');
  endA(st);
  ok(ka.dmg === st.cfg.suddenDmg && kb.dmg === 0, '서든데스: 턴을 마친 쪽 왕만 피해');
}
{
  const st = blank(); st.cfg.shrinkStart = 2; st.cfg.suddenStart = 99;
  const ka = CC.kingOf(st, 'A'), kb = CC.kingOf(st, 'B'); ka.c = 4; ka.d = 8; kb.c = 4; kb.d = 6;
  for (let r = 1; r <= 8; r++) { endA(st); endB(st); if (st.phase === 'over') break; }
  const left = CC.ALL_CELLS.filter(x => !st.removed[CC.key(x.c, x.d)]).length;
  ok(left === 19, '맵 축소는 2고리(19칸)에서 멈춤 (남은 칸 ' + left + ')');
}

console.log(`\n${pass} 통과 · ${fail} 실패`);
process.exit(fail ? 1 : 0);
