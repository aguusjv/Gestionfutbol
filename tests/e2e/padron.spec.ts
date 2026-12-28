import { expect, test } from "@playwright/test";
import { login, PASSWORD, unique } from "./helpers";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
/** Un documento que no se repita entre corridas ni proyectos. */
const dni = () => String(60_000_000 + Math.floor(Math.random() * 39_000_000));

test("T03: importar una planilla con vista previa y volver a subirla", async ({ page }) => {
  const id = unique();
  const [a, b] = [dni(), dni()];
  const csv = (last: string) => ({ name: `padron-${id}.csv`, mimeType: "text/csv", buffer: Buffer.from(
    `Apellido;Nombre;DNI;Nacimiento;Categoría\n${last};Ana;${a};14/05/1984;Activo\n${last};Beto;${b};1/2/2000;\n${last};Caro;12;;\n${last};Ana;${a};;\n`) });
  await login(page, "secretaria@horizonte.test");
  await page.goto("/app/horizonte/members");
  await page.getByRole("link", { name: "Importar planilla" }).click();
  await page.getByLabel("Planilla").setInputFiles(csv(`Imp${id}`));
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByLabel("Documento", { exact: true })).toHaveValue("2");
  await page.getByRole("button", { name: "Ver qué va a pasar" }).click();
  await expect(page.getByText("2 Se van a crear")).toBeVisible();
  await expect(page.getByText("1 Con errores")).toBeVisible();
  await expect(page.getByText("1 Repetidas en la planilla")).toBeVisible();
  await page.getByRole("button", { name: "Importar 2 personas" }).click();
  await expect(page.getByText("Se crearon 2 personas, 1 con su número de socio.")).toBeVisible();

  await page.goto("/app/horizonte/members/import");
  await page.getByLabel("Planilla").setInputFiles(csv(`Imp${id}`));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Ver qué va a pasar" }).click();
  await expect(page.getByText("2 Ya estaban")).toBeVisible();
  await expect(page.getByText("No hay filas nuevas para importar.")).toBeVisible();
});

test("socio, categoría con cupo, pedido desde el portal y documentación", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const id = unique();
  const category = `Cat ${id}`;
  await login(page, "secretaria@horizonte.test");

  // Persona nueva con portal propio.
  const create = async (first: string) => {
    await page.goto("/app/horizonte/members/new");
    await page.getByLabel("Nombre", { exact: true }).fill(first);
    await page.getByLabel("Apellido").fill(`Prueba${id}`);
    await page.getByLabel("Número").fill(dni());
    await page.getByRole("button", { name: "Crear persona" }).click();
    await expect(page.getByRole("heading", { name: `Prueba${id}, ${first}` })).toBeVisible();
    return page.url();
  };
  const first = await create("Uno");
  const second = await create("Dos");
  await page.getByLabel("Correo").fill(`dos-${id}@pruebas.test`);
  await page.getByRole("button", { name: "Crear enlace de invitación" }).click();
  const invite = await page.getByLabel(/Copiá el enlace/).inputValue();

  // Alta como socio, suspensión con motivo.
  await page.goto(`${first}/club`);
  await page.getByLabel("Categoría de socio").selectOption({ label: "Activo" });
  await page.getByRole("button", { name: "Dar de alta como socio" }).click();
  await expect(page.getByText(/N\.º \d+/).first()).toBeVisible();
  await page.getByText("Suspender", { exact: true }).first().click();
  await page.getByLabel("Motivo").first().fill("Viaje largo");
  await page.getByRole("button", { name: "Suspender" }).click();
  await expect(page.getByText("Socio: Suspendido")).toBeVisible();
  await expect(page.getByText("Viaje largo")).toBeVisible();

  // Grupo familiar.
  await page.getByRole("button", { name: "Crear grupo" }).click();
  await expect(page.getByRole("heading", { name: `Familia Prueba${id}` })).toBeVisible();
  await page.getByLabel("Buscá por nombre o documento").fill(`dos prueba${id}`);
  await page.getByRole("button", { name: "Buscar" }).click();
  await page.getByLabel(new RegExp(`Prueba${id}, Dos`)).check();
  await page.getByRole("button", { name: "Sumar al grupo" }).click();
  await expect(page.getByRole("link", { name: `Prueba${id}, Dos` })).toBeVisible();

  // Categoría de un solo lugar.
  await page.goto("/app/horizonte/sports/new");
  await page.getByLabel("Disciplina").selectOption({ label: "Vóley" });
  await page.getByLabel("Nombre", { exact: true }).fill(category);
  await page.getByLabel("Cupo (opcional)").fill("1");
  await page.getByLabel("Las familias pueden pedir lugar").check();
  await page.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.getByRole("heading", { name: `Vóley ${category}` })).toBeVisible();
  const categoryUrl = page.url();
  await page.getByLabel("Buscá por nombre o documento").fill(`uno prueba${id}`);
  await page.getByRole("button", { name: "Buscar" }).click();
  await page.getByLabel(new RegExp(`Prueba${id}, Uno`)).check();
  await page.getByRole("button", { name: "Inscribir" }).click();
  await expect(page.getByText("1 de 1 lugares ocupados")).toBeVisible();

  // La persona pide lugar y sube su apto desde el portal.
  const portal = await (await browser.newContext()).newPage();
  await portal.goto(invite);
  await portal.getByLabel("Nombre y apellido").fill("Dos Prueba");
  await portal.getByLabel("Creá una contraseña").fill(PASSWORD);
  await portal.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  await portal.getByRole("link", { name: /Dos Prueba/ }).click();
  const option = portal.getByLabel("Pedir lugar en").locator("option", { hasText: category });
  await expect(option).toContainText("completa");
  await portal.getByLabel("Pedir lugar en").selectOption((await option.getAttribute("value"))!);
  await portal.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(portal.getByText("Solicitada")).toBeVisible();
  await portal.getByText("Subir documentación", { exact: true }).click();
  await portal.getByLabel("Documentación", { exact: true }).selectOption({ label: "Apto médico (con vencimiento)" });
  await portal.getByLabel("Archivo").setInputFiles({ name: "apto.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html>no es un pdf</html>") });
  await portal.getByLabel("Vence el").fill("2030-12-31");
  await portal.getByRole("button", { name: "Cargar documentación" }).click();
  await expect(portal.getByText("Subí un PDF, JPG o PNG.")).toBeVisible();
  await portal.getByLabel("Archivo").setInputFiles({ name: "apto.pdf", mimeType: "application/pdf", buffer: PDF });
  await portal.getByRole("button", { name: "Cargar documentación" }).click();
  await expect(portal.getByText("A revisar", { exact: true })).toBeVisible();
  const href = (await portal.getByRole("link", { name: "Descargar" }).getAttribute("href"))!;
  const file = await portal.request.get(href);
  expect(file.headers()["content-disposition"]).toContain("attachment");
  expect((await file.body()).equals(PDF)).toBe(true);

  // Otra familia no llega al archivo ni cambiando la dirección.
  const other = await (await browser.newContext()).newPage();
  await login(other, "acosta@familias.test");
  expect((await other.request.get(href)).status()).toBe(404);

  // Secretaría: no puede aceptar sin lugar; pasa a espera, libera y acepta.
  await page.goto(categoryUrl);
  await page.getByRole("button", { name: /^Aceptar/ }).click();
  await expect(page.getByText(/no (hay|quedan) lugar/i)).toBeVisible();
  await page.getByRole("button", { name: /^Pasar a lista de espera/ }).click();
  await expect(page.getByRole("heading", { name: "Lista de espera (1)" })).toBeVisible();
  await page.getByText("Finalizar", { exact: true }).click();
  await page.getByLabel("Motivo", { exact: true }).last().fill("Dejó de venir");
  await page.getByRole("button", { name: "Confirmar" }).last().click();
  await expect(page.getByText("0 de 1 lugares ocupados")).toBeVisible();
  await page.getByRole("button", { name: /^Dar el lugar/ }).click();
  await expect(page.getByRole("heading", { name: "Inscriptos (1)" })).toBeVisible();

  await page.goto("/app/horizonte/documents");
  await page.getByRole("link", { name: `Prueba${id}, Dos: Apto médico` }).click();
  await page.getByRole("button", { name: /^Aprobar/ }).click();
  await expect(page.getByText("Vigente")).toBeVisible();
  await portal.reload();
  await expect(portal.getByText("Activa", { exact: true })).toBeVisible();
  await expect(portal.getByText("Vigente")).toBeVisible();
  expect(second).toContain("/members/");
});

test("un entrenador ve sólo su disciplina, sin fichas ni contactos", async ({ page }) => {
  await login(page, "entrenador@horizonte.test");
  await page.getByRole("link", { name: "Ver categorías e inscriptos" }).click();
  await expect(page.getByRole("heading", { name: /Fútbol/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Vóley/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Sub-13" }).click();
  await expect(page.getByText("Acosta, Mateo")).toBeVisible();
  await expect(page.getByRole("link", { name: "Acosta, Mateo" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Buscar" })).toHaveCount(0);
  for (const path of ["members", "families", "documents", "sports/new", "members/import"]) {
    expect((await page.goto(`/app/horizonte/${path}`))!.status(), path).toBe(404);
  }
});
