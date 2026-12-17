import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { activateRestore, exportBackup, prepareRestore } from "../../src/features/backup/archive";
import { createVault, unlock } from "../../src/lib/crypto/vault";
import { encryptRecord, decryptRecord } from "../../src/lib/crypto/records";
import { readPackage, savePackage } from "../../src/lib/local-db/key-packages";
import { openRepository } from "../../src/lib/local-db/repository";

it("проверяет копию, переносит историю и меняет ключи в чистом профиле", async () => {
  const registry = "health-diary:local-keys";
  const password = crypto.randomUUID();
  const next = crypto.randomUUID();
  const { vault, code } = await createVault(password);
  const signal = new AbortController().signal;
  const session = { ...vault, key: await unlock(vault, "password", password), signal };
  const db = openRepository(vault.vaultId);
  const id = crypto.randomUUID();
  const bytes = new TextEncoder().encode("synthetic-content");
  await savePackage(vault);
  try {
    for (const [index, data] of [bytes, null].entries()) {
      const envelope = await encryptRecord(session, id, String(index + 1), data);
      await db.commit({ envelope, opId: crypto.randomUUID(), expectedRevision: index });
    }
    const catalog = await encryptRecord(session, vault.vaultId, "1", bytes);
    await db.commit({ envelope: catalog, opId: crypto.randomUUID(), expectedRevision: 0 });
    const text = await exportBackup(session);
    for (const secret of [password, code, "synthetic-content", id]) expect(text).not.toContain(secret);
    const restore = (input: string, key = code) => prepareRestore(input, "recovery", key, next, signal);
    await expect(restore(text)).rejects.toThrow();
    expect((await readPackage())?.vaultId).toBe(vault.vaultId);
    await Dexie.delete(registry);
    const parts = JSON.parse(text);
    parts[4] = (parts[4][0] === "A" ? "B" : "A") + parts[4].slice(1);
    await expect(restore(JSON.stringify(parts))).rejects.toThrow();
    await expect(restore(text, "0".repeat(64))).rejects.toThrow();
    await expect(restore(text.slice(0, -1))).rejects.toThrow();
    expect(await readPackage()).toBeUndefined();
    const draft = await restore(text);
    expect(draft.vault.vaultId).not.toBe(vault.vaultId);
    expect(draft.code).not.toBe(code);
    expect(await readPackage()).toBeUndefined();
    await activateRestore(draft, signal);
    const target = { ...draft.vault, key: await unlock(draft.vault, "password", next), signal };
    const imported = openRepository(target.vaultId);
    try {
      const ops = await imported.operationsFor(id);
      expect(ops).toHaveLength(2);
      expect(await decryptRecord(target, id, ops[0].payload)).toEqual(bytes);
      expect(await decryptRecord(target, id, ops[1].payload)).toBeNull();
      expect((await imported.read(target.vaultId))?.localRevision).toBe(1);
      await expect(activateRestore(draft, signal)).rejects.toThrow();
    } finally {
      imported.close();
      await Dexie.delete("health-diary:" + target.vaultId);
    }
  } finally {
    db.close();
    await Dexie.delete(registry);
    await Dexie.delete("health-diary:" + vault.vaultId);
  }
}, 20000);
