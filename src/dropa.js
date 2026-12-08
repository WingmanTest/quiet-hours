// Drop A integration coordinator (audio/INTEGRATION_README.md, Drop A section): room reverb, per-surface footsteps,
// ambience layers + one-shot scheduler, story-busy hook. Created lazily from game._systems; never throws into the game loop.
import { StoryBusy } from './storybusy.js';
import { RoomReverb } from './reverb.js';
import { FootSurface } from './footsurface.js';
import { AmbienceLayers, STAIR_WINDOW } from './ambience.js';
import { BuzzLink } from './buzzlink.js'; // Drop B1 fixture buzz
import { QHDucker } from './mixb2.js'; // Drop B2 ducking

export class DropA {
  constructor(game) {
    this.g = game; this.busy = new StoryBusy(game); this.reverb = new RoomReverb(game.audio); this.feet = new FootSurface(game);
    this.amb = new AmbienceLayers(game, this.reverb, this.busy);
    this.buzz = new BuzzLink(game);
    this.busy.install(); this.ducker = new QHDucker(game.audio, this.busy); this.errors = 0;
  }
  roomId() {
    const pl = this.g.player; let r = null;
    try { r = this.g.grid.roomAt(pl.pos.x, pl.pos.y); } catch (e) {}
    return r || this.g.room || null;
  }
  update(dt) {
    const A = this.g.audio; if (!A.ctx || !A.M || !A.M.spaces) return;
    try {
      this.reverb.build();
      if (this.g.mode === 'play' || this.g.mode === 'catch') this.reverb.setRoom(this.roomId(), this.g.runT);
      this.amb.update(dt);
      this._memT = (this._memT || 0) + dt; if (this._memT > 1) { this._memT = 0; this.feet.manage(this.g.runT); }
      this.buzz.update(dt);
      this.busy.sample(); this.ducker.update();
    } catch (e) { this.errors++; if (this.errors < 3) console.warn('dropA', e && e.message); }
  }
  state() {
    return { room: this.roomId(), reverb: this.reverb.state(), ambience: this.amb.state(),
      footstep: { surface: this.feet.surfaceAt(this.g.player.pos.x, this.g.player.pos.y), steps: this.feet.stepLog.slice(-10), layers: this.feet.layerLog.slice(-10), residentSurfaces: [...(this.feet.want || [])] },
      busy: { busy: this.busy.reasons.length > 0, reasons: this.busy.reasons.slice(), sinceBusy: +this.busy.sinceBusy().toFixed(2) },
      stairWindow: STAIR_WINDOW, buzz: this.buzz.stats(), decoded: this.g.audio.decoded, decodeErrors: this.g.audio.decodeErrors, errors: this.errors };
  }
}
export function dropAFor(game) {
  if (!game.dropA) { try { game.dropA = new DropA(game); } catch (e) { console.warn('dropA init', e && e.message); game.dropA = { update() {}, feet: null, failed: true }; } }
  return game.dropA;
}
