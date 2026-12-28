import { expect, test } from "@playwright/test";
import { seedOnline } from "./data";
import { expectAccessible, login, unique } from "./helpers";

const SIMULATOR = "http://localhost:4010";

test("pago en línea contra el simulador: conectar, rechazo, pago, recibo, aviso perdido y devolución", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const id = unique();
  await seedOnline(id);
  const main = page.getByRole("main");

  await login(page, "admin@parque.test");
  await page.goto("/app/parque/billing/online");
  await expect(main.getByText("Modo de prueba.")).toBeVisible();
  await page.getByRole("button", { name: "Conectar Mercado Pago" }).click();
  await expect(page).toHaveURL(new RegExp(`^${SIMULATOR}/authorization`));
  await page.getByRole("button", { name: "Autorizar" }).click();
  await expect(main.getByText("La cuenta quedó conectada.")).toBeVisible();

  const mobile = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: "es-AR", timezoneId: "America/Argentina/Buenos_Aires" });
  const family = await mobile.newPage();
  await login(family, "rios@familias.test");
  const partial = async (charge: string) => {
    await family.goto("/portal/parque/account");
    await family.getByText("Pagar sólo una parte").click();
    await family.getByRole("checkbox", { name: new RegExp(`${charge} ${id}`) }).check();
    await family.getByRole("button", { name: "Ir a pagar" }).click();
    await expect(family).toHaveURL(new RegExp(`^${SIMULATOR}/checkout`));
  };

  // Volver sin pagar no acredita; un rechazo tampoco.
  await partial("Cuota 1");
  await expect(family.getByText("28.800")).toBeVisible();
  await family.getByRole("button", { name: "Volver sin pagar" }).click();
  await expect(family.getByText("No registramos ningún pago.")).toBeVisible();
  await expectAccessible(family);
  expect(await family.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await family.getByRole("link", { name: "Volver a la página de pago" }).click();
  await family.getByRole("button", { name: "Pagar con una tarjeta rechazada" }).click();
  await expect(family.getByText("Mercado Pago rechazó el pago")).toBeVisible();

  await partial("Cuota 1");
  await family.getByRole("button", { name: "Pagar", exact: true }).click();
  await expect(family.getByText("El pago se acreditó")).toBeVisible();
  const receipt = await family.request.get((await family.getByRole("link", { name: "Descargar recibo" }).getAttribute("href"))!);
  expect(receipt.headers()["content-type"]).toContain("application/pdf");

  // Se pierde el aviso y la familia cierra la página: al volver, la consulta directa lo encuentra.
  const panel = await browser.newPage();
  await panel.goto(SIMULATOR);
  await panel.getByRole("button", { name: "Cortar las notificaciones" }).click();
  try {
    await partial("Cuota 2");
    const order = new URL(family.url()).pathname.split("/").at(-1)!;
    await panel.goto(SIMULATOR);
    await panel.locator(`form[action="/panel/${order}"]`).getByRole("button", { name: "Acreditar" }).click();
    await family.reload();
    await family.getByRole("link", { name: "Volver al club" }).click();
    await expect(family.getByText("El pago se acreditó")).toBeVisible();
  } finally {
    await panel.goto(SIMULATOR);
    await panel.getByRole("button", { name: "Volver a enviarlas" }).click();
  }

  // Tesorería ve comisión y neto, y devuelve.
  await page.goto("/app/parque/billing/online");
  const item = main.getByRole("listitem").filter({ hasText: "28.800" }).first();
  await expect(item.getByText(/Comisión .*1\.152.*retenciones .*288.*Netos .*27\.360/)).toBeVisible();
  await expectAccessible(page);
  await item.getByText("Devolver", { exact: true }).click();
  await item.getByLabel("Motivo").fill("Pagó dos veces");
  await item.getByRole("button", { name: "Devolver el pago entero" }).click();
  await expect(main.getByRole("listitem").filter({ hasText: "28.800" }).first().getByText("Devuelto")).toBeVisible();
  await family.goto("/portal/parque/account");
  await family.getByText("Pagar sólo una parte").click();
  await expect(family.getByRole("checkbox", { name: new RegExp(`Cuota 1 ${id}`) })).toBeAttached();
  await expect(family.getByRole("checkbox", { name: new RegExp(`Cuota 2 ${id}`) })).toHaveCount(0);
});
