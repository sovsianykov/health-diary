"use client";

import { useZone } from "../settings/zone";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigation, type NavigationProps } from "../../components/layout/navigation";
import type { Language } from "../../lib/i18n";
import type { Session } from "../../lib/crypto/records";
import { localMinute, possibleTimes, type EventTime } from "../../lib/event-time";
import { onDay, symptomRepository, type Episode, type Snapshot, type Symptom } from "./model";

const ru = {
  add: "Добавить эпизод", create: "Новый симптом", types: "Справочник симптомов", name: "Название",
  symptom: "Симптом", intensity: "Интенсивность от 0 до 10", start: "Начало", end: "Окончание",
  ongoing: "Продолжается", finish: "Завершить", note: "Запись дневника", none: "Без привязки",
  lost: "Связанная запись удалена", date: "За день", active: "Продолжаются", all: "Все эпизоды",
  edit: "Изменить", remove: "Удалить", confirm: "Удалить эпизод?", save: "Сохранить",
  archive: "В архив", restore: "Вернуть", archived: "В архиве", cancel: "Отмена",
  offset: "Уточните время", choose: "Выберите", empty: "Нет эпизодов", saved: "Сохранено на устройстве",
  loading: "Открываем записи…", discard: "Закрыть без сохранения?",
  failed: "Не удалось открыть все данные. Заблокируйте дневник и повторите вход.",
  error: "Не удалось сохранить. Проверьте доступ к хранилищу.",
  NAME: "Введите уникальное название. Проверьте также архив.",
  TYPE: "Выберите действующий симптом.", LINK: "Выберите доступную запись своего дневника.",
  INTERVAL: "Окончание не может быть раньше начала.", INTENSITY: "Выберите целое число от 0 до 10.",
  INVALID_TIME: "Уточните местное время.", FUTURE: "Время наблюдения не может быть в будущем.",
  STALE_REVISION: "Данные изменились. Откройте актуальную версию.",
};

const en: typeof ru = {
  add: "Add episode", create: "New symptom", types: "Symptom list", name: "Name",
  symptom: "Symptom", intensity: "Intensity from 0 to 10", start: "Start", end: "End",
  ongoing: "Ongoing", finish: "Finish", note: "Diary entry", none: "No linked entry",
  lost: "Linked entry deleted", date: "Selected day", active: "Ongoing", all: "All episodes",
  edit: "Edit", remove: "Delete", confirm: "Delete episode?", save: "Save",
  archive: "Archive", restore: "Restore", archived: "Archived", cancel: "Cancel",
  offset: "Choose the time", choose: "Select", empty: "No episodes", saved: "Saved on this device",
  loading: "Opening entries…", discard: "Discard unsaved changes?",
  failed: "Some data could not be opened. Lock and reopen your diary.",
  error: "Could not save. Check browser storage access.",
  NAME: "Enter a unique name. Check archived symptoms too.",
  TYPE: "Choose an active symptom.", LINK: "Choose an available entry in your diary.",
  INTERVAL: "End cannot precede start.", INTENSITY: "Choose an integer from 0 to 10.",
  INVALID_TIME: "Check the local time.", FUTURE: "Observations cannot be in the future.",
  STALE_REVISION: "Data has changed. Reopen the current record.",
};

const labels = { ru, en };
type Props = {
  session: Session; language: Language; day: string; navigation: NavigationProps;
  selectDay: (date: Date) => void;
};
type Action =
  | { kind: "type"; type?: Symptom }
  | { kind: "archive"; type: Symptom }
  | { kind: "episode"; episode?: Episode; finish?: boolean }
  | { kind: "remove"; episode: Episode };

function displayTime(point: EventTime) {
  return point.local.replace("T", " ") + " · " + point.zone;
}

export function Symptoms({ session, language, day, navigation, selectDay }: Props) {
  const t = labels[language];
  const [data, setData] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<"date" | "active" | "all">("date");
  const [dialog, setDialog] = useState<{ state: Snapshot; action: Action }>();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const repo = symptomRepository(session);
    const stop = repo.watch((next, damaged) => {
      setData(next);
      setFailed(damaged);
    }, () => setFailed(true));
    return () => { stop(); repo.close(); };
  }, [session]);

  function show(action: Action) {
    setSaved(false);
    if (data && !failed) setDialog({ state: data, action });
  }
  const hasTypes = data?.types.some(type => !type.archived);
  const add = () => show(hasTypes ? { kind: "episode" } : { kind: "type" });
  const visible = data?.episodes.filter(item =>
    mode === "all" || (mode === "active" ? !item.end : onDay(item, day)));

  return <>
    <Navigation {...navigation} onAdd={data && !failed ? add : undefined} />
    <section className="diary mt-6 grid min-w-0 gap-4 [overflow-wrap:anywhere]">
      {failed ? <p role="alert">{t.failed}</p> : !data ? <p>{t.loading}</p> : <>
        <div className="flex flex-wrap gap-2">
          <button className="primary" onClick={add}>+ {hasTypes ? t.add : t.create}</button>
          {hasTypes && <button onClick={() => show({ kind: "type" })}>+ {t.create}</button>}
        </div>
        {saved && <p role="status">{t.saved}</p>}
        {data.types.length > 0 && <details className="rounded-2xl bg-surface p-4">
          <summary className="cursor-pointer font-semibold">{t.types}</summary>
          {data.types.map(type => <div key={type.id} className="mt-4 flex flex-wrap items-center gap-2">
            <strong className="mr-auto">{type.name} {type.archived && "· " + t.archived}</strong>
            <button onClick={() => show({ kind: "type", type })}>{t.edit}</button>
            <button onClick={() => show({ kind: "archive", type })}>{type.archived ? t.restore : t.archive}</button>
          </div>)}
        </details>}
        <div className="flex flex-wrap gap-2">
          {(["date", "active", "all"] as const).map(value =>
            <button key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{t[value]}</button>)}
        </div>
        {!visible?.length && <p className="text-muted">{t.empty}</p>}
        {visible?.map(item => {
          const note = data.notes.find(entry => entry.id === item.diaryId);
          return <article className="grid min-w-0 gap-3 rounded-3xl bg-surface p-5" key={item.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{item.name}</h2>
              <strong className="text-accent">{item.intensity}/10</strong>
            </div>
            <p>{t.start} · {displayTime(item.start)}</p>
            <p>{item.end ? t.end + " · " + displayTime(item.end) : t.ongoing}</p>
            {item.diaryId && <p className="text-sm text-muted">{note
              ? t.note + " · " + displayTime(note) + " · " + (note.body || note.score + "/5")
              : t.lost}</p>}
            <div className="flex flex-wrap gap-2">
              {!item.end && <button onClick={() => show({ kind: "episode", episode: item, finish: true })}>{t.finish}</button>}
              <button onClick={() => show({ kind: "episode", episode: item })}>{t.edit}</button>
              <button onClick={() => show({ kind: "remove", episode: item })}>{t.remove}</button>
            </div>
          </article>;
        })}
        {dialog && <Editor {...dialog} session={session} day={day} language={language}
          cancel={() => setDialog(undefined)} done={target => {
            setDialog(undefined);
            setSaved(true);
            if (target) {
              setMode("date");
              if (target !== day) selectDay(new Date(target + "T12:00:00"));
            }
          }} />}
      </>}
    </section>
  </>;
}

function TimeInput({ field, initial, original, t }: {
  field: "start" | "end"; initial: string; original?: EventTime; t: typeof ru;
}) {
  const zone = useZone();
  const [value, setValue] = useState(initial);
  const options = possibleTimes(value, zone);
  return <>
    <label>{t[field]}<input required type="datetime-local" name={field} value={value}
      onChange={event => setValue(event.target.value)} /></label>
    <small>{original?.local === value ? original.zone : zone}</small>
    {options.length > 1 && original?.local !== value && <label>{t.offset}
      <select name={field + "Offset"} key={value} required defaultValue="">
        <option disabled value="">{t.choose}</option>
        {options.map(option => <option value={option.offset} key={option.offset}>{option.instant.toISOString().slice(11, 16)} UTC</option>)}
      </select>
    </label>}
  </>;
}

function Editor({ session, language, day, state, action, cancel, done }: {
  session: Session; language: Language; day: string; state: Snapshot; action: Action;
  cancel: () => void; done: (target?: string) => void;
}) {
  const t = labels[language];
  const ref = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const item = action.kind === "episode" ? action.episode : undefined;
  const [ended, setEnded] = useState(Boolean(item?.end || (action.kind === "episode" && action.finish)));
  const zone = useZone();
  const [now] = useState(() => localMinute(new Date(), zone));
  const title = action.kind === "remove" ? t.confirm : action.kind === "archive"
    ? (action.type.archived ? t.restore : t.archive) : action.kind === "type"
    ? (action.type ? t.edit : t.create) : action.finish ? t.finish : item ? t.edit : t.add;

  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function close() {
    if (!busy && (!dirty.current || window.confirm(t.discard))) cancel();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? "");
    const time = (name: string) => ({
      local: field(name), zone, offset: field(name + "Offset") ? Number(field(name + "Offset")) : undefined,
    });
    const repo = symptomRepository(session);
    setBusy(true);
    setError("");
    try {
      if (action.kind === "type") await repo.define(state, field("name"), action.type, action.type?.archived);
      if (action.kind === "archive") await repo.define(state, action.type.name, action.type, !action.type.archived);
      if (action.kind === "remove") await repo.remove(action.episode);
      if (action.kind === "episode") await repo.save(state, {
        typeId: field("type"), intensity: Number(field("intensity")), diaryId: field("note") || null,
        start: time("start"), end: ended ? time("end") : null,
      }, item);
      if (!session.signal.aborted) done(action.kind === "episode" ? field("start").slice(0, 10) : undefined);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "";
      setError(code in t && /^[A-Z_]+$/.test(code) ? t[code as keyof typeof t] : t.error);
    } finally {
      repo.close();
      setBusy(false);
    }
  }

  return <dialog ref={ref} aria-labelledby="symptom-title" onCancel={event => { event.preventDefault(); close(); }}>
    <form className="grid gap-4" autoComplete="off" spellCheck={false} onSubmit={submit}
      onChange={() => { dirty.current = true; }}>
      <h2 className="text-xl font-semibold" id="symptom-title">{title}</h2>
      <fieldset disabled={busy} className="grid min-w-0 gap-3">
        {action.kind === "type" && <label>{t.name}<input name="name" required defaultValue={action.type?.name} /></label>}
        {action.kind === "archive" && <p>{action.type.name}</p>}
        {action.kind === "remove" && <p>{action.episode.name} · {displayTime(action.episode.start)}</p>}
        {action.kind === "episode" && <>
          <label>{t.symptom}<select name="type" required defaultValue={item?.typeId}>
            {state.types.filter(type => !type.archived || type.id === item?.typeId).map(type =>
              <option value={type.id} key={type.id}>{type.name}</option>)}
          </select></label>
          <label>{t.intensity}<select required name="intensity" defaultValue={item?.intensity ?? ""}>
            <option value="" disabled>{t.choose}</option>
            {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
          </select></label>
          <TimeInput field="start" t={t} initial={item?.start.local ?? day + now.slice(10)} original={item?.start} />
          <label className="flex min-h-12 items-center gap-3">
            <input type="checkbox" checked={!ended} onChange={event => setEnded(!event.target.checked)} />
            {t.ongoing}
          </label>
          {ended && <TimeInput field="end" t={t} initial={item?.end?.local ?? now} original={item?.end ?? undefined} />}
          <label>{t.note}<select name="note" defaultValue={state.notes.some(note => note.id === item?.diaryId) ? item?.diaryId ?? "" : ""}>
            <option value="">{t.none}</option>
            {state.notes.map(note => <option key={note.id} value={note.id}>
              {note.local.replace("T", " ")} · {note.body.slice(0, 48) || note.score + "/5"}
            </option>)}
          </select></label>
        </>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={close}>{t.cancel}</button>
        <button type="submit" className="primary" disabled={busy}>{action.kind === "remove" ? t.remove : t.save}</button>
      </div>
    </form>
  </dialog>;
}
