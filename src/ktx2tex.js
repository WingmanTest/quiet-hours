// M4: KTX2 (Basis UASTC, mip-mapped) albedo / normal / roughness-metal maps for the main shell surfaces (assets/tex_ktx2/*.ktx2, encoded from the
// GLB-embedded 512^2 JPEGs with KTX-Software toktx 4.4.2). On GPUs this transcodes to ASTC 4x4 (iOS / Android) or BC7 / ETC2 (desktop), 8 bpp: ~0.35 MB per
// 512^2 map with mips instead of ~1.4 MB RGBA8, i.e. 9 maps drop from ~13 MB to ~3 MB of texture memory. Falls back cleanly, per material, to the GLB textures if
// KTX2 / WASM / workers are missing, a file fails to load or the transcode errors. ?ktx2=0 disables. Result is exposed as window.__ktx2 for QA.
import * as THREE from 'three';
// archMats.wainscot / booth fall back to the wall-paint material and plaster to the ceiling tile in the current asset set, so three unique shell materials carry the maps
const SETS = { paint: 'qh_wall_paint', ceil: 'qh_ceiling_tile', foam: 'qh_foam_eggcrate_sooted' };
const SLOTS = [['map', 'albedo'], ['normalMap', 'normal'], ['roughnessMap', 'mr']];
export async function applyKtx2Shell(renderer, archMats, aniso, Q) {
  const R = window.__ktx2 = { status: 'off', applied: [], failed: [], format: null, ms: 0 };
  if (Q.get('ktx2') === '0') return R;
  R.names = Object.fromEntries(Object.entries(archMats).map(([k, m]) => [k, m && m.name]));
  const t0 = performance.now(); let loader = null;
  try {
    const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
    loader = new KTX2Loader().setTranscoderPath('./vendor/three/addons/libs/basis/').setWorkerLimit(2).detectSupport(renderer);
    const names = [...new Set(Object.values(SETS))], cache = {};
    await Promise.all(names.flatMap((n) => SLOTS.map(async ([slot, suf]) => { try { cache[n + '_' + suf] = await loader.loadAsync(`./assets/tex_ktx2/${n}_${suf}.ktx2`); } catch (e) { R.failed.push(n + '_' + suf + ': ' + (e && e.message || e)); } })));
    const done = new Set();
    for (const [key, name] of Object.entries(SETS)) {
      const m = archMats[key]; if (!m || m.name !== name /* pick() may have fallen back to another material (e.g. booth -> wall paint) */ || !SLOTS.every(([, suf]) => cache[name + '_' + suf])) continue;
      for (const [slot, suf] of SLOTS) {
        const nt = cache[name + '_' + suf], old = m[slot]; if (!old && slot !== 'roughnessMap') continue;
        nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.anisotropy = Math.min(aniso, 4);
        if (old) { nt.repeat.copy(old.repeat); nt.offset.copy(old.offset); nt.rotation = old.rotation; nt.center.copy(old.center); nt.channel = old.channel; }
        if (slot === 'roughnessMap' && m.metalnessMap && m.metalnessMap === old) m.metalnessMap = nt;
        m[slot] = nt; if (old && !done.has(old)) { done.add(old); }
        R.format = nt.format;
      }
      m.needsUpdate = true; R.applied.push(key);
    }
    for (const o of done) { try { o.dispose(); } catch (e) {} }
    R.status = R.applied.length ? 'ok' : 'fallback'; R.ms = Math.round(performance.now() - t0);
  } catch (e) { R.status = 'error'; R.error = String(e && e.message || e); }
  finally { try { loader && loader.dispose(); } catch (e) {} }
  return R;
}
