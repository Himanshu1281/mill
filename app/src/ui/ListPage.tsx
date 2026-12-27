import { Fragment, useRef, useState, useSyncExternalStore, type ReactNode, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { Combo } from './Combo';
import { Icon, toast } from './kit';
import { nOf, today } from '../lib/format';
import { commit, onReset } from '../data/store';

/* List pages, built like the reference's Parties page:
   search card (with filters and Clear filters) · list card with total · 10 rows a page with
   "Showing 1 to 10 of N" and Previous / Next · first column stays put when the table scrolls sideways. */
export interface Item { key: string; text: string; f?: Record<string, string | string[]>; node: ReactNode }
export type Filter =
  | { k: string; label: string; all?: string; opts: [string, string][]; combo?: string; type?: undefined }
  | { k: string; label: string; type: 'range' };

const PER = 10;
/* phones get a short search hint, so it is not cut off */
const narrowMq = typeof matchMedia === 'function' ? matchMedia('(max-width: 640px)') : null;
const useNarrow = () => useSyncExternalStore((f) => { narrowMq?.addEventListener('change', f); return () => narrowMq?.removeEventListener('change', f); }, () => !!narrowMq?.matches);
interface LState { q: string; page: number; f: Record<string, string> }
const LST: Record<string, LState> = {};
const lst = (k: string) => LST[k] || (LST[k] = { q: '', page: 1, f: {} });
/** After a create or import, start lists afresh so the new row is in view. */
export const clearSearches = () => Object.values(LST).forEach((s) => { s.q = ''; s.page = 1; s.f = {}; });
onReset(clearSearches);

export function ListPage(p: {
  k: string; ph: string; title?: string; what: string; head?: ReactNode; ncol?: number; items: Item[];
  empty: string; note?: ReactNode; cards?: boolean; filters?: Filter[];
}) {
  const st = lst(p.k);
  const [, force] = useState(0);
  /* on phones the filters stay folded away behind a Filters button */
  const [fOpen, setFOpen] = useState(false);
  const narrow = useNarrow();
  const set = (fn: (s: LState) => void) => { fn(st); force((n) => n + 1); };
  const filters = p.filters || [];
  const pass = (i: Item) => filters.every((fl) => {
    const v = i.f?.[fl.k];
    if (fl.type === 'range') {
      const a = st.f[fl.k + 'From'], b = st.f[fl.k + 'To'];
      const s = typeof v === 'string' ? v : '';
      return (!a || (s && s >= a)) && (!b || (s && s <= b));
    }
    const s = st.f[fl.k];
    return !s || ([] as string[]).concat(v ?? []).map(String).includes(s);
  });
  const q = st.q.trim().toLowerCase();
  const nOn = filters.filter((fl) => (fl.type === 'range' ? st.f[fl.k + 'From'] || st.f[fl.k + 'To'] : st.f[fl.k])).length;
  const fOn = nOn > 0;
  const f = p.items.filter((i) => (!q || i.text.toLowerCase().includes(q)) && pass(i));
  const pages = Math.max(1, Math.ceil(f.length / PER));
  st.page = Math.min(Math.max(1, st.page), pages);
  const from = (st.page - 1) * PER;
  const sl = f.slice(from, from + PER);
  const clear = () => set((s) => { s.q = ''; s.f = {}; s.page = 1; });
  const none = q && !fOn ? <>No {p.what} match “{st.q.trim()}”.</>
    : q || fOn ? <>No {p.what} match the search and filters. <button className="sm plain" onClick={clear}>Clear filters</button></>
      : p.empty;

  const search = (
    <div className="srch"><Icon n="search" />
      <input type="search" placeholder={narrow ? 'Search…' : p.ph} aria-label={p.ph} value={st.q} onChange={(e) => set((s) => { s.q = e.target.value; s.page = 1; })} />
    </div>
  );
  return (
    <>
      <div className="card search">
        {filters.length ? (
          <div className={'fbar' + (fOpen ? ' fopen' : '')}>
            <div className="fq">
              <label>Search{search}</label>
              <button className={'ghost ftoggle' + (nOn ? ' on' : '')} aria-expanded={fOpen} onClick={() => setFOpen(!fOpen)}>
                <Icon n="filter" />Filters{nOn ? <span className="pill">{nOn}</span> : null}
              </button>
            </div>
            {filters.map((fl) => fl.type === 'range' ? (
              <Fragment key={fl.k}>
                <label>{fl.label} from<input type="date" value={st.f[fl.k + 'From'] || ''} onChange={(e) => set((s) => { s.f[fl.k + 'From'] = e.target.value; s.page = 1; })} /></label>
                <label>{fl.label} to<input type="date" value={st.f[fl.k + 'To'] || ''} onChange={(e) => set((s) => { s.f[fl.k + 'To'] = e.target.value; s.page = 1; })} /></label>
              </Fragment>
            ) : (
              <label key={fl.k}>{fl.label}
                {fl.combo ? (
                  <Combo noun={fl.combo} label={fl.label} value={st.f[fl.k] || ''} pinned={[{ v: '', t: fl.all || 'All' }]}
                    options={fl.opts.map(([v, t]) => ({ v, t }))} onChange={(v) => set((s) => { s.f[fl.k] = v; s.page = 1; })} />
                ) : (
                  <select value={st.f[fl.k] || ''} onChange={(e) => set((s) => { s.f[fl.k] = e.target.value; s.page = 1; })}>
                    <option value="">{fl.all || 'All'}</option>
                    {fl.opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                )}
              </label>
            ))}
            <button className="ghost fclr" onClick={clear}><Icon n="x" />Clear filters</button>
          </div>
        ) : search}
      </div>
      {p.cards ? (
        sl.length ? sl.map((i) => <div key={i.key}>{i.node}</div>) : <div className="card"><p className="note" style={{ margin: 0 }}>{none}</p></div>
      ) : (
        <div className="card">
          <div className="hd"><div><h3>{p.title}</h3><span className="note">Total: {nOf(p.items.length, p.what)}</span></div></div>
          <div className="scroll">
            <table className="stack sticky1">
              <thead>{p.head}</thead>
              <tbody>{sl.length ? sl.map((i) => <Frag key={i.key}>{i.node}</Frag>) : <tr><td colSpan={p.ncol} className="note">{none}</td></tr>}</tbody>
            </table>
          </div>
          {p.note ? <p className="note">{p.note}</p> : null}
        </div>
      )}
      {f.length ? (
        <div className="card pager">
          <span className="note">Showing {from + 1} to {from + sl.length} of {nOf(f.length, p.what)}{q || fOn ? ` (filtered, out of ${p.items.length})` : ''}</span>
          <div className="row">
            <button className="sm ghost" disabled={st.page === 1} onClick={() => set((s) => { s.page--; })}><Icon n="left" />Previous</button>
            <span className="note">Page {st.page} of {pages}</span>
            <button className="sm ghost" disabled={st.page === pages} onClick={() => set((s) => { s.page++; })}>Next<Icon n="right" /></button>
          </div>
        </div>
      ) : null}
    </>
  );
}
const Frag = ({ children }: { children: ReactNode }) => <>{children}</>;

/* ---------- Export (CSV that opens in Excel) and Import (the same columns back in) ---------- */
const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
type ClaudeNs = { save: (o: { filename: string; data: string }) => Promise<void> };
declare global { interface Window { claude?: { use?: (k: string) => Promise<ClaudeNs> } } }
let dlP: Promise<ClaudeNs | null> | null = null;
/* Inside Claude the viewer saves files through its own download prompt; elsewhere a normal browser download. */
const dlNs = () => dlP || (dlP = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null));
export async function downloadCsv(name: string, head: string[], rows: unknown[][]) {
  const txt = '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
  const filename = `${name}_${today()}.csv`;
  const ns = await dlNs();
  if (ns) {
    try { await ns.save({ filename, data: txt }); return true; } catch (e) {
      if ((e as { code?: string })?.code === 'declined') return false;
      toast("This view can't save files. Open the app in a browser to export.");
      return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}
export function parseCsv(t: string): Record<string, string>[] {
  t = t.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [h, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  if (!h) return [];
  const H = h.map((x) => x.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(H.map((k, i) => [k, (r[i] || '').trim()])));
}

/** Import / Export buttons for a page header. imp gets the rows and returns a message. */
export function IOButtons(p: { name: string; what: string; head: string[]; rows: () => unknown[][]; imp?: (recs: Record<string, string>[]) => string }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      {p.imp ? (
        <>
          <input type="file" ref={file} accept=".csv,.xls,.xlsx" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (!/\.csv$/i.test(f.name)) { toast('Save the Excel sheet as CSV (File → Save as → CSV), then import it. The live system will read Excel directly.'); return; }
            const recs = parseCsv(await f.text());
            if (!recs.length) { toast('No rows found in the file'); return; }
            const msg = p.imp!(recs);
            clearSearches();
            commit();
            toast(msg);
          }} />
          <button className="ghost" onClick={() => file.current?.click()}><Icon n="upload" />Import</button>
        </>
      ) : null}
      <button className="ghost" onClick={async () => {
        const r = p.rows();
        if (await downloadCsv(p.name, p.head, r)) toast(`Exported ${nOf(r.length, p.what)} to ${p.name}_${today()}.csv`);
      }}><Icon n="download" />Export</button>
    </>
  );
}

/* ---------- Pages for a list inside a card (the dashboard's alerts and saudas) ---------- */
export function usePages<T>(list: T[], per = PER) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(list.length / per));
  const cur = Math.min(page, pages);
  const from = (cur - 1) * per;
  return { slice: list.slice(from, from + per), page: cur, pages, from, total: list.length, setPage };
}
/** Any table's rows in pages, with Previous and Next under it. On paper every row is printed. */
export function Paged<T>({ list, what, per = PER, children }: { list: T[]; what: string; per?: number; children: (rows: T[]) => ReactNode }) {
  const p = usePages(list, per);
  const [paper, setPaper] = useState(false);
  useEffect(() => {
    const on = () => flushSync(() => setPaper(true)), off = () => setPaper(false);
    window.addEventListener('beforeprint', on);
    window.addEventListener('afterprint', off);
    return () => { window.removeEventListener('beforeprint', on); window.removeEventListener('afterprint', off); };
  }, []);
  return <>{children(paper ? list : p.slice)}<Pager p={p} what={what} /></>;
}
export function Pager({ p, what }: { p: ReturnType<typeof usePages<unknown>>; what: string }) {
  if (p.total <= 0) return null;
  return (
    <div className="pager inner noprint">
      <span className="note">Showing {p.from + 1} to {p.from + p.slice.length} of {nOf(p.total, what)}</span>
      <div className="row">
        <button className="sm ghost" disabled={p.page === 1} onClick={() => p.setPage(p.page - 1)}><Icon n="left" />Previous</button>
        <span className="note">Page {p.page} of {p.pages}</span>
        <button className="sm ghost" disabled={p.page === p.pages} onClick={() => p.setPage(p.page + 1)}>Next<Icon n="right" /></button>
      </div>
    </div>
  );
}
