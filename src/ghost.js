// escalation v2 §4.4: the Loop 4 translucent nurse. Not an Attendant (no AI, no collider, no perception) and not a figure
// (she is lit, and she is a nurse). One scripted apparition at the far end (the old fig_bg_corrB_4_3 mark), facing south:
// pager chirp -> FX3 blinks off 0.25 s -> she is there -> seen (in frustum + unoccluded + centre 30 % for 0.4 s, beam 0.6 s, or within 10 m;
// no 120 s timeout any more: an unseen nurse never flickers out and Tessa never comments) ->
// three pulses over 0.5 s, one receding clog -> gone for good (f_L4_nurse_seen, saved). She never moves and never chases.
import * as THREE from 'three';
import { applyGrime } from './grime.js';
const POS = new THREE.Vector3(0.0, 0, -32.5);
const NEAR_M = 10; // proximity sighting radius (escalation v2 §4.4 "within 10 m")
export class Ghost {
  constructor(g) { this.g = g; this.mesh = null; this.st = 'off'; this.t = 0; this._v = new THREE.Vector3(); }
  _build() {
    if (this.mesh) return this.mesh;
    const m = this.g.assets.inst('attendant_03_keys', { skinned: true }); const mats = new Map();
    m.traverse((o) => {
      if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false;
      const src = o.material; if (!mats.has(src)) {
        const gk = src.userData.grimeKind; const mm = src.clone(); mm.transparent = true; mm.opacity = 0.35; mm.depthWrite = false; mm.envMapIntensity = 0.2;
        mm.color = (mm.color || new THREE.Color()).clone().lerp(new THREE.Color('#8f96a6'), 0.55); mm.emissive = new THREE.Color('#6f7686'); mm.emissiveIntensity = 0.16;
        mm.onBeforeCompile = (sh) => { // faint Fresnel edge so she reads as a silhouette with a rim, not a glow
          sh.uniforms.uGhostA = { value: 1 }; mm.userData.sh = sh;
          if (gk != null) applyGrime(sh, gk, 0.7); // the same filthy uniform, faintly
          sh.fragmentShader = sh.fragmentShader.replace('uniform float opacity;', 'uniform float opacity;\nuniform float uGhostA;')
            .replace('#include <opaque_fragment>', `float fr = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.2);
outgoingLight += vec3(0.42, 0.45, 0.52) * fr * 0.85; diffuseColor.a *= (0.55 + 0.9 * fr) * uGhostA;
#include <opaque_fragment>`);
        };
        mm.customProgramCacheKey = () => 'qh_ghost' + gk; mats.set(src, mm);
      }
      o.material = mats.get(src);
    });
    m.userData.ghostMats = [...mats.values()];
    const clips = m.userData.clips || []; const idle = clips.find((c) => c.name === 'idle_twitch') || clips[0];
    if (idle) { const mx = new THREE.AnimationMixer(m); const a = mx.clipAction(idle); a.play(); mx.setTime(0.2); a.paused = true; m.userData.mixer = mx; } // a held pose: no walk, no head tick, no turn
    const keys = this.g.assets.node(m, 'prop_keys'); if (keys) keys.visible = true;
    m.visible = false; m.position.set(0, -100, 0); this.g.scene.add(m); this.mesh = m; return m;
  }
  get seenFlag() { return !!this.g.save.f.f_L4_nurse_seen; }
  enterLoop(n) {
    this.st = 'off'; this.t = 0; this.seenT = 0; this.beamT = 0; if (this.mesh) { this.mesh.visible = false; this.mesh.position.set(0, -100, 0); }
    this.g.lighting.overrides.fixForce[3] = null;
    this.active = n === 4 && !!(this.g.LOOPS[4] && this.g.LOOPS[4].ghost) && !this.seenFlag;
    if (this.active) this._build();
  }
  _show(on, alpha = 1) {
    const m = this.mesh; if (!m) return; m.visible = on;
    if (on) { m.position.set(POS.x, this.g.grid.floorAt(POS.x, POS.z), POS.z); m.rotation.set(0, 0, 0); m.updateMatrixWorld(true); }
    else m.position.set(0, -100, 0);
    for (const mm of m.userData.ghostMats || []) { mm.opacity = 0.35 * alpha; if (mm.userData.sh) mm.userData.sh.uniforms.uGhostA.value = alpha; }
  }
  // is she seen this frame? A real sighting = inside the camera frustum, not hidden by walls / doors (grid LOS raycast), the torso near
  // screen centre (central 30 %), held for 0.4 s; OR the flashlight beam on her (also unoccluded, on screen) for 0.6 s; OR the player
  // within NEAR_M of her. No timer can count as a sighting.
  _seen(dt) {
    const g = this.g, cam = g.camera; const c = cam.position; const d = Math.hypot(c.x - POS.x, c.z - POS.z);
    if (d < NEAR_M) return 'near';
    cam.updateMatrixWorld(); // the camera transform was set by player.update this frame; refresh before projecting
    const p = this._v.set(POS.x, 1.15, POS.z); const los = g.grid.los(c.x, c.y, c.z, p.x, p.y, p.z, 'shape');
    const ndc = p.clone().project(cam); const onScreen = ndc.z > -1 && ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
    const centred = onScreen && Math.abs(ndc.x) <= 0.30 && Math.abs(ndc.y) <= 0.30;
    if (los && centred) this.seenT += dt; else this.seenT = Math.max(0, this.seenT - dt * 0.5);
    if (los && onScreen && g.lighting.flashOn && g.lighting.flashLinger(p) > 0) this.beamT += dt; else this.beamT = Math.max(0, this.beamT - dt * 0.5);
    if (this.seenT >= 0.4) return 'look'; if (this.beamT >= 0.6) return 'beam';
    return null;
  }
  update(dt) {
    if (!this.active) return; const g = this.g, pl = g.player, O = g.lighting.overrides; this.t += dt;
    if (g.mode !== 'play') return;
    switch (this.st) {
      case 'off': // the player is past 4 m from V1 and into the wing
        if (g.entered && pl.pos.y < -4) { this.st = 'pager'; this.t = 0; g.audio.play(g.audio.fromPool('attendant_pager'), { pos: [POS.x, 1.5, POS.z], gain: -12, occluded: true }); }
        break;
      case 'pager': if (this.t >= 2.0) { this.st = 'blink'; this.t = 0; O.fixForce[3] = 0; } break;
      case 'blink': if (this.t >= 0.25) { this.st = 'there'; this.t = 0; this.seenT = 0; this.beamT = 0; this._show(true); O.fixForce[3] = 0.22; this.appearT = g.runT; } break; // FX3 comes back low: she is backlit by the exit pane
      case 'there': {
        const why = this._seen(dt);
        if (why) { this.why = why; this.st = 'out'; this.t = 0; // only a real sighting (look / beam / near) makes her flicker out: she waits, however long, until then
          g.audio.play('nurse_flicker_out', { pos: [POS.x, 2.6, POS.z], gain: -6 });
          for (let k = 0; k < 3; k++) g.after(0.55 + k * 0.9, () => g.audio.play(g.audio.fromPool('attendant_clog'), { pos: [POS.x + 0.2 * k, 0.1, POS.z - 1.0 - 1.4 * k], gain: -10 - 6 * k, occluded: true })); }
        break;
      }
      case 'out': { // three pulses over 0.5 s, FX3 stuttering with her
        const on = this.t < 0.5 && Math.floor(this.t / 0.0834) % 2 === 1; this._show(on || this.t < 0.0834); O.fixForce[3] = this.t < 0.5 ? (on ? 0.0 : 0.3) : null;
        if (this.t >= 0.55) { this._show(false); O.fixForce[3] = null; this.st = 'gone'; this.active = false; g.save.f.f_L4_nurse_seen = true; g.save.f.f_L4_nurse_how = this.why; g.onGhostGone && g.onGhostGone(this.why); g.persist(); }
        break;
      }
    }
    if (this.mesh && this.mesh.visible && this.mesh.userData.mixer) this.mesh.userData.mixer.update(0);
  }
  get visible() { return !!(this.mesh && this.mesh.visible); }
  get state() { return this.st; }
}
