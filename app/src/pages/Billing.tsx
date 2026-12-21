import { useEffect, useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { C, calc, partyOpts, pName } from '../data/logic';
import { billsOf, coState, hsnRows, inWords, KIND, makeBills, partyLine, planBills, stateCode, type BillOpts } from '../data/billing';
import type { Bill, Dispatch } from '../data/types';
import { dt, f2, f0, today } from '../lib/format';
import { can, go, goBack } from '../lib/router';
import { BackBtn } from '../ui/Back';
import { confirmDialog, Icon, openDialog, PageHead, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';
import { isAdminLogin } from './Approvals';

/* Billing happens after the dispatch summary: a final dispatch becomes a Tax Invoice (taxable items) and / or a
   Bill of Supply (non-taxable items), each numbered from the picked company's own series. */
const PAY = ['RTGS/NEFT', 'RTGS', 'NEFT', 'Cheque', 'Cash', 'UPI', 'Credit'];
const dotDate = (s: string) => dt(s).replace(/-/g, '.');

function BillingForm({ x, close }: { x: Dispatch; close: () => void }) {
  const d = x.draft, billTo = d.billTo || d.party;
  const [o, setO] = useState<BillOpts>({ company: S.companies[0]?.id || '', date: today(), bilty: '', pay: PAY[0], dest: C(billTo).loc || '', eway: '', showSign: true });
  const set = (p: Partial<BillOpts>) => setO((v) => ({ ...v, ...p }));
  const plan = planBills(x, o);
  const co = S.companies.find((c) => c.id === o.company);
  const go1 = () => {
    if (!co) return toast('Pick the company to bill from', 'err');
    if (!o.date) return toast('Enter the bill date', 'err');
    if (!o.dest.trim()) return toast('Enter the destination', 'err');
    if (!plan.length) return toast('Nothing to bill: no bags loaded on this dispatch', 'err');
    const made = makeBills(x, o);
    commit();
    close();
    toast(`${made.map((b) => `${KIND[b.kind]} ${b.no}`).join(' and ')} made`, 'ok');
    go('bill-view/' + made[0].id);
  };
  return (
    <>
      <div className="dlg-body">
        {S.companies.length ? null : <div className="alert" style={{ marginBottom: 12 }}>No company yet. {can('companies') ? <a href="#companies">Add one in Company master</a> : 'Ask the admin to add one in Company master'} first.</div>}
        <div className="fgrid">
          <label className="span2">Company *<select value={o.company} onChange={(e) => set({ company: e.target.value })}>
            {S.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Bill date *<input type="date" value={o.date} onChange={(e) => set({ date: e.target.value })} /></label>
          <label>Mode of payment *<select value={o.pay} onChange={(e) => set({ pay: e.target.value })}>{PAY.map((p) => <option key={p}>{p}</option>)}</select></label>
          <label>Destination *<input value={o.dest} placeholder="e.g. Delhi" onChange={(e) => set({ dest: e.target.value })} /></label>
          <label>Bilty / LR no.<input value={o.bilty} placeholder="Optional" onChange={(e) => set({ bilty: e.target.value })} /></label>
          <label>Vehicle no.<input disabled value={x.truck} title="From the dispatch" /></label>
          <label>E-way bill no.<input value={o.eway} placeholder="Optional, until the e-way API is linked" onChange={(e) => set({ eway: e.target.value })} /></label>
          <label>PO no.<input disabled value={d.po || '—'} title="From the dispatch" /></label>
          <label>ASN no.<input disabled value={d.asn || '—'} title="From the dispatch" /></label>
          <label className="span2 chk"><input type="checkbox" checked={o.showSign} onChange={(e) => set({ showSign: e.target.checked })} />Show the signature (if the company has one)</label>
        </div>
        <h4 style={{ margin: '16px 0 6px' }}>Bills to be made</h4>
        {co ? plan.map((b) => (
          <div key={b.kind} className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--line)', padding: '8px 0' }}>
            <span><b>{KIND[b.kind]}</b> <span className="note">{b.lines.length} item{b.lines.length > 1 ? 's' : ''}{b.kind === 'tax' ? (stateCode(co.gstin, co.state) !== stateCode(C(b.party).gstin, '') ? ' · IGST' : ' · CGST + SGST') : ' · no tax'}{b.tcs ? ' · TCS' : ''}</span></span>
            <b>₹{f2(b.total)}</b>
          </div>
        )) : null}
        <p className="note">Rates are after the freight to pay, before GST. Freight, CD, broker and driver are not printed.</p>
      </div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button><button disabled={!co} onClick={go1}><Icon n="reports" />Make bill{plan.length > 1 ? 's' : ''}</button></div>
    </>
  );
}
/** Billing from a dispatch: asks the company, bilty no., mode of payment and destination */
export const billingDialog = (x: Dispatch) => {
  const ex = billsOf(x.id);
  if (ex.length) return go('bill-view/' + ex[0].id);
  return openDialog({ title: `Billing · ${x.id}`, desc: `${C(x.draft.billTo || x.party).name} · ${x.truck} · ${dt(x.date)}`, size: 'md', body: (close) => <BillingForm x={x} close={close} /> });
};

/* ---------- the bill, in the format of the mill's own Tax Invoice / Bill of Supply ---------- */
function BillDoc({ b }: { b: Bill }) {
  const co = b.co, img = S.companies.find((c) => c.id === b.company);
  const buyer = partyLine(b.party), cons = partyLine(b.shipTo);
  const tax = b.kind === 'tax', inter = b.igst > 0 || (!b.cgst && stateCode(co.gstin, co.state) !== buyer.code);
  const qtyT = b.lines.reduce((a, l) => a + l.qty, 0);
  const unitT = [...new Set(b.lines.map((l) => l.unit))].join('/');
  const taxAmt = b.igst + b.cgst + b.sgst;
  const pt = (t: string, p: ReturnType<typeof partyLine>) => (
    <div className="bd-party"><span className="bd-lbl">{t}</span><b>{p.name}</b>{p.addr ? <div>{p.addr}</div> : null}{p.phone ? <div>Ph: {p.phone}</div> : null}
      {p.gstin ? <div>GSTIN/UIN : {p.gstin}</div> : null}{p.pan ? <div>PAN/IT No : {p.pan}</div> : null}
      <div>State Name : {p.state || '—'}{p.code ? `, Code : ${p.code}` : ''}</div></div>
  );
  const cell = (k: string, v?: string) => <div className="bd-cell"><span className="bd-lbl">{k}</span><b>{v || ''}</b></div>;
  return (
    <div className="billdoc">
      <div className="bd-top">
        {img?.logo ? <img src={img.logo} alt="" className="bd-logo" /> : <span />}
        <h2>{KIND[b.kind]}</h2>
        <span className="bd-copy">{b.eway ? `e-Way Bill No. ${b.eway}` : ''}</span>
      </div>
      <div className="bd-grid">
        <div className="bd-left">
          <div className="bd-co"><b>{co.name}</b><div className="pre">{co.addr}</div>
            {co.iso ? <div>{co.iso}</div> : null}{co.cin ? <div>CIN No. {co.cin}</div> : null}{co.fssai ? <div>FSSAI Lic. No. {co.fssai}</div> : null}
            {co.gstin ? <div>GSTIN/UIN: {co.gstin}</div> : null}<div>State Name : {coState(co) || '—'}{stateCode(co.gstin, co.state) ? `, Code : ${stateCode(co.gstin, co.state)}` : ''}</div>
            {co.phone ? <div>Contact : {co.phone}</div> : null}{co.email ? <div>E-Mail : {co.email}</div> : null}</div>
          {pt('Consignee (Ship to)', cons)}
          {pt('Buyer (Bill to)', buyer)}
          {!tax ? <div className="bd-party">Place of Supply : {buyer.state}</div> : null}
        </div>
        <div className="bd-right">
          {cell('Invoice No.', b.no)}{cell('Dated', dotDate(b.date))}
          {cell('e-Way Bill No.', b.eway)}{cell('Mode/Terms of Payment', b.pay)}
          {cell("Buyer's Order No.", b.po)}{cell('ASN No.', b.asn)}
          {cell('Dispatch Doc No.', b.dispatch)}{cell('Destination', b.dest)}
          {cell('Dispatched through', 'Truck')}{cell('Motor Vehicle No.', b.vehicle)}
          {cell('Bill of Lading/LR-RR No.', [b.bilty, `dt. ${dotDate(b.date)}`].filter(Boolean).join(' '))}{cell('Terms of Delivery', '')}
        </div>
      </div>
      <table className="bd-items">
        <thead><tr><th>Sl No.</th><th>Description of Goods</th><th>HSN/SAC</th><th className="n">Quantity</th><th className="n">Rate</th><th>per</th><th className="n">Amount</th></tr></thead>
        <tbody>
          {b.lines.map((l, i) => (
            <tr key={i}><td>{i + 1}</td><td><b>{l.name}</b></td><td>{l.hsn}</td>
              <td className="n"><b>{f0(l.qty)} {l.unit}</b>{l.unit !== 't' ? <div className="bd-alt">({f2(l.qtl)} Qtl.)</div> : null}</td>
              <td className="n">{f2(l.rate)}</td><td>{l.unit}</td><td className="n">{f2(l.amt)}</td></tr>
          ))}
          <tr className="bd-sub"><td colSpan={6}></td><td className="n">{f2(b.taxable)}</td></tr>
          {b.igst ? <tr><td colSpan={6} className="r"><b>IGST</b></td><td className="n">{f2(b.igst)}</td></tr> : null}
          {b.cgst ? <tr><td colSpan={6} className="r"><b>CGST</b></td><td className="n">{f2(b.cgst)}</td></tr> : null}
          {b.sgst ? <tr><td colSpan={6} className="r"><b>SGST</b></td><td className="n">{f2(b.sgst)}</td></tr> : null}
          {b.tcs ? <tr><td colSpan={6} className="r"><b>TCS</b></td><td className="n">{f2(b.tcs)}</td></tr> : null}
          <tr><td colSpan={6} className="r"><b>{b.round < 0 ? 'Less : Round Off' : 'Round Off'}</b></td><td className="n">{b.round < 0 ? `(-)${f2(-b.round)}` : f2(b.round)}</td></tr>
          <tr className="bd-tot"><td></td><td className="r">Total</td><td></td><td className="n"><b>{f0(qtyT)} {unitT}</b></td><td colSpan={2}></td><td className="n"><b>Rs. {f2(b.total)}</b></td></tr>
        </tbody>
      </table>
      <div className="bd-words"><span className="bd-lbl">Amount Chargeable (in words)</span><b>{inWords(b.total)}</b><span className="bd-eoe">E. &amp; O.E</span></div>
      <table className="bd-hsn">
        <thead>{tax ? (
          <tr><th>HSN/SAC</th><th className="n">Taxable Value</th>{inter ? <><th className="n">IGST Rate</th><th className="n">IGST Amount</th></> : <><th className="n">CGST Rate</th><th className="n">CGST Amount</th><th className="n">SGST Rate</th><th className="n">SGST Amount</th></>}<th className="n">Total Tax Amount</th></tr>
        ) : <tr><th>HSN/SAC</th><th className="n">Taxable Value</th></tr>}</thead>
        <tbody>
          {hsnRows(b).map((r, i) => (
            <tr key={i}><td>{r.hsn}</td><td className="n">{f2(r.taxable)}</td>
              {tax ? (inter ? <><td className="n">{r.g}%</td><td className="n">{f2(r.tax)}</td></> : <><td className="n">{r.g / 2}%</td><td className="n">{f2(r.half)}</td><td className="n">{r.g / 2}%</td><td className="n">{f2(r.half)}</td></>) : null}
              {tax ? <td className="n">{f2(inter ? r.tax : r.half * 2)}</td> : null}</tr>
          ))}
          <tr className="bd-tot"><td className="r">Total</td><td className="n">{f2(b.taxable)}</td>
            {tax ? (inter ? <><td></td><td className="n">{f2(b.igst)}</td></> : <><td></td><td className="n">{f2(b.cgst)}</td><td></td><td className="n">{f2(b.sgst)}</td></>) : null}
            {tax ? <td className="n">{f2(taxAmt)}</td> : null}</tr>
        </tbody>
      </table>
      <div className="bd-words"><span className="bd-lbl">Tax Amount (in words) :</span><b>{taxAmt ? inWords(taxAmt) : 'NIL'}</b></div>
      <div className="bd-foot">
        <div>
          {co.pan ? <div>Company's PAN : <b>{co.pan}</b></div> : null}
          <div className="bd-decl"><u>Declaration</u><div>{tax ? co.declTax : co.declSupply}</div></div>
          {co.terms ? <div className="bd-decl"><u>Terms &amp; Conditions</u><div className="pre">{co.terms}</div></div> : null}
        </div>
        <div>
          {co.bankName || co.bankAcc ? <div className="bd-bank"><span className="bd-lbl">Company's Bank Details</span>
            {co.bankHolder ? <div>A/c Holder's Name : <b>{co.bankHolder}</b></div> : null}{co.bankName ? <div>Bank Name : <b>{co.bankName}</b></div> : null}
            {co.bankAcc ? <div>A/c No. : <b>{co.bankAcc}</b></div> : null}{co.bankIfsc ? <div>Branch &amp; IFS Code : <b>{co.bankIfsc}</b></div> : null}</div> : null}
          <div className="bd-sign"><b>for {co.name}</b>{b.showSign && img?.sign ? <img src={img.sign} alt="" /> : <span className="bd-signsp" />}<span>Authorised Signatory</span></div>
        </div>
      </div>
      {co.court ? <div className="bd-court">{co.court}</div> : null}
      <div className="bd-court">This is a Computer Generated Invoice</div>
    </div>
  );
}

const printBillDoc = () => {
  document.body.classList.add('print-doc');
  const done = () => { document.body.classList.remove('print-doc'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
};

export function BillView({ id }: { id: string }) {
  useStore();
  const b = S.bills.find((x) => x.id === id);
  useEffect(() => { if (!b) go('bills'); }, [b]);
  if (!b) return null;
  const others = billsOf(b.dispatch).filter((y) => y.id !== b.id);
  return (
    <>
      <PageHead title={`${KIND[b.kind]} ${b.no}`} lead={`${C(b.party).name} · ₹${f2(b.total)} · ${dt(b.date)} · from dispatch ${b.dispatch}`}>
        <BackBtn fallback="bills" />
        <button className="ghost" onClick={printBillDoc}><Icon n="print" />Print bill</button>
        <button className="ghost" onClick={() => go('dispatch-view/' + b.dispatch)}><Icon n="dispatch" />Dispatch {b.dispatch}</button>
        {others.map((o) => <button key={o.id} className="ghost" onClick={() => go('bill-view/' + o.id)}><Icon n="reports" />{KIND[o.kind]} {o.no}</button>)}
        {isAdminLogin() ? <button className="danger" onClick={() => confirmDialog({
          title: 'Delete bill', text: `Delete ${KIND[b.kind]} ${b.no}? The dispatch can then be billed again. This cannot be undone.`, ok: 'Delete bill',
          onOk: () => { S.bills = S.bills.filter((y) => y !== b); commit(); toast(`${b.no} deleted`, 'ok'); goBack('bills'); },
        })}><Icon n="trash" />Delete bill</button> : null}
      </PageHead>
      <div className="card noprint" style={{ marginBottom: 16 }}><span className="note">Tally sync and the e-way bill / e-invoice API come next; until then type the e-way bill number at billing.</span></div>
      <div className="scroll"><BillDoc b={b} /></div>
    </>
  );
}

export function Bills() {
  useStore();
  const items: Item[] = S.bills.slice().reverse().map((b) => ({
    key: b.id, f: { party: b.party, kind: b.kind, date: b.date, company: b.company },
    text: [b.no, b.dispatch, C(b.party).name, C(b.party).nick || '', b.vehicle, b.co.name].join(' '),
    node: (
      <tr><td><b>{b.no}</b></td><td>{KIND[b.kind]}</td><td>{dt(b.date)}</td><td>{pName(b.party)}</td><td>{b.co.name}</td><td>{b.dispatch}</td><td>{b.vehicle}</td>
        <td className="n">{f2(b.taxable)}</td><td className="n">{f2(b.igst + b.cgst + b.sgst)}</td><td className="n"><b>{f2(b.total)}</b></td>
        <td className="r"><button className="sm ghost" onClick={() => go('bill-view/' + b.id)}><Icon n="eye" />View</button></td></tr>
    ),
  }));
  const waiting = S.dispatches.filter((x) => x.state === 'Final' && !billsOf(x.id).length && calc(x.draft).lines.some((l) => +l.act > 0)).length;
  return (
    <>
      <PageHead title="Billing" lead="Tax Invoices and Bills of Supply, made from final dispatches.">
        <IOButtons name="bills" what="bills" head={['Bill no.', 'Type', 'Date', 'Party', 'Company', 'Dispatch', 'Vehicle', 'Taxable', 'Tax', 'TCS', 'Total']}
          rows={() => S.bills.map((b) => [b.no, KIND[b.kind], dt(b.date), C(b.party).name, b.co.name, b.dispatch, b.vehicle, b.taxable, b.igst + b.cgst + b.sgst, b.tcs, b.total])} />
      </PageHead>
      {waiting ? <div className="alert a" style={{ marginBottom: 16 }}>{waiting} final dispatch{waiting > 1 ? 'es are' : ' is'} not billed yet. Open the dispatch and click Billing. <a href="#dispatch">Dispatch summary</a></div> : null}
      <ListPage k="bills" ph="Search by bill no., party, dispatch or vehicle…" title="Bills" what="bills" ncol={11} empty="No bills yet. Open a final dispatch and click Billing." items={items}
        head={<tr><th>Bill no.</th><th>Type</th><th>Date</th><th>Party</th><th>Company</th><th>Dispatch</th><th>Vehicle</th><th className="n">Taxable (₹)</th><th className="n">Tax (₹)</th><th className="n">Total (₹)</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'kind', label: 'Type', all: 'All types', opts: [['tax', 'Tax Invoice'], ['supply', 'Bill of Supply']] },
          { k: 'company', label: 'Company', all: 'All companies', opts: S.companies.map((c) => [c.id, c.name]) },
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) },
          { k: 'date', label: 'Date', type: 'range' },
        ]} />
    </>
  );
}
