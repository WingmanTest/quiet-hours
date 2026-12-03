// §3 controls: left floating thumb stick (creep / walk / hurry past the rim), right swipe-to-look with inertia,
// tap-on-object, three glyph toggles (LIGHT, CROUCH/HIDE, MIC; MIC long-press = REC). Desktop: WASD + drag/click.
import { INPUT } from './config.js';
export class Input {
  constructor(el, hud) {
    this.el = el; this.move = { x: 0, y: 0, mag: 0 }; this.hurry = false; this.look = { yaw: 0, pitch: 0 }; this.taps = []; this.events = []; this.enabled = true;
    this.stick = null; this.lookT = null; this.inertia = { yaw: 0, pitch: 0 }; this.keys = new Set(); this.overlayCapture = null; this.lastActive = performance.now();
    this.stickBase = document.getElementById('stickBase'); this.stickKnob = document.getElementById('stickKnob');
    this.scale = Math.min(window.innerWidth, 500) / INPUT.ref[0];
    const opt = { passive: false };
    el.addEventListener('touchstart', (e) => this._ts(e), opt); el.addEventListener('touchmove', (e) => this._tm(e), opt);
    el.addEventListener('touchend', (e) => this._te(e), opt); el.addEventListener('touchcancel', (e) => this._te(e), opt);
    el.addEventListener('mousedown', (e) => this._md(e)); window.addEventListener('mousemove', (e) => this._mm(e)); window.addEventListener('mouseup', (e) => this._mu(e));
    window.addEventListener('keydown', (e) => { this.keys.add(e.code); if (e.code === 'KeyF' || e.code === 'KeyL') this.events.push('light'); if (e.code === 'KeyC') this.events.push('crouch'); if (e.code === 'KeyM') this.events.push('mic'); if (e.code === 'KeyR') this.events.push('rec'); if (e.code === 'KeyE') this.taps.push({ x: window.innerWidth / 2, y: window.innerHeight / 2, reticle: true }); if (e.code === 'Escape') this.events.push('back'); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    document.addEventListener('gesturestart', (e) => e.preventDefault()); document.addEventListener('dblclick', (e) => e.preventDefault());
    for (const id of ['ui_light', 'ui_crouch', 'ui_mic']) {
      const b = document.getElementById(id); let t0 = 0, lp = null;
      const down = (e) => { e.preventDefault(); e.stopPropagation(); t0 = performance.now(); this.lastActive = t0; if (id === 'ui_mic') lp = setTimeout(() => { lp = null; this.events.push('rec'); }, INPUT.recorderLongPress * 1000); };
      const up = (e) => { e.preventDefault(); e.stopPropagation(); if (id === 'ui_mic') { if (lp) { clearTimeout(lp); lp = null; this.events.push('mic'); } } else this.events.push(id === 'ui_light' ? 'light' : 'crouch'); };
      b.addEventListener('touchstart', down, opt); b.addEventListener('touchend', up, opt); b.addEventListener('mousedown', down); b.addEventListener('mouseup', up);
    }
    this.layoutButtons();
  }
  layoutButtons() {
    const W = window.innerWidth, H = window.innerHeight; const cs = getComputedStyle(document.documentElement); const sab = parseFloat(cs.getPropertyValue('--sab')) || 0, sar = parseFloat(cs.getPropertyValue('--sar')) || 0;
    for (const [id, [dx, dy]] of Object.entries(INPUT.buttons)) { const b = document.getElementById(id); b.style.left = (W - sar + dx * this.scale) + 'px'; b.style.top = (H - sab + dy * this.scale) + 'px'; }
  }
  _isButton(t) { return t && t.closest && t.closest('.glyph'); }
  _ts(e) {
    if (!this.enabled) return; if (this.overlayCapture && this.overlayCapture(e)) return;
    e.preventDefault(); const W = window.innerWidth; this.lastActive = performance.now();
    for (const t of e.changedTouches) {
      if (this._isButton(t.target)) continue;
      if (t.clientX < W * 0.45 && !this.stick && t.clientY > window.innerHeight * 0.3) { this.stick = { id: t.identifier, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, rimT: 0, t0: performance.now() }; this.stickBase.style.left = t.clientX + 'px'; this.stickBase.style.top = t.clientY + 'px'; this.stickBase.classList.add('on'); this._knob(0, 0); }
      else if (!this.lookT) { this.lookT = { id: t.identifier, x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, t0: performance.now(), moved: 0, lt: performance.now() }; this.inertia.yaw = this.inertia.pitch = 0; }
      else this.taps.push({ x: t.clientX, y: t.clientY });
    }
  }
  _tm(e) {
    if (!this.enabled) return; if (this.overlayCapture && this.overlayCapture(e)) return; e.preventDefault();
    for (const t of e.changedTouches) {
      if (this.stick && t.identifier === this.stick.id) { this.stick.x = t.clientX; this.stick.y = t.clientY; }
      else if (this.lookT && t.identifier === this.lookT.id) this._lookMove(t.clientX, t.clientY);
    }
  }
  _te(e) {
    if (this.overlayCapture && this.overlayCapture(e)) return; e.preventDefault();
    for (const t of e.changedTouches) {
      if (this.stick && t.identifier === this.stick.id) { this.stick = null; this.stickBase.classList.remove('on'); }
      else if (this.lookT && t.identifier === this.lookT.id) { const L = this.lookT; const dt = performance.now() - L.t0; if (dt <= INPUT.tap.maxMs * 1.6 && L.moved <= INPUT.tap.maxPx) this.taps.push({ x: L.x0, y: L.y0 }); this.lookT = null; }
    }
  }
  _lookMove(x, y) {
    const L = this.lookT; const dx = x - L.x, dy = y - L.y; const now = performance.now(); const dt = Math.max(1, now - L.lt) / 1000; L.lt = now;
    L.moved = Math.max(L.moved, Math.hypot(x - L.x0, y - L.y0)); L.x = x; L.y = y;
    const v = Math.hypot(dx, dy) / dt; const C = INPUT.look; const acc = 1 + (C.accelMax - 1) * Math.min(1, Math.max(0, (v - C.v0) / (C.v1 - C.v0)));
    const yaw = -dx * C.yaw * acc / this.scale, pitch = -dy * C.pitch * acc / this.scale; this.look.yaw += yaw; this.look.pitch += pitch;
    this.inertia.yaw = Math.max(-C.inertiaCap, Math.min(C.inertiaCap, yaw / dt)); this.inertia.pitch = Math.max(-C.inertiaCap, Math.min(C.inertiaCap, pitch / dt));
  }
  _md(e) { if (!this.enabled || this._isButton(e.target)) return; if (this.overlayCapture && this.overlayCapture(e)) return; this.mouse = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: 0 }; this.lastActive = performance.now(); }
  _mm(e) { if (this.overlayCapture && this.overlayCapture(e)) return; if (!this.mouse) return; const dx = e.clientX - this.mouse.x, dy = e.clientY - this.mouse.y; this.mouse.moved = Math.max(this.mouse.moved, Math.hypot(e.clientX - this.mouse.x0, e.clientY - this.mouse.y0)); this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.look.yaw -= dx * 0.22; this.look.pitch -= dy * 0.2; }
  _mu(e) { if (this.overlayCapture && this.overlayCapture(e)) return; if (!this.mouse) return; if (this.mouse.moved < 6 && performance.now() - this.mouse.t0 < 400) this.taps.push({ x: e.clientX, y: e.clientY }); this.mouse = null; }
  _knob(dx, dy) { this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`; }
  update(dt) {
    const S = INPUT.stick, R = S.radius * this.scale; let mx = 0, my = 0, mag = 0, hurry = false;
    if (this.stick) {
      let dx = this.stick.x - this.stick.x0, dy = this.stick.y - this.stick.y0; let d = Math.hypot(dx, dy);
      if (d > R * S.hurry.rim) { this.stick.rimT += dt; // floating base follows the thumb past the rim
        const k = (d - R * S.hurry.rim) / d; this.stick.x0 += dx * k * Math.min(1, dt * S.follow * 4); this.stick.y0 += dy * k * Math.min(1, dt * S.follow * 4); this.stickBase.style.left = this.stick.x0 + 'px'; this.stickBase.style.top = this.stick.y0 + 'px'; }
      else this.stick.rimT = Math.max(0, this.stick.rimT - dt * 2);
      hurry = this.stick.rimT >= S.hurry.hold;
      const n = Math.min(1, d / R); mag = n < S.deadzone ? 0 : n; if (d > 0) { mx = dx / d; my = dy / d; }
      const kd = Math.min(d, R); this._knob(mx * kd, my * kd);
    }
    // keyboard
    const k = this.keys; const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0), ky = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    if (kx || ky) { const d = Math.hypot(kx, ky); mx = kx / d; my = ky / d; mag = k.has('AltLeft') ? 0.4 : 1; hurry = k.has('ShiftLeft') || k.has('ShiftRight'); }
    if (k.has('KeyQ')) this.look.yaw += 90 * dt; if (k.has('KeyZ')) this.look.yaw -= 90 * dt;
    this.move.x = mx; this.move.y = my; this.move.mag = mag; this.hurry = hurry && mag > 0;
    if (!this.lookT && (Math.abs(this.inertia.yaw) > 0.5 || Math.abs(this.inertia.pitch) > 0.5)) { const f = Math.exp(-dt / INPUT.look.inertiaTau); this.look.yaw += this.inertia.yaw * dt; this.look.pitch += this.inertia.pitch * dt; this.inertia.yaw *= f; this.inertia.pitch *= f; }
    if (mag > 0 || this.lookT) this.lastActive = performance.now();
  }
  takeLook() { const l = { yaw: this.look.yaw, pitch: this.look.pitch }; this.look.yaw = 0; this.look.pitch = 0; return l; }
  speedFromStick(mag) { const c = INPUT.stick.curve; if (mag < c[0][0]) return 0; if (mag >= c[2][0]) return c[2][1]; for (let i = 0; i < c.length - 1; i++) if (mag <= c[i + 1][0]) { const t = (mag - c[i][0]) / (c[i + 1][0] - c[i][0]); return c[i][1] + t * (c[i + 1][1] - c[i][1]); } return c[2][1]; }
  reset() { this.stick = null; this.lookT = null; this.stickBase.classList.remove('on'); this.move.mag = 0; this.taps.length = 0; this.inertia.yaw = this.inertia.pitch = 0; this.look.yaw = this.look.pitch = 0; }
}
