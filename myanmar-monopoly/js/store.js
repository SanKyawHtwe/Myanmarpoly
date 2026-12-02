// Sync layer. Online = Firebase Realtime Database. Local = localStorage (tabs in one browser).
import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/12.11.0';

export const isConfigured = !!(firebaseConfig && firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('PASTE'));

export async function createStore() {
  return isConfigured ? firebaseStore() : localStore();
}

async function firebaseStore() {
  const [{ initializeApp }, { getAuth, signInAnonymously }, { getDatabase, ref, onValue, runTransaction }] =
    await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-database.js`),
    ]);
  const app = initializeApp(firebaseConfig);
  await signInAnonymously(getAuth(app));
  const db = getDatabase(app);
  const path = code => ref(db, `rooms/${code}/state`);

  return {
    mode: 'online',
    subscribe(code, cb) {
      return onValue(path(code),
        snap => cb(snap.exists() ? JSON.parse(snap.val()) : null),
        err => cb(null, err));
    },
    // fn(currentState) -> { state } | { error }
    async transact(code, fn) {
      let error = null;
      try {
        await runTransaction(path(code), cur => {
          const r = fn(cur ? JSON.parse(cur) : null);
          if (r.error) { error = r.error; return; } // abort
          error = null;
          return JSON.stringify(r.state);
        });
      } catch (e) {
        error = e.message || String(e);
      }
      return { error };
    },
  };
}

function localStore() {
  const key = c => `mm_room_${c}`;
  const subs = new Map();
  const read = c => { const v = localStorage.getItem(key(c)); return v ? JSON.parse(v) : null; };
  const notify = (c, s) => (subs.get(c) || []).forEach(cb => cb(s));
  window.addEventListener('storage', e => {
    if (e.key && e.key.startsWith('mm_room_')) notify(e.key.slice(8), e.newValue ? JSON.parse(e.newValue) : null);
  });
  return {
    mode: 'local',
    subscribe(code, cb) {
      subs.set(code, [...(subs.get(code) || []), cb]);
      setTimeout(() => cb(read(code)));
      return () => subs.set(code, (subs.get(code) || []).filter(x => x !== cb));
    },
    async transact(code, fn) {
      const r = fn(read(code));
      if (r.error) return { error: r.error };
      localStorage.setItem(key(code), JSON.stringify(r.state));
      notify(code, r.state);
      return { error: null };
    },
  };
}
