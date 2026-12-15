import { useEffect, useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { B, bal, BASIS, byName, C, calc, defaultDraft, newDraft, P, sampleDraft, saveDispatch, SD, TYPE, unitOf, V } from '../data/logic';
import type { Dispatch, DispatchDraft } from '../data/types';
import { clone, dt, f0, f2, r2 } from '../lib/format';
import { go } from '../lib/router';
import { Combo } from '../ui/Combo';
import { DL, Icon, NumIn, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { clearSearches, IOButtons, ListPage, type Item } from '../ui/ListPage';
import { approx } from './shared';

export function DispatchList() {
  useStore();
  const items: Item[] = S.dispatches.slice().reverse().map((x) => ({
    key: x.id,
    f: { party: x.party, ver: x.draft.checker ? 'Checked' : 'Unchecked', tally: x.draft.tally ? 'Posted' : 'Not posted', date: x.date },
    text: [x.id, dt(x.date), C(x.party).name, x.truck, x.sauda, x.sch || ''].join(' '),
    node: (
      <tr><td><b>{x.id}</b></td><td>{dt(x.date)}</td><td>{C(x.party).name}</td><td>{x.truck}</td><td>{x.sauda}</td>
        <td className="n">{f0(x.bags)}</td><td className="n">{f2(x.weight)}</td><td className="n">{f2(x.grand)}</td>
        <td>{x.draft.checker ? <><Tag t="Checked" c="o" /> <span className="note">by {x.draft.checker}</span></> : <Tag t="Unchecked" c="a" />}</td>
        <td>{x.draft.tally ? <Tag t="Posted" c="o" /> : <Tag t="Not posted" c="a" />}</td>
        <td className="r"><button className="sm ghost" onClick={() => go('dispatch-view/' + x.id)}><Icon n="eye" />View</button></td></tr>
    ),
  }));
  return (
    <>
      <PageHead title="Dispatch summary" lead="Actual loading, freight and bill for one truck. This is the last step before Tally.">
        <button className="ghost" onClick={() => dispDialog(sampleDraft())}>Check against sample sheet (CT 2206)</button>
        <IOButtons name="dispatches" what="dispatches"
          head={['Dispatch', 'Dispatch date', 'Party', 'Bill to', 'Truck', 'Sauda', 'Schedule', 'Bags', 'Weight (qtl)', 'Freight to pay', 'Bill amount', 'Grand total', 'WhatsApp', 'Tally', 'Maker', 'Checked by']}
          rows={() => S.dispatches.map((x) => {
            const c = calc(x.draft);
            return [x.id, dt(x.date), C(x.party).name, C(x.draft.billTo).name, x.truck, x.sauda, x.sch || '', x.bags, x.weight, r2(c.toPay), r2(c.bill), x.grand,
              x.draft.wa ? 'Sent' : '', x.draft.tally ? 'Posted' : 'Not posted', x.draft.maker || '', x.draft.checker || ''];
          })} />
        <button onClick={() => dispDialog(defaultDraft())}><Icon n="plus" />Create New Dispatch</button>
      </PageHead>
      <ListPage k="dispatch" ph="Search dispatches by number, party, truck or sauda…" title="Saved dispatches" what="dispatches" ncol={11} empty="No dispatches yet." items={items}
        head={<tr><th>Dispatch</th><th>Dispatch date</th><th>Party</th><th>Truck</th><th>Sauda</th><th className="n">Bags</th><th className="n">Weight (qtl)</th><th className="n">Grand total (₹)</th><th>Verification</th><th>Tally</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'party', label: 'Party', combo: 'party', all: 'All parties', opts: byName(S.parties).map((c) => [c.id, c.name]) },
          { k: 'ver', label: 'Verification', all: 'All', opts: [['Checked', 'Checked'], ['Unchecked', 'Unchecked']] },
          { k: 'tally', label: 'Tally', all: 'All', opts: [['Posted', 'Posted'], ['Not posted', 'Not posted']] },
          { k: 'date', label: 'Dispatch date', type: 'range' },
        ]} />
    </>
  );
}

/* ---------- Create New Dispatch (dialog) ---------- */
export const dispDialog = (draft: DispatchDraft) => openDialog({
  title: 'Create New Dispatch', desc: 'Actual loading, freight and bill for one truck. This is the last step before Tally.', size: 'xl',
  body: (close) => <DispForm init={draft} close={close} />,
});

const num = (v: string) => (v === '' ? '' : +v);

function DispForm({ init, close }: { init: DispatchDraft; close: () => void }) {
  const [d, setD] = useState<DispatchDraft>(() => clone(init));
  const set = (p: Partial<DispatchDraft>) => setD((x) => ({ ...x, ...p }));
  const setLine = (i: number, p: Partial<DispatchDraft['lines'][number]>) => set({ lines: d.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const c = calc(d);
  const sch = S.schedules.find((x) => x.id === d.sch);
  const schs = S.schedules.filter((l) => l.party === d.party && (l.status !== 'Dispatched' || l.id === d.sch));
  const services = S.products.filter((p) => p.cat === 'Services');
  const [addV, setAddV] = useState(S.variants[0]?.id || '');
  const [addS, setAddS] = useState(services[0]?.id || '');
  const diff = r2(c.bill - c.grand);
  const over = c.lines.filter((l) => l.sch && Math.abs((+l.act - l.sch) / l.sch) > 0.05);
  const forParty = (p: string) => Object.assign(newDraft(''), { party: p, billTo: p, gst: C(p).gst });

  const save = () => {
    if (!c.s) return toast('Select a sauda first');
    if (!d.truck) return toast('Enter the truck number');
    if (!c.lines.length) return toast('Add at least one item');
    if (sch && sch.status === 'Dispatched') return toast(`${sch.id} is already dispatched`);
    if (sch && sch.status !== 'Approved') return toast(`${sch.id} is waiting for approval`);
    clearSearches();
    const id = saveDispatch(clone(d));
    commit();
    close();
    toast(`Dispatch ${id} created · ₹${f2(c.grand)}`);
  };

  const field = (label: string, k: keyof DispatchDraft, o: { type?: string; step?: string; ph?: string; numeric?: boolean; disabled?: boolean } = {}) => (
    <label>{label}<input type={o.type || 'text'} step={o.step} placeholder={o.ph} disabled={o.disabled} inputMode={o.numeric ? 'decimal' : undefined}
      value={d[k] as string | number} onChange={(e) => set({ [k]: o.numeric ? num(e.target.value) : e.target.value } as Partial<DispatchDraft>)} /></label>
  );
  const partyOpts = S.parties.map((x) => ({ v: x.id, t: x.name }));
  return (
    <>
      <div className="dlg-body">
        <p className="note" style={{ margin: '0 0 12px' }}>{d.sch ? `From schedule ${d.sch}` : 'Entered directly, without a loading schedule'}</p>
        {sch && sch.status === 'Dispatched' ? <div className="alert a">Schedule {sch.id} is already dispatched ({S.dispatches.find((x) => x.sch === sch.id)?.id || ''}). This copy is for checking the formulas and can't be saved again.</div> : null}
        {sch && sch.status === 'Waiting for approval' ? <div className="alert">Schedule {sch.id} is waiting for approval. It can be dispatched once approved.</div> : null}
        <section>
          <h3 style={{ marginBottom: 16 }}>Dispatch details</h3>
          <div className="grid">
            <label>Party *<Combo noun="party" label="Party" value={d.party} options={partyOpts} onChange={(v) => setD(forParty(v))} /></label>
            <label>Loading schedule<Combo noun="schedule" label="Loading schedule" value={d.sch} pinned={[{ v: '', t: 'None, enter directly' }]}
              options={schs.map((l) => ({ v: l.id, t: `${l.id} · ${dt(l.date)} · ${l.status}` }))}
              onChange={(v) => setD(v ? newDraft(v) : forParty(d.party))} /></label>
            <label>Sauda *<Combo noun="sauda" label="Sauda" value={d.sauda} placeholder="Select sauda" disabled={!!(sch && sch.sauda)}
              options={S.saudas.filter((s) => s.party === d.party && (s.status === 'Open' || s.id === d.sauda)).map((s) => ({ v: s.id, t: s.id }))}
              onChange={(v) => set({ sauda: v })} /></label>
            <label>Broker<Combo noun="broker" label="Broker" value={SD(d.sauda)?.broker || ''} disabled pinned={[{ v: '', t: 'Direct, no broker' }]}
              options={S.brokers.map((b) => ({ v: b.id, t: b.name }))} onChange={() => undefined} /></label>
            <label>Bill to<Combo noun="party" label="Bill to" value={d.billTo} options={partyOpts} onChange={(v) => set({ billTo: v })} /></label>
            <label>Ship to<Combo noun="party" label="Ship to" value={d.shipTo} pinned={[{ v: 'SAME', t: 'Same as bill to' }]} options={partyOpts} onChange={(v) => set({ shipTo: v })} /></label>
            {field('Truck number (our truck) *', 'truck', { ph: 'e.g. UP14 AB 1234' })}
            {field('Dispatch date *', 'date', { type: 'date' })}
          </div>
          <div className="note" style={{ marginTop: 10 }}>
            {c.s ? `Sauda ${c.s.id} · ${TYPE[c.s.type]} · ${c.s.terms} · balance ${f0(bal(c.s).u)} ${unitOf(c.s)} (${approx(c.s).trim()}${f0(Math.max(0, bal(c.s).t))} t) · ${B(c.s.broker).name || 'Direct'}`
              : <Tag t="Select a sauda: dispatch is the last step and needs one" c="w" />}
          </div>
        </section>
        <section className="dsec">
          <h3>Freight</h3>
          <div className="grid">
            {field('Truck weight (qtl)', 'weight', { type: 'number', numeric: true, disabled: c.exmill })}
            {field('Freight rate (₹/qtl)', 'frRate', { type: 'number', numeric: true, disabled: c.exmill })}
            {field('Advance (₹)', 'adv', { type: 'number', numeric: true, disabled: c.exmill })}
            {field('Balance held till delivery (₹)', 'bal', { type: 'number', numeric: true, disabled: c.exmill })}
            {field('GST on taxable items (%)', 'gst', { type: 'number', step: '0.5', numeric: true })}
          </div>
          <div className="radio" style={{ marginTop: 12 }}>
            <label><input type="checkbox" checked={d.own} disabled={c.exmill} onChange={(e) => set({ own: e.target.checked })} />We pay the freight ourselves (e.g. Maida Loose in bulkers)</label>
          </div>
          <div style={{ marginTop: 12 }}>
            {c.exmill ? <div className="alert a">Ex-Mill sauda: freight is locked, so it can't be entered by mistake.</div> : d.own ? (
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
                  <div><span className="note">To pay (party pays trucker)</span><b>₹{f2(c.toPay)}</b></div>
                  <div><span className="note">To pay per qtl</span><b>₹{f2(c.perQ)}</b></div>
                </div>
                <div className="formula">To pay = weight × rate − advance − balance = {f0(d.weight)} × {f0(d.frRate)} − {f0(d.adv)} − {f0(d.bal)}</div>
              </>
            )}
          </div>
        </section>
        <section className="dsec">
          <h3>Item-wise details</h3>
          <p className="note">Scheduled bags come from the loading schedule; enter the actual bags loaded. Maida Loose in tons. The sauda rate can be changed here if needed.</p>
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Item (variant)</th><th className="n">Bag weight (qtl)</th><th className="n">Scheduled (bags)</th><th className="n">Actual (bags)</th><th className="n">Sauda rate (₹)</th>
                <th className="n">Katte (₹)</th><th className="n">Rate/unit (₹)</th><th className="n">Rate + GST (₹)</th><th className="n">Freight/bag (₹)</th><th className="n">Net rate (₹)</th><th className="n">Amount (₹)</th><th></th></tr></thead>
              <tbody>
                {c.lines.map((l, i) => {
                  const df = l.sch ? ((+l.act - l.sch) / l.sch) * 100 : 0;
                  const below = [l.v.unit === 'ton' ? 'in tons' : '', l.sch && df ? `${df > 0 ? '+' : ''}${f0(df)}%` : ''].filter(Boolean).join(' · ');
                  return (
                    <tr key={i}>
                      <td>{l.v.name}{!l.si && c.s ? <> <Tag t="Not in sauda" c="w" /></> : null}</td>
                      <td className="n">{l.v.qtl}</td>
                      <td className="n"><span className="fld">{l.sch ?? '—'}{l.v.unit === 'ton' && l.sch != null ? <span className="below">in tons</span> : null}</span></td>
                      <td className="n"><span className="fld"><input className="num" type="number" inputMode="decimal" aria-label="Actual" value={l.act} onChange={(e) => setLine(i, { act: num(e.target.value) })} />
                        {below ? <span className={'below' + (Math.abs(df) > 5 ? ' warn' : '')}>{below}</span> : null}</span></td>
                      <td className="n"><span className="fld"><NumIn className="num" aria-label="Sauda rate" value={l.ov !== '' ? l.ov : l.base}
                        onCommit={(v) => setLine(i, { ov: v === '' || (l.si && +v === +l.si.rate) ? '' : +v })} />
                        {l.ov !== '' ? <span className="below edited">edited</span> : l.si ? <span className="below">{BASIS[l.basis][0]}</span> : null}</span></td>
                      <td className="n">{l.katte || ''}</td><td className="n">{f2(l.rpu)}</td><td className="n">{l.rg != null ? f2(l.rg) : ''}</td>
                      <td className="n">{f2(l.fpb)}</td><td className="n"><b>{f2(l.net)}</b></td><td className="n">{f2(l.amt)}</td>
                      <td><button className="sm ghost" aria-label="Remove item" onClick={() => set({ lines: d.lines.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td>
                    </tr>
                  );
                })}
                <tr className="total"><td data-l=""><b>Total</b></td><td></td><td className="n">{f0(c.lines.reduce((a, l) => a + (+(l.sch ?? 0) || 0), 0))}</td><td className="n"><b>{f0(c.bags)}</b></td>
                  <td colSpan={6} className="n" data-l="Total weight"><span className="wide-only">Total weight </span><b>{f2(c.totWt)} qtl</b> ({f2(c.totWt / 10)} t)</td><td className="n"><b>{f2(c.total)}</b></td><td></td></tr>
              </tbody>
            </table>
          </div>
          <div className="addrow">
            <Combo noun="variant" label="Item to add" value={addV} options={S.variants.map((v) => ({ v: v.id, t: v.name }))} onChange={setAddV} style={{ maxWidth: 260 }} />
            <button className="sm ghost" onClick={() => addV && set({ lines: [...d.lines, { v: addV, sch: null, act: 0, ov: '' }] })}><Icon n="plus" />Add item</button>
          </div>
          <h3 className="sub">Services</h3>
          <p className="note">Services such as Grinding are added at billing, not at sauda.</p>
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Item (service)</th><th className="n">Amount (₹)</th><th></th></tr></thead>
              <tbody>
                {c.svc.length ? c.svc.map((x, i) => (
                  <tr key={i}><td>{x.name}</td>
                    <td className="n"><input className="num" type="number" inputMode="decimal" aria-label="Amount" value={d.svc[i].amt} onChange={(e) => set({ svc: d.svc.map((y, j) => (j === i ? { ...y, amt: num(e.target.value) } : y)) })} /></td>
                    <td><button className="sm ghost" onClick={() => set({ svc: d.svc.filter((_, j) => j !== i) })}><Icon n="trash" />Remove</button></td></tr>
                )) : <tr><td colSpan={3} className="note">No services yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="addrow">
            <Combo noun="service" label="Service to add" value={addS} options={services.map((p) => ({ v: p.id, t: p.name }))} onChange={setAddS} style={{ maxWidth: 260 }} />
            <button className="sm ghost" onClick={() => addS && set({ svc: [...(d.svc || []), { p: addS, amt: 0 }] })}><Icon n="plus" />Add service</button>
          </div>
          <p className="formula">Rate/unit = (sauda rate + katte rate) ÷ rate-basis kg × bag kg. Rate + GST only for taxable items. Freight/bag = to-pay ÷ loaded weight × bag weight. Net = rate − freight/bag. Amount = actual bags × net.</p>
        </section>
        <section className="dsec sum">
          <div>
            <h3>Checks</h3>
            <div style={{ marginTop: 10 }}>
              {([[!!c.s, 'Sauda linked'], [!c.s || !c.lines.some((l) => !l.si), 'All items are in the sauda'], [!over.length, 'Actual within 5% of schedule'],
                [Math.abs(diff) < 1, 'Bill amount reconciles'], [!!d.truck, 'Truck number entered'], [!!(d.maker && d.checker), 'Maker and checker signed']] as [boolean, string][]).map(([ok, t]) => (
                <div key={t} style={{ marginBottom: 4 }}><Tag t={ok ? 'OK' : 'Check'} c={ok ? 'o' : 'w'} /> {t}</div>
              ))}
            </div>
            <div className="grid" style={{ marginTop: 12 }}>{field('Maker', 'maker')}{field('Checked by', 'checker')}</div>
            <div className="radio" style={{ marginTop: 12 }}>
              <label><input type="checkbox" checked={d.wa} onChange={(e) => set({ wa: e.target.checked })} />WhatsApp sent</label>
              <label><input type="checkbox" checked={d.tally} onChange={(e) => set({ tally: e.target.checked })} />Posted to Tally</label>
            </div>
          </div>
          <div className="tot">
            <h3>Totals</h3>
            <div><span>Total amount (before freight)</span><b>{f2(c.gross)}</b></div>
            <div><span>Less freight to pay</span><span>− {f2(c.toPay)}</span></div>
            <div className="big"><span>Bill amount</span><span>{f2(c.bill)}</span></div>
            <div><span>Total of item amounts</span><span>{f2(c.total)}</span></div>
            <div><span>TCS</span><input className="num" type="number" inputMode="decimal" aria-label="TCS" value={d.tcs} onChange={(e) => set({ tcs: num(e.target.value) })} /></div>
            <div><span>Other</span><input className="num" type="number" inputMode="decimal" aria-label="Other" value={d.other} onChange={(e) => set({ other: num(e.target.value) })} /></div>
            <div><span>Round off</span><span>{f2(c.round)}</span></div>
            <div className="big"><span>Grand total</span><span>{f2(c.grand)}</span></div>
            <p>{Math.abs(diff) < 1 ? <Tag t={`Bill amount matches grand total (₹${f2(diff)} rounding)`} c="o" /> : <Tag t={`Bill amount and grand total differ by ₹${f2(diff)}`} c="w" />}</p>
          </div>
        </section>
      </div>
      <div className="dlg-foot">
        <span className="note">Saving deducts the loaded bags and weight from the sauda.</span>
        <button className="ghost" onClick={close}>Cancel</button>
        <button onClick={save}>Create Dispatch</button>
      </div>
    </>
  );
}

/* ---------- View dispatch: a full page with the details, the sheet in the client's format, print and Tally ---------- */
export function DispatchView({ id }: { id: string }) {
  useStore();
  const x = S.dispatches.find((y) => y.id === id);
  useEffect(() => { if (!x) go('dispatch'); }, [x]);
  if (!x) return null;
  const d = x.draft, c = calc(d);
  return (
    <>
      <PageHead title={`Dispatch ${x.id}`} lead={`${C(x.party).name} · ${x.truck} · ${dt(x.date)} · read-only`}>
        <button className="ghost" onClick={() => go('dispatch')}><Icon n="left" />Back to dispatches</button>
        <button className="ghost" onClick={() => window.print()}><Icon n="print" />Print / save as PDF</button>
        {d.tally ? null : <button onClick={() => { d.tally = true; commit(); toast(`Dispatch ${x.id} posted to Tally (simulated)`); }}>Post to Tally</button>}
      </PageHead>
      <div className="card noprint"><h3 className="ih"><Icon n="dispatch" />Dispatch details</h3>
        <DL rows={[
          ['Dispatch', <b>{x.id}</b>], ['Dispatch date', dt(x.date)], ['Party', C(x.party).name], ['Bill to', C(d.billTo).name],
          ['Ship to', d.shipTo === 'SAME' ? 'Same as bill to' : C(d.shipTo).name], ['Truck', x.truck], ['Sauda', x.sauda || '—'], ['Schedule', x.sch || '—'],
          ['Bags', f0(x.bags)], ['Weight (qtl)', f2(x.weight)], ['Freight to pay (₹)', f2(c.toPay)], ['Grand total (₹)', <b>{f2(x.grand)}</b>],
          ['Verification', d.checker ? <><Tag t="Checked" c="o" /> <span className="note">by {d.checker}</span></> : <Tag t="Unchecked" c="a" />],
          ['Tally', d.tally ? <Tag t="Posted" c="o" /> : <Tag t="Not posted" c="a" />], ['Made by', d.maker || '—'], ['WhatsApp', d.wa ? 'Sent' : 'Not sent'],
        ]} />
      </div>
      <div className="card">
        <div className="hd noprint"><div><h3 className="ih" style={{ margin: 0 }}><Icon n="reports" />Dispatch summary sheet</h3><span className="note">Same layout as the client's Excel sheet.</span><span className="note phone-only">Swipe sideways to see the whole sheet.</span></div></div>
        <div className="scroll"><Sheet x={x} /></div>
      </div>
    </>
  );
}

function Sheet({ x }: { x: Dispatch }) {
  const d = x.draft, c = calc(d), p = C(d.party);
  const k10 = p.katte?.['0.1'] ?? V('V2').katte, k5 = p.katte?.['0.05'] ?? V('V11').katte;
  return (
    <div className="sheet">
      <table><tbody>
        <tr className="h"><td><b>Party name</b></td><td colSpan={3}>{p.name}</td><td><b>Truck no.</b></td><td colSpan={2}>{d.truck}</td><td><b>Date</b></td><td>{dt(d.date)}</td>
          <td><b>Freight total rate</b></td><td>{f0(d.frRate)}</td><td><b>Weight</b></td><td>{f0(d.weight)}</td></tr>
        <tr className="h"><td><b>Bill to</b></td><td colSpan={3}>{C(d.billTo).name}</td><td><b>Ship to</b></td><td colSpan={2}>{d.shipTo === 'SAME' ? 'SAME' : C(d.shipTo).name}</td>
          <td><b>Freight rate</b></td><td>{f2(c.perQ)}</td><td><b>Advance</b></td><td>{f0(d.adv)}</td><td><b>Freight to pay</b></td><td>{f0(c.toPay)}</td></tr>
        <tr className="h"><td><b>A10 rate</b></td><td>{k10}</td><td><b>A5 rate</b></td><td>{k5}</td><td><b>Balance</b></td><td>{f0(d.bal)}</td><td><b>GST rate</b></td><td>{d.gst}</td>
          <td><b>Broker</b></td><td colSpan={4}>{B(c.s?.broker).name || 'Direct'}</td></tr>
      </tbody></table>
      <table style={{ marginTop: 8 }}>
        <thead><tr><th>Particulars</th><th>Bag weight</th><th>Katte</th><th>Sauda rate</th><th>Rate / unit</th><th>Rate with GST</th><th>Freight to pay</th><th>Net rate</th><th>Amount</th></tr></thead>
        <tbody>
          {c.lines.map((l, i) => (
            <tr key={i}><td>{l.v.name}</td><td className="n">{f2(l.v.qtl)}</td><td className="n">{f2(l.act)}</td><td className="n">{f2(l.base)}</td><td className="n">{f2(l.rpu)}</td>
              <td className="n">{l.rg != null ? f2(l.rg) : ''}</td><td className="n">{f2(l.fpb)}</td><td className="n">{f2(l.net)}</td><td className="n">{f2(l.amt)}</td></tr>
          ))}
          {c.svc.map((s, i) => <tr key={'s' + i}><td>{P(s.p).name} (service)</td><td colSpan={7}></td><td className="n">{f2(s.amt)}</td></tr>)}
          <tr><td><b>Total weight</b></td><td className="n"><b>{f2(c.totWt)}</b></td><td className="n">{f0(c.bags)}</td><td colSpan={5}></td><td className="n"><b>{f2(c.total)}</b></td></tr>
        </tbody>
      </table>
      <table style={{ marginTop: 8 }}><tbody>
        <tr><td><b>Sauda no.</b></td><td>{d.sauda}</td><td><b>Total amount</b></td><td className="n">{f2(c.gross)}</td><td><b>Total</b></td><td className="n">{f2(c.total)}</td></tr>
        <tr><td><b>WhatsApp</b></td><td>{d.wa ? 'Sent' : '—'}</td><td><b>Freight to pay</b></td><td className="n">{f2(c.toPay)}</td><td><b>TCS / Other</b></td><td className="n">{f2(d.tcs)} / {f2(d.other)}</td></tr>
        <tr><td><b>Tally entry</b></td><td>{d.tally ? 'Done' : '—'}</td><td><b>Bill amount</b></td><td className="n"><b>{f2(c.bill)}</b></td><td><b>Round off · Grand total</b></td><td className="n">{f2(c.round)} · <b>{f2(c.grand)}</b></td></tr>
        <tr><td><b>Maker sign</b></td><td>{d.maker}</td><td><b>Checked by sign</b></td><td colSpan={3}>{d.checker}</td></tr>
      </tbody></table>
    </div>
  );
}
