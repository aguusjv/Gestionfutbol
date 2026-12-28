import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, login, unique } from "./helpers";

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(Date.now() + offset * 86_400_000));
const phone = { viewport: { width: 360, height: 740 } };
const shot = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} desborda`).toBeLessThanOrEqual(0);
  await expectAccessible(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/e7_${name}.png`, fullPage: true });
};
const mailbox = "http://127.0.0.1:54324/api/v1";

test("T15 y caso C: la familia reserva, nadie más puede ocupar ese horario y los cambios se avisan", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const id = unique();
  const space = `Cancha ${id}`;
  const date = day(12);
  const [admin, family] = await Promise.all([["admin@horizonte.test", {}], ["acosta@familias.test", phone]].map(async ([user, options]) => {
    const page = await (await browser.newContext(options as object)).newPage();
    await login(page, user as string);
    return page;
  })) as [Page, Page];

  await admin.goto("/app/horizonte/spaces/new");
  await admin.getByLabel("Nombre").fill(space);
  await admin.getByLabel("Se puede reservar").check();
  await admin.getByLabel("Se ofrece en el portal").check();
  await admin.getByLabel("Precio del turno para socios").fill("10.000");
  await admin.getByLabel("Precio del turno para el resto").fill("15.000");
  await admin.getByLabel("Seña, en porcentaje").fill("50");
  await admin.getByRole("button", { name: "Guardar espacio" }).click();
  await expect(admin.getByText("Para alquilarlo, cargá el horario de al menos un día.")).toBeVisible();
  for (const d of ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]) {
    await admin.getByLabel(`${d}, abre`).fill("17:00");
    await admin.getByLabel(`${d}, cierra`).fill("00:00");
  }
  await admin.getByRole("button", { name: "Guardar espacio" }).click();
  await admin.waitForURL(/\/spaces$/);

  // La familia, con el teclado (T21).
  await family.goto(`/portal/horizonte/reservations/new?date=${date}`);
  const card = family.locator("section", { has: family.getByRole("heading", { name: space }) });
  await card.getByRole("radio", { name: "17:00" }).focus();
  await family.keyboard.press("ArrowRight");
  await expect(card.getByRole("radio", { name: "18:00" })).toBeChecked();
  await family.keyboard.press("Tab");
  await family.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Ver precio y condiciones" })).toBeFocused();
  await family.keyboard.press("Enter");
  await expect(card.getByText(/Precio de socio: \$\s?10\.000/)).toBeVisible();
  await expect(card.getByText(/seña de \$\s?5\.000/)).toBeVisible();
  await shot(family, "portal_condiciones");
  await card.getByRole("button", { name: "Reservar", exact: true }).click();
  await family.waitForURL(/\/reservations$/);
  const mine = family.locator("li", { hasText: space });
  await expect(mine.getByText("Esperando la seña")).toBeVisible();
  await shot(family, "portal_reservas");

  // Secretaría intenta el mismo horario: se explica y se propone otro.
  await admin.goto(`/app/horizonte/reservations/new?date=${date}`);
  await admin.getByLabel("Buscá por nombre o documento").fill("medina bruno");
  await admin.getByRole("button", { name: "Buscar" }).click();
  await admin.getByLabel(/Medina, Bruno/).check();
  await admin.getByLabel("Espacio").selectOption({ label: `${space}, turnos de 60 minutos` });
  await admin.getByLabel("Hora", { exact: true }).fill("18:00");
  await admin.getByRole("button", { name: "Ver precio y condiciones" }).click();
  await admin.getByRole("button", { name: "Reservar", exact: true }).click();
  await expect(admin.getByText(`${space} ya está ocupado en ese horario. Ese día tiene libre a las 17:00, 19:00, 20:00.`)).toBeVisible();
  await shot(admin, "conflicto");

  // Un entrenamiento tampoco entra.
  await admin.goto("/app/horizonte/sports");
  await admin.getByRole("link", { name: "Sub-15", exact: true }).click();
  await admin.waitForURL(/\/sports\/[0-9a-f-]{36}$/);
  await admin.goto(`${new URL(admin.url()).pathname}/schedule/training`);
  await admin.getByLabel("Fecha").fill(date);
  await admin.getByLabel("Hora").fill("17:30");
  await admin.getByLabel("Espacio del club").selectOption({ label: space });
  await admin.getByRole("button", { name: "Programar" }).click();
  await expect(admin.getByText(`${space} ya está ocupado en ese horario.`)).toBeVisible();

  await admin.goto(`/app/horizonte/calendar?date=${date}&view=day`);
  await expect(admin.locator("section", { has: admin.getByRole("heading", { name: space }) }).getByRole("link", { name: "Acosta, Carolina" })).toBeVisible();
  await shot(admin, "calendario_dia");
  await admin.getByRole("link", { name: "Acosta, Carolina" }).first().click();
  await admin.getByLabel("Motivo").first().fill("Paga en secretaría");
  await admin.getByRole("button", { name: "Confirmar reserva" }).click();
  await expect(admin.getByText("Confirmada")).toBeVisible();
  await admin.getByLabel("Hora").fill("21:00");
  await admin.getByRole("button", { name: "Reprogramar" }).click();
  await expect(admin.getByText("Reserva reprogramada.")).toBeVisible();
  await shot(admin, "reserva");

  // El aviso queda en la bandeja y sale al buzón de prueba, sin nombres ni importes.
  expect((await request.post("/api/jobs")).status()).toBe(404);
  await expect.poll(async () => {
    await request.post("/api/jobs", { headers: { authorization: `Bearer ${process.env.JOBS_SECRET}` } });
    const found = await (await request.get(`${mailbox}/search?query=${encodeURIComponent(`to:acosta@familias.test "${space}"`)}`)).json();
    return found.messages?.length ?? 0;
  }, { timeout: 20_000 }).toBe(2);
  const { messages } = await (await request.get(`${mailbox}/search?query=${encodeURIComponent(`to:acosta@familias.test "${space}"`)}`)).json();
  const text = (await (await request.get(`${mailbox}/message/${messages[0].ID}`)).json()).Text as string;
  expect(text).toContain("/portal/horizonte/reservations");
  expect(text).not.toMatch(/Carolina|\$/);

  await family.goto("/portal/horizonte/inbox");
  const notice = family.locator("li", { hasText: `Ahora es en ${space}` });
  await expect(notice.getByText("Nuevo")).toBeVisible();
  await shot(family, "portal_avisos");
  await notice.getByRole("button", { name: /Ver/ }).click();
  await family.waitForURL(/\/reservations$/);
  await expect(mine.getByText("21:00")).toBeVisible();
  await mine.getByText("Cancelar", { exact: true }).click();
  await mine.getByRole("button", { name: "Cancelar reserva" }).click();
  await expect(mine.getByText("Cancelada", { exact: true })).toBeVisible();
});

test("un comunicado se revisa antes de enviar, llega al grupo y se puede retirar", async ({ browser }) => {
  const title = `Aviso ${unique()}`;
  const [staff, family] = await Promise.all(["secretaria@horizonte.test", "acosta@familias.test"].map(async (user) => {
    const page = await (await browser.newContext(phone)).newPage();
    await login(page, user);
    return page;
  })) as [Page, Page];
  await staff.goto("/app/horizonte/announcements");
  await staff.getByLabel("Para").selectOption({ label: "Categoría: Fútbol Sub-13" });
  await staff.getByLabel("Título").fill(title);
  await staff.getByLabel("Mensaje").fill("Traer camiseta blanca.\nEmpieza a las 10.");
  await staff.getByRole("button", { name: "Revisar antes de enviar" }).click();
  await expect(staff.getByText("Para: Fútbol Sub-13")).toBeVisible();
  await expect(staff.getByText("Lo recibe 1 cuenta.")).toBeVisible();
  await shot(staff, "comunicado");
  await staff.getByRole("button", { name: "Enviar comunicado" }).click();
  await expect(staff.getByText("Enviado a 1 cuenta.")).toBeVisible();
  await family.goto("/portal/horizonte/inbox");
  await expect(family.getByText(title).first()).toBeVisible();
  const sent = staff.locator("li", { hasText: title });
  await sent.getByText("Retirar", { exact: true }).click();
  await sent.getByLabel("Motivo").fill("Fecha equivocada");
  await sent.getByRole("button", { name: "Retirar comunicado" }).click();
  await expect(sent.getByText("Retirado")).toBeVisible();
  await family.reload();
  await expect(family.getByText(title)).toHaveCount(0);
});
