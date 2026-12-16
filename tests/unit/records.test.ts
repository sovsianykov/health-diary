import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it } from "vitest";
import { createVault, replacePassword, unlock } from "../../src/lib/crypto/vault";
import { decryptRecord, encryptRecord } from "../../src/lib/crypto/records";
import { encryptionLimit, savePackage } from "../../src/lib/local-db/key-packages";
import { openRepository } from "../../src/lib/local-db/repository";

const registry = "health-diary:local-keys";
afterEach(async () => { await Dexie.delete(registry); });

async function setup() {
  const password = crypto.randomUUID();
  const { vault } = await createVault(password);
  const controller = new AbortController();
  const key = await unlock(vault, "password", password);
  const session = { vaultId: vault.vaultId, revision: 1, signal: controller.signal, key };
  return { vault, password, session, controller, id: crypto.randomUUID() };
}

it("проверяет конверт после записи, включая маркер удаления", async () => {
  const { vault, session, id, controller } = await setup();
  await savePackage(vault);
  const db = openRepository(vault.vaultId);
  try {
    const input = new TextEncoder().encode("synthetic");
    const envelope = await encryptRecord(session, id, "1", input);
    await db.commit({ envelope, opId: crypto.randomUUID(), expectedRevision: 0 });
    const row = await db.read(id);
    expect(await decryptRecord(session, id, row!.envelope)).toEqual(input);
    for (const change of [
      { deleted: true }, { version: "2" }, { keyVersion: 2 },
      { recordId: crypto.randomUUID() }, { vaultId: crypto.randomUUID() },
      { iv: new Uint8Array(12) }, { ciphertext: new Uint8Array(16) },
    ]) {
      await expect(decryptRecord(session, id, { ...envelope, ...change })).rejects.toThrow();
    }
    const tombstone = await encryptRecord(session, id, "2", null);
    expect(tombstone.iv).not.toEqual(envelope.iv);
    expect(await decryptRecord(session, id, tombstone)).toBeNull();
    const pending = decryptRecord(session, id, envelope);
    controller.abort();
    await expect(pending).rejects.toThrow();
    await expect(encryptRecord(session, id, "3", input)).rejects.toThrow();
  } finally {
    db.close();
  }
}, 15_000);

it("миграция, смена пароля и конкурентные операции не обнуляют бюджет", async () => {
  const { vault, password, session, id } = await setup();
  const old = new Dexie(registry);
  old.version(1).stores({ keyPackages: "" });
  try {
    await old.table("keyPackages").add(vault, "local");
  } finally {
    old.close();
  }
  await encryptRecord(session, id, "1", null);
  const inspect = new Dexie(registry);
  try {
    await inspect.open();
    const usage = inspect.table("usage");
    expect(await usage.get(vault.vaultId)).toBe(1);
    await usage.put(encryptionLimit - 1, vault.vaultId);
  } finally {
    inspect.close();
  }
  const next = await replacePassword(vault, "password", password, crypto.randomUUID());
  await savePackage(next);
  await expect(encryptRecord(session, id, "2", null)).rejects.toThrow("STALE_PACKAGE");
  const active = { ...session, revision: next.revision };
  const write = () => encryptRecord(active, id, "2", null);
  const results = await Promise.allSettled([write(), write()]);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  await expect(write()).rejects.toThrow("KEY_ROTATION_REQUIRED");
}, 20_000);
