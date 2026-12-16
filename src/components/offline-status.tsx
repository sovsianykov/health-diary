"use client";

import { useEffect, useState } from "react";
import type { Language } from "@/lib/i18n";

const labels = {
  ru: { ready: "Доступно без сети", failed: "Автономный запуск не подготовлен", update: "Для обновления закройте все вкладки дневника" },
  en: { ready: "Available offline", failed: "Offline launch unavailable", update: "Close all diary tabs to update" },
};

export function OfflineStatus({ language }: { language: Language }) {
  const [status, setStatus] = useState<keyof typeof labels.ru>();
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    let active = true;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    async function prepare() {
      const service = navigator.serviceWorker;
      const registration = await service.register("/sw.js", { updateViaCache: "none" })
        .catch(() => service.getRegistration());
      if (!registration || !active) throw new Error();
      let channel: MessageChannel | undefined;
      let timer: number | undefined;
      function dispose() {
        window.clearTimeout(timer);
        channel?.port1.close();
      }
      controller.signal.addEventListener("abort", dispose);
      const refresh = () => {
        dispose();
        if (!active) return;
        if (registration.waiting && registration.active) setStatus("update");
        else if (service.controller) {
          channel = new MessageChannel();
          timer = window.setTimeout(() => { dispose(); setStatus("failed"); }, 10000);
          channel.port1.onmessage = event => {
            dispose();
            setStatus(event.data === true ? "ready" : "failed");
          };
          service.controller.postMessage("HD_CHECK", [channel.port2]);
        }
        else if (!registration.installing && !registration.active) setStatus("failed");
      };
      const watch = () => {
        registration.installing?.addEventListener("statechange", refresh, options);
        refresh();
      };
      service.addEventListener("controllerchange", refresh, options);
      registration.addEventListener("updatefound", watch, options);
      watch();
    }
    prepare().catch(() => { if (active) setStatus("failed"); });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);
  return status ? <p role="status" className="mb-3 text-sm text-accent">{labels[language][status]}</p> : null;
}
