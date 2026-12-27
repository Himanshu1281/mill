import { useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { ALL_LOC, BASIS, cardRate, convRate, myName, prevCard, rateId, rateLocs } from '../data/logic';
import type { BasisKey, Product, RateEntry } from '../data/types';
import { dt, f2, today } from '../lib/format';
import { may } from '../lib/router';
import { Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { downloadCsv, Paged } from '../ui/ListPage';

/* Rate Card (like the other mill software): the rate of each base product, day by day and by location.
   Rates are set for today only; a rate stays in force until a newer one is set. Create New Sauda fills in
   the rate in force at the party's location (else the one for all locations); it can still be changed there. */

type Row = { p: Product; e?: RateEntry; prev?: RateEntry };
type EditRow = { rate: string; basis: BasisKey };

const changeTag = (e?: RateEntry, prev?: RateEntry) => {
  if (!e || !prev) return <span className="note">—</span>;
  const d = r2c(e.rate - convRate(prev.rate, prev.basis, e.basis));
  if (!d) return <span className="note">No change</span>;
  return <Tag t={`${d > 0 ? '▲' : '▼'} ₹${f2(Math.abs(d))}`} c={d > 0 ? 'o' : 'w'} />;
};
const r2c = (n: number) => Math.round(n * 100) / 100;

const historyDialog = (p: Product, loc: string) => {
  const list = S.rates.filter((r) => r.p === p.id && (r.loc.toLowerCase() === loc.toLowerCase() || r.loc === ALL_LOC))
    .sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
  openDialog({
    title: `Rate history: ${p.name}`, desc: loc === ALL_LOC ? 'All locations, newest first.' : `${loc} and all locations, newest first.`, size: 'md',
    body: (close) => <>
      {list.length ? (
        <Paged list={list} what="rates">{(sl) => <div className="scroll"><table>
          <thead><tr><th>Date</th><th>Location</th><th className="n">Rate (₹)</th><th>Rate basis</th><th>Set by</th></tr></thead>
          <tbody>{sl.map((r) => <tr key={r.id}><td>{dt(r.date)}</td><td>{r.loc}</td><td className="n">{f2(r.rate)}</td><td>{BASIS[r.basis][0]}</td><td>{r.by}</td></tr>)}</tbody>
        </table></div>}</Paged>
      ) : <p className="note">No rates set yet.</p>}
      <div className="dlg-foot"><button onClick={close}>OK</button></div>
    </>,
  });
};

export default function RateCard() {
  useStore();
  const [date, setDate] = useState(today());
  const [loc, setLoc] = useState(ALL_LOC);
  const [q, setQ] = useState('');
  const [ed, setEd] = useState<Record<string, EditRow> | null>(null);
  const isToday = date === today();
  const mayEdit = may('rates', 'edit');
  const locs = rateLocs();
  const ql = q.trim().toLowerCase();
  const prods = S.products.filter((p) => p.cat !== 'Services' && (!ql || `${p.name} ${p.hsn || ''} ${p.cat || ''}`.toLowerCase().includes(ql)));
  const rows: Row[] = prods.map((p) => { const e = cardRate(p.id, loc, date); return { p, e, prev: e && prevCard(e) }; });
  const cats = [...new Set(rows.map((r) => r.p.cat || 'Other'))];

  const startEdit = () => setEd(Object.fromEntries(S.products.filter((p) => p.cat !== 'Services').map((p) => {
    const e = cardRate(p.id, loc, today());
    return [p.id, { rate: e ? String(e.rate) : '', basis: e?.basis || '50kg' }];
  })));
  const save = () => {
    if (!ed) return;
    const day = today(), by = myName();
    let n = 0;
    for (const [p, v] of Object.entries(ed)) {
      const id = rateId(day, loc, p), had = S.rates.find((r) => r.id === id);
      if (v.rate.trim() === '') { if (had) { S.rates = S.rates.filter((r) => r !== had); n++; } continue; }
      const rate = +v.rate;
      if (!(rate >= 0)) return toast(`Enter a rate of 0 or more for ${S.products.find((x) => x.id === p)?.name}`, 'err');
      const now = cardRate(p, loc, day);
      if (now && now.rate === rate && now.basis === v.basis) continue; // unchanged
      if (had) Object.assign(had, { rate, basis: v.basis, by, at: Date.now() });
      else S.rates.push({ id, date: day, loc, p, rate, basis: v.basis, by, at: Date.now() });
      n++;
    }
    setEd(null);
    if (!n) return toast('Nothing changed', 'ok');
    commit();
    toast(`${n} rate${n === 1 ? '' : 's'} saved for ${loc}, ${dt(day)}`, 'ok');
  };
  const download = () => downloadCsv(`rate_card_${loc.replace(/\W+/g, '_')}_${date}`,
    ['Product', 'HSN', 'Category', 'Location', 'Rate date', 'Rate (₹)', 'Rate basis', 'Rate from', 'Set by'],
    rows.map(({ p, e }) => [p.name, p.hsn || '', p.cat || '', loc, dt(date), e ? e.rate : '', e ? BASIS[e.basis][0] : '', e ? `${dt(e.date)} · ${e.loc}` : '', e?.by || '']));

  return (
    <>
      <PageHead title="Rate card" lead="Day-wise rate of each product, by location. Create New Sauda fills in the latest rate; it can still be changed there.">
        <button className="ghost" onClick={download}><Icon n="download" />Download rates</button>
        {mayEdit ? (ed ? <>
          <button className="ghost" onClick={() => setEd(null)}>Cancel</button>
          <button onClick={save}><Icon n="save" />Save rates</button>
        </> : <button disabled={!isToday} title={isToday ? 'Set today\'s rates' : 'Rates can be changed for today only. Set the date to today.'} onClick={startEdit}><Icon n="pencil" />Edit rates</button>) : null}
      </PageHead>
      <div className="card">
        <div className="grid">
          <label>Product<input type="search" value={q} placeholder="Search by product name, HSN or category…" onChange={(e) => setQ(e.target.value)} /></label>
          <label>Date<input type="date" value={date} max={today()} disabled={!!ed} onChange={(e) => setDate(e.target.value || today())} /></label>
          <label>Location<select value={loc} disabled={!!ed} onChange={(e) => setLoc(e.target.value)}>
            <option value={ALL_LOC}>{ALL_LOC}</option>
            {locs.map((l) => <option key={l} value={l}>{l}</option>)}
          </select></label>
        </div>
        <p className="note" style={{ marginBottom: 0 }}>
          {ed ? `Setting today's rates for ${loc}. Leave a rate empty to keep the one already in force.`
            : loc === ALL_LOC ? 'Rates for all locations. A location with its own rate uses that instead.'
              : `Rates for ${loc}. Where ${loc} has no rate of its own, the rate for all locations is shown.`}
        </p>
      </div>
      {cats.length ? cats.map((cat) => (
        <div className="card" key={cat}>
          <div className="hd"><div><h3>{cat}</h3></div></div>
          <Paged key={loc + q} list={rows.filter((r) => (r.p.cat || 'Other') === cat)} what="products">{(sl) => <div className="scroll">
            <table className="stack ratecard">
              <thead><tr><th>Product</th><th className="n">Rate (₹)</th><th>Rate basis</th><th>Rate from</th><th>Change</th><th>Set by</th><th className="r">History</th></tr></thead>
              <tbody>{sl.map(({ p, e, prev }) => {
                const v = ed?.[p.id];
                return (
                  <tr key={p.id}>
                    <td data-l="Product"><b>{p.name}</b>{p.hsn ? <div className="note">HSN {p.hsn}</div> : null}</td>
                    <td data-l="Rate (₹)" className="n">{v ? <input className="num" type="number" min={0} inputMode="decimal" aria-label={`Rate of ${p.name}`} value={v.rate} placeholder="0.00"
                      onChange={(x) => setEd({ ...ed!, [p.id]: { ...v, rate: x.target.value } })} /> : e ? <b>{f2(e.rate)}</b> : <span className="note">Not set</span>}</td>
                    <td data-l="Rate basis">{v ? <select aria-label={`Rate basis of ${p.name}`} value={v.basis} onChange={(x) => setEd({ ...ed!, [p.id]: { ...v, basis: x.target.value as BasisKey } })}>
                      {Object.entries(BASIS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select> : e ? BASIS[e.basis][0] : <span className="note">—</span>}</td>
                    <td data-l="Rate from">{e ? <>{dt(e.date)}{e.date === date ? null : <span className="note"> (carried)</span>}{e.loc.toLowerCase() !== loc.toLowerCase() ? <div className="note">{e.loc}</div> : null}</> : <span className="note">—</span>}</td>
                    <td data-l="Change">{changeTag(e, prev)}</td>
                    <td data-l="Set by">{e?.by || <span className="note">—</span>}</td>
                    <td className="r"><button className="sm ghost" onClick={() => historyDialog(p, loc)}><Icon n="history" />History</button></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>}</Paged>
        </div>
      )) : <div className="card"><p className="note" style={{ margin: 0 }}>No products match “{q.trim()}”.</p></div>}
    </>
  );
}
