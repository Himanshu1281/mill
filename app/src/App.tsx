import { useEffect, useState } from 'react';
import logo from './assets/zryth.webp';
import { can, useRoute } from './lib/router';
import { useStore } from './data/store';
import { alerts, pend } from './data/logic';
import { closeAllDialogs, DialogHost, Icon, ToastHost } from './ui/kit';
import { auth } from './lib/firebase';
import { useSaveStatus } from './data/sync';
import { logOut } from './Root';
import Dashboard from './pages/Dashboard';
import { SaudaList, SaudaNew } from './pages/Sauda';
import { ScheduleList, ScheduleNew, ScheduleView } from './pages/Schedule';
import { DispatchList, DispatchNew, DispatchView } from './pages/Dispatch';
import Approvals from './pages/Approvals';
import Products from './pages/Products';
import Parties, { PartyNew } from './pages/Parties';
import Companies from './pages/Companies';
import DayCharts from './pages/DayCharts';
import { BillView, Bills } from './pages/Billing';
import Brokers from './pages/Brokers';
import { ServiceBills, ServiceNew, ServiceView } from './pages/Services';
import ServiceMaster from './pages/ServiceMaster';
import RateCard from './pages/RateCard';
import CategoryMaster from './pages/CategoryMaster';
import Users from './pages/Users';
import Tally from './pages/Tally';
import { useMe } from './data/me';
import { canOpen } from '../shared/roles';

const NAV: [string, [string, string][]][] = [
  ['Overview', [['dashboard', 'Booking dashboard'], ['charts', 'Day charts']]],
  ['Sales', [['rates', 'Rate card'], ['sauda', 'Sauda booking'], ['schedule', 'Loading schedule'], ['dispatch', 'Dispatch summary'], ['services', 'Service summary'], ['bills', 'Billing']]],
  ['Approvals', [['approvals', 'Approvals']]],
  ['Sales masters', [['products', 'Products & variants'], ['category-master', 'Category master'], ['service-master', 'Service master'], ['parties', 'Parties'], ['companies', 'Company master'], ['brokers', 'Brokers']]],
  ['Admin', [['users', 'Users'], ['tally', 'Tally settings']]],
];
/** sub-pages light up their section in the menu */
const SECTION: Record<string, string> = { 'sauda-new': 'sauda', 'schedule-view': 'schedule', 'schedule-new': 'schedule', 'dispatch-view': 'dispatch', 'dispatch-new': 'dispatch', 'service-new': 'services', 'service-edit': 'services', 'service-view': 'services', 'bill-view': 'bills' };

/* A menu item turns red (overdue / waiting) or amber (due soon) when it needs attention, like the reference. */
const navFlag = (k: string, al: ReturnType<typeof alerts>) => {
  const pre = ({ sauda: 'Sauda ', schedule: 'Schedule ', approvals: 'Approval ' } as Record<string, string>)[k];
  if (!pre) return '';
  const m = al.filter((x) => x[1].startsWith(pre));
  return m.some((x) => x[0] === 'w') ? 'red' : m.length ? 'amb' : '';
};

function Page({ k, arg }: { k: string; arg: string }) {
  switch (k) {
    case 'sauda': return <SaudaList />;
    case 'sauda-new': return <SaudaNew type={arg} />;
    case 'schedule': return <ScheduleList />;
    case 'schedule-view': return <ScheduleView id={arg} />;
    case 'schedule-new': return <ScheduleNew />;
    case 'dispatch': return <DispatchList />;
    case 'services': return <ServiceBills />;
    case 'service-master': return <ServiceMaster />;
    case 'rates': return <RateCard />;
    case 'category-master': return <CategoryMaster />;
    case 'service-new': return <ServiceNew />;
    case 'service-edit': return <ServiceNew id={arg} />;
    case 'service-view': return <ServiceView id={arg} />;
    case 'bills': return <Bills />;
    case 'bill-view': return <BillView id={arg} />;
    case 'companies': return <Companies />;
    case 'charts': return <DayCharts />;
    case 'dispatch-view': return <DispatchView id={arg} />;
    case 'dispatch-new': return <DispatchNew arg={arg} />;
    case 'approvals': return <Approvals />;
    case 'products': return <Products />;
    case 'parties': return <Parties />;
    case 'party-new': return <PartyNew />;
    case 'brokers': return <Brokers />;
    case 'users': return <Users />;
    case 'tally': return <Tally />;
    default: return <Dashboard />;
  }
}

/** whether the last change has reached the server */
function SaveBadge() {
  const st = useSaveStatus();
  const [t, c] = st === 'saving' ? ['Saving…', 'a'] : st === 'error' ? ['Not saved · retrying', 'w'] : ['All changes saved', 'o'];
  return <span className={'note save-' + c} role="status">{t}</span>;
}

/* a page the signed-in role may not open */
function NoAccess({ role }: { role: string }) {
  /* the first page this login can open */
  const first = NAV.flatMap(([, ls]) => ls).find(([key]) => can(key));
  return (
    <div className="card">
      <h3 className="ih"><Icon n="lock" />No access</h3>
      <p className="note">Your role ({role}) can't open this page. Ask the admin if you need it.</p>
      {first ? <button onClick={() => { location.hash = '#' + first[0]; }}>Go to {first[1]}</button> : null}
    </div>
  );
}

export default function App() {
  useStore();
  const me = useMe();
  const role = me?.role;
  const [k, arg] = useRoute();
  const [menu, setMenu] = useState(false);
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
          {NAV.map(([g, all]) => [g, all.filter(([key]) => canOpen(me, key))] as const).filter(([, ls]) => ls.length).map(([g, ls]) => (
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
            <h3 className="grp">Signed in</h3>
            <ul><li><a href="#" id="signout" title={auth.currentUser?.email || ''} onClick={(e) => { e.preventDefault(); setMenu(false); logOut(); }}><Icon n="user" />Sign out <span className="note">{me ? `${me.name} · ${me.roleName || me.role}` : auth.currentUser?.email}</span></a></li></ul>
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
            <SaveBadge />
          </div>
        </header>
        <main>
          {canOpen(me, k || 'dashboard') ? <Page k={k} arg={arg} /> : <NoAccess role={role ? me!.roleName || role : '—'} />}
          <p className="byline">Mill sales · built by <img src={logo} alt="Zryth" /></p>
        </main>
      </div>
      <DialogHost />
      <ToastHost />
    </div>
  );
}
