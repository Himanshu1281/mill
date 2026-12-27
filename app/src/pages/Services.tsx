import { useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { C, MILL, P, partyOpts, pName } from '../data/logic';
import { billsOfSvc, KIND, svcCalc } from '../data/billing';
import type { ServiceBill, WaTo } from '../data/types';
import { clone, dt, f2, today } from '../lib/format';
import { Combo } from '../ui/Combo';
import { confirmDialog, DL, Icon, openDialog, PageHead, toast } from '../ui/kit';
import { can, go, goBack, may } from '../lib/router';
import { BackBtn } from '../ui/Back';
import { svcList } from './ServiceMaster';
import { svcBillingDialog } from './Billing';
import { IOButtons, ListPage, Paged, type Item } from '../ui/ListPage';

/* Services (e.g. Grinding) are billed apart from the dispatch: their own bill, quantity × rate or a fixed amount, GST per service. */
const services = svcList;
/** once its Tax Invoice or Bill of Supply is made, a service bill can't change: that bill is deleted first */
const billedStop = (b: ServiceBill, what: string) => {
  const on = billsOfSvc(b.id);
  if (on.length) toast(`${b.id} is billed (${on.map((x) => x.no).join(', ')}). Delete its bill first, then ${what}.`, 'err');
  return on.length > 0;
};
/** bill to and ship to names: empty bill to is the party; ship to SAME (or empty) is the bill-to party */
const tcsLabel = (b: ServiceBill) => (b.tcsType === '%' ? `TCS (${+(b.tcs || 0)}%)` : 'TCS');
const billToOf = (b: ServiceBill) => b.billTo || b.party;
const shipToText = (b: ServiceBill) => (!b.shipTo || b.shipTo === 'SAME' ? 'Same as bill to' : C(b.shipTo).name);
const svcText = (b: ServiceBill) => {
  const c = svcCalc(b);
  return [`*${MILL}*`, `*Service bill ${b.id}* · ${dt(b.date).replace(/-/g, '.')}`, `Party: ${C(b.party).name}`,
    ...(billToOf(b) !== b.party ? [`Bill to: ${C(billToOf(b)).name}`] : []), ...(b.shipTo && b.shipTo !== 'SAME' ? [`Ship to: ${C(b.shipTo).name}`] : []), '',
    ...c.lines.map((l) => `${l.name}: ${l.unit ? `${l.q} ${l.unit} × ₹${f2(l.rate)} = ` : ''}₹${f2(l.amt)}${l.g ? ` + GST ${l.g}% ₹${f2(l.gst)}` : ''}`),
    '', `Amount: ₹${f2(c.sub)}`, `GST: ₹${f2(c.gst)}`, ...(c.tcs ? [`${tcsLabel(b)}: ₹${f2(c.tcs)}`] : []), `Round off: ${f2(c.round)}`, `*Total: ₹${f2(c.total)}*`, ...(b.remark ? ['', b.remark] : [])].join('\n');
};

function SvcForm({ base, close }: { base: ServiceBill | null; close: () => void }) {
  const svcs = services();
  const [b, setB] = useState<ServiceBill>(() => base ? clone(base) : { id: '', date: today(), party: '', billTo: '', shipTo: 'SAME', remark: '', lines: svcs[0] ? [{ p: svcs[0].id, q: '', rate: svcs[0].svcRate ?? '' }] : [] });
  const set = (p: Partial<ServiceBill>) => setB((x) => ({ ...x, ...p }));
  const setLine = (i: number, p: Partial<ServiceBill['lines'][number]>) => set({ lines: b.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const c = svcCalc(b);
  const save = () => {
    if (!b.party) return toast('Select a party');
    if (!b.lines.length) return toast('Add at least one service');
    if (c.lines.some((l) => (l.unit && !+l.q) || !+l.rate)) return toast('Enter the quantity and rate (or amount) for every service');
    if (b.lines.some((l) => +l.q < 0 || +l.rate < 0)) return toast("Quantities and rates can't be negative");
    if (!(+(b.tcs || 0) >= 0)) return toast("TCS can't be negative");
    if (b.tcsType === '%' && +(b.tcs || 0) > 100) return toast('TCS should be 100% or less');
    const kept = { ...b, billTo: b.billTo || b.party, shipTo: b.shipTo || 'SAME', lines: c.lines.map((l) => ({ p: l.p, q: l.q, rate: l.rate, name: l.name, g: l.g })) };
    if (base) Object.assign(base, kept);
    else S.svcBills.push({ ...kept, id: 'SV-' + String(S.seq.sv++).padStart(3, '0') });
    commit();
    const nid = base ? base.id : S.svcBills[S.svcBills.length - 1].id;
    go('service-view/' + nid);
    toast(base ? `Service bill ${base.id} updated` : `Service bill ${nid} created · ₹${f2(c.total)}`, 'ok');
  };
  return (
    <>
      <div className="card">
        <h3 className="ih"><Icon n="services" />Bill details</h3>
        <div className="grid g3">
          <label>Party *<Combo noun="party" label="Party" value={b.party} options={partyOpts()} onChange={(v) => set({ party: v, billTo: !b.billTo || b.billTo === b.party ? v : b.billTo })} /></label>
          <label>Bill to<Combo noun="party" label="Bill to" value={b.billTo || b.party} options={partyOpts()} onChange={(v) => set({ billTo: v })} /></label>
          <label>Ship to<Combo noun="party" label="Ship to" value={b.shipTo || 'SAME'} pinned={[{ v: 'SAME', t: 'Same as bill to' }]} options={partyOpts()} onChange={(v) => set({ shipTo: v })} /></label>
          <label>Bill date *<input type="date" value={b.date} onChange={(e) => set({ date: e.target.value })} /></label>
          <label>Remark<input value={b.remark} placeholder="Optional" onChange={(e) => set({ remark: e.target.value })} /></label>
        </div>
      </div>
      <div className="card">
        <h3 className="ih"><Icon n="services" />Services</h3>
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Service</th><th className="n">Quantity</th><th className="n">Rate / amount (₹)</th><th className="n">Amount (₹)</th><th className="n">GST (₹)</th><th></th></tr></thead>
            <tbody>
              {c.lines.length ? c.lines.map((l, i) => (
                <tr key={i}>
                  <td style={{ minWidth: 170 }}><Combo noun="service" label="Service" value={l.p} options={svcs.map((p) => ({ v: p.id, t: p.name }))} onChange={(v) => setLine(i, { p: v, rate: P(v).svcRate ?? '', name: undefined, g: undefined })} /></td>
                  <td className="n">{l.unit ? <span className="fld"><input className="num" type="number" min={0} inputMode="decimal" aria-label="Quantity" value={l.q} onChange={(e) => setLine(i, { q: e.target.value })} /><span className="below">{l.unit}</span></span> : <span className="note">fixed</span>}</td>
                  <td className="n"><span className="fld"><input className="num" type="number" min={0} inputMode="decimal" aria-label="Rate" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /><span className="below">{l.unit ? `a ${l.unit}` : 'amount'}</span></span></td>
                  <td className="n">{f2(l.amt)}</td><td className="n">{f2(l.gst)}<span className="note">{l.g ? ` (${l.g}%)` : ''}</span></td>
                  <td><button className="sm ghost" onClick={() => set({ lines: b.lines.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td>
                </tr>
              )) : <tr><td colSpan={6} className="note">No services yet.</td></tr>}
            </tbody>
          </table>
        </div>
        {svcs.length ? null : <p className="note">No services yet. {can('service-master') ? <>Add them in <a href="#service-master">Service master</a>.</> : 'Ask the admin to add them in the Service master.'}</p>}
        <div className="addrow"><button className="sm ghost" disabled={!svcs.length} onClick={() => set({ lines: [...b.lines, { p: svcs[0].id, q: '', rate: svcs[0].svcRate ?? '' }] })}><Icon n="plus" />Add service</button></div>
      </div>
      <div className="card">
        <div className="tot">
          <h3>Totals</h3>
          <div><span>Amount</span><span>{f2(c.sub)}</span></div>
          <div><span>GST</span><span>+ {f2(c.gst)}</span></div>
          <div className="tcsrow"><span>TCS (optional)</span><span>
            <select aria-label="TCS as" value={b.tcsType || 'amt'} onChange={(e) => set({ tcsType: e.target.value as 'amt' | '%' })}><option value="amt">₹</option><option value="%">%</option></select>
            <input className="num" type="number" min={0} step="0.001" inputMode="decimal" aria-label="TCS" placeholder="0" value={b.tcs ?? ''} onChange={(e) => set({ tcs: e.target.value })} /></span></div>
          {b.tcsType === '%' && c.tcs ? <div><span>{tcsLabel(b)} of amount + GST</span><span>+ {f2(c.tcs)}</span></div> : null}
          <div><span>Round off</span><span>{f2(c.round)}</span></div>
          <div className="big"><span>Total</span><span>{f2(c.total)}</span></div>
        </div>
      </div>
      <div className="pfoot"><button className="ghost" onClick={close}>Cancel</button><button onClick={save}>{base ? 'Save changes' : 'Create Service Bill'}</button></div>
    </>
  );
}
/* Create / edit a service bill: a full page, like Create Loading Schedule. */
const svcDialog = (b: ServiceBill | null) => b && billedStop(b, 'edit') ? undefined : go(b ? 'service-edit/' + b.id : 'service-new');
export function ServiceNew({ id }: { id?: string }) {
  useStore();
  const base = id ? S.svcBills.find((x) => x.id === id) || null : null;
  if (id && !base) return <PageHead title="Service bill not found" lead={`No service bill ${id}.`}><BackBtn fallback="services" /></PageHead>;
  const on = base ? billsOfSvc(base.id) : [];
  if (base && on.length) return <PageHead title={`Service bill ${base.id} is billed`} lead={`Delete ${on.map((x) => x.no).join(', ')} first, then edit it.`}><BackBtn fallback="services" /></PageHead>;
  return (
    <>
      <PageHead title={base ? `Edit service bill ${base.id}` : 'Create Service Bill'} lead="Rate and GST come from the service master.">
        <BackBtn fallback="services" />
      </PageHead>
      <SvcForm key={id || 'new'} base={base} close={() => goBack('services')} />
    </>
  );
}
const WA: WaTo[] = ['Party', 'Admin group'];
const svcWa = (b: ServiceBill) => openDialog({
  title: `Send ${b.id} on WhatsApp`, size: 'md',
  body: (close) => (
    <>
      <div className="dlg-body">
        <p className="note" style={{ marginTop: 0 }}>Goes to {C(b.party).name}{C(b.party).phone ? ` (${C(b.party).phone})` : ''} and the company group, with the bill as a PDF.</p>
        <pre className="wamsg">{svcText(b)}</pre>
        {b.wa?.length ? <p className="note">Sent before: {b.wa.map((w) => `${w.to} (${w.at})`).join(', ')}</p> : null}
      </div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button>
        <button onClick={() => { b.wa = [...(b.wa || []), ...WA.map((to) => ({ to, at: dt(today()) }))]; commit(); close(); toast(`${b.id} sent with the PDF (simulated)`); }}><Icon n="send" />Send</button></div>
    </>
  ),
});

export function ServiceBills() {
  useStore();
  const items: Item[] = S.svcBills.slice().reverse().map((b) => {
    const c = svcCalc(b);
    return {
      key: b.id, f: { party: b.party, date: b.date }, text: [b.id, billsOfSvc(b.id).map((x) => x.no).join(', '), C(b.party).name, ...c.lines.map((l) => l.name)].join(' '),
      node: (
        <tr>
          <td><b>{b.id}</b></td><td>{dt(b.date)}</td><td>{pName(b.party)}</td><td>{C(billToOf(b)).name}</td><td>{shipToText(b)}</td><td>{c.lines.map((l, i) => <div key={i}>{l.name}{l.unit ? `: ${l.q} ${l.unit}` : ''}</div>)}</td>
          <td className="n">{f2(c.sub)}</td><td className="n">{f2(c.gst)}</td><td className="n"><b>{f2(c.total)}</b></td><td>{billsOfSvc(b.id).map((x) => x.no).join(', ') || <span className="note">Not billed</span>}</td><td>{b.wa?.length ? 'Sent' : <span className="note">Not sent</span>}</td>
          <td className="r"><div className="row">
            <button className="sm ghost" onClick={() => go('service-view/' + b.id)}><Icon n="eye" />View</button>
            {!billsOfSvc(b.id).length && can('bills') && may('bills', 'create') ? <button className="sm" onClick={() => svcBillingDialog(b)}><Icon n="reports" />Billing</button> : null}
            <button className="sm ghost" onClick={() => svcWa(b)}><Icon n="send" />WhatsApp</button>
            {may('services', 'edit') ? <button className="sm ghost" onClick={() => svcDialog(b)}><Icon n="pencil" />Edit</button> : null}
            {may('services', 'delete') ? <button className="sm danger" aria-label="Delete" onClick={() => billedStop(b, 'delete') ? undefined : confirmDialog({ title: 'Delete service bill', text: `Delete ${b.id}? This cannot be undone.`, onOk: () => { S.svcBills = S.svcBills.filter((x) => x !== b); commit(); toast(`${b.id} deleted`); } })}><Icon n="trash" /></button> : null}
          </div></td>
        </tr>
      ),
    };
  });
  return (
    <>
      <PageHead title="Service summary" lead="Services (e.g. Grinding), separate from dispatch. Click Billing to make the Tax Invoice.">
        <IOButtons name="service-bills" what="service bills" head={['Bill', 'Date', 'Party', 'Bill to', 'Ship to', 'Services', 'Amount', 'GST', 'TCS', 'Total', 'Bill no.']}
          rows={() => S.svcBills.map((b) => { const c = svcCalc(b); return [b.id, dt(b.date), C(b.party).name, C(billToOf(b)).name, shipToText(b), c.lines.map((l) => `${l.name} ${l.unit ? l.q + ' ' + l.unit : ''}`).join('; '), c.sub, c.gst, c.tcs, c.total, billsOfSvc(b.id).map((x) => x.no).join(', ')]; })} />
        {may('services', 'create') ? <button onClick={() => svcDialog(null)}><Icon n="plus" />Create Service Bill</button> : null}
      </PageHead>
      <ListPage k="svc" ph="Search by bill number, party or service…" title="Service summary" what="service bills" ncol={12} empty="No service bills yet." items={items}
        head={<tr><th>Bill</th><th>Date</th><th>Party</th><th>Bill to</th><th>Ship to</th><th>Services</th><th className="n">Amount (₹)</th><th className="n">GST (₹)</th><th className="n">Total (₹)</th><th>Tax Invoice / Bill of Supply</th><th>WhatsApp</th><th className="r">Actions</th></tr>}
        filters={[{ k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) }, { k: 'date', label: 'Date', type: 'range' }]} />
    </>
  );
}

/* View a service bill: its details, services and totals; WhatsApp, edit and print from here */
export function ServiceView({ id }: { id: string }) {
  useStore();
  const b = S.svcBills.find((x) => x.id === id);
  if (!b) return <PageHead title="Service bill not found" lead={`No service bill ${id}.`}><BackBtn fallback="services" /></PageHead>;
  const c = svcCalc(b), on = billsOfSvc(b.id);
  return (
    <>
      <PageHead title={`Service bill ${b.id}`} lead={`${C(b.party).name} · ${dt(b.date)}`}>
        <BackBtn fallback="services" />
        {!can('bills') ? null : on.length
          ? on.map((x) => <button key={x.id} onClick={() => go('bill-view/' + x.id)}><Icon n="reports" />{KIND[x.kind]} {x.no}</button>)
          : may('bills', 'create') ? <button onClick={() => svcBillingDialog(b)}><Icon n="reports" />Billing</button> : null}
        <button className="ghost" onClick={() => window.print()}><Icon n="print" />Print</button>
        <button className="ghost" onClick={() => svcWa(b)}><Icon n="send" />Send on WhatsApp</button>
        {can('service-edit') ? <button className="ghost" onClick={() => svcDialog(b)}><Icon n="pencil" />Edit</button> : null}
      </PageHead>
      <div className="card"><h3 className="ih"><Icon n="services" />Bill details</h3>
        <DL rows={[
          ['Service bill', <b>{b.id}</b>], ['Bill date', dt(b.date)], ['Party', C(b.party).name], ['Bill to', C(billToOf(b)).name], ['Ship to', shipToText(b)],
          ['Remark', b.remark || '—'], ['Tax Invoice / Bill of Supply', on.map((x) => x.no).join(', ') || 'Not billed yet'], ['WhatsApp', b.wa?.length ? b.wa.map((w) => `${w.to} (${w.at})`).join(', ') : 'Not sent'],
        ]} />
      </div>
      <div className="card"><h3 className="ih"><Icon n="services" />Services</h3>
        <Paged list={c.lines} what="services">{(sl) => <div className="scroll"><table className="stack">
          <thead><tr><th>Service</th><th className="n">Quantity</th><th className="n">Rate / amount (₹)</th><th className="n">Amount (₹)</th><th className="n">GST (₹)</th></tr></thead>
          <tbody>{sl.map((l, i) => (
            <tr key={i}><td>{l.name}</td><td className="n">{l.unit ? `${l.q} ${l.unit}` : '—'}</td><td className="n">{f2(l.rate)}</td><td className="n">{f2(l.amt)}</td>
              <td className="n">{f2(l.gst)}{l.g ? <span className="note">{` (${l.g}%)`}</span> : null}</td></tr>
          ))}</tbody>
        </table></div>}</Paged>
      </div>
      <div className="card"><div className="tot">
        <h3>Totals</h3>
        <div><span>Amount</span><span>{f2(c.sub)}</span></div>
        <div><span>GST</span><span>+ {f2(c.gst)}</span></div>
        {c.tcs ? <div><span>{tcsLabel(b)}</span><span>+ {f2(c.tcs)}</span></div> : null}
        <div><span>Round off</span><span>{f2(c.round)}</span></div>
        <div className="big"><span>Total</span><span>{f2(c.total)}</span></div>
      </div></div>
    </>
  );
}
