import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import * as identity from "@/modules/identity/service";
import { personSchema } from "@/modules/people/schema";
import * as people from "@/modules/people/service";
import * as tenants from "@/modules/tenants/service";
import { admin, createClub, type RoleKey } from "./fixtures";

const input = personSchema.parse({ firstName: "Nueva", lastName: "Persona" });
const attempt = async (run: Promise<unknown>) => run.then(() => true, (e: { code?: string }) => {
  if (e.code !== "forbidden") throw e;
  return false;
});

describe("permisos por rol", () => {
  //                              ver    crear  exportar usuarios auditoría sedes
  it.each<[RoleKey, boolean, boolean, boolean, boolean, boolean, boolean]>([
    ["admin", true, true, true, true, true, true],
    ["secretary", true, true, true, false, false, false],
    ["treasurer", true, false, false, false, false, false],
    ["board", true, false, false, true, true, false],
    ["auditor", true, false, true, false, true, false],
    ["coach", false, false, false, false, false, false],
    ["gatekeeper", false, false, false, false, false, false],
  ])("%s", async (role, read, write, exportAll, users, audit, settings) => {
    const club = await createClub();
    const { context } = await club.member(role);
    expect({
      read: await attempt(people.listPeople(context, {})),
      write: await attempt(people.createPerson(context, input)),
      exportAll: await attempt(people.exportPeople(context, {})),
      users: await attempt(identity.listUsers(context)),
      audit: await attempt(tenants.listAudit(context, 1)),
      settings: await attempt(tenants.addBranch(context, { name: "Sede", address: null })),
    }).toEqual({ read, write, exportAll, users, audit, settings });
  });

  it("un rol acotado a una disciplina no habilita todo el club", async () => {
    const club = await createClub();
    const scoped = await club.member("secretary", { sportId: await club.sport() });
    await expect(people.listPeople(scoped.context, {})).rejects.toMatchObject({ code: "forbidden" });
  });

  it("nadie cambia su propio acceso, ni por servicio ni por SQL directo", async () => {
    const club = await createClub();
    const user = await club.member("admin");
    await club.member("admin");
    const roleId = await club.roleId("treasurer");
    await expect(identity.assignRole(user.context, { userId: user.id, roleId, sportId: null, branchId: null })).rejects.toMatchObject({ code: "own_access" });
    await expect(identity.revokeUser(user.context, user.id)).rejects.toMatchObject({ code: "own_access" });
    await expect(withContext(user.context, (tx) => tx`insert into app.role_assignments (tenant_id, user_id, role_id, created_by)
      values (${club.id}, ${user.id}, ${roleId}, ${user.id})`)).rejects.toMatchObject({ code: "42501" });
  });

  it("no se edita el rol administrador ni un rol propio; sí otro, y tiene efecto", async () => {
    const club = await createClub();
    const user = await club.member("admin");
    const treasurer = await club.member("treasurer");
    await expect(identity.setRolePermissions(user.context, await club.roleId("admin"), [])).rejects.toMatchObject({ code: "forbidden" });
    await expect(identity.setRolePermissions(treasurer.context, await club.roleId("treasurer"), ["users.manage"])).rejects.toMatchObject({ code: "forbidden" });

    // Escribir incluye ver, aunque no se marque.
    await identity.setRolePermissions(user.context, await club.roleId("treasurer"), ["people.write"]);
    await people.createPerson(treasurer.context, input);
    expect((await people.listPeople(treasurer.context, {})).total).toBe(1);
    await identity.setRolePermissions(user.context, await club.roleId("treasurer"), []);
    await expect(people.listPeople(treasurer.context, {})).rejects.toMatchObject({ code: "forbidden" });
  });

  it("dos administradores que se revocan a la vez no dejan al club sin administrador", async () => {
    for (let round = 0; round < 5; round++) {
      const club = await createClub();
      const [one, two] = await Promise.all([club.member("admin"), club.member("admin")]);
      const results = await Promise.allSettled([
        identity.revokeUser(one.context, two.id),
        identity.revokeUser(two.context, one.id),
      ]);
      const [row] = await admin()<{ n: number }[]>`select count(*)::int as n from app.tenant_users
        where tenant_id = ${club.id} and status = 'active'`;
      expect(row!.n).toBe(1);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    }
  });

  it("revocar a un usuario corta su acceso en el acto", async () => {
    const club = await createClub();
    const [owner, secretary] = await Promise.all([club.member("admin"), club.member("secretary")]);
    await identity.revokeUser(owner.context, secretary.id);
    await expect(people.listPeople(secretary.context, {})).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("auditoría", () => {
  it("registra qué cambió sin guardar los datos personales", async () => {
    const club = await createClub();
    const secretary = await club.member("secretary");
    const person = await people.createPerson(secretary.context, input);
    await people.updatePerson(secretary.context, person, { ...input, documentType: "DNI", documentNumber: "40123456" });
    const rows = await admin()`select action, actor_user_id, changes from app.audit_events where entity_id = ${person} order by created_at`;
    expect(rows.map((r) => r.action)).toEqual(["person.created", "person.updated"]);
    expect(rows[1]!.actor_user_id).toBe(secretary.id);
    expect(rows[1]!.changes).toEqual({ fields: ["document_type", "document_number"] });
    expect(JSON.stringify(rows)).not.toContain("40123456");
  });

  it("no se puede modificar ni borrar, ni siquiera como dueño", async () => {
    const club = await createClub();
    const user = await club.member("admin");
    await tenants.addBranch(user.context, { name: "Sede", address: null });
    await expect(withContext(user.context, (tx) => tx`delete from app.audit_events`)).rejects.toMatchObject({ code: "42501" });
    await expect(admin()`update app.audit_events set reason = 'x' where tenant_id = ${club.id}`).rejects.toThrow("append_only");
  });
});
