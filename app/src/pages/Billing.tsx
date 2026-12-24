import { useEffect, useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { C, calc, partyOpts, pName } from '../data/logic';
import { altQty, billsOf, billsOfSvc, coState, hsnRows, inWords, KIND, makeBills, partyLine, partyPin, planBills, qtyTotal, shownLine, srcOfDispatch, srcOfService, stateCode, type BillOpts, type BillSrc } from '../data/billing';
import type { Bill, Dispatch, ServiceBill } from '../data/types';
import { dt, f2, f0, today } from '../lib/format';
import { can, go, goBack, may } from '../lib/router';
import { getMe } from '../data/me';
import { api, loadState, saveNow } from '../data/sync';
import { EWAY_OVER, needsEway, needsIrn, PIN_RE, pinIn, type EinvAsk, type EinvDone } from '../../shared/einvoice';
import { Qr } from '../ui/Qr';
import { BackBtn } from '../ui/Back';
import { confirmDialog, formDialog, Icon, openDialog, PageHead, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

/* Billing happens after the dispatch summary: a final dispatch (or a service bill) becomes a Tax Invoice (taxable items) and / or a
   Bill of Supply (non-taxable items), each numbered from the picked company's own series. */
const PAY = ['RTGS/NEFT', 'RTGS', 'NEFT', 'Cheque', 'Cash', 'UPI', 'Credit'];
const dotDate = (s: string) => dt(s).replace(/-/g, '.');

/* ---------- IRN, QR code and e-way bill ----------
   Linked (the API has the provider's key): asked from the government portal, as Tally does. Not linked: typed from the portal. */
const einvLinked = () => !!getMe()?.einv;
const gstinOf = (b: Pick<Bill, 'party'>) => C(b.party).gstin;
/** what this tax invoice still needs */
const missing = (b: Pick<Bill, 'kind' | 'co' | 'party' | 'total' | 'irn' | 'eway'>) => [
  ...(needsIrn(b, gstinOf(b)) && !b.irn ? ['an IRN and QR code'] : []), ...(needsEway(b) && !b.eway ? [`an e-way bill (over ₹${f0(EWAY_OVER)})`] : [])];
const PinFields = ({ v, set, ship, way }: { v: Pick<BillOpts, 'pinFrom' | 'pinTo' | 'pinShip' | 'km'>; set: (p: Partial<BillOpts>) => void; ship: boolean; way: boolean }) => (
  <>
    <label>Mill's PIN code *<input inputMode="numeric" maxLength={6} value={v.pinFrom} placeholder="6 digits" onChange={(e) => set({ pinFrom: e.target.value })} /></label>
    <label>Buyer's PIN code *<input inputMode="numeric" maxLength={6} value={v.pinTo} placeholder="6 digits" onChange={(e) => set({ pinTo: e.target.value })} /></label>
    {ship ? <label>Ship-to PIN code *<input inputMode="numeric" maxLength={6} value={v.pinShip} placeholder="6 digits" onChange={(e) => set({ pinShip: e.target.value })} /></label> : null}
    {way ? <label>Distance (km)<input type="number" min={0} max={4000} value={v.km} placeholder="Blank: the portal works it out" onChange={(e) => set({ km: e.target.value })} /></label> : null}
  </>
);
const pinsBad = (v: Pick<BillOpts, 'pinFrom' | 'pinTo' | 'pinShip'>, ship: boolean) => !PIN_RE.test(v.pinFrom) || !PIN_RE.test(v.pinTo) || (ship && !PIN_RE.test(v.pinShip));
/** register the invoice on the portal and put its numbers on the bill; true when done */
const register = async (ask: EinvAsk) => {
  toast('Asking the e-invoice portal for the IRN…');
  try {
    if (!(await saveNow())) throw new Error('The bill is not saved yet. Check the internet and try again');
    const r = await api<EinvDone>('einvoice', { method: 'POST', body: JSON.stringify(ask) });
    await loadState(true, true);
    toast(`IRN received${r.eway ? ` · e-way bill ${r.eway}` : ''}`, 'ok');
    return true;
  } catch (x) { toast((x as Error).message, 'err'); return false; }
};
function RegisterForm({ b, close }: { b: Bill; close: () => void }) {
  const ship = b.shipTo !== b.party, co = S.companies.find((c) => c.id === b.company);
  const [v, setV] = useState({ pinFrom: b.pinFrom || co?.pin || pinIn(b.co.addr), pinTo: b.pinTo || partyPin(b.party), pinShip: b.pinShip || partyPin(b.shipTo), km: b.km ? String(b.km) : '' });
  const [busy, setBusy] = useState(false);
  const go1 = async () => { setBusy(true); if (await register({ bill: b.id, ...v })) close(); else setBusy(false); };
  return (
    <>
      <div className="dlg-body"><div className="fgrid"><PinFields v={v} set={(p) => setV((x) => ({ ...x, ...p }))} ship={ship} way={needsEway(b)} /></div></div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button><button disabled={busy || pinsBad(v, ship)} onClick={go1}>{busy ? 'Asking the portal…' : 'Register invoice'}</button></div>
    </>
  );
}
const registerDialog = (b: Bill) => openDialog({ title: `Register ${b.no}`, desc: `Gets the IRN and QR code${needsEway(b) ? ' and the e-way bill' : ''} from the government portal.`, size: 'md', body: (close) => <RegisterForm b={b} close={close} /> });
/** the numbers typed from the portal */
const numbersDialog = (b: Bill) => formDialog({
  title: `E-invoice and e-way bill · ${b.no}`, desc: 'As given by the government portal. They are printed on the invoice.', size: 'md', submit: 'Save',
  fields: [
    { k: 'irn', label: 'IRN', span: true, value: b.irn, ph: '64 characters' },
    { k: 'ack', label: 'Ack no.', value: b.ack, ph: 'e.g. 132630372431256' },
    { k: 'ackAt', label: 'Ack date', type: 'date', value: (b.ackAt || '').slice(0, 10) },
    { k: 'qr', label: 'QR code text (SignedQRCode)', span: true, value: b.qr, ph: 'From the JSON downloaded from the portal, or by scanning its QR code' },
    { k: 'eway', label: 'E-way bill no.', value: b.eway, ph: '12 digits' },
    { k: 'ewayAt', label: 'E-way bill date', type: 'date', value: (b.ewayAt || '').slice(0, 10) },
    { k: 'ewayTill', label: 'Valid until', type: 'date', value: (b.ewayTill || '').slice(0, 10) },
  ],
  save: (v) => {
    const irn = (v.irn || '').replace(/[\s-]/g, '').toLowerCase(), eway = (v.eway || '').replace(/\s/g, '');
    if (irn && !/^[0-9a-f]{64}$/.test(irn)) return { err: 'The IRN has 64 characters (0-9 and a-f)' };
    if (eway && !/^\d{12}$/.test(eway)) return { err: 'The e-way bill number has 12 digits' };
    if ((v.qr || '').length > 2900) return { err: 'The QR code text is too long' };
    Object.assign(b, { irn, ack: v.ack.trim(), ackAt: v.ackAt, qr: v.qr.trim(), eway, ewayAt: v.ewayAt, ewayTill: v.ewayTill });
    commit();
    return `Numbers of ${b.no} saved`;
  },
});

function BillingForm({ x, close }: { x: BillSrc; close: () => void }) {
  const { billTo, shipTo } = x, svc = !!x.svc;
  const [reg, setReg] = useState(true);
  const [o, setO] = useState<BillOpts>({ pinFrom: S.companies[0]?.pin || pinIn(S.companies[0]?.addr), pinTo: partyPin(billTo), pinShip: partyPin(shipTo), km: '',
     company: S.companies[0]?.id || '', date: today(), bilty: '', pay: PAY[0], dest: C(billTo).loc || '', eway: '', showSign: true });
  const set = (p: Partial<BillOpts>) => setO((v) => ({ ...v, ...p }));
  const plan = planBills(x, o);
  const co = S.companies.find((c) => c.id === o.company);
  const tax = plan.find((b) => b.kind === 'tax'), irn = !!tax && needsIrn(tax, gstinOf(tax)), way = !!tax && needsEway(tax);
  /* registered on the portal as soon as it is made, unless unticked (Tally asks the same) */
  const auto = irn && einvLinked(), ship = shipTo !== billTo;
  const go1 = () => {
    if (!co) return toast('Pick the company to bill from', 'err');
    if (!o.date) return toast('Enter the bill date', 'err');
    if (!svc && !o.dest.trim()) return toast('Enter the destination', 'err');
    if (!plan.length) return toast(svc ? 'Nothing to bill on this service bill' : 'Nothing to bill: nothing loaded on this dispatch', 'err');
    if (o.eway.trim() && !/^\d{12}$/.test(o.eway.replace(/\s/g, ''))) return toast('The e-way bill number has 12 digits', 'err');
    if (auto && reg && pinsBad(o, ship)) return toast('Enter the 6-digit PIN codes', 'err');
    const made = makeBills(x, { ...o, eway: o.eway.replace(/\s/g, '') });
    commit();
    close();
    toast(`${made.map((b) => `${KIND[b.kind]} ${b.no}`).join(' and ')} made`, 'ok');
    go('bill-view/' + made[0].id);
    const t = made.find((b) => b.kind === 'tax');
    if (auto && reg && t) void register({ bill: t.id, pinFrom: o.pinFrom, pinTo: o.pinTo, pinShip: o.pinShip, km: o.km });
  };
  return (
    <>
      <div className="dlg-body">
        {S.companies.length ? null : <div className="alert" style={{ marginBottom: 12 }}>No company yet. {can('companies') ? <a href="#companies">Add one in Company master</a> : 'Ask the admin to add one in Company master'} first.</div>}
        <div className="fgrid">
          <label className="span2">Company *<select value={o.company} onChange={(e) => { const c = S.companies.find((y) => y.id === e.target.value); set({ company: e.target.value, pinFrom: c?.pin || pinIn(c?.addr) }); }}>
            {S.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Bill date *<input type="date" value={o.date} onChange={(e) => set({ date: e.target.value })} /></label>
          <label>Mode of payment *<select value={o.pay} onChange={(e) => set({ pay: e.target.value })}>{PAY.map((p) => <option key={p}>{p}</option>)}</select></label>
          {svc ? null : <><label>Destination *<input value={o.dest} placeholder="e.g. Delhi" onChange={(e) => set({ dest: e.target.value })} /></label>
          <label>Bilty / LR no.<input value={o.bilty} placeholder="Optional" onChange={(e) => set({ bilty: e.target.value })} /></label>
          <label>Vehicle no.<input disabled value={x.vehicle} title="From the dispatch" /></label></>}
          {tax && !svc && !(auto && reg) ? <label>E-way bill no.<input value={o.eway} inputMode="numeric" placeholder={way ? 'Needed: over ₹50,000' : 'Not needed up to ₹50,000'} onChange={(e) => set({ eway: e.target.value })} /></label> : null}
          {svc ? null : <><label>PO no.<input disabled value={x.po || '—'} title="From the dispatch" /></label>
          <label>ASN no.<input disabled value={x.asn || '—'} title="From the dispatch" /></label></>}
          <label className="span2 chk"><input type="checkbox" checked={o.showSign} onChange={(e) => set({ showSign: e.target.checked })} />Show the signature (if the company has one)</label>
          {auto ? <label className="span2 chk"><input type="checkbox" checked={reg} onChange={(e) => setReg(e.target.checked)} />Get the IRN, QR code{way ? ' and e-way bill' : ''} from the government portal now</label> : null}
          {auto && reg ? <PinFields v={o} set={set} ship={ship} way={way} /> : null}
        </div>
        {irn && !einvLinked() ? <p className="note">The government portal is not linked yet: after making the bill, type its IRN, QR code{way ? ' and e-way bill' : ''} on it.</p> : null}
        <h4 style={{ margin: '16px 0 6px' }}>Bills to be made</h4>
        {co ? plan.map((b) => (
          <div key={b.kind} className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--line)', padding: '8px 0' }}>
            <span><b>{KIND[b.kind]}</b> <span className="note">{b.lines.length} item{b.lines.length > 1 ? 's' : ''}{b.kind === 'tax' ? (stateCode(co.gstin, co.state) !== stateCode(C(b.party).gstin, '') ? ' · IGST' : ' · CGST + SGST') : ' · no tax'}{b.tcs ? ` · TCS ₹${f2(b.tcs)}` : ''}{b.other ? ` · other ₹${f2(b.other)}` : ''}</span></span>
            <b>₹{f2(b.total)}</b>
          </div>
        )) : null}
        <p className="note">{svc ? 'Services with GST go on a Tax Invoice, those without on a Bill of Supply. The numbers continue the same series as the dispatch bills.' : 'Rates are after the freight to pay, before GST. Freight, CD, broker and driver are not printed.'}</p>
      </div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button><button disabled={!co} onClick={go1}><Icon n="reports" />Make bill{plan.length > 1 ? 's' : ''}</button></div>
    </>
  );
}
/** Billing from a dispatch: asks the company, bilty no., mode of payment and destination */
export const billingDialog = (x: Dispatch) => {
  const ex = billsOf(x.id);
  if (ex.length) return go('bill-view/' + ex[0].id);
  return openDialog({ title: `Billing · ${x.id}`, desc: `${C(x.draft.billTo || x.party).name} · ${x.truck} · ${dt(x.date)}`, size: 'md', body: (close) => <BillingForm x={srcOfDispatch(x)} close={close} /> });
};
/** Billing from a service bill: a Tax Invoice (services with GST) and / or a Bill of Supply (without) */
export const svcBillingDialog = (b: ServiceBill) => {
  const ex = billsOfSvc(b.id);
  if (ex.length) return go('bill-view/' + ex[0].id);
  return openDialog({ title: `Billing · ${b.id}`, desc: `${C(b.billTo || b.party).name} · ${dt(b.date)}`, size: 'md', body: (close) => <BillingForm x={srcOfService(b)} close={close} /> });
};

/* ---------- the bill, in the format of the mill's own Tax Invoice / Bill of Supply ---------- */
/** a date (and time) as the portal gives it → 20-12-2026 14:05 */
const stamp = (x?: string) => { const m = /^(\d{4}-\d\d-\d\d)[ T]?(\d\d:\d\d)?/.exec(x || ''); return m ? [dt(m[1]), m[2]].filter(Boolean).join(' ') : x || '—'; };
function BillDoc({ b }: { b: Bill }) {
  const lines = b.lines.map(shownLine), svc = !!b.svc;
  const co = b.co, img = S.companies.find((c) => c.id === b.company);
  const buyer = partyLine(b.party), cons = partyLine(b.shipTo);
  const tax = b.kind === 'tax', inter = b.igst > 0 || (!b.cgst && stateCode(co.gstin, co.state) !== buyer.code);
  const taxAmt = b.igst + b.cgst + b.sgst;
  /* IRN, Ack no., Ack date and QR code: their place is kept from the start, and filled when the portal gives them */
  const einv = tax && (!!b.irn || !!b.qr || needsIrn(b, buyer.gstin));
  const pt = (t: string, p: ReturnType<typeof partyLine>) => (
    <div className="bd-party"><span className="bd-lbl">{t}</span><b>{p.name}</b>{p.addr ? <div>{p.addr}</div> : null}{p.phone ? <div>Ph: {p.phone}</div> : null}
      {p.gstin ? <div>GSTIN/UIN : {p.gstin}</div> : null}{p.pan ? <div>PAN/IT No : {p.pan}</div> : null}
      <div>State Name : {p.state || '—'}{p.code ? `, Code : ${p.code}` : ''}</div></div>
  );
  const cell = (k: string, v?: string) => <div className="bd-cell"><span className="bd-lbl">{k}</span><b>{v || ''}</b></div>;
  return (
    <div className="billdoc">
      <div className={'bd-top' + (einv ? ' einv' : '')}>
        {img?.logo ? <img src={img.logo} alt="" className="bd-logo" /> : <span />}
        <h2>{KIND[b.kind]}</h2>
        {einv ? <span className="bd-qr"><span>e-Invoice</span>{b.qr ? <Qr text={b.qr} size="42mm" label="e-Invoice QR code" /> : <span className="bd-noqr">QR code comes with the IRN</span>}</span> : <span />}
        {einv ? <div className="bd-irn">
          <span>IRN</span><b>: {b.irn || ''}</b><span>Ack No.</span><b>: {b.ack || ''}</b><span>Ack Date</span><b>: {b.ackAt ? dotDate(b.ackAt.slice(0, 10)) : ''}</b></div> : null}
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
          {svc ? cell('Service Bill No.', b.svc) : cell('e-Way Bill No.', b.eway)}{cell('Mode/Terms of Payment', b.pay)}
          {svc ? null : <>
          {cell("Buyer's Order No.", b.po)}{cell('ASN No.', b.asn)}
          {cell('Dispatch Doc No.', b.dispatch)}{cell('Destination', b.dest)}
          {cell('Dispatched through', 'Truck')}{cell('Motor Vehicle No.', b.vehicle)}
          {cell('Bill of Lading/LR-RR No.', [b.bilty, `dt. ${dotDate(b.date)}`].filter(Boolean).join(' '))}{cell('Terms of Delivery', '')}</>}
        </div>
      </div>
      <table className="bd-items">
        <thead><tr><th>Sl No.</th><th>Description of {svc ? 'Services' : 'Goods'}</th><th>HSN/SAC</th><th className="n">Quantity</th><th className="n">Rate</th><th>per</th><th className="n">Amount</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}><td>{i + 1}</td><td><b>{l.name}</b></td><td>{l.hsn}</td>
              <td className="n">{l.unit ? <b>{f0(l.qty)} {l.unit}</b> : null}{altQty(l) ? <div className="bd-alt">({altQty(l)})</div> : null}</td>
              <td className="n">{f2(l.rate)}</td><td>{l.unit}</td><td className="n">{f2(l.amt)}</td></tr>
          ))}
          <tr className="bd-sub"><td colSpan={6}></td><td className="n">{f2(b.taxable)}</td></tr>
          {b.igst ? <tr><td colSpan={6} className="r"><b>IGST</b></td><td className="n">{f2(b.igst)}</td></tr> : null}
          {b.cgst ? <tr><td colSpan={6} className="r"><b>CGST</b></td><td className="n">{f2(b.cgst)}</td></tr> : null}
          {b.sgst ? <tr><td colSpan={6} className="r"><b>SGST</b></td><td className="n">{f2(b.sgst)}</td></tr> : null}
          {b.tcs ? <tr><td colSpan={6} className="r"><b>TCS</b></td><td className="n">{f2(b.tcs)}</td></tr> : null}
          {b.other ? <tr><td colSpan={6} className="r"><b>Other charges</b></td><td className="n">{f2(b.other)}</td></tr> : null}
          <tr><td colSpan={6} className="r"><b>{b.round < 0 ? 'Less : Round Off' : 'Round Off'}</b></td><td className="n">{b.round < 0 ? `(-)${f2(-b.round)}` : f2(b.round)}</td></tr>
          <tr className="bd-tot"><td></td><td className="r">Total</td><td></td><td className="n"><b>{qtyTotal(lines)}</b></td><td colSpan={2}></td><td className="n"><b>Rs. {f2(b.total)}</b></td></tr>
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

/* ---------- the e-way bill, on its own page to go with the truck ---------- */
function EwayDoc({ b }: { b: Bill }) {
  const from = b.co, to = partyLine(b.party), sh = partyLine(b.shipTo), hsn = [...new Set(b.lines.map((l) => l.hsn))].join(', ');
  const row = (k: string, v: string) => <tr><th>{k}</th><td>{v || '—'}</td></tr>;
  return (
    <div className="billdoc ewaydoc">
      <div className="bd-top"><span /><h2>e-Way Bill</h2><span className="bd-qr"><Qr text={`${b.eway}/${from.gstin}/${stamp(b.ewayAt || b.date)}`} size="28mm" label="e-Way Bill QR code" /></span></div>
      <table><tbody>
        {row('E-Way Bill No.', b.eway!.replace(/(\d{4})(?=\d)/g, '$1 '))}{row('E-Way Bill Date', stamp(b.ewayAt))}{row('Valid Until', stamp(b.ewayTill))}{row('Generated By', `${from.gstin} · ${from.name}`)}
        {b.irn ? row('IRN', b.irn) : null}
      </tbody></table>
      <h4>Part A</h4>
      <table><tbody>
        {row('GSTIN of Supplier', `${from.gstin} · ${from.name}`)}{row('Place of Dispatch', [from.addr, coState(from), b.pinFrom].filter(Boolean).join(', '))}
        {row('GSTIN of Recipient', `${to.gstin || 'URP'} · ${to.name}`)}{row('Place of Delivery', [sh.name !== to.name ? sh.name : '', sh.addr, sh.state, b.shipTo === b.party ? b.pinTo : b.pinShip].filter(Boolean).join(', '))}
        {row('Document', `Tax Invoice ${b.no}, ${dt(b.date)}`)}{row('Transaction Type', b.shipTo === b.party ? 'Regular' : 'Bill To - Ship To')}
        {row('Value of Goods', `Rs. ${f2(b.total)}`)}{row('HSN Code', hsn)}{row('Goods', b.lines.map(shownLine).map((l) => `${l.name}: ${f0(l.qty)} ${l.unit} (${altQty(l)})`).join('; '))}{row('Reason for Transportation', 'Outward - Supply')}
      </tbody></table>
      <h4>Part B</h4>
      <table><tbody>{row('Mode', 'Road')}{row('Vehicle No.', b.vehicle)}{row('Transporter Doc No.', b.bilty || '')}{row('From', coState(from))}</tbody></table>
    </div>
  );
}

const printBillDoc = (eway?: boolean) => {
  document.body.classList.add('print-doc', ...(eway ? ['print-eway'] : []));
  const done = () => { document.body.classList.remove('print-doc', 'print-eway'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
};

export function BillView({ id }: { id: string }) {
  useStore();
  const b = S.bills.find((x) => x.id === id);
  useEffect(() => { if (!b) go('bills'); }, [b]);
  if (!b) return null;
  const others = [...billsOf(b.dispatch), ...billsOfSvc(b.svc || '')].filter((y) => y.id !== b.id);
  const need = missing(b);
  const canReg = einvLinked() && !b.irn && needsIrn(b, gstinOf(b)) && (may('bills', 'create') || may('bills', 'edit'));
  return (
    <>
      <PageHead title={`${KIND[b.kind]} ${b.no}`} lead={`${C(b.party).name} · ₹${f2(b.total)} · ${dt(b.date)} · from ${b.svc ? `service bill ${b.svc}` : `dispatch ${b.dispatch}`}`}>
        <BackBtn fallback="bills" />
        <button className="ghost" onClick={() => printBillDoc()}><Icon n="print" />Print bill</button>
        {b.kind === 'tax' && b.eway ? <button className="ghost" onClick={() => printBillDoc(true)}><Icon n="print" />Print e-way bill</button> : null}
        {canReg ? <button onClick={() => registerDialog(b)}><Icon n="upload" />Get IRN{needsEway(b) ? ' and e-way bill' : ''}</button> : null}
        {b.kind === 'tax' && may('bills', 'edit') ? <button className="ghost" onClick={() => numbersDialog(b)}><Icon n="pencil" />IRN / e-way details</button> : null}
        {b.svc ? can('services') ? <button className="ghost" onClick={() => go('service-view/' + b.svc)}><Icon n="services" />Service bill {b.svc}</button> : null
          : <button className="ghost" onClick={() => go('dispatch-view/' + b.dispatch)}><Icon n="dispatch" />Dispatch {b.dispatch}</button>}
        {others.map((o) => <button key={o.id} className="ghost" onClick={() => go('bill-view/' + o.id)}><Icon n="reports" />{KIND[o.kind]} {o.no}</button>)}
        {may('bills', 'delete') ? <button className="danger" onClick={() => b.irn || b.eway ? toast(`${b.no} has ${b.irn ? 'an IRN' : 'an e-way bill'}. Cancel it on the government portal first, then clear it in IRN / e-way details.`, 'err') : confirmDialog({
          title: 'Delete bill', text: `Delete ${KIND[b.kind]} ${b.no}? The ${b.svc ? 'service bill' : 'dispatch'} can then be billed again. This cannot be undone.`, ok: 'Delete bill',
          onOk: () => { S.bills = S.bills.filter((y) => y !== b); commit(); toast(`${b.no} deleted`, 'ok'); goBack('bills'); },
        })}><Icon n="trash" />Delete bill</button> : null}
      </PageHead>
      {need.length ? <div className="alert a noprint" style={{ marginBottom: 16 }}>This invoice still needs {need.join(' and ')}.{einvLinked() ? '' : ' The government portal is not linked yet, so type them in IRN / e-way details.'}</div> : null}
      <div className="scroll billpage"><BillDoc b={b} /></div>
      {b.kind === 'tax' && b.eway ? <div className="scroll ewaypage"><EwayDoc b={b} /></div> : null}
    </>
  );
}

export function Bills() {
  useStore();
  const items: Item[] = S.bills.slice().reverse().map((b) => ({
    key: b.id, f: { party: b.party, kind: b.kind, date: b.date, company: b.company },
    text: [b.no, b.dispatch, b.svc || '', C(b.party).name, C(b.party).nick || '', b.vehicle, b.co.name].join(' '),
    node: (
      <tr><td><b>{b.no}</b></td><td>{KIND[b.kind]}</td><td>{dt(b.date)}</td><td>{pName(b.party)}</td><td>{b.co.name}</td><td>{b.dispatch || b.svc}</td><td>{b.vehicle || <span className="note">—</span>}</td>
        <td className="n">{f2(b.taxable)}</td><td className="n">{f2(b.igst + b.cgst + b.sgst)}</td><td className="n"><b>{f2(b.total)}</b></td>
        <td className="r"><button className="sm ghost" onClick={() => go('bill-view/' + b.id)}><Icon n="eye" />View</button></td></tr>
    ),
  }));
  const waiting = S.dispatches.filter((x) => x.state === 'Final' && !billsOf(x.id).length && calc(x.draft).lines.some((l) => +l.act > 0)).length;
  const svcWait = S.svcBills.filter((b) => !billsOfSvc(b.id).length).length;
  return (
    <>
      <PageHead title="Billing" lead="Tax Invoices and Bills of Supply, made from final dispatches and service bills.">
        <IOButtons name="bills" what="bills" head={['Bill no.', 'Type', 'Date', 'Party', 'Company', 'Dispatch / service bill', 'Vehicle', 'Taxable', 'Tax', 'TCS', 'Total']}
          rows={() => S.bills.map((b) => [b.no, KIND[b.kind], dt(b.date), C(b.party).name, b.co.name, b.dispatch || b.svc, b.vehicle, b.taxable, b.igst + b.cgst + b.sgst, b.tcs, b.total])} />
      </PageHead>
      {waiting ? <div className="alert a" style={{ marginBottom: 16 }}>{waiting} final dispatch{waiting > 1 ? 'es are' : ' is'} not billed yet. Open the dispatch and click Billing. <a href="#dispatch">Dispatch summary</a></div> : null}
      {svcWait && can('services') ? <div className="alert a" style={{ marginBottom: 16 }}>{svcWait} service bill{svcWait > 1 ? 's are' : ' is'} not billed yet. <a href="#services">Service summary</a></div> : null}
      <ListPage k="bills" ph="Search by bill no., party, dispatch, service bill or vehicle…" title="Bills" what="bills" ncol={11} empty="No bills yet. Open a final dispatch or a service bill and click Billing." items={items}
        head={<tr><th>Bill no.</th><th>Type</th><th>Date</th><th>Party</th><th>Company</th><th>Dispatch / service bill</th><th>Vehicle</th><th className="n">Taxable (₹)</th><th className="n">Tax (₹)</th><th className="n">Total (₹)</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'kind', label: 'Type', all: 'All types', opts: [['tax', 'Tax Invoice'], ['supply', 'Bill of Supply']] },
          { k: 'company', label: 'Company', all: 'All companies', opts: S.companies.map((c) => [c.id, c.name]) },
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) },
          { k: 'date', label: 'Date', type: 'range' },
        ]} />
    </>
  );
}
