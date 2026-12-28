// Turns any sound source into numbers the scenes can use.
// Tuned for a phone mic in a moving car: engine and road noise are steady,
// music is not, so each band learns its own noise floor and subtracts it.

export const BANDS = 128;
const LOW = 35, HIGH = 13000;
const BEAT_GAP = 0.36; // seconds. Keeps beat pulses under 3 per second.

export class Listener {
  constructor() {
    this.bands = new Float32Array(BANDS);
    this.wave = new Uint8Array(256).fill(128);
    this.floor = new Float32Array(BANDS).fill(-70);
    this.mean = new Float32Array(BANDS).fill(-70); this.lowDb = -110;
    this.bass = this.mid = this.treb = this.level = this.beat = 0;
    this.bassAvg = 0; this.lastBeat = 0; this.lastHit = -9; this.t = 0;
    this.span = 30; this.ceil = -110;
    this.fast = this.long = this.calmFor = this.tense = this.drop = 0; this.lastDrop = -99;
    this.far = new Float32Array(BANDS); this.farAt = 0;
    this.mode = 'preview';
    this.heard = 0; // 0..1, how much real sound is arriving
  }

  context() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.an = this.ctx.createAnalyser();
      this.an.fftSize = 2048;
      this.an.smoothingTimeConstant = 0.15;
      this.db = new Float32Array(this.an.frequencyBinCount);
      this.td = new Uint8Array(1024);
      const hz = this.ctx.sampleRate / this.an.fftSize;
      this.edges = Array.from({ length: BANDS + 1 }, (_, i) => (LOW * (HIGH / LOW) ** (i / BANDS)) / hz);
    }
    this.ctx.resume();
    return this.ctx;
  }

  attach(node, mode) {
    this.src = node;
    node.connect(this.an);
    this.mode = mode;
    this.span = 30; this.heard = 0; this.fresh = true;
  }

  async useMic() {
    const ctx = this.context();
    // Phone call processing would strip the music out, so switch it all off.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.stop();
    this.stream = stream;
    this.attach(ctx.createMediaStreamSource(stream), 'mic');
  }

  // Another device does the listening and sends 32 loudness levels, never audio.
  usePhone() { this.stop(); this.mode = 'phone'; this.lowDb = -110; this.far.fill(0); }
  setFar(text) {
    this.farAt = Date.now();
    const n = text.length - 1; if (n < 2) return;
    this.lowDb = (text.charCodeAt(n) - 40) * 2 - 110;
    for (let i = 0; i < BANDS; i++) {
      const x = (i / (BANDS - 1)) * (n - 1), a = Math.floor(x), b = Math.min(n - 1, a + 1);
      const v = (j) => Math.min(1, Math.max(0, (text.charCodeAt(j) - 40) / 60));
      this.far[i] = v(a) + (v(b) - v(a)) * (x - a);
    }
  }
  levels() {
    let out = '';
    for (let i = 0; i < 32; i++) {
      let m = 0; for (let j = 0; j < 4; j++) m = Math.max(m, this.bands[i * 4 + j]);
      out += String.fromCharCode(40 + Math.round(m * 60));
    }
    return out + String.fromCharCode(40 + Math.round(Math.max(0, Math.min(110, this.lowDb + 110)) / 2)); // last one: how strong the bass is
  }

  async useTab() {
    const ctx = this.context();
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('no-tab-audio');
    }
    this.stop();
    this.stream = stream;
    this.attach(ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())), 'tab');
  }

  async useFiles(files) {
    const ctx = this.context();
    this.stop();
    if (!this.player) {
      this.player = new Audio();
      this.playerNode = ctx.createMediaElementSource(this.player);
      this.playerNode.connect(ctx.destination);
      this.player.onended = () => this.playNext();
    }
    this.queue = [...files]; this.qi = -1;
    await this.playNext();
    this.attach(this.playerNode, 'file');
  }

  playNext() {
    this.qi = (this.qi + 1) % this.queue.length;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(this.queue[this.qi]);
    this.player.src = this.url;
    return this.player.play();
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.player?.pause();
    this.src?.disconnect(this.an);
    this.src = null;
    this.mode = 'preview';
  }

  update(dt) {
    this.t += dt;
    if (this.mode === 'preview') this.fake(); else if (this.mode === 'phone') this.follow(dt); else this.measure(dt);
    const avg = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += this.bands[i]; return s / (b - a); };
    const ease = (from, to, up, down) => from + (to - from) * (1 - Math.exp(-dt * (to > from ? up : down)));
    const bassNow = avg(4, 34);
    this.bass = ease(this.bass, bassNow, 26, 6);
    this.mid = ease(this.mid, avg(34, 86), 16, 5);
    this.treb = ease(this.treb, avg(86, 124), 22, 8);
    this.level = ease(this.level, avg(0, BANDS), 8, 2.5);
    this.bassAvg = ease(this.bassAvg, bassNow, 1.6, 1.6);
    this.feelDrop(dt);
    this.beat *= Math.exp(-dt * 5);
    if (bassNow > this.bassAvg * 1.22 + 0.05 && this.t - this.lastBeat > BEAT_GAP) {
      this.beat = 1; this.lastBeat = this.t;
      // the strongest beats also ripple the picture, at most every 1.8 s
      if (bassNow > this.bassAvg * 1.45 + 0.08 && this.t - this.lastHit > 1.8) this.lastHit = this.t;
    }
  }

  // Breakdown, build-up, drop: bass goes missing for a while, tension rises,
  // and the moment it slams back is the drop.
  feelDrop(dt) {
    if (this.mode === 'preview' || this.lowDb < -105) { this.tense = this.drop = this.calmFor = 0; this.fast = this.long = null; return; }
    if (this.long === null) this.fast = this.long = this.lowDb;
    const k = (s) => 1 - Math.exp(-dt / s);
    // rises at once and falls slowly, so the gaps between kicks don't count
    this.fast += (this.lowDb - this.fast) * k(this.lowDb > this.fast ? 0.05 : 0.7);
    const calm = this.fast < this.long - 8;
    this.long += (this.fast - this.long) * k(calm ? 40 : this.fast > this.long ? 1.2 : 4);
    this.drop *= Math.exp(-dt * 0.45);
    if (calm) this.calmFor += dt;
    else {
      if (this.calmFor > 2.5 && this.t - this.lastDrop > 8) { this.drop = 1; this.lastDrop = this.lastHit = this.t; }
      this.calmFor = 0;
    }
    const goal = calm ? Math.min(1, Math.max(0, (this.calmFor - 1.2) / 5)) : 0;
    this.tense += (goal - this.tense) * k(goal > this.tense ? 0.6 : 0.12);
  }

  follow(dt) {
    const stale = Date.now() - this.farAt > 700;
    for (let i = 0; i < BANDS; i++) {
      const v = stale ? 0 : this.far[i];
      this.bands[i] += (v - this.bands[i]) * (1 - Math.exp(-dt * (v > this.bands[i] ? 30 : 10)));
    }
    for (let i = 0; i < 256; i++) this.wave[i] = 128 + 60 * Math.sin(i * 0.15 + this.t * 6) * this.bass;
  }

  measure(dt) {
    const { an, db, td, edges, floor, bands } = this;
    an.getFloatFrequencyData(db);
    an.getByteTimeDomainData(td);
    for (let i = 0; i < 256; i++) this.wave[i] = td[i * 2];
    const live = db[10] > -200; // -Infinity until the first real samples arrive
    const range = Math.max(18, this.span - 4) * 0.92; // 18 dB minimum: never amplify silence
    let top = 0, over = 0, loud = -110, low = 1e-11;
    for (let i = 0; i < BANDS; i++) {
      const a = Math.floor(edges[i]), b = Math.max(a + 1, Math.ceil(edges[i + 1]));
      let v = -110;
      for (let j = a; j < b; j++) if (db[j] > v) v = db[j];
      v += (i / BANDS) * 14; // music gets quieter toward the treble
      loud = Math.max(loud, v);
      // far below the loudest sound means it isn't really there, whatever its own floor says
      const real = this.fresh ? 1 : Math.min(1, Math.max(0, (v - this.ceil + 52) / 12));
      if (this.fresh) { floor[i] = v - 18; this.mean[i] = v; } // assume music is already playing
      // follow quiet moments quickly, creep up slowly
      floor[i] = v < floor[i] ? floor[i] + (v - floor[i]) * (1 - Math.exp(-dt * 5)) : floor[i] + 0.7 * dt;
      // a held bass note must not turn into its own noise floor
      this.mean[i] += (v - this.mean[i]) * (1 - Math.exp(-dt / 5));
      floor[i] = Math.min(floor[i], this.mean[i] - 9);
      if (i >= 4 && i < 34) low += Math.pow(10, v / 10);
      const lift = Math.max(0, v - floor[i]);
      top = Math.max(top, lift); over += lift;
      const x = Math.min(1, Math.max(0, (lift - 4) / range));
      const target = x * x * (3 - 2 * x) * real;
      bands[i] += (target - bands[i]) * (1 - Math.exp(-dt * (target > bands[i] ? 32 : 9)));
    }
    this.lowDb = 10 * Math.log10(low);
    this.ceil = this.fresh ? loud : Math.max(loud, this.ceil - 3 * dt);
    if (live) this.fresh = false;
    // auto gain: the loudest band sets the scale, then relaxes over some seconds
    this.span = Math.min(70, Math.max(top, this.span - 2.5 * dt));
    this.heard += (Math.min(1, over / BANDS / 9) - this.heard) * (1 - Math.exp(-dt * 1.5));
  }

  // Silent stand-in so the start screen is alive before any sound is allowed in.
  fake() {
    const t = this.t, b = (t * 100) / 60;
    const kick = Math.exp(-(b % 1) * 5), hat = Math.exp(-((b * 2 + 1) % 2) * 6);
    for (let i = 0; i < BANDS; i++) {
      const f = i / BANDS;
      const tune = Math.max(0, Math.sin(f * 21 + Math.floor(b) * 1.7) * Math.sin(f * 9 - t * 0.6));
      this.bands[i] = Math.min(1, kick * Math.exp(-f * 8) * 0.9 + tune * 0.6 * (1 - f * 0.4) + hat * f * f * 0.45 + 0.04);
    }
    for (let i = 0; i < 256; i++) this.wave[i] = 128 + 50 * Math.sin(i * 0.15 + t * 6) * kick;
  }
}
