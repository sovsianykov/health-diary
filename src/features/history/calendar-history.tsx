"use client";

import { useEffect, useMemo, useState } from "react";
import type { Session } from "../../lib/crypto/records";
import type { Language } from "../../lib/i18n";
import { Navigation, type NavigationProps } from "../../components/layout/navigation";
import { watchItems, type Item } from "../dashboard/summary";
import { categories, filterEvents, monthGrid, moveMonth, timeline, type Category, type Filter } from "./timeline";

const labels = {
  ru: {
    title: "История", previous: "Предыдущий месяц", next: "Следующий месяц",
    diary: "Самочувствие", measurements: "Измерения", medications: "Приёмы", symptoms: "Симптомы",
    all: "Все категории", filter: "Категория", period: "Период", day: "За день", month: "За месяц",
    entire: "Всё время", reset: "Сбросить фильтры", empty: "Нет событий за выбранный период",
    start: "Начало", end: "Окончание", taken: "Принято", skipped: "Пропущено", more: "Показать ещё",
    events: "События", loading: "Открываем историю…", error: "Не удалось прочитать историю.", retry: "Повторить",
  },
  en: {
    title: "History", previous: "Previous month", next: "Next month",
    diary: "Wellbeing", measurements: "Measurements", medications: "Medication log", symptoms: "Symptoms",
    all: "All categories", filter: "Category", period: "Period", day: "Day", month: "Month",
    entire: "All time", reset: "Reset filters", empty: "No events in this period",
    start: "Start", end: "End", taken: "Taken", skipped: "Skipped", more: "Show more",
    events: "Events", loading: "Opening history…", error: "Could not read history.", retry: "Retry",
  },
};

type Props = {
  session: Session; language: Language; day: string; navigation: NavigationProps;
  selectDay: (date: Date) => void; open: (section: Category) => void; add: () => void;
};

export function CalendarHistory({ session, language, day, navigation, selectDay, open, add }: Props) {
  const t = labels[language];
  const [items, setItems] = useState<Item[] | null>();
  const [filter, setFilter] = useState<Filter>("all");
  const [period, setPeriod] = useState<"day" | "month" | "all">("day");
  const [limit, setLimit] = useState(30);
  const [retry, setRetry] = useState(0);
  useEffect(() => watchItems(session, setItems, () => setItems(null)), [session, retry]);
  const events = useMemo(() => timeline(items ?? [], language), [items, language]);
  const { counts, rows } = filterEvents(events, filter, day, period);
  const month = monthGrid(day);
  const date = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" });
  const title = new Intl.DateTimeFormat(language, { month: "long", year: "numeric", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });

  function select(key: string) {
    setLimit(30);
    selectDay(new Date(key + "T12:00:00"));
  }

  return <>
    <Navigation {...navigation} onAdd={add} />
    <section className="diary mt-6 grid min-w-0 gap-4" aria-label={t.title}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t.filter}
          <select value={filter} onChange={event => {
            const value = event.target.value;
            setFilter(categories.find(item => item === value) ?? "all");
            setLimit(30);
          }}>
            <option value="all">{t.all}</option>
            {categories.map(category => <option key={category} value={category}>{t[category]}</option>)}
          </select>
        </label>
        <label>{t.period}
          <select value={period} onChange={event => {
            const value = event.target.value;
            setPeriod(value === "month" || value === "all" ? value : "day");
            setLimit(30);
          }}>
            <option value="day">{t.day}</option>
            <option value="month">{t.month}</option>
            <option value="all">{t.entire}</option>
          </select>
        </label>
      </div>
      <button onClick={() => { setPeriod("day"); setFilter("all"); setLimit(30); }}>{t.reset}</button>
      {items === null ? <div role="alert">
        {t.error} <button onClick={() => { setItems(undefined); setRetry(value => value + 1); }}>{t.retry}</button>
      </div> : !items ? <p role="status">{t.loading}</p> : <>
        <div className="month-grid rounded-3xl bg-surface p-2 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-1">
            <button aria-label={t.previous} disabled={day.startsWith("0100-01")} onClick={() => select(moveMonth(day, -1))}>‹</button>
            <h2 className="text-center font-semibold capitalize" aria-live="polite">{title.format(new Date(day))}</h2>
            <button aria-label={t.next} disabled={day.startsWith("9999-12")} onClick={() => select(moveMonth(day, 1))}>›</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {Array.from({ length: 7 }, (_, index) =>
              <span className="text-sm capitalize text-muted" key={index}>{weekday.format(Date.UTC(2024, 0, index + 1))}</span>)}
            {month.days.map((key, index) => {
              const count = counts.get(key) ?? 0;
              return <button key={key} style={index === 0 ? { gridColumnStart: month.padding + 1 } : undefined}
                aria-label={date.format(new Date(key)) + " · " + t.events + " " + count}
                aria-pressed={key === day} onClick={() => { setPeriod("day"); select(key); }}>
                <span>{index + 1}</span>
                <span className="text-xs">{count || " "}</span>
              </button>;
            })}
          </div>
        </div>
        <h2 className="text-xl font-semibold" aria-live="polite">{t.events} · {rows.length}</h2>
        {!rows.length && <p className="text-muted">{t.empty}</p>}
        {rows.slice(0, limit).map(event => (
          <button key={event.key} className="history-row" onClick={() => {
            select(event.local.slice(0, 10));
            open(event.section);
          }}>
            <time className="text-sm text-muted" dateTime={event.at}>{event.local.replace("T", " ")} · {event.zone}</time>
            <strong>{[t[event.section], event.label && t[event.label], event.title].filter(Boolean).join(" · ")}</strong>
            <span className="line-clamp-2">{event.detail}</span>
          </button>
        ))}
        {rows.length > limit && <button onClick={() => setLimit(value => value + 30)}>{t.more}</button>}
      </>}
    </section>
  </>;
}
