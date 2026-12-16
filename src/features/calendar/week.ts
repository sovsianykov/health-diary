// Календарная арифметика в местном времени, без прибавления 24 часов.
export function shiftDay(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

export function weekOf(date: Date): Date[] {
  const offset = (date.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, index) => shiftDay(date, index - offset));
}
