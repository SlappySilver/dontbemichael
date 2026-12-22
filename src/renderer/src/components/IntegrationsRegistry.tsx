import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { authTypeNeedsSecret as needsSecret, INTEGRATION_ID_TAKEN, MESSAGE_PLACEHOLDER, validateSavedCall, type SavedCall } from '@shared/integrations';
import { isGitHubConnectorUrl } from '@shared/github';
import { InfoTip } from './InfoTip';
import { PixelButton } from './PixelButton';
import { fieldLabel, groupName, hint } from './fieldText';
import { Disclosure } from './triggers/ui';
import { LineGlyph, StatePill, connectionLine, lineHead, lineName } from './ConnectionLine';
import type { PlaceGroup } from '@shared/settingsPlaces';
import {
  integrationsClient,
  slugify,
  type IntegrationAuthType,
  type IntegrationKind,
  type IntegrationRecord,
  type IntegrationRecordView,
  type IntegrationTemplate,
  type TestResult
} from '@/integrations/registryClient';

// Integrations configuration UI — Settings → Integrations. Conformed to Jim's
// spec v1 (hive/docs/integrations-spec.md) and styled to Pam's mockup
// (hive/docs/integrations-ui-mockup.html). Three views: the configured list, a
// pick-a-template gallery, and a configure-&-test step.
//
// All data flows through integrationsClient — never IPC directly.
//
// Who may use one is set per agent on its Access tab (CapabilitiesTab), so this
// screen shows only whether it is ready: usable === enabled && hasSecret.

type View = 'list' | 'gallery' | 'configure';

interface Draft {
  isNew: boolean;
  id: string;
  label: string;
  kind: IntegrationKind;
  baseUrl: string;
  authType: IntegrationAuthType;
  authHeader: string;
  enabled: boolean;
  hasSecret: boolean; // an existing stored secret (edit)
  createdAt: number;
  secret: string;     // write-only input buffer
  callMethod: SavedCall['method'] | ''; // '' is no saved call
  callPath: string;
  callBody: string;
  callPurpose: string;
}

const AUTH_LABEL: Record<IntegrationAuthType, string> = {
  none: 'None (public API)',
  bearer: 'Bearer token',
  header: 'Custom header',
  github: 'GitHub'
};
// Auth types a user may pick for a custom-REST integration.
const CUSTOM_AUTH: IntegrationAuthType[] = ['none', 'bearer', 'header'];

const NO_CALL = { callMethod: '', callPath: '', callBody: '', callPurpose: '' } as const;
const BODY_EXAMPLE = `{\n  "serverUrl": "https://example.com",\n  "message": ${MESSAGE_PLACEHOLDER}\n}`;

/** The saved call a draft holds, as the form has it. */
function callOf(d: Draft): SavedCall | undefined {
  if (!d.callMethod) return undefined;
  return { method: d.callMethod, path: d.callPath, body: d.callMethod === 'POST' ? d.callBody : '', purpose: d.callPurpose };
}

// UI-only brand glyphs (Jim's templates carry no glyph). Falls back to label initials.
const GLYPH: Record<string, { mono: string; bg: string }> = {
  github: { mono: 'Gh', bg: '#1A1320' },
  'custom-rest': { mono: '{}', bg: '#2E9E5B' },
  mcp: { mono: 'M', bg: '#4338CA' }
};
function glyphFor(kind: string, label: string): { mono: string; bg: string } {
  return GLYPH[kind] ?? { mono: (label.replace(/[^A-Za-z0-9]/g, '').slice(0, 2) || '··'), bg: '#6B5878' };
}

/** The three views (gallery, form, list) are one group on the shared soft
 *  panel, with the app's group name, field labels and hints (fieldText). */
const groupBox: CSSProperties = { ...connectionLine, gap: 12 };
const subText = hint;
const inputStyle: CSSProperties = { width: '100%', padding: '6px 8px', background: 'var(--cth-paper-100)', border: 'none', boxShadow: 'inset 0 0 0 1px var(--cth-ink-100)', fontSize: 12, lineHeight: '18px', color: 'var(--cth-ink-900)' };
const foldButton: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', border: 'none', background: 'transparent',
  cursor: 'pointer', textAlign: 'start', fontFamily: 'var(--cth-font-ui)', color: 'var(--cth-ink-900)'
};
const linkBtn: CSSProperties = { background: 'none', border: 'none', cursor: 'pointer', padding: 0, alignSelf: 'flex-start', fontSize: 12, color: 'var(--cth-ink-500)' };

function Glyph({ mono, bg, lg }: { mono: string; bg: string; lg?: boolean }) {
  const size = lg ? 48 : 40;
  return (
    <div style={{ borderRadius: 'var(--cth-r-md)', width: size, height: size, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: bg, color: '#fff', boxShadow: 'inset 0 0 0 1.5px var(--cth-indigo)', fontFamily: 'var(--cth-font-display)', fontSize: lg ? 13 : 11 }}>{mono}</div>
  );
}

/** Is an integration ready for the agents given it? (Jim §6 gate.) */
function usable(r: { enabled: boolean; authType: IntegrationAuthType; hasSecret: boolean }): boolean {
  return r.enabled && (!needsSecret(r.authType) || r.hasSecret);
}
export const integrationUsable = usable;
/** Switched on but missing its secret: the owner has a step to do. */
export function integrationNeedsYou(r: { enabled: boolean; authType: IntegrationAuthType; hasSecret: boolean }): boolean {
  return r.enabled && needsSecret(r.authType) && !r.hasSecret;
}

/** GitHub has its own line; every other service is under Other services. */
function isGitHub(x: { kind: IntegrationKind; baseUrl: string }): boolean {
  return x.kind === 'github' || (x.kind === 'mcp' && isGitHubConnectorUrl(x.baseUrl));
}
export type IntegrationScope = 'github' | 'other';

function draftFromTemplate(t: IntegrationTemplate, now: number, takenIds: string[]): Draft {
  return {
    isNew: true, id: slugify(t.idSuggestion || t.label, takenIds), label: t.label, kind: t.kind,
    baseUrl: t.baseUrl, authType: t.authType, authHeader: t.authHeader ?? '',
    enabled: true, hasSecret: false, createdAt: now, secret: '', ...NO_CALL
  };
}
function draftFromRecord(r: IntegrationRecordView): Draft {
  return {
    isNew: false, id: r.id, label: r.label, kind: r.kind, baseUrl: r.baseUrl,
    authType: r.authType, authHeader: r.authHeader ?? '', enabled: r.enabled,
    hasSecret: r.hasSecret, createdAt: r.createdAt, secret: '',
    callMethod: r.call?.method ?? '', callPath: r.call?.path ?? '', callBody: r.call?.body ?? '', callPurpose: r.call?.purpose ?? ''
  };
}

/**
 * One line in Virtual Office connections (AppConnections): GitHub, or Other
 * services. Each shows only its own integrations and templates.
 */
export function IntegrationsRegistry({ scope, focus, onRecords }: {
  scope: IntegrationScope;
  focus?: { group: PlaceGroup; seq: number };
  onRecords?: (records: IntegrationRecordView[]) => void;
}) {
  const { t: tr } = useTranslation();
  const [allTemplates, setTemplates] = useState<IntegrationTemplate[]>([]);
  const [allRecords, setRecords] = useState<IntegrationRecordView[]>([]);
  const inScope = (x: { kind: IntegrationKind; baseUrl: string }): boolean => isGitHub(x) === (scope === 'github');
  const templates = allTemplates.filter(inScope);
  const records = allRecords.filter(inScope);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const reported = useRef<string>('');
  useEffect(() => {
    const key = JSON.stringify(records.map((r) => [r.id, r.enabled, r.hasSecret, r.authType]));
    if (key === reported.current) return;
    reported.current = key;
    onRecords?.(records);
  }, [allRecords]);
  // Unfold by itself once, the first time a service here needs the owner.
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current || !records.length) return;
    decided.current = true;
    if (records.some(integrationNeedsYou)) setOpen(true);
  }, [allRecords]);
  // A link from Michael to this line unfolds it.
  useEffect(() => { if (focus) setOpen(true); }, [focus?.seq]);

  const [view, setView] = useState<View>('list');
  const [picked, setPicked] = useState<string>(''); // selected template idSuggestion in gallery
  const [draft, setDraft] = useState<Draft | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [cfgTest, setCfgTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [rowTest, setRowTest] = useState<Record<string, TestResult>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');

  const flash = (msg: string) => { setNote(msg); setTimeout(() => setNote(''), 2400); };
  const refresh = async () => setRecords(await integrationsClient.list());
  // A new integration never takes an id in use: saving under one replaces
  // that integration and its secret (upsertRecord in src/main/integrations.ts).
  const takenIds = allRecords.map((r) => r.id);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [tpls, recs] = await Promise.all([integrationsClient.listTemplates(), integrationsClient.list()]);
      if (!alive) return;
      setTemplates(tpls); setRecords(recs);
    })();
    return () => { alive = false; };
  }, []);

  const goList = () => { setView('list'); setDraft(null); setPicked(''); setReplacing(false); setShowSecret(false); setCfgTest(null); setErr(''); };
  const startAdd = () => {
    setErr('');
    // One template in this line (none today, but a line may narrow): go straight to it.
    if (templates.length === 1) { setDraft(draftFromTemplate(templates[0], Date.now(), takenIds)); setReplacing(false); setShowSecret(false); setCfgTest(null); setView('configure'); return; }
    setPicked(''); setView('gallery');
  };
  const continueFromGallery = () => {
    const t = templates.find((x) => x.idSuggestion === picked);
    if (!t) return;
    setDraft(draftFromTemplate(t, Date.now(), takenIds)); setReplacing(false); setShowSecret(false); setCfgTest(null); setErr(''); setView('configure');
  };
  const startEdit = (r: IntegrationRecordView) => { setDraft(draftFromRecord(r)); setReplacing(false); setShowSecret(false); setCfgTest(null); setErr(''); setView('configure'); };

  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));

  const validate = (d: Draft): string | null => {
    if (!d.label.trim()) return tr('integrations.errLabel');
    if (!slugify(d.id || d.label)) return tr('integrations.errId');
    if (d.kind === 'custom-rest' || d.kind === 'mcp') {
      const u = d.baseUrl.trim();
      if (!u) return tr('integrations.errBaseUrl');
      if (!/^https:\/\//.test(u) && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(u)) return tr('integrations.errBaseUrlFormat');
    }
    if (d.authType === 'header' && !/^[A-Za-z0-9-]{1,64}$/.test(d.authHeader.trim())) return tr('integrations.errHeader');
    const call = callOf(d);
    const checked = call ? validateSavedCall(call, d.baseUrl.trim()) : null;
    if (checked && !checked.ok) return tr(`integrations.savedCallError.${checked.code}`, { placeholder: MESSAGE_PLACEHOLDER });
    return null;
  };

  const recordFromDraft = (d: Draft, now: number): IntegrationRecord => {
    const id = slugify(d.id || d.label);
    return {
      id,
      label: d.label.trim(),
      kind: d.kind,
      baseUrl: d.baseUrl.trim(),
      authType: d.authType,
      authHeader: d.authType === 'header' ? d.authHeader.trim() : undefined,
      secretRef: needsSecret(d.authType) ? `int:${id}` : undefined,
      enabled: d.enabled,
      call: callOf(d),
      createdAt: d.isNew ? now : d.createdAt,
      updatedAt: now
    };
  };

  const onSave = async () => {
    if (!draft) return;
    const v = validate(draft);
    if (v) { setErr(v); return; }
    setBusy(true); setErr('');
    try {
      const secret = draft.secret.trim().length > 0 ? draft.secret : undefined;
      const res = await integrationsClient.save(recordFromDraft(draft, Date.now()), secret, { isNew: draft.isNew });
      if (!res.ok) {
        // Taken since this form loaded (another window, or a list not loaded yet):
        // reload it, so a changed label picks a free id.
        if (res.error === INTEGRATION_ID_TAKEN) { await refresh(); setErr(tr('integrations.errIdTaken')); return; }
        setErr(res.error || tr('integrations.couldNotSave')); return;
      }
      await refresh();
      flash(draft.isNew ? tr('integrations.added') : tr('integrations.updated'));
      goList();
    } catch { setErr(tr('integrations.couldNotSave')); }
    finally { setBusy(false); }
  };

  const onRemove = async (r: IntegrationRecordView) => {
    setBusy(true);
    try { await integrationsClient.remove(r.id); setRowTest((m) => { const n = { ...m }; delete n[r.id]; return n; }); await refresh(); flash(tr('integrations.removed', { label: r.label })); }
    catch { flash(tr('integrations.couldNotRemove')); }
    finally { setBusy(false); }
  };

  const fmtTest = (t: TestResult) => t.ok
    ? (t.status ? tr('integrations.connectedWith', { status: t.status }) : tr('integrations.connected'))
    : (t.status ? `${tr('integrations.failed')} ${t.error || ''} (${t.status})` : `${tr('integrations.failed')} ${t.error || ''}`);

  const onTestRow = async (r: IntegrationRecordView) => {
    setTestingId(r.id);
    try { const res = await integrationsClient.test(r.id); setRowTest((m) => ({ ...m, [r.id]: res })); }
    catch { setRowTest((m) => ({ ...m, [r.id]: { ok: false, error: tr('integrations.testFailed') } })); }
    finally { setTestingId(null); }
  };
  const onTestCfg = async () => {
    if (!draft || draft.isNew) return;
    setTesting(true); setCfgTest(null);
    try { setCfgTest(await integrationsClient.test(draft.id)); }
    catch { setCfgTest({ ok: false, error: tr('integrations.testFailed') }); }
    finally { setTesting(false); }
  };

  // ───────────────────────── GALLERY ─────────────────────────
  if (view === 'gallery') {
    return (
      <div style={groupBox}>
        <button type="button" onClick={goList} style={linkBtn}>{tr('integrations.backToList')}</button>
        <div>
          <h3 style={{ ...groupName, marginBottom: 4 }}>{tr('integrations.pickTemplate')}</h3>
          <span style={subText}>{tr('integrations.galleryDesc')}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          {templates.map((t) => {
            const on = picked === t.idSuggestion;
            const g = glyphFor(t.kind, t.label);
            return (
              <button key={t.idSuggestion} type="button" onClick={() => setPicked(t.idSuggestion)} style={{
                borderRadius: 'var(--cth-r-md)',
                display: 'flex', alignItems: 'center', gap: 10, padding: 10, textAlign: 'left', cursor: 'pointer', border: 'none',
                background: on ? 'var(--cth-lemon-light, #FFEC99)' : 'var(--cth-paper-100)',
                boxShadow: `inset 0 0 0 ${on ? 2 : 1}px ${on ? 'var(--cth-ink-900)' : 'var(--cth-ink-300)'}`
              }}>
                <Glyph mono={g.mono} bg={g.bg} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <span style={{ fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-900)', fontWeight: 600 }}>{t.label}</span>
                  <span style={hint}>{t.secretHelp || (t.kind === 'custom-rest' ? tr('integrations.anyHttpApi') : '')}</span>
                </div>
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <PixelButton variant="secondary" size="sm" onClick={goList}>{tr('common.cancel')}</PixelButton>
          <PixelButton variant="primary" size="sm" onClick={continueFromGallery} disabled={!picked}>{tr('integrations.continue')} →</PixelButton>
        </div>
      </div>
    );
  }

  // ───────────────────────── CONFIGURE ─────────────────────────
  if (view === 'configure' && draft) {
    const g = glyphFor(draft.kind, draft.label);
    const tpl = allTemplates.find((t) => t.kind === draft.kind);
    const secretLabel = tpl?.secretLabel || 'Secret';
    const showSavedPill = !draft.isNew && draft.hasSecret && !replacing;
    const isUsable = usable(draft);
    return (
      <div style={{ ...groupBox, gap: 14 }}>
        <button type="button" onClick={draft.isNew ? startAdd : goList} style={linkBtn}>{draft.isNew ? tr('integrations.backToTemplates') : tr('integrations.backToList')}</button>

        <div style={{ borderRadius: 'var(--cth-r-md)', display: 'flex', alignItems: 'center', gap: 12, padding: 12, background: 'var(--cth-cream-100)', boxShadow: 'inset 0 0 0 1px var(--cth-line-2)' }}>
          <Glyph mono={g.mono} bg={g.bg} lg />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, color: 'var(--cth-ink-900)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>{draft.kind === 'mcp' ? tr('integrations.mcpKind') : (tpl?.label ?? draft.kind)}{draft.kind === 'mcp' && isGitHubConnectorUrl(draft.baseUrl) && <InfoTip label={tr('integrations.mcpKind')} text={tr('github.setupTip')} />}</span>
            <span style={hint}>{needsSecret(draft.authType) ? tr('integrations.needsSecret', { label: secretLabel.toLowerCase() }) : tr('integrations.publicApi')}</span>
          </div>
        </div>

        {/* Label */}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <span style={fieldLabel}>{tr('integrations.label')}</span>
          <input value={draft.label} onChange={(e) => patch({ label: e.target.value, ...(draft.isNew ? { id: slugify(e.target.value, takenIds) } : {}) })} placeholder={`e.g. ${tpl?.label ?? 'My API'} (prod)`} style={inputStyle} />
          <span style={hint}>{tr('integrations.labelHint')}: <code style={{ fontFamily: 'var(--cth-font-mono)' }}>{slugify(draft.id || draft.label) || '·'}</code>{draft.isNew ? '' : ` (${tr('integrations.fixed')})`}</span>
        </label>

        {/* Base URL — editable for custom-rest, fixed for presets */}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <span style={fieldLabel}>{tr('integrations.baseUrl')}</span>
          <input value={draft.baseUrl} onChange={(e) => patch({ baseUrl: e.target.value })} placeholder="https://api.example.com" readOnly={draft.kind !== 'custom-rest' && draft.kind !== 'mcp'} style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)', opacity: draft.kind !== 'custom-rest' && draft.kind !== 'mcp' ? 0.7 : 1 }} />
          {draft.kind !== 'custom-rest' && draft.kind !== 'mcp' && <span style={hint}>{tr('integrations.baseUrlHint', { label: tpl?.label ?? tr('integrations.preset') })}</span>}
        </label>

        {/* Auth type — selectable only for custom-rest */}
        {draft.kind === 'custom-rest' || draft.kind === 'mcp' ? (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, maxWidth: 260 }}>
            <span style={fieldLabel}>{tr('integrations.authentication')}</span>
            <select value={draft.authType} onChange={(e) => patch({ authType: e.target.value as IntegrationAuthType })} style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)' }}>
              {CUSTOM_AUTH.map((a) => <option key={a} value={a}>{AUTH_LABEL[a]}</option>)}
            </select>
          </label>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span style={fieldLabel}>{tr('integrations.authentication')}</span>
            <span style={hint}>{AUTH_LABEL[draft.authType]} ({tr('integrations.setByTemplate')})</span>
          </div>
        )}

        {/* Custom header name (header auth only) */}
        {draft.authType === 'header' && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, maxWidth: 320 }}>
            <span style={fieldLabel}>{tr('integrations.headerName')}</span>
            <input value={draft.authHeader} onChange={(e) => patch({ authHeader: e.target.value })} placeholder="X-Api-Key" style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)' }} />
            <span style={hint}>{tr('integrations.headerHint', { header: draft.authHeader.trim() || 'X-Header' })}</span>
          </label>
        )}

        {/* Secret — WRITE-ONLY (separate setSecret IPC) */}
        {needsSecret(draft.authType) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span style={fieldLabel}>{secretLabel}</span>
            {showSavedPill ? (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ borderRadius: 'var(--cth-r-md)', fontFamily: 'var(--cth-font-mono)', fontSize: 12, color: 'var(--cth-ink-500)', background: 'var(--cth-paper-100)', boxShadow: 'inset 0 0 0 1px var(--cth-line-2)', padding: '6px 10px', letterSpacing: 2 }}>•••••••• {tr('integrations.saved')}</span>
                <PixelButton variant="secondary" size="sm" onClick={() => { setReplacing(true); setShowSecret(false); patch({ secret: '' }); }}>{tr('integrations.replaceKey')}</PixelButton>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input type={showSecret ? 'text' : 'password'} value={draft.secret} onChange={(e) => patch({ secret: e.target.value })} placeholder={`${tr('integrations.pasteYour')} ${secretLabel.toLowerCase()}`} autoComplete="off" style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)' }} />
                  <PixelButton variant="secondary" size="sm" onClick={() => setShowSecret((s) => !s)} disabled={!draft.secret}>{showSecret ? tr('common.hide') : tr('common.show')}</PixelButton>
                </div>
                <div style={{ borderRadius: 'var(--cth-r-md)', display: 'flex', gap: 6, alignItems: 'flex-start', padding: '7px 9px', background: 'var(--cth-cream-100)', boxShadow: 'inset 0 0 0 1px var(--cth-ink-100, var(--cth-ink-300))', ...hint }}>
                  🔒&nbsp;<span><b style={{ color: 'var(--cth-ink-700)' }}>{tr('integrations.writeOnly')}.</b> {tr('integrations.secretDesc')}{!draft.isNew && draft.hasSecret ? ` ${tr('integrations.blankKeepsKey')}` : ''}</span>
                </div>
                {tpl?.secretHelp && <span style={hint}>{tpl.secretHelp}</span>}
              </>
            )}
          </div>
        )}

        {/* Saved call: the one request agents make, custom-rest only */}
        {draft.kind === 'custom-rest' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, maxWidth: 260 }}>
              <span style={{ ...fieldLabel, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{tr('integrations.savedCall')}<InfoTip label={tr('integrations.savedCall')} text={tr('integrations.savedCallInfo')} /></span>
              <select value={draft.callMethod} onChange={(e) => patch({ callMethod: e.target.value as Draft['callMethod'] })} style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)' }}>
                <option value="">{tr('integrations.savedCallNone')}</option>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </select>
            </label>
            {draft.callMethod && (
              <>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={fieldLabel}>{tr('integrations.savedCallPurpose')}</span>
                  <input value={draft.callPurpose} onChange={(e) => patch({ callPurpose: e.target.value })} maxLength={300} style={inputStyle} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={fieldLabel}>{tr('integrations.savedCallPath')}</span>
                  <input value={draft.callPath} onChange={(e) => patch({ callPath: e.target.value })} placeholder={draft.callMethod === 'GET' ? `search?q=${MESSAGE_PLACEHOLDER}` : ''} style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)' }} />
                </label>
                {draft.callMethod === 'POST' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span style={{ ...fieldLabel, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{tr('integrations.savedCallBody')}<InfoTip label={tr('integrations.savedCallBody')} text={tr('integrations.savedCallBodyInfo', { placeholder: MESSAGE_PLACEHOLDER })} /></span>
                    <textarea value={draft.callBody} onChange={(e) => patch({ callBody: e.target.value })} placeholder={BODY_EXAMPLE} rows={5} spellCheck={false} dir="ltr" style={{ ...inputStyle, fontFamily: 'var(--cth-font-mono)', resize: 'vertical' }} />
                  </label>
                )}
              </>
            )}
          </div>
        )}

        {/* Enabled gate + worker availability */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={fieldLabel}>{tr('integrations.availability')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <PixelButton variant={draft.enabled ? 'primary' : 'secondary'} size="sm" onClick={() => patch({ enabled: !draft.enabled })}>{draft.enabled ? tr('integrations.enabled') : tr('integrations.disabled')}</PixelButton>
            <span style={hint}>{isUsable ? tr('integrations.readyForAgents') : needsSecret(draft.authType) && !(draft.hasSecret || draft.secret.trim()) ? tr('integrations.addSecretToEnable') : draft.enabled ? tr('integrations.readyOnceSaved') : tr('integrations.disabledNoUse')}</span>
          </div>
          <span style={hint}>{tr('integrations.accessNote')}</span>
        </div>

        {/* Test connection (saved integrations only — broker probes by id) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <span style={fieldLabel}>{tr('integrations.testConnection')}</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <PixelButton variant="secondary" size="sm" onClick={() => { void onTestCfg(); }} disabled={draft.isNew || testing}>{testing ? tr('integrations.testing') : tr('integrations.testConnection')}</PixelButton>
            {cfgTest && <span style={{ fontSize: 12, color: cfgTest.ok ? 'var(--cth-green-text)' : 'var(--cth-coral-text)' }}>{fmtTest(cfgTest)}</span>}
          </div>
          <span style={hint}>{draft.isNew ? tr('integrations.testAfterSave') : records.find((r) => r.id === draft.id)?.call ? tr('integrations.testSavedDesc') : tr('integrations.testLiveDesc')}</span>
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
          {(err || note) && <span style={{ marginRight: 'auto', fontSize: 12, color: err ? 'var(--cth-coral-text)' : 'var(--cth-ink-500)' }}>{err || note}</span>}
          <PixelButton variant="secondary" size="sm" onClick={goList} disabled={busy}>{tr('common.cancel')}</PixelButton>
          <PixelButton variant="primary" size="sm" onClick={() => { void onSave(); }} disabled={busy}>{busy ? '…' : draft.isNew ? tr('integrations.saveIntegration') : tr('integrations.saveChanges')}</PixelButton>
        </div>
      </div>
    );
  }

  // ───────────────────────── LIST (default) ─────────────────────────
  const needs = records.filter(integrationNeedsYou).length;
  const title = scope === 'github' ? tr('appConnections.github') : tr('appConnections.otherServices');
  const summary = scope === 'github'
    ? (records.length === 0
      ? <StatePill state="off">{tr('whatsapp.notConnected')}</StatePill>
      : <><StatePill state={needs ? 'needs' : records.some(usable) ? 'ok' : 'off'}>{needs ? tr('mailboxes.statusNeeds') : records.some(usable) ? tr('mailboxes.statusConnected') : tr('integrations.disabled')}</StatePill>
        <span style={{ ...hint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: '0 1 auto' }}>{records.map((r) => r.label).filter((l) => l !== title).join(', ')}</span></>)
    : (<><span style={hint}>{records.length === 0 ? tr('mailboxes.summaryNone') : tr('appConnections.services', { count: records.length })}</span>
        {needs > 0 && <StatePill state="needs">{tr('mailboxes.needsCount', { count: needs })}</StatePill>}</>);
  return (
    <div style={groupBox}>
      <div style={lineHead}>
        <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)} disabled={records.length === 0} style={foldButton}>
          <Disclosure open={open && records.length > 0} />
          <LineGlyph kind={scope === 'github' ? 'github' : 'other'} />
          <span style={lineName}>{title}</span>
        </button>
        {summary}
        <InfoTip label={title} text={scope === 'github' ? tr('appConnections.githubTip') : tr('integrations.titleDesc')} />
        <span style={{ flex: 1 }} />
        {(scope === 'other' || records.length === 0) && (
          <PixelButton variant={records.length === 0 && scope === 'github' ? 'secondary' : 'ghost'} size="sm" onClick={startAdd} disabled={busy || templates.length === 0}>
            {scope === 'github' ? tr('appConnections.connectGithub') : tr('appConnections.addService')}
          </PixelButton>
        )}
      </div>

      {records.length > 0 && (
        <div id={listId} hidden={!open}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {records.map((r) => {
              const g = glyphFor(r.kind, r.label);
              const tpl = templates.find((t) => t.kind === r.kind);
              const st = !r.enabled
                ? { dot: '○', color: 'var(--cth-ink-500)', text: tr('integrations.disabled') }
                : needsSecret(r.authType) && !r.hasSecret
                  ? { dot: '▲', color: 'var(--cth-coral-text)', text: tr('integrations.needsSecretShort') }
                  : { dot: '●', color: 'var(--cth-green-text)', text: tr('integrations.enabled') };
              const rt = rowTest[r.id];
              return (
                <div key={r.id} style={{ borderRadius: 'var(--cth-r-lg)', display: 'flex', flexDirection: 'column', gap: 6, padding: 10, background: 'var(--cth-card)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Glyph mono={g.mono} bg={g.bg} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: 12, lineHeight: '18px', color: 'var(--cth-ink-900)', fontWeight: 600 }}>{r.label}</span>
                      <span style={hint}>{r.kind === 'mcp' ? tr('integrations.mcpKind') : (tpl?.label ?? r.kind)} · <code style={{ fontFamily: 'var(--cth-font-mono)' }}>{r.baseUrl || '·'}</code></span>
                    </div>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: st.color, whiteSpace: 'nowrap' }}><span style={{ fontSize: 10 }}>{st.dot}</span> {st.text}</span>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <PixelButton variant="secondary" size="sm" onClick={() => { void onTestRow(r); }} disabled={busy || testingId === r.id}>{testingId === r.id ? '…' : tr('integrations.test')}</PixelButton>
                      <PixelButton variant="ghost" size="sm" onClick={() => startEdit(r)} disabled={busy}>{tr('integrations.edit')}</PixelButton>
                      <PixelButton variant="ghost" size="sm" onClick={() => { void onRemove(r); }} disabled={busy}>✕</PixelButton>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ ...hint, color: usable(r) ? 'var(--cth-green-text)' : 'var(--cth-ink-500)' }}>
                      {usable(r) ? tr('integrations.readyForAgents') : tr('integrations.notReady')}
                    </span>
                    {rt && <span style={{ fontSize: 12, color: rt.ok ? 'var(--cth-green-text)' : 'var(--cth-coral-text)' }}>· {fmtTest(rt)}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {note && <span style={subText}>{note}</span>}
    </div>
  );
}
