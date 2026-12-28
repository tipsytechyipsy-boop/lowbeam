// Records a 15 second vertical clip: picture, words, sound, and a small web address.
const W = 720, H = 1280, SECONDS = 15;
const TYPES = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

export class Clip {
  static possible() { return typeof MediaRecorder === 'function' && !!HTMLCanvasElement.prototype.captureStream; }

  start(sound, tick, done) {
    try {
      this.cv = this.cv || document.createElement('canvas'); this.cv.width = W; this.cv.height = H;
      this.g = this.cv.getContext('2d');
      const stream = this.cv.captureStream(30);
      if (sound.src) { // mic, song file or tab
        this.out = sound.ctx.createMediaStreamDestination();
        this.src = sound.src; this.src.connect(this.out);
        this.out.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
      const type = TYPES.filter((t) => MediaRecorder.isTypeSupported(t))[0];
      this.rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 9e6 });
      const parts = [];
      this.rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      this.rec.onstop = () => {
        this.on = false; clearInterval(this.timer); tick(0);
        if (this.out) { try { this.src.disconnect(this.out); } catch {} this.out = null; }
        stream.getTracks().forEach((t) => t.stop());
        const mime = (type || 'video/webm').split(';')[0];
        if (parts.length) done(new File(parts, `lowbeam-clip.${mime === 'video/mp4' ? 'mp4' : 'webm'}`, { type: mime }));
      };
      this.rec.start(1000);
    } catch { this.on = false; return false; }
    this.on = true; this.skip = 0;
    let left = SECONDS; tick(left);
    this.timer = setInterval(() => { left--; if (left > 0) tick(left); else this.stop(); }, 1000);
    return true;
  }

  stop() { if (this.on && this.rec.state !== 'inactive') this.rec.stop(); }

  frame(view, words, accent, sound) {
    if ((this.skip ^= 1)) return; // 30 frames a second is plenty for video
    const { g } = this, k = Math.max(W / view.width, H / view.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(view, (W - view.width * k) / 2, (H - view.height * k) / 2, view.width * k, view.height * k);
    g.textAlign = 'center'; g.fillStyle = '#fffaf2'; g.shadowColor = accent;
    if (words.length) {
      const all = words.join(' '), size = Math.round(62 / Math.max(1, Math.sqrt(all.length / 26)));
      g.font = `${size}px Michroma, sans-serif`;
      const lines = ['']; // wrap to the clip's width
      words.forEach((w) => { const l = lines[lines.length - 1], t = l ? `${l} ${w}` : w; if (l && g.measureText(t).width > W - 90) lines.push(w); else lines[lines.length - 1] = t; });
      g.shadowBlur = 26;
      lines.forEach((l, i) => { const y = 210 + i * size * 1.35 - sound.bass * 14; g.fillText(l, W / 2, y, W - 60); g.fillText(l, W / 2, y, W - 60); });
    }
    g.shadowBlur = 8; g.shadowColor = '#000'; g.font = '500 26px Barlow, sans-serif'; g.fillStyle = 'rgba(255,244,230,.85)';
    g.fillText(location.host, W / 2, H - 70); g.shadowBlur = 0;
  }
}
