import type { Session } from "../../lib/crypto/records";
import type { StoredRecord } from "../../lib/local-db/changes";
import { decodePayload, encryptedRepository } from "../../lib/local-db/encrypted";
import { parseEntry, type Entry } from "../diary/entries";
import { parseMeasurement, type Reading } from "../measurements/model";
import { parseMedication, plan, type Medicine, type Fact, type State } from "../medications/model";
import { parseSymptom, type Episode } from "../symptoms/model";

export type Item = Entry | Reading | Medicine | Fact | Episode;

async function decode(session: Session, row: StoredRecord): Promise<Item | null> {
  const payload = await decodePayload(session, row);
  if (payload === null) return null;
  if (typeof payload !== "object" || !("kind" in payload)) throw new Error("INVALID_RECORD");
  switch (payload.kind) {
    case "DiaryEntry": return parseEntry(payload, row);
    case "Medication":
    case "MedicationIntake": return parseMedication(payload, row);
    case "MeasurementCatalog":
    case "Measurement": {
      const reading = parseMeasurement(payload, row, session.vaultId);
      return reading?.kind === "Measurement" ? reading : null;
    }
    case "SymptomType":
    case "SymptomEntry": {
      const symptom = parseSymptom(payload, row);
      return symptom?.kind === "SymptomEntry" ? symptom : null;
    }
    default: throw new Error("UNSUPPORTED_RECORD");
  }
}

export function summarize(items: Item[], count: number, day: string) {
  const medicationState: State = {
    count,
    medicines: items.filter(item => item.kind === "Medication"),
    facts: items.filter(item => item.kind === "MedicationIntake"),
  };
  const observed = items.filter((item): item is Entry => item.kind === "DiaryEntry" && item.local.startsWith(day + "T"))
    .sort((a, b) => b.at.localeCompare(a.at));
  const recent = new Map<string, Reading>();
  for (const item of items) {
    if (item.kind !== "Measurement" || !item.local.startsWith(day + "T")) continue;
    const previous = recent.get(item.typeId);
    if (!previous || previous.at < item.at) recent.set(item.typeId, item);
  }
  const active = items.filter((item): item is Episode => item.kind === "SymptomEntry" && !item.end && item.start.local.slice(0, 10) <= day)
    .sort((a, b) => b.start.at.localeCompare(a.start.at));
  const marks = new Map<string, Fact>();
  for (const fact of medicationState.facts) {
    if (!fact.plan) continue;
    if (marks.has(fact.plan.key)) throw new Error("CONFLICTING_MARKS");
    marks.set(fact.plan.key, fact);
  }
  const slots = medicationState.medicines.flatMap(med => plan(med, day).map(slot => ({
    med, slot, fact: marks.get(slot.key),
  }))).sort((a, b) => (a.slot.choices[0] ?? a.slot.local).localeCompare(b.slot.choices[0] ?? b.slot.local));

  return {
    day, medicationState, slots, observed, active,
    readings: [...recent.values()].sort((a, b) => b.at.localeCompare(a.at)),
  };
}

export type Summary = ReturnType<typeof summarize>;

export function watchItems(session: Session, update: (items: Item[], count: number) => void, fail: () => void) {
  const repo = encryptedRepository(session, decode);
  const stop = repo.watch((items, damaged, count) => {
    if (damaged) return fail();
    try {
      update(items, count);
    } catch {
      fail();
    }
  }, fail);
  return () => { stop(); repo.close(); };
}

export function watchSummary(session: Session, day: string, update: (summary: Summary) => void, fail: () => void) {
  return watchItems(session, (items, count) => update(summarize(items, count, day)), fail);
}
