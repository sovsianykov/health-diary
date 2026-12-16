export const zoneKey = "health-diary.zone";
export const lockKey = "health-diary.lock-minutes";
export const lockOptions = [1, 5, 10, 15, 30];

export function parseLock(value: string | null) {
  const minutes = Number(value);
  return lockOptions.includes(minutes) ? minutes : 5;
}

export function parseZone(value: string | null) {
  if (!value || value === "system") return "system";
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return "system";
  }
}

export function zones(current: string) {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] };
  const names = intl.supportedValuesOf?.("timeZone") ??
    ["Europe/Warsaw", "Europe/London", "Europe/Kyiv", "America/New_York", "Asia/Tokyo"];
  return [...new Set(["UTC", ...names, current])].filter(name => name !== "system");
}
