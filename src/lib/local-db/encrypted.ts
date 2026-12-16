import { decryptRecord, encryptRecord, type Session } from "../crypto/records";
import type { StoredRecord } from "./changes";
import { openRepository } from "./repository";

export type Revision = { id: string; revision: number; version: string };

export async function decodePayload(session: Session, row: StoredRecord): Promise<unknown> {
  const bytes = await decryptRecord(session, row.recordId, row.envelope);
  if (bytes === null) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } finally {
    bytes.fill(0);
  }
}

export function encryptedRepository<T>(
  session: Session,
  decode: (session: Session, row: StoredRecord) => Promise<T | null>,
) {
  const db = openRepository(session.vaultId);

  async function commit(value: object | null, original?: Revision, dependency?: Revision | Revision[], expectedCount?: number) {
    const recordId = original?.id ?? crypto.randomUUID();
    const version = String(BigInt(original?.version ?? "0") + BigInt(1));
    const content = value ? new TextEncoder().encode(JSON.stringify(value)) : null;
    try {
      const envelope = await encryptRecord(session, recordId, version, content);
      session.signal.throwIfAborted();
      return await db.commit({
        opId: crypto.randomUUID(), expectedRevision: original?.revision ?? 0, envelope,
      }, dependency, expectedCount);
    } finally {
      content?.fill(0);
    }
  }

  return {
    close: db.close,
    async read(id: string) {
      const row = await db.read(id);
      return row ? decode(session, row) : null;
    },
    commit,
    watch(update: (entries: T[], damaged: boolean, count: number) => void, fail: () => void) {
      let generation = 0;
      const unsubscribe = db.watchRecords(async rows => {
        const token = ++generation;
        const entries: T[] = [];
        let damaged = false;
        for (const row of rows) {
          if (token !== generation || session.signal.aborted) return;
          try {
            const entry = await decode(session, row);
            if (entry) entries.push(entry);
          } catch {
            damaged = true;
          }
        }
        if (token === generation && !session.signal.aborted) {
          update(entries, damaged, rows.length);
        }
      }, () => {
        generation++;
        if (!session.signal.aborted) fail();
      });
      return () => {
        generation++;
        unsubscribe();
      };
    },
  };
}
