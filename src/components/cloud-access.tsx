"use client";

import { useEffect, useState } from "react";
import type { Language } from "@/lib/i18n";

const copy = {
  ru: { title: "Облачный доступ", check: "Проверить доступ", wait: "Проверяем…",
    off: "Облачный вход не настроен.", error: "Сервер недоступен. Дневник работает локально.",
    login: "Войти через Google", logout: "Выйти из облака", active: "Владелец вошёл.",
    hint: "Вход не переносит записи в облако. Перед переходом сохраните изменения. Дневник заблокируется." },
  en: { title: "Cloud access", check: "Check access", wait: "Checking…",
    off: "Cloud sign-in is not configured.", error: "Server unavailable. The diary works locally.",
    login: "Sign in with Google", logout: "Sign out of cloud", active: "Owner signed in.",
    hint: "Sign-in does not upload entries. Save changes before leaving. The diary will lock." },
};

export function CloudAccess({ language }: { language: Language }) {
  const t = copy[language];
  const [state, setState] = useState<"wait" | "off" | "error" | "login" | "active">("wait");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store", redirect: "error",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) });
        if (response.status === 503) {
          if (!controller.signal.aborted) setState("off");
          return;
        }
        if (!response.ok) throw new Error();
        const session = await response.json();
        if (!controller.signal.aborted) setState(session?.user?.id ? "active" : "login");
      } catch {
        if (!controller.signal.aborted) setState("error");
      }
    }
    void check();
    return () => controller.abort();
  }, [attempt]);
  return (
    <section className="my-4 grid gap-2">
      <h3 className="font-semibold">{t.title}</h3>
      <p className="text-sm text-muted">{t.hint}</p>
      <button type="button" disabled={state === "wait"} onClick={() => {
        setState("wait");
        setAttempt(attempt + 1);
      }}>
        {state === "wait" ? t.wait : t.check}
      </button>
      {state !== "wait" && state !== "login" && <p role="status">{t[state]}</p>}
      {(state === "login" || state === "active") &&
        <a className="py-3 text-accent underline" href={state === "login" ? "/api/auth/signin" : "/api/auth/signout"}>
          {state === "login" ? t.login : t.logout}
        </a>}
    </section>
  );
}
