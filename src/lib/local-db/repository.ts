import Dexie, { liveQuery, type Table } from "dexie";
import {
  prepareChange, requireId, writeChange,
  type Change, type PendingOperation, type StoredRecord,
} from "./changes";

type Dependency = { id: string; revision: number };

class VaultDatabase extends Dexie {
  declare records: Table<StoredRecord, string>;
  declare outbox: Table<PendingOperation, string>;

  constructor(vaultId: string) {
    // Подписка должна передавать исходные Uint8Array без клонирования кэшем.
    super(`health-diary:${requireId(vaultId)}`, { cache: "disabled" });
    this.version(1).stores({
      records: "recordId",
      outbox: "opId, recordId",
    });
    this.version(2).stores({
      outbox: "opId, recordId, [state+nextAt]",
    });
    this.on("versionchange", () => this.close());
  }
}

// Создавать после выбора хранилища и проверки доступа на клиенте.
export function openRepository(vaultId: string) {
  const db = new VaultDatabase(vaultId);
  return {
    close: () => db.close(),

    snapshot() {
      return db.transaction("r", db.records, db.outbox, async () => ({
        records: await db.records.toArray(),
        operations: await db.outbox.toArray(),
      }));
    },

    async importSnapshot(records: StoredRecord[], operations: PendingOperation[], signal: AbortSignal) {
      await db.transaction("rw", db.records, db.outbox, async () => {
        if (await db.records.count() || await db.outbox.count()) throw new Error("NOT_EMPTY");
        await db.records.bulkAdd(records);
        await db.outbox.bulkAdd(operations);
        signal.throwIfAborted();
      });
    },

    watchRecords(onRows: (rows: StoredRecord[]) => void, onError: () => void) {
      const subscription = liveQuery(() => db.records.toArray()).subscribe({
        next: onRows, error: onError,
      });
      return () => subscription.unsubscribe();
    },

    async read(recordId: string) {
      return db.records.get(requireId(recordId));
    },

    async operationsFor(recordId: string) {
      const rows = await db.outbox.where("recordId").equals(requireId(recordId)).toArray();
      return rows.sort((a, b) => Number(BigInt(a.baseVersion) - BigInt(b.baseVersion)));
    },

    async commit(input: Change, dependency?: Dependency | Dependency[], expectedCount?: number) {
      const change = prepareChange(vaultId, input);
      return db.transaction("rw", db.records, db.outbox, async () => {
        // При создании проверяем, что в другой вкладке не добавлена конкурирующая запись.
        if (expectedCount !== undefined && await db.records.count() !== expectedCount) {
          throw new Error("STALE_REVISION");
        }
        const linkedRows = dependency ? (Array.isArray(dependency) ? dependency : [dependency]) : [];
        for (const reference of linkedRows) {
          const linked = await db.records.get(requireId(reference.id));
          if (!linked || linked.envelope.deleted || linked.localRevision !== reference.revision) throw new Error("STALE_REVISION");
        }
        return writeChange({
          read: id => db.records.get(id),
          putRecord: record => db.records.put(record),
          addOperation: operation => db.outbox.add(operation),
        }, change);
      });
    },
  };
}
