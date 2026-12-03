// Zero-chrome HUD: reticle dot, three near-invisible glyphs, VU needle (mic raised), thin subtitles, overlay host.
import { INPUT } from './config.js';
const NAMES = { ray: 'RAY OKAFOR', vane: 'DR. VANE', young_tessa: 'TESSA, 11', julian: 'JULIAN', marsh: 'NURSE MARSH', brennan: 'DR. BRENNAN', young_tessa_breath: '' };
export class Subs {
  constructor(el) { this.el = el; this.items = []; this.cur = ''; }
  // generic: getPos() -> seconds into the cue (or null when inactive); gate() -> show?
  track(h, segments, speaker, audio, rate = 1) { this.add({ segments, speaker, pos: () => (h && h.src && !h.stopped && !h.ended ? (audio.ctx.currentTime - h.startedAt) * (h.rate || rate) : (h && (h.stopped || h.ended) ? null : -1)), gate: () => true }); }
  add(it) { this.items.push(it); return it; }
  remove(it) { const i = this.items.indexOf(it); if (i >= 0) this.items.splice(i, 1); }
  clear() { this.items.length = 0; this._set(''); }
  update() {
    let txt = '';
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]; const p = it.pos(); if (p === null) { this.items.splice(i, 1); continue; } if (p < 0 || !it.gate()) continue;
      const seg = it.segments.find((s) => p >= s.start_sec && p <= s.end_sec + 0.25);
      if (seg && seg.text && !txt) { const who = Array.isArray(it.speaker) ? (seg.speaker || it.speaker[0]) : (seg.speaker || it.speaker); const nm = who ? (NAMES[who] ?? String(who).toUpperCase()) : ''; txt = (nm ? `<span class="who">${nm}</span>` : '') + esc(seg.text); }
    }
    this._set(txt);
  }
  _set(t) { if (t !== this.cur) { this.cur = t; this.el.innerHTML = t; } }
}
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export class Hud {
  constructor() {
    this.el = document.getElementById('hud'); this.ret = document.getElementById('reticle'); this.vu = document.getElementById('vu'); this.needle = document.getElementById('vuNeedle');
    this.subs = new Subs(document.getElementById('subs')); this.btn = { light: document.getElementById('ui_light'), crouch: document.getElementById('ui_crouch'), mic: document.getElementById('ui_mic') };
    this.overlay = document.getElementById('overlay'); this.ovBody = document.getElementById('ovBody'); this.ovClose = document.getElementById('ovClose'); this.vuVal = -20; this.lastInput = performance.now();
  }
  show(on) { this.el.classList.toggle('hidden', !on); }
  setGlyph(k, active) { this.btn[k].classList.toggle('active', !!active); }
  setHot(h) { this.ret.classList.toggle('hot', !!h); }
  reticle(on) { this.ret.style.opacity = on ? 1 : 0; }
  setVu(on, vu) { this.vu.classList.toggle('on', !!on); const v = Math.max(-20, Math.min(3, vu)); const k = (v + 20) / 23; this.needle.style.transform = `rotate(${(-48 + 96 * k).toFixed(1)}deg)`; }
  update(lastActive) {
    const idle = performance.now() - lastActive > INPUT.glyphOpacity.fadeAfter * 1000;
    for (const b of Object.values(this.btn)) b.classList.toggle('fade', idle && !b.classList.contains('active'));
    this.subs.update();
  }
}
