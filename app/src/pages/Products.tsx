import { commit, S, useStore } from '../data/store';
import { P, usedP, usedV } from '../data/logic';
import type { Product } from '../data/types';
import { f0 } from '../lib/format';
import { blockedDialog, confirmDialog, Dash, formDialog, Icon, PageHead, Tag, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

const productDialog = (p: Product | null) => formDialog({
  title: p ? 'Edit Product' : 'Create New Product', desc: p ? 'Update product information' : 'A base product (primary). Its variants are the packings.',
  submit: p ? 'Update Product' : 'Create Product',
  fields: [
    { k: 'name', label: 'Product name', req: true, span: true, value: p?.name, ph: 'e.g. Chakki Atta' },
    { k: 'hsn', label: 'HSN', value: p?.hsn, ph: 'e.g. 1101' },
    { k: 'cat', label: 'Category', type: 'select', combo: 'category', value: p?.cat || S.cats[0], opts: S.cats.map((c) => [c, c]) },
    { k: 'newcat', label: 'Or new category', span: true, ph: 'Optional: type a new category' },
  ],
  save: (v) => {
    if (S.products.some((x) => x !== p && x.name.toLowerCase() === v.name.toLowerCase())) return { err: `A product named ${v.name} already exists` };
    const cat = v.newcat || v.cat;
    if (v.newcat && !S.cats.includes(v.newcat)) S.cats.push(v.newcat);
    if (p) Object.assign(p, { name: v.name, hsn: v.hsn, cat });
    else S.products.push({ id: 'P' + Date.now(), name: v.name, hsn: v.hsn, cat });
    commit();
    return `Product ${v.name} ${p ? 'updated' : 'created'}`;
  },
});
const variantDialog = (pid: string) => formDialog({
  title: 'Create New Variant', desc: `For ${P(pid).name}. Bag weight, GST and katte rate flow into dispatch automatically.`, submit: 'Create Variant',
  fields: [
    { k: 'name', label: 'Variant name', req: true, span: true, ph: `e.g. ${P(pid).name} 49 kg` },
    { k: 'qtl', label: 'Bag weight (qtl)', req: true, type: 'number', step: '0.01', value: '0.49' },
    { k: 'colour', label: 'Bag colour', ph: 'e.g. Red' },
    { k: 'bardana', label: 'Bardana (kg)', type: 'number', step: '0.01', value: '0.15' },
    { k: 'tax', label: 'Tax', type: 'select', value: '0', opts: [['0', 'Exempt'], ['1', 'Taxable']] },
    { k: 'katte', label: 'Katte rate (₹)', type: 'number', value: '0' },
  ],
  save: (v) => {
    if (!(+v.qtl > 0)) return { err: 'Enter a bag weight above 0' };
    if (S.variants.some((x) => x.name.toLowerCase() === v.name.toLowerCase())) return { err: `A variant named ${v.name} already exists` };
    S.variants.push({ id: 'V' + Date.now(), p: pid, name: v.name, qtl: +v.qtl, colour: v.colour, bardana: +v.bardana / 100, tax: v.tax === '1', katte: +v.katte, unit: 'bag' });
    commit();
    return `Variant ${v.name} created`;
  },
});
const HEAD = ['Product', 'HSN', 'Category', 'Variant', 'Sold as', 'Bag weight (qtl)', 'Bag colour', 'Bardana (kg)', 'Tax', 'Katte rate (₹)'];

export default function Products() {
  useStore();
  const items: Item[] = S.products.map((p) => {
    const vs = S.variants.filter((v) => v.p === p.id);
    return {
      key: p.id, f: { cat: p.cat }, text: [p.name, p.hsn, p.cat, ...vs.map((v) => v.name)].join(' '),
      node: (
        <div className="card">
          <div className="hd">
            <div><h3>{p.name}</h3><span className="note">HSN {p.hsn || '—'} · {p.cat} · {vs.length} variant{vs.length === 1 ? '' : 's'}</span></div>
            <div className="row">
              {p.cat !== 'Services' ? <button className="sm ghost" onClick={() => variantDialog(p.id)}><Icon n="plus" />New variant</button> : null}
              <button className="sm ghost" onClick={() => productDialog(p)}><Icon n="pencil" />Edit</button>
              <button className="sm danger" onClick={() => usedP(p.id) ? blockedDialog("Can't delete this product",
                `${p.name} is used on saudas, loading schedules or dispatches, so it can't be deleted. You can still edit it.`) : confirmDialog({
                title: 'Delete Product', text: `Are you sure you want to delete product "${p.name}" and its variants? This action cannot be undone.`,
                onOk: () => { S.products = S.products.filter((x) => x.id !== p.id); S.variants = S.variants.filter((v) => v.p !== p.id); commit(); toast(`Product ${p.name} deleted`); },
              })}><Icon n="trash" />Delete</button>
            </div>
          </div>
          {vs.length ? (
            <div className="scroll">
              <table className="stack sticky1">
                <thead><tr><th>Variant</th><th>Sold as</th><th className="n">Bag weight (qtl)</th><th>Bag colour</th><th className="n">Bardana (kg)</th><th>Tax</th><th className="n">Katte rate (₹)</th><th className="r">Actions</th></tr></thead>
                <tbody>{vs.map((v) => (
                  <tr key={v.id}>
                    <td>{v.name}</td><td>{v.unit === 'ton' ? 'Loose, by ton' : 'Bag'}</td><td className="n">{v.qtl}</td><td>{v.colour || <Dash />}</td>
                    <td className="n">{f0(v.bardana * 100)}</td><td>{v.tax ? <Tag t="Taxable" c="a" /> : <Tag t="Exempt" c="o" />}</td><td className="n">{v.katte || '—'}</td>
                    <td className="r"><button className="sm danger" onClick={() => usedV(v.id) ? blockedDialog("Can't delete this variant", `${v.name} is on loading schedules or dispatches, so it can't be deleted. You can still edit it.`) : confirmDialog({
                      title: 'Delete Variant', text: `Are you sure you want to delete variant "${v.name}"? This action cannot be undone.`,
                      onOk: () => { S.variants = S.variants.filter((x) => x.id !== v.id); commit(); toast(`Variant ${v.name} deleted`); },
                    })}><Icon n="trash" />Delete</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="note">{p.cat === 'Services' ? 'Service item, added at billing.' : 'No variants yet.'}</p>}
        </div>
      ),
    };
  });
  return (
    <>
      <PageHead title="Products & variants" lead="Base product (primary) → variants (the packing). Bag weight, GST and katte rate flow into dispatch automatically.">
        <IOButtons name="products" what="rows" head={HEAD}
          rows={() => S.products.flatMap((p) => {
            const vs = S.variants.filter((v) => v.p === p.id);
            const base = [p.name, p.hsn, p.cat];
            return vs.length ? vs.map((v) => [...base, v.name, v.unit === 'ton' ? 'Loose, by ton' : 'Bag', v.qtl, v.colour, f0(v.bardana * 100), v.tax ? 'Taxable' : 'Exempt', v.katte || 0])
              : [[...base, '', '', '', '', '', '', '']];
          })}
          imp={(recs) => {
            let np = 0, nv = 0, sk = 0;
            for (const r of recs) {
              const name = r['product'];
              if (!name) { sk++; continue; }
              let p = S.products.find((x) => x.name.toLowerCase() === name.toLowerCase());
              if (!p) {
                const cat = r['category'] || S.cats[0];
                if (!S.cats.includes(cat)) S.cats.push(cat);
                p = { id: 'P' + Date.now() + np, name, hsn: r['hsn'] || '', cat };
                S.products.push(p);
                np++;
              }
              const vn = r['variant'];
              if (!vn) continue;
              if (S.variants.some((x) => x.name.toLowerCase() === vn.toLowerCase())) { sk++; continue; }
              S.variants.push({ id: 'V' + Date.now() + nv, p: p.id, name: vn, qtl: +r['bag weight (qtl)'] || 0.49, colour: r['bag colour'] || '', bardana: (+r['bardana (kg)'] || 0) / 100,
                tax: /^tax/i.test(r['tax'] || ''), katte: +r['katte rate (₹)'] || 0, unit: /loose/i.test(r['sold as'] || '') ? 'ton' : 'bag' });
              nv++;
            }
            return `Imported ${np} product${np === 1 ? '' : 's'} and ${nv} variant${nv === 1 ? '' : 's'}${sk ? `; ${sk} row${sk === 1 ? '' : 's'} skipped (already there or no name)` : ''}`;
          }} />
        <button onClick={() => productDialog(null)}><Icon n="plus" />Create New Product</button>
      </PageHead>
      <ListPage k="products" ph="Search products and variants by name, HSN or category…" what="products" cards empty="No products yet." items={items}
        filters={[{ k: 'cat', label: 'Category', combo: 'category', all: 'All categories', opts: S.cats.map((c) => [c, c]) }]} />
      <p className="note">Waiting on you: variant price formula (offset, multiplier, divisor) and location-wise prices.</p>
    </>
  );
}
