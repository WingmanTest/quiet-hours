// De-tiling for the corridor shell (wall paint / wainscot fallback, ceiling tile). Pure shader work via onBeforeCompile:
// no new textures, no new draw calls, ONE albedo sample per pixel (textureGrad with the untransformed UV derivatives, so the mip level
// stays continuous across per-tile flips and the T-bar grid hides the flip seams).
//  ceiling: per-tile hash flip U / flip V (4 orientations) + per-tile random offset of the tile INTERIOR only (the grid border strip is
//           sampled untransformed, so the T-bar lines never move) + low-frequency world-space stain gain / tint (macro patches of heavy
//           staining and clean tiles) + a few hand-placed one-offs (water-damage bloom, one missing tile showing the dark plenum, one
//           sagging tile with a shadow gap on two sides).
//  wall:    V is NEVER touched (two-tone band: blue top, pale bottom; exit-wall _matchWallV stays valid). Horizontal: continuous
//           low-frequency domain warp along the wall + per-cell mirror / offset of strips 2 uv wide whose edges are pinned by a
//           triangle-wave fold (no seams) + low-frequency macro stain gain + one long jagged crack and a couple of grime blooms.
// iOS/Metal safety as grime.js: fract hashes (no sin), clamped divisors, finite guards on the result.
import * as THREE from 'three';

export const DETILE = { uDetileAmt: { value: 1.0 } }; // global dial, 0 = original look (?detile=0)

const GLSL = `
uniform float uDetileAmt;
varying vec3 vDTW;
float dtH1(float x){ vec3 p3 = fract(vec3(x) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float dtH2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float dtN2(vec2 p){ vec2 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
  return mix(mix(dtH2(i), dtH2(i + vec2(1,0)), q.x), mix(dtH2(i + vec2(0,1)), dtH2(i + vec2(1,1)), q.x), q.y); }
float dtFbm(vec2 p){ return dtN2(p) * 0.62 + dtN2(p * 2.17 + 5.3) * 0.38; }
float dtTri(float x){ float f = fract(x * 0.5) * 2.0; return 1.0 - abs(f - 1.0); } // triangle wave, period 2, [0,1]
float dtBlob(vec2 p, vec2 c, vec2 r, float seed){ vec2 q = (p - c) / r; float d = length(q); float n = dtFbm(q * 1.6 + seed); return 1.0 - smoothstep(0.45, 1.05, d + (n - 0.5) * 0.7); }
`;

// ---------------------------------------------------------------- ceiling
const CEIL_UV = `
  vec2 dtUvC = vMapUv; vec2 dtFlipC = vec2(1.0);
  float dtTileTone = 1.0, dtMissing = 0.0, dtSag = 0.0;
  {
    vec2 id = floor(vMapUv); vec2 f = vMapUv - id;
    float hu = dtH2(id + 3.7), hv = dtH2(id + 19.1);
    vec2 fl = step(vec2(0.5), vec2(hu, hv));               // 1 = flip this axis
    // grid border strip (texture border ~10/512 + margin): untouched so the T-bar lines stay aligned
    vec2 e = min(f, 1.0 - f);
    float inner = smoothstep(0.040, 0.065, min(e.x, e.y));
    // per-tile interior offset (random shift, mirror-folded inside the interior so nothing from the border strip leaks in)
    const float MG = 0.045;
    vec2 off = (vec2(dtH2(id + 7.3), dtH2(id + 11.9)) - 0.5) * 0.9 * inner;
    vec2 fi = (f - MG) / (1.0 - 2.0 * MG);
    fi = clamp(fi, 0.0, 1.0) + off;
    fi = vec2(dtTri(fi.x), dtTri(fi.y)); // period-2 triangle: folds shifted coords back into [0,1], continuous
    fi = MG + fi * (1.0 - 2.0 * MG);
    vec2 fm = mix(f, fi, inner);
    fm = mix(fm, 1.0 - fm, fl);
    dtUvC = mix(vMapUv, id + fm, step(0.001, uDetileAmt));
    dtFlipC = mix(vec2(1.0), 1.0 - 2.0 * fl, step(0.001, uDetileAmt));
    dtTileTone = dtH2(id + 27.7);
    // hand-placed: missing tile (tile u=1 -> x 1.2..2.4? corridor is |x|<1.4: tile u -2..-1 is x -2.4..-1.2 -> left side u id -1)
    dtMissing = (1.0 - step(0.5, abs(id.x + 1.0))) * (1.0 - step(0.5, abs(id.y - 27.0))) * inner;   // x in [-1.2,0], z in [-16.8,-16.2]
    dtSag     = (1.0 - step(0.5, abs(id.x - 0.0))) * (1.0 - step(0.5, abs(id.y - 19.0))) * inner * 0.0;   // x in [0,1.2], z in [-12.0,-11.4]
  }`;

const CEIL_COLOR = `
  {
    float A = clamp(uDetileAmt, 0.0, 1.0);
    vec3 P = vDTW;
    vec3 c = diffuseColor.rgb;
    // macro: broad patches (3-6 m) where staining is heavy or has been cleaned / replaced
    float m = dtFbm(P.xz * vec2(0.30, 0.21) + 1.7);
    float gain = mix(0.30, 1.55, smoothstep(0.25, 0.78, m));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // scale the deviation from a flat tile tone: gain<1 fades the baked-in stains, >1 deepens them
    float ref = 0.20;                                        // ~clean tile linear luminance
    float dev = lum / ref;
    float nd = 1.0 + (dev - 1.0) * gain;
    c *= clamp(nd / max(dev, 1e-3), 0.40, 1.0);          // only ever darken: the dark mood is preserved
    // per-tile tone: some tiles slightly dingier (never brighter)
    c *= mix(0.88, 1.0, dtTileTone);
    // tint drift: a touch warmer (yellowed water) or cooler across the wing
    float t = dtN2(P.xz * vec2(0.16, 0.12) + 8.0) - 0.5;
    c *= vec3(1.0 + 0.05 * t, 1.0 + 0.01 * t, 1.0 - 0.07 * t);
    // one-off: water-damage bloom spreading from the wall corner across several tiles (brown ring edge)
    float wb = dtBlob(P.xz, vec2(-0.75, -19.4), vec2(1.25, 1.7), 2.0);
    float ring = smoothstep(0.15, 0.55, wb) * (1.0 - smoothstep(0.6, 1.0, wb));
    c = mix(c, c * vec3(0.70, 0.62, 0.50), wb * 0.75);
    c = mix(c, c * vec3(0.55, 0.45, 0.34), ring * 0.6);
    // one-off: sagging tile (slightly darker, yellowed) with a shadow gap along two edges
    vec2 sid = floor(vMapUv); vec2 sf = vMapUv - sid;
    float gap = dtSag * (smoothstep(0.80, 0.93, sf.y) + smoothstep(0.80, 0.93, 1.0 - sf.x));
    c = mix(c, c * vec3(0.80, 0.76, 0.66), dtSag * 0.8);
    c *= 1.0 - 0.55 * clamp(gap, 0.0, 1.0);
    // one-off: missing tile -> dark plenum behind, with a darker rim at the T-bar
    c = mix(c, vec3(0.012, 0.012, 0.015), dtMissing * 0.94);
    diffuseColor.rgb = mix(diffuseColor.rgb, c, A);
    if (qhBad(diffuseColor.r) || qhBad(diffuseColor.g) || qhBad(diffuseColor.b)) diffuseColor.rgb = vec3(0.0);
  }`;

// ---------------------------------------------------------------- walls
const WALL_UV = `
  vec2 dtUvW = vMapUv; float dtFlipW = 1.0;
  {
    float u = vMapUv.x;
    // 1) continuous low-frequency warp along the wall (period ~6-9 uv): shifts the streak phase gradually, no seams
    float warp = (dtN2(vec2(u * 0.13, 3.1)) - 0.5) * 2.2 + (dtN2(vec2(u * 0.37, 7.7)) - 0.5) * 0.6;
    // 2) per-cell mirror of 2-uv strips, pinned at the strip edges by a triangle-wave fold (cell borders unchanged -> no seams)
    float cell = floor(u * 0.5);
    float loc = u - cell * 2.0;                          // [0,2) inside the strip
    float mir = step(0.5, dtH1(cell + 0.37));
    float uu = cell * 2.0 + mix(loc, 2.0 - loc, mir);    // mirrored strip: edges 0 <-> 2 = same texel (period 1) -> no seam
    // per-strip offset, pinned at the strip edges (window = 0 at edges)
    float win = sin(3.14159265 * loc * 0.5); win *= win;
    float off = (dtH1(cell + 5.1) - 0.5) * 1.2 * win;
    dtFlipW = mix(1.0, 1.0 - 2.0 * mir, step(0.001, uDetileAmt));
    dtUvW = mix(vMapUv, vec2(uu + warp + off, vMapUv.y), step(0.001, uDetileAmt));   // V untouched: keeps the blue-top / pale-bottom band
  }`;

const WALL_COLOR = `
  {
    float A = clamp(uDetileAmt, 0.0, 1.0);
    vec3 P = vDTW;
    vec3 c = diffuseColor.rgb; vec3 orig = c;
    float horiz = P.x + P.z;                           // distance along the wall (one of them is constant on a wall plane)
    float m = dtFbm(vec2(horiz * 0.17, P.y * 0.23) + 4.2);
    float gain = mix(0.35, 1.6, smoothstep(0.22, 0.80, m));
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // local "clean paint" reference by height: pale lower plaster vs blue upper band (linear), keeps the band intact
    float hN = clamp(P.y / 2.8, 0.0, 1.0);
    float ref = mix(0.21, 0.052, smoothstep(0.50, 0.60, hN));
    float dev = lum / max(ref, 1e-3);
    float nd = 1.0 + (dev - 1.0) * gain;
    c *= clamp(nd / max(dev, 1e-3), 0.40, 1.0);          // only ever darken
    float t = dtN2(vec2(horiz * 0.11, 1.3)) - 0.5;
    c *= vec3(1.0 + 0.05 * t, 1.0 + 0.015 * t, 1.0 - 0.06 * t);
    // one-off: long jagged vertical crack from the ceiling down into the pale band
    float cx = -21.3 + (dtN2(vec2(P.y * 1.3, 2.0)) - 0.5) * 0.35 + (dtN2(vec2(P.y * 4.1, 9.0)) - 0.5) * 0.08;
    float cd = abs(horiz - cx);
    float crack = (1.0 - smoothstep(0.004, 0.016, cd)) * smoothstep(0.55, 1.1, P.y) * (1.0 - smoothstep(2.55, 2.8, P.y));
    c *= 1.0 - 0.6 * crack;
    // one-off: damp grime bloom low on the wall
    float gb = dtBlob(vec2(horiz, P.y), vec2(-14.2, 0.55), vec2(1.1, 0.75), 6.0);
    c = mix(c, c * vec3(0.62, 0.60, 0.52), gb * 0.7);
    diffuseColor.rgb = mix(orig, c, A);
    if (qhBad(diffuseColor.r) || qhBad(diffuseColor.g) || qhBad(diffuseColor.b)) diffuseColor.rgb = orig;
  }`;

function apply(sh, kind) {
  const ceil = kind === 'ceil';
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vDTW;')
    .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n{ vec4 dtp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
 dtp = instanceMatrix * dtp;
#endif
 vDTW = (modelMatrix * dtp).xyz; }`);
  let fs = sh.fragmentShader.replace('#include <common>', `#include <common>\n${GLSL}`);
  fs = fs.replace('#include <map_fragment>', `${ceil ? CEIL_UV : WALL_UV}
#ifdef USE_MAP
  vec4 sampledDiffuseColor = textureGrad(map, ${ceil ? 'dtUvC' : 'dtUvW'}, dFdx(vMapUv), dFdy(vMapUv));
  diffuseColor *= sampledDiffuseColor;
#endif
${ceil ? CEIL_COLOR : WALL_COLOR}`);
  // normal / roughness follow the same UV; mirrored axes flip the tangent-space normal's x (walls) / xy (ceiling)
  fs = fs.replace('vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );',
    `vec4 texelRoughness = textureGrad(roughnessMap, ${ceil ? 'dtUvC' : 'dtUvW'}, dFdx(vRoughnessMapUv), dFdy(vRoughnessMapUv));`);
  fs = fs.replace(/texture2D\( normalMap, vNormalMapUv \)/g,
    `textureGrad(normalMap, ${ceil ? 'dtUvC' : 'dtUvW'}, dFdx(vNormalMapUv), dFdy(vNormalMapUv))`);
  // mirrored UVs mirror the tangent-space normal: flip mapN.x (and .y on ceilings) before it is applied
  fs = fs.replace('mapN.xy *= normalScale;', `mapN.xy *= normalScale;\n  mapN.xy *= ${ceil ? 'dtFlipC' : 'vec2(dtFlipW, 1.0)'};`);
  sh.fragmentShader = fs;
}

export function patchDetile(mat, kind) {
  if (!mat || mat.userData.detilePatched) return; mat.userData.detilePatched = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); sh.uniforms.uDetileAmt = DETILE.uDetileAmt; apply(sh, kind); };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|detile_' + kind;
  mat.needsUpdate = true;
}
