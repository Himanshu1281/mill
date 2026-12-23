import { commit, S, useStore } from '../data/store';
import { go, may } from '../lib/router';
import { blockedDialog, confirmDialog, formDialog, Icon, PageHead, toast } from '../ui/kit';
import { IOButtons, ListPage, type Item } from '../ui/ListPage';

/* Category master: product categories (Atta, Maida…). Products pick their category from here.
   Services have their own master, so the Services category is not listed. */
export const prodCats = () => S.cats.filter((c) => c !== 'Services');
const catCount = (c: string) => S.products.filter((p) => p.cat === c).length;
const catErr = (name: string, old?: string) => {
  if (!name) return 'Enter a category name';
  if (name.toLowerCase() === 'services') return 'Services are kept in Service master';
  if (S.cats.some((c) => c !== old && c.toLowerCase() === name.toLowerCase())) return `${name} already exists`;
  return '';
};

const catForm = (c: string | null) => {
  const n = c ? catCount(c) : 0;
  return formDialog({
    title: c ? `Edit ${c}` : 'Create New Category', size: 'sm',
    desc: c ? (n ? `${n} product${n === 1 ? '' : 's'} in this category move to the new name.` : 'No products in this category yet.') : 'e.g. Besan. Pick it on any product.',
    submit: c ? 'Update Category' : 'Create Category',
    fields: [{ k: 'name', label: 'Category name', req: true, span: true, value: c ?? '', ph: 'e.g. Besan' }],
    save: (v) => {
      const err = catErr(v.name, c ?? undefined);
      if (err) return { err };
      if (c) {
        S.cats = S.cats.map((k) => (k === c ? v.name : k));
        S.products.forEach((p) => { if (p.cat === c) p.cat = v.name; });
      } else S.cats.push(v.name);
      commit();
      return c ? `Category renamed to ${v.name}` : `Category ${v.name} created`;
    },
  });
};
const delCat = (c: string) => {
  const n = catCount(c);
  if (n) return blockedDialog("Can't delete this category", `${n} product${n === 1 ? ' is' : 's are'} in ${c}. Move ${n === 1 ? 'it' : 'them'} to another category first (Edit product), then delete.`);
  confirmDialog({ title: 'Delete Category', text: `Delete the category "${c}"? This cannot be undone.`, onOk: () => { S.cats = S.cats.filter((k) => k !== c); commit(); toast(`Category ${c} deleted`); } });
};

export default function CategoryMaster() {
  useStore();
  const items: Item[] = prodCats().map((c) => {
    const ps = S.products.filter((p) => p.cat === c);
    return {
      key: c, text: [c, ...ps.map((p) => p.name)].join(' '),
      node: (
        <tr>
          <td><b>{c}</b></td>
          <td>{ps.length ? ps.map((p) => p.name).join(', ') : <span className="note">None yet</span>}</td>
          <td className="n">{ps.length}</td>
          <td className="r"><div className="row">
            {may('products', 'edit') ? <button className="sm ghost" onClick={() => catForm(c)}><Icon n="pencil" />Edit</button> : null}
            {may('products', 'delete') ? <button className="sm danger" aria-label={`Delete ${c}`} onClick={() => delCat(c)}><Icon n="trash" />Delete</button> : null}
          </div></td>
        </tr>
      ),
    };
  });
  return (
    <>
      <PageHead title="Category master" lead="Product categories, e.g. Atta, Maida.">
        <IOButtons name="categories" what="categories" head={['Category', 'Products']}
          rows={() => prodCats().map((c) => [c, catCount(c)])}
          imp={!may('products', 'create') ? undefined : (recs) => {
            let n = 0, sk = 0;
            for (const r of recs) {
              const name = (r['category'] || '').trim();
              if (catErr(name)) { sk++; continue; }
              S.cats.push(name); n++;
            }
            commit();
            return `Imported ${n} categor${n === 1 ? 'y' : 'ies'}${sk ? `; ${sk} skipped (already there or no name)` : ''}`;
          }} />
        <button className="ghost" onClick={() => go('products')}><Icon n="products" />Products</button>
        {may('products', 'create') ? <button onClick={() => catForm(null)}><Icon n="plus" />Create New Category</button> : null}
      </PageHead>
      <ListPage k="catmaster" ph="Search categories or products…" title="Categories" what="categories" ncol={4} empty="No categories yet." items={items}
        head={<tr><th>Category</th><th>Products in it</th><th className="n">Count</th><th className="r">Actions</th></tr>} />
    </>
  );
}
