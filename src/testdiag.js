// Live iPhone diagnostic overlay. Mounted ONLY when attachTestDiag() is called (?test=1).
// Four isolation toggles (+ a 5th Lights: 1/4) so a real Metal GPU can show which single layer makes ceiling confetti vanish.
import * as THREE from 'three';

export function attachTestDiag(eng) {
  const r = eng.renderer, post = eng.post, L = eng.lighting;
  const st = {
    post: true,
    glows: true,
    ceilTex: true,
    half: post.rt.texture.type === THREE.HalfFloatType,
    lights4: true,
    spr: true, cone: true, fog: true, // sub-layers of Glows (second row)
  };
  const flatMat = new THREE.MeshLambertMaterial({ color: 0x666a72 });

  const bar = document.createElement('div');
  bar.id = 'qhTest';
  bar.setAttribute('role', 'toolbar');
  bar.style.cssText = [
    'position:fixed',
    'top:calc(6px + env(safe-area-inset-top, 0px))',
    'left:4px',
    'right:4px',
    'z-index:10000',
    'display:flex',
    'gap:3px',
    'pointer-events:auto',
    'font:600 10px/1.15 -apple-system,system-ui,sans-serif',
    'letter-spacing:.01em',
    '-webkit-user-select:none',
    'user-select:none',
  ].join(';');

  const bar2 = document.createElement('div'); bar2.id = 'qhTest2';
  bar2.style.cssText = bar.style.cssText; bar2.style.top = 'calc(44px + env(safe-area-inset-top, 0px))';
  const mk = (key, labelFn, host = bar) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.qh = key;
    b.style.cssText = [
      'flex:1 1 0',
      'pointer-events:auto',
      'touch-action:manipulation',
      '-webkit-tap-highlight-color:transparent',
      'background:rgba(8,8,12,.62)',
      'color:#e8e4df',
      'border:1px solid rgba(255,255,255,.30)',
      'border-radius:6px',
      'padding:8px 1px',
      'margin:0',
      'min-width:0',
      'white-space:nowrap',
    ].join(';');
    const paint = () => {
      b.textContent = labelFn();
      const isolated = (key === 'post' && !st.post) || (key === 'glows' && !st.glows) || (key === 'ceil' && !st.ceilTex)
        || (key === 'rt' && st.half) || (key === 'lights' && !st.lights4)
        || (key === 'spr' && !st.spr) || (key === 'cone' && !st.cone) || (key === 'fog' && !st.fog);
      b.style.borderColor = isolated ? 'rgba(255,196,110,.85)' : 'rgba(255,255,255,.30)';
      b.style.color = isolated ? '#ffd89a' : '#e8e4df';
    };
    b._paint = paint;
    paint();
    const on = (e) => { e.preventDefault(); e.stopPropagation(); toggle(key); };
    b.addEventListener('pointerdown', on, { capture: true });
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); }, { capture: true });
    host.appendChild(b);
    return b;
  };

  const labels = {
    post: () => st.post ? 'Post: ON' : 'Post: OFF',
    glows: () => st.glows ? 'Glows: ON' : 'Glows: OFF',
    ceil: () => st.ceilTex ? 'Ceil: TEX' : 'Ceil: FLAT',
    rt: () => st.half ? 'RT: HF' : 'RT: 8b',
    lights: () => st.lights4 ? 'Lights: 4' : 'Lights: 1',
    spr: () => st.spr ? 'Sprites: ON' : 'Sprites: OFF',
    cone: () => st.cone ? 'Shafts: ON' : 'Shafts: OFF',
    fog: () => st.fog ? 'Haze+Ash: ON' : 'Haze+Ash: OFF',
  };
  const btns = {};
  for (const k of ['post', 'glows', 'ceil', 'rt', 'lights']) btns[k] = mk(k, labels[k]);
  for (const k of ['spr', 'cone', 'fog']) btns[k] = mk(k, labels[k], bar2);
  document.body.appendChild(bar); document.body.appendChild(bar2);

  function hideGlows() { // master Glows toggle and the three sub-layers (sprites / shafts+accent shaft / haze+ash)
    if (!st.glows || !st.spr) for (const { sp } of L.glows || []) sp.visible = false;
    if (!st.glows || !st.cone) { for (const { m } of L.shafts || []) m.visible = false; if (L.accShaft) L.accShaft.visible = false; }
    if (!st.glows || !st.fog) { for (const m of L.haze || []) m.visible = false; if (L.ash) L.ash.visible = false; }
  }
  function keepOnePool() {
    let kept = false;
    for (const p of L.pool || []) {
      if (!kept && p.fix && p.l.intensity > 0) { kept = true; continue; }
      p.l.intensity = 0;
    }
  }
  function setCeil(flat) {
    const root = (eng.world && (eng.world.arch || eng.world.root)) || eng.scene;
    root.traverse((o) => {
      if (!o.isMesh || o.userData.archMat !== 'ceil') return;
      if (flat) {
        if (o.userData._qhCeilTex === undefined) o.userData._qhCeilTex = o.material;
        o.material = flatMat;
      } else if (o.userData._qhCeilTex !== undefined) {
        o.material = o.userData._qhCeilTex;
      }
    });
  }

  function toggle(key) {
    if (key === 'post') st.post = !st.post;
    else if (key === 'glows') st.glows = !st.glows;
    else if (key === 'ceil') { st.ceilTex = !st.ceilTex; setCeil(!st.ceilTex); }
    else if (key === 'rt') { st.half = !st.half; post.swapSceneRT(st.half); }
    else if (key === 'lights') st.lights4 = !st.lights4;
    else if (key === 'spr' || key === 'cone' || key === 'fog') st[key] = !st[key];
    { // layers switched back ON: restore the visibility that Lighting.apply() set (ash / accent shaft are not refreshed every tick)
      const PS = L.PS, A = PS && PS.ash, AK = PS && PS.accent && PS.accent.kind;
      if (L.ash && st.glows && st.fog) L.ash.visible = !!(A && A.enabled && A.count > 0);
      if (L.accShaft && st.glows && st.cone) L.accShaft.visible = !!(L.T.practicals.accentShaft && (AK === 'panel' || AK === 'sodium'));
    }
    // apply immediately (don't wait for the next tick) so the user sees the confetti vanish on the same tap
    hideGlows();
    if (!st.lights4) keepOnePool();
    for (const b of Object.values(btns)) b._paint();
    window.__test = api();
  }

  const lup = L.update.bind(L);
  L.update = (dt, t, ctx) => {
    lup(dt, t, ctx);
    hideGlows();
    if (!st.lights4) keepOnePool();
  };

  const postRender = post.render.bind(post);
  post.render = (scene, camera, t) => {
    if (!st.post) {
      r.setRenderTarget(null);
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.render(scene, camera);
      r.toneMapping = THREE.NoToneMapping;
      return;
    }
    postRender(scene, camera, t);
  };

  function api() {
    return {
      post: st.post, glows: st.glows, spr: st.spr, cone: st.cone, fog: st.fog, ceilTex: st.ceilTex, half: st.half, lights4: st.lights4,
      rtType: post.rt.texture.type, rtColorSpace: post.rt.texture.colorSpace,
      toggle, buttons: [...bar.querySelectorAll('button')].map((b) => b.textContent),
    };
  }
  window.__test = api();
  return window.__test;
}
