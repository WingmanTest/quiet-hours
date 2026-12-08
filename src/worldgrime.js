// World-space grime layer for the corridor shell (overhaul step 1; plan: story/VISUAL_OVERHAUL_PREPROD.md section 3.6).
// Chained AFTER detile.js (same onBeforeCompile pattern as grime.js / detile.js: keep prev, append to customProgramCacheKey).
// Fixes the visibly repeating per-tile ceiling stains: (1) flatten the baked per-tile stain INSIDE each tile (grid border / T-bar untouched, so the
// grid stays), (2) lay low-frequency world-space blotches, iso-contour water rings and a rust tint drift on top (they cross tiles and T-bars),
// walls: ceiling drips of varying length + damp low on the wall. No new textures, no new draw calls; reuses detile's world-position varying vDTW.
// iOS/Metal safety as detile.js: fract hashes (no sin), no pow on possible zeros, finite guard on the result. Zero-green: stain tint is warm rust (G/R <= 0.62).
import * as THREE from 'three';

export const WGRIME = { uWGrime: { value: 1.0 } }; // global dial, 0 = old look (?grime=0)

const GLSL = `
uniform float uWGrime;
float wgH2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wgN2(vec2 p){ vec2 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
  return mix(mix(wgH2(i), wgH2(i + vec2(1.0, 0.0)), q.x), mix(wgH2(i + vec2(0.0, 1.0)), wgH2(i + vec2(1.0, 1.0)), q.x), q.y); }
float wgFbm(vec2 p){ return wgN2(p) * 0.5 + wgN2(p * 2.03 + 3.1) * 0.3 + wgN2(p * 4.1 + 7.7) * 0.2; }
`;

const CEIL = `
  {
    vec3 P = vDTW; vec3 c = diffuseColor.rgb; float G = clamp(uWGrime, 0.0, 1.0);
    vec2 fe = min(fract(vMapUv), 1.0 - fract(vMapUv)); float inner = smoothstep(0.04, 0.07, min(fe.x, fe.y));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= mix(1.0, clamp(0.20 / max(lum, 1e-3), 0.55, 1.6), 0.6 * inner * G);      // flatten the baked per-tile stain; pores stay
    float g1 = wgFbm(P.xz * vec2(0.20, 0.15) + 2.0);                              // 4-6 m blotches
    float g2 = wgFbm(P.xz * vec2(0.85, 0.50) + 11.0);                             // ~1 m patches
    float g3 = wgN2(P.xz * vec2(3.0, 1.1) + 4.0);
    float stain = clamp(smoothstep(0.40, 0.70, g1) * 0.85 + smoothstep(0.56, 0.82, g2) * 0.30, 0.0, 1.0);
    float ring = 1.0 - smoothstep(0.0, 0.03, abs(g1 - 0.56));                     // water ring at the edge of the big blotches
    c *= mix(1.0, 0.45, stain * G);
    c = mix(c, c * vec3(0.80, 0.46, 0.30) * 1.25, stain * 0.55 * G);              // rust tint, G/R 0.58
    c *= 1.0 - 0.40 * ring * smoothstep(0.35, 0.70, g1) * G;
    c *= mix(1.0, 0.88, g3 * 0.5 * G);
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
    diffuseColor.rgb = max(c, vec3(0.0));
    if (qhBad(diffuseColor.r) || qhBad(diffuseColor.g) || qhBad(diffuseColor.b)) diffuseColor.rgb = vec3(0.0);
  }`;

export function patchWorldGrime(mat, kind) { // kind: 'ceil' | 'wall'; call AFTER patchDetile (needs its vDTW varying)
  if (!mat || mat.userData.wgrimePatched) return; mat.userData.wgrimePatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r); sh.uniforms.uWGrime = WGRIME.uWGrime;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${kind === 'ceil' ? CEIL : WALL}`);
  };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|wgrime_' + kind;
  mat.needsUpdate = true;
}
