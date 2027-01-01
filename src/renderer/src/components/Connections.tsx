import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { LineGlyph, StatePill, connectionLine, lineHead, lineName } from './ConnectionLine';
import { useHarnessConfig } from '@/hooks/useHarnessConfig';
import { googleReady } from '@shared/teamConnectors';
import { hint } from './fieldText';
import { inputStyle } from './triggers/ui';

const CLAUDE_CONNECTORS_URL = 'https://claude.ai/settings/connectors';
const GITHUB_TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,workflow,read:org&description=Virtual%20Office';

/**
 * Settings > Connections (owner, 2027-01-01: "only simple connectors for google
 * and github"): two lines, one button each, for the whole team
 * (shared/teamConnectors.ts). Google goes through the owner's Claude account,
 * GitHub through the sign in this computer already has. Only when there is none
 * does the line ask for more, one step at a time.
 */
export function Connections() {
  const { t } = useTranslation();
  const config = useHarnessConfig();
  const [busy, setBusy] = useState<'google' | 'github' | null>(null);
  const [failed, setFailed] = useState<{ on: 'google' | 'github'; text: string } | null>(null);
  const [askToken, setAskToken] = useState(false);
  const [token, setToken] = useState('');
  const ready = config ? googleReady(config) : [];
  const googleOn = config?.teamGoogle === true;
  const waiting = googleOn && ready.length === 0;

  // Back from the browser: look again, until Google is there.
  useEffect(() => {
    if (!waiting) return;
    const look = (): void => { void window.cth.connectorsRefresh('refresh').catch(() => {}); };
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [waiting]);

  if (!config) return null;
  const run = async (on: 'google' | 'github', work: () => Promise<{ ok: boolean; needsToken?: boolean; error?: string }>): Promise<void> => {
    setBusy(on); setFailed(null);
    try {
      const r = await work();
      if (r.needsToken) setAskToken(true); else if (r.ok) { setAskToken(false); setToken(''); }
      if (r.error) setFailed({ on, text: r.error === 'badToken' || r.error === 'offline' ? t(`connections.${r.error}`) : r.error });
    } catch { setFailed({ on, text: t('connections.failed') }); } finally { setBusy(null); }
  };
  const problem = (on: 'google' | 'github'): ReactNode => failed?.on === on && <div role="alert" style={{ ...hint, color: 'var(--cth-coral-text)' }}>{failed.text}</div>;
  const github = config.teamGithub;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
      <p style={{ ...hint, margin: 0 }}>{t('connections.intro')}</p>
      <div style={list}>
        <div data-settings-group="google" style={connectionLine}>
          <div style={lineHead}>
            <LineGlyph kind="google" />
            <h3 style={lineName}>Google</h3>
            {googleOn && !waiting && <StatePill state="ok">{t('connections.connected')}</StatePill>}
            <span style={{ flex: 1 }} />
            <PixelButton variant={googleOn ? 'ghost' : 'primary'} size="sm" disabled={busy !== null} onClick={() => void run('google', () => window.cth.teamGoogle(!googleOn))}>
              {t(busy === 'google' ? 'connections.working' : googleOn ? 'connections.disconnect' : 'connections.connect')}
            </PixelButton>
          </div>
          <div style={hint}>{t('connections.google')}</div>
          {waiting && busy !== 'google' && (
            <div style={step}>
              <span style={{ ...hint, flex: 1 }}>{t('connections.googleStep')}</span>
              <PixelButton variant="secondary" size="sm" onClick={() => void window.cth.openExternal(CLAUDE_CONNECTORS_URL)}>{t('connections.openClaude')}</PixelButton>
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

const list: CSSProperties = {
  display: 'flex', flexDirection: 'column', background: 'var(--cth-paper-100)', borderRadius: 'var(--cth-r-lg)',
  boxShadow: 'inset 0 0 0 1px var(--cth-line)', overflow: 'hidden'
};
const step: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
