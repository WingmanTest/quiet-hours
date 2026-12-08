// Quiet Hours bootstrap: title corridor, WebAudio unlock on first tap, locked-30 (cinematic30) game loop,
// visibility pause, landscape guard, QA hooks (?qa=1&loop=N).
import * as THREE from 'three';
import { Engine } from './engine.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Game, presetFor } from './game.js';
import { Replay } from './replay.js';
import { Q, QA } from './config.js';
import { Cinematic, introSeen } from './cinematic.js';
import { fps } from './fpsmeter.js'; // DEV FPS (temporary, remove before release)

window.__errors = [];
window.addEventListener('error', (e) => window.__errors.push('error: ' + (e.message || e)));
window.addEventListener('unhandledrejection', (e) => window.__errors.push('reject: ' + ((e.reason && e.reason.message) || e.reason || e)));

const stage = document.getElementById('stage');
const titleEl = document.getElementById('title');
const tapEl = document.getElementById('tTap');
const choicesEl = document.getElementById('tChoices');
const contEl = document.getElementById('tContinue');
const barEl = document.getElementById('tBar');
const newEl = document.getElementById('tNew');
const pausedEl = document.getElementById('paused');
const fatalEl = document.getElementById('fatal');

const eng = new Engine(stage);
const audio = new Audio();
let cine = null; // title cinematic (intro once, then the b-roll menu loop); null on the QA / fresh-boot paths
let game = null, input = null, hud = null, started = false, paused = false, acc = 0, last = performance.now();

// title cinematic path: hide the stock title / loading bar while the wing loads (black, zero chrome; the intro fades up from black)
if (!(QA && Q.get('loop')) && Q.get('cine') !== '0') titleEl.classList.add('cine', 'cine-boot');
try {
  await audio.init();
  await eng.load((p) => { barEl.style.width = (Math.max(2, p * 100)).toFixed(0) + '%'; });
} catch (e) {
  fatalEl.classList.remove('hidden'); fatalEl.textContent = 'Failed to load: ' + (e && e.message || e);
  window.__errors.push('load: ' + (e && e.message || e)); throw e;
}

// title: Loop 1 corridor, looking north from the vestibule
eng.world.applyLoop(1); eng.applyPreset(presetFor(1), 1);
eng.camera.position.set(0, 1.57, 1.65); eng.camera.rotation.set(0, 0, 0);
eng.lighting.flashOn = false; eng.lighting.flashLevel = 0;

const saved = await Game.loadSave();
const resumeSave = Game.hasProgress(saved);
if (resumeSave) { tapEl.classList.add('hidden'); choicesEl.classList.remove('hidden'); }

function titleTick(t) {
  eng.world.update(0.033);
  eng.lighting.update(0.033, t, { room: 'VEST', v1Open: true, sdOpen: false, camZ: eng.camera.position.z });
  eng.post.comp.uniforms.uFade.value = 1;
  eng.renderFrame(t);
}

const clock = { t: 0 };
function bootLoop(now) {
  if (started) return;
  requestAnimationFrame(bootLoop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now; acc += dt;
  const step = 1 / (eng.T.targetFps || 30);
  if (eng.cine && acc < step) return;
  const used = eng.cine ? step : Math.min(acc, 0.05); acc = eng.cine ? acc - step : 0; if (acc > step * 3) acc = 0;
  clock.t += used; if (cine) cine.tick(used, clock.t); else titleTick(clock.t);
  fps.rendered(); // DEV FPS (temporary, remove before release)
}

tapEl.textContent = 'Tap to Begin';
requestAnimationFrame(bootLoop);
window.__READY = true;
window.__eng = eng;
window.__boot = { title: true };

function makeGame() {
  input = new Input(stage);
  hud = new Hud();
  game = new Game({ eng, audio, hud, input });
  game.onCredits = () => { game.replay = new Replay(game); };
  window.__qh = game.qaApi();
  window.__game = game;
}

async function begin(fresh, viaCine = false) {
  if (started) return; started = true;
  if (cine) { cine.dispose(); cine = null; }
  audio.unlock();
  titleEl.classList.add('out');
  setTimeout(() => titleEl.classList.add('hidden'), 1500);
  makeGame();
  if (viaCine) { game._fade = 0; eng.post.comp.uniforms.uFade.value = 0; } // cinematic New Game: start under black
  if (QA && Q.get('loop')) { game.wipeSave(); game.save.loop = +Q.get('loop') || 1; game.save.f.f_spawned = true; }
  else if (fresh || !saved) game.wipeSave();
  else game.save = saved;
  await game.start(game.save);
  // warm a handful of common cues (decode counters feed QA)
  audio.preload(['flashlight_on', 'flashlight_off', 'door_latch', 'maglock_release', 'footstep_walk_1', 'bay_room_tone', 'corridor_dread_bed', 'title_theme'].filter((id) => audio.cue(id)));
  last = performance.now(); acc = 0;
  requestAnimationFrame(playLoop);
  if (viaCine) { // hold black (>= 1.5 s since the press incl. the 1.2 s fade), then fade into the level over 2.0 s
    setTimeout(() => { const t0 = performance.now(); const ramp = () => { if (!game) return; const u = (performance.now() - t0) / 2000; if (u >= 1) { delete game._fade; return; } game._fade = Math.max(0, u); requestAnimationFrame(ramp); }; requestAnimationFrame(ramp); }, 1500);
  }
}

function playLoop(now) {
  requestAnimationFrame(playLoop);
  if (paused) return;
  const dtRaw = Math.min(0.05, (now - last) / 1000); last = now;
  if (game.menuOpen) { acc = 0; return; } // Field Log open: frozen scene stays on screen under the frosted drawer
  acc += dtRaw;
  const step = 1 / (eng.T.targetFps || 30);
  if (eng.cine && acc < step) return;
  const dt = eng.cine ? step : Math.min(acc, 0.05); acc = eng.cine ? acc - step : 0; if (acc > step * 3) acc = 0;
  clock.t += dt;
  if (!window.__qaManual) { try { game.update(dt); } catch (e) { window.__errors.push('tick: ' + (e && e.message || e)); console.error(e); } }
  const d3 = game.rec3d && game.rec3d.on ? game.rec3d : game.deck3d && game.deck3d.on ? game.deck3d : null; if (d3) d3.render(); else eng.renderFrame(clock.t); // FR-88 / B-40 open: only the device scene renders
  fps.rendered(); // DEV FPS (temporary, remove before release)
}

function unbindTitle() {
  titleEl.removeEventListener('pointerdown', onFirstTap);
  if (contEl) contEl.removeEventListener('pointerdown', onContinue);
  if (newEl) newEl.removeEventListener('pointerdown', onNew);
}
function onFirstTap(ev) {
  if (choicesEl && !choicesEl.classList.contains('hidden')) return;
  ev.preventDefault(); ev.stopPropagation();
  unbindTitle();
  begin(false);
}
function onContinue(ev) { ev.preventDefault(); ev.stopPropagation(); unbindTitle(); if (started) { location.reload(); return; } begin(false); }
function onNew(ev) {
  ev.preventDefault(); ev.stopPropagation(); unbindTitle();
  if (started) { if (game) game.restartFromBeginning(); else begin(true); return; }
  begin(true);
}

// After credits, bring the title back with Continue / New Game (a save exists).
// M3: the game's cinematic is disposed once play starts, so the way back to the NEW title menu (b-roll loop + Continue / New Game) is a clean reboot
// into it (intro-seen flag is already set, so it lands on the menu loop; ?qa survives, ?loop does not).
window.__showResumeTitle = () => {
  try { const u = new URL(location.href); const keep = new URLSearchParams(); if (u.searchParams.get('qa')) keep.set('qa', u.searchParams.get('qa')); location.replace(u.pathname + (keep.toString() ? '?' + keep : '')); return; } catch (e) {}
  window.__showResumeTitleStatic();
};
window.__showResumeTitleStatic = () => {
  titleEl.classList.remove('hidden', 'out');
  tapEl.classList.add('hidden');
  choicesEl.classList.remove('hidden');
  unbindTitle();
  if (contEl) contEl.addEventListener('pointerdown', onContinue);
  if (newEl) newEl.addEventListener('pointerdown', onNew);
};

// A Field-Log / title New Game sets this so a reload boots straight into a fresh opening, not the title.
let freshBoot = false;
try { freshBoot = sessionStorage.getItem('qh_boot_fresh') === '1'; if (freshBoot) sessionStorage.removeItem('qh_boot_fresh'); } catch (e) {}

// QA: skip the title only when a loop is requested (unless we are forcing a fresh start).
if (freshBoot) {
  titleEl.classList.add('hidden', 'out');
  begin(true);
} else if (QA && Q.get('loop')) {
  titleEl.classList.add('hidden', 'out');
  begin(false);
} else if (Q.get('cine') !== '0') {
  // first launch: narrated intro once (no UI), then the menu loop; later launches go straight to the menu loop
  const seen = introSeen() && Q.get('intro') !== '1';
  cine = new Cinematic({ eng, audio, titleEl, hasContinue: resumeSave, onStart: (fresh) => begin(fresh, true) });
  window.__cine = cine;
  const pick = (fresh) => (ev) => { ev.preventDefault(); ev.stopPropagation(); if (cine) cine.startGame(fresh); };
  if (contEl) contEl.addEventListener('pointerdown', pick(false));
  if (newEl) newEl.addEventListener('pointerdown', pick(true));
  // build 40: no menu buttons; once the menu is up, tap anywhere to play (continue if a save exists, else a fresh game)
  let tapPlayed = false;
  titleEl.addEventListener('pointerdown', (ev) => { if (tapPlayed || !cine || !titleEl.classList.contains('m-new') || titleEl.classList.contains('m-gone')) return; tapPlayed = true; ev.preventDefault(); ev.stopPropagation(); cine.startGame(!resumeSave); });
  // tap gate before the cinematic: iOS only starts Web Audio from a user-activation gesture, so wait for one, unlock inside it, then run the intro / menu loop
  cine.showGate(seen ? 'menu' : 'intro'); // ?intro=1 forces the full intro even when it was seen (read-only: never touches the save)
} else if (resumeSave) {
  if (contEl) contEl.addEventListener('pointerdown', onContinue);
  if (newEl) newEl.addEventListener('pointerdown', onNew);
} else {
  titleEl.addEventListener('pointerdown', onFirstTap);
}

window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && game) { if (game.menuOpen) game.closeMenu(); else game.openMenu(); } });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { paused = true; audio.suspend(); if (started) pausedEl.classList.remove('hidden'); }
});
pausedEl.addEventListener('pointerdown', (e) => { e.preventDefault(); paused = false; audio.resume(); pausedEl.classList.add('hidden'); last = performance.now(); });
window.addEventListener('resize', () => { if (input) input.layoutButtons(); });
