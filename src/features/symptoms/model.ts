import type { Session } from "../../lib/crypto/records";
import { eventTime, type EventTime } from "../../lib/event-time";
import { requireId, type StoredRecord } from "../../lib/local-db/changes";
import { decodePayload, encryptedRepository, type Revision } from "../../lib/local-db/encrypted";
import { parseEntry, type Entry } from "../diary/entries";

type Definition = { kind: "SymptomType"; name: string; archived: boolean };
type EpisodeData = {
  kind: "SymptomEntry"; typeId: string; name: string; intensity: number;
  start: EventTime; end: EventTime | null; diaryId: string | null;
  createdAt: string; updatedAt: string;
};
export type Symptom = Definition & Revision;
export type Episode = EpisodeData & Revision;
export type Snapshot = { types: Symptom[]; episodes: Episode[]; notes: Entry[]; count: number };
export type Draft = {
  typeId: string; intensity: number; diaryId: string | null;
  start: { local: string; offset?: number; zone?: string };
  end: { local: string; offset?: number; zone?: string } | null;
};

function normalized(name: string) {
  return name.trim().replace(/\s+/gu, " ").normalize("NFC").toLowerCase();
}

function checkEpisode(data: EpisodeData) {
  requireId(data.typeId);
  if (data.diaryId !== null) requireId(data.diaryId);
  if (!Number.isInteger(data.intensity) || data.intensity < 0 || data.intensity > 10) {
    throw new Error("INTENSITY");
  }
  for (const point of data.end ? [data.start, data.end] : [data.start]) {
    if (typeof point.zone !== "string" || !Number.isInteger(point.offset) ||
        new Date(Date.parse(point.at) + point.offset * 60000).toISOString().slice(0, 16) !== point.local) {
      throw new Error("INVALID_TIME");
    }
  }
  if (data.end && Date.parse(data.end.at) < Date.parse(data.start.at)) throw new Error("INTERVAL");
}

export function onDay(item: Episode, day: string) {
  return item.start.local.slice(0, 10) <= day && (!item.end || item.end.local.slice(0, 10) >= day);
}

async function decode(session: Session, row: StoredRecord): Promise<Symptom | Episode | Entry | null> {
  return parseSymptom(await decodePayload(session, row), row);
}

export function parseSymptom(payload: unknown, row: StoredRecord): Symptom | Episode | Entry | null {
  const data = payload as Definition | EpisodeData | Entry | null;
  if (data?.kind === "DiaryEntry") return parseEntry(data, row);
  if (data?.kind === "SymptomType") {
    if (!normalized(data.name) || typeof data.archived !== "boolean") throw new Error("NAME");
  } else if (data?.kind === "SymptomEntry") {
    if (!normalized(data.name)) throw new Error("NAME");
    checkEpisode(data);
  } else return null;
  return { ...data, id: row.recordId, revision: row.localRevision, version: row.envelope.version };
}

export function symptomRepository(session: Session) {
  const db = encryptedRepository(session, decode);
  return {
    close: db.close,
    watch(update: (state: Snapshot, damaged: boolean) => void, fail: () => void) {
      return db.watch((items, damaged, count) => update({
        types: items.filter(item => item.kind === "SymptomType").sort((a, b) => a.name.localeCompare(b.name)),
        episodes: items.filter(item => item.kind === "SymptomEntry").sort((a, b) => b.start.at.localeCompare(a.start.at)),
        notes: items.filter(item => item.kind === "DiaryEntry").sort((a, b) => b.at.localeCompare(a.at)),
        count,
      }, damaged), fail);
    },
    define(state: Snapshot, name: string, original?: Symptom, archived = false) {
      const key = normalized(name);
      if (!key || state.types.some(type => type.id !== original?.id && normalized(type.name) === key)) {
        throw new Error("NAME");
      }
      const value: Definition = { kind: "SymptomType", name: name.trim(), archived };
      return db.commit(value, original, state.types, state.count);
    },
    async save(state: Snapshot, draft: Draft, original?: Episode) {
      const current = original && await db.read(original.id);
      if (original && (current?.kind !== "SymptomEntry" || current.revision !== original.revision)) {
        throw new Error("STALE_REVISION");
      }
      const type = await db.read(draft.typeId);
      const selected = state.types.find(item => item.id === draft.typeId);
      if (!selected || type?.kind !== "SymptomType" || (type.archived && original?.typeId !== type.id)) {
        throw new Error("TYPE");
      }
      if (selected.revision !== type.revision) throw new Error("STALE_REVISION");
      const dependencies: Revision[] = [type];
      if (draft.diaryId !== null) {
        const note = await db.read(draft.diaryId);
        const shown = state.notes.find(item => item.id === draft.diaryId);
        if (!shown || note?.kind !== "DiaryEntry") throw new Error("LINK");
        if (note.revision !== shown.revision) throw new Error("STALE_REVISION");
        dependencies.push(note);
      }
      const now = new Date().toISOString();
      const value: EpisodeData = {
        kind: "SymptomEntry", typeId: type.id, name: original?.typeId === type.id ? original.name : type.name,
        start: eventTime(draft.start, original?.start),
        end: draft.end ? eventTime(draft.end, original?.end ?? undefined) : null,
        intensity: draft.intensity, diaryId: draft.diaryId,
        createdAt: original?.createdAt ?? now, updatedAt: now,
      };
      checkEpisode(value);
      return db.commit(value, original, dependencies);
    },
    remove: (episode: Episode) => db.commit(null, episode),
  };
}
