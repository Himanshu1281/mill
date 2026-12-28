import { useEffect, useMemo, useState } from 'react';
import { commit, S, useStore } from '../data/store';
import {
  overLift,
  B, bal, BASIS, C, calc, defaultDraft, EDIT_HOURS, editLeft, newDraft, P, partyOpts, pName, sampleDraft, saveDispatch, TYPE, qtyText, V,
  billRows, fitsLoad, loadOf, NO_MIX, qtlToTon, saudaDates, tonToQtl, MILL, myName, senderOf, toggleSchedule, waSend, waText, dispatchDiff, nextApprovalId, releaseSchedules,
} from '../data/logic';
import { isAdminLogin } from './Approvals';
import { billingDialog } from './Billing';
import { billsOf, KIND } from '../data/billing';
import type { Dispatch, DispatchDraft, DraftLine, WaTo } from '../data/types';
import { clone, dt, f0, f2, f3, phoneOk, r2, today } from '../lib/format';
import { can, go, goBack, may } from '../lib/router';
import { BackBtn } from '../ui/Back';
import { RecIds, SaudaIds } from './Sauda';
import { Combo } from '../ui/Combo';
import { blockedDialog, confirmDialog, DL, formDialog, Icon, NumIn, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { clearSearches, IOButtons, ListPage, type Item } from '../ui/ListPage';

const WA_TO: WaTo[] = ['Party', 'Broker', 'Admin group'];
const waSentText = (x: Dispatch) => [...new Set((x.wa || []).map((w) => w.to))].join(', ');
const leftText = (ms: number) => { const m = Math.max(0, Math.round(ms / 6e4)); return `${Math.floor(m / 60)}h ${m % 60}m`; };
/** when a dispatch was first saved, "19-12-2026 16:53"; older ones only know when they were made final */
const createdText = (x: Dispatch) => {
  const ms = x.created ?? x.finalAt;
  if (!ms) return dt(x.date);
  const n = new Date(ms);
  return `${dt(ymdOf(n))} ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
};
const ymdOf = (n: Date) => `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
const stateTag = (x: Dispatch) => (x.state === 'Draft' ? <Tag t="Draft" c="a" /> : x.state === 'Cancelled' ? <Tag t="Cancelled" c="w" /> : <Tag t="Final" c="o" />);
/* Time left to correct a dispatch: the admin has no time limit (to put right a wrong party, say); a cancelled one is closed */
const fixLeft = (x: Dispatch) => (x.state === 'Cancelled' ? 0 : x.state !== 'Draft' && isAdminLogin() ? Infinity : editLeft(x));
/* Sender's name at the top of the dispatch summary: the mill's name when the dispatch is made, changed afterwards here */
const senderDialog = (x: Dispatch) => formDialog({
  title: `Sender's name · ${x.id}`, desc: 'Shown at the top of the dispatch summary and its WhatsApp message.', size: 'sm', submit: 'Save',
  fields: [{ k: 'sender', label: "Sender's name (optional)", value: senderOf(x.draft), ph: 'Leave blank for no name' }],
  save: (v) => {
    /* blank: no name at the top (null); the mill's name: back to the default */
    const was = senderOf(x.draft), now = (v.sender || '').trim();
    if (now === was) return 'No change';
    x.draft.sender = !now ? null : now === MILL ? '' : now;
    (x.edits = x.edits || []).push({ at: today(), t: `Sender's name changed by ${myName()}: ${was || '(blank)'} → ${now || '(blank)'}` });
    commit();
    return `Sender's name of ${x.id} saved`;
  },
});
const DISP_CANCEL = ['Wrong party', 'Wrong sauda or schedule', 'Truck did not go', 'Entered twice', 'Party refused the goods'];
/** Admin: cancel a final dispatch. Its bags go back to the sauda, its schedules can be dispatched again; recorded on Approvals. */
const cancelDispatch = (x: Dispatch) => billsOf(x.id).length
  ? toast(`Dispatch ${x.id} is billed (${billsOf(x.id).map((b) => b.no).join(", ")}). Delete its bill first, then cancel.`, "err")
  : confirmDialog({
  title: `Cancel dispatch ${x.id}?`, text: `${x.bags ? f0(x.bags) + ' bags' : f2(x.weight) + ' qtl'} go back to sauda ${x.sauda} and its loading schedules can be dispatched again. The dispatch stays in the list, marked Cancelled.`,
  ok: 'Yes, cancel dispatch', cancel: 'No', reason: 'Reason for cancelling', reasons: DISP_CANCEL,
  onOk: (why) => {
    x.state = 'Cancelled';
    x.cancelled = { at: today(), by: myName(), why };
    releaseSchedules(x.draft.schs);
    (x.edits = x.edits || []).push({ at: today(), t: `Cancelled by ${myName()}: ${why}` });
    S.approvals.push({ id: nextApprovalId(), kind: 'Dispatch cancel', sauda: x.sauda, ref: x.id, from: 'Dispatch', at: today(), status: 'Approved',
      lines: [`${C(x.party).name} · ${x.truck} · ${x.bags ? f0(x.bags) + ' bags' : f2(x.weight) + ' qtl'} · ₹${f2(calc(x.draft).receive)}`, `Cancelled by ${myName()} (admin)`], reason: why });
    commit();
    toast(`Dispatch ${x.id} cancelled`, 'ok');
  },
});

export function DispatchList() {
  useStore();
  const items: Item[] = S.dispatches.slice().reverse().map((x) => ({
    key: x.id,
    f: { party: x.party, state: x.state || 'Final', wa: x.wa?.length ? 'Sent' : 'Not sent', date: x.date },
    text: [x.id, dt(x.date), x.draft.maker || '', C(x.party).name, C(x.party).nick || '', x.truck, x.sauda, x.sch || '', x.state || 'Final'].join(' '),
    node: (
      <tr><td><b>{x.id}</b></td><td>{dt(x.date)}</td><td>{createdText(x) || <span className="note">—</span>}</td><td>{x.draft.maker || <span className="note">—</span>}</td><td>{pName(x.party)}</td><td>{x.truck || <span className="note">—</span>}</td><td>{x.sauda}</td><td>{saudaDates(x.sauda) || <span className="note">—</span>}</td>
        <td className="n">{x.bags ? f0(x.bags) : <span className="note">—</span>}</td><td className="n">{f2(x.weight)}</td><td className="n">{f2(calc(x.draft).receive)}</td>
        <td><span className="cellrow">{stateTag(x)}{calc(x.draft).lines.some(isEdited) ? <Tag t="edited lines" c="w" /> : null}{x.state === 'Final' && editLeft(x) > 0 && !isAdminLogin() ? <span className="note">editable {leftText(editLeft(x))}</span> : null}</span></td>
        <td>{x.wa?.length ? <span className="cellrow"><Tag t="Sent" c="o" /><span className="note">{waSentText(x)}</span></span> : x.state === 'Draft' ? <span className="note">—</span> : <Tag t="Not sent" c="a" />}</td>
        <td className="r"><div className="row nw">
          <button className="sm ghost" onClick={() => go('dispatch-view/' + x.id)}><Icon n="eye" />View</button>
          {x.state === 'Draft' ? (can('dispatch-new') ? <button className="sm" onClick={() => dispOpen(x.id)}><Icon n="pencil" />Continue</button> : null)
            : x.state === 'Cancelled' ? null : <button className="sm ghost" onClick={() => waDialog(x)}><Icon n="send" />WhatsApp</button>}
        </div></td></tr>
    ),
  }));
  return (
    <>
      <PageHead title="Dispatch summary" lead="Loading, freight and bill for each truck.">
        <IOButtons name="dispatches" what="dispatches"
          head={['Dispatch', 'Status', 'Dispatch date', 'Party', 'Bill to', 'Truck', 'Sauda', 'Sauda date', 'Schedule', 'Bags', 'Weight (qtl)', 'Freight to be deducted', 'Freight to be added', 'Bill amount', 'CD', 'Grand total', 'Amount to receive', 'Driver', 'Driver phone', 'WhatsApp sent to', 'Created on', 'Created by', 'Checked by']}
          rows={() => S.dispatches.map((x) => {
            const c = calc(x.draft);
            return [x.id, x.state || 'Final', dt(x.date), C(x.party).name, C(x.draft.billTo).name, x.truck, x.sauda, saudaDates(x.sauda), x.sch || '', x.bags || '', x.weight, r2(c.toPay), r2(c.frAdd), r2(c.bill), c.cd, c.grand, c.receive, x.draft.driver || '', x.draft.driverPh || '',
              waSentText(x), createdText(x), x.draft.maker || '', x.draft.checker || ''];
          })} />
        {may('dispatch', 'create') ? <button onClick={() => dispOpen()}><Icon n="plus" />Create New Dispatch</button> : null}
      </PageHead>
      <ListPage k="dispatch" ph="Search dispatches by number, party, truck or sauda…" title="Dispatches" what="dispatches" ncol={14} empty="No dispatches yet." items={items}
        note={`Drafts change nothing until made final. A final dispatch can be corrected for ${EDIT_HOURS} hours after it is saved.`}
        head={<tr><th>Dispatch</th><th>Dispatch date</th><th>Created on</th><th>Created by</th><th>Party</th><th>Truck</th><th>Sauda</th><th>Sauda date</th><th className="n">Bags</th><th className="n">Weight (qtl)</th><th className="n">Amount to receive (₹)</th><th>Status</th><th>WhatsApp</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) },
          { k: 'state', label: 'Status', all: 'All', opts: [['Final', 'Final'], ['Draft', 'Draft']] },
          { k: 'wa', label: 'WhatsApp', all: 'All', opts: [['Sent', 'Sent'], ['Not sent', 'Not sent']] },
          { k: 'date', label: 'Dispatch date', type: 'range' },
        ]} />
    </>
  );
}

/* ---------- Send the summary on WhatsApp, now or later; resend any time ---------- */
export const waDialog = (x0: Dispatch) => openDialog({
  title: `Send ${x0.id} on WhatsApp`, desc: 'Choose who gets the dispatch summary. Sent before? You can send it again.', size: 'md',
  body: (close) => <WaBody x={S.dispatches.find((y) => y.id === x0.id) || x0} close={close} />,
});
function WaBody({ x, close }: { x: Dispatch; close: () => void }) {
  const c = calc(x.draft);
  const brs = [...new Set(c.sds.map((s) => s.broker).filter(Boolean))].map((b) => B(b));
  const [to, setTo] = useState<WaTo[]>(['Party']);
  const [pdf, setPdf] = useState(true);
  const who: Record<WaTo, string> = {
    Party: `${C(x.party).name}${C(x.party).phone ? ' · ' + C(x.party).phone : ''}`,
    Broker: brs.length ? brs.map((br) => `${br.name}${br.phone ? ' · ' + br.phone : ''}`).join(', ') : 'No broker on this sauda',
    'Admin group': 'Company WhatsApp group',
  };
  const send = () => {
    if (!to.length) return toast('Choose who to send it to');
    waSend(x, to);
    commit();
    close();
    toast(`Dispatch summary sent to ${to.join(', ')}${pdf ? ' with the PDF' : ''} (simulated)`);
  };
  return (
    <>
      <div className="dlg-body">
        <div className="radio col">
          {WA_TO.map((t) => (
            <label key={t}><input type="checkbox" disabled={t === 'Broker' && !brs.length} checked={to.includes(t)}
              onChange={(e) => setTo(e.target.checked ? [...to, t] : to.filter((y) => y !== t))} /><b>{t}</b>&nbsp;<span className="note">{who[t]}</span></label>
          ))}
        </div>
        <h4 style={{ margin: '16px 0 6px' }}>Sent before</h4>
        {x.wa?.length ? x.wa.map((w, i) => <div key={i} className="note">{w.to} · {w.at}</div>) : <p className="note" style={{ margin: 0 }}>Not sent yet.</p>}
        <h4 style={{ margin: '16px 0 6px' }}>Message</h4>
        <pre className="wamsg">{waText(x)}</pre>
        <div className="radio" style={{ marginTop: 10 }}>
          <label><input type="checkbox" checked={pdf} onChange={(e) => setPdf(e.target.checked)} />Attach the dispatch summary as a PDF</label>
          <button type="button" className="sm ghost" onClick={() => printBill(x.id)}><Icon n="print" />Print Dispatch Summary</button>
        </div>
      </div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button><button onClick={send}><Icon n="send" />Send</button></div>
    </>
  );
}

/** Print Dispatch Summary: prints (or saves as PDF) only the dispatch summary sheet, nothing else on the page. */
export const printBill = (id: string, what: 'bill' | 'sheet' = 'bill') => {
  if (!location.hash.startsWith('#dispatch-view/' + id)) { go('dispatch-view/' + id); setTimeout(() => printBill(id, what), 400); return; }
  const cls = what === 'sheet' ? 'print-sheet' : 'print-bill';
  document.body.classList.add(cls);
  const done = () => { document.body.classList.remove(cls); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
};
const nowText = () => { const n = new Date(); return `${dt(today())} ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`; };
/** who changed a dispatch line, and what */
/* An edited line: its rate typed over, its bags different from the schedule, or a logged change. Shown tinted in the form and on the saved dispatch. */
type CLine = ReturnType<typeof calc>['lines'][number];
const isEdited = (l: CLine) => (l.ov !== '' && !l.smp) || (l.sch != null && +l.act !== +l.sch) || !!l.eds?.length;
/** "edited 2 times": the count; who, when and what open on a click */
const edTimes = (n: number) => `edited ${n} time${n === 1 ? '' : 's'}`;
const EdTag = ({ l }: { l: CLine }) => l.eds?.length
  ? <> <button type="button" className="tagbtn noprint" title="See the edit history of this line" onClick={() => editsDialog(l.v.name, l.eds!)}><Tag t={edTimes(l.eds.length)} c="w" /></button></>
  : isEdited(l) ? <> <span className="noprint"><Tag t="edited" c="w" /></span></> : null;
const editsDialog = (name: string, eds: NonNullable<DraftLine['eds']>) => openDialog({
  title: `Edit history: ${name}`, desc: `Edited ${eds.length} time${eds.length === 1 ? '' : 's'}, oldest first.`, size: 'sm',
  body: (close) => <>
    <ol className="edlist">{eds.map((e, i) => <li key={i}><span className="note">{e.at} · {e.by}</span><br />{e.t}</li>)}</ol>
    <div className="dlg-foot"><button onClick={close}>OK</button></div>
  </>,
});

/** how many quintals one unit of the line is, to show a loose item's rates per quintal: 10 for loose (kept in tonnes), 1 for a bag */
const per = (l: CLine) => (l.v.unit === 'ton' ? l.v.qtl : 1);
/** bags, weight (qtl) and amount of a set of dispatch lines */
const tot = (ls: ReturnType<typeof calc>['lines']) => ({
  bags: ls.reduce((a, l) => a + (l.v.unit === 'bag' ? +l.act || 0 : 0), 0),
  wt: ls.reduce((a, l) => a + l.wt, 0),
  amt: ls.reduce((a, l) => a + l.amt, 0),
});

/* ---------- Admin: change the cash discount while making the dispatch ----------
   The CD comes from the party master. If it needs changing for this bill, an admin changes it here, before the
   dispatch is created and sent, with a reason; the reason is saved in the dispatch's Corrections log. */
const cdText = (p: number, days: number) => (p ? `${p}% if paid within ${days || '—'} days` : 'no CD');
const cdDialog = (cur: { cdPct: number; cdDays: number; bill: number }, party: string, apply: (p: number, days: number, note: string) => void) => formDialog({
  title: 'Change CD for this dispatch',
  desc: `Admin only. From the party master: ${cdText(cur.cdPct, cur.cdDays)}. The party master is not changed.`,
  submit: 'Use this CD', size: 'sm',
  fields: [
    { k: 'cd', label: 'Cash discount, CD (%)', type: 'number', step: '0.1', value: cur.cdPct },
    { k: 'days', label: 'CD if paid within (days)', type: 'number', value: cur.cdDays || '' },
    { k: 'why', label: 'Reason for the change', req: true, span: true, ph: `e.g. agreed 1% with ${party} on the phone` },
  ],
  save: (v) => {
    const p = +v.cd || 0, days = +v.days || 0;
    if (p < 0 || p > 100) return { err: 'CD should be between 0 and 100%' };
    if (p === cur.cdPct && days === cur.cdDays) return { err: 'Nothing changed' };
    apply(p, days, `CD changed by admin: ${cdText(cur.cdPct, cur.cdDays)} → ${cdText(p, days)}. Reason: ${v.why}`);
    return `CD for this dispatch set to ${cdText(p, days)}`;
  },
});

/* ---------- Create / continue / correct a dispatch: a full page ----------
   #dispatch-new            a new dispatch
   #dispatch-new/L-0412     from a loading schedule
   #dispatch-new/sample     the Excel check (UK06 CB 7977)
   #dispatch-new/D-102      continue a draft, or correct a final dispatch */
export const dispOpen = (arg = '') => go('dispatch-new' + (arg ? '/' + arg : ''));

export function DispatchNew({ arg }: { arg: string }) {
  useStore();
  const x = arg.startsWith('D-') ? S.dispatches.find((y) => y.id === arg) : undefined;
  const back = () => goBack(x ? 'dispatch-view/' + x.id : 'dispatch');
  const init = useMemo(() => (x ? (x.state === 'Draft' ? { ...x.draft, dp: 2 as const } : x.draft) : arg === 'sample' ? sampleDraft() : arg ? newDraft(arg) : defaultDraft()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [arg]);
  if (arg.startsWith('D-') && !x) return <><PageHead title="Dispatch not found" /><BackBtn fallback="dispatch" /></>;
  if (arg.startsWith('L-') && !S.schedules.some((l) => l.id === arg))
    return <><PageHead title="Loading schedule not found" lead={`No loading schedule ${arg}. It may have been deleted.`} /><BackBtn fallback="schedule" /></>;
  if (x && x.state !== 'Draft' && fixLeft(x) <= 0)
    return <><PageHead title={`Dispatch ${x.id} can't be corrected`} lead={x.state === 'Cancelled' ? 'It has been cancelled.' : `Its ${EDIT_HOURS}-hour correction window has closed.`}><BackBtn fallback={'dispatch-view/' + x.id} /></PageHead></>;
  const title = !x ? 'Create New Dispatch' : x.state === 'Draft' ? `Draft ${x.id}` : `Correct dispatch ${x.id}`;
  const lead = !x || x.state === 'Draft' ? 'Loading, freight and bill for one truck.'
    : fixLeft(x) === Infinity ? 'As admin you can correct it at any time, the party too. The change is recorded on Approvals.' : `Can be corrected for ${leftText(editLeft(x))}.`;
  return (
    <>
      <PageHead title={title} lead={lead}>
        <BackBtn fallback={x ? 'dispatch-view/' + x.id : 'dispatch'} />
      </PageHead>
      <DispForm key={arg} init={init} close={back} editId={x?.id} />
    </>
  );
}

const num = (v: string) => (v === '' ? '' : +v);

function DispForm({ init, close, editId }: { init: DispatchDraft; close: () => void; editId?: string }) {
  const [d, setD] = useState<DispatchDraft>(() => clone(init));
  const set = (p: Partial<DispatchDraft>) => setD((x) => ({ ...x, ...p }));
  const setLine = (i: number, p: Partial<DispatchDraft['lines'][number]>) => set({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const ex = editId ? S.dispatches.find((y) => y.id === editId) : undefined;
  const fixing = ex?.state === 'Final';
  /* the admin may correct the party, schedules and sauda of a saved dispatch; others can't */
  const locked = fixing && !isAdminLogin();
  const c = calc(d);
  /* the schedules in this truck, and the party's schedules that can still go in it */
  const picked = d.schs.map((id) => S.schedules.find((x) => x.id === id)).filter((l): l is NonNullable<typeof l> => !!l);
  const schs = S.schedules.filter((l) => l.party === d.party && (l.status !== 'Dispatched' || d.schs.includes(l.id)));
  const [addV, setAddV] = useState(S.variants[0]?.id || '');
  const [addSm, setAddSm] = useState(S.variants[0]?.id || '');
  const diff = r2(c.bill - c.grand);
  /* Freight per bag is rounded to paise, as in your Excel, so the two totals can differ by up to half a paisa a bag, plus the round off. */
  const recon = Math.abs(diff) <= 1 + (c.bags + (d.dp === 2 ? c.lines.reduce((a, l) => a + (l.v.unit === 'ton' ? l.wt : 0), 0) : 0)) * 0.005;
  const over = c.lines.filter((l) => l.sch && Math.abs((+l.act - l.sch) / l.sch) > 0.05);
  const multi = c.sds.length > 1;
  /* a truck is loose or bagged, never both: once one kind is on it, only that kind can be added */
  const load = loadOf(c.lines.map((l) => l.v)), loose = load === 'loose';
  const canAdd = S.variants.filter((v) => fitsLoad(v, load)).map((v) => ({ v: v.id, t: v.name }));
  const addPick = canAdd.some((o) => o.v === addV) ? addV : canAdd[0]?.v || '', smPick = canAdd.some((o) => o.v === addSm) ? addSm : canAdd[0]?.v || '';
  /* items and samples are shown in separate tables; both go in the bill */
  const itm = c.lines.filter((l) => !l.smp), smpL = c.lines.filter((l) => l.smp);
  /* a line is shown as edited when its rate was changed or its bags differ from the schedule; the log says who and what */
  const edited = isEdited;
  const logLine = (i: number, what: string, patch: Partial<DraftLine> = {}) =>
    set({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...patch, eds: [...(l.eds || []), { at: nowText(), by: myName(), t: what }] } : l)) });
  const brokers = [...new Set(c.sds.map((s) => s.broker).filter(Boolean))];
  const forParty = (p: string) => Object.assign(newDraft(''), { party: p, billTo: p, gst: C(p).gst, ...(fixing ? { maker: d.maker, sender: d.sender, date: d.date, truck: d.truck, driver: d.driver, driverPh: d.driverPh } : {}) });

  const save = (state: 'Draft' | 'Final') => {
    /* Created by is the person signed in when the dispatch is first saved; a draft or correction keeps it */
    if (!d.maker?.trim()) d.maker = myName();
    if (c.lines.some((l) => +l.act < 0)) return toast("Quantities can't be negative");
    if (load === 'mixed') return void blockedDialog('Loose and bagged items together', NO_MIX);
    if (state === 'Final') {
      if (!c.sds.length) return toast('Select a sauda first');
      if (!d.truck) return toast('Enter the truck number');
      if (!c.lines.length) return toast('Add at least one item');
      if (!c.lines.some((l) => +l.act > 0)) return toast(loose ? 'Enter the actual quintals loaded' : 'Enter the actual bags loaded');
      if (d.driverPh && !phoneOk(d.driverPh)) return toast('Driver phone should be a phone number (10 to 13 digits)');
      if (c.lines.some((l) => +l.act < 0 || (l.ov !== '' && +l.ov < 0))) return toast("Quantities and rates can't be negative");
      if ([d.weight, d.frRate, d.adv, d.bal, d.tcs].some((v) => +v < 0)) return toast("Freight, weight and TCS can't be negative");
      const badSmp = c.lines.find((l) => l.smp && (!+l.act || !+l.base));
      if (badSmp) return toast(`Enter the quantity and rate for the sample ${badSmp.v.name}`);
      /* No dispatch of an item the sauda doesn't have: edit the sauda first (it goes for approval). */
      const notIn = c.lines.find((l) => l.sx && !l.smp && !l.si);
      if (notIn) return toast(`${notIn.v.name} is not in sauda ${notIn.sx!.id}. Edit the sauda to add it (it goes for approval), then dispatch.`);
      const over = overLift(d, editId || undefined);
      if (over) return blockedDialog('More than the sauda has left', over);
      if (fixing && ex && fixLeft(ex) <= 0) return toast(`The ${EDIT_HOURS}-hour correction window for ${ex.id} has closed`);
      for (const l of picked.filter((y) => !fixing || !ex?.draft.schs.includes(y.id))) {
        if (!l.sauda) return toast(`${l.id} has no sauda linked yet`);
        if (l && l.status === 'Dispatched') return toast(`${l.id} is already dispatched`);
        if (l && l.status !== 'Approved') return toast(`${l.id} is waiting for approval`);
      }
    }
    clearSearches();
    const to = state === 'Final' && !fixing ? d.waTo || [] : [];
    const prevNote = ex?.draft.cdNote;
    const before = fixing && ex ? clone(ex.draft) : null;
    const id = saveDispatch({ ...clone(d), waTo: [] }, state, editId);
    const rec = S.dispatches.find((y) => y.id === id)!;
    if (fixing && before) {
      /* audit: what changed, who changed it; an admin's correction is also recorded on Approvals */
      const ch = dispatchDiff(before, rec.draft);
      (rec.edits = rec.edits || []).push({ at: today(), t: `Corrected by ${myName()}${ch.length ? ': ' + ch.join('; ') : ''}` });
      if (isAdminLogin()) S.approvals.push({ id: nextApprovalId(), kind: 'Dispatch edit', sauda: rec.sauda, ref: id, from: 'Dispatch', at: today(), status: 'Approved',
        lines: [...(ch.length ? ch : ['Lines, rates or freight corrected']), `Corrected by ${myName()} (admin)`] });
    }
    if (d.cdNote && d.cdNote !== prevNote) (rec.edits = rec.edits || []).push({ at: today(), t: d.cdNote });
    if (to.length) waSend(rec, to);
    commit();
    go('dispatch-view/' + id);
    toast(state === 'Draft' ? `Draft ${id} saved. It changes nothing until made final.`
      : fixing ? `Dispatch ${id} corrected` : `Dispatch ${id} created · to receive ₹${f2(c.receive)}${to.length ? ` · WhatsApp sent to ${to.join(', ')} (simulated)` : ''}`);
  };

  const field = (label: string, k: keyof DispatchDraft, o: { type?: string; step?: string; ph?: string; numeric?: boolean } = {}) => (
    <label>{label}<input type={o.type || 'text'} step={o.step} placeholder={o.ph} inputMode={o.numeric ? 'decimal' : undefined} min={o.numeric ? 0 : undefined}
      value={(d[k] ?? '') as string | number} onChange={(e) => set({ [k]: o.numeric ? num(e.target.value) : e.target.value } as Partial<DispatchDraft>)} /></label>
  );
  const pOpts = partyOpts();
  const loadIn = (l: (typeof schs)[number]) => l.items.map((i) => V(i.v));
  const pickSch = (id: string) => {
    const l = S.schedules.find((x) => x.id === id);
    if (l && !d.schs.includes(id) && d.lines.length && loadOf([...c.lines.map((x) => x.v), ...loadIn(l)]) === 'mixed') return void blockedDialog(`Can't add ${id}`, `${id} has ${loadOf(loadIn(l)) === 'loose' ? 'loose' : 'bagged'} items and this truck has ${loose ? 'loose' : 'bagged'} items. ${NO_MIX}`);
    setD(toggleSchedule(d, id));
  };
  const schText = (l: (typeof schs)[number]) => `${l.id}${loadOf(loadIn(l)) === 'loose' ? ' (loose)' : ''} · ${l.sauda || 'no sauda'} · ${dt(l.date)} · ${l.status}`;
  return (
    <>
      <div>
        <p className="note" style={{ margin: '0 0 12px' }}>{d.schs.length ? `From loading schedule${d.schs.length > 1 ? 's' : ''} ${d.schs.join(' + ')}` : 'Entered directly, without a loading schedule'}</p>
        {locked ? <div className="alert a">Correcting a saved dispatch: party, schedules and sauda are locked.</div> : fixing ? <div className="alert a">Admin correction: the party, schedules and sauda can be changed too. Changing the party clears the items, so pick its schedules or sauda again.</div> : null}
        {!fixing ? picked.filter((l) => l.status === 'Dispatched').map((l) => <div key={l.id} className="alert a">Schedule {l.id} is already dispatched. This copy is for checking the formulas and can't be saved again.</div>) : null}
        {picked.filter((l) => l.status === 'Waiting for approval').map((l) => <div key={l.id} className="alert">Schedule {l.id} is waiting for approval. It can be dispatched once approved.</div>)}
        {picked.filter((l) => !l.sauda).map((l) => <div key={l.id} className="alert">Schedule {l.id} has no sauda linked. Link one (open the schedule) before dispatch.</div>)}
        <section className="card">
          <h3 className="ih"><Icon n="dispatch" />Dispatch details</h3>
          <div className="grid">
            <label>Party *<Combo noun="party" label="Party" value={d.party} disabled={locked} options={pOpts} onChange={(v) => setD(forParty(v))} /></label>
            <label className="w2">Loading schedules (one or more)<Combo noun="schedule" label="Loading schedules" value="" multi={d.schs} disabled={locked}
              placeholder="None, enter directly" options={schs.map((l) => ({ v: l.id, t: schText(l) }))}
              onChange={pickSch} /></label>
            <label>Sauda *<Combo noun="sauda" label="Sauda" value={c.sds.length > 1 ? '' : d.sauda} placeholder={c.sds.length > 1 ? c.sds.map((s) => s.id).join(', ') : 'Select sauda'} disabled={locked || picked.some((l) => !!l.sauda)}
              options={S.saudas.filter((s) => s.party === d.party && (s.status === 'Open' || s.id === d.sauda)).map((s) => ({ v: s.id, t: s.id }))}
              onChange={(v) => set({ sauda: v, lines: d.lines.map((l) => (l.from ? l : { ...l, sd: v })) })} /></label>
            <label>Broker<input disabled value={brokers.map((b) => B(b).name).join(', ') || 'Direct, no broker'} /></label>
            <label>Bill to<Combo noun="party" label="Bill to" value={d.billTo} options={pOpts} onChange={(v) => set({ billTo: v })} /></label>
            <label>Ship to<Combo noun="party" label="Ship to" value={d.shipTo} pinned={[{ v: 'SAME', t: 'Same as bill to' }]} options={pOpts} onChange={(v) => set({ shipTo: v })} /></label>
            {field('Truck number *', 'truck', { ph: 'e.g. UP14 AB 1234' })}
            <label>PO no(s).<input value={d.po ?? c.sds.map((s) => s.po).filter(Boolean).join(', ')} placeholder="From the sauda; more than one: separate with commas" onChange={(e) => set({ po: e.target.value })} /></label>
            <label>ASN no.<input value={d.asn || ''} placeholder="Optional" onChange={(e) => set({ asn: e.target.value })} /></label>
            {field('Dispatch date *', 'date', { type: 'date' })}
            <label>Created by<input disabled value={d.maker || myName()} title="Filled from the login" /></label>
          </div>
          <div className="facts" style={{ marginTop: 12 }}>
            <div><span className="note">Items weight</span><b>{f2(tot(itm).wt)} qtl</b><span className="note">{loose ? 'loose' : `${f0(tot(itm).bags)} bags`}</span></div>
            <div><span className="note">Samples weight</span><b>{f2(tot(smpL).wt)} qtl</b><span className="note">{loose ? 'loose' : `${f0(tot(smpL).bags)} bags`}</span></div>
            <div><span className="note">Total weight</span><b>{f2(c.totWt)} qtl</b><span className="note">{f2(c.totWt / 10)} t, used as the truck weight in Freight</span></div>
          </div>
          <div className="note" style={{ marginTop: 10 }}>
            {c.sds.length ? c.sds.map((s) => (
              <div key={s.id}>Sauda {s.id} · {TYPE[s.type]} · {s.terms} · balance {qtyText(s, bal(s).u)} ({f0(Math.max(0, bal(s).t))} t) · {B(s.broker).name || 'Direct'}</div>
            )) : <Tag t="Select a sauda: dispatch is the last step and needs one" c="w" />}
            {d.schs.length > 1 ? <div>{d.schs.length} schedules in one truck: one bill, freight once. Each item takes its rate from, and is deducted from, its own sauda.</div>
              : d.schs.length && !fixing ? <div>More schedules of this party going in the same truck? Tick them all in Loading schedules.</div> : null}
          </div>
        </section>
        <section className="card">
          <h3 className="ih"><Icon n="truck" />{d.own && !c.exmill ? 'Freight, paid by us' : 'Freight to be deducted'}</h3>
          {c.exmill ? (
            <>
              <div className="alert a" style={{ marginTop: 12 }}>{multi ? 'Every sauda in this truck is Ex-Mill' : 'Ex-Mill sauda'}: the party arranges the truck, so freight stays blank and locked.</div>
              <div className="grid" style={{ marginTop: 12 }}>
                {['Truck weight (qtl)', 'Freight rate (₹/qtl)', 'Advance (₹)', 'Balance held till delivery (₹)'].map((x) => <label key={x}>{x}<input disabled value="" placeholder="Ex-Mill" /></label>)}
                {field('GST on taxable items (%)', 'gst', { type: 'number', step: '0.5', numeric: true })}
                {field('Driver name', 'driver', { ph: 'Optional' })}
                {field('Driver phone', 'driverPh', { ph: "Optional, goes in the party's WhatsApp" })}
              </div>
            </>
          ) : (
            <>
              <div className="grid">
                <label>Truck weight (qtl)<input type="number" min={0} inputMode="decimal" value={d.weight === '' || d.weight == null ? r2(c.totWt) : d.weight}
                  onChange={(e) => set({ weight: e.target.value })} />
                  <span className="note">{d.weight === '' || d.weight == null ? 'From the items, total weight' : <>Changed by hand · <button className="linkbtn" onClick={() => set({ weight: '' })}>use the items' weight ({f2(c.totWt)})</button></>}</span></label>
                {field('Freight rate (₹/qtl)', 'frRate', { type: 'number', numeric: true })}
                {field('Advance (₹)', 'adv', { type: 'number', numeric: true })}
                {field('Balance held till delivery (₹)', 'bal', { type: 'number', numeric: true })}
                {field('GST on taxable items (%)', 'gst', { type: 'number', step: '0.5', numeric: true })}
                {field('Driver name', 'driver', { ph: 'Optional' })}
                {field('Driver phone', 'driverPh', { ph: "Optional, goes in the party's WhatsApp" })}
              </div>
              <div style={{ marginTop: 14 }}>
                <b>Who pays the trucker?</b>
                <div className="radio col fropts" style={{ marginTop: 6 }} role="radiogroup" aria-label="Who pays the trucker">
                  <label><input type="radio" name="frpay" checked={!d.own} onChange={() => set({ own: false })} /><span><b>Party pays the trucker</b><span className="note">the freight is deducted from the party's bill</span></span></label>
                  <label><input type="radio" name="frpay" checked={!!d.own} onChange={() => set({ own: true })} /><span><b>We pay the trucker</b><span className="note">not charged to the party, e.g. Maida Loose in bulkers</span></span></label>
                </div>
              </div>
              <div style={{ marginTop: 12 }}>
                {d.own ? (
                  <>
                    <div className="facts">
                      <div><span className="note">Freight total (we pay)</span><b>₹{f2(c.frTotal)}</b></div>
                      <div><span className="note">Advance + balance</span><b>₹{f2((+d.adv || 0) + (+d.bal || 0))}</b></div>
                      <div><span className="note">To pay by party</span><b>₹0.00</b></div>
                    </div>
                    <div className="formula">We pay the trucker, so nothing is deducted from the bill.</div>
                  </>
                ) : (
                  <>
                    <div className="facts">
                      <div><span className="note">Freight total</span><b>₹{f2(c.frTotal)}</b></div>
                      <div><span className="note">Freight to be deducted (party pays trucker)</span><b>₹{f2(c.toPay)}</b></div>
                      <div><span className="note">To pay per qtl</span><b>₹{(d.dp === 2 ? f2 : f3)(c.perQ)}</b></div>
                    </div>
                    <div className="formula">To pay = weight × rate − advance − balance = {f2(c.truckWt)} × {f0(d.frRate)} − {f0(d.adv)} − {f0(d.bal)}</div>
                  </>
                )}
              </div>
            </>
          )}
        </section>
        <section className="card">
          <h3 className="ih"><Icon n="products" />Item-wise details</h3>
          <p className="note">{loose ? 'Scheduled quintals come from the loading schedule; enter the actual quintals loaded.' : 'Scheduled bags come from the loading schedule; enter the actual bags loaded.'} The sauda rate can be changed here if needed.{load && load !== 'mixed' ? ` This truck has ${loose ? 'loose' : 'bagged'} items, so only ${loose ? 'loose' : 'bagged'} items can be added.` : ''}</p>
          {load === 'mixed' ? <div className="alert">{NO_MIX} Remove one kind to save.</div> : null}
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Item (variant)</th>{loose ? null : <th className="n">Bag weight (qtl)</th>}<th className="n">Scheduled ({loose ? 'quintal' : 'bags'})</th><th className="n">Actual ({loose ? 'quintal' : 'bags'})</th><th className="n">Sauda rate (₹)</th>
                {loose ? null : <th className="n">Katte (₹)</th>}<th className="n">Rate/{loose ? 'quintal' : 'unit'} (₹)</th><th className="n">Rate + GST (₹)</th><th className="n">Freight/{loose ? 'quintal' : 'bag'} (₹)</th><th className="n">Net rate (₹)</th><th className="n">Amount (₹)</th><th></th></tr></thead>
              <tbody>
                {c.lines.map((l, i) => {
                  if (l.smp) return null;
                  const df = l.sch ? ((+l.act - l.sch) / l.sch) * 100 : 0;
                  const ton = l.v.unit === 'ton', show = (q: number | string) => (ton ? tonToQtl(q) : q);
                  const below = [ton ? `${loose ? '' : 'qtl · '}${f2(l.act)} t` : '', l.sch && df ? `${df > 0 ? '+' : ''}${f0(df)}%` : ''].filter(Boolean).join(' · ');
                  return (
                    <tr key={i} className={edited(l) ? 'edrow' : undefined}>
                      <td>{l.v.name}{l.eds?.length ? <> <button type="button" className="tagbtn" title="See the edit history of this line" onClick={() => editsDialog(l.v.name, l.eds!)}><Tag t={edTimes(l.eds.length)} c="a" /></button></> : null}{multi ? <span className="note"> · {l.sx?.id || d.sauda}</span> : null}{!l.si && l.sx ? <> <Tag t="Not in sauda" c="w" /></> : null}</td>
                      {loose ? null : <td className="n">{ton ? '' : l.v.qtl}</td>}
                      <td className="n"><span className="fld">{l.sch == null ? '—' : show(l.sch)}{ton && !loose && l.sch != null ? <span className="below">qtl</span> : null}</span></td>
                      <td className="n"><span className="fld"><input className="num" type="number" inputMode="decimal" min={0} aria-label="Actual" value={show(l.act)} onChange={(e) => setLine(i, { act: ton ? qtlToTon(e.target.value) : num(e.target.value) })}
                        onBlur={() => { const what = `Actual ${ton ? 'qtl' : 'bags'} ${show(l.act) || 0}${l.sch != null ? ` (scheduled ${show(l.sch)})` : ''}`; if ((l.sch == null || +l.act !== +l.sch) && l.eds?.[l.eds.length - 1]?.t !== what) logLine(i, what); }} />
                        {below ? <span className={'below' + (Math.abs(df) > 5 ? ' warn' : '')}>{below}</span> : null}</span></td>
                      <td className="n"><span className="fld"><NumIn className="num" aria-label="Sauda rate" value={l.ov !== '' ? l.ov : l.base}
                        onCommit={(v) => { const ov = v === '' || (l.si && +v === +l.si.rate) ? '' : +v; if (+(ov === '' ? l.si?.rate || 0 : ov) !== +l.base) logLine(i, `Sauda rate ₹${f2(l.base)} → ₹${f2(ov === '' ? l.si?.rate || 0 : ov)}`, { ov }); else setLine(i, { ov }); }} />
                        {l.ov !== '' ? <span className="below edited">edited</span> : l.si ? <span className="below">{BASIS[l.basis]?.[0]}</span> : null}</span></td>
                      {loose ? null : <td className="n">{l.katte ? <span className="fld">{f2(l.katte)}{l.v.packs ? <span className="below">{l.v.packs} packs</span> : null}</span> : ''}</td>}
                      <td className="n">{f3(l.rpu / per(l))}</td><td className="n">{l.rg != null ? f3(l.rg / per(l)) : ''}</td>
                      <td className="n">{f3(l.fpb / per(l))}</td><td className="n"><b>{f3(l.net / per(l))}</b></td><td className="n">{f2(l.amt)}</td>
                      <td><button className="sm ghost" aria-label="Remove item" onClick={() => set({ lines: d.lines.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td>
                    </tr>
                  );
                })}
                <tr className="total"><td data-l=""><b>Total</b></td>{loose ? null : <td></td>}<td className="n">{f0(itm.reduce((a, l) => a + (loose ? +tonToQtl(l.sch ?? 0) : l.v.unit === 'bag' ? +(l.sch ?? 0) || 0 : 0), 0))}</td><td className="n"><b>{f0(loose ? tot(itm).wt : tot(itm).bags)}</b></td>
                  <td colSpan={loose ? 5 : 6} className="n" data-l="Total weight"><span className="wide-only">Total weight </span><b>{f2(tot(itm).wt)} qtl</b> ({f2(tot(itm).wt / 10)} t)</td><td className="n"><b>{f2(tot(itm).amt)}</b></td><td></td></tr>
              </tbody>
            </table>
          </div>
          <div className="addrow">
            <Combo noun="variant" label="Item to add" value={addPick} options={canAdd} onChange={setAddV} style={{ maxWidth: 260 }} />
            <button className="sm ghost" onClick={() => addPick && set({ lines: [...d.lines, { v: addPick, sch: null, act: 0, ov: '', sd: d.sauda }] })}><Icon n="plus" />Add item</button>
          </div>
          <p className="note" style={{ marginTop: 12 }}>Services such as Grinding are billed separately, in Service summary.</p>
          <p className="formula">{loose ? 'Rate/quintal = sauda rate ÷ rate-basis kg × 100. Rate + GST only for taxable items. Freight/quintal = freight ÷ loaded weight. Net = rate − freight/quintal. Amount = actual quintals × net.' : 'Rate/unit = sauda rate ÷ rate-basis kg × bag kg, then + katte (small packs; a bag of packs adds it per pack). Rate + GST only for taxable items. Per quintal + 1 kg / + 2 kg: rate ÷ 100 × (bag kg + 1 or 2). Freight/bag = freight ÷ loaded weight × bag weight. Net = rate − freight/bag (or + when freight is added). Amount = actual bags × net.'}</p>
        </section>
        <section className="card">
          <h3 className="ih"><Icon n="bag" />Sample items</h3>
          <p className="note">Samples sent with this truck. Each has its own quantity and rate (₹ a {loose ? 'quintal' : 'bag / pack'}, typed in). They are added to the bill but do not reduce the sauda balance.</p>
          {smpL.length ? (
            <div className="scroll">
              <table className="stack">
                <thead><tr><th>Sample item (variant)</th>{loose ? null : <th className="n">Bag weight (qtl)</th>}<th className="n">Quantity ({loose ? 'quintal' : 'bags / packs'})</th><th className="n">Rate (₹ a {loose ? 'quintal' : 'bag / pack'})</th>
                  <th className="n">Rate + GST (₹)</th><th className="n">Freight/{loose ? 'quintal' : 'bag'} (₹)</th><th className="n">Net rate (₹)</th><th className="n">Amount (₹)</th><th></th></tr></thead>
                <tbody>
                  {c.lines.map((l, i) => (!l.smp ? null : (
                    <tr key={i}>
                      <td>{l.v.name}</td>
                      {loose ? null : <td className="n">{l.v.unit === 'ton' ? 'loose, qtl' : l.v.qtl}</td>}
                      <td className="n"><input className="num" type="number" inputMode="decimal" aria-label="Sample quantity" min={0} value={l.v.unit === 'ton' ? tonToQtl(l.act) : l.act} onChange={(e) => setLine(i, { act: l.v.unit === 'ton' ? qtlToTon(e.target.value) : num(e.target.value) })} /></td>
                      <td className="n"><NumIn className="num" aria-label="Sample rate" value={l.ov === '' ? '' : r2(+l.ov / per(l))} onCommit={(v) => setLine(i, { ov: v === '' ? '' : r2(+v * per(l)) })} /></td>
                      <td className="n">{l.rg != null ? f3(l.rg / per(l)) : ''}</td>
                      <td className="n">{f3(l.fpb / per(l))}</td><td className="n"><b>{f3(l.net / per(l))}</b></td><td className="n">{f2(l.amt)}</td>
                      <td><button className="sm ghost" aria-label="Remove sample" onClick={() => set({ lines: d.lines.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td>
                    </tr>
                  )))}
                  <tr className="total"><td data-l=""><b>Total</b></td>{loose ? null : <td></td>}<td className="n"><b>{f0(loose ? tot(smpL).wt : tot(smpL).bags)}</b></td>
                    <td colSpan={4} className="n" data-l="Total weight"><span className="wide-only">Total weight </span><b>{f2(tot(smpL).wt)} qtl</b></td><td className="n"><b>{f2(tot(smpL).amt)}</b></td><td></td></tr>
                </tbody>
              </table>
            </div>
          ) : <p className="note" style={{ margin: 0 }}>No samples in this truck.</p>}
          <div className="addrow">
            <Combo noun="variant" label="Sample item to add" value={smPick} options={canAdd} onChange={setAddSm} style={{ maxWidth: 260 }} />
            <button className="sm ghost" onClick={() => smPick && set({ lines: [...d.lines, { v: smPick, sch: null, act: '', ov: '', sd: d.sauda, smp: true }] })}><Icon n="plus" />Add sample</button>
          </div>
        </section>
        <section className="card sum">
          <div>
            <h3>Checks</h3>
            <div style={{ marginTop: 10 }}>
              {([[c.sds.length > 0, 'Sauda linked'], [!c.lines.some((l) => l.sx && !l.smp && !l.si), 'All items are in their sauda'], [!over.length, 'Actual within 5% of schedule'],
                [recon, 'Bill amount reconciles'], [!!d.truck, 'Truck number entered'], [!!(d.maker && d.checker), 'Created by and checked by filled in']] as [boolean, string][]).map(([ok, t]) => (
                <div key={t} style={{ marginBottom: 4 }}><Tag t={ok ? 'OK' : 'Check'} c={ok ? 'o' : 'w'} /> {t}</div>
              ))}
            </div>
            <div className="grid" style={{ marginTop: 12 }}>{field('Checked by', 'checker')}</div>
            {fixing ? null : (
              <>
                <span className="note" style={{ display: 'block', marginTop: 14 }}>Send the summary on WhatsApp when saved</span>
                <div className="radio" style={{ marginTop: 4 }}>
                  {WA_TO.map((t) => (
                    <label key={t}><input type="checkbox" disabled={t === 'Broker' && !brokers.length} checked={(d.waTo || []).includes(t)}
                      onChange={(e) => set({ waTo: e.target.checked ? [...(d.waTo || []), t] : (d.waTo || []).filter((y) => y !== t) })} />{t}</label>
                  ))}
                </div>
                <span className="note">Or send it later (and again) from the dispatch list.</span>
              </>
            )}
          </div>
          <div className="tot">
            <h3>Totals</h3>
            <div><span>Total (before freight and GST)</span><b>{f2(c.sub)}</b></div>
            <div><span>Cash discount, {c.cdPct ? `CD ${c.cdPct}% on the amount before freight (₹${f2(c.gross)}), if paid within ${c.cdDays || '—'} days` : 'no CD for this party'}</span><span>− {f2(c.cd)}</span></div>
            <div className="cdrow">
              <span className="note">{d.cdNote ? d.cdNote : 'CD comes from the party master. Only an admin can change it for this dispatch.'}</span>
              <button type="button" className="sm ghost" onClick={() => cdDialog(
                { cdPct: d.cdNote ? +(C(d.party).cd || 0) : c.cdPct, cdDays: d.cdNote ? +(C(d.party).cdDays || 0) : c.cdDays, bill: c.bill }, C(d.party).name,
                (p, days, note) => set({ cdPct: p, cdDays: days, cdNote: note }))}><Icon n="pencil" />Change CD (admin)</button>
            </div>
            <div><span>Tax invoice, GST {d.gst}% on items with GST</span><span>+ {f2(c.gstAmt)}</span></div>
            <div><span>Freight to be deducted</span><span>− {f2(c.toPay)}</span></div>
            <div className="fradd"><span>Freight to be added (₹)<span className="note"> if the party won't pay the driver</span></span><span><NumIn className="num" value={d.frAddAmt ?? ''} onCommit={(v) => set({ frAddAmt: v })} /></span></div>
            <div><span>TCS</span><input className="num" type="number" inputMode="decimal" aria-label="TCS" value={d.tcs} onChange={(e) => set({ tcs: num(e.target.value) })} /></div>
            <div><span>Other</span><input className="num" type="number" inputMode="decimal" aria-label="Other" value={d.other} onChange={(e) => set({ other: num(e.target.value) })} /></div>
            <div><span>Round off</span><span>{f2(c.recRound)}</span></div>
            <div className="big"><span>Amount to receive</span><span>{f2(c.receive)}</span></div>
            <p>{!diff ? <Tag t="Bill amount matches the grand total" c="o" /> : recon ? <Tag t={`Bill amount matches the grand total (₹${f2(Math.abs(diff))} rounding)`} c="o" />
              : <Tag t={`Bill amount differs from the grand total by ₹${f2(Math.abs(diff))}`} c="w" />}</p>
          </div>
        </section>
      </div>
      <div className="pfoot">
        <span className="note pnote">{fixing ? 'Saving updates this dispatch.' : 'Create deducts the loaded quantity from the sauda. A draft changes nothing.'}</span>
        <button className="ghost" onClick={close}>Cancel</button>
        {fixing ? null : <button className="ghost" onClick={() => save('Draft')}><Icon n="save" />Save as draft</button>}
        <button onClick={() => save('Final')}>{fixing ? 'Save changes' : 'Create Dispatch'}</button>
      </div>
    </>
  );
}

/* ---------- View dispatch: a full page with the details, the sheet in the client's format, print and WhatsApp ---------- */
export function DispatchView({ id }: { id: string }) {
  useStore();
  const x = S.dispatches.find((y) => y.id === id);
  useEffect(() => { if (!x) go('dispatch'); }, [x]);
  if (!x) return null;
  const d = x.draft, c = calc(d), left = fixLeft(x), draft = x.state === 'Draft', gone = x.state === 'Cancelled';
  return (
    <>
      <PageHead title={`${draft ? 'Draft' : 'Dispatch'} ${x.id}`} lead={`${C(x.party).name} · ${x.truck || 'no truck yet'} · ${dt(x.date)}`}>
        <BackBtn fallback="dispatch" />
        <button className="ghost" onClick={() => printBill(x.id)}><Icon n="print" />Print Dispatch Summary</button>
        <button className="ghost" onClick={() => printBill(x.id, 'sheet')}><Icon n="print" />Print Dispatch Summary Sheet</button>
        {draft ? (!can('dispatch-new') ? null :
          <>
            {may('dispatch', 'delete') ? <button className="danger" onClick={() => confirmDialog({
              title: 'Delete draft', text: `Delete draft ${x.id}? It has not changed any sauda.`,
              onOk: () => { S.dispatches = S.dispatches.filter((y) => y.id !== x.id); commit(); goBack('dispatch'); toast(`Draft ${x.id} deleted`); },
            })}><Icon n="trash" />Delete draft</button> : null}
            <button onClick={() => dispOpen(x.id)}><Icon n="pencil" />Continue draft</button>
          </>
        ) : (
          <>
            {may('dispatch', 'edit') && !gone ? <button className="ghost" disabled={left <= 0} title={left <= 0 ? `Corrections are allowed for ${EDIT_HOURS} hours after saving` : undefined}
              onClick={() => billsOf(x.id).length ? toast(`Dispatch ${x.id} is billed (${billsOf(x.id).map((b) => b.no).join(', ')}). Delete its bill first, then correct.`, 'err') : dispOpen(x.id)}><Icon n="pencil" />{left === Infinity ? 'Correct' : left > 0 ? `Correct (${leftText(left)} left)` : 'Correction window closed'}</button> : null}
            {!gone && can('bills') ? (billsOf(x.id).length
              ? billsOf(x.id).map((b) => <button key={b.id} onClick={() => go('bill-view/' + b.id)}><Icon n="reports" />{KIND[b.kind]} {b.no}</button>)
              : may('bills', 'create') ? <button onClick={() => billingDialog(x)}><Icon n="reports" />Billing</button> : null) : null}
            {gone ? null : <button className="ghost" onClick={() => waDialog(x)}><Icon n="send" />Send on WhatsApp</button>}
            {isAdminLogin() && !gone ? <button className="danger" onClick={() => cancelDispatch(x)}><Icon n="x" />Cancel dispatch</button> : null}
          </>
        )}
      </PageHead>
      {gone ? <div className="alert noprint" style={{ marginBottom: 18 }}>Cancelled on {dt(x.cancelled?.at)} by {x.cancelled?.by}: {x.cancelled?.why}. Its quantity has gone back to the sauda.</div> : null}
      {draft ? <div className="alert a noprint" style={{ marginBottom: 18 }}>This is a draft: it has not been deducted from any sauda. Continue it and click Create Dispatch to make it final.</div> : null}
      <div className="card noprint"><h3 className="ih"><Icon n="dispatch" />Dispatch details</h3>
        <DL rows={[
          ['Dispatch', <b>{x.id}</b>], ['Status', stateTag(x)], ['Dispatch date', dt(x.date)], ['Party', C(x.party).name], ['Bill to', C(d.billTo).name],
          ['Ship to', d.shipTo === 'SAME' ? 'Same as bill to' : C(d.shipTo).name], ['Truck', x.truck || '—'], ['Sauda', <SaudaIds ids={x.sauda} />], ['Sauda date', saudaDates(x.sauda) || '—'], ['Schedule', <RecIds ids={x.sch || ''} page="schedule-view" />],
                    ['Driver', [d.driver, d.driverPh].filter(Boolean).join(' · ') || '—'],
          ...(loadOf(c.lines.map((l) => l.v)) === 'loose' ? [] : [['Bags', f0(x.bags)] as [string, string]]), ['Weight (qtl)', f2(x.weight)], ['Freight deducted (₹)', f2(c.toPay)], ['Freight added (₹)', c.frAdd ? f2(c.frAdd) : '—'], ['Amount to receive (₹)', <b>{f2(c.receive)}</b>],
          ['Cash discount (₹)', c.cdPct ? `${f2(c.cd)} (${c.cdPct}% in ${c.cdDays || '—'} days)` : '—'],
          ['Verification', d.checker ? <><Tag t="Checked" c="o" /> <span className="note">by {d.checker}</span></> : <Tag t="Unchecked" c="a" />],
          ['Created by', d.maker || '—'],
          ['WhatsApp', x.wa?.length ? x.wa.map((w) => `${w.to} (${w.at})`).join(', ') : 'Not sent'],
          ...((x.edits || []).length ? [['Corrections', x.edits!.map((e) => `${dt(e.at)}: ${e.t}`).join('; ')] as [string, string]] : []),
        ]} />
      </div>
      <div className="card billcard">
        <div className="hd noprint"><div><h3 className="ih" style={{ margin: 0 }}><Icon n="reports" />Dispatch Summary</h3><span className="note">As sent to the party on WhatsApp. Print Dispatch Summary prints only this sheet.</span><span className="note phone-only">Swipe sideways to see the whole summary.</span></div>
          {x.state !== 'Cancelled' && (can('dispatch-new') || may('bills', 'create') || may('bills', 'edit')) ? <button className="ghost sm" onClick={() => senderDialog(x)}><Icon n="pencil" />Edit sender's name</button> : null}</div>
        <div className="scroll"><BillSheet x={x} /></div>
      </div>
      <div className="card sumcard">
        <div className="hd noprint"><div><h3 className="ih" style={{ margin: 0 }}><Icon n="reports" />Dispatch summary sheet</h3><span className="note">Same layout as your Excel sheet.</span><span className="note phone-only">Swipe sideways to see the whole sheet.</span></div></div>
        <div className="scroll"><Sheet x={x} /></div>
      </div>
    </>
  );
}

/* The bill in the client's own format (their photo of 17.12.2026): item, kg, katta, sauda, katte, rate, total; then CD, GST, freight, round off. */
function BillSheet({ x }: { x: Dispatch }) {
  const d = x.draft, c = calc(d), p = C(d.billTo || d.party);
  const rows = billRows(c);
  /* loose: no bag weight and no number of bags, the quantity is in quintals */
  const loose = rows.length > 0 && rows.every((r) => r.unit === 'ton'), w = loose ? 5 : 7;
  return (
    <div className="bill billprint">
      <div className="bill-h">{senderOf(d) ? <b>{senderOf(d)}</b> : null}<b>{p.name.toUpperCase()}</b></div>
      <table>
        <tbody>
          <tr><td><b>DATE</b></td><td colSpan={w - 4}>{dt(d.date).replace(/-/g, '.')}</td><td><b>DISPATCH</b></td><td colSpan={2}>{x.id}</td></tr>
          <tr><td><b>TRUCK</b></td><td colSpan={w - 4}>{d.truck || '—'}{d.driver || d.driverPh ? ` · driver ${[d.driver, d.driverPh].filter(Boolean).join(', ')}` : ''}</td><td><b>SAUDA</b></td><td colSpan={2}>{c.sds.map((s) => s.id).join(', ') || '—'}</td></tr>
          <tr><td></td><td colSpan={w - 4}></td><td><b>SAUDA DATE</b></td><td colSpan={2}>{c.sds.map((s) => dt(s.date).replace(/-/g, '.')).join(', ') || '—'}</td></tr>
          <tr className="bh"><td>ITEM</td>{loose ? <td className="n">QUINTAL</td> : <><td className="n">KG</td><td className="n">KATTA</td></>}<td className="n">SAUDA</td>{loose ? null : <td className="n">KATTE @</td>}<td className="n">{loose ? 'RATE / QTL' : 'RATE'}</td><td className="n">TOTAL</td></tr>
          {rows.map((r, i) => (
            <tr key={i}><td>{r.item}</td>{loose ? <td className="n">{f2(r.qtl)}</td> : <><td className="n">{r.unit === 'ton' ? '' : f2(r.kg)}</td><td className="n">{r.unit === 'ton' ? `${f2(r.qtl)} qtl` : f0(r.katta)}</td></>}<td className="n">{r.sauda ? f0(r.sauda) : '—'}</td>
              {loose ? null : <td className="n">{f2(r.katte)}</td>}<td className="n">{f3(r.rate)}</td><td className="n">{f2(r.total)}</td></tr>
          ))}
          <tr className="bt"><td colSpan={w - 2}></td><td><b>TOTAL</b></td><td className="n"><b>{f2(c.sub)}</b></td></tr>
          <tr><td colSpan={w - 2}></td><td>CD {c.cdPct || 0}%</td><td className="n">{f2(c.cd)}</td></tr>
          <tr><td colSpan={w - 2}></td><td>TAX INVOICE {d.gst}%</td><td className="n">{f2(c.gstAmt)}</td></tr>
          {c.toPay ? <tr><td colSpan={w - 2}></td><td>- FREIGHT</td><td className="n">{f2(c.toPay)}</td></tr> : null}
          {c.frAdd ? <tr><td colSpan={w - 2}></td><td>+ FREIGHT</td><td className="n">{f2(c.frAdd)}</td></tr> : null}
          {+d.tcs ? <tr><td colSpan={w - 2}></td><td>TCS</td><td className="n">{f2(d.tcs)}</td></tr> : null}
          {+d.other ? <tr><td colSpan={w - 2}></td><td>OTHER</td><td className="n">{f2(d.other)}</td></tr> : null}
          <tr><td colSpan={w - 2}></td><td>Round Off</td><td className="n">{f2(c.recRound)}</td></tr>
          <tr className="bt big"><td colSpan={w - 2}></td><td><b>Amount To Rec</b></td><td className="n"><b>{f2(c.receive)}</b></td></tr>
        </tbody>
      </table>
    </div>
  );
}

function Sheet({ x }: { x: Dispatch }) {
  const d = x.draft, c = calc(d), p = C(d.party);
  const itmS = c.lines.filter((l) => !l.smp), smpS = c.lines.filter((l) => l.smp);
  const loose = loadOf(c.lines.map((l) => l.v)) === 'loose';
  /* quantity cells: bag weight and bags; a loose item only its quintals */
  const qty = (l: CLine) => loose ? <td className="n">{f2(l.wt)}</td> : l.v.unit === 'ton' ? <><td></td><td className="n">{f2(l.wt)} qtl</td></> : <><td className="n">{f2(l.v.qtl)}</td><td className="n">{f2(l.act)}</td></>;
  const k10 = p.katte?.['0.1'] ?? V('V2').katte, k5 = p.katte?.['0.05'] ?? V('V14').katte;
  return (
    <div className="sheet">
      <table><tbody>
        <tr className="h"><td><b>Party name</b></td><td colSpan={3}>{p.name}</td><td><b>Truck no.</b></td><td colSpan={2}>{d.truck}</td><td><b>Date</b></td><td>{dt(d.date)}</td>
          <td><b>Freight total rate</b></td><td>{f0(d.frRate)}</td><td><b>Weight</b></td><td>{f2(c.truckWt)}</td></tr>
        <tr className="h"><td><b>Bill to</b></td><td colSpan={3}>{C(d.billTo).name}</td><td><b>Ship to</b></td><td colSpan={2}>{d.shipTo === 'SAME' ? 'SAME' : C(d.shipTo).name}</td>
          <td><b>Freight rate</b></td><td>{(d.dp === 2 ? f2 : f3)(c.perQ)}</td><td><b>Advance</b></td><td>{f0(d.adv)}</td><td><b>Freight to pay</b></td><td>{f0(c.toPay)}</td></tr>
        <tr className="h"><td><b>A10 rate</b></td><td>{k10}</td><td><b>A5 rate</b></td><td>{k5}</td><td><b>Balance</b></td><td>{f0(d.bal)}</td><td><b>GST rate</b></td><td>{d.gst}</td>
          <td><b>Broker</b></td><td colSpan={4}>{[...new Set(c.sds.map((s) => B(s.broker).name || 'Direct'))].join(', ')}</td></tr>
      </tbody></table>
      <table style={{ marginTop: 8 }}>
        <thead><tr><th>Particulars</th>{loose ? <th>Quintal</th> : <><th>Bag weight</th><th>Katte</th></>}<th>Sauda rate</th><th>Rate / {loose ? 'quintal' : 'unit'}</th><th>Rate with GST</th><th>Freight to pay</th><th>Net rate</th><th>Amount</th></tr></thead>
        <tbody>
          {c.lines.filter((l) => !l.smp).map((l, i) => (
            <tr key={i} className={isEdited(l) ? 'edrow' : undefined}><td>{l.v.name}{c.sds.length > 1 ? ` (${l.sx?.id || d.sauda})` : ''}<EdTag l={l} /></td>{qty(l)}<td className="n">{f2(l.base)}</td><td className="n">{f3(l.rpu / per(l))}</td>
              <td className="n">{l.rg != null ? f3(l.rg / per(l)) : ''}</td><td className="n">{f3(l.fpb / per(l))}</td><td className="n">{f3(l.net / per(l))}</td><td className="n">{f2(l.amt)}</td></tr>
          ))}
          {c.svc.map((s, i) => <tr key={'s' + i}><td>{P(s.p).name} (service)</td><td colSpan={loose ? 6 : 7}></td><td className="n">{f2(s.amt)}</td></tr>)}
          <tr><td><b>Total weight</b></td><td className="n"><b>{f2(tot(itmS).wt)}</b></td>{loose ? null : <td className="n">{f0(tot(itmS).bags)}</td>}<td colSpan={5}></td><td className="n"><b>{f2(tot(itmS).amt + c.svc.reduce((a, s) => a + s.amt, 0))}</b></td></tr>
        </tbody>
      </table>
      {smpS.length ? (
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>Sample items</th>{loose ? <th>Quintal</th> : <><th>Bag weight</th><th>Quantity</th></>}<th>Rate</th><th>Rate with GST</th><th>Freight to pay</th><th>Net rate</th><th>Amount</th></tr></thead>
          <tbody>
            {smpS.map((l, i) => (
              <tr key={i} className={isEdited(l) ? 'edrow' : undefined}><td>{l.v.name}<EdTag l={l} /></td>{qty(l)}<td className="n">{f3(l.rpu / per(l))}</td>
                <td className="n">{l.rg != null ? f3(l.rg / per(l)) : ''}</td><td className="n">{f3(l.fpb / per(l))}</td><td className="n">{f3(l.net / per(l))}</td><td className="n">{f2(l.amt)}</td></tr>
            ))}
            <tr><td><b>Total weight</b></td><td className="n"><b>{f2(tot(smpS).wt)}</b></td>{loose ? null : <td className="n">{f0(tot(smpS).bags)}</td>}<td colSpan={4}></td><td className="n"><b>{f2(tot(smpS).amt)}</b></td></tr>
          </tbody>
        </table>
      ) : null}
      <table style={{ marginTop: 8 }}><tbody>
        <tr><td><b>Sauda no.</b></td><td>{x.sauda}</td><td><b>Sauda date</b></td><td>{saudaDates(x.sauda)}</td><td></td><td></td></tr>
        <tr><td></td><td></td><td><b>Total amount</b></td><td className="n">{f2(c.gross)}</td><td><b>Total</b></td><td className="n">{f2(c.total)}</td></tr>
        <tr><td><b>WhatsApp</b></td><td>{waSentText(x) || '—'}</td><td><b>Freight to be deducted</b></td><td className="n">{f2(c.toPay)}</td><td><b>Freight to be added</b></td><td className="n">{f2(c.frAdd)}</td></tr>
        <tr><td></td><td></td><td></td><td></td><td><b>TCS / Other</b></td><td className="n">{f2(d.tcs)} / {f2(d.other)}</td></tr>
        <tr><td></td><td></td><td><b>Bill amount</b></td><td className="n"><b>{f2(c.bill)}</b></td><td><b>Round off · Grand total</b></td><td className="n">{f2(c.round)} · <b>{f2(c.grand)}</b></td></tr>
        {c.cdPct ? <tr><td><b>CD</b></td><td>{c.cdPct}% in {c.cdDays || '—'} days</td><td><b>Cash discount</b></td><td className="n">{f2(c.cd)}</td><td><b>Payable after CD</b></td><td className="n">{f2(c.afterCd)}</td></tr> : null}
        <tr><td><b>Maker sign</b></td><td>{d.maker}</td><td><b>Checked by sign</b></td><td colSpan={3}>{d.checker}</td></tr>
      </tbody></table>
    </div>
  );
}
