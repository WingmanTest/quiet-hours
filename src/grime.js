// Enemy clothing grime (pre-production pass): ash dusting, burn marks + scorched edges, downward blood streaks, hem/cuff/collar dirt,
// frayed/torn hems (discard teeth + notches with a char band) and a darker, desaturated, filthy uniform. Pure material work: no new
// textures, no alpha-texture tricks (so nothing for iOS to un-premultiply). Everything is a function of the BIND-POSE object-space
// position/normal (vertex attributes), so the stains stay glued to the cloth while the rig animates and "down" is always the real y axis.
// iOS/Metal safety (same rules as the glow/shaft/ash shaders): no pow()/normalize() on possibly-zero input (gPow/gNorm clamp), no sin hash
// (fract hash only), no reversed-edge smoothstep, every divisor clamped, and the final colour is clamped finite before it leaves the chunk.
import * as THREE from 'three';

export const GRIME = { uGrimeAmt: { value: 1.0 } }; // global dial (0 = original look)
// kind: 0 attendant dress, 1 attendant gauze, 2 figure gown, 3 skin (ash + a little blood near the hands), 4 face (soot smudges, no paper-white)
export const GRIME_KINDS = {
  qh_nurse_dress_soiled: 0, qh_gauze_damp: 1, qh_gown_1988_soiled: 2, qh_skin_attendant: 3, qh_skin_ash: 3, qh_face_banded: 4, qh_face_black_weep: 4,
};
// bind-pose landmarks per kind: hem y, collar y, blood-drip start band, dress holes on/off
const K = [
  { hem: 0.45, collar: 1.50, t0: 0.85, t1: 1.52, tear: 1 },
  { hem: 0.87, collar: 1.62, t0: 0.95, t1: 1.62, tear: 0 },
  { hem: 0.22, collar: 1.38, t0: 0.62, t1: 1.38, tear: 1 },
  { hem: 0.0,  collar: 9.0,  t0: 0.9,  t1: 1.30, tear: 0 },
  { hem: 0.0,  collar: 9.0,  t0: 1.47, t1: 1.63, tear: 0 },
];
const f = (x) => x.toFixed(3);

const GLSL = `
bool gBad(float x){ return (floatBitsToUint(x) & 0x7F800000u) == 0x7F800000u; }
float gPow(float x, float e){ return exp2(e * log2(max(x, 1e-4))); }
vec3 gNorm(vec3 v){ return v / max(length(v), 1e-4); }
float gH1(float x){ vec3 p3 = fract(vec3(x) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gH2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gH3(vec3 p){ vec3 p3 = fract(p * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float gN3(vec3 p){ vec3 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
  return mix(mix(mix(gH3(i), gH3(i + vec3(1,0,0)), q.x), mix(gH3(i + vec3(0,1,0)), gH3(i + vec3(1,1,0)), q.x), q.y),
             mix(mix(gH3(i + vec3(0,0,1)), gH3(i + vec3(1,0,1)), q.x), mix(gH3(i + vec3(0,1,1)), gH3(i + vec3(1,1,1)), q.x), q.y), q.z); }
float gF3(vec3 p){ return gN3(p) * 0.62 + gN3(p * 2.37 + 7.1) * 0.38; }
`;
// fragment body. Inputs: vGP (bind-pose pos), vGN (bind-pose normal), diffuseColor. Writes gBlood / gWet for the roughness stage.
const BODY = (k, kind) => `
  float gA = clamp(uGrimeAmt, 0.0, 1.0);
  float gBlood = 0.0, gChar = 0.0, gDirt = 0.0;
  {
    vec3 gp = vGP; vec3 gn = gNorm(vGN); float yy = gp.y;
    float col = abs(gn.x) > abs(gn.z) ? gp.z : gp.x;
    vec3 c = diffuseColor.rgb; float lu = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // 1. a darker, desaturated, dingy uniform
    c = mix(c, vec3(lu) * vec3(1.0, 0.93, 0.82), ${kind === 4 ? '0.28' : kind === 3 ? '0.16' : '0.42'} * gA);
    c *= mix(1.0, ${kind === 4 ? '0.28' : kind === 3 ? '0.48' : kind === 1 ? '0.14' : '0.22'}, gA);
    float mot = gF3(gp * vec3(6.0, 3.2, 6.0) + 3.7);
    c *= mix(1.0, 0.30 + 1.05 * mot, ${kind === 4 ? '0.55' : kind === 3 ? '0.45' : '0.95'} * gA);
    // sweat / nicotine / rust tide-marks and big dark smudges, so no panel of cloth stays clean
    float stn = smoothstep(0.50, 0.74, gF3(gp * vec3(4.5, 2.5, 4.5) + 91.0));
    c = mix(c, c * vec3(1.35, 0.95, 0.55), stn * 0.6 * gA);
    float smu = smoothstep(0.46, 0.78, gF3(gp * vec3(2.4, 1.8, 2.4) + 57.0));
    c = mix(c, c * vec3(0.36, 0.31, 0.28), smu * ${kind === 4 ? '0.7' : kind === 3 ? '0.5' : '0.85'} * gA);
    // 2. hem / cuff / collar dirt (grime climbs from the hem; cuffs = the outer ends of the arms; collar = the neckline band)
    float hemD = ${kind >= 3 ? '0.0' : `clamp((${f(k.hem)} + 0.48 - yy) / 0.48, 0.0, 1.0)`};
    float hemN = gF3(gp * vec3(15.0, 7.0, 15.0));
    float cuffD = smoothstep(0.255, 0.335, abs(gp.x)) * (1.0 - smoothstep(1.25, 1.45, yy)) * ${kind === 1 ? '1.0' : '0.6'};
    float colD = smoothstep(${f(k.collar - 0.17)}, ${f(k.collar)}, yy) * (1.0 - smoothstep(${f(k.collar + 0.06)}, ${f(k.collar + 0.16)}, yy));
    gDirt = clamp(max(max(hemD * (0.45 + 0.7 * hemN), cuffD * (0.5 + 0.6 * hemN)), colD * (0.35 + 0.65 * hemN)), 0.0, 1.0);
    c = mix(c, vec3(0.030, 0.024, 0.019), ${kind >= 3 ? '0.0' : '0.86'} * gDirt * gA);
    // 3. ash dusting: settles on shoulders / up-facing cloth, a hem-crease drift, plus fine pale speckle
    float up = smoothstep(0.10, 0.85, gn.y);
    float ashN = gF3(gp * vec3(9.0, 4.0, 9.0) + 11.0);
    float hemAsh = ${kind >= 3 ? '0.0' : 'hemD * (0.35 + 0.65 * ashN)'};
    float ashAmt = clamp(up * ashN * ${kind === 4 ? '0.55' : kind === 3 ? '0.35' : '0.80'} + 0.16 * smoothstep(0.32, 0.72, ashN) + hemAsh * 0.70, 0.0, 0.92);
    c = mix(c, vec3(0.56, 0.535, 0.50), ashAmt * gA);
    c = mix(c, vec3(0.68, 0.65, 0.60), step(0.82, gN3(gp * 70.0)) * ${kind >= 3 ? '0.28' : '0.50'} * gA);
    ${kind >= 3 ? '' : `
    // 4. a scorched hem band (always reads) + burn patches biased to the hem and the outer arm
    float hemBand = 1.0 - smoothstep(0.0, 0.20, yy - ${f(k.hem)});
    float hemCharN = gF3(gp * vec3(10.0, 6.0, 10.0) + 2.2);
    float hemChar = hemBand * (0.40 + 0.60 * hemCharN);
    c = mix(c, vec3(0.10, 0.055, 0.028), hemBand * 0.70 * gA);
    c = mix(c, vec3(0.022, 0.016, 0.012) * (0.7 + 1.1 * (1.0 - smoothstep(0.0, 0.10, abs(gN3(gp * vec3(22.0, 28.0, 22.0)) * 2.0 - 1.0)))), hemChar * 0.95 * gA);
    gChar = max(gChar, hemChar);
    float bm = gF3(gp * vec3(3.6, 2.9, 3.6) + 21.0) + 0.32 * hemD + 0.12 * cuffD;
    float bCore = smoothstep(0.56, 0.62, bm), bRim = smoothstep(0.48, 0.56, bm) * (1.0 - bCore);
    float bCrack = 1.0 - smoothstep(0.0, 0.10, abs(gN3(gp * vec3(24.0, 30.0, 24.0)) * 2.0 - 1.0));
    c = mix(c, vec3(0.115, 0.070, 0.042) * (0.7 + 0.6 * gN3(gp * 55.0)), bRim * 0.90 * gA);
    c = mix(c, vec3(0.018, 0.015, 0.013) * (1.0 + 1.6 * bCrack), bCore * gA);
    gChar = max(gChar, max(bCore, bRim * 0.6));
    // small cigarette-burn pits
    float pit = gH3(floor(gp * 21.0)); vec3 pf = fract(gp * 21.0) - 0.5; float pitM = step(0.965, pit) * (1.0 - smoothstep(0.10, 0.20, length(pf)));
    c = mix(c, vec3(0.02, 0.016, 0.013), pitM * gA); gChar = max(gChar, pitM);
    ${kind === 1 ? `
    // cap crown + bandage wraps: soot and ash so the head is not a clean white lamp under the torch
    float cap = smoothstep(1.18, 1.36, yy);
    float capDirt = cap * (0.50 + 0.50 * gF3(gp * vec3(9.0, 6.0, 9.0) + 19.0));
    c = mix(c, vec3(0.10, 0.08, 0.065), capDirt * 0.88 * gA);
    c = mix(c, vec3(0.42, 0.40, 0.36), cap * up * ashN * 0.60 * gA);
    ` : ''}
    // 5. frayed / torn hem (+ vertical notches), scorched band along every cut edge
    ${k.tear ? `
    float tooth = 0.040 * gH1(floor(col * 26.0)) + 0.030 * gN3(vec3(col * 17.0, 1.3, 2.9));
    float cutY = ${f(k.hem)} + tooth;
    float cid = floor(col * 9.0), cfx = fract(col * 9.0);
    float tr = gH1(cid + 5.0); float tLen = 0.07 + 0.16 * gH1(cid + 9.0);
    float tY = clamp((yy - ${f(k.hem)}) / tLen, 0.0, 1.0);
    float tw = step(0.80, tr) * 0.30 * (1.0 - tY) * step(yy, ${f(k.hem)} + tLen);
    float gap = abs(cfx - 0.5) - tw;
    float inNotch = (tw > 0.001 && gap < 0.0) ? 1.0 : 0.0;
    if (gA > 0.01 && (yy < cutY || inNotch > 0.5)) discard;
    float cutEdge = min(yy - cutY, tw > 0.001 ? gap / 9.0 : 1.0);
    float scorch = 1.0 - smoothstep(0.0, 0.055, cutEdge);
    c = mix(c, vec3(0.11, 0.06, 0.03), scorch * 0.55 * gA);
    c = mix(c, vec3(0.020, 0.016, 0.013), scorch * scorch * 0.95 * gA); gChar = max(gChar, scorch);` : ''}
    `}
    ${kind === 4 ? `
    // 4b. face: soot smudges, a darker brow/cheek, ash on the high planes, a thin stain from under the bandage
    float faceSoot = smoothstep(0.40, 0.66, gF3(gp * vec3(16.0, 18.0, 16.0) + 8.0));
    c = mix(c, vec3(0.055, 0.042, 0.035), faceSoot * 0.82 * gA);
    float cheek = smoothstep(0.035, 0.070, abs(gp.x)) * (1.0 - smoothstep(0.090, 0.110, abs(gp.x))) * smoothstep(1.50, 1.53, yy) * (1.0 - smoothstep(1.58, 1.61, yy));
    c = mix(c, vec3(0.045, 0.032, 0.026), cheek * 0.70 * gA);
    float brow = smoothstep(1.56, 1.585, yy) * (1.0 - smoothstep(1.615, 1.64, yy)) * (1.0 - smoothstep(0.06, 0.09, abs(gp.x)));
    c = mix(c, vec3(0.07, 0.055, 0.045), brow * 0.55 * gA);
    float dripF = (1.0 - smoothstep(0.008, 0.018, abs(gp.x - 0.035))) * smoothstep(1.58, 1.55, yy) * (1.0 - smoothstep(1.49, 1.47, yy));
    c = mix(c, vec3(0.10, 0.015, 0.012), dripF * 0.65 * gA);
    ` : ''}
    // 6. blood: a soaked splotch low-frequency + streaks that start high and run DOWN in narrow columns
    float cs = col * 21.0 + (gN3(vec3(gp.y * 2.0, col * 6.0, 4.0)) - 0.5) * 0.9;
    float cid2 = floor(cs), fx = fract(cs);
    float r1 = gH1(cid2 + 1.7), r2 = gH1(cid2 + 5.3), r3 = gH1(cid2 + 9.1);
    float top = mix(${f(k.t0)}, ${f(k.t1)}, r2);
    float len = mix(0.10, 0.72, r3 * r3);
    float wob = (gN3(vec3(yy * 8.0, cid2, 2.0)) - 0.5) * 0.34;
    float halfW = mix(0.07, 0.30, r1 * 0.9 + 0.1) * (0.55 + 0.45 * smoothstep(top - len, top, yy));  // thicker toward the source, tapers to a bead
    float wdt = 1.0 - smoothstep(halfW * 0.55, halfW, abs(fx - 0.5 + wob));
    float ups = 1.0 - smoothstep(top - 0.025, top, yy);
    float dn = smoothstep(top - len - 0.03, top - len + 0.015, yy);
    float bead = (1.0 - smoothstep(0.012, 0.03, abs(yy - (top - len + 0.012)))) * 1.2;
    float streak = wdt * ups * max(dn, bead * 0.7);
    float isBlood = step(0.74, r1), isGrime = step(0.40, r1) * (1.0 - step(0.62, r1));
    float bibN = gF3(gp * vec3(2.6, 2.1, 2.6) + 13.0);
    float bib = smoothstep(0.60, 0.70, bibN) * smoothstep(${f(k.t0 - 0.3)}, ${f(k.t1 - 0.1)}, yy) * ${kind === 1 ? '0.8' : '0.9'};
    float bloodA = clamp(max(streak * isBlood * (0.65 + 0.5 * gN3(vec3(yy * 14.0, cid2, 8.0))), bib), 0.0, 1.0);
    ${kind === 3 ? 'bloodA = streak * isBlood * (1.0 - smoothstep(0.9, 1.28, yy)) * step(0.2, abs(gp.x)) * 0.8;' : ''}
    float grimeA = clamp(streak * isGrime * 0.55, 0.0, 1.0) * ${kind >= 3 ? '0.3' : '1.0'};
    vec3 bloodC = vec3(0.150, 0.0065, 0.005) * (0.55 + 0.9 * gN3(gp * 40.0));
    // spatter: small round droplets, clustered by a low-frequency mask, a few elongated downward
    vec3 sg = gp * vec3(36.0, 26.0, 36.0); vec3 sc = floor(sg); vec3 sf = fract(sg) - 0.5;
    float spMask = smoothstep(0.52, 0.66, gF3(gp * vec3(3.1, 2.4, 3.1) + 33.0));
    float spR = 0.16 + 0.22 * gH3(sc + 4.0);
    float spat = step(0.62, gH3(sc)) * spMask * (1.0 - smoothstep(spR * 0.7, spR, length(vec2(sf.x + sf.z * 0.5, sf.y * 0.8)))) ${kind >= 3 ? '* 0.0' : ''};
    bloodA = max(bloodA, spat);
    c = mix(c, vec3(0.040, 0.032, 0.026), grimeA * gA);
    c = mix(c, bloodC, bloodA * 0.92 * gA); gBlood = bloodA * gA;
    c *= mix(1.0, 0.6, bloodA * 0.25 * gA);
    if (gBad(c.r) || gBad(c.g) || gBad(c.b)) c = vec3(0.04);
    diffuseColor.rgb = clamp(c, 0.0, 1.0);
  }`;

// Adds the grime to an in-flight shader (used by patchGrime and, with a faint amount, by the ghost's own onBeforeCompile).
export function applyGrime(sh, kind, amount = 1) {
  const k = K[kind];
  sh.uniforms.uGrimeAmt = amount === 1 ? GRIME.uGrimeAmt : { value: amount };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP; varying vec3 vGN;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGP = position; vGN = normal;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vGP; varying vec3 vGN; uniform float uGrimeAmt;\n${GLSL}`)
    .replace('#include <map_fragment>', `#include <map_fragment>\n${BODY(k, kind)}`)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  { float gAm = clamp(uGrimeAmt, 0.0, 1.0); metalnessFactor = min(metalnessFactor, 0.05); // cloth is a dielectric: no JPEG-spiked metal speculars
    roughnessFactor = mix(roughnessFactor, 0.90, 0.55 * gAm); roughnessFactor = mix(roughnessFactor, 0.97, clamp(gChar * 1.2, 0.0, 1.0) * gAm);
    roughnessFactor = mix(roughnessFactor, 0.34, clamp(gBlood * 1.1, 0.0, 1.0) * ${kind >= 3 ? '0.5' : '0.8'}); roughnessFactor = mix(roughnessFactor, 0.78, ${kind === 4 ? '0.55' : '0.0'} * gAm); }`)
    // filthy cloth does not clip to paper-white in the torch hotspot: a soft shoulder (denominator >= 1, so it can never blow up) keeps the stains readable
    .replace('#include <opaque_fragment>', `{ float gL = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)); outgoingLight /= 1.0 + ${kind === 4 ? '2.4' : kind === 3 ? '1.7' : kind === 1 ? '2.2' : '1.3'} * clamp(gL, 0.0, 64.0) * clamp(uGrimeAmt, 0.0, 1.0); }
#include <opaque_fragment>`);
}
export function patchGrime(mat, kind) {
  if (!mat || mat.userData.grimePatched || /^qh_.*_hd_/.test(mat.name || '')) return; // baked HD enemy materials (qh_nurse_dress_hd_atn0N, qh_gown_hd_tessa, qh_hair_hd_tessa) carry their own grime
  mat.userData.grimePatched = true; mat.userData.grimeKind = kind;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); applyGrime(sh, kind, 1); };
  const pk = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => pk() + '|grime' + kind;
}
