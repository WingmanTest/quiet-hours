// Drop A story-busy / vacuum hook (audio/INTEGRATION_README.md Drop A §D/§F.4).
// The ambience one-shot scheduler must stay quiet during [VACUUM] and within 6 s of a VO line, a tape / recording,
// an Attendant tell or a scripted story beat. Everything is polled from existing state (no edits to the VO, tape,
// beats or puzzle code, which other workers own): audio.voices handles are tagged by wrapping audio.play once.
const TELL_RE = /^(knock_wall|pa_chime|pa_quiet_hours|attendant_|nurse_flicker_out|keyring_jingle)/;

export class StoryBusy {
  constructor(game) {
    this.g = game; this.lastBusyT = -1e9; this.reasons = []; this.installed = false;
    this.tagged = new Set();
  }
  // tag handles with the bus they were routed to (so tapes can be recognised) — idempotent, chains with other wrappers
  install() {
    const A = this.g.audio; if (this.installed || !A || typeof A.play !== 'function') return;
    this.installed = true; const orig = A.play;
    const sb = this;
    A.play = function (id, opts = {}) {
      const h = orig.call(this, id, opts);
      if (h) { try { h.qhBus = opts.bus || (A.cue(id) || {}).bus || 'sfx_3d'; } catch (e) {} }
      return h;
    };
    sb._origPlay = orig;
  }
  _alive(h) { return !!h && !h.ended && !h.stopped; }
  // returns { busy, reasons, vacuum }
  sample() {
    const g = this.g, A = g.audio, r = [];
    if (A.voActive && A.voActive()) r.push('vo');
    if (g.voCur) r.push('vo_line');
    if (g.decks) for (const k of Object.keys(g.decks)) if (g.decks[k] && g.decks[k].playing) { r.push('tape_' + k); break; }
    if (this._alive(g.t08)) r.push('tape_T08');
    const P = g.puzzles; if (P) {
      const ovs = [P.cur, ...(P.stack || [])];
      for (const o of ovs) { if (!o) continue; if (o.playing || (o.deck && o.deck.playing) || o.recT != null || this._alive(o.note) || this._alive(o.h)) { r.push('recording'); break; } }
    }
    if (g.ctxFlags && g.ctxFlags.t01Playing) r.push('tape_T01');
    for (const h of A.voices || []) {
      if (h.ended || h.stopped) continue;
      if (h.qhBus === 'tapes' || h.tapeVoice) { r.push('tape'); break; }
    }
    for (const h of A.voices || []) {
      if (h.ended || h.stopped) continue;
      if (TELL_RE.test(h.id || '')) { r.push('attendant_tell'); break; }
    }
    if (g.mode === 'catch') r.push('catch');
    if (g.glide || g.player && g.player.override) r.push('scripted_camera');
    if (g.ending) r.push('ending');
    const vacuum = (A.vacuum || 0) > 0.05 || g.runT < (g.vacUntil || 0);
    const now = g.runT;
    if (r.length) this.lastBusyT = now; // the 6 s tail counts story items only ...
    if (vacuum) r.push('vacuum'); // ... [VACUUM] blocks while active, no tail
    this.reasons = r;
    return { busy: r.length > 0, reasons: r, vacuum };
  }
  // busy now, or within `sec` seconds after the last busy moment
  isBusy(sec = 6) { const s = this.sample(); return s.busy || (this.g.runT - this.lastBusyT) < sec; }
  sinceBusy() { return this.g.runT - this.lastBusyT; }
}
