// Field-log logic: the current objective is DERIVED from live game state (flags, inventory, doors) every time it is asked for, never stored
// as stale text. Wording is diegetic and short, and never names a loop / pass / number. Findings are discovered-only (no empty slots, so the
// log can't telegraph how much is left); order of discovery is kept in save.log.

const RELEASED = (S, n) => !!S.f['f_release_L' + n];

// -> { id, text }. `id` changes exactly when the player's next step changes (drives the fade-in toast).
export function currentObjective(g) {
  const S = g.save, f = S.f, n = g.loop, W = g.world, fdOpen = !!(W && W.doors.FD && W.doors.FD.angle > 20) || !!g.fdOpened;
  const tape = (id) => !!f['f_tape_' + id + '_played'];
  const O = (id, text) => ({ id: 'o_' + n + '_' + id, text });
  if (n >= 8) return fdOpen ? O('down', 'Go down the stairs.') : O('fd', 'Open the fire door at the end of the corridor.');
  if (RELEASED(S, n)) return fdOpen ? O('stairs', 'Go through the fire door.') : O('exit', 'The exit sign is lit. Reach the fire door at the end of the corridor.');
  switch (n) {
    case 1: {
      const t = tape('T-01'), c = !!f.f_cal_sample_taken;
      if (!t && !c) return O('both', 'Play the surveyor\u2019s tape in the Nurses\u2019 Station. Calibrate the recorder in the Audiometry Booth.');
      if (t) return O('cal', 'Calibrate the recorder in the Audiometry Booth.');
      return O('tape', 'Play the surveyor\u2019s tape in the Nurses\u2019 Station.');
    }
    case 2: {
      const k = (tape('T-02') ? 1 : 0) + (tape('T-03') ? 1 : 0);
      return k === 0 ? O('reels', 'Listen to the reels \u2014 the deck in the Audiometry Booth, and the rack in the Nurses\u2019 Station.') : O('reel1', 'One reel left to hear. Try the other deck.');
    }
    case 3: {
      const k = (tape('T-04') ? 1 : 0) + (tape('T-05') ? 1 : 0);
      return k === 0 ? O('rec', 'Listen to the reel in the Nurses\u2019 Station and the dictaphone in the Linen Alcove.') : O('rec1', 'One recording left to hear.');
    }
    case 4: return g.ringOnBoard && !S.inv.itm_key_ring_obs ? O('ring', 'The key ring hangs on the board in the Nurses\u2019 Station. Lift it quietly.') : O('ringfind', 'Something was left in the Nurses\u2019 Station.');
    case 5: {
      const d = !!f.f_doc_D01_read, t = tape('T-06');
      if (!S.inv.itm_key_ring_obs) return O('noring', 'Find the key ring.');
      if (!f.f_cabinet_open) return O('cab', 'Open the cabinet in the Nurses\u2019 Station with the key ring.');
      if (!d && !t) return O('cabin', 'Read and listen to what is in the cabinet.');
      return d ? O('cabtape', 'Play the tape from the cabinet.') : O('cabdoc', 'Read the document from the cabinet under raking light.');
    }
    case 6: return O('panel', 'The fire panel is muted. Unmute it in the Nurses\u2019 Station.');
    case 7:
      if (!f.f_padlock_open) return O('pad', 'Open the padlock on Observation Room 9 with the key ring.');
      if (!f.f_grille_open) return O('grille', 'Open the grille in Observation Room 9.');
      return O('bolt', 'Draw the bolt.');
    default: return O('go', 'Keep going.');
  }
}

// discovered-only findings, in the order they were first noticed. [id, test, text]
const FIND = [
  ['cal', (S) => S.f.f_cal_sample_taken, 'Calibration sample recorded'],
  ['t01', (S) => S.f['f_tape_T-01_played'], 'Surveyor\u2019s tape \u2014 heard to the end'],
  ['t02', (S) => S.f['f_tape_T-02_played'], 'Reel recording \u2014 heard'],
  ['t03', (S) => S.f['f_tape_T-03_played'], 'Reel recording \u2014 heard'],
  ['t04', (S) => S.f['f_tape_T-04_played'], 'Reel recording \u2014 heard'],
  ['t05', (S) => S.f['f_tape_T-05_played'], 'Dictaphone recording \u2014 heard'],
  ['t06', (S) => S.f['f_tape_T-06_played'], 'Tape from the cabinet \u2014 heard'],
  ['t07', (S) => S.f['f_tape_T-07_played'], 'Dictaphone from the drawer \u2014 heard'],
  ['ring', (S) => S.inv.itm_key_ring_obs, 'Key ring \u2014 taken from the board'],
  ['cab', (S) => S.f.f_cabinet_open, 'Cabinet in the Nurses\u2019 Station \u2014 opened'],
  ['doc', (S) => S.f.f_doc_D01_read, 'Document \u2014 read under raking light'],
  ['drawer', (S) => S.f.f_drawer_open, 'Drawer in the Audiometry Booth \u2014 opened'],
  ['panel', (S) => S.f.f_panel_unmuted, 'Fire panel \u2014 unmuted'],
  ['pad', (S) => S.f.f_padlock_open, 'Padlock on Room 9 \u2014 opened'],
  ['grille', (S) => S.f.f_grille_open, 'Grille in Room 9 \u2014 opened'],
  ['bolt', (S) => S.f.f_bolt_open, 'Bolt \u2014 drawn'],
  ['exit', (S) => Object.keys(S.f).some((k) => /^f_release_L\d+$/.test(k) && S.f[k]), 'Fire door \u2014 unlocked'],
];

// call often (cheap); appends newly satisfied findings to save.log in discovery order
export function syncFindings(g) {
  const S = g.save; const log = S.log || (S.log = []); const have = new Set(log.map((e) => e.id)); let changed = false;
  for (const [id, test, text] of FIND) if (!have.has(id) && test(S)) { log.push({ id, text }); changed = true; }
  return changed;
}
export function addNote(g, key, text) { // a clue read off a card / plate / board
  const S = g.save; const log = S.log || (S.log = []); const id = 'n:' + key; if (log.some((e) => e.id === id)) return;
  log.push({ id, text, note: true }); if (log.length > 40) log.shift();
}
export function findingsList(g) { syncFindings(g); return (g.save.log || []).slice().reverse(); } // newest first

// World objects that belong to the *current* objective (for the soft quest rim).
export function questProps(g) {
  const o = currentObjective(g); if (!o) return [];
  const step = String(o.id).replace(/^o_\d+_/, '');
  const A = (g.world && g.world.anchors) || {};
  const out = []; const add = (k, obj) => { const o2 = obj || A[k]; if (o2 && o2.visible !== false) out.push({ key: k, obj: o2 }); };
  const tape = (id) => !!(g.save.f['f_tape_' + id + '_played']);
  // NS tapes start on the rack; the desk deck only becomes usable once takeReel() has mounted the reel for this loop.
  // Outline the rack until then, otherwise a glow sits on a deck that tryTap silently ignores (usable() is false).
  const wantNs = g.loop === 2 ? 'TH-11' : g.loop === 3 ? 'JL-11' : null;
  const nsMounted = !!(wantNs && g.save.puz && g.save.puz.deck_NS && g.save.puz.deck_NS.reel === wantNs);
  const nsReel = () => { if (nsMounted) { add('deck_ns'); add('reel_ns'); } else add('rack'); };
  switch (step) {
    case 'both': add('calkit'); add('surveyor'); break;
    case 'cal': add('calkit'); break;
    case 'tape': add('surveyor'); break;
    case 'reels':
      if (!tape('T-02')) { add('deck_ab'); add('reel_ab'); }
      if (!tape('T-03')) nsReel();
      break;
    case 'reel1':
      if (!tape('T-02')) { add('deck_ab'); add('reel_ab'); }
      else nsReel();
      break;
    case 'rec':
      if (!tape('T-04')) nsReel();
      if (!tape('T-05')) add('t05_la');
      break;
    case 'rec1':
      if (!tape('T-04')) nsReel();
      else add('t05_la');
      break;
    case 'ring':
    case 'ringfind':
    case 'noring':
      // Only the key ring is interactable, and only once it is on the board. The empty keyboard is not a tap target.
      if (g.ringMesh && g.ringMesh.visible) add('ring', g.ringMesh);
      break;
    case 'cab':
    case 'cabin':
    case 'cabtape':
    case 'cabdoc': add('cabinet'); break;
    case 'panel': add('firepanel'); break;
    case 'pad': add('padlock'); break;
    case 'grille': add('grille'); break;
    case 'bolt': add('bolt'); break;
    case 'exit':
    case 'fd': add('maglock'); break;
    default: break;
  }
  return out;
}
