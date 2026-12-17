import Dexie from "dexie";
import type { Vault } from "../crypto/vault";

function registry() {
  const db = new Dexie("health-diary:local-keys");
  db.version(1).stores({ keyPackages: "" });
  db.version(2).stores({ usage: "" }).upgrade(async tx => {
    // До версии 2 шифрование записей в приложении отсутствовало.
    const existing = await tx.table<Vault>("keyPackages").get("local");
    if (existing) await tx.table("usage").add(0, existing.vaultId);
  });
  return db;
}

export async function readPackage() {
  const db = registry();
  try {
    return await db.table<Vault, string>("keyPackages").get("local");
  } finally {
    db.close();
  }
}

export async function savePackage(next: Vault, archive?: Pick<Vault, "vaultId" | "revision">, initialUsage = 0) {
  const db = registry();
  const packages = db.table<Vault, string>("keyPackages");
  try {
    const usage = db.table<number, string>("usage");
    await db.transaction("rw", packages, usage, async () => {
      const current = await packages.get("local");
      if (archive) {
        if (!current || current.vaultId !== archive.vaultId || current.revision !== archive.revision ||
            next.revision !== 1 || current.vaultId === next.vaultId) {
          throw new Error("STALE_PACKAGE");
        }
        await packages.add(current, "archive:" + current.vaultId);
        await usage.add(0, next.vaultId);
        await packages.put(next, "local");
        return;
      }
      if (current ? current.vaultId !== next.vaultId || current.revision + 1 !== next.revision
                  : next.revision !== 1) {
        throw new Error("STALE_PACKAGE");
      }
      if (!Number.isSafeInteger(initialUsage) || initialUsage < 0 || initialUsage > encryptionLimit) {
        throw new Error("INVALID_KEY_USAGE");
      }
      if (!current) await usage.add(initialUsage, next.vaultId);
      await packages.put(next, "local");
    });
  } finally {
    db.close();
  }
}

// Локальный бюджет одного DEK. Списание необратимо даже при сбое следующей транзакции.
export const encryptionLimit = 2 ** 20;

export async function reserveEncryption(vaultId: string, revision: number) {
  const db = registry();
  const packages = db.table<Vault, string>("keyPackages");
  const usage = db.table<number, string>("usage");
  try {
    await db.transaction("rw", packages, usage, async () => {
      const current = await packages.get("local");
      if (!current || current.vaultId !== vaultId || current.revision !== revision) {
        throw new Error("STALE_PACKAGE");
      }
      const count = await usage.get(vaultId);
      if (count === undefined || !Number.isSafeInteger(count) || count < 0) {
        throw new Error("INVALID_KEY_USAGE");
      }
      if (count >= encryptionLimit) throw new Error("KEY_ROTATION_REQUIRED");
      await usage.put(count + 1, vaultId);
    });
  } finally {
    db.close();
  }
}
