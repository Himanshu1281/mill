import { useSyncExternalStore } from 'react';
import { COLLS, type Coll, type Seq, type StateResult, type SyncBody } from '../../shared/sync';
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
  recs: Object.fromEntries(COLLS.map((c) => [c, new Map((st[c] as { id: string }[]).map((x) => [x.id, JSON.stringify(x)]))])) as Saved['recs'],
  cats: JSON.stringify(st.cats), seq: JSON.stringify(st.seq),
});

/** changes made here (commits); a background refresh that started before the last one is out of date */
let edits = 0;
/** Loads everything from the server. keepUi: list searches are kept.
    background: a refresh nobody asked for; dropped if anything was changed or saved while it loaded,
    otherwise its older copy would wipe out what was just done here (and the next save would delete it on the server). */
export async function loadState(keepUi = false, background = false) {
  const at = edits;
  const r = await api<StateResult>('state');
  if (background && (edits !== at || busy || diff())) return { empty: r.empty };
  const st = r.state as unknown as State;
  saved = snapshot(st);
  replaceState(st, keepUi);
  return { empty: r.empty };
}

/** A new database: start from `st` (sample data, or nothing) and save it. */
export function startWith(st: State) {
  forceMeta = true;
  replaceState(st);
}

export const signedOut = () => { saved = null; forceMeta = false; };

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
  } catch (e) {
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

/* Others' changes: reload when coming back to the tab, on moving to another page, and every minute,
   but only when nothing is waiting to be saved and no dialog is open. */
const refresh = () => {
  if (!saved || busy || document.hidden || dialogsOpen() || diff()) return;
  loadState(true, true).catch(() => { /* offline: try again later */ });
};
addEventListener('visibilitychange', refresh);
addEventListener('hashchange', refresh);
setInterval(refresh, 60_000);
addEventListener('beforeunload', (e) => { if (saved && unsaved()) e.preventDefault(); });
