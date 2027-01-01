import { useEffect, useRef, useState } from 'react';
import type { PhoneAnswerRequest, PhoneAnswerResponse, PhoneOption, PhoneQuestion } from '@shared/phoneApi';
import { PersonAvatar } from '@/scene/office/props';
import { W } from './words';

/** What is picked and typed so far, per question, so Later loses nothing. */
type Draft = { pick?: number; note?: string; writing?: boolean; parts?: Array<{ chip?: number; text?: string }> };

/** The one screen: one question at a time, its answers under the thumb. */
export function Questions({ questions, answer }: { questions: PhoneQuestion[]; answer: (r: PhoneAnswerRequest) => Promise<PhoneAnswerResponse> }) {
  const [order, setOrder] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // Being sent: it stays on screen even when the PC has already dropped it from the list.
  const [sending, setSending] = useState<PhoneQuestion | null>(null);
  const [failed, setFailed] = useState<{ id: string; why?: string } | null>(null);
  const [done, setDone] = useState('');
  // The next question's buttons sit where the last ones were: a double tap must not answer it unread.
  const [settled, setSettled] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  // A question keeps its turn: a new one goes to the back, never in front of the one being read.
  const ids = questions.map((q) => q.id);
  const line = [...order.filter((id) => ids.includes(id)), ...ids.filter((id) => !order.includes(id))];
  useEffect(() => { if (line.join('\n') !== order.join('\n')) setOrder(line); });
  const q = sending ?? questions.find((x) => x.id === line[0]);
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' });
    setSettled(false);
    const t = setTimeout(() => setSettled(true), 500);
    return () => clearTimeout(t);
  }, [q?.id]);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(''), 3000); return () => clearTimeout(t); }, [done]);

  const told = <p className={`pv-done${done ? ' pv-done-on' : ''}`} role="status">{done}</p>;
  if (!q) return <>{told}<div className="pv-empty"><h2>{W.empty.title}</h2><p>{W.empty.line}</p></div></>;

  const d = drafts[q.id] ?? {};
  const set = (p: Draft): void => setDrafts((all) => ({ ...all, [q.id]: { ...all[q.id], ...p } }));
  const run = async (r: Omit<PhoneAnswerRequest, 'questionId'>): Promise<void> => {
    if (!settled) return;
    setSending(q); setFailed(null); setDone('');
    try {
      const x = await answer({ questionId: q.id, ...r });
      if (!x.ok) { setFailed({ id: q.id, why: x.error }); return; }
      setOrder((o) => o.filter((id) => id !== q.id));
      setDone(x.already ? W.already : r.yes === undefined ? W.sent(q.from) : r.yes ? W.approved : W.declined);
    } catch { setFailed({ id: q.id }); } finally { setSending(null); }
  };

  const busy = !!sending;
  const parts = q.parts?.map((_, i) => d.parts?.[i] ?? {}) ?? [];
  const setPart = (i: number, p: { chip?: number; text?: string }): void => set({ parts: parts.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const note = d.note?.trim() || undefined;
  const ready = q.parts ? parts.every((p) => p.chip !== undefined || !!p.text?.trim()) : d.pick !== undefined || !!note;
  const send = (): void => void run(q.parts ? { parts: parts.map((p) => ({ chip: p.chip, text: p.text?.trim() || undefined })) } : { pick: d.pick, note });
  const who = q.from ?? W.someone;

  return (
    <>
      <div className="pv-scroll">
        <div ref={top} />
        {told}
        <div className="pv-who">
          <PersonAvatar who={{ id: who, name: who, character: who.toLowerCase(), isGod: q.boss }} size={34} />
          <b>{who}</b>
          {line.length > 1 && <button className="pv-link" disabled={busy} onClick={() => { setFailed(null); setOrder([...line.slice(1), line[0]]); }}>{W.later}</button>}
        </div>
        <h2 className="pv-q" id="pv-q">{q.q}</h2>
        {q.about && <p className="pv-about">{q.about}</p>}
        {q.parts?.map((p, i) => (
          <fieldset key={i} className="pv-part" disabled={busy}>
            <legend>{p.q}</legend>
            {p.options?.length ? <Options label={p.q} opts={p.options} cur={parts[i].chip} off={busy} set={(chip) => setPart(i, { chip })} /> : null}
            <textarea className="pv-input" rows={2} maxLength={2000} aria-label={`${p.q} ${W.answer}`} placeholder={p.options?.length ? W.own : W.answer} value={parts[i].text ?? ''} onChange={(e) => setPart(i, { text: e.target.value })} />
          </fieldset>
        ))}
        {!q.parts && !q.yesNo && (
          <>
            {q.options?.length ? <Options label={q.q} opts={q.options} cur={d.pick} off={busy} set={(pick) => set({ pick: pick === d.pick ? undefined : pick })} /> : null}
            {q.options?.length && !d.writing
              ? <button className="pv-link" disabled={busy} onClick={() => set({ writing: true })}>{d.pick === undefined ? W.own : W.note}</button>
              : <textarea className="pv-input" rows={3} maxLength={4000} aria-labelledby="pv-q" placeholder={W.answer} autoFocus={!!d.writing} disabled={busy} value={d.note ?? ''} onChange={(e) => set({ note: e.target.value })} />}
          </>
        )}
      </div>
      <div className="pv-foot">
        {failed?.id === q.id && <p className="pv-bad" role="alert">{W.failed(failed.why)}</p>}
        {q.yesNo ? (
          <div className="pv-two">
            <button className="pv-btn pv-btn-2" disabled={busy} onClick={() => void run({ yes: false })}>{W.decline}</button>
            <button className="pv-btn" disabled={busy} onClick={() => void run({ yes: true })}>{busy ? W.sending : W.approve}</button>
          </div>
        ) : <button className="pv-btn" disabled={!ready || busy} onClick={send}>{busy ? W.sending : W.send}</button>}
      </div>
    </>
  );
}

function Options({ label, opts, cur, off, set }: { label: string; opts: PhoneOption[]; cur?: number; off: boolean; set: (i: number) => void }) {
  return (
    <div className="pv-opts" role="group" aria-label={label}>
      {opts.map((o, i) => (
        <button key={i} type="button" aria-pressed={cur === i} disabled={off} className="pv-opt" onClick={() => set(i)}>
          <span className="pv-opt-l">{o.label}{o.recommended && <small>{W.suggested}</small>}</span>
          {o.note && <span className="pv-opt-n">{o.note}</span>}
        </button>
      ))}
    </div>
  );
}
