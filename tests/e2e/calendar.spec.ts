import { expect, test } from "@playwright/test";

test("выбор дня, смена года и возврат к сегодняшней дате", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T23:30:00Z"));
  await page.goto("/");
  const selected = page.getByRole("button", { pressed: true });
  await expect(selected).toHaveAccessibleName(/1 января 2027/);
  await page.getByRole("button", { name: /31 декабря 2026/ }).click();
  await expect(selected).toHaveAccessibleName(/31 декабря 2026/);
  await page.getByRole("button", { name: "Предыдущая неделя" }).click();
  await expect(selected).toHaveAccessibleName(/24 декабря 2026/);
  await page.getByRole("button", { name: "Следующая неделя" }).click();
  await expect(selected).toHaveAccessibleName(/31 декабря 2026/);
  await page.getByRole("button", { name: "Перейти на сегодня" }).click();
  await expect(selected).toHaveAccessibleName(/1 января 2027/);
  await expect(page.getByRole("heading", { name: "Сегодня" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("переключение языка сохраняет день, а перезагрузка сохраняет язык", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T23:30:00Z"));
  await page.goto("/");
  await page.getByRole("button", { name: /31 декабря 2026/ }).click();
  await page.getByRole("combobox", { name: "Язык интерфейса" }).selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("button", { pressed: true })).toHaveAccessibleName("31 December 2026");
  await expect(page.getByRole("heading", { name: "Diary", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await page.getByRole("combobox", { name: "Interface language" }).selectOption("ru");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.getByRole("heading", { name: "Сегодня" })).toBeVisible();
});

test("навигация и настройки с клавиатуры", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation");
  await expect(page.getByRole("button", { pressed: true })).toBeVisible();
  await nav.getByRole("button", { name: "Дневник" }).click();
  await page.getByLabel("Выбрать дату").fill("2024-02-29");
  await expect(page.getByRole("button", { pressed: true })).toHaveAccessibleName(/29 февраля 2024/);
  const more = nav.getByRole("button", { name: "Ещё" });
  await more.press("Enter");
  const theme = page.getByRole("combobox", { name: "Тема" });
  await page.emulateMedia({ colorScheme: "light" });
  await theme.selectOption("dark");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await nav.getByRole("button", { name: "Сегодня" }).click();
  await expect(page.getByLabel("Выбрать дату")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await more.click();
  await theme.selectOption("system");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
});
