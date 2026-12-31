import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { OnboardingStudio } from '@/scene/studio/OnboardingStudio';
import { PersonAvatar } from '@/scene/office/props';
import { teamDefaultsFromMichael, type HarnessConfig } from '@/store/config';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { providerPreset } from '@shared/agentProvider';
import { APP_NAME } from '@shared/appName';
import { cleanCompanyProfile } from '@shared/companyProfile';
import { DEFAULT_HOME } from '@shared/officeHome';
import type { OfficePack } from '@shared/officePack';
import { teamPlanFromRecord, type OfficeRecord } from '@shared/officeRecord';
import { newProjectId, type OfficePurpose } from '@shared/projects';
import { isMac } from '@/shell/shortcuts';
import { cleanOwnerAnswers } from '@shared/ownerAnswers';
import { teamPlan } from '@shared/teamPlan';
import { AppLockup } from './AppLockup';
import { BackupRestore } from './BackupRestore';
import { localCurrency, localTimeZone } from './CompanyProfileFields';
import { GetMichaelReady } from './GetMichaelReady';
import { PixelButton } from './PixelButton';
import { firstFreeHome } from './OnboardingWizard';

type Step = 'found' | 'name' | 'kind' | 'uses' | 'code' | 'businessName' | 'businessType' | 'freedom' | 'claude';

const KINDS = ['business', 'coder', 'creator', 'student', 'personal'] as const;
const USES = ['app', 'website', 'design', 'game', 'automate', 'business', 'research'] as const;
/** Uses that end up as files in a folder of the owner's. */
const BUILDS = ['app', 'website', 'game', 'automate'];
const NOBODY: [] = [];

/**
 * The first launch: only Michael is in the office, and he asks the owner about
 * themself, one question at a time. Nobody else is hired here; the answers go
 * to every agent (shared/ownerAnswers.ts), and Michael brings people in when
 * there is work. Adding another business uses OnboardingWizard.
 */
export function MichaelSetup({ onComplete }: { onComplete: (config: HarnessConfig) => void }) {
  const { t } = useTranslation();
  const godName = useResolvedGodName();

  // An office already on this computer (a reinstall): offer to go on with it.
  // Undefined until looked, so the conversation never changes under the owner.
  const [found, setFound] = useState<{ path: string; record: OfficeRecord } | null | undefined>();
  const [damagedCopy, setDamagedCopy] = useState<string | null>(null);
  const [packs, setPacks] = useState<OfficePack[]>([]);
  useEffect(() => {
    let alive = true;
    void window.cth.officeFind(DEFAULT_HOME)
      .then((f) => { if (alive) setFound(f.hasOffice && f.path && f.record && teamPlanFromRecord(f.record).ok ? { path: f.path, record: f.record } : null); })
      .catch(() => { if (alive) setFound(null); });
    void window.cth.damagedConfigCopy?.().then((p) => { if (alive) setDamagedCopy(p); }).catch(() => {});
    void window.cth.packsList().then((r) => { if (alive) setPacks(r.packs.map((p) => p.pack).filter((p) => p.businessType !== 'makers')); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const [resuming, setResuming] = useState<boolean | undefined>();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<{ id?: string; words: string } | undefined>();
  const [uses, setUses] = useState<string[]>([]);
  const [otherUse, setOtherUse] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [business, setBusiness] = useState<{ type?: string; words: string } | undefined>();
  const [autoMode, setAutoMode] = useState<boolean | undefined>();

  /** The folder their code is in; '' when they have none yet. */
  const [code, setCode] = useState('');
  const builds = kind?.id === 'coder' || uses.some((u) => BUILDS.includes(u));
  const hasBusiness = kind?.id === 'business' || uses.includes('business');
  const steps = useMemo<Step[]>(() => [
    ...(found ? ['found' as const] : []),
    ...(resuming ? [] : ['name', 'kind', 'uses', ...(builds ? ['code' as const] : []), ...(hasBusiness ? ['businessName', 'businessType'] as const : [])] as Step[]),
    'freedom', 'claude'
  ], [found, resuming, builds, hasBusiness]);
  const [at, setAt] = useState(0);
  const step = steps[at];
  const next = () => { setError(undefined); setAt(at + 1); };

  const [engineReady, setEngineReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  // Folders the owner picked, only asked for when the suggested one can't be used.
  const [problem, setProblem] = useState<'home' | 'work' | undefined>();
  const [pickedHome, setPickedHome] = useState('');
  const [pickedWork, setPickedWork] = useState<string | undefined>();

  // Each new question is scrolled to, and its first control takes the focus.
  const current = useRef<HTMLDivElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'end' });
    current.current?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
  }, [step, found]);

  const useWords = [...USES.filter((u) => uses.includes(u)).map((u) => t(`onboarding.michael.uses.${u}`)), ...(otherUse.trim() ? [otherUse.trim()] : [])];

  const fail = (message: string, where?: 'home' | 'work') => { setError(message); setProblem(where); setBusy(false); };

  const finish = async () => {
    setBusy(true);
    setError(undefined);
    setProblem(undefined);
    try {
      const rec = resuming ? found?.record : undefined;
      let home = found && resuming ? found.path : pickedHome;
      if (!resuming) {
        // A folder that already holds an office is never set up as a new one:
        // that would mix this team into it. A check that failed says nothing.
        const look = await window.cth.officeFind(home || DEFAULT_HOME).catch(() => null);
        if (home && !look) return fail(t('onboarding.resume.folderCheckFailed'), 'home');
        if (home && look?.hasOffice) return fail(t('onboarding.resume.folderInUse'), 'home');
        if (!home) home = look && !look.hasOffice ? DEFAULT_HOME : await firstFreeHome();
        if (!home) return fail(t('onboarding.errPickHome'), 'home');
      }
      const suggested = rec ? undefined : await window.cth.foldersSuggest(hasBusiness && businessName.trim() ? businessName.trim() : APP_NAME, [], pickedWork);
      if (suggested?.rootRefused) return fail(t('onboarding.team.errMichaelFolder'), 'work');
      // Only Michael: a new office starts with an empty team.
      const plan = rec ? teamPlanFromRecord(rec) : teamPlan([], {}, suggested, {});
      if (!plan.ok) return fail(t('onboarding.team.errNoFolders'), 'work');
      const ensure = await window.cth.ensureHarnessHome(home);
      if (!ensure.ok) {
        if (ensure.error) console.error('[setup] could not create the home folder:', ensure.error);
        return fail(t('onboarding.errCreateHome'), resuming ? undefined : 'home');
      }
      const failed = (await window.cth.foldersEnsure(plan.folders)).find((r): r is { ok: false; path: string; reason: string } => !r.ok);
      if (failed) return fail(t('onboarding.team.errFolder', { path: failed.path, reason: failed.reason }), resuming ? undefined : 'work');

      const config = await window.cth.getConfig();
      const godModel = providerPreset('claude').recommendedOrchestratorModel;
      const purpose: OfficePurpose = !hasBusiness ? 'projects' : uses.some((u) => u !== 'business' && u !== 'research') ? 'both' : 'business';
      const who: Partial<HarnessConfig> = rec ? {
        businessType: rec.businessType,
        businessName: rec.businessName,
        businessCity: rec.businessCity,
        companyProfile: rec.companyProfile
      } : {
        owner: cleanOwnerAnswers({ name, kind: kind?.words, uses: useWords }),
        officePurpose: purpose,
        projects: builds && code ? [{ id: newProjectId(folderName(code), []), name: folderName(code), folder: code, goal: useWords.join(', ') }] : undefined,
        businessType: hasBusiness ? business?.type : undefined,
        businessName: hasBusiness ? businessName.trim() || undefined : undefined,
        businessCity: undefined,
        companyProfile: hasBusiness
          ? cleanCompanyProfile({ timeZone: localTimeZone(), currency: localCurrency(), ...(business?.type ? {} : { industry: business?.words }) })
          : undefined
      };
      const saved = await window.cth.updateConfig({
        ...who,
        onboardingComplete: true,
        // The setup card and the tour show once, only in an office set up here.
        firstDay: { started: true },
        harnessHome: home,
        businessFolder: plan.business,
        businessTeam: plan.team,
        registeredRepos: plan.folders,
        // A new office never gets the Research and connectors update cards.
        research: { on: false, notice: false },
        connectorsMigrated: true,
        autoMode: autoMode ?? false,
        godProvider: 'claude',
        godModel,
        ...teamDefaultsFromMichael(config, 'claude', godModel)
      });
      setBusy(false);
      onComplete(saved);
    } catch (e) {
      console.error('[setup] finish failed:', e);
      fail(t('onboarding.errSaveSetup'));
    }
  };

  const chooseFolder = async () => {
    const res = await window.cth.chooseFolder();
    if (!res.ok) { if (res.error !== 'cancelled') setError(res.error); return; }
    if (problem === 'home') setPickedHome(res.path); else setPickedWork(res.path);
    setProblem(undefined);
    setError(undefined);
  };

  const chooseCode = async () => {
    const res = await window.cth.chooseFolder();
    if (!res.ok) { if (res.error !== 'cancelled') setError(res.error); return; }
    setCode(res.path);
    next();
  };

  const says = (s: Step): string => {
    switch (s) {
      case 'found': return t('onboarding.michael.ask.found', { godName, business: found?.record.businessName ?? t('onboarding.resume.unnamed') });
      case 'name': return found ? t('onboarding.michael.ask.nameAfterFound') : t('onboarding.michael.ask.name', { godName });
      case 'kind': return name.trim() ? t('onboarding.michael.ask.kind', { name: name.trim() }) : t('onboarding.michael.ask.kindNoName');
      case 'freedom': return resuming ? t('onboarding.michael.ask.freedomResuming') : t('onboarding.michael.ask.freedom');
      case 'claude': return resuming ? t('onboarding.michael.ask.claudeResuming') : t('onboarding.michael.ask.claude');
      default: return t(`onboarding.michael.ask.${s}`);
    }
  };
  const answered = (s: Step): string => {
    switch (s) {
      case 'found': return resuming ? t('onboarding.resume.continue') : t('onboarding.resume.startNew');
      case 'name': return name.trim() || t('onboarding.michael.skipped');
      case 'kind': return kind?.words ?? '';
      case 'uses': return useWords.join(', ');
      case 'code': return code || t('onboarding.michael.noCodeYet');
      case 'businessName': return businessName.trim() || t('onboarding.michael.noNameYet');
      case 'businessType': return business?.words ?? '';
      case 'freedom': return autoMode ? t('onboarding.michael.freedom.auto') : t('onboarding.michael.freedom.ask');
      default: return '';
    }
  };

  const controls = (s: Step): ReactNode => {
    switch (s) {
      case 'found': return (
        <Choices label={says(s)}>
          <PixelButton variant="primary" onClick={() => { setResuming(true); next(); }}>{t('onboarding.resume.continue')}</PixelButton>
          <PixelButton variant="secondary" onClick={() => { setResuming(false); next(); }}>{t('onboarding.resume.startNew')}</PixelButton>
        </Choices>
      );
      case 'name': return (
        <Say key={s} label={says(s)} placeholder={t('onboarding.michael.namePlaceholder')} initial={name}
          skip={t('onboarding.michael.skip')} onSay={(v) => { setName(v); next(); }} />
      );
      case 'kind': return (
        <>
          <Choices label={says(s)}>
            {KINDS.map((k) => (
              <Chip key={k} on={kind?.id === k} onClick={() => { setKind({ id: k, words: t(`onboarding.michael.kinds.${k}`) }); next(); }}>{t(`onboarding.michael.kinds.${k}`)}</Chip>
            ))}
          </Choices>
          <Say label={t('onboarding.michael.ownWords')} placeholder={t('onboarding.michael.ownWords')} initial={kind && !kind.id ? kind.words : ''} onSay={(v) => { setKind({ words: v }); next(); }} />
        </>
      );
      case 'uses': return (
        <form onSubmit={(e) => { e.preventDefault(); if (useWords.length) next(); }} style={column}>
          <Choices label={says(s)}>
            {USES.map((u) => (
              <Chip key={u} multi on={uses.includes(u)} onClick={() => setUses((l) => (l.includes(u) ? l.filter((x) => x !== u) : [...l, u]))}>{t(`onboarding.michael.uses.${u}`)}</Chip>
            ))}
          </Choices>
          <div style={sayRow}>
            <input className="cth-input" style={input} value={otherUse} maxLength={300} aria-label={t('onboarding.michael.otherUse')} placeholder={t('onboarding.michael.otherUse')} onChange={(e) => setOtherUse(e.target.value)} />
            <PixelButton type="submit" size="lg" disabled={!useWords.length}>{t('common.next')}</PixelButton>
          </div>
        </form>
      );
      case 'code': return (
        <>
          {error && <div role="alert" style={errorBox}>{error}</div>}
          <Choices label={says(s)}>
            <PixelButton size="lg" onClick={() => { void chooseCode(); }}>{t('onboarding.michael.chooseFolder')}</PixelButton>
            <PixelButton size="lg" variant="ghost" onClick={() => { setCode(''); next(); }}>{t('onboarding.michael.noCodeYet')}</PixelButton>
          </Choices>
        </>
      );
      case 'businessName': return (
        <Say key={s} label={says(s)} placeholder={t('onboarding.business.namePlaceholder')} initial={businessName}
          skip={t('onboarding.michael.noNameYet')} onSay={(v) => { setBusinessName(v); next(); }} />
      );
      case 'businessType': return (
        <>
          <Choices label={says(s)}>
            {packs.map((p) => (
              <Chip key={p.businessType} on={business?.type === p.businessType} onClick={() => { setBusiness({ type: p.businessType, words: p.displayName }); next(); }}>{p.displayName}</Chip>
            ))}
          </Choices>
          <Say label={t('onboarding.michael.ownWords')} placeholder={t('onboarding.michael.otherBusiness')} initial={business && !business.type ? business.words : ''} onSay={(v) => { setBusiness({ words: v }); next(); }} />
        </>
      );
      case 'freedom': return (
        <Choices label={says(s)}>
          <Chip on={autoMode === true} onClick={() => { setAutoMode(true); next(); }}>{t('onboarding.michael.freedom.auto')}</Chip>
          <Chip on={autoMode === false} onClick={() => { setAutoMode(false); next(); }}>{t('onboarding.michael.freedom.ask')}</Chip>
        </Choices>
      );
      case 'claude': return (
        <>
          <GetMichaelReady provider="claude" onReadyChange={setEngineReady} />
          {error && <div role="alert" style={errorBox}>{error}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <PixelButton size="lg" disabled={busy || !engineReady} onClick={() => { void finish(); }}>{busy ? t('common.saving') : t('engineSetup.openOffice')}</PixelButton>
            {!engineReady && <PixelButton size="lg" variant="ghost" disabled={busy} onClick={() => { void finish(); }}>{t('engineSetup.setUpLater')}</PixelButton>}
            {problem && <PixelButton size="lg" variant="secondary" disabled={busy} onClick={() => { void chooseFolder(); }}>{t('onboarding.michael.chooseFolder')}</PixelButton>}
          </div>
        </>
      );
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'var(--cth-bg)', display: 'flex', flexDirection: 'column' }}>
      <div className="cth-onb-glow is-studio" aria-hidden />
      <div className="cth-titlebar-drag" style={{ flexShrink: 0, height: 72, display: 'flex', alignItems: 'center', paddingInlineStart: isMac() ? 88 : 34, paddingInlineEnd: 34 }}>
        <AppLockup height={24} />
      </div>
      <div style={{
        flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 38.2fr) minmax(0, 61.8fr)', columnGap: 34,
        width: '100%', maxWidth: 1440, margin: '0 auto', padding: '8px 34px 34px', boxSizing: 'border-box'
      }}>
        <div role="region" aria-label={t('onboarding.michael.title', { godName })} style={{
          minHeight: 0, overflowY: 'auto', background: 'var(--cth-card)', borderRadius: 'var(--cth-r-2xl)',
          boxShadow: 'inset 0 0 0 1px var(--cth-line), var(--cth-shadow-lg)'
        }}>
          <div style={{ minHeight: '100%', boxSizing: 'border-box', padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {damagedCopy && (
              <div role="status" data-damaged-config style={{ borderRadius: 'var(--cth-r-md)', padding: '8px 10px', background: 'var(--cth-amber-soft)', color: 'var(--cth-amber-text)', fontSize: 14, lineHeight: '20px' }}>
                {t('onboarding.damagedConfig')}{' '}
                <span dir="ltr" style={{ fontFamily: 'var(--cth-font-mono)', wordBreak: 'break-all' }}>{damagedCopy}</span>
              </div>
            )}
            {found !== undefined && steps.slice(0, at).map((s, i) => (
              <div key={s} style={column}>
                <MichaelSays>{says(s)}</MichaelSays>
                <button type="button" disabled={busy} onClick={() => { setError(undefined); setProblem(undefined); setAt(i); }} aria-label={t('onboarding.michael.change', { answer: answered(s) })} title={t('onboarding.michael.changeTip')} style={ownerBubble}>{answered(s)}</button>
              </div>
            ))}
            {found !== undefined && (
              <div ref={current} key={step} className="cth-onb-studio-in" style={{ ...column, scrollMarginBottom: 22 }}>
                <div aria-live="polite"><MichaelSays>{says(step)}</MichaelSays></div>
                <div style={{ ...column, paddingInlineStart: 48 }}>{controls(step)}</div>
              </div>
            )}
            {/* A new computer: bring the office over instead (backup-restore.md). */}
            {found !== undefined && at === 0 && (
              <div style={{ marginTop: 'auto', paddingTop: 16, borderTop: '1px solid var(--cth-line)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 14, color: 'var(--cth-ink-2)' }}>{t('backup.moving')}</span>
                <BackupRestore restoreOnly hasOffice={false} />
              </div>
            )}
          </div>
        </div>
        <div className="cth-onb-studio-in" style={{ minWidth: 0, minHeight: 0 }}>
          <OnboardingStudio picked={NOBODY} unpicked={NOBODY} businessName={(hasBusiness && businessName.trim()) || t('onboarding.studio.yourOffice')} />
        </div>
      </div>
    </div>
  );
}

function MichaelSays({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', maxWidth: '92%' }}>
      <PersonAvatar who={{ id: 'god', character: 'michael', isGod: true }} size={36} />
      <div style={{
        minWidth: 0, padding: '10px 14px', fontSize: 14, lineHeight: '22px', color: 'var(--cth-ink)', overflowWrap: 'anywhere', whiteSpace: 'pre-line',
        background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line)', borderRadius: 'var(--cth-r-lg)', borderStartStartRadius: 4
      }}>{children}</div>
    </div>
  );
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  return <div role="group" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{children}</div>;
}

/** One answer to tap. `multi`: several can be on. */
function Chip({ on, multi, onClick, children }: { on: boolean; multi?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={multi ? on : undefined} onClick={onClick} style={{
      minHeight: 36, padding: '7px 14px', border: 'none', borderRadius: 999, cursor: 'pointer', textAlign: 'start',
      fontFamily: 'var(--cth-font-ui)', fontSize: 14, lineHeight: '20px', color: on ? 'var(--cth-indigo-text)' : 'var(--cth-ink)',
      background: on ? 'var(--cth-indigo-soft)' : 'var(--cth-card)',
      boxShadow: on ? 'inset 0 0 0 1.5px var(--cth-indigo)' : 'inset 0 0 0 1px var(--cth-line-input)'
    }}>{children}</button>
  );
}

/** A typed answer. `skip` is the way on without one. */
function Say({ label, placeholder, initial, skip, onSay }: { label: string; placeholder: string; initial: string; skip?: string; onSay: (v: string) => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState(initial);
  const submit = (e: FormEvent) => { e.preventDefault(); if (v.trim()) onSay(v.trim()); };
  return (
    <form onSubmit={submit} style={sayRow}>
      <input className="cth-input" style={input} value={v} maxLength={300} aria-label={label} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
      <PixelButton type="submit" size="lg" disabled={!v.trim()}>{t('common.next')}</PixelButton>
      {skip && <PixelButton size="lg" variant="ghost" onClick={() => onSay('')}>{skip}</PixelButton>}
    </form>
  );
}

const folderName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

const column = { display: 'flex', flexDirection: 'column', gap: 12 } as const;
const sayRow = { display: 'flex', gap: 8, alignItems: 'center' } as const;
const input = { flex: 1, minWidth: 0, height: 36, boxSizing: 'border-box', padding: '7px 10px', background: 'var(--cth-card)', border: 'none', fontFamily: 'var(--cth-font-ui)', fontSize: 14, color: 'var(--cth-ink)' } as const;
const ownerBubble = {
  alignSelf: 'flex-end', maxWidth: '84%', padding: '9px 13px', border: 'none', cursor: 'pointer', textAlign: 'start', overflowWrap: 'anywhere',
  fontFamily: 'var(--cth-font-ui)', fontSize: 14, lineHeight: '22px', color: 'var(--cth-ink)',
  background: 'var(--cth-neutral-soft)', borderRadius: 'var(--cth-r-lg)', borderEndEndRadius: 4
} as const;
const errorBox = {
  borderRadius: 'var(--cth-r-md)', padding: '6px 10px', background: 'var(--cth-coral-light)', boxShadow: 'inset 0 0 0 1px var(--cth-coral)',
  fontSize: 14, color: 'var(--cth-ink-900)', overflowWrap: 'anywhere'
} as const;
