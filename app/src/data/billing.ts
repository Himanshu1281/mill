import { S } from './store';
import { billName, C, calc, fromGst, myName, partyPan, partyState, P, STATES } from './logic';
import { pinIn } from '../../shared/einvoice';
import type { Bill, BillLine, Company, Dispatch, ServiceBill } from './types';
import { f0, f2, r2, r3, today } from '../lib/format';

/* ---------- Billing: a final dispatch becomes a Tax Invoice (taxable items) and / or a Bill of Supply (the rest) ---------- */

/** financial year of a date, April to March: 2026-12-20 → 26-27 */
export const fyOf = (date: string) => {
  const [y, m] = date.split('-').map(Number);
  const a = m >= 4 ? y : y - 1;
  return `${String(a).slice(2)}-${String(a + 1).slice(2)}`;
};
/** state code from a GSTIN, else from the state's name */
export const stateCode = (gstin?: string, state?: string) => {
  const g = (gstin || '').slice(0, 2);
  if (/^\d\d$/.test(g) && STATES[g]) return g;
  const s = (state || '').trim().toLowerCase();
  return Object.keys(STATES).find((k) => STATES[k].toLowerCase() === s) || '';
};
export const coState = (c: Pick<Company, 'gstin' | 'state'>) => c.state || fromGst(c.gstin).state;
export const partyCode = (id: string) => { const p = C(id); return stateCode(p.gstin, partyState(p)); };
export const KIND: Record<Bill['kind'], string> = { tax: 'Tax Invoice', supply: 'Bill of Supply' };

/** the next number in a company's series for that kind and year: the starting number in the year it was set, 1 in later years */
export const nextNo = (co: Company, kind: Bill['kind'], date: string) => {
  const fy = fyOf(date);
  const used = S.bills.filter((b) => b.company === co.id && b.kind === kind && b.fy === fy).map((b) => b.n);
  const start = fy === co.startFy ? Math.max(1, +(kind === 'tax' ? co.taxStart : co.supStart) || 1) : 1;
  const n = used.length ? Math.max(...used) + 1 : start;
  const prefix = (kind === 'tax' ? co.taxPrefix : co.supPrefix) || (kind === 'tax' ? 'TI' : 'BS');
  return { fy, n, no: `${prefix}/${fy}/${n}` };
};

interface KindLines { tax: BillLine[]; supply: BillLine[] }
/** the lines of a dispatch at the billed rate: after the freight to pay, before GST (freight and CD are not shown on the bill) */
export const billLines = (x: Dispatch): KindLines => {
  const d = x.draft, c = calc(d);
  const out: KindLines = { tax: [], supply: [] };
  for (const l of c.lines) {
    const qty = +l.act || 0;
    if (!qty) continue;
    const g = l.v.tax ? +d.gst || 0 : 0;
    /* loose items are loaded in tons; the bill shows them in quintals */
    const ton = l.v.unit === 'ton', per = ton ? l.v.qtl : 1;
    const n = r3(qty * per), rate = r2((l.rgRaw - l.fpb) / (1 + g / 100) / per);
    out[l.v.tax ? 'tax' : 'supply'].push({
      name: billName(l.v) + (l.smp ? ' (sample)' : ''), hsn: P(l.v.p).hsn || '', qty: n, unit: ton ? 'Qtl' : 'Kt.',
      qtl: ton ? r3(qty * l.v.qtl) : r2(qty * l.v.qtl), rate, amt: r2(n * rate), g, ...(ton ? { loose: true } : {}),
    });
  }
  return out;
};
/** totals of one bill: GST is IGST between states, CGST + SGST within the state; TCS from the dispatch; round off to the rupee */
export const billTotals = (lines: BillLine[], inter: boolean, tcs: number, other = 0) => {
  const taxable = r2(lines.reduce((a, l) => a + l.amt, 0));
  /* CGST and SGST are each worked out at half the rate, so they are always equal (as Tally prints them) */
  const half = r2(lines.reduce((a, l) => a + (l.amt * l.g) / 200, 0));
  const tax = inter ? r2(lines.reduce((a, l) => a + (l.amt * l.g) / 100, 0)) : r2(half * 2);
  const igst = inter ? tax : 0, cgst = inter ? 0 : half, sgst = inter ? 0 : half;
  const pre = taxable + igst + cgst + sgst + tcs + other;
  const total = Math.round(pre);
  return { taxable, igst, cgst, sgst, tcs, other, round: r2(total - pre), total };
};
/** a weight in words: 173.72 → 173 Quintal 72 Kg */
export const qtlKg = (qtl: number) => {
  const q = Math.floor(r3(qtl) + 1e-9), kg = r2((qtl - q) * 100);
  return [q || !kg ? `${f0(q)} Quintal` : '', kg ? `${f0(kg)} Kg` : ''].filter(Boolean).join(' ');
};
/** the alternative quantity under a bill line: quintals and kg for loose items, quintals for bags, none for services */
export const altQty = (l: BillLine) => (l.svc ? '' : l.loose ? qtlKg(l.qtl) : `${f2(l.qtl)} Qtl.`);
/** a line as it is shown: loose items on older bills were kept in tonnes, all are shown in quintals */
export const shownLine = (l: BillLine): BillLine => (l.unit === 'Ton' || l.unit === 't' ? { ...l, qty: l.qtl, unit: 'Qtl', rate: l.qtl ? r3(l.amt / l.qtl) : l.rate, loose: true } : l);
/** total quantity, unit by unit: "800 Kt. + 197.2 Qtl"; fixed-amount services have none */
export const qtyTotal = (lines: BillLine[]) => [...new Set(lines.map((l) => l.unit).filter(Boolean))]
  .map((u) => `${f0(r3(lines.filter((l) => l.unit === u).reduce((a, l) => a + l.qty, 0)))} ${u}`).join(' + ');
/** HSN-wise summary: taxable value and tax per HSN and rate */
export const hsnRows = (b: Bill) => {
  const m = new Map<string, { hsn: string; g: number; taxable: number; tax: number; half: number }>();
  for (const l of b.lines) {
    const k = l.hsn + '|' + l.g;
    const r = m.get(k) || { hsn: l.hsn, g: l.g, taxable: 0, tax: 0, half: 0 };
    r.taxable = r2(r.taxable + l.amt); r.half = r2(r.taxable * r.g / 200); r.tax = r2(r.taxable * r.g / 100);
    m.set(k, r);
  }
  return [...m.values()];
};

export interface BillOpts { company: string; date: string; bilty: string; pay: string; dest: string; eway: string; showSign: boolean; pinFrom: string; pinTo: string; pinShip: string; km: string }
/** what a bill is made from: a dispatch or a service bill */
export interface BillSrc { dispatch: string; svc?: string; billTo: string; shipTo: string; lines: KindLines; tcs: number; other: number; vehicle: string; po: string; asn: string }
const shipOf = (billTo: string, shipTo?: string) => (!shipTo || shipTo === 'SAME' ? billTo : shipTo);
export const srcOfDispatch = (x: Dispatch): BillSrc => {
  const d = x.draft, billTo = d.billTo || d.party;
  return { dispatch: x.id, billTo, shipTo: shipOf(billTo, d.shipTo), lines: billLines(x), tcs: +d.tcs || 0, other: +d.other || 0, vehicle: x.truck,
    po: d.po || calc(d).sds.map((s) => s.po).filter(Boolean).join(', '), asn: d.asn || '' };
};
/* Services (e.g. Grinding): quantity × rate or a fixed amount, GST per service, TCS on top. */
export const svcCalc = (b: Pick<ServiceBill, 'lines' | 'tcs' | 'tcsType'>) => {
  const lines = b.lines.map((l) => {
    const p = P(l.p), unit = p.svcUnit || '';
    const amt = r2(unit ? (+l.q || 0) * (+l.rate || 0) : +l.rate || 0);
    const g = l.g ?? +(p.svcTax || 0);
    return { ...l, name: l.name || p.name, unit, amt, g, gst: r2((amt * g) / 100) };
  });
  const sub = r2(lines.reduce((a, l) => a + l.amt, 0)), gst = r2(lines.reduce((a, l) => a + l.gst, 0));
  /* TCS is an extra on the bill, not a taxable line: added after GST */
  const tcs = b.tcsType === '%' ? r2(((sub + gst) * (+(b.tcs || 0))) / 100) : r2(+(b.tcs || 0));
  const pre = sub + gst + tcs, total = Math.round(pre);
  return { lines, sub, gst, tcs, round: r2(total - pre), total };
};
/** services with GST go on a Tax Invoice, those without on a Bill of Supply */
export const srcOfService = (b: ServiceBill): BillSrc => {
  const c = svcCalc(b), billTo = b.billTo || b.party;
  const lines: KindLines = { tax: [], supply: [] };
  for (const l of c.lines) if (l.amt) lines[l.g > 0 ? 'tax' : 'supply'].push({ name: l.name, hsn: P(l.p).hsn || '', qty: l.unit ? +l.q : 1, unit: l.unit, qtl: 0, rate: +l.rate, amt: l.amt, g: l.g, svc: true });
  return { dispatch: '', svc: b.id, billTo, shipTo: shipOf(billTo, b.shipTo), lines, tcs: c.tcs, other: 0, vehicle: '', po: '', asn: '' };
};
/** what billing this dispatch or service bill would make (numbers not taken yet) */
export const planBills = (x: BillSrc, o: BillOpts) => {
  const co = S.companies.find((c) => c.id === o.company);
  if (!co) return [];
  const { lines: ls, billTo, shipTo } = x;
  const inter = stateCode(co.gstin, co.state) !== partyCode(billTo);
  const kinds = (['tax', 'supply'] as const).filter((k) => ls[k].length);
  /* The Tax Invoice carries only taxable items: TCS and other charges go on the Bill of Supply.
     With taxable items only there is no Bill of Supply, so they go on the Tax Invoice (else they'd be lost). */
  const extrasOn = kinds.includes('supply') ? 'supply' : 'tax';
  return kinds.map((kind) => {
    const t = kind === extrasOn ? billTotals(ls[kind], inter, x.tcs, x.other) : billTotals(ls[kind], inter, 0);
    const { logo: _l, sign: _s, ...coText } = co;
    void _l; void _s;
    const b: Omit<Bill, 'id' | 'no' | 'fy' | 'n'> = {
      kind, company: co.id, dispatch: x.dispatch, ...(x.svc ? { svc: x.svc } : {}), date: o.date, party: billTo, shipTo,
      vehicle: x.vehicle, bilty: o.bilty.trim(), pay: o.pay, dest: o.dest.trim(), po: x.po, asn: x.asn, eway: kind === 'tax' ? o.eway.trim() : '', pinFrom: o.pinFrom, pinTo: o.pinTo, pinShip: o.pinShip, km: +o.km || 0,
      lines: ls[kind], ...t, co: coText, showSign: o.showSign, at: today(), by: myName(),
    };
    return b;
  });
};
/** make the bills: each takes the next number of its series */
export const makeBills = (x: BillSrc, o: BillOpts) => {
  const co = S.companies.find((c) => c.id === o.company)!;
  return planBills(x, o).map((b) => {
    const { fy, n, no } = nextNo(co, b.kind, b.date);
    const bill: Bill = { ...b, id: `${co.id}-${b.kind}-${fy}-${n}`, no, fy, n };
    S.bills.push(bill);
    return bill;
  });
};
/** a party's PIN code: the one used on its last bill, else the one in its address */
export const partyPin = (id: string) => S.bills.slice().reverse().map((b) => (b.party === id ? b.pinTo : b.shipTo === id ? b.pinShip : '')).find(Boolean) || pinIn(C(id).addr);
export const billsOf = (dispatchId: string) => S.bills.filter((b) => !!dispatchId && b.dispatch === dispatchId);
export const billsOfSvc = (svcId: string) => S.bills.filter((b) => !!svcId && b.svc === svcId);
export const partyLine = (id: string) => {
  const p = C(id);
  return { name: p.name, addr: p.addr, phone: [p.phone, p.phone2].filter(Boolean).join(', '), gstin: p.gstin, pan: partyPan(p), state: partyState(p), code: partyCode(id), loc: p.loc };
};

/* ---------- amount in words, Indian style (lakh, crore) ---------- */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''));
const three = (n: number) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + two(n % 100) : '') : two(n));
const words = (n: number): string => {
  if (!n) return 'Zero';
  const parts: string[] = [];
  const cr = Math.floor(n / 1e7), lk = Math.floor((n % 1e7) / 1e5), th = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
  if (cr) parts.push(words(cr) + ' Crore');
  if (lk) parts.push(two(lk) + ' Lakh');
  if (th) parts.push(two(th) + ' Thousand');
  if (rest) parts.push(three(rest));
  return parts.join(' ');
};
/** ₹ 2647.28 → Indian Rupees Two Thousand Six Hundred Forty Seven and Twenty Eight paise Only */
export const inWords = (amt: number) => {
  const r = Math.floor(Math.abs(amt) + 1e-6), p = Math.round((Math.abs(amt) - r) * 100);
  return `Indian Rupees ${words(r)}${p ? ` and ${two(p)} paise` : ''} Only`;
};
