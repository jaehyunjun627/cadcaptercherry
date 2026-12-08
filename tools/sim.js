#!/usr/bin/env node
/* 봇끼리 자동 대전 — 규칙 검증과 1차 밸런스 점검용
 * 사용: node tools/sim.js [판수=300] [설정 JSON]
 *   예) node tools/sim.js 500 '{"kingHp":25,"shrinkStart":7}' */
const CC = require('../js/engine.js');
const BOT = require('../js/bot.js');

const N = parseInt(process.argv[2] || '300', 10);
const cfg = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const heroes = Object.keys(CC.HEROES);

const res = {};
const byFirst = { first: 0, second: 0, draw: 0 };
const reasons = {};
let rounds = 0, errors = 0, games = 0, maxTurns = 0;
const cardWins = {};

for (const a of heroes) for (const b of heroes) {
  const k = a + ' vs ' + b;
  res[k] = { A: 0, B: 0, draw: 0 };
  for (let i = 0; i < N; i++) {
    const st = CC.newGame({ heroA: a, heroB: b, seed: (i * 7919 + 13) >>> 0, cfg });
    let guard = 0;
    try {
      while (st.phase !== 'over' && guard++ < 400) BOT.playTurn(st, st.active);
    } catch (e) { errors++; if (errors < 5) console.error(k, e.message); continue; }
    if (st.phase !== 'over') { errors++; continue; }
    games++;
    res[k][st.winner === 'draw' ? 'draw' : st.winner]++;
    if (st.winner === 'draw') byFirst.draw++; else byFirst[st.winner === st.first ? 'first' : 'second']++;
    reasons[st.reason] = (reasons[st.reason] || 0) + 1;
    rounds += st.round; maxTurns = Math.max(maxTurns, st.round);
    if (st.winner !== 'draw') for (const s of ['A', 'B']) for (const [id, n] of Object.entries(st.stats.played[s])) {
      cardWins[id] = cardWins[id] || { w: 0, n: 0 };
      cardWins[id].n += 1; if (st.winner === s) cardWins[id].w += 1;
    }
  }
}

const pct = (x, t) => (t ? (100 * x / t).toFixed(1) + '%' : '-');
console.log(`\n${games}판 (오류 ${errors}) · 설정 ${JSON.stringify(cfg)}`);
console.log('\n[매치업] A(아래) 승 / B(위) 승 / 무');
for (const [k, v] of Object.entries(res)) { const t = v.A + v.B + v.draw; console.log(`  ${k.padEnd(22)} ${pct(v.A, t).padStart(6)} ${pct(v.B, t).padStart(6)} ${pct(v.draw, t).padStart(6)}`); }
const heroWin = {};
for (const h of heroes) heroWin[h] = { w: 0, t: 0 };
for (const [k, v] of Object.entries(res)) {
  const [a, , b] = k.split(' ');
  if (a === b) continue;
  heroWin[a].w += v.A; heroWin[a].t += v.A + v.B + v.draw;
  heroWin[b].w += v.B; heroWin[b].t += v.A + v.B + v.draw;
}
console.log('\n[영웅 승률, 미러전 제외]');
for (const [h, v] of Object.entries(heroWin)) console.log(`  ${CC.HEROES[h].name.padEnd(8)} ${pct(v.w, v.t)}`);
const tf = byFirst.first + byFirst.second + byFirst.draw;
console.log(`\n[선후공] 선공 ${pct(byFirst.first, tf)} · 후공 ${pct(byFirst.second, tf)} · 무 ${pct(byFirst.draw, tf)}`);
console.log(`[길이] 평균 ${(rounds / games).toFixed(1)}라운드, 최대 ${maxTurns}라운드`);
console.log('[종료 사유]'); for (const [r, n] of Object.entries(reasons)) console.log(`  ${pct(n, games).padStart(6)} ${r}`);
console.log('\n[카드를 쓴 쪽의 승률] (사용 판수 30 이상)');
Object.entries(cardWins).filter(([, v]) => v.n >= 30).sort((a, b) => b[1].w / b[1].n - a[1].w / a[1].n)
  .forEach(([id, v]) => console.log(`  ${CC.CARDS[id].name.padEnd(12)} ${pct(v.w, v.n).padStart(6)}  (${v.n}판)`));
