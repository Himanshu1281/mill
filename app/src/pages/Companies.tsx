import { useState } from 'react';
import { commit, S, useStore } from '../data/store';
import { fromGst, GSTIN_RE } from '../data/logic';
import { coState, fyOf } from '../data/billing';
import { PIN_RE } from '../../shared/einvoice';
import type { Company } from '../data/types';
import { today } from '../lib/format';
import { may } from '../lib/router';
import { confirmDialog, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { ListPage, type Item } from '../ui/ListPage';

/* Company master: the companies the mill bills from. Their details, bank, number series, declarations,
   logo and signature fill the Tax Invoice and Bill of Supply automatically. */
const DECL_TAX = 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.';
const DECL_SUPPLY = 'We hereby certify that the food mentioned in this invoice is warranted to be the same in nature, substance and quality as demanded by the vendor.';
const MAX_IMG = 300 * 1024;

const blank = (): Company => ({
  id: '', name: '', addr: '', gstin: '', state: '', pan: '', cin: '', fssai: '', email: '', phone: '', iso: '',
  bankHolder: '', bankName: '', bankAcc: '', bankIfsc: '', pin: '', einv: true,
  taxPrefix: 'TI', taxStart: 1, supPrefix: 'BS', supStart: 1, startFy: fyOf(today()),
  declTax: DECL_TAX, declSupply: DECL_SUPPLY, terms: '', court: '', logo: '', sign: '',
});

/** read a PNG / JPG file as a data URL, at most 300 KB */
const readImg = (f: File | undefined, done: (url: string) => void) => {
  if (!f) return;
  if (!/^image\/(png|jpe?g)$/.test(f.type)) return toast('Choose a PNG or JPG image', 'err');
  if (f.size > MAX_IMG) return toast('The image is over 300 KB. Use a smaller one.', 'err');
  const r = new FileReader();
  r.onload = () => done(String(r.result));
  r.readAsDataURL(f);
};

function CompanyForm({ base, close }: { base: Company | null; close: () => void }) {
  const [c, setC] = useState<Company>(() => (base ? { ...blank(), ...base } : blank()));
  const set = (p: Partial<Company>) => setC((x) => ({ ...x, ...p }));
  const t = (label: string, k: keyof Company, o: { ph?: string; req?: boolean; up?: boolean; span?: boolean } = {}) => (
    <label className={o.span ? 'span2' : ''}>{label}{o.req ? ' *' : ''}
      <input value={String(c[k] ?? '')} placeholder={o.ph} onChange={(e) => set({ [k]: o.up ? e.target.value.toUpperCase() : e.target.value } as Partial<Company>)} />
    </label>
  );
  const area = (label: string, k: keyof Company, ph?: string) => (
    <label className="span2">{label}<textarea rows={2} value={String(c[k] ?? '')} placeholder={ph} onChange={(e) => set({ [k]: e.target.value } as Partial<Company>)} /></label>
  );
  const img = (label: string, k: 'logo' | 'sign', note: string) => (
    <div className="span2 imgfld">
      <span className="lbl">{label}</span>
      <div className="row">
        {c[k] ? <img src={c[k]} alt={label} className="imgprev" /> : <span className="note">No image yet</span>}
        <label className="ghost btnlike"><Icon n="upload" />{c[k] ? 'Change' : 'Upload PNG'}
          <input type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { readImg(e.target.files?.[0], (url) => set({ [k]: url })); e.target.value = ''; }} /></label>
        {c[k] ? <button type="button" className="ghost sm" onClick={() => set({ [k]: '' })}><Icon n="trash" />Remove</button> : null}
      </div>
      <span className="note">{note}</span>
    </div>
  );
  const save = () => {
    if (!c.name.trim()) return toast('Enter the company name', 'err');
    const g = c.gstin.trim().toUpperCase();
    if (g && !GSTIN_RE.test(g)) return toast('The GSTIN does not look right (15 characters, e.g. 05AADCS1821P1Z9)', 'err');
    if (!c.taxPrefix.trim() || !c.supPrefix.trim()) return toast('Enter both number prefixes', 'err');
    if (+c.taxStart < 1 || +c.supStart < 1) return toast('Starting numbers start at 1', 'err');
    const pin = (c.pin || '').trim();
    if (pin && !PIN_RE.test(pin)) return toast('The PIN code should be 6 digits', 'err');
    const rec: Company = { ...c, pin, name: c.name.trim(), gstin: g, state: c.state || fromGst(g).state, pan: c.pan || fromGst(g).pan,
      taxPrefix: c.taxPrefix.trim().toUpperCase(), supPrefix: c.supPrefix.trim().toUpperCase(), taxStart: +c.taxStart, supStart: +c.supStart,
      /* a changed starting number counts from this year */
      startFy: base && (+base.taxStart !== +c.taxStart || +base.supStart !== +c.supStart) ? fyOf(today()) : c.startFy || fyOf(today()) };
    if (base) Object.assign(base, rec);
    else S.companies.push({ ...rec, id: 'CO' + Date.now() });
    commit();
    close();
    toast(`Company ${rec.name} ${base ? 'updated' : 'added'}`, 'ok');
  };
  return (
    <>
      <div className="dlg-body"><div className="fgrid">
        <h4 className="span2 fhead">Company</h4>
        {t('Company name', 'name', { req: true, ph: 'e.g. Sheel Chand Flour Mills Private Limited', span: true })}
        {area('Address', 'addr', 'Khet No., road, town, district')}
        {t('PIN code', 'pin', { ph: '6 digits, for e-way bills' })}
        <label className="chk"><input type="checkbox" checked={c.einv !== false} onChange={(e) => set({ einv: e.target.checked })} />Turnover over ₹5 crore (e-invoice needed)</label>
        {/* a new GSTIN brings its own state and PAN */}
        <label>GSTIN/UIN<input value={c.gstin} placeholder="15 characters" onChange={(e) => set({ gstin: e.target.value.toUpperCase(), state: '', pan: '' })} /></label>
        <label>State<input value={c.state || fromGst(c.gstin).state} placeholder="From the GSTIN" onChange={(e) => set({ state: e.target.value })} /></label>
        <label>PAN<input value={c.pan || fromGst(c.gstin).pan} placeholder="From the GSTIN" onChange={(e) => set({ pan: e.target.value.toUpperCase() })} /></label>
        {t('CIN', 'cin', { up: true, ph: 'Optional' })}
        {t('FSSAI licence no.', 'fssai', { ph: 'Optional' })}
        {t('Certification', 'iso', { ph: 'e.g. ISO 22000:2018 Certified Organisation' })}
        {t('Email', 'email', { ph: 'Optional' })}
        {t('Contact', 'phone', { ph: 'Phone numbers' })}
        <h4 className="span2 fhead">Bank details (on the bill)</h4>
        {t("A/c holder's name", 'bankHolder')}
        {t('Bank name', 'bankName')}
        {t('A/c no.', 'bankAcc')}
        {t('Branch & IFS code', 'bankIfsc')}
        <h4 className="span2 fhead">Number series</h4>
        <p className="span2 note" style={{ margin: 0 }}>Bills are numbered prefix / financial year / number, e.g. {c.taxPrefix || 'TI'}/{fyOf(today())}/{c.taxStart || 1}. The starting number is for this financial year; every new year starts again at 1.</p>
        {t('Tax Invoice prefix', 'taxPrefix', { req: true, up: true, ph: 'e.g. TIR' })}
        <label>Tax Invoice starting number *<input type="number" min={1} value={c.taxStart} onChange={(e) => set({ taxStart: +e.target.value })} /></label>
        {t('Bill of Supply prefix', 'supPrefix', { req: true, up: true, ph: 'e.g. BSCR' })}
        <label>Bill of Supply starting number *<input type="number" min={1} value={c.supStart} onChange={(e) => set({ supStart: +e.target.value })} /></label>
        <h4 className="span2 fhead">Printed on the bill</h4>
        {area('Declaration on Tax Invoice', 'declTax')}
        {area('Declaration on Bill of Supply', 'declSupply')}
        {area('Terms & Conditions', 'terms', 'Optional, printed under the declaration')}
        {t('Jurisdiction', 'court', { ph: 'e.g. SUBJECT TO HALDWANI, NAINITAL JURISDICTION', span: true })}
        {img('Logo', 'logo', 'PNG or JPG, up to 300 KB. Shown at the top of the bill.')}
        {img('Signature', 'sign', 'Optional. Shown over Authorised Signatory when the bill asks for it.')}
      </div></div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button><button onClick={save}>{base ? 'Save changes' : 'Add company'}</button></div>
    </>
  );
}
const companyDialog = (c: Company | null) =>
  openDialog({ title: c ? `Edit ${c.name}` : 'Add company', desc: 'Its details fill the bills made from it.', size: 'lg', body: (close) => <CompanyForm base={c} close={close} /> });

const delCompany = (c: Company) => {
  const used = S.bills.filter((b) => b.company === c.id).length;
  if (used) return toast(`${c.name} is on ${used} bill${used > 1 ? 's' : ''}, so it can't be deleted`, 'err');
  confirmDialog({ title: 'Delete company', text: `Delete ${c.name}? This cannot be undone.`, ok: 'Delete', onOk: () => { S.companies = S.companies.filter((x) => x !== c); commit(); toast(`${c.name} deleted`, 'ok'); } });
};

export default function Companies() {
  useStore();
  const fy = fyOf(today());
  const items: Item[] = S.companies.map((c) => {
    const used = S.bills.filter((b) => b.company === c.id).length;
    return {
      key: c.id,
      f: { state: coState(c) || '—', logo: c.logo ? 'yes' : 'no', used: used ? 'yes' : 'no' },
      text: [c.name, c.gstin, c.pan, coState(c), c.cin || '', c.email || '', c.phone || '', c.taxPrefix, c.supPrefix, c.bankName || '', c.bankAcc || ''].join(' '),
      node: (
        <tr>
          <td className="nm"><span className="cellrow">{c.logo ? <img src={c.logo} alt="" className="cologo sm" /> : null}<b>{c.name}</b></span></td>
          <td>{c.gstin || '—'}</td><td>{coState(c) || '—'}</td>
          <td>{c.taxPrefix}/{fy}/… <span className="note">from {c.taxStart}</span></td>
          <td>{c.supPrefix}/{fy}/… <span className="note">from {c.supStart}</span></td>
          <td>{c.bankName || '—'}{c.bankAcc ? <div className="note">A/c {c.bankAcc}</div> : null}</td>
          <td className="n">{used}</td>
          <td>{c.logo ? <Tag t="Logo" c="o" /> : <span className="note">No logo</span>} {c.sign ? <Tag t="Signature" c="o" /> : null}</td>
          <td className="r"><span className="cellrow" style={{ justifyContent: 'flex-end' }}>
            {may('companies', 'edit') ? <button className="ghost sm" onClick={() => companyDialog(c)}><Icon n="pencil" />Edit</button> : null}
            {may('companies', 'delete') ? <button className="danger sm" aria-label="Delete" onClick={() => delCompany(c)}><Icon n="trash" /></button> : null}</span></td>
        </tr>
      ),
    };
  });
  const states = [...new Set(S.companies.map((c) => coState(c) || '—'))].sort();
  return (
    <>
      <PageHead title="Company master" lead="The companies the mill bills from. The one picked at billing fills the bill: details, bank, number series, logo and signature.">
        {may('companies', 'create') ? <button onClick={() => companyDialog(null)}><Icon n="plus" />Add company</button> : null}
      </PageHead>
      <ListPage k="companies" ph="Search by name, GSTIN, PAN, prefix, bank or phone…" title="Companies" what="companies" ncol={9}
        empty="No companies yet. Add the company the mill bills from: its details fill every bill." items={items}
        head={<tr><th>Company</th><th>GSTIN/UIN</th><th>State</th><th>Tax Invoice series</th><th>Bill of Supply series</th><th>Bank</th><th className="n">Bills</th><th>Logo</th><th className="r">Actions</th></tr>}
        filters={[
          { k: 'state', label: 'State', all: 'All states', opts: states.map((x) => [x, x]) },
          { k: 'logo', label: 'Logo', all: 'All', opts: [['yes', 'Has a logo'], ['no', 'No logo']] },
          { k: 'used', label: 'Bills', all: 'All', opts: [['yes', 'Has bills'], ['no', 'No bills yet']] },
        ]} />
    </>
  );
}
