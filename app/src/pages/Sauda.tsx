import { useMemo, useState } from 'react';
import { getMe } from '../data/me';
import { commit, S, useStore } from '../data/store';
import {
  B, BASIS, calc, bal, blankSauda, byName, C, partyOpts, pName, dispOf, lifted, myName, P, pendingEdit, pendSched, SAUDA_NOTE, saudaOverdue, saudaStatusKey, saudaWaText, SD, toTons, TYPE, unitOf, V, withdrawFor, nextApprovalId, pendingClose, itemQty,
} from '../data/logic';
import type { Sauda, SaudaType, WaTo } from '../data/types';
import { dt, f0, f2, r2, today } from '../lib/format';
import { backLabel, can, go, may } from '../lib/router';
import { blockedDialog, confirmDialog, DL, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { IOButtons, ListPage, Paged, type Item } from '../ui/ListPage';
import { approx, balTons, bookedText, History, PartyBox, saudaFacts, saudaStatus, schStatus } from './shared';
import { NEW_SAUDA, SaudaForm, saudaDialog } from './saudaForm';

/* ---------- the sauda table, shared with the dashboard ---------- */
export function SaudaHead({ short }: { short?: boolean }) {
  return (
    <tr><th>Sauda</th><th>Sauda date</th><th>Booked by</th><th>Party</th><th>Party PO no.</th><th>Broker</th><th>Type</th><th>Quantity</th><th className="n">Quantity (t)</th><th className="n">Lifted (t)</th>
      <th className="n">Balance (t)</th><th>Progress</th><th>Lift-by date</th><th>Status</th>{short ? null : <th className="r">Actions</th>}</tr>
  );
}
/** The red action of an open sauda: Cancel while nothing is lifted, Force close after; explains when schedules are still open. */
export const endSauda = (s: Sauda) => {
  const pc = pendingClose(s.id);
  if (pc) return toast(`${pc.close === 'Cancelled' ? 'Cancelling' : 'Closing'} ${s.id} is already waiting for approval (${pc.id})`, 'err');
  const ps = pendSched(s), none = lifted(s).u === 0;
  if (!ps.length) return none ? cancelSauda(s) : forceClose(s);
  blockedDialog(`Can't ${none ? 'cancel' : 'close'} ${s.id} yet`,
    `Loading schedule${ps.length > 1 ? 's' : ''} ${ps.map((x) => x.id).join(', ')} ${ps.length > 1 ? 'are' : 'is'} still open on this sauda. Dispatch or delete ${ps.length > 1 ? 'them' : 'it'} first.`);
};
const EndLabel = ({ s }: { s: Sauda }) => (lifted(s).u === 0 ? <><Icon n="trash" />Cancel sauda</> : <><Icon n="lock" />Force close</>);

export function SaudaRow({ s, short }: { s: Sauda; short?: boolean }) {
  const l = lifted(s), bt = toTons(s, s.qty), pc = Math.min(100, (l.t / bt) * 100 || 0);
  /* An open sauda always shows View, Edit and one red button in the same places:
     Cancel sauda while nothing is lifted, Force close after. If it can't be done yet, the button says why. */
  const open = s.status === 'Open';
  const none = l.u === 0;
  return (
    <tr>
      <td><b>{s.id}</b></td><td>{dt(s.date)}</td><td>{s.by || <span className="note">—</span>}</td><td>{pName(s.party)}</td><td>{s.po || <span className="note">—</span>}</td><td>{B(s.broker).name || <span className="note">Direct</span>}</td><td>{TYPE[s.type]}</td><td>{bookedText(s)}</td>
      <td className="n">{approx(s).trim()}{f0(bt)}</td><td className="n">{f0(l.t)}</td>
      <td className="n"><b>{approx(s).trim()}{balTons(s)}</b></td>
      <td><div className="bar"><i style={{ width: pc + '%' }} /></div></td>
      <td>{dt(s.loadBy)}{saudaOverdue(s) ? <> <Tag t="Overdue" c="w" /></> : null}</td>
      <td>{saudaStatus(s)}</td>
      {short ? null : (
        <td className="r"><div className="row sacts">
          <button className="sm ghost" title="View details" onClick={() => saudaView(s)}><Icon n="eye" />View</button>
          {open && may('sauda', 'edit') ? <button className="sm ghost" onClick={() => {
            if (pendingEdit(s.id)) return toast(`An edit of ${s.id} is already waiting for approval`);
            saudaDialog(s);
          }}><Icon n="pencil" />Edit</button> : <span />}
          {open && may('sauda', 'delete') ? <button className="sm danger" title={none ? 'Cancel sauda' : 'Force close'} onClick={() => endSauda(s)}><EndLabel s={s} /></button> : <span />}
        </div></td>
      )}
    </tr>
  );
}
/* Like the reference's Delete Sales Order: give a reason and type the number to confirm. */
/* Only the admin cancels or force-closes at once. Sales and manager send it for approval: the sauda stays open till then. */
/** the usual reasons to cancel or force close a sauda; Other lets them write their own */
const END_REASONS = ['Party asked to cancel', 'Party not lifting', 'Rate changed / rate dispute', 'Payment not received', 'Stock not available', 'Wrong or duplicate entry'];
const closeNeedsApproval = () => getMe()?.role !== 'admin' && !!getMe();
const askClose = (x: Sauda, to: 'Cancelled' | 'Closed', line: string, why: string) => {
  const id = nextApprovalId();
  S.approvals.push({ id, kind: 'Sauda close', sauda: x.id, from: myName(), fromLogin: getMe()?.email, at: today(), status: 'Pending', close: to,
    lines: [line, 'Reason: ' + why] });
  x.history.push({ at: today(), by: `${to === 'Cancelled' ? 'Cancel' : 'Force close'} asked by ${myName()} (${id})`, lines: [line, 'Reason: ' + why] });
  commit();
  toast(`${to === 'Cancelled' ? 'Cancel' : 'Force close'} of ${x.id} sent for approval (${id}). The sauda stays open till then.`, 'ok');
};
const cancelSauda = (x: Sauda) => confirmDialog({
  title: 'Cancel Sauda', text: `Cancel sauda ${x.id} for ${C(x.party).name}? Nothing has been lifted on it.${closeNeedsApproval() ? ' It goes to the admin for approval.' : ' This action cannot be undone.'}`,
  ok: closeNeedsApproval() ? 'Send for approval' : 'Cancel sauda', cancel: 'Keep sauda', reason: 'Reason for cancelling', reasons: END_REASONS, match: x.id,
  onOk: (why) => {
    if (closeNeedsApproval()) return askClose(x, 'Cancelled', 'Sauda cancelled (nothing lifted)', why); x.status = 'Cancelled'; withdrawFor(x.id, 'Sauda cancelled'); x.history.push({ at: today(), by: 'Cancelled by ' + myName(), lines: ['Sauda cancelled (nothing lifted). Reason: ' + why] }); commit(); toast(`Sauda ${x.id} cancelled`); },
});
const forceClose = (x: Sauda) => {
  const r = Math.max(0, bal(x).t);
  confirmDialog({
    title: 'Force close sauda', text: `Close sauda ${x.id} for ${C(x.party).name} with about ${f0(r)} t still not lifted? No more loading can be planned on it.${closeNeedsApproval() ? ' It goes to the admin for approval.' : ''}`,
    ok: closeNeedsApproval() ? 'Send for approval' : 'Force close', cancel: 'Keep open', reason: 'Reason for closing', reasons: END_REASONS,
    onOk: (why) => {
      if (closeNeedsApproval()) return askClose(x, 'Closed', `Sauda force-closed with ≈${f0(r)} t not lifted`, why); x.status = 'Closed'; withdrawFor(x.id, 'Sauda closed'); x.history.push({ at: today(), by: 'Closed by ' + myName(), lines: [`Sauda force-closed with ≈${f0(r)} t not lifted. Reason: ${why}`] }); commit(); toast(`Sauda ${x.id} closed`); },
  });
};

/* ---------- View details (read-only), like the reference's sales order view ---------- */
/* ---------- links between records: a sauda, schedule or dispatch number opens it (if your role can open it) ---------- */
function RecLink({ id, to, close }: { id: string; to: string; close?: () => void }) {
  if (!can(to.split('/')[0])) return <b>{id}</b>;
  return <a className="rec" href={'#' + to} onClick={() => close?.()}><b>{id}</b></a>;
}
/** "S-101, S-102" as links that open each sauda */
export function SaudaIds({ ids }: { ids: string }) {
  const list = (ids || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!list.length) return <>—</>;
  return <>{list.map((id, i) => {
    const s = SD(id);
    return <span key={id}>{i ? ', ' : ''}{s && can('sauda')
      ? <a className="rec" href="#" onClick={(e) => { e.preventDefault(); saudaView(s); }}><b>{id}</b></a> : <b>{id}</b>}</span>;
  })}</>;
}
/** schedule or dispatch numbers ("L-0412, L-0413") as links to their pages */
export function RecIds({ ids, page }: { ids: string; page: 'schedule-view' | 'dispatch-view' }) {
  const list = (ids || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!list.length) return <>—</>;
  return <>{list.map((id, i) => <span key={id}>{i ? ', ' : ''}<RecLink id={id} to={page + '/' + id} /></span>)}</>;
}

export function saudaView(s0: Sauda) {
  return openDialog({
    title: `Sauda ${s0.id}`, desc: `Sauda date ${dt(s0.date)} · read-only`, size: 'lg',
    body: (close) => {
      const s = SD(s0.id) || s0;
      const sch = S.schedules.filter((x) => x.sauda === s.id), ds = dispOf(s);
      return (
        <>
          <div className="dlg-body">
            <div className="vsec"><h4>Sauda</h4><DL rows={saudaFacts(s)} />{s.remark ? <p className="note" style={{ margin: '12px 0 0' }}>Remark: {s.remark}</p> : null}</div>
            <div className="vsec pbox"><PartyBox id={s.party} /></div>
            <div className="vsec"><h4>Item detail</h4>
              <Paged list={s.items} what="items">{(sl) => <div className="scroll"><table className="stack"><thead><tr><th>Item (base product)</th><th>HSN</th><th className="n">Rate (₹)</th><th>Rate basis</th></tr></thead>
                <tbody>{sl.map((i) => <tr key={i.p}><td>{P(i.p).name}</td><td>{P(i.p).hsn || '—'}</td><td className="n">{f2(i.rate)}</td><td>{BASIS[i.basis][0]}</td></tr>)}</tbody></table></div>}</Paged>
            </div>
            <div className="vsec"><h4>Loading schedules</h4>
              {sch.length ? (
                <Paged list={sch} what="schedules">{(sl) => <div className="scroll"><table className="stack"><thead><tr><th>Schedule</th><th>Loading date</th><th>Items</th><th>Status</th></tr></thead>
                  <tbody>{sl.map((x) => (
                    <tr key={x.id}><td><RecLink id={x.id} to={'schedule-view/' + x.id} close={close} /></td><td>{dt(x.date)}</td>
                      <td>{x.items.map((i, j) => <div key={j}>{V(i.v).name}: {itemQty(V(i.v), i.q)}</div>)}</td><td>{schStatus(x)}</td></tr>
                  ))}</tbody></table></div>}</Paged>
              ) : <p className="note" style={{ margin: 0 }}>No loading schedules yet for this sauda.</p>}
            </div>
            <div className="vsec"><h4>Dispatched</h4>
              {ds.length ? (
                <Paged list={ds} what="dispatches">{(sl) => <div className="scroll"><table className="stack"><thead><tr><th>Dispatch</th><th>Date</th><th>Truck</th><th className="n">Bags</th><th className="n">Weight (qtl)</th><th className="n">Grand total (₹)</th></tr></thead>
                  <tbody>{sl.map((x) => (
                    <tr key={x.id}><td><RecLink id={x.id} to={'dispatch-view/' + x.id} close={close} /></td><td>{dt(x.date)}</td><td>{x.truck}</td><td className="n">{x.bags ? f0(x.bags) : '—'}</td><td className="n">{f2(x.weight)}</td><td className="n">{f2(calc(x.draft).grand)}</td></tr>
                  ))}</tbody></table></div>}</Paged>
              ) : <p className="note" style={{ margin: 0 }}>No dispatches yet for this sauda.</p>}
            </div>
            <div className="vsec"><h4>Change history</h4><History s={s} /></div>
          </div>
          <div className="dlg-foot">
            <button className="ghost" onClick={close}>Close</button>
            <button className="ghost" onClick={() => saudaWaDialog(s)}><Icon n="send" />Send on WhatsApp</button>
            {s.status === 'Open' && may('sauda', 'delete') ? <button className="danger" onClick={() => { close(); endSauda(s); }}><EndLabel s={s} /></button> : null}
            {s.status === 'Open' && !pendingEdit(s.id) && may('sauda', 'edit') ? <button onClick={() => { close(); saudaDialog(s); }}><Icon n="pencil" />Edit</button> : null}
          </div>
        </>
      );
    },
  });
}

/* ---------- Sauda on WhatsApp: the confirmation to the party, broker or admin group, with a PDF ---------- */
const SWA_TO: WaTo[] = ['Party', 'Broker', 'Admin group'];
export const saudaWaDialog = (s: Sauda) => openDialog({
  title: `Send sauda ${s.id} on WhatsApp`, desc: 'Choose who gets the sauda confirmation. You can send it again later.', size: 'md',
  body: (close) => <SaudaWa s={s} close={close} />,
});
function SaudaWa({ s, close }: { s: Sauda; close: () => void }) {
  const [to, setTo] = useState<WaTo[]>(['Party']);
  const [pdf, setPdf] = useState(true);
  const who: Record<WaTo, string> = {
    Party: `${C(s.party).name}${C(s.party).phone ? ' · ' + C(s.party).phone : ''}`,
    Broker: s.broker ? `${B(s.broker).name}${B(s.broker).phone ? ' · ' + B(s.broker).phone : ''}` : 'Direct, no broker',
    'Admin group': 'Company WhatsApp group',
  };
  const send = () => {
    if (!to.length) return toast('Choose who to send it to');
    const n = new Date();
    const at = `${dt(today())} ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
    s.wa = [...(s.wa || []), ...to.map((t) => ({ to: t, at }))];
    commit();
    close();
    toast(`Sauda ${s.id} sent to ${to.join(', ')}${pdf ? ' with the PDF' : ''} (simulated)`);
  };
  const print = () => {
    document.body.classList.add('print-bill');
    const done = () => { document.body.classList.remove('print-bill'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1500);
  };
  return (
    <>
      <div className="dlg-body">
        <div className="radio col">
          {SWA_TO.map((t) => (
            <label key={t}><input type="checkbox" disabled={t === 'Broker' && !s.broker} checked={to.includes(t)}
              onChange={(e) => setTo(e.target.checked ? [...to, t] : to.filter((y) => y !== t))} /><b>{t}</b>&nbsp;<span className="note">{who[t]}</span></label>
          ))}
        </div>
        <h4 style={{ margin: '16px 0 6px' }}>Sent before</h4>
        {s.wa?.length ? s.wa.map((w, i) => <div key={i} className="note">{w.to} · {w.at}</div>) : <p className="note" style={{ margin: 0 }}>Not sent yet.</p>}
        <h4 style={{ margin: '16px 0 6px' }}>Message</h4>
        <pre className="wamsg billprint">{saudaWaText(s)}</pre>
        <div className="radio" style={{ marginTop: 10 }}>
          <label><input type="checkbox" checked={pdf} onChange={(e) => setPdf(e.target.checked)} />Attach the sauda as a PDF</label>
          <button type="button" className="sm ghost" onClick={print}><Icon n="download" />See the PDF</button>
        </div>
      </div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button><button onClick={send}><Icon n="send" />Send</button></div>
    </>
  );
}

/* ---------- Sauda list ---------- */
export function SaudaList() {
  useStore();
  /* Overdue saudas first (past lift-by date, balance left), then newest first — like the reference's sales register. */
  const order = S.saudas.slice().reverse().sort((a, b) => +saudaOverdue(b) - +saudaOverdue(a));
  const items: Item[] = order.map((s) => ({
    key: s.id, f: { party: s.party, broker: s.broker || '-', status: saudaStatusKey(s), type: s.type, loadBy: s.loadBy },
    text: [s.id, s.po || '', s.by || '', C(s.party).name, C(s.party).nick || '', TYPE[s.type], B(s.broker).name, ...s.items.map((i) => P(i.p).name)].join(' '),
    node: <SaudaRow s={s} />,
  }));
  return (
    <>
      <PageHead title="Sauda booking" lead="Deals by truck, ton or bags.">
        <IOButtons name="saudas" what="saudas"
          head={['Sauda', 'Sauda date', 'Booked by', 'Party', 'Party PO no.', 'Broker', 'Type', 'Quantity', 'Unit', 'Booked (t)', 'Lifted (t)', 'Balance (t)', 'Terms', 'Lift-by date', 'Status', 'Item rates']}
          rows={() => S.saudas.map((s) => [s.id, dt(s.date), s.by || '', C(s.party).name, s.po || '', B(s.broker).name || 'Direct', TYPE[s.type], s.qty, unitOf(s), r2(toTons(s, s.qty)), r2(lifted(s).t),
            r2(Math.max(0, bal(s).t)), s.terms, dt(s.loadBy), bal(s).u <= 0 && s.status === 'Open' ? 'Completed' : s.status,
            s.items.map((i) => `${P(i.p).name} ₹${i.rate} ${BASIS[i.basis][0]}`).join('; ')])} />
        {may('sauda', 'create') ? <button onClick={() => saudaDialog(null)}><Icon n="plus" />Create New Sauda</button> : null}
      </PageHead>
      <ListPage k="sauda" ph="Sauda number, party, broker or item…" title="Saudas (in tons)" what="saudas" ncol={15} empty="No saudas yet." note={SAUDA_NOTE}
        head={<SaudaHead />} items={items}
        filters={[
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) },
          { k: 'broker', label: 'Broker', combo: 'broker', all: 'All brokers', opts: [['-', 'Direct, no broker'] as [string, string], ...byName(S.brokers).map((b) => [b.id, b.name] as [string, string])] },
          { k: 'status', label: 'Status', all: 'All statuses', opts: ['Open', 'Not approved yet', 'Overdue', 'Edit waiting for approval', 'Close waiting for approval', 'Completed', 'Closed', 'Cancelled', 'Approval rejected'].map((v) => [v, v]) },
          { k: 'type', label: 'Type', all: 'All types', opts: Object.entries(TYPE) },
          { k: 'loadBy', label: 'Lift-by', type: 'range' },
        ]} />
    </>
  );
}

/* ---------- Create Sauda: a full page after the type is chosen ---------- */
export function SaudaNew({ type: t }: { type: string }) {
  useStore();
  const type: SaudaType = t in TYPE ? (t as SaudaType) : 'ton';
  const base = useMemo(() => (NEW_SAUDA.draft && NEW_SAUDA.draft.type === type ? NEW_SAUDA.draft : { ...blankSauda(), type }), [type]);
  const leave = () => { NEW_SAUDA.draft = null; NEW_SAUDA.ret = ''; go(NEW_SAUDA.back.startsWith('sauda-new') ? 'sauda' : NEW_SAUDA.back); };
  return (
    <>
      <PageHead title="Create Sauda" lead={`Create a new sauda ${TYPE[type].toLowerCase()}.`}>
        <button className="ghost" onClick={leave}><Icon n="left" />{backLabel(NEW_SAUDA.back && !NEW_SAUDA.back.startsWith('sauda-new') ? NEW_SAUDA.back : 'sauda')}</button>
        <span className="typebadge">{TYPE[type].toUpperCase()}</span>
      </PageHead>
      <SaudaForm key={type} base={base} ctx={{
        page: true, from: 'Sauda list',
        onDone: (id) => {
          if (!id) return leave();
          NEW_SAUDA.draft = null;
          if (NEW_SAUDA.ret) { NEW_SAUDA.presel = id; const r = NEW_SAUDA.ret; NEW_SAUDA.ret = ''; go(r); } else go('sauda');
        },
      }} />
    </>
  );
}
