/*
 * Bills for Tally, in the JSON the Tally connector enters (zryth-solutions/mill-software-connector, samples/push_sample.json).
 * GET  /api/tally/bills?from=2027-01-01&company=<company as named in Tally>   the bills not in Tally yet
 * POST /api/tally/result   what became of each: { results: TallyDone[] }
 *
 * The names used in Tally are kept in Firestore, meta/tally: { <company id in Company master>: TallyNames }.
 */

/** one of our companies as it is in Tally: every name exactly as Tally has it */
export interface TallyNames {
  /** the company's name in Tally */
  company: string;
  /** voucher types: Tax Invoice and Bill of Supply */
  tax: string; supply: string;
  ledgers: { sales: string; salesSupply?: string; cgst?: string; sgst?: string; igst?: string; tcs?: string; other?: string; round?: string };
  /** our unit → Tally's, e.g. { "Kt.": "Bag" }; one left out is sent as it is */
  units?: Record<string, string>;
}
export interface TallySale {
  id: string; number: string; date: string; type: string; party: string; sales_ledger: string;
  items: { item: string; qty: number; unit: string; rate: number; amount: number }[];
  charges: { ledger: string; amount: number }[]; total: number; narration: string;
}
/** a bill that can't be sent, and why */
export interface TallyProblem { bill: string; no: string; why: string; date: string; party: string; total: number }
/** more: there are further bills; ask again once these are in Tally */
export interface TallyBills { company: string; sales: TallySale[]; problems: TallyProblem[]; more: boolean }
/** entered: it is in Tally. failed: Tally refused it, it is sent again next time. removed: its entry was deleted in Tally. */
export interface TallyDone { id: string; status: 'entered' | 'failed' | 'removed'; error?: string }

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const r2 = (x: number) => Math.round(+(x * 100).toFixed(6)) / 100;
const r3 = (x: number) => Math.round(+(x * 1000).toFixed(6)) / 1000;

/** What makes a bill this bill and not a later one with the same number (a deleted bill's number is used again).
    The IRN and e-way details are left out: they are added later. */
export const billPrint = (b: R) => JSON.stringify([b.no, b.date, b.party, b.total, ((b.lines || []) as R[]).map((l) => [l.name, l.qty, l.unit, l.rate, l.amt])]);

/** the bill as the connector takes it, or (a string) why it can't be sent */
export function tallySale(b: R, id: string, partyName: string, t: TallyNames): TallySale | string {
  const type = b.kind === 'tax' ? t.tax : t.supply;
  if (!type) return `The Tally voucher type for a ${b.kind === 'tax' ? 'Tax Invoice' : 'Bill of Supply'} is not set`;
  if (!partyName) return 'The party is no longer in Parties';
  const L = t.ledgers || {}, sales = (b.kind === 'supply' && L.salesSupply) || L.sales;
  if (!sales) return 'The Tally sales ledger is not set';
  const fixed = (b.lines as R[]).find((l) => !l.unit);
  if (fixed) return `${fixed.name} is a fixed-amount service with no unit. Enter this bill in Tally by hand`;

  const items = (b.lines as R[]).map((l) => {
    /* loose items on older bills were kept in tonnes; the bill shows them in quintals */
    const ton = (l.unit === 'Ton' || l.unit === 't') && l.qtl;
    const unit = ton ? 'Qtl' : String(l.unit);
    return { item: String(l.name).replace(/ \(sample\)$/, ''), qty: ton ? l.qtl : l.qty, unit: tallyUnit(t, unit), rate: ton ? r3(l.amt / l.qtl) : l.rate, amount: l.amt };
  });
  const extra: [string, number, string | undefined][] = [['CGST', b.cgst, L.cgst], ['SGST', b.sgst, L.sgst], ['IGST', b.igst, L.igst],
    ['TCS', b.tcs, L.tcs], ['other charges', b.other, L.other], ['round-off', b.round, L.round]];
  const used = extra.filter(([, amt]) => +amt);
  const unset = used.filter(([, , ledger]) => !ledger).map(([n]) => n);
  if (unset.length) return `The Tally ledger for ${unset.join(', ')} is not set`;
  const charges = used.map(([, amt, ledger]) => ({ ledger: ledger!, amount: +amt }));

  const sum = r2(items.reduce((a, x) => a + x.amount, 0) + charges.reduce((a, x) => a + x.amount, 0));
  if (sum !== r2(b.total)) return `The items and charges add up to ${sum}, but the bill's total is ${b.total}`;
  return {
    id, number: String(b.no), date: b.date, type, party: partyName, sales_ledger: sales, items, charges, total: b.total,
    narration: [b.svc ? `Service bill ${b.svc}` : b.dispatch ? `Dispatch ${b.dispatch}` : '', b.vehicle ? `Vehicle ${b.vehicle}` : ''].filter(Boolean).join(', '),
  };
}

/* ---------- the last sync ----------
   GET /api/tally/syncs   by company id (admin only). Kept in Firestore, tallySyncs, one document per company. */
export interface TallySync {
  /** the connector last asked for this company's bills: how many it was given, how many were held back */
  got?: { at: string; by: string; name: string; ready: number; held: number; more: boolean };
  /** it last said what became of them */
  put?: { at: string; by: string; name: string; entered: number; failed: number; error: string };
}

/* ---------- the Tally settings page (admin only) ----------
   GET  /api/tally/names   every company's names, by company id
   POST /api/tally/names   { company, names } saves one company's; names null: no longer linked to Tally */
export type TallyLinks = Record<string, TallyNames>;
export const TALLY_LEDGERS = ['sales', 'salesSupply', 'cgst', 'sgst', 'igst', 'tcs', 'other', 'round'] as const;
export type TallyLedger = (typeof TALLY_LEDGERS)[number];
const NAME_MAX = 200, UNITS_MAX = 50;

/** what was typed, tidied and ready to save, or (a string) what is wrong. A blank ledger or unit is left out. */
export function cleanTally(x: unknown): TallyNames | string {
  const g = (x || {}) as R, s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const got = { company: s(g.company), tax: s(g.tax), supply: s(g.supply) };
  const ledgers = Object.fromEntries(TALLY_LEDGERS.map((k) => [k, s(g.ledgers?.[k])]).filter(([, v]) => v)) as TallyNames['ledgers'];
  const units = Object.fromEntries(Object.entries((g.units || {}) as R).map(([k, v]) => [k.trim(), s(v)]).filter(([k, v]) => k && v)) as Record<string, string>;
  if (!got.company) return "Enter the company's name in Tally";
  if (!got.tax || !got.supply) return `Enter the voucher type for the ${got.tax ? 'Bill of Supply' : 'Tax Invoice'}`;
  if (!ledgers.sales) return 'Enter the sales ledger';
  if (Object.keys(units).length > UNITS_MAX) return 'Too many units';
  if ([...Object.values(got), ...Object.values(ledgers), ...Object.keys(units), ...Object.values(units)].some((v) => v.length > NAME_MAX)) return `A name is over ${NAME_MAX} characters`;
  return { ...got, ledgers, units };
}
/** a unit's name in Tally; Qtl and qtl are one unit */
const tallyUnit = (t: TallyNames, unit: string) => Object.entries(t.units || {}).find(([k, v]) => v && k.toLowerCase() === unit.toLowerCase())?.[1] || unit;
/** the ledgers not filled in: a bill that needs one of them is held back */
export const tallyBlank = (t: TallyNames) => (['cgst', 'sgst', 'igst', 'round', 'tcs', 'other'] as const).filter((k) => !t.ledgers?.[k]);
