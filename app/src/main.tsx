import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { saveDispatch, sampleDraft } from './data/logic';
import { commit } from './data/store';
import './styles.css';

/* The client's sample truck starts out dispatched, so the dispatch list and sheet have something to show. */
saveDispatch(sampleDraft());
commit();

/* On phones, tables turn into label / value cards: each cell gets its column name to show beside the value. */
new MutationObserver(() => {
  for (const c of document.querySelectorAll<HTMLTableCellElement>('.stack td:not([data-l])')) {
    let i = 0, p: Element | null = c;
    while ((p = p.previousElementSibling)) i += (p as HTMLTableCellElement).colSpan;
    c.dataset.l = c.closest('table')?.rows[0]?.cells[i]?.textContent || '';
  }
}).observe(document, { childList: true, subtree: true });

/* Number boxes in tables select their value on focus, so typing replaces it. */
document.addEventListener('focusin', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.matches?.('td input[type=number]')) setTimeout(() => { try { t.select(); } catch { /* ignore */ } }, 0);
});

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
