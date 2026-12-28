import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("T01: una cuenta de Horizonte no llega a nada del Club del Parque", async ({ page }) => {
  await login(page, "admin@parque.test");
  await page.goto("/app/parque/members?q=rios tomas");
  const href = await page.getByRole("link", { name: "Ríos, Tomás" }).getAttribute("href");
  const foreignId = href!.split("/").at(-1)!;

  await page.context().clearCookies();
  await login(page, "admin@horizonte.test");
  await expect(page).toHaveURL(/\/app\/horizonte\/dashboard/);
  // Cada club ve sus propios colores, no los de otro ni los de la plataforma.
  await expect(page.locator("header").first()).toHaveCSS("background-color", "rgb(29, 78, 107)");
  for (const path of ["/app/parque/dashboard", "/app/parque/members", "/portal/parque", `/app/parque/members/${foreignId}`,
    `/app/horizonte/members/${foreignId}`, "/app/horizonte/members/no-es-un-id", "/platform"]) {
    const response = await page.goto(path);
    expect(response!.status(), path).toBe(404);
    expect(await page.content(), path).not.toContain("Tomás");
  }
  expect((await page.request.get("/api/clubs/parque/members/export")).status()).toBe(404);
});

test("T02: el tutor ve sólo a los suyos, también cambiando el ID", async ({ page }) => {
  await login(page, "secretaria@horizonte.test");
  await page.goto("/app/horizonte/members?q=medina bruno");
  const otherId = (await page.getByRole("link", { name: "Medina, Bruno" }).getAttribute("href"))!.split("/").at(-1)!;

  await page.context().clearCookies();
  await login(page, "acosta@familias.test");
  await expect(page).toHaveURL(/\/portal\/horizonte$/);
  await expect(page.getByRole("link", { name: /Mateo Acosta/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Lucía Acosta/ })).toBeVisible();
  await page.getByRole("link", { name: /Mateo Acosta/ }).click();
  await expect(page.getByText("09/03/2014")).toBeVisible();
  for (const path of [`/portal/horizonte/people/${otherId}`, "/app/horizonte/dashboard", "/app/horizonte/members"]) {
    expect((await page.goto(path))!.status(), path).toBe(404);
  }
  expect((await page.request.get("/api/clubs/horizonte/members/export")).status()).toBe(403);
});

test("cada rol ve su menú y las rutas ajenas responden 404", async ({ page }) => {
  await login(page, "porteria@horizonte.test");
  await expect(page.getByRole("link", { name: "Ir a portería" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Secciones" }).getByRole("link")).toHaveCount(2);
  for (const path of ["members", "members/new", "settings", "settings/users", "settings/roles", "settings/access", "audit", "billing", "billing/payments", "treasury", "treasury/movements", "treasury/unidentified", "treasury/reconcile", "treasury/reports", "expenses", "expenses/new", "expenses/budgets", "expenses/events", "expenses/rules", "sports", "activities", "calendar", "reservations", "reservations/new", "spaces", "spaces/new", "announcements"]) {
    expect((await page.goto(`/app/horizonte/${path}`))!.status(), path).toBe(404);
  }
});

test("sin sesión: páginas al ingreso, API 401", async ({ page, request }) => {
  await page.goto("/app/horizonte/members");
  await expect(page).toHaveURL(/\/login/);
  expect((await request.get("/api/clubs/horizonte/members/export")).status()).toBe(401);
});

test("la cookie de sesión no es legible desde el navegador y hay CSP", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (/Content Security Policy/i.test(message.text())) errors.push(message.text()); });
  await login(page, "tesoreria@horizonte.test");
  const cookies = (await page.context().cookies()).filter((c) => c.name.startsWith("sb-"));
  expect(cookies.length).toBeGreaterThan(0);
  expect(cookies.every((c) => c.httpOnly && c.sameSite === "Lax")).toBe(true);
  const response = await page.goto("/app/horizonte/members");
  expect(response!.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
  expect(errors).toEqual([]);
});

test("el ingreso no redirige a otros sitios y limita los intentos", async ({ page }) => {
  await page.goto("/login?next=//malicioso.example");
  await expect(page.locator("input[name=next]")).toHaveValue("/clubs");
  await page.getByLabel("Correo").fill("nadie@horizonte.test");
  await page.getByLabel("Contraseña").fill("incorrecta-1234");
  const submit = page.getByRole("button", { name: "Ingresar" });
  await submit.click();
  await expect(page.getByText("El correo o la contraseña no coinciden.")).toBeVisible();
  await expect(page.getByLabel("Correo")).toHaveValue("nadie@horizonte.test");
  for (let i = 0; i < 10; i++) {
    const done = page.waitForResponse((r) => r.request().method() === "POST");
    await submit.click();
    await done;
    await expect(submit).toBeEnabled();
  }
  await expect(page.getByText("Hiciste demasiados intentos")).toBeVisible();
});

test("la exportación respeta filtros y queda auditada", async ({ page }) => {
  await login(page, "admin@horizonte.test");
  const response = await page.request.get("/api/clubs/horizonte/members/export?q=acosta");
  expect(response.headers()["cache-control"]).toContain("no-store");
  const lines = (await response.text()).trim().split("\r\n");
  expect(lines).toHaveLength(4);
  await page.goto("/app/horizonte/audit");
  await expect(page.getByText("Descargó el padrón").first()).toBeVisible();
});

test("sin JavaScript la contraseña no puede terminar en la dirección", async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await page.goto("/login");
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeDisabled();
});
