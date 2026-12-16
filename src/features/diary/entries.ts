import type { Session } from "../../lib/crypto/records";
import type { StoredRecord } from "../../lib/local-db/changes";
import { decodePayload, encryptedRepository } from "../../lib/local-db/encrypted";
import { eventTime } from "../../lib/event-time";

export type Draft = { local: string; score: number | null; body: string; tags: string; offset?: number; zone?: string };
type Observation = {
  kind: "DiaryEntry";
  local: string;
  at: string;
  zone: string;
  offset: number;
  score: number | null;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};
export type Entry = Observation & { id: string; revision: number; version: string };

function checkFields(body: string, score: number | null) {
  if (typeof body !== "string" || (!body.trim() && score === null) ||
      (score !== null && (!Number.isInteger(score) || score < 1 || score > 5))) {
    throw new Error("INVALID_ENTRY");
  }
}

function observation(draft: Draft, original?: Entry): Observation {
  const { score } = draft;
  const body = draft.body.trim();
  checkFields(body, score);
  const now = new Date();
  return {
    kind: "DiaryEntry", ...eventTime(draft, original), score, body,
    tags: [...new Set(draft.tags.split(",").map(tag => tag.trim()).filter(Boolean))],
    createdAt: original?.createdAt ?? now.toISOString(), updatedAt: now.toISOString(),
  };
}

export async function decodeEntry(session: Session, row: StoredRecord): Promise<Entry | null> {
  return parseEntry(await decodePayload(session, row), row);
}

export function parseEntry(payload: unknown, row: StoredRecord): Entry | null {
  const data = payload as Observation | null;
  if (data?.kind !== "DiaryEntry") return null;
  checkFields(data.body, data.score);
  if (!Array.isArray(data.tags) || !data.tags.every(tag => typeof tag === "string") ||
      typeof data.zone !== "string" || !Number.isInteger(data.offset) ||
      typeof data.at !== "string" || typeof data.createdAt !== "string" ||
      typeof data.updatedAt !== "string" ||
      new Date(Date.parse(data.at) + data.offset * 60000).toISOString().slice(0, 16) !== data.local) {
    throw new Error("INVALID_ENTRY");
  }
  return { ...data, id: row.recordId, revision: row.localRevision, version: row.envelope.version };
}

export function diaryRepository(session: Session) {
  const repo = encryptedRepository(session, decodeEntry);
  return {
    close: repo.close,
    save: (draft: Draft, original?: Entry) => repo.commit(observation(draft, original), original),
    remove: (original: Entry) => repo.commit(null, original),
    watch(update: (entries: Entry[], damaged: boolean) => void, fail: () => void) {
      return repo.watch((rows, damaged) => update(rows.sort((a, b) => b.at.localeCompare(a.at)), damaged), fail);
    },
  };
}
