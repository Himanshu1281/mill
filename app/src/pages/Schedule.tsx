import { useEffect, useState } from 'react';
import { commit, S, useStore } from '../data/store';
import {
  B, BASIS, bal, byName, P, C, partyOpts, pName, qtyText, firstVar, fitsLoad, itemQty, lifted, loadOf, NO_MIX, qtlToTon, tonToQtl, nextApprovalId, pendingEdit, pendSched, saudaProducts, schBags, schQty, SD, schWhyNoDispatch, schWt, toTons, TYPE, unitOf, V,
} from '../data/logic';
import type { Sauda, Schedule } from '../data/types';
import { addDays, dt, f0, f2, r2, today } from '../lib/format';
import { can, go, goBack, may } from '../lib/router';
import { BackBtn } from '../ui/Back';
import { RecIds, SaudaIds } from './Sauda';
import { Combo } from '../ui/Combo';
import { blockedDialog, confirmDialog, DL, Icon, PageHead, Tag, toast } from '../ui/kit';
import { clearSearches, IOButtons, ListPage, Paged, type Item } from '../ui/ListPage';
import { histDialog, PartyBox, RatesTable, saudaFacts, schStatus, approx, balTons } from './shared';
import { NEW_SAUDA, saudaDialog } from './saudaForm';
import { dispOpen } from './Dispatch';
import { adminSure, isAdminLogin, selfApprove } from './Approvals';

/* Same buttons on every schedule row: View · Dispatch · Delete. A button that can't be used yet is greyed out, with the reason on hover. */
function SchActions({ l, view = true, after }: { l: Schedule; view?: boolean; after?: () => void }) {
  const nd = schWhyNoDispatch(l), ndel = l.status === 'Dispatched' ? 'A dispatched schedule cannot be deleted' : '';
  return (
    <div className="row">
      {view ? <button className="sm ghost" onClick={() => go('schedule-view/' + l.id)}><Icon n="eye" />View</button> : null}
      {may('dispatch', 'create') ? <button className="sm" disabled={!!nd} title={nd || undefined} onClick={() => dispOpen(l.id)}><Icon n="dispatch" />Dispatch</button> : null}
      {may('schedule', 'delete') ? <button className="sm danger" disabled={!!ndel} title={ndel || undefined} onClick={() => confirmDialog({
        title: 'Delete Schedule', text: `Are you sure you want to delete loading schedule ${l.id}? This action cannot be undone.`,
        onOk: () => { S.schedules = S.schedules.filter((x) => x.id !== l.id); commit(); toast(`Schedule ${l.id} deleted`); after?.(); },
      })}><Icon n="trash" />Delete</button> : null}
    </div>
  );
}
const itemsText = (l: Schedule) => l.items.map((i, j) => <div key={j}>{V(i.v).name}: {itemQty(V(i.v), i.q)}</div>);

export function ScheduleList() {
  useStore();
  const items: Item[] = S.schedules.slice().reverse().map((l) => ({
    key: l.id, f: { party: l.party, status: l.status, date: l.date },
    text: [l.id, dt(l.date), C(l.party).name, C(l.party).nick || '', l.sauda || 'not linked', l.status, ...l.items.map((i) => V(i.v).name)].join(' '),
    node: (
      <tr><td><b>{l.id}</b></td><td>{dt(l.date)}</td><td>{pName(l.party)}</td><td>{l.sauda || <Tag t="Not linked" c="a" />}</td>
        <td>{itemsText(l)}</td><td>{schStatus(l)}</td><td className="r"><SchActions l={l} /></td></tr>
    ),
  }));
  return (
    <>
      <PageHead title="Loading schedule" lead="Trucks planned against a sauda.">
        <IOButtons name="loading_schedules" what="schedules"
          head={['Schedule', 'Loading date', 'Party', 'Sauda', 'Broker', 'Items', 'Bags', 'Weight (qtl)', 'Status', 'Instruction']}
          rows={() => S.schedules.map((l) => [l.id, dt(l.date), C(l.party).name, l.sauda || 'Not linked', B(l.broker).name || 'Direct',
            l.items.map((i) => `${V(i.v).name}: ${itemQty(V(i.v), i.q)}`).join('; '), schBags(l) || '', r2(schWt(l)), l.status, l.instr || ''])} />
        {may('schedule', 'create') ? <button onClick={schedDialog}><Icon n="plus" />Create New Schedule</button> : null}
      </PageHead>
      <ListPage k="schedule" ph="Search schedules by number, party, sauda, item or status…" title="Loading schedules" what="schedules" ncol={7}
        empty="No loading schedules yet." items={items}
        head={<tr><th>Schedule</th><th>Loading date</th><th>Party</th><th>Sauda</th><th>Items</th><th>Status</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: partyOpts().map((o) => [o.v, o.t]) },
          { k: 'status', label: 'Status', all: 'All statuses', opts: ['Sauda not linked', 'Waiting for approval', 'Approved', 'Rejected', 'Dispatched'].map((v) => [v, v]) },
          { k: 'date', label: 'Loading date', type: 'range' },
        ]} />
    </>
  );
}

/* ---------- Create New Loading Schedule (dialog) ---------- */
interface LSItem { v: string; q: string | number; rate: string | number }
interface LS { party: string; sauda: string; broker: string; date: string; instr: string; items: LSItem[] }
const newLS = (): LS => ({ party: 'C1', sauda: '', broker: '', date: addDays(1), instr: '', items: [{ v: 'V1', q: '', rate: '' }] });
/* Create New Loading Schedule opens as its own full page, like Create Sauda. */
export const schedDialog = () => go('schedule-new');
export function ScheduleNew() {
  useStore();
  return (
    <>
      <PageHead title="Create New Loading Schedule" lead="Plan a truck against a sauda.">
        <BackBtn fallback="schedule" />
      </PageHead>
      <SchedForm close={() => goBack('schedule')} />
    </>
  );
}

function SchedForm({ close }: { close: () => void }) {
  const [L, setL] = useState<LS>(newLS);
  const set = (p: Partial<LS>) => setL((x) => ({ ...x, ...p }));
  const setItem = (i: number, p: Partial<LSItem>) => set({ items: L.items.map((it, j) => (j === i ? { ...it, ...p } : it)) });
  const s = SD(L.sauda);
  const { cur, pen } = s ? saudaProducts(s) : { cur: [] as string[], pen: [] as string[] };
  const allowed = s ? S.variants.filter((v) => cur.includes(v.p) || pen.includes(v.p)) : S.variants;
  const vName = (o: { name: string; p: string }) => o.name + (pen.includes(o.p) ? ' (sauda edit waiting for approval)' : '');
  /* a truck is loose or bagged, never both: with one kind on it, only that kind can be added */
  const load = loadOf(L.items.map((i) => V(i.v))), loose = load === 'loose';
  const both = loadOf(allowed) === 'mixed';
  const rowsOf = (x: Sauda | undefined, k: 'loose' | 'bag'): LSItem[] => {
    const unit = k === 'loose' ? 'ton' : 'bag';
    const ids = x ? x.items.map((i) => firstVar(i.p, unit)) : [S.variants.find((v) => v.unit === unit)?.id];
    return ids.filter((v): v is string => !!v).map((v) => ({ v, q: '', rate: '' }));
  };
  const inRows = new Set(L.items.map((i) => i.v));
  const fits = allowed.filter((v) => fitsLoad(v, load));
  const freeV = fits.filter((v) => !inRows.has(v.id));
  const addList = freeV.length ? freeV : fits;
  const [addV, setAddV] = useState('');
  const addPick = addList.some((v) => v.id === addV) ? addV : addList[0]?.id || '';
  const saudaOpts = S.saudas.filter((x) => x.party === L.party && x.status === 'Open' && bal(x).u > 0);

  const issues = () => {
    if (!s) return [] as { k: string; t: string }[];
    const out: { k: string; t: string }[] = [];
    const pe = pendingEdit(s.id);
    if (L.items.some((it) => pen.includes(V(it.v).p))) out.push({ k: 'pen', t: `Uses item(s) from the sauda edit waiting for approval (${pe?.id}). The schedule will be waiting for approval.` });
    if (s.type !== 'truck') {
      const effQty = pe && pe.changes ? +pe.changes.qty : +s.qty;
      const reserved = pendSched(s).reduce((a, l) => a + schQty(s, l.items), 0);
      const left = Math.max(0, effQty - lifted(s).u - reserved);
      const q = schQty(s, L.items);
      const why = reserved ? ` (balance after ${f0(reserved)} ${unitOf(s)} already scheduled)` : '';
      if (q > left * 1.05) out.push({ k: 'var', t: `Total ${f0(q)} ${unitOf(s)} is over the ${f0(left)} ${unitOf(s)} left on the sauda${why} by more than 5%. Needs approval, or edit the sauda quantity.` });
      else if (q > left) out.push({ k: 'ok', t: `${f0((q / left - 1) * 100)}% over the sauda balance${why}, within the 5% allowance.` });
    }
    return out;
  };
  const iss = issues();

  const save = () => {
    if (!L.date) return toast('Enter the loading date');
    if (!L.items.length || L.items.some((i) => !+i.q)) return toast('Enter a quantity for every item');
    if (load === 'mixed') return void blockedDialog('Loose and bagged items together', NO_MIX);
    if (L.items.some((i) => +i.q < 0 || +i.rate < 0)) return toast("Quantities and rates can't be negative");
    const vars = iss.filter((x) => x.k === 'var');
    if (isAdminLogin() && vars.length) return void adminSure(vars.map((x) => x.t).join(' ') + ' Create the schedule anyway?', () => saveNow(true));
    saveNow(false);
  };
  const saveNow = (admin: boolean) => {
    const id = 'L-0' + S.seq.l++;
    const mine: string[] = [];
    const aps: string[] = [];
    for (const x of iss.filter((x) => x.k === 'var')) {
      const aid = nextApprovalId();
      S.approvals.push({ id: aid, kind: 'Quantity variance', ref: id, sauda: L.sauda, from: 'Loading schedule', at: today(), status: 'Pending', lines: [x.t] });
      aps.push(aid); mine.push(aid);
    }
    const pe = s && pendingEdit(s.id);
    if (pe && iss.some((x) => x.k === 'pen')) aps.push(pe.id);
    clearSearches();
    S.schedules.push({
      id, party: L.party, sauda: L.sauda, broker: s ? s.broker : L.broker, date: L.date, instr: L.instr,
      status: !L.sauda ? 'Sauda not linked' : aps.length ? 'Waiting for approval' : 'Approved', approvals: aps,
      items: L.items.map((i) => ({ v: i.v, q: +i.q, rate: i.rate === '' ? '' : +i.rate })),
    });
    if (admin) selfApprove(mine); else commit();
    close();
    const waits = S.schedules.find((x) => x.id === id)?.status === 'Waiting for approval';
    toast(waits ? `Schedule ${id} created, waiting for approval` : `Schedule ${id} created`, 'ok');
  };

  const bg = L.items.reduce((a, it) => a + (V(it.v).unit === 'bag' ? +it.q || 0 : 0), 0);
  const wq = L.items.reduce((a, it) => a + (+it.q || 0) * (V(it.v).unit === 'ton' ? 10 : V(it.v).qtl), 0);
  return (
    <>
      <div className="card">
        <h3 className="ih"><Icon n="schedule" />Schedule details</h3>
        <div className="grid g3">
          <label>Party *<Combo noun="party" label="Party" value={L.party} options={partyOpts()}
            onChange={(v) => set({ party: v, sauda: '', broker: '', items: [{ v: 'V1', q: '', rate: '' }] })} /></label>
          <label>Sauda<Combo noun="sauda" label="Sauda" value={L.sauda} pinned={[{ v: '', t: 'No sauda yet, link later' }]}
            options={saudaOpts.map((x) => ({ v: x.id, t: `${x.id} · ${TYPE[x.type]} · ${qtyText(x, bal(x).u)} left` }))}
            onChange={(v) => {
              const x = SD(v);
              /* the sauda's items come in, all of one kind: that of its first item */
              const f = x?.items.map((i) => firstVar(i.p)).find(Boolean);
              set(x ? { sauda: v, broker: x.broker, items: f ? rowsOf(x, V(f).unit === 'ton' ? 'loose' : 'bag') : [] } : { sauda: v });
            }} /></label>
          <label>Broker<Combo noun="broker" label="Broker" value={s ? s.broker : L.broker} disabled={!!s} pinned={[{ v: '', t: 'Direct, no broker' }]}
            options={byName(S.brokers).map((b) => ({ v: b.id, t: b.name }))} onChange={(v) => set({ broker: v })} /></label>
          <label>Loading date *<input type="date" value={L.date} onChange={(e) => set({ date: e.target.value })} /></label>
        </div>
        <div style={{ marginTop: 16 }}>
          {!s ? <div className="alert a">No sauda: the broker can be entered here. This schedule cannot be dispatched until a sauda is linked.</div> : (
            <div className="card mint" style={{ margin: 0 }}>
              <div className="hd">
                <h3>Sauda {s.id} · {TYPE[s.type]} · {s.terms}</h3>
                <div className="row">
                  {pendingEdit(s.id) ? <Tag t="Edit waiting for approval" c="a" /> : null}
                  {/* The sauda edit opens in its own dialog on top; this schedule stays open underneath. */}
                  {may('sauda', 'edit') ? <button className="sm ghost" disabled={!!pendingEdit(s.id)} onClick={() => saudaDialog(s, { from: 'Loading schedule' })}><Icon n="pencil" />Edit sauda</button> : null}
                </div>
              </div>
              <div className="facts">
                <div><span className="note">Booked</span><b>{f0(s.qty)} {unitOf(s)}</b><span className="note">{approx(s).trim()}{f0(toTons(s, s.qty))} t</span></div>
                <div><span className="note">Lifted</span><b>{qtyText(s, lifted(s).u)}</b><span className="note">{f0(lifted(s).t)} t</span></div>
                <div><span className="note">Balance</span><b>{qtyText(s, bal(s).u)}</b><span className="note">{approx(s).trim()}{balTons(s)} t</span></div>
                <div><span className="note">Other open schedules</span><b>{pendSched(s).length}</b><span className="note">{pendSched(s).map((x) => x.id).join(', ') || 'none'}</span></div>
                <div><span className="note">Lift-by date</span><b>{dt(s.loadBy)}</b><span className="note">{B(s.broker).name || 'Direct'}, locked</span></div>
              </div>
              <div className="note">Rates: {s.items.map((i) => `${P(i.p).name} ₹${f0(i.rate)} ${BASIS[i.basis][0]}`).join(' · ')}</div>
            </div>
          )}
        </div>
      </div>
      <div className="card">
        <h3 className="ih"><Icon n="products" />Item-wise details</h3>
        {both ? (
          <div className="radio" role="radiogroup" aria-label="What goes on this truck" style={{ margin: '8px 0' }}>
            {(['bag', 'loose'] as const).map((k) => <label key={k}><input type="radio" name="ls-load" checked={load === k} onChange={() => set({ items: rowsOf(s, k) })} />{k === 'bag' ? 'Bagged items' : 'Loose items (tanker)'}</label>)}
          </div>
        ) : null}
        <p className="note">{loose ? 'Loose items are entered in quintals.' : 'Bagged items are entered in bags.'} Loose and bagged items can't go on the same truck. {s ? 'Items come from the sauda; for any other item, edit the sauda first (needs approval).' : 'No sauda: any item can be added.'} Rate is optional.</p>
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Item (variant)</th><th className="n">Quantity ({loose ? 'quintal' : 'bags'})</th><th className="n">Weight ({loose ? 't' : 'qtl'})</th><th className="n">Rate (₹)</th><th></th></tr></thead>
            <tbody>
              {L.items.length ? L.items.map((it, i) => {
                const v = V(it.v);
                return (
                  <tr key={i}>
                    <td><Combo noun="variant" label="Item" value={it.v} options={(L.items.length > 1 ? fits : allowed).map((o) => ({ v: o.id, t: vName(o) }))} onChange={(x) => setItem(i, V(x).unit === v.unit ? { v: x } : { v: x, q: '' })} /></td>
                    <td className="n"><input className="num" type="number" min={0} inputMode="decimal" aria-label="Quantity" value={v.unit === 'ton' ? tonToQtl(it.q) : it.q} onChange={(e) => setItem(i, { q: v.unit === 'ton' ? qtlToTon(e.target.value) : e.target.value })} /></td>
                    <td className="n">{f2((+it.q || 0) * (loose ? 1 : v.unit === 'ton' ? 10 : v.qtl))}</td>
                    <td className="n"><input className="num" type="number" min={0} inputMode="decimal" aria-label="Rate" placeholder="Optional" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} /></td>
                    <td><button className="sm ghost" onClick={() => set({ items: L.items.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td>
                  </tr>
                );
              }) : <tr><td colSpan={5} className="note">No items yet.</td></tr>}
              {L.items.length ? (
                <tr className="total"><td data-l=""><b>Total</b></td><td className="n"><b>{f0(loose ? wq : bg)}</b></td><td className="n"><b>{f2(loose ? wq / 10 : wq)}</b></td><td></td><td></td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="addrow">
          <Combo noun="variant" label="Item to add" value={addPick} options={addList.map((o) => ({ v: o.id, t: vName(o) }))} onChange={setAddV} style={{ maxWidth: 260 }} />
          <button className="sm ghost" onClick={() => addPick && set({ items: [...L.items, { v: addPick, q: '', rate: '' }] })}><Icon n="plus" />Add item</button>
        </div>
      </div>
      <div className="card">
        <h3 className="ih"><Icon n="truck" />Loading instruction</h3>
        <label>Instruction for the loading team<textarea placeholder="e.g. load Atta first, then Suji" value={L.instr} onChange={(e) => set({ instr: e.target.value })} /></label>
        <div style={{ marginTop: 12 }}>{iss.map((x, i) => <div key={i} className={'alert ' + (x.k === 'ok' ? 'o' : x.k === 'pen' ? 'a' : '')}>{x.t}</div>)}</div>
      </div>
      <div className="pfoot"><button className="ghost" onClick={close}>Cancel</button><button onClick={save}>Create Schedule</button></div>
    </>
  );
}

/* ---------- View schedule: a full page with the schedule, its items, the party, and the sauda (link one here if it has none) ---------- */
export function ScheduleView({ id }: { id: string }) {
  useStore();
  const l = S.schedules.find((x) => x.id === id);
  const [pick, setPick] = useState('');
  useEffect(() => { if (!l) go('schedule'); }, [l]);
  /* Back from Create New Sauda: the new sauda is ready to link. */
  useEffect(() => {
    if (l && NEW_SAUDA.presel) {
      const p = NEW_SAUDA.presel;
      NEW_SAUDA.presel = '';
      if (S.saudas.some((x) => x.id === p && x.party === l.party)) { setPick(p); toast(`Sauda ${p} created. Click Link sauda to link it to ${l.id}.`); }
    }
  }, [l]);
  if (!l) return null;
  const s = l.sauda ? SD(l.sauda) : undefined;
  const open = S.saudas.filter((x) => x.party === l.party && x.status === 'Open' && bal(x).u > 0);
  const link = (sure?: boolean) => {
    if (!pick) return toast('Select a sauda');
    const x = SD(pick)!;
    /* Only items that are on the sauda can be dispatched against it, so a sauda without them can't be linked. */
    const missing = l.items.filter((it) => !x.items.some((i) => i.p === V(it.v).p));
    if (missing.length) return blockedDialog(`Can't link ${pick}`,
      `${missing.map((it) => V(it.v).name).join(', ')} ${missing.length > 1 ? 'are' : 'is'} not on sauda ${pick}. Pick another sauda, or edit the sauda to add the item (needs approval).`);
    /* Same 5% rule as a new schedule: more than 5% over the sauda balance waits for approval. */
    const aps: string[] = [];
    const admin = isAdminLogin();
    if (x.type !== 'truck') {
      const reserved = pendSched(x).filter((o) => o.id !== l.id).reduce((a, o) => a + schQty(x, o.items), 0);
      const left = Math.max(0, +x.qty - lifted(x).u - reserved), q = schQty(x, l.items);
      if (q > left * 1.05 && admin && !sure) return void adminSure(`Total ${f0(q)} ${unitOf(x)} is over the ${f0(left)} ${unitOf(x)} left on sauda ${pick} by more than 5%. Link it anyway?`, () => link(true));
      if (q > left * 1.05) {
        const aid = nextApprovalId();
        S.approvals.push({ id: aid, kind: 'Quantity variance', ref: l.id, sauda: pick, from: 'Loading schedule', at: today(), status: 'Pending',
          lines: [`Total ${f0(q)} ${unitOf(x)} is over the ${f0(left)} ${unitOf(x)} left on the sauda by more than 5%. Needs approval, or edit the sauda quantity.`] });
        aps.push(aid);
      }
    }
    l.sauda = pick; l.broker = x.broker; l.approvals = aps; l.status = aps.length ? 'Waiting for approval' : 'Approved';
    (l.log = l.log || []).push({ at: today(), t: `Sauda ${pick} linked` });
    if (admin && aps.length) { selfApprove(aps); toast(`Sauda ${pick} linked to schedule ${l.id}`, 'ok'); setPick(''); return; }
    commit();
    toast(aps.length ? `Sauda ${pick} linked to ${l.id}. It is over the sauda balance, so it waits for approval (${aps[0]}).` : `Sauda ${pick} linked to schedule ${l.id}`);
    setPick('');
  };
  /* Unlink: the schedule goes back to "Sauda not linked"; its pending quantity checks against that sauda are withdrawn. */
  const unlink = () => confirmDialog({
    title: 'Unlink Sauda', text: `Unlink sauda ${l.sauda} from schedule ${l.id}? The schedule can't be dispatched until a sauda is linked again.`,
    ok: 'Unlink sauda', cancel: 'Keep linked', reason: 'Reason for unlinking',
    onOk: (why) => {
      const was = l.sauda;
      S.approvals.filter((a) => a.ref === l.id && a.status === 'Pending').forEach((a) => { a.status = 'Withdrawn'; });
      l.sauda = ''; l.broker = ''; l.approvals = []; l.status = 'Sauda not linked';
      (l.log = l.log || []).push({ at: today(), t: `Sauda ${was} unlinked. Reason: ${why}` });
      commit();
      toast(`Sauda ${was} unlinked from schedule ${l.id}`);
    },
  });
  const newSauda = () => saudaDialog(null, { party: l.party, back: 'schedule-view/' + l.id });
  return (
    <>
      <PageHead title={`Schedule ${l.id}`} lead={`${C(l.party).name} · loading on ${dt(l.date)}`}>
        <BackBtn fallback="schedule" />
      </PageHead>
      <div className="card"><h3 className="ih"><Icon n="schedule" />Schedule details</h3>
        {l.instr ? <div className="instr"><Icon n="truck" /><div><small>Loading instruction</small>{l.instr}</div></div> : null}
        <DL rows={[['Schedule', <b>{l.id}</b>], ['Status', schStatus(l)], ['Loading date', dt(l.date)], ['Party', C(l.party).name],
          ['Sauda', l.sauda ? <SaudaIds ids={l.sauda} /> : <Tag t="Not linked" c="a" />], ['Dispatch', <RecIds ids={S.dispatches.filter((d) => (d.sch || '').split(', ').includes(l.id)).map((d) => d.id).join(', ')} page="dispatch-view" />], ['Broker', B(l.broker).name || 'Direct'], ...(loadOf(l.items.map((i) => V(i.v))) === 'loose' ? [] : [['Total bags', f0(schBags(l))] as [string, string]]), ['Total weight (qtl)', f2(schWt(l))]]} />
      </div>
      {(l.log || []).length ? (
        <div className="card"><h3 className="ih"><Icon n="history" />Sauda link history</h3>
          {l.log!.map((x, i) => <div key={i} className="alert o" style={{ marginTop: 8 }}><b>{dt(x.at)}</b> · {x.t}</div>)}</div>
      ) : null}
      <div className="card"><h3 className="ih"><Icon n="products" />Items to load</h3>
        <Paged list={l.items} what="items">{(sl) => <div className="scroll"><table className="stack"><thead><tr><th>Item</th><th className="n">Quantity</th><th>Unit</th><th className="n">Weight (qtl)</th></tr></thead>
          <tbody>{sl.map((i, j) => { const v = V(i.v); return <tr key={j}><td>{v.name}</td><td className="n">{f0(v.unit === 'ton' ? tonToQtl(i.q) : i.q)}</td><td>{v.unit === 'ton' ? 'quintal' : 'bags'}</td><td className="n">{f2(+i.q * (v.unit === 'ton' ? 10 : v.qtl))}</td></tr>; })}</tbody>
        </table></div>}</Paged>
      </div>
      <div className="card"><PartyBox id={l.party} /></div>
      {s ? (
        <div className="card">
          <div className="hd">
            <h3 className="ih" style={{ margin: 0 }}><Icon n="sauda" />Sauda {s.id}</h3>
            <div className="row">
              {s.status === 'Open' && may('sauda', 'edit') ? <button className="sm ghost" disabled={!!pendingEdit(s.id)} title={pendingEdit(s.id) ? `An edit of ${s.id} is already waiting for approval` : undefined}
                onClick={() => saudaDialog(s, { from: 'Loading schedule ' + l.id })}><Icon n="pencil" />Edit sauda</button> : null}
              <button className="sm ghost" onClick={() => histDialog(s)}><Icon n="history" />Change history</button>
              {may('schedule', 'edit') ? <button className="sm danger" disabled={l.status === 'Dispatched'} title={l.status === 'Dispatched' ? 'A dispatched schedule stays with its sauda' : undefined} onClick={unlink}><Icon n="x" />Unlink sauda</button> : null}
            </div>
          </div>
          <DL rows={saudaFacts(s)} />
          <h4 style={{ margin: '20px 0 8px', fontSize: 14 }}>Sauda rates</h4>
          <RatesTable s={s} />
          {s.remark ? <p className="note" style={{ margin: '12px 0 0' }}>Remark: {s.remark}</p> : null}
        </div>
      ) : (
        <div className="card"><h3 className="ih"><Icon n="sauda" />Link a sauda</h3>
          <div className="alert a" style={{ marginBottom: 16 }}>This schedule has no sauda yet. Link one of {C(l.party).name}'s open saudas to approve it for dispatch.</div>
          {!may('schedule', 'edit') ? null : open.length ? (
            <>
              <div className="row linkrow">
                <label style={{ minWidth: 280, flex: '1 1 280px' }}>Open sauda *
                  <Combo noun="sauda" label="Open sauda" value={pick} placeholder="Select sauda" onChange={setPick}
                    options={open.map((x) => ({ v: x.id, t: `${x.id} · ${TYPE[x.type]} · balance ${approx(x).trim()}${f0(Math.max(0, bal(x).t))} t · lift by ${dt(x.loadBy)}` }))} /></label>
                <button onClick={() => link()}><Icon n="plus" />Link sauda</button>
                {can('sauda-new') ? <><span className="note">or</span>
                <button className="ghost" onClick={newSauda}><Icon n="plus" />Create New Sauda</button></> : null}
              </div>
              <p className="note" style={{ margin: '10px 0 0' }}>Create New Sauda opens the sauda page for {C(l.party).name}; after saving you come back here with it ready to link.</p>
            </>
          ) : (
            <>
              <p className="note" style={{ margin: 0 }}>{C(l.party).name} has no open sauda with balance. Create one, and you'll come back here to link it.</p>
              {can('sauda-new') ? <button style={{ marginTop: 12 }} onClick={newSauda}><Icon n="plus" />Create New Sauda</button> : null}
            </>
          )}
        </div>
      )}
      <div className="pfoot"><SchActions l={l} view={false} after={() => goBack('schedule')} /></div>
    </>
  );
}
