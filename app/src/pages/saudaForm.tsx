import { useEffect, useState } from 'react';
import { commit, S } from '../data/store';
import {
  B, BASIS, bagKg, blankSauda, byName, C, partyOpts, diffSauda, lastRate, myName, nextApprovalId, partyLocked, pendingEdit, perTruckT, TYPE,
} from '../data/logic';
import type { BasisKey, Sauda, SaudaFields, SaudaType } from '../data/types';
import { clone, f0, today } from '../lib/format';
import { go, may } from '../lib/router';
import { Combo } from '../ui/Combo';
import { Icon, openDialog, toast } from '../ui/kit';
import { clearSearches } from '../ui/ListPage';
import { PartyBox } from './shared';
import { newPartyDialog } from './Parties';
import { adminSure, isAdminLogin, selfApprove } from './Approvals';

/* Where Create Sauda returns to. ret: a schedule waiting for the new sauda (it comes back with it preselected). */
export const NEW_SAUDA: { draft: SaudaFields | null; back: string; ret: string; presel: string } = { draft: null, back: 'sauda', ret: '', presel: '' };

interface Ctx { edit?: boolean; page?: boolean; from?: string; onDone: (id: string | null) => void; back?: () => void }

export function SaudaForm({ base, ctx }: { base: SaudaFields & { id?: string }; ctx: Ctx }) {
  const [F, setF] = useState<SaudaFields>(() => ({ date: today(), po: '', ...clone(base) }));
  const [reason, setReason] = useState('');
  const set = (patch: Partial<SaudaFields>) => setF((f) => {
    const n = { ...f, ...patch };
    if (ctx.page) NEW_SAUDA.draft = n; // keep the draft if the page redraws
    return n;
  });
  const setItem = (i: number, patch: Partial<SaudaFields['items'][number]>) => set({ items: F.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  /* Rates filled in from the Rate Card (or the last sauda), by product: refilled when the party, date, product or basis
     changes, unless the user has typed their own rate. Not on an edit: a booked sauda keeps its rates. */
  const [auto, setAuto] = useState<Record<string, { rate: string; from: string }>>({});
  const isAuto = (it: SaudaFields['items'][number]) => it.rate === '' || (auto[it.p] && String(it.rate) === auto[it.p].rate);
  const fillItems = (items: SaudaFields['items'], party = F.party, date = F.date || '', force?: number) => {
    if (ctx.edit) return items;
    const got: typeof auto = {};
    const out = items.map((it, j) => {
      if (j !== force && !isAuto(it)) return it;
      const r = lastRate(it.p, party, date, it.basis);
      if (!r) return j === force || (auto[it.p] && String(it.rate) === auto[it.p].rate) ? { ...it, rate: '' } : it;
      got[it.p] = { rate: String(r.rate), from: r.from };
      return { ...it, rate: r.rate };
    });
    setAuto((a) => ({ ...a, ...got }));
    return out;
  };
  useEffect(() => {
    if (ctx.edit) return;
    const items = fillItems(F.items);
    if (items.some((it, j) => it !== F.items[j])) set({ items });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [F.party, F.date]);
  const setItemFill = (i: number, patch: Partial<SaudaFields['items'][number]>) => {
    const was = F.items[i], keep = !isAuto(was);
    const items = F.items.map((it, j) => (j === i ? { ...it, ...patch } : it));
    set({ items: keep ? items : fillItems(items, F.party, F.date || '', i) });
  };
  const PG = !!ctx.page;
  const q = +F.qty || 0;
  const est = F.type === 'ton' ? '' : F.type === 'truck' ? `≈ ${f0(q * perTruckT(F))} t` : `= ${f0((q * bagKg(F)) / 1000)} t (${bagKg(F)} kg a bag)`;
  const sellable = S.products.filter((p) => p.cat !== 'Services');
  const free = sellable.filter((p) => !F.items.some((i) => i.p === p.id));
  const [addP, setAddP] = useState('');
  const addPick = free.some((p) => p.id === addP) ? addP : free[0]?.id || '';

  const save = () => {
    if (!F.party) return toast('Select a party');
    if (!+F.qty) return toast('Enter the quantity');
    if (F.type === 'truck' && !+F.truckWt) return toast('Enter the approx. weight per truck');
    if (F.type === 'bags' && !+(F.bagKg ?? 0)) return toast('Enter the weight of one bag');
    if (+F.qty < 0 || +(F.bagKg ?? 0) < 0 || +F.truckWt < 0 || F.items.some((i) => +i.rate < 0)) return toast("Quantities and rates can't be negative");
    if (!F.date) return toast('Enter the sauda date');
    if (!F.loadBy) return toast('Enter the lift-by date');
    if (F.loadBy < F.date) return toast('The lift-by date is before the sauda date');
    /* Booked by is the person signed in when the sauda is booked; an edit keeps the original */
    if (!F.by?.trim()) F.by = myName();
    if (!F.items.length || F.items.some((i) => !+i.rate)) return toast('Enter a rate for every product');
    if (new Set(F.items.map((i) => i.p)).size !== F.items.length) return toast('The same product is listed twice');
    const out: SaudaFields = { ...F, by: F.by?.trim(), qty: +F.qty, truckWt: F.type === 'truck' ? +F.truckWt : '', bagKg: F.type === 'bags' ? +(F.bagKg ?? 0) : undefined, items: F.items.map((i) => ({ ...i, rate: +i.rate })) };
    const admin = isAdminLogin();
    if (!ctx.edit) {
      const unitTxt = `${f0(out.qty)} ${out.type === 'bags' ? 'bags' : out.type === 'ton' ? 't' : 'trucks'}`;
      const create = () => {
      clearSearches();
      /* A broker with its own series numbers its saudas (e.g. RK-101); others use the mill's S- series. */
      const br = B(out.broker);
      const id = br.series ? `${br.series}-${br.next || 1}` : 'S-' + S.seq.s++;
      if (br.series) br.next = (br.next || 1) + 1;
      /* A new sauda goes to Approvals; work on it is not held up, but it shows Not approved yet until approved. */
      const aid = nextApprovalId();
      S.saudas.push({ ...out, id, date: out.date || today(), status: 'Open', approved: false, history: [{ at: today(), by: 'Booked', lines: ['Sauda booked by ' + out.by + (admin ? '' : ', sent for approval (' + aid + ')')] }] });
      S.approvals.push({ id: aid, kind: 'New sauda', sauda: id, from: ctx.from || 'Sauda booking', at: today(), status: 'Pending', changes: null,
        lines: [`${C(out.party).name} · ${TYPE[out.type]} · ${f0(out.qty)} ${out.type === 'bags' ? 'bags' : out.type === 'ton' ? 't' : 'trucks'} · ${out.terms}`] });
      if (admin) selfApprove([aid]); else commit();
      ctx.onDone(id);
      toast(admin ? `Sauda ${id} created` : `Sauda ${id} created, sent for approval (${aid})`, 'ok');
      };
      if (admin) return void adminSure(`Create the sauda for ${C(out.party).name} (${unitTxt})?`, create);
      return create();
    }
    const lines = diffSauda(base, out);
    if (!lines.length) return toast('Nothing changed');
    if (pendingEdit(base.id!)) return toast(`An edit of ${base.id} is already waiting for approval`);
    const send = () => {
    const id = nextApprovalId();
    S.approvals.push({ id, kind: 'Sauda edit', sauda: base.id!, from: ctx.from || 'Sauda list', reason, at: today(), status: 'Pending', changes: clone(out), lines });
    if (admin) selfApprove([id]); else commit();
    ctx.onDone(id);
    toast(admin ? `Sauda ${base.id} updated` : `Edit of ${base.id} sent for approval (${id})`, 'ok');
    };
    if (admin) return void adminSure(`Save these changes to sauda ${base.id}? ${lines.join('; ')}`, send);
    send();
  };

  const partyField = (
    <label>
      <span className="lblrow">Select party *
        {(ctx.edit && partyLocked(base.id)) || !may('parties', 'create') ? null : <button type="button" className="ghost addbtn" title="Create a new party and pick it here" onClick={(e) => { e.preventDefault(); newPartyDialog((id) => set({ party: id })); }}><Icon n="plus" />Create New Party</button>}</span>
      <Combo noun="party" label="Select party" value={F.party} disabled={ctx.edit && partyLocked(base.id)} options={partyOpts()} onChange={(v) => set({ party: v })} />
      {ctx.edit && partyLocked(base.id) ? <span className="note">The party can't be changed: a loading schedule or dispatch already uses this sauda.</span>
        : ctx.edit && F.party !== base.party ? <span className="note">Party changes from {C(base.party).name} once approved.</span> : null}
    </label>
  );
  const top = (
    <>
      {partyField}
      <label>Location<input disabled value={C(F.party).loc || ''} placeholder="Select a party first" /></label>
      <label>Sauda date *<input type="date" value={F.date || ''} onChange={(e) => set({ date: e.target.value })} /></label>
      <label>Booked by<input disabled value={F.by || myName()} title="Filled from the login" /></label>
      <label>Party PO no.<input value={F.po || ''} placeholder="Optional, the party's purchase order" onChange={(e) => set({ po: e.target.value })} /></label>
      <label>Lift-by date *<input type="date" min={F.date || undefined} value={F.loadBy} onChange={(e) => set({ loadBy: e.target.value })} />
        <span className="note">Saudas past this date go to the top of the sauda list until lifted or closed.</span></label>
    </>
  );
  const deal = (
    <>
      <label>Broker
        <Combo noun="broker" label="Broker" value={F.broker} pinned={[{ v: '', t: 'Direct, no broker' }]} options={byName(S.brokers).map((b) => ({ v: b.id, t: b.name }))} onChange={(v) => set({ broker: v })} />
      </label>
      <label>{F.type === 'bags' ? 'Total bags (all items)' : F.type === 'ton' ? 'Quantity (t)' : 'Number of trucks'} *
        <input type="number" min={0} inputMode="decimal" value={F.qty} onChange={(e) => set({ qty: e.target.value })} />
        <span className="note">{est}</span></label>
      {F.type === 'bags' ? (
        <label>Weight of one bag (kg) *
          <input type="number" min={0} inputMode="decimal" value={F.bagKg ?? ''} placeholder="e.g. 44, 49 or 50" onChange={(e) => set({ bagKg: e.target.value })} />
          <span className="note">The sauda goes down by weight, so bags of another size count in that ratio.</span></label>
      ) : null}
      {F.type === 'truck' ? (
        <label>Approx. weight per truck *
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="number" min={0} inputMode="decimal" value={F.truckWt} onChange={(e) => set({ truckWt: e.target.value })} />
            <select style={{ width: 120 }} value={F.truckUnit} onChange={(e) => set({ truckUnit: e.target.value as SaudaFields['truckUnit'] })}><option>ton</option><option>quintal</option></select>
          </div></label>
      ) : null}
    </>
  );
  const terms = (
    <>
      <span className="note" style={{ display: 'block', marginTop: 12 }}>Freight terms *</span>
      <div className="radio" style={{ marginTop: 4 }} role="radiogroup" aria-label="Freight terms">
        {([['Ex-Mill', 'Ex-Mill (till mill gate)'], ['FOR', 'FOR (delivered to party)']] as const).map(([v, l]) => (
          <label key={v}><input type="radio" checked={F.terms === v} onChange={() => set({ terms: v })} />{l}</label>
        ))}
      </div>
    </>
  );
  const table = (
    <div className="scroll">
      <table className="stack">
        <thead><tr><th>Item (base product)</th><th className="n">Rate (₹)</th><th>Rate basis</th><th></th></tr></thead>
        <tbody>
          {F.items.length ? F.items.map((it, i) => (
            <tr key={i}>
              <td><Combo noun="product" label="Item" value={it.p} options={sellable.map((p) => ({ v: p.id, t: p.name }))} onChange={(v) => setItemFill(i, { p: v })} /></td>
              <td className="n"><input className="num" type="number" min={0} inputMode="decimal" value={it.rate} placeholder="0.00" aria-label="Rate" onChange={(e) => setItem(i, { rate: e.target.value })} />
                {auto[it.p] && String(it.rate) === auto[it.p].rate ? <span className="note ratefrom">{auto[it.p].from}</span> : null}</td>
              <td><select value={it.basis} aria-label="Rate basis" onChange={(e) => setItemFill(i, { basis: e.target.value as BasisKey })}>
                {Object.entries(BASIS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></td>
              <td><button className="sm ghost" onClick={() => set({ items: F.items.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td>
            </tr>
          )) : <tr><td colSpan={4} className="note">No items added yet. Add the first item below.</td></tr>}
        </tbody>
      </table>
    </div>
  );
  const addRow = free.length ? (
    <div className="addrow">
      <Combo noun="product" label="Product to add" value={addPick} options={free.map((p) => ({ v: p.id, t: p.name }))} onChange={setAddP} style={{ maxWidth: 260 }} />
      <button className="sm ghost" onClick={() => set({ items: fillItems([...F.items, { p: addPick, rate: '', basis: F.items[0]?.basis || '50kg' }]) })}><Icon n="plus" />Add item</button>
    </div>
  ) : null;
  const remark = (
    <label style={PG ? undefined : { marginTop: 14 }}>Remark (other conditions)
      <textarea placeholder="Any specific instructions or conditions for this sauda…" value={F.remark} onChange={(e) => set({ remark: e.target.value })} /></label>
  );
  const btns = (
    <>
      {ctx.back ? <button className="plain" onClick={ctx.back}>Back</button> : null}
      <button className="ghost" onClick={() => ctx.onDone(null)}>Cancel</button>
      <button onClick={save}>{ctx.edit ? (isAdminLogin() ? 'Save changes' : 'Send for approval') : 'Create Sauda'}</button>
    </>
  );

  if (PG) {
    /* Full page, like the reference's SO Booking: configuration card, party details, deal, items, remark */
    return (
      <>
        <div className="card"><h3 className="ih"><Icon n="sauda" />Sauda configuration</h3><div className="grid g3">{top}</div></div>
        {F.party ? <div className="card pcard"><h3 className="ih"><Icon n="parties" />Party details</h3><PartyBox id={F.party} title={false} /></div> : null}
        <div className="card"><h3 className="ih"><Icon n="reports" />Deal</h3><div className="grid g3">{deal}</div>{terms}</div>
        <div className="card">
          <div className="hd"><div><h3 className="ih"><Icon n="products" />Items</h3><span className="note">Base product rates. The latest Rate Card rate for the party’s location (else the last sauda’s) is filled in; change it if needed. Variant rates are worked out at loading and billing.</span></div></div>
          {table}{addRow}
        </div>
        <div className="card">{remark}</div>
        <div className="pfoot">{btns}</div>
      </>
    );
  }
  const typeId = 'tp' + (base.id || 'new');
  return (
    <>
      <div className="dlg-body">
        {ctx.edit ? <div className="alert a" style={{ marginBottom: 16 }}>{isAdminLogin() ? 'As admin, saving asks you to confirm and then applies the change at once.' : 'Saving sends this change for approval. It takes effect only once approved.'}</div> : null}
        {ctx.edit ? (
          <>
            <span className="note" id={typeId}>Sauda type *</span>
            <div className="radio" style={{ margin: '4px 0 16px' }} role="radiogroup" aria-labelledby={typeId}>
              {(['truck', 'ton', 'bags'] as SaudaType[]).map((t) => (
                <label key={t}><input type="radio" checked={F.type === t} onChange={() => set({ type: t })} />{TYPE[t]}</label>
              ))}
            </div>
          </>
        ) : null}
        <div className="grid">{top}{deal}</div>
        <div className="pbox"><PartyBox id={F.party} /></div>
        {terms}
        <h3 className="sub">Item-wise details</h3>
        <p className="note">Base product rates. The latest Rate Card rate for the party’s location (else the last sauda’s) is filled in; change it if needed. Variant rates are worked out at loading and billing.</p>
        {table}{addRow}{remark}
        {ctx.edit ? <label style={{ marginTop: 12 }}>Reason for change<input value={reason} placeholder="e.g. party wants Maida in the same truck" onChange={(e) => setReason(e.target.value)} /></label> : null}
      </div>
      <div className="dlg-foot">{btns}</div>
    </>
  );
}

/* Create: first choose the type of sauda (like the reference's "Create Sales Order"), then the sauda opens as its own page.
   Edit: the form opens in a dialog and the change goes for approval.
   ctx.party pre-fills the party; ctx.back is where to return after saving (e.g. the schedule that needs a sauda). */
export function saudaDialog(s: Sauda | null, ctx: { from?: string; party?: string; back?: string; onDone?: (id: string | null) => void } = {}) {
  if (s) {
    return openDialog({
      title: `Edit Sauda ${s.id}`, desc: 'Update the sauda. Any edit after booking needs approval.', size: 'lg',
      body: (close) => <SaudaForm base={s} ctx={{ edit: true, from: ctx.from || 'Sauda list', onDone: (id) => { close(); if (id || ctx.onDone) ctx.onDone?.(id); } }} />,
    });
  }
  const pick = (type: SaudaType) => {
    NEW_SAUDA.draft = { ...blankSauda(), type, party: ctx.party || '' };
    NEW_SAUDA.ret = ctx.back || '';
    const here = (location.hash || '#dashboard').slice(1);
    NEW_SAUDA.back = ctx.back || (here.startsWith('sauda-new') ? 'sauda' : here);
    go('sauda-new/' + type);
  };
  return openDialog({
    title: 'Create New Sauda', desc: 'Choose the type of sauda you want to book', size: 'md',
    body: (close) => (
      <>
        <div className="dlg-body">
          <div className="choice c3">
            {([['truck', 'truck', 'Number of trucks × approx. weight'], ['ton', 'scale', 'A quantity in tons'], ['bags', 'bag', 'Total bags across items']] as const).map(([k, i, t]) => (
              <button key={k} className="ghost" onClick={() => pick(k)}><span className="ring"><Icon n={i} /></span><b>{TYPE[k].toUpperCase()}</b><small>{t}</small></button>
            ))}
          </div>
        </div>
        <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button></div>
      </>
    ),
  });
}
