import type { ReactNode } from 'react';
import { commit, S, useStore } from '../data/store';
import { B, BASIS, C, calc, itemQty, myName, P, partyLocked, partyOpts, SD, V } from '../data/logic';
import type { Approval, Sauda, SaudaItem } from '../data/types';
import { getMe } from '../data/me';
import { can, go, may } from '../lib/router';
import { dt, f2, today } from '../lib/format';
import { ListPage, type Item } from '../ui/ListPage';
import { confirmDialog, DL, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { saudaView } from './Sauda';
import { saudaFacts, schStatus } from './shared';

/* Sauda edits and loadings more than 5% over the sauda wait here. A change takes effect only once approved. */
const act = (id: string, ok: boolean, quiet?: boolean) => {
  const a = S.approvals.find((x) => x.id === id)!;
  a.status = ok ? 'Approved' : 'Rejected';
  if (a.kind === 'New sauda') {
    const s = SD(a.sauda);
    if (s) { s.approved = ok ? true : 'rejected'; s.history.push({ at: today(), by: ok ? `New sauda approved (${a.id})` : `New sauda rejected (${a.id})`, lines: a.lines }); }
  }
  if (a.kind === 'Sauda edit') {
    const s = SD(a.sauda);
    if (s) {
      if (ok) {
        if (a.changes) {
          const { type, broker, qty, truckWt, truckUnit, terms, items, loadBy, remark, bagKg, date, po, by, party } = a.changes;
          Object.assign(s, { type, broker, qty, truckWt, truckUnit, terms, items, loadBy, remark, bagKg, po, ...(by ? { by } : {}), ...(date ? { date } : {}) });
          /* the party changes only if nothing has been planned or dispatched on the sauda since */
          if (party && party !== s.party) {
            if (partyLocked(s.id)) a.lines = [...a.lines, 'Party not changed: a loading schedule or dispatch now uses this sauda'];
            else s.party = party;
          }
        } else if (a.lines[0]?.startsWith('Rate: Chakki Atta')) {
          const it = s.items.find((i) => i.p === 'P1');
          if (it) it.rate = 2950; // the sample request
        }
      }
      s.history.push({ at: today(), by: ok ? `Approved (${a.id}, from ${a.from})` : `Rejected (${a.id})`, lines: a.lines });
    }
  }
  if (a.kind === 'Sauda close') {
    const s = SD(a.sauda);
    if (s) {
      if (ok && s.status === 'Open') {
        s.status = a.close || 'Closed';
        S.approvals.filter((x) => x !== a && x.sauda === s.id && x.status === 'Pending').forEach((x) => { x.status = 'Withdrawn'; x.reason = `Sauda ${s.status.toLowerCase()}`; });
      }
      s.history.push({ at: today(), by: `${a.close === 'Cancelled' ? 'Cancel' : 'Force close'} ${ok ? 'approved' : 'rejected'} by ${myName()} (${a.id}, asked by ${a.from})`, lines: a.lines });
    }
  }
  if ((a.kind === 'Product edit' || a.kind === 'Variant edit') && ok && a.master) {
    const m = a.master;
    const v = S.variants.find((x) => x.id === m.id);
    /* saved dispatches keep the variant as it was, so their bills don't change */
    if (v) for (const d of S.dispatches) for (const l of d.draft.lines) if (l.v === v.id && !l.snap && d.state !== 'Draft') l.snap = { ...v };
    const target = v || S.products.find((x) => x.id === m.id);
    if (target) Object.assign(target, m.set);
  }
  for (const l of S.schedules.filter((x) => x.approvals?.includes(id))) {
    const st = l.approvals.map((i) => S.approvals.find((x) => x.id === i)?.status);
    l.status = st.includes('Rejected') ? 'Rejected' : st.every((x) => x === 'Approved') ? 'Approved' : 'Waiting for approval';
  }
  commit();
  if (!quiet) toast(`Approval ${a.id} ${a.status.toLowerCase()}`, 'ok');
};
/* Admin: what goes for approval for other logins is only confirmed (Are you sure? Yes / No) and then applied at once.
   The request is still recorded on the Approvals page, approved by the admin, so the trail stays. */
export const isAdminLogin = () => getMe()?.role === 'admin';
export const selfApprove = (ids: string[]) => { for (const id of ids) act(id, true, true); };
export const adminSure = (text: string, onYes: () => void) =>
  confirmDialog({ title: 'Are you sure?', text, ok: 'Yes', cancel: 'No', onOk: () => onYes() });

const stTag = (a: Approval) => <Tag t={a.status} c={a.status === 'Pending' ? 'a' : a.status === 'Approved' ? 'o' : 'w'} />;
/* the person who asked to close a sauda can't approve it themselves */
const ownAsk = (a: Approval) => a.status === 'Pending' && a.kind === 'Sauda close' && !!a.fromLogin && a.fromLogin === getMe()?.email;
const canDecide = (a: Approval) => a.status === 'Pending' && !ownAsk(a) && may('approvals', 'edit');
/* what a request is about: its sauda(s), loading schedule or dispatch */
const about = (a: Approval) => ({
  saudas: (a.sauda || '').split(',').map((x) => SD(x.trim())).filter((x): x is Sauda => !!x),
  sch: S.schedules.find((x) => x.id === a.ref), disp: S.dispatches.find((x) => x.id === a.ref),
});

/* ---------- View: the whole request before deciding it ---------- */
const rateText = (i?: SaudaItem) => (i ? `₹${f2(i.rate)} · ${BASIS[i.basis][0]}` : '—');
/* a pending edit: every item with its rate now and the rate asked for */
function RateChange({ now, ask }: { now: SaudaItem[]; ask: SaudaItem[] }) {
  const ids = [...new Set([...now, ...ask].map((i) => i.p))];
  return (
    <div className="scroll"><table className="stack">
      <thead><tr><th>Item</th><th>Rate now</th><th>Rate asked for</th><th>Change</th></tr></thead>
      <tbody>{ids.map((p) => {
        const a = now.find((i) => i.p === p), b = ask.find((i) => i.p === p);
        const ch = !a ? 'Added' : !b ? 'Removed' : +a.rate !== +b.rate || a.basis !== b.basis ? 'Changed' : '';
        return <tr key={p}><td>{P(p).name}</td><td>{rateText(a)}</td><td>{ch ? <b>{rateText(b)}</b> : rateText(b)}</td><td>{ch ? <Tag t={ch} c={ch === 'Removed' ? 'w' : 'a'} /> : 'No change'}</td></tr>;
      })}</tbody>
    </table></div>
  );
}
const approvalView = (id: string) => openDialog({
  title: `Approval ${id}`, desc: 'The full request. Nothing changes until it is approved.', size: 'lg',
  body: (close) => {
    const a = S.approvals.find((x) => x.id === id);
    if (!a) return <><div className="dlg-body"><p className="note">This request is no longer here.</p></div><div className="dlg-foot"><button className="ghost" onClick={close}>Close</button></div></>;
    const { saudas, sch, disp } = about(a), asked = a.status === 'Pending' ? a.changes : null;
    const decide = (ok: boolean) => { close(); act(a.id, ok); };
    return (
      <>
        <div className="dlg-body">
          <div className="vsec"><h4>Request</h4>
            <DL rows={[['Status', stTag(a)], ['Type', a.kind], ['Raised from', a.from || '—'], ['Raised on', dt(a.at)], ...(a.reason ? [['Reason', a.reason] as [string, string]] : [])]} />
          </div>
          <div className="vsec"><h4>What changes</h4><div className="alert a">{a.lines.map((x, i) => <div key={i}>{x}</div>)}</div></div>
          {sch ? (
            <div className="vsec"><h4>Loading schedule {sch.id}</h4>
              <DL rows={[['Party', C(sch.party).name], ['Loading date', dt(sch.date)], ['Status', schStatus(sch)], ['Items', <>{sch.items.map((i, j) => <div key={j}>{V(i.v).name}: {itemQty(V(i.v), i.q)}</div>)}</>], ...(sch.instr ? [['Loading instruction', <b>{sch.instr}</b>] as [string, ReactNode]] : [])]} />
            </div>
          ) : null}
          {disp ? (
            <div className="vsec"><h4>Dispatch {disp.id}</h4>
              <DL rows={[['Party', C(disp.party).name], ['Dispatch date', dt(disp.date)], ['Truck', disp.truck || '—'], ['Weight (qtl)', f2(disp.weight)], ['Amount to receive', '₹' + f2(calc(disp.draft).receive)], ['Status', disp.state || 'Final']]} />
            </div>
          ) : null}
          {saudas.map((s) => (
            <div className="vsec" key={s.id}><h4>Sauda {s.id}{asked ? ' as it is now' : ''}</h4>
              <DL rows={[['Party', C(s.party).name], ...saudaFacts(s)]} />
              {s.remark ? <p className="note" style={{ margin: '12px 0 0' }}>Remark: {s.remark}</p> : null}
              <h4 style={{ marginTop: 16 }}>Items and rates</h4>
              {asked ? <RateChange now={s.items} ask={asked.items} /> : (
                <div className="scroll"><table className="stack"><thead><tr><th>Item</th><th>Rate</th></tr></thead>
                  <tbody>{s.items.map((i) => <tr key={i.p}><td>{P(i.p).name}</td><td>{rateText(i)}</td></tr>)}</tbody></table></div>
              )}
            </div>
          ))}
        </div>
        <div className="dlg-foot">
          <button className="ghost" onClick={close}>Close</button>
          {saudas.length === 1 && can('sauda') ? <button className="ghost" onClick={() => { close(); saudaView(saudas[0]); }}><Icon n="eye" />Open sauda</button> : null}
          {sch && can('schedule-view') ? <button className="ghost" onClick={() => { close(); go('schedule-view/' + sch.id); }}><Icon n="eye" />Open schedule</button> : null}
          {disp && can('dispatch-view') ? <button className="ghost" onClick={() => { close(); go('dispatch-view/' + disp.id); }}><Icon n="eye" />Open dispatch</button> : null}
          {canDecide(a) ? <>
            <button className="danger" onClick={() => decide(false)}><Icon n="x" />Reject</button>
            <button onClick={() => decide(true)}><Icon n="check" />Approve</button>
          </> : null}
        </div>
      </>
    );
  },
});

export default function Approvals() {
  useStore();
  /* newest first; those still waiting come before the decided ones, so none is hidden on a later page */
  const all = S.approvals.slice().reverse(), waits = all.filter((a) => a.status === 'Pending');
  const items: Item[] = [...waits, ...all.filter((a) => a.status !== 'Pending')].map((a) => {
    const { saudas, sch, disp } = about(a);
    const parties = [...new Set([...saudas.map((s) => s.party), sch?.party, disp?.party, a.changes?.party].filter((x): x is string => !!x))];
    const brokers = [...new Set([...saudas.map((s) => s.broker), sch?.broker, a.changes?.broker].filter((x): x is string => !!x))];
    const names = [...saudas.flatMap((s) => s.items.map((i) => P(i.p).name)), ...(a.changes?.items || []).map((i) => P(i.p).name),
      ...(sch?.items || []).map((i) => V(i.v).name), ...(disp?.draft.lines || []).map((l) => (l.snap || V(l.v)).name)];
    return {
      key: a.id, f: { status: a.status, kind: a.kind, party: parties, broker: brokers, date: a.at },
      text: [a.id, a.kind, a.sauda, a.ref, a.from, a.status, a.reason, dt(a.at), ...a.lines, ...parties.flatMap((p) => [C(p).name, C(p).nick]), ...brokers.map((b) => B(b).name), ...names].filter(Boolean).join(' '),
      node: (
        <tr>
          <td><b>{a.id}</b></td><td>{a.kind}</td><td>{a.sauda || ''}{a.ref ? ' · ' + a.ref : ''}{parties.length ? <div className="note">{parties.map((p) => C(p).name).join(', ')}{brokers.length ? ' · ' + brokers.map((b) => B(b).name).join(', ') : ''}</div> : null}</td><td>{a.from || ''}</td>
          <td className="wrap">{a.lines.map((x, i) => <div key={i}>{x}</div>)}{a.reason ? <div className="note">Reason: {a.reason}</div> : null}</td>
          <td>{dt(a.at)}</td><td>{stTag(a)}</td>
          <td>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <button className="sm ghost" onClick={() => approvalView(a.id)}><Icon n="eye" />View</button>
              {canDecide(a) ? <>
                <button className="sm" onClick={() => act(a.id, true)}><Icon n="check" />Approve</button>
                <button className="sm danger" onClick={() => act(a.id, false)}><Icon n="x" />Reject</button>
              </> : null}
            </div>
            {ownAsk(a) ? <span className="note">Another approver decides (you asked)</span> : null}
          </td>
        </tr>
      ),
    };
  });
  const opts = (l: string[]): [string, string][] => l.map((v) => [v, v]);
  return (
    <>
      <PageHead title="Approvals" lead="Saudas and changes waiting for approval." />
      <ListPage k="approvals" ph="Search by broker, item, party, sauda or approval number…" title={`Approval requests (${waits.length} waiting, shown first)`} what="approval requests" ncol={8}
        empty="No approval requests yet." items={items}
        head={<tr><th>Approval</th><th>Type</th><th>Sauda / item</th><th>Raised from</th><th>Change</th><th>Raised on</th><th>Status</th><th>Actions</th></tr>}
        filters={[
          { k: 'broker', label: 'Broker', combo: 'broker', all: 'All brokers', opts: S.brokers.map((b) => [b.id, b.name]) },
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) },
          { k: 'kind', label: 'Type', all: 'All types', opts: opts([...new Set(all.map((a) => a.kind))].sort()) },
          { k: 'status', label: 'Status', all: 'All statuses', opts: opts(['Pending', 'Approved', 'Rejected', 'Withdrawn']) },
        ]} />
    </>
  );
}
