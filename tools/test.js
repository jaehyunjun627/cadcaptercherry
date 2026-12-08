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
  st.cfg.upgradeAction = true; // 기본 강화 행동(옵션 규칙) 테스트용. 새 규칙 테스트에서는 끈다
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
  const deck = CC.HEROES.chessking.deck;
  const replace = (from, to) => deck.map(id => id === from ? to : id);
  for (const [hero, { deck: cards }] of Object.entries(CC.HEROES)) {
    ok(cards.length === 14 && !CC.validateDeck(hero, cards), hero + ' 추천 덱은 뽑기 카드 14장');
    ok(CC.poolFor(hero).includes('spearman') && CC.poolFor(hero).includes('wallup'), hero + ' 중립 카드 사용 가능');
  }
  ok(CC.validateDeck('chessking', replace('save', 'rally'))?.includes('1장까지'), '같은 주문 2장은 거부');
  ok(CC.validateDeck('chessking', replace('trumpeter', 'pawn'))?.includes('2장까지'), '같은 기물 3장은 거부');
  ok(CC.validateDeck('chessking', replace('pawn', 'queen'))?.includes('1장까지'), '같은 영웅 전용 기물 2장은 거부');
  ok(CC.validateDeck('chessking', replace('pawn', 'king'))?.includes('쓸 수 없습니다'), '왕은 고정 슬롯이며 뽑기 카드로 넣을 수 없음');
  ok(CC.validateDeck('chessking', replace('pawn', 'linkbot'))?.includes('쓸 수 없습니다'), '다른 영웅 전용 카드는 거부');
  ok(CC.validateDeck('chessking', replace('pawn', 'smashbot'))?.includes('쓸 수 없습니다'), '다른 종족 기물은 거부');
  ok(!CC.CARDS.merge && !CC.CARDS.mergebot, '합체 프로토콜 삭제');
  ok(!!CC.validateDeck('chessking', deck.slice(0, 12)), '기존 12장 덱은 거부');
  const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', decks: { A: deck.slice(0, 12) } });
  const drawn = st.players.A.deck.map(x => x.id).sort();
  ok(drawn.join() === deck.slice().sort().join() && st.pieces.filter(p => p.side === 'A' && p.king).length === 1, '잘못된 덱은 추천 덱으로 대체하고 왕 1기 자동 배치');
}
// ── 초기 배치: 선언 생략, 첫 정규 사용에 숙련 1 ──
{
  const st = CC.newGame({ heroA: 'acrobat', heroB: 'chessking', seed: 7, first: 'A' });
  const pl = st.players.A;
  const card = pl.deck.find(x => x.id === 'summoner');
  const result = CC.apply(st, 'A', { t: 'place', uid: card.uid, c: 2, d: 16 });
  ok(result.ok && result.ev.some(e => e.k === 'deploy') && !st.pieces.some(p => p.token) &&
    !st.log.some(l => l.t.includes('선언:')) && pl.mastery[card.uid] === undefined && pl.discard.at(-1) === card && !pl.deck.includes(card),
  '초기 소환사는 배치되고 버린 덱으로 가지만 토큰·선언·숙련은 없음');
  st.phase = 'play';
  pl.ap = 2;
  pl.hand.push(pl.discard.pop());
  const play = CC.apply(st, 'A', { t: 'play', uid: card.uid, c: 6, d: 14 });
  ok(play.ok && pl.mastery[card.uid] === 1 && st.pieces.filter(p => p.card === 'minisk').length === 1,
    '초기 배치에 쓴 소환사의 첫 정규 사용은 숙련 1로 선언 발동');
}
// ── 시작 배치: 양쪽 모두 뒤 1줄 ──
for (const first of ['A', 'B']) {
  const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', seed: 7, first });
  const second = CC.other(first);
  const tryPlace = (side, row) => {
    const card = st.players[side].deck.find(c => CC.CARDS[c.id].type === 'unit' && CC.CARDS[c.id].cost <= 2);
    const cell = CC.unitCells(st, side).find(x => CC.depth(side, x.d) === row);
    return CC.apply(st, side, { t: 'place', uid: card.uid, ...cell }).ok;
  };
  ok(!tryPlace(first, 1), '선공은 두 번째 줄에 놓을 수 없음: ' + first);
  CC.apply(st, first, { t: 'placeDone' });
  const highlighted = CC.unitCells(st, second, true);
  ok(highlighted.every(x => CC.depth(second, x.d) === 0) && !tryPlace(second, 1) && tryPlace(second, 0), '후공도 뒤 1줄에만 초기 배치: ' + second);
}
// ── 체스 ──
{
  const st = blank();
  const pawn = put(st, 'A', 'pawn', 2, 10); put(st, 'A', 'knight', 2, 12);
  ok(CC.eff(st, pawn).maxHp === CC.CARDS.pawn.hp + 1, '연결 보너스 1');
  put(st, 'A', 'banner', 1, 9);
  ok(CC.eff(st, pawn).maxHp === CC.CARDS.pawn.hp + 4, '펄럭 기수 인접 시 연결 보너스 2배');
}
{
  const st = blank();
  const g = put(st, 'A', 'guard', 2, 12), k = CC.kingOf(st, 'A');
  put(st, 'B', 'archer', 3, 11);
  endB(st);
  ok(g.dmg === CC.CARDS.archer.atk && k.dmg === 0, '철통 근위병이 왕 대신 공격받음');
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
  st.cfg.autoMoveMax = 9;
  const r = put(st, 'A', 'rook', 3, 11); const w = put(st, 'B', 'wall', 3, 5);
  endA(st);
  ok(r.c === 3 && r.d === 7 && w.dmg === CC.CARDS.rook.atk, '룩은 직진하다 막히면 멈추고 공격');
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
  ok(l.dmg === 0 && sh.dmg === CC.CARDS.pawn.atk, '방패봇이 인접 로봇 대신 피해');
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
  ok(lb.atk + lb.hp + lb.dir.reduce((a, b) => a + b, 0) === before + 2, '스패너봇 선언: 인접 로봇 강화(공 +1·체 +1)');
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
  ok(!alive(st, rat) && pw.atk === Math.max(0, CC.CARDS.pawn.atk - 1), '콜록 쥐 유언: 죽인 적 공격력 -1');
  ok(st.players.A.ap === 4 && !st.players.A.apGift, '콜록 쥐 유언: 내 다음 턴 행동권 +1');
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
  ok(v.atk === CC.CARDS.vampire.atk + CC.CARDS.laserbot.atk, '쪽쪽 뱀파이어: 처치한 적 공격력 흡수');
}
{
  const st = blank('acrobat', 'chessking');
  const uid = give(st, 'A', 'ghost');
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 11 });
  const gh = st.pieces.find(p => p.card === 'ghost');
  ok(st.players.A.discard.at(-1).uid === uid, '유령 카드는 사용 후 버린 덱으로');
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
  ok(st.pieces.find(p => p.card === 'digger').atk === CC.CARDS.digger.atk + 3, '삽질 묘지기 선언: 죽은 아군 수만큼 공격력');
}
// ── 범용 주문 ──
{
  const st = blank();
  const a = put(st, 'B', 'wall', 3, 7), b = put(st, 'B', 'wall', 3, 5), own = put(st, 'A', 'wall', 3, 9);
  const uid = give(st, 'A', 'fireball');
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 7 });
  ok(a.dmg === 1 && b.dmg === 0, '파이어볼 N=1은 한 칸');
  st.players.A.hand.push(st.players.A.discard.pop());
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 7 });
  ok(a.dmg === 2 && b.dmg === 1 && own.dmg === 0, '파이어볼 N=2는 반경 1, 아군 제외');
}
{
  const st = blank();
  const a = put(st, 'B', 'wall', 3, 7), b = put(st, 'B', 'wall', 3, 5), far = put(st, 'B', 'wall', 3, 3), own = put(st, 'A', 'wall', 3, 9);
  const uid = give(st, 'A', 'whirl');
  CC.apply(st, 'A', { t: 'play', uid, c: 3, d: 7 });
  ok(a.dmg === CC.CARDS.whirl.dmg && b.dmg === CC.CARDS.whirl.dmg && far.dmg === 0 && own.dmg === 0, '빙글 회오리: 고른 칸과 인접 적 피해');
}
{
  const st = blank('chessking', 'acrobat');
  const t = put(st, 'B', 'minisk', 3, 7), n = put(st, 'B', 'wall', 3, 5);
  const uid = give(st, 'A', 'sweep');
  CC.apply(st, 'A', { t: 'play', uid });
  ok(!alive(st, t) && n.dmg === 0, '싹쓸이 청소: 적 토큰만');
}
// ── 자동 진군 1칸 · 제자리 지키기 · 행동권 카드 ──
{
  const st = blank();
  const kn = put(st, 'A', 'knight', 3, 13);
  endA(st);
  ok(CC.hexDist(kn, { c: 3, d: 13 }) === 1, '자동 진군은 이동거리와 상관없이 1칸');
  const st2 = blank();
  const k2 = put(st2, 'A', 'knight', 3, 13);
  ok(CC.apply(st2, 'A', { t: 'hold', pid: k2.id }).ok && k2.hold, '제자리 지키기 켜기');
  endA(st2);
  ok(k2.c === 3 && k2.d === 13, '제자리 지키기: 자동 이동 안 함');
  const w = put(st2, 'B', 'wall', 3, 11); st2.active = 'A'; endA(st2);
  ok(w.dmg === CC.CARDS.knight.atk, '제자리 지키기여도 사거리 안의 적은 공격');
  ok(!CC.apply(st2, 'A', { t: 'hold', pid: CC.kingOf(st2, 'A').id }).ok, '왕은 제자리 지키기 대상이 아님');
}
{
  const st = blank(); const pl = st.players.A; pl.ap = 3;
  put(st, 'A', 'knight', 3, 13);
  const u1 = give(st, 'A', 'pawn'); CC.apply(st, 'A', { t: 'play', uid: u1, c: 2, d: 14 });
  ok(pl.ap === 3, '통통 폰: 체스와 이어진 칸이면 행동권 +1(비용 상쇄)');
  const u2 = give(st, 'A', 'pawn'); CC.apply(st, 'A', { t: 'play', uid: u2, c: 7, d: 13 });
  ok(pl.ap === 2, '통통 폰: 떨어진 칸이면 보너스 없음');
  const r = give(st, 'A', 'rally'), before = pl.hand.length;
  CC.apply(st, 'A', { t: 'play', uid: r });
  ok(pl.ap === 2 && pl.hand.length === before, '전열 정비!: 기물을 낸 턴이면 1장 뽑고 행동권 +1');
}
{
  const st = blank('engineer', 'chessking'); const pl = st.players.A; pl.ap = 2;
  put(st, 'A', 'laserbot', 3, 13);
  const u = give(st, 'A', 'spanner'); CC.apply(st, 'A', { t: 'play', uid: u, c: 2, d: 14 });
  ok(pl.ap === 2, '스패너봇: 인접 로봇을 강화하면 행동권 +1');
  const b = give(st, 'A', 'battery'); CC.apply(st, 'A', { t: 'play', uid: b, c: 6, d: 14 });
  ok(pl.ap === 2, '건전지봇: 선언 행동권 +1');
  const bat = st.pieces.find(p => p.card === 'battery'), hn = pl.hand.length;
  bat.dmg = bat.hp - 1; put(st, 'B', 'pawn', 6, 12); endB(st);
  ok(!alive(st, bat) && pl.hand.length >= hn + 1, '건전지봇 유언: 카드 1장');
}
{
  const st = blank('acrobat', 'chessking');
  st.players.A.deaths = 4;
  const g = put(st, 'A', 'giant', 3, 13);
  ok(CC.eff(st, g).atk === CC.CARDS.giant.atk + 4 && CC.eff(st, g).maxHp === CC.CARDS.giant.hp + 4, '왕뼈 거인: 죽은 아군 하나당 +1/+1');
}
{
  const st = blank('engineer', 'chessking');
  const t = put(st, 'B', 'knight', 3, 9);
  const u = give(st, 'A', 'magnet'); CC.apply(st, 'A', { t: 'play', uid: u, c: 3, d: 15 });
  ok(t.d === 11, '자석봇: 3칸 안의 적을 1칸 끌어옴(사거리와 무관)');
}
{
  const st = blank('chessking', 'engineer');
  const a = put(st, 'A', 'knight', 3, 13); a.dmg = 2;
  const u = give(st, 'A', 'medic'); CC.apply(st, 'A', { t: 'play', uid: u, c: 2, d: 14 });
  ok(a.dmg === 0, '돌팔이 의사: 인접 아군 체력 2 회복');
}
{
  ok(CC.validateDeck('wanderer', CC.HEROES.wanderer.deck) === null, '떠돌이 대장 추천 덱 유효');
  const d = CC.HEROES.wanderer.deck.slice(); d[0] = d[1];
  ok(CC.validateDeck('wanderer', d)?.includes('1장까지'), '떠돌이 대장: 같은 카드는 1장까지');
  ok(CC.poolFor('wanderer').includes('vampire') && !CC.poolFor('wanderer').includes('queen'), '떠돌이 대장: 모든 종족 일반 카드, 다른 영웅 전용 제외');
  const st = blank('wanderer', 'chessking'); const pl = st.players.A, n = pl.hand.length;
  const u = give(st, 'A', 'recruit'); pl.deck = [{ uid: 'x1', id: 'pawn' }, { uid: 'x2', id: 'pawn' }];
  CC.apply(st, 'A', { t: 'play', uid: u });
  ok(pl.hand.length === n + 2, '모병!: 카드 2장');
}
// ── 무작위 대전에서 오류가 없는지 ──
{
  const BOT = require('../js/bot.js');
  let errs = 0, invalid = 0;
  for (let i = 0; i < 200; i++) {
    const hs = Object.keys(CC.HEROES);
    const ha = hs[i % 3], hb = hs[(i + 1) % 3];
    const deck = h => { const pool = CC.poolFor(h); const out = []; const cnt = {}; let g = 0; while (out.length < CC.DECK_RULES.drawSize && g++ < 500) { const id = pool[Math.floor(Math.random() * pool.length)]; const max = CC.deckLimit(id, h); if ((cnt[id] || 0) < max) { cnt[id] = (cnt[id] || 0) + 1; out.push(id); } } return out; };
    const dA = deck(ha), dB = deck(hb);
    if (CC.validateDeck(ha, dA) || CC.validateDeck(hb, dB)) invalid++;
    const st = CC.newGame({ heroA: ha, heroB: hb, decks: { A: dA, B: dB } });
    try { let g = 0; while (st.phase !== 'over' && g++ < 400) BOT.playTurn(st, st.active); if (st.phase !== 'over') errs++; } catch (e) { errs++; if (errs < 3) console.log(e.stack); }
  }
  ok(invalid === 0, '무작위 덱 200판이 모두 규칙에 맞음 (추천 덱으로 대체되지 않음)');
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
  ok(r.ok && ws.length === 2 && ws.every(p => p.side === 'A' && CC.eff(st, p).hp === CC.CARDS.walltok.hp), '벽 세우기: 벽 둘');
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
  ok(r.ok && r.ev.some(e => e.k === 'trap') && v.dmg === CC.CARDS.spike.dmg && st.traps.length === 0, '가시 함정: 밟으면 피해, 한 번');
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
  const pl = st.players.A; const back = pl.discard.findIndex(x => x.uid === u1); pl.hand.push(pl.discard.splice(back, 1)[0]);
  CC.apply(st, 'A', { t: 'play', uid: u1, c: 6, d: 14 }); const a2 = cnt() - a1;
  CC.apply(st, 'A', { t: 'play', uid: u2, c: 4, d: 12 }); const a3 = cnt() - a1 - a2;
  ok(a1 === 1 && a2 === 2 && a3 === 1 && pl.mastery[u1] === 2 && pl.mastery[u2] === 1, `소환사 숙련은 카드마다 따로 (1장째 ${a1}, 같은 카드 두 번째 ${a2}, 다른 카드 ${a3})`);
}
// ── 링크봇 공유 강화: 링크봇이 죽어도, 나중에 내는 로봇에도 영구 적용 ──
{
  const st = blank('engineer', 'chessking');
  st.cfg.linkbotFuture = true; st.cfg.linkShareRange = 0; // 옵션: 나중 로봇까지 공유
  const lb = put(st, 'A', 'linkbot', 4, 12);
  CC.apply(st, 'A', { t: 'upgrade', pid: lb.id });
  st.pieces = st.pieces.filter(p => p !== lb); // 링크봇 사망
  const u = give(st, 'A', 'laserbot');
  CC.apply(st, 'A', { t: 'play', uid: u, c: 3, d: 13 });
  const lz = st.pieces.find(p => p.card === 'laserbot');
  ok(CC.eff(st, lz).maxHp === CC.CARDS.laserbot.hp + 2 && CC.eff(st, lz).atk === CC.CARDS.laserbot.atk + 1, '링크봇 사망 후 새 로봇에도 공격력 +1·최대 체력 +2');
}
// ── 일반 강화: 카드 사본별로 저장되고 다음 턴 다시 사용 가능 ──
{
  const st = blank('engineer', 'chessking');
  const uid = give(st, 'A', 'laserbot'), otherUid = give(st, 'A', 'laserbot');
  const pl = st.players.A;
  const deploy = (card, c) => CC.apply(st, 'A', { t: 'play', uid: card, c, d: 14 });
  deploy(uid, 2);
  const first = st.pieces.find(p => p.cardUid === uid);
  first.dmg = 1;
  ok(!CC.apply(st, 'A', { t: 'upgrade', pid: first.id, stat: 'rng', dir: 0 }).ok, '일반 강화는 사거리 선택 불가');
  ok(CC.apply(st, 'A', { t: 'upgrade', pid: first.id }).ok &&
    first.atk === 3 && first.hp === 4 && first.dmg === 1 && first.mv === 1 && first.dir.every(n => n === 0),
  '한 번의 강화로 공격력 +1·최대 체력 +2, 기존 피해·이동·사거리 유지');
  ok(!CC.apply(st, 'A', { t: 'upgrade', pid: first.id }).ok, '두 번째 기본 강화는 같은 턴에 거부');
  endA(st); endB(st);
  ok(CC.upgradesLeft(st, 'A') === 1, '새 턴에 기본 강화 횟수 복구');
  st.pieces = st.pieces.filter(p => p !== first);
  const i = pl.discard.findIndex(c => c.uid === uid);
  if (i >= 0) pl.hand.push(pl.discard.splice(i, 1)[0]);
  deploy(uid, 2); deploy(otherUid, 6);
  const replayed = st.pieces.find(p => p.cardUid === uid), other = st.pieces.find(p => p.cardUid === otherUid);
  ok(replayed?.atk === 3 && replayed.hp === 4 && other?.atk === 2 && other.hp === 2, '같은 UID에만 강화가 남음');
}
// ── 숙련된 강화!: 추가 사용 횟수, 고정 비용, 해금, 독립 숙련 보너스 ──
{
  const st = blank('engineer', 'chessking');
  const p = put(st, 'A', 'laserbot', 4, 12);
  const pl = st.players.A;
  const uid = give(st, 'A', 'masterup');
  st.cfg.upgradeCost = 2;
  const upgrade = options => CC.apply(st, 'A', { t: 'upgrade', pid: p.id, ...options });
  const total = () => p.atk + p.hp + p.dir.reduce((sum, n) => sum + n, 0);
  upgrade();
  pl.mastery[uid] = 1; // 두 번째 사용에 해당하는 N
  CC.apply(st, 'A', { t: 'play', uid });
  ok(CC.upgradesLeft(st, 'A') === 1 && CC.upgradeCost(st, 'A') === 1, '주문이 이번 턴 강화 1회와 비용 1을 부여');
  const ap = pl.ap, before = total(), rng = st.rng;
  ok(!upgrade({ stat: 'rng', dir: 1.5 }).ok && pl.ap === ap && st.rng === rng, '잘못된 사거리 입력은 강화와 난수를 소비하지 않음');
  ok(upgrade({ stat: 'rng', dir: 0 }).ok && p.dir[0] >= 1 && total() === before + 3 &&
    pl.ap === ap - 1 && CC.upgradeCost(st, 'A') === 2 && !upgrade().ok,
  '사거리 +1과 N회 보너스, 비용 1은 한 번만 소비');
  endA(st); endB(st);
  ok(pl.masterN === 2 && CC.upgradesLeft(st, 'A') === 1 && upgrade({ stat: 'rng', dir: 0 }).ok,
    '숙련 보너스와 사거리 해금은 다음 턴에도 유지');
}
{
  const st = blank('engineer', 'chessking');
  st.cfg.upgradeCost = 0;
  const p = put(st, 'A', 'laserbot', 4, 12);
  const uid = give(st, 'A', 'masterup');
  CC.apply(st, 'A', { t: 'play', uid });
  endA(st); endB(st);
  ok(CC.upgradesLeft(st, 'A') === 1 && CC.upgradeCost(st, 'A') === 1, '추가 횟수는 만료되지만 미사용 비용 1은 다음 강화까지 남음');
  CC.apply(st, 'A', { t: 'upgrade', pid: p.id });
  ok(CC.upgradeCost(st, 'A') === 0, '고정 비용을 한 번 소비한 뒤 설정 비용으로 복귀');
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

// ── 영웅 기물: 직접 강화와 턴 종료 자동 공격 ──
for (const hero of Object.keys(CC.HEROES)) {
  const st = blank(hero, 'chessking');
  const king = CC.kingOf(st, 'A');
  king.c = 4; king.d = 8;
  const enemy = put(st, 'B', 'wall', 4, 6);
  st.players.A.ap = 1;
  const upgrade = CC.apply(st, 'A', { t: 'upgrade', pid: king.id });
  const baseHp = (CC.HEROES[hero].king || {}).hp || 20;
  ok(upgrade.ok && king.atk === 4 && king.hp === baseHp + 2 && st.players.A.ap === 0, hero + ' 왕 직접 강화');
  const preview = CC.preview(st, 'A');
  const end = endA(st);
  ok(preview.some(e => e.k === 'atk' && e.pid === king.id && e.tid === enemy.id) &&
    end.ok && enemy.dmg === 4 && king.c === 4 && king.d === 8,
  hero + ' 왕이 행동권 없이 턴 종료에 제자리 공격');
}
for (const linkbotFuture of [true, false]) {
  const st = blank('engineer', 'chessking');
  st.cfg.linkbotFuture = linkbotFuture;
  const link = put(st, 'A', 'linkbot', 4, 12);
  const king = CC.kingOf(st, 'A'), enemyKing = CC.kingOf(st, 'B');
  const upgrade = CC.apply(st, 'A', { t: 'upgrade', pid: link.id });
  ok(upgrade.ok && king.race !== 'robot' && CC.eff(st, king).atk === 3 &&
    CC.eff(st, king).maxHp === 20 && CC.eff(st, enemyKing).maxHp === 20,
  '기술자의 왕은 로봇이 아니라 링크봇 공유 강화를 받지 않음 (향후 로봇 공유 ' + linkbotFuture + ')');
}

// ── 봇: 기물·투자보다 강화 조합을 먼저 실행 ──
{
  const bot = require('../js/bot.js');
  const st = blank('engineer', 'chessking');
  const pl = st.players.A;
  const robot = put(st, 'A', 'laserbot', 4, 12);
  const link = put(st, 'A', 'linkbot', 2, 12);
  const spell = give(st, 'A', 'masterup');
  give(st, 'A', 'vroombot');
  pl.ap = 3;
  const first = bot.nextAction(st, 'A');
  ok(first.t === 'upgrade' && first.pid === link.id && CC.apply(st, 'A', first).ok, '봇은 링크봇을 먼저 강화');
  st.pieces = st.pieces.filter(p => p !== link);
  const second = bot.nextAction(st, 'A');
  ok(second.t === 'play' && second.uid === spell && CC.apply(st, 'A', second).ok, '링크봇이 없으면 강화할 행동권을 남기고 숙련 주문 사용');
  const third = bot.nextAction(st, 'A');
  ok(third.t === 'upgrade' && third.pid === robot.id && CC.apply(st, 'A', third).ok, '봇은 숙련 주문 직후 다른 아군을 강화');
  ok(bot.nextAction(st, 'A').t !== 'upgrade', '봇은 강화 횟수를 다 쓴 뒤 시도하지 않음');

  const lowAp = blank('engineer', 'chessking');
  lowAp.players.A.ap = 2;
  give(lowAp, 'A', 'masterup');
  const linkUid = give(lowAp, 'A', 'linkbot');
  const deploy = bot.nextAction(lowAp, 'A');
  ok(deploy.t === 'play' && deploy.uid === linkUid && CC.apply(lowAp, 'A', deploy).ok, '봇은 손에 든 링크봇을 먼저 배치');
}

// ── 후공 동전 ──
{
  const toPlay = st => { for (const s of [st.first, CC.other(st.first)]) CC.apply(st, s, { t: 'placeDone' }); for (const s of [st.first, CC.other(st.first)]) CC.apply(st, s, { t: 'mulligan', idxs: [] }); };
  for (const first of ['A', 'B']) {
    const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', seed: 9, first });
    const second = CC.other(first);
    toPlay(st);
    const coinOf = s => st.players[s].hand.filter(x => x.id === 'coin');
    ok(st.phase === 'play' && coinOf(second).length === 1 && coinOf(first).length === 0, '후공만 멀리건 뒤 동전 1장을 받음: 후공 ' + second);
  }
  const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', seed: 9, first: 'A' });
  CC.apply(st, 'A', { t: 'placeDone' }); CC.apply(st, 'B', { t: 'placeDone' });
  CC.apply(st, 'A', { t: 'mulligan', idxs: [] });
  ok(!st.players.B.hand.some(x => x.id === 'coin'), '멀리건 단계에는 동전이 손패에 없음(바꿀 수 없음)');
  CC.apply(st, 'B', { t: 'mulligan', idxs: [] });
  CC.apply(st, 'A', { t: 'end' });
  const pl = st.players.B, coin = pl.hand.find(x => x.id === 'coin'), ap = pl.ap;
  const r = CC.apply(st, 'B', { t: 'play', uid: coin.uid });
  ok(r.ok && pl.ap === ap + 1 && !pl.hand.some(x => x.id === 'coin') && !pl.deck.some(x => x.id === 'coin') && !pl.exhausted.some(x => x.id === 'coin'),
    '동전: 행동권 +1 후 덱·소멸 더미에 남지 않고 사라짐');
  const off = CC.newGame({ heroA: 'chessking', heroB: 'engineer', seed: 9, first: 'A', cfg: { secondCoin: false } });
  toPlay(off);
  ok(!off.players.B.hand.some(x => x.id === 'coin'), '룰 설정으로 동전을 끌 수 있음');
  ok(!CC.poolFor('chessking').includes('coin') && !!CC.validateDeck('chessking', CC.HEROES.chessking.deck.map((id, i) => i ? id : 'coin')), '동전은 덱에 넣을 수 없음');
  // 봇: 행동권이 1 모자란 기물이 있으면 동전을 쓴다
  const bot = require('../js/bot.js');
  const b = blank('chessking', 'engineer');
  b.players.A.ap = 1; give(b, 'A', 'rook'); const cu = 'Acoin'; b.players.A.hand.push({ uid: cu, id: 'coin' });
  const a = bot.nextAction(b, 'A');
  ok(a.t === 'play' && a.uid === cu, '봇은 행동권이 1 모자랄 때 동전을 씀');
}

// ── 왕 기본 스탯 · 후공 추가 손패 ──
{
  for (const hero of Object.keys(CC.HEROES)) {
    const st = CC.newGame({ heroA: hero, heroB: hero === 'engineer' ? 'acrobat' : 'engineer', seed: 3 });
    const k = CC.kingOf(st, 'A'), e = CC.eff(st, k);
    const hp = (CC.HEROES[hero].king || {}).hp || 20;
    ok(e.atk === 3 && e.maxHp === hp && e.rng === 1, hero + ' 왕 기본 공 3 · 체 ' + hp + ' · 사 1');
  }
  const save = CC.HEROES.engineer.king;
  CC.HEROES.engineer.king = { atk: 2, rng: 2 };
  const ov = CC.newGame({ heroA: 'engineer', heroB: 'chessking', seed: 3 });
  const ek = CC.kingOf(ov, 'A'), ck = CC.kingOf(ov, 'B');
  ok(ek.atk === 2 && ek.rng === 2 && ek.hp === 20 && ck.atk === 3 && ck.rng === 1, '영웅별 왕 스탯 덮어쓰기(기술자 2/20/2)');
  if (save) CC.HEROES.engineer.king = save; else delete CC.HEROES.engineer.king;
  for (const first of ['A', 'B']) {
    const st = CC.newGame({ heroA: 'chessking', heroB: 'engineer', seed: 5, first });
    for (const s of [first, CC.other(first)]) CC.apply(st, s, { t: 'placeDone' });
    const n = st.players[CC.other(first)].hand.length, m = st.players[first].hand.length;
    ok(m === st.cfg.handStart && n === st.cfg.handStart + 1, '후공은 시작 손패 1장 더 (선공 ' + m + ', 후공 ' + n + ')');
  }
}
// ── 강화 적용 범위 확인 ──
{
  // 일반 로봇 강화는 그 기물(그 카드 사본)만. 다른 로봇·왕은 그대로
  const st = blank('engineer', 'chessking');
  const a = put(st, 'A', 'laserbot', 2, 12), b = put(st, 'A', 'shieldbot', 6, 12), k = CC.kingOf(st, 'A');
  CC.apply(st, 'A', { t: 'upgrade', pid: a.id });
  ok(CC.eff(st, a).atk === CC.CARDS.laserbot.atk + 1 && CC.eff(st, b).atk === CC.CARDS.shieldbot.atk && CC.eff(st, k).atk === 3, '일반 로봇 강화는 그 기물만 (다른 로봇·왕 영향 없음)');
  // 링크봇 강화는 필드의 모든 로봇 + 나중 로봇. 기술자 왕(로봇 아님)·중립 벽·상대 왕은 제외
  const s2 = blank('engineer', 'chessking');
  const l = put(s2, 'A', 'linkbot', 4, 12), r1 = put(s2, 'A', 'laserbot', 5, 13), r2 = put(s2, 'A', 'shieldbot', 8, 12), wall = put(s2, 'A', 'walltok', 4, 10);
  CC.apply(s2, 'A', { t: 'upgrade', pid: l.id });
  const u = give(s2, 'A', 'cannon'); s2.players.A.ap = 9; CC.apply(s2, 'A', { t: 'play', uid: u, c: 3, d: 13 });
  const later = s2.pieces.find(p => p.card === 'cannon'), ek = CC.kingOf(s2, 'A');
  const at = p => CC.eff(s2, p).atk - CC.CARDS[p.card].atk;
  ok(at(l) === 1 && at(r1) === 1 && at(r2) === 1 && at(later) === 0 && CC.eff(s2, ek).atk === 3 && CC.eff(s2, ek).maxHp === 20 &&
    CC.eff(s2, wall).atk === 0 && CC.eff(s2, CC.kingOf(s2, 'B')).atk === 3, '링크봇 강화: 필드의 모든 로봇만 (나중 로봇·기술자 왕·벽·상대 왕 제외)');
}

// ── 버린 덱 · 다시 섞기 ──
{
  const st = blank('chessking', 'engineer');
  const pl = st.players.A;
  const u = give(st, 'A', 'gust'), w = put(st, 'B', 'wall', 4, 6);
  CC.apply(st, 'A', { t: 'play', uid: u, pid: w.id, dir: 0 });
  ok(pl.discard.some(x => x.uid === u) && !pl.deck.some(x => x.uid === u), '쓴 카드는 버린 덱으로 (뽑을 덱에 안 섞임)');
  // 뽑을 덱을 비우고 턴을 넘기면 버린 덱을 섞어 다시 뽑는다
  pl.discard.push(...pl.deck.splice(0)); const total = pl.discard.length;
  endA(st); st.active = 'B'; CC.apply(st, 'B', { t: 'end' });
  ok(pl.shuffles === 1 && pl.discard.length === 0 && pl.hand.length === 3 && pl.deck.length === total - 3,
    '뽑을 덱이 비면 버린 덱을 섞어 뽑음 (섞은 횟수 ' + pl.shuffles + ', 손패 ' + pl.hand.length + ')');
  // 둘 다 비면 드로우를 건너뜀
  pl.deck = []; pl.discard = []; const h = pl.hand.length;
  endA(st); st.active = 'B'; CC.apply(st, 'B', { t: 'end' });
  ok(pl.hand.length === h && pl.shuffles === 1, '뽑을 덱·버린 덱이 모두 비면 드로우 없음');
  // 손패가 가득 차면 뽑은 카드는 버린 덱으로
  const s2 = blank('chessking', 'engineer'); const p2 = s2.players.A;
  for (let i = 0; i < s2.cfg.handMax; i++) give(s2, 'A', 'pawn');
  const top = p2.deck[0];
  endA(s2); s2.active = 'B'; CC.apply(s2, 'B', { t: 'end' });
  ok(p2.hand.length === s2.cfg.handMax && p2.discard.includes(top), '손패가 가득 차면 뽑은 카드는 버린 덱으로');
  // 카드는 어디에도 사라지지 않는다(손패 + 뽑을 덱 + 버린 덱 + 소멸 = 14, 판 끝까지 봇 대전)
  const BOT = require('../js/bot.js');
  const g = CC.newGame({ heroA: 'acrobat', heroB: 'engineer', seed: 11 });
  let bad = 0, n = 0;
  while (g.phase !== 'over' && n++ < 400) { BOT.playTurn(g, g.active); for (const s of ['A', 'B']) { const q = g.players[s]; const c = q.hand.filter(x => x.id !== 'coin').length + q.deck.length + q.discard.length + q.exhausted.length; if (c !== CC.DECK_RULES.drawSize) bad++; } }
  ok(bad === 0 && (g.players.A.shuffles + g.players.B.shuffles) > 0, '봇 대전 한 판 동안 카드 수 보존, 다시 섞기 발생');
}

// ── 축소: 왕은 즉사하지 않고 밀려나며 피해 ──
{
  const st = blank('chessking', 'engineer');
  const k = CC.kingOf(st, 'A'), outer = CC.ALL_CELLS.find(x => CC.ring(x.c, x.d) === CC.MAXRING && !CC.pieceAt(st, x.c, x.d));
  k.c = outer.c; k.d = outer.d;
  st.round = st.cfg.shrinkStart; st.marked = {}; st.marked[outer.c + ',' + outer.d] = true;
  CC._endRound(st, []);
  ok(st.pieces.includes(k) && k.dmg === st.cfg.shrinkKingDmg && CC.ring(k.c, k.d) < CC.MAXRING, '축소 칸의 왕은 안쪽 빈칸으로 밀려나며 ' + st.cfg.shrinkKingDmg + ' 피해');
}
// ── 퀸: 아군 체스 기물 수만큼 강해짐 · 용병단 함성! ──
{
  const st = blank('chessking', 'engineer');
  const q = put(st, 'A', 'queen', 4, 12);
  put(st, 'A', 'pawn', 0, 14); put(st, 'A', 'knight', 8, 14);
  ok(CC.eff(st, q).atk === CC.CARDS.queen.atk + 2 && CC.eff(st, q).maxHp === CC.CARDS.queen.hp + 2, '퀸은 필드의 아군 체스 기물 하나당 +1/+1');
  const w = blank('wanderer', 'engineer');
  const a = put(w, 'A', 'scout', 2, 12), b = put(w, 'A', 'pawn', 6, 12);
  CC.apply(w, 'A', { t: 'play', uid: give(w, 'A', 'warband') });
  ok(a.atk === CC.CARDS.scout.atk + 1 && b.hp === CC.CARDS.pawn.hp + 1 && CC.kingOf(w, 'A').atk === 3, '용병단 함성!: 왕을 뺀 아군 모두 +1/+1');
}
// ── 강화 카드(기본 강화 행동 없음) ──
{
  const st = blank('wanderer', 'engineer'); st.cfg.upgradeAction = false;
  const sc = put(st, 'A', 'scout', 2, 12), sq = put(st, 'A', 'squire', 6, 12), gl = put(st, 'A', 'golem', 4, 12);
  ok(!CC.apply(st, 'A', { t: 'upgrade', pid: sc.id }).ok && CC.upgradesLeft(st, 'A') === 0, '기본 강화 행동은 꺼져 있음');
  const ap0 = st.players.A.ap, em = give(st, 'A', 'emergency');
  ok(CC.apply(st, 'A', { t: 'play', uid: em, pid: sc.id }).ok && sc.atk === CC.CARDS.scout.atk + 1 && st.players.A.ap === ap0 && st.players.A.exhausted.some(c => c.uid === em), '긴급 개조!(0코): 1회 강화 후 소멸');
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'boost'), pid: sq.id });
  ok(sq.atk === CC.CARDS.squire.atk + 4 && sq.hp === CC.CARDS.squire.hp + 4, '견습 기사: 강화!(2회)를 두 번씩 받음(+4/+4)');
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'emergency'), pid: gl.id });
  ok(gl.atk === CC.CARDS.golem.atk + 2 && gl.hp === CC.CARDS.golem.hp + 2, '강철 골렘: 강화마다 공 +1·체 +1 더');
  const before = [sc, sq, gl].map(p => p.atk);
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'mass') });
  ok([sc, sq, gl].every((p, i) => p.atk > before[i]), '일제 강화!: 아군 셋 모두 강화');
  const sm = put(st, 'A', 'smith', 0, 14), h0 = st.players.A.hand.length;
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'emergency'), pid: sc.id });
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'emergency'), pid: sc.id });
  ok(st.players.A.hand.length === h0 + 1 && alive(st, sm), '떠돌이 대장장이: 강화하면 1장(턴당 1번)');
}
// ── 신규 중립·연쇄 개조·행동 보상·이동 후 공격 ──
{
  const st = blank('engineer', 'chessking'); st.cfg.upgradeAction = false;
  const pl = st.players.A; pl.ap = 5; pl.cardsPlayed = 0; pl.freeActs = 1;
  const cv = put(st, 'A', 'converter', 4, 12);
  const w = put(st, 'B', 'wall', 4, 6);
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'recover') });
  ok(pl.ap === 5, '마력 회수!: 조건 없으면 행동권 그대로');
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'fireball'), c: 4, d: 6 });
  const ap1 = pl.ap;
  CC.apply(st, 'A', { t: 'play', uid: give(st, 'A', 'recover') });
  ok(pl.ap === ap1 + 1, '마력 회수!: 주문으로 피해를 줬으면 행동권 +1');
  const ap2 = pl.ap;
  ok(CC.apply(st, 'A', { t: 'power', pid: cv.id }).ok && cv.atk === CC.CARDS.converter.atk + 3 && pl.ap === ap2 - 1 + 2, '연쇄 개조: 쓴 카드 3장 → 3회 강화, 동력 변환기 행동권 +2(상한)');
  ok(!CC.apply(st, 'A', { t: 'power', pid: cv.id }).ok, '연쇄 개조는 턴당 1번');
  const s2 = blank('chessking', 'engineer'); const p2 = s2.players.A; p2.freeActs = 1; p2.ap = 2;
  const kn = put(s2, 'A', 'knight', 4, 12), e = put(s2, 'B', 'wall', 4, 10);
  CC.apply(s2, 'A', { t: 'manual', pid: kn.id, tid: e.id });
  ok(p2.ap === 2 && e.dmg === CC.eff(s2, kn).atk + 1, '첫 행동은 무료, 행동 공격은 공격력 +1');
  const s3 = blank('acrobat', 'engineer'); const r = put(s3, 'B', 'laserbot', 4, 8);
  CC.apply(s3, 'A', { t: 'play', uid: give(s3, 'A', 'halt'), pid: r.id });
  const pos = r.d; s3.active = 'B'; s3.turnSide = 'B'; CC.apply(s3, 'B', { t: 'end' });
  ok(r.d === pos && !r.blocked, '잠깐 멈춰!: 다음 자동 이동 1번 막음');
  const s4 = blank('wanderer', 'engineer'); const h4 = s4.players.A.hand.length;
  CC.apply(s4, 'A', { t: 'play', uid: give(s4, 'A', 'save') });
  ok(s4.players.A.ap === 0 && s4.players.A.apBonus === 10, '아껴 두기!: 남은 행동권 9 → 다음 턴 +10(상한 적용 전)');
}
console.log(`\n${pass} 통과 · ${fail} 실패`);
process.exit(fail ? 1 : 0);
