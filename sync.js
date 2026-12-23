// Capa de sincronización. Una sala es un objeto { clave: cadenaJSON }.
// Con Firebase configurado usa Realtime Database; si no, localStorage (modo local).
import { FIREBASE_CONFIG } from './firebase-config.js';

export const online = !!FIREBASE_CONFIG;

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
let fb = null;
let db = null;
let offset = 0;
let initP = null;

function init() {
  if (!online) return Promise.resolve();
  if (!initP) {
    initP = (async () => {
      const appMod = await import(SDK + 'firebase-app.js');
      fb = await import(SDK + 'firebase-database.js');
      db = fb.getDatabase(appMod.initializeApp(FIREBASE_CONFIG));
      fb.onValue(fb.ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
    })();
  }
  return initP;
}

/** Hora común a todos los dispositivos (ms). */
export function now() { return Date.now() + offset; }

const LS = (code) => 'nb_sala_' + code;
function readLocal(code) {
  try { return JSON.parse(localStorage.getItem(LS(code))) || null; } catch { return null; }
}
const localSubs = new Set();
function writeLocal(code, room) {
  localStorage.setItem(LS(code), JSON.stringify(room));
  for (const s of localSubs) if (s.code === code) s.cb(room);
}

export async function exists(code) {
  if (!online) return !!(readLocal(code) && readLocal(code).core);
  await init();
  return (await fb.get(fb.ref(db, `salas/${code}/core`))).exists();
}

export async function subscribe(code, cb) {
  if (online) {
    await init();
    return fb.onValue(fb.ref(db, 'salas/' + code), (s) => cb(s.val()));
  }
  const sub = { code, cb };
  localSubs.add(sub);
  const onStorage = (e) => { if (e.key === LS(code)) cb(readLocal(code)); };
  addEventListener('storage', onStorage);
  cb(readLocal(code));
  return () => { localSubs.delete(sub); removeEventListener('storage', onStorage); };
}

export async function setKey(code, key, value) {
  if (online) {
    await init();
    return fb.set(fb.ref(db, `salas/${code}/${key}`), value);
  }
  const room = readLocal(code) || {};
  room[key] = value;
  writeLocal(code, room);
}

/** Lee-modifica-escribe atómico. fn(valorActual) devuelve el nuevo valor o undefined para no tocar. */
export async function txKey(code, key, fn, allowNull = false) {
  if (online) {
    await init();
    // Si la caché local aún no tiene el dato llega null: lo devolvemos tal cual
    // para que el servidor reintente con el valor real (salvo que la clave pueda no existir).
    const r = await fb.runTransaction(fb.ref(db, `salas/${code}/${key}`), (cur) => (cur == null && !allowNull ? cur : fn(cur)));
    return r.snapshot.val();
  }
  const room = readLocal(code) || {};
  if (room[key] == null && !allowNull) return room[key];
  const next = fn(room[key]);
  if (next === undefined) return room[key];
  room[key] = next;
  writeLocal(code, room);
  return next;
}
