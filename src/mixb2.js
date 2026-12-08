// Drop B2 final mix (audio/INTEGRATION_README.md "Drop B2", manifest 1.3.0-final, mix block). Constants + the StoryBusy-driven ducker.
// Graph wiring lives in audio.js _graph() / reverb.js build(); cue trims (manifest.mix.cue_gain_db) are applied in Audio.play().
export const QH_DB = (d) => Math.pow(10, d / 20);
export const QH_BUS_GAIN_DB = { vo: 1, tapes: 0, sfx_3d: 0, footsteps: -3, ambience_beds: -3, layers: -3, distant: 6, buzz: 0, reverb_send: 0, music: 0, dread_drone: 0, vacuum_content: 0, tinnitus: 0, splice_echo: 0, ui: 0, cine: 0 };
export const QH_MASTER_B2 = { post_trim_db: -2.0 }; // masterOut between the safety compressor and the destination (speaker 0 / headphones -2: profile not wired, speaker assumed)
export const QH_DUCKING = {
  priority: ['tape', 'vo', 'beat'], attack_tc_sec: 0.06, hold_sec: 0.30, release_tc_sec: 0.30,
  beat: ['attendant_tell', 'catch', 'scripted_camera', 'ending'], // 'vo'/'vo_line' -> vo; 'recording' and 'tape*' -> tape; 'vacuum' is NOT a trigger (the gates already mute)
  depth_db: {
    vo:   { ambience_beds: -3, layers: -6, distant: -24, buzz: -6, music: -4, reverb_send: -3, footsteps: -8, sfx_3d: -3 },
    tape: { ambience_beds: -4, layers: -8, distant: -24, buzz: -8, music: -6, reverb_send: -4, footsteps: -6, sfx_3d: -3 },
    beat: { ambience_beds: -2, layers: -4, distant: -12, buzz: -3, music: -3, reverb_send: -2, footsteps: 0, sfx_3d: 0 },
  },
};
export class QHDucker {
  constructor(A, sb) { this.A = A; this.sb = sb; this.holdUntil = { tape: -1e9, vo: -1e9, beat: -1e9 }; this.last = {}; this.trig = null; }
  triggerOf(reasons) {
    const act = new Set();
    for (const r of reasons) {
      if (r === 'vo' || r === 'vo_line') act.add('vo');
      else if (r === 'recording' || r.startsWith('tape')) act.add('tape');
      else if (QH_DUCKING.beat.includes(r)) act.add('beat');
    }
    return act;
  }
  update() { // once per frame, after StoryBusy.sample()
    const A = this.A; if (!A.ctx || !A.duck) return;
    const t = A.ctx.currentTime, act = this.triggerOf(this.sb.reasons || []);
    for (const k of act) this.holdUntil[k] = t + QH_DUCKING.hold_sec;
    const trig = QH_DUCKING.priority.find((k) => act.has(k) || t < this.holdUntil[k]) || null; this.trig = trig;
    const depth = trig ? QH_DUCKING.depth_db[trig] : {};
    for (const [name, node] of Object.entries(A.duck)) {
      const db = depth[name] || 0; if (this.last[name] === db) continue;
      const down = db < (this.last[name] ?? 0);
      node.gain.setTargetAtTime(QH_DB(db), t, down ? QH_DUCKING.attack_tc_sec : QH_DUCKING.release_tc_sec); this.last[name] = db;
    }
  }
}
