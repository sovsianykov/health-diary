import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it, vi } from "vitest";
import { openRepository } from "../../src/lib/local-db/repository";
import type { Change } from "../../src/lib/local-db/changes";

const connections: ReturnType<typeof openRepository>[] = [];
function connect(vaultId: string) {
  const connection = openRepository(vaultId);
  connections.push(connection);
  return connection;
}

afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
});

function fixture(vaultId: string): Change {
  return {
    opId: crypto.randomUUID(), expectedRevision: 0,
    envelope: {
      vaultId, recordId: crypto.randomUUID(), version: "1",
      format: 1, deleted: false, keyVersion: 1,
      iv: crypto.getRandomValues(new Uint8Array(12)),
      ciphertext: new Uint8Array(32),
    },
  };
}

it("сохраняет запись и операцию после повторного открытия только в исходном хранилище", async () => {
  const vaultId = crypto.randomUUID();
  const entry = fixture(vaultId);
  const db = connect(vaultId);
  await db.commit(entry);
  db.close();
  const reopened = connect(vaultId);
  const other = connect(crypto.randomUUID());
  const { recordId } = entry.envelope;
  expect((await reopened.read(recordId))?.pendingId).toBe(entry.opId);
  expect(await reopened.operationsFor(recordId)).toHaveLength(1);
  expect(await other.read(recordId)).toBeUndefined();
  expect(await other.operationsFor(recordId)).toHaveLength(0);
});

it("откатывает запись при коллизии ключа очереди", async () => {
  const vaultId = crypto.randomUUID();
  const db = connect(vaultId);
  const first = fixture(vaultId);
  await db.commit(first);
  const second = { ...fixture(vaultId), opId: first.opId };
  await expect(db.commit(second)).rejects.toMatchObject({ name: "ConstraintError" });
  expect(await db.read(second.envelope.recordId)).toBeUndefined();
  expect(await db.operationsFor(first.envelope.recordId)).toHaveLength(1);
});

it("из двух соединений с одной ревизией фиксирует только одну правку", async () => {
  const vaultId = crypto.randomUUID();
  const a = connect(vaultId);
  const b = connect(vaultId);
  const initial = fixture(vaultId);
  await a.commit(initial);
  const { recordId } = initial.envelope;
  const update = (): Change => ({
    opId: crypto.randomUUID(), expectedRevision: 1,
    envelope: { ...fixture(vaultId).envelope, recordId, version: "2" },
  });
  const results = await Promise.allSettled([a.commit(update()), b.commit(update())]);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find(result => result.status === "rejected")?.reason.message).toBe("STALE_REVISION");
  expect((await a.read(recordId))?.localRevision).toBe(2);
  const operations = await b.operationsFor(recordId);
  expect(operations).toHaveLength(2);
  expect(operations[1].afterId).toBe(initial.opId);
});
it("обновляет схему v1 без потери записи и очереди", async () => {
  const vaultId = crypto.randomUUID();
  const entry = fixture(vaultId);
  const { recordId } = entry.envelope;
  const legacy = new Dexie(`health-diary:${vaultId}`);
  legacy.version(1).stores({ records: "recordId", outbox: "opId, recordId" });
  try {
    await legacy.table("records").add({
      recordId, envelope: entry.envelope, localRevision: 1,
      confirmedVersion: "0", pendingId: entry.opId,
    });
    await legacy.table("outbox").add({
      recordId, opId: entry.opId, payload: entry.envelope,
      baseVersion: "0", state: "pending", nextAt: 0, attempts: 0,
    });
  } finally {
    legacy.close();
  }
  const upgraded = connect(vaultId);
  expect((await upgraded.read(recordId))?.pendingId).toBe(entry.opId);
  expect((await upgraded.operationsFor(recordId))[0].payload).toEqual(entry.envelope);
  const inspection = new Dexie(`health-diary:${vaultId}`);
  try {
    await inspection.open();
    expect(inspection.verno).toBe(2);
    expect(await inspection.table("outbox").where("[state+nextAt]").equals(["pending", 0]).count()).toBe(1);
  } finally {
    inspection.close();
  }
});

it("не изменяет предыдущую запись при исчерпании квоты на добавлении в очередь", async () => {
  const vaultId = crypto.randomUUID();
  const db = connect(vaultId);
  const initial = fixture(vaultId);
  const saved = await db.commit(initial);
  const { recordId } = initial.envelope;
  const add = vi.spyOn(IDBObjectStore.prototype, "add").mockImplementationOnce(function (this: IDBObjectStore) {
    expect(this.name).toBe("outbox");
    throw new DOMException("Quota", "QuotaExceededError");
  });
  try {
    await expect(db.commit({
      opId: crypto.randomUUID(), expectedRevision: 1,
      envelope: { ...fixture(vaultId).envelope, recordId, version: "2" },
    })).rejects.toMatchObject({ name: "QuotaExceededError" });
  } finally {
    add.mockRestore();
  }
  expect(await db.read(recordId)).toEqual(saved);
  expect(await db.operationsFor(recordId)).toHaveLength(1);
});
