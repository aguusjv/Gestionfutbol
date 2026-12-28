import { beforeAll, describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { assignRole, inviteStaff, revokeUser } from "@/modules/identity/service";
import * as documents from "@/modules/documents/service";
import * as imports from "@/modules/imports/service";
import * as members from "@/modules/members/service";
import * as sports from "@/modules/sports/service";
import * as people from "@/modules/people/service";
import * as tenants from "@/modules/tenants/service";
import { personSchema } from "@/modules/people/schema";
import { admin, createClub } from "./fixtures";

type TestClub = Awaited<ReturnType<typeof createClub>>;
type Member = Awaited<ReturnType<TestClub["member"]>>;
const input = personSchema.parse({ firstName: "Nueva", lastName: "Persona" });

describe("T01 · aislamiento entre clubes", () => {
  let a: TestClub, b: TestClub, adminA: Member, adminB: Member, personB: string;

  beforeAll(async () => {
    [a, b] = await Promise.all([createClub(), createClub()]);
    [adminA, adminB] = await Promise.all([a.member("admin"), b.member("admin")]);
    personB = await b.person("Reservada", "DelClubB");
    await tenants.addSport(adminB.context, { name: "Hockey" });
    const category = await b.category();
    const typeId = await b.typeId("membership_types", "Activo");
    await members.createMembership(adminB.context, { personId: personB, typeId, startsOn: "2026-01-01", memberNumber: null });
    await members.createFamily(adminB.context, { name: "Reservada", personId: personB });
    await sports.enroll(adminB.context, { personId: personB, categoryId: category.id, startsOn: "2026-01-01", exceptionReason: null });
    const documentTypeId = await b.typeId("document_types", "Documento de identidad");
    await documents.uploadDocument(adminB.context, { personId: personB, typeId: documentTypeId, issuedOn: null, expiresOn: null }, null);
    await imports.startImport(adminB.context, "b.csv", new TextEncoder().encode("Apellido;Nombre\nReservada;Fila"));
  });

  it("el administrador de A no lee ni modifica una persona de B por ID", async () => {
    await expect(people.getPerson(adminA.context, personB)).rejects.toMatchObject({ code: "not_found" });
    await expect(people.updatePerson(adminA.context, personB, input)).rejects.toMatchObject({ code: "not_found" });
    await expect(people.setPersonStatus(adminA.context, personB, "inactive")).rejects.toMatchObject({ code: "not_found" });
  });

  it("declarar el club B en el contexto no alcanza sin pertenencia", async () => {
    const forged = { userId: adminA.id, tenantId: b.id };
    await expect(people.listPeople(forged, {})).rejects.toMatchObject({ code: "forbidden" });
    await expect(people.exportPeople(forged, {})).rejects.toMatchObject({ code: "forbidden" });
    await expect(people.createPerson(forged, input)).rejects.toMatchObject({ code: "forbidden" });
    await expect(tenants.listAudit(forged, 1)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("ninguna tabla con tenant_id devuelve filas de un club ajeno, ni sin contexto", async () => {
    const tables = await admin()<{ name: string }[]>`
      select c.table_name as name from information_schema.columns c
      where c.table_schema = 'app' and c.column_name = 'tenant_id'`;
    expect(tables.length).toBeGreaterThan(10);
    const contexts = [adminA.context, { userId: adminA.id, tenantId: b.id }, { userId: null, tenantId: b.id }, { userId: null, tenantId: null }];
    for (const context of contexts) {
      for (const { name } of tables) {
        // Sin permiso sobre la tabla también es correcto: no se ve nada.
        const [row] = await withContext(context, (tx) =>
          tx<{ n: number }[]>`select count(id_)::int as n from (select tenant_id as id_ from ${tx(`app.${name}`)}) x where id_ = ${b.id}`)
          .catch((e: { code?: string }) => { if (e.code === "42501") return [{ n: 0 }]; throw e; });
        expect(row!.n, `${name} filtró filas`).toBe(0);
      }
    }
  });

  it("las claves foráneas compuestas impiden mezclar clubes", async () => {
    const [sportB] = await tenants.listSports(adminB.context);
    const roleB = await b.roleId("coach");
    const roleA = await a.roleId("coach");
    const target = await a.member("coach");
    await expect(assignRole(adminA.context, { userId: target.id, roleId: roleB, sportId: null, branchId: null })).rejects.toMatchObject({ code: "23503" });
    await expect(assignRole(adminA.context, { userId: target.id, roleId: roleA, sportId: sportB!.id, branchId: null })).rejects.toMatchObject({ code: "23503" });
    await expect(inviteStaff(adminA.context, { email: "x@pruebas.test", roleId: roleB, sportId: null, branchId: null })).rejects.toMatchObject({ code: "23503" });
    const personA = await a.person();
    const categoryA = await a.category();
    await expect(sports.enroll(adminA.context, { personId: personB, categoryId: categoryA.id, startsOn: "2026-01-01", exceptionReason: null })).rejects.toThrow();
    await expect(members.createFamily(adminA.context, { name: "Mixta", personId: personB })).rejects.toMatchObject({ code: "23503" });
    await expect(people.addGuardianship(adminA.context, { guardianId: personA, dependentId: personB, relationship: "padre", startsOn: "2026-01-01", endsOn: null, verified: true }))
      .rejects.toMatchObject({ code: "23503" });
  });

  it("no se puede revocar a un usuario de otro club", async () => {
    await expect(revokeUser(adminA.context, adminB.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("un club suspendido corta el acceso de todos en el acto", async () => {
    const c = await createClub();
    const user = await c.member("admin");
    await expect(people.listPeople(user.context, {})).resolves.toMatchObject({ total: 0 });
    await admin()`update app.tenants set status = 'suspended' where id = ${c.id}`;
    await expect(people.listPeople(user.context, {})).rejects.toMatchObject({ code: "forbidden" });
    const clubs = await withContext({ userId: user.id, tenantId: null }, (tx) => tx`select * from app.my_clubs()`);
    expect(clubs).toHaveLength(0);
  });

  it("el contexto no se filtra entre transacciones de una misma conexión", async () => {
    await Promise.all(Array.from({ length: 30 }, async (_, i) => {
      const member = i % 2 ? adminA : adminB;
      const settings = await tenants.getSettings(member.context);
      expect(settings.slug).toBe(i % 2 ? a.slug : b.slug);
    }));
    const [row] = await withContext({ userId: null, tenantId: null }, (tx) => tx`select app.uid() as uid, app.tid() as tid`);
    expect(row).toEqual({ uid: null, tid: null });
  });
});
