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
  test.setTimeout(120_000);
  await login(page, "admin@horizonte.test");
  for (const path of ["dashboard", "members", "members/new", "members/import", "families", "families/new", "sports", "sports/new", "activities", "activities?view=past", "documents",
    "settings", "settings/catalog", "settings/records", "settings/access", "gate", "settings/users", "settings/roles", "settings/plan", "audit", ...["club", "branch", "sports", "season", "fees", "team", "people"].map((s) => `setup?step=${s}`)]) {
    await check(page, `/app/horizonte/${path}`);
  }
  await page.getByRole("button", { name: "Menú" }).click();
  await page.getByRole("link", { name: "Personas" }).click();
  await expect(page.getByRole("heading", { name: "Personas" })).toBeVisible();
  await page.goto("/app/horizonte/members?q=acosta");
  await page.getByRole("link", { name: "Acosta, Mateo" }).click();
  await expect(page.getByRole("heading", { name: "Acosta, Mateo" })).toBeVisible();
  const person = new URL(page.url()).pathname;
  for (const path of [person, `${person}/edit`, `${person}/club`, `${person}/documents`, `${person}/account`, `${person}/card`]) await check(page, path);
  await page.goto("/app/horizonte/families");
  await page.getByRole("link", { name: "Familia Acosta" }).click();
  await expect(page.getByRole("heading", { name: "Familia Acosta" })).toBeVisible();
  await check(page, new URL(page.url()).pathname);
  await page.goto("/app/horizonte/sports");
  await page.getByRole("link", { name: "Sub-13" }).click();
  await expect(page.getByRole("heading", { name: "Fútbol Sub-13" })).toBeVisible();
  const category = new URL(page.url()).pathname;
  for (const path of [category, `${category}/edit`, `${category}/squad`, `${category}/schedule`, `${category}/schedule/training`, `${category}/schedule/match`]) await check(page, path);
});

test("finanzas", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "admin@horizonte.test");
  for (const path of ["billing", "billing/run", "billing/fees", "billing/payments", "billing/online", "treasury", "treasury/new/expense", "treasury/new/transfer", "treasury/movements", "treasury/unidentified", "treasury/reconcile", "treasury/reports", "expenses", "expenses/new", "expenses/budgets", "expenses/events", "expenses/rules"]) {
    await check(page, `/app/horizonte/${path}`);
  }
});

test("espacios, reservas y avisos", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "admin@horizonte.test");
  for (const path of ["calendar", "calendar?view=day", "calendar?view=month", "reservations", "reservations?view=past", "reservations/new", "spaces", "spaces/new", "announcements", "inbox"]) await check(page, `/app/horizonte/${path}`);
  await page.goto("/app/horizonte/spaces");
  await page.getByRole("link", { name: "Quincho" }).click();
  await expect(page.getByRole("heading", { name: "Quincho", exact: true })).toBeVisible();
  await check(page, new URL(page.url()).pathname);
  await page.goto("/app/horizonte/reservations");
  await page.getByRole("link", { name: /Medina, Bruno/ }).click();
  await expect(page.getByRole("heading", { name: "Reprogramar" })).toBeVisible();
  await check(page, new URL(page.url()).pathname);
});

test("importación", async ({ page }) => {
  await login(page, "admin@horizonte.test");
  await page.goto("/app/horizonte/members/import");
  await page.getByLabel("Planilla").setInputFiles({ name: "padron-de-prueba.csv", mimeType: "text/csv",
    buffer: Buffer.from("Apellido;Nombre;DNI\nAcosta;Mateo;53111222\nNueva;Persona;58123456\nMal;Dato;1\n") });
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Ver qué va a pasar" }).click();
  await expect(page.getByRole("button", { name: "Importar 1 persona" })).toBeVisible();
  await check(page, new URL(page.url()).pathname);
  await page.getByRole("button", { name: "Descartar esta planilla" }).click();
  await expect(page.getByText("Descartada").first()).toBeVisible();
});

test("portal y plataforma", async ({ page }) => {
  await login(page, "acosta@familias.test");
  await check(page, "/portal/horizonte");
  await check(page, "/security");
  await page.getByRole("button", { name: "Configurar" }).click();
  await expect(page.getByAltText("Código QR para la aplicación")).toBeVisible();
  await expectAccessible(page);
  for (const path of ["account", "inbox", "reservations", "reservations/new"]) await check(page, `/portal/horizonte/${path}`);
  await page.goto("/portal/horizonte");
  await page.getByRole("link", { name: /Mateo Acosta/ }).click();
  await expect(page.getByRole("heading", { name: "Mateo Acosta" })).toBeVisible();
  const child = new URL(page.url()).pathname;
  for (const path of [child, `${child}/card`]) await check(page, path);
  await page.context().clearCookies();
  await login(page, "operador@plataforma.test");
  for (const path of ["/platform", "/platform/plans", "/platform/status", "/security"]) await check(page, path);
});
