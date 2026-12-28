// The only file that talks to the database. Everything else uses these few functions:
//   get, list, set, merge, del, batch, watch, watchList, onUser, signIn, signOut
// With an empty config it falls back to a demo that lives in this browser's storage.
import { firebaseConfig } from '../config.js';

export const DEMO = !firebaseConfig.apiKey;
export const NOW = Symbol('server time');

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';

export function openStore(name) {
  return DEMO ? demoStore() : fireStore(name);
}

// ---------- Firebase ----------

async function fireStore(name) {
  const [{ initializeApp }, fs] = await Promise.all([
    import(SDK + 'firebase-app.js'),
    import(SDK + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(firebaseConfig, name);
  const db = fs.getFirestore(app);

  const out = d => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v && v.toMillis ? v.toMillis() : v]));
  const inn = d => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v === NOW ? fs.serverTimestamp() : v]));
  const ref = path => fs.doc(db, path);
  const q = (col, where = []) => fs.query(fs.collection(db, col), ...where.map(w => fs.where(...w)));
  const rows = snap => snap.docs.map(d => ({ id: d.id, ...out(d.data()) }));

  let authParts;
  const auth = () => authParts ??= import(SDK + 'firebase-auth.js').then(m => ({ m, a: m.getAuth(app) }));

  return {
    get: async p => { const s = await fs.getDocFromServer(ref(p)); return s.exists() ? out(s.data()) : null; },
    list: async (col, where) => rows(await fs.getDocsFromServer(q(col, where))),
    set: (p, d) => fs.setDoc(ref(p), inn(d)),
    merge: (p, d) => fs.setDoc(ref(p), inn(d), { merge: true }),
    del: p => fs.deleteDoc(ref(p)),
    // ops: [path, data] to write, [path, null] to delete
    batch: async ops => {
      for (let i = 0; i < ops.length; i += 400) {
        const b = fs.writeBatch(db);
        for (const [p, d] of ops.slice(i, i + 400)) d ? b.set(ref(p), inn(d)) : b.delete(ref(p));
        await b.commit();
      }
    },
    watch: (p, cb, fail = console.error) => {
      let last;
      return fs.onSnapshot(ref(p), { includeMetadataChanges: true }, s => {
        // Offline, a document that was never loaded looks missing. Wait for the server to say so.
        if (!s.exists() && s.metadata.fromCache) return;
        const d = s.exists() ? out(s.data()) : null, key = JSON.stringify(d);
        if (key !== last) { last = key; cb(d); }
      }, fail);
    },
    watchList: (col, where, cb, fail = console.error) => fs.onSnapshot(q(col, where), s => cb(rows(s)), fail),
    onUser: cb => auth().then(({ m, a }) => m.onAuthStateChanged(a, u => cb(u && { email: u.email }))),
    signIn: () => auth().then(({ m, a }) => m.signInWithPopup(a, new m.GoogleAuthProvider())),
    signOut: () => auth().then(({ m, a }) => m.signOut(a)),
    // Loading the sign-in code early keeps the browser from blocking the pop-up.
    warm: () => auth(),
  };
}

// ---------- Demo ----------

function demoStore() {
  const PRE = 'live-demo:';
  const bus = demoStore.bus ??= new EventTarget();
  const read = p => JSON.parse(localStorage.getItem(PRE + p));
  const ping = p => { const e = new Event('change'); e.path = p; bus.dispatchEvent(e); };
  if (!demoStore.wired) {
    demoStore.wired = true;
    addEventListener('storage', e => e.key?.startsWith(PRE) && ping(e.key.slice(PRE.length)));
  }
  const stamp = d => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v === NOW ? Date.now() : v]));
  const put = (p, d) => { d ? localStorage.setItem(PRE + p, JSON.stringify(stamp(d))) : localStorage.removeItem(PRE + p); ping(p); };
  const inCol = (p, col) => p.startsWith(col + '/') && !p.slice(col.length + 1).includes('/');
  const num = v => v instanceof Date ? v.getTime() : v;
  const find = (col, where = []) => Object.keys(localStorage)
    .filter(k => k.startsWith(PRE) && inCol(k.slice(PRE.length), col))
    .map(k => ({ id: k.slice(PRE.length + col.length + 1), ...JSON.parse(localStorage.getItem(k)) }))
    .filter(d => where.every(([f, op, v]) => op === '==' ? d[f] === v : d[f] >= num(v)));
  const on = (test, run) => {
    const f = e => test(e.path) && run();
    bus.addEventListener('change', f);
    queueMicrotask(run);
    return () => bus.removeEventListener('change', f);
  };
  return {
    get: async p => read(p),
    list: async (col, where) => find(col, where),
    set: async (p, d) => put(p, d),
    merge: async (p, d) => put(p, { ...read(p), ...d }),
    del: async p => put(p, null),
    batch: async ops => ops.forEach(([p, d]) => put(p, d)),
    watch: (p, cb) => on(x => x === p, () => cb(read(p))),
    watchList: (col, where, cb) => on(x => inCol(x, col), () => cb(find(col, where))),
    onUser: cb => cb({ email: 'demo' }),
    signIn: async () => {},
    signOut: async () => {},
    warm: () => {},
  };
}
