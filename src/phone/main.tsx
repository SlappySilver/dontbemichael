import '@/design/global.css';
import './phone.css';
import { StrictMode, useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { setAppTheme } from '@/design/theme';
import { PhoneLink, hasRelayKey } from './api';
import { Questions } from './Questions';
import { Settings, alertsBridge } from './Settings';
import { W } from './words';
import logo from '@brandkit/app-icon/icon-256.png?url'; // inside the page: the app lets the page fetch nothing

// The phone follows the phone's own light or dark setting.
const dark = matchMedia('(prefers-color-scheme: dark)');
const follow = () => setAppTheme(dark.matches ? 'dark' : 'light');
follow();
dark.addEventListener('change', follow);

const link = new PhoneLink();
/** Inside the Android app: it offers to scan again when this phone is not paired (any more). */
const app = (window as unknown as { DbmApp?: { unpaired: (why: string) => void } }).DbmApp;

function App() {
  const l = useSyncExternalStore((f) => link.subscribe(f), () => link.get());
  const [settings, setSettings] = useState(() => history.state?.settings === true);
  // The phone's back button leaves Settings first, and only then the app.
  useEffect(() => {
    const back = (e: PopStateEvent): void => setSettings((e.state as { settings?: boolean } | null)?.settings === true);
    addEventListener('popstate', back);
    // A tap on a notification asks for the questions.
    (window as unknown as { dbmOpen?: (p: string) => void }).dbmOpen = () => { if (history.state?.settings) history.back(); };
    return () => removeEventListener('popstate', back);
  }, []);
  // The app stays quiet about a question while the questions are on screen.
  useEffect(() => { try { alertsBridge()?.seeing?.(settings ? 'office' : 'questions'); } catch { /* an older app */ } }, [settings]);
  const [ready, setReady] = useState(false);
  useEffect(() => { void link.start().then(() => setReady(true)); }, []);
  // Only once the start is over: before it, the page is briefly 'unpaired' while the code is being traded.
  useEffect(() => { if (app && ready && (l.kind === 'unpaired' || l.kind === 'pairFailed' || l.kind === 'gone')) app.unpaired(l.kind); }, [l.kind, ready]);

  if (l.kind !== 'on') {
    return (
      <main className="pv-center">
        <img className="pv-logo" src={logo} alt="" width="89" height="89" />
        <h1>{l.kind === 'pairing' ? W.pairing : W.notPaired.title}</h1>
        {l.kind === 'pairFailed' && <p className="pv-bad" role="alert">{W.pairFailed}</p>}
        {l.kind === 'gone' && <p className="pv-bad" role="alert">{W.gone}</p>}
        {l.kind !== 'pairing' && <ol>{W.notPaired.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      </main>
    );
  }
  const n = l.snap?.questions.length ?? 0;
  return (
    <div className="pv-app">
      <header className="pv-top">
        <h1>{settings ? W.settings : W.title}{!settings && n > 0 && <b className="pv-badge">{n}</b>}</h1>
        {!settings && (
          <button className="pv-gear" onClick={() => { history.pushState({ settings: true }, ''); setSettings(true); }} aria-label={W.settings}>
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="3" /><circle cx="8" cy="17" r="3" /></svg>
          </button>
        )}
      </header>
      {!l.reachable && (
        <div className="pv-warn pv-strip" role="status"><b>{l.lastSeen ? W.unreachable(new Date(l.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : W.unreachableNever}</b> {hasRelayKey() ? W.unreachableWhy : W.unreachableHome}</div>
      )}
      {/* Kept mounted behind Settings, so nothing picked or typed is lost. */}
      <main className="pv-main" hidden={settings}>
        {l.snap ? <Questions questions={l.snap.questions} answer={(r) => link.answer(r)} /> : <p className="pv-empty">{W.loading}</p>}
      </main>
      {settings && <main className="pv-main"><Settings back={() => history.back()} leave={() => { history.back(); void link.leave(); }} /></main>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
