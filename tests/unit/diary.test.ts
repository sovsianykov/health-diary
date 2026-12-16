import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createVault, unlock } from "../../src/lib/crypto/vault";
import { savePackage } from "../../src/lib/local-db/key-packages";
import { openRepository } from "../../src/lib/local-db/repository";
import { diaryRepository, type Entry } from "../../src/features/diary/entries";

function snapshot(repo: ReturnType<typeof diaryRepository>) {
  return new Promise<Entry[]>((resolve, reject) => {
    const stop = repo.watch((rows, damaged) => {
      stop();
      if (damaged) reject(new Error("INVALID_ENVELOPE"));
      else resolve(rows);
    }, reject);
  });
}

it("подписка расшифровывает несколько записей после открытия, правки и удаления", async () => {
  const password = crypto.randomUUID();
  const { vault } = await createVault(password);
  await savePackage(vault);
  const connect = async () => diaryRepository({
    vaultId: vault.vaultId, revision: vault.revision,
    key: await unlock(vault, "password", password), signal: new AbortController().signal,
  });
  const first = await connect();
  const draft = { local: "2024-02-29T08:00", score: 3, body: "<b>synthetic</b>", tags: "one, two, one" };
  try {
    await first.save(draft);
    await first.save({ ...draft, local: "2024-02-29T18:00" });
  } finally {
    first.close();
  }
  const repo = await connect();
  const raw = openRepository(vault.vaultId);
  try {
    const rows = await snapshot(repo);
    expect(rows.map(row => row.local)).toEqual(["2024-02-29T18:00", draft.local]);
    const entry = rows[0];
    expect(entry.body).toBe(draft.body);
    expect(entry.tags).toEqual(["one", "two"]);
    expect(() => repo.save({ ...draft, score: null, body: " " })).toThrow("INVALID_ENTRY");
    expect(() => repo.save({ ...draft, score: 6 })).toThrow("INVALID_ENTRY");
    expect(() => repo.save({ ...draft, local: "2999-01-01T12:00" })).toThrow("FUTURE");
    await repo.save({ ...draft, local: "2024-02-28T12:00" }, entry);
    await expect(repo.save(draft, entry)).rejects.toThrow("STALE_REVISION");
    const updated = (await snapshot(repo))[1];
    expect(updated.local).toBe("2024-02-28T12:00");
    await repo.remove(updated);
    expect(await snapshot(repo)).toHaveLength(1);
    const queue = await raw.operationsFor(entry.id);
    expect(queue).toHaveLength(3);
    expect(queue[2].payload.deleted).toBe(true);
    expect(JSON.stringify(queue)).not.toContain("synthetic");
    expect(JSON.stringify(await raw.read(rows[1].id))).not.toContain("synthetic");
  } finally {
    repo.close();
    raw.close();
  }
}, 20_000);
