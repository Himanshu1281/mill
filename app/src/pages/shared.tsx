import type { ReactNode } from 'react';
import { S } from '../data/store';
import { B, BASIS, bagKg, bal, C, P, partyPan, partyState, pendingClose, pendingEdit, saudaOverdue, toTons, TYPE, unitOf, lifted } from '../data/logic';
import type { Sauda, Schedule } from '../data/types';
import { dt, f0, f2 } from '../lib/format';
import { DL, openDialog, Tag } from '../ui/kit';
import { Paged } from '../ui/ListPage';


export const saudaStatus = (s: Sauda) => {
  const b = bal(s);
  const main = s.status !== 'Open' ? <Tag t={s.status} c="m" /> : b.u <= 0 ? <Tag t="Completed" c="o" />
    : pendingClose(s.id) ? <Tag t={pendingClose(s.id)!.close === 'Cancelled' ? 'Cancel waiting for approval' : 'Close waiting for approval'} c="a" />
      : pendingEdit(s.id) ? <Tag t="Edit waiting for approval" c="a" /> : <Tag t="Open" c="o" />;
  /* a new sauda not yet approved: work goes on, but it stays marked until reviewed */
  const ap = s.approved === false ? <Tag t="Not approved yet" c="a" /> : s.approved === 'rejected' ? <Tag t="Approval rejected" c="w" /> : null;
  return ap ? <>{main} {ap}</> : main;
};
export const schStatus = (l: Schedule) => (
  <Tag t={l.status} c={l.status === 'Approved' || l.status === 'Dispatched' ? 'o' : l.status === 'Rejected' ? 'w' : 'a'} />
);
export const approx = (_s: Sauda) => '';
/** balance in tons; when more was lifted than booked (up to 5% is allowed) it says by how much, instead of a bare 0 */
export const balTons = (s: Sauda) => { const t = bal(s).t; return t < -0.005 ? `0 (over by ${f0(-t)})` : f0(Math.max(0, t)); };
export const bookedText = (s: Sauda) => `${f0(s.qty)} ${unitOf(s)}${s.type === 'truck' ? ` × ${s.truckWt} ${s.truckUnit}` : s.type === 'bags' ? ` × ${bagKg(s)} kg` : ''}`;

/** The sauda's facts, as on the view dialog and the schedule page. */
export const saudaFacts = (s: Sauda): [string, ReactNode][] => {
  const l = lifted(s);
  return [
    ['Status', saudaStatus(s)], ['Sauda date', dt(s.date)], ['Booked by', s.by || '—'], ['Party PO no.', s.po || '—'], ['Type', TYPE[s.type]], ['Quantity', bookedText(s)],
    ['Quantity (t)', approx(s) + f0(toTons(s, s.qty))], ['Lifted (t)', f0(l.t)], ['Balance (t)', approx(s) + balTons(s)],
    ['Lift-by date', <>{dt(s.loadBy)}{saudaOverdue(s) ? <> <Tag t="Overdue" c="w" /></> : null}</>],
    ['Freight terms', s.terms], ['Broker', B(s.broker).name || 'Direct'],
  ];
};

/** Read-only party details, as the reference shows them under "Select Party". */
export function PartyBox({ id, title = true }: { id: string; title?: boolean }) {
  const c = C(id);
  if (!c || !c.name) return <p className="note" style={{ margin: 0 }}>Choose a party to see its details.</p>;
  return (
    <>
      {title ? <h4>Party details</h4> : null}
      <DL rows={[
        ['Party name', c.name], ...(c.nick ? [['Nickname', c.nick] as [string, string]] : []), ['Address', c.addr], ['State', partyState(c)], ['Location', c.loc],
        ['Registration type', c.gstin ? 'Registered' : 'Unregistered'], ['GSTIN', c.gstin], ['PAN/IT No', partyPan(c)], ['GST on taxable items', c.gst + '%'],
        ['Payment terms', c.payDays ? c.payDays + ' days' : '—'], ['Cash discount', c.cd ? `${c.cd}% if paid within ${c.cdDays || '—'} days` : '—'],
      ]} />
    </>
  );
}

export function RatesTable({ s, hsn }: { s: Sauda; hsn?: boolean }) {
  return (
    <Paged list={s.items} what="items">{(sl) => <div className="scroll">
      <table className="stack">
        <thead><tr><th>Item (base product)</th>{hsn ? <th>HSN</th> : null}<th className="n">Rate (₹)</th><th>Rate basis</th></tr></thead>
        <tbody>{sl.map((i) => (
          <tr key={i.p}><td>{P(i.p).name}</td>{hsn ? <td>{P(i.p).hsn || '—'}</td> : null}<td className="n">{f2(i.rate)}</td><td>{BASIS[i.basis][0]}</td></tr>
        ))}</tbody>
      </table>
    </div>}</Paged>
  );
}

export function History({ s }: { s: Sauda }) {
  const pe = pendingEdit(s.id);
  return (
    <>
      {s.history.length ? s.history.map((h, i) => (
        <div className="alert o" key={i}><b>{dt(h.at)}</b> · {h.by}<br />{h.lines.map((x, j) => <span key={j}>{x}<br /></span>)}</div>
      )) : <p className="note">No changes since booking.</p>}
      {pe ? <div className="alert a"><b>Edit waiting for approval ({pe.id})</b><br />{pe.lines.map((x, j) => <span key={j}>{x}<br /></span>)}</div> : null}
    </>
  );
}
export const histDialog = (s: Sauda) => openDialog({
  title: `Change history · ${s.id}`, desc: `${C(s.party).name} · sauda date ${dt(s.date)}`, size: 'md',
  body: (close) => {
    const cur = S.saudas.find((x) => x.id === s.id) || s;
    return <><div className="dlg-body"><History s={cur} /></div><div className="dlg-foot"><button className="ghost" onClick={close}>Close</button></div></>;
  },
});
