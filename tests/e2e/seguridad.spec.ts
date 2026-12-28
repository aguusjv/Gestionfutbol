import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { enroll, expectAccessible, login, loginOnly, PASSWORD, submitCode, unique } from "./helpers";

/** Tesorera nueva de Horizonte, invitada por quien administra y todavía sin segundo factor. */
async function newTreasurer(admin: Page, page: Page) {
  const email = `tesorera-${unique()}@pruebas.test`;
  await admin.goto("/app/horizonte/settings/users");
  await admin.getByLabel("Correo").fill(email);
  await admin.getByLabel("Rol", { exact: true }).selectOption({ label: "Tesorería" });
  await admin.getByRole("button", { name: "Crear invitación" }).click();
  await page.goto(await admin.getByLabel(/Copiá el enlace/).inputValue());
  await page.getByLabel("Nombre y apellido").fill(`Tesorera ${email.slice(9, 16)}`);
  await page.getByLabel("Creá una contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  await page.waitForURL(/\/security$/);
  return { email, name: `Tesorera ${email.slice(9, 16)}` };
}
const API = "/api/clubs/horizonte/ledger";

test("segundo factor: alta obligatoria, código, respaldo y ayuda de quien administra", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const admin = await (await browser.newContext()).newPage();
  await login(admin, "admin@horizonte.test");
  const { email, name } = await newTreasurer(admin, page);

  // Sin configurarlo no llega a ninguna pantalla ni descarga.
  for (const path of ["/app/horizonte/dashboard", "/app/horizonte/treasury", "/clubs"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/security$/);
  }
  expect((await page.request.get(API)).status()).toBe(403);
  const { secret, codes } = await enroll(page);
  expect(codes).toHaveLength(10);
  expect((await page.request.get(API)).status()).toBe(200);

  // Otro equipo, con la contraseña correcta: sin el código no pasa.
  const other = await (await browser.newContext()).newPage();
  await loginOnly(other, email);
  await other.goto("/app/horizonte/treasury/movements");
  await expect(other).toHaveURL(/\/security\/verify\?next=/);
  await expectAccessible(other);
  expect((await other.request.get(API)).status()).toBe(403);
  await other.getByLabel("Código de la aplicación").fill("000000");
  await other.getByRole("button", { name: "Continuar" }).click();
  await expect(other.getByText("El código no coincide")).toBeVisible();
  await submitCode(other, secret);
  await expect(other).toHaveURL(/\/treasury\/movements$/);

  // Perdió el teléfono: un código de respaldo la obliga a configurar otro y cierra las demás sesiones.
  const lost = await (await browser.newContext()).newPage();
  await loginOnly(lost, email);
  await expect(lost).toHaveURL(/\/security\/verify/);
  await lost.getByText("No tengo el teléfono").click();
  await lost.getByLabel("Código de respaldo").fill(codes[0]!.toUpperCase());
  await lost.getByRole("button", { name: "Usar código" }).click();
  await enroll(lost);
  await page.goto("/app/horizonte/dashboard");
  await expect(page).toHaveURL(/\/login/);

  // Quien administra lo quita: la sesión abierta cae y al volver configura de nuevo.
  await admin.reload();
  const row = admin.getByRole("listitem").filter({ hasText: name });
  await expect(row.getByText("Segundo factor activo")).toBeVisible();
  await row.getByText("Cambiar acceso").click();
  await row.getByText("Quitar el segundo factor", { exact: true }).click();
  await row.getByLabel("Motivo").fill("Perdió el teléfono y los códigos");
  await row.getByRole("button", { name: "Quitar segundo factor" }).click();
  await expect(row.getByText("Falta el segundo factor")).toBeVisible();
  await lost.goto("/app/horizonte/dashboard");
  await expect(lost).toHaveURL(/\/login/);
  await loginOnly(lost, email);
  await expect(lost).toHaveURL(/\/security$/);
});

test("recuperar la contraseña de una cuenta con segundo factor también pide el código", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const admin = await (await browser.newContext()).newPage();
  await login(admin, "admin@horizonte.test");
  const { email } = await newTreasurer(admin, page);
  const { secret } = await enroll(page);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/recover");
  await visitor.getByLabel("Correo").fill(email);
  await visitor.getByRole("button", { name: "Enviar enlace" }).click();
  let url = "";
  await expect.poll(async () => {
    const found = await (await request.get(`http://127.0.0.1:54324/api/v1/search?query=to:${email}`)).json();
    if (!found.messages?.length) return false;
    const message = await (await request.get(`http://127.0.0.1:54324/api/v1/message/${found.messages[0].ID}`)).json();
    url = /href="([^"]+)"/.exec(message.HTML)![1]!.replaceAll("&amp;", "&");
    return true;
  }).toBe(true);
  await visitor.goto(url);
  await visitor.getByLabel("Contraseña nueva").fill(`nueva-${PASSWORD}`);
  await visitor.getByRole("button", { name: "Guardar y entrar" }).click();
  await expect(visitor.getByText("Escribí el código de tu aplicación.")).toBeVisible();
  // El correo solo no alcanza: la contraseña anterior sigue vigente y no hay acceso.
  expect((await visitor.request.get(API)).status()).toBe(403);
  await submitCode(visitor, secret, "Guardar y entrar");
  await expect(visitor).toHaveURL(/\/app\/horizonte\/dashboard/);
  await page.goto("/app/horizonte/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("cerrar la sesión la corta en el acto, aunque alguien haya copiado la cookie", async ({ page, browser }) => {
  await login(page, "porteria@horizonte.test");
  const thief = await browser.newContext();
  await thief.addCookies(await page.context().cookies());
  expect((await thief.request.get("/app/horizonte/gate", { maxRedirects: 0 })).status()).toBe(200);
  await page.getByRole("button", { name: "Cerrar sesión" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  const copy = await thief.newPage();
  await copy.goto("/app/horizonte/gate");
  await expect(copy).toHaveURL(/\/login/);
  expect((await thief.request.get("/api/clubs/horizonte/members/export")).status()).toBe(401);
});

test("si se corta la conexión avisa, no pierde lo escrito y se puede reintentar", async ({ page }) => {
  await login(page, "secretaria@horizonte.test");
  await page.goto("/app/horizonte/members/new");
  const last = `Corte${unique()}`;
  await page.getByLabel("Nombre", { exact: true }).fill("Prueba");
  await page.getByLabel("Apellido").fill(last);
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Crear persona" }).click();
  await expect(page.getByText("No pudimos confirmar si se guardó")).toBeVisible();
  await expect(page.getByLabel("Apellido")).toHaveValue(last);
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Crear persona" }).click();
  await expect(page.getByRole("heading", { name: `${last}, Prueba` })).toBeVisible();
});

test("una acción enviada desde otro sitio se rechaza", async ({ page }) => {
  await login(page, "secretaria@horizonte.test");
  await page.goto("/app/horizonte/members/new");
  const last = `Ajena${unique()}`;
  await page.getByLabel("Nombre", { exact: true }).fill("Prueba");
  await page.getByLabel("Apellido").fill(last);
  let copy: { url: string; headers: Record<string, string>; body: Buffer } | undefined;
  await page.route("**/members/new", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    copy = { url: request.url(), headers: await request.allHeaders(), body: request.postDataBuffer()! };
    return route.abort();
  });
  await page.getByRole("button", { name: "Crear persona" }).click();
  await expect.poll(() => !!copy).toBe(true);
  const headers = Object.fromEntries(Object.entries(copy!.headers).filter(([k]) => !k.startsWith(":") && k !== "content-length"));
  const exists = async () => (await (await page.request.get(`/api/clubs/horizonte/members/export?q=${last}`)).text()).includes(last);
  expect((await page.request.post(copy!.url, { headers: { ...headers, origin: "https://malicioso.example" }, data: copy!.body })).status()).toBeGreaterThanOrEqual(400);
  expect(await exists()).toBe(false);
  // La misma solicitud desde el sitio propio sí funciona: lo que la frenó fue el origen.
  await page.request.post(copy!.url, { headers, data: copy!.body, maxRedirects: 0 });
  expect(await exists()).toBe(true);
});

test("estado del sistema: los procesos dejan constancia y sólo lo ve la plataforma", async ({ page, request }) => {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  expect((await request.post("/api/jobs", { headers: { authorization: `Bearer ${process.env.JOBS_SECRET}` } })).status()).toBe(200);
  const health = await request.get("/api/health/ops");
  expect(Object.keys(await health.json())).toEqual(["jobs", "backup"]);
  expect((await health.json()).jobs).toBe("ok");
  await login(page, "operador@plataforma.test");
  await page.getByRole("link", { name: "Estado del sistema" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Procesos de fondo" }).getByText("Al día")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Horizonte|@/);
  await page.context().clearCookies();
  await login(page, "admin@horizonte.test");
  expect((await page.goto("/platform/status"))!.status()).toBe(404);
});
