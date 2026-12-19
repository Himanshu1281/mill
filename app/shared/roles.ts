/*
 * Users and roles, shared by the app and the API (netlify/functions/api.mts).
 * The admin makes logins in the app (Users page). A login is a short ID such as "rahul", or an email.
 * Firebase Authentication needs an email, so a short ID is stored as rahul@<LOGIN_DOMAIN>; such logins
 * can't get a reset email, the admin sets a new password instead.
 */

export const ROLES = ['admin', 'manager', 'sales', 'dispatch', 'accounts'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', manager: 'Manager', sales: 'Sales', dispatch: 'Dispatch', accounts: 'Accounts' };
export const ROLE_NOTE: Record<Role, string> = {
  admin: 'Everything, and makes users',
  manager: 'Everything except users, approves saudas and edits',
  sales: 'Saudas, loading schedules and the sales masters',
  dispatch: 'Loading schedules, dispatch and service bills',
  accounts: 'Dispatch summary, service bills and parties',
};

/** the pages (route names) each role can open; '*' = all */
const ALL_BUT_USERS = '*-users';
export const PAGES: Record<Role, string[] | '*' | typeof ALL_BUT_USERS> = {
  admin: '*',
  manager: ALL_BUT_USERS,
  sales: ['dashboard', 'sauda', 'sauda-new', 'schedule', 'schedule-new', 'schedule-view', 'products', 'category-master', 'service-master', 'parties', 'brokers'],
  dispatch: ['dashboard', 'schedule', 'schedule-new', 'schedule-view', 'dispatch', 'dispatch-new', 'dispatch-view', 'services', 'service-new', 'service-edit'],
  accounts: ['dashboard', 'dispatch', 'dispatch-view', 'services', 'service-new', 'service-edit', 'parties'],
};
export const canOpen = (role: Role | undefined, page: string) => {
  /* no role: an API from before roles, where everyone could open everything */
  const p = PAGES[role || 'admin'];
  return p === '*' || (p === ALL_BUT_USERS ? page !== 'users' : p.includes(page));
};
export const isRole = (x: unknown): x is Role => typeof x === 'string' && (ROLES as readonly string[]).includes(x);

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
}
/** POST /api/users: make a user */
export interface NewUser { login: string; name: string; role: Role; password: string }
/** POST /api/users/update: change a user; only the fields given change */
export interface UserPatch { email: string; name?: string; role?: Role; password?: string; disabled?: boolean }
