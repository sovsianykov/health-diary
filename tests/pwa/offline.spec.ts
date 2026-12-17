import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

test("автоблокировка скрывает запись, открытые данные не покидают сеанс", async ({ page, context }) => {
  const marker = "synthetic-" + crypto.randomUUID();
  const leaks = new Set<string>();
  const check = (where: string, value: string) => {
    if (value.includes(marker)) leaks.add(where);
  };
  context.on("request", request => {
    check("request", request.url() + JSON.stringify(request.headers()) + (request.postData() ?? ""));
  });
  page.on("console", event => check("console", event.text()));
  page.on("pageerror", error => check("error", error.message));
  await page.clock.install();
  await setupVault(page, crypto.randomUUID());
  await expect(page.getByText("Доступно без сети", { exact: true })).toBeVisible({ timeout: 20000 });
  await page.getByRole("navigation").getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Что заметили?").fill(marker);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("article")).toContainText(marker);
  await page.clock.fastForward(301_000);
  await expect(page.getByRole("button", { name: "Разблокировать", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  const exposed = await page.evaluate(async marker => {
    const found = [];
    if (document.documentElement.outerHTML.includes(marker)) found.push("DOM");
    if (JSON.stringify([localStorage, sessionStorage]).includes(marker)) found.push("storage");
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = await cache.match(request);
        if (request.url.includes(marker) || (await response?.text())?.includes(marker)) found.push("cache");
      }
    }
    let rows = 0;
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith("health-diary:")) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        for (const store of db.objectStoreNames) {
          const values = await new Promise<unknown[]>((resolve, reject) => {
            const request = db.transaction(store).objectStore(store).getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          if (store === "records") rows += values.length;
          const serialized = JSON.stringify(values, (_, value) =>
            value instanceof Uint8Array ? new TextDecoder().decode(value) : value);
          if (serialized.includes(marker)) found.push(store);
        }
      } finally {
        db.close();
      }
    }
    return { found, rows };
  }, marker);
  expect(exposed.rows).toBeGreaterThan(0);
  expect([...leaks, ...exposed.found]).toEqual([]);
});

test("холодный запуск и разблокировка без сети", async ({ page, context }) => {
  const password = crypto.randomUUID();
  await setupVault(page, password);
  await expect(page.getByText("Доступно без сети", { exact: true })).toBeVisible({ timeout: 20000 });
  const note = "synthetic-" + crypto.randomUUID();
  await page.getByRole("navigation").getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Что заметили?").fill(note);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("article")).toContainText(note);
  await page.evaluate(() => fetch("/api/sync/status"));
  const authCacheControl = await page.evaluate(async () =>
    (await fetch("/api/auth/session")).headers.get("Cache-Control"));
  expect(authCacheControl).toContain("no-store");
  const paths = await page.evaluate(async () => {
    const urls = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) {
        urls.push(new URL(request.url).pathname);
      }
    }
    return urls;
  });
  expect(paths.length).toBeGreaterThan(3);
  for (const path of paths) {
    expect(path).toMatch(/^\/(?:_next\/static\/.+\.(?:js|css|woff2)|diary-\d+\.png|manifest\.webmanifest)$/);
  }
  await context.setOffline(true);
  await page.close();
  const cold = await context.newPage();
  await cold.goto("/");
  await expect(cold.getByText(note)).toHaveCount(0);
  await cold.getByLabel("Мастер-пароль").fill(password);
  await cold.getByRole("button", { name: "Разблокировать", exact: true }).click();
  await expect(cold.getByRole("article")).toContainText(note);
  expect(await cold.evaluate(() => fetch("/api/sync/status").then(() => true, () => false))).toBe(false);
});

test("после повторного запуска доступ к облаку проверяется без перехода в Google", async ({ page, context }) => {
  const user = { id: crypto.randomUUID() };
  let available = true;
  await context.route("**/api/auth/session", route => route.fulfill(available
    ? { json: { user } }
    : { status: 502, json: { error: "AUTH_UNAVAILABLE" } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Ещё", exact: true }).click();
  await expect(page.getByText("Владелец вошёл.")).toBeVisible();
  await page.close();

  available = false;
  const reopened = await context.newPage();
  await reopened.goto("/");
  await reopened.getByRole("button", { name: "Ещё", exact: true }).click();
  await expect(reopened.getByText("Сервер недоступен. Дневник работает локально.")).toBeVisible();
  await expect(reopened.getByRole("link", { name: "Войти через Google" })).toHaveCount(0);

  available = true;
  await reopened.getByRole("button", { name: "Проверить доступ" }).click();
  await expect(reopened.getByRole("link", { name: "Выйти из облака" })).toBeVisible();
});

async function setupVault(page: Page, password: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Создать хранилище" }).click();
  await page.getByLabel("Мастер-пароль").fill(password);
  await page.getByLabel("Повторите пароль").fill(password);
  await page.getByRole("button", { name: "Создать хранилище" }).click();
  const recovery = await page.locator("form code").innerText();
  await page.getByLabel("Введите сохранённый ключ").fill(recovery);
  await page.getByRole("button", { name: "Ключ сохранён отдельно" }).click();
  await expect(page.getByRole("navigation")).toBeVisible();
  return recovery;
}

test("перенос копии в пустой профиль без сети", async ({ page, browser, context }) => {
  const password = crypto.randomUUID();
  await setupVault(page, password);
  const note = "synthetic-" + crypto.randomUUID();
  await page.getByRole("navigation").getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Что заметили?").fill(note);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("article")).toContainText(note);
  await context.setOffline(true);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать зашифрованную копию" }).click();
  const file = await (await download).path();
  const clean = await browser.newContext();
  try {
    const target = await clean.newPage();
    await target.goto(page.url());
    await expect(target.getByText("Доступно без сети", { exact: true })).toBeVisible({ timeout: 20000 });
    await clean.setOffline(true);
    await target.reload();
    await target.getByRole("button", { name: "Восстановить из файла" }).click();
    const input = target.getByLabel("Файл копии");
    const parts: string[] = JSON.parse(await readFile(file, "utf8"));
    parts[4] = (parts[4][0] === "A" ? "B" : "A") + parts[4].slice(1);
    await input.setInputFiles({
      name: "damaged.hdb", mimeType: "application/octet-stream", buffer: Buffer.from(JSON.stringify(parts)),
    });
    await target.getByLabel("Пароль или ключ на момент создания копии").fill(password);
    const next = crypto.randomUUID();
    await target.getByLabel("Новый пароль").fill(next);
    await target.getByLabel("Повторите пароль").fill(next);
    await target.getByRole("button", { name: "Восстановить из файла" }).click();
    const restoreForm = target.locator("form").filter({ has: input });
    await expect(restoreForm.getByRole("alert")).toContainText("Копия не восстановлена");
    await expect(target.locator("form code")).toHaveCount(0);
    await expect(target.getByText(note)).toHaveCount(0);
    await input.setInputFiles(file);
    await target.getByRole("button", { name: "Восстановить из файла" }).click();
    await target.getByLabel("Введите сохранённый ключ").fill(await target.locator("form code").innerText());
    await target.getByRole("button", { name: "Ключ сохранён отдельно" }).click();
    await expect(target.getByRole("article")).toContainText(note);
    await target.reload();
    await target.getByLabel("Мастер-пароль").fill(next);
    await target.getByRole("button", { name: "Разблокировать", exact: true }).click();
    await expect(target.getByRole("article")).toContainText(note);
  } finally {
    await clean.close();
  }
});
