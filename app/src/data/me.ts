import { useSyncExternalStore } from 'react';
import { toRole, type Member } from '../../shared/roles';

/* The signed-in user and their role, from GET /api/me (loaded before the data). */
let me: Member | null = null;
const subs = new Set<() => void>();
export const setMe = (m: Member | null) => { me = m && { ...m, role: toRole(m.role) }; subs.forEach((f) => f()); };
export const getMe = () => me;
export const useMe = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => me);
