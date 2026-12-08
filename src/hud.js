// Zero-chrome HUD: reticle dot, three near-invisible glyphs, VU needle (mic raised), thin subtitles, overlay host.
import { fps } from './fpsmeter.js'; // DEV FPS (temporary, remove before release)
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
    // proximity buttons: pooled round clear buttons projected over usable props (door handles etc.); shown only when in reach
    this.prox = []; this.onProx = null; this._pt = 0;
    for (let i = 0; i < 4; i++) {
      const b = document.createElement('div'); b.className = 'prox'; b.setAttribute('role', 'button'); b.innerHTML = '<i></i>'; this.el.appendChild(b);
      const down = (e) => { e.preventDefault(); e.stopPropagation(); const t = performance.now(); if (b._last === 'down') return; b._t = t; b._last = 'down'; b.classList.add('press'); this.onProx && this.onProx(i, 'down'); };
      const up = (e) => { e.preventDefault(); e.stopPropagation(); if (b._last !== 'down') return; b._last = 'up'; b.classList.remove('press'); this.onProx && this.onProx(i, 'up'); };
      b.addEventListener('pointerdown', down); b.addEventListener('touchstart', down, { passive: false });
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('touchend', up, { passive: false }); b.addEventListener('touchcancel', up, { passive: false });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      this.prox.push({ el: b, on: false, x: -999, y: -999, a: 0 });
    }
    // A ring press opens a device overlay, which hides the rings (pointer-events: none); the finger's pointerup then lands on the
    // overlay, so the ring never saw its 'up' and stayed '_last = down'. The next press on that ring was swallowed as a duplicate
    // (Loop 2 "try the other deck": the deck ring did nothing after closing the deck once). End any open press on a release anywhere.
    const releaseAll = () => { for (let i = 0; i < this.prox.length; i++) { const b = this.prox[i].el; if (b._last !== 'down') continue; b._last = 'up'; b.classList.remove('press'); this.onProx && this.onProx(i, 'up'); } };
    for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) window.addEventListener(ev, releaseAll, { passive: true });
    // field log: top-left menu button + objective toast + frosted drawer (all swallow their own pointer/touch events: they never look/move)
    this.menuBtn = document.getElementById('ui_menu'); this.objEl = document.getElementById('objective'); this.logEl = document.getElementById('fieldlog');
    this.onMenu = null; this._logAt = 0;
    const swallow = (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
    for (const ev of ['pointerdown', 'touchstart', 'touchmove', 'mousedown']) this.menuBtn.addEventListener(ev, swallow, { passive: false });
    this.menuBtn.addEventListener('pointerup', (e) => { swallow(e); this.onMenu && this.onMenu(true); });
    this.menuBtn.addEventListener('click', swallow);
    for (const ev of ['pointermove', 'pointerup', 'touchend', 'mousedown', 'mouseup', 'click', 'contextmenu']) this.logEl.addEventListener(ev, (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
    // the card scrolls on short viewports (Safari toolbars up), so a drag inside an overflowing card keeps its native scroll
    const cardScroll = (e) => { const card = this.logEl.querySelector('.fl-card'); return !!(card && card.contains(e.target) && card.scrollHeight > card.clientHeight + 1); };
    this.logEl.addEventListener('touchstart', (e) => { e.stopPropagation(); if (cardScroll(e)) return; if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.logEl.addEventListener('touchmove', (e) => { e.stopPropagation(); if (cardScroll(e)) return; if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.logEl.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); if (e.target === this.logEl && performance.now() - this._logAt > 350) this.onMenu && this.onMenu(false); }, { passive: false });
    const rs = document.getElementById('flResume');
    rs.addEventListener('pointerup', (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); if (performance.now() - this._logAt > 350) this.onMenu && this.onMenu(false); }, { passive: false });
    this.confirmEl = document.getElementById('flConfirm');
    this.onNewGame = null;
    const bindBtn = (el, fn) => {
      if (!el) return;
      for (const ev of ['pointerdown', 'touchstart', 'mousedown', 'click', 'touchend']) el.addEventListener(ev, swallow, { passive: false });
      el.addEventListener('pointerup', (e) => { swallow(e); if (performance.now() - this._logAt > 350) fn(e); }, { passive: false });
    };
    bindBtn(document.getElementById('flNew'), () => this.showNewGameConfirm(true));
    bindBtn(document.getElementById('flCancel'), () => this.showNewGameConfirm(false));
    bindBtn(document.getElementById('flRestart'), () => this.onNewGame && this.onNewGame());
    // DEV (temporary, remove before release): loop-jump buttons 1..8
    this.onDevLoop = null; const devRow = document.getElementById('flDevLoops');
    if (devRow) for (let n = 1; n <= 8; n++) { const b = document.createElement('button'); b.type = 'button'; b.textContent = String(n); b.dataset.loop = String(n); bindBtn(b, () => this.onDevLoop && this.onDevLoop(n)); devRow.appendChild(b); }
    // DEV FPS (temporary, remove before release): on/off toggle for the FPS counter, same 30 px style, end of the dev row
    if (devRow) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'FPS'; b.className = 'fl-dev-fps'; b.setAttribute('aria-label', 'FPS counter'); const sync = () => { b.classList.toggle('on', fps.on); b.setAttribute('aria-pressed', fps.on ? 'true' : 'false'); }; bindBtn(b, () => { fps.toggle(); sync(); }); sync(); devRow.appendChild(b); }
    this.objEl.addEventListener('animationend', () => this.objEl.classList.remove('show'));
    this.overlay = document.getElementById('overlay'); this.ovBody = document.getElementById('ovBody'); this.ovClose = document.getElementById('ovClose'); this.vuVal = -20; this.lastInput = performance.now();
  }
  // slot i: place at (x,y) css px with opacity a (0 hides + disables hit-testing); p = hold progress 0..1 (or -1)
  setProx(i, x, y, a, p = -1) {
    const o = this.prox[i], el = o.el; const on = a > 0.02;
    if (on) { el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; el.style.opacity = a.toFixed(2); }
    else if (o.on) el.style.opacity = '0';
    if (on !== o.on) { el.classList.toggle('on', on); o.on = on; if (!on) el.classList.remove('press'); }
    el.classList.toggle('live', on && a > 0.55); el.style.setProperty('--p', p >= 0 ? (p * 360).toFixed(0) + 'deg' : '0deg'); el.classList.toggle('hold', p >= 0);
  }
  show(on) { this.el.classList.toggle('hidden', !on); }
  // objective line: fade in -> hold ~4.5 s -> fade out (pure CSS animation, restarted here); thin label + hairline + directive
  showObjective(text) { const o = this.objEl; o.querySelector('.ob-text').textContent = text; o.classList.remove('show'); void o.offsetWidth; o.classList.add('show'); }
  hideObjective() { this.objEl.classList.remove('show'); }
  get objectiveShowing() { return this.objEl.classList.contains('show'); }
  showNewGameConfirm(on) { if (this.confirmEl) this.confirmEl.classList.toggle('hidden', !on); }
  openLog(objective, finds) {
    document.getElementById('flObj').textContent = objective;
    const ul = document.getElementById('flFind'); ul.textContent = '';
    if (!finds.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = 'Nothing yet.'; ul.appendChild(li); }
    for (const f of finds) { const li = document.createElement('li'); if (f.note) li.className = 'note'; li.textContent = f.text; ul.appendChild(li); }
    ul.scrollTop = 0; this.showNewGameConfirm(false); this._logAt = performance.now(); this.logEl.classList.remove('hidden'); this.hideObjective();
  }
  closeLog() { this.showNewGameConfirm(false); this.logEl.classList.add('hidden'); }
  get logOpen() { return !this.logEl.classList.contains('hidden'); }
  setMenuVisible(on) { this.menuBtn.classList.toggle('off', !on); }
  setGlyph(k, active) { this.btn[k].classList.toggle('active', !!active); }
  setHot(h) { this.ret.classList.toggle('hot', !!h); }
  reticle(on) { this.ret.style.opacity = on ? 1 : 0; }
  setVu(on, vu) { this.vu.classList.toggle('on', !!on); const v = Math.max(-20, Math.min(3, vu)); const k = (v + 20) / 23; this.needle.style.transform = `rotate(${(-48 + 96 * k).toFixed(1)}deg)`; }
  update(lastActive) {
    const idle = performance.now() - lastActive > INPUT.glyphOpacity.fadeAfter * 1000;
    for (const b of Object.values(this.btn)) b.classList.toggle('fade', idle && !b.classList.contains('active'));
    this.menuBtn.classList.toggle('fade', idle);
    this.subs.update();
  }
}
