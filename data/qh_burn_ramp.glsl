// qh_burn_ramp.glsl — Quiet Hours progressive burn (manifest §F, E-01). Three.js r170 onBeforeCompile chunk.
// Uniforms: uBurn 0..4 (F.5 per loop), uEpi = vec2(-2.60, -21.60) (XZ epicentre, Room 9), uRings = vec3(6,12,20), tBurn = qh_arch_trim_burn_01.
// Vertex attribute _BURNMASK (exported by every architecture GLB as attribute `_burnmask` in three):
//   R = height mask (soot rises), G = crevice/AO (jamb tops, corners), B = trim mask (baseboard / rails scorch first).
// --- vertex (after #include <worldpos_vertex>):
//   vBurnMask = _burnmask.rgb; vWorldXZ = (modelMatrix * vec4(transformed,1.0)).xz;
// --- fragment (after #include <map_fragment>):
uniform float uBurn; uniform vec2 uEpi; uniform vec3 uRings; uniform sampler2D tBurn;
varying vec3 vBurnMask; varying vec2 vWorldXZ;
float qhRingK(float r){ return r < uRings.x ? 0.0 : (r < uRings.y ? 0.75 : (r < uRings.z ? 1.5 : 99.0)); }
vec4 qhBurnRow(vec2 uv, float row){ // row 1..3 -> V band on the 1024^2 sheet (rows stacked top->bottom)
  vec2 u = vec2(fract(uv.x), (row - 1.0 + fract(uv.y)) / 3.0); return texture2D(tBurn, u); }
void qhApplyBurn(inout vec4 diffuse, inout float rough, vec2 uv){
  float r = distance(vWorldXZ, uEpi);
  float local = clamp(uBurn - qhRingK(r), 0.0, 4.0);
  // surface bias: soot rises (R), collects in crevices (G), trims scorch first (B)
  local += 0.35 * vBurnMask.r + 0.25 * vBurnMask.g + 0.5 * vBurnMask.b - 0.4;
  local = clamp(local, 0.0, 4.0);
  if (local <= 0.001) return;
  float row = clamp(ceil(min(local, 3.0)), 1.0, 3.0);
  vec4 b = qhBurnRow(uv, row);
  float t = smoothstep(row - 1.0, row, min(local, 3.0)) * b.a;
  diffuse.rgb = mix(diffuse.rgb, b.rgb, t);
  rough = mix(rough, 0.92, t);
  float charK = smoothstep(3.0, 4.0, local);            // stage 4: row 3 + char multiplier
  diffuse.rgb *= mix(1.0, 0.28, charK);
}
// usage: qhApplyBurn(diffuseColor, roughnessFactor, vUv); (call after <roughnessmap_fragment>)
