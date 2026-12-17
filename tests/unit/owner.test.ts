import { expect, it } from "vitest";
import { cloudConfig, databaseFailure, isOwner } from "../../src/lib/auth/owner";

it("различает причины отказа БД без вывода исходных ошибок", () => {
  expect(databaseFailure({ cause: { code: "28P01" } })).toBe("DB_AUTH_FAILED");
  expect(databaseFailure({ code: "42501" })).toBe("DB_PERMISSION_DENIED");
  expect(databaseFailure({ cause: { cause: { code: "ENOTFOUND" } } })).toBe("DB_NETWORK");
  expect(databaseFailure({ code: "private", message: "private" })).toBe("DB_UNAVAILABLE");
  expect(databaseFailure({ cause: { sourceError: { cause: { code: "SELF_SIGNED_CERT_IN_CHAIN" } } } })).toBe("DB_TLS");
  expect(databaseFailure({ cause: { message: "password authentication failed for user" } })).toBe("DB_AUTH_FAILED");
  expect(databaseFailure({ message: "Server error (HTTP status 503): private" })).toBe("DB_HTTP_5XX");
});

it("допускает только точное совпадение провайдера и субъекта", () => {
  expect(isOwner("owner", "google", "owner")).toBe(true);
  expect(isOwner("owner", "google", "Owner")).toBe(false);
  expect(isOwner("owner", "google", "other")).toBe(false);
  expect(isOwner("owner", "other", "owner")).toBe(false);
  expect(isOwner(undefined, "google", undefined)).toBe(false);
  expect(isOwner("", "google", "")).toBe(false);
  expect(isOwner("*", "google", "*")).toBe(false);
});

it("не включает облако при неполной конфигурации", () => {
  const env = {
    AUTH_URL: "http://localhost:3000", AUTH_SECRET: crypto.randomUUID(), AUTH_GOOGLE_ID: "test", AUTH_GOOGLE_SECRET: "test",
    ALLOWED_GOOGLE_SUB: "owner", DATABASE_URL: "postgresql://health_diary_app:" + crypto.randomUUID() + "@example.invalid/test?sslmode=require",
  };
  expect(cloudConfig(env)).not.toBeNull();
  for (const key of Object.keys(env)) expect(cloudConfig({ ...env, [key]: "" })).toBeNull();
  expect(cloudConfig({ ...env, DATABASE_URL: env.DATABASE_URL.split("?")[0] })).toBeNull();
  expect(cloudConfig({ ...env, DATABASE_URL: env.DATABASE_URL.replace("health_diary_app", "neondb_owner") })).toBeNull();
  expect(cloudConfig({ ...env, AUTH_URL: "http://example.invalid" })).toBeNull();
});
