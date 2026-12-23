import { useSyncExternalStore } from 'react';
import { COLLS, type Coll, type Seq, type StateResult, type SyncBody } from '../../shared/sync';
import type { Member } from '../../shared/roles';
import { getMe, setMe } from './me';
import { auth } from '../lib/firebase';
import { dialogsOpen, toast } from '../ui/kit';
import { onCommit, replaceState, S } from './store';
import type { State } from './types';

/*
 * Keeps the store in step with the server.
 * Pages still change S in place and call commit(); after each commit the records that differ from the
 * last saved copy are sent to POST /api/sync. New numbers (S-…, L-…, D-…) are checked there: if someone
 * else saved the same number first, the app reloads and asks the user to do that step again.
 */

type Saved = { recs: Record<Coll, Map<string, string>>; cats: string; seq: string };
/** the copy last loaded from or saved to the server; null when signed out */
let saved: Saved | null = null;
/** a new database: save the categories and number series even if nothing else is there */
let forceMeta = false;

export type SaveStatus = 'saved' | 'saving' | 'error';
let status: SaveStatus = 'saved';
const subs = new Set<() => void>();
const setStatus = (s: SaveStatus) => { status = s; subs.forEach((f) => f()); };
export const useSaveStatus = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => status);

/** where the API lives: VITE_API_URL (the backend's Netlify site), or this site when they are served together */
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export class ApiError extends Error { constructor(public status: number, m: string) { super(m); } }
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const r = await fetch(API + '/api/' + path, { ...init, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 409) throw new ApiError(r.status, body.error || `Server error (${r.status})`);
  return body as T;
}

const snapshot = (st: State): Saved => ({
  recs: Object.fromEntries(COLLS.map((c) => [c, new Map(((st[c] || []) as { id: string }[]).map((x) => [x.id, JSON.stringify(x)]))])) as Saved['recs'],
  cats: JSON.stringify(st.cats), seq: JSON.stringify(st.seq),
});

/** changes made here (commits); a background refresh that started before the last one is out of date */
let edits = 0;
/** Loads everything from the server. keepUi: list searches are kept.
    background: a refresh nobody asked for; dropped if anything was changed or saved while it loaded,
    otherwise its older copy would wipe out what was just done here (and the next save would delete it on the server). */
export async function loadState(keepUi = false, background = false) {
  const at = edits;
  /* a refresh asks only for what changed since the last read (a minute back, so saves still in flight aren't missed) */
  const since = background && saved && lastAt ? new Date(Date.parse(lastAt) - 60_000).toISOString() : '';
  const r = await api<StateResult<Member>>('state' + (since ? '?since=' + encodeURIComponent(since) : ''));
  /* a new object each time would redraw everything every minute */
  if (r.me && same(r.me) !== same(getMe())) setMe(r.me);
  if (background && (edits !== at || busy || diff())) return { empty: r.empty };
  lastAt = r.at;
  if (r.partial) { merge(r); writeCache(); return { empty: r.empty }; }
  const st = r.state as unknown as State;
  saved = snapshot(st);
  replaceState(st, keepUi);
  writeCache();
  return { empty: r.empty };
}

/** a record as text with its fields in a fixed order (the server may send them in another order) */
const same = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** server time of the last read (changes are asked for since then) */
let lastAt = '';

/** Records changed or deleted by others since the last read, put into the store; nothing re-drawn if nothing changed. */
function merge(r: StateResult) {
  const next = { ...S } as State;
  let changed = false;
  for (const c of COLLS) {
    const put = r.state[c] || [], gone = new Set(r.del?.[c] || []);
    if (!put.length && !gone.size) continue;
    const byId = new Map((S[c] as { id: string }[]).map((x) => [x.id, x]));
    for (const id of gone) if (byId.delete(id)) changed = true;
    for (const x of put) {
      const old = byId.get(x.id);
      if (!old || same(old) !== same(x)) { byId.set(x.id, x); changed = true; }
    }
    (next as unknown as Record<string, unknown>)[c] = [...byId.values()];
  }
  if (JSON.stringify(r.state.cats) !== JSON.stringify(S.cats)) { next.cats = r.state.cats; changed = true; }
  const seq = { ...S.seq };
  for (const k of Object.keys(seq) as (keyof Seq)[]) seq[k] = Math.max(seq[k], r.state.seq?.[k] || 0);
  if (JSON.stringify(seq) !== JSON.stringify(S.seq)) { next.seq = seq; changed = true; }
  if (!changed) return;
  saved = snapshot(next);
  replaceState(next, true);
}

/* ---------- the last data, kept in this browser so a refresh shows it at once ----------
   Kept per login and removed on sign-out. If it doesn't fit (a very big database), it simply isn't kept. */
const CACHE = 'mill.cache.v1';
function writeCache() {
  const uid = auth.currentUser?.uid;
  if (!uid || !saved) return;
  try { localStorage.setItem(CACHE, JSON.stringify({ uid, at: lastAt, me: getMe(), state: S })); } catch { localStorage.removeItem(CACHE); }
}
/** On start: show the data kept from last time (if it is this login's), then fetch what changed. true if it could. */
export function startFromCache(uid: string) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (!c || c.uid !== uid || !c.at || !c.me || !c.state) return false;
    setMe(c.me);
    lastAt = c.at;
    saved = snapshot(c.state);
    replaceState(c.state);
    return true;
  } catch { return false; }
}

/** A new database: start from `st` (sample data, or nothing) and save it. */
export function startWith(st: State) {
  forceMeta = true;
  replaceState(st);
}

export const signedOut = () => { saved = null; forceMeta = false; lastAt = ''; localStorage.removeItem(CACHE); };

/** what changed since the last save, as the request body, and the saved copy once it goes through */
function diff() {
  if (!saved) return null;
  const body: SyncBody = { put: {}, created: {}, del: {} };
  const next: Saved = { recs: {} as Saved['recs'], cats: JSON.stringify(S.cats), seq: JSON.stringify(S.seq) };
  let n = 0;
  for (const c of COLLS) {
    const old = saved.recs[c], now = new Map<string, string>();
    for (const rec of S[c] as { id: string }[]) {
      const j = JSON.stringify(rec);
      now.set(rec.id, j);
      if (old.get(rec.id) === j) continue;
      (body.put[c] ||= []).push(JSON.parse(j));
      if (!old.has(rec.id)) (body.created[c] ||= []).push(rec.id);
      n++;
    }
    for (const id of old.keys()) if (!now.has(id)) { (body.del[c] ||= []).push(id); n++; }
    next.recs[c] = now;
  }
  if (forceMeta || next.cats !== saved.cats) { body.cats = S.cats; n++; }
  if (forceMeta || next.seq !== saved.seq) { body.seq = { ...S.seq }; n++; }
  return n ? { body, next } : null;
}
export const unsaved = () => busy || !!diff();

/** saves what is waiting now, for a step that needs it on the server first; false if it could not be saved */
export async function saveNow() {
  for (let i = 0; i < 40 && (busy || diff()); i++) { if (busy) await new Promise((r) => setTimeout(r, 250)); else { clearTimeout(timer); await flush(); if (status === 'error') return false; } }
  return !busy && !diff();
}

let busy = false, again = false, timer: ReturnType<typeof setTimeout> | undefined, retry: ReturnType<typeof setTimeout> | undefined;
const later = (ms = 250) => { clearTimeout(timer); timer = setTimeout(flush, ms); };

async function flush() {
  if (busy) { again = true; return; }
  clearTimeout(retry);
  const d = diff();
  if (!d) { setStatus('saved'); return; }
  busy = true;
  setStatus('saving');
  try {
    const r = await api<{ ok: boolean; seq: Seq; conflict?: string[] }>('sync', { method: 'POST', body: JSON.stringify(d.body) });
    if (!r.ok) {
      busy = false;
      await loadState(true);
      toast(`Someone else saved ${r.conflict?.map((x) => x.split('/')[1]).join(', ')} at the same moment. The data has been reloaded: please do your last step again.`);
      setStatus('saved');
      return;
    }
    forceMeta = false;
    /* the server keeps the higher number of each series; take any that moved on */
    for (const k of Object.keys(r.seq) as (keyof Seq)[]) S.seq[k] = Math.max(S.seq[k], r.seq[k]);
    saved = { ...d.next, seq: JSON.stringify({ ...JSON.parse(d.next.seq), ...r.seq }) };
    setStatus('saved');
    writeCache();
  } catch (e) {
    /* the server refused this change for this login's role: show why and go back to what is saved */
    if (e instanceof ApiError && e.status === 403) {
      busy = false;
      toast(`Not saved. ${e.message}.`);
      try { await loadState(true); } catch { /* the next refresh tries again */ }
      setStatus('saved');
      return;
    }
    console.error(e);
    setStatus('error');
    if (e instanceof ApiError && e.status === 401) toast('Your sign-in has expired. Please sign in again.');
    retry = setTimeout(flush, 5000);
  } finally {
    busy = false;
    if (again) { again = false; later(0); }
  }
}

onCommit(() => { edits++; if (saved) later(); });

/* Others' changes: fetched when coming back to the tab and every minute (only what changed), but only when
   nothing is waiting to be saved and no dialog is open. Not on every page change: that read the whole database each time. */
let lastRefresh = 0;
const refresh = () => {
  if (!saved || busy || document.hidden || dialogsOpen() || Date.now() - lastRefresh < 10_000 || diff()) return;
  lastRefresh = Date.now();
  loadState(true, true).catch(() => { /* offline: try again later */ });
};
addEventListener('visibilitychange', refresh);
addEventListener('focus', refresh);
setInterval(refresh, 60_000);
addEventListener('beforeunload', (e) => { if (saved && unsaved()) e.preventDefault(); });
