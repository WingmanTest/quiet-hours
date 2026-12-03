// Surface shaders: Lumen's approved burn/soot/char layer (lab v2, presets.burn) fused with Sculptor's qh_burn_ramp
// (uBurn rings from the Room 9 epicentre, _burnmask attribute, qh_arch_trim_burn_01 sheet). Rings keep both seam
// cells (> 20 m from uEpi) and the vestibule end of the spine untouched, so the seam never shows burn.
import * as THREE from 'three';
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
const NO_BURN = /tube_emissive|glass|exit_sign|exit_face|lamp_bulb|crt|vu_meter|lcd|led|skin|nurse_dress|gown|hair|face_|lens|decals|tape_label|chalk|slate|printer|cal_card|doc_|polaroid|keyboard_labels|dicta|recorder|flashlight|mic_black|hp_|lamp_red|lamp_amber|firepanel_face/;
export function burnKindFor(name) {
  if (NO_BURN.test(name)) return -1;
  if (/floor|vct|quarry|stair/.test(name)) return 2;
  if (/ceiling|plenum|tbar/.test(name)) return 1;
  if (/door|frame/.test(name)) return 3;
  return 0;
}
