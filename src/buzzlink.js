// Drop B1 fixture buzz wiring (audio/INTEGRATION_README.md §H). The synthesis lives in the audio team's
// ../audio/fixture_buzz.js (served as ./audio/fixture_buzz.js); this file only creates it, links it to the lighting
// per-fixture hook (lighting.onFixtureIntensity, guarded if the lighting job hasn't landed it) and drives it per frame.
export class BuzzLink {
  constructor(game) {
    this.g = game; this.buzz = null; this.link = null; this.state = 'idle'; this.errors = 0; this._fwd = null;
  }
  start() {
    if (this.state !== 'idle') return; const A = this.g.audio;
    if (!A.ctx || !A.bus || !A.bus.ambience) return;
    this.state = 'loading';
    import('../audio/fixture_buzz.js').then((mod) => {
      try {
        const buzz = mod.createFixtureBuzz(A.ctx, A.bus.buzz || A.bus.ambience, { maxVoices: 5 });
        const L = this.g.lighting;
        // don't clobber another listener if one was installed meanwhile
        const link = L && L.onFixtureIntensity ? { ok: false, via: 'busy' } : mod.attachToLighting(L, buzz);
        this.buzz = buzz; this.link = link; this.state = link && link.ok ? 'ok' : 'no_hook';
        // no pre-registration here: the adapter registers each fixture on its first lighting callback, carrying the
        // lighting tone name (so 'cage' -> warm bulb). Pre-registering would drop that tone.
        window.addEventListener('pagehide', () => this.dispose(), { once: true });
      } catch (e) { this.state = 'failed'; console.warn('fixture buzz', e && e.message); }
    }).catch((e) => { this.state = 'failed'; console.warn('fixture buzz import', e && e.message); });
  }
  update(dt) {
    if (this.state === 'idle') this.start();
    const b = this.buzz; if (!b) return;
    try {
      const cam = this.g.camera;
      const f = cam.getWorldDirection(this._fwd || (this._fwd = cam.position.clone()));
      b.setListener(cam.position, f);
      if (this.link && this.link.via === 'manual' && this.link.cb) { // fallback when lighting has no hook
        const L = this.g.lighting, fx = this.g.world && this.g.world.fixtures;
        if (Array.isArray(fx) && L && L.fixtureLevel) for (const x of fx) this.link.cb(x.fixtureId || x.id, Math.max(0, Math.min(1, L.fixtureLevel(x, L.t) * (x.iMul ?? 1))), x.pos, x.tone);
      }
      b.update(dt);
    } catch (e) { this.errors++; if (this.errors < 3) console.warn('fixture buzz update', e && e.message); }
  }
  dispose() {
    const L = this.g.lighting;
    if (this.link && this.link.cb && L && L.onFixtureIntensity === this.link.cb) L.onFixtureIntensity = null;
    if (this.buzz) { try { this.buzz.dispose(); } catch (e) {} }
    this.buzz = null; this.state = 'disposed';
  }
  stats() {
    let s = null; try { s = this.buzz && this.buzz.getStats ? this.buzz.getStats() : null; } catch (e) {}
    const types = {}; if (this.buzz && this.buzz.fixtures) for (const [id, f] of this.buzz.fixtures) types[id] = f.type || f.kind || null;
    return { state: this.state, via: this.link && this.link.via, stats: s, fixtureTypes: types, errors: this.errors };
  }
}
