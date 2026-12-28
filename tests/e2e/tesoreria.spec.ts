import { expect, test } from "@playwright/test";
import { seedFamily } from "./data";
import { login, unique } from "./helpers";

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const local = (date: string) => date.split("-").reverse().join("/");

test("gasto, extracto, cobro sin identificar, cierre y exportación, con caja propia", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const id = unique();
  const bank = `Banco ${id}`;
  const f = await seedFamily(id);
  const main = page.getByRole("main");
  await login(page, "tesoreria@horizonte.test");
  await page.goto("/app/horizonte/treasury");
  await page.getByText("Agregar una caja").click();
  await page.locator("#account-name").fill(bank);
  await page.locator("#account-kind").selectOption("bank");
  await page.getByLabel("Saldo inicial (opcional)").fill("100.000");
  await page.getByLabel("A la fecha").fill(day(-10));
  await page.locator("form", { has: page.locator("#account-name") }).getByRole("button", { name: "Agregar" }).click();
  await expect(page.getByRole("link", { name: bank })).toBeVisible();

  // Un gasto que deja la caja en negativo se avisa antes de registrar.
  const expense = async (amount: string) => {
    await page.goto("/app/horizonte/treasury/new/expense");
    await page.getByLabel("Importe").fill(amount);
    await page.getByLabel("Sale de").selectOption({ label: bank });
    await page.getByLabel("Concepto").selectOption({ label: "Mantenimiento" });
    await page.getByLabel("Fecha").fill(day(-4));
    await page.getByLabel("Detalle").fill("Arreglo del techo");
    await page.getByLabel(/Comprobante/).setInputFiles({ name: "factura.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") });
    await page.getByRole("button", { name: "Registrar gasto" }).click();
  };
  await expense("400.000");
  await expect(page.getByText("La caja quedaría en negativo.")).toBeVisible();
  await expense("30.000");
  await expect(main.getByText("Arreglo del techo")).toBeVisible();
  await expect(main.getByText("-$ 30.000")).toBeVisible();
  const file = await page.request.get((await page.getByRole("link", { name: "Descargar comprobante" }).getAttribute("href"))!);
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.goto("/app/horizonte/treasury");
  await page.getByRole("link", { name: bank }).click();
  await page.getByRole("link", { name: "Conciliar" }).click();
  const statement = `Banco Ficticio\nFecha;Descripción;Débito;Crédito;Referencia\n${local(day(-3))};Débito techo ${id};30.000,00;;\n${local(day(-3))};Transferencia ${id};;12.000,00;OP-${id}\n${local(day(-2))};Comisión ${id};250,50;;\n`;
  await page.getByLabel("Archivo").setInputFiles({ name: "extracto.csv", mimeType: "text/csv", buffer: Buffer.from(statement) });
  await page.getByRole("button", { name: "Subir extracto" }).click();
  await expect(page.getByText("Se cargaron 3 renglones.")).toBeVisible();
  await page.getByRole("button", { name: "Conciliar las coincidencias únicas" }).click();
  await expect(page.getByText("Se concilió 1 renglón.")).toBeVisible();
  const fee = page.getByRole("listitem").filter({ hasText: `Comisión ${id}` }).first();
  await fee.getByText("Registrar como gasto").click();
  await fee.getByRole("button", { name: "Registrar y conciliar" }).click();
  await expect(fee.getByText("Elegí el concepto.")).toBeVisible();
  await fee.getByLabel("Concepto").selectOption({ label: "Gastos bancarios" });
  await fee.getByRole("button", { name: "Registrar y conciliar" }).click();
  await expect(page.getByText("Por resolver: 1")).toBeVisible();
  const transfer = page.getByRole("listitem").filter({ hasText: `Transferencia ${id}` }).first();
  await transfer.getByText("Registrar como ingreso").click();
  await transfer.getByRole("button", { name: "Registrar y conciliar" }).click();
  await expect(page.getByText("Todo lo que muestra el extracto está conciliado.")).toBeVisible();

  await page.getByRole("link", { name: "Sin identificar" }).click();
  const loose = page.getByRole("listitem").filter({ hasText: `OP-${id}` });
  await loose.getByRole("link", { name: "Asignar a quien pagó" }).click();
  await loose.getByLabel("Buscá por nombre o documento").fill(`madre ${f.last}`);
  await loose.getByRole("button", { name: "Buscar" }).click();
  await loose.getByRole("radio").check();
  await loose.getByRole("button", { name: "Revisar" }).click();
  await loose.getByRole("button", { name: "Registrar el pago" }).click();
  await expect(loose).toHaveCount(0);
  await page.goto(`/app/horizonte/members/${f.madre}/account`);
  await expect(page.getByRole("link", { name: /Descargar recibo/ })).toBeVisible();

  // 100.000 - 30.000 + 12.000 - 250,50: identificar no volvió a sumar.
  await page.goto("/app/horizonte/treasury");
  await page.getByRole("link", { name: bank }).click();
  await page.waitForURL(/\/accounts\//);
  await expect(main.getByText("81.749,50").first()).toBeVisible();
  const accountUrl = page.url();
  await page.getByLabel("Cerrar hasta el").fill(day(-1));
  await page.getByLabel("Saldo del extracto").fill("81.700");
  await page.getByRole("button", { name: "Comparar" }).click();
  await expect(page.getByText("Hay diferencia con lo esperado: explicala acá.")).toBeVisible();
  await page.getByLabel("Observaciones").fill("Redondeo del banco");
  await page.getByRole("button", { name: "Comparar" }).click();
  await expect(page.getByText(/^Faltan \$\s49,50\.$/)).toBeVisible();
  await page.getByRole("button", { name: "Cerrar la caja" }).click();
  await expect(main.getByText("81.700").first()).toBeVisible();
  await expense("10");
  await expect(page.getByText("Esa caja ya está cerrada para esa fecha.")).toBeVisible();

  const csv = await page.request.get(`/api/clubs/horizonte/ledger?account=${accountUrl.split("/").pop()}`);
  expect((await page.request.get("/api/clubs/horizonte/ledger?account=cualquiera")).ok()).toBe(false);
  const rows = (await csv.text()).trim().split("\r\n").slice(1).map((r) => r.split(";"));
  const cents = (v: string | undefined) => Math.round(Number((v || "0").replace(",", ".")) * 100);
  expect(rows).toHaveLength(5);
  expect(rows.reduce((sum, r) => sum + cents(r[9]) - cents(r[10]), 0)).toBe(8_170_000);

  // Reabrir es de administración; comisión directiva mira y no opera.
  await expect(page.getByText("Reabrir")).toHaveCount(0);
  const admin = await (await browser.newContext()).newPage();
  await login(admin, "admin@horizonte.test");
  await admin.goto(accountUrl);
  await admin.getByText("Reabrir", { exact: true }).click();
  await admin.getByLabel("Motivo").fill("Se corrige el redondeo");
  await admin.getByRole("button", { name: "Reabrir cierre" }).click();
  await expect(admin.getByText("Reabierto")).toBeVisible();
  await expect(admin.getByRole("main").getByText("81.749,50").first()).toBeVisible();
  const board = await (await browser.newContext()).newPage();
  await login(board, "directiva@horizonte.test");
  await board.goto(accountUrl);
  await expect(board.getByRole("button", { name: "Comparar" })).toHaveCount(0);
  expect((await board.goto("/app/horizonte/treasury/new/expense"))!.status()).toBe(404);
});
