import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { createVault, unlock } from "../../src/lib/crypto/vault";
import { savePackage } from "../../src/lib/local-db/key-packages";
import { openRepository } from "../../src/lib/local-db/repository";
import { diaryRepository } from "../../src/features/diary/entries";
import { medicationRepository } from "../../src/features/medications/model";
import { watchSummary, type Summary } from "../../src/features/dashboard/summary";

it("обновляет день локально и различает пустой день, ошибку и блокировку", async () => {
  const { vault, code } = await createVault(crypto.randomUUID());
  await savePackage(vault);
  const controller = new AbortController();
  const session = {
    vaultId: vault.vaultId, revision: vault.revision, signal: controller.signal,
    key: await unlock(vault, "recovery", code),
  };
  const day = "2024-01-03";
  const diary = diaryRepository(session);
  const medications = medicationRepository(session);
  const raw = openRepository(vault.vaultId);
  let current: Summary | null | undefined;
  const update = vi.fn((value: Summary) => { current = value; });
  const fail = vi.fn(() => { current = null; });
  const stop = watchSummary(session, day, update, fail);
  const overview = () => {
    if (!current) throw new Error("NOT_READY");
    return current;
  };
  try {
    await vi.waitFor(() => expect(overview().observed).toHaveLength(0));
    const input = { local: day + "T08:00", body: "synthetic", tags: "", score: 3 };
    const note = await diary.save(input);
    await diary.save({ ...input, local: "2024-01-02T18:00" });
    await vi.waitFor(() => expect(overview().medicationState.count).toBe(2));
    expect(overview().observed).toHaveLength(1);
    await medications.card(overview().medicationState, { name: "synthetic", strength: "", form: "", note: "" });
    await vi.waitFor(() => expect(overview().medicationState.medicines).toHaveLength(1));
    const state = overview().medicationState;
    await medications.revise(state, state.medicines[0], {
      start: day, end: "", dose: "1", unit: "synthetic", instruction: "", stopped: false,
      times: ["08:30"], weekdays: [3], reason: "",
    });
    await vi.waitFor(() => expect(overview().slots).toHaveLength(1));
    const { med, slot, fact } = overview().slots[0];
    expect(fact).toBeUndefined();
    await medications.mark(overview().medicationState, med, null, slot, slot.choices[0]);
    await vi.waitFor(() => expect(overview().slots[0].fact?.actual).toBeNull());
    expect(fail).not.toHaveBeenCalled();

    const envelope = { ...note.envelope, version: "2", ciphertext: new Uint8Array(note.envelope.ciphertext) };
    envelope.ciphertext[0] ^= 1;
    await raw.commit({ envelope, expectedRevision: 1, opId: crypto.randomUUID() });
    await vi.waitFor(() => expect(fail).toHaveBeenCalled());
    expect(current).toBeNull();
    controller.abort();
    await expect(diary.save(input)).rejects.toThrow();
  } finally {
    stop();
    raw.close();
    diary.close();
    medications.close();
  }
}, 20_000);
