import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { groupName, hint, panelStyle } from './fieldText';

type Status = Awaited<ReturnType<typeof window.cth.phoneStatus>>;
type Code = { svg: string; url: string; code: string; expiresAt: number; away: boolean };

/**
 * Settings, Phone view: the office on the owner's phone, at home and (with a relay set up) away.
 * Turning it on or off acts at once. The QR code holds a one-time code for five
 * minutes; each paired phone can be disconnected here.
 */
export function PhoneViewSettings() {
  const { t } = useTranslation();
  const [s, setS] = useState<Status | null>(null);
  const [code, setCode] = useState<Code | null>(null);
  const [app, setApp] = useState<{ svg: string; url: string } | null>(null);
  const [appReady, setAppReady] = useState(false);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const load = (): void => { void window.cth.phoneStatus().then((x) => { if (live) setS(x); }).catch(() => undefined); };
    load();
    const id = setInterval(load, 3000); // last seen moves on, a new phone shows up
    return () => { live = false; clearInterval(id); };
  }, []);
  useEffect(() => {
    if (!code) return;
    const id = setInterval(() => { const n = Math.max(0, Math.round((code.expiresAt - Date.now()) / 1000)); setLeft(n); if (!n) setCode(null); }, 1000);
    return () => clearInterval(id);
  }, [code]);

  const running = !!(s?.on && s.running);
  useEffect(() => { if (!running) { setApp(null); setAppReady(false); return; } void window.cth.phoneAppLink().then((r) => setAppReady(r.ok)).catch(() => undefined); }, [running]);
  // The code is used up once a phone has paired with it.
  const count = s?.phones.length;
  useEffect(() => { setCode(null); }, [count]);

  const toggle = async (on: boolean): Promise<void> => { setBusy(true); setCode(null); setS(await window.cth.phoneEnable(on)); setBusy(false); };
  const makeCode = async (): Promise<void> => {
    const r = await window.cth.phoneNewCode();
    if (r.ok && r.svg && r.url && r.code && r.expiresAt) { setApp(null); setCode({ svg: r.svg, url: r.url, code: r.code, expiresAt: r.expiresAt, away: r.away === true }); setLeft(Math.round((r.expiresAt - Date.now()) / 1000)); }
  };
  // Shown only when the app file was built (npm run android:build).
  const showApp = async (): Promise<void> => { const r = await window.cth.phoneAppLink(); setCode(null); setApp(r.ok && r.svg && r.url ? { svg: r.svg, url: r.url } : null); };
  const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : t('phone.never'));

  return (
    <div style={{ ...panelStyle, gap: 10 }}>
      <div style={groupName}>{t('phone.title')}</div>
      <div style={hint}>{t('phone.about')} {t(s?.away ? 'phone.aboutAway' : 'phone.aboutHome')}</div>
      <div>
        {s?.on
          ? <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void toggle(false)}>{t('phone.turnOff')}</PixelButton>
          : <PixelButton variant="secondary" size="sm" disabled={busy || !s} onClick={() => void toggle(true)}>{t('phone.turnOn')}</PixelButton>}
      </div>
      {s?.error && <div role="alert" style={hint}>{s.error}</div>}
      {s?.on && s.awayDown && <div role="alert" style={hint}>{t('phone.awayDown')}</div>}
      {s?.on && s.running && (
        <>
          <div style={hint}>{t('phone.firewall')}</div>
          <div>
            <PixelButton variant="secondary" size="sm" onClick={() => void makeCode()}>{code ? t('phone.newCode') : t('phone.pair')}</PixelButton>
          </div>
          {code && (
            <div>
              <div style={{ width: 220, maxWidth: '100%', background: '#fff', borderRadius: 6 }} aria-label={t('phone.qrLabel')} dangerouslySetInnerHTML={{ __html: code.svg }} />
              <div style={hint}>{t('phone.scan', { seconds: left })}</div>
              <div style={{ ...hint, userSelect: 'text' }}>{t('phone.typeIt', { address: code.url.replace(/^http:\/\/|\/$/g, ''), code: code.code })}</div>
              {code.away && <div style={hint}>{t('phone.typedHomeOnly')}</div>}
            </div>
          )}
          {appReady && (
            <div>
              <PixelButton variant="secondary" size="sm" onClick={() => void showApp()}>{t('phone.getApp')}</PixelButton>
              {app && (
                <>
                  <div style={{ width: 220, maxWidth: '100%', background: '#fff', borderRadius: 6, marginTop: 8 }} aria-label={t('phone.getApp')} dangerouslySetInnerHTML={{ __html: app.svg }} />
                  <div style={hint}>{t('phone.appScan', { url: app.url })}</div>
                </>
              )}
            </div>
          )}
          <div style={groupName}>{t('phone.paired')}</div>
          {s.phones.length === 0 && <div style={hint}>{t('phone.none')}</div>}
          {s.phones.map((p) => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ flex: 1, minWidth: 0 }}>{p.name} <span style={hint}>{t('phone.lastSeen', { when: when(p.lastSeen) })}</span><br /><span style={hint}>{!s.away ? t('phone.homeOnly') : p.away ? t('phone.awayYes') : t('phone.awayNo')}</span></span>
              <PixelButton variant="secondary" size="sm" onClick={() => void window.cth.phoneDisconnect(p.id).then(setS)}>{t('phone.disconnect')}</PixelButton>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
