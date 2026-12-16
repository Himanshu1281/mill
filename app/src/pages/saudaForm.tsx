import { useState } from 'react';
import { commit, S } from '../data/store';
import {
  B, BASIS, bagKg, blankSauda, byName, C, partyOpts, diffSauda, nextApprovalId, pendingEdit, perTruckT, TYPE,
} from '../data/logic';
import type { BasisKey, Sauda, SaudaFields, SaudaSample, SaudaType } from '../data/types';
import { clone, f0, today } from '../lib/format';
import { go } from '../lib/router';
import { Combo } from '../ui/Combo';
import { Icon, openDialog, toast } from '../ui/kit';
import { clearSearches } from '../ui/ListPage';
import { PartyBox } from './shared';

/* Where Create Sauda returns to. ret: a schedule waiting for the new sauda (it comes back with it preselected). */
/** the most bags or packs one sample item can be */
export const SAMPLE_MAX = 100;

export const NEW_SAUDA: { draft: SaudaFields | null; back: string; ret: string; presel: string } = { draft: null, back: 'sauda', ret: '', presel: '' };

interface Ctx { edit?: boolean; page?: boolean; from?: string; onDone: (id: string | null) => void; back?: () => void }

export function SaudaForm({ base, ctx }: { base: SaudaFields & { id?: string }; ctx: Ctx }) {
  const [F, setF] = useState<SaudaFields>(() => clone(base));
  const [reason, setReason] = useState('');
  const set = (patch: Partial<SaudaFields>) => setF((f) => {
    const n = { ...f, ...patch };
    if (ctx.page) NEW_SAUDA.draft = n; // keep the draft if the page redraws
    return n;
  });
  const setItem = (i: number, patch: Partial<SaudaFields['items'][number]>) => set({ items: F.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const smps = F.samples || [];
  const setSmp = (i: number, patch: Partial<SaudaSample>) => set({ samples: smps.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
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
    if (!F.items.length || F.items.some((i) => !+i.rate)) return toast('Enter a rate for every product');
    if (new Set(F.items.map((i) => i.p)).size !== F.items.length) return toast('The same product is listed twice');
    if (smps.some((x) => !+x.q || !+x.rate)) return toast('Enter the quantity and rate for every sample item');
    if (smps.some((x) => +x.q > SAMPLE_MAX)) return toast(`A sample can be at most ${SAMPLE_MAX} bags / packs`);
    if (new Set(smps.map((x) => x.v)).size !== smps.length) return toast('The same sample item is listed twice');
    const out: SaudaFields = { ...F, samples: smps.map((x) => ({ v: x.v, q: +x.q, rate: +x.rate })), qty: +F.qty, truckWt: F.type === 'truck' ? +F.truckWt : '', bagKg: F.type === 'bags' ? +(F.bagKg ?? 0) : undefined, items: F.items.map((i) => ({ ...i, rate: +i.rate })) };
    if (!ctx.edit) {
      clearSearches();
      /* A broker with its own series numbers its saudas (e.g. RK-101); others use the mill's S- series. */
      const br = B(out.broker);
      const id = br.series ? `${br.series}-${br.next || 1}` : 'S-' + S.seq.s++;
      if (br.series) br.next = (br.next || 1) + 1;
      /* A new sauda goes to Approvals; work on it is not held up, but it shows Not approved yet until approved. */
      const aid = nextApprovalId();
      S.saudas.push({ ...out, id, date: today(), status: 'Open', approved: false, history: [{ at: today(), by: 'Booked', lines: ['Sauda booked, sent for approval (' + aid + ')'] }] });
      S.approvals.push({ id: aid, kind: 'New sauda', sauda: id, from: ctx.from || 'Sauda booking', at: today(), status: 'Pending', changes: null,
        lines: [`${C(out.party).name} · ${TYPE[out.type]} · ${f0(out.qty)} ${out.type === 'bags' ? 'bags' : out.type === 'ton' ? 't' : 'trucks'} · ${out.terms}`] });
      commit();
      ctx.onDone(id);
      toast(`Sauda ${id} created, sent for approval (${aid})`);
      return;
    }
    const lines = diffSauda(base, out);
    if (!lines.length) return toast('Nothing changed');
    if (pendingEdit(base.id!)) return toast(`An edit of ${base.id} is already waiting for approval`);
    const id = nextApprovalId();
    S.approvals.push({ id, kind: 'Sauda edit', sauda: base.id!, from: ctx.from || 'Sauda list', reason, at: today(), status: 'Pending', changes: clone(out), lines });
    commit();
    ctx.onDone(id);
    toast(`Edit of ${base.id} sent for approval (${id})`);
  };

  const partyField = (
    <label>Select party *
      <Combo noun="party" label="Select party" value={F.party} disabled={ctx.edit} options={partyOpts()} onChange={(v) => set({ party: v })} />
    </label>
  );
  const top = (
    <>
      {partyField}
      <label>Location<input disabled value={C(F.party).loc || ''} placeholder="Select a party first" /></label>
      <label>Lift-by date *<input type="date" value={F.loadBy} onChange={(e) => set({ loadBy: e.target.value })} />
        <span className="note">Saudas past this date go to the top of the sauda list until lifted or closed.</span></label>
    </>
  );
  const deal = (
    <>
      <label>Broker
        <Combo noun="broker" label="Broker" value={F.broker} pinned={[{ v: '', t: 'Direct, no broker' }]} options={byName(S.brokers).map((b) => ({ v: b.id, t: b.name }))} onChange={(v) => set({ broker: v })} />
      </label>
      <label>{F.type === 'bags' ? 'Total bags (all items)' : F.type === 'ton' ? 'Quantity (t)' : 'Number of trucks'} *
        <input type="number" inputMode="decimal" value={F.qty} onChange={(e) => set({ qty: e.target.value })} />
        <span className="note">{est}</span></label>
      {F.type === 'bags' ? (
        <label>Weight of one bag (kg) *
          <input type="number" inputMode="decimal" value={F.bagKg ?? ''} placeholder="e.g. 44, 49 or 50" onChange={(e) => set({ bagKg: e.target.value })} />
          <span className="note">The sauda goes down by weight, so bags of another size count in that ratio.</span></label>
      ) : null}
      {F.type === 'truck' ? (
        <label>Approx. weight per truck *
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="number" inputMode="decimal" value={F.truckWt} onChange={(e) => set({ truckWt: e.target.value })} />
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
              <td><Combo noun="product" label="Item" value={it.p} options={sellable.map((p) => ({ v: p.id, t: p.name }))} onChange={(v) => setItem(i, { p: v })} /></td>
              <td className="n"><input className="num" type="number" inputMode="decimal" value={it.rate} placeholder="0.00" aria-label="Rate" onChange={(e) => setItem(i, { rate: e.target.value })} /></td>
              <td><select value={it.basis} aria-label="Rate basis" onChange={(e) => setItem(i, { basis: e.target.value as BasisKey })}>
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
      <button className="sm ghost" onClick={() => set({ items: [...F.items, { p: addPick, rate: '', basis: F.items[0]?.basis || '50kg' }] })}><Icon n="plus" />Add item</button>
    </div>
  ) : null;
  /* Samples: their own item, quantity and rate (₹ a bag or pack, entered by hand). They don't reduce the sauda balance. */
  const freeSmp = S.variants.filter((v) => !smps.some((x) => x.v === v.id));
  const samples = (
    <>
      {smps.length ? (
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Sample item (variant)</th><th className="n">Quantity (bags / packs)</th><th className="n">Rate (₹ a bag / pack)</th><th></th></tr></thead>
            <tbody>
              {smps.map((it, i) => (
                <tr key={i}>
                  <td><Combo noun="variant" label="Sample item" value={it.v} options={S.variants.map((v) => ({ v: v.id, t: v.name }))} onChange={(v) => setSmp(i, { v })} /></td>
                  <td className="n"><input className="num" type="number" inputMode="decimal" value={it.q} placeholder="Up to 100" max={SAMPLE_MAX} aria-label="Sample quantity" onChange={(e) => setSmp(i, { q: e.target.value })} /></td>
                  <td className="n"><input className="num" type="number" inputMode="decimal" value={it.rate} placeholder="0.00" aria-label="Sample rate" onChange={(e) => setSmp(i, { rate: e.target.value })} /></td>
                  <td><button className="sm ghost" onClick={() => set({ samples: smps.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="note" style={{ margin: '0 0 4px' }}>No samples. Add one if the party is to get a sample with this sauda.</p>}
      {freeSmp.length ? (
        <div className="addrow">
          <button className="sm ghost" onClick={() => set({ samples: [...smps, { v: freeSmp[0].id, q: '', rate: '' }] })}><Icon n="plus" />Add sample item</button>
        </div>
      ) : null}
    </>
  );
  const remark = (
    <label style={PG ? undefined : { marginTop: 14 }}>Remark (other conditions)
      <textarea placeholder="Any specific instructions or conditions for this sauda…" value={F.remark} onChange={(e) => set({ remark: e.target.value })} /></label>
  );
  const btns = (
    <>
      {ctx.back ? <button className="plain" onClick={ctx.back}>Back</button> : null}
      <button className="ghost" onClick={() => ctx.onDone(null)}>Cancel</button>
      <button onClick={save}>{ctx.edit ? 'Send for approval' : 'Create Sauda'}</button>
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
          <div className="hd"><div><h3 className="ih"><Icon n="products" />Items</h3><span className="note">Base product rates only, entered by hand. Variant rates are worked out at loading and billing.</span></div></div>
          {table}{addRow}
        </div>
        <div className="card">
          <div className="hd"><div><h3 className="ih"><Icon n="bag" />Sample items</h3><span className="note">Optional. A sample (up to 100 bags / packs) has its own item, quantity and rate, and does not reduce the sauda balance.</span></div></div>
          {samples}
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
        {ctx.edit ? <div className="alert a" style={{ marginBottom: 16 }}>Saving sends this change for approval. It takes effect only once approved.</div> : null}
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
        <p className="note">Base product rates only, entered by hand. Variant rates are worked out at loading and billing.</p>
        {table}{addRow}
        <h3 className="sub">Sample items</h3>
        <p className="note">Optional. A sample (up to 100 bags / packs) has its own item, quantity and rate, and does not reduce the sauda balance.</p>
        {samples}{remark}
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
