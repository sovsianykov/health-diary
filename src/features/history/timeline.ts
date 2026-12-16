import type { Item } from "../dashboard/summary";

export const categories = ["diary", "measurements", "medications", "symptoms"] as const;
export type Category = typeof categories[number];
export type Filter = Category | "all";

type Event = {
  key: string;
  section: Category;
  local: string;
  zone: string;
  at: string;
  title: string;
  detail: string;
  label?: "start" | "end" | "taken" | "skipped";
};

export function timeline(items: Item[], language: "ru" | "en"): Event[] {
  const events: Event[] = [];
  const decimal = (value: string) => language === "ru" ? value.replace(".", ",") : value;
  for (const item of items) {
    switch (item.kind) {
      case "DiaryEntry":
        events.push({
          key: item.id, section: "diary", local: item.local, zone: item.zone, at: item.at,
          title: item.score === null ? "" : item.score + "/5", detail: item.body,
        });
        break;
      case "Measurement":
        events.push({
          key: item.id, section: "measurements", local: item.local, zone: item.zone, at: item.at,
          title: item.name, detail: decimal(item.value) + " " + item.symbol,
        });
        break;
      case "MedicationIntake": {
        const time = item.actual ?? item.plan;
        if (!time) throw new Error("INVALID_INTAKE");
        events.push({
          key: item.id, section: "medications", local: time.local, at: time.at,
          zone: "zone" in time ? time.zone : time.course.zone, title: item.snapshot.name,
          label: item.actual ? "taken" : "skipped",
          detail: item.actual ? decimal(item.actual.dose) + " " + item.actual.unit : "",
        });
        break;
      }
      case "SymptomEntry":
        for (const label of ["start", "end"] as const) {
          const time = item[label];
          if (time) events.push({
            key: item.id + label, section: "symptoms", ...time,
            title: item.name, detail: item.intensity + "/10", label,
          });
        }
        break;
    }
  }
  return events.sort((a, b) => b.local.slice(0, 10).localeCompare(a.local.slice(0, 10)) ||
    b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
}

export function monthGrid(day: string) {
  const month = day.slice(0, 7);
  const first = new Date(month + "-01T12:00:00Z");
  const padding = (first.getUTCDay() + 6) % 7;
  const last = new Date(first);
  last.setUTCMonth(first.getUTCMonth() + 1, 0);
  return {
    padding,
    days: Array.from({ length: last.getUTCDate() }, (_, i) => month + "-" + String(i + 1).padStart(2, "0")),
  };
}

export function moveMonth(day: string, delta: number) {
  const first = new Date(day.slice(0, 7) + "-01T12:00:00Z");
  first.setUTCMonth(first.getUTCMonth() + delta);
  if (first.getUTCFullYear() < 100 || first.getUTCFullYear() > 9999) return day;
  const grid = monthGrid(first.toISOString().slice(0, 10));
  return grid.days[Math.min(Number(day.slice(8)), grid.days.length) - 1];
}

export function filterEvents(events: Event[], filter: Filter, day: string, period: "day" | "month" | "all") {
  const selected = events.filter(event => filter === "all" || event.section === filter);
  const counts = new Map<string, number>();
  for (const event of selected) {
    const key = event.local.slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const prefix = period === "day" ? day : period === "month" ? day.slice(0, 7) : "";
  return { counts, rows: selected.filter(event => event.local.startsWith(prefix)) };
}
