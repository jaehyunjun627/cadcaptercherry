#!/usr/bin/env node
/* 덱 QA — 봇 자동 대전으로 영웅별 덱을 언덕 오르기 탐색한다.
 * 사용: node tools/deckqa.js [반복=60] [판수/상대=60] [라운드=2]
 * 같은 시드 묶음으로 현재 덱과 후보 덱을 비교해(공통 난수) 잡음을 줄인다.
 * 결과는 봇 기준이다. 봇이 못 쓰는 카드는 저평가된다. */
const CC = require('../js/engine.js');
const BOT = require('../js/bot.js');

const ITER = +(process.argv[2] || 60), GAMES = +(process.argv[3] || 60), ROUNDS = +(process.argv[4] || 2);
const heroes = Object.keys(CC.HEROES);
// NERF='{"bishop":{"atk":3}}' 처럼 카드 수치를 바꿔 실험
if (process.env.NERF) for (const [id, o] of Object.entries(JSON.parse(process.env.NERF))) Object.assign(CC.CARDS[id], o);
if (process.env.HEROMAX) CC.DECK_RULES.heroMax = +process.env.HEROMAX; // 영웅 전용 카드 장수 제한 실험
const realRandom = Math.random;
const ERRS = [];
function mulberry(a) { return () => { let t = a = (a + 0x6D2B79F5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function play(hA, dA, hB, dB, seed) {
  Math.random = mulberry(seed * 2654435761 >>> 0);
  const st = CC.newGame({ heroA: hA, heroB: hB, decks: { A: dA, B: dB }, seed: seed + 1 });
  let g = 0;
  try { while (st.phase !== 'over' && g++ < 400) BOT.playTurn(st, st.active); }
  catch (e) { Math.random = realRandom; ERRS.push(hA + '/' + hB + ' #' + seed + ': ' + e.message); return 'draw'; }
  Math.random = realRandom;
  return st.phase === 'over' ? st.winner : 'draw';
}
// hero가 deck으로 상대 전원(각자의 현재 덱)과 붙었을 때 점수
function score(hero, deck, best, n, seedBase) {
  let w = 0, t = 0;
  for (const o of heroes.filter(o => o !== hero)) for (let i = 0; i < n; i++) {
    const seed = seedBase + i * 31 + heroes.indexOf(o) * 7919;
    const meA = i % 2 === 0;
    const r = meA ? play(hero, deck, o, best[o], seed) : play(o, best[o], hero, deck, seed);
    const me = meA ? 'A' : 'B';
    w += r === me ? 1 : r === 'draw' ? 0.5 : 0; t++;
  }
  return w / t;
}
function mutate(hero, deck) {
  const pool = CC.poolFor(hero);
  for (let tries = 0; tries < 200; tries++) {
    const d = deck.slice();
    const k = Math.random() < 0.7 ? 1 : 2;
    for (let j = 0; j < k; j++) d[Math.floor(Math.random() * d.length)] = pool[Math.floor(Math.random() * pool.length)];
    if (!CC.validateDeck(hero, d) && d.slice().sort().join() !== deck.slice().sort().join()) return d;
  }
  return deck;
}
const fmt = d => { const c = {}; d.forEach(id => c[id] = (c[id] || 0) + 1); return Object.entries(c).sort((a, b) => CC.CARDS[a[0]].cost - CC.CARDS[b[0]].cost || a[0].localeCompare(b[0])).map(([id, n]) => CC.CARDS[id].name + (n > 1 ? '×' + n : '')).join(', '); };

const best = {}; for (const h of heroes) best[h] = CC.HEROES[h].deck.slice();
const start = JSON.parse(JSON.stringify(best));
const t0 = Date.now();
for (let r = 0; r < ROUNDS; r++) {
  for (const h of heroes) {
    let cur = score(h, best[h], best, GAMES, 1000 + r * 100000);
    for (let i = 0; i < ITER; i++) {
      const seedBase = 1000 + r * 100000 + i * 1000;
      const cand = mutate(h, best[h]);
      const sc = score(h, cand, best, GAMES, seedBase), base = score(h, best[h], best, GAMES, seedBase);
      if (sc > base + 0.01) { best[h] = cand; cur = sc; }
    }
    console.error(`라운드 ${r + 1} ${CC.HEROES[h].name}: ${(cur * 100).toFixed(1)}% · ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  }
}
// 최종 평가: 큰 표본으로 추천 덱끼리, 그리고 시작 덱과 비교
const N = 300;
function table(decks) {
  const out = {};
  for (const a of heroes) { out[a] = {}; for (const b of heroes.filter(b => b !== a)) { let w = 0; for (let i = 0; i < N; i++) { const seed = 9e6 + i; const r = i % 2 ? play(b, decks[b], a, decks[a], seed) : play(a, decks[a], b, decks[b], seed); const me = i % 2 ? 'B' : 'A'; w += r === me ? 1 : r === 'draw' ? 0.5 : 0; } out[a][b] = w / N; } }
  return out;
}
const tb = table(best), ts = table(start);
const overall = t => Object.fromEntries(heroes.map(h => [h, heroes.filter(o => o !== h).reduce((s, o) => s + t[h][o], 0) / (heroes.length - 1)]));
const ob = overall(tb), os = overall(ts);
console.log('\n추천 덱 (봇 QA 기준)');
for (const h of heroes) console.log(`- ${CC.HEROES[h].name} [${(os[h] * 100).toFixed(0)}% → ${(ob[h] * 100).toFixed(0)}%]: ${fmt(best[h])}`);
console.log('\n매치업 승률 (행 영웅 기준, 추천 덱끼리)');
console.log('            ' + heroes.map(h => CC.HEROES[h].name.padEnd(8)).join(''));
for (const a of heroes) console.log(CC.HEROES[a].name.padEnd(10) + heroes.map(b => (a === b ? '—' : (tb[a][b] * 100).toFixed(0) + '%').padEnd(9)).join(''));
if (ERRS.length) console.log('\n엔진/봇 오류 ' + ERRS.length + '건: ' + ERRS.slice(0, 5).join(' | '));
console.log('\nJSON ' + JSON.stringify(best));
