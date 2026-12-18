import { useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { nextApprovalId, P, pendingMaster, usedP, usedV } from '../data/logic';
import type { Product, Variant } from '../data/types';
import { f0, r2, today } from '../lib/format';
import { blockedDialog, confirmDialog, Dash, formDialog, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

/* ---------- Editing a product or variant that saudas, schedules or dispatches already use goes to Approvals ---------- */
const show = (k: string, x: unknown) => (k === 'tax' ? (x ? 'Taxable' : 'Exempt') : k === 'bardana' ? f0(+(x as number) * 100) + ' kg' : String(x ?? '') || '—');
const LABEL: Record<string, string> = { bill: 'Billing name', svcUnit: 'Billed per', svcRate: 'Usual rate (₹)', svcTax: 'GST on the service (%)', name: 'Name', hsn: 'HSN', cat: 'Category', qtl: 'Bag weight (qtl)', colour: 'Bag colour', bardana: 'Bardana', tax: 'Tax', katte: 'Katte rate (₹)' };
/** what changed, as approval lines; empty when nothing did */
const diffLines = <T extends object>(cur: T, set: Partial<T>) => (Object.keys(set) as (keyof T & string)[])
  .filter((k) => String(cur[k] ?? '') !== String(set[k] ?? ''))
  .map((k) => `${LABEL[k] || k}: ${show(k, cur[k])} → ${show(k, set[k])}`);
/** apply now, or send for approval when the item is in use; returns the toast */
const saveMaster = (kind: 'Product edit' | 'Variant edit', cur: Product | Variant, set: Partial<Product> | Partial<Variant>, inUse: boolean) => {
  const lines = diffLines(cur, set as Partial<typeof cur>);
  if (!lines.length) return 'No changes to save';
  if (!inUse) { Object.assign(cur, set); commit(); return `${cur.name} updated`; }
  const id = nextApprovalId();
  S.approvals.push({ id, kind, sauda: '', ref: cur.name, from: 'Products & variants', at: today(), status: 'Pending', lines, master: { id: cur.id, set } });
  commit();
  return `Change to ${cur.name} sent for approval (${id}). It takes effect once approved.`;
};
const waitingTag = (id: string) => (pendingMaster(id) ? <Tag t="Edit waiting for approval" c="a" /> : null);
const inUseNote = 'This item is already used on saudas, schedules or dispatches: saving sends the change for approval. It takes effect only once approved.';

/* ---------- Categories: add, rename, delete; picked again on any product ---------- */
const prodCats = () => S.cats.filter((c) => c !== 'Services');
const catCount = (c: string) => S.products.filter((p) => p.cat === c).length;
const catErr = (name: string, old?: string) => {
  if (!name) return 'Enter a category name';
  if (name.toLowerCase() === 'services') return 'Services are kept in Service master';
  if (S.cats.some((c) => c !== old && c.toLowerCase() === name.toLowerCase())) return `${name} already exists`;
  return '';
};
function CatRow({ c }: { c: string }) {
  const [name, setName] = useState(c);
  const n = catCount(c);
  const rename = () => {
    const x = name.trim();
    if (x === c) return;
    const err = catErr(x, c);
    if (err) { setName(c); return toast(err); }
    S.cats = S.cats.map((k) => (k === c ? x : k));
    S.products.forEach((p) => { if (p.cat === c) p.cat = x; });
    commit();
    toast(`Category renamed to ${x}${n ? ` (${n} product${n === 1 ? '' : 's'})` : ''}`);
  };
  const del = () => n ? blockedDialog("Can't delete this category", `${n} product${n === 1 ? ' is' : 's are'} in ${c}. Move ${n === 1 ? 'it' : 'them'} to another category first (Edit product), then delete.`)
    : confirmDialog({ title: 'Delete category', text: `Delete the category "${c}"?`, onOk: () => { S.cats = S.cats.filter((k) => k !== c); commit(); toast(`Category ${c} deleted`); } });
  return (
    <tr>
      <td><input aria-label="Category name" value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setName(c); }} /></td>
      <td className="n">{n}</td>
      <td className="r"><button className="sm danger" aria-label={`Delete ${c}`} onClick={del}><Icon n="trash" />Delete</button></td>
    </tr>
  );
}
function CatBody({ close }: { close: () => void }) {
  useStore();
  const [nw, setNw] = useState('');
  const add = () => {
    const x = nw.trim(), err = catErr(x);
    if (err) return toast(err);
    S.cats.push(x); commit(); setNw(''); toast(`Category ${x} added`);
  };
  return (
    <>
      <div className="dlg-body">
        <p className="note" style={{ marginTop: 0 }}>Type over a name to rename it: every product in it moves too. A category with products can't be deleted.</p>
        <table className="stack cattbl">
          <thead><tr><th>Category</th><th className="n">Products</th><th className="r"></th></tr></thead>
          <tbody>{prodCats().map((c) => <CatRow key={c} c={c} />)}</tbody>
        </table>
        <div className="addrow">
          <input aria-label="New category" placeholder="New category, e.g. Besan" value={nw} onChange={(e) => setNw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} style={{ flex: 1 }} />
          <button className="sm" onClick={add}><Icon n="plus" />Add category</button>
        </div>
      </div>
      <div className="dlg-foot"><button onClick={close}>Done</button></div>
    </>
  );
}
const catDialog = () => openDialog({ title: 'Product categories', size: 'md', body: (close) => <CatBody close={close} /> });

const productDialog = (p: Product | null) => {
  if (p && pendingMaster(p.id)) return toast(`An edit of ${p.name} is already waiting for approval (${pendingMaster(p.id)!.id})`);
  const inUse = !!p && usedP(p.id);
  return formDialog({
  title: p ? 'Edit Product' : 'Create New Product', desc: p ? (inUse ? inUseNote : 'Update product information') : 'A base product (primary). Its variants are the packings.',
  submit: p ? 'Update Product' : 'Create Product',
  fields: [
    { k: 'name', label: 'Product name', req: true, span: true, value: p?.name, ph: 'e.g. Chakki Atta' },
    { k: 'hsn', label: 'HSN', value: p?.hsn, ph: 'e.g. 1101' },
    { k: 'cat', label: 'Category', type: 'select', combo: 'category', value: p?.cat || prodCats()[0] || '', opts: () => prodCats().map((c) => [c, c]),
      hint: <button type="button" className="linkbtn" onClick={(e) => { e.preventDefault(); catDialog(); }}>Add, rename or delete categories</button> },
    { k: 'newcat', label: 'Or new category', span: true, ph: 'Optional: type a new category' },
  ],
  save: (v) => {
    if (S.products.some((x) => x !== p && x.name.toLowerCase() === v.name.toLowerCase())) return { err: `A product named ${v.name} already exists` };
    const known = S.cats.find((c) => c.toLowerCase() === v.newcat.toLowerCase());
    const cat = v.newcat ? known || v.newcat : v.cat;
    if (cat.toLowerCase() === 'services') return { err: 'Services are kept in Service master (Sales masters)' };
    if (!cat) return { err: 'Choose a category' };
    if (!v.newcat && !S.cats.includes(cat)) return { err: `The category ${cat} was renamed or deleted. Choose it again.` };
    if (v.newcat && !known) S.cats.push(cat);
    if (p) return saveMaster('Product edit', p, { name: v.name, hsn: v.hsn, cat }, inUse);
    S.products.push({ id: 'P' + Date.now(), name: v.name, hsn: v.hsn, cat });
    commit();
    return `Product ${v.name} created`;
  },
  });
};
const variantDialog = (pid: string, x?: Variant) => {
  if (x && pendingMaster(x.id)) return toast(`An edit of ${x.name} is already waiting for approval (${pendingMaster(x.id)!.id})`);
  /* in use: on a schedule or dispatch, or its product is on a sauda */
  const inUse = !!x && (usedV(x.id) || usedP(pid));
  return formDialog({
  title: x ? 'Edit Variant' : 'Create New Variant',
  desc: x && inUse ? inUseNote : `For ${P(pid).name}. Bag weight, GST and katte rate flow into dispatch automatically.`, submit: x ? 'Update Variant' : 'Create Variant',
  fields: [
    { k: 'name', label: 'Variant name', req: true, value: x?.name, ph: `e.g. ${P(pid).name} 49 kg` },
    { k: 'bill', label: 'Billing name', req: true, value: x ? (x.bill || x.name.toUpperCase()) : '', ph: `Printed on the bill, e.g. ${P(pid).name.toUpperCase()} 49 KG` },
    { k: 'qtl', label: x?.unit === 'ton' ? 'Weight per ton (qtl)' : 'Bag weight (qtl)', req: true, type: 'number', step: '0.01', value: x ? x.qtl : '0.49' },
    { k: 'colour', label: 'Bag colour', value: x?.colour, ph: 'e.g. Red' },
    { k: 'bardana', label: 'Bardana (kg)', type: 'number', step: '0.01', value: x ? String(r2(x.bardana * 100)) : '0.15' },
    { k: 'tax', label: 'Tax', type: 'select', value: x?.tax ? '1' : '0', opts: [['0', 'Exempt'], ['1', 'Taxable']] },
    { k: 'katte', label: x?.packs ? 'Katte rate per pack (₹)' : 'Katte rate (₹)', type: 'number', value: x ? x.katte : '0' },
  ],
  save: (v) => {
    if (!(+v.qtl > 0)) return { err: 'Enter a bag weight above 0' };
    if (S.variants.some((y) => y !== x && y.name.toLowerCase() === v.name.toLowerCase())) return { err: `A variant named ${v.name} already exists` };
    const set = { name: v.name, bill: v.bill.trim().toUpperCase(), qtl: +v.qtl, colour: v.colour, bardana: +v.bardana / 100, tax: v.tax === '1', katte: +v.katte };
    if (x) return saveMaster('Variant edit', x, set, inUse);
    S.variants.push({ id: 'V' + Date.now(), p: pid, ...set, unit: 'bag' });
    commit();
    return `Variant ${v.name} created`;
  },
  });
};
const HEAD = ['Product', 'HSN', 'Category', 'Variant', 'Billing name', 'Sold as', 'Bag weight (qtl)', 'Bag colour', 'Bardana (kg)', 'Tax', 'Katte rate (₹)'];

export default function Products() {
  useStore();
  /* each product folds open and shut to show its variants; all start shut */
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allIds = S.products.filter((p) => p.cat !== 'Services').map((p) => p.id);
  const allOpen = allIds.length > 0 && allIds.every((id) => open.has(id));
  const items: Item[] = S.products.filter((p) => p.cat !== 'Services').map((p) => {
    const vs = S.variants.filter((v) => v.p === p.id);
    return {
      key: p.id, f: { cat: p.cat }, text: [p.name, p.hsn, p.cat, ...vs.map((v) => v.name)].join(' '),
      node: (
        <div className={'card fold' + (open.has(p.id) ? ' open' : '')}>
          <div className="hd">
            <button className="foldbtn" aria-expanded={open.has(p.id)} onClick={() => toggle(p.id)} title={open.has(p.id) ? 'Hide variants' : 'Show variants'}>
              <Icon n="chev" /><span><h3>{p.name} {waitingTag(p.id)}</h3><span className="note">HSN {p.hsn || '—'} · {p.cat} · {vs.length} variant{vs.length === 1 ? '' : 's'}</span></span>
            </button>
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
          {!open.has(p.id) ? null : vs.length ? (
            <div className="scroll">
              <table className="stack sticky1">
                <thead><tr><th>Variant</th><th>Billing name</th><th>Sold as</th><th className="n">Bag weight (qtl)</th><th>Bag colour</th><th className="n">Bardana (kg)</th><th>Tax</th><th className="n">Katte rate (₹)</th><th className="r">Actions</th></tr></thead>
                <tbody>{vs.map((v) => (
                  <tr key={v.id}>
                    <td>{v.name}{pendingMaster(v.id) ? <div>{waitingTag(v.id)}</div> : null}</td><td>{v.bill || v.name.toUpperCase()}</td><td>{v.unit === 'ton' ? 'Loose, by ton' : 'Bag'}</td><td className="n">{v.qtl}</td><td>{v.colour || <Dash />}</td>
                    <td className="n">{f0(v.bardana * 100)}</td><td>{v.tax ? <Tag t="Taxable" c="a" /> : <Tag t="Exempt" c="o" />}</td><td className="n">{v.katte || '—'}</td>
                    <td className="r"><div className="row">
                      <button className="sm ghost" onClick={() => variantDialog(p.id, v)}><Icon n="pencil" />Edit</button>
                      <button className="sm danger" onClick={() => usedV(v.id) ? blockedDialog("Can't delete this variant", `${v.name} is on loading schedules or dispatches, so it can't be deleted. You can still edit it.`) : confirmDialog({
                      title: 'Delete Variant', text: `Are you sure you want to delete variant "${v.name}"? This action cannot be undone.`,
                      onOk: () => { S.variants = S.variants.filter((x) => x.id !== v.id); commit(); toast(`Variant ${v.name} deleted`); },
                    })}><Icon n="trash" />Delete</button>
                    </div></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="note">{p.cat === 'Services' ? `Service, billed in Service summary${p.svcUnit ? ` per ${p.svcUnit}` : ' as a fixed amount'}${p.svcRate !== undefined && p.svcRate !== '' ? ` · usual ₹${p.svcRate}` : ''}${p.svcTax !== undefined && p.svcTax !== '' ? ` · GST ${p.svcTax}%` : ''}.` : 'No variants yet.'}</p>}
        </div>
      ),
    };
  });
  return (
    <>
      <PageHead title="Products & variants" lead="Products and their packings (variants).">
        <IOButtons name="products" what="rows" head={HEAD}
          rows={() => S.products.filter((p) => p.cat !== 'Services').flatMap((p) => {
            const vs = S.variants.filter((v) => v.p === p.id);
            const base = [p.name, p.hsn, p.cat];
            return vs.length ? vs.map((v) => [...base, v.name, v.bill || v.name.toUpperCase(), v.unit === 'ton' ? 'Loose, by ton' : 'Bag', v.qtl, v.colour, f0(v.bardana * 100), v.tax ? 'Taxable' : 'Exempt', v.katte || 0])
              : [[...base, '', '', '', '', '', '', '', '']];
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
              S.variants.push({ id: 'V' + Date.now() + nv, p: p.id, name: vn, bill: (r['billing name'] || vn).toUpperCase(), qtl: +r['bag weight (qtl)'] || 0.49, colour: r['bag colour'] || '', bardana: (+r['bardana (kg)'] || 0) / 100,
                tax: /^tax/i.test(r['tax'] || ''), katte: +r['katte rate (₹)'] || 0, unit: /loose/i.test(r['sold as'] || '') ? 'ton' : 'bag' });
              nv++;
            }
            return `Imported ${np} product${np === 1 ? '' : 's'} and ${nv} variant${nv === 1 ? '' : 's'}${sk ? `; ${sk} row${sk === 1 ? '' : 's'} skipped (already there or no name)` : ''}`;
          }} />
        <button className="ghost" onClick={catDialog}><Icon n="filter" />Categories</button>
        <button className="ghost" onClick={() => setOpen(allOpen ? new Set() : new Set(allIds))}><Icon n="chev" />{allOpen ? 'Collapse all' : 'Expand all'}</button>
        <button onClick={() => productDialog(null)}><Icon n="plus" />Create New Product</button>
      </PageHead>
      <ListPage k="products" ph="Search products and variants by name, HSN or category…" what="products" cards empty="No products yet." items={items}
        filters={[{ k: 'cat', label: 'Category', combo: 'category', all: 'All categories', opts: S.cats.filter((c) => c !== 'Services').map((c) => [c, c]) }]} />
      <p className="note">Waiting on you: variant price formula (offset, multiplier, divisor) and location-wise prices.</p>
    </>
  );
}
