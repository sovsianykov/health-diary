"use client";

import { createContext, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@/lib/crypto/records";
import { createVault, replacePassword, unlock, type Vault } from "@/lib/crypto/vault";
import { readPackage, savePackage } from "@/lib/local-db/key-packages";
import { activateRestore, exportBackup, maxBytes, prepareRestore, type RestoreDraft } from "../backup/archive";
import type { Language } from "@/lib/i18n";

const labels = {
  ru: {
    backup: "Скачать зашифрованную копию", restore: "Восстановить из файла",
    file: "Файл копии (.hdb, до 16 МиБ)", useKey: "Использовать ключ восстановления вместо пароля",
    oldSecret: "Пароль или ключ на момент создания копии",
    hint: "Восстановление создаст новый дневник с новым паролем и ключом. Настройки устройства не переносятся.",
    count: "Записей с учётом удалённых",
    backupError: "Не удалось создать копию. Проверьте доступ к хранилищу и размер дневника.",
    restoreError: "Копия не восстановлена. Проверьте файл, пароль или ключ и свободное место. Нужен пустой профиль.",
    restart: "Начать заново",
    warning: "Новый дневник будет пустым. Старые записи останутся на устройстве в зашифрованном архиве. Открыть архив через интерфейс пока нельзя. Смена произойдёт только после подтверждения нового ключа.",
    create: "Создать хранилище", password: "Мастер-пароль", next: "Новый пароль",
    repeat: "Повторите пароль", rule: "Используйте уникальную фразу от 15 символов.",
    recovery: "Ключ восстановления", recover: "Восстановить доступ", change: "Сменить пароль",
    keep: "Сохраните ключ отдельно от устройства. После подтверждения мы больше его не покажем. Без пароля и ключа доступ будет потерян.",
    confirm: "Введите сохранённый ключ", saved: "Ключ сохранён отдельно",
    unlock: "Разблокировать", lock: "Заблокировать", cancel: "Отмена",
    error: "Не удалось выполнить действие. Проверьте введённые данные и доступ к хранилищу.",
    mismatch: "Пароли должны совпадать и содержать не менее 15 символов.",
    failed: "Хранилище недоступно. Проверьте HTTPS и разрешение на хранение данных.",
    retry: "Повторить", wait: "Подождите…", local: "Только на этом устройстве · автоблокировка через {n} мин",
  },
  en: {
    backup: "Download encrypted backup", restore: "Restore from file",
    file: "Backup file (.hdb, up to 16 MiB)", useKey: "Use recovery key instead of password",
    oldSecret: "Password or key used when the backup was created",
    hint: "Restore creates a new diary with a new password and recovery key. Device settings are not included.",
    count: "Records including deleted items",
    backupError: "Backup failed. Check storage access and diary size.",
    restoreError: "Restore failed. Check the file, password or key and free space. An empty profile is required.",
    restart: "Start over",
    warning: "The new diary will be empty. Your old encrypted vault will stay on this device. Opening the archive is not yet available in the app. The switch happens only after you confirm your new recovery key.",
    create: "Create vault", password: "Master password", next: "New password",
    repeat: "Repeat password", rule: "Use a unique passphrase of at least 15 characters.",
    recovery: "Recovery key", recover: "Recover access", change: "Change password",
    keep: "Store the key separately from this device. It will not be shown again. Losing both your password and key means losing access.",
    confirm: "Enter the saved key", saved: "I saved the key separately",
    unlock: "Unlock", lock: "Lock", cancel: "Cancel",
    error: "Action failed. Check your input and access to browser storage.",
    mismatch: "Passwords must match and contain at least 15 characters.",
    failed: "Vault unavailable. Check HTTPS and browser storage permissions.",
    retry: "Retry", wait: "Please wait…", local: "This device only · locks after {n} min of inactivity",
  },
};

type Screen = "loading" | "failed" | "restore" | "preview" | "create" | "confirm" | "unlock" | "recover" | "change" | "open";

export const VaultContext = createContext<Session | null>(null);

const lockEvent = "health-diary.lock";

export function VaultGate({ language, children, lockMinutes, onLock }: { language: Language; children: ReactNode; lockMinutes: number; onLock: () => void }) {
  const timeout = lockMinutes * 60_000;
  const t = labels[language];
  const [screen, setScreen] = useState<Screen>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [archive, setArchive] = useState<Pick<Vault, "vaultId" | "revision"> | undefined>();
  const [draft, setDraft] = useState<({ vault: Vault; code: string } | RestoreDraft) | null>(null);
  const [error, setError] = useState<"error" | "backupError" | "restoreError" | "mismatch" | null>(null);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const lastLock = useRef<string | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const invalidate = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    return ++generation.current;
  }, []);
  const reset = useCallback(async () => {
    const token = invalidate();
    onLock();
    setArchive(undefined);
    setSession(null);
    setDraft(null);
    setError(null);
    setBusy(false);
    setScreen("loading");
    try {
      if (!window.isSecureContext || !crypto.subtle) throw new Error("UNAVAILABLE");
      const vault = await readPackage();
      if (token === generation.current) setScreen(vault ? "unlock" : "preview");
    } catch {
      if (token === generation.current) setScreen("failed");
    }
  }, [invalidate, onLock]);

  function notifyLock() {
    try {
      const marker = crypto.randomUUID();
      localStorage.setItem(lockEvent, marker);
      lastLock.current = marker;
    } catch { /* Сигнал всё равно уйдёт через канал. */ }
    channel.current?.postMessage("lock");
  }

  const lock = useCallback(() => {
    notifyLock();
    void reset();
  }, [reset]);

  useEffect(() => {
    const receive = () => {
      try { lastLock.current = localStorage.getItem(lockEvent); }
      catch { lastLock.current = null; }
      void reset();
    };
    const storage = (event: StorageEvent) => { if (event.key === lockEvent) receive(); };
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(lockEvent);
      channel.current.onmessage = receive;
    }
    window.addEventListener("storage", storage);
    window.addEventListener("pagehide", receive);
    window.addEventListener("pageshow", receive);
    receive();
    return () => {
      invalidate();
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("storage", storage);
      window.removeEventListener("pagehide", receive);
      window.removeEventListener("pageshow", receive);
    };
  }, [reset, invalidate]);

  useEffect(() => {
    if (screen === "preview" || screen === "loading" || screen === "failed") return;
    let last = Date.now();
    const expire = screen === "open" || screen === "change" ? lock : () => { void reset(); };
    let timer = window.setTimeout(expire, timeout);
    function activity() {
      if (Date.now() - last >= timeout) return expire();
      last = Date.now();
      window.clearTimeout(timer);
      timer = window.setTimeout(expire, timeout);
    }
    function visibility() {
      if (document.hidden) document.documentElement.classList.add("vault-hidden");
      else {
        let changed = false;
        try {
          const marker = localStorage.getItem(lockEvent);
          changed = marker !== lastLock.current;
          lastLock.current = marker;
        }
        catch { /* Сигналы BroadcastChannel обрабатываются отдельно. */ }
        if (changed) {
          void reset();
          return;
        }
        if (Date.now() - last >= timeout) {
          expire();
          return;
        }
        document.documentElement.classList.remove("vault-hidden");
      }
    }
    const events = ["keydown", "pointerdown", "input", "wheel"];
    events.forEach(name => window.addEventListener(name, activity));
    document.addEventListener("visibilitychange", visibility);
    visibility();
    return () => {
      window.clearTimeout(timer);
      events.forEach(name => window.removeEventListener(name, activity));
      document.removeEventListener("visibilitychange", visibility);
      document.documentElement.classList.remove("vault-hidden");
    };
  }, [screen, lock, reset, timeout]);

  async function download() {
    if (!session || busy) return;
    setBusy(true);
    setError(null);
    try {
      const content = await exportBackup(session);
      session.signal.throwIfAborted();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([content], { type: "application/octet-stream" }));
      link.download = "health-diary-" + new Date().toISOString().slice(0, 10) + ".hdb";
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      link.click();
    } catch {
      if (!session.signal.aborted) setError("backupError");
    } finally {
      if (!session.signal.aborted) setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const token = generation.current;
    const data = new FormData(event.currentTarget);
    const secret = String(data.get("secret") ?? "");
    const password = String(data.get("password") ?? "");
    if (["create", "change", "recover", "restore"].includes(screen) &&
        (password !== data.get("repeat") || Array.from(password.trim()).length < 15)) {
      setError("mismatch");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (screen === "restore") {
        const file = data.get("backup");
        if (!(file instanceof File) || !file.size || file.size > maxBytes) throw new Error();
        const abort = new AbortController();
        controller.current = abort;
        const result = await prepareRestore(await file.text(), data.has("useKey") ? "recovery" : "password",
          secret, password, abort.signal);
        if (generation.current !== token) return;
        setDraft(result);
        setScreen("confirm");
        return;
      }
      if (screen === "create") {
        const result = await createVault(password);
        if (generation.current !== token) return;
        setDraft(result);
        setScreen("confirm");
        return;
      }
      const vault = draft?.vault ?? await readPackage();
      if (!vault) throw new Error("MISSING");
      if (screen === "change" || screen === "recover") {
        const next = await replacePassword(vault, screen === "recover" ? "recovery" : "password", secret, password);
        if (generation.current !== token) return;
        await savePackage(next);
        lock();
        return;
      }
      const key = await unlock(vault, draft ? "recovery" : "password", secret);
      if (generation.current !== token) return;
      if (draft) {
        if ("operations" in draft && controller.current) {
          await activateRestore(draft, controller.current.signal);
        } else {
          await savePackage(vault, archive);
        }
        setArchive(undefined);
        notifyLock();
      } else {
        const active = await readPackage();
        if (active?.vaultId !== vault.vaultId || active.revision !== vault.revision) throw new Error("STALE_PACKAGE");
      }
      if (generation.current !== token) return;
      setDraft(null);
      controller.current = new AbortController();
      setSession({ vaultId: vault.vaultId, revision: vault.revision, key, signal: controller.current.signal });
      setScreen("open");
    } catch {
      if (generation.current === token) setError(screen === "restore" ? "restoreError" : "error");
    } finally {
      if (generation.current === token) setBusy(false);
    }
  }

  if (screen === "loading") return <p role="status">{t.wait}</p>;
  if (screen === "failed") return <div role="alert">{t.failed} <button onClick={reset}>{t.retry}</button></div>;
  if (screen === "preview" || screen === "open") return (
    <VaultContext.Provider value={session}>
      <div className="vault-actions mb-6 flex flex-wrap gap-2">
        {session ? <>
          <button onClick={lock}>{t.lock}</button>
          <button disabled={busy} onClick={() => { setError(null); setScreen("change"); }}>{t.change}</button>
          <button disabled={busy} onClick={download}>{busy ? t.wait : t.backup}</button>
          {error && <p role="alert">{t[error]}</p>}
        </> : <>
          <button onClick={() => setScreen("create")}>{t.create}</button>
          <button onClick={() => setScreen("restore")}>{t.restore}</button>
        </>}
      </div>
      {children}
    </VaultContext.Provider>
  );

  const title = screen === "confirm" ? t.recovery : t[screen];
  return (
    <form key={screen} onSubmit={submit} className="vault-actions mx-auto grid max-w-md gap-4 rounded-3xl bg-surface p-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-sm text-muted">{t.local.replace("{n}", String(lockMinutes))}</p>
      {archive && <p className="text-sm text-muted">{t.warning}</p>}
      {screen === "restore" && <>
        <p>{t.hint}</p>
        <label>{t.file}<input type="file" name="backup" required accept=".hdb" /></label>
        <label><input type="checkbox" name="useKey" /> {t.useKey}</label>
      </>}
      {draft && <>
        {"records" in draft && <p>{t.count} · {draft.records.length}</p>}
        <p>{t.keep}</p>
        <code className="select-all break-all text-lg">{draft.code}</code>
      </>}
      {screen !== "create" && <label>
        {screen === "restore" ? t.oldSecret : draft ? t.confirm : screen === "recover" ? t.recovery : t.password}
        <input required name="secret" type="password" autoComplete={screen === "restore" || draft || screen === "recover" ? "off" : "current-password"} />
      </label>}
      {screen !== "unlock" && !draft && <>
        <label>{screen === "create" ? t.password : t.next}
          <input required name="password" type="password" minLength={15} autoComplete="new-password" />
        </label>
        <p className="text-sm text-muted">{t.rule}</p>
        <label>{t.repeat}<input required name="repeat" type="password" autoComplete="new-password" /></label>
      </>}
      {error && <p role="alert">{t[error]}</p>}
      <button disabled={busy} type="submit">{busy ? t.wait : draft ? t.saved : title}</button>
      <button disabled={busy} type="button" onClick={() => {
        setError(null);
        if (screen === "unlock") setScreen("recover");
        else if (screen === "change") setScreen("open");
        else void reset();
      }}>{screen === "unlock" ? t.recover : t.cancel}</button>
      {screen === "unlock" && <button type="button" disabled={busy} onClick={async () => {
        const token = generation.current;
        setBusy(true);
        setError(null);
        try {
          const active = await readPackage();
          if (!active) throw new Error("MISSING");
          if (token !== generation.current) return;
          setArchive({ vaultId: active.vaultId, revision: active.revision });
          setScreen("create");
        } catch {
          if (token === generation.current) setError("error");
        } finally {
          if (token === generation.current) setBusy(false);
        }
      }}>{t.restart}</button>}
    </form>
  );
}
