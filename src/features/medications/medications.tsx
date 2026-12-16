"use client";

import { useZone } from "../settings/zone";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigation, type NavigationProps } from "../../components/layout/navigation";
import type { Language } from "../../lib/i18n";
import type { Session } from "../../lib/crypto/records";
import { localMinute, possibleTimes } from "../../lib/event-time";
import { labels } from "./labels";
import { latest, medicationRepository, plan, type Card, type Course, type Fact, type Medicine, type Slot, type State } from "./model";

type Props = {
  day: string; language: Language; session: Session; navigation: NavigationProps;
  selectDay: (date: Date) => void;
};
type Action =
  | { kind: "card"; med?: Medicine }
  | { kind: "archive"; med: Medicine }
  | { kind: "course"; med: Medicine; previous?: Course; stop?: boolean }
  | { kind: "mark"; med: Medicine; slot?: Slot; fact?: Fact; skipped?: boolean }
  | { kind: "remove"; fact: Fact };

function caption(card: Card) {
  return [card.name, card.form, card.strength].filter(Boolean).join(" · ");
}

export function Medications({ day, language, session, navigation, selectDay }: Props) {
  const t = labels[language];
  const [data, setData] = useState<State>();
  const [failure, setFailure] = useState(false);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [editor, setEditor] = useState<{ action: Action; state: State }>();
  const [saved, setSaved] = useState(false);
  const [picker, setPicker] = useState(false);

  useEffect(() => {
    const repo = medicationRepository(session);
    const stop = repo.watch((state, damaged) => {
      setData(state);
      setFailure(damaged);
    }, () => setFailure(true));
    return () => { stop(); repo.close(); };
  }, [session]);

  function show(action: Action) {
    if (!data || failure) return;
    setSaved(false);
    setPicker(false);
    setEditor({ action, state: data });
  }

  const medicines = data?.medicines ?? [];
  const active = medicines.filter(med => !med.archived);
  const slots = medicines.flatMap(med => plan(med, day).map(slot => ({ med, slot })))
    .sort((a, b) => a.slot.local.localeCompare(b.slot.local));
  const facts = data?.facts.filter(item => all || item.day === day) ?? [];
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" })
      .format(Date.UTC(2024, 0, index + 1)));

  function add() {
    if (!active.length) show({ kind: "card" });
    else setPicker(true);
  }

  return <>
    <Navigation {...navigation} onAdd={data && !failure ? add : undefined} />
    <section className="diary mt-6 grid min-w-0 gap-4 [overflow-wrap:anywhere]">
      {failure ? <p role="alert">{t.failed}</p> : !data ? <p>{t.loading}</p> : <>
        <div className="flex flex-wrap gap-2">
          <button className="primary" onClick={() => show({ kind: "card" })}>+ {t.add}</button>
          {active.length > 0 && <button onClick={add}>{t.unplanned}</button>}
        </div>
        {saved && <p role="status">{t.saved}</p>}
        <h2 className="text-xl font-semibold">{t.plan}</h2>
        {!slots.length && <p className="text-muted">{t.empty}</p>}
        {slots.map(({ med, slot }) => {
          const fact = data.facts.find(item => item.plan?.key === slot.key);
          const course = slot.course;
          return <article key={slot.key} className="grid gap-2 rounded-3xl bg-surface p-5">
            <p className="text-sm text-accent">{slot.local.slice(11)} · {course.zone}</p>
            <h3 className="font-semibold">{caption(course.snapshot)}</h3>
            <p>{t.dose} · {course.dose} {course.unit}</p>
            <p className="whitespace-pre-wrap">{course.instruction}</p>
            {fact ? <>
              <strong>{fact.actual ? t.taken + " · " + fact.actual.local.replace("T", " ") : t.skipped}</strong>
              {fact.plan?.course.id !== course.id && <p>{t.previous}</p>}
              <button onClick={() => show({ kind: "mark", med, fact })}>{t.edit}</button>
            </> : !slot.choices.length ? <p>{t.missing}</p> : <>
              <p>{slot.choices.length > 1 ? t.repeat : t.none}</p>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => show({ kind: "mark", med, slot })}>{t.taken}</button>
                <button onClick={() => show({ kind: "mark", med, slot, skipped: true })}>{t.skipped}</button>
              </div>
            </>}
          </article>;
        })}
        <h2 className="text-xl font-semibold">{t.list}</h2>
        {medicines.length > 0 && <input type="search" autoComplete="off" spellCheck={false} aria-label={t.search}
          placeholder={t.search} value={query} onChange={event => setQuery(event.target.value)} />}
        {medicines.filter(med => med.name.toLowerCase().includes(query.trim().toLowerCase())).map(med =>
          <article key={med.id} className="grid min-w-0 gap-3 rounded-3xl bg-surface p-5">
            <h3 className="font-semibold">{caption(med)} {med.archived && "· " + t.archived}</h3>
            {med.note && <p className="whitespace-pre-wrap">{med.note}</p>}
            <div className="flex flex-wrap gap-2">
              {!med.archived && <button onClick={() => show({ kind: "course", med })}>+ {t.course}</button>}
              <button onClick={() => show({ kind: "card", med })}>{t.edit}</button>
              <button onClick={() => show({ kind: "archive", med })}>{med.archived ? t.restore : t.archive}</button>
            </div>
            {latest(med.courses).filter(course => !course.stopped).map(course =>
              <div key={course.id} className="grid gap-2">
                <p>{course.start} — {course.end || "…"} · {course.dose} {course.unit} · {course.times.join(", ")}</p>
                <div className="flex flex-wrap gap-2">
                  {!med.archived && <button onClick={() => show({ kind: "course", med, previous: course })}>{t.revise}</button>}
                  <button onClick={() => show({ kind: "course", med, previous: course, stop: true })}>{t.stop}</button>
                </div>
              </div>)}
            {!!med.courses.length && <details>
              <summary className="cursor-pointer py-3 font-semibold">{t.history}</summary>
              {[...med.courses].reverse().map(course => <div key={course.id} className="my-3 border-l-2 border-accent pl-3">
                <p>{course.start} · {course.stopped ? t.stopped : caption(course.snapshot)}</p>
                {!course.stopped && <>
                  <p>{course.dose} {course.unit} · {course.weekdays.map(day => weekdays[day - 1]).join(", ")}</p>
                  <p>{course.times.join(", ")} · {course.zone}</p>
                  {course.end && <p>{t.end} · {course.end}</p>}
                  <p className="whitespace-pre-wrap">{course.instruction}</p>
                </>}
                <p>{course.reason}</p>
              </div>)}
            </details>}
          </article>)}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">{all ? t.all : t.journal}</h2>
          <button onClick={() => setAll(!all)}>{all ? t.today : t.all}</button>
        </div>
        {!facts.length && <p className="text-muted">{t.empty}</p>}
        {facts.map(fact => {
          const med = medicines.find(item => item.id === fact.medicationId);
          return <article key={fact.id} className="grid gap-2 rounded-3xl bg-surface p-5">
            <strong>{caption(fact.snapshot)}</strong>
            <p>{fact.plan ? t.planned + " · " + fact.plan.local.replace("T", " ") + " · " +
              fact.plan.course.dose + " " + fact.plan.course.unit + " · " + fact.plan.course.zone : t.unplanned}</p>
            {fact.plan?.course.instruction && <p>{fact.plan.course.instruction}</p>}
            <p>{fact.actual ? t.taken + " · " + fact.actual.local.replace("T", " ") + " · " +
              fact.actual.dose + " " + fact.actual.unit + " · " + fact.actual.zone : t.skipped}</p>
            <div className="flex flex-wrap gap-2">
              {med && <button onClick={() => show({ kind: "mark", med, fact })}>{t.edit}</button>}
              <button onClick={() => show({ kind: "remove", fact })}>{t.remove}</button>
            </div>
          </article>;
        })}
        {picker && <Picker active={active} language={language} show={show} cancel={() => setPicker(false)} />}
        {editor && <MedicationEditor {...editor} session={session} day={day} language={language} weekdays={weekdays}
          cancel={() => setEditor(undefined)} done={target => {
            setEditor(undefined);
            setSaved(true);
            setQuery("");
            if (target && day !== target) selectDay(new Date(target + "T12:00:00"));
          }} />}
      </>}
    </section>
  </>;
}

function useDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return ref;
}

function Picker({ active, language, show, cancel }: {
  active: Medicine[]; language: Language; show: (action: Action) => void; cancel: () => void;
}) {
  const t = labels[language];
  return <dialog ref={useDialog()} aria-label={t.unplanned} onCancel={cancel}>
    <div className="grid gap-3">
      <h2>{t.unplanned}</h2>
      {active.map(med => <button key={med.id} onClick={() => show({ kind: "mark", med })}>{caption(med)}</button>)}
      <button onClick={cancel}>{t.cancel}</button>
    </div>
  </dialog>;
}


export function MedicationEditor({ action, state, day, language, session, weekdays = [], cancel, done }: {
  action: Action; state: State; day: string; language: Language; session: Session;
  weekdays?: string[]; cancel: () => void; done: (day?: string) => void;
}) {
  const t = labels[language];
  const ref = useDialog();
  const dirty = useRef(false);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const previous = action.kind === "course" ? action.previous : undefined;
  const fact = action.kind === "mark" ? action.fact : undefined;
  const slot = action.kind === "mark" ? action.slot : undefined;
  const planned = slot?.course ?? fact?.plan?.course;
  const [skipped, setSkipped] = useState(action.kind === "mark" && (action.skipped || fact?.actual === null));
  const zone = useZone();
  const [local, setLocal] = useState(() => fact?.actual?.local ?? day + localMinute(new Date(), zone).slice(10));
  const [start, setStart] = useState(previous && previous.start > day ? previous.start : day);
  const choices = possibleTimes(local, zone);
  const affected = state.facts.filter(item => item.plan && item.plan.course.chain === previous?.chain &&
    item.plan.local.slice(0, 10) >= start).length;
  const title = action.kind === "card" ? (action.med ? t.edit : t.add)
    : action.kind === "archive" ? (action.med.archived ? t.restore : t.archive)
    : action.kind === "course" ? (action.stop ? t.stop : previous ? t.revise : t.course)
    : action.kind === "remove" ? t.remove : fact ? t.edit : slot ? t.status : t.unplanned;

  function close() {
    if (!saving.current && (!dirty.current || window.confirm(t.discard))) cancel();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "");
    const repo = medicationRepository(session);
    setBusy(true);
    setError("");
    try {
      let target: string | undefined;
      switch (action.kind) {
        case "card":
          await repo.card(state, {
            name: field("name"), form: field("form"), strength: field("strength"), note: field("note"),
          }, action.med);
          break;
        case "archive":
          await repo.card(state, action.med, action.med, true);
          break;
        case "course": {
          const rule = action.stop && previous ? { ...previous, start, stopped: true, reason: field("reason") } : {
            zone, start, end: field("end"), dose: field("dose"), unit: field("unit"),
            weekdays: data.getAll("days").map(Number), times: field("times").split(","),
            instruction: field("instruction"), reason: field("reason"), stopped: false,
          };
          await repo.revise(state, action.med, rule, previous);
          target = start;
          break;
        }
        case "mark":
          await repo.mark(state, action.med, skipped ? null : {
            local, dose: field("dose"), unit: field("unit"),
            zone, offset: field("offset") ? Number(field("offset")) : undefined,
          }, slot, slot?.choices.length === 1 ? slot.choices[0] : field("planned"), fact);
          if (!skipped) target = local.slice(0, 10);
          break;
        case "remove": await repo.remove(action.fact);
      }
      if (!session.signal.aborted) done(target);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "";
      setError(code in t && /^[A-Z_]+$/.test(code) ? t[code as keyof typeof t] : t.error);
    } finally {
      repo.close();
      saving.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={ref} aria-labelledby="medicine-title" onCancel={event => { event.preventDefault(); close(); }}>
    <form onSubmit={submit} autoComplete="off" spellCheck={false} className="grid gap-4"
      onChange={() => { dirty.current = true; }}>
      <h2 className="text-xl font-semibold" id="medicine-title">{title}</h2>
      <fieldset disabled={busy} className="grid min-w-0 gap-3">
        {action.kind === "card" && <>
          <label>{t.name}<input name="name" required defaultValue={action.med?.name} /></label>
          <label>{t.form}<input name="form" defaultValue={action.med?.form} /></label>
          <label>{t.strength}<input name="strength" defaultValue={action.med?.strength} /></label>
          <label>{t.note}<textarea name="note" defaultValue={action.med?.note} /></label>
        </>}
        {action.kind === "archive" && <>
          <strong>{caption(action.med)}</strong>
          {!action.med.archived && <p>{t.archivedHint}</p>}
        </>}
        {action.kind === "course" && <>
          <strong>{caption(action.med)}</strong>
          <label>{action.stop ? t.until : t.start}
            <input type="date" required min={previous?.start} value={start} onChange={event => setStart(event.target.value)} />
          </label>
          {!action.stop && <>
            <label>{t.end}<input name="end" type="date" min={start} defaultValue={previous?.end} /></label>
            <label>{t.dose}<input name="dose" inputMode="decimal" required defaultValue={previous?.dose} /></label>
            <label>{t.unit}<input name="unit" required defaultValue={previous?.unit} /></label>
            <label>{t.instruction}<textarea name="instruction" defaultValue={previous?.instruction} /></label>
            <fieldset>
              <legend>{t.days}</legend>
              <div className="grid grid-cols-4 gap-1">
                {weekdays.map((label, index) => <label key={index} className="rating">
                  <input type="checkbox" name="days" value={index + 1}
                    defaultChecked={previous?.weekdays.includes(index + 1) ?? true} />
                  <span>{label}</span>
                </label>)}
              </div>
            </fieldset>
            <label>{t.times}<input name="times" required defaultValue={previous?.times.join(", ")} /></label>
            <small>{previous?.zone ?? zone}</small>
          </>}
          {previous && <>
            <label>{t.reason}<textarea name="reason" /></label>
            <p>{t.affected} · {affected}</p>
            <label className="flex items-start gap-3"><input type="checkbox" required />{t.confirm}</label>
          </>}
        </>}
        {action.kind === "mark" && <>
          <strong>{caption(fact?.snapshot ?? planned?.snapshot ?? action.med)}</strong>
          {planned && <>
            <p>{t.planned} · {(slot?.local ?? fact?.plan?.local)?.replace("T", " ")} · {planned.zone}</p>
            <p>{t.dose} · {planned.dose} {planned.unit}</p>
            <p>{planned.instruction}</p>
            {slot && slot.choices.length > 1 && <label>{t.choice}
              <select name="planned" required defaultValue="">
                <option disabled value="">{t.choose}</option>
                {slot.choices.map(time => <option value={time} key={time}>{time.slice(11, 16)} UTC</option>)}
              </select>
            </label>}
            <label>{t.status}
              <select value={skipped ? "skipped" : "taken"} onChange={event => setSkipped(event.target.value === "skipped")}>
                <option value="taken">{t.taken}</option><option value="skipped">{t.skipped}</option>
              </select>
            </label>
          </>}
          {!skipped && <>
            <label>{t.time}<input type="datetime-local" value={local} required onChange={event => setLocal(event.target.value)} /></label>
            <small>{fact?.actual?.local === local ? fact.actual.zone : zone}</small>
            {choices.length > 1 && fact?.actual?.local !== local && <label>{t.choice}
              <select key={local} name="offset" defaultValue="" required>
                <option value="" disabled>{t.choose}</option>
                {choices.map(({ offset, instant }) => <option key={offset} value={offset}>{instant.toISOString().slice(11, 16)} UTC</option>)}
              </select>
            </label>}
            <label>{t.actual}<input required name="dose" inputMode="decimal" defaultValue={fact?.actual?.dose} /></label>
            <label>{t.unit}<input required name="unit" defaultValue={fact?.actual?.unit} /></label>
          </>}
        </>}
        {action.kind === "remove" && <p>{caption(action.fact.snapshot)} · {action.fact.day} · {action.fact.actual ? t.taken : t.skipped}</p>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={close}>{t.cancel}</button>
        <button type="submit" className="primary" disabled={busy}>{action.kind === "remove" ? t.remove : t.save}</button>
      </div>
    </form>
  </dialog>;
}
