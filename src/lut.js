// Per-loop colour-grade LUT (overhaul step 3). A 16^3 LUT stored as a 256x16 strip (DataTexture, built procedurally at load/loop change, ~4096 nodes, <5 ms).
// Authored as a function so the same strip can later be replaced by a hand-graded PNG without touching the composite shader.
// Look: darker mids (gamma), crushed-but-not-black shadows, cool shadows / warm highlights (small), desaturated mids.
// ZERO-GREEN: G is clamped to <= max(R, B) on every node (and the composite keeps its own guard after the LUT).
import * as THREE from 'three';

// dark: 0 = neutral, 1 = darkest. sat: mid desaturation (1 = none). cool/warm: split-tone amounts.
export const LUT_LOOP = {
  1: { dark: 0.50, sat: 0.96, cool: 1.0, warm: 1.0 }, 2: { dark: 0.55, sat: 0.95, cool: 1.0, warm: 1.0 }, 3: { dark: 0.60, sat: 0.95, cool: 1.0, warm: 1.2 },
  4: { dark: 0.70, sat: 0.93, cool: 1.1, warm: 1.0 }, 5: { dark: 0.45, sat: 0.92, cool: 1.0, warm: 0.8 }, 6: { dark: 0.80, sat: 0.92, cool: 1.2, warm: 1.0 },
  7: { dark: 0.70, sat: 0.92, cool: 1.1, warm: 0.9 }, 8: { dark: 0.30, sat: 0.94, cool: 0.8, warm: 0.6 },
};
export const LUT = { amt: 1.0 }; // ?lut=0 disables

export function makeLutData(p) {
  const N = 16, d = new Uint8Array(N * N * N * 4), gam = 1.0 + 0.20 * p.dark, mul = 1.005 - 0.05 * p.dark; // M4: +0.03 overall lift (grade was a little too dark)
  for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) for (let r = 0; r < N; r++) {
    let c = [r / (N - 1), g / (N - 1), b / (N - 1)];
    c = c.map((x) => Math.pow(x, gam) * mul);
    const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const sh = Math.max(0, 1 - lum * 3.0), hi = Math.min(1, Math.max(0, lum * 2.0 - 0.3));
    c = c.map((x) => lum + (x - lum) * p.sat);
    c[0] += p.cool * (-0.010) * sh + p.warm * 0.016 * hi; c[1] += p.cool * (-0.004) * sh + p.warm * 0.004 * hi; c[2] += p.cool * 0.022 * sh - p.warm * 0.012 * hi;
    c = c.map((x) => Math.min(1, Math.max(0, x))); c[1] = Math.min(c[1], Math.max(c[0], c[2]));
    const o = (g * N * N + b * N + r) * 4; d[o] = Math.round(c[0] * 255); d[o + 1] = Math.round(c[1] * 255); d[o + 2] = Math.round(c[2] * 255); d[o + 3] = 255;
  }
  return d;
}
export function makeLutTexture(loop) {
  const t = new THREE.DataTexture(makeLutData(LUT_LOOP[loop] || LUT_LOOP[1]), 256, 16, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.NoColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
}
