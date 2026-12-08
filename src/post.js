// Post chain (Lumen lab v2): scene RT -> half-res bright-pass + separable blur (bloom) -> quarter-res
// double-blurred halation (#c8553a) -> composite: NeutralToneMapping (three's own chunk), grade, zero-green guard,
// black floor, vignette, lens falloff, CA, luma-only grain, dither; plus engine fades (catch blackout, iris for replay).
// iOS Safari Metal/WebGL: HalfFloatType linear filtering of Inf/NaN HDR samples blooms into RGB firefly speckles
// around bright troffers. Scene stays HalfFloat on desktop; bloom/halation are always UnsignedByte after a clamped,
// NaN-sanitized extract. iOS also uses an UnsignedByte scene target (no MSAA) so no half-float filtering at all.
import * as THREE from 'three';
import { makeLutTexture, LUT } from './lut.js';
const FSV = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// Metal compiles with fast-math, so `x == x` NaN tests (and min/max NaN rules) can be optimised away. Test the IEEE exponent bits instead:
// all-ones exponent == Inf/NaN. v1.6: a bad channel zeroes the WHOLE pixel (v1.5 zeroed only that channel -> vivid CMY dots).
const SANE = `bool badF(float x){ return (floatBitsToUint(x) & 0x7F800000u) == 0x7F800000u; }
float saneF(float x){ return badF(x) ? 0.0 : clamp(x, 0.0, 4.0); }
vec3 sane(vec3 c){
  // whole-pixel, hue-preserving: a non-finite channel kills the WHOLE pixel (neutral black), never one channel
  if (badF(c.r) || badF(c.g) || badF(c.b)) return vec3(0.0);
  c = max(c, vec3(0.0)); float m = max(c.r, max(c.g, c.b));
  return m > 4.0 ? c * (4.0 / m) : c;
}`;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || /[?&]ios=1/.test(location.search);

export class Post {
  constructor(renderer, tier, bw, bh) {
    this.r = renderer; this.T = tier; const BL = tier.bloom;
    this.ios = isIOS();
    const sceneType = this.ios ? THREE.UnsignedByteType : THREE.HalfFloatType;
    const sceneSamples = this.ios ? 0 : tier.msaa;
    const bloomType = THREE.UnsignedByteType; // clamped extract; never half-float-filter HDR fireflies
    this.rt = new THREE.WebGLRenderTarget(bw, bh, { samples: sceneSamples, depthBuffer: true, stencilBuffer: false, type: sceneType });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter;
    // 8-bit linear storage quantises dark gradients per channel (R/G/B step at different places = pastel colour blotches on dim
    // ceilings/walls). Store 8-bit targets as SRGB8_ALPHA8 so the hardware encodes on write / decodes on read: perceptual steps, same colour in every channel.
    if (sceneType === THREE.UnsignedByteType) this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.qw = Math.max(1, Math.round(bw * BL.res)); this.qh = Math.max(1, Math.round(bh * BL.res));
    this.bA = new THREE.WebGLRenderTarget(this.qw, this.qh, { type: bloomType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.bB = this.bA.clone();
    for (const t of [this.bA, this.bB]) t.texture.colorSpace = THREE.SRGBColorSpace;
    this.hw = Math.max(1, Math.round(bw * (BL.halationRes || 0.25))); this.hh = Math.max(1, Math.round(bh * (BL.halationRes || 0.25)));
    this.hA = BL.halation ? new THREE.WebGLRenderTarget(this.hw, this.hh, { type: bloomType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null; this.hB = this.hA ? this.hA.clone() : null;
    for (const t of [this.hA, this.hB]) if (t) t.texture.colorSpace = THREE.SRGBColorSpace;
    this.bright = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tScene: { value: this.rt.texture }, uTh: { value: 1 }, uExp: { value: 1 } }, vertexShader: FSV,
      fragmentShader: `uniform sampler2D tScene; uniform float uTh; uniform float uExp; varying vec2 vUv; ${SANE}
        void main(){ vec3 c = sane(texture2D(tScene, vUv).rgb * uExp); float m = max(c.r, max(c.g, c.b)); float l = dot(c, vec3(0.2126, 0.7152, 0.0722)) * smoothstep(uTh, uTh * 1.8, m); gl_FragColor = vec4(vec3(saneF(l)), 1.0); }` });
    this.blur = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }, vertexShader: FSV,
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv; ${SANE}
        void main(){ vec3 c = sane(texture2D(tSrc, vUv).rgb) * 0.227;
        c += (sane(texture2D(tSrc, vUv + uDir*1.385).rgb) + sane(texture2D(tSrc, vUv - uDir*1.385).rgb)) * 0.316; c += (sane(texture2D(tSrc, vUv + uDir*3.231).rgb) + sane(texture2D(tSrc, vUv - uDir*3.231).rgb)) * 0.070; gl_FragColor = vec4(sane(c), 1.0); }` });
    const TMCH = THREE.ShaderChunk.tonemapping_pars_fragment.replace('uniform float toneMappingExposure;', 'const float toneMappingExposure = 1.0;');
    const G = tier.grade;
    this.comp = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: this.rt.texture }, tBloom: { value: this.bA.texture }, uRes: { value: new THREE.Vector2(bw, bh) }, uTime: { value: 0 }, uExposure: { value: 1 }, uBloom: { value: 0.2 },
        uSat: { value: 0.5 }, uContrast: { value: 1.05 }, uShadowTint: { value: new THREE.Color('#08080e') }, uFloor: { value: 0.002 }, uGrain: { value: 0.04 }, uVig: { value: 0.4 }, uCA: { value: 0.001 },
        tHalo: { value: this.hB ? this.hB.texture : this.bA.texture }, uHalo: { value: BL.halation ? BL.halationStrength : 0 }, uHaloTint: { value: new THREE.Color(BL.halationTint) }, uKnee: { value: BL.knee }, uBloomMul: { value: BL.strengthMul * 1.6 },
        uContrastMul: { value: G.contrastMul }, uShadowCool: { value: G.shadowCool }, uWarmKeep: { value: G.warmKeep }, uLensVig: { value: G.lensVignette }, uPivot: { value: G.contrastPivot }, uGrainSize: { value: G.grainSize },
        tLut: { value: makeLutTexture(1) }, uLutAmt: { value: LUT.amt },
        uFade: { value: 1 }, uIris: { value: 0 }, uIrisC: { value: new THREE.Vector2(0.5, 0.5) }, uDread: { value: 0 }, uMono: { value: 0 } },
      vertexShader: FSV, defines: this.ios ? { QH_NO_CA: 1 } : {},
      fragmentShader: `precision highp float; uniform sampler2D tScene; uniform sampler2D tBloom; uniform vec2 uRes; uniform float uTime, uExposure, uBloom, uSat, uContrast, uFloor, uGrain, uVig, uCA; uniform vec3 uShadowTint; uniform sampler2D tHalo; uniform float uPivot, uHalo, uKnee, uBloomMul, uContrastMul, uShadowCool, uWarmKeep, uLensVig, uGrainSize, uFade, uIris, uDread, uMono; uniform vec3 uHaloTint; uniform vec2 uIrisC; uniform sampler2D tLut; uniform float uLutAmt; varying vec2 vUv;
        ${TMCH}
        ${SANE}
        float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        // overhaul step 3: per-loop 16^3 LUT (256x16 strip). Applied in a perceptual (gamma 2.2) space, 2 taps with a manual blue-slice lerp.
        vec3 qhLut(vec3 lin){
          vec3 s = pow(clamp(lin, 1e-4, 1.0), vec3(0.4545)) * 15.0; float b0 = min(floor(s.b), 14.0); float fb = s.b - b0;
          vec2 u0 = vec2((b0 * 16.0 + s.r + 0.5) / 256.0, (s.g + 0.5) / 16.0), u1 = vec2(((b0 + 1.0) * 16.0 + s.r + 0.5) / 256.0, (s.g + 0.5) / 16.0);
          vec3 o = mix(texture2D(tLut, u0).rgb, texture2D(tLut, u1).rgb, fb); return pow(max(o, vec3(1e-4)), vec3(2.2));
        }
        void main(){
          vec2 cc = vUv - 0.5; float r2 = dot(cc*vec2(1.0,0.56), cc*vec2(1.0,0.56));
          vec2 ca = cc * (uCA + uDread * 0.002) * (0.5 + 4.0*r2);
          #ifdef QH_NO_CA
          vec3 c = sane(texture2D(tScene, vUv).rgb);
          #else
          vec3 c = sane(vec3(texture2D(tScene, vUv + ca).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - ca).b));
          #endif
          // bloom is luminance-only (extract writes r=g=b) and re-tinted with one fixed neutral-cool vector: it can never introduce hue
          float bll = max(saneF(texture2D(tBloom, vUv).r) - uKnee, 0.0);
          c = c * uExposure + vec3(0.95, 0.96, 1.0) * bll * uBloom * uBloomMul;
          if (uHalo > 0.0) { float hl = max(saneF(texture2D(tHalo, vUv).r) - uKnee * 0.5, 0.0); c += hl * uHaloTint * uHalo * 4.0; }
          c = NeutralToneMapping(sane(c));
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, uSat * (1.0 - uMono));
          float sh = 1.0 - smoothstep(0.0, 0.16, l);
          c = mix(c, c * vec3(1.0 - 0.10 * uShadowCool, 1.0 - 0.12 * uShadowCool, 1.0 + 0.12 * uShadowCool), sh);
          float wm = smoothstep(0.06, 0.2, c.r - c.b) * smoothstep(0.02, 0.2, l); c = mix(c, c * vec3(1.0 + uWarmKeep, 1.0 - 0.5 * uWarmKeep, 1.0 - uWarmKeep), wm);
          c = uPivot * pow(max(c, 0.0) / uPivot, vec3(uContrast * uContrastMul));
          float hiM = smoothstep(0.35, 0.8, l);
          // M4: the grade protects highlights - bright pixels (lamp cores, bloom halos, flashlight hotspot) bypass the LUT darkening, so glow survives the grade
          if (uLutAmt > 0.0) c = mix(c, qhLut(c), uLutAmt * (1.0 - 0.90 * smoothstep(0.28, 0.75, max(c.r, max(c.g, c.b)))));
          c.g = min(c.g, max(c.r, c.b)); // neutral cap: never pull G down to R (that turned per-pixel noise purple/magenta)
          vec3 floorCol = uShadowTint / max(uShadowTint.b, 1e-5) * uFloor; c = mix(floorCol, vec3(1.0), c);
          float vg = smoothstep(0.75, 0.05, r2 * 1.7); c *= mix(1.0 - min(0.95, uVig + uDread * 0.15), 1.0, vg);
          if (uLensVig > 0.0) { float lr = length(vec2(cc.x * 0.92, cc.y * 2.0)) * 0.75; float cos4 = 1.0 / ((1.0 + lr * lr) * (1.0 + lr * lr)); c *= mix(1.0, cos4, uLensVig * 2.0); }
          if (uIris > 0.0) { vec2 d = (vUv - uIrisC) * vec2(uRes.x / uRes.y, 1.0); c *= smoothstep(uIris, uIris * 0.92, length(d)) ; }
          c *= uFade;
          c.g = min(c.g, max(c.r, c.b));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          vec2 px = floor(vUv * uRes / uGrainSize); float t = fract(uTime * 7.13) * 173.0;
          float g = (h21(px + t * 1.7) + h21(px.yx + 57.0 + t * 3.1)) - 1.0;
          float lum = dot(gl_FragColor.rgb, vec3(0.333));
          gl_FragColor.rgb += g * uGrain * uFade * (0.35 + 0.65 * smoothstep(0.0, 0.25, lum) * (1.0 - 0.6 * lum));
          gl_FragColor.rgb += (h21(px + 3.1) - 0.5) / 255.0;
          gl_FragColor.g = min(gl_FragColor.g, max(gl_FragColor.r, gl_FragColor.b));
        }` });
    const qg = new THREE.BufferGeometry(); qg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); qg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(qg, this.comp); this.quad.frustumCulled = false; this.pScene = new THREE.Scene(); this.pScene.add(this.quad); this.pCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  setLoop(loop) { // overhaul step 3: rebuild the per-loop LUT strip (only when the loop changes)
    if (this._lutLoop === loop) return; this._lutLoop = loop; const old = this.comp.uniforms.tLut.value; this.comp.uniforms.tLut.value = makeLutTexture(loop); if (old && old.dispose) old.dispose();
  }
  setPreset(PS, clarity = false) {
    const P = PS.post, u = this.comp.uniforms, G = this.T.grade;
    u.uExposure.value = PS.exposure * G.exposureMul; u.uBloom.value = P.bloomStrength; u.uSat.value = P.sat; u.uContrast.value = P.contrast; u.uShadowTint.value.set(P.shadowTint);
    u.uFloor.value = P.blackFloor; u.uGrain.value = P.grain * (G.grainMul || 1); u.uVig.value = P.vignette; u.uCA.value = P.ca; u.uContrastMul.value = clarity && G.clarityContrastMul ? G.clarityContrastMul : G.contrastMul;
    this.bright.uniforms.uTh.value = P.bloomThreshold * this.T.bloom.thresholdMul; this.bright.uniforms.uExp.value = u.uExposure.value;
  }

  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.pScene, this.pCam); }
  render(scene, camera, t) {
    const r = this.r; r.setRenderTarget(this.rt); r.render(scene, camera);
    this.pass(this.bright, this.bA); const b = this.blur.uniforms;
    b.tSrc.value = this.bA.texture; b.uDir.value.set(1 / this.qw, 0); this.pass(this.blur, this.bB);
    b.tSrc.value = this.bB.texture; b.uDir.value.set(0, 1 / this.qh); this.pass(this.blur, this.bA);
    if (this.hA) {
      b.tSrc.value = this.bA.texture; b.uDir.value.set(2.5 / this.qw, 0); this.pass(this.blur, this.hA); b.tSrc.value = this.hA.texture; b.uDir.value.set(0, 2.5 / this.hh); this.pass(this.blur, this.hB);
      b.tSrc.value = this.hB.texture; b.uDir.value.set(1.2 / this.hw, 0); this.pass(this.blur, this.hA); b.tSrc.value = this.hA.texture; b.uDir.value.set(0, 1.2 / this.hh); this.pass(this.blur, this.hB);
    }
    this.comp.uniforms.uTime.value = t; this.pass(this.comp, null);
  }
}
