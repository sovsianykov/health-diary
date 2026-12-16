import { expect, test, type Page } from "@playwright/test";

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
