import { useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { C, MILL, P, partyOpts, pName } from '../data/logic';
import type { ServiceBill, WaTo } from '../data/types';
import { clone, dt, f2, r2, today } from '../lib/format';
import { Combo } from '../ui/Combo';
import { confirmDialog, Icon, openDialog, PageHead, toast } from '../ui/kit';
import { go } from '../lib/router';
import { svcList } from './ServiceMaster';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

/* Services (e.g. Grinding) are billed apart from the dispatch: their own bill, quantity × rate or a fixed amount, GST per service. */
const services = svcList;
export const svcCalc = (b: Pick<ServiceBill, 'lines'>) => {
  const lines = b.lines.map((l) => {
    const p = P(l.p), unit = p.svcUnit || '';
    const amt = r2(unit ? (+l.q || 0) * (+l.rate || 0) : +l.rate || 0);
    const g = l.g ?? +(p.svcTax || 0);
    return { ...l, name: l.name || p.name, unit, amt, g, gst: r2((amt * g) / 100) };
  });
  const sub = r2(lines.reduce((a, l) => a + l.amt, 0)), gst = r2(lines.reduce((a, l) => a + l.gst, 0));
  const pre = sub + gst, total = Math.round(pre);
  return { lines, sub, gst, round: r2(total - pre), total };
};
const svcText = (b: ServiceBill) => {
  const c = svcCalc(b);
  return [`*${MILL}*`, `*Service bill ${b.id}* · ${dt(b.date).replace(/-/g, '.')}`, `Party: ${C(b.party).name}`, '',
    ...c.lines.map((l) => `${l.name}: ${l.unit ? `${l.q} ${l.unit} × ₹${f2(l.rate)} = ` : ''}₹${f2(l.amt)}${l.g ? ` + GST ${l.g}% ₹${f2(l.gst)}` : ''}`),
    '', `Amount: ₹${f2(c.sub)}`, `GST: ₹${f2(c.gst)}`, `Round off: ${f2(c.round)}`, `*Total: ₹${f2(c.total)}*`, ...(b.remark ? ['', b.remark] : [])].join('\n');
};

function SvcForm({ base, close }: { base: ServiceBill | null; close: () => void }) {
  const svcs = services();
  const [b, setB] = useState<ServiceBill>(() => base ? clone(base) : { id: '', date: today(), party: '', remark: '', lines: svcs[0] ? [{ p: svcs[0].id, q: '', rate: svcs[0].svcRate ?? '' }] : [] });
  const set = (p: Partial<ServiceBill>) => setB((x) => ({ ...x, ...p }));
  const setLine = (i: number, p: Partial<ServiceBill['lines'][number]>) => set({ lines: b.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const c = svcCalc(b);
  const save = () => {
    if (!b.party) return toast('Select a party');
    if (!b.lines.length) return toast('Add at least one service');
    if (c.lines.some((l) => (l.unit && !+l.q) || !+l.rate)) return toast('Enter the quantity and rate (or amount) for every service');
    if (b.lines.some((l) => +l.q < 0 || +l.rate < 0)) return toast("Quantities and rates can't be negative");
    const kept = { ...b, lines: c.lines.map((l) => ({ p: l.p, q: l.q, rate: l.rate, name: l.name, g: l.g })) };
    if (base) Object.assign(base, kept);
    else S.svcBills.push({ ...kept, id: 'SV-' + String(S.seq.sv++).padStart(3, '0') });
    commit();
    close();
    toast(base ? `Service bill ${base.id} updated` : `Service bill created · ₹${f2(c.total)}`);
  };
  return (
    <>
      <div className="card">
        <h3 className="ih"><Icon n="services" />Bill details</h3>
        <div className="grid g3">
          <label>Party *<Combo noun="party" label="Party" value={b.party} options={partyOpts()} onChange={(v) => set({ party: v })} /></label>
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
        {svcs.length ? null : <p className="note">No services yet. Add them in <a href="#service-master">Service master</a>.</p>}
        <div className="addrow"><button className="sm ghost" disabled={!svcs.length} onClick={() => set({ lines: [...b.lines, { p: svcs[0].id, q: '', rate: svcs[0].svcRate ?? '' }] })}><Icon n="plus" />Add service</button></div>
      </div>
      <div className="card">
        <div className="tot">
          <h3>Totals</h3>
          <div><span>Amount</span><span>{f2(c.sub)}</span></div>
          <div><span>GST</span><span>+ {f2(c.gst)}</span></div>
          <div><span>Round off</span><span>{f2(c.round)}</span></div>
          <div className="big"><span>Total</span><span>{f2(c.total)}</span></div>
        </div>
      </div>
      <div className="pfoot"><button className="ghost" onClick={close}>Cancel</button><button onClick={save}>{base ? 'Save changes' : 'Create Service Bill'}</button></div>
    </>
  );
}
/* Create / edit a service bill: a full page, like Create Loading Schedule. */
const svcDialog = (b: ServiceBill | null) => go(b ? 'service-edit/' + b.id : 'service-new');
export function ServiceNew({ id }: { id?: string }) {
  useStore();
  const base = id ? S.svcBills.find((x) => x.id === id) || null : null;
  if (id && !base) return <PageHead title="Service bill not found" lead={`No service bill ${id}.`}><button className="ghost" onClick={() => go('services')}><Icon n="left" />Back to service summary</button></PageHead>;
  return (
    <>
      <PageHead title={base ? `Edit service bill ${base.id}` : 'Create Service Bill'} lead="Rate and GST come from the service master.">
        <button className="ghost" onClick={() => go('services')}><Icon n="left" />Back to service summary</button>
      </PageHead>
      <SvcForm key={id || 'new'} base={base} close={() => go('services')} />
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
      key: b.id, f: { party: b.party, date: b.date }, text: [b.id, C(b.party).name, ...c.lines.map((l) => l.name)].join(' '),
      node: (
        <tr>
          <td><b>{b.id}</b></td><td>{dt(b.date)}</td><td>{pName(b.party)}</td><td>{c.lines.map((l, i) => <div key={i}>{l.name}{l.unit ? `: ${l.q} ${l.unit}` : ''}</div>)}</td>
          <td className="n">{f2(c.sub)}</td><td className="n">{f2(c.gst)}</td><td className="n"><b>{f2(c.total)}</b></td><td>{b.wa?.length ? 'Sent' : <span className="note">Not sent</span>}</td>
          <td className="r"><div className="row">
            <button className="sm ghost" onClick={() => svcWa(b)}><Icon n="send" />WhatsApp</button>
            <button className="sm ghost" onClick={() => svcDialog(b)}><Icon n="pencil" />Edit</button>
            <button className="sm danger" aria-label="Delete" onClick={() => confirmDialog({ title: 'Delete service bill', text: `Delete ${b.id}? This cannot be undone.`, onOk: () => { S.svcBills = S.svcBills.filter((x) => x !== b); commit(); toast(`${b.id} deleted`); } })}><Icon n="trash" /></button>
          </div></td>
        </tr>
      ),
    };
  });
  return (
    <>
      <PageHead title="Service summary" lead="Service bills (e.g. Grinding), separate from dispatch.">
        <IOButtons name="service-bills" what="service bills" head={['Bill', 'Date', 'Party', 'Services', 'Amount', 'GST', 'Total']}
          rows={() => S.svcBills.map((b) => { const c = svcCalc(b); return [b.id, dt(b.date), C(b.party).name, c.lines.map((l) => `${l.name} ${l.unit ? l.q + ' ' + l.unit : ''}`).join('; '), c.sub, c.gst, c.total]; })} />
        <button onClick={() => svcDialog(null)}><Icon n="plus" />Create Service Bill</button>
      </PageHead>
      <ListPage k="svc" ph="Search by bill number, party or service…" title="Service summary" what="service bills" ncol={9} empty="No service bills yet." items={items}
        head={<tr><th>Bill</th><th>Date</th><th>Party</th><th>Services</th><th className="n">Amount (₹)</th><th className="n">GST (₹)</th><th className="n">Total (₹)</th><th>WhatsApp</th><th className="r">Actions</th></tr>}
        filters={[{ k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) }, { k: 'date', label: 'Date', type: 'range' }]} />
    </>
  );
}
