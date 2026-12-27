import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../data/sync';
import { S, useStore } from '../data/store';
import type { Company } from '../data/types';
import { dt, nOf, ymd } from '../lib/format';
import { Paged } from '../ui/ListPage';
import { can, go } from '../lib/router';
import { confirmDialog, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { cleanTally, tallyBlank, type TallyLedger, type TallyLinks, type TallyNames, type TallySync } from '../../shared/tally';

/* Tally settings (admin only): what each billing company, its voucher types, ledgers and units are called in Tally.
   The Tally connector enters bills under these names. They are kept on the server (meta/tally), not with the masters. */

const LEDGERS: [TallyLedger, string, string][] = [
  ['sales', 'Sales ledger *', 'e.g. Flour Sales'],
  ['salesSupply', 'Sales ledger for Bills of Supply', 'Blank: the sales ledger'],
  ['cgst', 'CGST', 'e.g. CGST'], ['sgst', 'SGST', 'e.g. SGST'], ['igst', 'IGST', 'e.g. IGST'],
  ['round', 'Round off', 'e.g. Round Off'], ['tcs', 'TCS', 'If TCS is charged'], ['other', 'Other charges', 'If other charges are added'],
];
const LABEL: Record<string, string> = { cgst: 'CGST', sgst: 'SGST', igst: 'IGST', round: 'round off', tcs: 'TCS', other: 'other charges' };

/** the units this company's bills use, or can use: bags, quintals, and those of the services. Qtl and qtl are one unit */
const unitsFor = (c: Company, saved: Record<string, string>) => ['Kt.', 'Qtl', ...Object.keys(saved), ...S.products.map((p) => p.svcUnit || ''),
  ...S.bills.filter((b) => b.company === c.id).flatMap((b) => b.lines.map((l) => (l.unit === 'Ton' || l.unit === 't' ? 'Qtl' : l.unit)))].filter((u, i, all) => u && all.findIndex((x) => x.toLowerCase() === u.toLowerCase()) === i);

function NamesForm({ c, t, done, close }: { c: Company; t?: TallyNames; done: (x: TallyLinks) => void; close: () => void }) {
  const [n, setN] = useState<TallyNames>(() => ({ company: t?.company || '', tax: t?.tax || '', supply: t?.supply || '', ledgers: { ...t?.ledgers, sales: t?.ledgers?.sales || '' }, units: { ...t?.units } }));
  const [units] = useState(() => unitsFor(c, t?.units || {}));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const names = cleanTally(n);
    if (typeof names === 'string') return setErr(names);
    setBusy(true); setErr('');
    try {
      done(await api<TallyLinks>('tally/names', { method: 'POST', body: JSON.stringify({ company: c.id, names }) }));
      close(); toast(`Tally settings of ${c.name} saved`, 'ok');
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <form onSubmit={save}>
      <div className="dlg-body"><div className="fgrid">
        <h4 className="span2 fhead">Company and voucher types</h4>
        <label className="span2">Company name in Tally *<input value={n.company} placeholder="Copy it from Tally, with the year if it has one" onChange={(e) => setN({ ...n, company: e.target.value })} autoFocus /></label>
        <label>Voucher type for Tax Invoice *<input value={n.tax} placeholder="e.g. Sales" onChange={(e) => setN({ ...n, tax: e.target.value })} /></label>
        <label>Voucher type for Bill of Supply *<input value={n.supply} placeholder="e.g. Sales" onChange={(e) => setN({ ...n, supply: e.target.value })} /></label>
        <h4 className="span2 fhead">Ledgers</h4>
        <p className="span2 note" style={{ margin: 0 }}>A bill that needs a ledger left blank here is held back, and the connector says which one.</p>
        {LEDGERS.map(([k, label, ph]) => <label key={k} className={k === 'sales' || k === 'salesSupply' ? undefined : 'third'}>{label}<input value={n.ledgers[k] || ''} placeholder={ph} onChange={(e) => setN({ ...n, ledgers: { ...n.ledgers, [k]: e.target.value } })} /></label>)}
        <h4 className="span2 fhead">Units</h4>
        <p className="span2 note" style={{ margin: 0 }}>The unit's symbol in Tally. Leave it blank if Tally has the same one.</p>
        {units.map((u) => <label key={u} className="third">{u}<input value={n.units?.[u] || ''} placeholder={u} onChange={(e) => setN({ ...n, units: { ...n.units, [u]: e.target.value } })} /></label>)}
      </div>
      {err ? <p className="gate-err" role="alert">{err}</p> : null}</div>
      <div className="dlg-foot"><button type="button" className="ghost" onClick={close}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button></div>
    </form>
  );
}

/** one company: what is filled in, or that nothing is yet */
function CompanyCard({ c, t, edit, unlink }: { c: Company; t?: TallyNames; edit: () => void; unlink: () => void }) {
  const blank = t ? tallyBlank(t) : [];
  const units = Object.entries(t?.units || {});
  return (
    <div className="card tally">
      <div className="hd">
        <div><h3>{c.name} <Tag t={t ? 'Set up' : 'Not set up'} c={t ? 'o' : 'a'} /></h3>{c.gstin ? <span className="note">GSTIN {c.gstin}</span> : null}</div>
        <div className="row">{t ? <>
          <button className="sm ghost" aria-label={`Edit the Tally settings of ${c.name}`} onClick={edit}><Icon n="pencil" />Edit</button>
          <button className="sm ghost" aria-label={`Remove the Tally settings of ${c.name}`} onClick={unlink}><Icon n="trash" />Remove</button>
        </> : <button className="sm" onClick={edit}>Set up</button>}</div>
      </div>
      {t ? <>
        <dl className="dl">
          <div><dt>Company in Tally</dt><dd><b>{t.company}</b></dd></div>
          <div><dt>Voucher type, Tax Invoice</dt><dd>{t.tax}</dd></div>
          <div><dt>Voucher type, Bill of Supply</dt><dd>{t.supply}</dd></div>
        </dl>
        <h4>Ledgers</h4>
        <dl className="dl">{LEDGERS.map(([k, label]) => <div key={k}><dt>{label.replace(' *', '')}</dt>
          <dd>{t.ledgers[k] || <span className="note">{k === 'salesSupply' ? 'Same as the sales ledger' : 'Blank'}</span>}</dd></div>)}</dl>
        {units.length ? <><h4>Units</h4><dl className="dl">{units.map(([u, v]) => <div key={u}><dt>{u}</dt><dd>{v}</dd></div>)}</dl></> : null}
        {blank.length ? <p className="note">A bill with {blank.map((k) => LABEL[k]).join(', ')} is held back until that ledger is filled in.</p> : null}
      </> : <p className="note">Its bills can't go to Tally until this is set up.</p>}
    </div>
  );
}

const when = (at: string) => `${dt(ymd(new Date(at)))}, ${new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;

/** what the last sync did */
function SyncResult({ s }: { s: TallySync }) {
  const { got, put } = s;
  const held = got?.held ? <div className="note">{nOf(got.held, 'bills')} held back: the connector says why</div> : null;
  if (put && put.at >= (got?.at || '')) return <>
    {put.entered ? <Tag t={`${nOf(put.entered, 'bills')} entered`} c="o" /> : null} {put.failed ? <Tag t={`${nOf(put.failed, 'bills')} failed`} c="w" /> : null}
    {put.error ? <div className="note">{put.error}</div> : null}{held}</>;
  return <>
    {got?.ready ? <Tag t={`${nOf(got.ready, 'bills')}${got.more ? ' or more' : ''} not entered yet`} c="a" /> : got?.held ? null : 'No new bills'}{held}
    {put?.entered ? <div className="note">Last entered: {nOf(put.entered, 'bills')}, {when(put.at)}, by {put.name}</div> : null}</>;
}

/* Shown until the first real sync, so the admin can see what the table will hold. Never saved. */
const SAMPLES = (): { name: string; s: TallySync }[] => {
  const at = (h: number, m: number) => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const got = { by: '', name: 'Sample user 1', held: 0, more: false }, put = { by: '', name: 'Sample user 1', failed: 0, error: '' };
  return [
    { name: 'Sample company 1', s: { got: { ...got, at: at(17, 28), ready: 12 }, put: { ...put, at: at(17, 30), entered: 12 } } },
    { name: 'Sample company 2', s: { got: { ...got, at: at(18, 5), name: 'Sample user 2', ready: 3, held: 1 }, put: { ...put, at: at(11, 15), entered: 8 } } },
  ];
};

/** when the connector last synced each company, and who was signed in to it */
function LastSync({ syncs, err }: { syncs: Record<string, TallySync> | null; err: string }) {
  const real = S.companies.map((c) => ({ id: c.id, name: c.name, s: syncs?.[c.id] || {}, sample: false }));
  const samples = real.some((r) => r.s.got || r.s.put) ? [] : SAMPLES().map((x) => ({ ...x, id: x.name, sample: true }));
  return (
    <div className="card">
      <h3 className="ih"><Icon n="history" />Last sync</h3>
      {!syncs ? <p className="note">{err || 'Loading…'}</p> : <Paged list={[...real, ...samples]} what="companies">{(sl) => <div className="scroll">
        <table className="stack"><thead><tr><th>Company</th><th>Last sync</th><th>Done by</th><th>Result</th></tr></thead>
          <tbody>{sl.map(({ id, name, s, sample }) => {
            const last = [s.got, s.put].filter((x) => !!x).sort((a, b) => b.at.localeCompare(a.at))[0];
            return <tr key={id}><td>{sample ? <>{name} <Tag t="Sample" c="m" /></> : <b>{name}</b>}</td><td>{last ? when(last.at) : 'Not synced yet'}</td><td>{last?.name || '—'}</td>
              <td style={{ whiteSpace: 'normal' }}>{last ? <SyncResult s={s} /> : '—'}</td></tr>;
          })}</tbody></table></div>}</Paged>}
      {syncs && samples.length ? <p className="note">The sample rows only show how this will look. They go away after the first real sync.</p> : null}
    </div>
  );
}

export default function Tally() {
  useStore();
  const [links, setLinks] = useState<TallyLinks | null>(null);
  const [err, setErr] = useState('');
  const [syncs, setSyncs] = useState<Record<string, TallySync> | null>(null);
  const [syncErr, setSyncErr] = useState('');
  useEffect(() => {
    api<TallyLinks>('tally/names').then(setLinks, (x: Error) => setErr(x.message));
    api<Record<string, TallySync>>('tally/syncs').then(setSyncs, (x: Error) => setSyncErr(x.message));
  }, []);
  const edit = (c: Company) => openDialog({ title: `${c.name}: Tally settings`, desc: 'Type every name exactly as it is in Tally.', size: 'lg', body: (close) => <NamesForm c={c} t={links?.[c.id]} done={setLinks} close={close} /> });
  const unlink = (c: Company) => confirmDialog({
    title: 'Remove Tally settings', ok: 'Remove', text: `Remove the Tally settings of ${c.name}? The connector then can't get its bills until they are set up again. Bills already in Tally stay there.`,
    onOk: async () => {
      try { setLinks(await api<TallyLinks>('tally/names', { method: 'POST', body: JSON.stringify({ company: c.id, names: null }) })); toast(`Tally settings of ${c.name} removed`, 'ok'); } catch (x) { toast((x as Error).message, 'err'); }
    },
  });
  return (
    <>
      <PageHead title="Tally settings" lead="What each billing company, its ledgers and units are called in Tally. The Tally connector enters bills under these names.">
        <a className="btn" href="/downloads/ZrythTallyConnector.exe" download title="For the Windows PC that has Tally"><Icon n="download" />Tally connector download</a>
      </PageHead>
      {err ? <div className="alert">{err}</div> : null}
      {links ? <LastSync syncs={syncs} err={syncErr} /> : null}
      {!links ? <div className="card"><p className="note">{err ? 'Could not load the settings.' : 'Loading…'}</p></div>
        : !S.companies.length ? <div className="card"><p className="note">No companies yet.</p>{can('companies') ? <button className="ghost sm" onClick={() => go('companies')}>Add one in Company master</button> : null}</div>
        : S.companies.map((c) => <CompanyCard key={c.id} c={c} t={links[c.id]} edit={() => edit(c)} unlink={() => unlink(c)} />)}
      <div className="card">
        <h3 className="ih"><Icon n="check" />Also needed in Tally</h3>
        <p className="note" style={{ margin: '0 0 12px' }}>These are not set here. They must be in Tally with the same spelling as in this software. The connector checks them first and lists what is missing.</p>
        <dl className="dl">
          <div><dt>Every party you bill</dt><dd>As a ledger, by its name in Parties</dd></div>
          <div><dt>Every item</dt><dd>As a stock item, by its billing name</dd></div>
        </dl>
      </div>
    </>
  );
}
