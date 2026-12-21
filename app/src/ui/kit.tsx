import React, { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ComboLazy } from './ComboLazy';
import { IC } from './icons';
import { useStore } from '../data/store';

/* ---------- icon and badge ---------- */
export const Icon = ({ n }: { n: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" dangerouslySetInnerHTML={{ __html: IC[n] || '' }} />
);
export type Tone = 'o' | 'w' | 'a' | 'm';
export const Tag = ({ t, c }: { t: ReactNode; c: Tone }) => <span className={'tag ' + c}>{t}</span>;
export const Dash = () => <span className="note">—</span>;

/* ---------- tiny external stores for toast and dialogs ---------- */
function makeStore<T>(init: T) {
  let v = init;
  const subs = new Set<() => void>();
  return {
    get: () => v,
    set: (n: T) => { v = n; subs.forEach((f) => f()); },
    use: () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => v),
  };
}

const toastStore = makeStore<{ m: string; k: number; ok: boolean } | null>(null);
let toastTimer = 0;
/* A message is a check that failed (red) unless it says something was done (green). */
const DONE = /\b(saved|created|deleted|sent|corrected|cancelled|closed|exported|loaded|added|updated|linked|unlinked|approved|rejected|withdrawn|restored|removed|copied|imported|cleared)\b/i;
const FAIL = /^(not |enter |select |add at least|no )|can't|cannot|couldn't|failed|isn't|is not|already|should|someone else|too |first\b|has no|yet\b|window|waiting for approval$/i;
export const toast = (m: string, kind?: 'ok' | 'err') => {
  toastStore.set({ m, k: Date.now(), ok: kind ? kind === 'ok' : DONE.test(m) && !FAIL.test(m) });
  clearTimeout(toastTimer);
  /* long enough to read a check that failed; the × closes it at once */
  toastTimer = window.setTimeout(() => toastStore.set(null), 8000);
};
const closeToast = () => { clearTimeout(toastTimer); toastStore.set(null); };
export function ToastHost() {
  const t = toastStore.use();
  return (
    <div className={'toast ' + (t?.ok ? 'ok' : 'err')} role={t?.ok ? 'status' : 'alert'} style={{ display: t ? 'flex' : 'none' }}>
      <span className="toast-m">{t?.m}</span>
      <button type="button" className="toast-x" aria-label="Close message" title="Close" onClick={closeToast}><Icon n="x" /></button>
    </div>
  );
}

/* ---------- dialogs: every create and edit opens in one ----------
   openDialog returns a handle; the body is a render function so it redraws when data changes. */
export type DlgSize = 'sm' | 'md' | 'lg' | 'xl';
export interface DlgHandle { close: () => void; id: number }
interface Dlg {
  id: number; title: string; desc?: string; size: DlgSize;
  body: (close: () => void) => ReactNode; onClose?: () => void; opener: Element | null;
}
const dlgStore = makeStore<Dlg[]>([]);
let dlgSeq = 0;
export function openDialog(o: { title: string; desc?: string; size?: DlgSize; onClose?: () => void; body: (close: () => void) => ReactNode }): DlgHandle {
  const id = ++dlgSeq;
  const close = () => closeDialog(id);
  dlgStore.set([...dlgStore.get(), { id, title: o.title, desc: o.desc, size: o.size || 'md', body: o.body, onClose: o.onClose, opener: document.activeElement }]);
  return { close, id };
}
export function closeDialog(id: number) {
  const list = dlgStore.get();
  const d = list.find((x) => x.id === id);
  if (!d) return;
  dlgStore.set(list.filter((x) => x.id !== id));
  if (d.opener instanceof HTMLElement && d.opener.isConnected) d.opener.focus({ preventScroll: true });
  d.onClose?.();
}
/** a dialog is open (the user may be in the middle of something) */
export const dialogsOpen = () => dlgStore.get().length > 0;
export const closeAllDialogs = () => [...dlgStore.get()].reverse().forEach((d) => closeDialog(d.id));
/** Change a dialog's title / size after it opened (e.g. a type picker that turns into a form). */
export function updateDialog(id: number, patch: Partial<Pick<Dlg, 'title' | 'desc' | 'size'>>) {
  dlgStore.set(dlgStore.get().map((d) => (d.id === id ? { ...d, ...patch } : d)));
}

function DialogBox({ d, top }: { d: Dlg; top: boolean }) {
  useStore(); // redraw with the data
  const ref = useRef<HTMLDivElement>(null);
  const close = () => closeDialog(d.id);
  useEffect(() => {
    // focus the first field, as the prototype did
    const el = ref.current;
    if (!el) return;
    const f = el.querySelector<HTMLElement>('.dlg-body input:not([type=hidden]):not([disabled]), .dlg-body select:not([disabled]), .dlg-body textarea, .dlg-body button, .dlg-foot button') || el.querySelector<HTMLElement>('.dlg-x');
    f?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!top) return;
    const key = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el || (e.target as Element)?.closest?.('.combo-pop')) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') {
        const f = [...el.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href]')].filter((x) => !(x as HTMLButtonElement).disabled && x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
        else if (!el.contains(document.activeElement)) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  });
  const tid = 'dt' + d.id;
  return (
    <div className="dlg-back" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={'dlg ' + d.size} role="dialog" aria-modal="true" aria-labelledby={tid} ref={ref}>
        <div className="dlg-head">
          <h2 className="dlg-title" id={tid}>{d.title}</h2>
          {d.desc ? <p className="dlg-desc">{d.desc}</p> : null}
        </div>
        <button className="dlg-x" type="button" aria-label="Close" onClick={close}><Icon n="x" /></button>
        <div className="dlg-main">{d.body(close)}</div>
      </div>
    </div>
  );
}
export function DialogHost() {
  const list = dlgStore.use();
  useEffect(() => { document.body.classList.toggle('modal-open', list.length > 0); }, [list.length]);
  return <>{list.map((d, i) => <DialogBox key={d.id} d={d} top={i === list.length - 1} />)}</>;
}

/* ---------- confirm: delete, cancel, unlink ----------
   reason: ask why (required). match: the user types this (e.g. the sauda number) to enable the button. */
/** Shown instead of a delete confirmation when the record is still used elsewhere. */
export function blockedDialog(title: string, text: string) {
  return openDialog({ title, desc: text, size: 'sm', body: (close) => <div className="dlg-foot"><button onClick={close}>OK</button></div> });
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : /(ch|sh|s|x)$/.test(w) ? 'es' : 's'}`;
/** "2 saudas, 1 loading schedule and 3 dispatches" (zeros left out) */
export const usageText = (parts: [number, string][]) => {
  const p = parts.filter(([n]) => n > 0).map(([n, w]) => plural(n, w));
  return p.length > 1 ? p.slice(0, -1).join(', ') + ' and ' + p[p.length - 1] : p[0] || '';
};

export function confirmDialog(o: { title: string; text: string; ok?: string; cancel?: string; reason?: string; reasons?: string[]; match?: string; onOk: (why: string) => void }) {
  return openDialog({ title: o.title, desc: o.text, size: 'sm', body: (close) => <ConfirmBody o={o} close={close} /> });
}
function ConfirmBody({ o, close }: { o: Parameters<typeof confirmDialog>[0]; close: () => void }) {
  const [why, setWhy] = useState('');
  /* reasons: pick one from a list; Other needs the details written */
  const [pick, setPick] = useState('');
  const [typed, setTyped] = useState('');
  const why$ = useRef<HTMLTextAreaElement>(null);
  const pick$ = useRef<HTMLSelectElement>(null);
  const okDisabled = !!o.match && typed.trim().toUpperCase() !== o.match.toUpperCase();
  const other = pick === 'Other';
  const ok = () => {
    if (o.reasons && !pick) { pick$.current?.focus(); toast('Select the reason'); return; }
    if (o.reason && (!o.reasons || other) && !why.trim()) { why$.current?.focus(); toast(other ? 'Write the reason' : 'Enter the reason'); return; }
    close();
    o.onOk(o.reasons ? (other ? why.trim() : pick + (why.trim() ? ` (${why.trim()})` : '')) : why.trim());
  };
  return (
    <>
      {o.reason || o.match ? (
        <div className="dlg-body"><div className="fgrid">
          {o.reasons ? <label className="span2">{o.reason || 'Reason'} *<select ref={pick$} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Select a reason…</option>{[...o.reasons, 'Other'].map((r) => <option key={r} value={r}>{r}</option>)}</select></label> : null}
          {o.reason ? <label className="span2">{o.reasons ? (other ? 'Write the reason *' : 'Details (optional)') : `${o.reason} *`}<textarea ref={why$} rows={2} placeholder={o.reasons && !other ? 'Anything more to add…' : 'Enter reason…'} value={why} onChange={(e) => setWhy(e.target.value)} /></label> : null}
          {o.match ? <label className="span2"><span>Type <b style={{ color: 'var(--ink)' }}>{o.match}</b> to confirm</span><input autoComplete="off" placeholder={o.match} value={typed} onChange={(e) => setTyped(e.target.value)} /></label> : null}
        </div></div>
      ) : null}
      <div className="dlg-foot">
        <button className="ghost" onClick={close}>{o.cancel || 'Cancel'}</button>
        <button className="danger" disabled={okDisabled} onClick={ok}>{o.ok || 'Delete'}</button>
      </div>
    </>
  );
}

/* ---------- page header: title, lead and actions on the right ---------- */
export function PageHead({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  useEffect(() => { document.title = title + ' · Mill Sales'; }, [title]);
  return (
    <div className="phead">
      <div><h1>{title}</h1>{lead ? <p className="lead">{lead}</p> : null}</div>
      {children ? <div className="pact">{children}</div> : null}
    </div>
  );
}

/** A read-only fact list: label above value. */
export const DL = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v === '' || v == null ? '—' : v}</dd></div>)}</dl>
);

/** A number box that edits freely and saves on leave (Enter or Tab), for values shown worked-out when empty. */
export function NumIn({ value, onCommit, ...rest }: { value: string | number; onCommit: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [t, setT] = useState<string | null>(null);
  return (
    <input {...rest} type="number" inputMode="decimal" value={t ?? String(value)} onFocus={(e) => { setT(String(value)); rest.onFocus?.(e); }}
      onChange={(e) => setT(e.target.value)} onBlur={() => { if (t != null) onCommit(t); setT(null); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

/* ---------- A two-column form in a dialog: labels with * for required fields, Cancel and Create at the bottom right ---------- */
export interface Field {
  k: string; label: string; req?: boolean; span?: boolean; /** three to a row */ third?: boolean; type?: string; step?: string; max?: number; upper?: boolean;
  value?: string | number; ph?: string; hint?: ReactNode;
  /** a function is read on every redraw, so the list follows the data (e.g. categories renamed in another dialog) */
  opts?: [string, string][] | (() => [string, string][]); combo?: string;
  /** type 'list': repeatable rows of these columns; the value is JSON (an array of objects) */
  cols?: [string, string][];
  readonly?: boolean;
}
export interface FormOpts {
  submit: string; fields: Field[];
  /** returns a toast message, or { err } to stay open */
  save: (v: Record<string, string>) => string | { err: string } | void;
  back?: () => void;
  /** when a field changes: return other fields to fill in (e.g. state and PAN from the GSTIN) */
  onField?: (k: string, v: string, all: Record<string, string>) => Record<string, string> | void;
}
const optsOf = (f: Field) => (typeof f.opts === 'function' ? f.opts() : f.opts || []);
export function FormBody({ o, close }: { o: FormOpts; close: () => void }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(o.fields.map((f) => [f.k, f.value == null ? '' : String(f.value)])));
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const change = (k: string, x: string) => setV((cur) => { const n = { ...cur, [k]: x }; return { ...n, ...(o.onField?.(k, x, n) || {}) }; });
  const go = () => {
    const out: Record<string, string> = {};
    for (const f of o.fields) {
      out[f.k] = (v[f.k] || '').trim();
      if (f.upper) out[f.k] = out[f.k].toUpperCase();
      if (f.type === 'heading') continue;
      if (f.req && !out[f.k]) { refs.current[f.k]?.focus(); toast(`Enter ${f.label.replace(/ \(.*\)$/, '').toLowerCase()}`); return; }
    }
    const msg = o.save(out);
    if (msg && typeof msg === 'object') { toast(msg.err, 'err'); return; }
    close();
    if (msg) toast(msg, 'ok');
  };
  return (
    <>
      <div className="dlg-body"><div className="fgrid">
        {o.fields.map((f) => f.type === 'heading' ? <h4 key={f.k} className="span2 fhead">{f.label}</h4> : f.type === 'list' ? (
          <ListField key={f.k} f={f} value={v[f.k]} onChange={(x) => change(f.k, x)} />
        ) : (
          <label key={f.k} className={f.span ? 'span2' : f.third ? 'third' : ''}>{f.label}{f.req ? ' *' : ''}
            {f.readonly ? <input readOnly tabIndex={-1} className={'ro' + (/(^Not |Not linked)/.test(v[f.k] || '') ? ' bad' : v[f.k] ? ' good' : '')} value={v[f.k]} placeholder={f.ph} /> : f.type === 'select' ? (
              f.combo ? <ComboLazy noun={f.combo} label={f.label} value={v[f.k]} opts={optsOf(f)} onChange={(x) => change(f.k, x)} />
                : <select ref={(e) => { refs.current[f.k] = e; }} value={v[f.k]} onChange={(e) => change(f.k, e.target.value)}>{optsOf(f).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
            ) : f.type === 'textarea' ? (
              <textarea ref={(e) => { refs.current[f.k] = e; }} placeholder={f.ph} value={v[f.k]} onChange={(e) => change(f.k, e.target.value)} />
            ) : (
              <input ref={(e) => { refs.current[f.k] = e; }} type={f.type || 'text'} step={f.step} maxLength={f.max} placeholder={f.ph} value={v[f.k]}
                inputMode={f.type === 'number' ? 'decimal' : undefined} style={f.upper ? { textTransform: 'uppercase' } : undefined}
                onChange={(e) => change(f.k, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }} />
            )}
            {f.hint ? <span className="note">{f.hint}</span> : null}
          </label>
        ))}
      </div></div>
      <div className="dlg-foot">
        {o.back ? <button className="plain" onClick={o.back}>Back</button> : null}
        <button className="ghost" onClick={close}>Cancel</button>
        <button onClick={go}>{o.submit}</button>
      </div>
    </>
  );
}
export const formDialog = (o: FormOpts & { title: string; desc?: string; size?: DlgSize }) =>
  openDialog({ title: o.title, desc: o.desc, size: o.size || 'md', body: (close) => <FormBody o={o} close={close} /> });

/* Repeatable rows, e.g. additional places of business: each row has the field's columns; Add and Remove. */
function ListField({ f, value, onChange }: { f: Field; value: string; onChange: (v: string) => void }) {
  let rows: Record<string, string>[] = [];
  try { rows = JSON.parse(value || '[]'); } catch { rows = []; }
  const cols = f.cols || [];
  const put = (r: Record<string, string>[]) => onChange(JSON.stringify(r));
  return (
    <div className="span2 lfield">
      <span className="lbl">{f.label}</span>
      {rows.map((r, i) => (
        <div className="lrow" key={i}>
          {cols.map(([k, l]) => (
            <label key={k}>{l}<input value={r[k] || ''} onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></label>
          ))}
          <button type="button" className="sm ghost" aria-label="Remove" onClick={() => put(rows.filter((_, j) => j !== i))}><Icon n="trash" />Remove</button>
        </div>
      ))}
      <button type="button" className="sm ghost" onClick={() => put([...rows, Object.fromEntries(cols.map(([k]) => [k, '']))])}><Icon n="plus" />Add {f.ph || 'row'}</button>
      {f.hint ? <span className="note">{f.hint}</span> : null}
    </div>
  );
}
