import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './kit';

/* Searchable dropdown, for every list that will come from the backend (parties, brokers, products, variants,
   saudas, schedules, categories, states, locations). Shows the first 5 matches, searches as you type, and loads
   5 more as you scroll to the bottom (simulated here; the backend will page it). */
export interface Opt { v: string; t: string }
const PAGE = 5;
const SORTED = ['party', 'broker', 'state', 'location', 'category'];

export function Combo(p: {
  value: string; onChange: (v: string) => void; options: Opt[]; noun: string;
  /** shown first when the search is empty, e.g. "All parties" or "Direct, no broker" */
  pinned?: Opt[]; placeholder?: string; disabled?: boolean; label?: string; style?: CSSProperties;
  /** pick several: the chosen values; onChange then gets the value clicked (to add or remove) and the list stays open */
  multi?: string[];
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const all = [...(p.pinned || []), ...p.options];
  const cur = all.find((o) => o.v === p.value);
  const ms = p.multi || [];
  const text = p.multi ? (ms.length ? ms.join(', ') : p.placeholder || `Choose ${p.noun}s…`)
    : cur ? cur.t : p.placeholder || `Choose a ${p.noun}…`;
  const ph = p.multi ? !ms.length : !cur || (cur.v === '' && !(p.pinned || []).some((o) => o.v === ''));
  return (
    <div className="combo" style={p.style}>
      <button ref={btn} type="button" className="combo-btn" disabled={p.disabled} aria-haspopup="listbox" aria-expanded={open}
        aria-label={(p.label ? p.label + ': ' : '') + text}
        onClick={(e) => { e.preventDefault(); setOpen(!open); }}>
        <span className={ph ? 'ph' : ''}>{text}</span><Icon n="chev" />
      </button>
      {open && btn.current ? (
        <ComboPop anchor={btn.current} {...p} onClose={(back) => { setOpen(false); if (back) btn.current?.focus(); }} />
      ) : null}
    </div>
  );
}

function ComboPop(p: Parameters<typeof Combo>[0] & { anchor: HTMLButtonElement; onClose: (back?: boolean) => void }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState(''); // debounced
  const [shown, setShown] = useState(PAGE);
  const [hi, setHi] = useState(0);
  const [loading, setLoading] = useState(false);
  const pop = useRef<HTMLDivElement>(null);
  const ul = useRef<HTMLUListElement>(null);
  const inp = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const host = p.anchor.closest('.dlg') || document.body;

  const rest = useMemo(() => {
    const r = p.options.filter((o) => o.v !== '');
    return SORTED.includes(p.noun) ? r.slice().sort((a, b) => a.t.localeCompare(b.t)) : r;
  }, [p.options, p.noun]);
  const list = useMemo(() => {
    const s = query.trim().toLowerCase();
    if (!s) return rest;
    /* Parties match from the first letter of the name or nickname (typing S shows parties starting with S). */
    if (p.noun === 'party') return rest.filter((o) => o.t.toLowerCase().split(' · ').some((x) => x.startsWith(s)));
    return rest.filter((o) => o.t.toLowerCase().includes(s));
  }, [rest, query, p.noun]);
  const items = [...(query.trim() ? [] : p.pinned || []), ...list.slice(0, shown)];

  // open on the current value
  useEffect(() => {
    const i = items.findIndex((o) => o.v === p.value && o.v !== '');
    if (i >= 0) setHi(i);
    /* The pop-up is hidden until it is placed, and a hidden box cannot take focus: focus once it shows. */
    const f = setTimeout(() => inp.current?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  // place it under (or above) the button
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' });
  const place = () => {
    const r = p.anchor.getBoundingClientRect();
    const vh = window.visualViewport?.height ?? innerHeight; // excludes the phone keyboard
    const wid = Math.max(r.width, Math.min(260, innerWidth - 16));
    const left = Math.max(8, Math.min(r.left, innerWidth - wid - 8));
    const below = vh - r.bottom;
    setPos(below < 330 && r.top > below ? { width: wid, left, bottom: innerHeight - r.top + 4 } : { width: wid, left, top: r.bottom + 4 });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(place, [p.anchor]);

  // close on outside click, resize and page scroll
  useEffect(() => {
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !p.anchor.contains(t)) p.onClose();
    };
    /* scrolling moves the list with its box; only a width change (turning the phone) closes it.
       Height changes are the on-screen keyboard opening, which must not close the list. */
    const w0 = innerWidth;
    const scroll = (e: Event) => { if (!pop.current?.contains(e.target as Node)) place(); };
    const resize = () => { if (innerWidth !== w0) p.onClose(); else place(); };
    document.addEventListener('mousedown', down, true);
    document.addEventListener('touchstart', down, true);
    document.addEventListener('scroll', scroll, true);
    addEventListener('resize', resize);
    return () => {
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('touchstart', down, true);
      document.removeEventListener('scroll', scroll, true);
      removeEventListener('resize', resize);
    };
  });

  const more = () => {
    if (loading || shown >= list.length) return;
    setLoading(true);
    timer.current = window.setTimeout(() => { setLoading(false); setShown((n) => Math.min(n + PAGE, list.length)); }, 250);
  };
  const pick = (o?: Opt) => {
    if (!o) return;
    if (p.multi) { p.onChange(o.v); return; }
    p.onClose(true);
    if (o.v !== p.value) p.onChange(o.v);
  };
  const search = (v: string) => {
    setQ(v);
    clearTimeout(timer.current);
    setLoading(false);
    timer.current = window.setTimeout(() => { setQuery(v); setShown(PAGE); setHi(0); if (ul.current) ul.current.scrollTop = 0; }, 120);
  };
  useEffect(() => { ul.current?.querySelector('li.on')?.scrollIntoView({ block: 'nearest' }); }, [hi]);

  return createPortal(
    <div className="combo-pop" role="dialog" ref={pop} style={pos}>
      <div className="combo-q">
        <Icon n="search" />
        <input ref={inp} type="text" placeholder={`Search ${p.noun}…`} aria-label={`Search ${p.noun}`} autoComplete="off" value={q}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); p.onClose(true); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); if (hi < items.length - 1) setHi(hi + 1); else more(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); if (hi > 0) setHi(hi - 1); }
            else if (e.key === 'Enter') { e.preventDefault(); pick(items[hi]); }
            else if (e.key === 'Tab') { e.preventDefault(); p.onClose(true); }
          }} />
      </div>
      <ul className="combo-list" role="listbox" ref={ul}
        onScroll={(e) => { const u = e.currentTarget; if (u.scrollTop + u.clientHeight >= u.scrollHeight - 8) more(); }}>
        {items.map((o, i) => (
          <li key={o.v + i} role="option" aria-selected={p.multi ? p.multi.includes(o.v) : o.v === p.value} className={(i === hi ? 'on' : '') + (p.multi ? ' ms' : '')}
            onMouseDown={(e) => e.preventDefault()} onMouseMove={() => i !== hi && setHi(i)} onClick={() => pick(o)}>
            {p.multi ? <span className={'mbox' + (p.multi.includes(o.v) ? ' y' : '')} aria-hidden="true">{p.multi.includes(o.v) ? <Icon n="check" /> : null}</span> : null}{o.t}</li>
        ))}
        {loading ? <li className="info">Loading more…</li> : null}
        {!list.length ? <li className="info">No {p.noun} found.</li> : null}
      </ul>
      <div className="combo-foot">
        {p.multi ? <button type="button" className="sm" style={{ float: 'right', marginTop: -4 }} onClick={() => p.onClose(true)}>Done</button> : null}
        {p.multi ? `${p.multi.length} selected · ` : ''}{list.length ? `Showing ${Math.min(shown, list.length)} of ${list.length}${shown < list.length ? ' · scroll for more' : ''}` : ''}
      </div>
    </div>,
    host,
  );
}
