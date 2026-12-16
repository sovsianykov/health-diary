"use client";

import { useZone } from "../settings/zone";

import { useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { Navigation, type NavigationProps } from "../../components/layout/navigation";
import type { Language } from "../../lib/i18n";
import type { Session } from "../../lib/crypto/records";
import { CalendarHistory } from "../history/calendar-history";
import { Dashboard, type Section } from "../dashboard/dashboard";
import { Symptoms } from "../symptoms/symptoms";
import { Medications } from "../medications/medications";
import { Measurements } from "../measurements/measurements";
import { VaultContext } from "../vault/vault-gate";
import { localMinute, possibleTimes } from "../../lib/event-time";
import { diaryRepository, type Entry } from "./entries";

const labels = {
  ru: {
    title: "Самочувствие", add: "Добавить запись", edit: "Изменить", remove: "Удалить",
    confirm: "Удалить запись?", warning: "Запись исчезнет из истории. Отменить удаление в приложении пока нельзя.",
    cancel: "Отмена", save: "Сохранить", time: "Дата и время", score: "Самочувствие от 1 до 5",
    body: "Что заметили?", tags: "Метки через запятую", empty: "Записей за день нет",
    loading: "Открываем записи…", saved: "Сохранено на устройстве", removed: "Запись удалена",
    damaged: "Часть записей не удалось открыть. Исходные данные сохранены.",
    failed: "Не удалось прочитать дневник.", retry: "Повторить",
    discard: "Закрыть без сохранения?", offset: "Уточните смещение времени",
    error: "Не удалось сохранить. Проверьте свободное место и повторите попытку.",
    INVALID_ENTRY: "Выберите оценку или напишите заметку.",
    INVALID_TIME: "Уточните время. При переводе часов оно может отсутствовать или повторяться.",
    FUTURE: "Время наблюдения не может быть в будущем.",
    STALE_REVISION: "Запись уже изменена. Скопируйте свой текст и откройте актуальную версию.",
    KEY_ROTATION_REQUIRED: "Достигнут лимит ключа. Новые записи недоступны.",
    hint: "Создайте хранилище, чтобы вести дневник.", clear: "Снять оценку",
  },
  en: {
    title: "Wellbeing", add: "Add entry", edit: "Edit", remove: "Delete",
    confirm: "Delete this entry?", warning: "This entry will disappear from your history. Undo is not available yet.",
    cancel: "Cancel", save: "Save", time: "Date and time", score: "Wellbeing from 1 to 5",
    body: "What did you notice?", tags: "Comma-separated tags", empty: "No entries for this day",
    loading: "Opening entries…", saved: "Saved on this device", removed: "Entry deleted",
    damaged: "Some entries could not be opened. The original data is intact.",
    failed: "Could not read the diary.", retry: "Retry",
    discard: "Discard unsaved changes?", offset: "Choose the time offset",
    error: "Could not save. Check the available storage and try again.",
    INVALID_ENTRY: "Choose a rating or write a note.",
    INVALID_TIME: "Check the time. A clock change can skip or repeat a time.",
    FUTURE: "Observations cannot be in the future.",
    STALE_REVISION: "This entry has changed. Copy your text and reopen the latest version.",
    KEY_ROTATION_REQUIRED: "Key limit reached. New entries are unavailable.",
    hint: "Create a vault to start your diary.", clear: "Clear rating",
  },
};

type Props = { navigation: NavigationProps; day: string; language: Language; selectDay: (date: Date) => void };
type Editor = { entry?: Entry; remove?: boolean; local: string };
type Issue = "INVALID_ENTRY" | "INVALID_TIME" | "FUTURE" | "STALE_REVISION" | "KEY_ROTATION_REQUIRED" | "error";

export function Diary(props: Props & { now: Date }) {
  const zone = useZone();
  const session = useContext(VaultContext);
  const [section, setSection] = useState<Section | "history">("history");
  const [quick, setQuick] = useState<Editor>();
  if (!session) return <><Navigation {...props.navigation} /><p className="rounded-3xl bg-surface p-8 text-center text-muted">{labels[props.language].hint}</p></>;
  if (!props.navigation.diary) return <>
    <Dashboard {...props} session={session}
      navigation={{ ...props.navigation, onDiary: () => { setSection("history"); props.navigation.onDiary(); } }}
      open={target => { setSection(target); props.navigation.onDiary(); }}
      note={(entry, remove) => setQuick({ entry, remove, local: entry?.local ?? localMinute(new Date(), zone) })} />
    {quick && <div className="diary">
      <EntryDialog editor={quick} session={session} language={props.language} cancel={() => setQuick(undefined)}
        saved={local => {
          setQuick(undefined);
          if (!quick.remove && local.slice(0, 10) !== props.day) {
            setSection("diary");
            props.selectDay(new Date(local.slice(0, 10) + "T12:00:00"));
          }
        }} />
    </div>}
  </>;
  const navigation = { ...props.navigation, onDiary: () => setSection("history") };
  return <>
    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
      <button className="col-span-2 px-1 text-sm font-medium sm:col-span-1" aria-pressed={section === "history"}
        onClick={() => setSection("history")}>{props.language === "ru" ? "История" : "History"}</button>
      {(["diary", "measurements", "medications", "symptoms"] as const).map((value, index) => (
        <button key={value} className="flex-auto px-2 text-sm font-medium"
          aria-pressed={section === value} onClick={() => setSection(value)}>
          {[labels[props.language].title, props.language === "ru" ? "Измерения" : "Measurements",
            props.language === "ru" ? "Лекарства" : "Medication", props.language === "ru" ? "Симптомы" : "Symptoms"][index]}
        </button>
      ))}
    </div>
    {section === "history" ? <>
      <CalendarHistory {...props} navigation={navigation} session={session} open={setSection}
        add={() => setQuick({ local: props.day + localMinute(new Date(), zone).slice(10) })} />
      {quick && <div className="diary">
        <EntryDialog editor={quick} session={session} language={props.language} cancel={() => setQuick(undefined)}
          saved={local => {
            setQuick(undefined);
            props.selectDay(new Date(local.slice(0, 10) + "T12:00:00"));
          }} />
      </div>}
    </> : section === "symptoms" ? <Symptoms {...props} navigation={navigation} session={session} /> :
      section === "medications" ? <Medications {...props} navigation={navigation} session={session} /> :
      section === "measurements" ? <Measurements {...props} navigation={navigation} session={session} /> : <History {...props} navigation={navigation} session={session} />}
  </>;
}

function History({ navigation, day, language, selectDay, session }: Props & { session: Session }) {
  const zone = useZone();
  const t = labels[language];
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed" | "damaged">("loading");
  const [retry, setRetry] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [message, setMessage] = useState<"saved" | "removed" | null>(null);

  useEffect(() => {
    const repo = diaryRepository(session);
    const stop = repo.watch((entries, damaged) => {
      setRows(entries);
      setState(damaged ? "damaged" : "ready");
    }, () => setState("failed"));
    return () => { stop(); repo.close(); };
  }, [session, retry]);

  const entries = rows?.filter(entry => entry.local.slice(0, 10) === day);
  function show(entry?: Entry, remove = false) {
    setMessage(null);
    setEditor({ entry, remove, local: entry?.local ?? day + localMinute(new Date(), zone).slice(10) });
  }

  return (
    <>
    <Navigation {...navigation} onAdd={() => show()} />
    <section className="diary mt-6 grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{t.title}</h2>
        <button className="primary" onClick={() => show()}>+ {t.add}</button>
      </div>
      <p role="status" className="text-sm text-accent">{message && t[message]}</p>
      {state === "loading" && <p>{t.loading}</p>}
      {state === "failed" && <p role="alert">{t.failed} <button onClick={() => {
        setState("loading");
        setRetry(value => value + 1);
      }}>{t.retry}</button></p>}
      {state === "damaged" && <p role="alert">{t.damaged}</p>}
      {state === "ready" && !entries?.length && <p className="rounded-3xl bg-surface p-8 text-center text-muted">{t.empty}</p>}
      {entries?.map(entry => (
        <article className="grid gap-3 rounded-3xl bg-surface p-5" key={entry.id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <time className="text-sm text-muted" dateTime={entry.at}>{entry.local.slice(11)} · {entry.zone}</time>
            {entry.score && <strong className="text-accent">{t.title} · {entry.score}/5</strong>}
          </div>
          {entry.body && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.body}</p>}
          <div className="flex flex-wrap gap-2 text-sm text-accent">
            {entry.tags.map(tag => <span className="[overflow-wrap:anywhere]" key={tag}>#{tag}</span>)}
          </div>
          <div className="flex gap-2">
            <button onClick={() => show(entry)}>{t.edit}</button>
            <button onClick={() => show(entry, true)}>{t.remove}</button>
          </div>
        </article>
      ))}
      {editor && <EntryDialog editor={editor} session={session} language={language}
        cancel={() => setEditor(null)}
        saved={local => {
          setEditor(null);
          setMessage(editor.remove ? "removed" : "saved");
          if (!editor.remove && local.slice(0, 10) !== day) selectDay(new Date(local.slice(0, 10) + "T12:00:00"));
        }} />}
    </section>
    </>
  );
}

function EntryDialog({ editor, session, language, cancel, saved }: {
  editor: Editor; session: Session; language: Language; cancel: () => void; saved: (local: string) => void;
}) {
  const zone = useZone();
  const t = labels[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const [local, setLocal] = useState(editor.local);
  const [score, setScore] = useState(editor.entry?.score ?? null);
  const [error, setError] = useState<Issue | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  const choices = possibleTimes(local, zone);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function close() {
    if (!busy && (!dirty.current || window.confirm(t.discard))) cancel();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const repo = diaryRepository(session);
    try {
      if (editor.remove && editor.entry) await repo.remove(editor.entry);
      else await repo.save({
        local, score, body: String(data.get("body") ?? ""), tags: String(data.get("tags") ?? ""),
        zone, offset: data.get("offset") ? Number(data.get("offset")) : undefined,
      }, editor.entry);
      if (!session.signal.aborted) saved(local);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "";
      switch (code) {
        case "INVALID_ENTRY": case "INVALID_TIME": case "FUTURE":
        case "STALE_REVISION": case "KEY_ROTATION_REQUIRED": setError(code); break;
        default: setError("error");
      }
    } finally {
      repo.close();
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="entry-title" onCancel={event => { event.preventDefault(); close(); }}>
      <form className="grid gap-4" autoComplete="off" onSubmit={submit} onChange={() => { dirty.current = true; }}>
        <h2 className="text-xl font-semibold" id="entry-title">{editor.remove ? t.confirm : editor.entry ? t.edit : t.add}</h2>
        {editor.remove ? <p>{t.warning}</p> : <fieldset disabled={busy} className="grid min-w-0 gap-4">
          <label>{t.time}
            <input type="datetime-local" required value={local} onChange={event => setLocal(event.target.value)} />
          </label>
          <small>{editor.entry?.local === local ? editor.entry.zone : zone}</small>
          {choices.length > 1 && editor.entry?.local !== local && <label>{t.offset}
            <select key={local} name="offset" defaultValue="" required>
              <option value="" disabled>—</option>
              {choices.map(({ offset, instant }) => <option key={offset} value={offset}>{instant.toISOString().slice(11, 16)} UTC</option>)}
            </select>
          </label>}
          <fieldset>
            <legend>{t.score}</legend>
            <div className="mt-2 grid grid-cols-5 gap-1">
              {[1, 2, 3, 4, 5].map(value => <label key={value} className="rating">
                <input type="radio" name="score" checked={score === value} onChange={() => setScore(value)} />
                <span>{value}</span>
              </label>)}
            </div>
            {score && <button type="button" onClick={() => { dirty.current = true; setScore(null); }}>{t.clear}</button>}
          </fieldset>
          <label>{t.body}<textarea name="body" rows={3} spellCheck={false} defaultValue={editor.entry?.body} /></label>
          <label>{t.tags}<input name="tags" spellCheck={false} defaultValue={editor.entry?.tags.join(", ")} /></label>
        </fieldset>}
        {error && <p role="alert">{t[error]}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={close}>{t.cancel}</button>
          <button disabled={busy} className="primary" type="submit">{editor.remove ? t.remove : t.save}</button>
        </div>
      </form>
    </dialog>
  );
}
