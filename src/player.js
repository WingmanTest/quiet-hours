// Tessa: capsule movement on the level grid, eye height/crouch, footsteps -> noise events + own foley (splice source).
import * as THREE from 'three';
import { PLAYER, INPUT, NZ } from './config.js';
const D2R = Math.PI / 180;
export class Player {
  constructor(game) {
    this.g = game; this.pos = new THREE.Vector2(0, 1.9); this.yaw = 0; this.pitch = 0; this.vel = new THREE.Vector2(); this.speed = 0;
    this.crouch = false; this.mic = false; this.eye = PLAYER.eye; this.eyeT = PLAYER.eye; this.floorY = 0; this.stepAcc = 0; this.bob = 0;
    this.locked = false; this.lookMul = 1; this.speedCap = 99; this.hide = null; this.yawClamp = null; this.override = null; this.noiseVu = -30; this.stepSide = 0;
  }
  setPose(x, z, yawDeg, pitchDeg = 0) { this.pos.set(x, z); this.yaw = yawDeg * D2R; this.pitch = pitchDeg * D2R; this.vel.set(0, 0); this.speed = 0; this.floorY = this.g.grid.floorAt(x, z); }
  get room() { return this.g.grid.roomRectAt(this.pos.x, this.pos.y); }
  update(dt, input) {
    const look = input.takeLook(); const m = this.lookMul;
    if (!this.override) {
      this.yaw += look.yaw * D2R * m; this.pitch += look.pitch * D2R * m;
      if (this.yawClamp) { const [c, r] = this.yawClamp; let d = this.yaw - c; d = Math.atan2(Math.sin(d), Math.cos(d)); d = Math.max(-r, Math.min(r, d)); this.yaw = c + d; }
      const pc = this.pitchClamp || [INPUT.look.pitch0 * D2R, INPUT.look.pitch1 * D2R]; this.pitch = Math.max(pc[0], Math.min(pc[1], this.pitch));
      if (!Number.isFinite(this.pitch)) this.pitch = 0; if (!Number.isFinite(this.yaw)) this.yaw = 0;
    }
    let target = 0; const mv = input.move;
    if (!this.locked && !this.hide && mv.mag > 0) {
      target = input.speedFromStick(mv.mag); let hurry = input.hurry && !this.mic;
      if (this.crouch) target *= INPUT.stick.crouchMul;
      if (hurry) { target = PLAYER.hurry; if (this.crouch) { this.crouch = false; } }
      if (this.mic) target = Math.min(target, PLAYER.micCap);
      target = Math.min(target, this.speedCap);
    }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let dx = 0, dz = 0; if (target > 0) { const sx = mv.x * PLAYER.strafeMul, sy = -mv.y; dx = rx * sx + fx * sy; dz = rz * sx + fz * sy; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    const tvx = dx * target, tvz = dz * target; const a = target > this.vel.length() ? PLAYER.accel : PLAYER.decel;
    const ddx = tvx - this.vel.x, ddz = tvz - this.vel.y, dl = Math.hypot(ddx, ddz), step = a * dt;
    if (dl <= step) this.vel.set(tvx, tvz); else this.vel.set(this.vel.x + ddx / dl * step, this.vel.y + ddz / dl * step);
    if (!this.hide) {
      const r = this.crouch ? PLAYER.radiusCrouch : PLAYER.radius; const ox = this.pos.x, oz = this.pos.y;
      let nx = ox + this.vel.x * dt, nz = oz + this.vel.y * dt; [nx, nz] = this.g.grid.collide(nx, nz, r, 1.0, { ignore: this.g.collideIgnore });
      const moved = Math.hypot(nx - ox, nz - oz); this.pos.set(nx, nz); this.speed = moved / Math.max(dt, 1e-4);
      if (this.speed < this.vel.length() * 0.5) this.vel.multiplyScalar(0.5);
      this.floorY += (this.g.grid.floorAt(nx, nz) - this.floorY) * Math.min(1, dt * 12);
      this.stepAcc += moved; const stride = this.speed > 2 ? 0.8 : PLAYER.stride;
      if (this.stepAcc >= stride) { this.stepAcc -= stride; this._step(); }
    } else this.speed = 0;
    this.eyeT = this.hide ? this.hide.eye : (this.eyeOverride ?? (this.crouch ? PLAYER.eyeCrouch : PLAYER.eye));
    this.eye += (this.eyeT - this.eye) * Math.min(1, dt * 7);
    this.bob += this.speed * dt * 5.2; const bobA = Math.min(0.022, this.speed * 0.011) * (this.crouch ? 0.6 : 1);
    const cam = this.g.camera;
    if (this.override) { cam.position.copy(this.override.pos); cam.rotation.set(this.override.pitch, this.override.yaw, 0); }
    else { const hp = this.hide ? this.hide.pos : null; cam.position.set(hp ? hp[0] : this.pos.x, this.floorY + this.eye + Math.sin(this.bob * 2) * bobA, hp ? hp[1] : this.pos.y); cam.rotation.set(this.pitch, this.yaw, Math.sin(this.bob) * bobA * 0.35); }
    this.noiseVu += (-30 - this.noiseVu) * Math.min(1, dt * 3);
  }
  _step() {
    const s = this.speed; let nz, pool, gain = 0;
    if (s > 1.9) { nz = 'nz_step_hurry'; pool = 'footstep_hurry'; }
    else if (this.crouch) { nz = 'nz_step_crouch'; pool = 'footstep_creep'; gain = -4; }
    else if (s <= PLAYER.creepMax) { nz = 'nz_step_creep'; pool = 'footstep_creep'; }
    else { nz = 'nz_step_walk'; pool = 'footstep_walk'; }
    const room = this.room; if (room === 'R9' || room === 'TR9') gain -= 2;
    // Drop A: per-surface footstep pool (wetlino / concrete / metal / mat; lino = approved set) + random cloth/gear foley
    let bus = 'sfx_3d'; const FS = this.g.dropA && this.g.dropA.feet;
    if (FS) { try { const r = FS.resolve(pool.replace('footstep_', '')); pool = r.pool; bus = r.bus; } catch (e) {} }
    const sid = this.g.audio.fromPool(pool); this.g.audio.play(sid, { gain: gain - 3, bus, own: true });
    if (FS) { try { FS.onStep(pool.includes('hurry') ? 'hurry' : pool.includes('creep') ? 'creep' : 'walk', gain); } catch (e) {} }
    if (this.g.beats) this.g.beats.onStep(sid); // escalation v2 echo rules (E2-4 / E3-10)
    this.g.noise(nz, this.pos.x, this.pos.y);
  }
  forward() { return new THREE.Vector2(-Math.sin(this.yaw), -Math.cos(this.yaw)); }
}
