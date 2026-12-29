/*
 * The Mill Sales API, a Netlify Function on /api/*.
 * Sign-in is Firebase Authentication (email + password): the app sends the user's ID token as a Bearer token.
 * Data is in Cloud Firestore, reached only from here with the Admin SDK (the security rules shut out browsers).
 * Only approved emails get in: one document per email in the Firestore collection members (document id = the email,
 * in small letters). Firebase on the free plan cannot turn off self sign-up, so this list is what keeps others out.
 *
 *   GET  /api/state   everything, to load the app
 *   POST /api/sync    the records that changed (see shared/sync.ts)
 *   GET  /api/me      who is signed in, with their role
 *   GET  /api/users           the users (admin only)
 *   POST /api/users           make a user: login, name, role, password (admin only)
 *   POST /api/users/update    change a user's name, role, password, or turn the login off (admin only)
 *   POST /api/users/remove    delete a user (admin only)
 *   GET  /api/roles           what each role may do (admin only)
 *   POST /api/roles           change what one role may do: role, perms (admin only)
 *   POST /api/einvoice        get the IRN, QR code and e-way bill of a Tax Invoice from the government portal (shared/einvoice.ts)
 *   GET  /api/tally/bills     the bills not in Tally yet, for the Tally connector (shared/tally.ts)
 *   POST /api/tally/result    which of them are in Tally now
 *   GET  /api/tally/syncs     when each company was last synced, and by whom (admin only)
 *   GET  /api/tally/names     each company's names in Tally (admin only)
 *   POST /api/tally/names     save one company's: company, names (admin only)
 * A member document holds { name, role, login, disabled }. One with no role (made before roles) counts as admin.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Config } from '@netlify/functions';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldPath, FieldValue, getFirestore, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { COLLS, EDIT_HOURS, type Coll, type Seq, type StateResult, type SyncBody } from '../../shared/sync';
import { einvPayload, einvReply, type EinvAsk, type EinvDone } from '../../shared/einvoice';
import { billPrint, cleanTally, tallySale, type TallyBills, type TallyDone, type TallyLinks, type TallyNames, type TallySync } from '../../shared/tally';
import { PERMS_V, type Act, allRoles, cleanPerms, decides, EMAIL_RE, isCustom, isRole, mayDo, roleNameErr, LOGIN_RE, loginEmail, loginOf, PW_MIN, toRole, type RoleInfo, type Member, type Module, type NewUser, type UserPatch } from '../../shared/roles';

/** where the number series start on a new database: S-101, L-01, D-1, A-01, SV-001 */
const ZERO: Seq = { s: 101, l: 1, d: 1, a: 1, sv: 1 };
/** a Firestore transaction takes at most 500 writes; bigger saves (Excel imports) go in batches */
const TXN_MAX = 450;

let db: Firestore | undefined;
/** The service-account key as Firebase wants it, however it was pasted into the host's settings:
    with \n written out, with surrounding quotes, or with its line breaks turned into spaces by a one-line box. */
const pem = (raw?: string) => {
  if (!raw) return undefined;
  const k = raw.trim().replace(/^['"]|['"],?$/g, '').replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\r/g, '');
  const m = /-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/.exec(k);
  if (!m) return k;
  const body = m[2].replace(/\s+/g, '');
  return `-----BEGIN ${m[1]}-----\n${(body.match(/.{1,64}/g) || []).join('\n')}\n-----END ${m[1]}-----\n`;
};
const init = () => {
  if (!getApps().length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = pem(process.env.FIREBASE_PRIVATE_KEY);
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

/** Everything, or (since) only what was saved after that time: a few reads instead of the whole database.
    A deleted record stays as a marker ({ _deleted }) so others learn it is gone. */
async function getState(fs: Firestore, since?: string): Promise<StateResult> {
  const at = new Date().toISOString();
  const [meta, ...lists] = await Promise.all([fs.doc('meta/app').get(),
    ...COLLS.map((c) => (since ? fs.collection(c).where('_at', '>', since) : fs.collection(c)).get())]);
  const state = { cats: [] as string[], seq: { ...ZERO } } as StateResult['state'];
  const del: NonNullable<StateResult['del']> = {};
  COLLS.forEach((c, i) => {
    const docs = lists[i].docs;
    state[c] = docs.filter((d) => !d.data()._deleted).map((d) => ({ ...clean(d.data()), id: d.id }) as { id: string });
    const gone = docs.filter((d) => d.data()._deleted).map((d) => d.id);
    if (since && gone.length) del[c] = gone;
  });
  if (meta.exists) {
    const m = meta.data()!;
    state.cats = m.cats || [];
    state.seq = { ...ZERO, ...m.seq };
  }
  return { empty: !meta.exists, at, state, ...(since ? { partial: true, del } : {}) };
}

class BadRequest extends Error {}
class Clash extends Error {}
class Forbidden extends Error {}

/* ---------- users ---------- */
const memberOf = (id: string, m: FirebaseFirestore.DocumentData): Member => ({
  email: id, login: m.login || loginOf(id), name: m.name || loginOf(id).split('@')[0], role: toRole(m.role),
  ...(m.disabled ? { disabled: true } : {}), ...(m.at ? { at: m.at } : {}), ...(m.by ? { by: m.by } : {}),
});
const authCode = (e: unknown) => (e as { code?: string })?.code || '';
const pwErr = (pw: unknown) => (typeof pw !== 'string' || pw.length < PW_MIN ? `The password needs at least ${PW_MIN} characters` : '');

async function listUsers(fs: Firestore) {
  const snap = await fs.collection('members').get();
  return snap.docs.map((d) => memberOf(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
}
/** active admins other than this email: there must always be one left */
const otherAdmins = async (fs: Firestore, email: string) =>
  (await listUsers(fs)).filter((u) => u.email !== email && u.role === 'admin' && !u.disabled).length;

async function addUser(fs: Firestore, b: NewUser, who: { email: string }) {
  const login = String(b?.login || '').trim().toLowerCase(), name = String(b?.name || '').trim();
  if (!name) throw new BadRequest('Enter the name');
  if (!LOGIN_RE.test(login) && !EMAIL_RE.test(login)) throw new BadRequest('The login ID can have small letters, numbers, dot, dash or underscore (3 to 30), or be an email');
  if (!isRole(b?.role) || !(await rolesIn(fs)).some((r) => r.id === b.role && !r.off)) throw new BadRequest('Choose a role');
  const pe = pwErr(b?.password); if (pe) throw new BadRequest(pe);
  const email = loginEmail(login), ref = fs.doc('members/' + email);
  if ((await ref.get()).exists) throw new Clash(`The login ${login} is already taken`);
  try {
    const u = await getAuth().getUserByEmail(email);
    /* a Firebase login with this email exists already (e.g. made in the console): give it this password and name */
    await getAuth().updateUser(u.uid, { password: b.password, displayName: name, disabled: false });
  } catch (e) {
    if (authCode(e) !== 'auth/user-not-found') throw e;
    await getAuth().createUser({ email, password: b.password, displayName: name });
  }
  const m = { login, name, role: b.role, at: new Date().toISOString(), by: who.email };
  await ref.set(m);
  return memberOf(email, m);
}

async function updateUser(fs: Firestore, b: UserPatch, who: { email: string }) {
  const email = String(b?.email || '').toLowerCase(), ref = fs.doc('members/' + email);
  const snap = await ref.get();
  if (!email || !snap.exists) throw new BadRequest('No such user');
  const cur = memberOf(email, snap.data()!);
  const patch: Record<string, unknown> = {};
  if (b.name !== undefined) { const n = String(b.name).trim(); if (!n) throw new BadRequest('Enter the name'); patch.name = n; }
  if (b.role !== undefined) { if (!isRole(b.role) || !(await rolesIn(fs)).some((r) => r.id === b.role && !r.off)) throw new BadRequest('Choose a role'); patch.role = b.role; }
  if (b.disabled !== undefined) patch.disabled = !!b.disabled;
  if (b.password !== undefined) { const pe = pwErr(b.password); if (pe) throw new BadRequest(pe); }
  const losesAdmin = cur.role === 'admin' && !cur.disabled && ((patch.role && patch.role !== 'admin') || patch.disabled === true);
  if (losesAdmin && email === who.email) throw new BadRequest("You can't take away your own admin access or turn off your own login");
  if (losesAdmin && !(await otherAdmins(fs, email))) throw new BadRequest('There must always be at least one admin');
  try {
    const u = await getAuth().getUserByEmail(email);
    const up: { displayName?: string; password?: string; disabled?: boolean } = {};
    if (patch.name) up.displayName = patch.name as string;
    if (b.password !== undefined) up.password = b.password;
    if (patch.disabled !== undefined) up.disabled = patch.disabled as boolean;
    if (Object.keys(up).length) await getAuth().updateUser(u.uid, up);
    if (patch.disabled === true || b.password !== undefined) await getAuth().revokeRefreshTokens(u.uid);
  } catch (e) {
    if (authCode(e) !== 'auth/user-not-found') throw e;
    if (b.password !== undefined) await getAuth().createUser({ email, password: b.password, displayName: (patch.name as string) || cur.name });
  }
  patch.changedAt = new Date().toISOString(); patch.changedBy = who.email;
  await ref.set(patch, { merge: true });
  return memberOf(email, { ...snap.data(), ...patch });
}

async function removeUser(fs: Firestore, b: { email?: string }, who: { email: string }) {
  const email = String(b?.email || '').toLowerCase(), ref = fs.doc('members/' + email);
  const snap = await ref.get();
  if (!email || !snap.exists) throw new BadRequest('No such user');
  if (email === who.email) throw new BadRequest("You can't delete your own login");
  const cur = memberOf(email, snap.data()!);
  if (cur.role === 'admin' && !cur.disabled && !(await otherAdmins(fs, email))) throw new BadRequest('There must always be at least one admin');
  await ref.delete();
  try { await getAuth().deleteUser((await getAuth().getUserByEmail(email)).uid); } catch (e) { if (authCode(e) !== 'auth/user-not-found') throw e; }
  return { ok: true };
}
const rolesIn = async (fs: Firestore) => allRoles((await fs.doc('meta/roles').get()).data());
/** Make a role (no id given), or change what one may do; a role the admin made can also be renamed. The admin's own permissions are fixed. */
async function saveRole(fs: Firestore, b: { role?: unknown; name?: unknown; perms?: unknown }, who: { email: string }): Promise<RoleInfo[]> {
  if (!b?.perms || typeof b.perms !== 'object') throw new BadRequest('No permissions given');
  const roles = await rolesIn(fs), fresh = b.role === undefined;
  const id = fresh ? 'role_' + randomBytes(6).toString('hex') : b.role;
  if (!fresh && (id === 'admin' || !roles.some((r) => r.id === id))) throw new BadRequest('No such role');
  const own = isCustom(id), name = String(b.name ?? roles.find((r) => r.id === id)?.name ?? '').trim().replace(/\s+/g, ' ');
  if (own) { const e = roleNameErr(name, id, roles); if (e) throw new BadRequest(e); }
  if (fresh && roles.length >= 40) throw new BadRequest('There are too many roles. Delete one that is not used');
  await fs.doc('meta/roles').set({ [id as string]: { ...cleanPerms(b.perms), v: PERMS_V, ...(own ? { name } : {}) }, _by: who.email, _at: new Date().toISOString() }, { merge: true });
  return rolesIn(fs);
}
/** turn a role off or on (never Admin); while it is off its users can't use the software */
async function roleOff(fs: Firestore, b: { role?: unknown; off?: unknown }, who: { email: string }): Promise<RoleInfo[]> {
  const id = b?.role;
  if (!isRole(id) || id === 'admin' || !(await rolesIn(fs)).some((r) => r.id === id)) throw new BadRequest(id === 'admin' ? 'Admin is always on' : 'No such role');
  await fs.doc('meta/roles').set({ [id]: { off: !!b.off }, _by: who.email, _at: new Date().toISOString() }, { merge: true });
  return rolesIn(fs);
}
/** delete a role (never Admin); not while someone has it. One that comes with the software is marked gone, or its defaults would bring it back */
async function removeRole(fs: Firestore, b: { role?: unknown }, who: { email: string }): Promise<RoleInfo[]> {
  const id = b?.role;
  if (!isRole(id) || id === 'admin' || !(await rolesIn(fs)).some((r) => r.id === id)) throw new BadRequest(id === 'admin' ? "Admin can't be deleted" : 'No such role');
  const has = (await listUsers(fs)).filter((u) => u.role === id);
  if (has.length) throw new BadRequest(`${has.map((u) => u.name).join(', ')} ${has.length > 1 ? 'have' : 'has'} this role. Give them another role first`);
  await fs.doc('meta/roles').set({ [id]: isCustom(id) ? FieldValue.delete() : { gone: true }, _by: who.email, _at: new Date().toISOString() }, { merge: true });
  return rolesIn(fs);
}

const badId = (id: unknown) => typeof id !== 'string' || !id || id.length > 200 || id.includes('/') || id === '.' || id === '..';

/* ---------- what a role may change (the app keeps to this; the server enforces it so a hand-made request can't skip it) ---------- */
type Rec = Record<string, unknown>;
/** a value with its keys sorted and empty values (null, undefined) and the server's own _by/_at left out */
const norm = (x: unknown): unknown =>
  x === null || x === undefined ? undefined : Array.isArray(x) ? x.map(norm)
    : typeof x === 'object' ? Object.fromEntries(Object.keys(x as Rec).sort().filter((k) => !k.startsWith('_')).map((k) => [k, norm((x as Rec)[k])]).filter(([, v]) => v !== undefined))
      : x;
const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
/** the fields that differ between two versions of a record */
const changed = (a: Rec, b: Rec) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !k.startsWith('_') && !same(a[k], b[k]));
/** clocks differ a little between phones and the server */
const GRACE = 5 * 60_000;
const canCorrect = (d: Rec) => d.state === 'Draft' || (typeof d.finalAt === 'number' && Date.now() < d.finalAt + EDIT_HOURS * 36e5 + GRACE);

/** Checks one change by anyone but the admin, against their role's permissions. next null: a delete. cur: the record as saved now. */
function checkChange(me: Member, c: Coll, id: string, next: Rec | null, cur: Rec | undefined, body: SyncBody) {
  const email = me.email;
  const no = (m: string): never => { throw new Forbidden(`${me.roleName} login: ${m}`); };
  const may = (m: Module, a: Act) => mayDo(me, m, a);
  const works = (m: Module) => may(m, 'create') || may(m, 'edit');
  const ch = cur && next ? changed(cur, next) : [];
  const only = (...ks: string[]) => ch.every((k) => ks.includes(k));
  if (cur && next && !ch.length) return; // saved again unchanged
  if (!cur && !next) return; // already gone
  const dec = decides(me);
  /* approving a request changes the record it is about, in the same save */
  const approving = dec && !!body.put?.approvals?.length;
  /** the plain rule: create for a new record, edit to change one, delete to remove it */
  const plain = (m: Module, what: string) => {
    if (!cur) { if (!may(m, 'create')) no(`can't add ${what}`); } else if (!may(m, next ? 'edit' : 'delete')) no(`can't ${next ? 'change' : 'delete'} ${what}`);
  };
  switch (c) {
    case 'products': {
      /* services are products in the Services category, with their own master */
      if (approving && next && cur) return;
      for (const r of [cur, next]) if (r) plain(r.cat === 'Services' ? 'service-master' : 'products', r.cat === 'Services' ? 'services' : 'products');
      return;
    }
    case 'variants': if (approving && next && cur) return; return plain('products', 'variants');
    case 'parties': return plain('parties', 'parties');
    case 'brokers': if (cur && next && only('next') && may('sauda', 'create')) return; return plain('brokers', 'brokers');
    case 'companies': return plain('companies', 'companies');
    case 'rates': if (!may('rates', 'edit')) no("can't set rates"); return;
    case 'svcBills': if (cur && next && only('wa') && may('services', 'view')) return; return plain('services', 'service bills');
    case 'bills': return plain('bills', 'bills');
    case 'schedules':
      /* a dispatch marks its schedules Dispatched, and gives them back when corrected */
      if (cur && next && only('status') && (works('dispatch') || approving)) return;
      return plain('schedule', 'loading schedules');
    case 'saudas':
      if (!cur) { if (!may('sauda', 'create')) no("can't book saudas"); } else if (!next || !(only('wa') && may('sauda', 'view'))) { if (!approving && !may('sauda', 'edit')) no("can't change saudas"); }
      break;
    case 'approvals':
      if (!cur && next?.kind === 'Sauda close' && !may('sauda', 'delete')) no("can't cancel or close saudas");
      if (!dec && !(['sauda', 'schedule', 'dispatch', 'products'] as Module[]).some(works)) no("can't change approvals");
      break;
    case 'dispatches': {
      if (!cur) { if (!may('dispatch', 'create')) no("can't make dispatches"); break; }
      if (cur.state === 'Draft') { if (next ? !works('dispatch') : !may('dispatch', 'delete')) no(`can't ${next ? 'change' : 'delete'} dispatch ${id}`); break; }
      if (!next) { if (me.role !== 'admin') no(`dispatch ${id} can't be deleted`); break; }
      if (only('wa') && may('dispatch', 'view')) break;
      /* the sender's name can also be changed by those who bill */
      if (only('wa', 'edits', 'draft') && senderOnly(cur, next) && (works('dispatch') || works('bills'))) break;
      if (!approving && !may('dispatch', 'edit')) no(`can't change dispatch ${id}`);
      break;
    }
  }
  /* Cancel or force close of a sauda: only the admin does it at once. An approver's goes through an approved
     'Sauda close' request in the same save, raised by someone else; others only raise the request. */
  if (dec) {
    if (c === 'saudas' && cur && next && next.status !== cur.status) {
      const ok = (body.put?.approvals || []).some((a) => { const r = a as unknown as Rec;
        return r.kind === 'Sauda close' && r.sauda === id && r.status === 'Approved' && r.close === next.status && r.fromLogin !== email; });
      if (!ok) no(`closing sauda ${id} needs an approved request from someone else`);
    }
    if (c === 'approvals' && next && next.kind === 'Sauda close') {
      if (!cur && next.fromLogin !== email) no('a close request must be in your own name');
      if (cur && cur.status === 'Pending' && next.status === 'Approved' && cur.fromLogin === email) no("you can't approve your own close request");
    }
    return;
  }
  if (c === 'saudas') {
    if (!next) no(`sauda ${id} can't be deleted`);
    if (!cur) { if (next!.approved !== false || next!.status !== 'Open') no('a new sauda must go for approval'); return; }
    const bad = ch.filter((k) => !['status', 'history', 'wa'].includes(k));
    if (bad.length) no(`changing sauda ${id} needs approval (${bad.join(', ')})`);
    if (next!.status !== cur.status) no(`cancelling or closing sauda ${id} needs approval`);
  } else if (c === 'approvals') {
    if (!next) no(`approval ${id} can't be deleted`);
    if (!cur) { if (next!.status !== 'Pending') no('only an approver approves or rejects'); if (next!.kind === 'Sauda close' && next!.fromLogin !== email) no('a close request must be in your own name'); return; }
    const bad = ch.filter((k) => k !== 'status' && k !== 'reason');
    if (bad.length || (next!.status !== cur.status && !(cur.status === 'Pending' && next!.status === 'Withdrawn')))
      no('only an approver approves or rejects');
  } else if (c === 'dispatches') {
    if (!cur) { if (next!.state === 'Cancelled') no('only an admin cancels a dispatch'); return; }
    if (!next) { if (cur.state !== 'Draft') no(`dispatch ${id} can't be deleted, only a draft can`); return; }
    if ((next.state === 'Cancelled') !== (cur.state === 'Cancelled')) no(`only an admin cancels dispatch ${id}`);
    /* the edit log may only grow */
    const ce = (cur.edits as unknown[]) || [], ne = (next.edits as unknown[]) || [];
    const appendOnly = ne.length >= ce.length && same(ne.slice(0, ce.length), ce);
    if (!canCorrect(cur) && ch.some((k) => k !== 'wa' && !(k === 'edits' && appendOnly) && !(k === 'draft' && senderOnly(cur, next)))) no(`the ${EDIT_HOURS}-hour correction window for ${id} has closed`);
  }
}
/** the dispatch's details are the same but for the sender's name */
const senderOnly = (a: Rec, b: Rec) => same({ ...(a.draft as Rec), sender: undefined }, { ...(b.draft as Rec), sender: undefined });

async function sync(fs: Firestore, body: SyncBody, who: { email: string }, me: Member) {
  const stamp = { _by: who.email, _at: new Date().toISOString() };
  const writes: { ref: DocumentReference; data?: Record<string, unknown> }[] = [];
  const created: DocumentReference[] = [];
  /* each change by anyone but the admin is checked against the saved record */
  const checks: { c: Coll; id: string; next: Rec | null; ref: DocumentReference }[] = [];
  for (const c of COLLS) {
    if (me.role !== 'admin') {
      for (const rec of body.put?.[c] || []) if (!badId(rec?.id)) checks.push({ c, id: rec.id, next: rec as unknown as Rec, ref: fs.collection(c).doc(rec.id) });
      for (const id of body.del?.[c] || []) if (!badId(id)) checks.push({ c, id, next: null, ref: fs.collection(c).doc(id) });
    }
    for (const rec of body.put?.[c] || []) {
      if (badId(rec?.id)) throw new BadRequest(`Bad id in ${c}`);
      writes.push({ ref: fs.collection(c).doc(rec.id), data: { ...rec, ...stamp } });
    }
    for (const id of body.del?.[c] || []) {
      if (badId(id)) throw new BadRequest(`Bad id in ${c}`);
      writes.push({ ref: fs.collection(c).doc(id), data: { _deleted: true, ...stamp } });
    }
    for (const id of body.created?.[c] || []) if (!badId(id)) created.push(fs.collection(c).doc(id));
  }
  const metaRef = fs.doc('meta/app');

  /* new records whose number already exists: someone else saved the same number first */
  const runChecks = (snaps: FirebaseFirestore.DocumentSnapshot[]) => checks.forEach((k, i) => {
    const d = snaps[i]?.data();
    checkChange(me, k.c, k.id, k.next, d && !d._deleted ? d : undefined, body);
  });
  const taken = (snaps: FirebaseFirestore.DocumentSnapshot[]) => snaps.filter((s) => s.exists && !s.data()?._deleted).map((s) => `${s.ref.parent.id}/${s.id}`);
  const mayCats = (['products', 'service-master'] as Module[]).some((m) => mayDo(me, m, 'create') || mayDo(me, m, 'edit') || mayDo(me, m, 'delete'));
  const metaPatch = (cur: FirebaseFirestore.DocumentData | undefined) => {
    if (body.cats && !mayCats && !same(body.cats, cur?.cats ?? [])) throw new Forbidden(`${me.roleName} login can't change categories`);
    /* a renamed category keeps the count; fewer means one was deleted */
    if (body.cats && body.cats.length < (cur?.cats?.length || 0) && !mayDo(me, 'products', 'delete')) throw new Forbidden(`${me.roleName} login can't delete categories`);
    const seq: Seq = { ...ZERO, ...cur?.seq };
    if (body.seq) for (const k of Object.keys(ZERO) as (keyof Seq)[]) seq[k] = Math.max(seq[k], Number(body.seq[k]) || 0);
    return { seq, cats: body.cats ?? cur?.cats ?? [], ...stamp };
  };

  if (writes.length <= TXN_MAX) {
    return fs.runTransaction(async (tx) => {
      const [meta, ...all] = await tx.getAll(metaRef, ...created, ...checks.map((k) => k.ref));
      runChecks(all.slice(created.length));
      const clash = taken(all.slice(0, created.length));
      if (clash.length) return { conflict: clash };
      const m = metaPatch(meta.data());
      for (const w of writes) if (w.data) tx.set(w.ref, w.data); else tx.delete(w.ref);
      tx.set(metaRef, m);
      return { seq: m.seq };
    });
  }
  /* a big save: check, then write in batches (not atomic, but each record is whole) */
  if (checks.length) runChecks(await fs.getAll(...checks.map((k) => k.ref)));
  if (body.cats && me.role !== 'admin') metaPatch((await metaRef.get()).data());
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

/* ---------- e-invoice: IRN, signed QR code and e-way bill ----------
   Through a GST Suvidha Provider (ClearTax's government-format API). EINVOICE_URL is its address and EINVOICE_TOKEN its key,
   set in Netlify's environment variables; until both are there the numbers are typed on the bill by hand. */
const einvOn = () => !!(process.env.EINVOICE_URL && process.env.EINVOICE_TOKEN);
async function einvoice(fs: Firestore, b: EinvAsk, who: { email: string }): Promise<EinvDone> {
  if (!einvOn()) throw new BadRequest('The e-invoice service is not linked yet. Type the numbers on the bill');
  if (badId(b?.bill)) throw new BadRequest('No such bill');
  const ref = fs.doc('bills/' + b.bill), snap = await ref.get(), bill = snap.data();
  if (!bill || bill._deleted) throw new BadRequest('No such bill');
  if (bill.irn) return { irn: bill.irn, ack: bill.ack, ackAt: bill.ackAt, qr: bill.qr, eway: bill.eway, ewayAt: bill.ewayAt, ewayTill: bill.ewayTill };
  const [buyer, ship] = await fs.getAll(fs.doc('parties/' + bill.party), fs.doc('parties/' + (bill.shipTo || bill.party)));
  const p = einvPayload(bill, buyer.data() || {}, ship.data() || {}, b);
  if (typeof p === 'string') throw new BadRequest(p);
  let r: Response, out: unknown;
  try {
    r = await fetch(process.env.EINVOICE_URL!.replace(/\/+$/, '') + '/einv/v1/govt/api/Invoice/', {
      method: 'POST', signal: AbortSignal.timeout(20_000), body: JSON.stringify(p),
      headers: { 'content-type': 'application/json', 'x-cleartax-auth-token': process.env.EINVOICE_TOKEN!, 'x-cleartax-product': 'EInvoice', gstin: p.SellerDtls.Gstin },
    });
    out = await r.json();
  } catch (e) {
    console.error('e-invoice', (e as Error).message);
    throw new BadRequest('The e-invoice service did not answer. Try again in a while');
  }
  const done = einvReply(out);
  if (typeof done === 'string') throw new BadRequest(done);
  await ref.set({ ...done, pinFrom: b.pinFrom || '', pinTo: b.pinTo || '', pinShip: b.pinShip || '', km: +(b.km || 0), _by: who.email, _at: new Date().toISOString() }, { merge: true });
  return done;
}

/* ---------- Tally: the connector on the client's PC asks for the bills to enter, then says which are in ----------
   What is in Tally is kept in tallyBills, one document per bill (same id), and not on the bill: the app saves whole
   bills, so a copy opened earlier would wipe it. */
const TALLY_MAX = 100;
/** the id sent to the connector: the bill's own, and a mark of what is on it */
const tallyId = (bill: string, b: Rec) => `${bill}~${createHash('sha256').update(billPrint(b)).digest('hex').slice(0, 10)}`;
const TALLY_ID = /^(.+)~[0-9a-f]{10}$/;

const links = (d: FirebaseFirestore.DocumentData | undefined): TallyLinks => Object.fromEntries(Object.entries((d || {}) as TallyLinks).filter(([, t]) => t?.company));
async function saveTallyNames(fs: Firestore, b: { company?: unknown; names?: unknown }, who: { email: string }): Promise<TallyLinks> {
  const id = b?.company, ref = fs.doc('meta/tally');
  if (badId(id)) throw new BadRequest('No such company');
  const names = b.names === null ? null : cleanTally(b.names);
  if (typeof names === 'string') throw new BadRequest(names);
  await fs.runTransaction(async (tx) => {
    const [snap, all] = [await tx.get(ref), await tx.get(fs.collection('companies'))];
    const ours = new Map(all.docs.filter((d) => !d.data()._deleted).map((d) => [d.id, String(d.data().name || '')]));
    if (names && !ours.has(id as string)) throw new BadRequest('No such company');
    const cur = links(snap.data());
    const same = names && Object.keys(cur).find((k) => k !== id && ours.has(k) && cur[k].company === names.company);
    if (same) throw new BadRequest(`${names.company} is already the Tally company of ${ours.get(same)}`);
    /* names of a company since deleted here go too: they would still answer to that Tally company */
    const gone = Object.keys(cur).filter((k) => k !== id && !ours.has(k));
    const put: Rec = { _by: who.email, _at: new Date().toISOString(), [id as string]: names || FieldValue.delete(), ...Object.fromEntries(gone.map((k) => [k, FieldValue.delete()])) };
    /* mergeFields replaces a company's names whole, so one that was cleared does not stay */
    tx.set(ref, put, { mergeFields: Object.keys(put).map((k) => new FieldPath(k)) });
  });
  return links((await ref.get()).data());
}

type Syncer = { email: string; name: string };
async function tallyBills(fs: Firestore, q: URLSearchParams, who: Syncer): Promise<TallyBills> {
  /* as many as one report can hold, if the connector asks for more than the usual number */
  const max = Math.min(TXN_MAX, Math.max(1, Math.floor(+(q.get('max') || TALLY_MAX)) || TALLY_MAX));
  const from = q.get('from') || '', want = (q.get('company') || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || Number.isNaN(Date.parse(from))) throw new BadRequest('Give the date to start from, e.g. from=2027-01-01');
  const set = Object.entries(((await fs.doc('meta/tally').get()).data() || {}) as Record<string, TallyNames>).filter(([, t]) => t?.company);
  if (!set.length) throw new BadRequest('The names used in Tally are not set yet');
  if (!want && set.length > 1) throw new BadRequest(`Give the company as it is named in Tally: ${set.map(([, t]) => t.company).join(', ')}`);
  const mine = set.filter(([, t]) => !want || t.company === want);
  if (!mine.length) throw new BadRequest(`${want} is not linked to a company here`);
  if (mine.length > 1) throw new BadRequest(`${want} is linked to more than one company here`);
  const [co, names] = mine[0];

  /* a deleted bill keeps no date, so it is not found */
  const bills = (await fs.collection('bills').where('date', '>=', from).get()).docs
    .filter((d) => d.data().company === co && !d.data()._deleted)
    .sort((a, b) => String(a.data().date).localeCompare(String(b.data().date)) || a.data().n - b.data().n);
  const out: TallyBills = { company: names.company, sales: [], problems: [], more: false };
  /* the bills go out even if the time of this sync can't be saved */
  const done = async () => {
    const got: TallySync['got'] = { at: new Date().toISOString(), by: who.email, name: who.name, ready: out.sales.length, held: out.problems.length, more: out.more };
    await fs.doc('tallySyncs/' + co).set({ got }, { merge: true }).catch((e) => console.error(e));
    return out;
  };
  if (!bills.length) return done();
  const marks = await fs.getAll(...bills.map((d) => fs.doc('tallyBills/' + d.id)));
  const todo = bills.map((d, i) => ({ id: d.id, b: d.data(), uid: tallyId(d.id, d.data()), mark: marks[i].data() }))
    .filter((x) => !(x.mark?.status === 'entered' && x.mark.uid === x.uid));
  const ids = [...new Set(todo.map((x) => x.b.party as string))].filter((id) => !badId(id));
  const party = new Map((ids.length ? await fs.getAll(...ids.map((id) => fs.doc('parties/' + id))) : []).map((d) => [d.id, d.data()?._deleted ? '' : String(d.data()?.name || '')]));
  for (const { id, b, uid, mark } of todo) {
    const s = mark?.status === 'entered' ? `An earlier bill with this number, since deleted here, is still in Tally. Delete it there, then report ${mark.uid} as removed`
      : tallySale(b, uid, party.get(b.party) || '', names);
    if (typeof s === 'string') out.problems.push({ bill: id, no: String(b.no), why: s, date: String(b.date), party: party.get(b.party) || '', total: +b.total || 0 });
    else if (out.sales.length < max) out.sales.push(s);
    else out.more = true;
  }
  return done();
}

async function tallyResult(fs: Firestore, body: { results?: unknown }, who: Syncer) {
  const list = body?.results as TallyDone[];
  if (!Array.isArray(list) || !list.length || list.length > TXN_MAX) throw new BadRequest(`Give 1 to ${TXN_MAX} results`);
  const rows = list.map((r) => {
    const bill = TALLY_ID.exec(typeof r?.id === 'string' ? r.id : '')?.[1];
    if (!bill || badId(bill)) throw new BadRequest(`Bad id: ${String(r?.id)}`);
    if (!['entered', 'failed', 'removed'].includes(r.status)) throw new BadRequest(`Bad status for ${r.id}`);
    return { ...r, bill, ref: fs.doc('tallyBills/' + bill) };
  });
  if (new Set(rows.map((r) => r.bill)).size !== rows.length) throw new BadRequest('A bill is given twice');
  await fs.runTransaction(async (tx) => {
    const got = await tx.getAll(...rows.map((r) => fs.doc('bills/' + r.bill)), ...rows.map((r) => r.ref));
    const at = new Date().toISOString(), puts = new Map<string, NonNullable<TallySync['put']>>();
    rows.forEach((r, i) => {
      const co = got[i].data()?.company;
      if (r.status !== 'removed' && !badId(co)) {
        const p = puts.get(co) || { at, by: who.email, name: who.name, entered: 0, failed: 0, error: '' };
        if (r.status === 'entered') p.entered++;
        else { p.failed++; p.error ||= String(r.error || '').slice(0, 500); }
        puts.set(co, p);
      }
      if (!got[i].exists) throw new BadRequest(`No such bill: ${r.bill}`);
      const cur = got[rows.length + i].data(), entered = cur?.status === 'entered';
      if (r.status === 'removed') { if (cur?.uid === r.id) tx.delete(r.ref); return; }
      if (entered && cur.uid === r.id) return; // known already; a later "failed" does not undo it
      if (entered) throw new Clash(`${r.bill}: an earlier bill with this number is still marked as in Tally`);
      tx.set(r.ref, { uid: r.id, status: r.status, ...(r.status === 'failed' ? { error: String(r.error || '').slice(0, 500) } : {}), at, by: who.email });
    });
    puts.forEach((put, co) => tx.set(fs.doc('tallySyncs/' + co), { put }, { merge: true }));
  });
  return { ok: true };
}

async function handle(req: Request) {
  const fs = init();
  const path = new URL(req.url).pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const who = await user(req);
  if (!who) return json({ error: 'Please sign in' }, 401);
  const [ms, rs] = who.email ? await fs.getAll(fs.doc('members/' + who.email.toLowerCase()), fs.doc('meta/roles')) : [null, null];
  if (!ms?.exists)
    return json({ error: `${who.email ? loginOf(who.email) : 'This login'} is not on the list of approved users. Ask the admin to add it.` }, 403);
  const roles = allRoles(rs?.data());
  const me: Member = { ...memberOf(ms.id, ms.data()!), einv: einvOn() };
  const mine = roles.find((r) => r.id === me.role);
  me.perms = mine?.perms || cleanPerms({});
  me.roleName = mine?.name || 'No role';
  if (me.disabled) return json({ error: 'This login has been turned off. Ask the admin.' }, 403);
  if (mine?.off) return json({ error: `The role ${mine.name} has been turned off. Ask the admin.` }, 403);
  const meWho = { email: ms.id }, syncer = { email: ms.id, name: me.name };

  try {
    if (req.method === 'GET' && path === 'me') return json(me);
    if (path === 'roles') {
      if (me.role !== 'admin') return json({ error: 'Only an admin can change permissions' }, 403);
      if (req.method === 'GET') return json(roles);
      if (req.method === 'POST') return json(await saveRole(fs, (await req.json()) as { role?: unknown; name?: unknown; perms?: unknown }, meWho));
      return json({ error: 'Not found' }, 404);
    }
    if (req.method === 'POST' && path === 'roles/off') {
      if (me.role !== 'admin') return json({ error: 'Only an admin can turn a role off' }, 403);
      return json(await roleOff(fs, (await req.json()) as { role?: unknown; off?: unknown }, meWho));
    }
    if (req.method === 'POST' && path === 'roles/remove') {
      if (me.role !== 'admin') return json({ error: 'Only an admin can delete a role' }, 403);
      return json(await removeRole(fs, (await req.json()) as { role?: unknown }, meWho));
    }
    if (req.method === 'POST' && path === 'einvoice') {
      if (!mayDo(me, 'bills', 'create') && !mayDo(me, 'bills', 'edit')) return json({ error: `${me.roleName} login: can't make bills` }, 403);
      return json(await einvoice(fs, (await req.json()) as EinvAsk, meWho));
    }
    if (req.method === 'GET' && path === 'tally/bills') {
      if (!mayDo(me, 'bills', 'view')) return json({ error: `${me.roleName} login: can't see bills` }, 403);
      return json(await tallyBills(fs, new URL(req.url).searchParams, syncer));
    }
    if (req.method === 'POST' && path === 'tally/result') {
      if (!mayDo(me, 'bills', 'create') && !mayDo(me, 'bills', 'edit')) return json({ error: `${me.roleName} login: can't change bills` }, 403);
      return json(await tallyResult(fs, (await req.json()) as { results?: unknown }, syncer));
    }
    if (req.method === 'GET' && path === 'tally/syncs') {
      if (me.role !== 'admin') return json({ error: 'Only an admin can see this' }, 403);
      return json(Object.fromEntries((await fs.collection('tallySyncs').get()).docs.map((d) => [d.id, d.data()])));
    }
    if (path === 'tally/names') {
      if (me.role !== 'admin') return json({ error: 'Only an admin can change the Tally settings' }, 403);
      if (req.method === 'GET') return json(links((await fs.doc('meta/tally').get()).data()));
      if (req.method === 'POST') return json(await saveTallyNames(fs, (await req.json()) as { company?: unknown; names?: unknown }, meWho));
      return json({ error: 'Not found' }, 404);
    }
    if (path === 'users' || path.startsWith('users/')) {
      if (me.role !== 'admin') return json({ error: 'Only an admin can manage users' }, 403);
      if (req.method === 'GET' && path === 'users') return json(await listUsers(fs));
      if (req.method === 'POST' && path === 'users') return json(await addUser(fs, (await req.json()) as NewUser, meWho));
      if (req.method === 'POST' && path === 'users/update') return json(await updateUser(fs, (await req.json()) as UserPatch, meWho));
      if (req.method === 'POST' && path === 'users/remove') return json(await removeUser(fs, (await req.json()) as { email?: string }, meWho));
      return json({ error: 'Not found' }, 404);
    }
    if (req.method === 'GET' && path === 'state') {
      const since = new URL(req.url).searchParams.get('since') || undefined;
      if (since && Number.isNaN(Date.parse(since))) return json({ error: 'Bad since' }, 400);
      return json({ ...(await getState(fs, since)), me });
    }
    if (req.method === 'POST' && path === 'sync') {
      const body = (await req.json()) as SyncBody;
      const r = await sync(fs, body, who, me);
      return 'conflict' in r ? json({ ok: false, conflict: r.conflict }, 409) : json({ ok: true, seq: r.seq });
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof BadRequest || e instanceof SyntaxError) return json({ error: e.message }, 400);
    if (e instanceof Clash) return json({ error: e.message }, 409);
    if (e instanceof Forbidden) return json({ error: e.message }, 403);
    const code = authCode(e);
    if (code === 'auth/invalid-password') return json({ error: 'That password is not allowed. Use at least 6 characters.' }, 400);
    if (code === 'auth/invalid-email') return json({ error: 'That login ID is not allowed. Use letters and numbers.' }, 400);
    if (code === 'auth/email-already-exists') return json({ error: 'That login is already taken' }, 409);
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

