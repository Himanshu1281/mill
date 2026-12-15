import { commit, S, useStore } from '../data/store';
import { B, byName } from '../data/logic';
import type { Broker } from '../data/types';
import { confirmDialog, Dash, formDialog, Icon, PageHead, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

const brokerDialog = (b: Broker | null) => formDialog({
  title: b ? 'Edit Broker' : 'Create New Broker', desc: b ? 'Update broker information' : 'A broker who books saudas, and their commission.',
  submit: b ? 'Update Broker' : 'Create Broker',
  fields: [
    { k: 'name', label: 'Broker name', req: true, span: true, value: b?.name, ph: 'Enter broker name' },
    { k: 'phone', label: 'Phone number', type: 'tel', value: b?.phone, ph: 'Enter phone number' },
    { k: 'comm', label: 'Commission', value: b?.comm, ph: 'e.g. ₹2 / bag' },
  ],
  save: (v) => {
    if (S.brokers.some((x) => x !== b && x.name.toLowerCase() === v.name.toLowerCase())) return { err: `A broker named ${v.name} already exists` };
    if (b) Object.assign(b, { name: v.name, phone: v.phone, comm: v.comm });
    else S.brokers.push({ id: 'B' + Date.now(), name: v.name, phone: v.phone, comm: v.comm });
    commit();
    return `Broker ${v.name} ${b ? 'updated' : 'created'}`;
  },
});
const nS = (id: string) => S.saudas.filter((s) => s.broker === id).length;

export default function Brokers() {
  useStore();
  const items: Item[] = byName(S.brokers).map((b) => ({
    key: b.id, text: [b.name, b.phone, b.comm].join(' '),
    node: (
      <tr><td><b>{b.name}</b></td><td>{b.phone || <Dash />}</td><td>{b.comm || <Dash />}</td><td className="n">{nS(b.id)}</td>
        <td className="r"><div className="row">
          <button className="sm ghost" onClick={() => brokerDialog(B(b.id))}><Icon n="pencil" />Edit</button>
          {nS(b.id) ? null : <button className="sm danger" onClick={() => confirmDialog({
            title: 'Delete Broker', text: `Are you sure you want to delete broker "${b.name}"? This action cannot be undone.`,
            onOk: () => { S.brokers = S.brokers.filter((y) => y.id !== b.id); commit(); toast(`Broker ${b.name} deleted`); },
          })}><Icon n="trash" />Delete</button>}
        </div></td></tr>
    ),
  }));
  return (
    <>
      <PageHead title="Brokers" lead="Brokers who book saudas, and their commission.">
        <IOButtons name="brokers" what="brokers" head={['Broker name', 'Phone', 'Commission', 'Saudas']} rows={() => S.brokers.map((b) => [b.name, b.phone, b.comm, nS(b.id)])}
          imp={(recs) => {
            let n = 0, sk = 0;
            for (const r of recs) {
              const name = r['broker name'] || r['broker'];
              if (!name || S.brokers.some((x) => x.name.toLowerCase() === name.toLowerCase())) { sk++; continue; }
              S.brokers.push({ id: 'B' + Date.now() + n, name, phone: r['phone'] || '', comm: r['commission'] || '' });
              n++;
            }
            return `Imported ${n} broker${n === 1 ? '' : 's'}${sk ? `; ${sk} skipped (already there or no name)` : ''}`;
          }} />
        <button onClick={() => brokerDialog(null)}><Icon n="plus" />Create New Broker</button>
      </PageHead>
      <ListPage k="brokers" ph="Search brokers by name or phone…" title="Brokers" what="brokers" ncol={5} empty="No brokers yet." items={items}
        note="More broker fields will come from the client's sheet."
        head={<tr><th>Broker</th><th>Phone</th><th>Commission</th><th className="n">Saudas</th><th className="r">Actions</th></tr>} />
    </>
  );
}
