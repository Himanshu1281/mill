import { useSyncExternalStore } from 'react';
import { getMe } from '../data/me';
import { canOpen, mayDo, type Act, type Module } from '../../shared/roles';
import { S } from '../data/store';

/* Hash routes (#sauda, #schedule-view/L-0412 …) so the built site works on any static host. */
const sub = (f: () => void) => {
  addEventListener('hashchange', f);
  return () => removeEventListener('hashchange', f);
};
export const useRoute = (): [string, string] => {
  const h = useSyncExternalStore(sub, () => location.hash);
  const [k, ...rest] = (h || '#dashboard').slice(1).split('/');
  return [k || 'dashboard', decodeURIComponent(rest.join('/'))];
};
export const go = (h: string) => { location.hash = h; };
/** the current route without the #, e.g. "schedule-view/L-0412" */
export const here = () => (location.hash || '#dashboard').slice(1) || 'dashboard';

/* ---------- Back: to the page you came from ----------
   The trail is the pages visited in order, like the browser's history: opening a page adds it, Back
   (our button or the browser's) cuts the trail back to the page it goes to. Back skips forms (a half-filled form
   is not worth going back to, and after saving, its page is gone) and pages your role can't open. */
const FORM = /^(sauda-new|schedule-new|dispatch-new|service-new|service-edit)(\/|$)/;
let trail: string[] = [];
let backing = '';
const note = () => {
  const h = here();
  if (backing === h || (!backing && trail[trail.length - 2] === h && !FORM.test(h))) {
    /* going back: to our Back target, or the browser's Back to the page before */
    const i = trail.lastIndexOf(h);
    trail = trail.slice(0, i + 1);
  } else if (trail[trail.length - 1] !== h) trail = [...trail, h].slice(-50);
  backing = '';
};
note();
addEventListener('hashchange', note);
/** where Back goes from here: the last page before this one that can be opened, else the fallback */
export const backTarget = (fallback: string) => {
  const cur = here(), me = getMe();
  for (let i = trail.length - 2; i >= 0; i--) {
    const h = trail[i];
    if (h !== cur && !FORM.test(h) && canOpen(me, h.split('/')[0])) return h;
  }
  return fallback;
};
/** go to where Back goes from here */
export const goTo = (h: string) => { backing = h; if (here() === h) backing = ''; go(h); };
export const goBack = (fallback: string) => goTo(backTarget(fallback));

const LIST: Record<string, string> = {
  dashboard: 'dashboard', sauda: 'saudas', approvals: 'approvals', schedule: 'schedules', dispatch: 'dispatches',
  services: 'service summary', rates: 'rate card', products: 'products', 'category-master': 'categories', 'service-master': 'service master',
  parties: 'parties', 'party-new': 'party creation', bills: 'billing', companies: 'company master', charts: 'day charts', brokers: 'brokers', users: 'users', tally: 'Tally settings',
};
/** "Back to schedules", "Back to L-0412" … */
export const backLabel = (h: string) => {
  const [k, id] = h.split('/');
  /* a bill is named by its number, not its id */
  const bill = k === 'bill-view' && id ? S.bills.find((b) => b.id === decodeURIComponent(id)) : undefined;
  return 'Back to ' + (bill ? bill.no : id ? decodeURIComponent(id) : LIST[k] || 'the last page');
};

/** can the signed-in person open this page (by its route key)? */
export const can = (page: string) => canOpen(getMe(), page);
/** may the signed-in person create, edit or view in this part of the software? (Users page → what each role can do) */
export const may = (m: Module, a: Act) => mayDo(getMe(), m, a);
