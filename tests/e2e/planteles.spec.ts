import { expect, test, type Page } from "@playwright/test";
import { seedFamily } from "./data";
import { expectAccessible, login, unique } from "./helpers";

const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(Date.now() + offset * 86_400_000));
const phone = { viewport: { width: 360, height: 740 } };
const shot = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} desborda`).toBeLessThanOrEqual(0);
  await expectAccessible(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/e6_${name}.png`, fullPage: true });
};

test("quien entrena arma la semana, pasa lista, convoca y carga el resultado desde el celular", async ({ browser }) => {
  test.setTimeout(150_000);
  const id = unique();
  const f = await seedFamily(id);
  const [admin, coach] = await Promise.all([["admin", {}], ["entrenador", phone]].map(async ([user, options]) => {
    const page = await (await browser.newContext(options as object)).newPage();
    await login(page, `${user as string}@horizonte.test`);
    return page;
  })) as [Page, Page];

  // T16: ve la categoría de su disciplina, pero no la organiza hasta que se la asignan.
  await coach.goto("/app/horizonte/sports");
  await coach.getByRole("link", { name: `${id} Fútbol` }).click();
  await coach.waitForURL(/\/sports\/[0-9a-f-]{36}$/);
  const team = new URL(coach.url()).pathname;
  await coach.goto(`${team}/schedule`);
  await expect(coach.getByText("No hay nada programado.")).toBeVisible();
  await expect(coach.getByRole("link", { name: "Programar entrenamientos" })).toHaveCount(0);
  for (const path of ["schedule/training", "schedule/match", "edit"]) expect((await coach.goto(`${team}/${path}`))!.status(), path).toBe(404);

  await admin.goto(`${team}/edit`);
  await admin.getByLabel("Documento para jugar (opcional)").selectOption({ label: "Apto médico" });
  await admin.getByRole("button", { name: "Guardar cambios" }).click();
  await admin.waitForURL((url) => url.pathname === team);
  await admin.goto(`${team}/squad`);
  await admin.getByLabel("Poner a cargo a").selectOption({ label: "Darío Luna" });
  await admin.getByRole("button", { name: "Agregar" }).click();
  await expect(admin.getByRole("button", { name: "Quitar a Darío Luna" })).toBeVisible();
  const csv = await admin.request.get(`/api/clubs/horizonte/squads/${team.split("/").at(-1)}`);
  expect(await csv.text()).toContain(f.last);
  expect((await coach.request.get(`/api/clubs/horizonte/squads/${team.split("/").at(-1)}`)).status()).toBe(403);

  await coach.goto(`${team}/squad`);
  await coach.getByText("Editar ficha deportiva").click();
  await coach.getByLabel("Camiseta").fill("7");
  await coach.getByLabel("Posición", { exact: true }).fill("Delantera");
  await coach.getByRole("button", { name: "Guardar" }).click();
  await expect(coach.getByText("Guardado.")).toBeVisible();
  await expect(coach.getByText("Requiere revisión")).toBeVisible();

  // Una serie semanal, y un entrenamiento de hoy.
  await coach.goto(`${team}/schedule/training`);
  await coach.getByLabel("Fecha").fill("2027-03-01");
  await coach.getByLabel("Hora").fill("18:30");
  await coach.getByLabel("Martes").check();
  await coach.getByLabel("Jueves").check();
  await coach.getByLabel("Repetir hasta el (opcional)").fill("2027-03-12");
  await coach.getByRole("button", { name: "Programar" }).click();
  await expect(coach.getByRole("link", { name: "Entrenamiento", exact: true })).toHaveCount(4);
  await coach.getByRole("link", { name: "Programar entrenamientos" }).click();
  await coach.getByLabel("Hora").fill("00:10");
  await coach.getByLabel("Duración en minutos").fill("10");
  await coach.getByRole("button", { name: "Programar" }).click();
  await coach.waitForURL(/\/schedule$/);
  await coach.locator("li", { hasText: "00:10" }).getByRole("link").click();
  await expect(coach.getByText("1 sin marcar")).toBeVisible();
  await coach.getByRole("button", { name: "Marcar presentes a los que faltan" }).click();
  await expect(coach.getByText("1 presentes")).toBeVisible();
  await coach.getByRole("button", { name: "Guardar asistencia" }).click();
  await expect(coach.getByText("Asistencia guardada.")).toBeVisible();
  await coach.reload();
  await expect(coach.getByRole("radio", { name: "Presente" })).toBeChecked();
  await shot(coach, "asistencia");

  // Partido de ayer: falta el apto, se avisa y se decide.
  await coach.goto(`${team}/schedule/match`);
  await coach.getByLabel("Rival").fill(`Rival ${id}`);
  await coach.getByLabel("Fecha").fill(day(-1));
  await coach.getByLabel("Hora").fill("11:00");
  await coach.getByRole("button", { name: "Programar" }).click();
  await expect(coach.getByRole("heading", { name: `Partido con Rival ${id}` })).toBeVisible();
  const match = coach.url();
  await coach.getByRole("combobox", { name: new RegExp(f.last) }).selectOption({ label: "Titular" });
  await coach.getByRole("button", { name: "Guardar convocatoria" }).click();
  await expect(coach.getByText(/Requieren revisión/)).toBeVisible();
  await shot(coach, "convocatoria");
  await coach.getByRole("button", { name: "Convocar igual" }).click();
  await expect(coach.getByText("1 persona convocada.")).toBeVisible();
  await coach.getByLabel("Nosotros").fill("1");
  await coach.getByLabel(`Rival ${id}`).fill("1");
  await coach.getByText("Cargar datos de cada jugador (opcional)").click();
  await coach.getByLabel("Tantos").fill("2");
  await coach.getByRole("button", { name: "Guardar resultado" }).click();
  await expect(coach.getByText("Los tantos cargados por jugador superan el resultado.")).toBeVisible();
  await coach.getByLabel("Tantos").fill("1");
  await coach.getByRole("button", { name: "Guardar resultado" }).click();
  await expect(coach.getByText("1 a 1")).toBeVisible();
  await expect(coach.getByRole("heading", { name: "Corregir el resultado" })).toBeVisible();
  await coach.goto(`${team}/squad`);
  await expect(coach.getByText(/Fue a 1 de 1 entrenamientos.*1 partido, 1 tanto/)).toBeVisible();
  await shot(coach, "plantel");

  // Suspender el resto de la serie.
  await coach.goto(`${team}/schedule`);
  await coach.locator("li", { hasText: "18:30" }).nth(1).getByRole("link").click();
  await coach.getByText("Suspender este y los que siguen").click();
  await coach.locator("details[open]").getByLabel("Motivo").fill("Obras en la cancha");
  await coach.getByRole("button", { name: "Suspender todos" }).click();
  await expect(coach.getByText("Obras en la cancha")).toBeVisible();
  await coach.goto(`${team}/schedule`);
  await expect(coach.getByText("Suspendido")).toHaveCount(3);
  await shot(coach, "agenda-categoria");

  // Quien deja de estar a cargo lee, pero no toca.
  await admin.goto(`${team}/squad`);
  await admin.getByRole("button", { name: "Quitar a Darío Luna" }).click();
  await expect(admin.getByText("Nadie todavía.")).toBeVisible();
  await coach.goto(match);
  await expect(coach.getByText("1 a 1")).toBeVisible();
  await expect(coach.getByRole("button", { name: /Guardar/ })).toHaveCount(0);
});

test("la familia ve lo que viene y si convocaron a su hijo", async ({ browser }) => {
  const [coach, family] = await Promise.all(["entrenador@horizonte.test", "acosta@familias.test"].map(async (user) => {
    const page = await (await browser.newContext(phone)).newPage();
    await login(page, user);
    return page;
  })) as [Page, Page];
  await expect(family.getByRole("heading", { name: "Lo que viene" })).toBeVisible();
  await expect(family.getByText("Mateo: Partido con Deportivo Ficticio")).toBeVisible();
  await coach.goto("/app/horizonte/activities");
  await coach.getByRole("link", { name: "Partido con Deportivo Ficticio" }).click();
  await coach.getByRole("combobox", { name: /Acosta, Mateo/ }).selectOption({ label: "Titular" });
  await coach.getByRole("button", { name: "Guardar convocatoria" }).click();
  await expect(coach.getByText(/personas? convocada/)).toBeVisible();
  await coach.getByRole("link", { name: "Editar" }).click();
  await coach.getByLabel("Otro lugar (opcional)").fill("Cancha 3");
  await coach.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(coach.getByText("Ya elegiste un espacio del club.")).toBeVisible();
  await coach.getByLabel("Espacio del club").selectOption({ label: "Otro lugar" });
  await coach.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(coach.getByText(/Cancha 3/)).toBeVisible();
  await family.reload();
  const row = family.getByRole("listitem").filter({ hasText: "Deportivo Ficticio" });
  await expect(row.getByText("Titular")).toBeVisible();
  await expect(row.getByText("Cambió")).toBeVisible();
  await expect(row.getByText(/Cancha 3/)).toBeVisible();
  await shot(family, "portal");
  await family.getByRole("link", { name: /Mateo Acosta/ }).click();
  await expect(family.getByRole("heading", { name: "Agenda" })).toBeVisible();
  await shot(family, "portal-ficha");
});
