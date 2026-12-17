import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import type { NextRequest } from "next/server";
import { cloudConfig, databaseFailure, isOwner } from "@/lib/auth/owner";
import { ownerId } from "@/lib/db/owner";

const sessionMaxAge = 30 * 24 * 60 * 60;

async function handle(request: NextRequest) {
  const config = cloudConfig(process.env);
  const headers = { "Cache-Control": "private, no-store" };
  if (!config) return Response.json({ error: "CLOUD_DISABLED" }, { status: 503, headers });
  const { origin, subject, databaseUrl } = config;
  if (request.method === "POST" && request.headers.get("origin") !== origin) {
    return new Response(null, { status: 403, headers });
  }
  let sessionCheckFailed = false;
  const { handlers } = NextAuth({
    secret: config.secret,
    trustHost: true,
    useSecureCookies: origin.startsWith("https:"),
    session: { strategy: "jwt", maxAge: sessionMaxAge },
    providers: [Google({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      authorization: { params: { prompt: "select_account" } },
      checks: ["pkce", "state"],
    })],
    logger: {
      error(error) {
        // Сообщение и причина ошибки могут содержать параметры OAuth или БД.
        const type = "type" in error ? error.type : null;
        const known = ["AccessDenied", "CallbackRouteError", "OAuthCallbackError",
          "InvalidCheck", "MissingCSRF", "OAuthSignInError", "JWTSessionError"];
        console.error("[auth]", typeof type === "string" && known.includes(type) ? type : "AuthError");
      },
      warn() {},
      debug() {},
    },
    callbacks: {
      redirect: () => origin + "/",
      async signIn({ account, profile }) {
        if (account?.provider !== "google" || typeof profile?.sub !== "string" ||
            !profile.sub || profile.sub !== account.providerAccountId) {
          console.warn("[auth] GOOGLE_PROFILE_INVALID");
          return false;
        }
        if (!isOwner(subject, account.provider, account.providerAccountId)) {
          console.warn(subject.length !== profile.sub.length
            ? "[auth] OWNER_SUB_LENGTH_MISMATCH" : "[auth] OWNER_MISMATCH");
          return false;
        }
        try {
          const id = await ownerId(databaseUrl, subject, true);
          if (!id) console.warn("[auth] OWNER_INACTIVE");
          return Boolean(id);
        } catch (error) {
          console.error("[auth]", databaseFailure(error));
          return false;
        }
      },
      async jwt({ token, account }) {
        if (account) {
          if (!isOwner(subject, account.provider, account.providerAccountId)) return null;
          const id = await ownerId(databaseUrl, subject, false);
          return id ? { sub: id } : null;
        }
        if (!token.sub) return null;
        try {
          const id = await ownerId(databaseUrl, subject, false);
          return token.sub === id ? { sub: token.sub } : null;
        } catch (error) {
          sessionCheckFailed = true;
          console.error("[auth]", databaseFailure(error));
          return null;
        }
      },
      session({ session, token }) {
        return { expires: session.expires, user: { id: token.sub! } };
      },
    },
  });
  try {
    const response = await handlers[request.method === "POST" ? "POST" : "GET"](request);
    // Auth.js очищает cookie при null. При сбое проверки сохраняем её для следующего запроса.
    if (sessionCheckFailed) {
      return Response.json({ error: "AUTH_UNAVAILABLE" }, { status: 502, headers });
    }
    // У Response.redirect заголовки неизменяемы. Копируем также все Set-Cookie.
    const result = new Response(response.body, response);
    result.headers.set("Cache-Control", headers["Cache-Control"]);
    return result;
  } catch {
    return Response.json({ error: "AUTH_UNAVAILABLE" }, { status: 502, headers });
  }
}

export { handle as GET, handle as POST };
