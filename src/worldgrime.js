// World-space grime layer for the corridor shell (overhaul step 1; plan: story/VISUAL_OVERHAUL_PREPROD.md section 3.6).
// Chained AFTER detile.js (same onBeforeCompile pattern as grime.js / detile.js: keep prev, append to customProgramCacheKey).
// Fixes the visibly repeating per-tile ceiling stains: (1) flatten the baked per-tile stain INSIDE each tile (grid border / T-bar untouched, so the
// grid stays), (2) lay low-frequency world-space blotches, iso-contour water rings and a rust tint drift on top (they cross tiles and T-bars),
// walls: ceiling drips of varying length + damp low on the wall. No new textures, no new draw calls; reuses detile's world-position varying vDTW.
// Overhaul M2 adds (same file, same world position): (a) the burn field for Loops 4-7: world-space, distance from the TR9/R9 epicentre (-2.60, -21.60),
// warped by 6 m noise so it creeps instead of forming a circle; ceiling soot streaked along the corridor, baseboard char band + soot fingers + blister cells on walls,
// radial ash streaks on floors; radius/intensity follow the loop's burn stage (4 -> 22 m). Material only (rings 6/12/20 m of loop_blueprint s8 are the stage radii).
// (b) low height fog: extra fog that is thickest at floor level, tinted from the loop fog colour, folded into fog_fragment of the shell (no extra pass).
// iOS/Metal safety as detile.js: fract hashes (no sin), no pow on possible zeros, finite guard on the result. Zero-green: stain tint is warm rust (G/R <= 0.62).
import * as THREE from 'three';

export const WGRIME = { uWGrime: { value: 1.0 }, uWStage: { value: 0.0 }, uWHFog: { value: 0.0 }, uWHFCol: { value: new THREE.Color('#1c1c26') }, uWAO: { value: 1.0 }, uWWet: { value: 1.0 } }; // uWAO: cheap analytic corner AO (?ao=0 disables); uWWet: loop wet amount (preset floor.wet) // uWGrime: 0 = old look (?grime=0)
const HFOG = { 1: 0.030, 2: 0.035, 3: 0.040, 4: 0.050, 5: 0.020, 6: 0.075, 7: 0.035, 8: 0.020 }; // low-fog gain per loop (L5 wrong-clean lowest, L6 thickest)
export function setWorldGrimeLoop(PS, loop) { // called from Engine.applyPreset (also every frame of the seam lerp: cheap uniform writes)
  WGRIME.uWStage.value = (PS.burn && PS.burn.stage) || 0; WGRIME.uWHFog.value = (HFOG[loop] ?? 0.03);
  WGRIME.uWWet.value = (PS.floor && PS.floor.wet != null) ? PS.floor.wet : 1.0;
  WGRIME.uWHFCol.value.set((PS.fog && PS.fog.color) || '#0b0b10').lerp(new THREE.Color('#2a2a36'), 0.55);
}

const GLSL = `
uniform float uWGrime; uniform float uWAO; uniform float uWWet; uniform float uWStage; uniform float uWHFog; uniform vec3 uWHFCol;
float wgH2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wgN2(vec2 p){ vec2 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
  return mix(mix(wgH2(i), wgH2(i + vec2(1.0, 0.0)), q.x), mix(wgH2(i + vec2(0.0, 1.0)), wgH2(i + vec2(1.0, 1.0)), q.x), q.y); }
float wgFbm(vec2 p){ return wgN2(p) * 0.5 + wgN2(p * 2.03 + 3.1) * 0.3 + wgN2(p * 4.1 + 7.7) * 0.2; }
// burn field: 0 outside, 1 at the TR9 / R9 epicentre; radius grows with the stage (stage 1 -> 5 m, stage 4 -> 22 m); warped so it creeps unevenly
float wgBurn(vec3 P){
  float st = uWStage; if (st < 0.05) return 0.0;
  float R = mix(5.0, 22.0, clamp((st - 1.0) / 3.0, 0.0, 1.0));
  float d = length(P.xz - vec2(-2.6, -21.6)) + (wgFbm(P.xz * 0.35 + 5.0) - 0.5) * 6.0;
  return (1.0 - smoothstep(R * 0.12, R, d)) * clamp(st, 0.0, 1.0);
}
// M4: ceiling around every fixture stays cleaner (stains cluster away from the lamp), so the lit ceiling pool keeps its glow
float wgFxClean(vec2 p){ float m = 0.0; m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(0.00, -6.20)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(0.00, -14.50)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(0.00, -23.00)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(0.00, -31.00)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(4.50, -35.50)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(0.00, 1.40)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(6.30, -40.90)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(7.45, -38.10)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(0.00, -35.50)))); m = max(m, 1.0 - smoothstep(0.5, 2.8, length(p - vec2(2.70, -2.40)))); return m; }
float wgBurnI(){ return 0.40 + 0.60 * clamp((uWStage - 1.0) / 3.0, 0.0, 1.0); }
`;

const CEIL = `
  {
    vec3 P = vDTW; vec3 c = diffuseColor.rgb; float G = clamp(uWGrime, 0.0, 1.0);
    vec2 fe = min(fract(vMapUv), 1.0 - fract(vMapUv)); float inner = smoothstep(0.04, 0.07, min(fe.x, fe.y));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= mix(1.0, clamp(0.26 / max(lum, 1e-3), 0.75, 1.5), 0.45 * inner * G);      // flatten the baked per-tile stain; pores stay
    float g1 = wgFbm(P.xz * vec2(0.20, 0.15) + 2.0);                              // 4-6 m blotches
    float g2 = wgFbm(P.xz * vec2(0.85, 0.50) + 11.0);                             // ~1 m patches
    float g3 = wgN2(P.xz * vec2(3.0, 1.1) + 4.0);
    float fxc = wgFxClean(P.xz);
    float stain = clamp(smoothstep(0.40, 0.70, g1) * 0.85 + smoothstep(0.56, 0.82, g2) * 0.30, 0.0, 1.0) * (1.0 - 0.75 * fxc);
    float ring = 1.0 - smoothstep(0.0, 0.03, abs(g1 - 0.56));                     // water ring at the edge of the big blotches
    c *= mix(1.0, 0.68, stain * G);                                                // M4: was 0.45; stains no longer eat the light around a fixture
    c = mix(c, c * vec3(0.80, 0.46, 0.30) * 1.35, stain * 0.50 * G);              // rust tint, G/R 0.58
    c *= 1.0 - 0.28 * ring * smoothstep(0.35, 0.70, g1) * G;
    c *= mix(1.0, 0.88, g3 * 0.5 * G);
    float bf = wgBurn(P); if (bf > 0.001) { float sk = 0.35 + 0.65 * wgN2(vec2(P.x * 3.0, P.z * 0.5)); c *= 1.0 - 0.60 * bf * wgBurnI() * sk; }   // soot streaked along the corridor / vents
    { float inSp = step(abs(P.x), 1.45) * step(-34.0, P.z) * step(P.z, 0.0);                                    // cheap AO: ceiling darkens into the wall/ceiling corner of the spine
      c *= 1.0 - 0.30 * uWAO * inSp * smoothstep(0.85, 1.40, abs(P.x)); }
    diffuseColor.rgb = max(c, vec3(0.0));
    if (qhBad(diffuseColor.r) || qhBad(diffuseColor.g) || qhBad(diffuseColor.b)) diffuseColor.rgb = vec3(0.0);
  }`;

const WALL = `
  {
    vec3 P = vDTW; vec3 c = diffuseColor.rgb; float G = clamp(uWGrime, 0.0, 1.0);
    float horiz = P.x + P.z; float h = clamp(P.y / 2.8, 0.0, 1.0);
    float damp = wgFbm(vec2(horiz * 0.30, h * 1.3) + 3.0);
    c *= mix(1.0, 0.60, smoothstep(0.45, 0.80, damp) * (1.0 - smoothstep(0.0, 0.5, h)) * G);
    float col = wgN2(vec2(horiz * 7.0, 1.0)); float len = wgN2(vec2(horiz * 2.1, 5.0));
    float drip = smoothstep(0.62, 0.88, col) * smoothstep(0.30 + 0.55 * len, 0.95, h);
    c *= 1.0 - 0.50 * drip * G;
    c *= 1.0 - uWAO * (0.22 * (1.0 - smoothstep(0.0, 0.40, P.y)) + 0.20 * smoothstep(2.05, 2.75, P.y));         // cheap AO: floor contact + ceiling corner
    float bf = wgBurn(P);
    if (bf > 0.001) { float I = wgBurnI(); float n = wgN2(vec2(horiz * 9.0, 2.0)); float hb = 0.16 + 0.20 * n + 0.07 * uWStage;
      float band = (1.0 - smoothstep(hb - 0.03, hb + 0.03, P.y)) * bf; c = mix(c, vec3(0.012, 0.012, 0.015), clamp(band * 1.2 * I, 0.0, 1.0) * 0.92);         // charred baseboard
      float fin = smoothstep(0.50, 0.85, wgN2(vec2(horiz * 5.0, 3.0))) * (0.4 + 0.6 * wgN2(vec2(horiz * 1.7, 8.0)));
      c *= 1.0 - 0.65 * clamp(bf * I * smoothstep(0.40, 1.0, h) * (0.35 + 0.65 * fin), 0.0, 1.0);                                                                    // soot fingers down from the ceiling
      float bl = wgN2(vec2(horiz, P.y) * 13.0); c = mix(c, c * 0.45, smoothstep(0.64, 0.72, bl) * bf * step(1.5, uWStage) * (1.0 - smoothstep(0.5, 0.95, h)) * 0.8); }  // blister cells (stage 2+)
    diffuseColor.rgb = max(c, vec3(0.0));
    if (qhBad(diffuseColor.r) || qhBad(diffuseColor.g) || qhBad(diffuseColor.b)) diffuseColor.rgb = vec3(0.0);
  }`;

const FLOOR = `
  float wgWetM = 0.0;
  {
    vec3 P = vWGW; vec3 c = diffuseColor.rgb; float bf = wgBurn(P);
    if (bf > 0.001) { vec2 r = P.xz - vec2(-2.6, -21.6); float ang = atan(r.y, r.x + 1e-3); float stk = smoothstep(0.50, 0.82, wgN2(vec2(ang * 10.0, length(r) * 0.12)));
      c *= 1.0 - (0.55 * stk + 0.25) * bf * wgBurnI(); }                                   // dark streaks radiating from Room 9 along the floor
    // cheap AO: the spine floor darkens toward both walls (analytic, no texture); breakup noise keeps door thresholds from reading as a stripe
    float inSp = step(abs(P.x), 1.45) * step(-34.0, P.z) * step(P.z, 0.0);
    c *= 1.0 - 0.34 * uWAO * inSp * smoothstep(0.50, 1.40, abs(P.x)) * (0.75 + 0.25 * wgN2(vec2(P.z * 1.7, 4.0)));
    // wet mask: patchy world-space leak trails (stretched along z) instead of a uniform sheen; wet patches darken, dry floor goes matte (reflection + streaks follow roughness)
    float wn = wgFbm(P.xz * vec2(0.55, 0.16) + 21.0);
    wgWetM = smoothstep(0.42, 0.66, wn + 0.10 * smoothstep(1.1, 1.4, abs(P.x)) * inSp) * clamp(uWWet, 0.0, 1.0);   // damp gathers at the wall edge
    c *= 1.0 - 0.22 * wgWetM;
    diffuseColor.rgb = max(c, vec3(0.0));
    if (qhBad(diffuseColor.r) || qhBad(diffuseColor.g) || qhBad(diffuseColor.b)) diffuseColor.rgb = vec3(0.0);
  }`;
const FLOORR = `
  roughnessFactor = mix(max(roughnessFactor, 0.66), roughnessFactor, wgWetM);                      // dry areas lose the gloss, wet patches keep it`;
// low height fog, folded into the shell's own fog_fragment (same FogExp2 distance factor, extra term thickest at floor level)
const FOGFRAG = `
#ifdef USE_FOG
  {
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
    float hfa = exp(-max(WGP.y, 0.0) * 1.6) * (0.7 + 0.6 * wgN2(WGP.xz * 0.45 + 9.0));
    float hf = 1.0 - exp(-uWHFog * hfa * vFogDepth);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uWHFCol, clamp(hf, 0.0, 0.85) * (1.0 - fogFactor));
  }
#endif`;

export function patchWorldGrime(mat, kind) { // kind: 'ceil' | 'wall' | 'floor'; ceil/wall: call AFTER patchDetile (needs its vDTW varying); floor declares its own vWGW
  if (!mat || mat.userData.wgrimePatched) return; mat.userData.wgrimePatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r); for (const k of ['uWGrime', 'uWAO', 'uWWet', 'uWStage', 'uWHFog', 'uWHFCol']) sh.uniforms[k] = WGRIME[k];
    const fl = kind === 'floor';
    if (fl) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWGW;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ vec4 wgp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n wgp = instanceMatrix * wgp;\n#endif\n vWGW = (modelMatrix * wgp).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${fl ? 'varying vec3 vWGW;\n#define WGP vWGW' : '#define WGP vDTW'}\n${GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${kind === 'ceil' ? CEIL : kind === 'wall' ? WALL : FLOOR}`)
      .replace('#include <fog_fragment>', FOGFRAG);
    if (fl) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + FLOORR);
  };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|wgrime_' + kind;
  mat.needsUpdate = true;
}
