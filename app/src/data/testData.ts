import { addDays, today } from '../lib/format';
import { bal, newDraft, overLift, pendSched, saveDispatch, schQty, seedSample, waSend, ALL_LOC, rateId } from './logic';
import { seed } from './seed';
import { commit, empty, replaceState, S } from './store';
import type { Sauda, Schedule } from './types';

/*
 * Test data for the team: the sample masters plus a month of saudas, loading schedules, dispatches
 * (final and draft), service bills and an approval, so every page has something to try.
 * It replaces everything in the database; logins (Users) are kept, they are not part of the data.
 */

/* the same numbers every time, so the team sees the same data */
let r = 7;
const rnd = () => { r = (r * 16807) % 2147483647; return (r - 1) / 2147483646; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

/* 49 kg bag of each product, and Maida Loose (tons) */
const BAG: Record<string, string> = { P1: 'V1', P2: 'V4', P3: 'V5', P4: 'V6', P5: 'V9', P6: 'V10', P7: 'V22', P8: 'V12' };
const MAKERS = ['Sales desk', 'Office', 'Rao ji', 'Sagar ji'];
const DISP = ['Dispatch desk', 'Gate office'];
const DRIVERS = ['Ramesh', 'Suresh Kumar', 'Mohan Singh', 'Pappu Yadav', 'Rakesh', 'Vinod'];
const truckNo = () => `${pick(['UK07', 'UK06', 'UP14', 'UP12', 'DL1L', 'HR55'])} ${pick(['CA', 'CB', 'AT', 'GH', 'TB'])} ${between(1000, 9899)}`;

type Kind = 'bags' | 'ton' | 'truck';
function addSauda(kind: Kind, party: string, daysAgo: number, status: Sauda['status'] = 'Open'): Sauda {
  const broker = rnd() < 0.6 ? pick(['B1', 'B2']) : '';
  const base = { id: 'S-' + S.seq.s++, by: pick(MAKERS), date: addDays(-daysAgo), party, broker, terms: pick(['FOR', 'FOR', 'Ex-Mill']), status,
    loadBy: addDays(-daysAgo + between(10, 20)), remark: rnd() < 0.3 ? 'Rates fixed till loading date.' : '', history: [], truckUnit: 'ton' as const, truckWt: '' as const };
  let s: Sauda;
  if (kind === 'bags') {
    const ps = [...new Set([pick(['P1', 'P2', 'P3']), pick(['P5', 'P6', 'P7']), pick(['P1', 'P4'])])];
    s = { ...base, type: 'bags', qty: between(6, 14) * 100, bagKg: 50, items: ps.map((p) => ({ p, rate: between(1540, 1720), basis: '50kg' as const })) } as Sauda;
  } else if (kind === 'ton') {
    s = { ...base, type: 'ton', qty: between(15, 40), items: [{ p: 'P4', rate: between(3050, 3200), basis: 'qtl' as const }, { p: 'P8', rate: between(2100, 2200), basis: 'qtl1' as const }] } as Sauda;
  } else {
    s = { ...base, type: 'truck', qty: between(3, 6), truckWt: 17, items: [{ p: 'P1', rate: between(2900, 3000), basis: '88kg' as const }, { p: 'P4', rate: between(3100, 3200), basis: 'qtl' as const }] } as Sauda;
  }
  S.saudas.push(s);
  return s;
}

/* a schedule that fits what is left on the sauda (as the app would require); null when nothing is left */
function addSchedule(s: Sauda, daysAgo: number): Schedule | null {
  let items = s.type === 'ton'
    ? [{ v: 'V8', q: between(8, 12) }]
    : s.items.filter((i) => BAG[i.p]).slice(0, 3).map((i) => ({ v: BAG[i.p], q: between(6, 14) * 10 }));
  if (s.type !== 'truck') {
    const left = bal(s).u - pendSched(s).reduce((a, l) => a + schQty(s, l.items), 0), want = schQty(s, items);
    if (want > left) {
      const k = left / want, step = s.type === 'ton' ? 1 : 10;
      items = items.map((it) => ({ ...it, q: Math.floor((it.q * k) / step) * step })).filter((it) => it.q > 0);
    }
    if (!items.length) return null;
  }
  const l: Schedule = { id: 'L-' + String(S.seq.l++).padStart(4, '0'), party: s.party, sauda: s.id, broker: s.broker, date: addDays(-daysAgo),
    instr: rnd() < 0.3 ? 'Call the party before the truck leaves.' : '', status: 'Approved', approvals: [], items };
  S.schedules.push(l);
  return l;
}

function dispatch(l: Schedule | null, state: 'Final' | 'Draft', daysAgo: number, wa = true) {
  if (!l) return;
  const d = newDraft(l.id);
  Object.assign(d, { truck: truckNo(), date: addDays(-daysAgo), maker: pick(DISP), checker: rnd() < 0.5 ? 'Office' : '',
    driver: pick(DRIVERS), driverPh: '98000000' + between(10, 99), frRate: between(18, 35), adv: between(0, 4) * 1000 });
  if (state === 'Final' && overLift(d)) return; // the app would refuse it too
  const id = saveDispatch(d, state);
  const x = S.dispatches.find((y) => y.id === id)!;
  /* made on its dispatch date, a little before it was made final */
  x.created = Date.now() - daysAgo * 864e5 - 2 * 3600e3;
  if (state === 'Final') {
    /* older trucks are past the correction window; today's are still open */
    x.finalAt = Date.now() - daysAgo * 864e5 - 3600e3;
    if (wa) waSend(x, daysAgo > 3 ? ['Party', 'Admin group'] : ['Party']);
  }
}

export function loadTestData() {
  r = 7;
  replaceState(seed());
  seedSample();
  const parties = S.parties.map((c) => c.id);
  const plan: [Kind, number][] = [
    ['bags', 28], ['truck', 26], ['bags', 24], ['ton', 21], ['bags', 18], ['bags', 15], ['truck', 13],
    ['bags', 11], ['ton', 9], ['bags', 7], ['bags', 5], ['truck', 4], ['bags', 2], ['ton', 1],
  ];
  plan.forEach(([kind, ago], i) => {
    const s = addSauda(kind, parties[(i * 3) % parties.length], ago, i === 0 ? 'Closed' : i === 3 ? 'Cancelled' : 'Open');
    if (s.status === 'Cancelled') return;
    /* each sauda: one or two trucks already gone, then one loading today or tomorrow */
    const gone = Math.min(ago > 10 ? 2 : 1, Math.max(1, Math.floor(ago / 4)));
    for (let k = 0; k < gone; k++) {
      const at = Math.max(0, ago - 2 - k * 4);
      dispatch(addSchedule(s, at), 'Final', at);
    }
    if (s.status === 'Open') {
      const next = addSchedule(s, -(i % 2));
      if (i % 5 === 2) dispatch(next, 'Draft', 0);
    }
  });
  /* a phone order still waiting for its sauda */
  S.schedules.push({ id: 'L-' + String(S.seq.l++).padStart(4, '0'), party: 'C12', sauda: '', broker: '', date: addDays(1),
    instr: 'Phone order; sauda to be linked.', status: 'Sauda not linked', approvals: [], items: [{ v: 'V1', q: 120 }, { v: 'V9', q: 40 }] });
  /* grinding bills */
  for (const [party, q, ago] of [['C2', 120, 12], ['C14', 80, 6], ['C1', 200, 1]] as [string, number, number][]) {
    S.svcBills.push({ id: 'SV-' + String(S.seq.sv++).padStart(3, '0'), date: addDays(-ago), party, remark: ago > 5 ? '' : 'Own wheat, grinding only',
      lines: [{ p: 'P9', q, rate: 50, name: 'Grinding', g: 5 }] });
  }
  /* Rate Card: a week of rates for all locations, and a dearer rate for Dehradun */
  const base: [string, number][] = [['P1', 1540], ['P2', 1480], ['P3', 1600], ['P4', 1720], ['P10', 1780], ['P5', 1650], ['P6', 1680], ['P7', 1500], ['P8', 900]];
  for (const ago of [7, 3, 0]) for (const [p, r] of base) {
    const date = addDays(-ago), rate = r + (ago === 7 ? -20 : ago === 3 ? 0 : 15);
    S.rates.push({ id: rateId(date, ALL_LOC, p), date, loc: ALL_LOC, p, rate, basis: '50kg', by: 'Sagar', at: Date.now() - ago * 864e5 });
  }
  for (const [p, r] of base.slice(0, 4)) S.rates.push({ id: rateId(addDays(-1), 'Dehradun', p), date: addDays(-1), loc: 'Dehradun', p, rate: r + 40, basis: '50kg', by: 'Sagar', at: Date.now() - 864e5 });
  commit();
  return { saudas: S.saudas.length, schedules: S.schedules.length, dispatches: S.dispatches.length, today: today() };
}

/** Everything gone, ready for the real masters (logins stay). */
export function clearAllData() {
  replaceState({ ...empty(), cats: ['Services'] });
}
