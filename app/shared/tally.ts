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
export interface TallyProblem { bill: string; no: string; why: string }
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
    return { item: String(l.name).replace(/ \(sample\)$/, ''), qty: ton ? l.qtl : l.qty, unit: t.units?.[unit] || unit, rate: ton ? r3(l.amt / l.qtl) : l.rate, amount: l.amt };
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
