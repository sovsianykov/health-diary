export function localMinute(date: Date, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const fields = Object.fromEntries(format.formatToParts(date).map(part => [part.type, part.value]));
  return fields.year.padStart(4, "0") + "-" + fields.month + "-" + fields.day + "T" + fields.hour + ":" + fields.minute;
}

// В переходные сутки может быть ноль, один или два момента UTC.
export function possibleTimes(local: string, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return [];
  const wall = Date.parse(local + ":00Z");
  if (!Number.isFinite(wall)) return [];
  const offsets = new Set([-1, 0, 1].map(delta => {
    const time = wall + delta * 86400000;
    return (Date.parse(localMinute(new Date(time), zone) + ":00Z") - time) / 60000;
  }));
  return [...offsets].map(offset => ({ offset, instant: new Date(wall - offset * 60000) }))
    .filter(({ instant }) => localMinute(instant, zone) === local)
    .sort((a, b) => a.instant.getTime() - b.instant.getTime());
}

export type EventTime = { local: string; at: string; zone: string; offset: number };

export function eventTime(draft: {local: string; offset?: number; zone?: string}, original?: EventTime): EventTime {
  const { local } = draft;
  const sameTime = original && original.local === local;
  const times = possibleTimes(local, draft.zone);
  const chosen = times.length === 1 ? times[0] : times.find(time => time.offset === draft.offset);
  if (!sameTime && !chosen) throw new Error("INVALID_TIME");
  const instant = sameTime ? new Date(original.at) : chosen!.instant;
  const now = new Date();
  if (instant > now) throw new Error("FUTURE");
  return {
    local, at: instant.toISOString(),
    zone: sameTime ? original.zone : draft.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    offset: sameTime ? original.offset : chosen!.offset,
  };
}
