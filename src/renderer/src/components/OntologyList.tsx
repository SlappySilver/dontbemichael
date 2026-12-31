import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { InfoTip } from './InfoTip';
import { fieldLabel, groupName, hint } from './fieldText';
import { useStore } from '@/store/store';
import { refreshOntology, useNeedsYou } from '@/shell/useNeedsYou';
import { openAskIndexes } from '@shared/askMeRouting';
import { itemLine, ontologyAsk, type ApprovedItem, type OntologyKind, type PastItem } from '@shared/ontology';
import { OntologyFieldsForm, fieldsOf, formFrom, formReady, useDay, whoSaid, type FormValues } from './OntologyCard';

/**
 * The business dictionary in Settings (docs/designs/office-ontology.md,
 * section 4): the owner's approved terms, relationships and rules, each with
 * who said it behind an info icon, and the owner's own edits, which apply at
 * once: edit or rename, merge two terms, retire, and each item's past versions.
 * Drafts are decided on their Needs you cards; a pill says how many wait.
 */

const GROUPS: Array<{ kind: OntologyKind; key: 'terms' | 'relations' | 'rules' }> = [
  { kind: 'term', key: 'terms' },
  { kind: 'relation', key: 'relations' },
  { kind: 'rule', key: 'rules' }
];

export function OntologyList({ onOpenNeedsYou }: {
  /** Close Settings and open Needs you at this card; absent, the pill is text. */
  onOpenNeedsYou?: (taskId: string) => void;
}) {
  const { t } = useTranslation();
  const { ontology, tasks } = useNeedsYou();
  useEffect(() => { refreshOntology(); }, []);
  const approved = ontology?.approved ?? [];
  const waiting = ontology?.drafts.length ?? 0;
  // The first dictionary card on Needs you, if Michael has raised one.
  const cardId = tasks.find((task) => openAskIndexes(task.humanQA).some((i) => ontologyAsk(task.humanQA?.[i] as { kind?: unknown; ontology?: unknown } | undefined)))?.id;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h3 style={{ ...groupName, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {t('ontology.list.title')}<InfoTip text={t('ontology.list.tip')} />
        {waiting > 0 && (cardId && onOpenNeedsYou ? (
          <button type="button" onClick={() => onOpenNeedsYou(cardId)} aria-label={t('ontology.list.waitingOpen', { count: waiting })} style={{ ...pill, border: 'none', cursor: 'pointer' }}>
            {t('ontology.list.waiting', { count: waiting })}
          </button>
        ) : (
          <span style={pill}>{t('ontology.list.waiting', { count: waiting })}</span>
        ))}
      </h3>
      {GROUPS.map((g) => (
        <Group key={g.kind} kind={g.kind} title={t(`ontology.list.${g.key}`)} items={approved.filter((i) => i.kind === g.kind)} approved={approved} history={ontology?.history ?? []} />
      ))}
    </div>
  );
}

function Group({ kind, title, items, approved, history }: { kind: OntologyKind; title: string; items: ApprovedItem[]; approved: ApprovedItem[]; history: PastItem[] }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [values, setValues] = useState<FormValues>(() => formFrom());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const terms = approved.filter((i) => i.kind === 'term');
  const needTerms = kind === 'relation' && terms.length === 0;
  const sorted = kind === 'term' ? [...items].sort((a, b) => a.name.localeCompare(b.name)) : items;

  const add = async (): Promise<void> => {
    if (busy || !formReady(kind, values, true)) return;
    setBusy(true);
    setError(null);
    const r = await window.cth.ontologyAdd(kind, fieldsOf(kind, values, true)).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setError(t(r?.error === 'invalid' ? 'ontology.list.invalid' : 'ontology.list.failed')); return; }
    setAdding(false);
    setValues(formFrom());
    refreshOntology();
  };

  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <h4 style={{ ...fieldLabel, margin: 0 }}>{title}</h4>
        <span style={{ ...hint, flex: 1 }}>{items.length}</span>
        {!adding && (
          <PixelButton variant="secondary" size="sm" disabled={needTerms} title={needTerms ? t('ontology.list.needTerms') : undefined}
            ariaLabel={t(`ontology.list.add.${kind}`)} onClick={() => { setValues(formFrom()); setError(null); setAdding(true); }}>
            {t('ontology.list.addButton')}
          </PixelButton>
        )}
      </div>
      {adding && (
        <div style={{ padding: '10px 12px', marginBottom: 6, borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-card)' }}>
          <OntologyFieldsForm kind={kind} values={values} onChange={setValues} disabled={busy} terms={kind === 'relation' ? terms : undefined} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
            <PixelButton variant="primary" size="sm" disabled={busy || !formReady(kind, values, true)} onClick={() => void add()}>{t('ontology.list.save')}</PixelButton>
            <button type="button" disabled={busy} onClick={() => { setAdding(false); setError(null); }} style={quietLink}>{t('ontology.list.cancel')}</button>
          </div>
          {error && <div role="alert" style={errorLine}>{error}</div>}
        </div>
      )}
      {sorted.length === 0 ? (
        <div style={hint}>{needTerms ? t('ontology.list.needTerms') : t('ontology.list.none')}</div>
      ) : (
        <ul role="list" style={{ listStyle: 'none', margin: 0, padding: 0, borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-card)' }}>
          {sorted.map((item, i) => (
            <Row key={item.id} item={item} first={i === 0} approved={approved} past={history.filter((h) => h.id === item.id)} history={history} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ item, first, approved, past, history }: { item: ApprovedItem; first: boolean; approved: ApprovedItem[]; past: PastItem[]; history: PastItem[] }) {
  const { t } = useTranslation();
  const day = useDay();
  const agents = useStore((s) => s.agents);
  const restorable = useStore((s) => s.restorableAgents);
  const memberName = (id: string): string | undefined => agents.find((a) => a.id === id)?.name ?? restorable.find((a) => a.id === id)?.name;
  const [mode, setMode] = useState<'view' | 'edit' | 'merge' | 'retire'>('view');
  const [showHistory, setShowHistory] = useState(false);
  const [values, setValues] = useState<FormValues>(() => formFrom(item));
  const [into, setInto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const others = approved.filter((i) => i.kind === 'term' && i.id !== item.id);
  // Relationships name terms that may be retired since: read names from history too.
  const named = [...approved, ...history];
  const title = item.kind === 'term' ? item.name : itemLine(item, named);
  const line = item.kind === 'term' ? item.definition : undefined;
  const said = [
    ...item.evidence.slice(-3).map((e) => t('ontology.list.saidBy', { name: whoSaid(e, memberName, (k) => t(k)), date: day(e.at), quote: e.quote })),
    ...(item.kind === 'term' && item.foundation ? [t('ontology.list.ourValue')] : [])
  ].join(' ');

  const run = async (call: () => Promise<{ ok: boolean; error?: string } | null>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await call().catch(() => null);
    setBusy(false);
    if (!r?.ok) { setError(t(r?.error === 'invalid' ? 'ontology.list.invalid' : r?.error === 'gone' ? 'ontology.list.gone' : 'ontology.list.failed')); refreshOntology(); return; }
    setMode('view');
    refreshOntology();
  };
  const closeMode = (): void => { setMode('view'); setError(null); };

  return (
    <li style={{ padding: '8px 10px', borderTop: first ? 'none' : '1px solid var(--cth-line)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span dir="auto" style={{ fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink)', overflowWrap: 'anywhere' }}>{title}</span>
            {said && <InfoTip text={said} label={t('ontology.list.whoLabel', { name: item.name })} />}
          </div>
          {line && <div dir="auto" title={line} style={{ ...hint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{line}</div>}
        </div>
        {mode === 'view' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, paddingTop: 1 }}>
            <button type="button" onClick={() => { setValues(formFrom(item)); setMode('edit'); }} aria-label={t('ontology.list.editAria', { name: title })} style={quietLink}>{t('ontology.list.edit')}</button>
            {item.kind === 'term' && others.length > 0 && (
              <button type="button" onClick={() => { setInto(''); setMode('merge'); }} aria-label={t('ontology.list.mergeAria', { name: title })} style={quietLink}>{t('ontology.list.merge')}</button>
            )}
            <button type="button" onClick={() => setMode('retire')} aria-label={t('ontology.list.retireAria', { name: title })} style={quietLink}>{t('ontology.list.retire')}</button>
          </div>
        )}
      </div>
      {mode === 'edit' && (
        <div style={{ marginTop: 8 }}>
          <OntologyFieldsForm kind={item.kind} values={values} onChange={setValues} disabled={busy} />
          <div style={actions}>
            <PixelButton variant="primary" size="sm" disabled={busy || !formReady(item.kind, values)} onClick={() => void run(() => window.cth.ontologyEdit(item.id, fieldsOf(item.kind, values)))}>{t('ontology.list.save')}</PixelButton>
            <button type="button" disabled={busy} onClick={closeMode} style={quietLink}>{t('ontology.list.cancel')}</button>
          </div>
        </div>
      )}
      {mode === 'merge' && (
        <div style={actions}>
          <select className="cth-input" value={into} disabled={busy} onChange={(e) => setInto(e.target.value)} aria-label={t('ontology.list.mergeAria', { name: title })} style={selectStyle}>
            <option value="">{t('ontology.card.pickTerm')}</option>
            {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <PixelButton variant="primary" size="sm" disabled={busy || !into} onClick={() => void run(() => window.cth.ontologyMerge(item.id, into))}>{t('ontology.card.merge')}</PixelButton>
          <button type="button" disabled={busy} onClick={closeMode} style={quietLink}>{t('ontology.list.cancel')}</button>
        </div>
      )}
      {mode === 'retire' && (
        <div role="group" aria-label={t('ontology.list.retireConfirm', { name: title })} style={{ ...actions, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, color: 'var(--cth-ink)' }}>{t('ontology.list.retireConfirm', { name: title })}</span>
          {item.kind === 'term' && <InfoTip text={t('ontology.list.retireTermTip')} />}
          <PixelButton variant="destructive" size="sm" disabled={busy} onClick={() => void run(() => window.cth.ontologyRetire(item.id))}>{t('ontology.list.retireYes')}</PixelButton>
          <button type="button" disabled={busy} onClick={closeMode} style={quietLink}>{t('ontology.list.cancel')}</button>
        </div>
      )}
      {error && <div role="alert" style={errorLine}>{error}</div>}
      {past.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <button type="button" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)} style={{ ...quietLink, fontSize: 12 }}>
            {t('ontology.list.history', { count: past.length })}
          </button>
          {showHistory && (
            <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: '0 0 0 10px', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {[...past].sort((a, b) => b.until.localeCompare(a.until)).map((h, i) => (
                <li key={i} style={{ fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-2)' }}>
                  <span style={{ color: 'var(--cth-ink-3)' }}>{t('ontology.list.until', { date: day(h.until), why: t(`ontology.list.why.${h.why}`) })}</span>{' '}
                  <span dir="auto">{itemLine(h, named)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

const pill: CSSProperties = {
  /* style-guard: micro */
  display: 'inline-flex', alignItems: 'center', fontFamily: 'var(--cth-font-ui)', fontSize: 12, fontWeight: 600, letterSpacing: 0,
  padding: '1px 8px', borderRadius: 'var(--cth-r-pill)', background: 'var(--cth-amber-soft)', color: 'var(--cth-amber-text)'
};
const quietLink: CSSProperties = {
  padding: 0, border: 'none', background: 'transparent', cursor: 'pointer',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12, color: 'var(--cth-indigo-text)'
};
const actions: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 };
const errorLine: CSSProperties = { marginTop: 6, fontSize: 12, color: 'var(--cth-coral-text)' };
const selectStyle: CSSProperties = {
  height: 30, padding: '5px 8px', border: 'none', background: 'var(--cth-card)', maxWidth: '100%',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12.5, color: 'var(--cth-ink)', outline: 'none'
};
