// The neon sign, shared live between a screen and the phones paired with it.
// Messages travel over MQTT through free public relays, on a random channel per screen.
// Two relays run side by side, so one can be down or blocked and it still works.
// Anyone who has the channel code can read and post, so don't send anything private.

const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const topic = (room) => `lowbeam/${room}/sign`; // the words, kept for late joiners
const heard = (room) => `lowbeam/${room}/lv`; // loudness levels from a phone acting as the mic
const actions = (room) => `lowbeam/${room}/do`; // taps: reactions, scene and colour changes
export const REACTIONS = ['🔥', '❤️', '😂', '🎉', '💀', '🕺'];
export const MAX = 80;
export const cleanRoom = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
export const goodRoom = (s) => cleanRoom(s).length === 6;

export function newRoom() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes such as 0/o or 1/l
  return [...crypto.getRandomValues(new Uint8Array(6))].map((n) => abc[n % abc.length]).join('');
}

/* Just enough MQTT 3.1.1: connect, subscribe, publish, ping */
const enc = new TextEncoder(), dec = new TextDecoder();
const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, body) {
  const len = []; let n = body.length;
  do { len.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n);
  return new Uint8Array([type, ...len, ...body]);
}

class Relay {
  constructor(url, room, onMessage) {
    Object.assign(this, { url, room, onMessage, wait: 1000 });
    this.open();
  }
  open() {
    clearTimeout(this.retry); clearInterval(this.ping);
    if (this.ws) { this.ws.onclose = null; this.ws.close(); }
    this.ready = false;
    const ws = (this.ws = new WebSocket(this.url, 'mqtt'));
    ws.binaryType = 'arraybuffer';
    let buf = new Uint8Array(0);
    ws.onopen = () => ws.send(packet(0x10, [...str('MQTT'), 4, 2, 0, 60, ...str(`lowbeam-${newRoom()}`)]));
    ws.onmessage = (e) => {
      const add = new Uint8Array(e.data), all = new Uint8Array(buf.length + add.length);
      all.set(buf); all.set(add, buf.length); buf = all; this.heard = Date.now();
      for (;;) {
        let n = 0, shift = 0, i = 1;
        do { if (i >= buf.length) return; n |= (buf[i] & 127) << shift; shift += 7; } while (buf[i++] & 128);
        if (buf.length < i + n) return;
        this.take(buf[0], buf.subarray(i, i + n)); buf = buf.slice(i + n);
      }
    };
    ws.onclose = () => { this.ready = false; clearInterval(this.ping); this.retry = setTimeout(() => this.open(), this.wait); this.wait = Math.min(30000, this.wait * 2); };
  }
  take(head, body) {
    if (head === 0x20 && body[1] === 0) {
      this.ready = true; this.wait = 1000; this.heard = Date.now();
      this.ws.send(packet(0x82, [0, 1, ...str(topic(this.room)), 0, ...str(actions(this.room)), 0, ...str(heard(this.room)), 0]));
      if (this.pending) { this.publish(this.pending); }
      this.ping = setInterval(() => {
        if (Date.now() - this.heard > 60000) this.open(); // dead zone: the socket looks open but isn't
        else this.ws.send(packet(0xc0, []));
      }, 25000);
    } else if (head >> 4 === 3) {
      const end = 2 + (body[0] << 8) + body[1];
      const text = dec.decode(body.subarray(end + (head & 6 ? 2 : 0)));
      const kind = dec.decode(body.subarray(2, end)).slice(-3);
      if (kind === '/do') act(text); else if (kind === '/lv') onLevels(text); else this.onMessage(text);
    }
  }
  publish(payload) {
    if (!this.ready) { this.pending = payload; return; }
    this.pending = null;
    this.ws.send(packet(0x31, [...str(topic(this.room)), ...enc.encode(payload)])); // retained: late joiners get it too
  }
}

let onLevels = () => {};
export const hearLevels = (cb) => { onLevels = cb; };
// Through one relay only, and skipped if the connection is backed up: late levels are useless.
export function sendLevels(text) {
  const r = relays.filter((x) => x.ready)[0];
  if (!r) return false;
  if (r.ws.bufferedAmount < 600) r.ws.send(packet(0x30, [...str(heard(r.room)), ...enc.encode(text)]));
  return true;
}
let onAction = () => {};
const seen = new Set();
function act(raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m.id !== 'string' || seen.has(m.id)) return; // the other relay already brought it
  seen.add(m.id); if (seen.size > 200) seen.delete(seen.values().next().value);
  onAction(m);
}
// m is { react: '🔥' }, { scene: 2 } or { palette: 1 }. Not kept: a tap missed is a tap gone.
export function tap(m) {
  const body = enc.encode(JSON.stringify({ ...m, id: newRoom() }));
  let sent = false;
  for (const r of relays) if (r.ready) { r.ws.send(packet(0x30, [...str(actions(r.room)), ...body])); sent = true; }
  return sent;
}

let relays = [], latest = 0, onText = () => {}, waiting = [];

function receive(raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  if (typeof m?.t !== 'string' || typeof m.n !== 'number') return;
  waiting = waiting.filter((w) => (w.n === m.n ? (w.done(), false) : true));
  if (m.n <= latest) return; // already have it from the other relay
  latest = m.n; onText(m.t.slice(0, MAX));
}

// Calls back with the current text on connecting, then again on every change.
export function listen(room, cb, onDo) {
  onText = cb; if (onDo) onAction = onDo;
  relays = RELAYS.map((url) => new Relay(url, room, receive));
  const revive = () => relays.forEach((r) => { if (r.ws.readyState > 1 || Date.now() - (r.heard || 0) > 30000) { r.wait = 1000; r.open(); } });
  addEventListener('online', revive);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revive(); });
}

// Resolves once a relay has passed the message back, so "sent" really means sent.
export function send(text) {
  const n = Math.max(Date.now(), latest + 1);
  const payload = JSON.stringify({ t: text.trim().slice(0, MAX), n });
  return new Promise((done, fail) => {
    waiting.push({ n, done });
    relays.forEach((r) => r.publish(payload));
    setTimeout(() => { waiting = waiting.filter((w) => w.n !== n); fail(new Error('timeout')); }, 8000);
  });
}
