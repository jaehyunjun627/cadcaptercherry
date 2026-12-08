/* 카드체스 MVP — 온라인 대전 (PeerJS / WebRTC P2P)
 * 방장(host)이 게임 상태의 주인이다. 참가자(guest)는 액션만 보내고, 방장이 엔진으로 검증·적용한 뒤 상태를 돌려준다.
 * 서버가 필요 없고, PeerJS 공개 중계 서버는 처음 연결(시그널링)에만 쓴다. */
(function (root) {
  'use strict';
  const PREFIX = 'cardchess-mvp-';
  const NET = {
    peer: null, conn: null, role: null, code: null,
    onMsg: () => {}, onStatus: () => {},
    available() { return typeof root.Peer === 'function'; },
    newCode() {
      const al = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let s = ''; for (let i = 0; i < 5; i++) s += al[Math.floor(Math.random() * al.length)];
      return s;
    },
    host(code) {
      this.close(); this.role = 'host'; this.code = code;
      const peer = this.peer = new root.Peer(PREFIX + code, { debug: 1 });
      peer.on('open', () => this.onStatus('waiting'));
      peer.on('connection', c => {
        if (this.conn && this.conn !== c) { try { this.conn.close(); } catch (e) {} }
        this.conn = c; this.wire(c);
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
      peer.on('error', e => this.onStatus('error', e && e.type));
    },
    join(code) {
      this.close(); this.role = 'guest'; this.code = code;
      const peer = this.peer = new root.Peer({ debug: 1 });
      peer.on('open', () => { this.conn = peer.connect(PREFIX + code, { reliable: true }); this.wire(this.conn); this.onStatus('connecting'); });
      peer.on('error', e => this.onStatus('error', e && e.type));
    },
    reconnect() { if (this.role === 'guest' && this.code) this.join(this.code); },
    wire(c) {
      c.on('open', () => this.onStatus('connected'));
      c.on('data', raw => {
        let m = raw;
        if (typeof raw === 'string') { try { m = JSON.parse(raw); } catch (e) { return; } }
        if (m && typeof m === 'object' && typeof m.t === 'string') this.onMsg(m);
      });
      c.on('close', () => { if (c === this.conn) this.onStatus('closed'); });
      c.on('error', () => { if (c === this.conn) this.onStatus('closed'); });
    },
    send(obj) { if (this.conn && this.conn.open) { this.conn.send(JSON.stringify(obj)); return true; } return false; },
    isOpen() { return !!(this.conn && this.conn.open); },
    close() {
      try { if (this.conn) this.conn.close(); } catch (e) {}
      try { if (this.peer) this.peer.destroy(); } catch (e) {}
      this.conn = null; this.peer = null; this.role = null;
    },
  };
  root.CCNet = NET;
})(window);
