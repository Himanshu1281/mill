import { commit, S, useStore } from '../data/store';
import { B, byName } from '../data/logic';
import type { Broker } from '../data/types';
import { phoneOk } from '../lib/format';
import { may } from '../lib/router';
import { blockedDialog, confirmDialog, Dash, formDialog, Icon, PageHead, toast, usageText } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

const commText = (t: string, v: string | number) => (v === '' || v == null ? '' : t === '%' ? `${v}%` : `₹${v} / bag`);
const phones = (b: Broker) => [b.phone, b.phone2, b.phone3].filter(Boolean).join(', ');

const brokerDialog = (b: Broker | null) => formDialog({
  title: b ? 'Edit Broker' : 'Create New Broker', desc: b ? 'Update broker information' : 'A broker who books saudas, and their commission.',
  submit: b ? 'Update Broker' : 'Create Broker', size: 'md',
  fields: [
    { k: 'name', label: 'Broker name', req: true, span: true, value: b?.name, ph: 'Enter broker name' },
    { k: 'phone', label: 'Primary phone', req: true, type: 'tel', third: true, value: b?.phone, ph: 'Main number' },
    { k: 'phone2', label: 'Second phone', type: 'tel', third: true, value: b?.phone2, ph: 'Optional' },
    { k: 'phone3', label: 'Third phone', type: 'tel', third: true, value: b?.phone3, ph: 'Optional' },
    { k: 'addr', label: 'Address', span: true, value: b?.addr, ph: 'Optional' },
    { k: 'aadhaar', label: 'Aadhaar number', max: 12, value: b?.aadhaar, ph: 'Optional, 12 digits' },
    { k: 'pan', label: 'PAN', upper: true, max: 10, value: b?.pan, ph: 'Optional' },
    { k: 'commType', label: 'Commission type', type: 'select', value: b?.commType || 'bag', opts: [['bag', '₹ per bag'], ['%', '% of bill amount']] },
    { k: 'commVal', label: 'Commission', type: 'number', step: '0.01', value: b?.commVal ?? '', ph: 'e.g. 2 or 0.5',
      hint: 'The exact commission calculation will follow your commission sheet.' },
    { k: 'series', label: 'Sauda number series (prefix)', upper: true, max: 6, value: b?.series, ph: 'e.g. RK',
      hint: 'Saudas booked through this broker are numbered RK-101, RK-102… Leave blank to use the mill\'s S- series.' },
    { k: 'next', label: 'Next sauda number', type: 'number', value: b?.next ?? 101, ph: '101' },
  ],
  save: (v) => {
    if (S.brokers.some((x) => x !== b && x.name.toLowerCase() === v.name.toLowerCase())) return { err: `A broker named ${v.name} already exists` };
    if (v.aadhaar && !/^\d{12}$/.test(v.aadhaar)) return { err: 'Aadhaar number should be 12 digits' };
    for (const [f, label] of [['phone', 'Primary phone'], ['phone2', 'Second phone'], ['phone3', 'Third phone']] as const)
      if (v[f] && !phoneOk(v[f])) return { err: `${label} should be a phone number (10 to 13 digits)` };
    if (v.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(v.pan)) return { err: 'PAN should look like ABCDE1234F' };
    if (+v.commVal < 0) return { err: "Commission can't be negative" };
    if (v.commType === '%' && +v.commVal > 100) return { err: 'Commission should be 100% or less' };
    if (v.next !== '' && !(Number.isInteger(+v.next) && +v.next >= 1)) return { err: 'Next sauda number should be a whole number from 1' };
    if (v.series && S.brokers.some((x) => x !== b && x.series === v.series)) return { err: `Series ${v.series} is already used by another broker` };
    const rec: Omit<Broker, 'id'> = {
      name: v.name, phone: v.phone, phone2: v.phone2, phone3: v.phone3, addr: v.addr, aadhaar: v.aadhaar, pan: v.pan,
      commType: v.commType as Broker['commType'], commVal: v.commVal === '' ? '' : +v.commVal, comm: commText(v.commType, v.commVal),
      series: v.series, next: +v.next || 101,
    };
    if (b) Object.assign(b, rec);
    else S.brokers.push({ id: 'B' + Date.now(), ...rec });
    commit();
    return `Broker ${v.name} ${b ? 'updated' : 'created'}`;
  },
});
const nS = (id: string) => S.saudas.filter((s) => s.broker === id).length;
const usage = (id: string) => usageText([[nS(id), 'sauda'], [S.schedules.filter((s) => s.broker === id).length, 'loading schedule']]);

export default function Brokers() {
  useStore();
  const items: Item[] = byName(S.brokers).map((b) => ({
    key: b.id, text: [b.name, phones(b), b.comm, b.addr, b.pan, b.series].join(' '),
    node: (
      <tr><td><b>{b.name}</b>{b.addr ? <div className="note">{b.addr}</div> : null}</td><td>{phones(b) || <Dash />}</td><td>{b.pan || <Dash />}</td>
        <td>{b.comm || <Dash />}</td><td>{b.series ? `${b.series}-${b.next || 101}` : <span className="note">S- series</span>}</td><td className="n">{nS(b.id)}</td>
        <td className="r"><div className="row">
          {may('brokers', 'edit') ? <button className="sm ghost" onClick={() => brokerDialog(B(b.id))}><Icon n="pencil" />Edit</button> : null}
          {may('brokers', 'delete') ? <button className="sm danger" onClick={() => usage(b.id) ? blockedDialog("Can't delete this broker",
            `${b.name} is on ${usage(b.id)}, so it can't be deleted: those records keep their broker. You can still edit it.`) : confirmDialog({
            title: 'Delete Broker', text: `Are you sure you want to delete broker "${b.name}"? This action cannot be undone.`,
            onOk: () => { S.brokers = S.brokers.filter((y) => y.id !== b.id); commit(); toast(`Broker ${b.name} deleted`); },
          })}><Icon n="trash" />Delete</button> : null}
        </div></td></tr>
    ),
  }));
  return (
    <>
      <PageHead title="Brokers" lead="Brokers, commission and sauda series.">
        <IOButtons name="brokers" what="brokers" head={['Broker name', 'Phone', 'Phone 2', 'Phone 3', 'Address', 'Aadhaar', 'PAN', 'Commission', 'Series', 'Saudas']}
          rows={() => S.brokers.map((b) => [b.name, b.phone, b.phone2 || '', b.phone3 || '', b.addr || '', b.aadhaar || '', b.pan || '', b.comm, b.series || '', nS(b.id)])}
          imp={!may('brokers', 'create') ? undefined : (recs) => {
            let n = 0, sk = 0;
            for (const r of recs) {
              const name = r['broker name'] || r['broker'];
              if (!name || S.brokers.some((x) => x.name.toLowerCase() === name.toLowerCase())) { sk++; continue; }
              S.brokers.push({ id: 'B' + Date.now() + n, name, phone: r['phone'] || '', phone2: r['phone 2'] || '', phone3: r['phone 3'] || '', addr: r['address'] || '',
                aadhaar: r['aadhaar'] || '', pan: (r['pan'] || '').toUpperCase(), comm: r['commission'] || '', series: (r['series'] || '').toUpperCase(), next: 101 });
              n++;
            }
            return `Imported ${n} broker${n === 1 ? '' : 's'}${sk ? `; ${sk} skipped (already there or no name)` : ''}`;
          }} />
        {may('brokers', 'create') ? <button onClick={() => brokerDialog(null)}><Icon n="plus" />Create New Broker</button> : null}
      </PageHead>
      <ListPage k="brokers" ph="Search brokers by name, phone or PAN…" title="Brokers" what="brokers" ncol={7} empty="No brokers yet." items={items}
        note="Aadhaar, PAN and the extra phone numbers are optional."
        head={<tr><th>Broker</th><th>Phone</th><th>PAN</th><th>Commission</th><th>Next sauda no.</th><th className="n">Saudas</th><th className="r">Actions</th></tr>} />
    </>
  );
}
