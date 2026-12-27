// Peer-to-peer rooms. One player hosts; everyone else connects straight to the host's browser over WebRTC data
// channels, so the game needs no server of its own (it is hosted as plain files).
//   Two browsers still need a meeting point to find each other ("signalling"). The free public PeerJS server does
//   that: it relays a handful of small set-up messages per player and nothing afterwards; game traffic never passes
//   through it. A room code is simply the host's address on that server.
//   ?netlocal=1 swaps the server for a BroadcastChannel, which lets two tabs of one browser connect without leaving
//   the machine (used by the tests).
const SERVER = 'wss://0.peerjs.com/peerjs?key=peerjs&version=1.5.4';
// STUN lets two players behind home routers reach each other; TURN relays for the networks where that fails.
// These are the public defaults of the PeerJS service.
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }] };
const PREFIX = 'nx7room1-';     // namespace on the shared server; bump the digit when the message format changes
const LOCAL = typeof location !== 'undefined' && /[?&]netlocal=1/.test(location.search);
const JOIN_TIMEOUT = 20000, PEER_TIMEOUT = 25000, MAX_PEERS = 12, MAX_TEXT = 60000;
const token = () => Math.random().toString(36).slice(2, 12);

/**
 * Calls fn every ms milliseconds, also while the page is in the background. Browsers slow a hidden page's own timers to
 * one a second or less, which would starve the room's keep-alive messages (and, in main.js, an online match that has
 * to keep running); a worker's timer is left alone, so the beat comes from one. Returns a function that stops it.
 */
export function ticker(ms, fn) {
  let id = 0, worker = null, url = '';
  const plain = () => { if (!id) id = setInterval(fn, ms); };
  try {
    url = URL.createObjectURL(new Blob([`setInterval(function () { postMessage(0); }, ${ms});`], { type: 'text/javascript' }));
    worker = new Worker(url); worker.onmessage = fn; worker.onerror = () => { if (worker) { worker.terminate(); worker = null; } plain(); };
  } catch (e) { worker = null; plain(); }
  return () => { if (worker) worker.terminate(); worker = null; clearInterval(id); id = 0; if (url) URL.revokeObjectURL(url); };
}

/** The meeting point on the public server: relays OFFER / ANSWER / CANDIDATE between two ids. */
class ServerSignal {
  constructor(id, on) { this.id = id; this.on = on; this.ws = null; this.beat = null; this.open = false; this.closed = false; this.token = token(); this.retry = 0; }
  stopBeat() { if (this.beat) this.beat(); this.beat = null; }
  start() {
    let ws;
    try { ws = this.ws = new WebSocket(`${SERVER}&id=${encodeURIComponent(this.id)}&token=${this.token}`); } catch (e) { this.on.error('unreachable'); return; }
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (!m || typeof m.type !== 'string') return;
      if (m.type === 'OPEN') { const first = !this.open && !this.wasOpen; this.open = true; this.wasOpen = true; this.stopBeat(); this.beat = ticker(5000, () => this.raw({ type: 'HEARTBEAT' })); if (first) this.on.open(); }
      else if (m.type === 'ID-TAKEN') this.on.error('taken');
      else if (m.type === 'ERROR') this.on.error('server');
      else if (m.type === 'EXPIRE') this.on.expire(m.src);
      else if (m.type === 'OFFER' || m.type === 'ANSWER' || m.type === 'CANDIDATE') { if (typeof m.src === 'string' && m.payload) this.on.signal(m.src, m.type, m.payload); }
    };
    ws.onerror = () => { if (!this.wasOpen && !this.closed) this.on.error('unreachable'); };
    ws.onclose = () => { if (this.ws !== ws) return; this.stopBeat(); this.open = false; if (!this.closed) this.on.down(); };
  }
  /** After a drop (server restart, phone asleep): same id and token, so the room keeps its code. */
  reconnect() { if (this.closed) return; clearTimeout(this.retry); this.retry = setTimeout(() => { if (!this.closed && !this.open) this.start(); }, 3000); }
  send(type, dst, payload) { this.raw({ type, dst, payload }); }
  raw(m) { if (this.ws && this.ws.readyState === 1) { try { this.ws.send(JSON.stringify(m)); } catch (e) { /* dropped */ } } }
  close() { this.closed = true; this.stopBeat(); clearTimeout(this.retry); try { if (this.ws) this.ws.close(); } catch (e) { /* already closed */ } }
}

/** The same relay between tabs of one browser, for tests. */
class LocalSignal {
  constructor(id, on) { this.id = id; this.on = on; this.open = false; this.closed = false; this.taken = false; this.bc = new BroadcastChannel('nx7-signal'); }
  start() {
    this.bc.onmessage = (e) => {
      const m = e.data; if (!m) return;
      if (m.type === 'WHO') { if (m.id === this.id && this.open) this.bc.postMessage({ type: 'TAKEN', id: this.id }); return; }
      if (m.type === 'TAKEN') { if (m.id === this.id && !this.open) this.taken = true; return; }
      if (m.dst === this.id && this.open) this.on.signal(m.src, m.type, m.payload);
    };
    this.bc.postMessage({ type: 'WHO', id: this.id });
    setTimeout(() => { if (this.closed) return; if (this.taken) this.on.error('taken'); else { this.open = true; this.on.open(); } }, 150);
  }
  reconnect() {}
  send(type, dst, payload) { if (!this.closed) this.bc.postMessage({ type, src: this.id, dst, payload }); }
  close() { this.closed = true; try { this.bc.close(); } catch (e) { /* already closed */ } }
}

/** One WebRTC connection: "ev" delivers everything in order, "st" is for state that is stale a moment later (no resends). */
class Peer {
  constructor(link, rid, initiator) {
    this.link = link; this.rid = rid; this.open = false; this.dead = false; this.pending = []; this.hasRemote = false; this.data = null;
    // The public server checks every message against the official client's format (and hangs up on anything else),
    // so the set-up messages carry the same fields that client sends: a connection id, type 'data', a browser name.
    this.cid = initiator ? 'dc_' + token() : '';
    const pc = this.pc = new RTCPeerConnection(ICE);
    this.ev = pc.createDataChannel('ev', { negotiated: true, id: 0 });
    this.st = pc.createDataChannel('st', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    const onmsg = (e) => { if (typeof e.data === 'string' && e.data.length < MAX_TEXT) link._message(this, e.data); };
    this.ev.onmessage = onmsg; this.st.onmessage = onmsg;
    this.ev.onopen = () => { if (this.dead) return; this.open = true; clearTimeout(this.timer); link._peerOpen(this); };
    this.ev.onclose = () => this.close('closed');
    pc.onicecandidate = (e) => { if (e.candidate && link.signal) link.signal.send('CANDIDATE', rid, { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate, type: 'data', connectionId: this.cid }); };
    pc.onconnectionstatechange = () => { const s = pc.connectionState; if (s === 'failed' || s === 'closed') this.close(s); };
    this.timer = setTimeout(() => { if (!this.open) this.close('timeout'); }, PEER_TIMEOUT);
    if (initiator) this.offer();
  }
  async offer() {
    try { const o = await this.pc.createOffer(); await this.pc.setLocalDescription(o); this.link.signal.send('OFFER', this.rid, { sdp: { type: o.type, sdp: o.sdp }, type: 'data', connectionId: this.cid, label: this.cid, reliable: true, serialization: 'json', browser: 'chrome' }); }
    catch (e) { this.close('offer'); }
  }
  async signal(type, payload) {
    const pc = this.pc;
    try {
      if (type === 'OFFER') {
        if (typeof payload.connectionId === 'string') this.cid = payload.connectionId.slice(0, 40);
        await pc.setRemoteDescription(payload.sdp); this.hasRemote = true; await this.flush();
        const a = await pc.createAnswer(); await pc.setLocalDescription(a); this.link.signal.send('ANSWER', this.rid, { sdp: { type: a.type, sdp: a.sdp }, type: 'data', connectionId: this.cid, browser: 'chrome' });
      } else if (type === 'ANSWER') { await pc.setRemoteDescription(payload.sdp); this.hasRemote = true; await this.flush(); }
      else if (payload.candidate) { if (this.hasRemote) await pc.addIceCandidate(payload.candidate); else if (this.pending.length < 64) this.pending.push(payload.candidate); }
    } catch (e) { /* a bad or late message: the connection either completes without it or times out */ }
  }
  async flush() { const list = this.pending; this.pending = []; for (const c of list) { try { await this.pc.addIceCandidate(c); } catch (e) { /* skip */ } } }
  send(text, reliable) {
    if (this.dead) return;
    const ch = reliable || this.st.readyState !== 'open' ? this.ev : this.st;
    if (ch.readyState !== 'open') return;
    if (ch.bufferedAmount > (reliable ? 1500000 : 48000)) { if (reliable) this.close('slow'); return; } // a link that cannot keep up: skip state, drop the peer if even events pile up
    try { ch.send(text); } catch (e) { /* dropped */ }
  }
  close(why) {
    if (this.dead) return; this.dead = true; clearTimeout(this.timer);
    try { this.ev.close(); this.st.close(); this.pc.close(); } catch (e) { /* already closed */ }
    this.link._peerClosed(this, why);
  }
}

/**
 * Hosts or joins one room.
 * on.ready()            host only: the room is open under its code
 * on.peer(peer)         a connection is up (host: a new player; guest: the host)
 * on.left(peer, why)    a connection ended after on.peer
 * on.message(peer, obj) a parsed message
 * on.fail(why)          could not open or join: 'taken' | 'notfound' | 'unreachable' | 'timeout' | 'server'
 */
export class Link {
  constructor(on) { this.on = on; this.peers = new Map(); this.signal = null; this.hosting = false; this.closed = false; this.failed = false; this.timer = 0; }
  static get local() { return LOCAL; }
  host(code) { this.hosting = true; this._signal(PREFIX + code); }
  join(code) { this.hosting = false; this.hostId = PREFIX + code; this.timer = setTimeout(() => this._fail('timeout'), JOIN_TIMEOUT); this._signal(PREFIX + 'g' + token()); }
  _signal(id) {
    const on = {
      open: () => { if (this.closed) return; if (this.hosting) this.on.ready(); else this.peers.set(this.hostId, new Peer(this, this.hostId, true)); },
      error: (why) => { if (this.hosting && this.signal && this.signal.wasOpen) return; this._fail(why); }, // (a room that is already open keeps its players; the socket's close leads to a reconnect)
      expire: () => { if (!this.hosting) this._fail('notfound'); },
      signal: (src, type, payload) => {
        if (this.closed) return;
        let p = this.peers.get(src);
        if (!p) { if (!this.hosting || type !== 'OFFER' || this.peers.size >= MAX_PEERS) return; p = new Peer(this, src, false); this.peers.set(src, p); }
        p.signal(type, payload);
      },
      // the host keeps its address alive so more players can join; a guest no longer needs the server once connected
      down: () => { if (this.closed) return; if (this.hosting) this.signal.reconnect(); else if (!this.connected) this._fail('unreachable'); },
    };
    this.signal = LOCAL ? new LocalSignal(id, on) : new ServerSignal(id, on);
    this.signal.start();
  }
  get connected() { for (const p of this.peers.values()) if (p.open) return true; return false; }
  _fail(why) { if (this.closed || this.failed || (!this.hosting && this.connected)) return; this.failed = true; const on = this.on; this.close(); on.fail(why); }
  _peerOpen(p) { if (this.closed) return; if (!this.hosting) { clearTimeout(this.timer); if (this.signal) this.signal.close(); } this.on.peer(p); }
  _peerClosed(p, why) {
    if (this.peers.get(p.rid) === p) this.peers.delete(p.rid);
    if (this.closed) return;
    if (p.open) this.on.left(p, why); else if (!this.hosting) this._fail(why === 'timeout' || why === 'failed' ? 'timeout' : 'notfound');
  }
  _message(p, text) { if (this.closed) return; let m; try { m = JSON.parse(text); } catch (e) { return; } if (m && typeof m === 'object') this.on.message(p, m); }
  /** Host: sends to every player. (A connection that has not introduced itself yet, p.data unset, is not one.) */
  broadcast(text, reliable = true, except = null) { for (const p of this.peers.values()) if (p.open && p.data && p !== except) p.send(text, reliable); }
  close() {
    if (this.closed) return; this.closed = true; clearTimeout(this.timer);
    for (const p of [...this.peers.values()]) p.close('bye');
    this.peers.clear(); if (this.signal) this.signal.close();
  }
}
