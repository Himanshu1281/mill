import { S } from './store';
import { userName } from '../lib/firebase';
import { getMe } from './me';
/** the signed-in person's name as the admin set it on Users (not the login ID) */
export const myName = () => getMe()?.name?.trim() || userName() || 'User';
import { addDays, clone, dt, f0, f2, f3, r2, r3, today } from '../lib/format';
import type {
  BasisKey, Broker, Dispatch, RateEntry, DispatchDraft, DraftLine, Party, Product, Sauda, SaudaFields, SaudaType, SchedItem, Schedule, Variant, WaTo,
} from './types';

/** label, the weight the rate is for (kg), and kg added to the bag weight (per quintal + 1 kg: rate ÷ 100 × (bag kg + 1)) */
export const BASIS: Record<BasisKey, [string, number, number?]> = {
  qtl: ['per quintal', 100], '50kg': ['per 50 kg', 50], '49kg': ['per 49 kg', 49], '48kg': ['per 48 kg', 48], '45kg': ['per 45 kg', 45],
  '44kg': ['per 44 kg', 44], '88kg': ['per 88 kg', 88], '89kg': ['per 89 kg', 89], qtl1: ['per quintal + 1 kg', 100, 1], qtl2: ['per quintal + 2 kg', 100, 2],
};
export const TYPE: Record<SaudaType, string> = { truck: 'By truck', ton: 'By ton', bags: 'By bags' };
/** kg in one bag of a by-bags sauda (50 kg if not given) */
export const bagKg = (s: { bagKg?: number | string }) => +(s.bagKg ?? 0) || 50;
/** kg in one unit of a variant (a loose ton is 1,000 kg) */
export const kgOf = (v: Variant) => v.qtl * 100;

const none = {} as never;
export const P = (id?: string): Product => S.products.find((x) => x.id === id) || none;
export const V = (id?: string): Variant => S.variants.find((x) => x.id === id) || none;
export const C = (id?: string): Party => S.parties.find((x) => x.id === id) || none;
export const B = (id?: string): Broker => S.brokers.find((x) => x.id === id) || none;
export const SD = (id?: string) => S.saudas.find((x) => x.id === id);
export const byName = <T extends { name: string }>(a: T[]) => a.slice().sort((x, y) => x.name.localeCompare(y.name));

export const unitOf = (s: { type: SaudaType }) => (s.type === 'bags' ? 'bags' : s.type === 'ton' ? 't' : 'trucks');

/* ---------- quantities, always also in tons ---------- */
export const perTruckT = (s: SaudaFields) => (s.truckUnit === 'quintal' ? (+s.truckWt || 0) / 10 : +s.truckWt || 0);
export const toTons = (s: SaudaFields, q: number | string) =>
  s.type === 'ton' ? +q : s.type === 'truck' ? +q * perTruckT(s) : (+q * bagKg(s)) / 1000;
/** the sauda a dispatch line is lifted from */
export const lineSd = (d: DispatchDraft, l: DraftLine) => l.sd || d.sauda;
/** final dispatches (drafts change nothing) */
export const finals = () => S.dispatches.filter((d) => d.state !== 'Draft' && d.state !== 'Cancelled');
export const dispOf = (s: Sauda) => finals().filter((d) => d.draft.lines.some((l) => lineSd(d.draft, l) === s.id));
/* The sauda goes down by weight: bags of another size count in that ratio (1,000 bags of 44 kg = 44,000 kg). */
export const lifted = (s: Sauda) => {
  const ds = dispOf(s);
  const kg = ds.reduce((a, d) => a + d.draft.lines.reduce((b, l) => b + (lineSd(d.draft, l) === s.id && !l.smp ? (+l.act || 0) * kgOf(l.snap || V(l.v)) : 0), 0), 0);
  const t = kg / 1000;
  const u = s.type === 'truck' ? ds.length : s.type === 'ton' ? t : kg / bagKg(s);
  return { u, t };
};
export const bal = (s: Sauda) => {
  const l = lifted(s);
  return { u: +s.qty - l.u, t: toTons(s, s.qty) - l.t };
};
/** A final dispatch may lift at most 5% over what is left on each of its saudas (as on the loading schedule);
    more needs the sauda quantity edited first. Returns the problem, or '' when it fits. exceptId: the dispatch being corrected. */
export const overLift = (d: DispatchDraft, exceptId?: string) => {
  const ids = [...new Set(d.lines.filter((l) => !l.smp).map((l) => lineSd(d, l)).filter(Boolean))];
  for (const id of ids) {
    const s = S.saudas.find((x) => x.id === id);
    if (!s || s.status !== 'Open') continue;
    const others = dispOf(s).filter((x) => x.id !== exceptId);
    if (s.type === 'truck') {
      if (others.length >= +s.qty) return `Sauda ${s.id} is for ${s.qty} truck${+s.qty === 1 ? '' : 's'} and all are already dispatched. Edit the sauda quantity first (it goes for approval).`;
      continue;
    }
    const kgIn = (dd: DispatchDraft) => dd.lines.reduce((a, l) => a + (lineSd(dd, l) === s.id && !l.smp ? (+l.act || 0) * kgOf(l.snap || V(l.v)) : 0), 0);
    const toU = (kg: number) => (s.type === 'ton' ? kg / 1000 : kg / bagKg(s));
    const left = Math.max(0, +s.qty - toU(others.reduce((a, x) => a + kgIn(x.draft), 0)));
    const now = toU(kgIn(d));
    if (now > left * 1.05 + 1e-6) return `This truck lifts ${qtyText(s, now)} from sauda ${s.id}, which has only ${qtyText(s, left)} left (up to 5% over is allowed). Edit the sauda quantity first (it goes for approval), or load less.`;
  }
  return '';
};
export const pendSched = (s: Sauda) => S.schedules.filter((l) => l.sauda === s.id && l.status !== 'Dispatched');
export const schQty = (s: Sauda, items: SchedItem[]) =>
  items.reduce((a, it) => {
    const v = V(it.v), q = +it.q || 0;
    return a + (s.type === 'bags' ? (q * kgOf(v)) / bagKg(s) : s.type === 'ton' ? (q * kgOf(v)) / 1000 : 0);
  }, 0);
export const pendingNew = (sid: string) =>
  S.approvals.find((a) => a.kind === 'New sauda' && a.sauda === sid && a.status === 'Pending');
/** a cancel or force close of a sauda waiting for approval */
export const pendingClose = (sid: string) =>
  S.approvals.find((a) => a.kind === 'Sauda close' && a.sauda === sid && a.status === 'Pending');
export const pendingEdit = (sid: string) =>
  S.approvals.find((a) => a.kind === 'Sauda edit' && a.sauda === sid && a.status === 'Pending');
/** a product or variant edit waiting for approval */
export const pendingMaster = (id: string) =>
  S.approvals.find((a) => (a.kind === 'Product edit' || a.kind === 'Variant edit') && a.master?.id === id && a.status === 'Pending');
/** a sauda that is cancelled or closed takes its waiting approvals with it */
export const withdrawFor = (sid: string, why: string) =>
  S.approvals.filter((a) => a.sauda === sid && a.status === 'Pending').forEach((a) => { a.status = 'Withdrawn'; a.reason = why; });
export const pend = () => S.approvals.filter((a) => a.status === 'Pending').length;

export const saudaOverdue = (s: Sauda) => s.status === 'Open' && bal(s).u > 0 && !!s.loadBy && s.loadBy < today();
export const saudaStatusKey = (s: Sauda): string[] =>
  s.status !== 'Open' ? [s.status] : bal(s).u <= 0 ? ['Completed']
    : [pendingClose(s.id) ? 'Close waiting for approval' : pendingEdit(s.id) ? 'Edit waiting for approval' : 'Open', ...(saudaOverdue(s) ? ['Overdue'] : []),
      ...(s.approved === false ? ['Not approved yet'] : s.approved === 'rejected' ? ['Approval rejected'] : [])];
export const SAUDA_NOTE =
  'By-bags saudas go down by weight: bags of another size count in that ratio. Lifted tons come from the actual loaded weight.';

/* ---------- alerts: what needs attention ---------- */
export type Alert = ['w' | 'a', string];
export const alerts = (): Alert[] => {
  const a: Alert[] = [];
  for (const s of S.saudas.filter((x) => x.status === 'Open')) {
    const b = bal(s);
    if (b.u <= 0) continue;
    const d = Math.round((new Date(s.loadBy).getTime() - new Date(today()).getTime()) / 864e5);
    if (d < 0) a.push(['w', `Sauda ${s.id} · ${C(s.party).name}: lift-by date passed ${-d} day(s) ago; ${f0(b.u)} ${unitOf(s)} (≈${f0(b.t)} t) not lifted. Ask the party to lift, or cancel the sauda.`]);
    else if (d <= 5) a.push(['a', `Sauda ${s.id} · ${C(s.party).name}: ${d} day(s) left to lift ${f0(b.u)} ${unitOf(s)} (≈${f0(b.t)} t).`]);
  }
  for (const l of S.schedules) if (!l.sauda) a.push(['a', `Schedule ${l.id} · ${C(l.party).name}: no sauda linked. Link one before dispatch.`]);
  for (const p of S.approvals.filter((x) => x.status === 'Pending'))
    a.push(['w', `Approval ${p.id} · ${p.kind}, ${p.sauda || p.ref}: ${p.lines.join('; ')}`]);
  return a;
};

/* ---------- parties: state and PAN can be read from a GSTIN ---------- */
export const STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '19': 'West Bengal', '20': 'Jharkhand',
  '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '27': 'Maharashtra', '29': 'Karnataka', '33': 'Tamil Nadu', '36': 'Telangana',
};
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const fromGst = (g?: string) => {
  g = (g || '').toUpperCase();
  return { state: STATES[g.slice(0, 2)] || '', pan: g.length >= 12 ? g.slice(2, 12) : '' };
};
export const partyState = (c: Party) => c.state || fromGst(c.gstin).state;
export const partyPan = (c: Party) => c.pan || fromGst(c.gstin).pan;

/* ---------- sauda edits: what changed, in words ---------- */
/* ---------- Rate Card: a day-wise rate for each base product, by location ---------- */
export const ALL_LOC = 'All locations';
/** places to keep a rate for: every party location, and any already on the card */
export const rateLocs = () => {
  /* the same place typed as DEHRADUN and Dehradun is one location; the card's own spelling wins, else not all capitals */
  const m = new Map<string, string>();
  for (const l of [...S.rates.map((r) => r.loc), ...S.parties.map((c) => (c.loc || '').trim())]) {
    const k = l.toLowerCase(), had = m.get(k);
    if (l && l !== ALL_LOC && (!had || (had === had.toUpperCase() && l !== l.toUpperCase() && !S.rates.some((r) => r.loc === had)))) m.set(k, l);
  }
  return [...m.values()].sort((a, b) => a.localeCompare(b));
};
const sameLoc = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** a rate in another basis, by weight (per 50 kg ₹1,500 = per quintal ₹3,000) */
export const convRate = (rate: number, from: BasisKey, to: BasisKey) => (from === to ? rate : r2((rate * BASIS[to][1]) / BASIS[from][1]));
const newest = (a: RateEntry, b: RateEntry) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1);
/** the rate of a product in force at a place on a day: the latest on or before it there, else the latest for all locations */
export const cardRate = (p: string, loc: string, date: string): RateEntry | undefined => {
  const at = (l: string) => S.rates.filter((r) => r.p === p && sameLoc(r.loc, l) && r.date <= date).sort(newest)[0];
  return (loc && loc !== ALL_LOC ? at(loc) : undefined) || at(ALL_LOC);
};
/** the rate before this one at the same place, for the change shown on the card */
export const prevCard = (e: RateEntry) => S.rates.filter((r) => r.p === e.p && sameLoc(r.loc, e.loc) && r.date < e.date).sort(newest)[0];
export const rateId = (date: string, loc: string, p: string) => `R-${date}-${loc.replace(/[^A-Za-z0-9]+/g, '_')}-${p}`;
/** What Create Sauda fills in for a product: the Rate Card rate at the party's location, else the rate of the last sauda
    for it (at the same location first). The user can still change it. */
export const lastRate = (p: string, party: string, date: string, basis: BasisKey): { rate: number; from: string } | null => {
  const loc = (C(party).loc || '').trim();
  const c = cardRate(p, loc, date || today());
  if (c) return { rate: convRate(c.rate, c.basis, basis), from: `Rate card ${dt(c.date)} · ${c.loc}` };
  const sds = S.saudas.filter((s) => s.status !== 'Cancelled' && s.approved !== 'rejected' && s.items.some((i) => i.p === p && +i.rate))
    .sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));
  const s = (loc && sds.find((x) => sameLoc(C(x.party).loc || '', loc))) || sds[0];
  if (!s) return null;
  const it = s.items.find((i) => i.p === p)!;
  return { rate: convRate(+it.rate, it.basis, basis), from: `Last sauda ${s.id} · ${dt(s.date)}` };
};
export const blankSauda = (): SaudaFields => ({
  type: 'ton', party: '', broker: '', qty: '', truckWt: 17, truckUnit: 'ton', terms: 'Ex-Mill',
  items: [{ p: 'P1', rate: '', basis: '50kg' }], loadBy: addDays(10), remark: '', bagKg: 50, date: today(), po: '', by: myName(),
});
/** the last name typed in Created by on a dispatch on this computer, so the next dispatch starts with it */
/* the signed-in person's name first; the last name typed here only when signed in without a name */
export const lastMaker = () => { try { return myName() || localStorage.getItem('mill.createdBy') || ''; } catch { return myName(); } };
/** the last name typed in Booked by on this computer, so the next sauda starts with it */
export const lastBooker = () => { try { return myName() || localStorage.getItem('mill.bookedBy') || ''; } catch { return myName(); } };
/** a sauda's party can change only while no loading schedule or dispatch uses the sauda */
export const partyLocked = (sid?: string) => !!sid && (S.schedules.some((l) => l.sauda === sid) || S.dispatches.some((d) => d.state !== 'Cancelled' && d.sauda.split(', ').includes(sid)));
export const diffSauda = (a: SaudaFields, b: SaudaFields) => {
  const L: string[] = [];
  if (a.party !== b.party) L.push(`Party: ${C(a.party).name} → ${C(b.party).name}`);
  if (a.type !== b.type) L.push(`Type: ${TYPE[a.type]} → ${TYPE[b.type]}`);
  if (+a.qty !== +b.qty) L.push(`Quantity: ${f0(a.qty)} ${unitOf(a)} → ${f0(b.qty)} ${unitOf(b)}`);
  if (b.type === 'bags' && bagKg(a) !== bagKg(b)) L.push(`Weight of one bag: ${bagKg(a)} kg → ${bagKg(b)} kg`);
  if (b.type === 'truck' && (+a.truckWt !== +b.truckWt || a.truckUnit !== b.truckUnit))
    L.push(`Weight per truck: ${a.truckWt || '—'} ${a.truckUnit} → ${b.truckWt} ${b.truckUnit}`);
  if (a.broker !== b.broker) L.push(`Broker: ${B(a.broker).name || 'Direct'} → ${B(b.broker).name || 'Direct'}`);
  if (a.terms !== b.terms) L.push(`Terms: ${a.terms} → ${b.terms}`);
  if ((a.date || '') !== (b.date || '') && b.date) L.push(`Sauda date: ${dt(a.date || '')} → ${dt(b.date)}`);
  if ((a.po || '') !== (b.po || '')) L.push(`Party PO no.: ${a.po || '—'} → ${b.po || '—'}`);
  if ((a.by || '') !== (b.by || '')) L.push(`Booked by: ${a.by || '—'} → ${b.by || '—'}`);
  if (a.loadBy !== b.loadBy) L.push(`Lift-by date: ${dt(a.loadBy)} → ${dt(b.loadBy)}`);
  for (const it of b.items) {
    const o = a.items.find((x) => x.p === it.p);
    if (!o) L.push(`Added ${P(it.p).name} at ₹${f0(it.rate)} ${BASIS[it.basis][0]}`);
    else if (+o.rate !== +it.rate || o.basis !== it.basis)
      L.push(`Rate: ${P(it.p).name} ₹${f0(o.rate)} ${BASIS[o.basis][0]} → ₹${f0(it.rate)} ${BASIS[it.basis][0]}`);
  }
  for (const o of a.items) if (!b.items.find((x) => x.p === o.p)) L.push(`Removed ${P(o.p).name}`);
  if ((a.remark || '') !== (b.remark || '')) L.push('Remark changed');
  return L;
};
export const nextApprovalId = () => 'A-' + String(S.seq.a++).padStart(2, '0');

/* ---------- loading schedule ---------- */
export const firstVar = (p: string, unit?: Variant['unit']) => S.variants.find((v) => v.p === p && (!unit || v.unit === unit))?.id;
/* Loose items (e.g. Maida Loose, in a tanker) are kept in tonnes, and typed and shown in quintals. */
export const tonToQtl = (t: number | string) => (t === '' ? '' : +((+t || 0) * 10).toFixed(4));
export const qtlToTon = (q: number | string) => (q === '' ? '' : +((+q || 0) / 10).toFixed(5));
/** "400 bags", or "173.72 qtl" for a loose item */
export const itemQty = (v: Variant, q: number | string) => (v.unit === 'ton' ? `${f0(tonToQtl(q))} qtl` : `${f0(q)} bags`);
/** what a truck carries: loose or bagged items; the two never go together */
export type Load = 'loose' | 'bag' | 'mixed' | '';
export const loadOf = (vs: Variant[]): Load => {
  const ton = vs.some((v) => v.unit === 'ton'), bag = vs.some((v) => v.unit === 'bag');
  return ton && bag ? 'mixed' : ton ? 'loose' : bag ? 'bag' : '';
};
/** can this item go with what is already on the truck? */
export const fitsLoad = (v: Variant, k: Load) => (k === 'loose' ? v.unit === 'ton' : k === 'bag' ? v.unit === 'bag' : true);
export const NO_MIX = "Loose and bagged items can't go on the same truck. Make a separate loading schedule and dispatch for each.";
/** the dates of the saudas in "NPF5, NPF6" */
export const saudaDates = (ids: string) => ids.split(', ').filter(Boolean).map((id) => (SD(id) ? dt(SD(id)!.date) : '—')).join(', ');
/** Products on the sauda now, and those an edit waiting for approval would add. */
export const saudaProducts = (s: Sauda) => {
  const pe = pendingEdit(s.id);
  const cur = s.items.map((i) => i.p);
  const pen = pe && pe.changes ? pe.changes.items.map((i) => i.p).filter((p) => !cur.includes(p)) : [];
  return { cur, pen };
};
export const schBags = (l: Schedule) => l.items.reduce((a, i) => a + (V(i.v).unit === 'bag' ? +i.q : 0), 0);
export const schWt = (l: Schedule) => l.items.reduce((a, i) => a + +i.q * (V(i.v).unit === 'ton' ? 10 : V(i.v).qtl), 0);
export const schWhyNoDispatch = (l: Schedule) =>
  l.status === 'Dispatched' ? 'Already dispatched' : !l.sauda ? 'Link a sauda first (open View)'
    : l.status !== 'Approved' ? `Waiting: ${l.status.toLowerCase()}` : '';

/* ---------- dispatch: the client's Excel formulas ---------- */
const linesOf = (l: Schedule): DraftLine[] =>
  l.items.map((i) => ({ v: i.v, sch: +i.q, act: +i.q, ov: i.rate === '' || i.rate == null ? '' : i.rate, sd: l.sauda, from: l.id }));
export const newDraft = (schId: string): DispatchDraft => {
  const l = S.schedules.find((x) => x.id === schId);
  const p = l ? l.party : 'C1';
  return {
    party: p, schs: l ? [l.id] : [], sauda: l ? l.sauda : '', billTo: p, shipTo: 'SAME', truck: '', date: today(), weight: '', frRate: '',
    adv: 0, bal: 0, gst: C(p).gst, tcs: 0, other: 0, wa: false, maker: lastMaker(), checker: '',
    own: !!l && l.items.some((i) => V(i.v).unit === 'ton'), svc: [], waTo: [], dp: 2,
    lines: l ? linesOf(l) : [],
  };
};
/** Add a loading schedule to the truck (its items come in, from its own sauda), or take it out with its items. */
export const toggleSchedule = (d: DispatchDraft, schId: string): DispatchDraft => {
  const l = S.schedules.find((x) => x.id === schId);
  if (!l) return d;
  if (d.schs.includes(schId)) {
    const schs = d.schs.filter((x) => x !== schId);
    const lines = d.lines.filter((x) => x.from !== schId);
    return { ...d, schs, sauda: schs.length || lines.length ? d.sauda : '', lines };
  }
  const first = !d.schs.length;
  return { ...d, schs: [...d.schs, l.id], sauda: first ? l.sauda : d.sauda, lines: [...d.lines, ...linesOf(l)],
    own: d.own || l.items.some((i) => V(i.v).unit === 'ton') };
};
export const defaultDraft = () => {
  const l = S.schedules.find((x) => x.status === 'Approved' && x.sauda);
  return l ? newDraft(l.id) : newDraft('');
};
/** The sample truck from the client's dispatch summary Excel (UK06 CB 7977): grand total 3,81,420. */
export const sampleDraft = () => {
  const d = newDraft('L-0415');
  Object.assign(d, { truck: 'UK06 CB 7977', weight: 200, frRate: 105, adv: 0, bal: 1500, maker: 'Dispatch desk', checker: 'Accounts' });
  d.date = addDays(-1);
  return d;
};

export const calc = (d: DispatchDraft) => {
  const s = SD(d.sauda), party = C(d.party);
  const ids = [...new Set([...(d.sauda ? [d.sauda] : []), ...d.lines.map((l) => lineSd(d, l))].filter(Boolean))];
  const sds = ids.map((x) => SD(x)).filter((x): x is Sauda => !!x);
  /* Freight is asked only if any sauda in the truck is FOR. */
  const exmill = sds.length > 0 && sds.every((x) => x.terms === 'Ex-Mill');
  /* Rates and freight to 2 decimals, as Tally bills them (loose: a quintal's rate). Older dispatches keep their 3 decimals. */
  const rr = (x: number, v: Variant) => (d.dp !== 2 ? r3(x) : v.unit === 'ton' && v.qtl ? r2(r2(x / v.qtl) * v.qtl) : r2(x));
  const katteOf = (qtl: number, dflt: number) => party.katte?.[String(qtl)] ?? dflt ?? 0;
  const lines = d.lines.map((l) => {
    const v = l.snap || V(l.v), sx = SD(lineSd(d, l));
    /* A sample has its own rate (₹ a bag or pack), typed in on the dispatch. */
    const si = l.smp ? undefined : sx && sx.items.find((i) => i.p === v.p);
    const base = l.ov !== '' ? +l.ov : si ? +si.rate : 0;
    const basis: BasisKey = si ? si.basis : '50kg';
    /* Katte is added after the rate is turned into the bag's weight; a bag of small packs adds it per pack. */
    const katte = l.smp ? 0 : v.packs ? katteOf(v.packQtl || 0, v.katte) * v.packs : v.unit === 'bag' ? katteOf(v.qtl, v.katte) : 0;
    const kg = kgOf(v);
    const bk = BASIS[basis]?.[1] || kg, plus = BASIS[basis]?.[2] || 0;
    const rpu = rr(l.smp ? base : (base / bk) * (kg + plus) + katte, v);
    const g = v.tax ? +d.gst : 0;
    const rg = rpu * (1 + g / 100);
    return { ...l, v, sx, si, base, basis, katte, rpu, rg: v.tax ? rr(rg, v) : null, rgRaw: v.tax ? rr(rg, v) : rpu, wt: (+l.act || 0) * v.qtl, fpb: 0, net: 0, amt: 0 };
  });
  const totWt = lines.reduce((a, l) => a + l.wt, 0);
  /* Truck weight comes from the items' total weight unless it is changed (e.g. a minimum weight for the truck). */
  const truckWt = d.weight === '' || d.weight == null ? r2(totWt) : +d.weight;
  const frTotal = exmill ? 0 : truckWt * (+d.frRate || 0);
  const toPay = exmill || d.own ? 0 : Math.max(0, frTotal - (+d.adv || 0) - (+d.bal || 0));
  const sign = -1;
  const perQ = totWt ? toPay / totWt : 0;
  for (const l of lines) {
    l.fpb = rr(perQ * l.v.qtl, l.v);
    const nr = l.rgRaw - l.fpb;
    l.net = r3(nr);
    l.amt = r2((+l.act || 0) * nr);
  }
  const svc = (d.svc || []).map((x) => ({ ...x, name: P(x.p).name, amt: +x.amt || 0 }));
  const svcT = svc.reduce((a, x) => a + x.amt, 0);
  const gross = lines.reduce((a, l) => a + (+l.act || 0) * l.rgRaw, 0) + svcT;
  const total = r2(lines.reduce((a, l) => a + l.amt, 0) + svcT);
  /* Freight to be added: some parties won't pay the driver in cash, so we pay and add it to the bill. */
  const frAdd = +(d.frAddAmt || 0);
  const pre = total + frAdd + (+d.tcs || 0) + (+d.other || 0);
  const grand = Math.round(pre);
  const bill = r2(gross + sign * toPay + frAdd);
  /* The bill as the client sends it: total, CD on the amount before freight (to the rupee), GST, freight, round off. */
  const sub = r2(lines.reduce((a, l) => a + (+l.act || 0) * l.rpu, 0));
  const gstAmt = r2(gross - svcT - sub);
  const cdPct = d.cdPct ?? +(party.cd || 0);
  const cd = cdPct ? Math.round((gross * cdPct) / 100) : 0;
  const preRec = bill - cd + (+d.tcs || 0) + (+d.other || 0);
  const receive = Math.round(preRec);
  return {
    s, sds, exmill, lines, totWt, frTotal, toPay, perQ, gross: r2(gross), bill, total, round: r2(grand - pre), grand, svc, svcT,
    cdPct, cdDays: d.cdDays ?? +(party.cdDays || 0), cd, afterCd: receive, receive, recRound: r2(receive - preRec),
    sub, gstAmt, frAdd, truckWt,
    bags: lines.reduce((a, l) => a + (l.v.unit === 'bag' ? +l.act || 0 : 0), 0),
  };
};
export type Calc = ReturnType<typeof calc>;

export { EDIT_HOURS } from '../../shared/sync';
import { EDIT_HOURS } from '../../shared/sync';
/** ms left to correct a dispatch: drafts any time, a final one for 6 hours after it is saved */
export const editLeft = (x: Dispatch) => (x.state === 'Draft' ? Infinity : x.finalAt ? x.finalAt + EDIT_HOURS * 36e5 - Date.now() : 0);

/** Save a dispatch as a draft (changes nothing) or final (deducts from the saudas, schedules become dispatched). id: update that one. */
export const saveDispatch = (d0: DispatchDraft, state: 'Draft' | 'Final' = 'Final', id?: string) => {
  /* The CD is copied from the party now, so a later change in the party master doesn't change this bill. */
  const p = C(d0.party);
  const d = { ...d0, cdPct: d0.cdPct ?? +(p.cd || 0), cdDays: d0.cdDays ?? +(p.cdDays || 0) };
  const c = calc(d);
  const was = id ? S.dispatches.find((x) => x.id === id) : undefined;
  const rec = {
    date: d.date, party: d.party, sch: d.schs.join(', '), truck: d.truck, sauda: c.sds.map((x) => x.id).join(', ') || d.sauda,
    bags: c.bags, weight: r2(c.totWt), grand: c.grand, draft: clone(d), state,
    finalAt: state === 'Final' ? was?.finalAt || Date.now() : undefined,
  };
  let nid = id || '';
  const before = was && was.state === 'Final' ? was.draft.schs : [];
  if (was) Object.assign(was, rec);
  else { nid = 'D-' + S.seq.d++; S.dispatches.push({ id: nid, ...rec, created: Date.now(), wa: [], edits: [] }); }
  if (state === 'Final') for (const sid of d.schs) { const l = S.schedules.find((x) => x.id === sid); if (l) l.status = 'Dispatched'; }
  /* a correction that took schedules off this truck gives them back */
  releaseSchedules(before.filter((s) => !d.schs.includes(s)));
  return nid;
};
/** schedules no longer in any final dispatch go back to what their sauda link and approvals say */
export const releaseSchedules = (ids: string[]) => {
  for (const sid of ids) {
    const l = S.schedules.find((x) => x.id === sid);
    if (!l || l.status !== 'Dispatched' || finals().some((d) => d.draft.schs.includes(sid))) continue;
    const st = (l.approvals || []).map((i) => S.approvals.find((x) => x.id === i)?.status);
    l.status = !l.sauda ? 'Sauda not linked' : st.includes('Rejected') ? 'Rejected' : st.every((x) => x === 'Approved' || x === 'Withdrawn') ? 'Approved' : 'Waiting for approval';
  }
};
/** what a correction changed, for the audit record */
export const dispatchDiff = (a: DispatchDraft, b: DispatchDraft) => {
  const L: string[] = [];
  const ca = calc(a), cb = calc(b);
  const ch = (k: string, x: string, y: string) => { if (x !== y) L.push(`${k}: ${x || '—'} → ${y || '—'}`); };
  ch('Party', C(a.party).name, C(b.party).name);
  ch('Bill to', C(a.billTo).name, C(b.billTo).name);
  ch('Ship to', a.shipTo === 'SAME' ? 'Same as bill to' : C(a.shipTo).name, b.shipTo === 'SAME' ? 'Same as bill to' : C(b.shipTo).name);
  ch('Sauda', ca.sds.map((s) => s.id).join(', '), cb.sds.map((s) => s.id).join(', '));
  ch('Loading schedules', a.schs.join(', '), b.schs.join(', '));
  ch('Truck', a.truck, b.truck);
  ch('Dispatch date', dt(a.date), dt(b.date));
  if (ca.bags || cb.bags) ch('Bags', f0(ca.bags), f0(cb.bags));
  ch('Weight (qtl)', f2(ca.totWt), f2(cb.totWt));
  ch('Amount to receive (₹)', f2(ca.receive), f2(cb.receive));
  return L;
};
export const waSend = (x: Dispatch, to: WaTo[]) => {
  const n = new Date();
  const at = `${dt(today())} ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
  x.wa = [...(x.wa || []), ...to.map((t) => ({ to: t, at }))];
  x.draft.wa = true;
};
/** The WhatsApp message: product-wise, payment and CD. The client's exact format will replace this. */
/** the mill's name at the top of bills and messages */
export const MILL = 'SHEEL CHAND FLOUR MILL RUDRAPUR';
/** the sender's name on a dispatch summary: typed on the dispatch, else the mill's name */
/** the sender's name: unset or empty means the mill's own name; null means left blank on purpose (no name shown) */
export const senderOf = (d: { sender?: string | null }) => (d.sender === null ? '' : (d.sender || '').trim() || MILL);
const dotDate = (s: string) => dt(s).replace(/-/g, '.');
/** The bill as the client sends it (WhatsApp text and PDF): item, kg, katta, sauda, katte, rate, total; then CD, GST, freight, round off. */
/** The name on a Tax Invoice or Bill of Supply: the variant's billing name exactly as typed, else its name.
    The dispatch summary, its sheet and the WhatsApp message show the variant's own name. */
export const billName = (v: Variant) => v.bill || v.name;
export const billRows = (c: Calc) => c.lines.filter((l) => +l.act).map((l) => ({
  item: l.v.name + (l.smp ? ' (sample)' : ''), kg: l.v.qtl, katta: +l.act, sauda: l.smp ? 0 : l.base, katte: l.katte, total: r2((+l.act || 0) * l.rpu), unit: l.v.unit,
  /** loose: quintals, and the rate a quintal */
  ...(l.v.unit === 'ton' ? { qtl: r3(l.wt), rate: r3(l.rpu / l.v.qtl) } : { qtl: 0, rate: l.rpu }),
}));
export const waText = (x: Dispatch) => {
  const d = x.draft, c = calc(d), p = C(d.billTo || d.party);
  const L = [...(senderOf(d) ? [`*${senderOf(d)}*`] : []), `*${p.name.toUpperCase()}*`, '',
    `Date: ${dotDate(d.date)} · Dispatch ${x.id}`,
    `Truck: ${d.truck || '—'}${d.driver || d.driverPh ? ` · Driver: ${[d.driver, d.driverPh].filter(Boolean).join(', ')}` : ''}`, ''];
  for (const r of billRows(c)) L.push(r.unit === 'ton' ? `${r.item} · ${f2(r.qtl)} qtl · ${r.sauda ? `sauda ${f0(r.sauda)}` : 'sample'} · rate ${f3(r.rate)} a qtl = *₹${f2(r.total)}*` : `${r.item} · ${f2(r.kg)} · ${f0(r.katta)} katta · ${r.sauda ? `sauda ${f0(r.sauda)}` : 'sample'} · katte ${f2(r.katte)} · rate ${f3(r.rate)} = *₹${f2(r.total)}*`);
  L.push('', `TOTAL: ₹${f2(c.sub)}`);
  if (c.cdPct) L.push(`CD ${c.cdPct}%: − ₹${f2(c.cd)}`);
  if (c.gstAmt) L.push(`TAX INVOICE ${d.gst}%: + ₹${f2(c.gstAmt)}`);
  if (c.toPay) L.push(`− FREIGHT: ₹${f2(c.toPay)}`);
  if (c.frAdd) L.push(`+ FREIGHT: ₹${f2(c.frAdd)}`);
  if (+d.tcs) L.push(`TCS: ₹${f2(d.tcs)}`);
  if (+d.other) L.push(`Other: ₹${f2(d.other)}`);
  L.push(`Round off: ${f2(c.recRound)}`, `*Amount to receive: ₹${f2(c.receive)}*`);
  if (c.cdPct) L.push(`(CD if paid within ${c.cdDays || '—'} days)`);
  if (p.payDays) L.push(`Payment due in ${p.payDays} days`);
  return L.join('\n');
};
/** the sauda confirmation sent on WhatsApp */
export const saudaWaText = (s: Sauda) => {
  const p = C(s.party);
  const L = [`*${MILL}*`, `*Sauda ${s.id}* · ${dotDate(s.date)}`, `Party: ${p.name}`];
  if (s.po) L.push(`Your PO no.: ${s.po}`);
  L.push(`Broker: ${B(s.broker).name || 'Direct'}`, `${TYPE[s.type]}: ${f0(s.qty)} ${unitOf(s)}${s.type === 'bags' ? ` (${bagKg(s)} kg a bag)` : ''} · ${s.terms}`, '');
  for (const i of s.items) L.push(`${P(i.p).name}: ₹${f2(i.rate)} ${BASIS[i.basis][0]}`);
  L.push('', `Lift by: ${dotDate(s.loadBy)}`);
  if (s.remark) L.push(`Remark: ${s.remark}`);
  return L.join('\n');
};

/* ---------- usage checks before delete ---------- */
export const usedV = (id: string) =>
  S.schedules.some((l) => l.items.some((i) => i.v === id)) || S.dispatches.some((d) => d.draft.lines.some((i) => i.v === id));
export const usedP = (id: string) =>
  S.saudas.some((s) => s.items.some((i) => i.p === id)) || S.variants.some((v) => v.p === id && usedV(v.id)) ||
  S.dispatches.some((d) => (d.draft.svc || []).some((x) => x.p === id)) || (S.svcBills || []).some((b) => b.lines.some((l) => l.p === id));

/** The client's Excel truck starts out dispatched yesterday (so its 6-hour edit window has closed). */
export const seedSample = () => {
  const id = saveDispatch(sampleDraft());
  const x = S.dispatches.find((y) => y.id === id)!;
  x.finalAt = Date.now() - 864e5;
  waSend(x, ['Party']);
  x.wa = x.wa!.map((w) => ({ ...w, at: dt(x.date) }));
};

/** Party choices for dropdowns: the official name, and the nickname after a dot (search matches the start of either). */
export const partyOpts = () => S.parties.map((c) => ({ v: c.id, t: c.nick ? `${c.name} · ${c.nick}` : c.name }));
/** the name used day to day in lists; bills keep the official name */
export const pName = (id?: string) => { const c = C(id); return c.nick || c.name; };
/** A sauda quantity in its own unit. Bags of another size count by weight, so a bag balance can be fractional: show it rounded, with ≈. */
export const qtyText = (s: Sauda, u: number) => {
  if (s.type !== 'bags' || Number.isInteger(r2(u))) return `${f0(u)} ${unitOf(s)}`;
  return `≈ ${f0(Math.round(u))} bags`;
};
