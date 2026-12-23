import { commit, S, useStore } from '../data/store';
import { byName, C, fromGst, GSTIN_RE, partyPan, partyState } from '../data/logic';
import type { Party } from '../data/types';
import { f0, phoneOk, uniq } from '../lib/format';
import { blockedDialog, confirmDialog, Dash, FormBody, Icon, openDialog, PageHead, Tag, toast, updateDialog, usageText, type FormOpts } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';
import { go, may } from '../lib/router';
import { useState } from 'react';

/* Katte rate override by bag size (kg → key in quintals) */
const KATTE: [string, string][] = [['5', '0.05'], ['10', '0.1'], ['20', '0.2'], ['25', '0.25'], ['26', '0.26']];
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
/* PAN check: active, and linked with Aadhaar. The live system asks the PAN service (a paid government-data service);
   this demo gives a sample answer so the screen can be seen working. */
const panCheck = (p: string) => {
  if (!p) return '';
  if (/^\d+$/.test(p)) return 'IT number (not a PAN): no PAN check';
  if (p.length < 10) return '';
  if (!PAN_RE.test(p.toUpperCase())) return 'Not a valid PAN (should look like ABCDE1234F)';
  const linked = +p[8] % 2 === 0; // sample answer only
  return `PAN active · ${linked ? 'Linked with Aadhaar' : 'Not linked with Aadhaar'} (sample result)`;
};
/* GST name lookup: the live system fills the registered name from the GST portal (a paid service).
   The demo knows these sample GSTINs, so the screen can be seen working. */
const GST_SAMPLE: Record<string, { name: string; addr: string; loc: string }> = {
  '09AAACH7409R1ZZ': { name: 'Hari Om Flour Traders', addr: 'Naveen Mandi, Muzaffarnagar', loc: 'Muzaffarnagar' },
  '07AABCS1429B1Z5': { name: 'Shiv Shakti Provision Store', addr: 'Azadpur Mandi, Delhi', loc: 'Delhi NCR' },
  '05AAFCK2345L1ZQ': { name: 'Kumaon Grain Company', addr: 'Mukhani, Haldwani', loc: 'Haldwani' },
};

/* Like the reference: first choose Registered or Unregistered, then fill the details. Only name and location are required. */
function partyForm(c: Party | null, reg: boolean, back?: () => void, onCreated?: (id: string) => void): FormOpts {
  const pan = c ? partyPan(c) : '';
  return {
    submit: c ? 'Update Party' : 'Create Party', back,
    fields: [
      { k: 'h1', label: 'Party', type: 'heading' },
      ...(reg || c ? [{ k: 'gstin', label: 'GSTIN/UIN', req: reg && !c, span: true, max: 15, upper: true, value: c?.gstin, ph: '15 characters, e.g. 09ABCDE1234F1Z5',
        hint: 'The registered name, State and PAN fill in from the GSTIN. Demo GSTINs to try: 09AAACH7409R1ZZ, 07AABCS1429B1Z5.' }] : []),
      { k: 'name', label: 'Party name (official)', req: true, span: true, value: c?.name, ph: 'Name as on GST / bills' },
      { k: 'nick', label: 'Nickname', value: c?.nick, ph: 'Name used day to day', hint: 'Shown in lists and reports; bills keep the official name.' },
      { k: 'loc', label: 'Location', req: true, value: c?.loc, ph: 'e.g. Delhi NCR' },
      { k: 'addr', label: 'Address', span: true, value: c?.addr, ph: 'Address' },
      { k: 'state', label: 'State', value: c ? partyState(c) : '', ph: 'State' },
      { k: 'pan', label: 'PAN/IT No', upper: true, max: 10, value: pan, ph: 'PAN or IT number' },
      { k: 'panStatus', label: 'PAN check', span: true, readonly: true, value: panCheck(pan), ph: 'Enter a PAN to check it' },
      { k: 'owners', label: 'Proprietor / partners', span: true, value: c?.owners, ph: 'e.g. Ramesh Goyal (proprietor)', hint: 'So TDS deductions can be traced to the right firm.' },
      { k: 'places', label: 'Additional places of business', type: 'list', ph: 'place of business', value: JSON.stringify(c?.places || []),
        cols: [['addr', 'Address'], ['loc', 'Location'], ['state', 'State']] },
      { k: 'h2', label: 'Phone numbers', type: 'heading' },
      { k: 'phone', label: 'Primary phone', type: 'tel', third: true, value: c?.phone, ph: 'Main number' },
      { k: 'phone2', label: 'Second phone', type: 'tel', third: true, value: c?.phone2, ph: 'Optional' },
      { k: 'phone3', label: 'Third phone', type: 'tel', third: true, value: c?.phone3, ph: 'Optional' },
      { k: 'h3', label: 'Payment terms', type: 'heading' },
      { k: 'payDays', label: 'Payment due in (days)', type: 'number', third: true, value: c?.payDays ?? '', ph: 'e.g. 15' },
      { k: 'cd', label: 'Cash discount, CD (%)', type: 'number', step: '0.1', third: true, value: c?.cd ?? '', ph: 'e.g. 1.5' },
      { k: 'cdDays', label: 'CD if paid within (days)', type: 'number', third: true, value: c?.cdDays ?? '', ph: 'e.g. 7' },
      { k: 'h4', label: 'GST and katte rates', type: 'heading' },
      { k: 'gst', label: 'GST on taxable items (%)', type: 'number', step: '0.5', third: true, value: c ? c.gst : '2.5' },
      ...KATTE.map(([kg, q]) => ({ k: 'k' + kg, label: `Katte rate, ${kg} kg (₹)`, type: 'number', third: true, value: c?.katte?.[q] ?? '', ph: 'Product default' })),
      { k: 'h5', label: 'Contact person and accountant', type: 'heading' },
      { k: 'contact', label: 'Contact person', value: c?.contact, ph: 'Name' },
      { k: 'contactPh', label: 'Contact person phone', type: 'tel', value: c?.contactPh, ph: 'Number' },
      { k: 'accountant', label: 'Accountant', value: c?.accountant, ph: 'Name' },
      { k: 'accountantPh', label: 'Accountant phone', type: 'tel', value: c?.accountantPh, ph: 'Number' },
    ],
    onField: (k, v) => {
      if (k === 'pan') return { panStatus: panCheck(v) };
      if (k !== 'gstin') return;
      const x = fromGst(v);
      const reg = GST_SAMPLE[v.toUpperCase()];
      return { ...(x.state ? { state: x.state } : {}), ...(v.length >= 12 ? { pan: x.pan, panStatus: panCheck(x.pan) } : {}), ...(reg || {}) };
    },
    save: (v) => {
      const g = v.gstin || '';
      if (g && !GSTIN_RE.test(g)) return { err: 'GSTIN should be 15 characters, like 09ABCDE1234F1Z5' };
      if (v.pan && !PAN_RE.test(v.pan) && !/^\d+$/.test(v.pan)) return { err: 'PAN should look like ABCDE1234F' };
      if (S.parties.some((x) => x !== c && x.name.toLowerCase() === v.name.toLowerCase())) return { err: `A party named ${v.name} already exists` };
      const same = g && S.parties.find((x) => x !== c && (x.gstin || '').toUpperCase() === g.toUpperCase());
      if (same) return { err: `GSTIN ${g} is already on party ${same.name}. For another branch of the same party, use Add place of business on that party.` };
      for (const [f, label] of [['phone', 'Primary phone'], ['phone2', 'Second phone'], ['phone3', 'Third phone'], ['contactPh', 'Contact person phone'], ['accountantPh', 'Accountant phone']] as const)
        if (v[f] && !phoneOk(v[f])) return { err: `${label} should be a phone number (10 to 13 digits)` };
      for (const [f, label, max] of [['payDays', 'Payment due in (days)', 365], ['cd', 'Cash discount (%)', 100], ['cdDays', 'CD days', 365], ['gst', 'GST (%)', 28]] as const)
        if (v[f] !== '' && (!(+v[f] >= 0) || +v[f] > max)) return { err: `${label} should be between 0 and ${max}` };
      if (KATTE.some(([kg]) => v['k' + kg] !== '' && !(+v['k' + kg] >= 0))) return { err: "Katte rates can't be negative" };
      const k: Record<string, number> = {};
      for (const [kg, q] of KATTE) if (v['k' + kg] !== '') k[q] = +v['k' + kg];
      const n = (x: string): number | '' => (x === '' ? '' : +x);
      let places: Party['places'] = [];
      try { places = (JSON.parse(v.places || '[]') as NonNullable<Party['places']>).filter((p) => p.addr || p.loc); } catch { places = []; }
      const rec = {
        name: v.name, nick: v.nick, addr: v.addr, gstin: g, phone: v.phone, phone2: v.phone2, phone3: v.phone3, pan: v.pan, state: v.state, loc: v.loc, gst: +v.gst, katte: k,
        contact: v.contact, contactPh: v.contactPh, accountant: v.accountant, accountantPh: v.accountantPh, owners: v.owners,
        payDays: n(v.payDays), cd: n(v.cd), cdDays: n(v.cdDays), places,
      };
      const nid = 'C' + Date.now();
      if (c) Object.assign(c, rec); else S.parties.push({ id: nid, ...rec });
      commit();
      if (!c) onCreated?.(nid);
      return `Party ${v.name} ${c ? 'updated' : 'created'}`;
    },
  };
}
function PartyCreate({ getId, close, onCreated, page }: { getId?: () => number; close: () => void; onCreated?: (id: string) => void; page?: boolean }) {
  const [reg, setReg] = useState<boolean | null>(null);
  const choose = (r: boolean | null) => {
    setReg(r);
    if (getId) updateDialog(getId(), r == null
      ? { title: 'Create New Party', desc: 'Choose whether the party is GST-registered', size: 'sm' }
      : { desc: r ? 'Registered party: enter the GSTIN. Party name and location are required.' : 'Unregistered party: only the party name and location are required.', size: 'md' });
  };
  if (reg == null) return (
    <>
      <div className="dlg-body">{page ? <p className="note" style={{ margin: '4px 0 12px' }}>Is the party registered for GST?</p> : null}<div className="choice">
        {([[true, 'building', 'REGISTERED', 'Has a GSTIN'], [false, 'user', 'UNREGISTERED', 'No GSTIN']] as const).map(([r, i, k, s]) => (
          <button key={k} className="ghost" onClick={() => choose(r)}><span className="ring"><Icon n={i} /></span><b>{k}</b><small>{s}</small></button>
        ))}
      </div></div>
      {page ? null : <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button></div>}
    </>
  );
  return <FormBody key={String(reg)} o={partyForm(null, reg, () => choose(null), onCreated)} close={close} />;
}
/** Create New Party from another screen (e.g. Create Sauda); onCreated gets the new party's id */
export const newPartyDialog = (onCreated: (id: string) => void) => {
  const h = openDialog({ title: 'Create New Party', desc: 'Choose whether the party is GST-registered', size: 'sm', body: (close) => <PartyCreate getId={() => h.id} close={close} onCreated={onCreated} /> });
  return h;
};
/* Party creation: its own menu tab, the same steps as Create New Party, on a page */
export function PartyNew() {
  const [k, setK] = useState(0);
  const [made, setMade] = useState('');
  return (
    <>
      <PageHead title="Party creation" lead="Add a new party: choose Registered or Unregistered, then fill in the details. Only the name and location are required.">
        <button className="ghost" onClick={() => go('parties')}><Icon n="parties" />All parties</button>
      </PageHead>
      {made ? <div className="alert o" style={{ marginBottom: 16 }}>Party <b>{C(made).name}</b> created. Add another below, or see it in <a href="#parties">Parties</a>.</div> : null}
      <div className="card pagedlg">
        <h3 className="ih"><Icon n="party-new" />New party</h3>
        <PartyCreate key={k} page close={() => setK((n) => n + 1)} onCreated={(id) => { setMade(id); }} />
      </div>
    </>
  );
}
const partyDialog = (c: Party | null) => {
  if (c) return openDialog({ title: 'Edit Party', desc: 'Update party information', size: 'md', body: (close) => <FormBody o={partyForm(c, !!c.gstin)} close={close} /> });
  const h = openDialog({ title: 'Create New Party', desc: 'Choose whether the party is GST-registered', size: 'sm', body: (close) => <PartyCreate getId={() => h.id} close={close} /> });
  return h;
};

const HEAD = ['Party name', 'Nickname', 'GSTIN/UIN', 'PAN/IT No', 'State', 'Location', 'Address', 'Phone', 'Phone 2', 'Phone 3', 'Contact person', 'Contact phone', 'Accountant', 'Accountant phone',
  'Proprietor / partners', 'Payment days', 'CD (%)', 'CD days', 'Registration', 'GST (%)', 'Katte rate 5 kg', 'Katte rate 10 kg', 'Katte rate 20 kg', 'Katte rate 25 kg', 'Katte rate 26 kg', 'Other places of business'];
/** Records that name this party: they keep it, so it can't be deleted while any exist. */
const usage = (id: string) => usageText([
  [S.saudas.filter((s) => s.party === id).length, 'sauda'],
  [S.schedules.filter((s) => s.party === id).length, 'loading schedule'],
  [S.dispatches.filter((d) => d.party === id || d.draft.billTo === id || d.draft.shipTo === id).length, 'dispatch'],
]);

export default function Parties() {
  useStore();
  const items: Item[] = byName(S.parties).map((c) => ({
    key: c.id, f: { reg: c.gstin ? 'Registered' : 'Unregistered', state: partyState(c), loc: c.loc },
    text: [c.name, c.nick, c.gstin, partyPan(c), partyState(c), c.loc, c.addr, c.phone, c.phone2, c.phone3, c.contact, c.accountant].join(' '),
    node: (
      <tr>
        <td><b>{c.name}</b>{c.nick ? <div className="note">{c.nick}</div> : null}</td><td>{c.gstin ? <Tag t={c.gstin} c="m" /> : <Dash />}</td><td>{partyPan(c) || <Dash />}</td>
        <td>{c.loc}{partyState(c) ? <div className="note">{partyState(c)}</div> : null}{c.places?.length ? <div className="note">+{c.places.length} more place{c.places.length > 1 ? 's' : ''}</div> : null}</td>
        <td>{[c.phone, c.phone2, c.phone3].filter(Boolean).join(', ') || <Dash />}{c.contact ? <div className="note">Contact: {c.contact} {c.contactPh}</div> : null}</td>
        <td>{c.payDays ? c.payDays + ' days' : <Dash />}{c.cd ? <div className="note">CD {c.cd}% in {c.cdDays || '—'} days</div> : null}</td><td className="n">{c.gst}</td>
        <td>{Object.keys(c.katte).length ? Object.entries(c.katte).map(([w, r]) => `${f0(+w * 100)} kg: ₹${r}`).join(', ') : <span className="note">Product default</span>}</td>
        <td className="r"><div className="row">
          {may('parties', 'edit') ? <button className="sm ghost" onClick={() => partyDialog(C(c.id))}><Icon n="pencil" />Edit</button> : null}
          {may('parties', 'delete') ? <button className="sm danger" onClick={() => usage(c.id) ? blockedDialog("Can't delete this party",
            `${c.name} is on ${usage(c.id)}, so it can't be deleted: those records keep their party. You can still edit it.`) : confirmDialog({
            title: 'Delete Party', text: `Are you sure you want to delete party "${c.name}"? This action cannot be undone.`,
            onOk: () => { S.parties = S.parties.filter((x) => x.id !== c.id); commit(); toast(`Party ${c.name} deleted`); },
          })}><Icon n="trash" />Delete</button> : null}
        </div></td>
      </tr>
    ),
  }));
  return (
    <>
      <PageHead title="Parties" lead="Customers, GST and katte rates.">
        <IOButtons name="parties" what="parties" head={HEAD}
          rows={() => S.parties.map((c) => [c.name, c.nick || '', c.gstin || '', partyPan(c), partyState(c), c.loc, c.addr, c.phone || '', c.phone2 || '', c.phone3 || '', c.contact || '', c.contactPh || '',
            c.accountant || '', c.accountantPh || '', c.owners || '', c.payDays ?? '', c.cd ?? '', c.cdDays ?? '', c.gstin ? 'Registered' : 'Unregistered', c.gst,
            ...KATTE.map(([, q]) => c.katte?.[q] ?? ''), (c.places || []).map((p) => [p.addr, p.loc, p.state].filter(Boolean).join(', ')).join('; ')])}
          imp={!may('parties', 'create') ? undefined : (recs) => {
            let n = 0, sk = 0, bad = 0;
            for (const r of recs) {
              const name = r['party name'] || r['party'];
              if (!name || S.parties.some((x) => x.name.toLowerCase() === name.toLowerCase())) { sk++; continue; }
              const g = (r['gstin/uin'] || r['gstin'] || '').toUpperCase();
              if (g && !GSTIN_RE.test(g)) { bad++; continue; }
              const k: Record<string, number> = {};
              for (const [kg, q] of KATTE) if (r[`katte rate ${kg} kg`]) k[q] = +r[`katte rate ${kg} kg`];
              const num = (x?: string): number | '' => (x ? +x : '');
              S.parties.push({ id: 'C' + Date.now() + n, name, gstin: g, pan: (r['pan/it no'] || '').toUpperCase(), state: r['state'] || '', loc: r['location'] || '', addr: r['address'] || '',
                nick: r['nickname'] || '', phone2: r['phone 2'] || '', phone3: r['phone 3'] || '', contact: r['contact person'] || '', contactPh: r['contact phone'] || '',
                accountant: r['accountant'] || '', accountantPh: r['accountant phone'] || '', owners: r['proprietor / partners'] || '',
                payDays: num(r['payment days']), cd: num(r['cd (%)']), cdDays: num(r['cd days']),
                phone: r['phone'] || '', gst: r['gst (%)'] === '' || r['gst (%)'] == null ? 2.5 : +r['gst (%)'], katte: k });
              n++;
            }
            return `Imported ${n} part${n === 1 ? 'y' : 'ies'}${sk ? `; ${sk} skipped (already there or no name)` : ''}${bad ? `; ${bad} with a wrong GSTIN left out` : ''}`;
          }} />
        {may('parties', 'create') ? <button onClick={() => partyDialog(null)}><Icon n="plus" />Create New Party</button> : null}
      </PageHead>
      <ListPage k="parties" ph="Search parties by name, nickname, phone, GSTIN, PAN or location…" title="Parties" what="parties" ncol={9} empty="No parties yet." items={items}
        note="GST % is applied only to taxable items. Party katte rate wins over the product default; not kept at broker level."
        head={<tr><th>Party</th><th>GSTIN/UIN</th><th>PAN/IT No</th><th>Location</th><th>Phone</th><th>Payment terms</th><th className="n">GST (%)</th><th>Katte rate override</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'reg', label: 'Registration', all: 'All', opts: [['Registered', 'Registered'], ['Unregistered', 'Unregistered']] },
          { k: 'state', label: 'State', combo: 'state', all: 'All states', opts: uniq(S.parties.map(partyState)).map((v) => [v, v]) },
          { k: 'loc', label: 'Location', combo: 'location', all: 'All locations', opts: uniq(S.parties.map((c) => c.loc)).map((v) => [v, v]) },
        ]} />
    </>
  );
}
