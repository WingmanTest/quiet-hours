// Epilogue credits, then the post-credits Archive (sighting bookmarks, glass, tableau) and a replay prompt.
export class Replay {
  constructor(game) {
    this.g = game; this.t = 0; this.phase = 'credits'; this.i = 0;
    this.el = document.getElementById('credits'); this.body = document.getElementById('credBody');
    this.lines = [
      'QUIET HOURS',
      '',
      'A game about listening',
      '',
      'Tess Lind  ·  19 November 1988',
      'Observation Nine  ·  Vane Institute',
      '',
      'Best with headphones',
    ];
    this.body.innerHTML = this.lines.map((l) => (l ? `<div>${l}</div>` : '<div style="height:18px"></div>')).join('');
    this.el.classList.remove('hidden'); this.body.style.opacity = '0';
    requestAnimationFrame(() => { this.body.style.opacity = '1'; });
    this.g.audio.play('title_theme', { bus: 'music', gain: -8 });
  }
  update(dt) {
    this.t += dt;
    if (this.phase === 'credits') {
      if (this.t > 10) this.body.style.opacity = '0';
      if (this.t > 12) this._archive();
    } else if (this.phase === 'archive') {
      this._tickArchive(dt);
    } else if (this.phase === 'done') {
      if (this.t > 2 && !this.prompted) { this.prompted = true; this._again(); }
    }
  }
  _archive() {
    this.phase = 'archive'; this.t = 0; this.i = 0;
    const shots = (this.g.save.sightings || []).slice();
    this.shots = shots; this.body.style.opacity = '1';
    if (!shots.length) {
      this.body.innerHTML = '<div>ARCHIVE</div><div style="height:16px"></div><div>No figures logged this run.</div><div style="margin-top:28px;letter-spacing:.2em;opacity:.5">she was there the whole time</div>';
      this.phase = 'done'; this.t = 0; return;
    }
    this.body.innerHTML = '<div>ARCHIVE</div>';
    this._showShot(0);
  }
  _showShot(i) {
    const s = this.shots[i]; if (!s) { this.phase = 'done'; this.t = 0; return; }
    // tableau: put the camera on the bookmark and freeze a figure at the mark
    try {
      if (s.cam) { this.g.camera.position.set(s.cam[0], s.cam[1], s.cam[2]); if (s.yaw != null) this.g.camera.rotation.set((s.pitch || 0), s.yaw, 0); }
      if (s.id) this.g.figures.placeStatic(s.id, true);
    } catch (e) {}
    this.body.innerHTML = `<div>ARCHIVE</div><div style="height:10px"></div><div>Loop ${s.loop || '?'}  ·  ${s.id || 'figure'}</div><div style="margin-top:12px;opacity:.55">${s.looked_at ? 'looked at' : (s.peripheral ? 'peripheral' : 'logged')}</div>`;
    this.shotT = 0; this.i = i;
  }
  _tickArchive(dt) {
    this.shotT = (this.shotT || 0) + dt;
    if (this.shotT > 3.2) {
      if (this.shots[this.i] && this.shots[this.i].id) this.g.figures.placeStatic(this.shots[this.i].id, false);
      this._showShot(this.i + 1);
    }
  }
  _again() {
    this.el.classList.add('hidden');
    if (window.__showResumeTitle) window.__showResumeTitle();
    else {
      const t = document.getElementById('title'); const choices = document.getElementById('tChoices'); const tap = document.getElementById('tTap');
      t.classList.remove('hidden', 'out'); if (tap) tap.classList.add('hidden'); if (choices) choices.classList.remove('hidden');
    }
  }
}
