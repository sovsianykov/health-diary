import type { Session } from "../../lib/crypto/records";
import { eventTime, possibleTimes, type EventTime } from "../../lib/event-time";
import type { StoredRecord } from "../../lib/local-db/changes";
import { encryptedRepository, decodePayload, type Revision } from "../../lib/local-db/encrypted";

export type Card = { name: string; form: string; strength: string; note: string };
export type Rule = {
  zone?: string; start: string; end: string; dose: string; unit: string; instruction: string;
  times: string[]; weekdays: number[]; reason: string; stopped: boolean;
};
export type Course = Rule & {
  id: string; chain: string; previous?: string; zone: string; snapshot: Card; createdAt: string;
};
type MedicineData = Card & { kind: "Medication"; archived: boolean; courses: Course[] };
export type Medicine = MedicineData & Revision;
export type Slot = { course: Course; local: string; choices: string[]; key: string };
type FactData = {
  kind: "MedicationIntake"; medicationId: string; snapshot: Card;
  plan?: { course: Course; key: string; local: string; at: string };
  markedAt: string; day: string;
  actual: (EventTime & { dose: string; unit: string }) | null;
};
export type Fact = FactData & Revision;
export type State = { medicines: Medicine[]; facts: Fact[]; count: number };
export type Actual = { local: string; offset?: number; zone?: string; dose: string; unit: string };

function positive(input: string) {
  const value = input.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(value) || !/[1-9]/.test(value)) throw new Error("DOSE");
  return value;
}

function dateOnly(day: string) {
  const date = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) throw new Error("DATE");
  return date;
}

function snapshot({ name, form, strength, note }: Card) {
  return { name: name.trim(), form: form.trim(), strength: strength.trim(), note: note.trim() };
}

export function latest(courses: Course[], day = "9999-12-31") {
  const byChain = new Map<string, Course>();
  for (const course of courses) {
    if (course.start <= day) byChain.set(course.chain, course);
  }
  return [...byChain.values()];
}

export function newEdition(med: Medicine, input: Rule, previous?: Course): Course {
  if (previous && (!latest(med.courses).some(item => item.id === previous.id) ||
      previous.stopped || input.start < previous.start)) throw new Error("DATE");
  if (!previous && (med.archived || input.stopped)) throw new Error("INVALID");
  dateOnly(input.start);
  const end = input.stopped ? "" : input.end;
  if (end) dateOnly(end);
  if (end && end < input.start) throw new Error("DATE");
  const times = input.times.map(time => time.trim()).sort();
  if (!input.unit.trim() || !input.weekdays.length || !times.length ||
      new Set(times).size !== times.length ||
      times.some(time => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) ||
      input.weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7)) {
    throw new Error("RULE");
  }
  const id = crypto.randomUUID();
  return {
    id, chain: previous?.chain ?? id, previous: previous?.id, start: input.start, end,
    zone: previous?.zone ?? input.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    snapshot: snapshot(med), times, weekdays: [...new Set(input.weekdays)],
    dose: positive(input.dose), unit: input.unit.trim(), instruction: input.instruction.trim(),
    stopped: input.stopped, reason: input.reason.trim(), createdAt: new Date().toISOString(),
  };
}

// Преобразуем местное время назначения в возможные моменты UTC в зоне курса.
export function instants(local: string, zone: string) {
  return possibleTimes(local, zone).map(item => item.instant.toISOString());
}

export function plan(med: Medicine, day: string): Slot[] {
  const weekday = dateOnly(day).getUTCDay() || 7;
  return latest(med.courses, day).flatMap(course => {
    if (course.stopped || (course.end && course.end < day) || !course.weekdays.includes(weekday)) return [];
    return course.times.map(time => {
      const local = day + "T" + time;
      return { course, local, choices: instants(local, course.zone), key: course.chain + "/" + local };
    });
  });
}

async function decode(session: Session, row: StoredRecord): Promise<Medicine | Fact | null> {
  return parseMedication(await decodePayload(session, row), row);
}

export function parseMedication(payload: unknown, row: StoredRecord): Medicine | Fact | null {
  const data = payload as MedicineData | FactData | null;
  if (data?.kind !== "Medication" && data?.kind !== "MedicationIntake") return null;
  if (data.kind === "Medication") {
    if (!data.name.trim() || !Array.isArray(data.courses)) throw new Error("INVALID");
    for (const item of data.courses) {
      dateOnly(item.start);
      positive(item.dose);
      if (!Array.isArray(item.times) || !Array.isArray(item.weekdays)) throw new Error("INVALID");
      new Intl.DateTimeFormat("en", { timeZone: item.zone });
    }
  } else {
    dateOnly(data.day);
    if (!data.snapshot.name.trim() || (!data.actual && !data.plan)) throw new Error("INVALID");
    if (data.actual) positive(data.actual.dose);
  }
  return { ...data, id: row.recordId, revision: row.localRevision, version: row.envelope.version };
}

export function medicationRepository(session: Session) {
  const db = encryptedRepository(session, decode);
  return {
    close: db.close,
    watch(update: (state: State, damaged: boolean) => void, fail: () => void) {
      return db.watch((rows, damaged, count) => update({
        medicines: rows.filter(row => row.kind === "Medication"),
        facts: rows.filter(row => row.kind === "MedicationIntake")
          .sort((a, b) => b.markedAt.localeCompare(a.markedAt)),
        count,
      }, damaged), fail);
    },
    card(state: State, input: Card, original?: Medicine, archive = false) {
      const card = snapshot(input);
      const normalize = (value: string) => value.normalize("NFC").toLowerCase();
      if (!card.name || state.medicines.some(item => item.id !== original?.id &&
          normalize(item.name) === normalize(card.name) &&
          (!card.form || (normalize(item.form) === normalize(card.form) &&
            normalize(item.strength) === normalize(card.strength))))) throw new Error("NAME");
      const data: MedicineData = {
        ...card, kind: "Medication", archived: archive ? !original?.archived : original?.archived ?? false,
        courses: original?.courses ?? [],
      };
      return db.commit(data, original, undefined, state.count);
    },
    revise(state: State, med: Medicine, rule: Rule, previous?: Course) {
      const edition = newEdition(med, rule, previous);
      const data: MedicineData = {
        ...snapshot(med), kind: "Medication", archived: med.archived, courses: [...med.courses, edition],
      };
      return db.commit(data, med, undefined, state.count);
    },
    mark(state: State, med: Medicine, actual: Actual | null, slot?: Slot, plannedAt?: string, original?: Fact) {
      if (original && original.medicationId !== med.id) throw new Error("INVALID");
      let planned = original?.plan;
      if (!original && slot) {
        const current = plan(med, slot.local.slice(0, 10)).find(item => item.key === slot.key);
        if (!current || current.course.id !== slot.course.id || !plannedAt || !current.choices.includes(plannedAt)) {
          throw new Error("RULE");
        }
        if (state.facts.some(item => item.plan?.key === current.key)) throw new Error("DUPLICATE");
        planned = { course: current.course, key: current.key, local: current.local, at: plannedAt };
      }
      if (!planned && (!actual || (!original && med.archived))) throw new Error("INVALID");
      if (!actual && planned && Date.parse(planned.at) > Date.now()) throw new Error("FUTURE");
      if (actual && !actual.unit.trim()) throw new Error("DOSE");
      const taken = actual ? {
        ...eventTime(actual, original?.actual ?? undefined), dose: positive(actual.dose), unit: actual.unit.trim(),
      } : null;
      const data: FactData = {
        kind: "MedicationIntake", medicationId: med.id,
        snapshot: original?.snapshot ?? planned?.course.snapshot ?? snapshot(med),
        plan: planned, markedAt: new Date().toISOString(),
        day: (taken?.local ?? planned!.local).slice(0, 10), actual: taken,
      };
      return db.commit(data, original, med, state.count);
    },
    remove: (fact: Fact) => db.commit(null, fact),
  };
}
