import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createVault, unlock } from "../../src/lib/crypto/vault";
import { savePackage } from "../../src/lib/local-db/key-packages";
import { openRepository } from "../../src/lib/local-db/repository";
import {
  medicationRepository, newEdition, plan, type Medicine, type Rule, type State,
} from "../../src/features/medications/model";

const card = { name: "synthetic-med", form: "demo", strength: "X", note: "synthetic-note" };
const rule: Rule = {
  start: "2024-01-01", end: "", dose: "1,25", unit: "synthetic-unit",
  instruction: "synthetic-instruction", times: ["02:30"], weekdays: [1, 2, 3, 4, 5, 6, 7],
  reason: "", stopped: false,
};

it("на границе перехода часов остаётся одно событие с нулём или двумя вариантами", () => {
  const med: Medicine = {
    ...card, id: crypto.randomUUID(), kind: "Medication", archived: false, courses: [], revision: 1, version: "1",
  };
  med.courses.push({ ...newEdition(med, rule), zone: "Europe/Warsaw" });
  expect(plan(med, "2024-03-31")).toHaveLength(1);
  expect(plan(med, "2024-03-31")[0].choices).toEqual([]);
  expect(plan(med, "2024-10-27")).toHaveLength(1);
  expect(plan(med, "2024-10-27")[0].choices).toEqual(["2024-10-27T00:30:00.000Z", "2024-10-27T01:30:00.000Z"]);
  expect(() => newEdition(med, { ...rule, times: ["02:30", "02:30"] })).toThrow("RULE");
  expect(() => newEdition(med, { ...rule, weekdays: [] })).toThrow("RULE");
  expect(() => newEdition(med, { ...rule, dose: "0.00" })).toThrow("DOSE");
  expect(() => newEdition(med, { ...rule, end: "2023-12-31" })).toThrow("DATE");
});

type Repo = ReturnType<typeof medicationRepository>;

function snapshot(repo: Repo) {
  return new Promise<State>((resolve, reject) => {
    const stop = repo.watch((state, damaged) => {
      stop();
      if (damaged) reject(new Error("INVALID_ENVELOPE"));
      else resolve(state);
    }, reject);
  });
}

it("двойной ввод, история курса, пропуск, снятие отметки и факт вне плана", async () => {
  const password = crypto.randomUUID();
  const { vault } = await createVault(password);
  await savePackage(vault);
  const connect = async () => medicationRepository({
    vaultId: vault.vaultId, revision: vault.revision, signal: new AbortController().signal,
    key: await unlock(vault, "password", password),
  });
  const a = await connect();
  const b = await connect();
  const raw = openRepository(vault.vaultId);
  try {
    await a.card(await snapshot(a), card);
    const initial = await snapshot(a);
    await a.revise(initial, initial.medicines[0], rule);
    const state = await snapshot(b);
    const med = state.medicines[0];
    const day = "2024-01-03";
    const slot = plan(med, day)[0];
    const actual = { local: day + "T10:15", dose: "2", unit: "synthetic-unit" };
    const mark = (repo: Repo) => repo.mark(state, med, actual, slot, slot.choices[0]);
    const results = await Promise.allSettled([mark(a), mark(b)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const marked = await snapshot(a);
    expect(marked.facts).toHaveLength(1);
    expect(() => b.mark(marked, med, actual, slot, slot.choices[0])).toThrow("DUPLICATE");
    await a.revise(marked, med, { ...rule, start: day, dose: "5" }, med.courses[0]);
    const changed = await snapshot(b);
    const revised = changed.medicines[0];
    expect(plan(revised, "2024-01-02")[0].course.dose).toBe("1.25");
    expect(plan(revised, day)[0].course.dose).toBe("5");
    expect(plan(revised, day)[0].key).toBe(changed.facts[0].plan?.key);
    expect(changed.facts[0].plan?.course.dose).toBe("1.25");
    expect(changed.facts[0].actual?.dose).toBe("2");
    await b.mark(changed, revised, null, undefined, undefined, changed.facts[0]);
    const skipped = await snapshot(a);
    expect(skipped.facts[0].actual).toBeNull();
    await a.remove(skipped.facts[0]);
    const cleared = await snapshot(b);
    expect(cleared.facts).toHaveLength(0);
    expect(plan(cleared.medicines[0], day)).toHaveLength(1);
    await b.mark(cleared, revised, actual);
    const extra = await snapshot(a);
    expect(extra.facts[0].plan).toBeUndefined();
    await a.revise(extra, revised, { ...rule, start: "2024-01-04", stopped: true }, revised.courses[1]);
    expect(plan((await snapshot(b)).medicines[0], "2024-01-04")).toEqual([]);
    for (const id of [med.id, marked.facts[0].id, extra.facts[0].id]) {
      expect(JSON.stringify([await raw.read(id), await raw.operationsFor(id)])).not.toContain("synthetic");
    }
  } finally {
    a.close();
    b.close();
    raw.close();
  }
}, 20_000);
