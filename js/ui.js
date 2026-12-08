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
  const RACE_KO = { chess: '체스', robot: '로봇', undead: '언데드' };
  const LOG_KEY = 'cardchess.logs.v1';

  const S = {
    screen: 'lobby', mode: null, st: null,
    heroA: LS.get('cc.heroA', 'chessking'), heroB: LS.get('cc.heroB', 'engineer'),
    cfg: Object.assign({}, CC.DEFAULT_CFG, LS.get('cc.cfg', {})),
    curtain: LS.get('cc.curtain', true), showPreview: true, showLast: true, showRange: true,
    sel: null, pending: null, mull: new Set(), msg: '', msgErr: false, modal: null, confirm: null,
    deadline: 0, timerKey: '', curtainFor: null, lastActive: null, botTimer: null, botCount: 0,
    net: { status: '', code: '', guestHero: null, hostHero: null, err: '' },
    meta: null, logged: false, survey: null, joinCode: '',
  };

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
    S.st = CC.newGame({ heroA: S.heroA, heroB: S.heroB, cfg: S.cfg });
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
    }, st.phase === 'play' ? 700 : 400);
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
    if (s === 'connected' && NET.role === 'guest') NET.send({ t: 'hello', hero: S.heroA });
    if (s === 'closed') toast('상대와 연결이 끊겼습니다');
    render();
  };
  NET.onMsg = m => {
    if (NET.role === 'host') {
      if (m.t === 'hello' && HEROES[m.hero]) {
        S.net.guestHero = m.hero;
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
    return (c, d) => { if (view === 'B') { c = 6 - c; d = 14 - d; } return [c * 1.5 + 1, d * 0.8660254 + 0.8660254]; };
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
  function pieceSvg(st, P, p, view) {
    const e = CC.eff(st, p), [x, y] = P(p.c, p.d);
    const r = p.king ? 0.72 : p.token ? 0.5 : 0.62;
    const label = p.king ? '왕' : CARDS[p.card].short;
    let s = `<g class="pc">`;
    s += `<circle cx="${x}" cy="${(y + 0.07).toFixed(2)}" r="${r}" fill="#0004"/>`;
    s += `<circle cx="${x}" cy="${y}" r="${r}" fill="${COL[p.side]}" stroke="${p.king ? '#f2c14e' : '#fff'}" stroke-width="${p.king ? 0.13 : 0.07}"/>`;
    s += `<circle cx="${x}" cy="${(y - r * 0.35).toFixed(2)}" r="${(r * 0.55).toFixed(2)}" fill="#fff" opacity="0.13"/>`;
    s += `<text class="lbl" x="${x}" y="${(y - 0.06).toFixed(2)}" font-size="${p.token ? 0.42 : 0.56}" fill="#fff">${label}</text>`;
    s += `<circle cx="${(x - 0.48).toFixed(2)}" cy="${(y + 0.44).toFixed(2)}" r="0.27" fill="#f2c14e" stroke="#2a1d10" stroke-width="0.03"/><text class="lbl" x="${(x - 0.48).toFixed(2)}" y="${(y + 0.45).toFixed(2)}" font-size="0.34" fill="#2a1d10">${e.atk}</text>`;
    const hurt = e.hp < e.maxHp;
    s += `<circle cx="${(x + 0.48).toFixed(2)}" cy="${(y + 0.44).toFixed(2)}" r="0.27" fill="${hurt ? '#ff6b4a' : '#fff'}" stroke="#2a1d10" stroke-width="0.03"/><text class="lbl" x="${(x + 0.48).toFixed(2)}" y="${(y + 0.45).toFixed(2)}" font-size="0.34" fill="${hurt ? '#fff' : '#2a1d10'}">${e.hp}</text>`;
    for (let i = 0; i < 6; i++) {
      if (e.dir[i] <= 0) continue;
      const v = CC.dirVec(p.side, i), [nx, ny] = P(p.c + v[0], p.d + v[1]);
      const ux = (nx - x) / 1.732, uy = (ny - y) / 1.732, bx = x + ux * 0.84, by = y + uy * 0.84;
      s += `<polygon points="${(bx + ux * 0.2).toFixed(2)},${(by + uy * 0.2).toFixed(2)} ${(bx - uy * 0.14).toFixed(2)},${(by + ux * 0.14).toFixed(2)} ${(bx + uy * 0.14).toFixed(2)},${(by - ux * 0.14).toFixed(2)}" fill="#f2c14e" stroke="#2a1d10" stroke-width="0.02"/>`;
      if (e.dir[i] > 1) s += `<text class="lbl" x="${(bx + ux * 0.42).toFixed(2)}" y="${(by + uy * 0.42).toFixed(2)}" font-size="0.26" fill="#2a1d10">${e.dir[i]}</text>`;
    }
    if (p.manual) s += `<circle cx="${(x + 0.5).toFixed(2)}" cy="${(y - 0.46).toFixed(2)}" r="0.12" fill="#8a8a8a" stroke="#fff" stroke-width="0.03"/>`;
    return s + '</g>';
  }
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
  function boardSvg(st, view, opt) {
    opt = opt || {};
    const P = projector(view);
    let s = `<svg id="${opt.id || 'board'}" class="bd" viewBox="-1.5 -1.7 14 17.3" role="img" aria-label="육각 보드">`;
    s += `<defs><pattern id="hatch" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.4" height="0.4" fill="#f3d0c6"/><rect width="0.18" height="0.4" fill="#e9795f"/></pattern>`;
    for (const [id, col] of [['pre', '#14315f'], ['last', '#ff8a3d'], ['atk', '#d7263d']])
      s += `<marker id="m-${id}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${col}"/></marker>`;
    s += `</defs>`;
    const hl = opt.hl || {};
    for (const x of CC.ALL_CELLS) {
      const [px, py] = P(x.c, x.d), k = CC.key(x.c, x.d);
      if (st.removed[k]) { s += `<polygon points="${hexPts(px, py, 0.97)}" fill="#1a1220" stroke="#4a3a55" stroke-width="0.03" stroke-dasharray="0.1 0.1"/>`; continue; }
      if (st.trees && st.trees[k]) { s += treeSvg(px, py, st.marked[k]); continue; }
      const z = CC.depth('A', x.d) <= 2 ? 'zA' : CC.depth('B', x.d) <= 2 ? 'zB' : '';
      s += `<polygon class="cell ${z}${st.marked[k] ? ' marked' : ''}" points="${hexPts(px, py, 0.97)}" data-c="${x.c}" data-d="${x.d}"/>`;
      if (hl.range && hl.range.has(k)) s += `<polygon class="hl" style="fill:#e5484d;opacity:.2" points="${hexPts(px, py, 0.9)}"/>`;
      if (hl.cells && hl.cells.has(k)) s += `<polygon class="hl" points="${hexPts(px, py, 0.78)}"/>`;
    }
    if (opt.showLast && st.lastEvents && st.lastEvents.length) s += evSvg(st, P, st.lastEvents, 'last');
    for (const p of st.pieces) s += pieceSvg(st, P, p, view);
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
        if (info.kind === 'cell') add(info.cells);
        else if (['piece', 'pieceDir', 'pieceEx', 'multi'].includes(info.kind)) {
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
  }

  function heroPicker(which, title, sub) {
    const cur = which === 'A' ? S.heroA : S.heroB;
    return `<div class="pickrow"><h2>${title}</h2><div class="sub">${sub}</div><div class="heroes">` +
      Object.entries(HEROES).map(([id, h]) => `<button class="herocard" data-act="hero" data-w="${which}" data-h="${id}" aria-pressed="${cur === id}">
        <b><span class="dot" style="background:${h.color}"></span> ${esc(h.name)}</b><span>${esc(h.desc)}</span></button>`).join('') + `</div></div>`;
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
       <label>링크봇 강화가 나중 로봇에도 적용<input type="checkbox" data-cfgb="linkbotFuture" ${S.cfg.linkbotFuture ? 'checked' : ''}></label>
       <label>같은 기물은 한 턴에 '행동' 1번<input type="checkbox" data-cfgb="manualOncePerPiece" ${S.cfg.manualOncePerPiece ? 'checked' : ''}></label>
       <label>중앙 나무 2그루<input type="checkbox" data-cfgb="trees" ${S.cfg.trees ? 'checked' : ''}></label>`;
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
      <div class="links"><button class="btn" data-act="rules">규칙 요약</button><button class="btn" data-act="stats">기록·설문 통계</button></div>
    </div>`;
  }

  function barHtml(side) {
    const st = S.st, pl = st.players[side], k = CC.kingOf(st, side);
    const ke = k ? CC.eff(st, k) : { hp: 0, maxHp: 1 };
    const active = st.active === side && st.phase !== 'over';
    const extra = [];
    if (pl.hero === 'acrobat') extra.push(`죽은 언데드 <b>${pl.undeadDeaths}</b>`);
    if (pl.masterN > 0) extra.push(`숙련 강화 <b>+${pl.masterN}</b>`);
    const rb = pl.rb; if (rb.atk || rb.hp || rb.dir.some(x => x)) extra.push(`로봇 공유 <b>공+${rb.atk} 체+${rb.hp}${rb.dir.some(x => x) ? ' 사거리↑' : ''}</b>`);
    return `<div class="bar"><div class="who"><span style="display:flex;align-items:center;gap:8px"><span class="dot ${side}"></span><b>${esc(HEROES[pl.hero].name)}</b><span class="sub">${whoTag(side)} · ${side === 'A' ? '아래' : '위'}${st.first === side ? ' · 선공' : ''}</span></span>${active ? '<span class="turnbadge">차례</span>' : ''}</div>
      <div class="kv"><span>왕 체력 <b>${Math.max(0, ke.hp)}/${ke.maxHp}</b></span><span>공 <b>${k ? CC.eff(st, k).atk : 0}</b></span></div>
      <div class="hpbar"><i style="width:${Math.max(0, Math.min(100, 100 * ke.hp / ke.maxHp))}%"></i></div>
      <div class="kv"><span>행동권 <b>${pl.ap}</b>${pl.apBonus ? ` (다음 +${pl.apBonus})` : ''}</span><span>손패 <b>${pl.hand.length}</b></span><span>덱 <b>${pl.deck.length}</b></span>${pl.exhausted.length ? `<span>소멸 <b>${pl.exhausted.length}</b></span>` : ''}${extra.map(x => `<span>${x}</span>`).join('')}</div></div>`;
  }

  function infoHtml() {
    const st = S.st, p = S.sel != null ? CC.pieceById(st, S.sel) : null;
    if (!p) return `<div class="bar info empty"><h3>기물 정보</h3><p>보드의 기물을 누르면 스탯과 사거리가 보입니다. 내 기물이면 여기서 행동·강화를 고릅니다.</p></div>`;
    const e = CC.eff(st, p), cd = CARDS[p.card], mine = p.side === actingSide();
    const dirs = e.dir.map((v, i) => v ? `${CC.DIR_NAMES[i]}+${v}` : '').filter(Boolean).join(', ');
    let txt = p.king ? `${HEROES[st.players[p.side].hero].name}의 왕. 체력이 0이 되면 패배합니다. 스스로 이동하지 않고 '행동'으로 1칸 움직입니다.` + (HEROES[st.players[p.side].hero].kingLink ? ' 이어진 체스 기물 하나당 공격력 +2, 체력 +1.' : '') : cd.text;
    if (p.card === 'mergebot') txt = '합친 능력: ' + (p.abil.length ? p.abil.map(a => ({ multi3: '셋까지 공격', charge: '돌격', linkShare: '강화 공유', mourn: '추모', giant: '거인 성장', deathSkull: '유언 해골', deathBomb: '유언 폭발', noAct: '행동 안 함' }[a] || a)).join(', ') : '없음');
    let btns = '';
    const pd = S.pending;
    if (mine && canAct() && st.phase === 'play') {
      if (pd && pd.k === 'manual' && pd.pid === p.id) {
        btns = `<p>${pd.to ? '공격할 적(빨간 테두리)을 누르거나, 이동만 하고 끝내세요.' : '이동할 칸(초록)이나 공격할 적(빨간 테두리)을 고르세요.'}</p><div class="btns">${pd.to ? '<button class="btn sm pri" data-act="manualgo">이동만 하고 끝내기</button>' : ''}<button class="btn sm" data-act="cancel">취소</button></div>`;
      } else if (pd && pd.k === 'upgrade' && pd.pid === p.id) {
        btns = pd.stat === 'rng' ? `<p>사거리를 늘릴 방향을 보드의 화살표로 고르세요.</p><div class="btns"><button class="btn sm" data-act="cancel">취소</button></div>` :
          `<div class="btns"><button class="btn sm" data-act="upg" data-s="atk">공격력 +1</button><button class="btn sm" data-act="upg" data-s="hp">체력 +1</button><button class="btn sm" data-act="upg" data-s="rng">사거리 +1 (방향)</button><button class="btn sm" data-act="cancel">취소</button></div>`;
      } else {
        const ac = st.cfg.actionCost, uc = st.cfg.upgradeCost, ap = st.players[p.side].ap;
        const canManual = !p.abil.includes('noAct') && !(st.cfg.manualOncePerPiece && p.manual) && ap >= ac;
        btns = `<div class="btns"><button class="btn sm" data-act="manual" ${canManual ? '' : 'disabled'}>행동 (${ac})</button><button class="btn sm" data-act="upgrade" ${ap >= uc ? '' : 'disabled'}>강화 (${uc})</button></div>`;
      }
    }
    return `<div class="bar info"><h3><span class="dot ${p.side}"></span> ${esc(CC.nameOf(st, p))}</h3>
      <div class="kv"><span>공 <b>${e.atk}</b></span><span>체 <b>${e.hp}/${e.maxHp}</b></span><span>사거리 <b>${e.rng}</b>${dirs ? ` (${dirs})` : ''}</span><span>이동 <b>${e.mv}</b></span>${e.link ? `<span>연결 <b>${e.link}</b></span>` : ''}${p.moved ? `<span>이번 턴 이동 <b>${p.moved}</b></span>` : ''}</div>
      <p>${esc(txt)}${p.manual ? ' · 이번 턴에 행동함' : ''}</p>${btns}</div>`;
  }

  function cardHtml(card, side, opt) {
    const st = S.st, cd = CARDS[card.id], cost = CC.cardCost(st, cd), pl = st.players[side];
    const N = (pl.mastery[card.uid] || 0) + 1;
    const on = opt.on ? ' on' : '', no = opt.dim ? ' no' : '', mull = opt.mull ? ' mull' : '';
    return `<button class="card${on}${no}${mull}" data-act="${opt.act || 'card'}" data-uid="${esc(card.uid)}">
      <span class="cost">${cost}</span>
      <span class="nm">${esc(cd.name)}</span>
      <span class="tp">${cd.type === 'unit' ? RACE_KO[cd.race] + ' 기물' : '주문'}${cd.hero ? ' · <b class="hero">영웅 전용</b>' : ''}${cd.mastery ? ' · 다음 N=' + N : ''}</span>
      ${cd.type === 'unit' ? `<span class="st"><span>공 ${cd.atk}</span><span>체 ${cd.hp}</span><span>사 ${cd.rng}</span><span>이 ${cd.mv}</span></span>` : ''}
      <span class="tx">${esc(cd.text)}</span></button>`;
  }

  function hintText() {
    const st = S.st, pd = S.pending;
    if (st.phase === 'over') return '게임이 끝났습니다.';
    if (!canAct()) {
      if (S.mode === 'bot') return '봇이 두는 중…';
      if (S.mode === 'hot') return '';
      return '상대 차례입니다. 상대 기물이 턴 끝에 어떻게 움직일지 화살표로 보입니다.';
    }
    if (st.phase === 'place') return pd ? '파란 칸(맨 뒷열)에 놓으세요.' : `덱에서 기물을 골라 맨 뒷열에 놓으세요. 비용 합계 ${st.cfg.placeBudget}까지, 주문은 낼 수 없습니다.`;
    if (st.phase === 'mulligan') return '바꿀 카드를 눌러 고른 뒤 확정하세요. 한 번만 바꿀 수 있습니다.';
    if (pd && pd.k === 'play') {
      const k = pd.info.kind, nm = CARDS[pd.cardId].name;
      if (k === 'cell') return `${nm}: 초록 칸(내 진영 뒤 3줄)에 놓으세요.`;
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
    if (S.showPreview && st.phase === 'play') preview = CC.preview(st, st.active);
    const pl = st.players[me];
    const msg = S.msg || hintText();
    let controls = '';
    const pd = S.pending;
    if (st.phase === 'place' && canAct()) {
      const left = st.cfg.placeBudget - pl.placeSpent;
      const seen = new Set();
      const units = pl.deck.filter(x => CARDS[x.id].type === 'unit' && CARDS[x.id].cost <= left && !seen.has(x.id) && seen.add(x.id));
      controls = `<div class="bar"><div class="who"><b>초기 배치</b><span class="sub">남은 비용 ${left}</span></div><div class="decklist">` +
        (units.length ? units.map(x => `<button class="btn sm${pd && pd.uid === x.uid ? ' pri' : ''}" data-act="placepick" data-uid="${esc(x.uid)}">${esc(CARDS[x.id].name)} (${CARDS[x.id].cost})</button>`).join('') : '<span class="sub">더 놓을 수 있는 기물이 없습니다.</span>') +
        `</div><div class="actions"><button class="btn pri" data-act="placedone">배치 완료</button></div></div>`;
    } else if (st.phase === 'mulligan' && canAct()) {
      controls = `<div class="actions"><button class="btn pri" data-act="mulligan">${S.mull.size ? S.mull.size + '장 바꾸고 확정' : '그대로 확정'}</button></div>`;
    }
    const showHand = st.phase !== 'place' && !(S.mode === 'hot' && S.curtainFor);
    const handHtml = showHand ? `<div class="hand" aria-label="내 손패">${pl.hand.length ? pl.hand.map((c, i) => {
      const cd = CARDS[c.id];
      const on = pd && pd.k === 'play' && pd.uid === c.uid;
      const dim = st.phase === 'play' && CC.cardCost(st, cd) > pl.ap;
      return cardHtml(c, me, { on, dim, mull: st.phase === 'mulligan' && S.mull.has(i) });
    }).join('') : '<span class="sub" style="padding:8px">손패가 없습니다.</span>'}</div>` : '';
    let actions = '';
    if (st.phase === 'play') {
      const pips = Array.from({ length: Math.max(pl.ap, st.cfg.apCap) }, (_, i) => `<i class="${i < pl.ap ? 'f' : ''}"></i>`).slice(0, Math.max(pl.ap, 3)).join('');
      const can = canAct();
      const inv = can && pl.ap > 0 ? Array.from({ length: pl.ap }, (_, i) => `<button class="btn sm" data-act="invest" data-n="${i + 1}">투자 ${i + 1} → 다음 턴 +${pl.invested + i + 2}</button>`).join('') : '';
      const useBtn = pd && pd.k === 'play' && pd.info.kind === 'none' ? `<button class="btn pri" data-act="usecard">사용하기</button>` : '';
      const cancel = pd ? `<button class="btn sm" data-act="cancel">취소</button>` : '';
      actions = `<div class="actions"><span class="ap" aria-label="행동권 ${pl.ap}">${pips}</span><b style="margin-right:8px">행동권 ${pl.ap}</b>${useBtn}${cancel}${inv}
        <span style="flex:1"></span><button class="btn warn sm" data-act="concede" ${st.phase === 'over' ? 'disabled' : ''}>항복</button>
        <button class="btn pri" data-act="end" ${can ? '' : 'disabled'}>턴 종료</button></div>`;
    }
    const logItems = st.log.slice(-80).reverse().map(l => `<li><b>R${l.r}</b>${esc(l.t)}</li>`).join('');
    const netWarn = (S.mode === 'guest' || S.mode === 'host') && !NET.isOpen() ? `<button class="btn sm warn" data-act="${S.mode === 'guest' ? 'reconnect' : 'noop'}">${S.mode === 'guest' ? '연결 끊김 — 다시 연결' : '상대 연결 끊김 — 기다리는 중'}</button>` : '';
    app.innerHTML = `<div class="game">
      <div class="col left">${barHtml(foe)}${barHtml(me)}${infoHtml()}</div>
      <div class="center">
        <div class="status"><span class="msg${S.msgErr ? ' err' : ''}">${esc(msg)}</span>${netWarn}<div class="timer hide" id="timer"><span>-</span><div class="t"><i></i></div></div></div>
        <div class="boardwrap">${boardSvg(st, view, { hl, compass, preview, showLast: S.showLast })}</div>
        <div class="toggles">
          <label><input type="checkbox" data-tg="showPreview" ${S.showPreview ? 'checked' : ''}> 턴 종료 미리보기</label>
          <label><input type="checkbox" data-tg="showLast" ${S.showLast ? 'checked' : ''}> 직전 결과</label>
          <label><input type="checkbox" data-tg="showRange" ${S.showRange ? 'checked' : ''}> 선택 기물 사거리</label>
          <span class="legend"><span><i style="background:#14315f"></i>이번 턴 끝 예상</span><span><i style="background:#ff8a3d"></i>직전 결과</span><span><i style="background:#e9795f"></i>다음 축소</span></span>
          <span class="sub">${st.round}라운드 · 축소 ${st.cfg.shrinkStart}R · 서든데스 ${st.cfg.suddenStart}R</span>
        </div>
        ${controls}${handHtml}${actions}
      </div>
      <div class="col right"><div class="bar"><div class="who"><b>기록</b><span><button class="btn sm" data-act="rules">규칙</button> <button class="btn sm" data-act="tolobby">나가기</button></span></div><ul class="loglist">${logItems}</ul></div></div>
    </div>`;
  }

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
    else if (S.confirm) {
      h = `<div class="overlay"><div class="modal"><h2>${esc(S.confirm.title)}</h2><p>${esc(S.confirm.text)}</p><div class="row"><button class="btn pri" data-act="confirmyes">${esc(S.confirm.yes)}</button><button class="btn" data-act="confirmno">취소</button></div></div></div>`;
    }
    ovl.innerHTML = h;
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
      <h3>흐름</h3><ul><li>초기 배치: 덱에서 기물을 비용 합계 ${c.placeBudget}까지 맨 뒷열에 놓습니다. 후공은 선공 배치를 보고 놓습니다.</li>
        <li>시작 손패 ${c.handStart}장, 멀리건 ${c.mulligan}회.</li>
        <li>행동권은 1턴 1, 2턴 2, 3턴부터 3. 받은 기본 행동권만큼 카드를 뽑습니다(손패 상한 ${c.handMax}장, 넘치면 덱 맨 아래로).</li>
        <li>턴을 마치면 <b>턴을 마친 쪽 기물만</b> 자동 행동합니다.</li></ul>
      <h3>행동권으로 하는 일</h3><ul><li>카드 사용: 기물은 내 진영(뒤 3줄) 빈 칸에, 주문은 대상에. 쓴 카드는 덱 맨 아래로 돌아갑니다(소멸 제외).</li>
        <li>행동(${c.actionCost}): 내 기물 하나를 직접 이동·공격. 같은 기물은 한 턴에 한 번. 왕은 이것으로만 1칸 움직입니다.</li>
        <li>강화(${c.upgradeCost}): 내 기물의 공격력·체력 +1, 또는 사거리를 한 방향으로 +1.</li>
        <li>투자: 이번 턴 행동권 n을 넘기면 다음 턴 n+1을 더 받습니다. 보유 상한 ${c.apCap}.</li></ul>
      <h3>자동 행동 (임시 규칙)</h3><ul><li>순서: 상대 진영에 가까운 기물부터, 같은 줄이면 왼쪽부터.</li>
        <li>사거리 안에 적이 있으면 공격. 없으면 상대 왕과의 거리가 가장 줄어드는 칸으로 이동(동점 12시 → 2시 → 10시)하고, 이동 중 적이 사거리에 들어오면 멈춰서 공격합니다.</li>
        <li>대상: 사거리 안의 왕 → 체력이 가장 낮은 적 → 가장 가까운 적 → 왼쪽.</li>
        <li>기물은 다른 기물을 통과하지 못합니다. 막히면 그 자리에 섭니다.</li></ul>
      <h3>맵</h3><ul><li>클래식 보드는 좌우가 둥근 45칸입니다. 가운데 나무 2그루는 지나가거나 기물을 놓을 수 없지만, 사거리 공격은 막지 않습니다. 밀려난 기물과 수레바퀴도 나무에서 멈춥니다.</li><li>${c.shrinkStart}라운드가 끝날 때부터 매 라운드 바깥 고리가 사라집니다. 사라질 칸은 1라운드 전에 빗금으로 표시되고, 그 칸의 기물은 왕을 포함해 파괴됩니다.</li>
        <li>${c.suddenStart}라운드가 끝날 때부터 양쪽 왕이 매 라운드 ${c.suddenDmg}, ${c.suddenDmg + c.suddenInc}, … 피해를 받습니다.</li></ul>
      <h3>이번 MVP에서 정한 해석</h3><ul><li>체스 연결 보너스는 <b>바로 옆에 붙은</b> 아군 체스 기물 수만큼 적용. 체스 킹의 왕도 체스 기물로 칩니다. 연결이 끊겨 체력이 0 이하가 되면 죽습니다.</li>
        <li>링크봇 강화는 ${c.linkbotFuture ? '나중에 내는 로봇에도' : '그 순간 필드의 로봇에만'} 적용됩니다.</li>
        <li>숙련 N은 카드마다 저장되고 처음 1, 쓸 때마다 +1. 영혼 수확은 왕의 공격력·체력·사거리 +1(이동 제외)과 카드 1장 드로우.</li>
        <li>해골 수레바퀴는 원하는 방향으로 굴리고, 아군은 통과, 맵 끝이나 사라진 칸에서 멈춥니다.</li>
        <li>휘잉 돌풍!은 기물·나무·맵 끝·사라진 칸에 막히면 멈춥니다. 꼬마 해골 소환 칸이 막히면 적 왕 주변 빈칸, 그것도 없으면 소환되지 않습니다.</li>
        <li>살 주고 뼈 치기!는 왕도 노릴 수 있습니다.</li></ul>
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
      if (info.kind === 'cell') { dispatch({ t: 'play', uid: pd.uid, c, d }); return; }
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

  document.addEventListener('click', ev => {
    const cmp = ev.target.closest('[data-dir]');
    if (cmp && S.screen === 'game') { onDir(+cmp.dataset.dir); return; }
    const cell = ev.target.closest('#board [data-c]');
    if (cell && S.screen === 'game') { onCell(+cell.dataset.c, +cell.dataset.d); return; }
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act, st = S.st;
    switch (a) {
      case 'hero': if (b.dataset.w === 'A') { S.heroA = b.dataset.h; LS.set('cc.heroA', S.heroA); if (NET.role === 'guest') NET.send({ t: 'hello', hero: S.heroA }); } else { S.heroB = b.dataset.h; LS.set('cc.heroB', S.heroB); } render(); break;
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
        S.st = CC.newGame({ heroA: S.heroA, heroB: S.net.guestHero, cfg: S.cfg });
        S.meta = { id: S.st.seed + '-' + Date.now(), started: Date.now() };
        S.screen = 'game'; S.sel = null; clearPending(); S.msg = ''; S.modal = null; S.logged = false; S.lastActive = null; S.timerKey = '';
        afterChange(); break;
      case 'cfgreset': S.cfg = Object.assign({}, CC.DEFAULT_CFG); LS.set('cc.cfg', {}); render(); break;
      case 'rules': S.modal = 'rules'; renderOverlay(); break;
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
      case 'cancel': clearPending(); S.msg = ''; S.msgErr = false; render(); break;
      case 'manual': if (S.sel != null) { S.pending = { k: 'manual', pid: S.sel, to: null }; S.msg = ''; render(); } break;
      case 'manualgo': if (S.pending && S.pending.to) dispatch({ t: 'manual', pid: S.pending.pid, to: { c: S.pending.to.c, d: S.pending.to.d } }); break;
      case 'upgrade': if (S.sel != null) { S.pending = { k: 'upgrade', pid: S.sel, stat: null }; S.msg = ''; render(); } break;
      case 'upg':
        if (b.dataset.s === 'rng') { S.pending.stat = 'rng'; render(); }
        else dispatch({ t: 'upgrade', pid: S.pending.pid, stat: b.dataset.s });
        break;
      case 'invest': dispatch({ t: 'invest', n: +b.dataset.n }); break;
      case 'end': dispatch({ t: 'end' }); break;
      case 'concede': S.confirm = { title: '항복할까요?', text: '이 판은 패배로 기록됩니다.', yes: '항복', then: 'concede' }; renderOverlay(); break;
      case 'again':
        if (S.mode === 'host') { if (!NET.isOpen()) { toast('상대와 연결되어 있지 않습니다'); break; } S.st = CC.newGame({ heroA: S.heroA, heroB: S.net.guestHero || S.st.players.B.hero, cfg: S.cfg }); S.meta = { id: S.st.seed + '-' + Date.now(), started: Date.now() }; S.modal = null; S.logged = false; S.sel = null; clearPending(); S.lastActive = null; S.timerKey = ''; afterChange(); }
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
    if (ev.key === 'Escape') { if (S.pending) { clearPending(); S.msg = ''; render(); } else if (S.modal === 'rules') { S.modal = S.st && S.st.phase === 'over' ? 'over' : null; renderOverlay(); } }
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
  window.__cardchess = S; // 디버그·자동 테스트용
  render();
})();
