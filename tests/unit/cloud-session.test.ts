import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "../../src/app/api/auth/[...nextauth]/route";
import { ownerId } from "../../src/lib/db/owner";

vi.mock("../../src/lib/db/owner", () => ({ ownerId: vi.fn() }));

const origin = "https://diary.example.invalid";
const secret = crypto.randomUUID();
const cookieName = "__Secure-authjs.session-token";
const userId = crypto.randomUUID();

beforeEach(() => {
  vi.stubEnv("AUTH_URL", origin);
  vi.stubEnv("AUTH_SECRET", secret);
  vi.stubEnv("AUTH_GOOGLE_ID", "test");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "test");
  vi.stubEnv("ALLOWED_GOOGLE_SUB", "test-owner");
  vi.stubEnv("DATABASE_URL", "postgresql://health_diary_app:test@example.invalid/test?sslmode=require");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

async function sessionCookie() {
  const token = await encode({ token: { sub: userId }, secret, salt: cookieName, maxAge: 3600 });
  return cookieName + "=" + token;
}

function requestSession(cookie: string) {
  return GET(new NextRequest(origin + "/api/auth/session", { headers: { cookie } }));
}

it("продлевает облачную сессию на 30 дней и сохраняет cookie при недоступности БД", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(ownerId).mockRejectedValueOnce(new Error("fetch failed")).mockResolvedValueOnce(userId);
  const cookie = await sessionCookie();
  const unavailable = await requestSession(cookie);
  expect(unavailable.status).toBe(502);
  expect(await unavailable.json()).toEqual({ error: "AUTH_UNAVAILABLE" });
  expect(unavailable.headers.getSetCookie()).toEqual([]);
  expect(log).toHaveBeenCalledWith("[auth]", "DB_NETWORK");

  const restored = await requestSession(cookie);
  expect(restored.status).toBe(200);
  expect(restored.headers.get("cache-control")).toBe("private, no-store");
  const { expires, user } = await restored.json();
  expect(user).toEqual({ id: userId });
  expect(Date.parse(expires) - Date.now()).toBeCloseTo(30 * 24 * 60 * 60 * 1000, -4);
  const renewed = restored.headers.getSetCookie().find(value => value.startsWith(cookieName + "="));
  expect(renewed).toMatch(/Expires=.*; HttpOnly; Secure; SameSite=Lax/i);

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
  vi.mocked(ownerId).mockResolvedValueOnce(userId);
  const reopened = await requestSession(renewed!.split(";")[0]);
  expect(await reopened.json()).toMatchObject({ user: { id: userId } });
});

it("очищает cookie, когда владелец больше не имеет доступа", async () => {
  vi.mocked(ownerId).mockResolvedValueOnce(undefined);
  const response = await requestSession(await sessionCookie());
  expect(response.status).toBe(200);
  expect(await response.json()).toBeNull();
  expect(response.headers.getSetCookie()).toContainEqual(expect.stringMatching(
    /^__Secure-authjs\.session-token=; .*Max-Age=0/,
  ));
});

it("отклоняет запрос на выход с другого origin", async () => {
  const response = await POST(new NextRequest(origin + "/api/auth/signout", {
    method: "POST",
    headers: { origin: "https://other.example.invalid", cookie: await sessionCookie() },
  }));
  expect(response.status).toBe(403);
  expect(response.headers.getSetCookie()).toEqual([]);
});

it("удаляет постоянную cookie при выходе с корректным CSRF-токеном", async () => {
  const csrf = await GET(new NextRequest(origin + "/api/auth/csrf"));
  const { csrfToken } = await csrf.json();
  const csrfCookie = csrf.headers.getSetCookie().find(value => value.startsWith("__Host-authjs.csrf-token="));
  expect(csrfCookie).toBeDefined();
  const response = await POST(new NextRequest(origin + "/api/auth/signout", {
    method: "POST",
    headers: {
      origin,
      cookie: [await sessionCookie(), csrfCookie!.split(";")[0]].join("; "),
    },
    body: new URLSearchParams({ csrfToken }),
  }));
  expect(response.status).toBe(302);
  expect(response.headers.getSetCookie()).toContainEqual(expect.stringMatching(
    /^__Secure-authjs\.session-token=; .*Max-Age=0/,
  ));
});
