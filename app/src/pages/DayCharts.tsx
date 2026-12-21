import { useState, type ReactElement } from 'react';
import { S, useStore } from '../data/store';
import { BASIS, C, P, qtyText, V } from '../data/logic';
import type { BasisKey, Variant } from '../data/types';
import { dt, f0, f2, today } from '../lib/format';
import { Icon, PageHead } from '../ui/kit';

/* Day charts: for a chosen date, the day's saudas, loading schedules or dispatches in the mill's paper layout:
   one line a party, a column group a product, a column a bag size (Ton, 50 KG, 49 KG …). Printable on one landscape sheet. */
type Kind = 'sauda' | 'schedule' | 'dispatch';
const KINDS: [Kind, string][] = [['sauda', 'Day-wise sauda'], ['schedule', 'Loading schedule'], ['dispatch', 'Day-wise dispatch']];

/** a column: a product and a size; the key of a size is its kg (or 'ton' for loose) */
interface Col { p: string; k: string; label: string; ord: number }
const sizeOf = (v: Variant): Pick<Col, 'k' | 'label' | 'ord'> => {
  if (v.unit === 'ton') return { k: 'ton', label: 'Ton', ord: 1e6 };
  const kg = Math.round(v.qtl * 1000) / 10;
  return { k: String(kg), label: `${kg} KG`, ord: kg };
};
/* the paper sheet's order: Maida, Suji, Rawa, Mill Atta, Mota Chokar, Fine Chokar, Chakki Atta, Daliya; any other product after its nearest kind, then the rest in the master's order */
const SHEET = [/maida|mpm/i, /suji|sooji/i, /rawa/i, /mill atta/i, /tandoori/i, /^(?!.*(fine|superfine)).*chokar/i, /chokar/i, /chakki/i, /dal(i|l)?ya|dalia/i];
const rank = (name: string) => { const i = SHEET.findIndex((re) => re.test(name)); return i < 0 ? SHEET.length : i; };
const prodOrder = () => S.products.filter((p) => p.cat !== 'Services').map((p, i) => ({ p, i })).sort((a, b) => rank(a.p.name) - rank(b.p.name) || a.i - b.i).map((x) => x.p);
/** every size column of every product (for the full blank sheet) */
const allCols = (): Col[] => {
  const m = new Map<string, Col>();
  for (const v of S.variants) {
    if (P(v.p).cat === 'Services') continue;
    const s = sizeOf(v);
    m.set(v.p + '|' + s.k, { p: v.p, ...s });
  }
  return [...m.values()];
};
const sortCols = (cols: Col[]) => {
  const po = new Map(prodOrder().map((p, i) => [p.id, i]));
  return cols.sort((a, b) => (po.get(a.p) ?? 99) - (po.get(b.p) ?? 99) || b.ord - a.ord);
};

interface Row { party: string; refs: string[]; q: Map<string, number> }
/** bags by party for schedules or dispatches on the date */
const bagRows = (kind: 'schedule' | 'dispatch', date: string) => {
  const rows = new Map<string, Row>();
  const add = (party: string, ref: string, v: Variant, q: number) => {
    if (!q || P(v.p).cat === 'Services') return;
    const r: Row = rows.get(party) || { party, refs: [], q: new Map<string, number>() };
    if (!r.refs.includes(ref)) r.refs.push(ref);
    const key = v.p + '|' + sizeOf(v).k;
    r.q.set(key, (r.q.get(key) || 0) + q);
    rows.set(party, r);
  };
  if (kind === 'schedule') {
    for (const l of S.schedules) if (l.date === date && l.status !== 'Rejected') for (const i of l.items) add(l.party, l.id, V(i.v), +i.q || 0);
  } else {
    for (const x of S.dispatches) if (x.date === date && x.state !== 'Draft' && x.state !== 'Cancelled')
      for (const l of x.draft.lines) if (!l.smp) add(x.party, x.id, l.snap || V(l.v), +l.act || 0);
  }
  return [...rows.values()].sort((a, b) => C(a.party).name.localeCompare(C(b.party).name));
};

export default function DayCharts() {
  useStore();
  const [kind, setKind] = useState<Kind>('dispatch');
  const [date, setDate] = useState(today());
  const [all, setAll] = useState(false);

  const print = () => {
    document.body.classList.add('print-chart');
    const done = () => { document.body.classList.remove('print-chart'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1500);
  };

  let head: ReactElement, body: ReactElement[], foot: ReactElement | null = null, count = 0;
  if (kind === 'sauda') {
    /* saudas booked that day: the sauda's quantity, and each product's rate under its basis */
    const sds = S.saudas.filter((s) => s.date === date && s.status !== 'Cancelled').sort((a, b) => a.id.localeCompare(b.id));
    count = sds.length;
    const m = new Map<string, Col>();
    const basisOrd = Object.keys(BASIS);
    const mk = (p: string, b: BasisKey): Col => ({ p, k: b, label: BASIS[b][0].replace('per ', '').replace('quintal', 'Qtl').toUpperCase(), ord: -basisOrd.indexOf(b) });
    if (all) for (const p of prodOrder()) for (const b of new Set(S.saudas.flatMap((s) => s.items.filter((i) => i.p === p.id).map((i) => i.basis)))) m.set(p.id + '|' + b, mk(p.id, b));
    for (const s of sds) for (const i of s.items) m.set(i.p + '|' + i.basis, mk(i.p, i.basis));
    const cols = sortCols([...m.values()]);
    head = <Head cols={cols} pre={['S.No.', 'Party Name', 'Sauda', 'Quantity']} post={['Booked by']} what="Rate (₹)" />;
    body = sds.map((s, n) => (
      <tr key={s.id}><td>{n + 1}</td><td className="dc-party">{C(s.party).name}</td><td>{s.id}</td><td>{qtyText(s, +s.qty || 0)}</td>
        {cols.map((c) => { const it = s.items.find((i) => i.p === c.p && i.basis === c.k); return <td key={c.p + c.k} className="n">{it ? f2(+it.rate || 0) : ''}</td>; })}
        <td>{s.by || ''}</td></tr>
    ));
  } else {
    const rows = bagRows(kind, date);
    count = rows.length;
    const m = new Map<string, Col>();
    if (all) for (const c of allCols()) m.set(c.p + '|' + c.k, c);
    for (const r of rows) for (const key of r.q.keys()) if (!m.has(key)) {
      const [p, k] = key.split('|');
      const v = S.variants.find((x) => x.p === p && sizeOf(x).k === k);
      if (v) m.set(key, { p, ...sizeOf(v) });
    }
    const cols = sortCols([...m.values()]);
    const tot = (key: string) => rows.reduce((a, r) => a + (r.q.get(key) || 0), 0);
    const bags = (r: Row) => [...r.q.entries()].filter(([k]) => !k.endsWith('|ton')).reduce((a, [, q]) => a + q, 0);
    const wt = (r: Row) => [...r.q.entries()].reduce((a, [k, q]) => { const [p, s] = k.split('|'); return a + (s === 'ton' ? q * 10 : q * (+s / 100)); void p; }, 0);
    head = <Head cols={cols} pre={['S.No.', 'Party Name', kind === 'schedule' ? 'Schedule' : 'Dispatch']} post={['Total bags', 'Weight (qtl)']} what={kind === 'schedule' ? 'Bags to load' : 'Bags loaded'} />;
    body = rows.map((r, n) => (
      <tr key={r.party}><td>{n + 1}</td><td className="dc-party">{C(r.party).name}</td><td>{r.refs.join(', ')}</td>
        {cols.map((c) => { const q = r.q.get(c.p + '|' + c.k); return <td key={c.p + c.k} className="n">{q ? (c.k === 'ton' ? f2(q) : f0(q)) : ''}</td>; })}
        <td className="n"><b>{f0(bags(r))}</b></td><td className="n">{f2(wt(r))}</td></tr>
    ));
    foot = rows.length ? (
      <tr className="dc-tot"><td></td><td><b>Total</b></td><td></td>
        {cols.map((c) => { const q = tot(c.p + '|' + c.k); return <td key={c.p + c.k} className="n"><b>{q ? (c.k === 'ton' ? f2(q) : f0(q)) : ''}</b></td>; })}
        <td className="n"><b>{f0(rows.reduce((a, r) => a + bags(r), 0))}</b></td><td className="n"><b>{f2(rows.reduce((a, r) => a + wt(r), 0))}</b></td></tr>
    ) : null;
  }
  const title = KINDS.find(([k]) => k === kind)![1];
  const blank = !count;

  return (
    <>
      <PageHead title="Day charts" lead="The day's saudas, loading schedules or dispatches in the mill's sheet layout: a line a party, a column a product and bag size.">
        <button onClick={print}><Icon n="print" />Print chart</button>
      </PageHead>
      <div className="card noprint">
        <div className="row" style={{ alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div className="tabs radio" role="radiogroup" aria-label="Chart" style={{ margin: 0 }}>
            {KINDS.map(([k, t]) => <label key={k}><input type="radio" name="dc-kind" checked={kind === k} onChange={() => setKind(k)} />{t}</label>)}
          </div>
          <label style={{ maxWidth: 180 }}>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} /></label>
          <label className="chk"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show every size (full sheet)</label>
        </div>
      </div>
      <div className="card daychart">
        <div className="dc-top"><h3>{title}</h3><b>Date: {dt(date)}</b></div>
        {blank && !all ? <p className="note">No {kind === 'sauda' ? 'saudas booked' : kind === 'schedule' ? 'loading schedules' : 'final dispatches'} on {dt(date)}. Tick “Show every size” for a blank sheet to fill by hand.</p> : null}
        <div className="scroll">
          <table className="dc">
            <thead>{head}</thead>
            <tbody>{body}{blank && all ? Array.from({ length: 12 }, (_, i) => <tr key={'b' + i} className="dc-blank"><td>{i + 1}</td><td colSpan={999}>&nbsp;</td></tr>) : null}{foot}</tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/** two header rows: product names over their size columns */
function Head({ cols, pre, post, what }: { cols: Col[]; pre: string[]; post: string[]; what: string }) {
  const groups: { p: string; n: number }[] = [];
  for (const c of cols) { const g = groups[groups.length - 1]; if (g && g.p === c.p) g.n++; else groups.push({ p: c.p, n: 1 }); }
  return (
    <>
      <tr>{pre.map((t) => <th key={t} rowSpan={2}>{t}</th>)}
        {groups.map((g) => <th key={g.p} colSpan={g.n} className="dc-grp">{P(g.p).name}</th>)}
        {post.map((t) => <th key={t} rowSpan={2} className="n">{t}</th>)}</tr>
      <tr>{cols.map((c) => <th key={c.p + c.k} className="n dc-size" title={what}>{c.label}</th>)}</tr>
    </>
  );
}
