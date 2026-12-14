import '@/design/global.css';
import './phone.css';
import { StrictMode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { setAppTheme } from '@/design/theme';
import { PhoneLink, hasRelayKey } from './api';
import { Office } from './Office';
import { Notifications, alertsBridge } from './Notifications';
import { Michael, Questions, Tasks, type Out } from './views';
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
type Place = 'office' | 'tasks' | 'questions' | 'michael';
type Tab = Place | 'notifications'; // the bell on the Office leads to Notifications: not a tab of the bar
const TABS: Place[] = ['office', 'tasks', 'questions', 'michael'];
const ICON: Record<Place, string> = {
  office: 'M3 21V9l9-6 9 6v12h-6v-7H9v7z',
  tasks: 'M4 6h16M4 12h16M4 18h10',
  questions: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 115 0c0 1.7-2.5 2-2.5 4M12 17.5v.01',
  michael: 'M4 5h16v11H9l-5 4z'
};

function useTime(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, [on]);
}

function App() {
  const l = useSyncExternalStore((f) => link.subscribe(f), () => link.get());
  const [tab, show] = useState<Tab>(() => (([...TABS, 'notifications'] as Tab[]).find((t) => t === (history.state?.tab ?? new URLSearchParams(location.search).get('tab'))) ?? 'office'));
  // The back button leads from any place to the Office, and only then out.
  const setTab = (t: Tab): void => {
    if (t === tab) return;
    if (t === 'office' && history.state?.tab) { history.back(); return; }
    if (t !== 'office') history[history.state?.tab ? 'replaceState' : 'pushState']({ tab: t }, '');
    show(t);
  };
  useEffect(() => {
    const back = (e: PopStateEvent): void => show((e.state as { tab?: Tab } | null)?.tab ?? 'office');
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  // The app may ask for a place (a tap on a notification) and is told where the page is.
  const go = useRef(setTab);
  go.current = setTab;
  useEffect(() => {
    (window as unknown as { dbmOpen?: (p: string) => void }).dbmOpen = (p) => { const t = TABS.find((x) => x === p); if (t) go.current(t); };
    return () => { delete (window as unknown as { dbmOpen?: unknown }).dbmOpen; };
  }, []);
  useEffect(() => { try { alertsBridge()?.seeing?.(tab); } catch { /* an older app */ } }, [tab]);
  const [out, setOut] = useState<Out[]>([]); // kept here, so an unsent message is still there after a look at another place
  const [ready, setReady] = useState(false);
  useEffect(() => { void link.start().then(() => setReady(true)); }, []);
  // Only once the start is over: before it, the page is briefly 'unpaired' while the code is being traded.
  useEffect(() => { if (app && ready && (l.kind === 'unpaired' || l.kind === 'pairFailed' || l.kind === 'gone')) app.unpaired(l.kind); }, [l.kind, ready]);
  useTime(l.kind === 'on');

  if (l.kind !== 'on') {
    return (
      <main className="pv-center">
        <img className="pv-logo" src={logo} alt="" width="72" height="72" />
        <h1 className="pv-h1">{l.kind === 'pairing' ? W.pairing : W.notPaired.title}</h1>
        {l.kind === 'pairFailed' && <p className="pv-bad" role="alert">{W.pairFailed}</p>}
        {l.kind === 'gone' && <p className="pv-bad" role="alert">{W.gone}</p>}
        {(l.kind === 'unpaired' || l.kind === 'pairFailed' || l.kind === 'gone') && <ol className="pv-steps">{W.notPaired.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      </main>
    );
  }
  const snap = l.snap;
  const n = snap?.questions.length ?? 0;
  return (
    <div className="pv-app">
      <header className="pv-top">
        <h1 className="pv-title-bar">{snap?.officeName ?? "Don't Be Michael"}</h1>
        {tab === 'office' && alertsBridge() && <button className="pv-bell" onClick={() => setTab('notifications')} aria-label={W.bell}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4" /></svg></button>}
      </header>
      {!l.reachable && (
        <div className="pv-strip" role="status">{l.lastSeen ? W.unreachable(new Date(l.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : W.unreachableNever}<span className="pv-strip-why">{hasRelayKey() ? W.unreachableWhy : W.unreachableHome}</span>{app && <button className="pv-link" onClick={() => app.unpaired("forget")}>{W.forgetPc}</button>}</div>
      )}
      <main className="pv-main" id="main" key={tab}>
        {!snap ? <p className="pv-empty">{W.loading}</p>
          : tab === 'office' ? <Office snap={snap} leave={() => void link.leave()} goMichael={() => setTab('michael')} moveCubicle={(spot, x, y) => link.moveCubicle(spot, x, y)} />
          : tab === 'notifications' ? <Notifications back={() => setTab('office')} />
          : tab === 'tasks' ? <Tasks snap={snap} goQuestions={() => setTab('questions')} />
          : tab === 'questions' ? <Questions snap={snap} answer={(r) => link.answer(r)} />
          : <Michael snap={snap} out={out} setOut={setOut} say={(id, t) => link.say(id, t)} />}
      </main>
      <nav className="pv-bar" aria-label="Places">
        {TABS.map((t) => (
          <button key={t} className={`pv-tab${tab === t ? ' pv-tab-on' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}
            aria-label={t === 'questions' && n ? `${W.tabs[t]}, ${n} waiting` : W.tabs[t]}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON[t]} /></svg>
            <span>{W.tabs[t]}</span>
            {t === 'questions' && n > 0 && <b className="pv-badge" aria-hidden="true">{n}</b>}
          </button>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
