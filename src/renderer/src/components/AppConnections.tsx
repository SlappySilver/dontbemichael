import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Disclosure } from './triggers/ui';
import { InfoTip } from './InfoTip';
import { MailboxesSettings } from './MailboxesSettings';
import { WhatsAppSettings } from './WhatsAppSettings';
import { GoogleSettings } from './GoogleSettings';
import { IntegrationsRegistry, integrationUsable, integrationNeedsYou } from './IntegrationsRegistry';
import { useHarnessConfig } from '@/hooks/useHarnessConfig';
import type { IntegrationRecordView } from '@/integrations/registryClient';
import type { PlaceGroup } from '@shared/settingsPlaces';
import { SHOW_GOOGLE, SHOW_MAILBOXES, SHOW_WHATSAPP } from '@shared/buildFeatures';
import { groupName, hint, panelStyle } from './fieldText';
import { APP_NAME } from '@shared/appName';

/** The groups of a place that live in this group (settingsPlaces.ts). */
const MINE: ReadonlySet<PlaceGroup> = new Set<PlaceGroup>(['mailboxes', 'google', 'github', 'whatsapp', 'other-services']);

/**
 * Settings > Connections > Virtual Office connections
 * (docs/designs/connections-grouped-mockup.html, owner 2026-12-09). The
 * connections this app signs in and keeps itself, as one group beside Claude
 * connectors: one line each, with its own screen folded in place. Open by
 * default; a link from Michael to one of its lines opens it again.
 */
export function AppConnections({ focus }: { focus?: { group: PlaceGroup; add?: boolean; seq: number } }) {
  const { t } = useTranslation();
  const config = useHarnessConfig();
  const [open, setOpen] = useState(true);
  const [github, setGithub] = useState<IntegrationRecordView[]>([]);
  const [other, setOther] = useState<IntegrationRecordView[]>([]);
  // A build without the Google key keeps its accounts but cannot use them.
  const [googleOn, setGoogleOn] = useState(true);
  const bodyId = useId();
  useEffect(() => { if (focus && MINE.has(focus.group)) setOpen(true); }, [focus?.seq]);

  if (!config) return null;
  const mail = SHOW_MAILBOXES ? config.mailboxes ?? [] : [];
  const google = SHOW_GOOGLE ? config.google ?? [] : [];
  const wa = SHOW_MAILBOXES && SHOW_WHATSAPP ? config.whatsapp : undefined;
  const lines = [
    { on: mail.length > 0, needs: mail.some((m) => m.status === 'needs-attention') },
    { on: googleOn && google.some((a) => a.status === 'connected'), needs: googleOn && google.some((a) => a.status === 'needs-attention') },
    { on: github.some(integrationUsable), needs: github.some(integrationNeedsYou) },
    { on: !!wa && wa.status !== 'needs-attention', needs: wa?.status === 'needs-attention' },
    { on: other.some(integrationUsable), needs: other.some(integrationNeedsYou) }
  ];
  const connected = lines.filter((l) => l.on).length;
  const needs = lines.filter((l) => l.needs).length;
  const at = (g: PlaceGroup) => (focus?.group === g ? focus : undefined);

  return (
    <div style={{ ...panelStyle, gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)} style={foldButton}>
          <Disclosure open={open} />
          <span style={groupName}>{t('appConnections.title', { app: APP_NAME })}</span>
          <span style={hint}>
            {connected === 0 ? t('appConnections.noneYet') : t('appConnections.connected', { count: connected })}
            {needs > 0 && <>{', '}<span style={{ color: 'var(--cth-coral-text)', fontWeight: 600 }}>{t('appConnections.needs', { count: needs })}</span></>}
          </span>
        </button>
        <InfoTip label={t('appConnections.title', { app: APP_NAME })} text={t('appConnections.tip')} />
      </div>
      {/* Folded, the lines stay mounted so each keeps its own state. */}
      <div id={bodyId} hidden={!open} style={{ ...list, display: open ? 'flex' : 'none' }}>
        {SHOW_MAILBOXES && <Line group="mailboxes"><MailboxesSettings focus={at('mailboxes')} /></Line>}
        {SHOW_GOOGLE && <Line group="google"><GoogleSettings focus={at('google')} onAvailable={setGoogleOn} /></Line>}
        <Line group="github"><IntegrationsRegistry scope="github" focus={at('github')} onRecords={setGithub} /></Line>
        {SHOW_MAILBOXES && SHOW_WHATSAPP && <Line group="whatsapp"><WhatsAppSettings focus={at('whatsapp')} /></Line>}
        <Line group="other-services"><IntegrationsRegistry scope="other" focus={at('other-services')} onRecords={setOther} /></Line>
      </div>
    </div>
  );
}

/** One line, findable by a place link (SettingsModal scrolls to it). */
function Line({ group, children }: { group: PlaceGroup; children: ReactNode }) {
  return <div data-settings-group={group} style={{ scrollMarginTop: 8, borderTop: '1px solid var(--cth-line)', marginTop: -1 }}>{children}</div>;
}

const foldButton: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', border: 'none', background: 'transparent',
  cursor: 'pointer', textAlign: 'start', fontFamily: 'var(--cth-font-ui)', color: 'var(--cth-ink-900)', flexWrap: 'wrap'
};
// The white list: lines divided by a hairline, as on the mockup.
const list: CSSProperties = {
  display: 'flex', flexDirection: 'column', background: 'var(--cth-paper-100)', borderRadius: 'var(--cth-r-lg)',
  boxShadow: 'inset 0 0 0 1px var(--cth-line)', overflow: 'hidden', paddingTop: 1
};
