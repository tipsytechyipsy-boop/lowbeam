import { Listener } from './audio.js';
import { send, listen, tap, cleanRoom, goodRoom, sendLevels, REACTIONS } from './sign.js';
import { SCENES, PALETTES } from './scenes.js';
const $ = (id) => document.getElementById(id);
let room = cleanRoom(location.hash.slice(1));
function ready() {
  $('pair').hidden = true; $('write').hidden = $('remote').hidden = false;
  listen(room, (t) => { $('note').textContent = t ? `On the screen now: ${t}` : 'The screen is clear.'; }, (m) => { if (m.micoff) micOff(); });
}
if (goodRoom(room)) ready(); else $('pair').hidden = false;
const ear = new Listener();
let timer, lock;
function micOff() {
  clearInterval(timer); timer = 0; ear.stop();
  if (lock) lock.release().catch(() => {});
  lock = null;
  $('usemic').setAttribute('aria-pressed', false); $('usemic').textContent = 'Use this phone as the mic';
}
$('usemic').onclick = async () => {
  if (timer) return micOff();
  try {
    if (!navigator.mediaDevices) throw new Error();
    await ear.useMic();
  } catch { $('note').textContent = 'The microphone is blocked. Allow it for this site in your browser settings.'; return; }
  try { lock = await navigator.wakeLock.request('screen'); } catch {}
  $('usemic').setAttribute('aria-pressed', true); $('usemic').textContent = 'Listening. Tap to stop';
  let last = performance.now(), odd = 0;
  timer = setInterval(() => {
    const now = performance.now(); ear.update(Math.min(0.1, (now - last) / 1000)); last = now;
    if ((odd ^= 1)) sendLevels(ear.levels());
  }, 33);
};

function pad(box, label, m, style = '') {
  const b = document.createElement('button');
  b.textContent = label; b.style.cssText = style;
  b.onclick = () => {
    if (tap(m)) navigator.vibrate?.(12);
    else $('note').textContent = 'Still connecting. Try again in a moment.';
  };
  $(box).append(b);
}
REACTIONS.forEach((e) => pad('reacts', e, { react: e }));
SCENES.forEach((s, i) => pad('rscenes', s.name, { scene: i }));
PALETTES.forEach((p, i) => pad('rpalettes', p.name, { palette: i }, `border-bottom:6px solid ${p.c[1]}`));
$('pair').onsubmit = (e) => {
  e.preventDefault(); room = cleanRoom($('code').value);
  if (!goodRoom(room)) { $('code').setCustomValidity('The code has 6 letters and numbers.'); $('code').reportValidity(); return; }
  history.replaceState(null, '', `#${room}`); ready();
};
$('code').oninput = () => $('code').setCustomValidity('');
async function go(text) {
  $('note').textContent = 'Sending…';
  try { await send(text); $('note').textContent = text ? `On the screen now: ${text}` : 'The screen is clear.'; return true; }
  catch { $('note').textContent = 'Not sent. Check your signal, then send again.'; }
}
$('write').onsubmit = async (e) => {
  e.preventDefault(); const t = $('text').value.trim();
  if (t && await go(t)) $('text').value = '';
};
$('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('write').requestSubmit(); } };
$('clear').onclick = () => go('');
addEventListener('hashchange', () => location.reload());
