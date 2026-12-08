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
  ok(!!CC.validateDeck('chessking', ['gust', 'gust', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'wall', 'queen', 'bone']), '주문 2장은 거부');
  ok(!!CC.validateDeck('chessking', ['pawn', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'wall', 'queen', 'bone', 'gust']), '기물 3장은 거부');
  ok(!!CC.validateDeck('chessking', ['linkbot', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'wall', 'queen', 'queen', 'bone', 'gust']), '다른 종족 기물은 거부');
  ok(!!CC.validateDeck('engineer', ['harvest', 'linkbot', 'linkbot', 'smashbot', 'smashbot', 'laserbot', 'laserbot', 'vroombot', 'vroombot', 'cannon', 'cannon', 'gust']), '다른 영웅 전용 카드는 거부');
  ok(!!CC.validateDeck('chessking', ['pawn']), '장수 부족은 거부');
  const bad = ['gust', 'gust', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'wall', 'queen', 'bone'];
  const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', decks: { A: bad } });
  ok(st.players.A.deck.length === 12 && st.players.A.deck.filter(x => x.id === 'gust').length <= 1, '잘못된 덱은 추천 덱으로 대체');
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
  ok(ws.every(w => w.dmg === 5), '빙글빙글봇은 인접 적 모두 공격');
}
{
  const st = blank('engineer', 'chessking');
  put(st, 'A', 'boombot', 3, 9); const w = put(st, 'A', 'wall', 2, 10); const pw = put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(pw.dmg === 2 && w.dmg === 2, '쾅쾅봇 유언: 인접 모든 칸 2 피해');
}
{
  const st = blank('engineer', 'chessking');
  const sc = put(st, 'A', 'scrapbot', 3, 9); sc.hp = 1; const lb = put(st, 'A', 'laserbot', 5, 11);
  put(st, 'B', 'pawn', 3, 7);
  endB(st);
  ok(!alive(st, sc) && lb.atk === 4 && lb.hp === 2, '고철봇 유언: 아군 로봇에 공·체');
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
console.log(`\n${pass} 통과 · ${fail} 실패`);
process.exit(fail ? 1 : 0);
