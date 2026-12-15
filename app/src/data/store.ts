import { useSyncExternalStore } from 'react';
import { seed } from './seed';
import type { State } from './types';

/*
 * One in-memory store for the prototype. Pages change `S` in place, then call commit() to redraw.
 * The live system will replace this with API calls; the shapes in types.ts are the contract.
 */
// eslint-disable-next-line import/no-mutable-exports
export let S: State = seed();
let version = 0;
const subs = new Set<() => void>();

export const commit = () => {
  version++;
  subs.forEach((f) => f());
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
export const replaceState = (next: State) => {
  S = next;
  resetHooks.forEach((f) => f());
  commit();
};
