import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createVault, unlock } from "../../src/lib/crypto/vault";
import { savePackage } from "../../src/lib/local-db/key-packages";
import { openRepository } from "../../src/lib/local-db/repository";
import { diaryRepository } from "../../src/features/diary/entries";
import { onDay, symptomRepository, type Snapshot } from "../../src/features/symptoms/model";

function snapshot(repo: ReturnType<typeof symptomRepository>) {
  return new Promise<Snapshot>((resolve, reject) => {
    const stop = repo.watch((state, damaged) => {
      stop();
      if (damaged) reject(new Error("INVALID_ENVELOPE"));
      else resolve(state);
    }, reject);
  });
}

it("проверяет границы, связи и историю эпизода при архивировании и удалении заметки", async () => {
  const password = crypto.randomUUID();
  const { vault } = await createVault(password);
  await savePackage(vault);
  const connect = async () => ({
    vaultId: vault.vaultId, revision: vault.revision, signal: new AbortController().signal,
    key: await unlock(vault, "password", password),
  });
  const session = await connect();
  const diary = diaryRepository(session);
  const repo = symptomRepository(session);
  const raw = openRepository(vault.vaultId);
  try {
    const note = await diary.save({ local: "2024-01-03T08:00", score: 3, body: "synthetic-note", tags: "" });
    await repo.define(await snapshot(repo), "synthetic-type");
    const state = await snapshot(repo);
    const type = state.types[0];
    const draft = {
      typeId: type.id, diaryId: note.recordId, intensity: 0,
      start: { local: "2024-01-03T23:55" }, end: null,
    };
    expect(() => repo.define(state, " SYNTHETIC-TYPE ")).toThrow("NAME");
    for (const intensity of [-1, 0.1, 11, NaN]) {
      await expect(repo.save(state, { ...draft, intensity })).rejects.toThrow("INTENSITY");
    }
    await expect(repo.save(state, { ...draft, end: { local: "2024-01-03T02:00" } })).rejects.toThrow("INTERVAL");
    await expect(repo.save(state, { ...draft, diaryId: type.id })).rejects.toThrow("LINK");
    await expect(repo.save(state, { ...draft, diaryId: crypto.randomUUID() })).rejects.toThrow("LINK");
    const row = await repo.save(state, draft);
    const started = await snapshot(repo);
    expect(started.episodes[0].intensity).toBe(0);
    await repo.define(started, type.name, type, true);
    const archived = await snapshot(repo);
    await expect(repo.save(archived, draft)).rejects.toThrow("TYPE");
    await repo.save(archived, { ...draft, intensity: 10, end: { local: "2024-01-04T00:10" } }, started.episodes[0]);
    await diary.remove(state.notes[0]);
    const reopened = symptomRepository(await connect());
    try {
      const current = await snapshot(reopened);
      expect(current.notes).toHaveLength(0);
      const closed = current.episodes[0];
      expect(closed).toMatchObject({ name: type.name, intensity: 10, diaryId: note.recordId });
      expect(onDay(closed, "2024-01-03")).toBe(true);
      expect(onDay(closed, "2024-01-04")).toBe(true);
      expect(onDay(closed, "2024-01-05")).toBe(false);
      for (const id of [type.id, row.recordId]) {
        const stored = JSON.stringify([await raw.read(id), await raw.operationsFor(id)]);
        expect(stored).not.toContain("synthetic");
        expect(stored).not.toContain(note.recordId);
      }
      await reopened.remove(closed);
      expect((await snapshot(reopened)).episodes).toEqual([]);
    } finally {
      reopened.close();
    }
  } finally {
    repo.close();
    diary.close();
    raw.close();
  }
}, 20_000);
