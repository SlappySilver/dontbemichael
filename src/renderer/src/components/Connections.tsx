import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { LineGlyph, StatePill, connectionLine, lineHead, lineName } from './ConnectionLine';
import { useHarnessConfig } from '@/hooks/useHarnessConfig';
import { GOOGLE_SERVICES, type GoogleAccount } from '@shared/google';
import { hint } from './fieldText';
import { inputStyle } from './triggers/ui';

/** Google's own pages for making a key, in order. */
const KEY_STEPS = [
  'https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com,calendar-json.googleapis.com,drive.googleapis.com,sheets.googleapis.com',
  'https://console.cloud.google.com/auth/audience',
  'https://console.cloud.google.com/auth/clients/create'
];
const GITHUB_TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,workflow,read:org&description=Virtual%20Office';

/**
 * Settings > Connections (owner, 2027-01-01: "only simple connectors for google
 * and github"): two lines for the whole team. Google is the app's own sign in,
 * with as many accounts as the owner adds (shared/google.ts). GitHub goes
 * through the sign in this computer already has. Only when something is missing
 * does a line ask for more, one step at a time.
 */
export function Connections() {
  const { t } = useTranslation();
  const config = useHarnessConfig();
  const [busy, setBusy] = useState<'google' | 'github' | null>(null);
  const [failed, setFailed] = useState<{ on: 'google' | 'github'; text: string } | null>(null);
  const [askToken, setAskToken] = useState(false);
  const [token, setToken] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [askKey, setAskKey] = useState(false);
  useEffect(() => { void window.cth.googleHasKey().then(setHasKey).catch(() => {}); }, []);

  if (!config) return null;
  const run = async (on: 'google' | 'github', work: () => Promise<{ ok: boolean; needsToken?: boolean; error?: string }>): Promise<void> => {
    setBusy(on); setFailed(null);
    try {
      const r = await work();
      if (r.needsToken) setAskToken(true); else if (r.ok) { setAskToken(false); setToken(''); }
      if (r.error) setFailed({ on, text: r.error === 'badToken' || r.error === 'offline' ? t(`connections.${r.error}`) : r.error });
    } catch { setFailed({ on, text: t('connections.failed') }); } finally { setBusy(null); }
  };
  /** One more account, or this one again. Without a key, the steps to get one come first. */
  const signIn = (email?: string): Promise<void> => run('google', async () => {
    const r = await window.cth.googleSignIn(email);
    if (r.badKey) { setAskKey(true); return { ok: false, error: r.reason }; }
    return { ok: r.ok, error: r.cancelled ? undefined : r.reason };
  });
  const chooseKey = async (): Promise<void> => {
    setFailed(null);
    const r = await window.cth.googleChooseKey().catch(() => ({ ok: false, error: t('connections.failed') }));
    if (r.ok) { setHasKey(true); setAskKey(false); await signIn(); }
    else if (r.error) setFailed({ on: 'google', text: r.error === 'notKey' || r.error === 'webKey' ? t(`connections.${r.error}`) : r.error });
  };
  const problem = (on: 'google' | 'github'): ReactNode => failed?.on === on && <div role="alert" style={{ ...hint, color: 'var(--cth-coral-text)' }}>{failed.text}</div>;
  const github = config.teamGithub;
  const accounts = config.google ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
      <p style={{ ...hint, margin: 0 }}>{t('connections.intro')}</p>
      <div style={list}>
        <div data-settings-group="google" style={connectionLine}>
          <div style={lineHead}>
            <LineGlyph kind="google" />
            <h3 style={lineName}>Google</h3>
            <span style={{ flex: 1 }} />
            {!askKey && (
              <PixelButton variant={accounts.length ? 'secondary' : 'primary'} size="sm" disabled={busy !== null} onClick={() => void (hasKey ? signIn() : setAskKey(true))}>
                {t(busy === 'google' ? 'connections.working' : accounts.length ? 'connections.addAccount' : 'connections.connect')}
              </PixelButton>
            )}
          </div>
          <div style={hint}>{t('connections.google')}</div>
          {accounts.map((a) => <AccountRow key={a.id} account={a} disabled={busy !== null} onSignIn={() => void signIn(a.email)} onRemove={() => void run('google', () => window.cth.googleRemove(a.id))} />)}
          {busy === 'google' && (
            <div style={step}>
              <span style={{ ...hint, flex: 1, minWidth: 200 }}>{t('connections.browser')}</span>
              <PixelButton variant="secondary" size="sm" onClick={() => void window.cth.googleReopen()}>{t('connections.openAgain')}</PixelButton>
            </div>
          )}
          {askKey && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={hint}>{t('connections.keyIntro')}</div>
              <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {KEY_STEPS.map((url, i) => (
                  <li key={url} style={step}>
                    <span style={{ ...hint, flex: 1, minWidth: 200 }}>{i + 1}. {t(`connections.key${i + 1}`)}</span>
                    <PixelButton variant="secondary" size="sm" aria-label={t('connections.openStep', { n: i + 1 })} onClick={() => void window.cth.openExternal(url)}>{t('connections.open')}</PixelButton>
                  </li>
                ))}
              </ol>
              <div style={step}>
                <PixelButton variant="primary" size="sm" disabled={busy !== null} onClick={() => void chooseKey()}>{t('connections.chooseKey')}</PixelButton>
                <PixelButton variant="ghost" size="sm" onClick={() => { setAskKey(false); setFailed(null); }}>{t('connections.cancel')}</PixelButton>
              </div>
            </div>
          )}
          {hasKey && !askKey && busy !== 'google' && (
            <div style={step}>
              <span style={{ ...hint, flex: 1, minWidth: 200 }}>{accounts.length > 0 && t('connections.nextStart')}</span>
              <PixelButton variant="ghost" size="sm" disabled={busy !== null} onClick={() => setAskKey(true)}>{t('connections.changeKey')}</PixelButton>
            </div>
          )}
          {problem('google')}
        </div>

        <div data-settings-group="github" style={{ ...connectionLine, borderTop: '1px solid var(--cth-line)' }}>
          <div style={lineHead}>
            <LineGlyph kind="github" />
            <h3 style={lineName}>GitHub</h3>
            {github && <StatePill state="ok">{t('connections.connectedAs', { name: github.login })}</StatePill>}
            <span style={{ flex: 1 }} />
            {(github || !askToken) && (
              <PixelButton variant={github ? 'ghost' : 'primary'} size="sm" disabled={busy !== null}
                onClick={() => void run('github', github ? window.cth.teamGithubDisconnect : () => window.cth.teamGithubConnect())}>
                {t(busy === 'github' ? 'connections.working' : github ? 'connections.disconnect' : 'connections.connect')}
              </PixelButton>
            )}
          </div>
          <div style={hint}>{t('connections.github')}</div>
          {askToken && !github && (
            <form style={step} onSubmit={(e) => { e.preventDefault(); if (token.trim()) void run('github', () => window.cth.teamGithubConnect(token.trim())); }}>
              <PixelButton variant="secondary" size="sm" type="button" onClick={() => void window.cth.openExternal(GITHUB_TOKEN_URL)}>{t('connections.getKey')}</PixelButton>
              <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={t('connections.pasteKey')} aria-label={t('connections.pasteKey')} style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
              <PixelButton variant="primary" size="sm" type="submit" disabled={!token.trim() || busy !== null}>{t(busy === 'github' ? 'connections.working' : 'connections.connect')}</PixelButton>
            </form>
          )}
          {problem('github')}
        </div>
      </div>
    </div>
  );
}

/** One Google account: its address, what is missing, and its way out. */
function AccountRow({ account: a, disabled, onSignIn, onRemove }: { account: GoogleAccount; disabled: boolean; onSignIn: () => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const missing = GOOGLE_SERVICES.filter((s) => !a.services.includes(s)).map((s) => t(`connections.service.${s}`));
  const broken = a.status === 'needs-attention';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={step}>
        <span style={{ fontSize: 13, lineHeight: '20px', color: 'var(--cth-ink)', overflowWrap: 'anywhere' }}>{a.email}</span>
        {broken ? <StatePill state="needs">{t('connections.needsYou')}</StatePill> : missing.length > 0 && <StatePill state="off">{t('connections.partly', { services: missing.join(', ') })}</StatePill>}
        <span style={{ flex: 1 }} />
        {(broken || missing.length > 0) && <PixelButton variant="secondary" size="sm" disabled={disabled} aria-label={t('connections.signInAgainAs', { email: a.email })} onClick={onSignIn}>{t('connections.signInAgain')}</PixelButton>}
        <PixelButton variant="ghost" size="sm" disabled={disabled} aria-label={t('connections.removeAccount', { email: a.email })} onClick={onRemove}>{t('connections.remove')}</PixelButton>
      </div>
      {broken && a.statusReason && <div style={hint}>{a.statusReason}</div>}
    </div>
  );
}

const list: CSSProperties = {
  display: 'flex', flexDirection: 'column', background: 'var(--cth-paper-100)', borderRadius: 'var(--cth-r-lg)',
  boxShadow: 'inset 0 0 0 1px var(--cth-line)', overflow: 'hidden'
};
const step: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
