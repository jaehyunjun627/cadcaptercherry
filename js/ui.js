/* 카드체스 MVP — 화면(UI)
 * 상태는 엔진(js/engine.js)이 가진다. 이 파일은 입력을 액션으로 바꾸고, 상태를 그린다. */
(function () {
  'use strict';
  const CC = window.CC, BOT = window.CCBot, D = window.CCDATA;
  const NET = window.CCNet || { available: () => false };
  const { CARDS, HEROES } = CC;
  const app = document.getElementById('app'), ovl = document.getElementById('overlay');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  const COL = { A: '#2b78e4', B: '#e0563b' };
  // 픽셀 아이콘 (assets/icons). 없는 카드(합체봇·중립 카드)는 글자로 표시한다.
  const ICONS = new Set('linkbot smashbot laserbot spanner boombot magnet scrapbot vroombot shieldbot cannon spinbot skeleton minisk summoner bonearcher tomb rat bomb ghoul digger ghost vampire bonemage giant pawn archer knight wall herald bishop rook banner trumpeter guard queen king_engineer king_acrobat king_chessking'.split(' '));
  function iconOf(card, king, hero) {
    const id = king ? 'king_' + hero : card === 'pawntok' ? 'pawn' : card;
    return ICONS.has(id) ? 'assets/icons/' + id + '.svg' : null;
  }
  const RACE_KO = { chess: '체스', robot: '로봇', undead: '언데드', neutral: '중립' };
  const LOG_KEY = 'cardchess.logs.v1';

  const S = {
    screen: 'lobby', mode: null, st: null,
    heroA: LS.get('cc.heroA', 'chessking'), heroB: LS.get('cc.heroB', 'engineer'),
    cfg: Object.assign({}, CC.DEFAULT_CFG, LS.get('cc.cfg', {})),
    curtain: LS.get('cc.curtain', true), showPreview: true, showLast: true, showRange: true, fxReplay: true,
    sel: null, pending: null, mull: new Set(), msg: '', msgErr: false, modal: null, confirm: null,
    deadline: 0, timerKey: '', curtainFor: null, lastActive: null, botTimer: null, botCount: 0,
    net: { status: '', code: '', guestHero: null, hostHero: null, err: '' },
    meta: null, logged: false, survey: null, joinCode: '',
    decks: LS.get('cc.decks', {}), deckHero: null,
  };
  // 저장한 덱이 규칙에 맞으면 그 덱, 아니면 추천 덱
  function deckOf(h) { const d = S.decks[h]; return Array.isArray(d) && !CC.validateDeck(h, d) ? d.slice() : HEROES[h].deck.slice(); }
  function deckIsCustom(h) { const d = S.decks[h]; return Array.isArray(d) && !CC.validateDeck(h, d) && d.slice().sort().join() !== HEROES[h].deck.slice().sort().join(); }
  function newLocalGame(heroA, heroB, deckB) { return CC.newGame({ heroA, heroB, cfg: S.cfg, decks: { A: deckOf(heroA), B: deckB || deckOf(heroB) } }); }

  // ── 공통 ──
  function toast(t) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = t;
    document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
  }
  const actingSide = () => (S.mode === 'hot' ? S.st.active : S.mode === 'guest' ? 'B' : 'A');
  const viewSide = () => (S.mode === 'hot' ? (S.curtain ? S.st.active : 'A') : S.mode === 'guest' ? 'B' : 'A');
  const canAct = () => S.st && S.st.phase !== 'over' && S.st.active === actingSide() && !(S.mode === 'hot' && S.curtainFor);
  const sideLabel = s => (s === 'A' ? '아래' : '위') + ' · ' + HEROES[S.st.players[s].hero].name;
  function whoTag(s) {
    if (S.mode === 'hot') return s === 'A' ? '1P' : '2P';
    if (S.mode === 'bot') return s === 'A' ? '나' : '봇';
    return s === actingSide() ? '나' : '상대';
  }
  function clearPending() { S.pending = null; S.mull = new Set(); }

  // ── 진행 ──
  function startGame(mode) {
    S.mode = mode;
    S.st = newLocalGame(S.heroA, S.heroB);
    S.meta = { id: S.st.seed + '-' + Date.now(), started: Date.now() };
    S.screen = 'game'; S.sel = null; clearPending(); S.msg = ''; S.modal = null; S.logged = false;
    S.lastActive = null; S.timerKey = ''; S.curtainFor = null; S.botCount = 0;
    afterChange();
  }
  function dispatch(a) {
    const st = S.st; if (!st) return;
    if (S.mode === 'guest') {
      if (!NET.send({ t: 'act', a })) { S.msg = '연결이 끊겼습니다. 다시 연결을 눌러 주세요.'; S.msgErr = true; render(); return; }
      clearPending(); S.msg = '방장에게 보내는 중…'; S.msgErr = false; render(); return;
    }
    const r = CC.apply(st, actingSide(), a);
    if (!r.ok) { S.msg = r.err; S.msgErr = true; render(); return; }
    clearPending(); S.msg = ''; S.msgErr = false;
    if (S.sel && !CC.pieceById(st, S.sel)) S.sel = null;
    afterChange();
  }
  function updateTimerKey() {
    const st = S.st;
    if (st.phase !== 'play') { S.timerKey = ''; S.deadline = 0; return; }
    const k = st.round + '|' + st.active + '|' + st.players[st.active].turn;
    if (k !== S.timerKey) {
      S.timerKey = k; S.botCount = 0;
      if (S.mode !== 'guest') S.deadline = st.cfg.timer ? Date.now() + st.turnSecs * 1000 : 0;
    }
  }
  function afterChange() {
    const st = S.st;
    if (S.mode === 'hot' && S.curtain && st.phase !== 'over' && st.active !== S.lastActive) S.curtainFor = st.active;
    S.lastActive = st.active;
    updateTimerKey();
    if (S.mode === 'host') broadcast();
    if (st.phase === 'over' && !S.logged) onGameOver();
    render();
    scheduleBot();
  }
  function scheduleBot() {
    const st = S.st;
    if (S.mode !== 'bot' || !st || st.phase === 'over' || st.active !== 'B' || S.botTimer) return;
    S.botTimer = setTimeout(() => {
      S.botTimer = null;
      const s = S.st;
      if (S.mode !== 'bot' || !s || s.phase === 'over' || s.active !== 'B') return;
      let a = (++S.botCount > 25) ? { t: 'end' } : (BOT.nextAction(s, 'B') || { t: 'end' });
      const r = CC.apply(s, 'B', a);
      if (!r.ok) CC.apply(s, 'B', s.phase === 'place' ? { t: 'placeDone' } : s.phase === 'mulligan' ? { t: 'mulligan', idxs: [] } : { t: 'end' });
      afterChange();
    }, st.phase === 'play' ? Math.max(700, FX.until - Date.now() + 150) : 400);
  }
  setInterval(() => {
    if (S.screen !== 'game' || !S.st) return;
    const el = document.getElementById('timer');
    const st = S.st;
    if (!S.deadline || st.phase !== 'play' || (S.mode === 'hot' && S.curtainFor)) { if (el) el.classList.add('hide'); return; }
    const left = S.deadline - Date.now(), tot = st.turnSecs * 1000;
    if (el) {
      el.classList.remove('hide');
      el.querySelector('span').textContent = Math.max(0, Math.ceil(left / 1000)) + '초';
      el.querySelector('i').style.width = Math.max(0, Math.min(100, 100 * left / tot)) + '%';
    }
    if (left <= 0 && S.mode !== 'guest' && !(S.mode === 'bot' && st.active === 'B')) {
      S.deadline = 0;
      const r = CC.apply(st, st.active, { t: 'end' });
      if (r.ok) { clearPending(); S.msg = '시간 초과로 턴이 넘어갔습니다'; S.msgErr = false; afterChange(); }
    }
  }, 250);

  // ── 온라인 ──
  function broadcast() {
    NET.send({ t: 'state', st: S.st, gid: S.meta && S.meta.id, remain: S.deadline ? Math.max(0, S.deadline - Date.now()) : 0 });
  }
  NET.onStatus = (s, info) => {
    S.net.status = s;
    if (s === 'error') {
      S.net.err = info === 'unavailable-id' ? '같은 방 코드가 이미 있습니다. 다시 만들어 주세요.' :
        info === 'peer-unavailable' ? '방을 찾지 못했습니다. 코드를 확인하거나 방장이 방을 열었는지 확인하세요.' :
        info === 'network' || info === 'server-error' ? '중계 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.' : '연결 오류 (' + (info || '알 수 없음') + ')';
      toast(S.net.err);
    }
    if (s === 'connected' && NET.role === 'guest') sendHello();
    if (s === 'closed') toast('상대와 연결이 끊겼습니다');
    render();
  };
  function sendHello() { NET.send({ t: 'hello', hero: S.heroA, deck: deckOf(S.heroA) }); }
  NET.onMsg = m => {
    if (NET.role === 'host') {
      if (m.t === 'hello' && HEROES[m.hero]) {
        S.net.guestHero = m.hero;
        S.net.guestDeck = !CC.validateDeck(m.hero, m.deck) ? m.deck.slice() : null; // 규칙에 안 맞으면 추천 덱
        if (S.st && S.mode === 'host') broadcast();
        else NET.send({ t: 'lobby', hostHero: S.heroA });
        render();
      } else if (m.t === 'act' && S.st && S.mode === 'host') {
        const r = CC.apply(S.st, 'B', m.a);
        if (!r.ok) NET.send({ t: 'err', msg: r.err });
        else { if (S.sel && !CC.pieceById(S.st, S.sel)) S.sel = null; afterChange(); }
      } else if (m.t === 'survey' && m.data) {
        attachSurvey(m.gid, Object.assign({}, m.data, { by: 'B(상대)' }));
        toast('상대가 설문을 남겼습니다');
      }
    } else if (NET.role === 'guest') {
      if (m.t === 'lobby' && HEROES[m.hostHero]) { S.net.hostHero = m.hostHero; render(); }
      else if (m.t === 'err') { S.msg = String(m.msg || '오류'); S.msgErr = true; render(); }
      else if (m.t === 'state' && m.st && m.st.players) {
        const newGame = !S.meta || S.meta.id !== m.gid;
        S.st = m.st; S.mode = 'guest'; S.screen = 'game';
        if (newGame) { S.meta = { id: m.gid, started: Date.now() }; S.logged = false; S.modal = null; S.sel = null; clearPending(); }
        if (S.sel && !CC.pieceById(S.st, S.sel)) S.sel = null;
        S.deadline = m.remain ? Date.now() + m.remain : 0;
        if (S.msg === '방장에게 보내는 중…') S.msg = '';
        updateTimerKey();
        if (S.st.phase === 'over' && !S.logged) onGameOver();
        render();
      }
    }
  };

  // ── 기록·설문 ──
  function loadLogs() { return LS.get(LOG_KEY, []); }
  function saveLogs(l) { LS.set(LOG_KEY, l); }
  function onGameOver() {
    S.logged = true;
    const st = S.st, logs = loadLogs();
    const cfgDiff = {};
    for (const k of Object.keys(CC.DEFAULT_CFG)) if (JSON.stringify(st.cfg[k]) !== JSON.stringify(CC.DEFAULT_CFG[k])) cfgDiff[k] = st.cfg[k];
    if (!logs.find(x => x.id === S.meta.id)) {
      logs.push({
        id: S.meta.id, at: new Date().toLocaleString('ko-KR'), mode: S.mode,
        heroA: st.players.A.hero, heroB: st.players.B.hero, first: st.first, winner: st.winner, reason: st.reason,
        rounds: st.round, turns: st.stats.turns, sec: Math.round((Date.now() - S.meta.started) / 1000),
        kingHp: { A: st.kingDead.A ? 0 : CC.eff(st, CC.kingOf(st, 'A')).hp, B: st.kingDead.B ? 0 : CC.eff(st, CC.kingOf(st, 'B')).hp },
        drawn: { A: st.players.A.drawn || 0, B: st.players.B.drawn || 0 }, sudden: st.stats.sudden,
        played: st.stats.played, upgrades: st.stats.upgrades, invests: st.stats.invests, manuals: st.stats.manuals,
        cfg: cfgDiff, surveys: [],
      });
      saveLogs(logs);
    }
    S.modal = 'over';
  }
  function attachSurvey(gid, data) {
    const logs = loadLogs(), e = logs.find(x => x.id === gid);
    if (e) { e.surveys.push(data); saveLogs(logs); }
  }

  // ── 보드 그리기 ──
  const HEXP = [0, 1, 2, 3, 4, 5].map(i => [Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3)]);
  const hexPts = (x, y, r) => HEXP.map(([a, b]) => (x + a * r).toFixed(3) + ',' + (y + b * r).toFixed(3)).join(' ');
  function projector(view) {
    return (c, d) => { if (view === 'B') { c = CC.COLS - 1 - c; d = CC.MAXD - d; } return [c * 1.5 + 1, d * 0.8660254 + 0.8660254]; };
  }
  function evSvg(st, P, evs, kind) {
    const stroke = kind === 'pre' ? '#14315f' : '#ff8a3d', op = kind === 'pre' ? 0.9 : 0.75;
    let out = '<g class="ev" pointer-events="none">';
    for (const e of evs) {
      if (e.k === 'move' || e.k === 'roll') {
        const pts = e.path.map(p => P(p.c, p.d).map(v => v.toFixed(2)).join(',')).join(' ');
        out += `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="0.13" stroke-dasharray="${kind === 'pre' ? '0.28 0.16' : '0'}" opacity="${op}" marker-end="url(#m-${kind})" stroke-linecap="round"/>`;
      } else if (e.k === 'atk' || e.k === 'sudden') {
        const [tx, ty] = P(e.to ? e.to.c : e.at.c, e.to ? e.to.d : e.at.d);
        if (e.from) {
          const [fx, fy] = P(e.from.c, e.from.d), dx = tx - fx, dy = ty - fy, L = Math.hypot(dx, dy) || 1;
          out += `<line x1="${(fx + dx / L * 0.45).toFixed(2)}" y1="${(fy + dy / L * 0.45).toFixed(2)}" x2="${(tx - dx / L * 0.5).toFixed(2)}" y2="${(ty - dy / L * 0.5).toFixed(2)}" stroke="#d7263d" stroke-width="0.12" opacity="${op}" marker-end="url(#m-atk)"/>`;
        }
        out += `<g opacity="${op}"><rect x="${(tx - 0.42).toFixed(2)}" y="${(ty - 1.02).toFixed(2)}" width="0.84" height="0.5" rx="0.18" fill="#d7263d"/><text class="lbl" x="${tx.toFixed(2)}" y="${(ty - 0.77).toFixed(2)}" font-size="0.36" fill="#fff">-${e.dmg}</text></g>`;
      } else if (e.k === 'die') {
        const [x, y] = P(e.at.c, e.at.d);
        out += `<path d="M${x - .4},${y - .4}L${x + .4},${y + .4}M${x + .4},${y - .4}L${x - .4},${y + .4}" stroke="#d7263d" stroke-width="0.16" opacity="${op}" stroke-linecap="round"/>`;
      } else if (e.k === 'summon' || e.k === 'deploy' || e.k === 'upgrade') {
        const [x, y] = P(e.at.c, e.at.d);
        out += `<circle cx="${x}" cy="${y}" r="0.82" fill="none" stroke="${stroke}" stroke-width="0.07" stroke-dasharray="0.15 0.12" opacity="${op}"/>`;
      }
    }
    return out + '</g>';
  }
  // 기물: 밝은 원판 + 진영 색 테두리 + 아이콘. 공격력은 금색 마름모(왼쪽 아래), 체력은 빨간 하트(오른쪽 아래).
  // 숫자 색: 공격력이 기본보다 높으면 초록·낮으면 빨강, 체력이 깎이면 노랑·기본보다 높으면 연초록.
  function statBadges(x, y, atk, hp, atkBase, hpBase, maxHp, small) {
    const f = n => n.toFixed(2), k = small ? 0.85 : 1;
    const ax = x - 0.5 * k, ay = y + 0.46 * k, hx = x + 0.5 * k, hy = y + 0.46 * k, R = 0.3 * k;
    const fs = v => (String(v).length > 1 ? 0.27 : 0.34) * k;
    const atkCol = atkBase == null || atk === atkBase ? '#2a1d10' : atk > atkBase ? '#0b6b2a' : '#b3261e';
    const hpCol = hp < maxHp ? '#ffe066' : hpBase != null && maxHp > hpBase ? '#c9ffb5' : '#ffffff';
    let s = `<polygon points="${f(ax)},${f(ay - R * 1.08)} ${f(ax + R)},${f(ay)} ${f(ax)},${f(ay + R * 1.08)} ${f(ax - R)},${f(ay)}" fill="#f6b83c" stroke="#2a1d10" stroke-width="0.035"/>`;
    const atkUp = atkBase != null && atk > atkBase, hpUp = hpBase != null && maxHp > hpBase;
    if (atkUp) s += `<polygon points="${f(ax)},${f(ay - R * 1.45)} ${f(ax + R * 1.35)},${f(ay)} ${f(ax)},${f(ay + R * 1.45)} ${f(ax - R * 1.35)},${f(ay)}" fill="none" stroke="#3dff7a" stroke-width="0.07" opacity=".9"/>`;
    if (hpUp) s += `<circle cx="${f(hx)}" cy="${f(hy)}" r="${f(R * 1.35)}" fill="none" stroke="#3dff7a" stroke-width="0.07" opacity=".9"/>`;
    s += `<text class="lbl" x="${f(ax)}" y="${f(ay + 0.01)}" font-size="${fs(atk)}" fill="${atkCol}">${atk}</text>`;
    const h = R * 1.05; // 하트
    s += `<path d="M${f(hx)},${f(hy + h * 0.95)} C${f(hx - h * 1.5)},${f(hy + h * 0.05)} ${f(hx - h * 0.9)},${f(hy - h * 1.05)} ${f(hx)},${f(hy - h * 0.4)} C${f(hx + h * 0.9)},${f(hy - h * 1.05)} ${f(hx + h * 1.5)},${f(hy + h * 0.05)} ${f(hx)},${f(hy + h * 0.95)}Z" fill="#e0384f" stroke="#2a1d10" stroke-width="0.035"/>`;
    s += `<text class="lbl" x="${f(hx)}" y="${f(hy - 0.01)}" font-size="${fs(hp)}" fill="${hpCol}" stroke="#2a1d10" stroke-width="0.04" paint-order="stroke">${hp}</text>`;
    return s;
  }
  function discSvg(x, y, r, side, king, icon, label, token) {
    const f = n => n.toFixed(2);
    let s = `<circle cx="${x}" cy="${f(y + 0.07)}" r="${r}" fill="#0005"/>`;
    s += `<circle cx="${x}" cy="${y}" r="${r}" fill="${icon ? '#f3ead7' : COL[side]}" stroke="${COL[side]}" stroke-width="${icon ? 0.13 : 0.07}"/>`;
    if (icon) {
      const w = r * 2.32;
      s += `<image href="${icon}" x="${f(x - w / 2)}" y="${f(y - w / 2 - 0.02)}" width="${f(w)}" height="${f(w)}" clip-path="url(#pclip)" preserveAspectRatio="xMidYMid meet" style="image-rendering:pixelated"/>`;
    } else s += `<text class="lbl" x="${x}" y="${f(y - 0.06)}" font-size="${token ? 0.42 : 0.56}" fill="#fff">${esc(label)}</text>`;
    if (king) s += `<circle cx="${x}" cy="${y}" r="${f(r + 0.09)}" fill="none" stroke="#f2c14e" stroke-width="0.09"/>`;
    return s;
  }
  function pieceSvg(st, P, p, view) {
    const e = CC.eff(st, p), [x, y] = P(p.c, p.d);
    const r = p.king ? 0.72 : p.token ? 0.52 : 0.64;
    const hero = st.players[p.side].hero, cd = CARDS[p.card];
    const label = p.king ? '왕' : cd.short;
    let s = `<g class="pc" data-pid="${p.id}">`;
    s += discSvg(x, y, r, p.side, p.king, iconOf(p.card, p.king, hero), label, p.token);
    const kb = p.king ? CC.kingBase(st.cfg, hero) : null;
    const atkBase = p.king ? kb.atk : cd.atk;
    const hpBase = p.king ? kb.hp : cd.hp;
    s += statBadges(x, y, e.atk, e.hp, atkBase, hpBase, e.maxHp, p.token);
    for (let i = 0; i < 6; i++) {
      if (e.dir[i] <= 0) continue;
      const v = CC.dirVec(p.side, i), [nx, ny] = P(p.c + v[0], p.d + v[1]);
      const ux = (nx - x) / 1.732, uy = (ny - y) / 1.732, bx = x + ux * 0.86, by = y + uy * 0.86;
      s += `<polygon points="${(bx + ux * 0.2).toFixed(2)},${(by + uy * 0.2).toFixed(2)} ${(bx - uy * 0.14).toFixed(2)},${(by + ux * 0.14).toFixed(2)} ${(bx + uy * 0.14).toFixed(2)},${(by - ux * 0.14).toFixed(2)}" fill="#f2c14e" stroke="#2a1d10" stroke-width="0.02"/>`;
      if (e.dir[i] > 1) s += `<text class="lbl" x="${(bx + ux * 0.42).toFixed(2)}" y="${(by + uy * 0.42).toFixed(2)}" font-size="0.26" fill="#2a1d10">${e.dir[i]}</text>`;
    }
    if (p.manual) s += `<circle cx="${(x + 0.52).toFixed(2)}" cy="${(y - 0.5).toFixed(2)}" r="0.12" fill="#8a8a8a" stroke="#fff" stroke-width="0.03"/>`;
    if (p.hold) { const hx = x - 0.62, hy = y - 0.62; s += `<g class="holdmk"><rect x="${(hx - 0.17).toFixed(2)}" y="${(hy - 0.17).toFixed(2)}" width="0.34" height="0.34" rx="0.07" fill="#241a2b" stroke="#fff" stroke-width="0.03"/><rect x="${(hx - 0.09).toFixed(2)}" y="${(hy - 0.1).toFixed(2)}" width="0.06" height="0.2" fill="#fff"/><rect x="${(hx + 0.03).toFixed(2)}" y="${(hy - 0.1).toFixed(2)}" width="0.06" height="0.2" fill="#fff"/></g>`; }
    return s + '</g>';
  }
  // 가시 함정: 주인에게만 보인다
  function trapSvg(x, y) {
    const f = n => n.toFixed(2); let s = '<g pointer-events="none" opacity="0.9">';
    for (const [dx, dy] of [[-0.28, 0.12], [0, -0.1], [0.28, 0.12]]) s += `<polygon points="${f(x + dx - 0.13)},${f(y + dy + 0.18)} ${f(x + dx)},${f(y + dy - 0.22)} ${f(x + dx + 0.13)},${f(y + dy + 0.18)}" fill="#c9c9d6" stroke="#5a1020" stroke-width="0.04"/>`;
    return s + `<text class="lbl" x="${x}" y="${f(y + 0.5)}" font-size="0.22" fill="#5a1020">함정</text></g>`;
  }
  function trapViewer() { const st = S.st; if (!st || st.phase === 'over') return null; return S.mode === 'hot' ? (S.curtain ? st.active : null) : actingSide(); }
  // 나무: 풀밭 칸 위의 나무. 기물이 설 수 없다.
  function treeSvg(x, y, marked) {
    const f = n => n.toFixed(2);
    return `<g pointer-events="none"><polygon points="${hexPts(x, y, 0.97)}" fill="${marked ? 'url(#hatch)' : '#b9d68f'}" stroke="#8fae66" stroke-width="0.04"/>` +
      `<ellipse cx="${f(x + 0.05)}" cy="${f(y + 0.5)}" rx="0.55" ry="0.16" fill="#2c3d1c" opacity="0.35"/>` +
      `<rect x="${f(x - 0.09)}" y="${f(y + 0.05)}" width="0.18" height="0.45" rx="0.05" fill="#7a5132"/>` +
      `<circle cx="${f(x - 0.24)}" cy="${f(y - 0.08)}" r="0.32" fill="#3f8a3a"/>` +
      `<circle cx="${f(x + 0.25)}" cy="${f(y - 0.06)}" r="0.3" fill="#357a33"/>` +
      `<circle cx="${f(x)}" cy="${f(y - 0.36)}" r="0.36" fill="#4c9c43"/>` +
      `<circle cx="${f(x - 0.1)}" cy="${f(y - 0.48)}" r="0.14" fill="#8fd07a" opacity="0.7"/></g>`;
  }
  // 보드 위 라운드 띠: 지금 라운드, 맵 축소, 서든데스
  function roundBarHtml(st) {
    const r = st.round, c = st.cfg, play = st.phase === 'play' || st.phase === 'over';
    const marked = Object.keys(st.marked || {}).length > 0;
    let shrink;
    if (marked) shrink = `<span class="rb hot">이번 라운드가 끝나면 맵 축소 · 깜빡이는 칸이 사라집니다</span>`;
    else if (r < c.shrinkStart) shrink = `<span class="rb">맵 축소 <b>${c.shrinkStart}R</b> 끝부터${play ? ` · ${c.shrinkStart - r}라운드 남음` : ''}</span>`;
    else shrink = `<span class="rb">맵 축소 끝</span>`;
    let sudden;
    if (play && CC.inSudden(st)) sudden = `<span class="rb sd">서든데스 · 공격력 ×${c.suddenAtkMult} · 턴을 마치면 내 왕 -${CC.suddenDamage(st)}</span>`;
    else if (play && r + 1 === c.suddenStart) sudden = `<span class="rb sd soon">다음 라운드 서든데스</span>`;
    else sudden = `<span class="rb">서든데스 <b>${c.suddenStart}R</b>부터</span>`;
    return `<div class="roundbar"><span class="rnum"><b>${r}</b>라운드</span>${shrink}${sudden}</div>`;
  }

  function boardSvg(st, view, opt) {
    opt = opt || {};
    const P = projector(view);
    let s = `<svg id="${opt.id || 'board'}" class="bd" viewBox="-1.3 -1.6 ${((CC.COLS - 1) * 1.5 + 4.6).toFixed(1)} ${(CC.MAXD * 0.8660254 + 4.9).toFixed(1)}" role="img" aria-label="육각 보드">`;
    s += `<defs><clipPath id="pclip" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".43"/></clipPath><pattern id="hatch" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.4" height="0.4" fill="#f3d0c6"/><rect width="0.18" height="0.4" fill="#e9795f"/></pattern>`;
    for (const [id, col] of [['pre', '#14315f'], ['last', '#ff8a3d'], ['atk', '#d7263d']])
      s += `<marker id="m-${id}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${col}"/></marker>`;
    s += `</defs>`;
    const hl = opt.hl || {};
    for (const x of CC.ALL_CELLS) {
      const [px, py] = P(x.c, x.d), k = CC.key(x.c, x.d);
      if (st.removed[k]) { s += `<polygon points="${hexPts(px, py, 0.97)}" fill="#1a1220" stroke="#4a3a55" stroke-width="0.03" stroke-dasharray="0.1 0.1"/>`; continue; }
      if (st.trees && st.trees[k]) { s += treeSvg(px, py, st.marked[k] || (st.treeMarked && st.treeMarked[k])); continue; }
      const da = CC.depth('A', x.d), db = CC.depth('B', x.d), z = da < db ? 'zA' : db < da ? 'zB' : ''; // 보드를 정확히 반반(32칸씩, 가운데 줄 5칸 중립)
      s += `<polygon class="cell ${z}${st.marked[k] ? ' marked' : ''}" points="${hexPts(px, py, 0.97)}" data-c="${x.c}" data-d="${x.d}"/>`;
      if (hl.range && hl.range.has(k)) s += `<polygon class="hl" style="fill:#e5484d;opacity:.2" points="${hexPts(px, py, 0.9)}"/>`;
      if (hl.cells && hl.cells.has(k)) s += `<polygon class="hl" points="${hexPts(px, py, 0.78)}"/>`;
      const tv = opt.id === 'art' ? undefined : trapViewer();
      if (tv !== undefined && (st.traps || []).some(t => t.c === x.c && t.d === x.d && (tv === null || t.side === tv))) s += trapSvg(px, py);
    }
    if (opt.showLast && st.lastEvents && st.lastEvents.length) s += evSvg(st, P, st.lastEvents, 'last');
    for (const p of st.pieces) s += pieceSvg(st, P, p, view);
    if (opt.id !== 'art') for (const k of new Set([...Object.keys(st.marked || {}), ...Object.keys(st.treeMarked || {})])) {
      if (st.removed[k]) continue;
      const [c, d] = k.split(',').map(Number), [x, y] = P(c, d);
      s += `<polygon class="doom" points="${hexPts(x, y, 0.93)}"/>`;
    }
    for (const p of st.pieces) {
      const [x, y] = P(p.c, p.d);
      if (hl.sel === p.id) s += `<polygon class="hl sel" points="${hexPts(x, y, 0.92)}"/>`;
      if (hl.atk && hl.atk.has(p.id)) s += `<polygon class="hl atk" points="${hexPts(x, y, 0.92)}"/>`;
      if (hl.cand && hl.cand.has(p.id)) s += `<polygon class="hl sel" style="stroke:#57c785" points="${hexPts(x, y, 0.92)}"/>`;
      if (hl.chosen && hl.chosen.has(p.id)) s += `<polygon class="hl sel" style="stroke-width:.2" points="${hexPts(x, y, 0.92)}"/>`;
    }
    if (hl.dest) { const [x, y] = P(hl.dest.c, hl.dest.d); s += `<polygon class="hl sel" points="${hexPts(x, y, 0.92)}" style="stroke-dasharray:.2 .12"/>`; }
    if (opt.preview && opt.preview.length) s += evSvg(st, P, opt.preview, 'pre');
    if (opt.compass) {
      const { c, d, side } = opt.compass, [cx, cy] = P(c, d);
      for (let i = 0; i < 6; i++) {
        const v = CC.dirVec(side, i), [nx, ny] = P(c + v[0], d + v[1]);
        const ux = (nx - cx) / 1.732, uy = (ny - cy) / 1.732, bx = cx + ux * 1.25, by = cy + uy * 1.25;
        s += `<g class="cmp" data-dir="${i}"><circle cx="${bx.toFixed(2)}" cy="${by.toFixed(2)}" r="0.55" fill="#2a1d10" opacity="0.85"/>`;
        s += `<polygon points="${(bx + ux * 0.4).toFixed(2)},${(by + uy * 0.4).toFixed(2)} ${(bx - uy * 0.3).toFixed(2)},${(by + ux * 0.3).toFixed(2)} ${(bx + uy * 0.3).toFixed(2)},${(by - ux * 0.3).toFixed(2)}"/>`;
        s += `<text class="lbl" x="${(bx - ux * 0.18).toFixed(2)}" y="${(by - uy * 0.18).toFixed(2)}" font-size="0.27" fill="#fff">${CC.DIR_NAMES[i]}</text></g>`;
      }
    }
    return s + '</svg>';
  }

  // 슝슝 전령이 즉시 행동시킬 수 있는 아군
  const pickOf = (st, side) => { const pd = S.pending, h = pd && st.players[side].hand.find(x => x.uid === pd.uid); return h ? CC.pickCands(st, side, h.id, pd.at) : { pids: [], cells: [] }; };
  const heraldCands = (st, side) => pickOf(st, side).pids;
  // 칸 지정 주문의 반경
  function spellRadius(st, side, pd) { return pd.cardId === 'whirl' ? 1 : pd.cardId === 'fireball' ? (st.players[side].mastery[pd.uid] || 0) : 0; }
  // ── 하이라이트 계산 ──
  function highlights() {
    const st = S.st, hl = { cells: new Set(), atk: new Set(), cand: new Set(), chosen: new Set(), range: null, sel: S.sel, dest: null };
    const pd = S.pending, side = actingSide();
    const add = cells => cells.forEach(x => hl.cells.add(CC.key(x.c, x.d)));
    let compass = null;
    if (pd && canAct()) {
      if (pd.k === 'place') add(CC.unitCells(st, side, true));
      else if (pd.k === 'play') {
        const info = pd.info;
        if (info.kind === 'cell') {
          if (info.ally && pd.at) { hl.dest = pd.at; const pc = pickOf(st, side); pc.pids.forEach(id => hl.cand.add(id)); add(pc.cells); }
          else add(info.cells);
        } else if (info.kind === 'emptyCell') add(info.cells);
        else if (info.kind === 'cells2') {
          const ch = pd.cells || [];
          if (!ch.length) add(info.cells);
          else { hl.dest = ch[0]; add(info.cells.filter(x => CC.hexDist(x, ch[0]) === 1)); }
        } else if (info.kind === 'anyCell') {
          add(CC.ALL_CELLS.filter(x => !st.removed[CC.key(x.c, x.d)] && !(st.trees && st.trees[CC.key(x.c, x.d)])));
          if (pd.at) {
            const r = spellRadius(st, side, pd);
            hl.dest = pd.at;
            hl.range = new Set(CC.ALL_CELLS.filter(x => CC.hexDist(x, pd.at) <= r).map(x => CC.key(x.c, x.d)));
          }
        } else if (['piece', 'pieceDir', 'pieceEx', 'multi'].includes(info.kind)) {
          if (pd.pid == null) info.pids.forEach(id => hl.cand.add(id));
          if (pd.pid != null) hl.chosen.add(pd.pid);
          (pd.pids || []).forEach(id => hl.chosen.add(id));
          if (info.kind === 'pieceDir' && pd.pid != null) { const p = CC.pieceById(st, pd.pid); if (p) compass = { c: p.c, d: p.d, side }; }
        } else if (info.kind === 'dir') { const k = CC.kingOf(st, side); if (k) compass = { c: k.c, d: k.d, side }; }
      } else if (pd.k === 'manual') {
        const p = CC.pieceById(st, pd.pid);
        if (p) {
          hl.sel = p.id;
          if (!pd.to) add(CC.reachable(st, p));
          else hl.dest = pd.to;
          CC.attackablesFrom(st, p, pd.to || { c: p.c, d: p.d, n: 0 }).forEach(id => hl.atk.add(id));
        }
      } else if (pd.k === 'upgrade' && pd.stat === 'rng') {
        const p = CC.pieceById(st, pd.pid); if (p) compass = { c: p.c, d: p.d, side };
      }
    }
    if (!pd && S.sel && S.showRange) {
      const p = CC.pieceById(st, S.sel);
      if (p && !p.abil.includes('noAct')) {
        const e = CC.eff(st, p);
        hl.range = new Set(CC.ALL_CELLS.filter(x => !st.removed[CC.key(x.c, x.d)] && CC.inRange(st, p, x, p, e)).map(x => CC.key(x.c, x.d)));
      }
    }
    return { hl, compass };
  }

  // ── 렌더 ──
  function render() {
    if (S.screen === 'lobby') renderLobby();
    else if (S.screen === 'stats') renderStats();
    else renderGame();
    renderOverlay();
    if (S.screen === 'game') playFx(S.st); else if (FX.layer) FX.layer.innerHTML = '';
    if (S.screen === 'game') phaseBanner(S.st);
    if (S.screen === 'game' && S.pending && S.pending.uid) showSyn(S.pending.uid);
  }

  // ── 페이즈·턴 안내: 배치 페이즈, 멀리건, 'N라운드 · 내 턴'을 화면 가운데에 잠깐 띄운다(전투 재생이 끝난 뒤) ──
  function phaseBanner(st) {
    if (!st || st.phase === 'over' || (S.mode === 'hot' && S.curtainFor)) return;
    const key = (S.meta && S.meta.id) + '|' + st.phase + '|' + (st.phase === 'play' ? st.round + st.active : '');
    if (key === S.bannerKey) return;
    S.bannerKey = key;
    let big, sub;
    if (st.phase === 'place') { big = '배치 페이즈'; sub = '뒤 1줄에 시작 기물을 놓으세요'; }
    else if (st.phase === 'mulligan') { big = '멀리건'; sub = '바꿀 카드를 고르세요'; }
    else {
      const mine = S.mode === 'hot' || st.active === actingSide(), pl = st.players[st.active];
      big = mine ? (S.mode === 'hot' ? CC.sideName(st, st.active) + ' 턴' : '내 턴') : '상대 턴';
      sub = `${st.round}라운드 · ${pl.turn}턴째 · 행동권 ${pl.ap}`;
    }
    const show = () => {
      document.querySelectorAll('.pbanner').forEach(e => e.remove());
      const el = document.createElement('div');
      el.className = 'pbanner' + (st.phase === 'play' && !(S.mode === 'hot' || st.active === actingSide()) ? ' foe' : '');
      el.setAttribute('role', 'status');
      el.innerHTML = `<b>${esc(big)}</b><span>${esc(sub)}</span>`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), RM ? 900 : 1500);
    };
    const wait = Math.max(0, FX.until - Date.now());
    if (wait) setTimeout(show, wait); else show();
  }
  // ── 연출: 공격·사망 (아이콘을 넣기 전 임시 연출) ──
  // 상태가 바뀔 때(st.seq) 직전 이벤트를 차례로 재생한다. 보드를 다시 그려도 지워지지 않도록
  // 보드 위에 겹친 별도 SVG(#fxlayer)에 그린다. 피해가 클수록 크고 세게.
  const RM = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const NS = 'http://www.w3.org/2000/svg';
  const FX = { seq: null, gid: null, until: 0, layer: null };
  const FXCOL = { spell: '#b98cff', bomb: '#ff9a3c', wheel: '#f4ead2', sudden: '#ff3d6e', spike: '#e6e6f0' };
  function svgEl(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function anim(e, kf, opt) {
    if (!e.animate) return null;
    return e.animate(kf, Object.assign({ fill: 'forwards', easing: 'cubic-bezier(.2,.8,.25,1)' }, opt));
  }
  const later = (ms, fn) => setTimeout(fn, ms);
  const drop = (e, ms) => later(ms, () => e.remove());
  function fxLayer() {
    const bd = document.getElementById('board'); if (!bd) return null;
    let L = FX.layer;
    if (!L || !L.isConnected) {
      L = svgEl('svg', { id: 'fxlayer', 'aria-hidden': 'true' });
      document.body.appendChild(L); FX.layer = L;
    }
    L.setAttribute('viewBox', bd.getAttribute('viewBox'));
    const r = bd.getBoundingClientRect();
    Object.assign(L.style, { left: (r.left + scrollX) + 'px', top: (r.top + scrollY) + 'px', width: r.width + 'px', height: r.height + 'px' });
    return L;
  }
  // ── 전투 재생: 직전 상태에서 시작해 이벤트를 하나씩 보드에 반영하며 보여 준다(오토배틀러처럼) ──
  // 진군 → 공격(돌진·투사체·피해 숫자) → 사망을 한 동작씩. 보드를 누르면 건너뛴다.
  const RP = { timers: [] };
  const RP_K = new Set(['move', 'atk', 'sudden', 'die', 'summon', 'deploy', 'blast', 'trap', 'treebreak', 'shrink']);
  function endReplay(silent) {
    RP.timers.forEach(clearTimeout); RP.timers = [];
    if (!S.replay) return;
    S.replay = null; FX.until = Date.now() + 100;
    if (!silent) render();
  }
  function rpDraw() {
    const w = document.getElementById('bwrap');
    if (w && S.replay) w.innerHTML = boardSvg(S.replay.v, viewSide(), {});
  }
  function startReplay(base, st) {
    endReplay(true);
    if (!S.fxReplay || !base || base.seq !== st.seq - 1 || st.phase === 'place') return false;
    const evs = (st.lastEvents || []).filter(e => RP_K.has(e.k));
    if (!evs.some(e => e.k === 'move' || e.k === 'atk' || e.k === 'die')) return false;
    const V = CC.clone(base);
    S.replay = { v: V, seq: st.seq };
    const P = projector(viewSide()), pc = id => document.querySelector(`#board .pc[data-pid="${id}"]`);
    const at = (ms, fn) => RP.timers.push(setTimeout(() => { if (S.replay && S.replay.v === V) fn(); }, ms));
    let t = 250;
    for (const e of evs) {
      const start = t;
      if (e.k === 'move') {
        const path = e.path || [], to = path[path.length - 1], steps = Math.max(1, path.length - 1), dur = RM ? 60 : 170 + 130 * steps;
        at(start, () => {
          const p = CC.pieceById(V, e.pid); if (!p || !to) return;
          p.c = to.c; p.d = to.d; rpDraw();
          const g = pc(p.id);
          if (g && !RM) { const [tx, ty] = P(to.c, to.d); anim(g, path.map(q => { const [x, y] = P(q.c, q.d); return { transform: `translate(${(x - tx).toFixed(3)}px,${(y - ty).toFixed(3)}px)` }; }), { duration: dur, easing: 'ease-in-out', fill: 'none' }); }
        });
        t += dur + 80;
      } else if (e.k === 'atk' || e.k === 'sudden') {
        const to = e.to || e.at, melee = e.from && CC.hexDist(e.from, to) <= 1;
        const lunge = e.from && !RM ? 200 : 0, travel = e.from && !melee && !RM ? Math.min(240, 100 + 35 * CC.hexDist(e.from, to)) : 0;
        at(start, () => {
          const L = fxLayer(); if (!L) return;
          // 공격자가 목표 쪽으로 몸을 내밀었다가 돌아온다
          const atkr = e.from && V.pieces.find(q => q.c === e.from.c && q.d === e.from.d), g = atkr && pc(atkr.id);
          if (g && lunge) {
            const [fx, fy] = P(e.from.c, e.from.d), [tx, ty] = P(to.c, to.d), k = melee ? 0.45 : 0.18;
            anim(g, [{ transform: 'none' }, { transform: `translate(${((tx - fx) * k).toFixed(3)}px,${((ty - fy) * k).toFixed(3)}px)`, offset: 0.55 }, { transform: 'none' }], { duration: lunge * 2, easing: 'ease-in-out', fill: 'none' });
          }
          const hitAt = melee ? lunge * 0.55 : lunge * 0.4;
          at(start + hitAt + travel, () => { const q = CC.pieceById(V, e.tid); if (q) { q.dmg += e.dmg; rpDraw(); } });
          at(start + hitAt, () => { const L2 = fxLayer(); if (L2) hitFx(L2, P, melee ? Object.assign({}, e, { from: null }) : e, travel, null); });
        });
        t += lunge * 0.55 + travel + 360 + Math.min(e.dmg, 10) * 26;
      } else if (e.k === 'die') {
        at(start, () => {
          const L = fxLayer(); V.pieces = V.pieces.filter(q => q.id !== e.pid); rpDraw();
          if (L) deathFx(L, P, e, ghostPiece(L, P, e));
        });
        t += RM ? 120 : e.king ? 900 : 420;
      } else if (e.k === 'summon' || e.k === 'deploy') {
        at(start, () => {
          const p = CC.pieceById(st, e.pid);
          if (p && !CC.pieceById(V, e.pid)) { V.pieces.push(CC.clone(p)); rpDraw(); const g = pc(p.id); if (g && !RM) { const [x, y] = P(p.c, p.d); g.style.transformOrigin = `${x}px ${y}px`; anim(g, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.15)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 320, fill: 'none' }); } }
        });
        t += 300;
      } else if (e.k === 'blast') { at(start, () => { const L = fxLayer(); if (L) blastFx(L, P, e); }); t += 260; }
      else if (e.k === 'trap') { at(start, () => { const L = fxLayer(); if (L) trapFx(L, P, e); }); t += 220; }
      else if (e.k === 'treebreak') { at(start, () => { const L = fxLayer(); e.cells.forEach(k => { delete V.trees[k]; if (L) { const [c, d] = k.split(',').map(Number); leafFx(L, P, c, d); } }); rpDraw(); }); t += 380; }
      else if (e.k === 'shrink') { at(start, () => { e.cells.forEach(k => { V.removed[k] = true; delete V.marked[k]; }); rpDraw(); shake(4); }); t += 520; }
    }
    at(t + 250, () => endReplay());
    FX.until = Date.now() + t + 400;
    return true;
  }
  function playFx(st) {
    if (!st) return;
    const gid = S.meta && S.meta.id;
    if (FX.gid !== gid) { FX.gid = gid; FX.seq = null; FX.base = null; endReplay(true); }
    if (FX.seq === st.seq || (S.mode === 'hot' && S.curtainFor)) return; // 가림막 뒤에서는 아껴 뒀다가 재생
    FX.seq = st.seq;
    const base = FX.base; FX.base = CC.clone(st);
    if (startReplay(base, st)) return;
    const evs = (st.lastEvents || []).filter(e => ((e.k === 'atk' || e.k === 'sudden') && e.dmg > 0) || e.k === 'die' || e.k === 'blast' || e.k === 'trap' || e.k === 'treebreak');
    if (!evs.length) return;
    const L = fxLayer(); if (!L) return;
    const P = projector(viewSide());
    const gap = Math.max(80, Math.min(260, 2600 / evs.length));
    // 죽은 기물은 이미 보드에서 빠졌다: 죽는 순간까지 유령 사본을 세워 둔다
    const ghosts = {};
    for (const e of evs) if (e.k === 'die') ghosts[e.pid] = ghostPiece(L, P, e);
    let t = 40;
    for (const e of evs) {
      const at = t;
      if (e.k === 'atk' || e.k === 'sudden') {
        const dmg = e.dmg, travel = e.from && !RM ? Math.min(220, 90 + 30 * CC.hexDist(e.from, e.to)) : 0;
        later(at, () => hitFx(L, P, e, travel, ghosts[e.tid]));
        t += gap + travel + Math.min(dmg, 10) * 14; // 큰 타격일수록 잠깐 더 멈춘다(히트스톱)
      } else if (e.k === 'blast') {
        later(at, () => blastFx(L, P, e)); t += gap * 0.6;
      } else if (e.k === 'trap') {
        later(at, () => trapFx(L, P, e)); t += gap * 0.3;
      } else if (e.k === 'treebreak') {
        later(at, () => e.cells.forEach(k => { const [c, d] = k.split(',').map(Number); leafFx(L, P, c, d); })); t += gap;
      } else if (e.k === 'die') {
        later(at, () => deathFx(L, P, e, ghosts[e.pid])); t += gap * 0.7;
      }
    }
    FX.until = Date.now() + t + 450;
  }
  function ghostPiece(L, P, e) {
    const [x, y] = P(e.at.c, e.at.d), r = e.king ? 0.72 : e.token ? 0.52 : 0.64;
    const g = svgEl('g', { class: 'ghost' }, L);
    g.style.transformOrigin = `${x}px ${y}px`;
    const hero = S.st && S.st.players[e.side].hero;
    g.innerHTML = discSvg(x, y, r, e.side, e.king, iconOf(e.card, e.king, hero), e.king ? '왕' : (CARDS[e.card] ? CARDS[e.card].short : '?'), e.token);
    return g;
  }
  function shake(dmg) {
    const w = document.getElementById('bwrap'); if (!w || RM) return;
    const a = Math.min(1.5 + dmg * 1.5, 16), n = 6, kf = [];
    for (let i = 0; i < n; i++) { const f = a * (1 - i / n); kf.push({ transform: `translate(${((i % 2 ? -1 : 1) * f * (0.6 + Math.random() * 0.4)).toFixed(1)}px,${((Math.random() - 0.5) * f).toFixed(1)}px)` }); }
    kf.push({ transform: 'none' });
    anim(w, kf, { duration: Math.min(140 + dmg * 28, 460), easing: 'linear', fill: 'none' });
  }
  function hitFx(L, P, e, travel, ghost) {
    const dmg = e.dmg, to = e.to || e.at, [tx, ty] = P(to.c, to.d);
    const col = FXCOL[e.k === 'sudden' ? 'sudden' : e.fx] || '#ffd23f';
    if (e.from && travel) {
      const [fx, fy] = P(e.from.c, e.from.d);
      const ln = svgEl('line', { x1: fx, y1: fy, x2: tx, y2: ty, stroke: col, 'stroke-width': Math.min(0.06 + dmg * 0.025, 0.32), 'stroke-linecap': 'round', opacity: 0.85, pathLength: 1, 'stroke-dasharray': '0.35 1' }, L);
      anim(ln, [{ strokeDashoffset: 0.35 }, { strokeDashoffset: -1 }], { duration: travel + 80, easing: 'ease-in' });
      drop(ln, travel + 100);
      const ball = svgEl('circle', { cx: 0, cy: 0, r: Math.min(0.1 + dmg * 0.025, 0.34), fill: '#fff', stroke: col, 'stroke-width': 0.06 }, L);
      anim(ball, [{ transform: `translate(${fx}px,${fy}px)` }, { transform: `translate(${tx}px,${ty}px)` }], { duration: travel, easing: 'ease-in' });
      drop(ball, travel);
    }
    later(travel, () => impact(L, P, tx, ty, dmg, col, e, ghost));
  }
  function impact(L, P, x, y, dmg, col, e, ghost) {
    const big = dmg >= 5, huge = dmg >= 8;
    // 맞은 기물: 뒤로 밀렸다 돌아오며 번쩍
    const tgt = ghost || document.querySelector(`#board .pc[data-pid="${e.tid}"]`);
    if (tgt && !RM) {
      let ux = 0, uy = -1;
      if (e.from) { const [fx, fy] = P(e.from.c, e.from.d); const L0 = Math.hypot(x - fx, y - fy) || 1; ux = (x - fx) / L0; uy = (y - fy) / L0; }
      const k = Math.min(0.08 + dmg * 0.04, 0.5);
      tgt.style.transformOrigin = `${x}px ${y}px`;
      anim(tgt, [{ transform: 'none', opacity: 1 }, { transform: `translate(${ux * k}px,${uy * k}px) scale(${1 + Math.min(dmg, 10) * 0.02})`, opacity: 0.35, offset: 0.25 }, { transform: 'none', opacity: 1 }], { duration: 220 + Math.min(dmg, 10) * 20, fill: 'none' });
    }
    if (!RM) {
      // 충격 고리
      const R = 0.55 + Math.min(dmg, 12) * 0.13;
      const ring = svgEl('circle', { cx: x, cy: y, r: R, fill: 'none', stroke: col, 'stroke-width': big ? 0.12 : 0.07 }, L);
      ring.style.transformOrigin = `${x}px ${y}px`;
      anim(ring, [{ transform: 'scale(.35)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 320 + dmg * 18 });
      drop(ring, 420 + dmg * 18);
      // 별 모양 섬광 (3 이상)
      if (dmg >= 3) {
        const n = 8, r1 = 0.35 + dmg * 0.06, r2 = r1 * 0.45, pts = [];
        for (let i = 0; i < n * 2; i++) { const a = Math.PI * i / n + Math.random() * 0.2, rr = i % 2 ? r2 : r1; pts.push((x + Math.cos(a) * rr).toFixed(2) + ',' + (y + Math.sin(a) * rr).toFixed(2)); }
        const star = svgEl('polygon', { points: pts.join(' '), fill: huge ? '#fff' : '#ffe9a8', stroke: col, 'stroke-width': 0.05 }, L);
        star.style.transformOrigin = `${x}px ${y}px`;
        anim(star, [{ transform: 'scale(.2) rotate(0deg)', opacity: 1 }, { transform: `scale(1.15) rotate(${20 + dmg * 3}deg)`, opacity: 0.95, offset: 0.35 }, { transform: 'scale(1.3) rotate(40deg)', opacity: 0 }], { duration: 260 + dmg * 22 });
        drop(star, 300 + dmg * 22);
      }
      // 파편
      const cnt = Math.min(4 + dmg * 2, 26);
      for (let i = 0; i < cnt; i++) {
        const a = Math.random() * Math.PI * 2, dist = (0.45 + Math.random() * 0.5) * (0.7 + Math.min(dmg, 12) * 0.14);
        const sp = svgEl('circle', { cx: x, cy: y, r: (0.04 + Math.random() * 0.05) * (big ? 1.5 : 1), fill: i % 3 ? col : '#fff' }, L);
        anim(sp, [{ transform: 'translate(0,0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist + 0.25}px)`, opacity: 0 }], { duration: 380 + Math.random() * 260 + dmg * 10, easing: 'cubic-bezier(.1,.7,.3,1)' });
        drop(sp, 700 + dmg * 10);
      }
      // 큰 타격: 화면 번쩍 + 흔들림
      if (big) {
        const vb = L.viewBox.baseVal;
        const fl = svgEl('rect', { x: vb.x, y: vb.y, width: vb.width, height: vb.height, fill: huge ? '#fff' : '#ffe2c4' }, L);
        anim(fl, [{ opacity: Math.min(0.15 + dmg * 0.035, 0.5) }, { opacity: 0 }], { duration: 160 + dmg * 12, easing: 'ease-out' });
        drop(fl, 200 + dmg * 12);
      }
      shake(dmg);
    }
    // 피해 숫자: 클수록 크고 붉게, 튀어나왔다가 떠오른다
    const fs = Math.min(0.42 + dmg * 0.1, 1.5);
    const fill = dmg >= 6 ? '#ff3b2f' : dmg >= 3 ? '#ffc93c' : '#ffffff';
    const g = svgEl('g', { class: 'dmgnum' }, L);
    g.style.transformOrigin = `${x}px ${y - 0.7}px`;
    const tx = svgEl('text', { x, y: y - 0.7, 'font-size': fs, fill, stroke: '#2a1020', 'stroke-width': 0.06 + fs * 0.08 }, g);
    tx.textContent = '-' + dmg;
    if (dmg >= 6) { const lb = svgEl('text', { x, y: y - 0.7 - fs * 0.85, 'font-size': 0.36, fill: '#fff', stroke: '#2a1020', 'stroke-width': 0.08 }, g); lb.textContent = dmg >= 10 ? '치명타!!' : '강타!'; }
    const pop = RM ? 1 : 1.25 + Math.min(dmg, 10) * 0.07;
    anim(g, [{ transform: `scale(${pop * 0.6})`, opacity: 0 }, { transform: `scale(${pop})`, opacity: 1, offset: 0.12 }, { transform: 'scale(1) translate(0,-0.1px)', opacity: 1, offset: 0.35 }, { transform: 'scale(1) translate(0,-0.8px)', opacity: 0 }], { duration: 900 + Math.min(dmg, 10) * 40, easing: 'ease-out' });
    drop(g, 1000 + Math.min(dmg, 10) * 40);
  }
  function blastFx(L, P, e) {
    if (RM) return;
    const [x, y] = P(e.at.c, e.at.d), R = (e.r + 0.5) * 1.6;
    const c = svgEl('circle', { cx: x, cy: y, r: R, fill: e.fx === 'whirl' ? '#8fd3ff' : '#ff8a3d', opacity: 0 }, L);
    c.style.transformOrigin = `${x}px ${y}px`;
    anim(c, [{ transform: 'scale(.1)' + (e.fx === 'whirl' ? ' rotate(0deg)' : ''), opacity: 0.55 }, { transform: 'scale(1)' + (e.fx === 'whirl' ? ' rotate(200deg)' : ''), opacity: 0 }], { duration: 420 });
    drop(c, 460);
  }
  function trapFx(L, P, e) {
    if (RM) return;
    const [x, y] = P(e.at.c, e.at.d);
    for (let i = 0; i < 5; i++) {
      const dx = (i - 2) * 0.2, sp = svgEl('polygon', { points: `${x + dx - 0.1},${y + 0.3} ${x + dx},${y - 0.35} ${x + dx + 0.1},${y + 0.3}`, fill: '#e6e6f0', stroke: '#5a1020', 'stroke-width': 0.04 }, L);
      sp.style.transformOrigin = `${x + dx}px ${y + 0.3}px`;
      anim(sp, [{ transform: 'scaleY(0)', opacity: 1 }, { transform: 'scaleY(1.3)', opacity: 1, offset: 0.3 }, { transform: 'scaleY(1)', opacity: 0 }], { duration: 520 });
      drop(sp, 560);
    }
  }
  function leafFx(L, P, c, d) {
    if (RM) return;
    const [x, y] = P(c, d);
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, dist = 0.6 + Math.random() * 0.7;
      const lf = svgEl('ellipse', { cx: x, cy: y, rx: 0.12, ry: 0.07, fill: i % 3 ? '#4c9c43' : '#8a5a32' }, L);
      anim(lf, [{ transform: 'translate(0,0) rotate(0deg)', opacity: 1 }, { transform: `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist + 0.4}px) rotate(${Math.random() * 360}deg)`, opacity: 0 }], { duration: 700 + Math.random() * 300 });
      drop(lf, 1050);
    }
  }
  function deathFx(L, P, e, g) {
    const [x, y] = P(e.at.c, e.at.d), col = COL[e.side], heavy = e.king ? 2 : 1;
    if (g) {
      if (RM) { anim(g, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 }); drop(g, 320); }
      else {
        anim(g, [{ transform: 'scale(1) rotate(0deg)', opacity: 1 }, { transform: 'scale(1.25) rotate(-8deg)', opacity: 1, offset: 0.25 }, { transform: 'scale(.15) rotate(30deg)', opacity: 0 }], { duration: 420 * heavy, easing: 'ease-in' });
        drop(g, 440 * heavy);
      }
    }
    if (RM) return;
    // 조각이 흩어지고 연기 고리가 퍼진다
    const n = 7 * heavy;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + Math.random() * 0.5, d = (0.8 + Math.random() * 0.7) * heavy;
      const s = 0.12 + Math.random() * 0.12;
      const sh = svgEl('polygon', { points: `${x},${y - s} ${x + s},${y + s * 0.7} ${x - s},${y + s * 0.6}`, fill: i % 2 ? col : '#fff', stroke: '#2a1d10', 'stroke-width': 0.02 }, L);
      sh.style.transformOrigin = `${x}px ${y}px`;
      anim(sh, [{ transform: 'translate(0,0) rotate(0deg)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d + 0.5}px) rotate(${(Math.random() - 0.5) * 540}deg)`, opacity: 0 }], { duration: 600 + Math.random() * 300, easing: 'cubic-bezier(.15,.7,.35,1)', delay: 120 });
      drop(sh, 1050);
    }
    const smoke = svgEl('circle', { cx: x, cy: y, r: 0.7 * heavy, fill: '#d9cfe0', opacity: 0 }, L);
    smoke.style.transformOrigin = `${x}px ${y}px`;
    anim(smoke, [{ transform: 'scale(.3)', opacity: 0.5 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 600, delay: 140, easing: 'ease-out' });
    drop(smoke, 800);
    if (e.king) shake(9);
  }

  function heroPicker(which, title, sub) {
    const cur = which === 'A' ? S.heroA : S.heroB;
    return `<div class="pickrow"><h2>${title}</h2><div class="sub">${sub}</div><div class="heroes">` +
      Object.entries(HEROES).map(([id, h]) => `<button class="herocard" data-act="hero" data-w="${which}" data-h="${id}" aria-pressed="${cur === id}">
        <b><span class="dot" style="background:${h.color}"></span> ${esc(h.name)}</b><span>${esc(h.desc)}</span></button>`).join('') +
      `</div><div class="deckline"><button class="btn sm" data-act="deckedit" data-h="${cur}">덱 편집</button><span class="sub">${esc(HEROES[cur].name)} · ${deckIsCustom(cur) ? '내 덱' : '추천 덱'} ${CC.DECK_RULES.size}장</span></div></div>`;
  }
  let lobbyArt = null;
  function makeLobbyArt() {
    try {
      const st = CC.newGame({ heroA: 'chessking', heroB: 'acrobat' });
      let guard = 0;
      while (st.phase !== 'over' && (st.phase !== 'play' || st.round < 3) && guard++ < 60) BOT.playTurn(st, st.active);
      if (st.phase !== 'play') return '';
      return boardSvg(st, 'A', { id: 'art', preview: CC.preview(st, st.active) }).replace('class="bd"', 'class="bd hero-art"');
    } catch (e) { return ''; }
  }
  function renderLobby() {
    if (lobbyArt === null) lobbyArt = makeLobbyArt();
    const n = S.net, online = NET.available();
    let netHtml = '';
    if (NET.role === 'host') {
      const link = location.origin + location.pathname + '#join-' + n.code;
      netHtml = `<div class="netbox"><span class="sub">방 코드</span><span class="code">${esc(n.code)}</span></div>
        <div class="netbox"><button class="btn sm" data-act="copylink" data-link="${esc(link)}">초대 링크 복사</button>
        <span class="sub">${n.status === 'connected' ? (n.guestHero ? '상대 입장 — ' + esc(HEROES[n.guestHero].name) : '상대 입장') : n.status === 'waiting' ? '상대를 기다리는 중…' : '연결 준비 중…'}</span></div>
        <div class="netbox"><button class="btn pri" data-act="hoststart" ${n.status === 'connected' && n.guestHero ? '' : 'disabled'}>게임 시작</button><button class="btn sm warn" data-act="netclose">방 닫기</button></div>`;
    } else if (NET.role === 'guest') {
      netHtml = `<div class="netbox"><span class="sub">${n.status === 'connected' ? '입장 완료 — 방장이 시작하기를 기다리는 중' + (n.hostHero ? ' (상대: ' + esc(HEROES[n.hostHero].name) + ')' : '') : '방 ' + esc(n.code) + '에 연결 중…'}</span></div>
        <div class="netbox"><button class="btn sm" data-act="reconnect">다시 연결</button><button class="btn sm warn" data-act="netclose">나가기</button></div>`;
    } else {
      netHtml = `<div class="row"><button class="btn pri" data-act="host" ${online ? '' : 'disabled'}>방 만들기</button></div>
        <div class="netbox"><input id="joincode" placeholder="방 코드" maxlength="5" value="${esc(S.joinCode)}" style="width:120px;text-transform:uppercase" aria-label="방 코드"><button class="btn" data-act="join" ${online ? '' : 'disabled'}>참가</button></div>
        ${online ? '' : '<div class="sub">온라인 모듈을 불러오지 못했습니다. 네트워크를 확인하세요.</div>'}`;
    }
    const cfgRows = Object.entries(D.CFG_LABELS).map(([k, [lab, mn, mx, step]]) =>
      `<label>${lab}<input type="number" data-cfg="${k}" min="${mn}" max="${mx}" step="${step || 1}" value="${S.cfg[k]}"></label>`).join('') +
      `<label>턴 타이머<input type="checkbox" data-cfgb="timer" ${S.cfg.timer ? 'checked' : ''}></label>
       <label>후공에게 동전 지급<input type="checkbox" data-cfgb="secondCoin" ${S.cfg.secondCoin ? 'checked' : ''}></label>
       <label>행동권으로 기본 강화(영웅 능력)<input type="checkbox" data-cfgb="upgradeAction" ${S.cfg.upgradeAction ? 'checked' : ''}></label>
       <label>링크봇 강화가 나중 로봇에도 적용<input type="checkbox" data-cfgb="linkbotFuture" ${S.cfg.linkbotFuture ? 'checked' : ''}></label>
       <label>같은 기물은 한 턴에 '행동' 1번<input type="checkbox" data-cfgb="manualOncePerPiece" ${S.cfg.manualOncePerPiece ? 'checked' : ''}></label>`;
    app.innerHTML = `<div class="lobby">
      <div class="hero-band">
        <div><h1>카드체스</h1>
          <p class="lead">육각 보드에 카드를 기물로 내면, 턴이 끝날 때 기물이 스스로 진군하고 공격합니다. 다음 움직임을 읽고 행동권 몇 개로 판을 비틀어 상대 왕을 쓰러뜨리세요.</p>
          <p class="sub" style="margin-top:10px">웹 MVP · 수치는 모두 첫 테스트용 임시값입니다.</p></div>
        ${lobbyArt || ''}
      </div>
      ${heroPicker('A', '내 영웅', '같은 화면 2인에서는 아래 진영(1P), 온라인에서는 내 영웅입니다.')}
      ${heroPicker('B', '상대 영웅', '같은 화면 2인의 위 진영(2P), 또는 봇의 영웅입니다.')}
      <div class="modes">
        <div class="panel mode"><h3>같은 화면 2인</h3><p>한 기기로 번갈아 둡니다. 화면 공유(디스코드 등)로 원격 플레이에도 쓸 수 있습니다.</p>
          <label style="display:flex;gap:8px;align-items:center;margin-bottom:12px;color:var(--ink)"><input type="checkbox" data-act="curtain" ${S.curtain ? 'checked' : ''} style="min-height:auto;width:20px;height:20px"> 턴마다 손패 가리기 + 보드 돌리기</label>
          <div class="row"><button class="btn pri" data-act="start" data-mode="hot">시작</button></div></div>
        <div class="panel mode"><h3>온라인 대전</h3><p>방을 만들고 코드나 링크를 친구에게 보내세요. 서버 없이 브라우저끼리 직접 연결합니다.</p>${netHtml}</div>
        <div class="panel mode"><h3>봇과 연습</h3><p>규칙을 익히거나 카드 조합을 혼자 시험합니다. 봇은 상대 영웅으로 둡니다.</p>
          <div class="row"><button class="btn pri" data-act="start" data-mode="bot">시작</button></div></div>
      </div>
      <details class="cfg panel"><summary>룰 설정 (미정 수치 조정)</summary>
        <div class="sub">바꾼 값은 이 브라우저에 저장되고, 온라인에서는 방장 설정을 씁니다. 기록에 함께 남습니다.</div>
        <div class="cfggrid">${cfgRows}</div>
        <div class="row" style="margin-top:12px"><button class="btn sm" data-act="cfgreset">기본값으로</button></div></details>
      <div class="links"><button class="btn" data-act="library">카드 라이브러리</button><button class="btn" data-act="rules">규칙 요약</button><button class="btn" data-act="stats">기록·설문 통계</button></div>
    </div>`;
  }

  function infoHtml() {
    const st = S.st, p = S.sel != null ? CC.pieceById(st, S.sel) : null;
    if (!p || S.ctx) return '';
    const e = CC.eff(st, p), cd = CARDS[p.card], mine = p.side === actingSide();
    const dirs = e.dir.map((v, i) => v ? `${CC.DIR_NAMES[i]}+${v}` : '').filter(Boolean).join(', ');
    let txt = p.king ? `${HEROES[st.players[p.side].hero].name}의 왕. 체력이 0이 되면 패배합니다. 턴 종료에 사거리 안의 적을 자동 공격하며, 이동은 '행동'으로 1칸 합니다.` + (HEROES[st.players[p.side].hero].kingLink ? ' 이어진 체스 기물 하나당 공격력 +2, 체력 +1.' : '') + (p.race === 'robot' ? ' 로봇 종족이라 링크봇의 공유 강화를 받습니다.' : '') : cd.text;
    let btns = '';
    const pd = S.pending;
    if (mine && canAct() && st.phase === 'play') {
      if (pd && pd.k === 'manual' && pd.pid === p.id) {
        btns = `<p>${pd.to ? '공격할 적(빨간 테두리)을 누르거나, 이동만 하고 끝내세요.' : '이동할 칸(초록)이나 공격할 적(빨간 테두리)을 고르세요.'}</p><div class="btns">${pd.to ? '<button class="btn sm pri" data-act="manualgo">이동만 하고 끝내기</button>' : ''}<button class="btn sm" data-act="cancel">취소</button></div>`;
      } else if (pd && pd.k === 'upgrade' && pd.pid === p.id) {
        btns = pd.stat === 'rng' ? `<p>사거리를 늘릴 방향을 보드의 화살표로 고르세요.</p><div class="btns"><button class="btn sm" data-act="cancel">취소</button></div>` :
          `<div class="btns"><button class="btn sm" data-act="upg" data-s="both">공격력·최대 체력 +1</button><button class="btn sm" data-act="upg" data-s="rng">사거리 +1 (방향)</button><button class="btn sm" data-act="cancel">취소</button></div>`;
      } else {
        const pls = st.players[p.side], ac = pls.freeActs > 0 ? 0 : st.cfg.actionCost, uc = CC.upgradeCost(st, p.side), ap = pls.ap;
        const canManual = !p.abil.includes('noAct') && !(st.cfg.manualOncePerPiece && p.manual) && ap >= ac;
        const left = CC.upgradesLeft(st, p.side);
        btns = `<div class="btns"><button class="btn sm" data-act="manual" ${canManual ? '' : 'disabled'}>행동 (${ac ? ac : '무료'})</button>${powerBtn(st, p, 'btn sm')}${!st.cfg.upgradeAction ? '' : `<button class="btn sm" data-act="upgrade" ${ap >= uc && left > 0 ? '' : 'disabled'}>강화 (${uc} · ${left}회 남음)</button>`}${p.king ? '' : `<button class="btn sm${p.hold ? ' pri' : ''}" data-act="hold" data-pid="${p.id}">${p.hold ? '제자리 해제' : '제자리 지키기'}</button>`}</div><p class="hint">기물을 우클릭하면 바로 행동·제자리 지키기를 고를 수 있습니다.</p>`;
      }
    }
    return `<div class="ppop" id="ppop" role="dialog" aria-label="기물 정보"><button class="pclose" data-act="desel" aria-label="닫기">×</button><h3><span class="dot ${p.side}"></span> ${esc(CC.nameOf(st, p))}</h3>
      <div class="kv"><span>공 <b>${e.atk}</b></span><span>체 <b>${e.hp}/${e.maxHp}</b></span><span>사거리 <b>${e.rng}</b>${dirs ? ` (${dirs})` : ''}</span><span>이동 <b>${e.mv}</b></span>${e.link ? `<span>연결 <b>${e.link}</b></span>` : ''}${p.moved ? `<span>이번 턴 이동 <b>${p.moved}</b></span>` : ''}</div>
      <p>${esc(txt)}${p.manual ? ' · 이번 턴에 행동함' : ''}${p.hold ? ' · 제자리 지키는 중(자동 이동 안 함, 공격은 함)' : ''}</p>${btns}</div>`;
  }

  // ── 카드 앞면(손패·배치 툴팁·덱 보기 공용) ──
  const SWORD_SVG = '<svg class="sw" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 2.5l-1 4.2L9 17.2l-2.2-2.2L17.3 4.5z" fill="#e9eef5" stroke="#120c16" stroke-width="1.2" stroke-linejoin="round"/><path d="M4.2 13.8l6 6M6 18l-2.6 2.6" stroke="#120c16" stroke-width="2.6" stroke-linecap="round"/><path d="M4.2 13.8l6 6" stroke="#c9932b" stroke-width="1.4" stroke-linecap="round"/></svg>';
  const SPELL_GLYPH = { castling: '⇄', masterup: '⚙', harvest: '☽', wheel: '◎', gust: '➶', bone: '✖', quake: '≋', fireball: '✹', whirl: '↻', sweep: '✦', wallup: '▦', spike: '▲', coin: '●', rally: '⚑', recruit: '✚', warband: '⚔', emergency: '✚', supply: '✉', halt: '✋', again: '↺', recover: '⟲', save: '⧗', tune: '✎', patch: '✚', boost: '▲', scope: '◎', double: '⇈', mass: '✷', overload: '⚡' };
  const KW_RE = /(연결 보너스|선언|유언|숙련|돌격|추모|흡수|토큰)(?=[:. ]|$)/g;
  const kwText = t => esc(t).replace(KW_RE, '<b class="kw">$1</b>');
  function cardFrame(cd) {
    if (cd.type === 'unit') return cd.race;
    return cd.of ? HEROES[cd.of].race : 'spell';
  }
  // tag: 'button' 또는 'span'. attrs: 바깥 요소에 붙일 속성 문자열
  function cardFace(card, side, opt = {}) {
    const st = opt.plain ? null : S.st, cd = CARDS[card.id], pl = st ? st.players[side] : null;
    const base = cd.cost === 'cfg' ? (st ? st.cfg : S.cfg).masterUpCost : cd.cost, cost = st ? CC.cardCost(st, cd) : base;
    const saved = pl?.cardUpgrades?.[card.uid], shared = pl && cd.race === 'robot' ? pl.rb : null;
    const up = k => (saved?.[k] || 0) + (shared?.[k] || 0);
    const N = pl ? (pl.mastery[card.uid] || 0) + 1 : 1;
    const ic = iconOf(card.id);
    const cls = ['card', 'f-' + cardFrame(cd), cd.type === 'spell' ? 'spell' : 'unit'];
    for (const k of ['on', 'no', 'mull', 'can']) if (opt[k]) cls.push(k);
    if (opt.cls) cls.push(opt.cls);
    const race = cd.type === 'unit' ? RACE_KO[cd.race] : '주문';
    let bot, extra = '';
    if (cd.type === 'unit') {
      const atk = cd.atk + up('atk'), hp = cd.hp + up('hp');
      const dirs = CC.DIR_NAMES.map((name, i) => { const b = (saved?.dir[i] || 0) + (shared?.dir[i] || 0); return b ? name + '+' + b : ''; }).filter(Boolean).join(' ');
      if (dirs) extra = `<span class="cdir">사거리 강화 ${esc(dirs)}</span>`;
      bot = `<span class="catk${up('atk') ? ' up' : ''}" title="공격력 ${atk}">${SWORD_SVG}<i>${atk}</i></span>
        <span class="cmv" title="사거리 ${cd.rng} · 이동 ${cd.mv}">사거리 <b>${cd.rng}</b> · 이동 <b>${cd.mv}</b></span>
        <span class="chp${up('hp') ? ' up' : ''}" title="체력 ${hp}"><i>${hp}</i></span>`;
    } else bot = `<span class="cmv">${cd.of ? esc(HEROES[cd.of].name) + ' 주문' : '공용 주문'}</span>`;
    const tag = opt.tag || 'button';
    return `<${tag} class="${cls.join(' ')}"${opt.attrs || ''}${opt.style ? ` style="${opt.style}"` : ''}>
      <span class="cgem${cost < base ? ' down' : cost > base ? ' upc' : ''}" title="비용(행동권) ${cost}"><i>${cost}</i></span>
      ${cd.hero ? '<span class="chero" title="영웅 전용 카드">영웅</span>' : ''}${opt.count ? `<span class="ccount">×${opt.count}</span>` : ''}
      <span class="cart">${ic ? `<img src="${ic}" alt="">` : `<span class="glyph${cd.type === 'unit' ? ' gtxt' : ''}" aria-hidden="true">${SPELL_GLYPH[card.id] || (cd.type === 'unit' ? esc(cd.short) : '✧')}</span>`}${cd.mastery ? `<span class="cn">N=${N}</span>` : ''}</span>
      <span class="nm">${esc(cd.name)}</span>
      <span class="tp">${esc(race)}${cd.type === 'unit' ? ' 기물' : ''}</span>
      <span class="tx"><span>${kwText(cd.text)}</span>${extra}${opt.note ? `<span class="note">${esc(opt.note)}</span>` : ''}</span>
      <span class="cbot">${bot}</span></${tag}>`;
  }

  function cardHtml(card, side, opt) {
    return cardFace(card, side, Object.assign({}, opt, { attrs: ` data-act="${opt.act || 'card'}" data-uid="${esc(card.uid)}"` }));
  }

  // 초기 배치 버튼에 마우스를 올리면 뜨는 카드 설명(손패 카드와 같은 앞면)
  function cardTipHtml(card, side, id) {
    const cd = CARDS[card.id];
    return cardFace(card, side, { tag: 'span', cls: 'ptip', attrs: ` role="tooltip" id="${esc(id)}"`, note: cd.deploy ? '초기 배치에서는 선언 효과가 발동하지 않습니다.' : '' });
  }

  function hintText() {
    const st = S.st, pd = S.pending;
    if (st.phase === 'over') return '게임이 끝났습니다.';
    if (!canAct()) {
      if (S.mode === 'bot') return '봇이 두는 중…';
      if (S.mode === 'hot') return '';
      return '상대 차례입니다. 상대 기물이 턴 끝에 어떻게 움직일지 화살표로 보입니다.';
    }
    if (st.phase === 'place') {
      const rows = CC.placementRows(st, actingSide());
      return pd ? `뒤 ${rows}줄의 파란 칸에 놓으세요.` : `덱에서 기물을 골라 뒤 ${rows}줄에 놓으세요. 비용 합계 ${st.cfg.placeBudget}까지, 주문은 낼 수 없습니다.`;
    }
    if (st.phase === 'mulligan') return '바꿀 카드를 눌러 고른 뒤 확정하세요. 한 번만 바꿀 수 있습니다.';
    if (pd && pd.k === 'play') {
      const k = pd.info.kind, nm = CARDS[pd.cardId].name;
      if (k === 'cell' && pd.info.ally) return pd.at ? `${nm}: 선언 대상(초록 테두리·초록 칸)을 고르거나 건너뛰세요.` : `${nm}: 초록 칸에 놓은 뒤, 즉시 행동할 아군을 고릅니다.`;
      if (k === 'cell') return `${nm}: 초록 칸(내 진영 뒤 3줄)에 놓으세요.`;
      if (k === 'emptyCell') return `${nm}: 함정을 숨길 빈 칸(초록)을 고르세요. 상대에게는 보이지 않습니다.`;
      if (k === 'cells2') return (pd.cells || []).length ? `${nm}: 이어진 두 번째 칸(초록)을 고르세요. 첫 칸을 다시 누르면 취소.` : `${nm}: 벽을 세울 첫 칸을 고르세요.`;
      if (k === 'anyCell') return pd.at ? `${nm}: 빨간 범위의 적이 피해를 받습니다. 같은 칸을 한 번 더 누르거나 '여기에 사용'을 누르세요.` : `${nm}: 중심 칸을 고르세요 (반경 ${spellRadius(st, actingSide(), pd)}칸).`;
      if (k === 'none') return `${nm}: 대상이 없는 카드입니다. 사용하기를 누르세요.`;
      if (k === 'dir') return `${nm}: 왕 주변 화살표로 방향을 고르세요.`;
      if (k === 'multi') return `${nm}: 서로 이어진 아군 로봇 셋을 차례로 누르세요 (${(pd.pids || []).length}/3).`;
      if (k === 'pieceDir') return pd.pid == null ? `${nm}: 밀어낼 적 기물을 고르세요.` : `${nm}: 밀어낼 방향을 화살표로 고르세요.`;
      if (k === 'pieceEx') return pd.pid == null ? `${nm}: 3 피해를 줄 기물을 고르세요.` : `${nm}: 함께 소멸시킬 손패 한 장을 누르세요.`;
      return `${nm}: 대상을 고르세요.`;
    }
    return '카드를 내거나 내 기물을 눌러 행동·강화하세요. 턴을 마치면 내 기물이 화살표대로 움직입니다.';
  }

  function renderGame() {
    const st = S.st, view = viewSide(), act = actingSide(), me = S.mode === 'hot' ? st.active : act, foe = CC.other(me);
    const { hl, compass } = highlights();
    let preview = [];
    if (S.showPreview && st.phase === 'play') preview = CC.preview(st, st.active, trapViewer() || undefined);
    const pl = st.players[me];
    const msg = S.replay ? '전투 진행 중… 보드를 누르면 건너뜁니다' : (S.msg || hintText());
    const pd = S.pending;
    const can = canAct(), play = st.phase === 'play';
    // 아래쪽: 손패 또는 초기 배치 카드(평소엔 반쯤 내려가 있고, 올리면 다 보인다)
    let zone = '', zoneCls = '';
    if (st.phase === 'place' && can) {
      const left = st.cfg.placeBudget - pl.placeSpent;
      const cnt = {}, units = [];
      for (const x of pl.deck) if (CARDS[x.id].type === 'unit') { if (!cnt[x.id]) units.push(x); cnt[x.id] = (cnt[x.id] || 0) + 1; }
      units.sort((a, b) => CARDS[a.id].cost - CARDS[b.id].cost || CARDS[a.id].name.localeCompare(CARDS[b.id].name, 'ko'));
      zone = units.length ? units.map(x => {
        const ok = CARDS[x.id].cost <= left, on = pd && pd.uid === x.uid;
        return `<button class="pick ptipwrap" data-act="placepick" data-uid="${esc(x.uid)}" aria-describedby="ptip-${esc(x.uid)}" aria-label="${esc(CARDS[x.id].name)} 비용 ${CARDS[x.id].cost}" ${ok ? '' : 'disabled'}>${cardFace(x, me, { tag: 'span', cls: 'mini', on, no: !ok, can: ok && !on, count: cnt[x.id] > 1 ? cnt[x.id] : 0 })}${cardTipHtml(x, me, 'ptip-' + x.uid)}</button>`;
      }).join('') : '<span class="sub">덱에 기물이 없습니다.</span>';
      zoneCls = 'placing' + (pd ? ' aiming' : '');
    } else if (st.phase !== 'place' && !(S.mode === 'hot' && S.curtainFor)) {
      const n = pl.hand.length;
      zone = n ? pl.hand.map((c, i) => {
        const cd = CARDS[c.id], on = pd && pd.k === 'play' && pd.uid === c.uid, afford = CC.cardCost(st, cd) <= pl.ap;
        const off = i - (n - 1) / 2, rot = n > 1 ? off * Math.min(3, 14 / n) : 0;
        return cardHtml(c, me, { on, dim: play && !afford, can: play && can && afford && !on, mull: st.phase === 'mulligan' && S.mull.has(i), style: `--r:${rot.toFixed(1)}deg;--y:${(Math.abs(off) * Math.abs(off) * 1.6).toFixed(1)}px` });
      }).join('') : '';
      zoneCls = st.phase === 'mulligan' ? 'mullup' : pd ? 'aiming' : '';
    }
    const pile = (k, label, cnt, extra) => `<button class="pile p-${k}" data-act="pile" data-k="${k}" aria-label="${label} ${cnt}장 보기"><span class="pstack"><b>${cnt}</b></span><span class="plab">${label}</span>${extra || ''}</button>`;
    const piles = st.phase === 'place' ? '' : pile('deck', '뽑을 덱', pl.deck.length) + pile('discard', '버린 덱', (pl.discard || []).length, pl.exhausted.length ? `<span class="pex">소멸 ${pl.exhausted.length}</span>` : '');
    // 오른쪽: 턴 종료·행동권·투자 (배치·멀리건 단계에서는 확정 버튼)
    let side = '';
    if (st.phase === 'place' && can) side = `<div class="apnote">남은 비용 <b>${st.cfg.placeBudget - pl.placeSpent}</b></div><button class="endbtn" data-act="placedone">배치<br>완료</button>`;
    else if (st.phase === 'mulligan' && can) side = `<button class="endbtn" data-act="mulligan">${S.mull.size ? S.mull.size + '장<br>바꾸기' : '그대로<br>확정'}</button>`;
    else if (play || st.phase === 'over') {
      const pips = Array.from({ length: Math.max(pl.ap, 3) }, (_, i) => `<i class="${i < pl.ap ? 'f' : ''}"></i>`).join('');
      const inv = pl.apBonus ? `<div class="inv"><div class="invh">아껴 둠 <span>다음 턴 행동권 +${pl.apBonus}</span></div></div>` : '';
      side = `<button class="endbtn${can ? ' ready' : ''}" data-act="end" ${can ? '' : 'disabled'}>${can ? '턴<br>종료' : '상대<br>차례'}</button>
        <div class="ap" aria-label="행동권 ${pl.ap}">${pips}</div><div class="apnote">행동권 <b>${pl.ap}</b>${pl.apBonus ? ` · 다음 +${pl.apBonus}` : ''}</div>${inv}`;
    }
    // 위쪽 가운데: 안내 + 지금 고른 카드의 사용·취소
    let ctx = '';
    if (pd && pd.k === 'play') {
      if (pd.info.kind === 'none') ctx += `<button class="btn sm pri" data-act="usecard">사용하기</button>`;
      else if (pd.info.kind === 'anyCell' && pd.at) ctx += `<button class="btn sm pri" data-act="usecell">여기에 사용</button>`;
      else if (pd.info.ally && pd.at) ctx += `<button class="btn sm pri" data-act="heraldskip">건너뛰기</button>`;
    }
    if (pd && (pd.k === 'play' || pd.k === 'place')) ctx += `<button class="btn sm" data-act="cancel">취소</button>`;
    const netWarn = (S.mode === 'guest' || S.mode === 'host') && !NET.isOpen() ? `<button class="btn sm warn" data-act="${S.mode === 'guest' ? 'reconnect' : 'noop'}">${S.mode === 'guest' ? '연결 끊김 — 다시 연결' : '상대 연결 끊김 — 기다리는 중'}</button>` : '';
    const menu = S.menu ? `<div class="hmenu">
        <label><input type="checkbox" data-tg="showPreview" ${S.showPreview ? 'checked' : ''}> 턴 종료 미리보기</label>
        <label><input type="checkbox" data-tg="showLast" ${S.showLast ? 'checked' : ''}> 직전 결과</label>
        <label><input type="checkbox" data-tg="fxReplay" ${S.fxReplay ? 'checked' : ''}> 전투 연출(한 동작씩 재생)</label>
        <label><input type="checkbox" data-tg="showRange" ${S.showRange ? 'checked' : ''}> 선택 기물 사거리</label>
        <div class="legend"><span><i style="background:#14315f"></i>이번 턴 끝 예상</span><span><i style="background:#ff8a3d"></i>직전 결과</span><span><i style="background:#ffb03a"></i>깜빡이는 칸: 다음 축소·부서질 나무</span><span><b style="color:#f6b83c">◆</b>공격 <b style="color:#e0384f">♥</b>체력 · 초록=강화, 노랑=다침</span></div>
        <div class="row"><button class="btn sm" data-act="library">카드</button><button class="btn sm" data-act="rules">규칙</button><button class="btn sm warn" data-act="concede" ${play ? '' : 'disabled'}>항복</button><button class="btn sm" data-act="tolobby">나가기</button></div></div>` : '';
    const logBox = S.showLog ? `<div class="logdrawer"><div class="who"><b>기록</b><button class="btn sm" data-act="log">닫기</button></div><ul class="loglist">${st.log.slice(-80).reverse().map(l => `<li><b>R${l.r}</b>${esc(l.t)}</li>`).join('')}</ul></div>` : '';
    app.innerHTML = `<div class="stage${zoneCls ? ' z-' + zoneCls.split(' ')[0] : ''}" id="stage">
      <div class="boardwrap${S.replay ? ' replaying' : ''}" id="bwrap">${S.replay ? boardSvg(S.replay.v, view, {}) : boardSvg(st, view, { hl, compass, preview, showLast: S.showLast })}</div>
      <div class="hud htop">
        <div class="hudl">${hudHtml(foe, false)}</div>
        <div class="hudc">${roundBarHtml(st)}<div class="status"><span class="msg${S.msgErr ? ' err' : ''}">${esc(msg)}</span>${netWarn}<div class="timer hide" id="timer"><span>-</span><div class="t"><i></i></div></div></div></div>
        <div class="hudr"><button class="btn sm${S.showLog ? ' pri' : ''}" data-act="log">기록</button><button class="btn sm${S.menu ? ' pri' : ''}" data-act="menu" aria-expanded="${S.menu ? 'true' : 'false'}">메뉴</button>${menu}</div>
      </div>
      <div class="hud hme">${hudHtml(me, true)}</div>
      ${infoHtml()}${ctxHtml()}
      <div class="sidebox">${side}</div>
      <div class="pilebox">${piles}</div>
      ${ctx ? `<div class="handctx">${ctx}</div>` : ''}
      <div class="hand ${zoneCls}" aria-label="${st.phase === 'place' ? '초기 배치할 기물' : '내 손패'}">${zone}</div>
      ${logBox}
    </div>`;
    fitHand(); placePop(); placeCtx();
  }

  // 기물 우클릭 메뉴: 행동·강화·제자리 지키기
  // 기술자 영웅 능력: 연쇄 개조(이번 턴에 손에서 쓴 카드 수만큼, 최대 3회 강화)
  function powerBtn(st, p, cls) {
    const pl = st.players[p.side];
    if (p.king || HEROES[pl.hero].power !== 'chain') return '';
    const n = Math.min(st.cfg.chainMax || 3, pl.cardsPlayed || 0), ok = !pl.powerUsed && pl.ap >= 1 && n > 0;
    return cls ? `<button class="${cls}" data-act="power" data-pid="${p.id}" ${ok ? '' : 'disabled'}>연쇄 개조 ${n}회 (1)</button>`
      : `<button data-act="power" data-pid="${p.id}" ${ok ? '' : 'disabled'}><b>연쇄 개조</b><span>${pl.powerUsed ? '이번 턴 사용함' : `이번 턴 쓴 카드 ${pl.cardsPlayed || 0}장 → ${n}회 강화 · 행동권 1`}</span></button>`;
  }
  function ctxHtml() {
    const st = S.st, c = S.ctx; if (!c) return '';
    const p = CC.pieceById(st, c.pid); if (!p) return '';
    const mine = p.side === actingSide() && canAct() && st.phase === 'play';
    const e = CC.eff(st, p);
    let items = '';
    if (mine) {
      const pl = st.players[p.side], ac = pl.freeActs > 0 ? 0 : st.cfg.actionCost, uc = CC.upgradeCost(st, p.side), left = CC.upgradesLeft(st, p.side);
      const canManual = !p.abil.includes('noAct') && !(st.cfg.manualOncePerPiece && p.manual) && pl.ap >= ac;
      const canUp = pl.ap >= uc && left > 0;
      items += `<button data-act="manual" ${canManual ? '' : 'disabled'}><b>행동</b><span>이동·공격(공격력 +${st.cfg.manualAtkBonus || 0}) · ${ac ? '행동권 ' + ac : '이번 턴 첫 행동 무료'}${p.manual ? ' · 이번 턴 함' : ''}</span></button>` + powerBtn(st, p, '');
      if (st.cfg.upgradeAction) items += `<button data-act="upgnow" data-s="both" ${canUp ? '' : 'disabled'}><b>강화</b><span>공격력 +1 · 최대 체력 +${st.cfg.upgradeHp || 1} · 행동권 ${uc} · ${left}회 남음</span></button>`;
      if (st.cfg.upgradeAction && pl.masterN > 0) items += `<button data-act="upgnow" data-s="rng" ${canUp ? '' : 'disabled'}><b>사거리 강화</b><span>방향을 골라 사거리 +1</span></button>`;
      if (!p.king) items += `<button data-act="hold" data-pid="${p.id}"><b>${p.hold ? '제자리 해제' : '제자리 지키기'}</b><span>${p.hold ? '다시 자동으로 전진합니다' : '자동 이동을 멈춥니다(공격은 함)'}</span></button>`;
    }
    items += `<button data-act="ctxinfo"><b>정보 보기</b><span>공 ${e.atk} · 체 ${e.hp}/${e.maxHp} · 사거리 ${e.rng} · 이동 ${e.mv}</span></button>`;
    return `<div class="ctxmenu" id="ctxmenu" role="menu"><div class="ctxh"><span class="dot ${p.side}"></span>${esc(CC.nameOf(st, p))}</div>${items}</div>`;
  }
  function placeCtx() {
    const m = document.getElementById('ctxmenu'), stg = document.getElementById('stage');
    if (!m || !stg || !S.ctx) return;
    const sr = stg.getBoundingClientRect();
    const x = Math.min(sr.width - m.offsetWidth - 8, Math.max(8, S.ctx.x - sr.left)), y = Math.min(sr.height - m.offsetHeight - 8, Math.max(8, S.ctx.y - sr.top));
    m.style.left = x + 'px'; m.style.top = y + 'px'; m.style.visibility = 'visible';
  }

  // 위·아래 구석의 작은 영웅 정보
  function hudHtml(side, mine) {
    const st = S.st, pl = st.players[side], k = CC.kingOf(st, side), ke = k ? CC.eff(st, k) : { hp: 0, maxHp: 1, atk: 0 };
    const active = st.active === side && st.phase !== 'over';
    const extra = [];
    if (pl.hero === 'acrobat') extra.push(`죽은 아군 <b>${pl.deaths}</b> · 언데드 <b>${pl.undeadDeaths}</b>`);
    if (pl.masterN > 0) extra.push(`숙련 강화 <b>+1 × ${pl.masterN}</b>`);
    if (pl.nextUpgradeOne) extra.push('다음 강화 비용 <b>1</b>');
    const rb = pl.rb; if (rb.atk || rb.hp || rb.dir.some(x => x)) extra.push(`로봇 공유 <b>공+${rb.atk} 체+${rb.hp}${rb.dir.some(x => x) ? ' 사거리↑' : ''}</b>`);
    const counts = mine ? '' : `<span>손패 <b>${pl.hand.length}</b></span><span>덱 <b>${pl.deck.length}</b></span><span>버림 <b>${(pl.discard || []).length}</b></span><span>행동권 <b>${pl.ap}</b></span>`;
    return `<div class="hchip${active ? ' act' : ''}"><div class="hname"><span class="dot ${side}"></span><b>${esc(HEROES[pl.hero].name)}</b><span class="sub">${whoTag(side)}${st.first === side ? ' · 선공' : ''}</span>${active ? '<span class="turnbadge">차례</span>' : ''}</div>
      <div class="kv"><span>왕 <b>${Math.max(0, ke.hp)}/${ke.maxHp}</b> · 공 <b>${ke.atk}</b></span>${counts}${extra.map(x => `<span>${x}</span>`).join('')}</div></div>`;
  }

  // 손패가 줄 폭에 들어오도록 카드끼리 겹치는 정도를 맞춘다
  function fitHand() {
    const h = document.querySelector('.hand'); if (!h) return;
    const cs = h.querySelectorAll(':scope > .card, :scope > .pick'); if (cs.length < 2) { h.style.removeProperty('--ov'); return; }
    const w = cs[0].offsetWidth, room = h.clientWidth - 24;
    const ov = Math.max(-w * 0.72, Math.min(h.classList.contains('placing') ? 10 : -8, (room - w * cs.length) / (cs.length - 1)));
    h.style.setProperty('--ov', ov.toFixed(1) + 'px');
  }
  // 고른 기물 옆에 정보 창을 띄운다
  function placePop() {
    const pop = document.getElementById('ppop'), stg = document.getElementById('stage'), bd = document.getElementById('board');
    if (!pop || !stg || !bd || S.sel == null) return;
    const p = CC.pieceById(S.st, S.sel); if (!p) return;
    const [x, y] = projector(viewSide())(p.c, p.d), m = bd.getScreenCTM(); if (!m) return;
    const pt = new DOMPoint(x, y).matrixTransform(m), sr = stg.getBoundingClientRect(), cell = 0.9 * m.a;
    const px = pt.x - sr.left, py = pt.y - sr.top, pw = pop.offsetWidth, ph = pop.offsetHeight;
    let lx = px + cell + 8; if (lx + pw > sr.width - 8) lx = px - cell - 8 - pw; if (lx < 8) lx = Math.max(8, Math.min(sr.width - pw - 8, px - pw / 2));
    const ty = Math.max(70, Math.min(sr.height - ph - 130, py - ph / 2));
    pop.style.left = lx + 'px'; pop.style.top = ty + 'px'; pop.style.visibility = 'visible';
  }
  addEventListener('resize', () => { fitHand(); placePop(); });

  // ── 오버레이 ──
  function renderOverlay() {
    let h = '';
    const st = S.st;
    if (S.screen === 'game' && st && S.mode === 'hot' && S.curtainFor && st.phase !== 'over') {
      const ph = st.phase === 'place' ? '초기 배치' : st.phase === 'mulligan' ? '멀리건' : st.players[S.curtainFor].turn + '턴';
      h = `<div class="overlay"><div class="modal" style="text-align:center"><h2><span class="dot ${S.curtainFor}"></span> ${esc(sideLabel(S.curtainFor))}</h2>
        <p class="sub">${ph} 차례입니다. 상대는 화면을 보지 말아 주세요.</p><div class="row" style="justify-content:center"><button class="btn pri" data-act="curtainok">준비됐어요</button></div></div></div>`;
    } else if (S.modal === 'over' && st) {
      const w = st.winner;
      let title;
      if (w === 'draw') title = '무승부';
      else if (S.mode === 'hot') title = sideLabel(w) + ' 승리';
      else title = w === actingSide() ? '승리!' : '패배';
      const mins = S.meta ? Math.round((Date.now() - S.meta.started) / 60000) : 0;
      h = `<div class="overlay"><div class="modal"><h2>${esc(title)}</h2><p class="sub">${esc(st.reason)} · ${st.round}라운드 · 약 ${mins}분</p>
        <p>30초짜리 설문을 남기면 밸런스와 사업성 판단에 쓰입니다. 기록은 이 브라우저에 저장되고, 통계 화면에서 내보낼 수 있습니다.</p>
        <div class="row"><button class="btn pri" data-act="survey">설문 남기기</button>
        ${S.mode !== 'guest' ? '<button class="btn" data-act="again">다시 하기</button>' : '<span class="sub">다시 하기는 방장이 누를 수 있습니다.</span>'}
        <button class="btn" data-act="closemodal">보드 보기</button><button class="btn" data-act="tolobby">로비로</button></div></div></div>`;
    } else if (S.modal === 'survey') h = surveyHtml();
    else if (S.modal === 'rules') h = rulesHtml();
    else if (S.modal === 'deck') h = deckEditHtml();
    else if (S.modal === 'pile') h = pileHtml();
    else if (S.modal === 'library') h = libraryHtml();
    else if (S.confirm) {
      h = `<div class="overlay"><div class="modal"><h2>${esc(S.confirm.title)}</h2><p>${esc(S.confirm.text)}</p><div class="row"><button class="btn pri" data-act="confirmyes">${esc(S.confirm.yes)}</button><button class="btn" data-act="confirmno">취소</button></div></div></div>`;
    }
    const old = ovl.querySelector('.modal'), keep = old && old.dataset.m && old.dataset.m === S.modal ? old.scrollTop : 0;
    ovl.innerHTML = h;
    if (keep) { const nw = ovl.querySelector('.modal'); if (nw) nw.scrollTop = keep; }
  }

  // 뽑을 덱·버린 덱 보기. 뽑을 덱은 순서가 드러나지 않게 비용·이름순으로 정렬한다
  function pileHtml() {
    const st = S.st; if (!st) return '';
    const me = actingSide(), pl = st.players[me], k = S.pileK === 'discard' ? 'discard' : 'deck';
    const sortK = (a, b) => CC.cardCost(st, CARDS[a.id]) - CC.cardCost(st, CARDS[b.id]) || CARDS[a.id].name.localeCompare(CARDS[b.id].name, 'ko');
    const grid = (list, title, note) => `<h3>${title} <span class="sub">${list.length}장</span></h3>${note ? `<p class="sub">${note}</p>` : ''}<div class="pilegrid">${list.length ? list.map(c => cardFace(c, me, { tag: 'span' })).join('') : '<span class="sub">비어 있습니다.</span>'}</div>`;
    const body = k === 'deck'
      ? grid(pl.deck.slice().sort(sortK), '뽑을 덱', '뽑는 순서는 보이지 않도록 비용·이름순으로 정렬했습니다.')
      : grid((pl.discard || []).slice().reverse(), '버린 덱', `최근에 버린 카드부터. 뽑을 덱이 비면 이 카드들을 섞어 새 뽑을 덱으로 씁니다${pl.shuffles ? ` (이번 판 ${pl.shuffles}번 섞음)` : ''}.`) + (pl.exhausted.length ? grid(pl.exhausted, '소멸', '이번 판에서 다시 쓰지 않습니다.') : '');
    return `<div class="overlay"><div class="modal pilemodal" data-m="pile"><div class="decktabs"><button class="btn sm${k === 'deck' ? ' pri' : ''}" data-act="pile" data-k="deck">뽑을 덱</button><button class="btn sm${k === 'discard' ? ' pri' : ''}" data-act="pile" data-k="discard">버린 덱</button><span style="flex:1"></span><button class="btn sm" data-act="closemodal">닫기</button></div>${body}</div></div>`;
  }

  // 카드 라이브러리: 모든 카드(토큰 포함)를 종족·종류별로 본다
  function libraryHtml() {
    const f = S.lib || { g: 'all', t: 'all' };
    const groups = [['all', '전체'], ['chess', '체스'], ['robot', '로봇'], ['undead', '언데드'], ['neutral', '중립'], ['spell', '공용 주문'], ['hero', '영웅 전용'], ['token', '토큰·특수']];
    const types = [['all', '전체'], ['unit', '기물'], ['spell', '주문']];
    const inGroup = (id, cd) => f.g === 'all' ? true : f.g === 'hero' ? !!cd.hero : f.g === 'token' ? !!cd.nodeck : f.g === 'spell' ? cd.type === 'spell' && !cd.hero && !cd.nodeck : (cd.race === f.g || (f.g === 'neutral' && cd.type === 'spell' && !cd.hero && !cd.nodeck && cd.up) || (cd.type === 'spell' && cd.of && HEROES[cd.of].race === f.g));
    const ids = Object.keys(CARDS).filter(id => id !== 'king').filter(id => { const cd = CARDS[id]; return inGroup(id, cd) && (f.t === 'all' || cd.type === f.t); })
      .sort((a, b) => (CARDS[a].nodeck ? 1 : 0) - (CARDS[b].nodeck ? 1 : 0) || cardCostIn(CARDS[a]) - cardCostIn(CARDS[b]) || CARDS[a].name.localeCompare(CARDS[b].name, 'ko'));
    const tab = (act, cur, [v, label]) => `<button class="btn sm${cur === v ? ' pri' : ''}" data-act="${act}" data-v="${v}" aria-pressed="${cur === v}">${label}</button>`;
    const heroes = Object.entries(HEROES).map(([id, h]) => `<li><b style="color:${h.color}">${esc(h.name)}</b> — ${esc(h.desc)}</li>`).join('');
    return `<div class="overlay"><div class="modal libmodal" data-m="library"><div class="libtop"><h2>카드 라이브러리</h2><button class="btn sm" data-act="closemodal">닫기</button></div>
      <div class="decktabs">${groups.map(g => tab('libg', f.g, g)).join('')}</div>
      <div class="decktabs">${types.map(t => tab('libt', f.t, t)).join('')}<span class="sub" style="align-self:center">${ids.length}장</span></div>
      <div class="pilegrid">${ids.map(id => cardFace({ uid: 'lib-' + id, id }, 'A', { tag: 'span', plain: true, cls: CARDS[id].nodeck ? 'tok' : '' })).join('') || '<span class="sub">해당하는 카드가 없습니다.</span>'}</div>
      <h3>영웅</h3><ul class="libheroes">${heroes}</ul></div></div>`;
  }

  // ── 덱 편집 ──
  const cardCostIn = cd => (cd.cost === 'cfg' ? S.cfg.masterUpCost : cd.cost);
  function deckEditHtml() {
    const h = S.deckHero, R = CC.DECK_RULES, hero = HEROES[h];
    const list = Array.isArray(S.decks[h]) ? S.decks[h] : hero.deck;
    const cnt = {}, rec = {};
    list.forEach(id => (cnt[id] = (cnt[id] || 0) + 1));
    hero.deck.forEach(id => (rec[id] = (rec[id] || 0) + 1));
    const err = CC.validateDeck(h, list), pool = CC.poolFor(h);
    const sorter = (a, b) => cardCostIn(CARDS[a]) - cardCostIn(CARDS[b]) || CARDS[a].name.localeCompare(CARDS[b].name, 'ko');
    const groups = [[`영웅 전용 (최대 ${R.heroMax}장)`, id => CARDS[id].hero], [(hero.anyRace ? '종족' : RACE_KO[hero.race]) + ' 기물', id => !CARDS[id].hero && CARDS[id].type === 'unit' && CARDS[id].race !== 'neutral'], ['중립 기물', id => CARDS[id].race === 'neutral'], ['공용 주문', id => !CARDS[id].hero && CARDS[id].type === 'spell']];
    const row = id => {
      const cd = CARDS[id], n = cnt[id] || 0, max = CC.deckLimit(id, h);
      const stat = cd.type === 'unit' ? `공 ${cd.atk} · 체 ${cd.hp} · 사 ${cd.rng} · 이 ${cd.mv}` : '주문';
      const ic = iconOf(id);
      return `<div class="drow${n ? ' in' : ''}"><span class="cost">${cardCostIn(cd)}</span>${ic ? `<img class="dicon" src="${ic}" alt="">` : '<span class="dicon"></span>'}
        <div class="dmain"><b>${esc(cd.name)}</b> <span class="sub">${stat}</span>${rec[id] ? ` <span class="rec">추천 ×${rec[id]}</span>` : ''}<div class="dtx">${esc(cd.text)}</div></div>
        <div class="dctl"><button class="btn sm" data-act="deckm" data-id="${id}" ${n ? '' : 'disabled'} aria-label="${esc(cd.name)} 빼기">−</button><b>${n}/${max}</b><button class="btn sm" data-act="deckp" data-id="${id}" ${n < max && list.length < R.drawSize ? '' : 'disabled'} aria-label="${esc(cd.name)} 넣기">+</button></div></div>`;
    };
    return `<div class="overlay"><div class="modal deckmodal" data-m="deck"><h2>덱 편집</h2>
      <div class="decktabs">${Object.entries(HEROES).map(([id, x]) => `<button class="btn sm${id === h ? ' pri' : ''}" data-act="deckhero" data-h="${id}">${esc(x.name)}</button>`).join('')}</div>
      <p class="sub">덱은 왕 1기 포함 ${R.size}장. 왕은 시작 보드에 놓입니다. 같은 주문은 ${R.spellMax}장, 같은 기물은 ${R.unitMax}장, 영웅 전용 카드는 ${R.heroMax}장까지 넣습니다. 바꾸면 바로 저장되고, 규칙에 안 맞는 덱은 추천 덱으로 플레이됩니다.</p>
      <div class="deckstat ${err ? 'bad' : 'ok'}"><b>${list.length + 1}/${R.size}장 (왕 포함)</b> ${err ? esc(err) : '규칙에 맞는 덱입니다'}</div>
      ${groups.map(([t, f]) => { const ids = pool.filter(f).sort(sorter); return ids.length ? `<h3>${t}</h3>` + ids.map(row).join('') : ''; }).join('')}
      <div class="row"><button class="btn" data-act="deckreset">추천 덱으로</button><button class="btn" data-act="deckclear">왕만 남기기</button><span style="flex:1"></span><button class="btn pri" data-act="deckclose">닫기</button></div></div></div>`;
  }
  function deckChange(fn) {
    const h = S.deckHero, list = (Array.isArray(S.decks[h]) ? S.decks[h] : HEROES[h].deck).slice();
    fn(list);
    S.decks[h] = list; LS.set('cc.decks', S.decks); renderOverlay();
  }

  function surveyHtml() {
    const sv = S.survey || (S.survey = { fun: 0, again: 0, roblox: '', pay: '', best: '', note: '', by: S.mode === 'hot' ? 'A' : actingSide() });
    const scale = (k) => `<div class="scale">${[1, 2, 3, 4, 5].map(n => `<button data-act="sv" data-k="${k}" data-v="${n}" aria-pressed="${sv[k] === n}">${n}</button>`).join('')}</div>`;
    const choice = (k, opts) => `<div class="scale">${opts.map(o => `<button style="width:auto;padding:0 14px" data-act="sv" data-k="${k}" data-v="${esc(o)}" aria-pressed="${sv[k] === o}">${esc(o)}</button>`).join('')}</div>`;
    const used = new Set(); for (const s of ['A', 'B']) Object.keys(S.st.stats.played[s]).forEach(id => used.add(id));
    const opts = [...used].map(id => `<option value="${id}" ${sv.best === id ? 'selected' : ''}>${esc(CARDS[id].name)}</option>`).join('');
    return `<div class="overlay"><div class="modal"><h2>한 판 설문</h2>
      ${S.mode === 'hot' ? `<div class="q"><div>누가 답하나요?</div>${choice('by', ['A', 'B'])}<div class="sub">A = 아래(1P), B = 위(2P). 두 사람 모두 남길 수 있습니다.</div></div>` : ''}
      <div class="q"><div>재미있었나요? (1 별로 – 5 아주)</div>${scale('fun')}</div>
      <div class="q"><div>또 하고 싶나요? (1 아니요 – 5 바로 한 판 더)</div>${scale('again')}</div>
      <div class="q"><div>로블록스에 나오면 해 볼 건가요?</div>${choice('roblox', ['예', '아마도', '아니요'])}</div>
      <div class="q"><div>마음에 드는 영웅 스킨·카드 꾸미기가 있다면 로벅스를 쓸 의향이 있나요?</div>${choice('pay', ['있다', '모르겠다', '없다'])}</div>
      <div class="q"><div>가장 세다고 느낀 카드</div><select data-svs="best"><option value="">고르지 않음</option>${opts}</select></div>
      <div class="q"><div>헷갈렸던 규칙이나 하고 싶은 말</div><textarea data-svs="note" rows="3" style="width:100%">${esc(sv.note)}</textarea></div>
      <div class="row"><button class="btn pri" data-act="svsave">저장</button><button class="btn" data-act="closemodal">닫기</button></div></div></div>`;
  }

  function rulesHtml() {
    const c = S.st ? S.st.cfg : S.cfg;
    return `<div class="overlay"><div class="modal rules"><h2>규칙 요약</h2>
      <h3>목표</h3><ul><li>상대 왕의 체력을 0으로 만들면 승리. 양쪽 왕이 같이 죽으면 남은 왕 체력 → 남은 기물 수로 판정.</li></ul>
      <h3>덱</h3><ul><li>덱은 왕 1기 포함 ${CC.DECK_RULES.size}장. 왕은 시작 보드에 놓습니다. 같은 주문은 ${CC.DECK_RULES.spellMax}장, 같은 기물은 ${CC.DECK_RULES.unitMax}장, 영웅 전용 카드는 ${CC.DECK_RULES.heroMax}장까지. 중립 카드는 모든 영웅이 씁니다. 떠돌이 대장은 모든 종족의 일반 카드를 1장씩 섞어 씁니다. 로비의 '덱 편집'에서 바꾸고, 규칙에 안 맞으면 추천 덱으로 플레이합니다. 온라인에서는 각자 자기 덱을 씁니다.</li></ul>
      <h3>흐름</h3><ul><li>초기 배치: 선공, 후공 순서로 덱의 기물을 뒤 ${c.placeRows || 1}줄에 놓습니다(후공은 선공의 배치를 보고 놓음). 양쪽의 배치 비용 상한은 각각 ${c.placeBudget}입니다. 초기 배치에서는 선언이 발동하지 않고 숙련이 오르지 않습니다.</li>
        <li>시작 손패 ${c.handStart}장(후공은 ${c.handStart + (c.secondExtraDraw || 0)}장), 멀리건 ${c.mulligan}회.${c.secondCoin ? ' 후공은 멀리건이 끝난 뒤 동전(0코스트, 이번 턴 행동권 +1, 1회용)을 받습니다.' : ''}</li>
        <li>행동권은 1턴 1, 2턴 2, 3턴부터 3. 받은 기본 행동권만큼 카드를 뽑습니다(손패 상한 ${c.handMax}장, 넘치면 버린 덱으로). 뽑을 덱이 비면 버린 덱을 섞어 새 뽑을 덱으로 씁니다.</li>
        <li>턴을 마치면 <b>턴을 마친 쪽 기물만</b> 자동 행동합니다. 자동 진군은 최대 ${c.autoMoveMax ?? '이동거리'}칸이고, 더 멀리 가려면 '행동'을 씁니다.</li></ul>
      <h3>행동권으로 하는 일</h3><ul><li>카드 사용: 기물은 내 진영(뒤 3줄) 빈 칸에, 주문은 대상에. 쓴 카드는 버린 덱으로 갑니다(소멸 카드는 게임에서 빠짐).</li>
        <li>행동(${c.actionCost}): 내 기물 하나를 직접 이동·공격. 같은 기물은 한 턴에 한 번. 왕은 이것으로만 1칸 움직입니다.</li>
        ${c.upgradeAction ? `<li>강화(${c.upgradeCost})는 턴당 1회. 내 기물(왕 포함)의 공격력 +1, 최대 체력 +${c.upgradeHp || 1}이 오르고, 같은 카드를 다시 내도 유지됩니다.</li>` : ''}<li>강화 카드(중립 주문, 0~2코스트): 손질!·덧대기!·강화!·조준 강화!·연속 강화!·일제 강화!·과부하 강화!. 왕이 아닌 아군 기물을 영구히 키우며, 같은 카드를 다시 내도 강화가 남습니다. 링크봇 공유·숙련 보너스·견습 기사(두 번 받음)·강철 골렘(+1/+1 더)·떠돌이 대장장이(1장 뽑기)가 모두 강화 카드에 반응합니다.</li>
        <li>행동권 넘기기는 주문 '아껴 두기!'(0코)로 합니다: 남은 행동권 n을 모두 넘기면 다음 턴 n+1을 더 받습니다. 보유 상한 ${c.apCap}.</li><li>턴 종료: 모든 기물이 먼저 이동한 뒤, 모든 기물이 공격합니다(체스 연결이 공격 전에 갖춰짐).</li><li>'행동': 매 턴 처음 ${c.freeActions}번은 무료, 이후 행동권 ${c.actionCost}. '행동'으로 한 공격은 공격력 +${c.manualAtkBonus}.</li><li>기술자 영웅 능력 연쇄 개조(행동권 1, 턴당 1번): 이번 턴에 손에서 쓴 카드 1장당 1회, 최대 ${c.chainMax}회 아군 기물 하나를 강화. 기물을 우클릭해 씁니다.</li>
        <li>기물을 우클릭하면 행동·강화·제자리 지키기를 바로 고릅니다. 제자리 지키기를 켠 기물은 자동 이동을 하지 않고, 사거리 안의 적만 공격합니다.</li></ul>
      <h3>자동 행동 (임시 규칙)</h3><ul><li>순서: 상대 진영에 가까운 기물부터, 같은 줄이면 왼쪽부터.</li>
        <li>사거리 안에 적이 있으면 공격. 없으면 상대 왕과의 거리가 가장 줄어드는 칸으로 이동(동점 12시 → 2시 → 10시)하고, 이동 중 적이 사거리에 들어오면 멈춰서 공격합니다.</li>
        <li>왕도 자기 턴 종료에 행동권 없이 사거리 안의 적을 공격합니다. 왕의 이동에는 행동권을 씁니다.</li>
        <li>대상: 사거리 안의 왕 → 체력이 가장 낮은 적 → 가장 가까운 적 → 왼쪽.</li>
        <li>기물은 다른 기물을 통과하지 못합니다. 막히면 그 자리에 섭니다.</li></ul>
      <h3>맵</h3><ul><li>클래식 보드는 9열, 좌우가 둥근 69칸입니다. 나무 ${c.treeCount}그루가 양 진영 최전방 두 줄에 판마다 무작위로, 점대칭으로 심어집니다. 나무는 지나가거나 기물을 놓을 수 없지만, 사거리 공격은 막지 않습니다. 밀려난 기물과 수레바퀴도 나무에서 멈춥니다.</li>
        <li>자동 이동은 나무를 돌아가는 걸음 수 기준으로 상대 왕에 가까워지는 칸을 고릅니다(비숍은 직선 거리 기준).</li>
        <li>맵이 고리 하나를 지울 때마다, 두 고리 안쪽의 나무가 부서져 평지가 됩니다(한 라운드 전에 빗금으로 표시).</li><li>${c.shrinkStart}라운드가 끝날 때부터 매 라운드 바깥 고리가 사라집니다. 사라질 칸은 1라운드 전에 빗금으로 표시되고, 그 칸의 기물은 파괴됩니다. 왕은 ${c.shrinkKingDmg ? `가장 가까운 빈칸으로 밀려나며 ${c.shrinkKingDmg} 피해를 받습니다` : '함께 파괴됩니다'}.</li>
        <li>맵은 중심에서 ${c.shrinkMinRing}고리까지는 남고 더 줄어들지 않습니다.</li>
        <li>서든데스(${c.suddenStart}라운드부터): 모든 기물의 공격력 ×${c.suddenAtkMult}. 각자 턴을 마칠 때마다 자기 왕이 피해를 받습니다(${c.suddenStart}라운드 ${c.suddenDmg}, 다음 라운드 ${c.suddenDmg + c.suddenInc}, …).</li></ul>
      <h3>이번 MVP에서 정한 해석</h3><ul><li>체스 연결 보너스는 <b>바로 옆에 붙은</b> 아군 체스 기물 수만큼 적용. 체스 킹의 왕도 체스 기물로 칩니다. 연결이 끊겨 체력이 0 이하가 되면 죽습니다.</li>
        <li>링크봇을 강화하면 ${c.linkShareRange ? `${c.linkShareRange}칸 안의` : '모든'} 아군 로봇이 같은 강화를 받습니다${c.linkbotFuture ? '(나중에 내는 로봇에도 영구 적용)' : ''}. 기술자의 왕은 로봇이 아니라 받지 않습니다.</li><li>퀸은 필드의 다른 아군 체스 기물 하나당 공격력·체력 +1입니다.</li><li>턴이 끝나면 진군·공격·사망을 한 동작씩 보여 줍니다. 보드를 누르면 건너뜁니다.</li>
        <li>숙련 N은 카드 한 장마다 따로 저장됩니다(같은 카드 여러 장끼리 연동되지 않음). 처음 1, 그 카드를 쓸 때마다 +1. 영혼 수확은 왕의 공격력·체력·사거리 +1(이동 제외), 카드 1장 드로우, 행동권 +1.</li>
        <li>해골 수레바퀴는 원하는 방향으로 굴리고, 아군은 통과, 맵 끝이나 사라진 칸에서 멈춥니다.</li>
        <li>휘잉 돌풍!은 기물·나무·맵 끝·사라진 칸에 막히면 멈춥니다. 꼬마 해골 소환 칸이 막히면 적 왕 주변 빈칸, 그것도 없으면 소환되지 않습니다.</li>
        <li>살 주고 뼈 치기!는 왕도 노릴 수 있습니다.</li>
        <li>슝슝 전령: 놓은 뒤 아군 기물 하나를 골라 그 기물의 턴 종료 행동(이동·공격)을 바로 한 번 시킵니다. 고를 기물이 없으면 건너뜁니다.</li>
        <li>삐딱 비숍은 2시·10시로 지그재그 전진합니다. 스르륵 유령은 기물을 뛰어넘어 이동합니다.</li>
        <li>철통 근위병은 왕을 노린 '공격'만 대신 받고(주문·폭발 제외), 방패봇은 왕을 제외한 인접 아군 로봇이 받는 모든 피해를 대신 받습니다.</li>
        <li>파이어볼·회오리는 보드의 아무 칸이나 중심으로 고릅니다(한 번 누르면 범위 표시, 같은 칸을 다시 누르면 사용).</li>
        <li>죽창맨은 12시 방향 일직선 두 칸만 공격합니다(12시 사거리 강화만 적용).</li>
        <li>벽 세우기!: 서로 붙은 빈 칸 두 곳 어디든. 벽은 내 토큰이라 토큰 상한에 포함되고, 상대가 공격해 부술 수 있습니다. 스르륵 유령도 벽은 넘지 못합니다.</li>
        <li>가시 함정!: 빈 칸에 숨기며 상대에게는 보이지 않습니다(미리보기에도 안 나옴). 적 기물이 그 칸에 들어서면 3 피해 후 사라집니다. 자동 이동 중이면 계속 움직이고, 돌풍에 밀리던 기물은 거기서 멈춥니다. '행동' 이동은 도착 칸에서만 밟습니다.</li>
        <li>토큰 상한을 넘겨 사라지는 토큰은 '소멸'이라 유언·무덤 같은 사망 효과가 발동하지 않습니다.</li></ul>
      <div class="row"><button class="btn pri" data-act="closemodal">닫기</button></div></div></div>`;
  }

  // ── 통계 화면 ──
  function renderStats() {
    const logs = loadLogs();
    const pct = (a, b) => (b ? Math.round(100 * a / b) + '%' : '-');
    const hw = {}; for (const h of Object.keys(HEROES)) hw[h] = { w: 0, t: 0 };
    let fw = 0, ft = 0, sec = 0, rounds = 0;
    const sv = [], best = {}, roblox = {}, pay = {};
    for (const g of logs) {
      sec += g.sec; rounds += g.rounds;
      if (g.winner !== 'draw') { ft++; if (g.winner === g.first) fw++; }
      if (g.heroA !== g.heroB) for (const s of ['A', 'B']) { const h = s === 'A' ? g.heroA : g.heroB; if (hw[h]) { hw[h].t++; if (g.winner === s) hw[h].w++; } }
      for (const v of g.surveys || []) { sv.push(v); if (v.best) best[v.best] = (best[v.best] || 0) + 1; if (v.roblox) roblox[v.roblox] = (roblox[v.roblox] || 0) + 1; if (v.pay) pay[v.pay] = (pay[v.pay] || 0) + 1; }
    }
    const avg = k => { const a = sv.filter(v => v[k]); return a.length ? (a.reduce((s, v) => s + v[k], 0) / a.length).toFixed(1) : '-'; };
    const dist = o => Object.entries(o).map(([k, v]) => `${esc(k)} ${v}`).join(' · ') || '-';
    const rows = logs.slice().reverse().map(g => `<tr><td>${esc(g.at)}</td><td>${esc({ hot: '같은 화면', bot: '봇', host: '온라인', guest: '온라인' }[g.mode] || g.mode)}</td>
      <td>${esc(HEROES[g.heroA] ? HEROES[g.heroA].name : g.heroA)} vs ${esc(HEROES[g.heroB] ? HEROES[g.heroB].name : g.heroB)}</td>
      <td>${g.winner === 'draw' ? '무' : (g.winner === 'A' ? '아래' : '위') + (g.winner === g.first ? '(선공)' : '(후공)')}</td><td class="n">${g.rounds}</td><td class="n">${Math.round(g.sec / 60)}분</td>
      <td>${(g.surveys || []).map(v => `재미 ${v.fun || '-'} / 재플 ${v.again || '-'}${v.note ? ' · ' + esc(v.note) : ''}`).join('<br>')}</td></tr>`).join('');
    app.innerHTML = `<div class="lobby"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h1 style="font-size:44px">기록·설문 통계</h1><button class="btn" data-act="tolobby">로비로</button></div>
      <p class="sub">이 브라우저에 저장된 판만 집계합니다. 친구 기록과 합치려면 각자 JSON을 복사해 모으세요.</p>
      <div class="modes">
        <div class="panel"><h3>판 수</h3><div class="code">${logs.length}</div><div class="sub">평균 ${logs.length ? (sec / logs.length / 60).toFixed(1) : '-'}분 · ${logs.length ? (rounds / logs.length).toFixed(1) : '-'}라운드 (목표 10분 내외)</div></div>
        <div class="panel"><h3>선공 승률</h3><div class="code">${pct(fw, ft)}</div><div class="sub">무승부 제외 ${ft}판</div></div>
        <div class="panel"><h3>재미 · 재플레이</h3><div class="code">${avg('fun')} · ${avg('again')}</div><div class="sub">5점 만점 · 설문 ${sv.length}건</div></div>
      </div>
      <div class="modes">
        <div class="panel"><h3>영웅 승률 (미러전 제외)</h3><table><tbody>${Object.entries(hw).map(([h, v]) => `<tr><td>${esc(HEROES[h].name)}</td><td class="n">${pct(v.w, v.t)}</td><td class="n">${v.t}판</td></tr>`).join('')}</tbody></table></div>
        <div class="panel"><h3>사업성 신호</h3><p class="sub" style="margin:4px 0">로블록스 플레이 의향: ${dist(roblox)}</p><p class="sub" style="margin:4px 0">로벅스 지출 의향: ${dist(pay)}</p><p class="sub" style="margin:4px 0">가장 세다고 느낀 카드: ${dist(Object.fromEntries(Object.entries(best).map(([k, v]) => [CARDS[k] ? CARDS[k].name : k, v])))}</p></div>
      </div>
      <div class="panel" style="margin-top:14px"><div class="scroll"><table><thead><tr><th>날짜</th><th>모드</th><th>매치업</th><th>승자</th><th class="n">라운드</th><th class="n">시간</th><th>설문</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="sub">아직 기록이 없습니다. 한 판 끝내면 여기에 쌓입니다.</td></tr>'}</tbody></table></div></div>
      <div class="links"><button class="btn" data-act="copyjson">JSON 복사</button><button class="btn" data-act="dlcsv">CSV 내려받기</button><button class="btn" data-act="importjson">JSON 붙여넣어 합치기</button><button class="btn warn" data-act="clearlogs">기록 지우기</button></div>
    </div>`;
  }

  // ── 입력 ──
  function onCell(c, d) {
    const st = S.st, p = CC.pieceAt(st, c, d), pd = S.pending, side = actingSide();
    if (!canAct()) { if (p) { S.sel = p.id; render(); } return; }
    if (st.phase === 'place') {
      if (pd && pd.k === 'place') { dispatch({ t: 'place', uid: pd.uid, c, d }); return; }
      if (p) { S.sel = p.id; render(); } return;
    }
    if (st.phase !== 'play') { if (p) { S.sel = p.id; render(); } return; }
    if (pd && pd.k === 'play') {
      const info = pd.info;
      if (info.kind === 'cell' && info.ally) {
        if (pd.at) {
          const pc = pickOf(st, side);
          if (p && pc.pids.includes(p.id)) dispatch({ t: 'play', uid: pd.uid, c: pd.at.c, d: pd.at.d, pid: p.id });
          else if (!p && pc.cells.some(x => x.c === c && x.d === d)) dispatch({ t: 'play', uid: pd.uid, c: pd.at.c, d: pd.at.d, tc: { c, d } });
          else if (!p && info.cells.some(x => x.c === c && x.d === d)) { pd.at = { c, d }; render(); }
          return;
        }
        if (!info.cells.some(x => x.c === c && x.d === d)) { S.msg = '초록 칸(내 진영 뒤 3줄)에 놓으세요'; S.msgErr = true; render(); return; }
        pd.at = { c, d };
        const pc0 = pickOf(st, side);
        if (!pc0.pids.length && !pc0.cells.length) { delete pd.at; dispatch({ t: 'play', uid: pd.uid, c, d }); return; } S.msg = ''; S.msgErr = false; render(); return;
      }
      if (info.kind === 'cell') { dispatch({ t: 'play', uid: pd.uid, c, d }); return; }
      if (info.kind === 'emptyCell') { if (info.cells.some(x => x.c === c && x.d === d)) dispatch({ t: 'play', uid: pd.uid, c, d }); return; }
      if (info.kind === 'cells2') {
        const ch = pd.cells || (pd.cells = []), ok = info.cells.some(x => x.c === c && x.d === d);
        if (ch.length && ch[0].c === c && ch[0].d === d) { pd.cells = []; render(); return; }
        if (!ok) return;
        if (!ch.length) { pd.cells = [{ c, d }]; render(); return; }
        if (CC.hexDist(ch[0], { c, d }) === 1) dispatch({ t: 'play', uid: pd.uid, cells: [ch[0], { c, d }] });
        return;
      }
      if (info.kind === 'anyCell') {
        if (pd.at && pd.at.c === c && pd.at.d === d) dispatch({ t: 'play', uid: pd.uid, c, d });
        else { pd.at = { c, d }; render(); }
        return;
      }
      if (!p) return;
      if (info.kind === 'piece' && info.pids.includes(p.id)) { dispatch({ t: 'play', uid: pd.uid, pid: p.id }); return; }
      if (info.kind === 'pieceDir' && info.pids.includes(p.id)) { pd.pid = p.id; render(); return; }
      if (info.kind === 'pieceEx' && info.pids.includes(p.id)) {
        pd.pid = p.id;
        if (st.players[side].hand.length <= 1) { dispatch({ t: 'play', uid: pd.uid, pid: p.id }); return; }
        render(); return;
      }
      if (info.kind === 'multi' && info.pids.includes(p.id)) {
        pd.pids = pd.pids || [];
        const i = pd.pids.indexOf(p.id);
        if (i >= 0) pd.pids.splice(i, 1); else pd.pids.push(p.id);
        if (pd.pids.length === 3) { dispatch({ t: 'play', uid: pd.uid, pids: pd.pids.slice() }); return; }
        render(); return;
      }
      S.sel = p.id; render(); return;
    }
    if (pd && pd.k === 'manual') {
      const mp = CC.pieceById(st, pd.pid);
      if (!mp) { clearPending(); render(); return; }
      if (p && p.side !== side) {
        if (CC.attackablesFrom(st, mp, pd.to || { c: mp.c, d: mp.d, n: 0 }).includes(p.id)) { dispatch({ t: 'manual', pid: mp.id, to: pd.to ? { c: pd.to.c, d: pd.to.d } : null, tid: p.id }); return; }
        S.msg = '사거리 밖입니다'; S.msgErr = true; render(); return;
      }
      if (!p) {
        const dest = CC.reachable(st, mp).find(x => x.c === c && x.d === d);
        if (dest && !pd.to) {
          pd.to = dest;
          if (!CC.attackablesFrom(st, mp, dest).length) { dispatch({ t: 'manual', pid: mp.id, to: { c, d } }); return; }
          render(); return;
        }
      }
      return;
    }
    if (pd && pd.k === 'upgrade') return;
    S.sel = p ? p.id : null; clearPending(); S.msg = ''; S.msgErr = false; render();
  }
  function onDir(i) {
    const pd = S.pending; if (!pd) return;
    if (pd.k === 'play' && pd.info.kind === 'pieceDir' && pd.pid != null) dispatch({ t: 'play', uid: pd.uid, pid: pd.pid, dir: i });
    else if (pd.k === 'play' && pd.info.kind === 'dir') dispatch({ t: 'play', uid: pd.uid, dir: i });
    else if (pd.k === 'upgrade' && pd.stat === 'rng') dispatch({ t: 'upgrade', pid: pd.pid, stat: 'rng', dir: i });
  }
  function onCard(uid) {
    const st = S.st, side = actingSide(), pl = st.players[side];
    if (!canAct()) return;
    if (st.phase === 'mulligan') {
      const i = pl.hand.findIndex(x => x.uid === uid);
      if (S.mull.has(i)) S.mull.delete(i); else S.mull.add(i);
      render(); return;
    }
    if (st.phase !== 'play') return;
    // 대상 없는 주문은 한 번 더 누르면 바로 사용
    if (S.pending && S.pending.k === 'play' && S.pending.uid === uid && S.pending.info.kind === 'none') { dispatch({ t: 'play', uid }); return; }
    const pd = S.pending;
    if (pd && pd.k === 'play' && pd.info.kind === 'pieceEx' && pd.pid != null && uid !== pd.uid) { dispatch({ t: 'play', uid: pd.uid, pid: pd.pid, ex: uid }); return; }
    if (pd && pd.k === 'play' && pd.uid === uid) { clearPending(); S.msg = ''; render(); return; }
    const card = pl.hand.find(x => x.uid === uid), cd = CARDS[card.id];
    if (CC.cardCost(st, cd) > pl.ap) { S.msg = `행동권이 부족합니다 (필요 ${CC.cardCost(st, cd)})`; S.msgErr = true; render(); return; }
    const info = CC.targetsFor(st, side, uid);
    S.pending = { k: 'play', uid, cardId: card.id, info, pid: null, pids: [] };
    S.msg = ''; S.msgErr = false; S.sel = null;
    render();
  }

  document.addEventListener('contextmenu', ev => {
    if (S.screen !== 'game' || !S.st) return;
    const cell = ev.target.closest('#board [data-c]'), pc = ev.target.closest('#board [data-pid]');
    let p = null;
    if (pc) p = CC.pieceById(S.st, +pc.dataset.pid);
    else if (cell) p = CC.pieceAt(S.st, +cell.dataset.c, +cell.dataset.d);
    if (!p) { if (S.ctx || S.pending) { ev.preventDefault(); S.ctx = null; clearPending(); S.msg = ''; render(); } return; }
    ev.preventDefault();
    if (S.st.phase === 'play') clearPending();
    S.sel = p.id; S.ctx = { pid: p.id, x: ev.clientX, y: ev.clientY }; S.msg = ''; render();
  });
  document.addEventListener('click', ev => {
    if (S.replay && ev.target.closest('#bwrap')) { endReplay(); return; }
    if (S.ctx) {
      const inMenu = ev.target.closest('.ctxmenu');
      S.ctx = null;
      if (!inMenu && !ev.target.closest('[data-act],#board [data-c],[data-dir]')) { render(); return; }
    }
    const cmp = ev.target.closest('[data-dir]');
    if (cmp && S.screen === 'game') { onDir(+cmp.dataset.dir); return; }
    const cell = ev.target.closest('#board [data-c]');
    if (cell && S.screen === 'game') { onCell(+cell.dataset.c, +cell.dataset.d); return; }
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act, st = S.st;
    switch (a) {
      case 'hero': if (b.dataset.w === 'A') { S.heroA = b.dataset.h; LS.set('cc.heroA', S.heroA); if (NET.role === 'guest') sendHello(); } else { S.heroB = b.dataset.h; LS.set('cc.heroB', S.heroB); } render(); break;
      case 'curtain': S.curtain = b.checked; LS.set('cc.curtain', S.curtain); break;
      case 'start': NET.close(); S.net = { status: '' }; startGame(b.dataset.mode); break;
      case 'host': S.net = { status: 'starting', code: NET.newCode() }; NET.host(S.net.code); render(); break;
      case 'join': {
        const inp = document.getElementById('joincode'); const code = (inp ? inp.value : '').trim().toUpperCase();
        if (!/^[A-Z0-9]{5}$/.test(code)) { toast('5자리 방 코드를 입력하세요'); break; }
        S.joinCode = code; S.net = { status: 'connecting', code }; NET.join(code); render(); break;
      }
      case 'reconnect': NET.reconnect(); toast('다시 연결하는 중…'); break;
      case 'netclose': NET.close(); S.net = { status: '' }; render(); break;
      case 'copylink': navigator.clipboard.writeText(b.dataset.link).then(() => toast('초대 링크를 복사했습니다'), () => toast(b.dataset.link)); break;
      case 'hoststart':
        if (!S.net.guestHero) break;
        S.mode = 'host'; S.heroB = S.net.guestHero;
        S.st = newLocalGame(S.heroA, S.net.guestHero, S.net.guestDeck);
        S.meta = { id: S.st.seed + '-' + Date.now(), started: Date.now() };
        S.screen = 'game'; S.sel = null; clearPending(); S.msg = ''; S.modal = null; S.logged = false; S.lastActive = null; S.timerKey = '';
        afterChange(); break;
      case 'deckedit': S.deckHero = b.dataset.h; S.modal = 'deck'; renderOverlay(); break;
      case 'deckhero': S.deckHero = b.dataset.h; renderOverlay(); break;
      case 'deckp': deckChange(l => l.push(b.dataset.id)); break;
      case 'deckm': deckChange(l => { const i = l.lastIndexOf(b.dataset.id); if (i >= 0) l.splice(i, 1); }); break;
      case 'deckreset': deckChange(l => { l.length = 0; l.push(...HEROES[S.deckHero].deck); }); break;
      case 'deckclear': deckChange(l => { l.length = 0; }); break;
      case 'deckclose': S.modal = null; if (NET.role === 'guest') sendHello(); render(); break;
      case 'cfgreset': S.cfg = Object.assign({}, CC.DEFAULT_CFG); LS.set('cc.cfg', {}); render(); break;
      case 'rules': S.modal = 'rules'; renderOverlay(); break;
      case 'library': S.modal = 'library'; S.menu = false; S.lib = S.lib || { g: 'all', t: 'all' }; if (S.screen === 'game') render(); renderOverlay(); break;
      case 'libg': S.lib.g = b.dataset.v; renderOverlay(); break;
      case 'libt': S.lib.t = b.dataset.v; renderOverlay(); break;
      case 'pile': S.modal = 'pile'; S.pileK = b.dataset.k; renderOverlay(); break;
      case 'stats': S.screen = 'stats'; render(); break;
      case 'tolobby':
        if (S.screen === 'game' && st && st.phase !== 'over' && !S.confirm) { S.confirm = { title: '게임에서 나갈까요?', text: '진행 중인 판은 기록되지 않습니다.', yes: '나가기', then: 'tolobby' }; renderOverlay(); break; }
        clearTimeout(S.botTimer); S.botTimer = null; S.screen = 'lobby'; S.modal = null; S.st = null; S.mode = null; S.confirm = null; render(); break;
      case 'confirmyes': {
        const c = S.confirm; S.confirm = null;
        if (c.then === 'tolobby') { if (S.mode === 'host' || S.mode === 'guest') { NET.close(); S.net = { status: '' }; } clearTimeout(S.botTimer); S.botTimer = null; S.screen = 'lobby'; S.st = null; S.mode = null; S.modal = null; render(); }
        else if (c.then === 'concede') dispatch({ t: 'concede' });
        else if (c.then === 'clearlogs') { saveLogs([]); render(); }
        else render();
        break;
      }
      case 'confirmno': S.confirm = null; renderOverlay(); break;
      case 'curtainok':
        S.curtainFor = null;
        if (S.st.phase === 'play' && S.st.cfg.timer) S.deadline = Date.now() + S.st.turnSecs * 1000;
        render(); break;
      case 'placepick': S.pending = { k: 'place', uid: b.dataset.uid }; S.msg = ''; render(); break;
      case 'placedone': dispatch({ t: 'placeDone' }); break;
      case 'mulligan': dispatch({ t: 'mulligan', idxs: [...S.mull] }); break;
      case 'card': onCard(b.dataset.uid); break;
      case 'usecard': if (S.pending) dispatch({ t: 'play', uid: S.pending.uid }); break;
      case 'usecell': case 'heraldskip': if (S.pending && S.pending.at) dispatch({ t: 'play', uid: S.pending.uid, c: S.pending.at.c, d: S.pending.at.d }); break;
      case 'cancel': clearPending(); S.msg = ''; S.msgErr = false; render(); break;
      case 'desel': S.sel = null; if (S.pending && (S.pending.k === 'manual' || S.pending.k === 'upgrade')) clearPending(); render(); break;
      case 'menu': S.menu = !S.menu; render(); break;
      case 'log': S.showLog = !S.showLog; render(); break;
      case 'hold': { const pid = b.dataset.pid != null ? +b.dataset.pid : S.sel; if (pid != null) dispatch({ t: 'hold', pid }); break; }
      case 'ctxinfo': render(); break;
      case 'power': S.ctx = null; dispatch({ t: 'power', pid: +b.dataset.pid }); break;
      case 'upgnow':
        if (S.sel == null) break;
        if (b.dataset.s === 'rng') { S.pending = { k: 'upgrade', pid: S.sel, stat: 'rng' }; S.msg = ''; render(); }
        else dispatch({ t: 'upgrade', pid: S.sel, stat: 'both' });
        break;
      case 'manual': if (S.sel != null) { S.pending = { k: 'manual', pid: S.sel, to: null }; S.msg = ''; render(); } break;
      case 'manualgo': if (S.pending && S.pending.to) dispatch({ t: 'manual', pid: S.pending.pid, to: { c: S.pending.to.c, d: S.pending.to.d } }); break;
      case 'upgrade':
        if (S.sel == null) break;
        if (st.players[actingSide()].masterN > 0) {
          S.pending = { k: 'upgrade', pid: S.sel, stat: null }; S.msg = ''; render();
        } else dispatch({ t: 'upgrade', pid: S.sel });
        break;
      case 'upg':
        if (b.dataset.s === 'rng') { S.pending.stat = 'rng'; render(); }
        else dispatch({ t: 'upgrade', pid: S.pending.pid, stat: b.dataset.s });
        break;
      case 'invest': dispatch({ t: 'invest', n: +b.dataset.n }); break;
      case 'end': dispatch({ t: 'end' }); break;
      case 'concede': S.confirm = { title: '항복할까요?', text: '이 판은 패배로 기록됩니다.', yes: '항복', then: 'concede' }; renderOverlay(); break;
      case 'again':
        if (S.mode === 'host') { if (!NET.isOpen()) { toast('상대와 연결되어 있지 않습니다'); break; } S.st = newLocalGame(S.heroA, S.net.guestHero || S.st.players.B.hero, S.net.guestDeck); S.meta = { id: S.st.seed + '-' + Date.now(), started: Date.now() }; S.modal = null; S.logged = false; S.sel = null; clearPending(); S.lastActive = null; S.timerKey = ''; afterChange(); }
        else startGame(S.mode);
        break;
      case 'closemodal': S.modal = null; S.survey = null; renderOverlay(); break;
      case 'survey': S.survey = null; S.modal = 'survey'; renderOverlay(); break;
      case 'sv': { const k = b.dataset.k, v = b.dataset.v; S.survey[k] = /^\d$/.test(v) ? +v : v; renderOverlay(); break; }
      case 'svsave': {
        const data = Object.assign({}, S.survey);
        attachSurvey(S.meta.id, data);
        if (S.mode === 'guest') NET.send({ t: 'survey', gid: S.meta.id, data });
        S.survey = null; S.modal = 'over'; toast('설문을 저장했습니다. 고마워요!'); renderOverlay(); break;
      }
      case 'copyjson': navigator.clipboard.writeText(JSON.stringify(loadLogs(), null, 1)).then(() => toast('JSON을 복사했습니다'), () => toast('복사하지 못했습니다')); break;
      case 'dlcsv': downloadCsv(); break;
      case 'importjson': importJson(); break;
      case 'clearlogs': S.confirm = { title: '기록을 모두 지울까요?', text: '이 브라우저에 저장된 판과 설문이 사라집니다. 먼저 JSON을 복사해 두세요.', yes: '지우기', then: 'clearlogs' }; renderOverlay(); break;
    }
  });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.dataset.cfg) { const [, mn, mx, step] = D.CFG_LABELS[t.dataset.cfg]; let v = step ? Math.round(+t.value * 10) / 10 : Math.round(+t.value); if (!(v >= mn)) v = mn; if (v > mx) v = mx; S.cfg[t.dataset.cfg] = v; t.value = v; saveCfg(); }
    if (t.dataset.cfgb) { S.cfg[t.dataset.cfgb] = t.checked; saveCfg(); }
    if (t.dataset.tg) { S[t.dataset.tg] = t.checked; render(); }
    if (t.dataset.svs && S.survey) S.survey[t.dataset.svs] = t.value;
  });
  document.addEventListener('input', ev => { const t = ev.target; if (t.dataset.svs === 'note' && S.survey) S.survey.note = t.value.slice(0, 500); if (t.id === 'joincode') S.joinCode = t.value.toUpperCase(); });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && S.ctx) { S.ctx = null; render(); return; }
    if (ev.key === 'Escape') { if (S.pending) { clearPending(); S.msg = ''; render(); } else if (S.modal === 'rules') { S.modal = S.st && S.st.phase === 'over' ? 'over' : null; renderOverlay(); } else if (S.modal === 'deck') { S.modal = null; render(); } else if (S.modal === 'pile' || S.modal === 'library') { S.modal = S.st && S.st.phase === 'over' && S.screen === 'game' ? 'over' : null; renderOverlay(); } else if (S.menu || S.showLog) { S.menu = false; S.showLog = false; render(); } else if (S.screen === 'game' && S.sel != null) { S.sel = null; render(); } }
  });
  function saveCfg() {
    const diff = {}; for (const k of Object.keys(S.cfg)) if (JSON.stringify(S.cfg[k]) !== JSON.stringify(CC.DEFAULT_CFG[k])) diff[k] = S.cfg[k];
    LS.set('cc.cfg', diff);
  }
  function downloadCsv() {
    const logs = loadLogs();
    const head = ['id', 'at', 'mode', 'heroA', 'heroB', 'first', 'winner', 'reason', 'rounds', 'turns', 'sec', 'upgradesA', 'upgradesB', 'investsA', 'investsB', 'manualsA', 'manualsB', 'cfg', 'fun', 'again', 'roblox', 'pay', 'best', 'note'];
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const lines = [head.join(',')];
    for (const g of logs) {
      const svs = g.surveys && g.surveys.length ? g.surveys : [{}];
      for (const v of svs) lines.push([g.id, g.at, g.mode, g.heroA, g.heroB, g.first, g.winner, g.reason, g.rounds, g.turns, g.sec, g.upgrades.A, g.upgrades.B, g.invests.A, g.invests.B, g.manuals.A, g.manuals.B, JSON.stringify(g.cfg), v.fun, v.again, v.roblox, v.pay, v.best, v.note].map(q).join(','));
    }
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cardchess-logs.csv'; document.body.appendChild(a); a.click(); a.remove();
  }
  function importJson() {
    S.confirm = null;
    ovl.innerHTML = `<div class="overlay"><div class="modal"><h2>기록 합치기</h2><p class="sub">친구가 복사해 준 JSON을 붙여넣으세요. 같은 판은 한 번만 들어갑니다.</p><textarea id="imp" rows="8" style="width:100%"></textarea><div class="row"><button class="btn pri" id="impgo">합치기</button><button class="btn" data-act="closemodal">닫기</button></div></div></div>`;
    document.getElementById('impgo').onclick = () => {
      try {
        const arr = JSON.parse(document.getElementById('imp').value);
        if (!Array.isArray(arr)) throw new Error();
        const logs = loadLogs(); let n = 0;
        for (const g of arr) {
          if (!g || typeof g.id !== 'string' || !g.played) continue;
          const ex = logs.find(x => x.id === g.id);
          if (ex) { for (const v of g.surveys || []) if (!ex.surveys.some(w => JSON.stringify(w) === JSON.stringify(v))) ex.surveys.push(v); }
          else { logs.push(g); n++; }
        }
        saveLogs(logs); ovl.innerHTML = ''; toast(`${n}판을 합쳤습니다`); render();
      } catch (e) { toast('JSON 형식이 아닙니다'); }
    };
  }

  // 초대 링크로 들어오면 바로 참가
  const m = /^#join-([A-Z0-9]{5})$/i.exec(location.hash);
  if (m) {
    S.joinCode = m[1].toUpperCase();
    const tryJoin = (n) => {
      if (NET.available()) { S.net = { status: 'connecting', code: S.joinCode }; NET.join(S.joinCode); render(); }
      else if (n < 20) setTimeout(() => tryJoin(n + 1), 300);
    };
    tryJoin(0);
  }
  // ── 시너지 표시: 손패 카드에 마우스를 올리거나 고르면, 함께 쓰기 좋은 손패 카드와 보드 기물이 금색으로 빛난다 ──
  const UP_ABIL = ['upTwice', 'upHeavy', 'upAp', 'upDraw', 'linkShare'];
  const DEATH_PAY = ['giant', 'tomb', 'digger', 'bonemage', 'wheel', 'harvest'], DEATH_FEED = ['skeleton', 'summoner', 'minisk', 'bomb', 'rat', 'ghoul'];
  const DMG_SPELL = ['fireball', 'bone', 'whirl', 'quake', 'sweep', 'spike'];
  function synTags(id) {
    const cd = CARDS[id] || {}, t = new Set(), ab = cd.abil || [];
    if (cd.race === 'chess' || id === 'castling' || id === 'rally') t.add('chess');
    if (cd.race === 'robot') t.add('robot');
    if (cd.up || id === 'masterup' || id === 'spanner' || id === 'emergency') t.add('upSrc');
    if (ab.some(x => UP_ABIL.includes(x)) || id === 'queen') t.add('upSink');
    if (DEATH_PAY.includes(id)) t.add('deathPay');
    if (DEATH_FEED.includes(id) || cd.token) t.add('deathFeed');
    if (DMG_SPELL.includes(id)) t.add('dmgSpell');
    if (id === 'recover') t.add('dmgPay');
    if (cd.type === 'unit' && cd.race !== 'robot' && cd.race !== 'chess') t.add('unit');
    if (id === 'warband' || id === 'mass') t.add('wide');
    return t;
  }
  function synergic(a, b) {
    if (a === b) return false;
    const A = synTags(a), B = synTags(b), both = (x, y) => (A.has(x) && B.has(y)) || (A.has(y) && B.has(x));
    return (A.has('chess') && B.has('chess')) || (A.has('robot') && B.has('robot') && (a === 'linkbot' || b === 'linkbot' || a === 'spanner' || b === 'spanner')) ||
      both('upSrc', 'upSink') || both('deathPay', 'deathFeed') || both('dmgSpell', 'dmgPay') || (A.has('wide') && CARDS[b] && CARDS[b].type === 'unit') || (B.has('wide') && CARDS[a] && CARDS[a].type === 'unit') ||
      (A.has('upSrc') && CARDS[b] && CARDS[b].type === 'unit' && a === 'mass');
  }
  function showSyn(uid) {
    document.querySelectorAll('.syn').forEach(e => e.classList.remove('syn'));
    const st = S.st; if (!st || !uid) return;
    const me = S.mode === 'hot' ? st.active : actingSide(), pl = st.players[me], c = pl.hand.find(x => x.uid === uid); if (!c) return;
    for (const h of pl.hand) if (synergic(c.id, h.id)) { const e = document.querySelector(`.hand [data-uid="${h.uid}"]`); if (e) e.classList.add('syn'); }
    for (const p of st.pieces) if (p.side === me && !p.king && synergic(c.id, p.card)) { const e = document.querySelector(`#board .pc[data-pid="${p.id}"]`); if (e) e.classList.add('syn'); }
  }
  document.addEventListener('mouseover', ev => { const c = ev.target.closest && ev.target.closest('.hand [data-uid]'); showSyn(c ? c.dataset.uid : (S.pending && S.pending.uid)); });
  window.__cardchess = S; // 디버그·자동 테스트용
  render();
})();
