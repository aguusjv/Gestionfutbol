import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import jsQR from "jsqr";
import { encode } from "uqr";
import { seedFamily } from "./data";
import { login, PASSWORD, unique } from "./helpers";

/** Un cuadro de video con el código, para que la cámara simulada del navegador lo lea. */
function qrVideo(text: string) {
  const { data, size } = encode(text, { border: 4 });
  const [w, h, cell] = [640, 480, Math.floor(440 / size)];
  const y = Buffer.alloc(w * h, 235);
  data.forEach((row, r) => row.forEach((dark, c) => {
    if (dark) for (let i = 0; i < cell; i++) y.fill(16, (20 + r * cell + i) * w + 100 + c * cell, (20 + r * cell + i) * w + 100 + (c + 1) * cell);
  }));
  const file = join(mkdtempSync(join(tmpdir(), "qr-")), "qr.y4m");
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F10:1 Ip A1:1 C420jpeg\nFRAME\n`), y, Buffer.alloc((w * h) / 2, 128)]));
  return file;
}

async function asUser(page: Page, email: string) {
  await page.context().clearCookies();
  await login(page, email);
}

test("P0: generar, cobrar en dos pagos, recibo y portería antes y después", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const id = unique();
  const f = await seedFamily(id);
  const account = `/app/horizonte/members/${f.uno}/account`;
  const card = page.getByRole("main");

  // El mes pasado: ya venció. Otra prueba puede haber generado parte, por eso no se controla el total.
  await login(page, "tesoreria@horizonte.test");
  await page.goto("/app/horizonte/billing/run");
  await page.getByLabel("Mes").selectOption({ index: 2 });
  await page.getByRole("button", { name: "Ver" }).click();
  await expect(page.getByText("Todavía no se generó nada.")).toBeVisible();
  await page.getByRole("button", { name: /^Generar \d/ }).click();
  await expect(page.getByText(/Listo: se gener/)).toBeVisible();
  await expect(page.getByText("Las cuotas de este mes ya están generadas.")).toBeVisible();

  await page.goto(account);
  await expect(card.getByText("28.800").first()).toBeVisible();
  await expect(card.getByText(/descuento por hermanos/).first()).toBeVisible();

  const gate = await (await browser.newContext()).newPage();
  await login(gate, "porteria@horizonte.test");
  await gate.getByRole("link", { name: "Ir a portería" }).click();
  const consult = async () => {
    await gate.goto("/app/horizonte/gate");
    await gate.getByLabel(/buscá por nombre/).fill(`uno ${f.last}`);
    await gate.getByRole("button", { name: "Buscar" }).click();
    await gate.getByRole("button", { name: new RegExp(`${f.last}, Uno`) }).click();
  };
  await consult();
  await expect(gate.getByText("No habilitado")).toBeVisible();
  await expect(gate.getByText("Tiene la cuenta pendiente. Derivar a secretaría.")).toBeVisible();
  expect(await gate.locator("main").innerText()).not.toMatch(/\$|28\.800/);

  const pay = async (amount: string) => {
    await page.getByLabel("Importe", { exact: true }).first().fill(amount);
    await page.getByLabel("Medio").selectOption("cash");
    await page.getByLabel("Entra en").selectOption({ label: "Caja" });
    await page.getByRole("button", { name: "Revisar el pago" }).click();
  };
  await pay("10.50");
  await expect(page.getByText("Escribilo como 10.000 o 10.000,50.")).toBeVisible();
  await pay("10.000");
  await expect(page.getByText("Así se va a imputar.")).toBeVisible();
  await page.getByRole("button", { name: "Registrar el pago" }).click();
  await expect(card.getByText(/Pago registrado. Recibo N.º \d+/)).toBeVisible();
  await expect(card.getByText("18.800").first()).toBeVisible();
  await page.reload();
  await expect(card.getByText("18.800").first()).toBeVisible();
  await pay("18.800");
  await page.getByRole("button", { name: "Registrar el pago" }).dblclick();
  await expect(page.getByText("No debe nada.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Descargar recibo/ })).toHaveCount(2);

  const receipt = await page.request.get((await page.getByRole("link", { name: /Descargar recibo/ }).first().getAttribute("href"))!);
  expect(receipt.headers()["content-type"]).toBe("application/pdf");
  expect((await receipt.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await consult();
  await expect(gate.getByText("Habilitado", { exact: true })).toBeVisible();
  await gate.getByRole("button", { name: "Registrar ingreso" }).click();
  await expect(gate.getByText("Ingreso registrado.")).toBeVisible();
  await expect(gate.getByRole("listitem").filter({ hasText: `${f.last}, Uno` }).getByText("Ingresó", { exact: true })).toBeVisible();

  // Revertir devuelve la deuda.
  await page.getByText("Revertir", { exact: true }).first().click();
  await page.getByLabel("Motivo").first().fill("Prueba de reversión");
  await page.getByRole("button", { name: "Revertir pago" }).first().click();
  await expect(card.getByText("18.800").first()).toBeVisible();
  await consult();
  await expect(gate.getByText("No habilitado")).toBeVisible();
});

test("el carnet se lee con la cámara de portería y se puede anular", async ({ baseURL }, info) => {
  const f = await seedFamily(unique());
  const channel = info.project.use.channel;
  const browser = await chromium.launch({ channel, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${qrVideo(f.token)}`] });
  try {
    const page = await (await browser.newContext({ baseURL })).newPage();
    await login(page, "porteria@horizonte.test");
    await page.goto("/app/horizonte/gate");
    await page.getByRole("button", { name: "Escanear carnet" }).click();
    await expect(page.getByText(`Uno ${f.last}`)).toBeVisible({ timeout: 15_000 });

    await asUser(page, "secretaria@horizonte.test");
    await page.goto(`/app/horizonte/members/${f.uno}/card`);
    const image = page.getByAltText("Código para mostrar en portería");
    const read = async () => {
      const pixels = await image.evaluate(async (img: HTMLImageElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 400;
        const context = canvas.getContext("2d")!;
        await img.decode();
        context.drawImage(img, 0, 0, 400, 400);
        return Array.from(context.getImageData(0, 0, 400, 400).data);
      });
      return jsQR(Uint8ClampedArray.from(pixels), 400, 400)?.data;
    };
    expect(await read()).toBe(f.token);
    await page.getByText("Anular y emitir otro").click();
    await page.getByRole("button", { name: "Emitir otro" }).click();
    await expect.poll(read).not.toBe(f.token);

    await asUser(page, "porteria@horizonte.test");
    await page.goto("/app/horizonte/gate");
    await page.getByRole("button", { name: "Escanear carnet" }).click();
    await expect(page.getByText("El código no es válido o fue anulado.")).toBeVisible({ timeout: 15_000 });
  } finally {
    await browser.close();
  }
});

test("la familia informa una transferencia y tesorería la confirma", async ({ page, browser }) => {
  const id = unique();
  const f = await seedFamily(id);
  await login(page, "secretaria@horizonte.test");
  await page.goto(`/app/horizonte/members/${f.madre}`);
  await page.getByLabel("Correo").fill(`madre-${id}@pruebas.test`);
  await page.getByRole("button", { name: "Crear enlace de invitación" }).click();
  const invite = await page.getByLabel(/Copiá el enlace/).inputValue();
  const portal = await (await browser.newContext()).newPage();
  await portal.goto(invite);
  await portal.getByLabel("Nombre y apellido").fill("Madre Cuotas");
  await portal.getByLabel("Creá una contraseña").fill(PASSWORD);
  await portal.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  // Recargar antes de que termine el alta la cancelaría.
  await portal.waitForURL(/\/portal\/horizonte$/);

  await asUser(page, "tesoreria@horizonte.test");
  await page.goto(`/app/horizonte/members/${f.madre}/account`);
  await page.getByText("Agregar un cargo").click();
  await page.getByLabel("Concepto").fill("Matrícula");
  await page.locator("#charge-amount").fill("5.000");
  await page.getByRole("button", { name: "Agregar cargo" }).click();
  // Exacto: el texto de ayuda del formulario también nombra la matrícula y ya estaba a la vista.
  await expect(page.getByText("Matrícula", { exact: true })).toBeVisible();

  await portal.reload();
  await portal.getByRole("link", { name: /Total a pagar/ }).click();
  await portal.getByText("Ya transferí").click();
  await portal.getByLabel("Importe").fill("5.000");
  await portal.getByRole("button", { name: "Enviar aviso" }).click();
  await expect(portal.getByText("Indicá el número de operación o subí el comprobante.")).toBeVisible();
  await portal.getByLabel("Número de operación").fill(`OP-${id}`);
  await portal.getByRole("button", { name: "Enviar aviso" }).click();
  await expect(portal.getByText("En revisión")).toBeVisible();

  await page.goto("/app/horizonte/billing");
  const row = page.getByRole("listitem").filter({ hasText: `OP-${id}` });
  await row.getByText("Confirmar", { exact: true }).click();
  await row.getByLabel("Entró en").selectOption({ label: "Banco" });
  await row.getByRole("button", { name: "Revisar el pago" }).click();
  await row.getByRole("button", { name: "Registrar el pago" }).click();
  await expect(row).toHaveCount(0);
  await portal.reload();
  await expect(portal.getByText("Confirmada")).toBeVisible();
  await expect(portal.getByRole("link", { name: /Descargar recibo/ })).toBeVisible();
});
