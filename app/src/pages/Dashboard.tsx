import { S, useStore } from '../data/store';
import { alerts, bal, pend, SAUDA_NOTE } from '../data/logic';
import { f0, today } from '../lib/format';
import { Icon, PageHead } from '../ui/kit';
import { SaudaHead, SaudaRow } from './Sauda';
import { saudaDialog } from './saudaForm';
import { can } from '../lib/router';
import { Pager, usePages } from '../ui/ListPage';

export default function Dashboard() {
  useStore();
  const open = S.saudas.filter((s) => s.status === 'Open' && bal(s).u > 0);
  const balT = open.reduce((a, s) => a + Math.max(0, bal(s).t), 0);
  const al = alerts();
  const alP = usePages(al, 5);
  const sdP = usePages(S.saudas, 10);
  return (
    <>
      <PageHead title="Booking dashboard" lead="Balance to lift, today's loading and approvals.">
        {can('sauda-new') ? <button onClick={() => saudaDialog(null)}><Icon n="plus" />Create New Sauda</button> : null}
      </PageHead>
      <div className="kpis">
        <div className="hi"><b>{f0(balT)} t</b>Balance to lift on {open.length} open saudas</div>
        <div><b>{S.schedules.filter((l) => l.date === today() && l.status !== 'Dispatched').length}</b>Loadings today</div>
        <div><b>{S.dispatches.filter((d) => d.state !== 'Cancelled').length}</b>Dispatches</div>
        <div><b>{pend()}</b>Pending approvals</div>
      </div>
      <div className="card">
        <h3>Alerts</h3>
        <div style={{ marginTop: 10 }}>
          {al.length ? alP.slice.map(([c, t], i) => <div key={alP.from + i} className={'alert ' + c}>{t}</div>) : <p className="note">No alerts right now.</p>}
        </div>
        <Pager p={alP} what="alerts" />
      </div>
      <div className="card">
        <div className="hd"><div><h3>Saudas (in tons)</h3><span className="note">{S.saudas.length} total saudas</span></div></div>
        <div className="scroll">
          <table className="stack sticky1">
            <thead><SaudaHead short /></thead>
            <tbody>{S.saudas.length ? sdP.slice.map((s) => <SaudaRow key={s.id} s={s} short />) : <tr><td colSpan={14} className="note">No saudas yet.</td></tr>}</tbody>
          </table>
        </div>
        <Pager p={sdP} what="saudas" />
        <p className="note">{SAUDA_NOTE}</p>
      </div>
    </>
  );
}
