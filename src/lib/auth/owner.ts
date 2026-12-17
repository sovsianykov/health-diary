// В журнал попадают только фиксированные коды, без текста SQL и параметров.
export function databaseFailure(error: unknown) {
  for (let depth = 0; depth < 7 && error && typeof error === "object"; depth++) {
    if ("code" in error) {
      switch (error.code) {
        case "28P01":
        case "28000": return "DB_AUTH_FAILED";
        case "42501": return "DB_PERMISSION_DENIED";
        case "42P01": return "DB_TABLE_MISSING";
        case "SELF_SIGNED_CERT_IN_CHAIN":
        case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
        case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY": return "DB_TLS";
        case "UND_ERR_CONNECT_TIMEOUT":
        case "ECONNREFUSED":
        case "ENOTFOUND":
        case "ECONNRESET":
        case "ETIMEDOUT": return "DB_NETWORK";
      }
    }
    if ("message" in error && typeof error.message === "string") {
      if (/password authentication failed|invalid password/i.test(error.message)) return "DB_AUTH_FAILED";
      if (/^Server error \(HTTP status 5\d\d\)/.test(error.message)) return "DB_HTTP_5XX";
      if (/^Server error \(HTTP status 4\d\d\)/.test(error.message)) return "DB_HTTP_4XX";
      if (error.message === "fetch failed" && !("cause" in error)) return "DB_NETWORK";
    }
    // Drizzle оборачивает ошибку в cause, а Neon HTTP — в sourceError.
    error = ("sourceError" in error ? error.sourceError : undefined) ??
      ("cause" in error ? error.cause : undefined);
  }
  return "DB_UNAVAILABLE";
}

export function isOwner(allowed: string | undefined, provider: unknown, subject: unknown) {
  return provider === "google" && typeof allowed === "string" &&
    /^[a-zA-Z0-9._-]{1,255}$/.test(allowed) && allowed === subject;
}

export function cloudConfig(env: Record<string, string | undefined>) {
  const { AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, ALLOWED_GOOGLE_SUB, DATABASE_URL } = env;
  if (!AUTH_SECRET || AUTH_SECRET.trim().length < 32 || !AUTH_GOOGLE_ID?.trim() ||
      !AUTH_GOOGLE_SECRET?.trim() || !ALLOWED_GOOGLE_SUB ||
      !isOwner(ALLOWED_GOOGLE_SUB, "google", ALLOWED_GOOGLE_SUB) || !DATABASE_URL) return null;
  try {
    const origin = new URL(env.AUTH_URL ?? "");
    if (origin.origin !== env.AUTH_URL || (origin.protocol !== "https:" &&
        !(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname)))) return null;
    const url = new URL(DATABASE_URL);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname ||
        url.username !== "health_diary_app" || !url.password ||
        !["require", "verify-full"].includes(url.searchParams.get("sslmode") ?? "")) return null;
  } catch {
    return null;
  }
  return { origin: env.AUTH_URL, secret: AUTH_SECRET, clientId: AUTH_GOOGLE_ID, clientSecret: AUTH_GOOGLE_SECRET,
    subject: ALLOWED_GOOGLE_SUB, databaseUrl: DATABASE_URL };
}
