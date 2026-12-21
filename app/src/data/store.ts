import { useSyncExternalStore } from 'react';
import type { State } from './types';

/*
 * One in-memory store. Pages change `S` in place, then call commit() to redraw;
 * sync.ts then saves what changed to the server. The shapes in types.ts are the contract.
 */
// eslint-disable-next-line import/no-mutable-exports
export let S: State = empty();
let version = 0;
const subs = new Set<() => void>();

const commitHooks: (() => void)[] = [];
/** runs after every commit (the save to the server) */
export const onCommit = (f: () => void) => commitHooks.push(f);
export const commit = () => {
  version++;
  subs.forEach((f) => f());
  commitHooks.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
/** Re-renders the calling component whenever the data changes. */
export const useStore = () => {
  useSyncExternalStore(subscribe, () => version);
  return S;
};

const resetHooks: (() => void)[] = [];
/** Code that keeps its own memory (drafts, list searches) registers here to be cleared on reset. */
export const onReset = (f: () => void) => resetHooks.push(f);
/** keepUi: fresh data from the server in the background, so list searches stay */
export const replaceState = (next: State, keepUi = false) => {
  /* data saved before a list existed (e.g. rates) starts it empty */
  const e = empty() as unknown as Record<string, unknown>, n = next as unknown as Record<string, unknown>;
  for (const k of Object.keys(e)) if (n[k] == null) n[k] = e[k];
  S = next;
  if (!keepUi) resetHooks.forEach((f) => f());
  commit();
};

/** no data: before sign-in, and a new database */
export function empty(): State {
  return { cats: [], products: [], variants: [], parties: [], brokers: [], saudas: [], schedules: [], dispatches: [], approvals: [], svcBills: [], rates: [], companies: [], bills: [], seq: { s: 101, l: 1, d: 1, a: 1, sv: 1 } };
}
