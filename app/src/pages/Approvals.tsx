import { commit, S, useStore } from '../data/store';
import { myName, partyLocked, SD } from '../data/logic';
import { getMe } from '../data/me';
import { may } from '../lib/router';
import { dt, today } from '../lib/format';
import { Pager, usePages } from '../ui/ListPage';
import { confirmDialog, Icon, PageHead, Tag, toast } from '../ui/kit';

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

export default function Approvals() {
  useStore();
  /* 10 a page, newest first; those still waiting come before the decided ones, so none is hidden on a later page */
  const all = S.approvals.slice().reverse(), waits = all.filter((a) => a.status === 'Pending');
  const pg = usePages([...waits, ...all.filter((a) => a.status !== 'Pending')]);
  return (
    <>
      <PageHead title="Approvals" lead="Saudas and changes waiting for approval." />
      <div className="card">
        <div className="hd"><div><h3>Approval requests</h3><span className="note">{waits.length} waiting, shown first</span></div></div>
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Approval</th><th>Type</th><th>Sauda / item</th><th>Raised from</th><th>Change</th><th>Raised on</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {pg.total ? pg.slice.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.id}</b></td><td>{a.kind}</td><td>{a.sauda || ''}{a.ref ? ' · ' + a.ref : ''}</td><td>{a.from || ''}</td>
                  <td className="wrap">{a.lines.map((x, i) => <div key={i}>{x}</div>)}{a.reason ? <div className="note">Reason: {a.reason}</div> : null}</td>
                  <td>{dt(a.at)}</td>
                  <td><Tag t={a.status} c={a.status === 'Pending' ? 'a' : a.status === 'Approved' ? 'o' : 'w'} /></td>
                  <td>{a.status === 'Pending' && a.kind === 'Sauda close' && a.fromLogin && a.fromLogin === getMe()?.email ? <span className="note">Another approver decides (you asked)</span> : a.status === 'Pending' && may('approvals', 'edit') ? (
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <button className="sm" onClick={() => act(a.id, true)}><Icon n="check" />Approve</button>
                      <button className="sm danger" onClick={() => act(a.id, false)}><Icon n="x" />Reject</button>
                    </div>
                  ) : null}</td>
                </tr>
              )) : <tr><td colSpan={8} className="note">No approval requests yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager p={pg} what="approval requests" />
      </div>
    </>
  );
}
