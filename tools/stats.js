#!/usr/bin/env node
/* 봇 대전 통계 리포트 — node tools/stats.js [판수/매치업=400] [무작위덱 판수=3000] > reports/bot-stats.md
 * 1) 추천 덱끼리 미러전을 제외한 매치업(선후공 포함)을 돌려 게임 길이·승률·종료 사유·덱 회전·주문 사용·승리 시 왕 체력을 본다.
 * 2) 영웅마다 규칙에 맞는 무작위 덱으로 돌려 모든 카드의 사용률·회전률·사용 시 승률을 본다.
 * 봇 기준이라 봇이 잘 못 쓰는 카드(강화·함정 등)는 낮게 나온다. */
const CC = require('../js/engine.js');
const BOT = require('../js/bot.js');
const { CARDS, HEROES, DECK_RULES } = CC;

const N = +(process.argv[2] || 400), NR = +(process.argv[3] || 3000);
const heroes = Object.keys(HEROES);
const realRandom = Math.random;
function mulberry(a) { return () => { let t = a = (a + 0x6D2B79F5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function play(hA, dA, hB, dB, seed) {
  Math.random = mulberry(seed * 2654435761 >>> 0);
  const st = CC.newGame({ heroA: hA, heroB: hB, decks: { A: dA, B: dB }, seed: seed + 1 });
  let g = 0, err = null;
  try { while (st.phase !== 'over' && g++ < 400) BOT.playTurn(st, st.active); } catch (e) { err = e.message; }
  Math.random = realRandom;
  const side = s => {
    const pl = st.players[s], k = CC.kingOf(st, s), played = st.stats.played[s];
    const plays = Object.values(played).reduce((a, b) => a + b, 0);
    const spells = Object.entries(played).filter(([id]) => CARDS[id].type === 'spell' && !CARDS[id].nodeck).reduce((a, [, n]) => a + n, 0);
    return { hero: pl.hero, deck: s === 'A' ? dA : dB, played, plays, spells, drawn: pl.drawn || 0, shuffles: pl.shuffles || 0, kingHp: st.kingDead[s] || !k ? 0 : CC.eff(st, k).hp,
      upgrades: st.stats.upgrades[s], manuals: st.stats.manuals[s], invests: st.stats.invests[s], sudden: st.stats.sudden[s] || 0 };
  };
  return { err, over: st.phase === 'over', winner: st.winner, first: st.first, reason: st.reason, rounds: st.round, turns: st.stats.turns,
    shrunk: Object.keys(st.removed).length > 0, sudden: st.round >= st.cfg.suddenStart, A: side('A'), B: side('B') };
}

// 규칙에 맞는 무작위 덱
function randomDeck(hero, rnd) {
  const copies = CC.poolFor(hero).flatMap(id => Array(CC.deckLimit(id, hero)).fill(id));
  const deck = [];
  while (deck.length < DECK_RULES.drawSize) {
    deck.push(copies.splice(Math.floor(rnd() * copies.length), 1)[0]);
  }
  return deck;
}

const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
const avg = (arr, f) => (arr.length ? (arr.reduce((s, x) => s + f(x), 0) / arr.length) : 0);
const med = arr => { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
const name = h => HEROES[h].name;
const out = [];
const P = s => out.push(s);

// ── 1) 추천 덱 ──
const games = [];
let seed = 1;
for (const a of heroes) for (const b of heroes) {
  // 이전 리포트의 비미러 매치업과 같은 시드를 유지한다.
  if (a === b) { seed += N; continue; }
  for (let i = 0; i < N; i++) games.push(play(a, HEROES[a].deck, b, HEROES[b].deck, seed++));
}
const errs = games.filter(g => g.err).length;

P(`# 봇 대전 통계 리포트`);
P(``);
P(`- 생성: ${new Date().toISOString().slice(0, 10)} · \`node tools/stats.js ${N} ${NR}\``);
P(`- 추천 덱끼리 미러전 제외 ${heroes.length * (heroes.length - 1)}개 매치업 × ${N}판 = ${games.length}판 (오류 ${errs}판). 카드별 지표는 무작위 덱 ${NR * heroes.length}판 추가.`);
P(`- 봇 기준입니다. 봇이 잘 못 쓰는 카드(강화 계열·함정 등)는 낮게 나오고, 사람 판단과 다를 수 있습니다.`);
P(``);

// 게임 길이
P(`## 1. 게임 길이`);
P(``);
P(`평균 ${avg(games, g => g.rounds).toFixed(2)}라운드 · ${avg(games, g => g.turns).toFixed(1)}턴(양쪽 합) · 중앙값 ${med(games.map(g => g.rounds))}라운드`);
P(``);
P(`| 끝난 라운드 | 판 수 | 비율 | 누적 |`);
P(`| --- | ---: | ---: | ---: |`);
{
  const byR = {}; games.forEach(g => (byR[g.rounds] = (byR[g.rounds] || 0) + 1));
  let cum = 0;
  for (const r of Object.keys(byR).map(Number).sort((a, b) => a - b)) { cum += byR[r]; P(`| ${r}라운드 | ${byR[r]} | ${pct(byR[r], games.length)} | ${pct(cum, games.length)} |`); }
}
P(``);
P(`| 끝난 턴 수(양쪽 합) | 판 수 | 비율 |`);
P(`| --- | ---: | ---: |`);
{
  const b = {}; games.forEach(g => { const k = Math.floor((g.turns - 1) / 2) * 2 + 1; b[k] = (b[k] || 0) + 1; });
  for (const k of Object.keys(b).map(Number).sort((x, y) => x - y)) P(`| ${k}~${k + 1}턴 | ${b[k]} | ${pct(b[k], games.length)} |`);
}
P(``);
P(`- 맵 축소까지 간 판 ${pct(games.filter(g => g.shrunk).length, games.length)} · 서든데스까지 간 판 ${pct(games.filter(g => g.sudden).length, games.length)}`);
{
  const rs = {}; games.forEach(g => (rs[g.reason] = (rs[g.reason] || 0) + 1));
  P(`- 종료 사유: ${Object.entries(rs).map(([k, v]) => `${k} ${pct(v, games.length)}`).join(' · ')}`);
}
P(``);

// 승률
P(`## 2. 영웅(종족)별 승률`);
P(``);
P(`| 영웅 | 승률(미러전 제외) | 선공일 때 | 후공일 때 | 평균 판 길이 |`);
P(`| --- | ---: | ---: | ---: | ---: |`);
for (const h of heroes) {
  let w = 0, t = 0, wf = 0, tf = 0, ws = 0, ts = 0; const len = [];
  for (const g of games) for (const s of ['A', 'B']) {
    if (g[s].hero !== h || g.A.hero === g.B.hero) continue;
    t++; const win = g.winner === s ? 1 : g.winner === 'draw' ? 0.5 : 0; w += win; len.push(g.rounds);
    if (g.first === s) { tf++; wf += win; } else { ts++; ws += win; }
  }
  P(`| ${name(h)} | ${pct(w, t)} | ${pct(wf, tf)} | ${pct(ws, ts)} | ${avg(len, x => x).toFixed(2)}R |`);
}
P(``);
P(`매치업 (행 영웅 기준 승률, 선후공 섞음)`);
P(``);
P(`| | ${heroes.map(name).join(' | ')} |`);
P(`| --- | ${heroes.map(() => '---:').join(' | ')} |`);
for (const a of heroes) {
  const row = heroes.map(b => {
    let w = 0, t = 0;
    for (const g of games) for (const s of ['A', 'B']) { const o = s === 'A' ? 'B' : 'A'; if (g[s].hero === a && g[o].hero === b) { t++; w += g.winner === s ? 1 : g.winner === 'draw' ? 0.5 : 0; } }
    return a === b ? '—' : pct(w, t);
  });
  P(`| ${name(a)} | ${row.join(' | ')} |`);
}
{
  const nd = games.filter(g => g.winner !== 'draw');
  P(``);
  P(`- 선공 승률 ${pct(nd.filter(g => g.winner === g.first).length, nd.length)} (무승부 제외 ${nd.length}판)`);
}
P(``);

// 승리 시 왕 체력
P(`## 3. 승리했을 때 내 왕의 체력`);
P(``);
P(`| 영웅 | 평균 | 중앙값 | 1~5 | 6~10 | 11~15 | 16+ |`);
P(`| --- | ---: | ---: | ---: | ---: | ---: | ---: |`);
for (const h of [...heroes, null]) {
  const hp = [];
  for (const g of games) for (const s of ['A', 'B']) if (g.winner === s && (!h || g[s].hero === h)) hp.push(g[s].kingHp);
  const bk = [0, 0, 0, 0]; hp.forEach(v => bk[v <= 5 ? 0 : v <= 10 ? 1 : v <= 15 ? 2 : 3]++);
  P(`| ${h ? name(h) : '전체'} | ${avg(hp, x => x).toFixed(1)} | ${med(hp)} | ${bk.map(n => pct(n, hp.length)).join(' | ')} |`);
}
P(``);
P(`(왕 기본 체력 ${CC.DEFAULT_CFG.kingHp}. 서든데스로 받은 피해: 판당 평균 ${avg(games, g => g.A.sudden + g.B.sudden).toFixed(1)})`);
P(``);

// 덱 회전·주문
P(`## 4. 덱 회전 · 카드 사용 · 주문 사용`);
P(``);
P(`쓴 카드는 버린 덱으로 가고, 뽑을 덱이 비면 버린 덱을 섞어 다시 뽑을 덱으로 만듭니다. **덱 회전 수 = 게임 동안 뽑은 장수 ÷ ${DECK_RULES.drawSize}**(1.0이면 14장만큼 뽑음), **섞은 횟수 = 버린 덱을 다시 섞은 횟수**입니다.`);
P(``);
P(`| 영웅 | 덱 회전 수(평균) | 1바퀴 미만 | 1~2바퀴 | 2바퀴 이상 | 판당 섞은 횟수 | 판당 카드 사용 | 판당 주문 사용 | 사용 중 주문 비율 | 판당 강화 | 판당 행동 | 판당 투자 |`);
P(`| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |`);
for (const h of heroes) {
  const ss = []; games.forEach(g => ['A', 'B'].forEach(s => { if (g[s].hero === h) ss.push(g[s]); }));
  const cyc = ss.map(x => x.drawn / DECK_RULES.drawSize);
  const b = [0, 0, 0]; cyc.forEach(v => b[v < 1 ? 0 : v < 2 ? 1 : 2]++);
  const plays = ss.reduce((a, x) => a + x.plays, 0), spells = ss.reduce((a, x) => a + x.spells, 0);
  P(`| ${name(h)} | ${avg(cyc, x => x).toFixed(2)} | ${b.map(n => pct(n, cyc.length)).join(' | ')} | ${avg(ss, x => x.shuffles).toFixed(2)} | ${avg(ss, x => x.plays).toFixed(1)} | ${avg(ss, x => x.spells).toFixed(1)} | ${pct(spells, plays)} | ${avg(ss, x => x.upgrades).toFixed(1)} | ${avg(ss, x => x.manuals).toFixed(1)} | ${avg(ss, x => x.invests).toFixed(1)} |`);
}
P(``);

// 추천 덱 카드별
function cardTable(list, title, note) {
  P(`## ${title}`);
  P(``);
  if (note) { P(note); P(``); }
  P(`| 영웅 | 카드 | 종류 | 비용 | 덱에 든 판 | 사용률(1번 이상 쓴 판) | 판당 사용 | 회전률(장당 판당 사용) | 썼을 때 승률 | 안 썼을 때 승률 |`);
  P(`| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |`);
  for (const h of heroes) {
    const rows = {};
    for (const g of list) for (const s of ['A', 'B']) {
      const x = g[s]; if (x.hero !== h || g.A.hero === g.B.hero && list === games) continue;
      const win = g.winner === s ? 1 : g.winner === 'draw' ? 0.5 : 0;
      const copies = {}; x.deck.forEach(id => (copies[id] = (copies[id] || 0) + 1));
      for (const [id, n] of Object.entries(copies)) {
        const r = rows[id] || (rows[id] = { games: 0, used: 0, plays: 0, copyGames: 0, wU: 0, tU: 0, wN: 0, tN: 0 });
        const k = x.played[id] || 0;
        r.games++; r.copyGames += n; r.plays += k;
        if (k > 0) { r.used++; r.tU++; r.wU += win; } else { r.tN++; r.wN += win; }
      }
    }
    Object.entries(rows).sort((a, b) => (b[1].plays / b[1].games) - (a[1].plays / a[1].games)).forEach(([id, r]) => {
      const cd = CARDS[id];
      P(`| ${name(h)} | ${cd.name} | ${cd.type === 'spell' ? '주문' : cd.race === 'neutral' ? '중립' : '기물'}${cd.hero ? '·영웅' : ''} | ${CC.cardCost({ cfg: CC.DEFAULT_CFG }, cd)} | ${r.games} | ${pct(r.used, r.games)} | ${(r.plays / r.games).toFixed(2)} | ${(r.plays / r.copyGames).toFixed(2)} | ${pct(r.wU, r.tU)} | ${pct(r.wN, r.tN)} |`);
    });
  }
  P(``);
}
cardTable(games, '5. 카드별 지표 — 추천 덱 (미러전 제외)');

// ── 2) 무작위 덱 ──
const rgames = [];
const rr = mulberry(777);
for (const h of heroes) for (let i = 0; i < NR; i++) {
  const opponents = heroes.filter(o => o !== h);
  const o = opponents[i % opponents.length], meA = (i + Math.floor(i / opponents.length)) % 2 === 0;
  const d = randomDeck(h, rr);
  rgames.push(meA ? play(h, d, o, HEROES[o].deck, 500000 + seed++) : play(o, HEROES[o].deck, h, d, 500000 + seed++));
  const g = rgames[rgames.length - 1]; g.focus = meA ? 'A' : 'B';
}
// 무작위 덱 쪽만 집계
const rfocus = rgames.map(g => { const s = g.focus, o = s === 'A' ? 'B' : 'A'; const copy = { ...g }; copy[o] = { ...g[o], hero: '__opp' }; return copy; });
cardTable(rfocus, '6. 카드별 지표 — 무작위 덱 (모든 카드)', `영웅마다 규칙에 맞는 무작위 덱 ${NR}판을 각 영웅의 추천 덱과 붙였습니다. 덱 구성이 무작위라 '썼을 때 승률'은 카드 자체의 힘을 비교하는 용도입니다.`);
{
  P(`무작위 덱의 영웅별 승률(상대는 추천 덱): ${heroes.map(h => { const xs = rfocus.filter(g => g[g.focus].hero === h); const w = xs.reduce((a, g) => a + (g.winner === g.focus ? 1 : g.winner === 'draw' ? 0.5 : 0), 0); return `${name(h)} ${pct(w, xs.length)}`; }).join(' · ')}`);
  P(``);
}
P(`## 용어`);
P(``);
P(`- 사용률: 그 카드가 덱에 든 판 중 한 번 이상 쓴 판의 비율.`);
P(`- 판당 사용: 덱에 든 판에서 그 카드를 쓴 평균 횟수(같은 카드 여러 장 합산).`);
P(`- 회전률: 한 장이 한 판에 쓰인 평균 횟수. 쓴 카드는 버린 덱을 거쳐 다시 섞여 뽑히므로 1을 넘을 수 있습니다.`);
P(`- 덱 회전 수: 뽑은 장수 ÷ 왕을 제외한 덱 장수. 초기 배치로 바로 꺼낸 카드는 '뽑기'에 들어가지 않습니다.`);
console.log(out.join('\n'));
