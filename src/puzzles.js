// Diegetic device overlays (systems §1.4): calibration meter, surveyor overview strip, reel decks (varispeed, route,
// tails-out swap), dictaphone, D-01 raking light, intake slip notch match, cabinet, fire panel, recorder
// spectrogram, grille + bolt (L7), read cards. Drawn with Canvas2D in the bottom 66 % of the screen; the 3D
// close-up of the object sits above it. Silent assist ramp 45/90/150 s on every dial.
import { TapeDeck } from './audio.js';
import { R3D_KINDS } from './recorder3d.js';
const BONE = '#b9b4b0', DIM = 'rgba(185,180,176,0.45)', FAINT = 'rgba(185,180,176,0.18)', RED = '#c84a32', AMBER = '#d08a2c';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtT = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`; };
export function assistMul(st) { const t = st.fiddle || 0; return t >= 150 ? 'snap' : t >= 90 ? 4 : t >= 45 ? 2 : 1; }

// ------------------------------------------------------------------------- base
class Ov {
  constructor(P, o = {}) { this.P = P; this.g = P.g; Object.assign(this, o); this.btn = []; this.t = 0; }
  open() {} close() {} update() {} draw() {} down() {} move() {} up() {}
  B(id, x, y, w, h) { this.btn.push({ id, x, y, w, h }); return { x, y, w, h }; }
  hit(x, y) { if (this.P.r3dOn) { const p = this.P.dev.pick(x, y); return p && this.r3dId ? this.r3dId(p) : null; } for (let i = this.btn.length - 1; i >= 0; i--) { const b = this.btn[i]; if (x >= b.x - 8 && x <= b.x + b.w + 8 && y >= b.y - 8 && y <= b.y + b.h + 8) return b.id; } return null; }
  face(c, x, y, w, h, r = 10) { c.save(); c.fillStyle = 'rgba(16,16,19,0.92)'; c.strokeStyle = 'rgba(185,180,176,0.16)'; c.lineWidth = 1; rr(c, x, y, w, h, r); c.fill(); c.stroke(); c.restore(); }
  label(c, s, x, y, sz = 10, col = DIM, al = 'left') { c.font = `${sz}px "Helvetica Neue",Helvetica,Arial,sans-serif`; c.fillStyle = col; c.textAlign = al; c.textBaseline = 'middle'; c.fillText(s, x, y); }
  button(c, id, s, x, y, w, h, lit = false, dim = false) { this.B(id, x, y, w, h); c.save(); c.strokeStyle = lit ? 'rgba(200,74,50,0.85)' : dim ? FAINT : 'rgba(185,180,176,0.4)'; c.fillStyle = lit ? 'rgba(200,74,50,0.14)' : 'rgba(255,255,255,0.02)'; rr(c, x, y, w, h, 6); c.fill(); c.stroke(); c.restore(); this.label(c, s, x + w / 2, y + h / 2, 11, lit ? '#e7c8bf' : dim ? FAINT : BONE, 'center'); }
  knob(c, x, y, r, ang, lbl) { c.save(); c.strokeStyle = 'rgba(185,180,176,0.35)'; c.fillStyle = '#1b1b1f'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); c.stroke(); c.strokeStyle = BONE; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.sin(ang) * r * 0.85, y - Math.cos(ang) * r * 0.85); c.stroke(); c.restore(); if (lbl) this.label(c, lbl, x, y + r + 12, 9, DIM, 'center'); }  hintText() { return ''; }
  drawHint(c, w, h, text) {
    if (!text) return;
    c.save();
    c.strokeStyle = 'rgba(185,180,176,0.18)'; c.lineWidth = 1; c.beginPath(); c.moveTo(w * 0.16, h - 22); c.lineTo(w * 0.84, h - 22); c.stroke();
    c.font = '10.5px "Helvetica Neue",Helvetica,Arial,sans-serif'; c.fillStyle = 'rgba(232,222,206,0.78)';
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h - 11);
    c.restore();
  }
}

// FR-88 SAMPLES strip (3D recorder): the selected sample (newest by default; a tap shows it, the next tap steps back)
function smpInfo(P, recT) {
  const L = P.g.save.samples || []; if (recT != null) return { label: 'SAMPLES', text: 'REC  ' + recT.toFixed(1) + ' / 10 s', count: '' };
  if (!L.length) return { label: 'SAMPLES', text: '— none —', count: '0' };
  const i = ((P.smpSel || 0) % L.length + L.length) % L.length, s = L[L.length - 1 - i]; return { label: 'SAMPLES', text: s.id + (s.notched ? '  4k NOTCH' : ''), count: (L.length - i) + '/' + L.length, id: s.id };
}
function smpTap(P) { const inf = smpInfo(P, null); P.smpSel = (P.smpSel || 0) + 1; P.g.audio.play('tape_transport_click', { gain: -18 }); return inf.id ? 'smp:' + inf.id : null; }
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
// recorder spectrogram strip (shared by several overlays): lines = [{hz, a}], hole = [lo,hi] notched band
function spectro(c, x, y, w, h, t, lines, hole, ref) {
  c.save(); c.fillStyle = '#060607'; c.fillRect(x, y, w, h); const fy = (hz) => y + h - (Math.log(hz / 100) / Math.log(80)) * h; // 100 Hz .. 8 kHz log
  for (let i = 0; i < 90; i++) { const hz = 100 * Math.pow(80, Math.random()); const a = 0.05 + Math.random() * 0.08; c.fillStyle = `rgba(185,180,176,${a})`; c.fillRect(x + Math.random() * w, fy(hz), 2, 1); }
  for (const L of lines) { if (L.hz < 100 || L.hz > 8000) continue; c.fillStyle = `rgba(214,200,190,${clamp(L.a, 0, 1)})`; const yy = fy(L.hz); if (L.blob) { for (let k = 0; k < 14; k++) c.fillRect(x + w * (0.1 + 0.8 * Math.random()), yy + (Math.random() - 0.5) * L.blob, 3, 1.5); } else c.fillRect(x + (L.x0 ?? 0) * w, yy - 1, (L.w ?? 1) * w, 2); }
  if (ref) { c.strokeStyle = 'rgba(200,74,50,0.55)'; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(x, fy(ref)); c.lineTo(x + w, fy(ref)); c.stroke(); c.setLineDash([]); }
  if (hole) { c.fillStyle = '#000'; c.fillRect(x, fy(hole[1]), w, fy(hole[0]) - fy(hole[1])); }
  c.fillStyle = DIM; c.font = '8px Helvetica'; c.textAlign = 'left'; for (const hz of [250, 1000, 4000]) c.fillText(hz >= 1000 ? hz / 1000 + 'k' : hz, x + 3, fy(hz) - 4);
  c.strokeStyle = FAINT; c.strokeRect(x, y, w, h); c.restore(); return fy;
}

// ------------------------------------------------------------------------- L1 A: calibration
class CalOv extends Ov {
  open() {
    const S = this.g.save; const st = S.puz.cal || (S.puz.cal = { offset: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 5.5), trim: 0, fiddle: 0 });
    this.st = st; this.vu = -20; this.lockT = 0; this.phase = S.f.f_cal_trim_locked ? (S.f.f_cal_sample_taken ? 'done' : 'rec') : 'trim'; this.g.ctxFlags.calActive = true;
    if (!S.f.f_cal_card_read) { this.phase = 'read'; this.g.say('S1-07b', { onended: () => { this.g.audio.play('pen_click', { bus: 'sfx_3d', own: true }); S.f.f_cal_card_read = true; S.sub4k = true; this.phase = 'trim'; this._tone(); } }); } else if (this.phase === 'trim') this._tone();
  }
  _tone() { if (!this.tone) this.tone = this.g.audio.play('cal_ref_tone_1k', { bus: 'tapes', loop: true, gain: -14 }); }
  close() { if (this.tone) { this.tone.stop(0.1); this.tone = null; } this.g.ctxFlags.calActive = false; if (this.recT != null && this.phase === 'recording') this.phase = 'rec'; }
  reading() { return this.st.offset + this.st.trim; }
  update(dt) {
    const S = this.g.save, st = this.st; this.t += dt;
    if (this.phase === 'trim') {
      if (this.dragging) st.fiddle += dt; const tgt = this.reading(); this.vu += (tgt - this.vu) * Math.min(1, dt / 0.3 * 2.2);
      const am = assistMul(st); const tol = am === 'snap' ? 0.7 : 0.5 * am;
      if (am === 'snap' && Math.abs(tgt) < 0.7) { st.trim = -st.offset; }
      if (Math.abs(this.reading()) <= tol) this.lockT += dt; else this.lockT = 0;
      if (this.lockT >= 0.6) { this.phase = 'rec'; S.f.f_cal_trim_locked = true; st.trim = -st.offset; this.g.audio.play('servo_thup', { bus: 'sfx_3d', gain: -4 }); if (this.tone) { this.tone.stop(0.3); this.tone = null; } }
      if (this.tone) this.tone.setGain(-14 + clamp(tgt, -20, 6) * 0.6, 0.1);
    }
    if (this.phase === 'recording') { this.recT += dt; this.vu = -17 + Math.random() * 2; if (this.recT >= 10) { this.phase = 'review'; S.f.f_cal_sample_taken = true; S.samples.push({ id: 'smp_L1_cal', notched: true, loop: this.g.loop }); this.g.checkRelease(); if (!S.f.f_S1_10) { S.f.f_S1_10 = true; this.g.say('S1-10'); } } }
    if (this.phase === 'rec' || this.phase === 'done' || this.phase === 'review') this.vu += (-18 - this.vu) * dt * 3;
  }
  draw(c, w, h) {
    this.btn = []; const fx = 16, fy = 10, fw = w - 32, fh = h - 26; this.face(c, fx, fy, fw, fh);
    this.label(c, 'FIELD RECORDER · INPUT', fx + 14, fy + 18, 9); this.label(c, 'CAL CARD  L  4k  −45', fx + fw - 14, fy + 18, 9, DIM, 'right');
    // meter
    const mx = fx + fw * 0.42, my = fy + fh * 0.52, R = Math.min(fw * 0.34, fh * 0.42);
    c.save(); c.strokeStyle = 'rgba(185,180,176,0.3)'; c.beginPath(); c.arc(mx, my, R, Math.PI * 1.2, Math.PI * 1.8); c.stroke();
    for (const v of [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]) { const a = Math.PI * 1.2 + (v + 20) / 23 * Math.PI * 0.6; c.strokeStyle = v >= 0 ? 'rgba(200,74,50,0.8)' : 'rgba(185,180,176,0.45)'; c.beginPath(); c.moveTo(mx + Math.cos(a) * R, my + Math.sin(a) * R); c.lineTo(mx + Math.cos(a) * (R - 8), my + Math.sin(a) * (R - 8)); c.stroke(); if ([-20, -10, -5, 0, 3].includes(v)) this.label(c, String(v), mx + Math.cos(a) * (R + 12), my + Math.sin(a) * (R + 12), 9, DIM, 'center'); }
    const a = Math.PI * 1.2 + (clamp(this.vu, -20, 3) + 20) / 23 * Math.PI * 0.6; c.strokeStyle = RED; c.lineWidth = 1.5; c.beginPath(); c.moveTo(mx, my); c.lineTo(mx + Math.cos(a) * (R - 4), my + Math.sin(a) * (R - 4)); c.stroke(); c.restore();
    this.label(c, 'VU', mx, my - R * 0.35, 10, DIM, 'center');
    // trim dial
    const kx = fx + fw - 58, ky = fy + fh * 0.42; this.knob(c, kx, ky, 30, (this.st.trim / 12) * Math.PI * 0.8, 'INPUT TRIM'); this.B('trim', kx - 40, ky - 40, 80, 80);
    this.label(c, (this.reading() >= 0 ? '+' : '') + (this.phase === 'trim' ? this.reading().toFixed(1) : '0.0') + ' dB', kx, ky + 58, 10, BONE, 'center');
    const stTxt = { read: 'reading card…', trim: '1 kHz · 94 dB SPL reference', rec: 'locked · REC room tone', recording: `REC  ${(this.recT || 0).toFixed(1)} / 10.0 s`, review: 'smp_L1_cal', done: 'smp_L1_cal' }[this.phase];
    this.label(c, stTxt, fx + 14, fy + fh - 20, 10, DIM);
    if (this.phase === 'rec' || this.phase === 'recording') this.button(c, 'rec', 'REC', fx + fw - 92, fy + fh - 40, 70, 30, this.phase === 'recording');
    if (this.phase === 'review' || this.phase === 'done') spectro(c, fx + 14, fy + fh * 0.72, fw * 0.55, fh * 0.2, this.t, [], [3800, 4300]);
  }
  down(x, y) { const b = this.hit(x, y); if (b === 'trim' && this.phase === 'trim') { this.dragging = true; this.ly = y; } if (b === 'rec' && this.phase === 'rec') { this.phase = 'recording'; this.recT = 0; this.g.audio.play('tape_transport_click', { gain: -6 }); } }
  move(x, y) { if (this.dragging) { const d = (this.ly - y) / (18 * this.P.scale); this.ly = y; this.st.trim = clamp(this.st.trim + d, this.P.r3dOn ? -8 : -12, this.P.r3dOn ? 8 : 12); } }
  up() { this.dragging = false; }
  r3dId(p) { return p.id === 'knob' ? 'trim' : p.id === 'rec' ? 'rec' : p.id === 'samples' ? smpTap(this.P) : null; }
  r3dState() {
    const S = this.g.save, ph = this.phase, rd = this.reading();
    const status = { read: 'READING CAL CARD…', trim: 'IN ' + (rd >= 0 ? '+' : '') + rd.toFixed(1) + ' dB · 1 kHz REF', rec: 'LOCKED · REC ROOM TONE', recording: 'REC  ' + (this.recT || 0).toFixed(1) + ' / 10.0 s', review: 'smp_L1_cal · 4k NOTCH', done: 'smp_L1_cal · 4k NOTCH' }[ph];
    return { knob: this.st.trim, vu: this.vu, rec: ph === 'recording', reels: ph === 'recording' ? 1 : 0, sub: !!S.sub4k, lines: this.tone ? [{ hz: 1000, a: 0.95 }] : [], ref: ph === 'trim' ? 1000 : null, hole: S.sub4k ? [3800, 4300] : null, top: 'INPUT  48k', status, samples: smpInfo(this.P, ph === 'recording' ? this.recT || 0 : null) };
  }
  hintText() {
    const ph = this.phase;
    if (ph === 'read') return 'The calibration card is being read…';
    if (ph === 'trim') return 'Drag INPUT TRIM up or down until the needle holds at 0.0 dB.';
    if (ph === 'rec') return 'Tap REC and hold 10 s to capture room tone.';
    if (ph === 'recording') return 'Hold still — capturing room tone…  ' + (this.recT || 0).toFixed(1) + ' / 10 s';
    return 'Calibration complete — tap X to close.';
  }
}

// ------------------------------------------------------------------------- L1 B: surveyor overview strip
const FILE = 8 * 3600 + 14 * 60, EV = 3 * 3600 + 12 * 60 + 40;
class SurveyorOv extends Ov {
  open() {
    const S = this.g.save; this.st = S.puz.t01 || (S.puz.t01 = { head: 600, heard: new Array(28).fill(0), open: 0, noteDone: false }); this.playing = false; this.h = null;
    if (!this.st.noteDone) { this.st.noteDone = true; this.note = this.g.audio.play(this.g.tapeId('T-01_voice_note'), { bus: 'tapes' }); this.g.hud.subs.track(this.note, this.g.audio.cue('T-01_voice_note').segments, 'ray', this.g.audio, 1); }
  }
  close() { this._stop(); if (this.note) { this.note.stop(0.1); this.note = null; } this.g.ctxFlags.t01Playing = false; }
  _stop() { if (this.h) { this.h.stop(0.09); this.h = null; } if (this.playing) this.g.audio.play('deck_transport_stop', { gain: -8 }); this.playing = false; this.g.ctxFlags.t01Playing = false; }
  zoomed() { return Math.abs(this.st.head - EV) <= 20 || (this.st.head > EV && this.st.head < EV + 16); }
  update(dt) {
    const st = this.st; st.open += dt; this.t += dt;
    if (st.open > 90 && !this.playing && Math.abs(st.head - EV) > 20 && !this.snapped) { this.snapped = true; st.head = EV; }
    if (this.playing) {
      st.head += dt; const inEv = st.head >= EV && st.head < EV + 14;
      if (inEv) { if (!this.h) { this.h = this.g.audio.play(this.g.tapeId('T-01_event'), { bus: 'tapes', offset: st.head - EV }); this.g.hud.subs.track(this.h, this.g.audio.cue('T-01_event').segments, 'sfx', this.g.audio, 1); } st.heard[clamp(Math.floor((st.head - EV) * 2), 0, 27)] = 1; this.g.ctxFlags.t01Playing = true; }
      else { if (this.h) { this.h.stop(0.05); this.h = null; } this.g.ctxFlags.t01Playing = false; }
      const n = st.heard.reduce((a, b) => a + b, 0);
      if (n >= 12 && !this.g.save.f.f_S1_08) { this.g.save.f.f_S1_08 = true; this.g.say('S1-08'); }
      if (n >= 26 && !this.g.save.f['f_tape_T-01_played']) { this.g.save.f['f_tape_T-01_played'] = true; this.g.queueSay('S1-09'); this.g.checkRelease(); }
      if (st.head >= FILE) { st.head = FILE; this._stop(); this.g.audio.play(this.g.tapeId('T-01_end_note'), { bus: 'tapes' }); }
      if (st.head >= EV + 14 && st.head < EV + 14 + dt * 1.5 && this.h == null) { /* event passed */ }
    }
  }
  draw(c, w, h) {
    this.btn = []; const fx = 16, fy = 10, fw = w - 32, fh = h - 26; this.face(c, fx, fy, fw, fh);
    this.label(c, 'SURVEYOR DAT · B-14 · 30-11 22:51 · 8 h 14 m', fx + 14, fy + 18, 9);
    const sx = fx + 14, sy = fy + 40, sw = fw - 28, sh = fh * 0.34; c.fillStyle = '#060607'; c.fillRect(sx, sy, sw, sh); c.strokeStyle = FAINT; c.strokeRect(sx, sy, sw, sh);
    const z = this.zoomed(); const t0 = z ? EV - 30 : 0, t1 = z ? EV + 30 : FILE; const X = (t) => sx + (t - t0) / (t1 - t0) * sw;
    c.strokeStyle = 'rgba(185,180,176,0.5)'; c.beginPath();
    for (let i = 0; i <= sw; i += 1) { const t = t0 + (i / sw) * (t1 - t0); let a = 0.04 + 0.03 * Math.sin(t * 0.37) * Math.sin(t * 1.7); if (Math.abs(t - EV - 7) < (z ? 7 : 90)) { if (z) { const k = t - EV; a = (k > 0.55 && k < 2.9 && Math.sin(k * 8) > 0.6) || (k > 3.5 && k < 9.4 && Math.sin(k * 13) > 0.2) || (k > 9.7 && k < 11.2 && Math.sin(k * 6) > 0.8) ? 0.85 : 0.08; } else a = 0.55; } c.moveTo(sx + i, sy + sh / 2 - a * sh / 2); c.lineTo(sx + i, sy + sh / 2 + a * sh / 2); }
    c.stroke();
    const hx = X(this.st.head); c.strokeStyle = RED; c.beginPath(); c.moveTo(hx, sy - 4); c.lineTo(hx, sy + sh + 4); c.stroke();
    this.B('strip', sx, sy - 10, sw, sh + 20);
    this.label(c, fmtT(this.st.head), sx, sy + sh + 16, 11, BONE); this.label(c, z ? 'zoom · 1 min' : 'overview · drag (slow 10 s/px · flick 2 min/px)', sx + sw, sy + sh + 16, 9, DIM, 'right');
    this.button(c, 'play', this.playing ? '■  STOP' : '▶  PLAY', sx, fy + fh - 52, 110, 34, this.playing);
    const heard = this.st.heard.reduce((a, b) => a + b, 0); this.label(c, '', sx + 130, fy + fh - 35, 9);
    if (heard) { c.fillStyle = 'rgba(185,180,176,0.25)'; for (let i = 0; i < 28; i++) if (this.st.heard[i]) c.fillRect(sx + 130 + i * 4, fy + fh - 37, 3, 3); }
  }
  down(x, y) { const b = this.hit(x, y); if (b === 'play') { if (this.playing) this._stop(); else { this.playing = true; this.g.audio.play('tape_transport_click', { gain: -8 }); } } if (b === 'strip') { this.drag = { x, t: performance.now() }; } }
  move(x) { if (!this.drag) return; const now = performance.now(); const dx = x - this.drag.x; const v = Math.abs(dx) / Math.max(1, now - this.drag.t) * 1000; this.drag.x = x; this.drag.t = now; const per = this.zoomed() && v < 700 ? 60 / 300 : v > 700 ? 120 : 10; this.st.head = clamp(this.st.head + dx * per / this.P.scale, 0, FILE); if (this.h) { this.h.stop(0.03); this.h = null; } }
  up() { this.drag = null; }
  r3dId(p) { if (p.id === 'reels') return 'play'; if (p.id === 'screen') return p.v > 0.78 && p.u > 0.6 ? 'play' : 'strip'; if (p.id === 'samples') { smpTap(this.P); return null; } return null; }
  r3dState() {
    const st = this.st, inEv = this.playing && st.head >= EV && st.head < EV + 14, z = this.zoomed();
    const screen = (c, x, y, w, h) => { // T-01 overview / zoom strip on the FR-88 screen; drag scrubs, softkey plays
      const sh = h * 0.62, sy = y + 6, sw = w; const t0 = z ? EV - 30 : 0, t1 = z ? EV + 30 : FILE; c.fillStyle = '#060608'; c.fillRect(x, sy, sw, sh);
      c.strokeStyle = 'rgba(214,150,74,0.75)'; c.lineWidth = 1; c.beginPath();
      for (let i = 0; i <= sw; i += 2) { const t = t0 + (i / sw) * (t1 - t0); let a = 0.04 + 0.03 * Math.sin(t * 0.37) * Math.sin(t * 1.7); if (Math.abs(t - EV - 7) < (z ? 7 : 90)) { if (z) { const k = t - EV; a = (k > 0.55 && k < 2.9 && Math.sin(k * 8) > 0.6) || (k > 3.5 && k < 9.4 && Math.sin(k * 13) > 0.2) || (k > 9.7 && k < 11.2 && Math.sin(k * 6) > 0.8) ? 0.85 : 0.08; } else a = 0.55; } c.moveTo(x + i, sy + sh / 2 - a * sh / 2); c.lineTo(x + i, sy + sh / 2 + a * sh / 2); }
      c.stroke(); const hx = x + (st.head - t0) / (t1 - t0) * sw; c.strokeStyle = '#e0583e'; c.lineWidth = 2; c.beginPath(); c.moveTo(hx, sy - 4); c.lineTo(hx, sy + sh + 4); c.stroke();
      c.font = 'bold 22px "Courier New",monospace'; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = '#e8ddd0'; c.fillText(fmtT(st.head), x + 4, y + h - 22);
      c.font = '13px "Courier New",monospace'; c.fillStyle = 'rgba(170,164,172,0.8)'; c.fillText(z ? 'ZOOM · 1 min' : '8 h 14 m · drag', x + 4, y + h - 2);
      const bx = x + w * 0.6, by = y + h * 0.78, bw = w * 0.4 - 4, bh = h * 0.22 - 2; c.strokeStyle = this.playing ? '#e0583e' : 'rgba(214,150,74,0.8)'; c.fillStyle = this.playing ? 'rgba(200,74,50,0.18)' : 'rgba(214,150,74,0.08)'; c.lineWidth = 2; c.fillRect(bx, by, bw, bh); c.strokeRect(bx, by, bw, bh);
      c.textAlign = 'center'; c.font = 'bold 20px "Courier New",monospace'; c.fillStyle = this.playing ? '#f0c8bc' : '#e2b070'; c.fillText(this.playing ? '■ STOP' : '▶ PLAY', bx + bw / 2, by + bh / 2);
      const heard = st.heard.reduce((a, b) => a + b, 0); if (heard) { c.fillStyle = 'rgba(214,150,74,0.6)'; for (let i = 0; i < 28; i++) if (st.heard[i]) c.fillRect(x + 4 + i * 5, sy + sh + 8, 4, 4); }
    };
    const sway = 1.6 * Math.sin(this.t * 5.3) + 0.9 * Math.sin(this.t * 13.1 + 1.7);
    return { screen, top: 'DAT · B-14 · 30-11 22:51', vu: inEv ? -5 + sway : this.playing ? -15 + sway * 0.5 : -20, reels: this.playing ? 1 : 0, sub: !!this.g.save.sub4k, knob: 0, samples: smpInfo(this.P, null) };
  }
  hintText() {
    const st = this.st, near = Math.abs(st.head - EV) <= 30, heard = !!this.g.save.f['f_tape_T-01_played'];
    if (heard) return 'The tape is heard — tap X to close.';
    if (this.playing && st.head >= EV && st.head < EV + 16) return 'Let this passage play through.';
    if (near) return 'Tap PLAY to hear the passage at 03:12:40.';
    return 'Drag the timeline to 03:12:40, then tap PLAY.';
  }
}

// ------------------------------------------------------------------------- reel decks (AB Studer / NS speaker deck)
class DeckOv extends Ov {
  open() {
    const S = this.g.save, D = this.which; this.st = S.puz['deck_' + D];
    this.deck = this.g.decks[D]; this.g.ctxFlags.deckOpen = D; if (D === 'AB') this.g.ctxFlags.deckABMounted = true;
    this.lockT = 0; this.g.player.mic = true; this.g.hud.setGlyph('mic', true);
  }
  close() { this.g.ctxFlags.deckOpen = null; this.deck.stop(); this._subsOff(); this.g.player.mic = false; this.g.hud.setGlyph('mic', false); }
  tapeCue() { const st = this.st; if (!st.reel) return null; if (st.reel === 'DEMO-HB') return 'T-02'; if (st.reel === 'TH-11') return 'T-03'; if (st.reel === 'JL-11') return st.swapped ? 'T-04' : 'T-04_tails_out'; return null; }
  correct() { const st = this.st; if (this.which === 'AB') return Math.abs(this.deck.rate() - 1) <= 0.01 * (this.tolMul || 1); return st.ips === 3.75 && (st.reel !== 'JL-11' || st.swapped); }
  _apply() { const d = this.deck, st = this.st; d.ips = st.ips; d.vari = st.vari || 0; d.drift = this.which === 'AB' ? st.drift : 0; d.recIps = st.reel === 'DEMO-HB' ? 7.5 : 3.75; d.route = st.route || 'phones'; d.setRate(); }
  _play() {
    const st = this.st, c = this.tapeCue(); if (!c) return; const id = this.g.tapeId(c);
    if (st.reel === 'JL-11' && !st.swapped && (st.revPlays || 0) >= 3) { this._swap(); return; }
    if (this.deck.cueId !== id) { const h = this.deck.head; this.deck.load(id); this.deck.head = st.head || 0; }
    this._apply(); this.deck.head = st.head || 0; this.deck.play(); this.playing = true; this.g.noise('nz_deck_transport');
    this._subsOn(c);
  }
  _subsOn(c) { this._subsOff(); const cue = this.g.audio.cue(c); if (!cue || !cue.segments) return; this.sub = this.g.hud.subs.add({ segments: cue.segments, speaker: cue.speaker, pos: () => (this.deck.playing ? this.deck.head : -1), gate: () => this.correct() }); }
  _subsOff() { if (this.sub) { this.g.hud.subs.remove(this.sub); this.sub = null; } }
  _stop() { this.st.head = this.deck.head; this.deck.stop(); this.playing = false; this.g.noise('nz_deck_transport'); }
  _swap() { const st = this.st; if (st.swapped || st.reel !== 'JL-11') return; this.deck.stop(); this.playing = false; this.g.audio.play('reel_swap', { gain: -4 }); this.swapAnim = 1.2; st.swapped = true; st.head = 0; this.deck.cueId = null; }
  update(dt) {
    const st = this.st, d = this.deck; this.t += dt; if (this.swapAnim > 0) this.swapAnim -= dt;
    if (this.dragKnob) st.fiddle = (st.fiddle || 0) + dt;
    const am = assistMul(st); this.tolMul = am === 'snap' ? 4 : am;
    if (this.which === 'AB' && am === 'snap' && Math.abs(d.rate() - 1) < 0.1 && st.ips === 7.5) { st.vari = 1 / (1 + st.drift) - 1; this._apply(); }
    if (d.playing) {
      st.head = d.head; const c = this.tapeCue(); const cue = this.g.audio.cue(c);
      if (this.which === 'AB') {
        if (this.correct()) { this.lockT += dt; if (this.lockT >= 0.8 && !st.locked) { st.locked = true; this.g.save.f.f_deck_AB_locked = true; st.vari = 1 / (1 + st.drift) - 1; this._apply(); this.g.audio.play('servo_thup', { gain: -4 }); } } else { this.lockT = 0; st.locked = false; }
      } else if (this.correct() && !this.g.save.f.f_deck_NS_locked) { this.g.save.f.f_deck_NS_locked = true; this.g.audio.play('servo_thup', { gain: -4 }); }
      // heard mask over content segments
      if (cue && cue.segments && this.correct()) { const key = 'heard_' + c; const segs = cue.segments.filter((s) => s.speaker !== 'sfx' || c === 'T-04'); st[key] = st[key] || {}; for (const s of segs) if (d.head >= s.start_sec && d.head <= s.end_sec) st[key][Math.floor(d.head * 2)] = 1;
        const tot = segs.reduce((a, s) => a + Math.max(1, Math.round((s.end_sec - s.start_sec) * 2)), 0); const got = Object.keys(st[key]).length; if (tot && got / tot >= 0.9) this.g.tapeHeard(c.replace('_tails_out', '')); }
      if (st.route === 'speaker' && this.which === 'NS') this.g.noiseCont('nz_tape_speaker', -2.05, -9.3, dt);
      if (d.head >= d.dur - 0.05) { if (st.reel === 'JL-11' && !st.swapped) { st.revPlays = (st.revPlays || 0) + 1; } st.head = 0; d.stop(true); this.playing = false; this.g.audio.play('deck_transport_stop', { gain: -8 }); }
    } else this.playing = false;
  }
  _specLines() { // recorder spectrogram content: leader line vs 1 kHz reference; voice blob scaled by speed (shared by the flat face and the 3D screen)
    const d = this.deck, lines = []; const rt = d.rate(); const c0 = this.tapeCue();
    if (d.playing && c0) { if (c0 === 'T-02' && d.head < 3.3) lines.push({ hz: 1000 * rt, a: 0.9 }); else { for (const f0 of [180, 360, 720, 1440, 2600]) lines.push({ hz: f0 * rt, a: 0.6, blob: 10 }); } if (c0 === 'T-04_tails_out') for (let k = 0; k < 4; k++) lines.push({ hz: 300 + k * 500, a: 0.5, x0: (k * 0.23 + (this.t * 0.2) % 0.2), w: 0.06 }); }
    return lines;
  }
  // B-40 hero model (deck3d.js): the NS deck only; the Studer AB keeps the flat face. Same state + same down()/up() logic, only the presentation changes.
  r3dId(p) { return ({ knob: 'speed', toggle: 'route', rew: 'rew', play: 'play', stop: 'stop', hubL: 'hubL', hubR: 'hubR' })[p.id] || null; }
  r3dState() {
    const st = this.st, d = this.deck, dur = d.dur || 0;
    return { ips: st.ips, route: st.route === 'speaker' ? 'speaker' : 'phones', playing: !!d.playing, rate: d.rate(), tailsOut: st.reel === 'JL-11' && !st.swapped, swapped: !!st.swapped, reel: !!st.reel, swapAnim: this.swapAnim > 0 ? this.swapAnim : 0,
      prog: dur ? clamp((d.playing ? d.head : (st.head || 0)) / dur, 0, 1) : 0,
      screen: (c, x, y, w, h, t) => spectro(c, x, y, w, h, t, this._specLines(), this.g.save.sub4k ? [3800, 4300] : null, null) };
  }
  draw3d(c, w) { // station + reel label over the model (the GLB carries no text for them)
    const st = this.st; const box = st.reel === 'DEMO-HB' ? 'DEMO-HB · 7½ IPS · NAB · 1 kHz LEADER' : st.reel === 'TH-11' ? 'TH-11 · 14-11-88 · 3¾' : st.reel === 'JL-11' ? 'JL-11 · 18-11-88 · 3¾ · TAILS OUT' : 'no reel';
    this.label(c, 'B-40 · NURSES’ STATION', w / 2, 46, 9, DIM, 'center'); this.label(c, box, w / 2, 62, 9, st.reel === 'JL-11' && (st.revPlays || 0) >= 2 && !st.swapped ? '#e8e0d8' : DIM, 'center');
  }
  draw(c, w, h) {
    this.btn = []; const st = this.st, d = this.deck; const fx = 16, fy = 10, fw = w - 32, fh = h - 26; this.face(c, fx, fy, fw, fh);
    this.label(c, this.which === 'AB' ? 'STUDER · AUDIOMETRY BOOTH' : 'B-40 · NURSES’ STATION', fx + 14, fy + 18, 9);
    const box = st.reel === 'DEMO-HB' ? 'DEMO-HB · 7½ IPS · NAB · 1 kHz LEADER' : st.reel === 'TH-11' ? 'TH-11 · 14-11-88 · 3¾' : st.reel === 'JL-11' ? 'JL-11 · 18-11-88 · 3¾ · TAILS OUT' : 'no reel';
    this.label(c, box, fx + fw - 14, fy + 18, 9, st.reel === 'JL-11' && (st.revPlays || 0) >= 2 && !st.swapped ? '#e8e0d8' : DIM, 'right');
    // reels
    const ry = fy + 40 + fh * 0.16, r = Math.min(fw * 0.16, fh * 0.17), lx = fx + fw * 0.27, rx = fx + fw * 0.73; const spin = d.playing ? this.t * d.rate() * 3 : 0;
    for (const [x, full, id] of [[lx, !st.swapped ? 0.95 : 0.35, 'hubL'], [rx, !st.swapped ? 0.35 : 0.95, 'hubR']]) {
      c.save(); c.translate(x, ry); c.rotate(spin * (this.which === 'NS' && st.reel === 'JL-11' && !st.swapped ? -1 : 1)); c.strokeStyle = 'rgba(185,180,176,0.4)'; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); if (st.reel) { c.fillStyle = 'rgba(60,46,40,0.85)'; c.beginPath(); c.arc(0, 0, r * (0.3 + 0.65 * full), 0, Math.PI * 2); c.fill(); }
      for (let k = 0; k < 3; k++) { c.rotate(Math.PI * 2 / 3); c.fillStyle = '#121214'; c.fillRect(-3, r * 0.12, 6, r * 0.22); } c.restore(); this.B(id, x - r, ry - r, 2 * r, 2 * r);
    }
    if (this.swapAnim > 0) this.label(c, 'swapping reels…', fx + fw / 2, ry, 10, BONE, 'center');
    // controls
    const cy = ry + r + 26; const spd = st.ips === 3.75 ? '3¾' : st.ips === 7.5 ? '7½' : '15';
    this.knob(c, fx + 46, cy + 18, 18, ({ 3.75: -0.8, 7.5: 0, 15: 0.8 })[st.ips], 'IPS ' + spd); this.B('speed', fx + 22, cy - 6, 50, 50);
    if (this.which === 'AB') { this.knob(c, fx + 118, cy + 18, 18, (st.vari || 0) / 0.1 * 1.6, 'VARI ' + ((st.vari || 0) * 100).toFixed(1) + '%'); this.B('vari', fx + 88, cy - 12, 62, 62); }
    else { this.button(c, 'route', st.route === 'speaker' ? 'SPEAKER' : 'PHONES', fx + 88, cy + 4, 84, 28, st.route === 'speaker'); }
    this.button(c, 'rew', '◀◀', fx + fw - 186, cy + 4, 46, 28); this.button(c, 'play', d.playing ? '■' : '▶', fx + fw - 132, cy + 4, 50, 28, d.playing); this.button(c, 'stop', 'STOP', fx + fw - 74, cy + 4, 58, 28);
    // recorder spectrogram (auto-raised): leader line vs 1 kHz reference; voice blob scaled by speed
    const sy = cy + 58, sh = fy + fh - sy - 14; if (sh > 30) {
      const lines = this._specLines();
      spectro(c, fx + 14, sy, fw - 28, sh, this.t, lines, this.g.save.sub4k ? [3800, 4300] : null, this.which === 'AB' ? 1000 : null);
      if (this.which === 'AB' && st.locked) this.label(c, 'LOCK', fx + fw - 20, sy + 10, 9, RED, 'right');
    }
  }
  down(x, y) {
    const b = this.hit(x, y), st = this.st;
    if (b === 'speed') { st.ips = st.ips === 3.75 ? 7.5 : st.ips === 7.5 ? 15 : 3.75; this._apply(); this.g.audio.play('tape_transport_click', { gain: -12 }); st.fiddle = (st.fiddle || 0) + 2; }
    if (b === 'vari') { this.dragKnob = { x, y }; }
    if (b === 'route') { st.route = st.route === 'speaker' ? 'phones' : 'speaker'; if (this.deck.playing) { this._stop(); this._play(); } this.g.audio.play('tape_transport_click', { gain: -12 }); }
    if (b === 'play') { if (this.deck.playing) this._stop(); else this._play(); }
    if (b === 'stop') this._stop(); if (b === 'rew') { this.deck.head = 0; st.head = 0; if (this.deck.playing) { this._stop(); this._play(); } }
    if ((b === 'hubL' || b === 'hubR') && st.reel === 'JL-11' && !st.swapped) { this.hubDrag = { b, x }; }
  }
  move(x, y) { if (this.dragKnob) { const dx = (x - this.dragKnob.x) - (y - this.dragKnob.y); this.dragKnob.x = x; this.dragKnob.y = y; this.st.vari = clamp((this.st.vari || 0) + dx * 0.001 / this.P.scale, -0.1, 0.1); this._apply(); } }
  up(x) { this.dragKnob = null; if (this.hubDrag) { if (Math.abs(x - this.hubDrag.x) > 40 || true) this._swap(); this.hubDrag = null; } }
  hintText() {
    const st = this.st, d = this.deck, cue = this.tapeCue();
    const heard = cue && !!this.g.save.f['f_tape_' + cue.replace('_tails_out', '') + '_played'];
    if (!st.reel) return 'There is no reel on this deck.';
    if (this.swapAnim > 0) return 'Turning the reel heads-out…';
    if (heard) return 'The reel is heard — tap X to close.';
    if (st.reel === 'JL-11' && !st.swapped) return 'The reel is tails-out — drag a hub to flip it, then tap PLAY.';
    if (this.which === 'AB') {
      if (st.ips !== 7.5) return 'Tap the IPS knob to 7½, then drag VARISPEED until the tone locks.';
      if (!this.correct()) return 'Drag VARISPEED until the 1 kHz tone locks, then tap PLAY.';
      if (d.playing) return 'Let the reel play through.';
      return 'Tap PLAY and let the reel play through.';
    }
    if (st.ips !== 3.75) return 'Tap the IPS knob to 3¾, then tap PLAY.';
    if (d.playing) return 'Let the reel play through.';
    return 'Tap PLAY and let the reel play through.';
  }
}

// ------------------------------------------------------------------------- dictaphone (T-05 / T-06 / T-07)
class DictaOv extends Ov {
  open() { const S = this.g.save; this.st = S.puz['dict_' + this.tape] || (S.puz['dict_' + this.tape] = { head: 0, heard: {}, route: 'phones' }); this.deck = this.g.decks.dict; this.deck.load(this.g.tapeId(this.tape)); this.deck.recIps = 1; this.deck.ips = 1; this.deck.head = this.st.head; this.g.audio.play('dictaphone_click', { gain: -6 }); }
  close() { this.st.head = this.deck.head; this.deck.stop(); if (this.sub) this.g.hud.subs.remove(this.sub); }
  _play() { const d = this.deck; d.route = this.st.route; d.pos = [this.g.camera.position.x, 1.2, this.g.camera.position.z]; d.head = this.st.head >= d.dur - 0.1 ? 0 : this.st.head; d.play(); this.g.audio.play('dictaphone_click', { gain: -6 }); if (this.sub) this.g.hud.subs.remove(this.sub); const cue = this.g.audio.cue(this.tape); this.sub = this.g.hud.subs.add({ segments: cue.segments || [], speaker: cue.speaker, pos: () => (d.playing ? d.head : -1), gate: () => true }); }
  update(dt) {
    const d = this.deck; if (!d.playing) return; this.st.head = d.head; const cue = this.g.audio.cue(this.tape);
    for (const s of cue.segments || []) if (d.head >= s.start_sec && d.head <= s.end_sec) this.st.heard[Math.floor(d.head * 2)] = 1;
    const tot = (cue.segments || []).reduce((a, s) => a + Math.max(1, Math.round((s.end_sec - s.start_sec) * 2)), 0); if (tot && Object.keys(this.st.heard).length / tot >= 0.9) this.g.tapeHeard(this.tape);
    if (this.st.route === 'speaker') this.g.noiseCont('nz_dictaphone_speaker', this.g.player.pos.x, this.g.player.pos.y, dt);
    if (d.head >= d.dur - 0.05) { d.stop(true); this.st.head = 0; this.g.audio.play('dictaphone_click', { gain: -6 }); }
  }
  draw(c, w, h) {
    this.btn = []; const fx = 30, fy = 20, fw = w - 60, fh = Math.min(h - 40, 300); this.face(c, fx, fy, fw, fh, 16); const d = this.deck;
    this.label(c, 'DICTAPHONE · ' + this.tape + ' · micro-cassette', fx + 16, fy + 20, 9);
    const wx = fx + fw / 2, wy = fy + 80; c.strokeStyle = 'rgba(185,180,176,0.35)'; rr(c, wx - 70, wy - 28, 140, 56, 6); c.stroke();
    for (const ox of [-34, 34]) { c.save(); c.translate(wx + ox, wy); c.rotate(d.playing ? this.t * 4 : 0); c.beginPath(); c.arc(0, 0, 14, 0, Math.PI * 2); c.stroke(); c.fillStyle = '#121214'; for (let k = 0; k < 6; k++) { c.rotate(Math.PI / 3); c.fillRect(-1.5, 7, 3, 6); } c.restore(); }
    this.t += 1 / 30; this.label(c, fmtT(d.head).slice(3) + ' / ' + fmtT(d.dur).slice(3), wx, wy + 46, 11, BONE, 'center');
    this.button(c, 'rew', '◀◀', fx + 20, fy + fh - 60, 56, 34); this.button(c, 'play', d.playing ? '■' : '▶', wx - 34, fy + fh - 60, 68, 34, d.playing); this.button(c, 'route', this.st.route === 'speaker' ? 'SPEAKER' : 'PHONES', fx + fw - 104, fy + fh - 60, 84, 34, this.st.route === 'speaker');
  }
  down(x, y) { const b = this.hit(x, y), d = this.deck; if (b === 'play') { if (d.playing) { this.st.head = d.head; d.stop(); } else this._play(); } if (b === 'rew') { this.st.head = 0; if (d.playing) { d.stop(true); this._play(); } } if (b === 'route') { this.st.route = this.st.route === 'speaker' ? 'phones' : 'speaker'; if (d.playing) { this.st.head = d.head; d.stop(true); this._play(); } } }
  hintText() {
    if (this.g.save.f['f_tape_' + this.tape + '_played']) return 'The recording is heard — tap X to close.';
    if (this.deck && this.deck.playing) return 'Let the cassette play through.';
    return 'Tap PLAY to listen. Rewind if you need to start over.';
  }
}

// ------------------------------------------------------------------------- D-01 raking light
const D01 = [
  { t: 'Fire panel on night-mute per Dr. V.', y: 0.26 }, { t: 'Quiet Hours holding. Knocking from Obs 9, east side,', y: 0.36 }, { t: 'believed pipework. Not investigated.', y: 0.44 },
  { t: 'Escorted Subject 04 from the observation corridor to the east stair.', y: 0.54 }, { t: 'She would not take her hands off her ears. Gown hem soiled. Head count at the stair: eleven.', y: 0.64 },
  { t: 'twelve on roster.', y: 0.78, hand: true },
];
class DocOv extends Ov {
  open() { const S = this.g.save; this.st = S.puz.d01 || (S.puz.d01 = { res: [0, 0, 0, 0, 0, 0], acc: [0, 0, 0, 0, 0, 0], fiddle: 0 }); this.az = 0; this.el = 60; this.lx = 0.5; this.ly = 0.5; this.g.ctxFlags.docOpen = true; }
  close() { this.g.ctxFlags.docOpen = false; }
  update(dt) {
    const st = this.st; if (this.touch) st.fiddle += dt; const am = assistMul(st); const [e0, e1] = am === 'snap' || am === 4 ? [5, 40] : am === 2 ? [7, 32] : [10, 25];
    const perp = Math.abs(Math.abs(Math.sin(this.az)) - 1) < Math.sin(40 * Math.PI / 180) || Math.abs(Math.cos(this.az)) < Math.sin(40 * Math.PI / 180);
    let n = 0; for (let i = 0; i < 5; i++) { if (st.res[i]) { n++; continue; } if (this.el >= e0 && this.el <= e1 && perp && Math.abs(this.ly - D01[i].y) < 0.12) { st.acc[i] += dt; if (st.acc[i] > 0.5) { st.res[i] = 1; n++; this.g.audio.play('pen_click', { gain: -18 }); } } }
    if (n >= 5 && !this.g.save.f.f_doc_D01_read) { this.g.save.f.f_doc_D01_read = true; st.res[5] = 1; this.g.queueSay('L5-06'); this.g.checkRelease(); }
  }
  draw(c, w, h) {
    this.btn = []; const px = 22, py = 8, pw = w - 44 - 40, ph = h - 20; const st = this.st;
    c.save(); c.fillStyle = '#8f8a80'; c.fillRect(px, py, pw, ph);
    const lx = px + this.lx * pw, ly = py + this.ly * ph; const rake = clamp(1 - this.el / 90, 0, 1);
    const gr = c.createRadialGradient(lx, ly, 10, lx, ly, pw * (0.5 + rake)); gr.addColorStop(0, `rgba(236,235,246,${0.30 + 0.2 * (1 - rake)})`); gr.addColorStop(1, 'rgba(0,0,0,0.55)'); c.fillStyle = gr; c.fillRect(px, py, pw, ph);
    c.fillStyle = 'rgba(52,58,78,0.9)'; c.font = '600 12px "Courier New",monospace'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('NIGHT LOG 19-11', px + 14, py + ph * 0.1); c.fillText('23:40', px + pw - 60, py + ph * 0.1);
    for (let i = 0; i < 6; i++) { const R = D01[i]; const a = st.res[i] ? 0.85 : 0.05 + (this.el < 30 && Math.abs(this.ly - R.y) < 0.12 ? 0.08 : 0); c.fillStyle = R.hand ? `rgba(40,40,56,${a})` : `rgba(52,58,78,${a})`; c.font = R.hand ? 'italic 13px Georgia,serif' : '11px "Courier New",monospace'; wrap(c, R.t, px + 14 + (R.hand ? 60 : 0), py + R.y * ph, pw - 28, 13); }
    c.restore();
    // tilt arc (elevation)
    const ax = px + pw + 22; c.strokeStyle = FAINT; c.beginPath(); c.moveTo(ax, py + 20); c.lineTo(ax, py + ph - 20); c.stroke(); const ey = py + 20 + (1 - this.el / 90) * (ph - 40); c.fillStyle = BONE; c.beginPath(); c.arc(ax, ey, 6, 0, Math.PI * 2); c.fill(); this.label(c, Math.round(this.el) + '°', ax, py + ph - 8, 9, DIM, 'center'); this.B('tilt', ax - 20, py, 40, ph);
    this.B('page', px, py, pw, ph);
  }
  down(x, y) { const b = this.hit(x, y); this.touch = b; this.move(x, y); }
  move(x, y) { if (!this.touch) return; const px = 22, pw = this.P.w - 44 - 40, ph = this.P.h - 20; if (this.touch === 'tilt') { this.el = clamp(90 * (1 - (y - 28) / (ph - 40)), 2, 90); } else { this.lx = clamp((x - px) / pw, 0, 1); this.ly = clamp((y - 8) / ph, 0, 1); this.az = Math.atan2(this.ly - 0.5, this.lx - 0.5); } }
  up() { this.touch = null; }
  hintText() {
    if (this.g.save.f.f_doc_D01_read) return 'The addendum is visible — tap X to close.';
    return 'Drag the lamp across the page and tilt it until the pencil marks catch the light.';
  }
}
function wrap(c, s, x, y, mw, lh) { const words = s.split(' '); let line = '', yy = y; for (const w of words) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > mw && line) { c.fillText(line, x, yy); line = w; yy += lh; } else line = t; } c.fillText(line, x, yy); }

// ------------------------------------------------------------------------- intake slip + Polaroid + notch match (L5)
class SlipOv extends Ov {
  open() { const f = this.g.save.f; this.cardX = 0.15; if (!f.f_L5_04) { f.f_L5_04 = true; this.g.say('L5-04'); } this.g.ctxFlags.docOpen = true; }
  close() { this.g.ctxFlags.docOpen = false; }
  draw(c, w, h) {
    this.btn = []; const fx = 16, fy = 8, fw = w - 32, fh = h - 20; this.face(c, fx, fy, fw, fh);
    // Polaroid
    c.fillStyle = '#d8d3c8'; c.fillRect(fx + 14, fy + 14, 96, 116); c.fillStyle = '#26242a'; c.fillRect(fx + 20, fy + 20, 84, 84); c.fillStyle = '#0c0b0d'; c.beginPath(); c.ellipse(fx + 62, fy + 52, 15, 22, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = '#8b8780'; c.fillRect(fx + 44, fy + 72, 36, 32);
    this.label(c, 'SUBJ. 04', fx + 62, fy + 118, 9, '#333', 'center');
    this.label(c, 'VANE INST. / SLEEP STUDY / 19-11-88 / SUBJ. 04', fx + 124, fy + 24, 9); this.label(c, 'INTAKE AUDIOGRAM · 1988', fx + 124, fy + 44, 9);
    // audiograms: 1988 (flat) and smp_L1_cal spectrum (notch)
    const gx = fx + 124, gw = fw - 140, g1 = fy + 56, gh = 56; const X = (hz) => gx + Math.log(hz / 125) / Math.log(64) * gw;
    c.strokeStyle = FAINT; c.strokeRect(gx, g1, gw, gh); c.strokeStyle = BONE; c.beginPath(); c.moveTo(gx, g1 + 14); c.lineTo(gx + gw, g1 + 14); c.stroke();
    const g2 = g1 + gh + 26; this.label(c, 'smp_L1_cal · field sample', gx, g2 - 10, 9); c.strokeStyle = FAINT; c.strokeRect(gx, g2, gw, gh); c.fillStyle = 'rgba(185,180,176,0.3)'; for (let i = 0; i < gw; i++) { const hz = 125 * Math.pow(64, i / gw); if (hz > 3800 && hz < 4300) continue; c.fillRect(gx + i, g2 + 10 + Math.random() * 10, 1, gh - 20); }
    // calibration card (draggable): marks 4 k / -45
    const cx = gx + this.cardX * gw; c.fillStyle = 'rgba(220,214,204,0.92)'; c.fillRect(cx - 34, g2 + gh + 12, 68, 40); this.label(c, 'L  4k  −45', cx, g2 + gh + 32, 10, '#222', 'center'); c.strokeStyle = RED; c.beginPath(); c.moveTo(cx, g2 - 4); c.lineTo(cx, g2 + gh + 12); c.stroke();
    this.B('card', cx - 44, g2 + gh + 4, 88, 56); this.X = X; this.gx = gx; this.gw = gw;
    if (this.g.save.f.f_notch_matched) this.label(c, 'match', cx, g2 + gh + 62, 9, RED, 'center');
  }
  down(x, y) { if (this.hit(x, y) === 'card') { this.drag = true; if (!this.g.save.f.f_L5_02) { this.g.save.f.f_L5_02 = true; this.g.say('L5-02'); } } }
  move(x) { if (!this.drag) return; this.cardX = clamp((x - this.gx) / this.gw, 0, 1); const hz = 125 * Math.pow(64, this.cardX); if (Math.abs(hz - 4050) < 60 + 200 && !this.g.save.f.f_notch_matched) { this.cardX = Math.log(4050 / 125) / Math.log(64); this.g.save.f.f_notch_matched = true; this.g.audio.play('servo_thup', { gain: -10 }); this.g.queueSay('L5-03'); this.drag = false; } }
  up() { this.drag = false; }
  hintText() {
    if (this.g.save.f.f_notch_matched) return 'The notch matches — tap X to close.';
    return 'Drag the calibration card along the sample until the 4 kHz mark lines up with the notch.';
  }
}

// ------------------------------------------------------------------------- cabinet contents (L5)
class CabinetOv extends Ov {
  draw(c, w, h) {
    this.btn = []; const items = [['t06', 'T-06', 'micro-cassette'], ['d01', 'D-01', 'night-log carbon'], ['slip', 'POLAROID', '+ intake slip']]; const bw = (w - 48) / 3;
    this.label(c, 'CABINET · NURSES’ STATION', 16, 18, 9);
    items.forEach(([id, a, b], i) => { const x = 16 + i * (bw + 8), y = 36; this.face(c, x, y, bw, 120, 8); this.B(id, x, y, bw, 120); this.label(c, a, x + bw / 2, y + 52, 12, BONE, 'center'); this.label(c, b, x + bw / 2, y + 72, 9, DIM, 'center'); });
  }
  down(x, y) { const b = this.hit(x, y); if (b === 't06') this.P.open('dicta', { tape: 'T-06' }); if (b === 'd01') this.P.open('doc'); if (b === 'slip') this.P.open('slip'); }
  hintText() { return 'Tap a file to open it.'; }
}

// ------------------------------------------------------------------------- fire panel (L6; canon MUTE -> NORMAL; Q7 toggle off)
const ZONES = ['Z1 STAIR', 'Z2 LOBBY', 'Z3 BAY', 'Z4 LINEN', 'Z5 NURSES', 'Z6 AUDIO', 'Z7 RM 7', 'Z8 RM 8', 'Z9 OBS 9 / TAPE', 'Z10 UTIL', 'Z11 CORR B', 'Z12 VEST'];
class PanelOv extends Ov {
  open() { this.key = this.g.save.f.f_panel_unmuted ? 1 : 0; this.ang = this.key ? 45 : -45; }
  draw(c, w, h) {
    this.btn = []; const fx = 16, fy = 8, fw = w - 32, fh = h - 20; this.face(c, fx, fy, fw, fh); const on = this.g.save.f.f_panel_unmuted;
    this.label(c, 'FIRE ALARM CONTROL · EAST WING', fx + 14, fy + 18, 9);
    c.fillStyle = on ? 'rgba(208,138,44,0.25)' : AMBER; c.beginPath(); c.arc(fx + fw - 30, fy + 20, 6, 0, Math.PI * 2); c.fill(); this.label(c, 'MUTED', fx + fw - 44, fy + 20, 8, DIM, 'right');
    ZONES.forEach((z, i) => { const col = i % 2, row = Math.floor(i / 2); const x = fx + 18 + col * (fw / 2 - 10), y = fy + 44 + row * 22; c.fillStyle = on && i === 8 ? '#e0392a' : '#2a1c1a'; c.beginPath(); c.arc(x, y, 4.5, 0, Math.PI * 2); c.fill(); c.fillStyle = '#111'; c.fillRect(x + 10, y - 7, 112, 14); this.label(c, z, x + 14, y, 9, 'rgba(220,214,204,0.75)'); });
    const kx = fx + fw * 0.3, ky = fy + 44 + 6 * 22 + 46; this.kx = kx; this.ky = ky; c.strokeStyle = FAINT; c.beginPath(); c.arc(kx, ky, 34, 0, Math.PI * 2); c.stroke();
    this.label(c, 'MUTE', kx - 46, ky - 30, 9, DIM, 'center'); this.label(c, 'NORMAL', kx + 48, ky - 30, 9, DIM, 'center');
    c.save(); c.translate(kx, ky); c.rotate(this.ang * Math.PI / 180); c.fillStyle = '#b8a77a'; c.fillRect(-4, -26, 8, 34); c.fillRect(-12, -30, 24, 8); c.restore(); this.B('key', kx - 50, ky - 50, 100, 100);
    // printer slip
    const px = fx + fw * 0.62, py = ky - 40; c.fillStyle = '#121214'; c.fillRect(px, py, fw * 0.3, 8); if (on) { c.fillStyle = '#d6d0c4'; c.fillRect(px + 6, py + 8, fw * 0.3 - 12, 44); this.label(c, '19-11-88 23:21', px + fw * 0.15, py + 24, 10, '#222', 'center'); this.label(c, 'Z9 ISOL', px + fw * 0.15, py + 38, 9, '#444', 'center'); }
  }
  down(x, y) { if (this.hit(x, y) === 'key' && !this.g.save.f.f_panel_unmuted) { this.drag = true; this.a0 = Math.atan2(y - this.ky, x - this.kx); this.ang0 = this.ang; } }
  move(x, y) { if (!this.drag) return; let a = Math.atan2(y - this.ky, x - this.kx); let d = (a - this.a0) * 180 / Math.PI; d = ((d + 540) % 360) - 180; this.ang = clamp(this.ang0 + d, -45, 45); if (this.ang - -45 >= 70) { this.ang = 45; this.drag = false; this.g.panelUnmute(); } }
  up() { if (this.drag && !this.g.save.f.f_panel_unmuted) this.ang = -45; this.drag = false; }
  hintText() {
    if (this.g.save.f.f_panel_unmuted) return 'The panel is live — tap X to close.';
    return 'Turn the key from MUTE to NORMAL.';
  }
}

// ------------------------------------------------------------------------- recorder (long-press MIC): live spectrogram, REC, sub4k, samples
class RecorderOv extends Ov {
  open() { this.recT = null; this.hist = []; }
  update(dt) {
    this.t += dt; if (this.recT != null) { this.recT += dt; if (this.recT >= 10) { const S = this.g.save; S.samples.push({ id: 'smp_' + this.g.loop + '_' + S.samples.length, notched: this.g.figures.vacuum, loop: this.g.loop }); this.recT = null; this.g.audio.play('tape_transport_click', { gain: -10 }); } }
    if (this.g.ctxFlags.l7sub && !this.g.save.sub4k) this.g.l7SubOff();
  }
  draw(c, w, h) {
    this.btn = []; const fx = 16, fy = 8, fw = w - 32, fh = h - 20; this.face(c, fx, fy, fw, fh); const S = this.g.save; const L7 = !!this.g.ctxFlags.l7sub;
    this.label(c, 'FIELD RECORDER · SHOTGUN CAPSULE', fx + 14, fy + 18, 9);
    const lines = this.g.micLines(); spectro(c, fx + 14, fy + 34, fw - 28, fh * 0.5, this.t, lines, this.g.figures.vacuum ? [3800, 4300] : S.sub4k ? [3800, 4300] : null);
    const by = fy + 34 + fh * 0.5 + 18;
    this.button(c, 'sub', S.sub4k ? '4 kHz SUBTRACT  ON' : '4 kHz SUBTRACT  OFF', fx + 14, by, 170, 30, L7 && S.sub4k, L7 ? false : false);
    if (!L7) this.button(c, 'rec', this.recT != null ? `REC ${this.recT.toFixed(1)}` : 'REC 10 s', fx + fw - 110, by, 96, 30, this.recT != null, false);
    if (!L7) { let y = by + 46; this.label(c, 'SAMPLES', fx + 14, y, 9); y += 16; for (const s of S.samples.slice(-4)) { this.label(c, s.id + (s.notched ? '  · band 3.8–4.3 k missing' : ''), fx + 14, y, 10, BONE); this.B('smp:' + s.id, fx + 10, y - 9, fw - 20, 18); y += 18; } }
  }
  down(x, y) { const b = this.hit(x, y); const S = this.g.save; if (b === 'sub') { if (this.g.ctxFlags.l7sub) { if (S.sub4k) { S.sub4k = false; this.g.l7SubOff(); } } else S.sub4k = !S.sub4k; this.g.audio.play('tape_transport_click', { gain: -12 }); } if (b === 'rec' && this.recT == null) { this.recT = 0; this.g.audio.play('tape_transport_click', { gain: -10 }); } if (b && b.startsWith('smp:') && b.slice(4) === 'smp_L1_cal' && !S.f.f_S1_10) { S.f.f_S1_10 = true; this.g.say('S1-10'); } }
  r3dId(p) { const L7 = !!this.g.ctxFlags.l7sub; if (p.id === 'sub') return 'sub'; if (p.id === 'rec' && !L7) return 'rec'; if (p.id === 'samples' && !L7) return smpTap(this.P); return null; }
  r3dState() {
    const S = this.g.save, L7 = !!this.g.ctxFlags.l7sub, rec = this.recT != null;
    const lines = this.g.micLines(); if (L7 && !S.sub4k) lines.push({ hz: 4000, a: 0.9 });
    return { knob: 0, vu: this.g.vu, rec, reels: rec ? 1 : 0, sub: !!S.sub4k, lines, hole: this.g.figures.vacuum || S.sub4k ? [3800, 4300] : null, top: 'LIVE  48k', status: L7 ? (S.sub4k ? '4 kHz SUBTRACT · ON' : '4 kHz SUBTRACT · OFF') : rec ? 'REC  ' + this.recT.toFixed(1) + ' / 10.0 s' : '', samples: L7 ? { label: 'SAMPLES', text: '', count: '' } : smpInfo(this.P, rec ? this.recT : null) };
  }
  hintText() {
    if (this.g.ctxFlags.l7sub) return 'Toggle 4 kHz SUBTRACT to clear the tone.';
    if (this.recT != null) return 'Recording…  ' + this.recT.toFixed(1) + ' / 10 s';
    return 'Tap REC to capture ten seconds, or toggle 4 kHz SUBTRACT.';
  }
}

// ------------------------------------------------------------------------- L7 grille + bolt
class GrilleOv extends Ov {
  open() { this.v = this.g.world.anchors.grilleOpen || 0; }
  draw(c, w, h) { this.btn = []; this.label(c, 'drag the grille open', w / 2, 24, 10, DIM, 'center'); const x0 = 30, x1 = w - 30, y0 = 50, y1 = h - 40; const n = 14; const span = (x1 - x0) * (1 - 0.82 * this.v); c.strokeStyle = 'rgba(150,140,130,0.7)'; c.lineWidth = 2; for (let i = 0; i <= n; i++) { const x = x0 + span * i / n; c.beginPath(); c.moveTo(x, y0); c.lineTo(x + (i % 2 ? 8 : -8), (y0 + y1) / 2); c.lineTo(x, y1); c.stroke(); } this.B('g', x0, y0, x1 - x0, y1 - y0); }
  down(x, y) { if (this.hit(x, y)) { this.drag = { x, v: this.v }; } }
  move(x) { if (!this.drag) return; this.v = clamp(this.drag.v + (this.drag.x - x) / (120 * this.P.scale) * 0.7, 0, 1); this.g.world.setGrille(this.v); if (this.drag.x - x >= 120 * this.P.scale && !this.g.save.f.f_grille_open) { this.g.save.f.f_grille_open = true; this.g.audio.play('grille_open', { pos: [-1.4, 1.2, -20.1], gain: -2, own: true }); this.v = 1; this.g.world.setGrille(1); this.drag = null; setTimeout(() => this.P.close(), 600); } }
  up() { if (this.drag && !this.g.save.f.f_grille_open) { this.v = this.drag.v; } this.drag = null; }
  hintText() {
    if (this.g.save.f.f_grille_open) return 'The grille is open.';
    return 'Drag the grille aside until it opens.';
  }
}
class BoltOv extends Ov {
  open() { this.st = this.g.save.puz.bolt || (this.g.save.puz.bolt = { fails: 0 }); this.v = 0; }
  draw(c, w, h) {
    this.btn = []; this.label(c, this.st.fails >= 3 ? 'hold' : 'slide the bolt', w / 2, 24, 10, DIM, 'center'); const x0 = w * 0.18, x1 = w * 0.82, y = h * 0.45;
    c.fillStyle = '#3a2e26'; c.fillRect(x0 - 20, y - 26, x1 - x0 + 40, 52); c.fillStyle = '#8a6a3a'; const bx = x0 + (x1 - x0) * 0.5 * this.v; c.fillRect(bx, y - 9, (x1 - x0) * 0.5, 18); c.fillStyle = '#6b5434'; c.fillRect(bx + 10, y - 22, 12, 13);
    c.fillStyle = '#20201f'; c.fillRect(x1 - 6, y - 14, 18, 28); this.B('b', x0 - 20, y - 60, x1 - x0 + 40, 120);
  }
  down(x, y) { if (!this.hit(x, y)) return; this.drag = { x, v: this.v, t: performance.now() }; if (this.st.fails >= 3) this.holdT = 0; this.scr = this.g.audio.play('r9_bolt_scrape', { pos: [-1.38, 0.9, -18.3], gain: -6 }); }
  update(dt) { if (this.drag && this.st.fails >= 3) { this.holdT = (this.holdT || 0) + dt; this.v = Math.min(1, this.holdT / 1.2); this._sync(); if (this.v >= 1) this._open(); } }
  move(x) { if (!this.drag || this.st.fails >= 3) return; this.v = clamp(this.drag.v + (x - this.drag.x) / (140 * this.P.scale), 0, 1); this._sync(); if (this.v >= 1 || (x - this.drag.x) >= 140 * this.P.scale) this._open(); }
  _sync() { const bs = this.g.assets.node(this.g.world.anchors.bolt, 'bolt_slider'); if (bs) bs.position.x = -0.075 * this.v; }
  _open() { if (this.done) return; this.done = true; this.drag = null; this.v = 1; this._sync(); if (this.scr) this.scr.stop(0.05); this.g.boltOpen(); setTimeout(() => this.P.close(), 900); }
  up() { if (!this.drag) return; if (!this.done) { if (this.v < 0.6) { this.st.fails++; this.v = 0; this._sync(); } else this._open(); } if (this.scr) this.scr.stop(0.1); this.drag = null; }
  hintText() {
    if (this.done) return 'The bolt is drawn.';
    if (this.st.fails >= 3) return 'Hold the bolt until it gives.';
    return 'Slide the bolt all the way to the latch.';
  }
}

// ------------------------------------------------------------------------- read cards
class ReadOv extends Ov {
  draw(c, w, h) { this.btn = []; const fx = 26, fy = 16, fw = w - 52; const lines = this.lines || []; const fh = Math.min(h - 30, 60 + lines.length * 22); c.save(); c.fillStyle = this.paper ? 'rgba(206,200,190,0.95)' : 'rgba(16,16,19,0.92)'; rr(c, fx, fy, fw, fh, 6); c.fill(); c.restore(); lines.forEach((s, i) => this.label(c, s, fx + fw / 2, fy + 34 + i * 22, i === 0 ? 13 : 11, this.paper ? '#2a2a30' : BONE, 'center')); }
  down() { this.P.close(); }
  hintText() { return 'Tap the card to put it away.'; }
}

// ------------------------------------------------------------------------- manager
const KINDS = { cal: CalOv, surveyor: SurveyorOv, deck: DeckOv, dicta: DictaOv, doc: DocOv, slip: SlipOv, cabinet: CabinetOv, panel: PanelOv, recorder: RecorderOv, grille: GrilleOv, bolt: BoltOv, read: ReadOv };
export class Puzzles {
  constructor(g) {
    this.g = g; this.cur = null; this.dev = null; this.stack = []; this.el = document.getElementById('overlay'); this.body = document.getElementById('ovBody'); this.closeBtn = document.getElementById('ovClose');
    this.cv = document.createElement('canvas'); this.cv.className = 'ov-canvas'; this.body.appendChild(this.cv); this.c = this.cv.getContext('2d'); this.scale = Math.min(window.innerWidth, 500) / 390;
    const pt = (e) => { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    // 3D recorder: taps resolve on the model; a tap off the device (or a downward swipe that starts off a control) closes, like the X
    this.cv.addEventListener('pointerdown', (e) => { e.preventDefault(); try { this.cv.setPointerCapture(e.pointerId); } catch (err) {} const [x, y] = pt(e);
      if (this.r3dOn) { const p = this.dev.pick(x, y); this._g3 = { x, y, id: p ? p.id : null, out: !p }; this.dev.press = p && p.id; if (!p) return; }
      if (this.cur) this.cur.down(x, y, e.pointerId); });
    this.cv.addEventListener('pointermove', (e) => { e.preventDefault(); if (this.r3dOn && (!this._g3 || this._g3.out)) return; if (this.cur) this.cur.move(...pt(e), e.pointerId); });
    const up = (e) => { e.preventDefault(); const [x, y] = pt(e);
      if (this.r3dOn) { const g3 = this._g3; this._g3 = null; this.dev.press = null; if (!g3) return; const dx = x - g3.x, dy = y - g3.y;
        if (g3.out) { if (e.type === 'pointerup' && (Math.hypot(dx, dy) < 14 || (dy > 70 && Math.abs(dx) < dy))) this.back(); return; }
        if (this.cur) this.cur.up(x, y, e.pointerId); if (e.type === 'pointerup' && (g3.id === 'body' || g3.id === 'vu') && dy > 90 && Math.abs(dx) < dy) this.back(); return; }
      if (this.cur) this.cur.up(x, y, e.pointerId); }; this.cv.addEventListener('pointerup', up); this.cv.addEventListener('pointercancel', up);
    // Swallow every pointer/touch/mouse/click on the X so iOS Safari cannot leak a trailing
    // pointerup / synthetic click through to the canvas or a proximity ring underneath.
    const swallow = (e) => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); };
    for (const ev of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click', 'contextmenu']) {
      this.closeBtn.addEventListener(ev, swallow, { passive: false });
    }
    this.closeBtn.addEventListener('pointerdown', (e) => { swallow(e); this.back(); });
    this.closeBtn.addEventListener('click', (e) => { swallow(e); this.back(); }); // keyboard / no-pointer fallback; back() is a no-op if already closed
  }
  get open_() { return !!this.cur; }
  _hideRings() { if (this.g._hideProx) this.g._hideProx(); }
  open(kind, o = {}) {
    if (this.cur) { this.stack.push(this.cur); }
    const ov = new KINDS[kind](this, { kind, ...o }); this.cur = ov; this.el.classList.remove('hidden'); this._size(); ov.open(); this._mode();
    if (o.focus) this.g.focusCam(o.focus); this.g.input.reset(); this.g.inOverlay = true; this._hideRings(); this.g._syncInteractLock && this.g._syncInteractLock(); return ov;
  }
  back() { if (!this.cur) return; this.cur.close(); this.cur = this.stack.pop() || null; if (this.cur) { this._mode(); return; } this._end(); }
  close(soft = false) { while (this.cur) { this.cur.close(); this.cur = this.stack.pop() || null; } this._end(); if (soft) this.g.audio.play('deck_transport_stop', { gain: -10 }); }
  _end() {
    this.el.classList.add('hidden'); this._mode(); this.g.unfocusCam(); this.g.inOverlay = false; this.g.input.reset();
    // iOS fires a ghost mouse/click ~300 ms after a touch on a node that then disappears;
    // keep rings dead and ignore world taps until that window has passed.
    this.g.interactLockUntil = performance.now() + 400; this._hideRings(); this.g._syncInteractLock && this.g._syncInteractLock();
  }
  // FR-88 overlays (cal / surveyor / recorder) use Sculptor's 3D recorder full-frame; ?r3d=0 falls back to the 2D faces
  _mode() {
    const cur = this.cur, g = this.g, off = /[?&]r3d=0/.test(location.search);
    const dev = !cur || off ? null : R3D_KINDS.has(cur.kind) ? g.rec3d : (cur.kind === 'deck' && cur.which === 'NS' && !/[?&]deck3d=0/.test(location.search)) ? g.deck3d : null; // B-40 hero deck: ?deck3d=0 -> flat face
    const want = !!(dev && dev.ensure());
    for (const d of [g.rec3d, g.deck3d]) if (d && d.on && !(want && d === dev)) d.close();
    if (want && dev.ov !== cur) dev.open(cur);
    this.dev = want ? dev : null; this.r3dOn = want; this._g3 = null; this.el.classList.toggle('r3d', want); if (cur) this._size();
  }
  _size() { const r = this.el.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1); this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr); this.c.setTransform(dpr, 0, 0, dpr, 0, 0); }
  update(dt) {
    for (const o of this.stack) if (o.kind === 'deck' || o.kind === 'dicta' || o.kind === 'surveyor') o.update(dt); // background transports keep running
    if (!this.cur) return; this.cur.update(dt); const c = this.c; c.clearRect(0, 0, this.w, this.h);
    if (this.r3dOn && this.cur && this.dev && this.dev.ov === this.cur) { this.dev.update(dt); if (this.cur.draw3d) this.cur.draw3d(c, this.w, this.h); const ht = this.cur.hintText && this.cur.hintText(); if (ht) { c.save(); c.translate(0, -26); this.cur.drawHint(c, this.w, this.h, ht); c.restore(); } return; }
    const gr = c.createLinearGradient(0, 0, 0, this.h); gr.addColorStop(0, 'rgba(5,5,7,0.0)'); gr.addColorStop(0.08, 'rgba(5,5,7,0.55)'); gr.addColorStop(1, 'rgba(5,5,7,0.8)'); c.fillStyle = gr; c.fillRect(0, 0, this.w, this.h);
    this.cur.draw(c, this.w, this.h);
    const ht = this.cur.hintText && this.cur.hintText(); if (ht) this.cur.drawHint(c, this.w, this.h, ht);
  }
}
