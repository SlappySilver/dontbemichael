import { useEffect, useRef, useState } from 'react';
import type { PhoneAnswerRequest, PhoneAnswerResponse, PhoneQuestion, PhoneSayResponse, PhoneSnapshot, PhoneTask, PhoneTaskStatus } from '@shared/phoneApi';
import { W } from './words';

const uid = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const hhmm = (at: string | number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/* ── Tasks ─────────────────────────────────────────────────────────────── */

const ORDER: PhoneTaskStatus[] = ['blocked', 'doing', 'checking', 'waiting', 'todo', 'done'];

export function Tasks({ snap, goQuestions }: { snap: PhoneSnapshot; goQuestions: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const name = (id?: string) => snap.members.find((m) => m.id === id)?.name;
  if (!snap.tasks.length) return <p className="pv-empty">{W.empty.tasks}</p>;
  return (
    <>
      {ORDER.map((st) => {
        const list = snap.tasks.filter((t) => t.status === st);
        if (!list.length) return null;
        const hide = st === 'done' && !showDone;
        return (
          <section key={st} className="pv-group" aria-label={W.task[st]}>
            <h2 className="pv-h"><span className={`pv-dot pv-dot-t-${st}`} aria-hidden="true" />{W.task[st]} <span className="pv-count">{list.length}</span></h2>
            {!hide && <ul className="pv-list">{list.map((t) => <TaskCard key={t.id} t={t} snap={snap} name={name} open={open === t.id} toggle={() => setOpen(open === t.id ? null : t.id)} goQuestions={goQuestions} />)}</ul>}
            {st === 'done' && <button className="pv-link" onClick={() => setShowDone(!showDone)}>{showDone ? W.doneLess : W.doneMore(list.length)}</button>}
          </section>
        );
      })}
    </>
  );
}

function TaskCard({ t, snap, name, open, toggle, goQuestions }: { t: PhoneTask; snap: PhoneSnapshot; name: (id?: string) => string | undefined; open: boolean; toggle: () => void; goQuestions: () => void }) {
  const asks = snap.questions.filter((q) => q.taskId === t.id).length;
  return (
    <li className="pv-card">
      <button className="pv-tap" aria-expanded={open} onClick={toggle}>
        <span className="pv-title">{t.title}</span>
        <span className="pv-meta"><span className="pv-mono">{t.id}</span>{name(t.assignee) && <span>{name(t.assignee)}</span>}{asks > 0 && <span className="pv-chip pv-chip-blocked">{W.questionFor}</span>}</span>
      </button>
      {open && (
        <dl className="pv-detail">
          <dt>Status</dt><dd>{W.task[t.status]}</dd>
          {name(t.assignee) && <><dt>{W.who}</dt><dd>{name(t.assignee)}</dd></>}
          {t.waitingOn && <><dt>{W.waitingOn}</dt><dd>{t.waitingOn}</dd></>}
          {t.result && <><dt>{W.result}</dt><dd>{t.result}</dd></>}
          {asks > 0 && <dd className="pv-full"><button className="pv-btn pv-btn-sm" onClick={goQuestions}>{W.answerIt}</button></dd>}
        </dl>
      )}
    </li>
  );
}

/* ── Questions ─────────────────────────────────────────────────────────── */

type Sent = { state: 'sending' | 'sent' | 'already' | 'failed'; req: PhoneAnswerRequest; q: PhoneQuestion };

export function Questions({ snap, answer }: { snap: PhoneSnapshot; answer: (r: PhoneAnswerRequest) => Promise<PhoneAnswerResponse> }) {
  const [sent, setSent] = useState<Record<string, Sent>>({});
  const run = async (q: PhoneQuestion, req: PhoneAnswerRequest) => {
    const set = (state: Sent['state']) => setSent((s) => ({ ...s, [q.id]: { state, req, q } }));
    set('sending');
    try { const r = await answer(req); set(r.already ? 'already' : r.ok ? 'sent' : 'failed'); } catch { set('failed'); }
  };
  // An answered question stays here with its result (the PC drops it from the list); it goes when you leave this place.
  const live = new Set(snap.questions.map((q) => q.id));
  const kept = Object.values(sent).filter((s) => !live.has(s.q.id)).map((s) => s.q);
  // Each question keeps its place, so "Sent" shows where the button was pressed.
  const order = useRef<string[]>([]);
  for (const q of snap.questions) if (!order.current.includes(q.id)) order.current.push(q.id);
  const all = [...snap.questions, ...kept].sort((a, b) => order.current.indexOf(a.id) - order.current.indexOf(b.id));
  if (!all.length) return <p className="pv-empty">{W.empty.questions}</p>;
  return <ul className="pv-list">{all.map((q) => <QuestionCard key={q.id} q={q} sent={sent[q.id]} run={(r) => run(q, r)} />)}</ul>;
}

function QuestionCard({ q, sent, run }: { q: PhoneQuestion; sent?: Sent; run: (r: PhoneAnswerRequest) => void }) {
  const [pick, setPick] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [parts, setParts] = useState<Array<{ chip?: number; text?: string }>>(() => (q.parts ?? []).map(() => ({})));
  const busy = sent?.state === 'sending' || sent?.state === 'sent' || sent?.state === 'already';
  const hasParts = !!q.parts?.length;
  const ready = hasParts ? parts.every((p) => p.chip !== undefined || !!p.text?.trim()) : pick !== null || !!note.trim();
  const send = () => run(hasParts
    ? { questionId: q.id, parts: parts.map((p) => ({ chip: p.chip, text: p.text?.trim() || undefined })), note: note.trim() || undefined }
    : { questionId: q.id, pick: pick ?? undefined, note: note.trim() || undefined });
  const Opts = ({ opts, cur, set }: { opts: NonNullable<PhoneQuestion['options']>; cur: number | null | undefined; set: (i: number) => void }) => (
    <div className="pv-opts" role="radiogroup">
      {opts.map((o, i) => (
        <button key={i} role="radio" aria-checked={cur === i} disabled={busy} className={`pv-opt${cur === i ? ' pv-opt-on' : ''}`} onClick={() => set(i)}>
          <span className="pv-opt-l">{o.label}{o.recommended && <span className="pv-chip pv-chip-working">{W.answer.recommended}</span>}</span>
          {o.note && <span className="pv-opt-n">{o.note}</span>}
        </button>
      ))}
    </div>
  );
  return (
    <li className="pv-card pv-q">
      <div className="pv-meta">{q.from && <span>{q.from}</span>}<span className="pv-mono">{q.taskId}</span>{q.askedAt && <span className="pv-mono">{hhmm(q.askedAt)}</span>}</div>
      <div className="pv-sub">{q.taskTitle}</div>
      <p className="pv-qtext">{q.q}</p>
      {hasParts ? q.parts!.map((p, i) => (
        <fieldset key={i} className="pv-part" disabled={busy}>
          <legend className="pv-qtext">{p.q}</legend>
          {p.options?.length ? <Opts opts={p.options} cur={parts[i].chip} set={(c) => setParts(parts.map((x, j) => (j === i ? { ...x, chip: c } : x)))} /> : null}
          <label className="pv-lab">{p.options?.length ? W.answer.typed : W.answer.write}
            <textarea className="pv-input" rows={2} maxLength={2000} value={parts[i].text ?? ''} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
          </label>
        </fieldset>
      )) : q.options?.length ? <Opts opts={q.options} cur={pick} set={setPick} /> : null}
      {!hasParts && (
        <label className="pv-lab">{q.options?.length ? W.answer.note : W.answer.write}
          <textarea className="pv-input" rows={2} maxLength={4000} disabled={busy} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      {sent?.state === 'sent' && <p className="pv-ok" role="status">{W.answer.sent}</p>}
      {sent?.state === 'already' && <p className="pv-warn" role="status">{W.answer.already}</p>}
      {sent?.state === 'failed' && <p className="pv-bad" role="alert">{W.answer.failed}</p>}
      {sent?.state !== 'sent' && sent?.state !== 'already' && (
        <button className="pv-btn" disabled={!ready || sent?.state === 'sending'} onClick={send}>
          {sent?.state === 'sending' ? W.answer.sending : sent?.state === 'failed' ? W.answer.retry : W.answer.send}
        </button>
      )}
    </li>
  );
}

/* ── Michael ───────────────────────────────────────────────────────────── */

export type Out = { id: string; text: string; state: 'sending' | 'sent' | 'failed'; why?: string; /** The owner's messages the PC already had. */ had: string[] };
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

export function Michael({ snap, out, setOut, say }: { snap: PhoneSnapshot; out: Out[]; setOut: (f: (o: Out[]) => Out[]) => void; say: (id: string, text: string) => Promise<PhoneSayResponse> }) {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const send = async (id: string, body: string) => {
    setOut((o) => o.map((x) => (x.id === id ? { ...x, state: 'sending' } : x)));
    try { const r = await say(id, body); setOut((o) => o.map((x) => (x.id === id ? { ...x, state: r.ok ? 'sent' : 'failed', why: r.ok ? undefined : r.error } : x))); }
    catch { setOut((o) => o.map((x) => (x.id === id ? { ...x, state: 'failed', why: W.say.noLine } : x))); }
  };
  const submit = () => {
    const body = text.trim();
    if (!body) return;
    const id = uid();
    setOut((o) => [...o, { id, text: body, state: 'sending', had: snap.messages.filter((m) => m.from === 'you').map((m) => m.id) }]);
    setText('');
    void send(id, body);
  };
  // What the PC already shows is not shown twice from the local list.
  const shown = out.filter((o) => !snap.messages.some((m) => m.from === 'you' && !o.had.includes(m.id) && flat(m.text) === flat(o.text)));
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [snap.messages.length, out.length]);
  return (
    <div className="pv-chat">
      {(!snap.windowOpen || !snap.michaelRunning) && <p className="pv-warn" role="status">{snap.windowOpen ? W.michaelAway : W.windowClosed}</p>}
      <ul className="pv-msgs" aria-live="polite">
        {!snap.messages.length && !shown.length && <li className="pv-empty">{W.empty.messages}</li>}
        {snap.messages.map((m) => (
          <li key={m.id} className={`pv-msg pv-msg-${m.from}`}><span>{m.text}</span><time className="pv-mono">{hhmm(m.at)}</time></li>
        ))}
        {shown.map((o) => (
          <li key={o.id} className="pv-msg pv-msg-you">
            <span>{o.text}</span>
            <span className={`pv-mono pv-st-${o.state}`}>{o.state === 'sending' ? W.say.sending : o.state === 'sent' ? W.say.sent : `${W.say.failed}. ${o.why ?? ''}`}
              {o.state === 'failed' && <button className="pv-link" onClick={() => void send(o.id, o.text)}>{W.say.retry}</button>}</span>
          </li>
        ))}
        <div ref={end} />
      </ul>
      <form className="pv-compose" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <textarea className="pv-input" rows={2} aria-label={W.say.label} placeholder={W.say.placeholder} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="pv-btn" type="submit" disabled={!text.trim()}>{W.say.send}</button>
      </form>
    </div>
  );
}
