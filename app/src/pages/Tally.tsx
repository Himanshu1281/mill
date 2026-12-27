import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../data/sync';
import { S, useStore } from '../data/store';
import type { Company } from '../data/types';
import { can, go } from '../lib/router';
import { confirmDialog, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { cleanTally, tallyBlank, type TallyLedger, type TallyLinks, type TallyNames } from '../../shared/tally';

/* Tally names (admin only): what each billing company, its voucher types, ledgers and units are called in Tally.
   The Tally connector enters bills under these names. They are kept on the server (meta/tally), not with the masters. */

const LEDGERS: [TallyLedger, string, string][] = [
  ['sales', 'Sales ledger *', 'e.g. Flour Sales'],
  ['salesSupply', 'Sales ledger for Bills of Supply', 'Blank: the sales ledger'],
  ['cgst', 'CGST', 'e.g. CGST'], ['sgst', 'SGST', 'e.g. SGST'], ['igst', 'IGST', 'e.g. IGST'],
  ['round', 'Round off', 'e.g. Round Off'], ['tcs', 'TCS', 'If TCS is charged'], ['other', 'Other charges', 'If other charges are added'],
];
/** long names wrap, so the buttons stay in the card */
const WRAP = { whiteSpace: 'normal' } as const;
const LABEL: Record<string, string> = { cgst: 'CGST', sgst: 'SGST', igst: 'IGST', round: 'round off', tcs: 'TCS', other: 'other charges' };

/** the units this company's bills use, or can use: bags, quintals, and those of the services */
const unitsFor = (c: Company, saved: Record<string, string>) => [...new Set(['Kt.', 'Qtl', ...S.products.map((p) => p.svcUnit || ''),
  ...S.bills.filter((b) => b.company === c.id).flatMap((b) => b.lines.map((l) => (l.unit === 'Ton' || l.unit === 't' ? 'Qtl' : l.unit))), ...Object.keys(saved)])].filter(Boolean);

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
      close(); toast(`Tally names of ${c.name} saved`, 'ok');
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
        {LEDGERS.map(([k, label, ph]) => <label key={k}>{label}<input value={n.ledgers[k] || ''} placeholder={ph} onChange={(e) => setN({ ...n, ledgers: { ...n.ledgers, [k]: e.target.value } })} /></label>)}
        <h4 className="span2 fhead">Units</h4>
        <p className="span2 note" style={{ margin: 0 }}>The unit's symbol in Tally. Leave it blank if Tally has the same one.</p>
        {units.map((u) => <label key={u}>{u}<input value={n.units?.[u] || ''} placeholder={u} onChange={(e) => setN({ ...n, units: { ...n.units, [u]: e.target.value } })} /></label>)}
      </div>
      {err ? <p className="gate-err" role="alert">{err}</p> : null}</div>
      <div className="dlg-foot"><button type="button" className="ghost" onClick={close}>Cancel</button><button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save names'}</button></div>
    </form>
  );
}

export default function Tally() {
  useStore();
  const [links, setLinks] = useState<TallyLinks | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<TallyLinks>('tally/names').then(setLinks, (x: Error) => setErr(x.message)); }, []);
  const edit = (c: Company) => openDialog({ title: `${c.name}: names in Tally`, desc: 'Type every name exactly as it is in Tally.', size: 'md', body: (close) => <NamesForm c={c} t={links?.[c.id]} done={setLinks} close={close} /> });
  const unlink = (c: Company) => confirmDialog({
    title: 'Remove Tally names', ok: 'Remove', text: `Remove the Tally names of ${c.name}? The connector then can't get its bills until they are filled in again. Bills already in Tally stay there.`,
    onOk: async () => {
      try { setLinks(await api<TallyLinks>('tally/names', { method: 'POST', body: JSON.stringify({ company: c.id, names: null }) })); toast(`Tally names of ${c.name} removed`, 'ok'); } catch (x) { toast((x as Error).message, 'err'); }
    },
  });
  return (
    <>
      <PageHead title="Tally names" lead="What each billing company, its ledgers and units are called in Tally. The Tally connector enters bills under these names." />
      {err ? <div className="alert">{err}</div> : null}
      <div className="card"><div className="scroll">
        <table className="stack"><thead><tr><th>Company</th><th>Name in Tally</th><th>Status</th><th className="r">Actions</th></tr></thead>
          <tbody>{!links ? <tr><td colSpan={4} className="note">{err ? 'Could not load the names.' : 'Loading…'}</td></tr>
            : !S.companies.length ? <tr><td colSpan={4} className="note">No companies yet. {can('companies') ? <button className="ghost sm" onClick={() => go('companies')}>Add one in Company master</button> : null}</td></tr>
            : S.companies.map((c) => {
              const t = links[c.id], blank = t ? tallyBlank(t) : [];
              return (
                <tr key={c.id}><td><b>{c.name}</b></td><td style={WRAP}>{t?.company || <span className="note">—</span>}</td>
                  <td style={WRAP}>{t ? <><Tag t="Filled in" c="o" />{blank.length ? <div className="note">No ledger for {blank.map((k) => LABEL[k]).join(', ')}</div> : null}</> : <Tag t="Not filled in" c="w" />}</td>
                  <td className="r"><div className="row">
                    <button className="sm ghost" onClick={() => edit(c)}><Icon n="pencil" />{t ? 'Edit' : 'Fill in'}</button>
                    {t ? <button className="sm danger" aria-label={`Remove the Tally names of ${c.name}`} onClick={() => unlink(c)}><Icon n="trash" /></button> : null}
                  </div></td></tr>
              );
            })}</tbody></table>
      </div></div>
      <div className="card">
        <h3 className="ih"><Icon n="check" />Also needed in Tally</h3>
        <p className="note" style={{ margin: 0 }}>These are not filled in here. They must be in Tally with the same spelling as in this software: every party you bill (its name in Parties), as a ledger; and every item (its billing name), as a stock item.
          The connector checks them before it enters anything, and lists what is missing.</p>
      </div>
    </>
  );
}
