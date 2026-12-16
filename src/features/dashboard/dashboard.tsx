"use client";

import { useEffect, useState } from "react";
import { Navigation, type NavigationProps } from "../../components/layout/navigation";
import type { Language } from "../../lib/i18n";
import type { Session } from "../../lib/crypto/records";
import type { Entry } from "../diary/entries";
import { MedicationEditor } from "../medications/medications";
import { labels as medicationLabels } from "../medications/labels";
import { watchSummary, type Summary } from "./summary";

const labels = {
  ru: {
    title: "Сводка дня", loading: "Открываем записи…", retry: "Повторить",
    error: "Не удалось прочитать все записи. Сводка временно недоступна.",
    local: "Только на устройстве", offline: "Без сети", next: "Ближайший по плану",
    pending: "Без отметки", complete: "Все приёмы отмечены", noPlan: "На сегодня нет запланированных приёмов.",
    wellbeing: "Самочувствие", noNotes: "Сегодня вы ещё не добавляли записей.", add: "Добавить запись",
    edit: "Изменить", remove: "Удалить", measurements: "Измерения", symptoms: "Симптомы",
    noReadings: "Сегодня нет измерений.", noSymptoms: "Нет продолжающихся эпизодов.",
    latest: "Последние за день", ongoing: "Продолжаются", showPlan: "Открыть план",
    mark: "Отметить", more: "Все записи", saved: "Сохранено на устройстве",
  },
  en: {
    title: "Daily overview", loading: "Opening records…", retry: "Retry",
    error: "Some records could not be read. The overview is temporarily unavailable.",
    local: "Only on this device", offline: "Offline", next: "Next scheduled",
    pending: "Not recorded", complete: "All scheduled events recorded", noPlan: "Nothing scheduled for today.",
    wellbeing: "Wellbeing", noNotes: "No entries yet today.", add: "Add entry",
    edit: "Edit", remove: "Delete", measurements: "Measurements", symptoms: "Symptoms",
    noReadings: "No measurements today.", noSymptoms: "No ongoing episodes.",
    latest: "Latest today", ongoing: "Ongoing", showPlan: "Open schedule",
    mark: "Record", more: "All entries", saved: "Saved on this device",
  },
};

export type Section = "diary" | "measurements" | "medications" | "symptoms";
type Props = {
  day: string; now: Date; language: Language; session: Session; navigation: NavigationProps;
  open: (section: Section) => void; note: (entry?: Entry, remove?: boolean) => void;
};

type Mark = { item: Summary["slots"][number]; state: Summary["medicationState"] };

export function Dashboard({ day, now, language, session, navigation, open, note }: Props) {
  const t = labels[language];
  const med = medicationLabels[language];
  const [summary, setSummary] = useState<Summary | null>();
  const [retry, setRetry] = useState(0);
  const [offline, setOffline] = useState(false);
  const [mark, setMark] = useState<Mark>();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const refresh = () => setOffline(!navigator.onLine);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    refresh();
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);

  useEffect(() => watchSummary(session, day, setSummary, () => {
    setSummary(null);
    setMark(undefined);
  }), [session, day, retry]);

  const nav = <Navigation {...navigation} onAdd={() => note()} />;
  if (summary === null) return <>
    {nav}
    <section className="diary mt-6 rounded-3xl bg-surface p-5">
      <p role="alert">{t.error}</p>
      <button className="mt-4" onClick={() => { setSummary(undefined); setRetry(value => value + 1); }}>{t.retry}</button>
    </section>
  </>;
  if (!summary || summary.day !== day) return <>{nav}<p role="status">{t.loading}</p></>;

  const { slots, medicationState, observed, readings, active } = summary;
  const remaining = slots.filter(item => !item.fact);
  const upcoming = remaining.find(item => item.slot.choices.some(time => Date.parse(time) >= now.getTime()));
  const focus = upcoming ?? remaining[0];
  const latest = observed[0];
  const taken = slots.filter(item => item.fact?.actual).length;
  const skipped = slots.length - remaining.length - taken;

  return <>
    {nav}
    <section className="diary daily mt-5 grid gap-4 sm:grid-cols-2" aria-label={t.title}>
      <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
        <h2 className="text-xl font-semibold">{t.title}</h2>
        <span className="text-sm text-muted" role="status">{offline && t.offline + " · "}{t.local}</span>
      </div>
      <section className="daily-plan sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button className="daily-heading" onClick={() => open("medications")}>{med.title}</button>
          {slots.length > 0 && <span className="text-sm">{med.taken} {taken} · {med.skipped} {skipped} · {t.pending} {remaining.length}</span>}
        </div>
        {focus ? <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div>
              <p className="text-sm">{upcoming ? t.next : t.pending}</p>
              <strong className="text-3xl tabular-nums">{focus.slot.local.slice(11)}</strong>
              <p className="text-xs">{focus.slot.course.zone}</p>
            </div>
            <div className="min-w-0 flex-1 basis-44">
              <h3 className="text-lg font-semibold">{[focus.slot.course.snapshot.name, focus.slot.course.snapshot.form,
                focus.slot.course.snapshot.strength].filter(Boolean).join(" · ")}</h3>
              <p>{med.dose} · {focus.slot.course.dose} {focus.slot.course.unit}</p>
            </div>
          </div>
          {!focus.slot.choices.length && <p>{med.missing}</p>}
          {focus.slot.choices.length > 1 && <p>{med.repeat}</p>}
        </> : <p>{slots.length ? t.complete : t.noPlan}</p>}
        <div className="flex flex-wrap gap-2">
          {focus && focus.slot.choices.length > 0 && <button className="primary" onClick={() => {
            setSaved(false);
            setMark({ item: focus, state: medicationState });
          }}>{t.mark}</button>}
          <button onClick={() => open("medications")}>{t.showPlan}</button>
        </div>
        {saved && <p role="status">{t.saved}</p>}
      </section>
      <section className="sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button className="daily-heading" onClick={() => open("diary")}>{t.wellbeing} · {observed.length}</button>
          <button className="primary" onClick={() => note()}>+ {t.add}</button>
        </div>
        {latest ? <article className="grid gap-3">
          <div className="flex items-center gap-4">
            <time className="text-muted" dateTime={latest.at}>{latest.local.slice(11)}</time>
            {latest.score && <strong className="text-xl text-accent">{latest.score}/5</strong>}
          </div>
          {latest.body && <p className="line-clamp-3 whitespace-pre-wrap">{latest.body}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => note(latest)}>{t.edit}</button>
            <button onClick={() => note(latest, true)}>{t.remove}</button>
            <button onClick={() => open("diary")}>{t.more}</button>
          </div>
        </article> : <p className="text-muted">{t.noNotes}</p>}
      </section>
      <section>
        <button className="daily-heading" onClick={() => open("measurements")}>{t.measurements}</button>
        <p className="text-sm text-muted">{readings.length ? t.latest : t.noReadings}</p>
        {readings.slice(0, 3).map(row => <div key={row.id}>
          <div className="flex justify-between gap-2">
            <span>{row.name}</span>
            <time className="text-sm text-muted" dateTime={row.at}>{row.local.slice(11)}</time>
          </div>
          <strong className="text-xl text-accent">{language === "ru" ? row.value.replace(".", ",") : row.value} {row.symbol}</strong>
        </div>)}
      </section>
      <section>
        <button className="daily-heading" onClick={() => open("symptoms")}>{t.symptoms}</button>
        <p className="text-sm text-muted">{active.length ? t.ongoing + " · " + active.length : t.noSymptoms}</p>
        {active.slice(0, 3).map(row => <div key={row.id} className="flex items-center justify-between gap-2">
          <div>{row.name}<p className="text-sm text-muted">{row.start.local.replace("T", " ")}</p></div>
          <strong className="text-accent">{row.intensity}/10</strong>
        </div>)}
      </section>
    </section>
    {mark && <div className="diary">
      <MedicationEditor action={{ kind: "mark", med: mark.item.med, slot: mark.item.slot }}
        state={mark.state} session={session} day={day} language={language}
        cancel={() => setMark(undefined)} done={() => { setMark(undefined); setSaved(true); }} />
    </div>}
  </>;
}
