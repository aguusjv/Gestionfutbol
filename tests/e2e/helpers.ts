import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { LOCAL_TOTP_SECRET, totp } from "../../scripts/lib/totp";

export const PASSWORD = "clubes-local-2026";

export async function submitCode(page: Page, secret: string, button = "Continuar") {
  await page.getByLabel("Código de la aplicación").first().fill(totp(secret));
  await page.getByRole("button", { name: button, exact: true }).click();
}

/** Sesiones ya abiertas por este proceso: repetir el ingreso en cada prueba chocaría con el límite de intentos. */
const sessions = new Map<string, Awaited<ReturnType<ReturnType<Page["context"]>["cookies"]>>>();

/** Deja la página dentro de la cuenta. Reutiliza la sesión si sigue vigente. */
export async function login(page: Page, email: string, password = PASSWORD) {
  const known = sessions.get(email);
  if (known) {
    await page.context().addCookies(known);
    await page.goto("/clubs");
    if (!new URL(page.url()).pathname.startsWith("/login")) return;
  }
  await fullLogin(page, email, password);
  sessions.set(email, (await page.context().cookies()).filter((c) => c.name.startsWith("sb-")));
}

/** Ingresa y, si la cuenta lo pide, pasa el segundo factor con la clave local del seed. */
async function fullLogin(page: Page, email: string, password: string): Promise<void> {
  await loginOnly(page, email, password);
  await page.waitForLoadState("networkidle");
  if (!page.url().includes("/security/verify")) return;
  await submitCode(page, LOCAL_TOTP_SECRET);
  await page.waitForURL((url) => !url.pathname.startsWith("/security/verify"));
  // Otra prueba que verifica la misma cuenta en ese instante cierra las sesiones a medio verificar.
  if (new URL(page.url()).pathname === "/login") await fullLogin(page, email, password);
}

/** Alta del segundo factor de una cuenta nueva que lo necesita. Devuelve la clave y los códigos de respaldo. */
export async function enroll(page: Page) {
  await expect(page.getByRole("heading", { name: "Protegé tu cuenta" })).toBeVisible();
  await page.getByRole("button", { name: "Configurar" }).click();
  await page.getByText("No puedo escanearlo").click();
  const secret = (await page.locator("p.font-mono").innerText()).replace(/\s/g, "");
  await submitCode(page, secret, "Activar");
  await expect(page.getByText("Guardá estos códigos")).toBeVisible();
  const codes = await page.locator("ul.font-mono li").allInnerTexts();
  await page.getByLabel("Ya los guardé").check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/security"));
  return { secret, codes };
}

export async function loginOnly(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

export const unique = () => Math.random().toString(36).slice(2, 9);
