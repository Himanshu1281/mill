import { commit, S, useStore } from '../data/store';
import type { Product } from '../data/types';
import { f2 } from '../lib/format';
import { can, go, may } from '../lib/router';
import { blockedDialog, confirmDialog, formDialog, Icon, PageHead, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

/* Service master (agreed in the 18 Dec call): each service with its unit, usual rate and GST %.
   Service bills pick the service from here; the rate can be changed on the bill. Services are kept as
   products in the Services category, so nothing else has to change. */
export const SVC = 'Services';
export const svcList = () => S.products.filter((p) => p.cat === SVC);
const usedIn = (id: string) => S.svcBills.filter((b) => b.lines.some((l) => l.p === id)).length;
const unitText = (p: Product) => (p.svcUnit ? `per ${p.svcUnit}` : 'fixed amount');

const svcForm = (p: Product | null) => formDialog({
  title: p ? `Edit ${p.name}` : 'Create New Service', desc: p && usedIn(p.id) ? 'Bills already made keep their name, rate and GST.' : 'A service billed in Service summary, e.g. Grinding.',
  submit: p ? 'Update Service' : 'Create Service',
  fields: [
    { k: 'name', label: 'Service name', req: true, value: p?.name, ph: 'e.g. Grinding' },
    { k: 'hsn', label: 'HSN / SAC', value: p?.hsn, ph: 'e.g. 9988' },
    { k: 'svcUnit', label: 'Billed per (unit)', value: p?.svcUnit ?? 'qtl', ph: 'e.g. qtl, bag, trip; blank = fixed amount' },
    { k: 'svcRate', label: 'Usual rate or amount (₹)', type: 'number', value: p?.svcRate ?? '', ph: 'e.g. 50' },
    { k: 'svcTax', label: 'GST (%)', type: 'number', value: p?.svcTax ?? '', ph: 'e.g. 5' },
  ],
  save: (v) => {
    const name = v.name.trim();
    if (S.products.some((x) => x !== p && x.name.toLowerCase() === name.toLowerCase())) return { err: `${name} already exists` };
    if (+v.svcRate < 0 || +v.svcTax < 0) return { err: "Rate and GST can't be negative" };
    if (+v.svcTax > 28) return { err: 'GST should be 28% or less' };
    if (v.hsn?.trim() && !/^\d{4,8}$/.test(v.hsn.trim())) return { err: 'HSN / SAC should be 4 to 8 digits' };
    const set = { name, hsn: v.hsn, cat: SVC, svcUnit: v.svcUnit.trim(), svcRate: v.svcRate === '' ? '' : +v.svcRate, svcTax: v.svcTax === '' ? '' : +v.svcTax };
    if (p) Object.assign(p, set);
    else S.products.push({ id: 'P' + Date.now(), ...set });
    if (!S.cats.includes(SVC)) S.cats.push(SVC);
    commit();
    return p ? `${name} updated` : `Service ${name} created`;
  },
});

export default function ServiceMaster() {
  useStore();
  const items: Item[] = svcList().map((p) => {
    const n = usedIn(p.id);
    return {
      key: p.id, text: [p.name, p.hsn, p.svcUnit].join(' '),
      node: (
        <tr>
          <td><b>{p.name}</b></td><td>{p.hsn || <span className="note">—</span>}</td><td>{unitText(p)}</td>
          <td className="n">{p.svcRate !== undefined && p.svcRate !== '' ? f2(p.svcRate) : <span className="note">—</span>}</td>
          <td className="n">{p.svcTax !== undefined && p.svcTax !== '' ? `${p.svcTax}%` : <span className="note">—</span>}</td>
          <td className="n">{n || <span className="note">0</span>}</td>
          <td className="r"><div className="row">
            {may('service-master', 'edit') ? <button className="sm ghost" onClick={() => svcForm(p)}><Icon n="pencil" />Edit</button> : null}
            {may('service-master', 'delete') ? <button className="sm danger" aria-label="Delete" onClick={() => n ? blockedDialog("Can't delete this service",
              `${p.name} is on ${n} service bill${n === 1 ? '' : 's'}, so it can't be deleted. You can still edit it.`) : confirmDialog({
              title: 'Delete Service', text: `Delete the service "${p.name}"? This cannot be undone.`,
              onOk: () => { S.products = S.products.filter((x) => x !== p); commit(); toast(`${p.name} deleted`); },
            })}><Icon n="trash" />Delete</button> : null}
          </div></td>
        </tr>
      ),
    };
  });
  return (
    <>
      <PageHead title="Service master" lead="Services, their rate and GST.">
        <IOButtons name="services" what="services" head={['Service', 'HSN / SAC', 'Billed per', 'Usual rate (₹)', 'GST (%)']}
          rows={() => svcList().map((p) => [p.name, p.hsn, p.svcUnit || 'fixed', p.svcRate ?? '', p.svcTax ?? ''])}
          imp={!may('service-master', 'create') ? undefined : (recs) => {
            let n = 0, sk = 0;
            for (const r of recs) {
              const name = (r['service'] || '').trim();
              if (!name || S.products.some((x) => x.name.toLowerCase() === name.toLowerCase())) { sk++; continue; }
              const unit = r['billed per'] || '';
              S.products.push({ id: 'P' + Date.now() + n, name, hsn: r['hsn / sac'] || '', cat: SVC, svcUnit: /fixed/i.test(unit) ? '' : unit,
                svcRate: r['usual rate (₹)'] === '' || r['usual rate (₹)'] == null ? '' : +r['usual rate (₹)'], svcTax: r['gst (%)'] === '' || r['gst (%)'] == null ? '' : +r['gst (%)'] });
              n++;
            }
            commit();
            return `Imported ${n} service${n === 1 ? '' : 's'}${sk ? `; ${sk} skipped (already there or no name)` : ''}`;
          }} />
        {can('services') ? <button className="ghost" onClick={() => go('services')}><Icon n="services" />Service summary</button> : null}
        {may('service-master', 'create') ? <button onClick={() => svcForm(null)}><Icon n="plus" />Create New Service</button> : null}
      </PageHead>
      <ListPage k="svcmaster" ph="Search services…" title="Services" what="services" ncol={7} empty="No services yet. Create one, e.g. Grinding." items={items}
        head={<tr><th>Service</th><th>HSN / SAC</th><th>Billed per</th><th className="n">Usual rate (₹)</th><th className="n">GST</th><th className="n">Service bills</th><th className="r">Actions</th></tr>} />
    </>
  );
}
