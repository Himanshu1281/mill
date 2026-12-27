/*
 * Users and roles, shared by the app and the API (netlify/functions/api.mts).
 * The admin makes logins in the app (Users page). A login is a short ID such as "rahul", or an email.
 * Firebase Authentication needs an email, so a short ID is stored as rahul@<LOGIN_DOMAIN>; such logins
 * can't get a reset email, the admin sets a new password instead.
 */

export const ROLES = ['admin', 'manager', 'sales1', 'sales2', 'dispatch', 'accounts'] as const;
type BuiltIn = (typeof ROLES)[number];
/** a role that comes with the software, or one the admin made (role_ and a few letters) */
export type Role = BuiltIn | `role_${string}`;

export const ROLE_LABEL: Record<BuiltIn, string> = { admin: 'Admin', manager: 'Manager', sales1: 'Sales 1', sales2: 'Sales 2', dispatch: 'Dispatch', accounts: 'Accounts' };
const isBuiltIn = (x: unknown): x is BuiltIn => typeof x === 'string' && (ROLES as readonly string[]).includes(x);
export const isCustom = (x: unknown): x is `role_${string}` => typeof x === 'string' && /^role_[a-z0-9]{4,20}$/.test(x);
export const isRole = (x: unknown): x is Role => isBuiltIn(x) || isCustom(x);
/** The role saved on a member. None: made before roles, an admin. 'sales': from before it was split, now Sales 1. Anything unknown gets the least. */
export const toRole = (x: unknown): Role => (x === undefined || x === null || x === '' ? 'admin' : isRole(x) ? x : x === 'sales' ? 'sales1' : 'sales2');

/* ---------- permissions: what each role may do in each part of the software ----------
   The admin ticks these on the Users page (Edit on a role). They are kept in Firestore, meta/roles; a role not saved
   there uses DEFAULT_PERMS. The admin always has everything, and only the admin opens Users and Tally settings. */
export type Act = 'create' | 'edit' | 'delete' | 'view';
export const ACTS: Act[] = ['create', 'edit', 'delete', 'view'];
export const MODULES = [
  { k: 'dashboard', label: 'Booking dashboard', acts: ['view'] },
  { k: 'charts', label: 'Day charts', acts: ['view'] },
  { k: 'rates', label: 'Rate card', acts: ['edit', 'view'], note: "Edit sets today's rates" },
  { k: 'sauda', label: 'Sauda booking', acts: ['create', 'edit', 'delete', 'view'], note: 'New saudas and edits still go for approval. Delete: cancel or force close' },
  { k: 'schedule', label: 'Loading schedule', acts: ['create', 'edit', 'delete', 'view'] },
  { k: 'dispatch', label: 'Dispatch summary', acts: ['create', 'edit', 'delete', 'view'], note: 'Delete: drafts only. Only the Admin cancels a final dispatch' },
  { k: 'services', label: 'Service summary', acts: ['create', 'edit', 'delete', 'view'] },
  { k: 'bills', label: 'Billing', acts: ['create', 'edit', 'delete', 'view'], note: 'Edit: IRN and e-way bill numbers' },
  { k: 'approvals', label: 'Approvals', acts: ['edit', 'view'], note: 'Edit: approve or reject' },
  { k: 'products', label: 'Products, variants & categories', acts: ['create', 'edit', 'delete', 'view'] },
  { k: 'service-master', label: 'Service master', acts: ['create', 'edit', 'delete', 'view'] },
  { k: 'parties', label: 'Parties', acts: ['create', 'edit', 'delete', 'view'] },
  { k: 'companies', label: 'Company master', acts: ['create', 'edit', 'delete', 'view'] },
  { k: 'brokers', label: 'Brokers', acts: ['create', 'edit', 'delete', 'view'] },
] as const satisfies readonly { k: string; label: string; acts: readonly Act[]; note?: string }[];
export type Module = (typeof MODULES)[number]['k'];
export type Perms = Record<Module, Act[]>;
/** A module left out of a role's list: no access. NODEL: everything but deleting (bills: only the admin, until ticked). */
const ALL: Act[] = ['create', 'edit', 'delete', 'view'], NODEL: Act[] = ['create', 'edit', 'view'], SEE: Act[] = ['view'];
/** a full, valid permission set from whatever was given: only real modules and actions, and create, edit or delete always brings view */
export const cleanPerms = (x: unknown): Perms => Object.fromEntries(MODULES.map((m) => {
  const got = (x as Record<string, unknown> | null)?.[m.k];
  const on = ACTS.filter((a) => (m.acts as readonly Act[]).includes(a) && Array.isArray(got) && got.includes(a));
  return [m.k, on.length && !on.includes('view') ? [...on, 'view'] : on];
})) as Perms;
const SALES = { dashboard: SEE, charts: SEE, rates: ALL, sauda: ALL, schedule: ALL, products: ALL, 'service-master': ALL, parties: ALL, brokers: ALL };
const DEFAULT_PERMS: Record<BuiltIn, Perms> = {
  admin: cleanPerms(Object.fromEntries(MODULES.map((m) => [m.k, ALL]))),
  manager: cleanPerms(Object.fromEntries(MODULES.map((m) => [m.k, m.k === 'bills' ? NODEL : ALL]))),
  sales1: cleanPerms(SALES),
  sales2: cleanPerms(SALES),
  dispatch: cleanPerms({ dashboard: SEE, charts: SEE, schedule: ALL, dispatch: ALL, services: ALL, bills: NODEL }),
  accounts: cleanPerms({ dashboard: SEE, charts: SEE, dispatch: SEE, services: ALL, bills: NODEL, parties: ALL }),
};
/** a role as GET /api/roles returns it. off: turned off by the admin, so its users can't sign in and no one new can get it */
export interface RoleInfo { id: Role; name: string; perms: Perms; custom?: boolean; off?: boolean }
export const roleNameErr = (name: string, id: string | undefined, roles: RoleInfo[]) =>
  name.length < 2 || name.length > 30 ? 'The role name should have 2 to 30 characters'
    : roles.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase()) ? `There is already a role called ${name}` : '';
/** Saved with each role. Before 2, Edit also covered deleting (but not bills), so those roles keep it. */
export const PERMS_V = 2;
const upgrade = (s: Record<string, unknown>) => (s.v === PERMS_V ? s : Object.fromEntries(Object.entries(s).map(([m, a]) => [m, Array.isArray(a) && a.includes('edit') && m !== 'bills' ? [...a, 'delete'] : a])));
/** every role: the ones that come with the software (saved permissions over the defaults; the admin's can't be changed), then the admin's own */
export const allRoles = (saved: unknown): RoleInfo[] => {
  const all = (saved || {}) as Record<string, Record<string, unknown> | undefined>;
  return [
    /* gone: deleted by the admin. A role only turned off has no saved ticks yet: it keeps its defaults */
    ...ROLES.filter((r) => r === 'admin' || !all[r]?.gone).map((r): RoleInfo => {
      const s = r === 'admin' ? undefined : all[r];
      return { id: r, name: ROLE_LABEL[r], perms: s && MODULES.some((m) => Array.isArray(s[m.k])) ? cleanPerms(upgrade(s)) : DEFAULT_PERMS[r], ...(s?.off ? { off: true } : {}) };
    }),
    ...Object.keys(all).filter(isCustom).map((id): RoleInfo => ({ id, name: String(all[id]?.name || 'Role'), perms: cleanPerms(all[id]), custom: true, ...(all[id]?.off ? { off: true } : {}) })).sort((a, b) => a.name.localeCompare(b.name)),
  ];
};

/** who is asking: their role and its permissions as they are now */
export type Who = { role: Role; perms?: Perms } | null | undefined;
/** may this person do this? No one known yet: an API from before roles, where everyone could do everything. */
export const mayDo = (who: Who, m: Module, a: Act) => !who || who.role === 'admin' || !!(who.perms || (isBuiltIn(who.role) ? DEFAULT_PERMS[who.role] : null))?.[m]?.includes(a);
/** approves or rejects, closes a sauda someone else asked to close, or corrects a dispatch after its window */
export const decides = (who: Who) => mayDo(who, 'approvals', 'edit');

/** what each page (route name) needs: any one of the actions */
const PAGE: Record<string, [Module, ...Act[]]> = {
  'sauda-new': ['sauda', 'create'], 'schedule-new': ['schedule', 'create'], 'schedule-view': ['schedule', 'view'],
  'dispatch-new': ['dispatch', 'create', 'edit'], 'dispatch-view': ['dispatch', 'view'],
  'service-new': ['services', 'create'], 'service-edit': ['services', 'edit'], 'service-view': ['services', 'view'],
  'bill-view': ['bills', 'view'], 'party-new': ['parties', 'create'], 'category-master': ['products', 'view'],
};
export const canOpen = (who: Who, page: string) => {
  if (page === 'users' || page === 'tally') return !who || who.role === 'admin';
  const [m, ...acts] = PAGE[page] || [MODULES.some((x) => x.k === page) ? (page as Module) : 'dashboard', 'view' as Act];
  return acts.some((a) => mayDo(who, m, a));
};

/** short login IDs are kept in Firebase as id@LOGIN_DOMAIN */
export const LOGIN_DOMAIN = 'login.millsales';
export const loginEmail = (login: string) => {
  const x = login.trim().toLowerCase();
  return x.includes('@') ? x : `${x}@${LOGIN_DOMAIN}`;
};
/** what the user types to sign in: the short ID, or the email */
export const loginOf = (email: string) => (email.endsWith('@' + LOGIN_DOMAIN) ? email.slice(0, -LOGIN_DOMAIN.length - 1) : email);
export const LOGIN_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PW_MIN = 6;

/** a user as the API returns it (GET /api/users, GET /api/me) */
export interface Member {
  email: string; login: string; name: string; role: Role;
  disabled?: boolean; at?: string; by?: string;
  /** GET /api/me and /api/state only: the role's name, what it may do now, and whether the e-invoice service is linked */
  roleName?: string; perms?: Perms; einv?: boolean;
}
/** POST /api/users: make a user */
export interface NewUser { login: string; name: string; role: Role; password: string }
/** POST /api/users/update: change a user; only the fields given change */
export interface UserPatch { email: string; name?: string; role?: Role; password?: string; disabled?: boolean }
