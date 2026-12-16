import { expect, it } from "vitest";
import { prepareChange, stageChange, writeChange, type Change } from "../../src/lib/local-db/changes";

const vaultId = crypto.randomUUID();

function change(): Change {
  return {
    opId: crypto.randomUUID(),
    expectedRevision: 0,
    envelope: {
      vaultId, recordId: crypto.randomUUID(), version: "1",
      format: 1, deleted: false, keyVersion: 1,
      iv: new Uint8Array(12), ciphertext: new Uint8Array(32),
    },
  };
}

it("копирует байты и отбрасывает лишние поля", () => {
  const input = change();
  Object.assign(input.envelope, { note: "synthetic" });
  const result = prepareChange(vaultId, input);
  input.envelope.iv.fill(1);
  expect(result.envelope.iv[0]).toBe(0);
  expect(result.envelope).not.toHaveProperty("note");
});

it("отклоняет чужое хранилище и повреждённый конверт", () => {
  const input = change();
  expect(() => prepareChange(crypto.randomUUID(), input)).toThrow("VAULT_MISMATCH");
  input.envelope.iv = new Uint8Array(11);
  expect(() => prepareChange(vaultId, input)).toThrow("INVALID_ENVELOPE");
});

it("не позволяет перезаписать новую ревизию или пропустить версию", () => {
  const input = change();
  const { record } = stageChange(input);
  expect(() => stageChange(input, record)).toThrow("STALE_REVISION");
  input.expectedRevision = 1;
  input.envelope = { ...input.envelope, version: "3" };
  expect(() => stageChange(input, record)).toThrow("VERSION_MISMATCH");
});

it("связывает удаление с предыдущей операцией до подтверждения сервера", () => {
  const input = change();
  const first = stageChange(input);
  const next = stageChange({
    opId: crypto.randomUUID(), expectedRevision: 1,
    envelope: { ...input.envelope, iv: new Uint8Array(12).fill(1), version: "2", deleted: true },
  }, first.record);
  expect(next.operation.afterId).toBe(first.operation.opId);
  expect(next.operation.baseVersion).toBe("1");
  expect(next.record.confirmedVersion).toBe("0");
  expect(next.record.localRevision).toBe(2);
  expect(next.record.envelope.deleted).toBe(true);
});

it("передаёт ошибку очереди наружу для отката транзакции", async () => {
  const input = prepareChange(vaultId, change());
  const calls: string[] = [];
  await expect(writeChange({
    read: async () => undefined,
    putRecord: async record => calls.push(record.recordId),
    addOperation: async operation => {
      calls.push(operation.opId);
      throw new DOMException("Quota", "QuotaExceededError");
    },
  }, input)).rejects.toMatchObject({ name: "QuotaExceededError" });
  expect(calls).toEqual([input.envelope.recordId, input.opId]);
});
