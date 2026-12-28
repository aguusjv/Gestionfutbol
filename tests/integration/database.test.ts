import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as identity from "@/modules/identity/service";
import { personSchema } from "@/modules/people/schema";
import * as people from "@/modules/people/service";
import { toDomainError } from "@/lib/errors";
import { admin, createClub } from "./fixtures";

/** Reglas que toda migración futura tiene que seguir cumpliendo. */
describe("postura de seguridad de la base", () => {
  it("todas las tablas tienen RLS", async () => {
    expect(await admin()`select relname from pg_class where relnamespace = 'app'::regnamespace and relkind in ('r','p') and not relrowsecurity`).toHaveLength(0);
  });

  it("ninguna función del esquema es ejecutable por PUBLIC ni por los roles de la API", async () => {
    expect(await admin()`select p.proname from pg_proc p where p.pronamespace = 'app'::regnamespace
      and has_function_privilege('anon', p.oid, 'execute')`).toHaveLength(0);
  });

  it("los roles de la API pública no usan el esquema", async () => {
    const [row] = await admin()`select has_schema_privilege('anon', 'app', 'usage') as anon, has_schema_privilege('authenticated', 'app', 'usage') as auth`;
    expect(row).toEqual({ anon: false, auth: false });
  });

  it("app_server no puede saltear RLS, ser dueño ni crear roles por defecto", async () => {
    const [role] = await admin()`select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = 'app_server'`;
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });
    expect(await admin()`select 1 from pg_class where relowner = 'app_server'::regrole`).toHaveLength(0);
    const [fn] = await admin()`select has_function_privilege('app_server', 'app.create_default_roles(uuid)', 'execute') as ok`;
    expect(fn!.ok).toBe(false);
  });

  it("las funciones SECURITY DEFINER fijan search_path", async () => {
    expect(await admin()`select proname from pg_proc where pronamespace = 'app'::regnamespace and prosecdef
      and not coalesce(proconfig::text like '%search_path=%', false)`).toHaveLength(0);
  });
});

describe("padrón", () => {
  it("rechaza el mismo documento aunque se cargue dos veces a la vez", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const input = personSchema.parse({ firstName: "Ana", lastName: "Paz", documentNumber: "40.111.222" });
    const results = await Promise.allSettled([1, 2, 3].map(() => people.createPerson(context, input)));
    const failures = results.filter((r) => r.status === "rejected");
    expect(failures).toHaveLength(2);
    for (const failure of failures) expect(toDomainError(failure.reason)?.code).toBe("duplicate_document");
  });

  it("busca sin importar tildes, orden ni mayúsculas, y trata los comodines como texto", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    await people.createPerson(context, personSchema.parse({ firstName: "Lucía", lastName: "Muñoz", documentNumber: "45111222" }));
    for (const q of ["lucia munoz", "MUÑOZ lucía", "45111", ""]) {
      expect((await people.listPeople(context, { q })).total, q).toBe(1);
    }
    for (const q of ["%", "_", "lucia perez"]) expect((await people.listPeople(context, { q })).total, q).toBe(0);
  });

  it("avisa posibles duplicados sin documento", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    await club.person("José", "Núñez");
    const input = personSchema.parse({ firstName: "jose", lastName: "nunez", birthDate: "2010-01-01" });
    expect(await people.findSimilar(context, input)).toHaveLength(1);
  });
});

describe("límite de intentos", () => {
  it("corta al superar el máximo, también en paralelo", async () => {
    const key = randomUUID();
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => identity.rateLimit("prueba", key, 5, 1)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
  });
});
