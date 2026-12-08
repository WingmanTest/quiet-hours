// ===== DEV FPS counter (temporary, remove before release) =====================================================================
// Top-right, tiny monospace, white ~45%, no background, inset from the iPhone safe area. Off by default (zero chrome).
// On/off: URL ?fps=1 turns it on, ?fps=0 forces it off; otherwise the DEV "FPS" button in the Field Log decides (localStorage
// 'quiet_hours_fps', separate from the save). Counts RENDERED frames (hooked at the renderer, so the locked-30 pacing is what
// you see). Shows the smoothed average fps and the worst rendered-frame gap in the last second, e.g. "30 · 41ms", updated 2x/s.
// To strip: delete this file, the two `fps.rendered()` lines in engine.js / recorder3d.js, and the DEV FPS block in hud.js / main.js.
import { Q } from './config.js';
const KEY = 'quiet_hours_fps';
const forced = Q.get('fps'); // '1' | '0' | null
let stored = null; try { stored = localStorage.getItem(KEY); } catch (e) {}
let on = forced === '1' ? true : forced === '0' ? false : stored === '1';
let el = null, last = 0, avg = 0, nextText = 0, shown = '';
const N = 256; const gaps = new Float32Array(N); let gi = 0, gn = 0;

function ensureEl() {
  if (el) return el;
  el = document.createElement('div'); el.id = 'fpsMeter'; el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;top:calc(6px + env(safe-area-inset-top, 0px));right:calc(8px + env(safe-area-inset-right, 0px));z-index:70;'
    + 'pointer-events:none;font:400 10px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:rgba(255,255,255,.45);'
    + 'letter-spacing:.02em;white-space:nowrap;background:none;text-shadow:0 1px 2px rgba(0,0,0,.6)';
  document.body.appendChild(el); return el;
}
function setVisible(v) { if (v) ensureEl().style.display = 'block'; else if (el) el.style.display = 'none'; if (!v) { last = 0; gn = 0; avg = 0; } }

export const fps = {
  get on() { return on; },
  set(v) { on = !!v; try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {} if (forced === '0') on = false; setVisible(on); },
  toggle() { this.set(!on); return on; },
  // call once per frame actually drawn to the screen
  rendered() {
    if (!on) return; const now = performance.now();
    if (last) { const d = now - last; avg = avg ? avg + (d - avg) * 0.1 : d; gaps[gi] = d; gi = (gi + 1) % N; if (gn < N) gn++; }
    last = now;
    if (now < nextText) return; nextText = now + 500;
    // worst gap among samples from the last second: samples are consecutive, so walk back until their summed length exceeds 1 s
    let sum = 0, w = 0; for (let i = 0, k = gi; i < gn; i++) { k = (k - 1 + N) % N; sum += gaps[k]; if (gaps[k] > w) w = gaps[k]; if (sum >= 1000) break; }
    const txt = (avg ? Math.round(1000 / avg) : 0) + ' \u00b7 ' + Math.round(w) + 'ms';
    if (txt !== shown) { shown = txt; ensureEl().textContent = txt; }
  },
};
setVisible(on);
// ===== /DEV FPS counter ========================================================================================================
