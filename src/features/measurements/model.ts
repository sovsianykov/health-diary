import type { Session } from "../../lib/crypto/records";
import { eventTime, type EventTime } from "../../lib/event-time";
import { decodePayload, encryptedRepository, type Revision } from "../../lib/local-db/encrypted";
import { requireId, type StoredRecord } from "../../lib/local-db/changes";

export type Unit = { id: string; symbol: string; dimension: string; archived: boolean };
export type Indicator = { id: string; name: string; precision: number; unitIds: string[]; archived: boolean };
type CatalogData = { kind: "MeasurementCatalog"; units: Unit[]; types: Indicator[] };
export type Catalog = CatalogData & Revision;
type ReadingData = EventTime & {
  kind: "Measurement"; typeId: string; unitId: string; name: string; symbol: string;
  precision: number; value: string; note: string; createdAt: string; updatedAt: string;
};
export type Reading = ReadingData & Revision;
type Draft = Pick<ReadingData, "typeId" | "unitId" | "value" | "note" | "local"> & { offset?: number; zone?: string };

export function decimal(input: string, precision: number) {
  const value = input.trim().replace(",", ".");
  if (!Number.isSafeInteger(precision) || precision < 0 ||
      !/^-?\d+(?:\.\d+)?$/.test(value) || (value.split(".")[1]?.length ?? 0) > precision) {
    throw new Error("INVALID_VALUE");
  }
  return value;
}

function normalized(input: string) {
  return input.trim().normalize("NFC").toLowerCase();
}

function checkCatalog(data: CatalogData) {
  const names = new Set<string>();
  const symbols = new Set<string>();
  const ids = new Set<string>();
  for (const unit of data.units) {
    const key = JSON.stringify([normalized(unit.dimension), normalized(unit.symbol)]);
    if (!unit.symbol.trim() || !unit.dimension.trim() || typeof unit.archived !== "boolean" ||
        ids.has(requireId(unit.id)) || symbols.has(key)) throw new Error("INVALID_UNIT");
    ids.add(unit.id);
    symbols.add(key);
  }
  for (const type of data.types) {
    const name = normalized(type.name);
    if (!name || names.has(name) || typeof type.archived !== "boolean" ||
        !Number.isSafeInteger(type.precision) || type.precision < 0 || ids.has(requireId(type.id)) ||
        !Array.isArray(type.unitIds) || !type.unitIds.length ||
        type.unitIds.some(id => !data.units.some(unit => unit.id === id)) ||
        (!type.archived && !data.units.some(unit => type.unitIds.includes(unit.id) && !unit.archived))) {
      throw new Error("INVALID_TYPE");
    }
    const dimensions = data.units.filter(unit => type.unitIds.includes(unit.id))
      .map(unit => normalized(unit.dimension));
    if (new Set(dimensions).size !== 1) throw new Error("INCOMPATIBLE_UNITS");
    ids.add(type.id);
    names.add(name);
  }
}

async function decode(session: Session, row: StoredRecord): Promise<Catalog | Reading | null> {
  return parseMeasurement(await decodePayload(session, row), row, session.vaultId);
}

export function parseMeasurement(payload: unknown, row: StoredRecord, vaultId: string): Catalog | Reading | null {
  const data = payload as CatalogData | ReadingData | null;
  if (data?.kind === "MeasurementCatalog") {
    if (row.recordId !== vaultId) throw new Error("INVALID_CATALOG");
    checkCatalog(data);
  } else if (data?.kind === "Measurement") {
    requireId(data.unitId);
    requireId(data.typeId);
    decimal(data.value, data.precision);
    if (!data.name.trim() || !data.symbol.trim() || typeof data.note !== "string" ||
        typeof data.zone !== "string" || !Number.isInteger(data.offset) ||
        new Date(Date.parse(data.at) + data.offset * 60000).toISOString().slice(0, 16) !== data.local) {
      throw new Error("INVALID_READING");
    }
  } else return null;
  return { ...data, id: row.recordId, revision: row.localRevision, version: row.envelope.version };
}

export function measurementRepository(session: Session) {
  const db = encryptedRepository(session, decode);
  const empty: Catalog = {
    kind: "MeasurementCatalog", id: session.vaultId, revision: 0, version: "0", units: [], types: [],
  };
  function catalog(current: Catalog, units: Unit[], types: Indicator[]) {
    const data: CatalogData = { kind: "MeasurementCatalog", units, types };
    checkCatalog(data);
    return db.commit(data, current);
  }
  return {
    close: db.close,
    watch(update: (catalog: Catalog, readings: Reading[], damaged: boolean) => void, fail: () => void) {
      return db.watch((rows, damaged) => {
        const catalog = rows.find(row => row.kind === "MeasurementCatalog") ?? empty;
        const readings = rows.filter(row => row.kind === "Measurement");
        update(catalog, readings.sort((a, b) => b.at.localeCompare(a.at)), damaged);
      }, fail);
    },
    unit(current: Catalog, symbol: string, dimension: string) {
      const unit = { id: crypto.randomUUID(), symbol: symbol.trim(), dimension: dimension.trim(), archived: false };
      return catalog(current, [...current.units, unit], current.types);
    },
    type(current: Catalog, name: string, precision: number, unitIds: string[], id?: string) {
      const type = { id: id ?? crypto.randomUUID(), name: name.trim(), precision, unitIds, archived: false };
      return catalog(current, current.units, [...current.types.filter(item => item.id !== id), type]);
    },
    archive(current: Catalog, id: string) {
      const toggle = <T extends Unit | Indicator>(item: T) =>
        item.id === id ? { ...item, archived: !item.archived } : item;
      return catalog(current, current.units.map(toggle), current.types.map(toggle));
    },
    save(current: Catalog, draft: Draft, original?: Reading) {
      const type = current.types.find(item => item.id === draft.typeId && !item.archived);
      const unit = current.units.find(item => item.id === draft.unitId && !item.archived);
      const preserve = original && original.typeId === draft.typeId && original.unitId === draft.unitId;
      if (!preserve && (!type || !unit || !type.unitIds.includes(unit.id))) throw new Error("INVALID_UNIT");
      const precision = preserve ? original.precision : type!.precision;
      const now = new Date().toISOString();
      const data: ReadingData = {
        kind: "Measurement", ...eventTime(draft, original),
        typeId: draft.typeId, unitId: draft.unitId, precision,
        name: preserve ? original.name : type!.name, symbol: preserve ? original.symbol : unit!.symbol,
        value: decimal(draft.value, precision), note: draft.note.trim(),
        createdAt: original?.createdAt ?? now, updatedAt: now,
      };
      return db.commit(data, original, current);
    },
    remove: (original: Reading) => db.commit(null, original),
  };
}
