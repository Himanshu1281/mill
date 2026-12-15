import { useEffect, useState } from 'react';
import logo from './assets/zryth.webp';
import { useRoute } from './lib/router';
import { useStore } from './data/store';
import { alerts, pend } from './data/logic';
import { closeAllDialogs, DialogHost, Icon, toast, ToastHost } from './ui/kit';
import { resetData } from './pages/shared';
import Dashboard from './pages/Dashboard';
import { SaudaList, SaudaNew } from './pages/Sauda';
import { ScheduleList, ScheduleView } from './pages/Schedule';
import { DispatchList, DispatchView } from './pages/Dispatch';
import Approvals from './pages/Approvals';
import Products from './pages/Products';
import Parties from './pages/Parties';
import Brokers from './pages/Brokers';

const NAV: [string, [string, string][]][] = [
  ['Overview', [['dashboard', 'Booking dashboard']]],
  ['Sales', [['sauda', 'Sauda booking'], ['schedule', 'Loading schedule'], ['dispatch', 'Dispatch summary']]],
  ['Approvals', [['approvals', 'Approvals']]],
  ['Sales masters', [['products', 'Products & variants'], ['parties', 'Parties'], ['brokers', 'Brokers']]],
];
/** sub-pages light up their section in the menu */
const SECTION: Record<string, string> = { 'sauda-new': 'sauda', 'schedule-view': 'schedule', 'dispatch-view': 'dispatch' };

/* A menu item turns red (overdue / waiting) or amber (due soon) when it needs attention, like the reference. */
const navFlag = (k: string, al: ReturnType<typeof alerts>) => {
  const pre = ({ sauda: 'Sauda ', schedule: 'Schedule ', approvals: 'Approval ' } as Record<string, string>)[k];
  if (!pre) return '';
  const m = al.filter((x) => x[1].startsWith(pre));
  return m.some((x) => x[0] === 'w') ? 'red' : m.length ? 'amb' : '';
};

function useTheme() {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const read = () => { try { return localStorage.getItem('mill-theme'); } catch { return null; } };
  const [saved, setSaved] = useState<string | null>(read);
  const [sys, setSys] = useState(mq.matches);
  useEffect(() => {
    const f = () => setSys(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  });
  const dark = saved ? saved === 'dark' : sys;
  useEffect(() => {
    const r = document.documentElement;
    if (saved) r.dataset.theme = saved; else delete r.dataset.theme;
    r.classList.toggle('isdark', dark);
  }, [saved, dark]);
  const toggle = () => {
    const n = dark ? 'light' : 'dark';
    try { localStorage.setItem('mill-theme', n); } catch { /* private mode */ }
    setSaved(n);
  };
  return { dark, toggle };
}

function Page({ k, arg }: { k: string; arg: string }) {
  switch (k) {
    case 'sauda': return <SaudaList />;
    case 'sauda-new': return <SaudaNew type={arg} />;
    case 'schedule': return <ScheduleList />;
    case 'schedule-view': return <ScheduleView id={arg} />;
    case 'dispatch': return <DispatchList />;
    case 'dispatch-view': return <DispatchView id={arg} />;
    case 'approvals': return <Approvals />;
    case 'products': return <Products />;
    case 'parties': return <Parties />;
    case 'brokers': return <Brokers />;
    default: return <Dashboard />;
  }
}

export default function App() {
  useStore();
  const [k, arg] = useRoute();
  const [menu, setMenu] = useState(false);
  const { dark, toggle } = useTheme();
  const cur = SECTION[k] || k;
  const pc = pend(), al = alerts();

  // a new page: close dialogs and the menu, back to the top
  useEffect(() => { closeAllDialogs(); setMenu(false); scrollTo(0, 0); }, [k, arg]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, []);

  return (
    <div className={'app' + (menu ? ' menu-open' : '')}>
      <aside id="side" aria-label="Main menu">
        <div className="brand">
          <a className="zbrand" href="https://zryth.com" target="_blank" rel="noopener" title="Zryth website (opens in a new tab)"><img src={logo} alt="Zryth" /></a>
          Mill Sales
          <button className="plain sm side-x" aria-label="Close menu" onClick={() => setMenu(false)}><Icon n="x" /></button>
        </div>
        <nav className="navscroll" aria-label="Main">
          {NAV.map(([g, ls]) => (
            <div className="sec" key={g}>
              <h3 className="grp">{g}</h3>
              <ul>
                {ls.map(([key, l]) => (
                  <li key={key}>
                    <a href={'#' + key} className={[key === cur ? 'on' : '', navFlag(key, al)].join(' ').trim()} aria-current={key === cur ? 'page' : undefined}
                      onClick={() => setMenu(false)}>
                      <Icon n={key} />{l}{key === 'approvals' && pc ? <span className="pill">{pc}</span> : null}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="sec">
            <h3 className="grp">Prototype</h3>
            <ul><li><a href="#" id="reset" onClick={(e) => { e.preventDefault(); resetData(); setMenu(false); toast('Sample data restored'); }}><Icon n="reset" />Reset sample data</a></li></ul>
          </div>
        </nav>
      </aside>
      <div className="scrim" onClick={() => setMenu(false)} aria-hidden="true" />
      <div className="col">
        <header className="top">
          <div className="row">
            <button className="ghost sm menubtn" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}><Icon n="menu" /></button>
            <a className="logo" href="#dashboard"><Icon n="package" />Mill Software</a>
          </div>
          <div className="row">
            <span className="note">Prototype · sample data · resets on refresh</span>
            <button className="ghost sm themebtn" type="button" aria-pressed={dark} title={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggle}>
              <Icon n={dark ? 'sun' : 'moon'} /><span className="themelab">{dark ? 'Light mode' : 'Dark mode'}</span>
            </button>
          </div>
        </header>
        <main>
          <Page k={k} arg={arg} />
          <p className="byline">Mill sales prototype · built by <img src={logo} alt="Zryth" /></p>
        </main>
      </div>
      <DialogHost />
      <ToastHost />
    </div>
  );
}
