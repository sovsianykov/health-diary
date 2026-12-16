import { expect, it } from "vitest";
import { filterEvents, monthGrid, moveMonth, timeline } from "../../src/features/history/timeline";
import { parseLock, parseZone } from "../../src/features/settings/preferences";
import { eventTime, localMinute, possibleTimes } from "../../src/lib/event-time";

it("переходит через границы месяцев и високосного года", () => {
  expect(moveMonth("2024-01-31", 1)).toBe("2024-02-29");
  expect(moveMonth("2025-03-31", -1)).toBe("2025-02-28");
  expect(moveMonth("2025-12-31", 1)).toBe("2026-01-31");
  expect(monthGrid("2024-01-01").padding).toBe(0);
  expect(monthGrid("2024-02-15").days).toHaveLength(29);
});

it("использует исходный день при смене зоны, разделяет даты и категории", () => {
  const local = "2024-03-01T00:15";
  const point = eventTime({ local, zone: "Europe/Warsaw" });
  expect(point.at).toBe("2024-02-29T23:15:00.000Z");
  expect(eventTime({ local, zone: "UTC" }, point)).toEqual(point);
  expect(localMinute(new Date(point.at), "America/New_York")).toBe("2024-02-29T18:15");
  const metadata = { revision: 1, version: "1", createdAt: point.at, updatedAt: point.at };
  const events = timeline([
    { kind: "DiaryEntry", ...metadata, ...point, id: crypto.randomUUID(), score: 2, tags: [], body: "synthetic" },
    { kind: "Measurement", ...metadata, ...point, id: crypto.randomUUID(), name: "test",
      typeId: crypto.randomUUID(), unitId: crypto.randomUUID(), precision: 2, value: "1.20", symbol: "u", note: "" },
    { kind: "SymptomEntry", ...metadata, id: crypto.randomUUID(), typeId: crypto.randomUUID(),
      intensity: 0, diaryId: null, name: "demo", start: eventTime({ local: "2024-02-29T20:00", zone: "UTC" }), end: point },
  ], "ru");
  expect(filterEvents(events, "all", "2024-03-01", "day").rows).toHaveLength(3);
  expect(filterEvents(events, "symptoms", "2024-02-01", "month").rows[0].label).toBe("start");
  expect(filterEvents(events, "symptoms", "2024-03-01", "month").rows[0].label).toBe("end");
  const readings = filterEvents(events, "measurements", "2024-03-01", "all");
  expect(readings.counts.get("2024-03-01")).toBe(1);
  expect(readings.rows[0].detail).toBe("1,20 u");
  expect(filterEvents(events, "all", "2024-02-01", "all").rows).toHaveLength(4);
});

it("отклоняет неизвестные настройки и обрабатывает перевод часов", () => {
  expect(parseZone("invalid/zone")).toBe("system");
  expect(parseLock("-1")).toBe(5);
  expect(parseLock("15")).toBe(15);
  expect(possibleTimes("2024-03-31T02:30", "Europe/Warsaw")).toHaveLength(0);
  expect(possibleTimes("2024-10-27T02:30", "Europe/Warsaw")).toHaveLength(2);
  expect(() => eventTime({ local: "2024-10-27T02:30", zone: "Europe/Warsaw" })).toThrow("INVALID_TIME");
  expect(eventTime({ local: "2024-10-27T02:30", zone: "Europe/Warsaw", offset: 60 }).at)
    .toBe("2024-10-27T01:30:00.000Z");
});
