/*
 * The Mill Sales API, a Netlify Function on /api/*.
 * Sign-in is Firebase Authentication (email + password): the app sends the user's ID token as a Bearer token.
 * Data is in Cloud Firestore, reached only from here with the Admin SDK (the security rules shut out browsers).
 * Only approved emails get in: one document per email in the Firestore collection members (document id = the email,
 * in small letters). Firebase on the free plan cannot turn off self sign-up, so this list is what keeps others out.
 *
 *   GET  /api/state   everything, to load the app
 *   POST /api/sync    the records that changed (see shared/sync.ts)
 *   GET  /api/me      who is signed in
 */
import type { Config } from '@netlify/functions';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { COLLS, type Seq, type StateResult, type SyncBody } from '../../shared/sync';

/** where the number series start on a new database: S-101, L-01, D-1, A-01, SV-001 */
const ZERO: Seq = { s: 101, l: 1, d: 1, a: 1, sv: 1 };
/** a Firestore transaction takes at most 500 writes; bigger saves (Excel imports) go in batches */
const TXN_MAX = 450;

let db: Firestore | undefined;
const init = () => {
  if (!getApps().length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
    /* on the emulators (FIRESTORE_EMULATOR_HOST set) no key is needed */
    initializeApp(clientEmail && privateKey ? { credential: cert({ projectId, clientEmail, privateKey }), projectId } : { projectId });
  }
  if (!db) {
    db = getFirestore();
    db.settings({ ignoreUndefinedProperties: true });
  }
  return db;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** the signed-in user, or null */
async function user(req: Request) {
  const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '');
  if (!m) return null;
  try {
    const t = await getAuth().verifyIdToken(m[1]);
    return { uid: t.uid, email: t.email || '', name: (t.name as string) || t.email || t.uid };
  } catch {
    return null;
  }
}

/** fields starting with _ are the server's own (who saved, when) and are not sent to the app */
const clean = (d: FirebaseFirestore.DocumentData) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith('_')));

async function getState(fs: Firestore): Promise<StateResult> {
  const [meta, ...lists] = await Promise.all([fs.doc('meta/app').get(), ...COLLS.map((c) => fs.collection(c).get())]);
  const state = { cats: [] as string[], seq: { ...ZERO } } as StateResult['state'];
  COLLS.forEach((c, i) => { state[c] = lists[i].docs.map((d) => ({ ...clean(d.data()), id: d.id }) as { id: string }); });
  if (meta.exists) {
    const m = meta.data()!;
    state.cats = m.cats || [];
    state.seq = { ...ZERO, ...m.seq };
  }
  return { empty: !meta.exists, state };
}

class BadRequest extends Error {}
const badId = (id: unknown) => typeof id !== 'string' || !id || id.length > 200 || id.includes('/') || id === '.' || id === '..';

async function sync(fs: Firestore, body: SyncBody, who: { email: string }) {
  const stamp = { _by: who.email, _at: new Date().toISOString() };
  const writes: { ref: DocumentReference; data?: Record<string, unknown> }[] = [];
  const created: DocumentReference[] = [];
  for (const c of COLLS) {
    for (const rec of body.put?.[c] || []) {
      if (badId(rec?.id)) throw new BadRequest(`Bad id in ${c}`);
      writes.push({ ref: fs.collection(c).doc(rec.id), data: { ...rec, ...stamp } });
    }
    for (const id of body.del?.[c] || []) {
      if (badId(id)) throw new BadRequest(`Bad id in ${c}`);
      writes.push({ ref: fs.collection(c).doc(id) });
    }
    for (const id of body.created?.[c] || []) if (!badId(id)) created.push(fs.collection(c).doc(id));
  }
  const metaRef = fs.doc('meta/app');

  /* new records whose number already exists: someone else saved the same number first */
  const taken = (snaps: FirebaseFirestore.DocumentSnapshot[]) => snaps.filter((s) => s.exists).map((s) => `${s.ref.parent.id}/${s.id}`);
  const metaPatch = (cur: FirebaseFirestore.DocumentData | undefined) => {
    const seq: Seq = { ...ZERO, ...cur?.seq };
    if (body.seq) for (const k of Object.keys(ZERO) as (keyof Seq)[]) seq[k] = Math.max(seq[k], Number(body.seq[k]) || 0);
    return { seq, cats: body.cats ?? cur?.cats ?? [], ...stamp };
  };

  if (writes.length <= TXN_MAX) {
    return fs.runTransaction(async (tx) => {
      const [meta, ...snaps] = await tx.getAll(metaRef, ...created);
      const clash = taken(snaps);
      if (clash.length) return { conflict: clash };
      const m = metaPatch(meta.data());
      for (const w of writes) if (w.data) tx.set(w.ref, w.data); else tx.delete(w.ref);
      tx.set(metaRef, m);
      return { seq: m.seq };
    });
  }
  /* a big save: check, then write in batches (not atomic, but each record is whole) */
  const clash = created.length ? taken(await fs.getAll(...created)) : [];
  if (clash.length) return { conflict: clash };
  for (let i = 0; i < writes.length; i += TXN_MAX) {
    const b = fs.batch();
    for (const w of writes.slice(i, i + TXN_MAX)) if (w.data) b.set(w.ref, w.data); else b.delete(w.ref);
    await b.commit();
  }
  return fs.runTransaction(async (tx) => {
    const m = metaPatch((await tx.get(metaRef)).data());
    tx.set(metaRef, m);
    return { seq: m.seq };
  });
}

async function handle(req: Request) {
  const fs = init();
  const path = new URL(req.url).pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const who = await user(req);
  if (!who) return json({ error: 'Please sign in' }, 401);
  if (!who.email || !(await fs.doc('members/' + who.email.toLowerCase()).get()).exists)
    return json({ error: `${who.email || 'This login'} is not on the list of approved users. Ask the admin to add it.` }, 403);

  try {
    if (req.method === 'GET' && path === 'me') return json(who);
    if (req.method === 'GET' && path === 'state') return json(await getState(fs));
    if (req.method === 'POST' && path === 'sync') {
      const body = (await req.json()) as SyncBody;
      const r = await sync(fs, body, who);
      return 'conflict' in r ? json({ ok: false, conflict: r.conflict }, 409) : json({ ok: true, seq: r.seq });
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof BadRequest || e instanceof SyntaxError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: 'Server error' }, 500);
  }
}

/*
 * The app is served from its own Netlify site, so the browser calls this API from another domain.
 * ALLOWED_ORIGINS lists the app's addresses, comma-separated, e.g. https://mill-app.netlify.app,http://localhost:5173
 */
const allowed = () => (process.env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim().replace(/\/$/, '')).filter(Boolean);
const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  const h: Record<string, string> = { vary: 'Origin' };
  if (o && allowed().includes(o)) Object.assign(h, {
    'access-control-allow-origin': o,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400',
  });
  return h;
};

export default async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const res = await handle(req);
  for (const [k, v] of Object.entries(cors(req))) res.headers.set(k, v);
  return res;
};

export const config: Config = { path: '/api/*' };

