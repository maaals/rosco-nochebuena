import * as sync from './sync.js';
import { CANCIONES } from './data/canciones.js';
import { PERSONAJES } from './data/personajes.js';
import { PELICULAS } from './data/peliculas.js';
import { ROSCO } from './data/rosco.js';
import { STOP_LETRAS, STOP_FIJAS, STOP_EXTRA } from './data/stop.js';

// ───────────────────────── Constantes ─────────────────────────
const LETRAS = 'ABCDEFGHIJLMNÑOPQRSTUVXYZ'.split('');
const COLORS = ['#4f9dff', '#ff9838', '#35d07f', '#c084fc'];
const DEF_NAMES = ['Equipo Azul', 'Equipo Naranja', 'Equipo Verde', 'Equipo Morado'];
const PHASES = ['songs', 'chars', 'films', 'stop', 'rosco'];
const PH = {
  songs: { name: 'Adivina la canción', icon: '🎵' },
  chars: { name: 'Adivina el personaje', icon: '🕵️' },
  films: { name: 'Películas con mímica', icon: '🎬' },
  stop: { name: 'STOP', icon: '✋' },
  rosco: { name: 'El Rosco', icon: '⭕' },
};
const DEF_FORM = {
  teams: [{ name: DEF_NAMES[0], n: 4 }, { name: DEF_NAMES[1], n: 4 }],
  songsPer: 1, chars: 3, films: 4, filmSecs: 60,
  stopRounds: 3, stopSecs: 90, stopCats: 7,
  base: 60, sSong: 5, sChar: 10, sFilm: 5, sStop: 1,
};
// [mínimo, máximo, paso]
const LIM = {
  n: [1, 15], songsPer: [0, 3], chars: [0, 8], films: [0, 10], filmSecs: [20, 180, 10],
  stopRounds: [0, 6], stopSecs: [30, 180, 15], stopCats: [4, 10],
  base: [0, 180, 10], sSong: [1, 20], sChar: [5, 30, 5], sFilm: [1, 20], sStop: [1, 5],
};

// ───────────────────────── Utilidades ─────────────────────────
const app = document.getElementById('app');
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/** Elige `count` índices de un banco de `pool` evitando los ya vistos en este dispositivo. */
function pickUnseen(kind, pool, count, exclude = []) {
  const all = store.get('nb_vistos', {});
  let seen = new Set(all[kind] || []);
  const ex = new Set(exclude);
  const idx = [...Array(pool).keys()].filter((i) => !ex.has(i));
  let avail = idx.filter((i) => !seen.has(i));
  if (avail.length < count) { seen = new Set(); avail = idx; }
  const out = shuffle(avail).slice(0, count);
  out.forEach((i) => seen.add(i));
  all[kind] = [...seen];
  store.set('nb_vistos', all);
  return out;
}

// Identificador de este dispositivo: sirve para reservar equipo.
const ID = store.get('nb_id', null) || Math.random().toString(36).slice(2, 10);
store.set('nb_id', ID);
const taken = (t) => { const o = L.room && L.room['eq' + t]; return !!o && o !== ID; };
const claim = (t) => sync.txKey(L.code, 'eq' + t, (cur) => (cur && cur !== ID ? undefined : ID), true);

// ───────────────────────── Estado local ─────────────────────────
const L = {
  screen: 'home', // home | create | game
  code: null, team: null, room: null, core: null, unsub: null,
  form: store.get('nb_form', null) || structuredClone(DEF_FORM),
  joinCode: new URLSearchParams(location.search).get('sala') || '',
  err: '', menu: false, adv: false, draft: null,
  au: { id: null, state: 'idle', found: '' },
};
L.form = { ...structuredClone(DEF_FORM), ...L.form };

// ───────────────────────── Partida nueva ─────────────────────────
function newCore(f) {
  const T = f.teams.length;
  const split = (arr, sizes) => sizes.map((s) => arr.splice(0, s));
  const deal = (kind, pool, sizes) => split(pickUnseen(kind, pool, sum(sizes)), sizes);
  const each = (n) => f.teams.map(() => n);
  const deck = {
    songs: deal('songs', CANCIONES.length, f.teams.map((t) => t.n * f.songsPer)),
    chars: deal('chars', PERSONAJES.length, each(f.chars)),
    films: deal('films', PELICULAS.length, each(f.films * 4)), // 4 opciones por ronda
    letters: pickUnseen('letters', STOP_LETRAS.length, f.stopRounds),
    cats: [...STOP_FIJAS.slice(0, f.stopCats), ...shuffle(STOP_EXTRA).slice(0, Math.max(0, f.stopCats - STOP_FIJAS.length))],
    rosco: f.teams.map(() => []),
  };
  LETRAS.forEach((l) => {
    const ids = pickUnseen('r' + l, ROSCO[l].length, T);
    f.teams.forEach((_, t) => deck.rosco[t].push(ids[t % ids.length]));
  });
  return {
    cfg: {
      teams: f.teams.map((t, i) => ({ name: (t.name || '').trim() || DEF_NAMES[i], n: t.n })),
      filmSecs: f.filmSecs, stopSecs: f.stopSecs, base: f.base,
      sSong: f.sSong, sChar: [1, 0.8, 0.6, 0.4, 0.2].map((k) => Math.round(f.sChar * k)), sFilm: f.sFilm, sStop: f.sStop,
    },
    deck,
    gain: { songs: each(0), chars: each(0), films: each(0), stop: each(0) },
    adj: each(0),
    ph: 'lobby',
    st: {},
  };
}

const total = (c, t) => Math.max(0, c.cfg.base + c.gain.songs[t] + c.gain.chars[t] + c.gain.films[t] + c.gain.stop[t] + c.adj[t]);
const nTeams = (c) => c.cfg.teams.length;
const opTeam = (c) => (c.st.team + 1) % nTeams(c); // equipo que maneja la app en canciones y personajes

function hasPhase(c, ph) {
  if (ph === 'rosco') return true;
  if (ph === 'stop') return c.deck.letters.length > 0;
  return c.deck[ph].some((a) => a.length);
}
function gotoNext(c) {
  let i = PHASES.indexOf(c.ph);
  do { i++; } while (i < PHASES.length && !hasPhase(c, PHASES[i]));
  c.ph = PHASES[Math.min(i, PHASES.length - 1)];
  c.st = { stage: 'intro' };
}

// Fases por turnos (canciones, personajes, películas)
function startTurns(c) {
  const items = c.deck[c.ph];
  c.st = { stage: 'turn', team: items.findIndex((a) => a.length), res: items.map(() => []), last: null };
}
function beginTurn(c) {
  const st = c.st;
  st.stage = 'play'; st.i = 0; st.clue = 0;
  st.pick = null; // mímica: opción elegida en esta ronda
}
const filmRounds = (c, t) => c.deck.films[t].length / 4;
function filmDone(c, ok) {
  const st = c.st;
  st.res[st.team].push(ok ? 1 : 0);
  if (ok) c.gain.films[st.team] += c.cfg.sFilm;
  st.i++; st.pick = null;
  if (st.i >= filmRounds(c, st.team)) endTurn(c);
}
function endTurn(c) {
  const st = c.st, items = c.deck[c.ph];
  let t = st.team + 1;
  while (t < items.length && !items[t].length) t++;
  if (t >= items.length) st.stage = 'sum';
  else { st.team = t; st.stage = 'turn'; }
}

// Rosco
function initRosco(c) {
  c.st = {
    stage: 'play', turn: 0, running: false, from: 0,
    left: c.cfg.teams.map((_, t) => total(c, t) * 1000),
    status: c.cfg.teams.map(() => LETRAS.map(() => 0)),
    pos: c.cfg.teams.map(() => 0),
    done: c.cfg.teams.map(() => false),
  };
}
function settle(st) {
  if (st.running) st.left[st.turn] = Math.max(0, st.left[st.turn] - (sync.now() - st.from));
  st.from = sync.now();
}
function advancePos(st, t) {
  for (let k = 1; k <= LETRAS.length; k++) {
    const p = (st.pos[t] + k) % LETRAS.length;
    if (st.status[t][p] === 0) { st.pos[t] = p; return true; }
  }
  return false;
}
function passTurn(c) {
  const st = c.st, T = nTeams(c);
  let nxt = -1;
  for (let k = 1; k <= T; k++) { const u = (st.turn + k) % T; if (!st.done[u]) { nxt = u; break; } }
  if (nxt === -1) { st.running = false; st.stage = 'sum'; return; }
  if (nxt === st.turn) return; // juega solo: el reloj sigue
  st.turn = nxt; st.running = false;
}
const roscoQ = (c, t, p) => ROSCO[LETRAS[p]][c.deck.rosco[t][p]];

// STOP
const stopLetter = (c, r) => STOP_LETRAS[c.deck.letters[r]];
const answers = (r, t) => parse(L.room && L.room[`a${r}_${t}`]) || [];
function autoMarks(c, r, t) {
  const letter = norm(stopLetter(c, r));
  const mine = answers(r, t);
  return c.deck.cats.map((_, i) => {
    const a = norm(mine[i]);
    if (!a || a[0] !== letter) return 0;
    const copied = c.cfg.teams.some((_, u) => u !== t && norm(answers(r, u)[i]) === a);
    return copied ? 1 : 2;
  });
}
function marksOf(c, r, t) {
  const saved = parse(L.room && L.room[`m${r}_${t}`]);
  return saved || { m: autoMarks(c, r, t), ok: false };
}
function ensureDraft(c) {
  const r = c.st.r;
  if (!L.draft || L.draft.r !== r || L.draft.code !== L.code || L.draft.team !== L.team) {
    L.draft = { code: L.code, team: L.team, r, vals: answers(r, L.team).slice(), dirty: false };
  }
  return L.draft;
}
let draftTimer = null;
function flushDraft() {
  clearTimeout(draftTimer);
  const d = L.draft;
  if (!d || d.code !== L.code) return;
  d.dirty = false;
  sync.setKey(d.code, `a${d.r}_${d.team}`, JSON.stringify(d.vals));
}

// ───────────────────────── Sincronización ─────────────────────────
function mut(fn) {
  return sync.txKey(L.code, 'core', (s) => {
    const c = JSON.parse(s);
    if (fn(c) === false) return undefined;
    return JSON.stringify(c);
  });
}

async function enter(code, team) {
  if (L.unsub) L.unsub();
  L.code = code; L.team = team; L.room = null; L.core = null; L.screen = 'game'; L.menu = false; L.draft = null;
  store.set('nb_yo', { code, team });
  render();
  L.unsub = await sync.subscribe(code, (room) => {
    L.room = room;
    L.core = room && room.core ? JSON.parse(room.core) : null;
    if (L.core && L.team != null) {
      const o = room['eq' + L.team];
      if (L.team >= nTeams(L.core) || (o && o !== ID)) { L.team = null; store.set('nb_yo', { code, team: null }); }
      else if (!o) claim(L.team);
    }
    render();
  });
}
function leave() {
  if (L.unsub) L.unsub();
  if (L.code && L.team != null && L.core) sync.setKey(L.code, 'eq' + L.team, null);
  stopAudio();
  Object.assign(L, { unsub: null, code: null, team: null, room: null, core: null, screen: 'home', menu: false, err: '' });
  localStorage.removeItem('nb_yo');
  history.replaceState(null, '', location.pathname);
  render();
}

// ───────────────────────── Audio (fragmentos de iTunes) ─────────────────────────
const audio = new Audio();
audio.onended = () => { L.au.state = 'idle'; render(); };
audio.onerror = () => { if (L.au.state !== 'idle' && !audio.src.startsWith('data:')) { L.au.state = 'error'; render(); } };
function stopAudio() { audio.pause(); L.au = { id: null, state: 'idle', found: '' }; }
function jsonp(url) {
  return new Promise((res, rej) => {
    const cb = 'nb_cb_' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const done = () => { delete window[cb]; s.remove(); clearTimeout(to); };
    const to = setTimeout(() => { done(); rej(new Error('timeout')); }, 8000);
    window[cb] = (d) => { done(); res(d); };
    s.onerror = () => { done(); rej(new Error('red')); };
    s.src = url + '&callback=' + cb;
    document.head.appendChild(s);
  });
}
// Busca el fragmento en iTunes y, si falla, en Deezer. Se guarda para no repetir la búsqueda.
const previews = new Map();
function findPreview(id) {
  let e = previews.get(id);
  if (e) return e;
  const song = CANCIONES[id], term = encodeURIComponent(`${song.t} ${song.a}`);
  e = { ready: false, val: null };
  e.promise = (async () => {
    try {
      const r = await fetch(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=5&country=ES`);
      const hit = ((await r.json()).results || []).find((x) => x.previewUrl);
      if (hit) return { url: hit.previewUrl, found: `${hit.trackName} — ${hit.artistName}` };
    } catch { /* probamos con Deezer */ }
    try {
      const d = await jsonp(`https://api.deezer.com/search?q=${term}&limit=5&output=jsonp`);
      const hit = (d.data || []).find((x) => x.preview);
      if (hit) return { url: hit.preview, found: `${hit.title} — ${hit.artist.name}` };
    } catch { /* sin fragmento */ }
    return null;
  })().then((v) => { e.ready = true; e.val = v; if (!v) previews.delete(id); return v; });
  previews.set(id, e);
  return e;
}
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
function startAudio(id, v) {
  audio.src = v.url;
  L.au = { id, state: 'playing', found: v.found };
  render();
  // Si el móvil bloquea el sonido porque ya no cuenta como toque del usuario, basta con volver a pulsar.
  audio.play().catch(() => { if (L.au.id === id && L.au.state === 'playing') { L.au.state = 'blocked'; render(); } });
}
function togglePlay(id) {
  const au = L.au;
  if (au.id === id && au.state === 'playing') { audio.pause(); au.state = 'paused'; return render(); }
  if (au.id === id && au.state === 'paused') { audio.play().catch(() => {}); au.state = 'playing'; return render(); }
  const e = findPreview(id);
  if (e.ready && e.val) return startAudio(id, e.val); // dentro del propio toque: el móvil lo permite
  L.au = { id, state: 'loading', found: '' };
  render();
  audio.src = SILENCE; audio.play().catch(() => {}); // desbloquea el audio en iPhone mientras llega el fragmento
  e.promise.then((v) => {
    if (L.au.id !== id || L.au.state !== 'loading') return;
    if (v) startAudio(id, v); else { L.au = { id, state: 'error', found: '' }; render(); }
  });
}

// ───────────────────────── Acciones ─────────────────────────
const turnKey = (c) => `${c.ph}.${c.st.stage}.${c.st.team}.${c.st.i}.${c.st.clue}.${c.st.pick}`;
const roscoKey = (c) => `${c.st.turn}.${c.st.pos[c.st.turn]}.${c.st.running}`;

const A = {
  go_create() { L.screen = 'create'; L.err = ''; },
  go_home() { L.screen = 'home'; L.err = ''; },
  toggle_adv() { L.adv = !L.adv; },
  step(el) {
    const k = el.dataset.k, d = +el.dataset.d, f = L.form;
    if (k === 'nTeams') {
      const n = Math.min(4, Math.max(2, f.teams.length + d));
      while (f.teams.length < n) f.teams.push({ name: DEF_NAMES[f.teams.length], n: f.teams[0].n });
      f.teams.length = n;
    } else if (k === 'n') {
      const t = f.teams[+el.dataset.t];
      t.n = Math.min(LIM.n[1], Math.max(LIM.n[0], t.n + d));
    } else {
      const [mn, mx, stp = 1] = LIM[k];
      f[k] = Math.min(mx, Math.max(mn, f[k] + d * stp));
    }
    store.set('nb_form', f);
  },
  async create() {
    const abc = 'ABCDEFGHJKLMNPRSTUVXYZ';
    const code = Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
    store.set('nb_form', L.form);
    await sync.setKey(code, 'core', JSON.stringify(newCore(L.form)));
    await enter(code, null);
  },
  async join() {
    const code = (L.joinCode || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (code.length !== 4) { L.err = 'El código tiene 4 letras.'; return; }
    L.err = 'Buscando sala…'; render();
    try {
      if (!(await sync.exists(code))) { L.err = 'No existe ninguna sala con ese código.'; return; }
    } catch { L.err = 'No se ha podido conectar. Revisa la conexión.'; return; }
    L.err = '';
    await enter(code, null);
  },
  async pick_team(el) {
    const t = +el.dataset.t, old = L.team;
    if (t !== old) {
      if ((await claim(t)) !== ID) { alert('Ese equipo ya lo lleva otro móvil.'); return; }
      L.team = t; L.draft = null;
      store.set('nb_yo', { code: L.code, team: t });
      if (old != null) sync.setKey(L.code, 'eq' + old, null);
    }
    L.menu = false;
  },
  free_teams() {
    if (!confirm('Úsalo solo si un móvil se ha quedado colgado o ha salido sin avisar. ¿Liberar los equipos ocupados?')) return;
    L.core.cfg.teams.forEach((_, t) => { if (taken(t)) sync.setKey(L.code, 'eq' + t, null); });
  },
  menu() { L.menu = !L.menu; },
  leave() { if (confirm('¿Salir de esta sala en este dispositivo?')) leave(); },
  new_game() { leave(); L.screen = 'create'; },
  async share() {
    const url = location.origin + location.pathname + '?sala=' + L.code;
    try {
      if (navigator.share) await navigator.share({ title: 'El Rosco de Nochebuena', text: `Únete a la sala ${L.code}`, url });
      else { await navigator.clipboard.writeText(url); alert('Enlace copiado'); }
    } catch { /* cancelado */ }
  },
  adj(el) {
    const t = +el.dataset.t, d = +el.dataset.d;
    mut((c) => {
      if (c.ph === 'rosco' && c.st.left) { settle(c.st); c.st.left[t] = Math.max(0, c.st.left[t] + d * 1000); }
      else c.adj[t] += d;
    });
  },

  start_game() { mut((c) => { if (c.ph !== 'lobby') return false; gotoNext(c); }); },
  ph_start() {
    mut((c) => {
      if (c.st.stage !== 'intro') return false;
      if (c.ph === 'stop') c.st = { stage: 'ready', r: 0, pts: [] };
      else if (c.ph === 'rosco') initRosco(c);
      else startTurns(c);
    });
  },
  turn_go() { const k = turnKey(L.core); mut((c) => { if (c.st.stage !== 'turn' || turnKey(c) !== k) return false; beginTurn(c); }); },
  ph_next() { const ph = L.core.ph; mut((c) => { if (c.ph !== ph || c.st.stage !== 'sum') return false; gotoNext(c); }); },

  // Canciones
  play() { const c = L.core; togglePlay(c.deck.songs[c.st.team][c.st.i]); },
  song(el) {
    const ok = el.dataset.v === '1', k = turnKey(L.core);
    stopAudio();
    mut((c) => {
      if (c.ph !== 'songs' || c.st.stage !== 'play' || turnKey(c) !== k) return false;
      const st = c.st, list = c.deck.songs[st.team];
      st.res[st.team].push(ok ? 1 : 0);
      if (ok) c.gain.songs[st.team] += c.cfg.sSong;
      st.last = { id: list[st.i], ok };
      st.i++;
      if (st.i >= list.length) endTurn(c);
    });
  },
  swap() {
    const c = L.core, ph = c.ph, k = turnKey(c);
    const pool = { songs: CANCIONES, chars: PERSONAJES, films: PELICULAS }[ph].length;
    const id = pickUnseen(ph, pool, 1, c.deck[ph].flat())[0];
    if (id == null) return;
    if (ph === 'songs') stopAudio();
    mut((c2) => {
      if (c2.ph !== ph || c2.st.stage !== 'play' || turnKey(c2) !== k) return false;
      const st = c2.st;
      c2.deck[ph][st.team][st.i] = id;
      st.clue = 0;
    });
  },

  // Personajes
  char(el) {
    const v = el.dataset.v, k = turnKey(L.core);
    mut((c) => {
      if (c.ph !== 'chars' || c.st.stage !== 'play' || turnKey(c) !== k) return false;
      const st = c.st, list = c.deck.chars[st.team];
      if (v === 'next') { if (st.clue >= 4) return false; st.clue++; return; }
      const ok = v === 'ok';
      st.res[st.team].push(ok ? st.clue + 1 : 0);
      if (ok) c.gain.chars[st.team] += c.cfg.sChar[st.clue];
      st.last = { id: list[st.i], ok };
      st.i++; st.clue = 0;
      if (st.i >= list.length) endTurn(c);
    });
  },

  // Películas
  film_pick(el) {
    const v = +el.dataset.v, k = turnKey(L.core);
    mut((c) => {
      if (c.ph !== 'films' || c.st.stage !== 'play' || turnKey(c) !== k || c.st.pick != null) return false;
      c.st.pick = v;
      c.st.endsAt = sync.now() + c.cfg.filmSecs * 1000;
    });
  },
  film(el) {
    const ok = el.dataset.v === '1', k = turnKey(L.core);
    mut((c) => {
      if (c.ph !== 'films' || c.st.stage !== 'play' || turnKey(c) !== k || c.st.pick == null) return false;
      filmDone(c, ok);
    });
  },

  // STOP
  stop_go() {
    mut((c) => {
      if (c.ph !== 'stop' || c.st.stage !== 'ready') return false;
      c.st.stage = 'play';
      c.st.startAt = sync.now() + 4000;
      c.st.endsAt = c.st.startAt + c.cfg.stopSecs * 1000;
    });
  },
  stop_shout() {
    const r = L.core.st.r;
    flushDraft();
    mut((c) => {
      if (c.ph !== 'stop' || c.st.stage !== 'play' || c.st.r !== r || sync.now() >= c.st.endsAt) return false;
      c.st.endsAt = sync.now();
      c.st.by = L.team;
    });
  },
  mark(el) {
    const c = L.core, r = c.st.r, i = +el.dataset.i;
    const m = marksOf(c, r, L.team).m.slice();
    m[i] = (m[i] + 2) % 3; // 2 → 1 → 0 → 2
    sync.setKey(L.code, `m${r}_${L.team}`, JSON.stringify({ m, ok: false }));
  },
  stop_ok() {
    const c = L.core, r = c.st.r;
    sync.setKey(L.code, `m${r}_${L.team}`, JSON.stringify({ m: marksOf(c, r, L.team).m, ok: true }));
  },
  stop_next() {
    const c = L.core, r = c.st.r;
    const all = c.cfg.teams.map((_, t) => marksOf(c, r, t));
    if (!all.every((x) => x.ok) && !confirm('Algún equipo no ha confirmado sus puntos. ¿Cerrar la ronda igualmente?')) return;
    const pts = all.map((x) => sum(x.m));
    mut((c2) => {
      if (c2.ph !== 'stop' || c2.st.stage !== 'review' || c2.st.r !== r) return false;
      c2.st.pts.push(pts);
      pts.forEach((p, t) => { c2.gain.stop[t] += p * c2.cfg.sStop; });
      c2.st.r++;
      c2.st.stage = c2.st.r >= c2.deck.letters.length ? 'sum' : 'ready';
    });
  },

  // Rosco
  rosco_go() { mut((c) => { if (c.ph !== 'rosco' || c.st.stage !== 'play' || c.st.running) return false; c.st.running = true; c.st.from = sync.now(); }); },
  rosco_pause() { mut((c) => { if (c.ph !== 'rosco' || !c.st.running) return false; settle(c.st); c.st.running = false; }); },
  rosco(el) {
    const v = el.dataset.v, k = roscoKey(L.core);
    mut((c) => {
      const st = c.st;
      if (c.ph !== 'rosco' || st.stage !== 'play' || !st.running || roscoKey(c) !== k) return false;
      settle(st);
      const t = st.turn, p = st.pos[t];
      if (v === 'pasa') { advancePos(st, t); passTurn(c); return; }
      st.status[t][p] = v === 'ok' ? 1 : 2;
      if (!advancePos(st, t)) st.done[t] = true;
      if (v === 'ko' || st.done[t]) passTurn(c);
    });
  },
};

// ───────────────────────── Vistas ─────────────────────────
const tname = (c, t) => `<b style="color:${COLORS[t]}">${esc(c.cfg.teams[t].name)}</b>`;
const stepper = (label, k, val, extra = '') => `
  <div class="stp"><span>${label}</span>
    <div><button data-act="step" data-k="${k}" data-d="-1" ${extra}>−</button><b>${val}</b><button data-act="step" data-k="${k}" data-d="1" ${extra}>+</button></div>
  </div>`;

function vHome() {
  return `
  <main class="center">
    <div class="logo"><span>⭕</span><h1>El Rosco<br>de Nochebuena</h1></div>
    ${sync.online ? '' : '<p class="warn">Modo local de prueba: falta la configuración de Firebase, así que solo se sincroniza entre pestañas de este navegador.</p>'}
    <button class="btn big gold" data-act="go_create">Crear partida</button>
    <div class="card">
      <label class="lbl" for="code">Unirse con código</label>
      <div class="joinrow">
        <input id="code" data-bind="joinCode" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" value="${esc(L.joinCode)}">
        <button class="btn" data-act="join">Entrar</button>
      </div>
      ${L.err ? `<p class="err">${esc(L.err)}</p>` : ''}
    </div>
  </main>`;
}

function vCreate() {
  const f = L.form;
  return `
  <main>
    <h2 class="title">Nueva partida</h2>
    <div class="card">
      <h3>Equipos</h3>
      ${stepper('Número de equipos', 'nTeams', f.teams.length)}
      ${f.teams.map((t, i) => `
        <div class="teamrow">
          <span class="dot" style="background:${COLORS[i]}"></span>
          <input data-name="${i}" maxlength="18" value="${esc(t.name)}" aria-label="Nombre del equipo ${i + 1}">
          <div class="mini"><button data-act="step" data-k="n" data-t="${i}" data-d="-1">−</button><b>${t.n}</b><button data-act="step" data-k="n" data-t="${i}" data-d="1">+</button></div>
        </div>`).join('')}
      <p class="hint">El número a la derecha son los miembros de cada equipo.</p>
    </div>
    <div class="card">
      <h3>Fases</h3>
      ${stepper('🎵 Canciones por miembro', 'songsPer', f.songsPer)}
      ${stepper('🕵️ Personajes por equipo', 'chars', f.chars)}
      ${stepper('🎬 Películas por equipo', 'films', f.films)}
      ${stepper('🎬 Segundos por película', 'filmSecs', f.filmSecs)}
      ${stepper('✋ Rondas de STOP', 'stopRounds', f.stopRounds)}
      ${stepper('✋ Segundos por ronda', 'stopSecs', f.stopSecs)}
      ${stepper('✋ Categorías', 'stopCats', f.stopCats)}
      <p class="hint">Pon 0 en una fase para saltártela.</p>
    </div>
    <div class="card">
      <h3>Tiempo para el rosco</h3>
      ${stepper('Segundos de salida', 'base', f.base)}
      <button class="link" data-act="toggle_adv">${L.adv ? 'Ocultar' : 'Ajustar'} premios de cada fase</button>
      ${L.adv ? `
        ${stepper('Canción acertada (s)', 'sSong', f.sSong)}
        ${stepper('Personaje a la 1.ª pista (s)', 'sChar', f.sChar)}
        <p class="hint">Cada pista extra resta una quinta parte del premio.</p>
        ${stepper('Película acertada (s)', 'sFilm', f.sFilm)}
        ${stepper('Segundos por punto de STOP', 'sStop', f.sStop)}` : ''}
    </div>
    <button class="btn big gold" data-act="create">Crear sala</button>
    <button class="btn ghost" data-act="go_home">Volver</button>
  </main>`;
}

function vTeam(c) {
  return `
  <main class="center">
    <p class="kicker">Sala</p><div class="code">${L.code}</div>
    <h2 class="title">¿De qué equipo es este móvil?</h2>
    ${c.cfg.teams.map((t, i) => `<button class="btn big" style="background:${COLORS[i]}" data-act="pick_team" data-t="${i}" ${taken(i) ? 'disabled' : ''}>${esc(t.name)}${taken(i) ? '<small>Ya lo lleva otro móvil</small>' : ''}</button>`).join('')}
    ${c.cfg.teams.some((_, i) => taken(i)) ? '<button class="link" data-act="free_teams">Liberar equipos ocupados</button>' : ''}
    <button class="btn ghost" data-act="leave">Salir</button>
  </main>`;
}

function header(c) {
  const st = c.st, rosco = c.ph === 'rosco' && st.left;
  return `
  <header class="top">
    <button class="menu" data-act="menu" aria-label="Menú">☰</button>
    <div class="chips">
      ${c.cfg.teams.map((t, i) => {
        const time = rosco
          ? (st.running && st.turn === i ? `<span data-end="${st.from + st.left[i]}"></span>` : fmt(st.left[i]))
          : total(c, i) + ' s';
        return `<div class="chip${i === L.team ? ' me' : ''}" style="--c:${COLORS[i]}"><span>${esc(t.name)}</span><b>${time}</b></div>`;
      }).join('')}
    </div>
  </header>`;
}

function vMenu(c) {
  return `
  <div class="overlay" data-act="menu"></div>
  <div class="sheet">
    <p class="kicker">Sala</p><div class="code small">${L.code}</div>
    <button class="btn" data-act="share">Compartir enlace de la sala</button>
    <h3>Este móvil es de</h3>
    <div class="row2">${c.cfg.teams.map((t, i) => `<button class="btn ${i === L.team ? '' : 'ghost'}" style="${i === L.team ? `background:${COLORS[i]}` : ''}" data-act="pick_team" data-t="${i}" ${taken(i) ? 'disabled' : ''}>${esc(t.name)}</button>`).join('')}</div>
    <h3>Corregir tiempos</h3>
    ${c.cfg.teams.map((t, i) => `
      <div class="adj"><span style="color:${COLORS[i]}">${esc(t.name)}</span>
        <div>${[-5, -1, 1, 5].map((d) => `<button data-act="adj" data-t="${i}" data-d="${d}">${d > 0 ? '+' + d : d}</button>`).join('')}</div>
      </div>`).join('')}
    <button class="btn ghost" data-act="leave">Salir de la sala</button>
    <button class="btn ghost" data-act="menu">Cerrar</button>
  </div>`;
}

function vLobby(c) {
  const d = c.deck;
  const lines = [
    hasPhase(c, 'songs') && `🎵 Canciones: ${d.songs.map((a) => a.length).join(' / ')}`,
    hasPhase(c, 'chars') && `🕵️ Personajes: ${d.chars[0].length} por equipo`,
    hasPhase(c, 'films') && `🎬 Películas: ${d.films[0].length / 4} por equipo, ${c.cfg.filmSecs} s cada una`,
    hasPhase(c, 'stop') && `✋ STOP: ${d.letters.length} rondas de ${c.cfg.stopSecs} s`,
    `⭕ Rosco: ${LETRAS.length} letras, ${c.cfg.base} s de salida`,
  ].filter(Boolean);
  return `
  <main class="center">
    <p class="kicker">Código de la sala</p><div class="code">${L.code}</div>
    <button class="link" data-act="share">Compartir enlace</button>
    <div class="card"><p>Este móvil juega con ${tname(c, L.team)}.</p>
      <p class="hint">Hace falta al menos un móvil por equipo. Los demás entran con el código.</p></div>
    <div class="card list">${lines.map((l) => `<p>${l}</p>`).join('')}</div>
    <button class="btn big gold" data-act="start_game">Empezar partida</button>
  </main>`;
}

const INTRO = {
  songs: (c) => `El equipo rival ve el título y os pone un fragmento. Cada canción acertada suma <b>${c.cfg.sSong} s</b> para el rosco. Una canción por turno; quien la adivina la dice en alto.`,
  chars: (c) => `El equipo rival os lee hasta 5 pistas de un personaje famoso. Si acertáis a la primera sumáis <b>${c.cfg.sChar[0]} s</b>; con cada pista extra el premio baja (${c.cfg.sChar.join(' · ')} s). Una sola respuesta por pista.`,
  films: (c) => `En cada ronda un mimo coge el móvil de su equipo, elige una película entre cuatro y la representa sin hablar. Hay <b>${c.cfg.filmSecs} s</b> por película y cada una acertada suma <b>${c.cfg.sFilm} s</b>. Una vez elegida no se puede cambiar.`,
  stop: (c) => `Todos los equipos a la vez. Sale una letra y rellenáis las casillas en <b>${c.cfg.stopSecs} s</b>. Luego se leen en alto: <b>2 puntos</b> si es válida y única, <b>1</b> si se repite, <b>0</b> si no vale. Cada punto es <b>${c.cfg.sStop} s</b>.`,
  rosco: () => `Cada equipo tiene su rosco y el tiempo que ha ganado. Un rival lee las preguntas. Si acertáis, seguís; si falláis o decís «pasapalabra», el reloj se para y juega el siguiente equipo. Gana quien más aciertos tenga.`,
};

function vIntro(c) {
  const n = PHASES.filter((p) => hasPhase(c, p)), i = n.indexOf(c.ph);
  return `
  <main class="center">
    <p class="kicker">${c.ph === 'rosco' ? 'Prueba final' : `Fase ${i + 1} de ${n.length - 1}`}</p>
    <div class="bigicon">${PH[c.ph].icon}</div>
    <h2 class="title">${PH[c.ph].name}</h2>
    <div class="card"><p>${INTRO[c.ph](c)}</p></div>
    ${c.ph === 'rosco' ? `<div class="card list">${c.cfg.teams.map((_, t) => `<p>${tname(c, t)}: <b>${total(c, t)} s</b></p>`).join('')}</div>` : ''}
    <button class="btn big gold" data-act="ph_start">Empezar</button>
  </main>`;
}

const dots = (res, n) => `<div class="dots">${Array.from({ length: n }, (_, i) => `<i class="${res[i] == null ? '' : res[i] ? 'ok' : 'ko'}"></i>`).join('')}</div>`;

function vTurn(c) {
  const st = c.st, films = c.ph === 'films';
  const actor = films ? st.team : opTeam(c);
  const mine = L.team === actor;
  const what = { songs: 'canciones', chars: 'personajes', films: 'películas' }[c.ph];
  const n = films ? filmRounds(c, st.team) : c.deck[c.ph][st.team].length;
  return `
  <main class="center">
    <p class="kicker">${PH[c.ph].icon} ${PH[c.ph].name}</p>
    <h2 class="title">Turno de ${tname(c, st.team)}</h2>
    <div class="card">
      ${films
        ? `<p>${n} ${what}, cada una con cuatro opciones a elegir. El mimo de ${tname(c, st.team)} coge este móvil y el resto de su equipo no puede mirar la pantalla.</p>`
        : `<p>${tname(c, st.team)} adivina ${n} ${what}. ${tname(c, actor)} maneja la app.</p>`}
    </div>
    ${mine
      ? `<button class="btn big gold" data-act="turn_go">${films ? 'Soy el mimo: empezar' : 'Empezar'}</button>`
      : `<p class="wait">Esperando a que ${tname(c, actor)} pulse «Empezar»…</p>`}
  </main>`;
}

function lastLine(c, label) {
  const l = c.st.last;
  if (!l) return '';
  const txt = c.ph === 'songs' ? `${CANCIONES[l.id].t} — ${CANCIONES[l.id].a}` : PERSONAJES[l.id].n;
  return `<p class="last ${l.ok ? 'ok' : 'ko'}">${label}: ${esc(txt)} ${l.ok ? '✓' : '✗'}</p>`;
}

function vSongs(c) {
  const st = c.st, list = c.deck.songs[st.team], n = list.length;
  const head = `<p class="kicker">🎵 Canción ${st.i + 1} de ${n} · adivina ${tname(c, st.team)}</p>`;
  if (L.team !== opTeam(c)) {
    return `<main class="center">${head}
      <div class="bigicon pulse">🎧</div>
      <h2 class="title">${L.team === st.team ? '¡Escuchad y adivinad!' : 'Escuchando…'}</h2>
      ${dots(st.res[st.team], n)}${lastLine(c, 'Anterior')}</main>`;
  }
  const id = list[st.i], s = CANCIONES[id];
  findPreview(id); // se busca ya, para que al pulsar suene al instante
  const au = L.au.id === id ? L.au : { state: 'idle' };
  const lbl = { idle: '▶ Reproducir fragmento', loading: 'Cargando…', playing: '⏸ Pausar', paused: '▶ Seguir', error: '▶ Reintentar', blocked: '▶ Pulsa otra vez para que suene' }[au.state];
  const yt = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${s.t} ${s.a}`);
  return `
  <main>${head}
    <div class="card hero">
      <p class="hint">Que no lo vean los rivales</p>
      <h2>${esc(s.t)}</h2><p class="sub">${esc(s.a)}</p>
      <button class="btn play${au.state === 'playing' ? ' on' : ''}" data-act="play">${lbl}</button>
      ${au.state === 'error' ? '<p class="err">No hay fragmento disponible. Ponla desde YouTube o cambia de canción.</p>' : ''}
      ${au.found ? `<p class="hint">Sonando: ${esc(au.found)}</p>` : ''}
      <div class="links"><a class="link" target="_blank" rel="noopener" href="${yt}">Abrir en YouTube</a><button class="link" data-act="swap">Cambiar canción</button></div>
    </div>
    <div class="row2">
      <button class="btn big ok" data-act="song" data-v="1">✓ Acierto<small>+${c.cfg.sSong} s</small></button>
      <button class="btn big ko" data-act="song" data-v="0">✗ Fallo</button>
    </div>
    ${dots(st.res[st.team], n)}
  </main>`;
}

function vChars(c) {
  const st = c.st, list = c.deck.chars[st.team], n = list.length, p = PERSONAJES[list[st.i]];
  const head = `<p class="kicker">🕵️ Personaje ${st.i + 1} de ${n} · adivina ${tname(c, st.team)}</p>`;
  const prize = c.cfg.sChar[st.clue];
  if (L.team !== opTeam(c)) {
    return `<main>${head}
      <h2 class="title">Pista ${st.clue + 1} de 5 <small>vale ${prize} s</small></h2>
      <ol class="clues">${p.p.slice(0, st.clue + 1).map((x, i) => `<li class="${i === st.clue ? 'cur' : ''}">${esc(x)}</li>`).join('')}</ol>
      ${dots(st.res[st.team], n)}${lastLine(c, 'Anterior')}</main>`;
  }
  return `
  <main>${head}
    <div class="card hero"><p class="hint">Que no lo vean los rivales</p><h2>${esc(p.n)}</h2>
      <button class="link" data-act="swap">Cambiar personaje</button></div>
    <ol class="clues">${p.p.map((x, i) => `<li class="${i === st.clue ? 'cur' : i > st.clue ? 'off' : ''}">${esc(x)} <em>${c.cfg.sChar[i]} s</em></li>`).join('')}</ol>
    <p class="hint">Lee en alto la pista marcada. Una sola respuesta por pista.</p>
    <div class="row2">
      <button class="btn big ok" data-act="char" data-v="ok">✓ Acertado<small>+${prize} s</small></button>
      ${st.clue < 4
        ? '<button class="btn big" data-act="char" data-v="next">Siguiente pista</button>'
        : '<button class="btn big ko" data-act="char" data-v="ko">✗ No acertado</button>'}
    </div>
  </main>`;
}

function vFilms(c) {
  const st = c.st, n = filmRounds(c, st.team), res = st.res[st.team];
  const opts = c.deck.films[st.team].slice(st.i * 4, st.i * 4 + 4);
  const head = `<p class="kicker">🎬 Película ${st.i + 1} de ${n} · ${tname(c, st.team)}</p>`;
  if (L.team !== st.team) {
    return `<main class="center">${head}
      ${st.pick == null ? '<div class="bigicon">🤔</div><h2 class="title">Eligiendo película…</h2>' : `<div class="clock" data-end="${st.endsAt}"></div><h2 class="title">¡Mímica en marcha!</h2>`}
      ${dots(res, n)}</main>`;
  }
  if (st.pick == null) {
    return `<main class="center">${head}
      <h2 class="title">Elige la que vas a representar</h2>
      <p class="hint">Solo para el mimo. El tiempo (${c.cfg.filmSecs} s) empieza al elegir y ya no se puede cambiar.</p>
      ${opts.map((id, i) => `<button class="btn big" data-act="film_pick" data-v="${i}">${esc(PELICULAS[id])}</button>`).join('')}
      ${dots(res, n)}</main>`;
  }
  return `
  <main class="center">${head}
    <div class="clock" data-end="${st.endsAt}"></div>
    <div class="card hero"><p class="hint">Solo para el mimo</p><h2>${esc(PELICULAS[opts[st.pick]])}</h2></div>
    <div class="row2">
      <button class="btn big ok" data-act="film" data-v="1">✓ Acertada<small>+${c.cfg.sFilm} s</small></button>
      <button class="btn big ko" data-act="film" data-v="0">✗ No acertada</button>
    </div>
    ${dots(res, n)}
  </main>`;
}

function vSum(c) {
  const ph = c.ph, st = c.st;
  const detail = (t) => {
    if (ph === 'stop') return `${sum(st.pts.map((r) => r[t]))} puntos`;
    const n = ph === 'films' ? filmRounds(c, t) : c.deck[ph][t].length;
    if (ph === 'chars') return st.res[t].map((x) => (x ? x + 'ª' : '✗')).join(' · ') || '—';
    return `${st.res[t].filter(Boolean).length} de ${n}`;
  };
  const nxt = PHASES.slice(PHASES.indexOf(ph) + 1).find((p) => hasPhase(c, p));
  return `
  <main class="center">
    <p class="kicker">${PH[ph].icon} ${PH[ph].name}</p>
    <h2 class="title">Resultado de la fase</h2>
    <div class="card table">
      ${c.cfg.teams.map((_, t) => `
        <div class="trow"><div>${tname(c, t)}<span class="hint">${detail(t)}</span></div>
          <div class="gain">+${c.gain[ph][t]} s</div><div class="tot">${total(c, t)} s</div></div>`).join('')}
      <p class="hint right">ganado en la fase · total para el rosco</p>
    </div>
    <button class="btn big gold" data-act="ph_next">Siguiente: ${PH[nxt].name}</button>
  </main>`;
}

function vStop(c) {
  const st = c.st, R = c.deck.letters.length, cats = c.deck.cats;
  const head = `<p class="kicker">✋ STOP · Ronda ${Math.min(st.r + 1, R)} de ${R}</p>`;
  if (st.stage === 'ready') {
    return { html: `<main class="center">${head}
      <h2 class="title">¿Preparados?</h2>
      <div class="card"><p>${cats.map(esc).join(' · ')}</p></div>
      <p class="hint">Un móvil por equipo. La letra sale al empezar, a la vez para todos.</p>
      <button class="btn big gold" data-act="stop_go">Empezar ronda</button></main>` };
  }
  if (st.stage === 'play') {
    const n = sync.now();
    if (n < st.startAt) {
      return { key: `stop.count.${st.r}`, html: `<main class="center">${head}<h2 class="title">La letra sale en…</h2><div class="clock huge" data-end="${st.startAt}" data-short="1"></div></main>` };
    }
    const d = ensureDraft(c);
    const full = cats.every((_, i) => (d.vals[i] || '').trim());
    return {
      key: `stop.run.${st.r}.${L.team}.${st.endsAt}`,
      html: `<main>${head}
        <div class="stophead"><div class="letter">${stopLetter(c, st.r)}</div><div class="clock" data-end="${st.endsAt}"></div></div>
        <div class="card form">
          ${cats.map((cat, i) => `<label><span>${esc(cat)}</span><input data-cat="${i}" autocomplete="off" autocapitalize="sentences" enterkeyhint="next" value="${esc(d.vals[i] || '')}"></label>`).join('')}
        </div>
        <button class="btn big ko" id="shout" data-act="stop_shout" ${full ? '' : 'disabled'}>¡STOP!</button>
        <p class="hint">Si rellenáis todo, pulsad STOP y se acaba el tiempo para todos.</p></main>`,
    };
  }
  // revisión
  if (L.draft && L.draft.dirty) flushDraft();
  const r = st.r, marks = c.cfg.teams.map((_, t) => marksOf(c, r, t));
  const mine = marks[L.team];
  return { html: `<main>${head}
    <div class="stophead"><div class="letter">${stopLetter(c, r)}</div>
      <p>${st.by != null ? `${tname(c, st.by)} ha dicho ¡STOP!` : '¡Tiempo!'}<br><span class="hint">Leed las palabras en alto y puntuad las vuestras tocando el número: 2 única · 1 repetida · 0 no vale.</span></p></div>
    ${cats.map((cat, i) => `
      <div class="card cat"><h3>${esc(cat)}</h3>
        ${c.cfg.teams.map((_, t) => {
          const a = answers(r, t)[i], m = marks[t].m[i];
          return `<div class="ans"><span class="dot" style="background:${COLORS[t]}"></span><span class="txt">${esc(a || '—')}</span>
            ${t === L.team ? `<button class="mark m${m}" data-act="mark" data-i="${i}">${m}</button>` : `<span class="mark m${m}">${m}</span>`}</div>`;
        }).join('')}
      </div>`).join('')}
    <div class="card list">${c.cfg.teams.map((_, t) => `<p>${tname(c, t)}: <b>${sum(marks[t].m)} puntos</b> ${marks[t].ok ? '✓ confirmado' : '<span class="hint">sin confirmar</span>'}</p>`).join('')}</div>
    ${mine.ok ? '' : '<button class="btn big ok" data-act="stop_ok">Confirmar nuestros puntos</button>'}
    <button class="btn big ${marks.every((x) => x.ok) ? 'gold' : 'ghost'}" data-act="stop_next">${r + 1 >= R ? 'Cerrar STOP' : 'Siguiente ronda'}</button>
  </main>` };
}

function ring(c, t, clockHtml) {
  const st = c.st, N = LETRAS.length;
  const hits = st.status[t].filter((x) => x === 1).length;
  return `
  <div class="ring" style="--c:${COLORS[t]}">
    ${LETRAS.map((l, i) => {
      const a = (i / N) * 2 * Math.PI - Math.PI / 2;
      const cls = ['', 'ok', 'ko'][st.status[t][i]] + (st.stage === 'play' && !st.done[t] && st.pos[t] === i ? ' cur' : '');
      return `<i class="${cls}" style="left:${(50 + 44 * Math.cos(a)).toFixed(2)}%;top:${(50 + 44 * Math.sin(a)).toFixed(2)}%">${l}</i>`;
    }).join('')}
    <div class="mid"><span class="rname">${esc(c.cfg.teams[t].name)}</span>${clockHtml}<span class="hits">${hits} ✓</span></div>
  </div>`;
}

function vRosco(c) {
  const st = c.st, T = nTeams(c);
  if (st.stage === 'sum') {
    const rank = c.cfg.teams.map((_, t) => ({
      t, ok: st.status[t].filter((x) => x === 1).length, ko: st.status[t].filter((x) => x === 2).length, left: st.left[t],
    })).sort((a, b) => b.ok - a.ok || a.ko - b.ko || b.left - a.left);
    const tie = rank.length > 1 && rank[0].ok === rank[1].ok && rank[0].ko === rank[1].ko && rank[0].left === rank[1].left;
    return `
    <main class="center">
      <div class="bigicon">🏆</div>
      <h2 class="title">${tie ? '¡Empate!' : `¡Gana ${tname(c, rank[0].t)}!`}</h2>
      <div class="card table">${rank.map((r, i) => `
        <div class="trow"><div>${i + 1}. ${tname(c, r.t)}<span class="hint">${r.ko} fallos · ${fmt(r.left)} sin usar</span></div><div class="tot">${r.ok} ✓</div></div>`).join('')}</div>
      ${rank.map((r) => ring(c, r.t, '')).join('')}
      <button class="btn big gold" data-act="new_game">Nueva partida</button>
    </main>`;
  }
  const t = st.turn, op = (t + 1) % T, p = st.pos[t], q = roscoQ(c, t, p), L_ = LETRAS[p];
  const clock = st.running ? `<span class="rclock" data-end="${st.from + st.left[t]}"></span>` : `<span class="rclock">${fmt(st.left[t])}</span>`;
  const label = `${q.c ? 'Contiene la' : 'Empieza por'} <b>${L_}</b>`;
  let panel;
  if (L.team === op) {
    panel = st.running ? `
      <div class="card q"><p class="kicker">${label}</p><p class="qt">${esc(q.q)}</p><p class="qa">${esc(q.a)}</p></div>
      <div class="row3">
        <button class="btn big ok" data-act="rosco" data-v="ok">✓</button>
        <button class="btn big pasa" data-act="rosco" data-v="pasa">Pasapalabra</button>
        <button class="btn big ko" data-act="rosco" data-v="ko">✗</button>
      </div>
      <button class="link" data-act="rosco_pause">Pausar el reloj</button>` : `
      <div class="card"><p>Turno de ${tname(c, t)}. Tú lees las preguntas y marcas el resultado. El reloj arranca al pulsar.</p></div>
      <button class="btn big gold" data-act="rosco_go">▶ Empezar turno</button>`;
  } else if (L.team === t) {
    panel = st.running
      ? `<div class="card q"><p class="kicker">${label}</p><p class="qt">${esc(q.q)}</p></div>`
      : `<div class="card"><p>¡Os toca! ${tname(c, op)} os lee las preguntas. La siguiente letra es la <b>${L_}</b>.</p></div>`;
  } else {
    panel = `<p class="wait">Juega ${tname(c, t)}; lee ${tname(c, op)}.</p>`;
  }
  return `<main class="center rosco">${ring(c, t, clock)}${panel}
    <div class="card list">${c.cfg.teams.map((_, u) => `<p>${tname(c, u)}: ${st.status[u].filter((x) => x === 1).length} ✓ · ${st.status[u].filter((x) => x === 2).length} ✗${st.done[u] ? ' · terminado' : ''}</p>`).join('')}</div>
  </main>`;
}

function view() {
  // Con clave, la pantalla no se redibuja mientras se escribe (si no, el móvil cierra el teclado).
  if (L.screen === 'home') return { key: 'home|' + L.err, html: vHome() };
  if (L.screen === 'create') return { key: 'create|' + L.adv + '|' + JSON.stringify({ ...L.form, teams: L.form.teams.map((t) => t.n) }), html: vCreate() };
  const c = L.core;
  if (!c) return { html: `<main class="center"><p class="loading">${L.room === null && L.unsub ? 'Esta sala ya no existe.' : 'Conectando con la sala…'}</p><button class="btn ghost" data-act="leave">Volver</button></main>` };
  if (L.team == null) return { html: vTeam(c) };
  let v;
  if (c.ph === 'lobby') v = vLobby(c);
  else if (c.st.stage === 'intro') v = vIntro(c);
  else if (c.ph === 'stop') v = c.st.stage === 'sum' ? vSum(c) : vStop(c);
  else if (c.ph === 'rosco') v = vRosco(c);
  else if (c.st.stage === 'turn') v = vTurn(c);
  else if (c.st.stage === 'sum') v = vSum(c);
  else v = { songs: vSongs, chars: vChars, films: vFilms }[c.ph](c);
  if (typeof v === 'string') v = { html: v };
  const menu = L.menu ? vMenu(c) : '';
  return { key: v.key ? v.key + (L.menu ? '.m' : '') : null, html: header(c) + v.html + menu };
}

let lastHtml = '', lastKey = null;
function render() {
  const v = view();
  if (v.key ? v.key === lastKey : (lastKey === null && v.html === lastHtml)) return;
  lastKey = v.key || null; lastHtml = v.html;
  app.innerHTML = v.html;
  tickClocks();
}

function tickClocks() {
  const n = sync.now();
  document.querySelectorAll('[data-end]').forEach((el) => {
    const ms = +el.dataset.end - n;
    const txt = el.dataset.short ? String(Math.max(1, Math.ceil(ms / 1000))) : fmt(ms);
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('low', ms < 10000);
  });
}

let lastAuto = 0;
function tick() {
  const c = L.core, n = sync.now();
  if (c && L.screen === 'game' && Date.now() - lastAuto > 1200) {
    const st = c.st;
    if (c.ph === 'films' && st.stage === 'play' && st.pick != null && n >= st.endsAt) {
      lastAuto = Date.now();
      const k = turnKey(c);
      mut((c2) => { if (c2.ph !== 'films' || c2.st.stage !== 'play' || turnKey(c2) !== k) return false; filmDone(c2, false); });
    } else if (c.ph === 'stop' && st.stage === 'play' && n >= st.endsAt) {
      lastAuto = Date.now();
      const r = st.r;
      flushDraft();
      mut((c2) => { if (c2.ph !== 'stop' || c2.st.stage !== 'play' || c2.st.r !== r) return false; c2.st.stage = 'review'; });
    } else if (c.ph === 'rosco' && st.stage === 'play' && st.running && st.left[st.turn] - (n - st.from) <= 0) {
      lastAuto = Date.now();
      const k = roscoKey(c);
      mut((c2) => {
        const s2 = c2.st;
        if (c2.ph !== 'rosco' || s2.stage !== 'play' || roscoKey(c2) !== k) return false;
        s2.left[s2.turn] = 0; s2.done[s2.turn] = true; s2.running = false; s2.from = sync.now();
        passTurn(c2);
        if (s2.stage === 'play' && !s2.running) { /* el siguiente equipo arranca con su botón */ }
      });
    }
  }
  render();
  tickClocks();
}

// ───────────────────────── Eventos ─────────────────────────
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = A[el.dataset.act];
  if (!fn) return;
  if (navigator.wakeLock && !L.wake) { L.wake = true; navigator.wakeLock.request('screen').catch(() => {}); }
  try { await fn(el); } catch (err) { console.error(err); L.err = 'Algo ha fallado. Inténtalo de nuevo.'; }
  render();
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.bind === 'joinCode') { el.value = el.value.toUpperCase(); L.joinCode = el.value; }
  else if (el.dataset.name != null) { L.form.teams[+el.dataset.name].name = el.value; store.set('nb_form', L.form); }
  else if (el.dataset.cat != null && L.draft) {
    L.draft.vals[+el.dataset.cat] = el.value;
    L.draft.dirty = true;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(flushDraft, 500);
    const btn = document.getElementById('shout');
    if (btn) btn.disabled = !L.core.deck.cats.every((_, i) => (L.draft.vals[i] || '').trim());
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.dataset.bind === 'joinCode') { A.join().then(render); }
  else if (e.target.dataset.cat != null) {
    const next = document.querySelector(`[data-cat="${+e.target.dataset.cat + 1}"]`);
    if (next) next.focus(); else e.target.blur();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && navigator.wakeLock && L.wake) navigator.wakeLock.request('screen').catch(() => {});
});

// ───────────────────────── Arranque ─────────────────────────
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
setInterval(tick, 250);
const yo = store.get('nb_yo', null);
if (yo && yo.code && (!L.joinCode || L.joinCode.toUpperCase() === yo.code)) enter(yo.code, yo.team);
else render();
