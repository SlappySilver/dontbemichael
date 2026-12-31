import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { AgentAvatar } from './AgentAvatar';
import { FileText } from './FileChip';
import { InfoTip } from './InfoTip';
import { askedAgo } from './askHeadline';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { refreshNeedsYou } from '@/shell/useNeedsYou';
import { QUESTIONS_PER_PAGE } from './AskAnswerFields';
import {
  DEFINITION_MAX, NAME_MAX, RULE_MAX, SEED_TYPES, cardPage, itemLine, skipAheadPage, relationSentence, termNamed,
  type ApprovedItem, type DraftItem, type OntologyEvidence, type OntologyFields, type OntologyKind, type OntologyView
} from '@shared/ontology';

/**
 * One business dictionary card in Needs you (docs/designs/office-ontology.md,
 * section 2.3): each candidate the card decides, in plain words, with who said
 * it, when and their words, and Approve, Edit, Merge into and Reject. Nothing
 * is picked or focused for the owner, and Enter does nothing until a button is.
 *
 * The app applies each decision at once (ontology:decide). When every
 * candidate on the card is decided, here or elsewhere, the card is answered
 * like any Ask me reply, so Michael closes it.
 */

type Decision = { how: 'approved' | 'rejected' | 'elsewhere' } | { how: 'merged'; into: string };

export function OntologyCard({ ids, rowKey, taskId, title, q, askedAt, raiserId, raiserName, chipStyle, areaName, hidden = false, ontology, memberName, isMichael, onAnswer }: {
  /** The candidate ids the card decides: one, or a daily list. */
  ids: string[];
  rowKey: string;
  taskId: string;
  title: string;
  /** Michael's line on what it would add or change. */
  q: string;
  askedAt?: string;
  raiserId?: string;
  raiserName?: string;
  chipStyle: CSSProperties;
  areaName?: string;
  /** Hidden by the board's department filter: kept mounted, drawn nowhere. */
  hidden?: boolean;
  ontology: OntologyView | null;
  memberName: (id: string) => string | undefined;
  /** Whether an id is Michael's, who relays the owner's words. */
  isMichael?: (id: string) => boolean;
  /** Answer the card like any Ask me reply; resolves false when the card did not take it. */
  onAnswer: (text: string) => Promise<boolean>;
}) {
  const { t, i18n } = useTranslation();
  const godName = useResolvedGodName();
  const [decided, setDecided] = useState<Record<string, Decision>>({});
  // Names seen for each candidate, so one decided elsewhere still reads by name.
  const names = useRef<Record<string, string>>({});
  for (const d of ontology?.drafts ?? []) if (ids.includes(d.id)) names.current[d.id] = d.name;
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'failed'>('idle');
  const sent = useRef(false);
  const loaded = !!ontology;
  const open = (id: string): DraftItem | undefined => ontology?.drafts.find((d) => d.id === id);
  // A candidate no longer among the drafts was decided: here, or elsewhere.
  const outcome = (id: string): Decision | null => decided[id] ?? (loaded && !open(id) ? { how: 'elsewhere' } : null);
  const allDone = loaded && ids.every((id) => outcome(id) !== null);
  const decidedHere = ids.some((id) => decided[id] && decided[id].how !== 'elsewhere');

  // Three to decide at a time, as a card's questions (owner, 2026-12-08: a
  // daily list of 15 was a lot to face). A decided item leaves the card at
  // once, since nothing more can be done with it, and the next one takes its
  // place; the count says how many are decided. Next skips ahead and comes
  // back round to the ones skipped.
  const pending = loaded ? ids.filter((id) => outcome(id) === null && !!open(id)) : [];
  const [page, setPage] = useState<string[]>([]);
  const held = page.filter((id) => ids.includes(id));
  const shown = cardPage(ids, held, pending, QUESTIONS_PER_PAGE);
  const shownKey = shown.join('\n');
  useEffect(() => {
    if (shownKey !== page.join('\n')) setPage(shown);
    // shown is derived from page and the outcomes; its key says when it moved.
  }, [shownKey]);
  const later = pending.filter((id) => !shown.includes(id));
  const skipAhead = (): void => setPage(skipAheadPage(ids, shown, pending, QUESTIONS_PER_PAGE));
  const doneCount = loaded ? ids.length - pending.length : 0;

  const nameOf = (id: string): string => names.current[id] ?? t('ontology.card.unnamed');
  const summary = (): string => ids.map((id) => {
    const o = outcome(id) ?? { how: 'elsewhere' as const };
    const name = nameOf(id);
    return o.how === 'merged' ? t('ontology.card.answer.merged', { name, into: o.into }) : t(`ontology.card.answer.${o.how}`, { name });
  }).join('\n');

  const send = async (): Promise<void> => {
    if (sent.current) return;
    sent.current = true;
    setSendState('sending');
    const ok = await onAnswer(summary()).catch(() => false);
    if (ok) return;
    sent.current = false;
    setSendState('failed');
  };
  // Every candidate decided, at least one on this card: the card is answered.
  // One decided only elsewhere waits for the owner's Tell button instead.
  useEffect(() => {
    if (allDone && decidedHere && !sent.current && sendState === 'idle') void send();
    // send reads the latest state; only these decide when it runs.
  }, [allDone, decidedHere, sendState]);

  const ago = askedAgo(askedAt, Date.now(), i18n.language, t('askMe.justNow'));
  return (
    <section role="group" aria-label={areaName ? `${title}, ${t('askMe.areaQuestion', { dept: areaName })}` : title} data-askme-id={taskId}
      data-askme-hidden={hidden || undefined} className="cth-askme-card is-open"
      style={{ ...cardStyle, ...(hidden ? { display: 'none' } : {}) }}>
      <div style={{ fontFamily: 'var(--cth-font-ui)', fontSize: 14, fontWeight: 600, lineHeight: '19px', letterSpacing: '-0.01em', color: 'var(--cth-ink)' }}>{title}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 6, flexWrap: 'wrap' }}>
        {raiserName && (
          <span style={chipStyle} title={areaName ? t('askMe.areaQuestionFrom', { dept: areaName, name: raiserName }) : undefined}>
            <AgentAvatar id={raiserId} name={raiserName} size={16} />{raiserName}
            {areaName && <span className="cth-sr-only">, {t('askMe.areaQuestion', { dept: areaName })}</span>}
          </span>
        )}
        {ago && <span style={{ fontSize: 12, color: 'var(--cth-ink-3)' }}>{ago}</span>}
      </div>
      {q.trim() && (
        <div className="cth-askme-q" style={{ margin: '10px 0 0', fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)' }}>
          <FileText source={q} who={{ raisedBy: raiserId }} />
        </div>
      )}
      {!loaded && <div role="status" style={{ marginTop: 10, fontSize: 12, color: 'var(--cth-ink-3)' }}>{t('ontology.card.loading')}</div>}
      {loaded && shown.map((id) => {
        const draft = open(id);
        return draft && (
          <CandidateBlock key={id} draft={draft} view={ontology} memberName={memberName} isMichael={isMichael}
            onDecided={(d) => { setDecided((m) => ({ ...m, [id]: d })); refreshNeedsYou(); }} />
        );
      })}
      {loaded && ids.length > 1 && !allDone && (
        <div data-ontology-pages style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
          <span aria-live="polite" style={{ flex: 1, fontSize: 12, color: 'var(--cth-ink-3)' }}>
            {t('ontology.card.progress', { done: doneCount, total: ids.length })}
          </span>
          {later.length > 0 && (
            <button type="button" onClick={skipAhead} style={pageBtn}>
              {t('askMe.questionsNext', { count: Math.min(QUESTIONS_PER_PAGE, later.length) })}
            </button>
          )}
        </div>
      )}
      {allDone && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
          <span role="status" style={{ fontSize: 12, color: 'var(--cth-ink-3)' }}>
            {sendState === 'sending' ? t('askMe.sending') : t('ontology.card.allDone')}
          </span>
          {(!decidedHere || sendState === 'failed') && sendState !== 'sending' && (
            <PixelButton variant="secondary" size="sm" onClick={() => void send()} style={{ height: 30 }}>
              {t('ontology.card.tellGod', { godName })}
            </PixelButton>
          )}
        </div>
      )}
      {sendState === 'failed' && <div role="alert" style={{ marginTop: 6, fontSize: 12, lineHeight: '15px', color: 'var(--cth-coral-text)' }}>{t('ontology.card.sendFailed', { godName })}</div>}
    </section>
  );
}

const pageBtn: CSSProperties = {
  // The pager's Next, as on a card's questions (AskAnswerFields).
  height: 26, padding: '0 10px', border: 'none', borderRadius: 'var(--cth-r-pill)', background: 'var(--cth-neutral-soft)', cursor: 'pointer',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12, fontWeight: 600, color: 'var(--cth-ink)'
};

/** One candidate: what it would add or change, who said it, and the four buttons. */
function CandidateBlock({ draft, view, memberName, isMichael, onDecided }: {
  draft: DraftItem;
  view: OntologyView;
  memberName: (id: string) => string | undefined;
  isMichael?: (id: string) => boolean;
  onDecided: (d: Decision) => void;
}) {
  const { t } = useTranslation();
  const day = useDay();
  const [mode, setMode] = useState<'view' | 'edit' | 'merge' | 'reject'>('view');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [into, setInto] = useState('');
  const [values, setValues] = useState<FormValues>(() => formFrom(draft));
  const approved = view.approved;
  const target = draft.target ? approved.find((i) => i.id === draft.target) : undefined;
  const terms = approved.filter((i) => i.kind === 'term');
  // "You said this" for the owner's words as you or Michael passed them on; a
  // teammate quoting a message of yours says it cites it, since the quote is in
  // the teammate's words (ship review).
  const ownerSaid = draft.evidence.some((e) => e.source === 'owner' && (e.by === 'owner' || !!isMichael?.(e.by)));
  const citesOwner = !ownerSaid && draft.evidence.some((e) => e.source === 'owner');
  const oneSource = draft.kind === 'relation' || (draft.evidence.length === 1 && draft.evidence[0].source === 'member');
  const canMerge = draft.kind === 'term' && draft.op === 'add' && terms.length > 0;
  // A likely duplicate: an approved term already answering to this name or an alias.
  const match = draft.kind === 'term' && draft.op === 'add'
    ? terms.find((term) => [draft.name, ...(draft.aliases ?? [])].some((n) => termNamed(term, n))) : undefined;

  const decide = async (action: 'approve' | 'reject' | 'merge', fields?: Record<string, unknown>, mergeInto?: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await window.cth.ontologyDecide(draft.id, action, fields, mergeInto).catch(() => null);
    setBusy(false);
    if (r?.ok) {
      onDecided(action === 'merge' ? { how: 'merged', into: terms.find((x) => x.id === mergeInto)?.name ?? '' } : { how: action === 'approve' ? 'approved' : 'rejected' });
      return;
    }
    if (r?.error === 'gone') { onDecided({ how: 'elsewhere' }); return; }
    setError(r?.error === 'invalid' ? t('ontology.card.invalid') : t('ontology.card.failed'));
  };

  return (
    <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-bg)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={tag}>{t(`ontology.kind.${draft.kind}`)}</span>
        {draft.op !== 'add' && <span style={tag}>{t(`ontology.card.op.${draft.op}`)}</span>}
        {(ownerSaid || citesOwner) && <span style={{ ...tag, background: 'var(--cth-indigo-soft)', color: 'var(--cth-indigo-text)' }}>{t(ownerSaid ? 'ontology.card.youSaid' : 'ontology.card.citesYou')}</span>}
        {draft.conflict && <span style={{ ...tag, background: 'var(--cth-amber-soft)', color: 'var(--cth-amber-text)' }}>{t('ontology.card.conflict')}</span>}
      </div>
      <ItemWords draft={draft} target={target} approved={approved} />
      {draft.need && (
        <div style={{ marginTop: 6, fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-2)' }}>
          <span style={{ color: 'var(--cth-ink-3)' }}>{t('ontology.card.needLabel')}</span>{' '}<span dir="auto">{draft.need}</span>
        </div>
      )}
      {match && <div style={muted}>{t('ontology.card.mayMatch', { name: match.name })}</div>}
      <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {draft.evidence.slice(0, EVIDENCE_SHOWN).map((e, i) => (
          <li key={i} style={{ fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-2)' }}>
            <span style={{ color: 'var(--cth-ink-3)' }}>{t('ontology.card.saidBy', { name: whoSaid(e, memberName, (k) => t(k)), date: day(e.at) })}</span>
            {' '}<InfoTip text={t('ontology.card.refTip', { ref: e.ref })} label={t('ontology.card.refLabel')} />
            <div dir="auto" style={{ marginTop: 1, color: 'var(--cth-ink)' }}>{t('ontology.card.quote', { quote: e.quote })}</div>
          </li>
        ))}
        {draft.evidence.length > EVIDENCE_SHOWN && (
          <li style={{ fontSize: 12, color: 'var(--cth-ink-3)' }}>{t('ontology.card.moreSources', { count: draft.evidence.length - EVIDENCE_SHOWN })}</li>
        )}
      </ul>
      {oneSource && <div style={muted}>{t('ontology.card.oneSource')}</div>}
      {mode === 'edit' && (
        <div style={{ marginTop: 10 }}>
          <OntologyFieldsForm kind={draft.kind} values={values} onChange={setValues} disabled={busy} />
        </div>
      )}
      {mode === 'merge' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <select className="cth-input" value={into} disabled={busy} onChange={(e) => setInto(e.target.value)} aria-label={t('ontology.card.pickTerm')} style={selectStyle}>
            <option value="">{t('ontology.card.pickTerm')}</option>
            {terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
          </select>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
        {mode === 'view' && <>
          <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void decide('approve')}>{t('ontology.card.approve')}</PixelButton>
          {draft.op !== 'retire' && <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => { setValues(formFrom(draft)); setMode('edit'); }}>{t('ontology.card.edit')}</PixelButton>}
          {canMerge && <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => { setInto(match?.id ?? ''); setMode('merge'); }}>{t('ontology.card.mergeInto')}</PixelButton>}
          <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => { setWhy(''); setMode('reject'); }}>{t('ontology.card.reject')}</PixelButton>
        </>}
        {mode === 'reject' && <>
          <input className="cth-input" value={why} disabled={busy} maxLength={200} onChange={(e) => setWhy(e.target.value)}
            placeholder={t('ontology.card.whyPlaceholder')} aria-label={t('ontology.card.whyLabel')} style={{ ...selectStyle, flex: '1 1 220px', minWidth: 0 }} />
          <InfoTip text={t('ontology.card.whyTip')} label={t('ontology.card.whyLabel')} />
          <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void decide('reject', why.trim() ? { why: why.trim() } : undefined)}>{t('ontology.card.reject')}</PixelButton>
          <button type="button" disabled={busy} onClick={() => { setMode('view'); setError(null); }} style={quietLink}>{t('ontology.card.cancel')}</button>
        </>}
        {mode === 'edit' && <>
          <PixelButton variant="secondary" size="sm" disabled={busy || !formReady(draft.kind, values)} onClick={() => void decide('approve', fieldsOf(draft.kind, values))}>{t('ontology.card.saveApprove')}</PixelButton>
          <button type="button" disabled={busy} onClick={() => { setMode('view'); setError(null); }} style={quietLink}>{t('ontology.card.cancel')}</button>
        </>}
        {mode === 'merge' && <>
          <PixelButton variant="secondary" size="sm" disabled={busy || !into} onClick={() => void decide('merge', undefined, into)}>{t('ontology.card.merge')}</PixelButton>
          <button type="button" disabled={busy} onClick={() => { setMode('view'); setError(null); }} style={quietLink}>{t('ontology.card.cancel')}</button>
        </>}
      </div>
      {error && <div role="alert" style={{ marginTop: 6, fontSize: 12, lineHeight: '15px', color: 'var(--cth-coral-text)' }}>{error}</div>}
    </div>
  );
}

/** What a candidate would add or change, in plain words. */
function ItemWords({ draft, target, approved }: { draft: DraftItem; target?: ApprovedItem; approved: ApprovedItem[] }) {
  const { t } = useTranslation();
  if (draft.op === 'retire') {
    return (
      <div style={{ marginTop: 6 }}>
        <div dir="auto" style={strong}>{target ? itemLine(target, approved) : draft.name}</div>
        <div style={muted}>{t('ontology.card.retireLine')}</div>
      </div>
    );
  }
  if (draft.op === 'change') {
    return (
      <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div><span style={lineLabel}>{t('ontology.card.now')}</span> <span dir="auto" style={{ fontSize: 12.5, color: 'var(--cth-ink-2)' }}>{target ? itemLine(target, approved) : ''}</span></div>
        <div><span style={lineLabel}>{t('ontology.card.proposed')}</span> <span dir="auto" style={{ fontSize: 12.5, color: 'var(--cth-ink)' }}>{itemLine(draft, approved)}</span></div>
      </div>
    );
  }
  if (draft.kind === 'term') {
    return (
      <div style={{ marginTop: 6 }}>
        <div dir="auto" style={strong}>{draft.name}</div>
        {draft.definition && <div dir="auto" style={{ marginTop: 2, fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink-2)' }}>{draft.definition}</div>}
      </div>
    );
  }
  return <div dir="auto" style={{ ...strong, marginTop: 6 }}>{draft.kind === 'rule' ? (draft.text || draft.name) : relationSentence(draft, approved)}</div>;
}

// ─── Shared with the Settings list (OntologyList.tsx) ──────────────────────

/** Sources shown on a card before "N more". */
const EVIDENCE_SHOWN = 3;

/** A date as "6 Dec 2026" in the app language. */
export function useDay(): (iso: string | undefined) => string {
  const { i18n } = useTranslation();
  return (iso) => {
    const d = new Date(iso ?? '');
    return Number.isFinite(d.getTime()) ? d.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  };
}

/** Who said it: "You" for the owner, else the member's name. */
export function whoSaid(e: OntologyEvidence, memberName: (id: string) => string | undefined, t: (k: string) => string): string {
  if (e.source === 'owner' && (e.by === 'owner' || !memberName(e.by))) return t('ontology.you');
  return memberName(e.by) ?? e.by;
}

/** The words an owner edits, as text in fields. */
export interface FormValues {
  name: string;
  definition: string;
  aliases: string;
  type: string;
  text: string;
  verb: string;
  many: boolean;
  subject: string;
  object: string;
}

export function formFrom(item?: Partial<OntologyFields>): FormValues {
  return {
    name: item?.name ?? '', definition: item?.definition ?? '', aliases: (item?.aliases ?? []).join(', '),
    type: item?.type && (SEED_TYPES as readonly string[]).includes(item.type) ? item.type : 'other',
    text: item?.text ?? '', verb: item?.verb ?? '', many: !!item?.many,
    subject: item?.subject ?? '', object: item?.object ?? ''
  };
}

/** The fields main reads for this kind. `withTerms` adds a relationship's two terms (a new one). */
export function fieldsOf(kind: OntologyKind, v: FormValues, withTerms = false): Record<string, unknown> {
  if (kind === 'term') {
    return { name: v.name.trim(), definition: v.definition.trim(), type: v.type, aliases: v.aliases.split(',').map((a) => a.trim()).filter(Boolean) };
  }
  if (kind === 'rule') return { text: v.text.trim() };
  return { verb: v.verb.trim(), many: v.many, ...(withTerms ? { subject: v.subject, object: v.object } : {}) };
}

/** Whether the fields hold enough to save. */
export function formReady(kind: OntologyKind, v: FormValues, withTerms = false): boolean {
  if (kind === 'term') return !!v.name.trim();
  if (kind === 'rule') return !!v.text.trim();
  return !!v.verb.trim() && (!withTerms || (!!v.subject && !!v.object));
}

/** The fields for one kind: a term's name, meaning, type and other words; a
 *  rule's words; a relationship's terms (when new), joining words and how many. */
export function OntologyFieldsForm({ kind, values, onChange, disabled, terms }: {
  kind: OntologyKind;
  values: FormValues;
  onChange: (v: FormValues) => void;
  disabled?: boolean;
  /** For a new relationship: the approved terms to pick from. */
  terms?: ApprovedItem[];
}) {
  const { t } = useTranslation();
  const id = useId();
  const set = (patch: Partial<FormValues>): void => onChange({ ...values, ...patch });
  const field = (key: string, label: string, control: React.ReactNode, tip?: string) => (
    <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
      <label htmlFor={`${id}-${key}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-2)' }}>
        {label}{tip && <InfoTip text={tip} />}
      </label>
      {control}
    </div>
  );
  if (kind === 'term') {
    return (
      <div style={formGrid}>
        {field('name', t('ontology.fields.name'), <input id={`${id}-name`} className="cth-input" value={values.name} disabled={disabled} maxLength={NAME_MAX} onChange={(e) => set({ name: e.target.value })} style={inputStyle} />)}
        {field('definition', t('ontology.fields.definition'), <textarea id={`${id}-definition`} className="cth-input" value={values.definition} disabled={disabled} maxLength={DEFINITION_MAX} rows={2} onChange={(e) => set({ definition: e.target.value })} style={{ ...inputStyle, height: 'auto', resize: 'vertical' }} />)}
        {field('type', t('ontology.fields.type'), (
          <select id={`${id}-type`} className="cth-input" value={values.type} disabled={disabled} onChange={(e) => set({ type: e.target.value })} style={selectStyle}>
            {SEED_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        ))}
        {field('aliases', t('ontology.fields.aliases'), <input id={`${id}-aliases`} className="cth-input" value={values.aliases} disabled={disabled} onChange={(e) => set({ aliases: e.target.value })} style={inputStyle} />, t('ontology.fields.aliasesTip'))}
      </div>
    );
  }
  if (kind === 'rule') {
    return (
      <div style={formGrid}>
        {field('text', t('ontology.fields.text'), <textarea id={`${id}-text`} className="cth-input" value={values.text} disabled={disabled} maxLength={RULE_MAX} rows={2} onChange={(e) => set({ text: e.target.value })} style={{ ...inputStyle, height: 'auto', resize: 'vertical' }} />)}
      </div>
    );
  }
  const termSelect = (key: 'subject' | 'object', label: string) => field(key, label, (
    <select id={`${id}-${key}`} className="cth-input" value={values[key]} disabled={disabled} onChange={(e) => set({ [key]: e.target.value } as Partial<FormValues>)} style={selectStyle}>
      <option value="">{t('ontology.card.pickTerm')}</option>
      {(terms ?? []).map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
    </select>
  ));
  return (
    <div style={formGrid}>
      {terms && termSelect('subject', t('ontology.fields.subject'))}
      {field('verb', t('ontology.fields.verb'), <input id={`${id}-verb`} className="cth-input" value={values.verb} disabled={disabled} maxLength={40} placeholder={t('ontology.fields.verbPlaceholder')} onChange={(e) => set({ verb: e.target.value })} style={inputStyle} />)}
      {field('many', t('ontology.fields.howMany'), (
        <select id={`${id}-many`} className="cth-input" value={values.many ? 'many' : 'one'} disabled={disabled} onChange={(e) => set({ many: e.target.value === 'many' })} style={selectStyle}>
          <option value="one">{t('ontology.fields.one')}</option>
          <option value="many">{t('ontology.fields.many')}</option>
        </select>
      ))}
      {terms && termSelect('object', t('ontology.fields.object'))}
    </div>
  );
}

const cardStyle: CSSProperties = {
  position: 'relative', flexShrink: 0,
  padding: '13px 14px 12px', borderRadius: 'var(--cth-r-xl)',
  background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line-2), var(--cth-shadow-md)'
};
const tag: CSSProperties = {
  fontSize: 12, fontWeight: 600, padding: '1px 7px', borderRadius: 'var(--cth-r-pill)',
  background: 'var(--cth-neutral-soft)', color: 'var(--cth-ink-2)'
};
const strong: CSSProperties = { fontSize: 13, fontWeight: 600, lineHeight: '18px', color: 'var(--cth-ink)', overflowWrap: 'anywhere' };
const muted: CSSProperties = { marginTop: 6, fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-3)' };
const lineLabel: CSSProperties = { fontSize: 12, color: 'var(--cth-ink-3)' };
const quietLink: CSSProperties = {
  padding: 0, border: 'none', background: 'transparent', cursor: 'pointer',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-ink-3)'
};
const formGrid: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 };
const inputStyle: CSSProperties = {
  width: '100%', boxSizing: 'border-box', height: 30, padding: '5px 8px', border: 'none',
  background: 'var(--cth-card)', fontFamily: 'var(--cth-font-ui)', fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)', outline: 'none'
};
const selectStyle: CSSProperties = { ...inputStyle, width: 'auto', maxWidth: '100%' };
