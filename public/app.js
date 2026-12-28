import { Listener, BANDS } from './audio.js';
import { Clip } from './clip.js';
import { drawFlat } from './flat.js';
import { SCENES, PALETTES, VERT, COPY, BRIGHT, BLUR } from './scenes.js';
import { send, listen, newRoom, goodRoom, hearLevels, tap, MAX, REACTIONS } from './sign.js';
import qrcode from './qrcode.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
// Old car GPUs may lack WebGL, or fail on the shaders. Try on a spare canvas first:
// once a canvas is WebGL it can't fall back to simple drawing.
const float = (src) => src.replace('precision highp float;', '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif');
function works() {
  try {
    const c = document.createElement('canvas'), g = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!g) return false;
    const s = g.createShader(g.FRAGMENT_SHADER);
    g.shaderSource(s, float(SCENES[0].frag)); g.compileShader(s);
    const ok = g.getShaderParameter(s, g.COMPILE_STATUS);
    const lose = g.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    return ok;
  } catch { return false; }
}
const glOpts = { antialias: false, alpha: false, powerPreference: 'high-performance' };
const gl = works() ? canvas.getContext('webgl', glOpts) || canvas.getContext('experimental-webgl', glOpts) : null;
const flat = gl ? null : canvas.getContext('2d');
const sound = new Listener();
const sign = $('sign');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- saved choices ---------- */
let saved = {};
try { saved = JSON.parse(localStorage.getItem('lowbeam')) || {}; } catch {}
const state = {
  scene: Number.isInteger(saved.scene) ? saved.scene % SCENES.length : 0,
  palette: Number.isInteger(saved.palette) ? saved.palette % PALETTES.length : 0,
  auto: saved.auto !== false,
  lean: false,
};
const room = goodRoom(saved.room) ? saved.room : newRoom(); // this screen's message channel
const save = () => {
  try { localStorage.setItem('lowbeam', JSON.stringify({ room, scene: state.scene, palette: state.palette, auto: state.auto })); } catch {}
};

/* ---------- WebGL ---------- */
const HISTORY = 64, STEP = 1 / 40; // one spectrum row every 25 ms
const MAX_PIXELS = matchMedia('(pointer: coarse)').matches ? 640 * 1000 : 1280 * 720;
let fade = 1;
let bright, blur, glow;
let programs, copy, texSpec, texWave, targets, flip = 0, quality = 1;
const rows = new Uint8Array(BANDS);
let head = 0, rowClock = 0;

function build(frag) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, float(src)); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'a');
  gl.linkProgram(p);
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

function texture(w, h, format, wrapT) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, format, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT || gl.CLAMP_TO_EDGE);
  return t;
}

function setup() {
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  programs = SCENES.map(() => null); // compiled on first use, so the page opens fast
  copy = build(COPY); bright = build(BRIGHT); blur = build(BLUR);
  texSpec = texture(BANDS, HISTORY, gl.LUMINANCE, gl.REPEAT);
  texWave = texture(256, 1, gl.LUMINANCE);
  targets = null;
  resize();
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  let w = innerWidth * dpr * quality, h = innerHeight * dpr * quality;
  // Pixel budget: soft glowing pictures don't need full resolution
  const k = Math.min(1, Math.sqrt((MAX_PIXELS * quality * quality) / (w * h)));
  w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
  if (targets && canvas.width === w && canvas.height === h) return;
  canvas.width = w; canvas.height = h;
  targets?.forEach((t) => { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); });
  glow?.forEach((t) => { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); });
  const target = (w, h) => {
    const tex = texture(w, h, gl.RGBA), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fb, w, h };
  };
  targets = [target(w, h), target(w, h)];
  const gw = Math.max(2, w >> 2), gh = Math.max(2, h >> 2);
  glow = [target(gw, gh), target(gw, gh)];
  fade = 1; // the old frame is gone, so there is nothing to fade from
}

/* ---------- colour, eased so palette changes glide ---------- */
const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 1.25);
const goal = () => [].concat(...PALETTES[state.palette].c.map(rgb));
const colour = goal();

/* ---------- lean: read the car's turn rate from the motion sensor ---------- */
let turn = 0, lean = 0;
const iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function onMotion(e) {
  const g = e.accelerationIncludingGravity, r = e.rotationRate;
  if (!g || !r || g.x == null || r.alpha == null) return;
  // Rotation about "up" is the car turning, whichever way the phone is mounted.
  const len = Math.hypot(g.x, g.y, g.z) || 1;
  const yaw = (r.beta * g.x + r.gamma * g.y + r.alpha * g.z) / len;
  turn = Math.max(-1, Math.min(1, ((iOS ? -yaw : yaw)) / 28));
}

/* ---------- frame loop ---------- */
let last = 0, time = 0, travel = 0, span = 0, count = 0, fast = 0, sceneClock = 0;

function pushRow() {
  head = (head + 1) % HISTORY;
  for (let i = 0; i < BANDS; i++) rows[i] = sound.bands[i] * 255;
  gl.bindTexture(gl.TEXTURE_2D, texSpec);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, head, BANDS, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, rows);
}

// Called every 40 frames with the average frame time.
let before = 0, useless = 0;
function tune(avg) {
  if (useless > 1 || document.hidden) return;
  if (before) { // did the last cut help? If not, the screen itself is capped (battery saver)
    useless = avg > before * 0.93 ? useless + 1 : 0;
    before = 0;
    if (useless > 1) { quality = Math.min(1, quality / 0.5625); resize(); return; }
  }
  if (avg > 0.0195 && quality > 0.4) { before = avg; quality *= 0.75; resize(); }
}

function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000; last = now;
  const dt = Math.min(0.05, Math.max(0.001, raw));
  if (gl && gl.isContextLost()) return;

  time = (time + dt) % 3600;
  sound.update(dt);
  // Loud music drives faster. Wrapped to keep precision on phone GPUs.
  travel = (travel + dt * (0.18 + 1.5 * sound.level + 0.7 * sound.bass) * (1 - 0.6 * sound.tense + 2.4 * sound.drop)) % 720;
  lean += ((state.lean ? turn : 0) - lean) * (1 - Math.exp(-dt * 2.2));
  fade = Math.min(1, fade + dt * 0.9);
  const g = goal();
  for (let i = 0; i < 9; i++) colour[i] += (g[i] - colour[i]) * (1 - Math.exp(-dt * 3));

  if (gl) paint(dt); else drawFlat(flat, canvas, sound, colour, travel);
  moveSign();
  if (clip.on) clip.frame(canvas, words.map((w) => w.textContent), PALETTES[state.palette].c[2], sound);
  pace(raw, dt);
}

function paint(dt) {
  gl.activeTexture(gl.TEXTURE0);
  for (rowClock += dt; rowClock >= STEP; rowClock -= STEP) pushRow();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, texWave);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, sound.wave);

  const { p, u } = (programs[state.scene] ||= build(SCENES[state.scene].frag));
  const from = targets[flip], to = targets[(flip ^= 1)];
  gl.useProgram(p);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texSpec);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, from.tex);
  gl.uniform1i(u.uSpec, 0); gl.uniform1i(u.uWave, 1); gl.uniform1i(u.uPrev, 2);
  gl.uniform2f(u.uRes, canvas.width, canvas.height);
  const f1 = { uTime: time, uTravel: travel, uBass: sound.bass, uMid: sound.mid, uTreb: sound.treb, uLevel: sound.level,
    uBeat: sound.beat, uLean: lean, uFade: fade * fade, uHead: head, uFrac: rowClock / STEP };
  for (const k in f1) if (u[k]) gl.uniform1f(u[k], f1[k]);
  gl.uniform3f(u.uC0, colour[0], colour[1], colour[2]);
  gl.uniform3f(u.uC1, colour[3], colour[4], colour[5]);
  gl.uniform3f(u.uC2, colour[6], colour[7], colour[8]);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  // glow, at a quarter of the size so it costs very little
  gl.activeTexture(gl.TEXTURE2);
  const pass = (prog, from, into, dx, dy) => {
    gl.useProgram(prog.p);
    gl.bindTexture(gl.TEXTURE_2D, from.tex);
    gl.uniform1i(prog.u.uTex, 2);
    gl.uniform2f(prog.u.uRes, into.w, into.h);
    if (prog.u.uDir) gl.uniform2f(prog.u.uDir, dx, dy);
    gl.viewport(0, 0, into.w, into.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.fb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  pass(bright, to, glow[0]);
  for (const k of [1, 2.6]) { pass(blur, glow[0], glow[1], k, 0); pass(blur, glow[1], glow[0], 0, k); }
  gl.viewport(0, 0, canvas.width, canvas.height);

  gl.useProgram(copy.p);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, glow[0].tex);
  gl.uniform1i(copy.u.uGlow, 3);
  gl.uniform1f(copy.u.uBass, sound.bass);
  gl.uniform1f(copy.u.uTense, sound.tense);
  gl.uniform1f(copy.u.uDrop, calm ? 0 : sound.drop);
  gl.uniform1f(copy.u.uShock, calm ? 1 : Math.min(1, (sound.t - sound.lastHit) / 1.1));
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, to.tex);
  gl.uniform1i(copy.u.uTex, 2);
  gl.uniform2f(copy.u.uRes, canvas.width, canvas.height);
  gl.uniform1f(copy.u.uTime, time);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

}

function moveSign() {
  if (words.length) {
    const b = Math.min(1, sound.bass * 1.4);
    sign.style.transform = `scale(${(1 + 0.05 * b).toFixed(3)})`;
    sign.style.opacity = (0.78 + 0.22 * b).toFixed(2);
    // each word rides its own part of the sound
    if (!calm) words.forEach((w, i) => { w.style.transform = `translateY(${(-0.38 * sound.bands[8 + Math.floor((i / words.length) * 80)]).toFixed(3)}em)`; });
  }

}

window.lowbeam = { sound, state }; // for a look inside from the console
let dropSeen = -99;
function pace(raw, dt) {
  // Weak GPU: lower the resolution until it runs smoothly
  if (raw < 0.25) { span += raw; count++; }
  if (gl && count === 40) { tune(span / count); span = count = 0; }

  sceneClock += dt;
  if (sound.lastDrop > dropSeen) { // the drop lands on a new scene
    dropSeen = sound.lastDrop;
    if (state.auto && sceneClock > 10) { setScene(state.scene + 1); setPalette(state.palette + 1); fade = 0.6; }
  }
  if (sound.mode === 'preview') {
    if (sceneClock > 9 && !calm) setScene(state.scene + 1, false); // the start screen shows off every scene
  } else if (state.auto && sound.tense < 0.1 && (sceneClock > 45 || (sceneClock > 32 && sound.beat > 0.95))) {
    setScene(state.scene + 1); setPalette(state.palette + 1);
  }
  if ((fast += dt) > 0.25) { fast = 0; status(); }
}

/* ---------- choices ---------- */
function setScene(i, keep = true) {
  state.scene = (i + SCENES.length) % SCENES.length;
  fade = 0.12; sceneClock = 0;
  document.querySelectorAll('#scenes button').forEach((b, j) => b.setAttribute('aria-pressed', j === state.scene));
  if (keep) save();
}
function setPalette(i) {
  state.palette = (i + PALETTES.length) % PALETTES.length;
  $('sign').style.setProperty('--c', PALETTES[state.palette].c[2]);
  document.querySelectorAll('#palettes button').forEach((b, j) => b.setAttribute('aria-pressed', j === state.palette));
  save();
}
SCENES.forEach((s, i) => {
  const b = document.createElement('button');
  b.textContent = s.name; b.onclick = () => setScene(i);
  $('scenes').append(b);
});
PALETTES.forEach((p, i) => {
  const b = document.createElement('button');
  b.setAttribute('aria-label', `${p.name} colours`); b.title = p.name;
  b.style.background = `linear-gradient(135deg, ${p.c[1]} 50%, ${p.c[2]} 50%)`;
  b.onclick = () => setPalette(i);
  $('palettes').append(b);
});
$('auto').onclick = () => { state.auto = !state.auto; sceneClock = 0; $('auto').setAttribute('aria-pressed', state.auto); save(); };
$('auto').setAttribute('aria-pressed', state.auto);

$('lean').onclick = async () => {
  if (state.lean) {
    state.lean = false; removeEventListener('devicemotion', onMotion);
  } else {
    if (DeviceMotionEvent.requestPermission) {
      const ok = await DeviceMotionEvent.requestPermission().catch(() => 'denied');
      if (ok !== 'granted') return say('Motion access is off, so Lean can’t follow the car.');
    }
    addEventListener('devicemotion', onMotion);
    state.lean = true;
    say('The picture now tilts as the car turns.');
  }
  $('lean').setAttribute('aria-pressed', state.lean);
};
if (!('DeviceMotionEvent' in window) || !matchMedia('(pointer: coarse)').matches) $('lean').hidden = true;

$('full').onclick = () => {
  const el = document.documentElement;
  if (document.fullscreenElement) document.exitFullscreen();
  else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
};
if (!document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen) $('full').hidden = true;

/* ---------- messages ---------- */
let sayTimer;
function say(text, ms = 5000) {
  $('msg').textContent = text; $('msg').classList.add('on');
  clearTimeout(sayTimer); sayTimer = setTimeout(() => $('msg').classList.remove('on'), ms);
}
let quiet = 0;
function status() {
  if (sound.mode === 'phone' && Date.now() - sound.farAt > 6000) { stop(); return say('Lost the phone’s sound. Tap its mic button again.'); }
  if (sound.mode !== 'mic') { quiet = 0; return; }
  quiet = sound.heard < 0.06 ? quiet + 0.25 : 0;
  if (quiet === 6) say('Can’t hear any music yet. Turn it up, or move this device closer to a speaker.', 8000);
}

/* ---------- start and stop ---------- */
let lock;
async function stayAwake() { try { lock = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && sound.mode !== 'preview') { stayAwake(); sound.ctx?.resume(); }
});

async function start(how, errors) {
  $('error').textContent = '';
  try { await how(); } catch (e) {
    $('error').textContent = errors[e.name] || errors[e.message] || errors.other;
    return;
  }
  enter();
}
function enter() {
  document.body.classList.add('playing');
  sceneClock = 0; dropSeen = sound.lastDrop;
  sound.stream?.getAudioTracks()[0].addEventListener('ended', stop);
  stayAwake(); showBar();
}
let deafUntil = 0;
function stop() {
  clip.stop();
  if (sound.mode === 'phone') { deafUntil = Date.now() + 3000; tap({ micoff: true }); }
  sound.stop(); lock?.release?.().catch(() => {}); lock = null;
  document.body.classList.remove('playing', 'bar');
}
$('mic').onclick = () => start(() => {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('other');
  return sound.useMic();
}, {
  NotAllowedError: 'The microphone is blocked. Allow it in the browser settings, or scan the code and use a phone as the mic.',
  NotFoundError: 'No microphone here. Scan the code with a phone and tap “Use this phone as the mic”.',
  other: 'This browser won’t share a microphone. Scan the code with a phone and tap “Use this phone as the mic”.',
});
$('file').onchange = (e) => {
  if (e.target.files.length) start(() => sound.useFiles(e.target.files), { other: 'That file wouldn’t play. Try an MP3 or M4A.' });
  setTimeout(() => { e.target.value = ''; });
};
$('tab').onclick = () => start(() => sound.useTab(), {
  NotAllowedError: 'Nothing was shared. Pick a tab and turn on “Also share tab audio”.',
  'no-tab-audio': 'That share had no sound. Pick a tab and turn on “Also share tab audio”.',
  other: 'This browser can’t share a tab’s sound. Use Listen instead.',
});
if (!navigator.mediaDevices?.getDisplayMedia || matchMedia('(pointer: coarse)').matches) $('tab').hidden = true;
$('stop').onclick = stop;

/* ---------- gestures: tap for controls, swipe for scenes ---------- */
let barTimer, down;
function showBar() {
  document.body.classList.add('bar');
  clearTimeout(barTimer);
  barTimer = setTimeout(() => document.body.classList.remove('bar'), 6000);
}
$('bar').addEventListener('pointerdown', showBar);
$('bar').addEventListener('focusin', showBar);
canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!down || !document.body.classList.contains('playing')) return;
  const dx = e.clientX - down[0], dy = e.clientY - down[1]; down = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) setScene(state.scene + (dx < 0 ? 1 : -1));
  else if (Math.abs(dy) > 50) setPalette(state.palette + (dy < 0 ? 1 : -1));
  else if (document.body.classList.contains('bar')) document.body.classList.remove('bar');
  else showBar();
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { shut('panel'); shut('clipbox'); }
  if (!$('panel').hidden || !$('clipbox').hidden || !document.body.classList.contains('playing') || e.metaKey || e.ctrlKey) return;
  if (e.key === 'ArrowRight') setScene(state.scene + 1);
  else if (e.key === 'ArrowLeft') setScene(state.scene - 1);
  else if (e.key === 'c') setPalette(state.palette + 1);
  else if (e.key === 'f') $('full').click();
  else if (e.key === 'Tab') showBar();
});

/* ---------- message sign ---------- */
let words = [];
function showText(t) {
  sign.textContent = '';
  words = t.split(/\s+/).filter(Boolean).map((w, i) => {
    const el = document.createElement('span');
    el.textContent = w; el.style.animationDelay = `${i * 0.09}s`;
    sign.append(el, ' ');
    return el;
  });
  $('sign').style.setProperty('--len', Math.max(1, Math.sqrt(t.length / 26)).toFixed(2)); // long messages get smaller letters
}
async function post(t) {
  shown = t; showText(t);
  try { await send(t); } catch { /* still shown on this screen */ }
}
/* Pop-ups are plain elements: many car browsers have no <dialog> */
let cameFrom;
function open(id) { cameFrom = document.activeElement; $(id).hidden = false; const b = $(id).querySelector('.close'); if (b) b.focus(); }
function shut(id) { if ($(id).hidden) return; $(id).hidden = true; if (cameFrom && cameFrom.focus) cameFrom.focus(); }
['panel', 'clipbox'].forEach((id) => { $(id).addEventListener('click', (e) => { if (e.target === $(id)) shut(id); }); });

const typeUrl = new URL(`type.html#${room}`, location.href).href;
document.querySelectorAll('.room').forEach((el) => { el.textContent = room; });
document.querySelectorAll('.short').forEach((el) => { el.textContent = `${location.host}/t`; });
const qr = qrcode(0, 'M'); qr.addData(typeUrl); qr.make();
// A plain image, which every browser can show
document.querySelectorAll('.qr').forEach((img) => { img.src = qr.createDataURL(6, 18); });
document.querySelectorAll('.openmsg').forEach((b) => { b.onclick = () => open('panel'); });
$('pclose').onclick = () => shut('panel');
$('hclear').onclick = () => { post(''); $('htext').value = ''; };
$('here').onsubmit = (e) => {
  e.preventDefault();
  const t = $('htext').value.trim().slice(0, MAX);
  if (t) { post(t); $('htext').value = ''; shut('panel'); }
};
let shown = null;
function react(e) {
  if (!REACTIONS.includes(e) || $('fx').childElementCount > 24) return;
  const el = document.createElement('span');
  el.textContent = e;
  el.style.cssText = `left:${6 + Math.random() * 84}%;--x:${Math.round(Math.random() * 160 - 80)}px;--r:${Math.round(Math.random() * 50 - 25)}deg;font-size:${Math.round(44 + Math.random() * 44)}px`;
  el.onanimationend = () => el.remove();
  $('fx').append(el);
}
listen(room, (t) => {
  if (t === shown) return;
  shown = t; if (t) shut('panel');
  showText(t);
}, (m) => {
  if (m.react) react(m.react);
  if (Number.isInteger(m.scene)) setScene(m.scene % SCENES.length);
  if (Number.isInteger(m.palette)) setPalette(m.palette % PALETTES.length);
});
save();
hearLevels((text) => {
  if (Date.now() < deafUntil) return;
  if (sound.mode !== 'phone') { sound.usePhone(); sound.setFar(text); shut('panel'); $('error').textContent = ''; enter(); say('Listening through your phone.'); }
  sound.setFar(text);
});

/* ---------- save a clip ---------- */
const clip = new Clip();
if (!Clip.possible()) $('clip').hidden = true;
let clipFile;
$('clip').onclick = () => {
  if (clip.on) return clip.stop();
  const ok = clip.start(sound, (left) => { $('clip').textContent = left ? `Recording ${left}` : 'Save clip'; document.body.classList.toggle('rec', !!left); }, (file) => {
    clipFile = file;
    const v = $('clipview');
    if (v.src) URL.revokeObjectURL(v.src);
    v.src = URL.createObjectURL(file); v.play().catch(() => {});
    $('clipsave').href = v.src; $('clipsave').download = file.name;
    $('clipshare').hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
    open('clipbox');
  });
  if (!ok) return say('This browser can’t record video. Try Chrome or Safari on a phone.');
  document.body.classList.remove('bar');
  say(sound.stream ? 'Recording 15 seconds. The mic’s sound is included.' : 'Recording 15 seconds.');
};
$('clipshare').onclick = () => navigator.share({ files: [clipFile] }).catch(() => {});
$('clipclose').onclick = () => { $('clipview').pause(); shut('clipbox'); };

// Old browsers ignore spacing between flex items; style.css adds margins instead
(() => {
  const d = document.createElement('div'); d.style.cssText = 'display:flex;flex-direction:column;gap:1px;position:absolute';
  d.append(document.createElement('i'), document.createElement('i')); document.body.append(d);
  if (d.scrollHeight !== 1) document.documentElement.classList.add('nogap');
  d.remove();
})();

/* ---------- go ---------- */
const fit = () => { if (gl) resize(); else { canvas.width = innerWidth; canvas.height = innerHeight; } };
addEventListener('resize', fit);
if (gl) {
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', setup);
  setup();
} else { fit(); $('scenes').hidden = true; } // simple bars instead of the scenes
setScene(state.scene); setPalette(state.palette); fade = 1;
requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
navigator.serviceWorker?.register('sw.js').catch(() => {});
