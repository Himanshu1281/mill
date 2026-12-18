import { useEffect, useState, type FormEvent } from 'react';
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import App from './App';
import logo from './assets/zryth.webp';
import { auth, configured } from './lib/firebase';
import { seedSample } from './data/logic';
import { seed } from './data/seed';
import { commit, empty, replaceState } from './data/store';
import { loadState, signedOut, startWith, unsaved } from './data/sync';
import { closeAllDialogs, DialogHost, toast, ToastHost } from './ui/kit';

type Phase = 'boot' | 'out' | 'loading' | 'empty' | 'ready' | { error: string };

/** Sign out, after a warning if something has not reached the server yet. */
export async function logOut() {
  if (unsaved() && !confirm('Some changes have not been saved yet. Sign out anyway?')) return;
  closeAllDialogs();
  signedOut();
  replaceState(empty());
  await signOut(auth);
}

/** Sign-in, then the data, then the app. */
export default function Root() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>('boot');

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u)), []);
  useEffect(() => {
    if (user === undefined) return;
    if (!user) { setPhase('out'); return; }
    setPhase('loading');
    loadState()
      .then((r) => setPhase(r.empty ? 'empty' : 'ready'))
      .catch((e: Error) => setPhase({ error: e.message }));
  }, [user]);

  if (!configured) return <Shell><h3>Firebase is not set up</h3><p className="note">Set the VITE_FIREBASE_* values (see app/.env.example) and build again.</p></Shell>;
  if (phase === 'ready') return <App />;
  if (phase === 'out') return <Login />;
  if (phase === 'empty') return <FirstRun onDone={() => setPhase('ready')} />;
  if (typeof phase === 'object') return (
    <Shell>
      <h3>Could not load the data</h3>
      <p className="note">{phase.error}</p>
      <div className="row"><button onClick={() => location.reload()}>Try again</button><button className="ghost" onClick={logOut}>Sign out</button></div>
    </Shell>
  );
  return <Shell><p className="note">Loading…</p></Shell>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="gate">
      <div className="card">
        <div className="gate-brand"><img src={logo} alt="Zryth" /> Mill Sales</div>
        {children}
      </div>
      <DialogHost />
      <ToastHost />
    </div>
  );
}

const authError = (code: string) => ({
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/invalid-email': 'That is not a valid email address.',
  'auth/user-disabled': 'This login has been turned off. Ask the admin.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, or reset the password.',
  'auth/network-request-failed': 'No internet connection.',
} as Record<string, string>)[code] || 'Could not sign in (' + code + ').';

function Login() {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await signInWithEmailAndPassword(auth, email.trim(), pw); } catch (x) { setErr(authError((x as { code: string }).code)); setBusy(false); }
  };
  const reset = async () => {
    if (!email.trim()) { setErr('Type your email first, then press Forgot password.'); return; }
    try { await sendPasswordResetEmail(auth, email.trim()); toast('A password reset link has been sent to ' + email.trim()); } catch (x) { setErr(authError((x as { code: string }).code)); }
  };
  return (
    <Shell>
      <h3>Sign in</h3>
      <form className="gate-form" onSubmit={submit}>
        <label>Email<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err ? <p className="gate-err" role="alert">{err}</p> : null}
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="ghost sm" onClick={reset}>Forgot password?</button>
      </form>
      <p className="note">Logins are made by the admin in Firebase. There is no sign-up.</p>
    </Shell>
  );
}

/** A new, empty database: start with the sample data (for a demo) or with nothing. */
function FirstRun({ onDone }: { onDone: () => void }) {
  const start = (sample: boolean) => {
    if (sample) {
      startWith(seed());
      seedSample();
      commit();
    } else startWith({ ...empty(), cats: ['Services'] });
    onDone();
  };
  return (
    <Shell>
      <h3>The database is empty</h3>
      <p className="note">This is the first sign-in. Start with the sample masters, saudas and dispatch (good for a demo), or with nothing and enter the real masters.</p>
      <div className="row">
        <button onClick={() => start(true)}>Start with sample data</button>
        <button className="ghost" onClick={() => start(false)}>Start empty</button>
      </div>
      <div className="row" style={{ marginTop: 12 }}><button className="ghost sm" onClick={logOut}>Sign out</button></div>
    </Shell>
  );
}
