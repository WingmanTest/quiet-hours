// Quiet Hours — engine constants. Every number below is lifted verbatim from systems/systems_and_puzzles.md
// (§0, §2, §3, §5 payloads) or level/loop_blueprint.md. Positions/routes/volumes are NOT duplicated: they are read
// from data/layout.json at runtime (blueprint §11.3).
export const Q = new URLSearchParams(location.search);
export const QA = Q.get('qa') === '1';
export const DEV = Q.get('dev') === '1';

export const PLAYER = {
  eye: 1.57, eyeCrouch: 0.95, eyePeek: 1.20, radius: 0.35, radiusCrouch: 0.30, squeeze: 0.22,
  walk: 1.25, crouch: 0.55, hurry: 2.6, micCap: 0.60, stillness: 0.15, creepMax: 0.60, stride: 0.64,
  accel: 3.0, decel: 4.0, strafeMul: 0.70, vfov: 72, near: 0.1, far: 70,
};

// §5.3 qh_input.json
export const INPUT = {
  ref: [390, 844],
  stick: { radius: 52, deadzone: 0.12, follow: 1.6, curve: [[0.12, 0.15], [0.50, 0.60], [0.85, 1.25]], crouchMul: 0.44, micCap: 0.60,
    hurry: { rim: 1.35, hold: 0.4, speed: 2.6 }, strafeMul: 0.70, accel: 3.0, decel: 4.0 },
  look: { yaw: 0.24, pitch: 0.20, v0: 300, v1: 2000, accelMax: 1.8, pitch0: -55, pitch1: 45, inertiaTau: 0.08, inertiaCap: 90, omega: 28 },
  tap: { maxMs: 180, maxPx: 10, reach: 1.6, doorReach: 1.8, reticleDeg: 8 },
  buttons: { ui_light: [-40, -38], ui_crouch: [-98, -58], ui_mic: [-40, -120] }, hitR: 32, glyph: 22,
  peekHold: 0.3, recorderLongPress: 0.6, glyphOpacity: { idle: 0.06, active: 0.18, fadeAfter: 6 },
};

// §5.1 qh_attendants.json
export const ATN = {
  perceptionHz: 10, fov: { h: 120, v: 70 },
  // sight: visual spotting range along the spine, 28% shorter than the design doc so the player
  // can reach a side room or hide before being seen from the far end. FOV (corridor width of vision) is unchanged.
  sight: 0.72,
  thresholds: { alert: 0.35, approach: 0.60, max: 1.0 },
  beam: { lingerAlert: 1.5, lingerDecay: 0.75, coneFrac: 0.70, litCd: 0.15, brushGain: 0.15 },
  lensGlare: { range: 18, gain: 0.25 },
  litSilhouette: { lux: 0.5, near: 6, nearGain: 0.6, far: 12, farGain: 0.3 },
  darkSense: { 1: 1.2, 2: 1.2, 3: 4.0, 5: 1.2, 6: 4.0, 7: 4.0 }, // escalation v2: re-keyed to the loops nurses now walk (5..7)
  speeds: { patrol: 0.55, stalkBonus: 0.10, max: 0.95 }, reach: 1.1, grace: 20,
  perLoop: {
    1: { approach: 0.60, gain: 0.80, decay: 0.15, hold: [6, 8], giveUp: 8, windup: 0.6, hearing: 0.85 },
    2: { approach: 0.65, gain: 0.90, decay: 0.13, hold: [5, 7], giveUp: 10, windup: 0.6, hearing: 1.0 },
    3: { approach: 0.75, gain: 1.00, decay: 0.12, hold: [4, 6], giveUp: 12, windup: 0.5, hearing: 1.0 },
    4: { approach: 0.85, gain: 1.15, decay: 0.10, hold: [3, 5], giveUp: 14, windup: 0.5, hearing: 1.0 },
    // escalation v2: Attendants only walk from loop 5. Loop 5 = the old first-contact tuning, 6 = old loop 3, 7 = old loop 4.
    5: { approach: 0.60, gain: 0.80, decay: 0.15, hold: [6, 8], giveUp: 8, windup: 0.6, hearing: 0.85, appSpd: 0.60, firstGrace: 30 },
    6: { approach: 0.75, gain: 1.00, decay: 0.12, hold: [4, 6], giveUp: 12, windup: 0.5, hearing: 1.0, appSpd: 0.75 },
    7: { approach: 0.85, gain: 1.15, decay: 0.10, hold: [3, 5], giveUp: 14, windup: 0.5, hearing: 1.0, appSpd: 0.85 },
  },
  who: {
    atn_corrB_1_1: { n: 1, loop: 1, start: 'STILL', wake: 'T_ATN1', afterRecede: 'DORMANT', glb: 'attendant_01_clipboard' },
    atn_corrB_2_1: { n: 1, loop: 2, start: 'PATROL', endPause: 6, glb: 'attendant_01_clipboard' },
    atn_corrB_3_1: { n: 1, loop: 3, start: 'PATROL', endPause: 6, glb: 'attendant_01_clipboard' },
    atn_corrB_3_2: { n: 2, loop: 3, start: 'PATROL', cornerPause: 3, hearingMul: 1.25, riserTap: true, glb: 'attendant_02_wrench' },
    atn_corrB_4_1: { n: 1, loop: 4, start: 'PATROL', phase: 'north_end', endPause: 6, glb: 'attendant_01_clipboard' },
    atn_corrB_4_2: { n: 2, loop: 4, start: 'PATROL', phaseWp: 2, cornerPause: 3, hearingMul: 1.25, glb: 'attendant_02_wrench' },
    atn_corrB_4_3: { n: 3, loop: 4, start: 'PATROL', endPause: 6, glb: 'attendant_03_keys', board: { hang: 2.0, freeze: 24, take: 2.0, liftHold: 2.5, liftMaxVu: -10, liftFingerPx: 12, nearHear: 2.0 } },
    // escalation v2 (story/escalation_plan_v2.md §4.5-4.7): the same three nurses, re-assigned. Routes reuse the old
    // waypoint lists (route: source id) so the maps are untouched; no nurse ever hangs the ring any more (loop 4 is a lift).
    atn_corrB_5_1: { n: 1, loop: 5, start: 'WAIT', route: 'atn_corrB_2_1', endPause: 6, glb: 'attendant_01_clipboard' },
    atn_corrB_6_1: { n: 1, loop: 6, start: 'PATROL', route: 'atn_corrB_3_1', endPause: 6, glb: 'attendant_01_clipboard' },
    atn_corrB_6_2: { n: 2, loop: 6, start: 'PATROL', route: 'atn_corrB_3_2', cornerPause: 3, hearingMul: 1.25, riserTap: true, glb: 'attendant_02_wrench' },
    atn_corrB_7_1: { n: 1, loop: 7, start: 'PATROL', route: 'atn_corrB_4_1', phase: 'north_end', endPause: 6, glb: 'attendant_01_clipboard' },
    atn_corrB_7_2: { n: 2, loop: 7, start: 'PATROL', route: 'atn_corrB_4_2', phaseWp: 2, cornerPause: 3, hearingMul: 1.25, glb: 'attendant_02_wrench' },
    atn_corrB_7_3: { n: 3, loop: 7, start: 'PATROL', route: 'atn_corrB_4_3', routeEnd: [-1.0, -8.6], endPause: 6, glb: 'attendant_03_keys' },
  },
  forbidden: ['BAY', 'VEST', 'CELLA', 'LOB', 'LEG', 'LAND', 'LK1', 'LK2', 'AUDC', 'JAN', 'SHAFT', 'TR9', 'R9', 'STUB', 'ALC9'],
  forbiddenByLoop: { 4: ['AUD'], 5: ['NS'], 6: ['NS', 'AUD'], 7: [] }, figureExclusion: 3.0, maxOnScreen: 2,
};

// §5.2 qh_hides.json
export const HIDES = {
  dark: { still: 0.15, maxVu: -10, flashAutoOff: 0.2, seenMouth: 0.90, loudBreak: 6.0, checkEndLeg: 2.5, checkSawEntry: 4.0, checkHold: 2.0, standOff: [0.95, 1.10], turnRustle: 150 },
  phys: {
    PH1a: { kind: 'gurney', gurney: 'G1', enter: 0.35, eye: 0.95 }, PH1b: { kind: 'gurney', gurney: 'G1', enter: 0.35, eye: 0.95 },
    PH2a: { kind: 'gurney', gurney: 'G3', enter: 0.35, eye: 0.95 }, PH2b: { kind: 'gurney', gurney: 'G3', enter: 0.35, eye: 0.95 },
    PH3: { kind: 'closet', requiresDoor: 'LIN', doorMin: 45, enter: 0.5, eye: 0.95, yawClamp: 50, pitchClamp: 25 },
    PH4: { kind: 'locker', room: 'LK1', enter: 0.8, eye: 1.57, yawClamp: 31, pitchClamp: 12, slitSee: 1.5 },
    PH5: { kind: 'locker', room: 'LK2', enter: 0.8, eye: 1.57, yawClamp: 31, pitchClamp: 12, slitSee: 1.5 },
  },
  exposure: { near: 6, nearRate: 1.0, far: 12, farRate: 0.4, catch: 1.0, decay: 2.0 }, compromisedWindow: 4.0,
};

// §2.5 noise events
export const NZ = {
  nz_step_crouch: { r: 1.0, cls: 'quiet', imp: 0.05, vu: -14 }, nz_step_creep: { r: 1.5, cls: 'quiet', imp: 0.08, vu: -12 },
  nz_step_walk: { r: 4.0, cls: 'normal', imp: 0.20, vu: -6 }, nz_step_hurry: { r: 12.0, cls: 'loud', imp: 0.70, vu: 3 },
  nz_door_soft: { r: 4.0, cls: 'normal', imp: 0.25, vu: -4 }, nz_door_slam: { r: 12.0, cls: 'loud', imp: 0.70, vu: 3 },
  nz_hide_gurney: { r: 1.5, cls: 'quiet', imp: 0.10, vu: -12 }, nz_hide_locker: { r: 1.2, cls: 'quiet', imp: 0.10, vu: -11 },
  nz_hide_closet: { r: 1.5, cls: 'quiet', imp: 0.10, vu: -12 }, nz_flash_click: { r: 1.5, cls: 'quiet', imp: 0.05, vu: -14 },
  nz_cloth_turn: { r: 1.5, cls: 'quiet', imp: 0.10, vu: -12 }, nz_prop_knock: { r: 8.0, cls: 'loud', imp: 0.60, vu: 1 },
  nz_tape_speaker: { r: 14.0, cls: 'normal', imp: 0.45, vu: -2, cont: true }, nz_dictaphone_speaker: { r: 5.0, cls: 'normal', imp: 0.25, vu: -8, cont: true },
  nz_ring_clink: { r: 6.0, cls: 'normal', imp: 0.60, vu: -3 }, nz_memo: { r: 2.0, cls: 'quiet', imp: 0.10, vu: -10 },
  nz_deck_transport: { r: 2.5, cls: 'quiet', imp: 0.10, vu: -9 },
};

// §5.4 qh_figures.json
export const FIG = {
  goneCentreNdc: 0.30, goneCentreS: 0.4,
  log: { minFrames: 6, minCoverage: 0.0010, minOnscreen: 0.35, minVis: 0.020 },
  derived: { fig_bg_corrB_6_1: 'fig_bg_corrB_1_1', fig_bg_corrB_6_2: 'fig_bg_corrB_1_2', fig_bg_corrB_6_3: 'fig_bg_corrB_1_3', fig_bg_corrB_6_4: 'fig_bg_corrB_1_4', fig_bg_corrB_6_6: 'fig_bg_corrB_1_6',
    // escalation v2: the loop 1 marks and the retired loop 2/4 placements become loop 5-7 doorway figures (same spots, no new geometry)
    fig_bg_corrB_5_4: 'fig_bg_corrB_1_2', fig_bg_corrB_6_7: 'fig_bg_corrB_4_1', fig_bg_corrB_6_8: 'fig_bg_corrB_2_1', fig_bg_corrB_6_9: 'fig_bg_corrB_2_3',
    fig_bg_corrB_7_2: 'fig_bg_corrB_1_5', fig_bg_corrB_7_3: 'fig_bg_corrB_1_2' },
  // escalation v2: figures only appear from loop 5 (loop 8 is the epilogue)
  firstLoop: 5,
  loop6Visible: 0.8,
  mirror: { W_BTH: 3.05, W9: -2.10 },
  replay: { maxShots: 10, hold: 2.2, push: 1.6, maxZoom: 3.0, circle: 0.8, circleHold: 1.4, dip: 0.6, glassHold: 3.0, tableauHold: 6, tableauTurn: 8, tableauEndHold: 4 },
};

// blueprint §9 loop matrix. Door angles in degrees (shut 0, cracked ~3, ajar 15, half 45, wide 90).
export const CRACK = 3.0;
export const LOOPS = {
  // escalation v2: loops 1-3 have no Attendants and no figures (environment only); loop 4 has one translucent nurse (ghost.js) that
  // never chases; Attendants walk from loop 5. Doors are unchanged except the Linen Alcove on loop 7 (ajar 15 so a doorway figure can peek).
  1: { doors: { NS: 90, AUD: 90, LIN: 45 }, gurney: 'G1', burn: 0, board: 11, attendants: [] }, // Loop 1 is entity-free: no Attendants
  2: { doors: { NS: 15, AUD: 90, LIN: 0 }, gurney: 'G1', burn: 0, board: 11, attendants: [] },
  3: { doors: { NS: 90, AUD: 0, LIN: 90 }, gurney: 'G3', burn: 0, board: 11, attendants: [] },
  4: { doors: { NS: 90, AUD: 90, LIN: CRACK }, gurney: 'G3', burn: 1, board: 11, attendants: [], ghost: true },
  5: { doors: { NS: 90, AUD: 0, LIN: 90 }, gurney: 'G1', burn: 2, board: 11, attendants: ['atn_corrB_5_1'] },
  6: { doors: { NS: 0, AUD: CRACK, LIN: 90 }, gurney: 'G1', burn: 3, board: 11, attendants: ['atn_corrB_6_1', 'atn_corrB_6_2'] },
  7: { doors: { NS: 0, AUD: 0, LIN: 15 }, gurney: 'G1', burn: 4, board: 11, attendants: ['atn_corrB_7_1', 'atn_corrB_7_2', 'atn_corrB_7_3'] },
  8: { doors: { NS: 0, AUD: 0, LIN: 0 }, gurney: 'G1', burn: 4, board: 12, attendants: [] }, // epilogue
};

// §1.6 release predicates (engine side)
export const RELEASE = {
  1: (f) => f['f_tape_T-01_played'] && f.f_cal_sample_taken,
  2: (f) => f['f_tape_T-02_played'] && f['f_tape_T-03_played'],
  3: (f) => f['f_tape_T-04_played'] && f['f_tape_T-05_played'],
  4: (f, inv) => inv.itm_key_ring_obs === true,
  5: (f) => f['f_tape_T-06_played'] && f.f_doc_D01_read,
  6: (f) => f.f_panel_unmuted,
  7: (f) => f.f_bolt_open,
};

export const MEMO = { 1: 'S1-01', 2: 'L2-01', 3: 'L3-01', 4: 'L4-01', 5: 'L5-01', 6: 'L6-01', 7: 'L7-01' };
export const BURN_EPI = [-2.6, -21.6];
export const FD_MAGLOCK = [0.0, 2.15, -33.95];
export const EXIT_RED = '#b4231c';
export const BONE = '#b9b4b0';
