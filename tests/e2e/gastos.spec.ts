import { expect, test, type Page } from "@playwright/test";
import { seedFamily } from "./data";
import { expectAccessible, login, unique } from "./helpers";

const figure = (page: Page, label: string) => page.locator("dl > div", { has: page.getByText(label, { exact: true }) }).locator("dd").first();
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") });

test("viaje: presupuesto, pedido, aprobación, aporte, pagos en partes y rendición, con cuatro personas", async ({ browser }) => {
  test.setTimeout(150_000);
  const id = unique();
  const f = await seedFamily(id);
  const [board, team, treasurer] = await Promise.all(["directiva", "subcomision", "tesoreria"].map(async (user) => {
    const page = await (await browser.newContext()).newPage();
    await login(page, `${user}@horizonte.test`);
    return page;
  })) as [Page, Page, Page];
  const budget = `Torneos ${id}`;

  await board.goto("/app/horizonte/expenses/budgets");
  await board.getByText("Crear un presupuesto").click();
  await board.getByLabel("Nombre").fill(budget);
  await board.getByLabel("Es de").selectOption({ label: "Vóley" });
  await board.getByLabel("Importe autorizado").fill("400.000");
  await board.getByRole("button", { name: "Crear presupuesto" }).click();
  await expect(board.getByRole("heading", { name: budget })).toBeVisible();
  const budgetUrl = board.url();

  // La subcomisión de vóley sólo ve lo suyo.
  await expect(team.getByRole("navigation", { name: "Secciones" }).getByRole("link")).toHaveCount(2);
  await team.goto("/app/horizonte/expenses/budgets");
  await expect(team.getByRole("link", { name: budget })).toBeVisible();
  await expect(team.getByText("Material de fútbol")).toHaveCount(0);
  await expect(team.getByText("Mantenimiento de la sede")).toHaveCount(0);
  await expect(team.getByText("Hay en las cajas")).toHaveCount(0);
  for (const path of ["treasury", "members", "billing", "expenses/rules"]) expect((await team.goto(`/app/horizonte/${path}`))!.status(), path).toBe(404);

  await team.goto("/app/horizonte/expenses/events");
  await team.getByLabel("Nombre").fill(`Viaje ${id}`);
  await team.getByLabel("Fecha").fill("2027-03-20");
  await team.getByRole("button", { name: "Crear" }).click();
  await expect(team.getByRole("heading", { name: `Viaje ${id}` })).toBeVisible();
  const eventUrl = team.url();
  await expectAccessible(team);
  await team.getByRole("link", { name: "Pedir un gasto" }).click();
  await team.getByLabel("Qué hace falta").fill(`Micro ${id}`);
  await team.getByLabel("Importe").fill("280.000");
  await team.getByLabel("Presupuesto", { exact: true }).selectOption({ label: await team.locator("#budgetId option", { hasText: budget }).innerText() });
  await team.getByLabel("Concepto").selectOption({ index: 1 });
  await team.getByLabel("Para qué es").fill("Torneo provincial");
  await team.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(team.getByRole("heading", { name: `Micro ${id}` })).toBeVisible();
  const url = team.url();
  await team.locator("#quote-description").fill("Cotización del micro");
  await team.locator("#quote-file").setInputFiles(pdf("cotizacion.pdf"));
  await team.getByRole("button", { name: "Adjuntar" }).click();
  await expect(team.getByRole("link", { name: "Ver archivo" })).toBeVisible();
  const quote = await team.request.get((await team.getByRole("link", { name: "Ver archivo" }).getAttribute("href"))!);
  expect((await quote.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await team.getByRole("button", { name: "Enviar a aprobar" }).click();
  await expect(team.getByText("Esperando aprobación")).toBeVisible();
  await expect(team.getByRole("button", { name: /Aprobar/ })).toHaveCount(0);

  // Tesorería todavía no puede pagar, ni aprobar.
  await treasurer.goto(url);
  await expect(treasurer.getByRole("button", { name: /Registrar pago|Aprobar/ })).toHaveCount(0);

  await board.goto("/app/horizonte/dashboard");
  await board.getByRole("link", { name: /para aprobar/ }).click();
  await board.getByRole("link", { name: `Micro ${id}` }).click();
  await expect(figure(board, "Disponible en el presupuesto")).toContainText("400.000");
  await board.getByRole("button", { name: /Aprobar/ }).click();
  await expect(board.getByText("Aprobado", { exact: true }).first()).toBeVisible();
  await board.goto(budgetUrl);
  await expect(figure(board, "Disponible")).toContainText("120.000");

  // El aporte de la familia no cambia lo disponible.
  await treasurer.goto(eventUrl);
  await treasurer.getByLabel("A los inscriptos de").selectOption({ label: `Vóley ${id} Vóley` });
  await treasurer.getByLabel("Aporte por persona").fill("15.000");
  await treasurer.getByRole("button", { name: "Pedir aportes" }).click();
  await expect(treasurer.getByText("Se va a cargar 1 aporte.")).toBeVisible();
  await treasurer.getByRole("button", { name: "Cargar los aportes" }).click();
  await expect(treasurer.getByRole("link", { name: `${f.last}, Dos` })).toBeVisible();
  await team.goto(eventUrl);
  await expect(figure(team, "Aportes pedidos")).toContainText("15.000");
  await expect(team.getByText(f.last)).toHaveCount(0);

  const pay = async (amount: string) => {
    await treasurer.goto(url);
    await treasurer.locator("#pay-amount").fill(amount);
    await treasurer.getByLabel("Sale de").selectOption({ label: "Banco" });
    await treasurer.getByRole("button", { name: "Registrar pago" }).click();
  };
  await pay("280.001");
  await expect(treasurer.getByText("Supera lo que falta pagar de este gasto.")).toBeVisible();
  await pay("100.000");
  await expect(figure(treasurer, "Falta pagar")).toContainText("180.000");
  await pay("180.000");
  await expect(treasurer.getByRole("button", { name: "Registrar pago" })).toHaveCount(0);

  await team.goto(url);
  await team.locator("#receipt-description").fill("Factura del micro");
  await team.locator("#receipt-amount").fill("275.000");
  await team.getByLabel(/^Número/).fill("0001-00001234");
  await team.getByRole("button", { name: "Agregar comprobante" }).click();
  await expect(team.getByText(/Faltan comprobantes por \$\s5\.000/)).toBeVisible();
  await team.getByRole("button", { name: "Presentar la rendición" }).click();
  await expect(team.getByText("Los comprobantes no llegan a lo pagado. Explicá la diferencia.")).toBeVisible();
  await team.locator("#settle-note").fill("Peaje sin ticket");
  await team.getByRole("button", { name: "Presentar la rendición" }).click();
  await expect(team.getByText("Rendición a revisar")).toBeVisible();
  await expect(team.getByRole("button", { name: "Aprobar la rendición" })).toHaveCount(0);

  await treasurer.goto(url);
  await expectAccessible(treasurer);
  await treasurer.getByRole("button", { name: "Aprobar la rendición" }).click();
  await expect(treasurer.getByText("Pagado y rendido. No queda nada por hacer.")).toBeVisible();
  await expect(treasurer.getByText("«Peaje sin ticket»")).toBeVisible();
  const file = await team.request.get(`/api/clubs/horizonte/expenses/${url.split("/").at(-1)}`);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect((await file.body()).length).toBeGreaterThan(1_000);
  await board.goto(budgetUrl);
  await expect(figure(board, "Disponible")).toContainText("120.000");
  if (process.env.SHOTS) {
    for (const [page, name, path] of [[treasurer, "gasto", url], [treasurer, "evento", eventUrl], [board, "presupuesto", budgetUrl], [board, "presupuestos", "/app/horizonte/expenses/budgets"], [board, "gastos", "/app/horizonte/expenses"]] as const) {
      await page.goto(path);
      await page.screenshot({ path: `${process.env.SHOTS}/d_${name}.png`, fullPage: true });
      await page.setViewportSize({ width: 360, height: 780 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} desborda`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${process.env.SHOTS}/m_${name}.png`, fullPage: true });
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    await (await import("node:fs/promises")).writeFile(`${process.env.SHOTS}/gasto.pdf`, await file.body());
  }
});
