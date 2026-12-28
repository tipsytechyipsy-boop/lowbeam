// For screens without working WebGL: a sun and mirrored bars, drawn the simple way.
const css = (c, i, a) => `rgba(${[0, 1, 2].map((k) => Math.round(Math.pow(Math.max(0, c[i + k]), 0.8) * 255)).join(',')},${a})`;
export function drawFlat(g, cv, sound, c, travel) {
  const w = cv.width, h = cv.height, hz = h * 0.62, n = 40, bw = w / n / 2;
  const sky = g.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, css(c, 0, 1)); sky.addColorStop(1, css(c, 3, 0.35 + 0.3 * sound.bass));
  g.fillStyle = '#080306'; g.fillRect(0, 0, w, h);
  g.fillStyle = sky; g.fillRect(0, 0, w, hz);
  const r = h * (0.17 + 0.04 * sound.bass);
  const sun = g.createLinearGradient(0, hz - r * 2, 0, hz);
  sun.addColorStop(0, css(c, 6, 1)); sun.addColorStop(1, css(c, 3, 1));
  g.fillStyle = sun; g.beginPath(); g.arc(w / 2, hz - r * 0.7, r, 0, 7); g.fill();
  for (let i = 0; i < n; i++) {
    const v = sound.bands[Math.floor((i / n) * 120)], bh = h * (0.03 + 0.42 * v);
    for (const s of [-1, 1]) {
      const x = w / 2 + s * (i + 0.5) * bw - bw * 0.36;
      g.fillStyle = css(c, 3, 0.95); g.fillRect(x, hz - bh, bw * 0.72, bh);
      g.fillStyle = css(c, 6, 1); g.fillRect(x, hz - bh, bw * 0.72, 4);
      g.fillStyle = css(c, 3, 0.22); g.fillRect(x, hz, bw * 0.72, bh * 0.6);
    }
  }
  g.fillStyle = css(c, 6, 0.9);
  for (let i = 0; i < 6; i++) { // road dashes coming at you
    const z = (i + 1 - ((travel * 1.4) % 1)) * 0.5, y = hz + (h * 0.12) / z, s = 1 / z;
    if (y < h) g.fillRect(w / 2 - 3 * s, y, 6 * s, 10 * s);
  }
}
