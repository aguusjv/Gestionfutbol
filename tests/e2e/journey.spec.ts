import { expect, test } from "@playwright/test";
import { enroll, login, PASSWORD, unique } from "./helpers";

test("alta de un club: operador, administradora, padrón, tutora y revocación", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const id = unique();
  const slug = `club-${id}`;
  const main = page.getByRole("main");

  await login(page, "operador@plataforma.test");
  await page.getByLabel("Nombre", { exact: true }).fill(`Club Prueba ${id}`);
  await page.getByLabel("Dirección web").fill(slug);
  await page.getByLabel("Correo de quien administra").fill(`admin-${id}@pruebas.test`);
  await page.getByLabel("Plan", { exact: true }).selectOption({ label: "Esencial (ejemplo)" });
  await page.getByRole("button", { name: "Crear club" }).click();
  const adminLink = await page.getByLabel(/Copiá el enlace/).inputValue();
  expect(adminLink.startsWith(`${baseURL}/invite/`)).toBe(true);

  // La administradora crea su cuenta desde el enlace.
  await page.context().clearCookies();
  await page.goto(adminLink);
  await page.getByLabel("Nombre y apellido").fill("Irene Prueba");
  await page.getByLabel("Creá una contraseña").fill("corta");
  await page.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  await expect(page.getByText("Usá al menos 10 caracteres.")).toBeVisible();
  await expect(page.getByLabel("Creá una contraseña")).toBeFocused();
  await page.getByLabel("Creá una contraseña").fill(PASSWORD);
  await page.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  // Administrar exige segundo factor antes de ver nada.
  await enroll(page);
  await expect(page).toHaveURL(new RegExp(`/app/${slug}/dashboard`));
  await expect(page.getByText("Puesta en marcha: faltan 7 pasos")).toBeVisible();

  // La guía: se cargan los pasos desde ahí, se deja uno y se retoma donde quedó.
  const step = (title: string) => expect(main.getByRole("heading", { name: title, level: 2 })).toBeVisible();
  await page.getByRole("link", { name: "Empezar" }).click();
  await step("Datos del club");
  await page.getByLabel("Correo de contacto").fill(`club-${id}@pruebas.test`);
  await main.getByRole("button", { name: "Guardar cambios" }).click();
  await main.getByRole("link", { name: "Siguiente" }).click();
  await step("Sedes");
  await page.getByLabel("Nombre de la sede").fill("Central");
  await page.getByRole("button", { name: "Agregar sede" }).click();
  await main.getByRole("link", { name: "Siguiente" }).click();
  await step("Disciplinas");
  await page.getByLabel("Fútbol", { exact: true }).check();
  await page.getByLabel("Vóley", { exact: true }).check();
  await page.getByLabel("Otra (opcional)").fill("Bochas");
  await page.getByRole("button", { name: "Agregar disciplinas" }).click();
  await expect(page.getByText("Se agregaron 3 disciplinas.")).toBeVisible();
  await main.getByRole("link", { name: "Siguiente" }).click();
  await step("Temporada");
  await page.goto(`/app/${slug}/dashboard`);
  await expect(page.getByText("Puesta en marcha: faltan 4 pasos")).toBeVisible();
  await page.getByRole("link", { name: "Seguir donde quedó" }).click();
  await step("Temporada");
  await page.getByRole("button", { name: "Agregar temporada" }).click();
  await main.getByRole("link", { name: "Siguiente" }).click();
  await step("Tarifas");
  await page.getByLabel("A quién se cobra").selectOption({ label: "Socios Activo" });
  await page.getByLabel("Nombre", { exact: true }).fill("Cuota social");
  await page.getByLabel("Importe por mes").fill("12.500");
  await page.getByRole("button", { name: "Crear tarifa" }).click();
  await expect(main.getByText("12.500")).toBeVisible();

  // El plan elegido no incluye portería ni espacios, y admite una sede.
  expect((await page.goto(`/app/${slug}/settings/access`))!.status()).toBe(404);
  expect((await page.goto(`/app/${slug}/spaces`))!.status()).toBe(404);
  await page.goto(`/app/${slug}/settings/plan`);
  await expect(main.getByText("Esencial (ejemplo)")).toBeVisible();
  await page.goto(`/app/${slug}/setup?step=branch`);
  await page.getByLabel("Nombre de la sede").fill("Anexo");
  await page.getByRole("button", { name: "Agregar sede" }).click();
  await expect(page.getByText(/plan/i).last()).toBeVisible();
  await expect(main.getByRole("listitem").filter({ hasText: "Anexo" })).toHaveCount(0);

  // Dos fichas, con aviso de duplicado y rechazo de documento repetido.
  const create = async (first: string, dni: string) => {
    await page.goto(`/app/${slug}/members/new`);
    await page.getByLabel("Nombre", { exact: true }).fill(first);
    await page.getByLabel("Apellido").fill("Quiroga");
    await page.getByLabel("Número").fill(dni);
    await page.getByRole("button", { name: "Crear persona" }).click();
  };
  await create("Teo", "55.111.222");
  await expect(page.getByRole("heading", { name: "Quiroga, Teo" })).toBeVisible();
  await create("Teo", "55111222");
  await expect(page.getByText("Ya hay personas con ese nombre")).toBeVisible();
  await page.getByRole("button", { name: "Es otra persona, crear ficha" }).click();
  await expect(page.locator("#documentNumber-error")).toHaveText("Ya hay una persona con ese documento en el club.");
  await create("Paula", "31222333");
  await expect(page.getByRole("heading", { name: "Quiroga, Paula" })).toBeVisible();
  const personUrl = page.url();

  // Vínculo sin verificar: todavía no da acceso.
  await page.getByText("Agregar un vínculo").click();
  await page.getByLabel("Alguien que tiene a cargo").check();
  await page.getByLabel("Buscá por nombre o documento").fill("teo");
  await page.getByLabel("Buscá por nombre o documento").press("Enter");
  await page.getByLabel(/Quiroga, Teo/).check();
  await page.getByLabel("Vínculo", { exact: true }).selectOption("madre");
  await page.getByRole("button", { name: "Agregar vínculo" }).click();
  await expect(page.getByText("Sin verificar", { exact: true })).toBeVisible();

  await page.getByLabel("Correo").fill(`paula-${id}@pruebas.test`);
  await page.getByRole("button", { name: "Crear enlace de invitación" }).click();
  const portalLink = await page.getByLabel(/Copiá el enlace/).inputValue();

  const family = await (await browser.newContext()).newPage();
  await family.goto(portalLink);
  await family.getByLabel("Nombre y apellido").fill("Paula Quiroga");
  await family.getByLabel("Creá una contraseña").fill(PASSWORD);
  await family.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  await expect(family.getByRole("heading", { name: "Hola, Paula" })).toBeVisible();
  await expect(family.getByText("No tenés personas a cargo con vínculo verificado")).toBeVisible();

  // Verificar habilita; revocar corta en el pedido siguiente.
  await page.goto(personUrl);
  await page.getByText("Verificar", { exact: true }).click();
  await page.getByRole("button", { name: "Vi la documentación" }).click();
  await expect(page.getByText("Vigente", { exact: true })).toBeVisible();
  await family.reload();
  await family.getByRole("link", { name: /Teo Quiroga/ }).click();
  await expect(family.getByText("DNI 55111222")).toBeVisible();

  await page.getByText("Revocar vínculo", { exact: true }).click();
  await page.getByRole("button", { name: "Revocar", exact: true }).click();
  await expect(page.getByText("Indicá el motivo.").first()).toBeVisible();
  await page.getByLabel("Motivo").fill("Cambio de tenencia");
  await page.getByRole("button", { name: "Revocar", exact: true }).click();
  await expect(page.getByText("Revocada", { exact: true })).toBeVisible();
  expect((await family.reload())!.status()).toBe(404);

  // Un enlace usado no vuelve a servir.
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(portalLink);
  await expect(stranger.getByText("Esta invitación ya se usó")).toBeVisible();
});

test("recuperar la contraseña por correo", async ({ page, browser, request }) => {
  const id = unique();
  // Cuenta propia de la prueba, invitada por el administrador del Parque.
  await login(page, "admin@parque.test");
  await page.goto("/app/parque/settings/users");
  await page.getByLabel("Correo").fill(`olvido-${id}@pruebas.test`);
  await page.getByLabel("Rol", { exact: true }).selectOption({ label: "Portería" });
  await page.getByRole("button", { name: "Crear invitación" }).click();
  const link = await page.getByLabel(/Copiá el enlace/).inputValue();
  const old = await (await browser.newContext()).newPage();
  await old.goto(link);
  await old.getByLabel("Nombre y apellido").fill("Olvidadiza Prueba");
  await old.getByLabel("Creá una contraseña").fill(PASSWORD);
  await old.getByRole("button", { name: "Crear cuenta y entrar" }).click();
  await expect(old).toHaveURL(/\/app\/parque\/dashboard/);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/recover");
  await visitor.getByLabel("Correo").fill(`olvido-${id}@pruebas.test`);
  await visitor.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(visitor.getByText("Si ese correo tiene una cuenta")).toBeVisible();

  let url = "";
  await expect.poll(async () => {
    const found = await (await request.get(`http://127.0.0.1:54324/api/v1/search?query=to:olvido-${id}@pruebas.test`)).json();
    if (!found.messages?.length) return false;
    const message = await (await request.get(`http://127.0.0.1:54324/api/v1/message/${found.messages[0].ID}`)).json();
    url = /href="([^"]+)"/.exec(message.HTML)![1]!.replaceAll("&amp;", "&");
    return true;
  }).toBe(true);
  await visitor.goto(url);
  await visitor.getByLabel("Contraseña nueva").fill(`nueva-${PASSWORD}`);
  await visitor.getByRole("button", { name: "Guardar y entrar" }).click();
  await expect(visitor).toHaveURL(/\/app\/parque\/dashboard/);

  const fresh = await (await browser.newContext()).newPage();
  await login(fresh, `olvido-${id}@pruebas.test`, `nueva-${PASSWORD}`);
  await expect(fresh).toHaveURL(/\/app\/parque\/dashboard/);
  await fresh.goto(url);
  await fresh.getByLabel("Contraseña nueva").fill("otra-clave-larga");
  await fresh.getByRole("button", { name: "Guardar y entrar" }).click();
  await expect(fresh.getByText("El enlace venció o ya se usó")).toBeVisible();
});
