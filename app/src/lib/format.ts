/* Number, date and text helpers (Indian number format). */
export const r2 = (x: number) => Math.round(+(x * 100).toFixed(6)) / 100;
/** 3 decimals: loose weights in quintals, and the rates of dispatches saved before the move to 2 decimals */
export const r3 = (x: number) => Math.round(+(x * 1000).toFixed(6)) / 1000;
/** a per-bag rate: 2 decimals, a 3rd only when there is one (1519.50, 7.692) */
export const f3 = (x: unknown) =>
  (+(x as number) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
export const f2 = (x: unknown) =>
  (+(x as number) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const f0 = (x: unknown) => (+(x as number) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export const ymd = (d: Date) =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const today = () => ymd(new Date());
export const addDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return ymd(d);
};
/** yyyy-mm-dd → dd-mm-yyyy */
export const dt = (s?: string) => (s ? String(s).split('-').reverse().join('-') : '');
export const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

/** "parties" → "party" when there is one. */
/* one of a plural word: companies → company, dispatches → dispatch, bills → bill */
const one = (w: string) => (/ies$/.test(w) ? w.slice(0, -3) + 'y' : /(ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2) : w.replace(/s$/, ''));
export const nOf = (n: number, w: string) => `${n} ${n === 1 ? one(w) : w}`;
export const uniq = (a: string[]) => [...new Set(a.filter(Boolean))].sort();
/** a phone number as people write it: digits with spaces, dashes, brackets or a leading +, 10 to 13 digits */
export const phoneOk = (s: string) => /^\+?[\d\s()-]+$/.test(s.trim()) && /^\d{10,13}$/.test(s.replace(/\D/g, ''));
