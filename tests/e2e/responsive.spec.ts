import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, login } from "./helpers";

/** 360 px: sin desborde horizontal y sin fallas de accesibilidad detectables. */
async function check(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${path} desborda`).toBeLessThanOrEqual(0);
  await expectAccessible(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/m${path.replace(/[/?=]/g, "_")}.png`, fullPage: true });
}

test("ingreso", async ({ page }) => {
  for (const path of ["/login", "/recover"]) await check(page, path);
});

test("administración", async ({ page }) => {
  await login(page, "admin@horizonte.test");
  for (const path of ["dashboard", "members", "members/new", "settings", "settings/catalog", "settings/users", "settings/roles", "audit"]) {
    await check(page, `/app/horizonte/${path}`);
  }
  await page.getByRole("button", { name: "Menú" }).click();
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas" })).toBeVisible();
  await page.goto("/app/horizonte/members?q=acosta");
  await page.getByRole("link", { name: "Acosta, Mateo" }).click();
  await expect(page.getByRole("heading", { name: "Acosta, Mateo" })).toBeVisible();
  await check(page, new URL(page.url()).pathname);
});

test("portal y plataforma", async ({ page }) => {
  await login(page, "acosta@familias.test");
  await check(page, "/portal/horizonte");
  await page.context().clearCookies();
  await login(page, "operador@plataforma.test");
  await check(page, "/platform");
});
