// Surface shaders: Lumen's approved burn/soot/char layer (lab v2, presets.burn) fused with Sculptor's qh_burn_ramp
// (uBurn rings from the Room 9 epicentre, _burnmask attribute, qh_arch_trim_burn_01 sheet). Rings keep both seam
// cells (> 20 m from uEpi) and the vestibule end of the spine untouched, so the seam never shows burn.
import * as THREE from 'three';

// Apple's Metal shader compiler uses fast-math: NaN/Inf in one channel (GGX/spot/normal-map edge cases) survives `x==x` tests and then
// round-trips through 8-bit/half-float targets as a single-channel spike -> magenta/cyan/yellow fireflies. Test the IEEE exponent bits
// (compiler can't optimise that away) and neutralise the WHOLE pixel; v1.5 zeroed only the bad channel, which itself made vivid CMY dots.
if (!THREE.ShaderChunk.__qhSafe) {
  THREE.ShaderChunk.__qhSafe = true;
  THREE.ShaderChunk.common += `
bool qhBad(float x){ return (floatBitsToUint(x) & 0x7F800000u) == 0x7F800000u; }
vec3 qhSafe(vec3 c){
  if (qhBad(c.r) || qhBad(c.g) || qhBad(c.b)) return vec3(0.0);
  c = max(c, vec3(0.0)); float m = max(c.r, max(c.g, c.b));
  return m > 64.0 ? c * (64.0 / m) : c;
}`;
  // Device-only diagnostics (headless can't reproduce Apple GPU math): ?dbg=nospec,nonorm  (comma list)
  const dbg = (typeof location !== 'undefined' && (location.search.match(/[?&]dbg=([^&]*)/) || [])[1]) || '';
  if (/nonorm/.test(dbg)) THREE.ShaderChunk.normal_fragment_maps = '';
  if (/nospec/.test(dbg)) THREE.ShaderChunk.lights_fragment_end += '\nreflectedLight.directSpecular = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);';
  THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', 'gl_FragColor = vec4( qhSafe( outgoingLight ), diffuseColor.a );');
}
const COL = (h) => new THREE.Color(h);
export const FIX_Z = [-6.2, -14.5, -23.0, -31.0];
export const BURN = {
  uSoot: { value: new THREE.Vector4(1, 1, 1, 1) }, uSootY0: { value: 1.5 }, uSootTint: { value: COL('#0d0d12') },
  uChar: { value: new THREE.Vector4(0, 1, 0, 0) }, uBlister: { value: 0 }, uBlisterTint: { value: COL('#3c3c47') },
  uR9C: { value: new THREE.Vector3(-2.1, 1.45, -20.1) }, uGlassRect: { value: new THREE.Vector4(0, -9, 0, 0) },
  uFloorAsh: { value: new THREE.Vector2(0, 1) }, uRoughB: { value: new THREE.Vector4(0.9, 0.96, 0.18, 0.2) },
  uEmber: { value: new THREE.Vector3() }, uBFix: { value: new THREE.Vector4(...FIX_Z) }, uBurnOn: { value: 0 },
  uBurn: { value: 0 }, uEpi: { value: new THREE.Vector2(-2.6, -21.6) }, uRings: { value: new THREE.Vector3(6, 12, 20) }, tBurn: { value: null },
};
export const FLOOR = { uFixZ: { value: new THREE.Vector4(...FIX_Z) }, uFixI: { value: new THREE.Vector4() }, uH: { value: 2.72 }, uStreak: { value: new THREE.Vector3() },
  tFloorRef: { value: null }, uFRM: { value: new THREE.Matrix4() }, uFRI: { value: 0 }, uFRTexel: { value: new THREE.Vector2(1, 1) } };
const BURN_GLSL = `
uniform vec4 uSoot; uniform float uSootY0; uniform vec3 uSootTint; uniform vec4 uChar; uniform float uBlister; uniform vec3 uBlisterTint; uniform vec3 uR9C; uniform vec4 uGlassRect;
uniform vec2 uFloorAsh; uniform vec4 uRoughB; uniform vec3 uEmber; uniform vec4 uBFix; uniform float uBurnOn; varying vec3 vBW; varying vec3 vBurnMask;
uniform float uBurn; uniform vec2 uEpi; uniform vec3 uRings; uniform sampler2D tBurn;
float bh3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
float bn3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(mix(bh3(i),bh3(i+vec3(1,0,0)),f.x),mix(bh3(i+vec3(0,1,0)),bh3(i+vec3(1,1,0)),f.x),f.y),mix(mix(bh3(i+vec3(0,0,1)),bh3(i+vec3(1,0,1)),f.x),mix(bh3(i+vec3(0,1,1)),bh3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float qhRingK(float r){ return r < uRings.x ? 0.0 : (r < uRings.y ? 0.75 : (r < uRings.z ? 1.5 : 99.0)); }
float qhRingW(float r){ return r < uRings.x ? 1.0 : (r < uRings.y ? 0.85 : (r < uRings.z ? 0.6 * (1.0 - smoothstep(uRings.z - 3.0, uRings.z, r)) : 0.0)); }`;
export function patchSafeRough(mat, minR = 0.08) {
  if (!mat || mat.userData.safeRough) return; mat.userData.safeRough = true;
  if (mat.roughness != null) mat.roughness = Math.max(mat.roughness, minR);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n  roughnessFactor = max(roughnessFactor, ${minR.toFixed(3)});`);
  };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|sr' + minR;
}
// Ceiling-plane materials (acoustic tile, plaster, T-bar, plenum, troffer enamel, vents). Forensics v1.6: qh_ceiling_tile / tbar / troffer
// enamel / vent ship metallicFactor 1.0 with a JPEG-packed ORM whose metal channel spikes to 0.6-1.0 (tile p99 0.61, tbar p99 0.85) at
// roughness 0.40-0.50, and JPEG normal maps whose texels range 0.29-1.37 in length with z down to -0.18 (pointing INTO the surface).
// The 4 pooled troffer PointLights hang 0.6 m under the ceiling, so the lit halo is lit at grazing angles: albedo-tinted metal speculars +
// inverted normals there = per-texel coloured sparkle on Apple GPUs. Painted ceilings are dielectric and matte, so make them so.
export function patchCeiling(mat, { minR = 0.7, nScale = 0.5 } = {}) {
  if (!mat || mat.userData.ceilPatched) return; mat.userData.ceilPatched = true;
  mat.metalness = 0; mat.metalnessMap = null;
  mat.roughness = Math.max(mat.roughness ?? 1, minR);
  if (mat.normalScale) mat.normalScale.multiplyScalar(nScale);
  mat.needsUpdate = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n  roughnessFactor = max(roughnessFactor, ${minR.toFixed(3)});`)
      // keep the mapped normal in the geometric hemisphere (>= ~60 deg from the surface) and finite
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { float qnd = dot(normal, nonPerturbedNormal);
    if (qhBad(normal.x) || qhBad(normal.y) || qhBad(normal.z) || dot(normal, normal) < 1e-4) normal = nonPerturbedNormal;
    else if (qnd < 0.5) normal = normalize(normal + nonPerturbedNormal * (0.5 - qnd) * 2.0); }`)
      // a matte painted ceiling's direct specular never exceeds its diffuse: no per-texel glints, and neutral (light-coloured) only
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(dot(reflectedLight.directDiffuse, vec3(0.3333)) * 0.75 + 0.002));`);
  };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|ceil' + minR;
}
export const CEILING_MATS = {
  qh_ceiling_tile: { minR: 0.75, nScale: 0.45 }, qh_ceiling_plaster: { minR: 0.75, nScale: 0.5 }, qh_plenum_dark: { minR: 0.7, nScale: 0.5 },
  qh_ceiling_tbar: { minR: 0.5, nScale: 0.6 }, qh_troffer_enamel_rust: { minR: 0.5, nScale: 0.6 }, qh_vent: { minR: 0.5, nScale: 0.6 }, qh_vent_char: { minR: 0.6, nScale: 0.6 },
};
export function patchBurn(mat, kind) { // kind: 0 wall/prop, 1 ceiling, 2 floor, 3 door/frame
  if (mat.userData.burnPatched) return; mat.userData.burnPatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, BURN);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBW; varying vec3 vBurnMask; attribute vec3 _burnmask;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBurnMask = _burnmask;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n{ vec4 bwp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n bwp = instanceMatrix * bwp;\n#endif\n vBW = (modelMatrix * bwp).xyz; }');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nconst int BURN_KIND = ${kind};\n${BURN_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  float bSootAmt = 0.0, bCharM = 0.0, bBlis = 0.0, bAsh = 0.0, bEmb = 0.0, bRampR = 0.0;
  if (uBurnOn > 0.5) {
    vec3 bP = vBW; float rr = distance(bP.xz, uEpi); float ringW = qhRingW(rr);
    if (ringW > 0.0) {
    // Sculptor ramp (qh_arch_trim_burn_01 rows: soot / blistered / scorched), biased by _burnmask
    float local = clamp(uBurn - qhRingK(rr), 0.0, 4.0) + 0.35 * vBurnMask.r + 0.25 * vBurnMask.g + 0.5 * vBurnMask.b - 0.4;
    local = clamp(local, 0.0, 4.0);
    if (local > 0.001 && BURN_KIND != 2) {
      float row = clamp(ceil(min(local, 3.0)), 1.0, 3.0);
      vec2 buv = vec2(fract((BURN_KIND == 1 ? bP.x : bP.x + bP.z) * 0.5), (row - 1.0 + fract(bP.y * 0.36 + (BURN_KIND == 1 ? bP.z * 0.5 : 0.0))) / 3.0);
      vec4 bs = texture2D(tBurn, buv); float bt = smoothstep(row - 1.0, row, min(local, 3.0)) * bs.a * 0.85;
      vec3 bc = bs.rgb; bc.g = min(bc.g, max(bc.r, bc.b));
      diffuseColor.rgb = mix(diffuseColor.rgb, bc, bt); bRampR = bt;
      diffuseColor.rgb *= mix(1.0, 0.28, smoothstep(3.0, 4.0, local));
    }
    // Lumen soot / char / blister / floor ash (presets.burn), ring-weighted
    float bH = clamp((bP.y - uSootY0) / max(2.8 - uSootY0, 0.05), 0.0, 1.0);
    float bN = bn3(bP * vec3(2.1, 0.55, 2.1)) * 0.6 + bn3(bP * 7.0) * 0.4;
    float bMul = BURN_KIND == 1 ? uSoot.z : (BURN_KIND == 2 ? 1.0 : mix(uSoot.y, uSoot.x, bH * bH));
    bMul *= mix(1.0, 0.7 + 0.6 * bN, 1.0 - bMul);
    float plume = 0.0;
    for (int i = 0; i < 4; i++) plume = max(plume, 1.0 - smoothstep(0.0, 1.25, length(vec2(bP.x * 0.9, (bP.z - uBFix[i]) * 0.75))));
    bMul *= mix(1.0, uSoot.w, plume * smoothstep(1.7, 2.6, bP.y));
    bMul = mix(1.0, clamp(bMul, 0.05, 1.0), ringW); bSootAmt = 1.0 - bMul;
    float r9 = uChar.w > 0.0 ? 1.0 - smoothstep(uChar.w * 0.4, uChar.w, distance(bP * vec3(1.0, 0.8, 1.0), uR9C * vec3(1.0, 0.8, 1.0))) : 0.0;
    float cov = clamp(uChar.x * (0.55 + 0.8 * bH) * ringW + uChar.z * r9, 0.0, 1.0);
    float cN = bn3(bP * 2.6) * 0.55 + bn3(bP * 9.5) * 0.3 + bn3(bP * 31.0) * 0.15;
    float inGlass = step(abs(bP.z - uGlassRect.x), uGlassRect.z * 0.5) * step(abs(bP.y - uGlassRect.y), uGlassRect.w * 0.5) * step(bP.x, -1.95) * step(-2.25, bP.x);
    float notFloor = BURN_KIND == 2 ? 0.0 : 1.0;
    bCharM = smoothstep(1.0 - cov, 1.0 - cov + 0.05, cN) * (1.0 - inGlass) * notFloor * step(0.001, cov);
    float edge = smoothstep(1.0 - cov - 0.11, 1.0 - cov - 0.015, cN) * (1.0 - bCharM) * notFloor * step(0.001, cov);
    bBlis = edge * smoothstep(0.45, 0.7, bn3(bP * 38.0)) * uBlister * (1.0 - inGlass) * (BURN_KIND == 1 ? 0.0 : 1.0);
    vec3 c = diffuseColor.rgb; float lu = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 tn = uSootTint / max(uSootTint.b, 1e-4);
    c = mix(c, vec3(lu) * tn, bSootAmt); c *= bMul;
    float crack = 1.0 - smoothstep(0.0, 0.07, abs(bn3(bP * vec3(13.0, 17.0, 13.0)) * 2.0 - 1.0));
    vec3 charC = vec3(lu) * tn * uChar.y * (1.0 - 0.6 * crack);
    c = mix(c, charC, bCharM);
    c = mix(c, uBlisterTint * (0.55 + 0.45 * bn3(bP * 60.0)) * 0.35, bBlis * 0.85);
    bEmb = bCharM * smoothstep(0.55, 1.0, crack) * smoothstep(0.35, 0.85, r9) * step(bP.y, 2.3) * smoothstep(0.55, 0.75, bn3(bP * 1.7));
    if (BURN_KIND == 2) { bAsh = ringW * smoothstep(1.0 - uFloorAsh.x, 1.0 - uFloorAsh.x + 0.12, bn3(vec3(bP.x * 1.6, 3.0, bP.z * 0.33)) * 0.7 + bn3(bP * 6.0) * 0.3); c *= mix(1.0, uFloorAsh.y, bAsh); c = mix(c, vec3(dot(c, vec3(0.3333))) * tn, bAsh * 0.7); }
    c.g = min(c.g, max(c.r, c.b));
    diffuseColor.rgb = c;
    }
  }`)
      .replace('#include <metalnessmap_fragment>', `
  if (uBurnOn > 0.5) {
    roughnessFactor = mix(roughnessFactor, 0.92, bRampR);
    roughnessFactor = mix(roughnessFactor, uRoughB.x, clamp(bSootAmt * 1.6, 0.0, 1.0) * (BURN_KIND == 2 ? 0.0 : 1.0));
    roughnessFactor = mix(roughnessFactor, uRoughB.y, bCharM);
    roughnessFactor = mix(roughnessFactor, uRoughB.z, clamp(bBlis * 1.5, 0.0, 1.0));
    roughnessFactor = mix(roughnessFactor, uRoughB.w, bAsh);
  }
#include <metalnessmap_fragment>`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += uEmber * bEmb;`);
  };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|burn' + kind;
}
// wet floor: fixture streaks + optional half-res planar reflection (cinematic30), applied on top of burn
export function patchFloor(mat, planar, puddleRoughMul) {
  if (mat.userData.floorPatched) return; mat.userData.floorPatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, FLOOR);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform vec4 uFixZ; uniform vec4 uFixI; uniform float uH; uniform vec3 uStreak; uniform sampler2D tFloorRef; uniform mat4 uFRM; uniform float uFRI; uniform vec2 uFRTexel;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n  roughnessFactor = roughnessFactor < 0.34 ? roughnessFactor * ${puddleRoughMul.toFixed(2)} : roughnessFactor;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float wet = smoothstep(0.30, 0.10, roughnessFactor); float acc = 0.0;
    float inSpine = step(abs(vBW.x), 1.4) * step(vBW.z, 0.0) * step(-34.0, vBW.z);
    for (int k = 0; k < 4; k++) {
      float fz = uFixZ[k]; float t = cameraPosition.y / (cameraPosition.y + uH);
      vec2 P = vec2(cameraPosition.x * (1.0 - t), cameraPosition.z + t * (fz - cameraPosition.z));
      float dx = (vBW.x - P.x) / (0.14 + 0.05 * abs(P.y - cameraPosition.z) * 0.05);
      float dz = (vBW.z - P.y) / (0.62 * t + 0.35);
      dx += normal.x * 2.2; dz += normal.z * 1.5;
      acc += exp(-dx * dx) * exp(-pow(abs(dz), 4.0)) * uFixI[k] * (1.0 / (1.0 + 0.07 * abs(P.y - cameraPosition.z)));
    }
    totalEmissiveRadiance += uStreak * acc * wet * 0.7 * inSpine;
    ${planar ? `if (uFRI > 0.0 && abs(vBW.y) < 0.02) {
      vec4 fp = uFRM * vec4(vBW, 1.0); vec2 fuv = fp.xy / fp.w + normal.xy * 0.018;
      float wr = smoothstep(0.42, 0.06, roughnessFactor); float rad = 1.0 + roughnessFactor * 14.0;
      vec3 rc = texture2D(tFloorRef, fuv).rgb * 0.36;
      rc += texture2D(tFloorRef, fuv + vec2( 1.0,  0.6) * uFRTexel * rad).rgb * 0.16; rc += texture2D(tFloorRef, fuv + vec2(-1.0, -0.6) * uFRTexel * rad).rgb * 0.16;
      rc += texture2D(tFloorRef, fuv + vec2(-0.6,  1.0) * uFRTexel * rad * 1.8).rgb * 0.16; rc += texture2D(tFloorRef, fuv + vec2( 0.6, -1.0) * uFRTexel * rad * 1.8).rgb * 0.16;
      float NdV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
      totalEmissiveRadiance += rc * (0.04 + 0.96 * pow(1.0 - NdV, 5.0)) * (0.18 + 0.82 * wr) * uFRI;
    }` : ''}
  }`);
  };
  const pk = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => pk() + '|floor' + (planar ? 'P' : '');
}
export function setBurnFromPreset(PS, loop) {
  const BU = PS.burn; const B = BURN;
  B.uSoot.value.set(BU.soot.upperMul, BU.soot.lowerMul, BU.soot.ceilingMul, BU.soot.plumeMul); B.uSootY0.value = BU.soot.y0; B.uSootTint.value.set(BU.soot.tint);
  B.uChar.value.set(BU.char.coverage, BU.char.mul, BU.char.r9Coverage, BU.char.r9Radius); B.uBlister.value = BU.char.blister; B.uBlisterTint.value.set(BU.char.blisterTint);
  const G = PS.glass; B.uGlassRect.value.set(G ? G.z : 0, G ? G.centerY : -9, G ? G.width + 2 * BU.char.glassMargin : 0, G ? G.height + 2 * BU.char.glassMargin : 0);
  B.uFloorAsh.value.set(BU.floor.ashStreak, BU.floor.ashMul); B.uRoughB.value.set(BU.rough.soot, BU.rough.char, BU.rough.blister, BU.rough.ashStreak);
  B.uEmber.value.set(...new THREE.Color(BU.char.emberColor).multiplyScalar(BU.char.emberSeam * 3.0 * 2.5).toArray());
  B.uBurnOn.value = BU.stage > 0 ? 1 : 0; B.uBurn.value = BU.stage;
}
// which shader family a GLB material gets (by Sculptor's material names)
const NO_BURN = /tube_emissive|glass|exit_sign|exit_face|lamp_bulb|crt|vu_meter|lcd|led|skin|nurse_dress|gown|hair|face_|lens|decals|tape_label|chalk|slate|printer|cal_card|doc_|polaroid|keyboard_labels|dicta|recorder|qh_deck_(atlas|screen)|flashlight|mic_black|hp_|lamp_red|lamp_amber|firepanel_face/;
export function burnKindFor(name) {
  if (NO_BURN.test(name)) return -1;
  if (/floor|vct|quarry|stair/.test(name)) return 2;
  if (/ceiling|plenum|tbar/.test(name)) return 1;
  if (/door|frame/.test(name)) return 3;
  return 0;
}

// ---------------------------------------------------------------- weathered 12-inch hospital VCT (slate-blue / charcoal checker)
// Albedo is authored so no texel is green-dominant (G is never the highest channel by a visible margin).
export const VCT_TILE_M = 0.305; // 12-inch institutional tile
const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const clamp8 = (v) => v < 0 ? 0 : v > 255 ? 255 : v;
const safeRgb = (r, g, b) => { r = clamp8(r); g = clamp8(g); b = clamp8(b); if (g > r + 8 && g > b + 8) g = Math.max(r, b); return [r, g, b]; };
function hash2(x, y) { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x, y, o = 4) { let v = 0, a = 0.5, f = 1, s = 0; for (let i = 0; i < o; i++) { v += a * vnoise(x * f, y * f); s += a; a *= 0.5; f *= 2; } return v / s; }

export function makeVctTextures(aniso = 8) {
  const N = 2048, TILES = 8, TS = N / TILES; // 256 px / 0.305 m
  const alb = document.createElement('canvas'); alb.width = alb.height = N; const a = alb.getContext('2d', { willReadFrequently: true });
  const img = a.createImageData(N, N); const A = img.data;
  const H = new Float32Array(N * N); const Rgh = new Uint8ClampedArray(N * N);
  const LIGHT = [hex(0x4c5866), hex(0x3e4a58), hex(0x455262), hex(0x384452)];
  const DARK = [hex(0x22272f), hex(0x1b2028), hex(0x1e232b), hex(0x171b22)];
  const FLECK = [hex(0xc8c4be), hex(0x8a919a), hex(0x1a1d22), hex(0x6a7380), hex(0x5a5048), hex(0x9aa0a8)];
  for (let ty = 0; ty < TILES; ty++) for (let tx = 0; tx < TILES; tx++) {
    const light = ((tx + ty) & 1) === 0;
    const pal = light ? LIGHT : DARK;
    const tv = hash2(tx * 13.1, ty * 7.7);
    const base = pal[Math.floor(tv * pal.length) % pal.length];
    const shift = (hash2(tx + 2.2, ty + 5.5) - 0.5) * (light ? 16 : 10);
    const br = base[0] + shift, bg = base[1] + shift * 0.85, bb = base[2] + shift * 0.7;
    const wax = 0.18 + hash2(tx * 3.1, ty * 9.4) * 0.12;
    const stain = hash2(tx * 0.7 + 4, ty * 1.9 + 2);
    const stainR = 0.18 + hash2(tx + 8, ty + 3) * 0.28;
    const stainX = 0.2 + hash2(tx + 1, ty + 9) * 0.6, stainZ = 0.2 + hash2(tx + 6, ty + 4) * 0.6;
    const scuffA = hash2(tx * 2.4, ty * 5.1);
    for (let ly = 0; ly < TS; ly++) for (let lx = 0; lx < TS; lx++) {
      const px = tx * TS + lx, py = ty * TS + ly, i = py * N + px;
      const u = (lx + 0.5) / TS, v = (ly + 0.5) / TS;
      const edge = Math.min(u, v, 1 - u, 1 - v);
      const groutW = 0.034; const grout = Math.max(0, 1 - edge / groutW);
      const bevel = Math.max(0, 1 - edge / 0.07);
      // height: recessed grout, slightly crowned tile, micro bump
      const micro = (fbm(px * 0.17, py * 0.17, 3) - 0.5) * 0.08;
      const crown = 0.06 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      H[i] = (1 - Math.pow(grout, 0.55)) * (0.72 + crown) + micro * (1 - grout) - grout * 0.55;
      // albedo
      let r = br, g = bg, b = bb;
      const n1 = fbm(px * 0.09 + tx * 5, py * 0.09 + ty * 3, 4);
      const n2 = fbm(px * 0.35, py * 0.35, 2);
      const mott = (n1 - 0.5) * (light ? 14 : 9) + (n2 - 0.5) * 6;
      r += mott; g += mott * 0.9; b += mott * 0.8;
      // terrazzo flecks
      const fh = hash2(Math.floor(px / 2) * 0.37 + tx, Math.floor(py / 2) * 0.61 + ty);
      if (fh > 0.965) { const fc = FLECK[Math.floor(hash2(px, py) * FLECK.length) % FLECK.length]; const k = 0.55 + hash2(py, px) * 0.45; r = r + (fc[0] - r) * k; g = g + (fc[1] - g) * k; b = b + (fc[2] - b) * k; H[i] += (fh - 0.98) * 1.2; }
      else if (fh > 0.92) { const fc = FLECK[Math.floor(hash2(px + 3, py) * FLECK.length) % FLECK.length]; const k = 0.25; r += (fc[0] - r) * k; g += (fc[1] - g) * k; b += (fc[2] - b) * k; }
      // scuff / wax scratches
      if (scuffA > 0.35) {
        const ang = hash2(tx + 0.3, ty + 0.8) * 6.28; const ca = Math.cos(ang), sa = Math.sin(ang);
        const q = (u - 0.5) * ca + (v - 0.5) * sa; const d = Math.abs(-(u - 0.5) * sa + (v - 0.5) * ca);
        const band = Math.exp(-d * d * 220) * Math.max(0, 1 - Math.abs(q) * 1.6) * (0.35 + 0.65 * scuffA);
        if (band > 0.02) { const dir = hash2(tx, ty + 11) > 0.5 ? -22 : 16; r += dir * band; g += dir * 0.9 * band; b += dir * 0.8 * band; }
      }
      // damp stain blotch
      if (stain > 0.55) {
        const dx = (u - stainX) / stainR, dy = (v - stainZ) / (stainR * (0.7 + hash2(ty, tx) * 0.6));
        const blot = Math.exp(-(dx * dx + dy * dy) * (1.6 + fbm(u * 6, v * 6, 2))) * (stain - 0.55) * 1.8;
        if (blot > 0.02) { r -= 28 * blot; g -= 24 * blot; b -= 16 * blot; b += 4 * blot; }
      }
      // grout
      if (grout > 0) { const gk = Math.min(1, grout * 1.15); r = r + (0x15 - r) * gk; g = g + (0x18 - g) * gk; b = b + (0x1c - b) * gk; }
      // worn edges slightly lighter / duller
      r += bevel * 6; g += bevel * 5; b += bevel * 5;
      const col = safeRgb(r, g, b); const o = i * 4; A[o] = col[0]; A[o + 1] = col[1]; A[o + 2] = col[2]; A[o + 3] = 255;
      // roughness 0-1 -> 0-255
      let rg = wax + (n1 - 0.5) * 0.08 + bevel * 0.22 + grout * 0.55;
      if (stain > 0.55) { const dx = (u - stainX) / stainR, dy = (v - stainZ) / stainR; rg += Math.exp(-(dx * dx + dy * dy) * 1.8) * 0.28 * (stain - 0.5); }
      Rgh[i] = clamp8(Math.round(Math.max(0.12, Math.min(0.92, rg)) * 255));
    }
  }
  a.putImageData(img, 0, 0);
  // normal from height (OpenGL, +Y)
  const nc = document.createElement('canvas'); nc.width = nc.height = N; const nd = nc.getContext('2d').createImageData(N, N); const ND = nd.data;
  const rc = document.createElement('canvas'); rc.width = rc.height = N; const rd = rc.getContext('2d').createImageData(N, N); const RD = rd.data;
  const at = (x, y) => H[((y + N) % N) * N + ((x + N) % N)];
  const inv = 1 / 8;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 6, dy = (at(x, y + 1) - at(x, y - 1)) * 6;
    let nx = -dx, ny = -dy, nz = 1; const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    const i = (y * N + x) * 4; ND[i] = clamp8(Math.round((nx * 0.5 + 0.5) * 255)); ND[i + 1] = clamp8(Math.round((ny * 0.5 + 0.5) * 255)); ND[i + 2] = clamp8(Math.round((nz * 0.5 + 0.5) * 255)); ND[i + 3] = 255;
    RD[i] = RD[i + 1] = RD[i + 2] = Rgh[y * N + x]; RD[i + 3] = 255;
  }
  nc.getContext('2d').putImageData(nd, 0, 0); rc.getContext('2d').putImageData(rd, 0, 0);
  const tex = (c, space) => { const t = new THREE.CanvasTexture(c); t.colorSpace = space; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  const map = tex(alb, THREE.SRGBColorSpace), normalMap = tex(nc, THREE.NoColorSpace), roughnessMap = tex(rc, THREE.NoColorSpace);
  // Atlas is TILES×TILES unique tiles; one repeat of the sheet must cover TILES * 0.305 m.
  const rep = 1 / (VCT_TILE_M * TILES); for (const t of [map, normalMap, roughnessMap]) t.repeat.set(rep, rep);
  return { map, normalMap, roughnessMap };
}

export function applyVctMaps(mat, maps) {
  mat.map = maps.map; mat.normalMap = maps.normalMap; mat.normalScale = new THREE.Vector2(0.7, 0.7);
  mat.roughnessMap = maps.roughnessMap; mat.roughness = 1; mat.metalness = 0; mat.metalnessMap = null;
  mat.color.set(0xffffff); mat.aoMap = null; mat.envMapIntensity = mat.envMapIntensity || 0.3;
  mat.needsUpdate = true; return mat;
}

export function makeBaseboardMaterial() {
  const N = 256; const c = document.createElement('canvas'); c.width = N; c.height = N; const g = c.getContext('2d');
  const img = g.createImageData(N, N); const D = img.data;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const n = (fbm(x * 0.16, y * 0.16, 4) - 0.5) * 9;
    const streak = (fbm(x * 0.045, y * 0.7, 3) - 0.5) * 3;
    const scuff = Math.pow(Math.max(0, fbm(x * 0.14, y * 0.22, 3) - 0.58), 1.3) * 16;
    const col = safeRgb(0x14 + n + streak - scuff, 0x17 + n * 0.9 + streak * 0.8 - scuff * 0.85, 0x1c + n * 0.8 + streak * 0.7 - scuff * 0.7);
    const i = (y * N + x) * 4; D[i] = col[0]; D[i + 1] = col[1]; D[i + 2] = col[2]; D[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(0.7, 1); map.anisotropy = 4; map.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.68, metalness: 0.02, name: 'qh_cove_base' });
}

export function makeBaseAoMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x090a0d, roughness: 0.95, metalness: 0, name: 'qh_base_ao' }); m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; return m;
}
