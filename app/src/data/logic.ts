import { S } from './store';
import { addDays, clone, dt, f0, r2, today } from '../lib/format';
import type {
  BasisKey, Broker, DispatchDraft, Party, Product, Sauda, SaudaFields, SaudaType, SchedItem, Schedule, Variant,
} from './types';

export const BASIS: Record<BasisKey, [string, number]> = {
  qtl: ['per quintal', 100], '50kg': ['per 50 kg', 50], '88kg': ['per 88 kg', 88], '89kg': ['per 89 kg', 89],
  qtl1: ['per qtl + 1 kg', 101], qtl2: ['per qtl + 2 kg', 102], bag: ['per bag', 0],
};
export const TYPE: Record<SaudaType, string> = { truck: 'By truck', ton: 'By ton', bags: 'By bags' };
/** tons per bag, an estimate until the truck is loaded */
export const BAG_EST = 0.05;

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
  s.type === 'ton' ? +q : s.type === 'truck' ? +q * perTruckT(s) : +q * BAG_EST;
export const dispOf = (s: Sauda) => S.dispatches.filter((d) => d.sauda === s.id);
export const lifted = (s: Sauda) => {
  const ds = dispOf(s);
  const t = ds.reduce((a, d) => a + d.weight / 10, 0);
  const u = s.type === 'truck' ? ds.length : s.type === 'ton' ? t : ds.reduce((a, d) => a + d.bags, 0);
  return { u, t };
};
export const bal = (s: Sauda) => {
  const l = lifted(s);
  return { u: +s.qty - l.u, t: toTons(s, s.qty) - l.t };
};
export const pendSched = (s: Sauda) => S.schedules.filter((l) => l.sauda === s.id && l.status !== 'Dispatched');
export const schQty = (s: Sauda, items: SchedItem[]) =>
  items.reduce((a, it) => {
    const v = V(it.v), q = +it.q || 0;
    return a + (s.type === 'bags' ? (v.unit === 'bag' ? q : 0) : s.type === 'ton' ? (v.unit === 'ton' ? q : (q * v.qtl) / 10) : 0);
  }, 0);
export const pendingEdit = (sid: string) =>
  S.approvals.find((a) => a.kind === 'Sauda edit' && a.sauda === sid && a.status === 'Pending');
export const pend = () => S.approvals.filter((a) => a.status === 'Pending').length;

export const saudaOverdue = (s: Sauda) => s.status === 'Open' && bal(s).u > 0 && !!s.loadBy && s.loadBy < today();
export const saudaStatusKey = (s: Sauda): string[] =>
  s.status !== 'Open' ? [s.status] : bal(s).u <= 0 ? ['Completed']
    : [pendingEdit(s.id) ? 'Edit waiting for approval' : 'Open', ...(saudaOverdue(s) ? ['Overdue'] : [])];
export const SAUDA_NOTE =
  'Bag saudas are estimated in tons at 50 kg a bag until loaded; lifted tons come from the actual loaded weight.';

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
export const blankSauda = (): SaudaFields => ({
  type: 'ton', party: '', broker: '', qty: '', truckWt: 17, truckUnit: 'ton', terms: 'Ex-Mill',
  items: [{ p: 'P1', rate: '', basis: '50kg' }], loadBy: addDays(10), remark: '',
});
export const diffSauda = (a: SaudaFields, b: SaudaFields) => {
  const L: string[] = [];
  if (a.type !== b.type) L.push(`Type: ${TYPE[a.type]} → ${TYPE[b.type]}`);
  if (+a.qty !== +b.qty) L.push(`Quantity: ${f0(a.qty)} ${unitOf(a)} → ${f0(b.qty)} ${unitOf(b)}`);
  if (b.type === 'truck' && (+a.truckWt !== +b.truckWt || a.truckUnit !== b.truckUnit))
    L.push(`Weight per truck: ${a.truckWt || '—'} ${a.truckUnit} → ${b.truckWt} ${b.truckUnit}`);
  if (a.broker !== b.broker) L.push(`Broker: ${B(a.broker).name || 'Direct'} → ${B(b.broker).name || 'Direct'}`);
  if (a.terms !== b.terms) L.push(`Terms: ${a.terms} → ${b.terms}`);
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
export const firstVar = (p: string) => S.variants.find((v) => v.p === p)?.id;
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
export const newDraft = (schId: string): DispatchDraft => {
  const l = S.schedules.find((x) => x.id === schId);
  const p = l ? l.party : 'C1';
  return {
    party: p, sch: l ? l.id : '', sauda: l ? l.sauda : '', billTo: p, shipTo: 'SAME', truck: '', date: today(), weight: '', frRate: '',
    adv: 0, bal: 0, gst: C(p).gst, tcs: 0, other: 0, wa: false, tally: false, maker: '', checker: '',
    own: !!l && l.items.some((i) => V(i.v).unit === 'ton'), svc: [],
    lines: l ? l.items.map((i) => ({ v: i.v, sch: +i.q, act: +i.q, ov: i.rate === '' || i.rate == null ? '' : i.rate })) : [],
  };
};
export const defaultDraft = () => {
  const l = S.schedules.find((x) => x.status === 'Approved' && x.sauda);
  return l ? newDraft(l.id) : newDraft('');
};
/** The sample truck from the client's sheet (CT 2206), to check the formulas against. */
export const sampleDraft = () => {
  const d = newDraft('L-0412');
  Object.assign(d, { truck: 'UP14 CT 2206', weight: 170, frRate: 95, adv: 0, bal: 1500, maker: 'Dispatch desk', checker: 'Accounts', wa: true, tally: true });
  d.date = addDays(-1);
  d.lines.find((x) => x.v === 'V1')!.act = 172;
  d.lines.find((x) => x.v === 'V2')!.ov = 1611;
  return d;
};

export const calc = (d: DispatchDraft) => {
  const s = SD(d.sauda), party = C(d.party), exmill = !!s && s.terms === 'Ex-Mill';
  const lines = d.lines.map((l) => {
    const v = V(l.v);
    const si = s && s.items.find((i) => i.p === v.p);
    const base = l.ov !== '' ? +l.ov : si ? +si.rate : 0;
    const basis: BasisKey = si ? si.basis : '50kg';
    const katte = v.unit === 'bag' ? party.katte?.[String(v.qtl)] ?? v.katte ?? 0 : 0;
    const kg = v.qtl * 100;
    const bk = BASIS[basis][1] || kg;
    const rpu = r2(((base + katte) / bk) * kg);
    const g = v.tax ? +d.gst : 0;
    const rg = rpu * (1 + g / 100);
    return { ...l, v, si, base, basis, katte, rpu, rg: v.tax ? r2(rg) : null, rgRaw: v.tax ? rg : rpu, wt: (+l.act || 0) * v.qtl, fpb: 0, net: 0, amt: 0 };
  });
  const totWt = lines.reduce((a, l) => a + l.wt, 0);
  const frTotal = exmill ? 0 : (+d.weight || 0) * (+d.frRate || 0);
  const toPay = exmill || d.own ? 0 : Math.max(0, frTotal - (+d.adv || 0) - (+d.bal || 0));
  const perQ = totWt ? toPay / totWt : 0;
  for (const l of lines) {
    l.fpb = r2(perQ * l.v.qtl);
    const nr = l.rgRaw - l.fpb;
    l.net = r2(nr);
    l.amt = r2((+l.act || 0) * nr);
  }
  const svc = (d.svc || []).map((x) => ({ ...x, name: P(x.p).name, amt: +x.amt || 0 }));
  const svcT = svc.reduce((a, x) => a + x.amt, 0);
  const gross = lines.reduce((a, l) => a + (+l.act || 0) * l.rgRaw, 0) + svcT;
  const total = r2(lines.reduce((a, l) => a + l.amt, 0) + svcT);
  const pre = total + (+d.tcs || 0) + (+d.other || 0);
  const grand = Math.round(pre);
  return {
    s, exmill, lines, totWt, frTotal, toPay, perQ, gross: r2(gross), bill: r2(gross - toPay), total, round: r2(grand - pre), grand, svc, svcT,
    bags: lines.reduce((a, l) => a + (l.v.unit === 'bag' ? +l.act || 0 : 0), 0),
  };
};
export type Calc = ReturnType<typeof calc>;

export const saveDispatch = (d: DispatchDraft) => {
  const c = calc(d);
  const id = 'D-' + S.seq.d++;
  S.dispatches.push({ id, date: d.date, party: d.party, sch: d.sch, truck: d.truck, sauda: d.sauda, bags: c.bags, weight: r2(c.totWt), grand: c.grand, draft: clone(d) });
  const l = S.schedules.find((x) => x.id === d.sch);
  if (l) l.status = 'Dispatched';
  return id;
};

/* ---------- usage checks before delete ---------- */
export const usedV = (id: string) =>
  S.schedules.some((l) => l.items.some((i) => i.v === id)) || S.dispatches.some((d) => d.draft.lines.some((i) => i.v === id));
export const usedP = (id: string) =>
  S.saudas.some((s) => s.items.some((i) => i.p === id)) || S.variants.some((v) => v.p === id && usedV(v.id)) ||
  S.dispatches.some((d) => (d.draft.svc || []).some((x) => x.p === id));
