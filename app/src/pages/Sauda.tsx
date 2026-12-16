import { useMemo } from 'react';
import { commit, S, useStore } from '../data/store';
import {
  B, BASIS, bal, blankSauda, byName, C, partyOpts, pName, dispOf, lifted, P, pendingEdit, pendSched, SAUDA_NOTE, saudaOverdue, saudaStatusKey, SD, samplesSent, toTons, TYPE, unitOf, V,
} from '../data/logic';
import type { Sauda, SaudaType } from '../data/types';
import { dt, f0, f2, r2, today } from '../lib/format';
import { go } from '../lib/router';
import { blockedDialog, confirmDialog, DL, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';
import { approx, bookedText, History, PartyBox, saudaFacts, saudaStatus, schStatus } from './shared';
import { NEW_SAUDA, SaudaForm, saudaDialog } from './saudaForm';

/* ---------- the sauda table, shared with the dashboard ---------- */
export function SaudaHead({ short }: { short?: boolean }) {
  return (
    <tr><th>Sauda</th><th>Party</th><th>Broker</th><th>Type</th><th>Booked</th><th className="n">Booked (t)</th><th className="n">Lifted (t)</th>
      <th className="n">Balance (t)</th><th>Progress</th><th>Lift-by date</th><th>Status</th>{short ? null : <th className="r">Actions</th>}</tr>
  );
}
/** The red action of an open sauda: Cancel while nothing is lifted, Force close after; explains when schedules are still open. */
export const endSauda = (s: Sauda) => {
  const ps = pendSched(s), none = lifted(s).u === 0;
  if (!ps.length) return none ? cancelSauda(s) : forceClose(s);
  blockedDialog(`Can't ${none ? 'cancel' : 'close'} ${s.id} yet`,
    `Loading schedule${ps.length > 1 ? 's' : ''} ${ps.map((x) => x.id).join(', ')} ${ps.length > 1 ? 'are' : 'is'} still open on this sauda. Dispatch or delete ${ps.length > 1 ? 'them' : 'it'} first.`);
};
const EndLabel = ({ s }: { s: Sauda }) => (lifted(s).u === 0 ? <><Icon n="trash" />Cancel sauda</> : <><Icon n="lock" />Force close</>);

export function SaudaRow({ s, short }: { s: Sauda; short?: boolean }) {
  const l = lifted(s), b = bal(s), bt = toTons(s, s.qty), pc = Math.min(100, (l.t / bt) * 100 || 0);
  /* An open sauda always shows View, Edit and one red button in the same places:
     Cancel sauda while nothing is lifted, Force close after. If it can't be done yet, the button says why. */
  const open = s.status === 'Open';
  const none = l.u === 0;
  return (
    <tr>
      <td><b>{s.id}</b></td><td>{pName(s.party)}</td><td>{B(s.broker).name || <span className="note">Direct</span>}</td><td>{TYPE[s.type]}</td><td>{bookedText(s)}</td>
      <td className="n">{approx(s).trim()}{f0(bt)}</td><td className="n">{f0(l.t)}</td>
      <td className="n"><b>{approx(s).trim()}{f0(Math.max(0, b.t))}</b></td>
      <td><div className="bar"><i style={{ width: pc + '%' }} /></div></td>
      <td>{dt(s.loadBy)}{saudaOverdue(s) ? <> <Tag t="Overdue" c="w" /></> : null}</td>
      <td>{saudaStatus(s)}</td>
      {short ? null : (
        <td className="r"><div className="row sacts">
          <button className="sm ghost" title="View details" onClick={() => saudaView(s)}><Icon n="eye" />View</button>
          {open ? <button className="sm ghost" onClick={() => {
            if (pendingEdit(s.id)) return toast(`An edit of ${s.id} is already waiting for approval`);
            saudaDialog(s);
          }}><Icon n="pencil" />Edit</button> : <span />}
          {open ? <button className="sm danger" title={none ? 'Cancel sauda' : 'Force close'} onClick={() => endSauda(s)}><EndLabel s={s} /></button> : <span />}
        </div></td>
      )}
    </tr>
  );
}
/* Like the reference's Delete Sales Order: give a reason and type the number to confirm. */
const cancelSauda = (x: Sauda) => confirmDialog({
  title: 'Cancel Sauda', text: `Cancel sauda ${x.id} for ${C(x.party).name}? Nothing has been lifted on it. This action cannot be undone.`,
  ok: 'Cancel sauda', cancel: 'Keep sauda', reason: 'Reason for cancelling', match: x.id,
  onOk: (why) => { x.status = 'Cancelled'; x.history.push({ at: today(), by: 'User', lines: ['Sauda cancelled (nothing lifted). Reason: ' + why] }); commit(); toast(`Sauda ${x.id} cancelled`); },
});
const forceClose = (x: Sauda) => {
  const r = Math.max(0, bal(x).t);
  confirmDialog({
    title: 'Force close sauda', text: `Close sauda ${x.id} for ${C(x.party).name} with about ${f0(r)} t still not lifted? No more loading can be planned on it.`,
    ok: 'Force close', cancel: 'Keep open', reason: 'Reason for closing',
    onOk: (why) => { x.status = 'Closed'; x.history.push({ at: today(), by: 'User', lines: [`Sauda force-closed with ≈${f0(r)} t not lifted. Reason: ${why}`] }); commit(); toast(`Sauda ${x.id} closed`); },
  });
};

/* ---------- View details (read-only), like the reference's sales order view ---------- */
export function saudaView(s0: Sauda) {
  return openDialog({
    title: `Sauda ${s0.id}`, desc: `Booked on ${dt(s0.date)} · read-only`, size: 'lg',
    body: (close) => {
      const s = SD(s0.id) || s0;
      const sch = S.schedules.filter((x) => x.sauda === s.id), ds = dispOf(s);
      return (
        <>
          <div className="dlg-body">
            <div className="vsec"><h4>Sauda</h4><DL rows={saudaFacts(s)} />{s.remark ? <p className="note" style={{ margin: '12px 0 0' }}>Remark: {s.remark}</p> : null}</div>
            <div className="vsec pbox"><PartyBox id={s.party} /></div>
            <div className="vsec"><h4>Item detail</h4>
              <div className="scroll"><table className="stack"><thead><tr><th>Item (base product)</th><th>HSN</th><th className="n">Rate (₹)</th><th>Rate basis</th></tr></thead>
                <tbody>{s.items.map((i) => <tr key={i.p}><td>{P(i.p).name}</td><td>{P(i.p).hsn || '—'}</td><td className="n">{f2(i.rate)}</td><td>{BASIS[i.basis][0]}</td></tr>)}</tbody></table></div>
            </div>
            {s.samples?.length ? (
              <div className="vsec"><h4>Sample items</h4>
                <div className="scroll"><table className="stack"><thead><tr><th>Sample item</th><th className="n">Quantity</th><th className="n">Sent</th><th className="n">Rate (₹ a bag / pack)</th></tr></thead>
                  <tbody>{s.samples.map((x) => <tr key={x.v}><td>{V(x.v).name} <Tag t="Sample" c="m" /></td><td className="n">{f0(x.q)}</td><td className="n">{f0(samplesSent(s)[x.v] || 0)}</td><td className="n">{f2(x.rate)}</td></tr>)}</tbody></table></div>
              </div>
            ) : null}
            <div className="vsec"><h4>Loading schedules</h4>
              {sch.length ? (
                <div className="scroll"><table className="stack"><thead><tr><th>Schedule</th><th>Loading date</th><th>Items</th><th>Status</th></tr></thead>
                  <tbody>{sch.map((x) => (
                    <tr key={x.id}><td><b>{x.id}</b></td><td>{dt(x.date)}</td>
                      <td>{x.items.map((i, j) => <div key={j}>{V(i.v).name}{i.smp ? ' (sample)' : ''}: {f0(i.q)} {V(i.v).unit === 'ton' ? 't' : 'bags'}</div>)}</td><td>{schStatus(x)}</td></tr>
                  ))}</tbody></table></div>
              ) : <p className="note" style={{ margin: 0 }}>No loading schedules yet for this sauda.</p>}
            </div>
            <div className="vsec"><h4>Dispatched</h4>
              {ds.length ? (
                <div className="scroll"><table className="stack"><thead><tr><th>Dispatch</th><th>Date</th><th>Truck</th><th className="n">Bags</th><th className="n">Weight (qtl)</th><th className="n">Grand total (₹)</th></tr></thead>
                  <tbody>{ds.map((x) => (
                    <tr key={x.id}><td><b>{x.id}</b></td><td>{dt(x.date)}</td><td>{x.truck}</td><td className="n">{f0(x.bags)}</td><td className="n">{f2(x.weight)}</td><td className="n">{f2(x.grand)}</td></tr>
                  ))}</tbody></table></div>
              ) : <p className="note" style={{ margin: 0 }}>No dispatches yet for this sauda.</p>}
            </div>
            <div className="vsec"><h4>Change history</h4><History s={s} /></div>
          </div>
          <div className="dlg-foot">
            <button className="ghost" onClick={close}>Close</button>
            {s.status === 'Open' ? <button className="danger" onClick={() => { close(); endSauda(s); }}><EndLabel s={s} /></button> : null}
            {s.status === 'Open' && !pendingEdit(s.id) ? <button onClick={() => { close(); saudaDialog(s); }}><Icon n="pencil" />Edit</button> : null}
          </div>
        </>
      );
    },
  });
}

/* ---------- Sauda list ---------- */
export function SaudaList() {
  useStore();
  /* Overdue saudas first (past lift-by date, balance left), then newest first — like the reference's sales register. */
  const order = S.saudas.slice().reverse().sort((a, b) => +saudaOverdue(b) - +saudaOverdue(a));
  const items: Item[] = order.map((s) => ({
    key: s.id, f: { party: s.party, broker: s.broker || '-', status: saudaStatusKey(s), type: s.type, loadBy: s.loadBy },
    text: [s.id, C(s.party).name, C(s.party).nick || '', TYPE[s.type], B(s.broker).name, ...s.items.map((i) => P(i.p).name)].join(' '),
    node: <SaudaRow s={s} />,
  }));
  return (
    <>
      <PageHead title="Sauda booking" lead="Book a deal by truck, ton or bags with base product rates. Any edit after booking needs approval.">
        <IOButtons name="saudas" what="saudas"
          head={['Sauda', 'Booked on', 'Party', 'Broker', 'Type', 'Quantity', 'Unit', 'Booked (t)', 'Lifted (t)', 'Balance (t)', 'Terms', 'Lift-by date', 'Status', 'Item rates']}
          rows={() => S.saudas.map((s) => [s.id, dt(s.date), C(s.party).name, B(s.broker).name || 'Direct', TYPE[s.type], s.qty, unitOf(s), r2(toTons(s, s.qty)), r2(lifted(s).t),
            r2(Math.max(0, bal(s).t)), s.terms, dt(s.loadBy), bal(s).u <= 0 && s.status === 'Open' ? 'Completed' : s.status,
            s.items.map((i) => `${P(i.p).name} ₹${i.rate} ${BASIS[i.basis][0]}`).join('; ')])} />
        <button onClick={() => saudaDialog(null)}><Icon n="plus" />Create New Sauda</button>
      </PageHead>
      <ListPage k="sauda" ph="Sauda number, party, broker or item…" title="Saudas (in tons)" what="saudas" ncol={12} empty="No saudas yet." note={SAUDA_NOTE}
        head={<SaudaHead />} items={items}
        filters={[
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) },
          { k: 'broker', label: 'Broker', combo: 'broker', all: 'All brokers', opts: [['-', 'Direct, no broker'] as [string, string], ...byName(S.brokers).map((b) => [b.id, b.name] as [string, string])] },
          { k: 'status', label: 'Status', all: 'All statuses', opts: ['Open', 'Not approved yet', 'Overdue', 'Edit waiting for approval', 'Completed', 'Closed', 'Cancelled', 'Approval rejected'].map((v) => [v, v]) },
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
        <button className="ghost" onClick={leave}><Icon n="left" />Back to saudas</button>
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
