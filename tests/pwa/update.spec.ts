import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, get } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";

const digest = (body: string) => createHash("sha256").update(body).digest("base64");
const offlineReady = "Доступно без сети";
const waitingForTabs = "Для обновления закройте все вкладки дневника";

function installUpdate(page: Page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const outcome = new Promise<ServiceWorkerState>(resolve => {
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" || worker.state === "redundant") resolve(worker.state);
        });
      }, { once: true });
    });
    await registration.update();
    return outcome;
  });
}

test("неудачное обновление сохраняет автономный запуск, исправное ждёт закрытия вкладок", async ({
  baseURL, context, page,
}) => {
  const upstream = new URL(baseURL!);
  const originalWorker = await readFile("public/sw.js", "utf8");
  const manifestResponse = await page.request.get("/manifest.webmanifest");
  await expect(manifestResponse).toBeOK();
  const manifest = await manifestResponse.text();
  const nextManifest = manifest + "\n";
  const nextWorker = originalWorker.replaceAll(digest(manifest), digest(nextManifest));
  expect(nextWorker).not.toBe(originalWorker);

  let version: "original" | "broken" | "ready" = "original";
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", upstream).pathname;
    if (path === "/sw.js") {
      response.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
      return response.end(version === "original" ? originalWorker : nextWorker);
    }
    if (path === "/manifest.webmanifest" && version !== "original") {
      response.writeHead(version === "broken" ? 503 : 200, { "Content-Type": "application/manifest+json" });
      return response.end(version === "broken" ? undefined : nextManifest);
    }
    get({ hostname: upstream.hostname, port: upstream.port, path: request.url }, result => {
      response.writeHead(result.statusCode ?? 502, result.headers);
      result.pipe(response);
    }).on("error", () => response.writeHead(502).end());
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    await page.goto(origin);
    await expect(page.getByText(offlineReady, { exact: true })).toBeVisible({ timeout: 20_000 });
    const peer = await context.newPage();
    await peer.goto(origin);
    await expect(peer.getByText(offlineReady, { exact: true })).toBeVisible();

    version = "broken";
    expect(await installUpdate(page)).toBe("redundant");
    await context.setOffline(true);
    for (const tab of [page, peer]) {
      await tab.reload();
      await expect(tab.getByText(offlineReady, { exact: true })).toBeVisible();
    }

    await context.setOffline(false);
    version = "ready";
    expect(await installUpdate(page)).toBe("installed");
    await expect(page.getByText(waitingForTabs, { exact: true })).toBeVisible();
    await page.close();
    expect(await peer.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state)).toBe("installed");
    await peer.close();

    const reopened = await context.newPage();
    await reopened.goto(origin);
    await expect(reopened.getByText(offlineReady, { exact: true })).toBeVisible();
    await expect.poll(() => reopened.evaluate(async () => (await fetch("/manifest.webmanifest")).text()))
      .toBe(nextManifest);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
