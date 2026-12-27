import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../data/sync';
import { useMe } from '../data/me';
import { clearAllData, loadTestData } from '../data/testData';
import { dt } from '../lib/format';
import { confirmDialog, Icon, openDialog, PageHead, Tag, toast } from '../ui/kit';
import { ListPage, Paged, type Item } from '../ui/ListPage';
import { EMAIL_RE, LOGIN_RE, ACTS, MODULES, PW_MIN, roleNameErr, type Act, type RoleInfo, type Member, type Module, type Perms, type NewUser, type Role, type UserPatch } from '../../shared/roles';

/* Users (admin only): make logins with a role and a starting password, change the role or password,
   turn a login off, or delete it. Everything goes through the API, which checks that the caller is an admin. */

let users: Member[] = [];
let roles: RoleInfo[] = [];
const roleOf = (id: string) => roles.find((r) => r.id === id);
const roleName = (id: string) => roleOf(id)?.name || '—';
let loaded = false;
const subs = new Set<() => void>();
const ping = () => subs.forEach((f) => f());
async function reload() {
  [users, roles] = await Promise.all([api<Member[]>('users'), api<RoleInfo[]>('roles')]);
  loaded = true;
  ping();
}

/** a role in a line: the parts it works in, and those it only sees */
const sums = (p: Perms) => {
  const w = MODULES.filter((m) => p[m.k].some((a) => a !== 'view')).map((m) => m.label), v = MODULES.filter((m) => p[m.k].length === 1 && p[m.k][0] === 'view').map((m) => m.label);
  return [w.length ? `Works in ${w.join(', ')}` : '', v.length ? `Only sees ${v.join(', ')}` : ''].filter(Boolean).join('. ') || 'Nothing ticked yet';
};
const ACT_LABEL: Record<Act, string> = { create: 'Create', edit: 'Edit', delete: 'Delete', view: 'View' };
/* What a role may do: a tick table, a line a module, like Tally's. Create, Edit or Delete always brings View. */
function RoleForm({ role, close }: { role: RoleInfo | null; close: () => void }) {
  const NONE = Object.fromEntries(MODULES.map((m) => [m.k, []])) as unknown as Perms;
  const [p, setP] = useState<Perms>(role?.perms || NONE);
  const [name, setName] = useState(role?.name || '');
  const own = !role || role.custom;
  const [busy, setBusy] = useState(false);
  const has = (m: Module, a: Act) => p[m].includes(a);
  const acts = (m: Module) => MODULES.find((x) => x.k === m)!.acts as readonly Act[];
  const put = (ms: readonly Module[], a: Act, on: boolean) => setP((x) => {
    const n = { ...x };
    for (const m of ms) if (acts(m).includes(a)) n[m] = on ? ACTS.filter((y) => y === a || y === 'view' || n[m].includes(y)) : a === 'view' ? [] : n[m].filter((y) => y !== a);
    return n;
  });
  const keys = MODULES.map((m) => m.k);
  const allOn = (a: Act) => keys.filter((m) => acts(m).includes(a)).every((m) => has(m, a));
  const save = async () => {
    const nm = name.trim().replace(/\s+/g, ' '), bad = own ? roleNameErr(nm, role?.id, roles) : '';
    if (bad) return toast(bad, 'err');
    if (!MODULES.some((m) => p[m.k].length)) return toast('Tick at least one thing this role can do', 'err');
    setBusy(true);
    try {
      roles = await api<RoleInfo[]>('roles', { method: 'POST', body: JSON.stringify({ role: role?.id, ...(own ? { name: nm } : {}), perms: p }) });
      ping(); close(); toast(role ? `${nm} permissions saved. Those signed in get them within a minute.` : `Role ${nm} created. Choose it for a user with Create New User or Edit.`, 'ok');
    } catch (x) { toast((x as Error).message, 'err'); setBusy(false); }
  };
  return (
    <>
      <div className="dlg-body">
      {own ? <div className="fgrid" style={{ marginBottom: 14 }}>
        <label className="span2">Role name *<input value={name} maxLength={30} placeholder="e.g. Gate keeper" onChange={(e) => setName(e.target.value)} autoFocus /></label>
      </div> : null}
      <div className="scroll">
        <table className="permtab">
          <thead><tr><th>Module</th>{ACTS.map((a) => <th key={a} className="c"><label className="permall">{ACT_LABEL[a]}<input type="checkbox" aria-label={`${ACT_LABEL[a]} in every module`} checked={allOn(a)} onChange={(e) => put(keys, a, e.target.checked)} /></label></th>)}</tr></thead>
          <tbody>{MODULES.map((m) => (
            <tr key={m.k}><td>{m.label}{'note' in m ? <div className="note">{m.note}</div> : null}</td>
              {ACTS.map((a) => <td key={a} className="c">{(m.acts as readonly Act[]).includes(a) ? <input type="checkbox" aria-label={`${m.label}: ${ACT_LABEL[a]}`} checked={has(m.k, a)} onChange={(e) => put([m.k], a, e.target.checked)} /> : <span className="note">—</span>}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
      <p className="note" style={{ marginBottom: 0 }}>Users and Tally settings can be opened only by the Admin.</p></div>
      <div className="dlg-foot"><button className="ghost" onClick={close}>Cancel</button><button disabled={busy} onClick={save}>{busy ? 'Saving…' : role ? 'Save permissions' : 'Create Role'}</button></div>
    </>
  );
}
const roleDialog = (r: RoleInfo | null) => openDialog({ title: r ? `${r.name}: permissions` : 'Create New Role', desc: 'Tick what this role can do in each part.', size: 'md', body: (close) => <RoleForm role={r} close={close} /> });

function UserForm({ u, close }: { u: Member | null; close: () => void }) {
  const [name, setName] = useState(u?.name || '');
  const [login, setLogin] = useState('');
  const [role, setRole] = useState<Role | ''>(u?.role || roles.find((r) => r.id !== 'admin' && !r.off)?.id || '');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const l = login.trim().toLowerCase();
    if (!name.trim()) return setErr('Enter the name');
    if (!u && !LOGIN_RE.test(l) && !EMAIL_RE.test(l)) return setErr('The login ID can have small letters, numbers, dot, dash or underscore (3 to 30 characters), or be an email');
    if ((!u || pw) && pw.length < PW_MIN) return setErr(`The password needs at least ${PW_MIN} characters`);
    if ((!u || pw) && pw !== pw2) return setErr("The two passwords don't match");
    if (!role) return setErr('Choose a role');
    setBusy(true); setErr('');
    try {
      if (u) {
        const patch: UserPatch = { email: u.email };
        if (name.trim() !== u.name) patch.name = name.trim();
        if (role !== u.role) patch.role = role;
        if (pw) patch.password = pw;
        await api<Member>('users/update', { method: 'POST', body: JSON.stringify(patch) });
      } else {
        const b: NewUser = { login: l, name: name.trim(), role, password: pw };
        await api<Member>('users', { method: 'POST', body: JSON.stringify(b) });
      }
      await reload();
      close();
      toast(u ? `${name.trim()} updated${pw ? ', new password set' : ''}` : `User ${l} created as ${roleName(role)}. Give them the login ID and password.`);
    } catch (x) {
      setErr((x as Error).message);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save}>
      <div className="dlg-body"><div className="fgrid">
        <label className="span2">Name *<input value={name} placeholder="e.g. Rahul Sharma" onChange={(e) => setName(e.target.value)} autoFocus /></label>
        {u ? <label className="span2">Login ID<input readOnly className="ro" value={u.login} /></label>
          : <label className="span2">Login ID *<input value={login} placeholder="e.g. rahul" autoCapitalize="none" spellCheck={false} autoComplete="off" onChange={(e) => setLogin(e.target.value)} />
            <span className="note">They type this to sign in. Small letters and numbers, or an email.</span></label>}
        <label className="span2">Role *
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>{role && roleOf(role) ? null : <option value={role}>Choose a role</option>}{roles.filter((r) => !r.off || r.id === u?.role).map((r) => <option key={r.id} value={r.id}>{r.name}{r.off ? ' (turned off)' : ''}</option>)}</select>
          <span className="note">{role === 'admin' ? 'Everything, and makes users' : roleOf(role) ? sums(roleOf(role)!.perms) : ''}</span></label>
        <label>{u ? 'New password' : 'Password *'}<input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} placeholder={u ? 'Leave blank to keep' : `At least ${PW_MIN} characters`} onChange={(e) => setPw(e.target.value)} /></label>
        <label>{u ? 'New password again' : 'Password again *'}<input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
        <label className="span2 chk"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>
      </div>
      {err ? <p className="gate-err" role="alert">{err}</p> : null}</div>
      <div className="dlg-foot">
        <button type="button" className="ghost" onClick={close}>Cancel</button>
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : u ? 'Update User' : 'Create User'}</button>
      </div>
    </form>
  );
}
const userDialog = (u: Member | null) => openDialog({
  title: u ? `Edit ${u.name}` : 'Create New User', size: 'md',
  desc: u ? 'Change the name, the role, or set a new password.' : 'A login for one person, with a role and a starting password.',
  body: (close) => <UserForm u={u} close={close} />,
});
const act = async (path: string, body: object, ok: string) => {
  try { await api(path, { method: 'POST', body: JSON.stringify(body) }); await reload(); toast(ok, 'ok'); } catch (x) { toast((x as Error).message, 'err'); }
};

export default function Users() {
  const me = useMe();
  const [, force] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    reload().catch((x: Error) => setErr(x.message));
    return () => { subs.delete(f); };
  }, []);
  const items: Item[] = users.map((u) => {
    const self = u.email === me?.email;
    return {
      key: u.email, f: { role: u.role }, text: [u.name, u.login, roleName(u.role)].join(' '),
      node: (
        <tr>
          <td><b>{u.name}</b>{self ? <span className="note"> (you)</span> : null}</td><td>{u.login}</td><td>{roleName(u.role)}</td>
          <td>{u.disabled ? <Tag t="Turned off" c="w" /> : roleOf(u.role)?.off ? <Tag t="Role turned off" c="w" /> : <Tag t="Active" c="o" />}</td>
          <td>{u.at ? dt(u.at.slice(0, 10)) : <span className="note">—</span>}</td>
          <td className="r"><div className="row">
            <button className="sm ghost" onClick={() => userDialog(u)}><Icon n="pencil" />Edit</button>
            {self ? null : <button className="sm ghost" onClick={() => u.disabled
              ? act('users/update', { email: u.email, disabled: false }, `${u.name} can sign in again`)
              : confirmDialog({ title: 'Turn off login', text: `${u.name} won't be able to sign in until you turn it back on.`, onOk: () => act('users/update', { email: u.email, disabled: true }, `${u.name}'s login turned off`) })}>
              <Icon n="lock" />{u.disabled ? 'Turn on' : 'Turn off'}</button>}
            {self ? null : <button className="sm danger" aria-label={`Delete ${u.name}`} onClick={() => confirmDialog({
              title: 'Delete user', text: `Delete the login ${u.login} (${u.name})? They won't be able to sign in. Their saudas and dispatches stay. This cannot be undone.`,
              onOk: () => act('users/remove', { email: u.email }, `${u.name} deleted`),
            })}><Icon n="trash" />Delete</button>}
          </div></td>
        </tr>
      ),
    };
  });
  return (
    <>
      <PageHead title="Users" lead="Logins, roles and passwords.">
        <button onClick={() => userDialog(null)}><Icon n="plus" />Create New User</button>
      </PageHead>
      {err ? <div className="alert">{err}</div> : null}
      <ListPage k="users" ph="Search by name, login or role…" title="Users" what="users" ncol={6} empty={loaded ? 'No users yet.' : 'Loading…'} items={items}
        head={<tr><th>Name</th><th>Login ID</th><th>Role</th><th>Status</th><th>Created</th><th className="r">Actions</th></tr>}
        filters={[{ k: 'role', label: 'Role', all: 'All roles', opts: roles.map((r) => [r.id, r.name]) }]} />
      <div className="card">
        <div className="hd"><h3 className="ih" style={{ margin: 0 }}><Icon n="user" />What each role can do</h3>
          <button disabled={!loaded} onClick={() => roleDialog(null)}><Icon n="plus" />Create New Role</button></div>
        <Paged list={roles} what="roles">{(sl) => <table className="stack"><thead><tr><th>Role</th><th>Permissions</th><th className="n">Users</th><th className="r">Actions</th></tr></thead>
          <tbody>{!loaded ? <tr><td colSpan={4} className="note">Loading…</td></tr> : sl.map((r) => {
            const n = users.filter((u) => u.role === r.id).length;
            return (
              <tr key={r.id}><td className="nw"><b>{r.name}</b>{r.off ? <> <Tag t="Turned off" c="w" /></> : null}</td><td className="wrap">{r.id === 'admin' ? 'Everything, always, and makes users' : sums(r.perms)}</td><td className="n">{n}</td>
                <td className="r">{r.id === 'admin' ? <span className="note">Always everything</span> : <div className="row">
                  <button className="sm ghost" onClick={() => roleDialog(r)}><Icon n="pencil" />Edit</button>
                  <button className="sm ghost" onClick={() => r.off
                    ? act('roles/off', { role: r.id, off: false }, `Role ${r.name} turned on`)
                    : confirmDialog({ title: 'Turn off role', ok: 'Turn off', text: `Turn off the role ${r.name}? ${n ? `Its ${n} user${n > 1 ? 's' : ''} won't be able to use the software` : 'It can\'t be given to users'} until you turn it back on.`,
                      onOk: () => act('roles/off', { role: r.id, off: true }, `Role ${r.name} turned off`) })}><Icon n="lock" />{r.off ? 'Turn on' : 'Turn off'}</button>
                  <button className="sm danger" aria-label={`Delete role ${r.name}`} onClick={() => n ? toast(`${n} user${n > 1 ? 's have' : ' has'} the role ${r.name}. Give them another role first.`, 'err')
                    : confirmDialog({ title: 'Delete role', text: `Delete the role ${r.name}? This cannot be undone.`, onOk: () => act('roles/remove', { role: r.id }, `Role ${r.name} deleted`) })}><Icon n="trash" />Delete</button>
                </div>}</td></tr>
            );
          })}</tbody></table>}</Paged>
      </div>
      <div className="card">
        <h3 className="ih"><Icon n="history" />Test data</h3>
        <p className="note" style={{ marginTop: 0 }}>For trying the software: a month of saudas, loading schedules, dispatches (final and draft) and service bills, with the sample products and parties.
          Both buttons replace <b>all</b> the data for everyone; the logins above stay. Before going live, clear it and enter the real masters.</p>
        <div className="row">
          <button className="ghost" onClick={() => confirmDialog({
            title: 'Load test data', ok: 'Load test data',
            text: 'Replace all saudas, schedules, dispatches, service bills, products and parties with test data? Everyone using the software will see it. This cannot be undone.',
            onOk: () => { const n = loadTestData(); toast(`Test data loaded: ${n.saudas} saudas, ${n.schedules} schedules, ${n.dispatches} dispatches`); },
          })}><Icon n="download" />Load test data</button>
          <button className="danger" onClick={() => confirmDialog({
            title: 'Clear all data', match: 'CLEAR', ok: 'Clear all data',
            text: 'Delete all saudas, schedules, dispatches, service bills, products, parties and brokers for everyone? The logins stay. This cannot be undone.',
            onOk: () => { clearAllData(); toast('All data cleared'); },
          })}><Icon n="trash" />Clear all data</button>
        </div>
      </div>
    </>
  );
}
