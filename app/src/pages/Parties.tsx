import { commit, S, useStore } from '../data/store';
import { byName, C, fromGst, GSTIN_RE, partyPan, partyState } from '../data/logic';
import type { Party } from '../data/types';
import { f0, uniq } from '../lib/format';
import { confirmDialog, Dash, FormBody, Icon, openDialog, PageHead, Tag, toast, updateDialog, type FormOpts } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';
import { useState } from 'react';

/* Like the reference: first choose Registered or Unregistered, then fill the details. */
function partyForm(c: Party | null, reg: boolean, back?: () => void): FormOpts {
  return {
    submit: c ? 'Update Party' : 'Create Party', back,
    fields: [
      ...(reg || c ? [{ k: 'gstin', label: 'GSTIN/UIN', req: reg && !c, span: true, max: 15, upper: true, value: c?.gstin, ph: '15 characters, e.g. 09ABCDE1234F1Z5',
        hint: 'State and PAN are filled in from the GSTIN. In the live system, Fetch details also fills the name and address from the GST portal.' }] : []),
      { k: 'name', label: 'Party name', req: true, span: true, value: c?.name, ph: 'Enter party name' },
      { k: 'phone', label: 'Phone number', type: 'tel', value: c?.phone, ph: 'Enter phone number' },
      { k: 'pan', label: 'PAN/IT No', upper: true, max: 10, value: c ? partyPan(c) : '', ph: 'PAN or IT number' },
      { k: 'addr', label: 'Address', span: true, value: c?.addr, ph: 'Address' },
      { k: 'state', label: 'State', value: c ? partyState(c) : '', ph: 'State' },
      { k: 'loc', label: 'Location', req: true, value: c?.loc, ph: 'e.g. Delhi NCR' },
      { k: 'gst', label: 'GST on taxable items (%)', type: 'number', step: '0.5', value: c ? c.gst : '2.5' },
      { k: 'k10', label: 'Katte rate, 10 kg (₹)', type: 'number', value: c?.katte?.['0.1'] ?? '', ph: 'Product default' },
      { k: 'k5', label: 'Katte rate, 5 kg (₹)', type: 'number', value: c?.katte?.['0.05'] ?? '', ph: 'Product default' },
    ],
    onField: (k, v) => {
      if (k !== 'gstin') return;
      const x = fromGst(v);
      return { ...(x.state ? { state: x.state } : {}), ...(v.length >= 12 ? { pan: x.pan } : {}) };
    },
    save: (v) => {
      const g = v.gstin || '';
      if (g && !GSTIN_RE.test(g)) return { err: 'GSTIN should be 15 characters, like 09ABCDE1234F1Z5' };
      if (S.parties.some((x) => x !== c && x.name.toLowerCase() === v.name.toLowerCase())) return { err: `A party named ${v.name} already exists` };
      const k: Record<string, number> = {};
      if (v.k10 !== '') k['0.1'] = +v.k10;
      if (v.k5 !== '') k['0.05'] = +v.k5;
      const rec = { name: v.name, addr: v.addr, gstin: g, phone: v.phone, pan: v.pan, state: v.state, loc: v.loc, gst: +v.gst, katte: k };
      if (c) Object.assign(c, rec); else S.parties.push({ id: 'C' + Date.now(), ...rec });
      commit();
      return `Party ${v.name} ${c ? 'updated' : 'created'}`;
    },
  };
}
function PartyCreate({ getId, close }: { getId: () => number; close: () => void }) {
  const [reg, setReg] = useState<boolean | null>(null);
  const choose = (r: boolean | null) => {
    setReg(r);
    updateDialog(getId(), r == null
      ? { title: 'Create New Party', desc: 'Choose whether the party is GST-registered', size: 'sm' }
      : { desc: r ? 'Registered party: enter the GSTIN. Party name and location are required.' : 'Unregistered party: only the party name and location are required.', size: 'md' });
  };
  if (reg == null) return (
    <>
      <div className="dlg-body"><div className="choice">
        {([[true, 'building', 'REGISTERED', 'Has a GSTIN'], [false, 'user', 'UNREGISTERED', 'No GSTIN']] as const).map(([r, i, k, s]) => (
          <button key={k} className="ghost" onClick={() => choose(r)}><span className="ring"><Icon n={i} /></span><b>{k}</b><small>{s}</small></button>
        ))}
      </div></div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button></div>
    </>
  );
  return <FormBody key={String(reg)} o={partyForm(null, reg, () => choose(null))} close={close} />;
}
const partyDialog = (c: Party | null) => {
  if (c) return openDialog({ title: 'Edit Party', desc: 'Update party information', size: 'md', body: (close) => <FormBody o={partyForm(c, !!c.gstin)} close={close} /> });
  const h = openDialog({ title: 'Create New Party', desc: 'Choose whether the party is GST-registered', size: 'sm', body: (close) => <PartyCreate getId={() => h.id} close={close} /> });
  return h;
};

const HEAD = ['Party name', 'GSTIN/UIN', 'PAN/IT No', 'State', 'Location', 'Address', 'Phone', 'Registration', 'GST (%)', 'Katte rate 10 kg', 'Katte rate 5 kg'];
const used = (id: string) => S.saudas.some((s) => s.party === id) || S.schedules.some((s) => s.party === id) || S.dispatches.some((d) => d.party === id);

export default function Parties() {
  useStore();
  const items: Item[] = byName(S.parties).map((c) => ({
    key: c.id, f: { reg: c.gstin ? 'Registered' : 'Unregistered', state: partyState(c), loc: c.loc },
    text: [c.name, c.gstin, partyPan(c), partyState(c), c.loc, c.addr, c.phone].join(' '),
    node: (
      <tr>
        <td><b>{c.name}</b></td><td>{c.gstin ? <Tag t={c.gstin} c="m" /> : <Dash />}</td><td>{partyPan(c) || <Dash />}</td><td>{partyState(c) || <Dash />}</td>
        <td>{c.loc}</td><td className="wrap">{c.addr || <Dash />}</td><td>{c.phone || <Dash />}</td><td>{c.gstin ? 'Registered' : 'Unregistered'}</td><td className="n">{c.gst}</td>
        <td>{Object.keys(c.katte).length ? Object.entries(c.katte).map(([w, r]) => `${f0(+w * 100)} kg: ₹${r}`).join(', ') : <span className="note">Product default</span>}</td>
        <td className="r"><div className="row">
          <button className="sm ghost" onClick={() => partyDialog(C(c.id))}><Icon n="pencil" />Edit</button>
          {used(c.id) ? null : <button className="sm danger" onClick={() => confirmDialog({
            title: 'Delete Party', text: `Are you sure you want to delete party "${c.name}"? This action cannot be undone.`,
            onOk: () => { S.parties = S.parties.filter((x) => x.id !== c.id); commit(); toast(`Party ${c.name} deleted`); },
          })}><Icon n="trash" />Delete</button>}
        </div></td>
      </tr>
    ),
  }));
  return (
    <>
      <PageHead title="Parties" lead="Customers, their GST rate and any katte rate override.">
        <IOButtons name="parties" what="parties" head={HEAD}
          rows={() => S.parties.map((c) => [c.name, c.gstin || '', partyPan(c), partyState(c), c.loc, c.addr, c.phone || '', c.gstin ? 'Registered' : 'Unregistered', c.gst, c.katte?.['0.1'] ?? '', c.katte?.['0.05'] ?? ''])}
          imp={(recs) => {
            let n = 0, sk = 0, bad = 0;
            for (const r of recs) {
              const name = r['party name'] || r['party'];
              if (!name || S.parties.some((x) => x.name.toLowerCase() === name.toLowerCase())) { sk++; continue; }
              const g = (r['gstin/uin'] || r['gstin'] || '').toUpperCase();
              if (g && !GSTIN_RE.test(g)) { bad++; continue; }
              const k: Record<string, number> = {};
              if (r['katte rate 10 kg']) k['0.1'] = +r['katte rate 10 kg'];
              if (r['katte rate 5 kg']) k['0.05'] = +r['katte rate 5 kg'];
              S.parties.push({ id: 'C' + Date.now() + n, name, gstin: g, pan: (r['pan/it no'] || '').toUpperCase(), state: r['state'] || '', loc: r['location'] || '', addr: r['address'] || '',
                phone: r['phone'] || '', gst: r['gst (%)'] === '' || r['gst (%)'] == null ? 2.5 : +r['gst (%)'], katte: k });
              n++;
            }
            return `Imported ${n} part${n === 1 ? 'y' : 'ies'}${sk ? `; ${sk} skipped (already there or no name)` : ''}${bad ? `; ${bad} with a wrong GSTIN left out` : ''}`;
          }} />
        <button onClick={() => partyDialog(null)}><Icon n="plus" />Create New Party</button>
      </PageHead>
      <ListPage k="parties" ph="Search parties by name, phone, GSTIN, PAN or location…" title="Parties" what="parties" ncol={11} empty="No parties yet." items={items}
        note="GST % is applied only to taxable items. Party katte rate wins over the product default; not kept at broker level."
        head={<tr><th>Party</th><th>GSTIN/UIN</th><th>PAN/IT No</th><th>State</th><th>Location</th><th>Address</th><th>Phone</th><th>Registration</th><th className="n">GST (%)</th><th>Katte rate override</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'reg', label: 'Registration', all: 'All', opts: [['Registered', 'Registered'], ['Unregistered', 'Unregistered']] },
          { k: 'state', label: 'State', combo: 'state', all: 'All states', opts: uniq(S.parties.map(partyState)).map((v) => [v, v]) },
          { k: 'loc', label: 'Location', combo: 'location', all: 'All locations', opts: uniq(S.parties.map((c) => c.loc)).map((v) => [v, v]) },
        ]} />
    </>
  );
}
