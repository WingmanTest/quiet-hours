// Quiet Hours: Loop 1-8 lighting presets (Loop 8 = epilogue 'Morning') (Three.js r170, iOS Safari WebGL2).
// Owner: Lumen. Source of truth for lighting_bible.md section 8. Pure data + two tiny helpers, no THREE import.
// Colours are sRGB hex (as typed into THREE.Color, which converts to linear under ColorManagement).
// Light intensities are physical r170 units (candela for Point/Spot, decay 2). Densities are FogExp2.
// ZERO-GREEN RULE: every colour below passes zeroGreenAudit(): cool hues B > R >= G, warm hues R > G >> B with G/R <= 0.62.

export const QH_PALETTE = {
  void:        '#040406', // black floor of the image (never pure #000 on screen; see post.blackFloor)
  abyss:       '#08080c', // deep shadow / Loop 6 fog
  charcoal:    '#121218', // shadow body
  slate:       '#1e1e27', // shadow-to-mid, hemi sky
  slateMid:    '#34343f', // lit wall in fixture spill
  ashGrey:     '#5a5964', // midtone ceiling / plaster
  bone:        '#b9b4b0', // gown, gauze, skin highlight (warm-neutral, R > G > B)
  fluorFresh:  '#e4e3ee', // healthy cool-white tube (~6000 K, violet-blue lean, NO green spike)
  fluorDying:  '#b4b3c8', // dying tube: dimmer, bluer cathode glow
  sodium:      '#d9822b', // sodium-vapour / car-park spill (G/R 0.60)
  sodiumWeak:  '#8a4e1e', // ember-level amber bleed
  emergency:   '#c2611a', // fire-alarm panel lamp (accent kind 'panel')
  exitRed:     '#b4231c', // EXIT signs are RED in Quiet Hours (green exit signs are banned)
  flashCore:   '#ecebf6', // flashlight LED core (replaces brief's #e6edf7, which has G > R)
  flashSpill:  '#9c9bb4', // outer spill ring tint (cookie edge)
  glassR9:     '#cbcade', // Room 9 viewing-glass sheen / clarity key
  // fire / burn escalation (Loops 4-7): all neutral-cold charcoal, B >= R >= G, never brown-green
  soot:        '#0d0d12', // matte carbon soot tint (desaturate-then-tint target)
  char:        '#09090c', // deep char / alligatored carbon
  blister:     '#3c3c47', // raised blistered slate paint (semi-gloss bubble caps)
  ashMote:     '#8e8d99', // airborne ash motes (cool grey, B > R > G)
};

const P = QH_PALETTE;

// The whole game is ONE mutating wing (outline.md 2A / 3A). Loops are passes through it, not separate locations.
export const QH_WING = {
  name: 'Corridor B, East Wing', length: 34, width: 2.8, height: 2.8, fixturesZ: [-6.2, -14.5, -23.0, -31.0],
  rooms: {
    LA: { name: 'Linen Alcove', side: 'R', z: -4.4 },
    NS: { name: "Nurses' Station", side: 'L', z: -8.6 },
    AB: { name: 'Audiometry Booth', side: 'R', z: -12.6 },
    R9: { name: 'Observation Room 9', side: 'L', z: -18.5, alcove: [-19.3, -20.9], glassZ: -20.1 },
  },
};

// ---- Render tiers -----------------------------------------------------------------------------------------
// PRIMARY SPEC: 'cinematic30' (locked 30 fps, 33.3 ms frame, ~24 ms GPU target leaving ~9 ms for JS/compositor/thermal headroom).
// 'performance60' (aliases dev60 / perf60) is the dev-testing fallback: same presets, same look-dev colours, cheaper passes.
export const DEFAULT_TIER = 'cinematic30';
export const TIER_ALIASES = { cinematic: 'cinematic30', cine30: 'cinematic30', dev60: 'performance60', perf60: 'performance60', performance: 'performance60' };
export const QH_TIERS = {
  cinematic30: {
    label: '30 fps Cinematic', targetFps: 30, frameBudgetMs: 33.3, gpuBudgetMs: 24.0,
    dprCap: 2.0, msaa: 4, sceneFormat: 'RGBA16F',
    // shadows: flashlight + ONE secondary practical key (the stronger of fluorescent / amber practical near the camera)
    flashShadow: 1024, keyShadow: 512, shadowRadius: { flash: 2.0, key: 3.5 }, shadowUpdate: 'once-per-frame',
    // bloom/halation: half-res selective bloom (3 passes) + quarter-res wide halation (2 passes), shadow-protect knee
    bloom: { res: 0.5, strengthMul: 2.3, thresholdMul: 0.7, knee: 0.005, halation: true, halationRes: 0.25, halationStrength: 0.16, halationTint: '#c8553a' },
    // v2.1 'stronger + more direct': punchier torch with a crisp hot core, beam offset off the camera axis, hotter practicals, stronger shafts
    flash: { intensityMul: 2.2, crispCookie: true, lensOffset: [0.24, -0.2, 0.05] }, practicals: { tubeEmissiveMul: 2.2, paneEmissiveMul: 2.6, glowMul: 2.0, shaftGain: 22.0, accentShaft: true },
    // volumetrics: layered flashlight beam (core + outer spill) with fresnel edge, near-wall fade, 2-octave drifting turbulence; shafts under every live tube
    haze: { layers: 2, gain: 20.0, coreAngle: 0.36, coreGain: 1.5, len: 6.0, wallFade: 0.35, turbulence: 2, fresnelPow: 1.25, nearFade: 0.24 }, tubeShafts: 4,
    // wet floor: half-res planar floor reflection (1 extra scene pass), roughness-driven 5-tap blur, Schlick fresnel; analytic streaks kept as sparkle
    floorReflection: { mode: 'planar', res: 0.5, blurTaps: 5, strength: 3.0, streak: 0.5, envScale: 0.6, puddleRoughMul: 0.55 },
    ash: { scale: 1.0, maxCount: 1400, coneMul: 1.6 }, burn: 'shader', emberMul: 2.5,
    grade: { exposureMul: 1.22, contrastMul: 1.1, clarityContrastMul: 1.0, contrastPivot: 0.08, shadowCool: 1.3, warmKeep: 0.06, lensVignette: 0.14, grainSize: 1.5, grainMul: 1.0 },
  },
  performance60: {
    label: '60 fps dev fallback', targetFps: 60, frameBudgetMs: 16.7, gpuBudgetMs: 12.0,
    dprCap: 1.5, msaa: 2, sceneFormat: 'RGBA16F',
    flashShadow: 512, keyShadow: 0, shadowRadius: { flash: 2.0, key: 0 }, shadowUpdate: 'once-per-frame',
    bloom: { res: 0.25, strengthMul: 1.0, thresholdMul: 1.0, knee: 0.0035, halation: false, halationRes: 0, halationStrength: 0, halationTint: '#c8553a' },
    flash: { intensityMul: 1.0, crispCookie: false, lensOffset: [0.14, -0.12, 0.05] }, practicals: { tubeEmissiveMul: 1.0, paneEmissiveMul: 1.0, glowMul: 1.0, shaftGain: 1.0, accentShaft: false },
    haze: { layers: 1, gain: 1.0, coreAngle: 0, coreGain: 0, len: 4.2, wallFade: 0.35, turbulence: 1, fresnelPow: 1.5, nearFade: 0.08 }, tubeShafts: 2,
    floorReflection: { mode: 'analytic', res: 0, blurTaps: 0, strength: 0, streak: 1.0, envScale: 1.0, puddleRoughMul: 1.0 },
    ash: { scale: 0.5, maxCount: 700, coneMul: 1.0 }, burn: 'shader', emberMul: 1.0,
    grade: { exposureMul: 1.0, contrastMul: 1.0, contrastPivot: 0.18, shadowCool: 1.0, warmKeep: 0.0, lensVignette: 0.0, grainSize: 1.0, grainMul: 1.0 },
  },
};
export function resolveTier(name) { const k = TIER_ALIASES[name] || name || DEFAULT_TIER; return QH_TIERS[k] ? k : DEFAULT_TIER; }

// Fire / burn surface + atmosphere escalation (bible 7.4). Multipliers act on albedo (linear) in the wall/ceiling/floor shaders.
// soot.*Mul: upper-wall gradient (y0 -> ceiling), lower wall, ceiling, plume above each fixture. char.r9*: extra char centred on the R9 alcove.
// rough.*: soot/char matte carbon 0.90-0.96; blister caps + wet/ashy linoleum streaks 0.12-0.22. ash: one THREE.Points pass (1 draw).
const BURN_NONE = {
  stage: 0,
  soot: { tint: P.soot, upperMul: 1.0, lowerMul: 1.0, ceilingMul: 1.0, plumeMul: 1.0, y0: 1.6 },
  char: { tint: P.char, coverage: 0.0, mul: 1.0, r9Coverage: 0.0, r9Radius: 0.0, blister: 0.0, blisterTint: P.blister, glassMargin: 0.04, emberSeam: 0.0, emberColor: P.sodiumWeak },
  floor: { ashStreak: 0.0, ashMul: 1.0 },
  rough: { soot: 0.92, char: 0.96, blister: 0.18, ashStreak: 0.16 },
};
// overhaul step 4: always-on dust motes in the flashlight cone for the clean loops (reuses the one ash Points draw, no extra pass)
const DUST = (n, op) => ({ enabled: true, color: P.ashMote, count: n, size: 0.008, opacity: op, fall: 0.006, drift: 0.03, coneBoost: 2.2, clearAtR9: null });
const ASH_NONE = { enabled: false, color: P.ashMote, count: 0, size: 0.010, opacity: 0.0, fall: 0.0, drift: 0.0, coneBoost: 1.0, clearAtR9: null };

// Fixture order = Corridor B ceiling fixtures FIX_Z = [-6.2, -14.5, -23.0, -31.0] (horror_proto/main.js).
// Fixture levels follow outline.md v5 §3A (Loop-by-Loop Coordination Table); colours follow the zero-green rule.
// accent.kind: 'panel'  = muted fire-alarm panel amber lamp spilling through the Nurses' Station frosted pane (L wall, z -8.6)
//              'sodium' = car-park sodium through the Linen Alcove window (R open doorway, z -4.4)
//              'bounce' = Loop 7 only: the flashlight beam reflected back off Room 9's glass (virtual light at the mirrored lens position)
export const LOOP_LIGHTING_PRESETS = {
  1: { id: 'L1_intake', chapter: 1, title: 'Intake: Clinical Dim', space: 'Corridor B, East Wing - pass 1 baseline: NS open, AB open, LA half-open, R9 locked (bolt across, grille padlocked)',
    exposure: 1.22, toneMapping: 'Neutral',
    hemi: { sky: P.slate, ground: '#0e0b0a', intensity: 0.10 },
    fog: { color: '#15151c', density: 0.040 }, background: '#07070a',
    fluor: { color: P.fluorFresh, fixtures: [1.0, 0.7, 0.0, 0.5], modes: ['hum', 'stutter', 'dead', 'hum'], lightFix: 0, lightIntensity: 6.0, glow: 0.33, cone: 0.9 },
    accent: { kind: 'panel', color: P.emergency, intensity: 1.0 }, exitSign: 0.0,
    flash: { color: P.flashCore, intensity: 105, distance: 24, angle: 0.46, penumbra: 0.55, decay: 2, haze: 0.125, battery: 1.0, flickerAmp: 0.0 },
    floor: { envIntensity: 0.30, streak: 1.0, wet: 1.0 },
    mist: { color: '#2a2a34', opacity: 0.32 }, figGlow: '#2a2a35',
    burn: BURN_NONE, ash: DUST(260, 0.20),
    post: { grain: 0.032, vignette: 0.34, ca: 0.0, bloomThreshold: 0.9, bloomStrength: 0.16, sat: 0.56, shadowTint: '#0b0b12', blackFloor: 0.0032, contrast: 1.06 } },

  2: { id: 'L2_reels', chapter: 2, title: 'Reels: Tape Hum', space: 'Corridor B, East Wing - pass 2: NS ajar, AB open, LA shut; bare ash trail runs ahead to the exit',
    exposure: 1.18, toneMapping: 'Neutral',
    hemi: { sky: P.slate, ground: '#0c0a09', intensity: 0.08 },
    fog: { color: '#13131a', density: 0.044 }, background: '#06060a',
    fluor: { color: P.fluorFresh, fixtures: [0.8, 1.0, 0.0, 0.3], modes: ['stutter', 'hum', 'dead', 'stutter'], lightFix: 1, lightIntensity: 5.0, glow: 0.3, cone: 0.8 },
    accent: { kind: 'panel', color: P.emergency, intensity: 0.8 }, exitSign: 0.0,
    flash: { color: P.flashCore, intensity: 105, distance: 24, angle: 0.46, penumbra: 0.55, decay: 2, haze: 0.1375, battery: 1.0, flickerAmp: 0.02 },
    floor: { envIntensity: 0.28, streak: 0.95, wet: 1.0 },
    mist: { color: '#26262f', opacity: 0.35 }, figGlow: '#262631',
    burn: BURN_NONE, ash: DUST(300, 0.22),
    post: { grain: 0.036, vignette: 0.38, ca: 0.0, bloomThreshold: 0.9, bloomStrength: 0.16, sat: 0.54, shadowTint: '#0a0a11', blackFloor: 0.003, contrast: 1.07 } },

  3: { id: 'L3_quiet_hours', chapter: 3, title: 'Quiet Hours: Sodium Bleed', space: 'Corridor B, East Wing - pass 3: LA wide open (sodium spill), AB shut, NS open; gurney at z -10, Quiet Hours signs',
    exposure: 1.15, toneMapping: 'Neutral',
    hemi: { sky: '#1a1a22', ground: '#0d0a08', intensity: 0.07 },
    fog: { color: '#121218', density: 0.050 }, background: '#050508',
    fluor: { color: P.fluorDying, fixtures: [0.0, 0.6, 0.9, 0.4], modes: ['dead', 'stutter', 'dying', 'stutter'], lightFix: 2, lightIntensity: 4.2, glow: 0.25, cone: 0.6 },
    accent: { kind: 'sodium', color: P.sodium, intensity: 6.0 }, exitSign: 0.0,
    flash: { color: P.flashCore, intensity: 108, distance: 24, angle: 0.46, penumbra: 0.55, decay: 2, haze: 0.15, battery: 0.95, flickerAmp: 0.04 },
    floor: { envIntensity: 0.24, streak: 0.85, wet: 1.0 },
    mist: { color: '#23232c', opacity: 0.40 }, figGlow: '#22222c',
    burn: BURN_NONE, ash: DUST(340, 0.24),
    post: { grain: 0.040, vignette: 0.42, ca: 0.0, bloomThreshold: 0.85, bloomStrength: 0.18, sat: 0.54, shadowTint: '#090910', blackFloor: 0.0027, contrast: 1.08 } },

  4: { id: 'L4_infrasound', chapter: 4, title: 'Infrasound: Dying Tubes + Amber', space: 'Corridor B, East Wing - pass 4: AB open (safe pocket), NS open, LA cracked; floor wetter, tubes breathe; soot band appears',
    exposure: 1.12, toneMapping: 'Neutral',
    hemi: { sky: '#17171f', ground: '#0b0908', intensity: 0.06 },
    fog: { color: '#101016', density: 0.056 }, background: '#050507',
    fluor: { color: P.fluorDying, fixtures: [0.4, 0.0, 0.5, 0.0], modes: ['breath', 'dead', 'breath', 'dead'], lightFix: 2, lightIntensity: 3.4, glow: 0.23, cone: 0.5, breathHz: 0.3, breathAmp: 0.15 },
    accent: { kind: 'panel', color: P.emergency, intensity: 5.0 }, exitSign: 0.0,
    flash: { color: P.flashCore, intensity: 112, distance: 24, angle: 0.46, penumbra: 0.55, decay: 2, haze: 0.175, battery: 0.85, flickerAmp: 0.08 },
    floor: { envIntensity: 0.26, streak: 0.8, wet: 1.0 },
    mist: { color: '#1f1f27', opacity: 0.45 }, figGlow: '#1d1d26',
    burn: { stage: 1, // SOOT: smoke-darkened upper walls + ceiling, plumes above fixtures
      soot: { tint: P.soot, upperMul: 0.62, lowerMul: 0.94, ceilingMul: 0.58, plumeMul: 0.45, y0: 1.5 },
      char: { tint: P.char, coverage: 0.0, mul: 1.0, r9Coverage: 0.0, r9Radius: 0.0, blister: 0.0, blisterTint: P.blister, glassMargin: 0.04, emberSeam: 0.0, emberColor: P.sodiumWeak },
      floor: { ashStreak: 0.15, ashMul: 0.85 },
      rough: { soot: 0.90, char: 0.96, blister: 0.18, ashStreak: 0.20 } },
    ash: { enabled: true, color: P.ashMote, count: 700, size: 0.010, opacity: 0.30, fall: 0.05, drift: 0.04, coneBoost: 2.5, clearAtR9: null },
    post: { grain: 0.046, vignette: 0.46, ca: 0.0012, bloomThreshold: 0.85, bloomStrength: 0.2, sat: 0.52, shadowTint: '#08080e', blackFloor: 0.0024, contrast: 1.09 } },

  5: { id: 'L5_records', chapter: 5, title: 'Records: Wrong-Clean', space: 'Corridor B, East Wing - pass 5: NS wide open, AB shut, LA open (gown hem black); no Attendants; char gathers round R9',
    exposure: 1.00, toneMapping: 'Neutral',
    hemi: { sky: '#1a1a22', ground: '#0a0909', intensity: 0.06 },
    fog: { color: '#121218', density: 0.026 }, background: '#050507',
    fluor: { color: P.fluorFresh, fixtures: [0.9, 0.9, 0.9, 0.9], modes: ['steady', 'steady', 'steady', 'steady'], lightFix: 1, lightIntensity: 4.6, glow: 0.22, cone: 0.35 },
    accent: { kind: 'panel', color: P.emergency, intensity: 1.6 }, exitSign: 0.0,
    flash: { color: P.flashCore, intensity: 105, distance: 24, angle: 0.46, penumbra: 0.55, decay: 2, haze: 0.06, battery: 0.8, flickerAmp: 0.0 },
    floor: { envIntensity: 0.22, streak: 0.9, wet: 0.7 },
    mist: { color: '#1c1c24', opacity: 0.12 }, figGlow: '#1b1b24',
    burn: { stage: 2, // CHAR begins: deeper soot, blistered paint gathering round the R9 alcove (tidy, static: wrong-clean)
      soot: { tint: P.soot, upperMul: 0.50, lowerMul: 0.90, ceilingMul: 0.45, plumeMul: 0.36, y0: 1.3 },
      char: { tint: P.char, coverage: 0.08, mul: 0.26, r9Coverage: 0.45, r9Radius: 3.0, blister: 0.25, blisterTint: P.blister, glassMargin: 0.04, emberSeam: 0.0, emberColor: P.sodiumWeak },
      floor: { ashStreak: 0.25, ashMul: 0.78 },
      rough: { soot: 0.92, char: 0.96, blister: 0.16, ashStreak: 0.18 } },
    ash: { enabled: true, color: P.ashMote, count: 300, size: 0.010, opacity: 0.18, fall: 0.0, drift: 0.0, coneBoost: 2.0, clearAtR9: null }, // suspended, motionless: stillness is wrong
    post: { grain: 0.030, vignette: 0.40, ca: 0.0, bloomThreshold: 0.9, bloomStrength: 0.12, sat: 0.42, shadowTint: '#07070c', blackFloor: 0.0022, contrast: 1.16 } },

  6: { id: 'L6_inverted', chapter: 6, title: 'Inverted: Oppressive Abyss', space: 'Corridor B, East Wing - pass 6: lights out; NS shut, AB cracked, LA open (shelf empty); panel un-muted; heaviest soot + ash',
    exposure: 1.20, toneMapping: 'Neutral',
    hemi: { sky: '#101016', ground: '#080706', intensity: 0.03 },
    fog: { color: '#08080c', density: 0.068 }, background: '#030304',
    fluor: { color: P.fluorDying, fixtures: [0.0, 0.0, 0.0, 0.0], modes: ['dead', 'dead', 'dead', 'dead'], lightFix: 0, lightIntensity: 0.0, glow: 0.0, cone: 0.0 },
    accent: { kind: 'panel', color: P.emergency, intensity: 1.4 }, exitSign: 0.0,
    flash: { color: P.flashCore, intensity: 170, distance: 22, angle: 0.44, penumbra: 0.6, decay: 2, haze: 0.2, battery: 0.7, flickerAmp: 0.12 },
    floor: { envIntensity: 0.15, streak: 0.0, wet: 1.0 },
    mist: { color: '#15151b', opacity: 0.5 }, figGlow: '#14141b',
    burn: { stage: 3, // HEAVY CHAR: alligatored carbon, blistered/melted paint, wet ash slicks; faint ember seams near R9
      soot: { tint: P.soot, upperMul: 0.38, lowerMul: 0.80, ceilingMul: 0.32, plumeMul: 0.26, y0: 1.0 },
      char: { tint: P.char, coverage: 0.22, mul: 0.18, r9Coverage: 0.75, r9Radius: 4.5, blister: 0.50, blisterTint: P.blister, glassMargin: 0.04, emberSeam: 0.12, emberColor: P.sodiumWeak },
      floor: { ashStreak: 0.45, ashMul: 0.70 },
      rough: { soot: 0.94, char: 0.96, blister: 0.14, ashStreak: 0.12 } },
    ash: { enabled: true, color: P.ashMote, count: 1400, size: 0.012, opacity: 0.45, fall: 0.09, drift: 0.06, coneBoost: 3.5, clearAtR9: null },
    post: { grain: 0.055, vignette: 0.56, ca: 0.0018, bloomThreshold: 0.85, bloomStrength: 0.2, sat: 0.46, shadowTint: '#06060a', blackFloor: 0.0018, contrast: 1.1 } },

  7: { id: 'L7_observation9', chapter: 7, title: 'Observation 9: Glass Clarity', space: 'Corridor B, East Wing - pass 7: NS/AB/LA shut; R9 grille opens, observation alcove (L wall z -19.3..-20.9); char frames the untouched glass',
    exposure: 1.75, toneMapping: 'Neutral',
    hemi: { sky: '#1c1c26', ground: '#0a0a0c', intensity: 0.06 },
    fog: { color: '#0b0b10', density: 0.010 }, background: '#030304',
    fluor: { color: P.fluorFresh, fixtures: [0.0, 0.0, 0.35, 0.0], modes: ['dead', 'dead', 'steady', 'dead'], lightFix: 2, lightIntensity: 9.0, glow: 0.3, cone: 0.3 },
    accent: { kind: 'bounce', color: P.flashCore, intensity: 9.0 }, exitSign: 0.0,
    flash: { color: P.flashCore, intensity: 90, distance: 20, angle: 0.46, penumbra: 0.5, decay: 2, haze: 0.05, battery: 1.0, flickerAmp: 0.0 },
    floor: { envIntensity: 0.32, streak: 1.0, wet: 1.0 },
    mist: { color: '#1a1a22', opacity: 0.0 }, figGlow: '#000000',
    glass: { tint: P.glassR9, reflectance: 1.7, fresnelMin: 0.5, roughness: 0.02, reflectionScale: 0.5, z: -20.1, width: 1.45, height: 1.2, centerY: 1.52 },
    burn: { stage: 4, // CHAR FRAME: wing keeps its L6 soot; heaviest char packed tight round the R9 alcove, glass itself untouched + cold
      soot: { tint: P.soot, upperMul: 0.38, lowerMul: 0.80, ceilingMul: 0.32, plumeMul: 0.26, y0: 1.0 },
      char: { tint: P.char, coverage: 0.22, mul: 0.12, r9Coverage: 0.95, r9Radius: 1.8, blister: 0.65, blisterTint: P.blister, glassMargin: 0.04, emberSeam: 0.0, emberColor: P.sodiumWeak },
      floor: { ashStreak: 0.35, ashMul: 0.72 },
      rough: { soot: 0.96, char: 0.96, blister: 0.22, ashStreak: 0.14 } },
    ash: { enabled: true, color: P.ashMote, count: 900, size: 0.010, opacity: 0.35, fall: 0.07, drift: 0.03, coneBoost: 2.5,
      clearAtR9: { zoneZ: [-19.3, -20.9], mode: 'drop', duration: 0.35 } }, // motes fall out of the air in 0.35 s on entering the alcove, never return
    post: { grain: 0.014, vignette: 0.22, ca: 0.0, bloomThreshold: 0.92, bloomStrength: 0.22, sat: 0.44, shadowTint: '#05050a', blackFloor: 0.002, contrast: 1.14, sharpen: 0.25 } },
};

// Loop 8 (epilogue "Morning", outline v5 §2B / §3A): the wing holds its Loop 7 burn exactly (stage 4, no new damage); grey morning light replaces the dark.
// Built from Loop 7 so the burn / glass-free surfaces stay identical. No sodium, no breathing: FX2 steady-dim, the rest dead, cold low mist. Zero-green clean.
LOOP_LIGHTING_PRESETS[8] = (() => {
  const p = JSON.parse(JSON.stringify(LOOP_LIGHTING_PRESETS[7]));
  p.id = 'L8_morning'; p.chapter = 8; p.title = 'Morning: Grey Daylight';
  p.space = 'Corridor B, East Wing - pass 8 (epilogue): NS/AB/LA shut, board 12, TR9 sealed; burn held at Loop 7 stage 4; grey morning light, no new damage';
  p.exposure = 1.55;
  p.hemi = { sky: '#3c3b47', ground: '#0e0e12', intensity: 0.16 };
  p.fog = { color: '#25252d', density: 0.006 }; p.background = '#111116';
  p.fluor = { color: P.fluorDying, fixtures: [0.0, 0.0, 0.22, 0.0], modes: ['dead', 'dead', 'steady', 'dead'], lightFix: 2, lightIntensity: 5.0, glow: 0.2, cone: 0.2 };
  p.accent = { kind: 'bounce', color: P.flashCore, intensity: 0.0 }; p.exitSign = 0.0;
  p.mist = { color: '#1a1a22', opacity: 0.0 }; p.glass = null;
  p.ash = DUST(180, 0.14);
  p.post = { grain: 0.03, vignette: 0.30, ca: 0.0, bloomThreshold: 0.92, bloomStrength: 0.18, sat: 0.55, shadowTint: '#06060a', blackFloor: 0.004, contrast: 1.06, sharpen: 0.15 };
  return p;
})();

// Dread spike modifier (Attendant alert / figure vacuum). Additive on top of the active loop, eased over 0.6 s in / 2.5 s out.
export const DREAD_SPIKE = { exposure: -0.06, grain: +0.02, vignette: +0.10, ca: +0.0025, sat: -0.08, flashFlickerAmp: +0.15 };

// ---- helpers -------------------------------------------------------------
function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
// true when a colour obeys the zero-green rule: cool/neutral -> B >= R >= G ; warm -> R > G > B and G/R <= 0.62 (or very dark)
export function zeroGreenAudit(hex) {
  const [r, g, b] = rgb(hex);
  if (Math.max(r, g, b) < 24) return g <= Math.max(r, b);   // near-black: just never let G lead
  if (r > b) return g < r && g > b - 1 && (g / r <= 0.62 || r - g <= 12); // warm: amber / bone
  return b >= r && r >= g;                                    // cool: slate / fluorescent / flashlight
}
// strict checks: soot/char/ash must be cool-neutral (B >= R >= G); ember / panel / sodium accents strict amber (R > G > B, G/R <= 0.62)
export function coolAudit(hex) { const [r, g, b] = rgb(hex); return b >= r && r >= g; }
export function amberAudit(hex) { const [r, g, b] = rgb(hex); return r > g && g > b && g / r <= 0.62; }
const COOL_KEYS = /^(soot|char|blister|ashMote|tint|blisterTint)$/, AMBER_KEYS = /^(sodium|sodiumWeak|emergency|emberColor)$/;
export function auditBurnEscalation() {
  const bad = [], L = LOOP_LIGHTING_PRESETS, inR = (v, a, b) => v >= a && v <= b;
  for (let n = 1; n <= 7; n++) {
    const p = L[n], b = p.burn, a = p.ash, q = `loop.${n}.`;
    if (!b || !a) { bad.push(`${q}burn/ash missing`); continue; }
    for (const k of ['upperMul', 'lowerMul', 'ceilingMul', 'plumeMul']) if (!inR(b.soot[k], 0.1, 1.0)) bad.push(`${q}burn.soot.${k} out of [0.1,1]`);
    if (!inR(b.char.mul, 0.1, 1.0)) bad.push(`${q}burn.char.mul out of [0.1,1]`);
    if (b.stage > 0) {
      if (!inR(b.rough.soot, 0.90, 0.96) || !inR(b.rough.char, 0.90, 0.96)) bad.push(`${q}burn.rough soot/char outside 0.90-0.96`);
      if (!inR(b.rough.blister, 0.12, 0.22) || !inR(b.rough.ashStreak, 0.12, 0.22)) bad.push(`${q}burn.rough blister/ashStreak outside 0.12-0.22`);
    }
    if (n < 4 && b.stage !== 0) bad.push(`${q}burn must not start before Loop 4`);
    if (n >= 4 && n <= 6 && !a.enabled) bad.push(`${q}ash motes required in Loops 4-6`);
    if (n === 7 && !(a.clearAtR9 && a.clearAtR9.mode === 'drop')) bad.push(`${q}ash must clear abruptly at the R9 glass`);
    if (n === 7 && !(p.glass && b.char.glassMargin > 0)) bad.push(`${q}R9 glass must stay untouched by char`);
    if (n > 4) { const o = L[n - 1].burn; // escalation: never lighter than the previous loop
      for (const k of ['upperMul', 'ceilingMul', 'plumeMul']) if (b.soot[k] > o.soot[k] + 1e-6) bad.push(`${q}burn.soot.${k} lighter than loop ${n - 1}`);
      if (b.char.mul > o.char.mul + 1e-6 || b.stage <= o.stage) bad.push(`${q}burn.char does not escalate`); }
  }
  { const a = L[8], b7 = L[7]; if (!a) bad.push('loop.8 preset missing'); else if (a.burn.stage !== b7.burn.stage || a.burn.char.mul !== b7.burn.char.mul) bad.push('loop.8 burn must hold the Loop 7 state'); }
  return bad;
}
export function auditAllPresets() {
  const bad = [];
  const walk = (o, path) => { for (const k in o) { const v = o[k]; if (typeof v === 'string' && v[0] === '#') {
      if (!zeroGreenAudit(v)) bad.push(`${path}${k}=${v}`);
      if (COOL_KEYS.test(k) && /(^palette\.|burn\.)/.test(path + k) && !coolAudit(v)) bad.push(`${path}${k}=${v} (soot/char must be B>=R>=G)`);
      if (k === 'ashMote' || (k === 'color' && /ash\.$/.test(path))) { if (!coolAudit(v)) bad.push(`${path}${k}=${v} (ash must be B>=R>=G)`); }
      if (AMBER_KEYS.test(k) && !amberAudit(v)) bad.push(`${path}${k}=${v} (amber must be G/R<=0.62)`);
    } else if (v && typeof v === 'object') walk(v, `${path}${k}.`); } };
  walk(QH_PALETTE, 'palette.'); walk(LOOP_LIGHTING_PRESETS, 'loop.'); walk(QH_TIERS, 'tier.');
  for (const k in QH_TIERS) if (!amberAudit(QH_TIERS[k].bloom.halationTint)) bad.push(`tier.${k}.bloom.halationTint must be strict amber`);
  if (!QH_TIERS[DEFAULT_TIER] || DEFAULT_TIER !== 'cinematic30') bad.push('default tier must be cinematic30');
  return bad.concat(auditBurnEscalation());
}
// numeric lerp of two presets (colour strings snap at t >= 0.5) for loop-transition blends
export function lerpPreset(a, b, t) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (Array.isArray(a)) return a.map((v, i) => lerpPreset(v, b[i], t));
  if (a && typeof a === 'object') { const o = {}; for (const k in a) o[k] = k in b ? lerpPreset(a[k], b[k], t) : a[k]; return o; }
  return t < 0.5 ? a : b;
}
