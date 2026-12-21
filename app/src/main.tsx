import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Root from './Root';
import './styles.css';

/* On phones, tables turn into label / value cards: each cell gets its column name to show beside the value. */
new MutationObserver(() => {
  for (const c of document.querySelectorAll<HTMLTableCellElement>('.stack td:not([data-l])')) {
    let i = 0, p: Element | null = c;
    while ((p = p.previousElementSibling)) i += (p as HTMLTableCellElement).colSpan;
    c.dataset.l = c.closest('table')?.rows[0]?.cells[i]?.textContent || '';
  }
}).observe(document, { childList: true, subtree: true });

/* Long names in tables (party, broker, item…) wrap onto more lines instead of stretching the table: a text cell
   of more than ~22 characters with a space in it gets .nm. Numbers, dates, codes and action cells stay on one line. */
let nmQueued = false;
const markNames = () => {
  nmQueued = false;
  for (const td of document.querySelectorAll<HTMLTableCellElement>('td')) {
    if (td.matches('.n,.r,.wrap') || td.querySelector('button,input,select,textarea')) continue;
    const t = (td.textContent || '').trim();
    const long = t.length > 22 && /\s/.test(t);
    if (long !== td.classList.contains('nm')) td.classList.toggle('nm', long);
  }
};
new MutationObserver(() => { if (!nmQueued) { nmQueued = true; requestAnimationFrame(markNames); } })
  .observe(document, { childList: true, subtree: true, characterData: true });

/* Number boxes in tables select their value on focus, so typing replaces it. */
document.addEventListener('focusin', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.matches?.('td input[type=number]')) setTimeout(() => { try { t.select(); } catch { /* ignore */ } }, 0);
});

/* The mouse wheel over a focused number box (quantity, weight, rate…) would change its value: take the focus off
   instead, so the wheel only scrolls the page and the typed number stays as it is. */
document.addEventListener('wheel', (e) => {
  const t = e.target as HTMLInputElement;
  if (t instanceof HTMLInputElement && t.type === 'number' && document.activeElement === t) t.blur();
}, { capture: true, passive: true });

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
