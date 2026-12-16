"use client";

import { useZone } from "../settings/zone";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigation, type NavigationProps } from "../../components/layout/navigation";
import type { Language } from "../../lib/i18n";
import type { Session } from "../../lib/crypto/records";
import { localMinute, possibleTimes } from "../../lib/event-time";
import { measurementRepository, type Catalog, type Indicator, type Reading } from "./model";

const text = {
  ru: {
    title: "Измерения", unit: "Единица", type: "Показатель", add: "Добавить измерение",
    units: "Единицы", types: "Показатели", newUnit: "Новая единица", newType: "Новый показатель",
    name: "Название", dimension: "Величина, например масса", symbol: "Обозначение, например кг",
    precision: "Знаков после запятой", value: "Значение", note: "Заметка", time: "Дата и время",
    offset: "Уточните время", history: "Вся история", day: "За день", empty: "Нет измерений",
    setup: "Создайте единицу измерения, затем показатель. После этого можно записать первое значение.",
    save: "Сохранить", cancel: "Отмена", edit: "Изменить", remove: "Удалить", restore: "Вернуть",
    archive: "В архив", confirm: "Удалить измерение из истории?", discard: "Закрыть без сохранения?",
    choose: "Выберите", all: "Все показатели", saved: "Сохранено на устройстве", loading: "Открываем измерения…",
    failed: "Не удалось открыть часть данных. Повторите после разблокировки.",
    INCOMPATIBLE_UNITS: "Выберите единицы одной величины.",
    INVALID_VALUE: "Введите число с допустимым количеством десятичных знаков.",
    INVALID_UNIT: "Проверьте обозначение, величину и доступность единицы. Дубликаты запрещены.",
    INVALID_TYPE: "Укажите уникальное название, точность и хотя бы одну активную единицу для каждого показателя.",
    INVALID_TIME: "Уточните время наблюдения.", FUTURE: "Время измерения не может быть в будущем.",
    STALE_REVISION: "Данные изменились. Откройте актуальную версию.",
    error: "Не удалось сохранить. Проверьте свободное место и повторите попытку.",
  },
  en: {
    title: "Measurements", unit: "Unit", type: "Indicator", add: "Add measurement",
    units: "Units", types: "Indicators", newUnit: "New unit", newType: "New indicator",
    name: "Name", dimension: "Quantity, e.g. mass", symbol: "Symbol, e.g. kg",
    precision: "Decimal places", value: "Value", note: "Note", time: "Date and time",
    offset: "Choose the time", history: "All history", day: "Selected day", empty: "No measurements",
    setup: "Create a unit, then an indicator. You can then record your first measurement.",
    save: "Save", cancel: "Cancel", edit: "Edit", remove: "Delete", restore: "Restore",
    archive: "Archive", confirm: "Delete this measurement from history?", discard: "Discard unsaved changes?",
    choose: "Choose", all: "All indicators", saved: "Saved on this device", loading: "Opening measurements…",
    failed: "Some data could not be opened. Try unlocking again.",
    INCOMPATIBLE_UNITS: "Choose units of the same quantity.",
    INVALID_VALUE: "Enter a number within the allowed decimal places.",
    INVALID_UNIT: "Check the symbol, quantity and availability. Duplicates are not allowed.",
    INVALID_TYPE: "Each indicator needs a unique name, precision and at least one active unit.",
    INVALID_TIME: "Check the observation time.", FUTURE: "The measurement cannot be in the future.",
    STALE_REVISION: "Data has changed. Reopen the latest version.",
    error: "Could not save. Check the available storage and try again.",
  },
};

type Props = {
  day: string; language: Language; session: Session; navigation: NavigationProps;
  selectDay: (date: Date) => void;
};
type Action =
  | { kind: "unit" }
  | { kind: "type"; type?: Indicator }
  | { kind: "reading"; reading?: Reading }
  | { kind: "remove"; reading: Reading }
  | { kind: "archive"; id: string; label: string; archived: boolean };

export function Measurements({ day, language, session, navigation, selectDay }: Props) {
  const t = text[language];
  const [catalog, setCatalog] = useState<Catalog>();
  const [rows, setRows] = useState<Reading[]>([]);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState("");
  const [editor, setEditor] = useState<{ action: Action; snapshot: Catalog }>();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const repo = measurementRepository(session);
    const stop = repo.watch((next, values, damaged) => {
      setCatalog(next);
      setRows(values);
      setFailed(damaged);
    }, () => setFailed(true));
    return () => { stop(); repo.close(); };
  }, [session]);

  function show(action: Action) {
    setSaved(false);
    if (catalog) setEditor({ action, snapshot: catalog });
  }
  const hasUnits = catalog?.units.some(unit => !unit.archived);
  const hasTypes = catalog?.types.some(type => !type.archived);
  function add() {
    if (!hasUnits) show({ kind: "unit" });
    else if (!hasTypes) show({ kind: "type" });
    else show({ kind: "reading" });
  }
  const visible = rows.filter(row => (all || row.local.slice(0, 10) === day) && (!filter || filter === row.typeId));
  return <>
    <Navigation {...navigation} onAdd={catalog ? add : undefined} />
    <section className="diary mt-6 grid gap-4">
      {failed && <p role="alert">{t.failed}</p>}
      {!catalog && !failed && <p>{t.loading}</p>}
      {catalog && <>
        {!hasTypes && <p className="text-muted">{t.setup}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="primary" onClick={add}>+ {!hasUnits ? t.newUnit : !hasTypes ? t.newType : t.add}</button>
          <button onClick={() => setAll(!all)}>{all ? t.day : t.history}</button>
        </div>
        {saved && <p role="status">{t.saved}</p>}
        <details className="rounded-2xl bg-surface p-4">
          <summary className="cursor-pointer font-semibold">{t.types} · {t.units}</summary>
          <div className="mt-4 grid gap-3">
            {catalog.types.map(type => <div key={type.id} className="flex flex-wrap items-center gap-2">
              <strong className="mr-auto break-all">{type.name}</strong>
              {!type.archived && <button onClick={() => show({ kind: "type", type })}>{t.edit}</button>}
              <button onClick={() => show({ kind: "archive", id: type.id, label: type.name, archived: type.archived })}>
                {type.archived ? t.restore : t.archive}
              </button>
            </div>)}
            {hasUnits && <button onClick={() => show({ kind: "type" })}>+ {t.newType}</button>}
            {catalog.units.map(unit => <div key={unit.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all">{unit.symbol} · {unit.dimension}</span>
              <button onClick={() => show({ kind: "archive", id: unit.id, label: unit.symbol, archived: unit.archived })}>
                {unit.archived ? t.restore : t.archive}
              </button>
            </div>)}
            <button onClick={() => show({ kind: "unit" })}>+ {t.newUnit}</button>
          </div>
        </details>
        {catalog.types.length > 0 && <select aria-label={t.type} value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="">{t.all}</option>
          {catalog.types.map(type => <option value={type.id} key={type.id}>{type.name}</option>)}
        </select>}
        {!visible.length && !failed && <p className="text-muted">{t.empty}</p>}
        {visible.map(row => <article key={row.id} className="grid min-w-0 gap-2 rounded-3xl bg-surface p-5 [overflow-wrap:anywhere]">
          <time dateTime={row.at} className="text-sm text-muted">{row.local.replace("T", " ")} · {row.zone}</time>
          <h3>{row.name}</h3>
          <strong className="text-2xl text-accent">{language === "ru" ? row.value.replace(".", ",") : row.value} {row.symbol}</strong>
          <p className="whitespace-pre-wrap">{row.note}</p>
          <div className="flex gap-2">
            <button onClick={() => show({ kind: "reading", reading: row })}>{t.edit}</button>
            <button onClick={() => show({ kind: "remove", reading: row })}>{t.remove}</button>
          </div>
        </article>)}
        {editor && <Editor action={editor.action} catalog={editor.snapshot} session={session}
          day={day} language={language} cancel={() => setEditor(undefined)}
          done={local => {
            setEditor(undefined);
            setSaved(true);
            if (local) {
              setFilter("");
              if (local.slice(0, 10) !== day) selectDay(new Date(local.slice(0, 10) + "T12:00:00"));
            }
          }} />}
      </>}
    </section>
  </>;
}

function Editor({ action, catalog, session, day, language, cancel, done }: {
  action: Action; catalog: Catalog; session: Session; day: string; language: Language;
  cancel: () => void; done: (local?: string) => void;
}) {
  const t = text[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const original = action.kind === "reading" ? action.reading : undefined;
  const zone = useZone();
  const [local, setLocal] = useState(() => original?.local ?? day + localMinute(new Date(), zone).slice(10));
  const [typeId, setTypeId] = useState(original?.typeId ?? catalog.types.find(type => !type.archived)?.id ?? "");
  const selected = catalog.types.find(type => type.id === typeId);
  const choices = possibleTimes(local, zone);
  const title = action.kind === "archive" ? (action.archived ? t.restore : t.archive)
    : action.kind === "unit" ? t.newUnit : action.kind === "remove" ? t.confirm
    : action.kind === "type" ? (action.type ? t.edit : t.newType) : original ? t.edit : t.add;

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
    const field = (name: string) => String(data.get(name) ?? "");
    const repo = measurementRepository(session);
    setBusy(true);
    setError("");
    try {
      switch (action.kind) {
        case "unit": await repo.unit(catalog, field("symbol"), field("dimension")); break;
        case "type": await repo.type(catalog, field("name"), Number(field("precision")), data.getAll("units").map(String), action.type?.id); break;
        case "archive": await repo.archive(catalog, action.id); break;
        case "remove": await repo.remove(action.reading); break;
        case "reading":
          await repo.save(catalog, {
            typeId, unitId: original?.unitId ?? field("unit"), value: field("value"), note: field("note"),
            local, zone, offset: field("offset") ? Number(field("offset")) : undefined,
          }, original);
      }
      if (!session.signal.aborted) done(action.kind === "reading" ? local : undefined);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "";
      setError(code in t && /^[A-Z_]+$/.test(code) ? t[code as keyof typeof t] : t.error);
    } finally {
      repo.close();
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="measure-title" onCancel={event => { event.preventDefault(); close(); }}>
    <form className="grid gap-4" autoComplete="off" onSubmit={submit} onChange={() => { dirty.current = true; }}>
      <h2 className="text-xl font-semibold" id="measure-title">{title}</h2>
      <fieldset disabled={busy} className="grid min-w-0 gap-3">
        {action.kind === "archive" && <p>{action.label}</p>}
        {action.kind === "remove" && <p>{action.reading.name} · {action.reading.local.replace("T", " ")}</p>}
        {action.kind === "unit" && <>
          <label>{t.dimension}<input name="dimension" required /></label>
          <label>{t.symbol}<input name="symbol" required /></label>
        </>}
        {action.kind === "type" && <>
          <label>{t.name}<input name="name" required defaultValue={action.type?.name} /></label>
          <label>{t.precision}<input name="precision" required type="number" min="0" step="1" defaultValue={action.type?.precision ?? 1} /></label>
          <fieldset>
            <legend>{t.units}</legend>
            {catalog.units.filter(unit => !unit.archived).map(unit =>
              <label className="flex min-h-12 items-center gap-3" key={unit.id}>
                <input type="checkbox" name="units" value={unit.id} defaultChecked={action.type?.unitIds.includes(unit.id)} />
                {unit.symbol} · {unit.dimension}
              </label>)}
          </fieldset>
        </>}
        {action.kind === "reading" && <>
          {original ? <p>{original.name} · {original.symbol}</p> : <>
            <label>{t.type}<select value={typeId} onChange={event => setTypeId(event.target.value)}>
              {catalog.types.filter(type => !type.archived).map(type => <option key={type.id} value={type.id}>{type.name}</option>)}
            </select></label>
            <label>{t.unit}<select name="unit" key={typeId} required>
              {catalog.units.filter(unit => !unit.archived && selected?.unitIds.includes(unit.id)).map(unit =>
                <option key={unit.id} value={unit.id}>{unit.symbol} · {unit.dimension}</option>)}
            </select></label>
          </>}
          <label>{t.value}<input name="value" inputMode="decimal" required defaultValue={original?.value} /></label>
          <small>{t.precision} · {original?.precision ?? selected?.precision}</small>
          <label>{t.time}<input type="datetime-local" value={local} required onChange={event => setLocal(event.target.value)} /></label>
          <small>{original?.local === local ? original.zone : zone}</small>
          {choices.length > 1 && original?.local !== local && <label>{t.offset}
            <select key={local} name="offset" defaultValue="" required>
              <option value="" disabled>{t.choose}</option>
              {choices.map(({ offset, instant }) => <option key={offset} value={offset}>{instant.toISOString().slice(11, 16)} UTC</option>)}
            </select>
          </label>}
          <label>{t.note}<textarea name="note" spellCheck={false} defaultValue={original?.note} /></label>
        </>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={close}>{t.cancel}</button>
        <button className="primary" type="submit" disabled={busy}>{action.kind === "remove" ? t.remove : t.save}</button>
      </div>
    </form>
  </dialog>;
}
