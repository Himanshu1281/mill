import { useSyncExternalStore } from 'react';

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
