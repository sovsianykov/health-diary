import { describe, expect, it } from "vitest";
import { shiftDay, weekOf } from "../../src/features/calendar/week";

describe("Календарная неделя", () => {
  it("начинается в понедельник и включает воскресенье следующего года", () => {
    const week = weekOf(new Date(2027, 0, 3));
    expect(week[0]).toEqual(new Date(2026, 11, 28, 12));
    expect(week.map(day => day.getDate())).toEqual([28, 29, 30, 31, 1, 2, 3]);
  });

  it("учитывает 29 февраля и не меняет исходную дату", () => {
    const first = new Date(2024, 2, 1);
    expect(shiftDay(first, -1)).toEqual(new Date(2024, 1, 29, 12));
    expect(first).toEqual(new Date(2024, 2, 1));
  });

  it("сохраняет местный полдень при переводе часов", () => {
    expect(shiftDay(new Date(2026, 2, 28, 12), 1)).toEqual(new Date(2026, 2, 29, 12));
  });
});
