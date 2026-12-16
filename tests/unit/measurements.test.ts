import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createVault, unlock } from "../../src/lib/crypto/vault";
import { savePackage } from "../../src/lib/local-db/key-packages";
import { openRepository } from "../../src/lib/local-db/repository";
import { decimal, measurementRepository, type Catalog, type Reading } from "../../src/features/measurements/model";

it("нормализует разделитель без преобразования в число", () => {
  expect(decimal("9007199254740993,010", 3)).toBe("9007199254740993.010");
  expect(decimal("-0.05", 2)).toBe("-0.05");
  expect(decimal("0", 0)).toBe("0");
  for (const input of ["1,234", "3e2", "NaN", "1.1.1", "Infinity", "", "2,"]) {
    expect(() => decimal(input, 2)).toThrow("INVALID_VALUE");
  }
});

function snapshot(repo: ReturnType<typeof measurementRepository>) {
  return new Promise<{ catalog: Catalog; readings: Reading[] }>((resolve, reject) => {
    const stop = repo.watch((catalog, readings, damaged) => {
      stop();
      if (damaged) reject(new Error("INVALID_ENVELOPE"));
      else resolve({ catalog, readings });
    }, reject);
  });
}

it("сохраняет исторические обозначения, точность и изоляцию справочника", async () => {
  const password = crypto.randomUUID();
  const { vault } = await createVault(password);
  await savePackage(vault);
  const connect = async () => measurementRepository({
    vaultId: vault.vaultId, revision: vault.revision,
    key: await unlock(vault, "password", password), signal: new AbortController().signal,
  });
  const first = await connect();
  const catalog = async () => (await snapshot(first)).catalog;
  try {
    await first.unit(await catalog(), "synthetic-a", "length");
    await first.unit(await catalog(), "synthetic-b", "length");
    const units = await catalog();
    expect(() => first.unit(units, " SYNTHETIC-A ", "length")).toThrow("INVALID_UNIT");
    await first.type(units, "synthetic-type", 3, units.units.map(unit => unit.id));
    const current = await catalog();
    const [a, b] = current.units;
    const typeId = current.types[0].id;
    const draft = { typeId, unitId: a.id, local: "2024-01-03T08:30", note: "synthetic-note", value: "9999999999999999,020" };
    await first.save(current, draft);
    await first.save(current, { ...draft, local: "2024-01-03T10:00", unitId: b.id });
    await first.type(current, "updated", 1, [b.id], typeId);
    await expect(first.save(current, draft)).rejects.toThrow("STALE_REVISION");
    await first.archive(await catalog(), a.id);
    first.close();
    const second = await connect();
    const raw = openRepository(vault.vaultId);
    try {
      const { readings, catalog: latest } = await snapshot(second);
      expect(readings).toHaveLength(2);
      expect(readings[1]).toMatchObject({
        value: "9999999999999999.020", symbol: "synthetic-a", name: "synthetic-type", precision: 3,
      });
      expect(() => second.save(latest, draft)).toThrow("INVALID_UNIT");
      for (const id of [latest.id, readings[1].id]) {
        const serialized = JSON.stringify([await raw.read(id), await raw.operationsFor(id)]);
        expect(serialized).not.toContain("synthetic");
        expect(serialized).not.toContain("9999999999999999");
      }
      await second.save(latest, { ...draft, value: "0.001" }, readings[1]);
      await second.remove(readings[0]);
      expect((await snapshot(second)).readings.map(row => row.value)).toEqual(["0.001"]);
    } finally {
      second.close();
      raw.close();
    }
  } finally {
    first.close();
  }
}, 20_000);
