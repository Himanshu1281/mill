import { S } from './store';
import { addDays, clone, dt, f0, f2, r2, today } from '../lib/format';
import type {
  BasisKey, Broker, Dispatch, DispatchDraft, DraftLine, Party, Product, Sauda, SaudaFields, SaudaType, SchedItem, Schedule, Variant, WaTo,
} from './types';

export const BASIS: Record<BasisKey, [string, number]> = {
  qtl: ['per quintal', 100], '50kg': ['per 50 kg', 50], '49kg': ['per 49 kg', 49], '48kg': ['per 48 kg', 48], '45kg': ['per 45 kg', 45],
  '44kg': ['per 44 kg', 44], '88kg': ['per 88 kg', 88], '89kg': ['per 89 kg', 89], qtl1: ['per qtl + 1 kg', 101], qtl2: ['per qtl + 2 kg', 102],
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
export const finals = () => S.dispatches.filter((d) => d.state !== 'Draft');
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
/** sample bags/packs already sent on final dispatches, by variant */
export const samplesSent = (s: Sauda) => {
  const m: Record<string, number> = {};
  for (const d of dispOf(s)) for (const l of d.draft.lines) if (l.smp && lineSd(d.draft, l) === s.id) m[l.v] = (m[l.v] || 0) + (+l.act || 0);
  return m;
};
export const pendSched = (s: Sauda) => S.schedules.filter((l) => l.sauda === s.id && l.status !== 'Dispatched');
export const schQty = (s: Sauda, items: SchedItem[]) =>
  items.reduce((a, it) => {
    const v = V(it.v), q = it.smp ? 0 : +it.q || 0;
    return a + (s.type === 'bags' ? (q * kgOf(v)) / bagKg(s) : s.type === 'ton' ? (q * kgOf(v)) / 1000 : 0);
  }, 0);
export const pendingNew = (sid: string) =>
  S.approvals.find((a) => a.kind === 'New sauda' && a.sauda === sid && a.status === 'Pending');
export const pendingEdit = (sid: string) =>
  S.approvals.find((a) => a.kind === 'Sauda edit' && a.sauda === sid && a.status === 'Pending');
/** a product or variant edit waiting for approval */
export const pendingMaster = (id: string) =>
  S.approvals.find((a) => (a.kind === 'Product edit' || a.kind === 'Variant edit') && a.master?.id === id && a.status === 'Pending');
export const pend = () => S.approvals.filter((a) => a.status === 'Pending').length;

export const saudaOverdue = (s: Sauda) => s.status === 'Open' && bal(s).u > 0 && !!s.loadBy && s.loadBy < today();
export const saudaStatusKey = (s: Sauda): string[] =>
  s.status !== 'Open' ? [s.status] : bal(s).u <= 0 ? ['Completed']
    : [pendingEdit(s.id) ? 'Edit waiting for approval' : 'Open', ...(saudaOverdue(s) ? ['Overdue'] : []),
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
export const blankSauda = (): SaudaFields => ({
  type: 'ton', party: '', broker: '', qty: '', truckWt: 17, truckUnit: 'ton', terms: 'Ex-Mill',
  items: [{ p: 'P1', rate: '', basis: '50kg' }], loadBy: addDays(10), remark: '', bagKg: 50,
});
export const diffSauda = (a: SaudaFields, b: SaudaFields) => {
  const L: string[] = [];
  if (a.type !== b.type) L.push(`Type: ${TYPE[a.type]} → ${TYPE[b.type]}`);
  if (+a.qty !== +b.qty) L.push(`Quantity: ${f0(a.qty)} ${unitOf(a)} → ${f0(b.qty)} ${unitOf(b)}`);
  if (b.type === 'bags' && bagKg(a) !== bagKg(b)) L.push(`Weight of one bag: ${bagKg(a)} kg → ${bagKg(b)} kg`);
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
  const sm = (x: SaudaFields) => x.samples || [];
  for (const it of sm(b)) {
    const o = sm(a).find((x) => x.v === it.v);
    if (!o) L.push(`Added sample ${V(it.v).name}: ${f0(it.q)} at ₹${f0(it.rate)}`);
    else if (+o.q !== +it.q || +o.rate !== +it.rate) L.push(`Sample ${V(it.v).name}: ${f0(o.q)} at ₹${f0(o.rate)} → ${f0(it.q)} at ₹${f0(it.rate)}`);
  }
  for (const o of sm(a)) if (!sm(b).find((x) => x.v === o.v)) L.push(`Removed sample ${V(o.v).name}`);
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
const linesOf = (l: Schedule): DraftLine[] =>
  l.items.map((i) => ({ v: i.v, sch: +i.q, act: +i.q, ov: i.rate === '' || i.rate == null ? '' : i.rate, sd: l.sauda, from: l.id, ...(i.smp ? { smp: true } : {}) }));
export const newDraft = (schId: string): DispatchDraft => {
  const l = S.schedules.find((x) => x.id === schId);
  const p = l ? l.party : 'C1';
  return {
    party: p, schs: l ? [l.id] : [], sauda: l ? l.sauda : '', billTo: p, shipTo: 'SAME', truck: '', date: today(), weight: '', frRate: '',
    adv: 0, bal: 0, gst: C(p).gst, tcs: 0, other: 0, wa: false, tally: false, maker: '', checker: '',
    own: !!l && l.items.some((i) => V(i.v).unit === 'ton'), svc: [], waTo: [],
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
  Object.assign(d, { truck: 'UK06 CB 7977', weight: 200, frRate: 105, adv: 0, bal: 1500, maker: 'Dispatch desk', checker: 'Accounts', tally: true });
  d.date = addDays(-1);
  return d;
};

export const calc = (d: DispatchDraft) => {
  const s = SD(d.sauda), party = C(d.party);
  const ids = [...new Set([...(d.sauda ? [d.sauda] : []), ...d.lines.map((l) => lineSd(d, l))].filter(Boolean))];
  const sds = ids.map((x) => SD(x)).filter((x): x is Sauda => !!x);
  /* Freight is asked only if any sauda in the truck is FOR. */
  const exmill = sds.length > 0 && sds.every((x) => x.terms === 'Ex-Mill');
  const katteOf = (qtl: number, dflt: number) => party.katte?.[String(qtl)] ?? dflt ?? 0;
  const lines = d.lines.map((l) => {
    const v = l.snap || V(l.v), sx = SD(lineSd(d, l));
    /* A sample takes its own rate (₹ a bag or pack) from the sauda's sample list. */
    const smp = l.smp ? sx?.samples?.find((x) => x.v === l.v) : undefined;
    const si = l.smp ? undefined : sx && sx.items.find((i) => i.p === v.p);
    const base = l.ov !== '' ? +l.ov : smp ? +smp.rate : si ? +si.rate : 0;
    const basis: BasisKey = si ? si.basis : '50kg';
    /* Katte is added after the rate is turned into the bag's weight; a bag of small packs adds it per pack. */
    const katte = l.smp ? 0 : v.packs ? katteOf(v.packQtl || 0, v.katte) * v.packs : v.unit === 'bag' ? katteOf(v.qtl, v.katte) : 0;
    const kg = kgOf(v);
    const bk = BASIS[basis]?.[1] || kg;
    const rpu = l.smp ? r2(base) : r2(r2((base / bk) * kg) + katte);
    const g = v.tax ? +d.gst : 0;
    const rg = rpu * (1 + g / 100);
    return { ...l, v, sx, si, smpOf: smp, base, basis, katte, rpu, rg: v.tax ? r2(rg) : null, rgRaw: v.tax ? rg : rpu, wt: (+l.act || 0) * v.qtl, fpb: 0, net: 0, amt: 0 };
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
  const bill = r2(gross - toPay);
  /* Cash discount from the party master, if paid within the CD days. Shown, not deducted; the exact CD formula comes from the client. */
  const cdPct = d.cdPct ?? +(party.cd || 0);
  const cd = cdPct ? r2((bill * cdPct) / 100) : 0;
  return {
    s, sds, exmill, lines, totWt, frTotal, toPay, perQ, gross: r2(gross), bill, total, round: r2(grand - pre), grand, svc, svcT,
    cdPct, cdDays: d.cdDays ?? +(party.cdDays || 0), cd, afterCd: r2(bill - cd),
    bags: lines.reduce((a, l) => a + (l.v.unit === 'bag' ? +l.act || 0 : 0), 0),
  };
};
export type Calc = ReturnType<typeof calc>;

export const EDIT_HOURS = 6;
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
  if (was) Object.assign(was, rec);
  else { nid = 'D-' + S.seq.d++; S.dispatches.push({ id: nid, ...rec, wa: [], edits: [] }); }
  if (state === 'Final') for (const sid of d.schs) { const l = S.schedules.find((x) => x.id === sid); if (l) l.status = 'Dispatched'; }
  return nid;
};
export const waSend = (x: Dispatch, to: WaTo[]) => {
  const n = new Date();
  const at = `${dt(today())} ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
  x.wa = [...(x.wa || []), ...to.map((t) => ({ to: t, at }))];
  x.draft.wa = true;
};
/** The WhatsApp message: product-wise, payment and CD. The client's exact format will replace this. */
export const waText = (x: Dispatch) => {
  const d = x.draft, c = calc(d), p = C(d.party);
  const L = [`*Dispatch ${x.id}* · ${dt(d.date)}`, `Party: ${p.name}`, `Truck: ${d.truck} · Sauda ${x.sauda}`, ''];
  for (const l of c.lines) if (+l.act) L.push(`${l.v.name}${l.smp ? ' (sample)' : ''}: ${f0(l.act)} ${l.v.unit === 'ton' ? 't' : 'bags'} × ₹${f2(l.net)} = ₹${f2(l.amt)}`);
  L.push('', `Total weight: ${f2(c.totWt)} qtl`, `Bill amount: ₹${f2(c.bill)}`);
  if (c.toPay) L.push(`Freight to pay (trucker): ₹${f2(c.toPay)}`);
  L.push(`Grand total: ₹${f2(c.grand)}`);
  if (c.cdPct) L.push(`CD ${c.cdPct}% if paid within ${c.cdDays || '—'} days: ₹${f2(c.cd)} (pay ₹${f2(c.afterCd)})`);
  if (p.payDays) L.push(`Payment due in ${p.payDays} days`);
  return L.join('\n');
};

/* ---------- usage checks before delete ---------- */
export const usedV = (id: string) =>
  S.schedules.some((l) => l.items.some((i) => i.v === id)) || S.dispatches.some((d) => d.draft.lines.some((i) => i.v === id));
export const usedP = (id: string) =>
  S.saudas.some((s) => s.items.some((i) => i.p === id)) || S.variants.some((v) => v.p === id && usedV(v.id)) ||
  S.dispatches.some((d) => (d.draft.svc || []).some((x) => x.p === id));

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
