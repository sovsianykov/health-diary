"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { shiftDay, weekOf } from "@/features/calendar/week";

import { languageKey, messages, parseLanguage, type Language } from "@/lib/i18n";

import { zoneKey, lockKey, parseZone, parseLock, lockOptions, zones } from "@/features/settings/preferences";
import { ZoneContext } from "@/features/settings/zone";
import { localMinute } from "@/lib/event-time";
import { Diary } from "@/features/diary/diary";
import { CloudAccess } from "@/components/cloud-access";
import { OfflineStatus } from "@/components/offline-status";
import { VaultGate } from "@/features/vault/vault-gate";
const themeKey = "health-diary.theme";
function parseTheme(value: string | null) {
  return value === "dark" || value === "light" ? value : "system";
}

export default function Home() {
  const [language, setLanguage] = useState<Language>("ru");
  const t = messages[language];
  const [theme, setTheme] = useState<ReturnType<typeof parseTheme>>("system");
  const [zone, setZone] = useState("system");
  const [lockMinutes, setLockMinutes] = useState(5);
  const timeZone = zone === "system" ? undefined : zone;
  const [temporary, setTemporary] = useState(false);
  const settings = useRef<HTMLDialogElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function savePreference(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      setTemporary(true);
    }
  }
  const fullDate = new Intl.DateTimeFormat(t.locale, { dateStyle: "long" });
  const weekday = new Intl.DateTimeFormat(t.locale, { weekday: "short" });

  function changeLanguage(value: string) {
    const next = parseLanguage(value);
    setLanguage(next);
    savePreference(languageKey, next);
  }

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t.title;
  }, [language, t.title]);

  const [now, setNow] = useState<Date | null>(null);
  const [selection, setSelection] = useState<Date | null>(null);
  const onLock = useCallback(() => {
    setSelection(null);
    setSettingsOpen(false);
  }, [setSelection, setSettingsOpen]);

  useEffect(() => {
    const refresh = () => setNow(new Date());
    refresh();
    const restorePreferences = () => {
      try {
        setZone(parseZone(localStorage.getItem(zoneKey)));
        setLockMinutes(parseLock(localStorage.getItem(lockKey)));
        setLanguage(parseLanguage(localStorage.getItem(languageKey)));
        setTheme(parseTheme(localStorage.getItem(themeKey)));
      } catch {
        setTemporary(true);
      }
    };
    restorePreferences();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  function resetPreferences() {
    if (!window.confirm(t.confirmReset)) return;
    setLanguage("ru");
    setTheme("system");
    setZone("system");
    setLockMinutes(5);
    setTemporary(false);
    try {
      for (const key of [languageKey, themeKey, zoneKey, lockKey]) localStorage.removeItem(key);
    } catch {
      setTemporary(true);
    }
  }

  const currentDay = now && new Date(localMinute(now, timeZone).slice(0, 10) + "T12:00:00");
  const selected = selection ?? currentDay;
  const today = selection === null;
  const dateValue = selected && [
    String(selected.getFullYear()).padStart(4, "0"),
    String(selected.getMonth() + 1).padStart(2, "0"),
    String(selected.getDate()).padStart(2, "0"),
  ].join("-");

  return (
    <div className="lg:pl-60">
      <main className="mx-auto max-w-3xl px-3 pt-6 pb-[calc(8rem+env(safe-area-inset-bottom))] sm:px-8 sm:pt-12">
        <header className="mb-12 flex items-center justify-between">
          <div className="flex items-center gap-3 text-xl font-bold tracking-tight">
            <svg aria-hidden="true" width="38" height="38" viewBox="0 0 40 40">
              <rect width="40" height="40" rx="13" fill="var(--accent)" />
              <path d="M7 21h7l4-10 5 18 4-8h6" fill="none" stroke="var(--on-accent)" strokeWidth="2.6" strokeLinejoin="round" />
            </svg>
            Health Diary
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden text-sm text-muted sm:inline">{t.preview}</span>
            <select
              aria-label={t.language}
              value={language}
              onChange={event => changeLanguage(event.target.value)}
              className="min-h-12 cursor-pointer rounded-xl bg-surface px-2 text-sm font-medium text-accent focus-visible:outline-2"
            >
              <option lang="ru" value="ru">Русский</option>
              <option lang="en" value="en">English</option>
            </select>
          </div>
        </header>
        <OfflineStatus language={language} />
        <ZoneContext.Provider value={timeZone}>
        <VaultGate language={language} lockMinutes={lockMinutes} onLock={onLock}>
          {!today && (
            <label className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface p-3 font-medium">
              {t.choose}
              <input
                type="date"
                min="0100-01-01"
                max="9999-12-31"
                className="min-h-12 rounded-lg px-2 text-accent"
                value={dateValue ?? ""}
                onChange={event => {
                  const input = event.currentTarget;
                  if (input.value && input.validity.valid) {
                    setSelection(new Date(input.value + "T12:00:00"));
                  }
                }}
              />
            </label>
          )}
          <section aria-label={t.calendar} className="min-h-52">
            <div className="flex items-center justify-between gap-2">
              <div aria-live="polite">
                <h1 className="text-3xl font-semibold tracking-tight">{today ? t.today : t.diary}</h1>
                <p className="mt-1 text-muted">{selected ? fullDate.format(selected) : t.loading}</p>
              </div>
              <div className="flex gap-1">
                <button aria-label={t.previous} disabled={!selected} onClick={() => selected && setSelection(shiftDay(selected, -7))}>‹</button>
                <button aria-label={t.next} disabled={!selected} onClick={() => selected && setSelection(shiftDay(selected, 7))}>›</button>
              </div>
            </div>
            <div className="mt-6 grid grid-cols-7 gap-1 sm:gap-3">
              {selected && weekOf(selected).map(day => (
                <button
                  key={day.getTime()}
                  aria-label={fullDate.format(day)}
                  aria-pressed={selected.toDateString() === day.toDateString()}
                  aria-current={day.toDateString() === currentDay?.toDateString() ? "date" : undefined}
                  onClick={() => setSelection(today && day.toDateString() === currentDay?.toDateString() ? null : day)}
                  className="flex flex-col items-center gap-1 py-3"
                >
                  <span className="text-sm capitalize">{weekday.format(day)}</span>
                  <span className="text-lg font-semibold">{day.getDate()}</span>
                </button>
              ))}
            </div>
          </section>
          {!today && <button className="mb-4 px-5 text-base" onClick={() => setSelection(null)}>{t.reset}</button>}
          {dateValue && now && (
            <Diary now={now} day={dateValue} language={language} selectDay={setSelection}
              navigation={{
                labels: t, diary: !today,
                onToday: () => setSelection(null),
                onDiary: () => setSelection(selection ?? currentDay ?? new Date()),
                onMore: () => {
                  settings.current?.showModal();
                  setSettingsOpen(true);
                },
              }}
            />
          )}
          <dialog ref={settings} aria-labelledby="settings-title" onClose={() => setSettingsOpen(false)}>
            <h2 className="text-xl font-semibold" id="settings-title">{t.settings}</h2>
            <label className="my-6 grid gap-2 font-medium">
              {t.theme}
              <select
                className="min-h-12 rounded-xl border border-current px-3 text-accent"
                value={theme}
                onChange={event => {
                  const next = parseTheme(event.target.value);
                  setTheme(next);
                  savePreference(themeKey, next);
                }}
              >
                <option value="system">{t.system}</option>
                <option value="light">{t.light}</option>
                <option value="dark">{t.dark}</option>
              </select>
            </label>
            <label className="mb-3 grid gap-2 font-medium">
              {t.zone}
              <select className="min-h-12 w-full min-w-0 rounded-xl border px-3 text-accent" value={zone}
                onChange={event => {
                  const value = parseZone(event.target.value);
                  setZone(value);
                  savePreference(zoneKey, value);
                }}>
                <option value="system">{t.automatic}</option>
                {zones(zone).map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <p className="text-sm text-muted">{t.zoneHint}</p>
            <label className="my-5 grid gap-2 font-medium">
              {t.lock}
              <select className="min-h-12 rounded-xl border px-3 text-accent" value={lockMinutes}
                onChange={event => {
                  const value = parseLock(event.target.value);
                  setLockMinutes(value);
                  savePreference(lockKey, String(value));
                }}>
                {lockOptions.map(minutes => <option key={minutes} value={minutes}>{minutes}</option>)}
              </select>
            </label>
            {settingsOpen && <CloudAccess language={language} />}
            <button type="button" className="mb-3 w-full text-base" onClick={resetPreferences}>{t.defaults}</button>
            {temporary && <p role="status" className="mb-4 text-muted">{t.temporary}</p>}
            <form method="dialog">
              <button className="w-full text-base font-semibold">{t.close}</button>
            </form>
          </dialog>
        </VaultGate>
        </ZoneContext.Provider>
      </main>
    </div>
  );
}
