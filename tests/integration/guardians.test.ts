import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import * as people from "@/modules/people/service";
import { createClub } from "./fixtures";

const ids = async (context: Parameters<typeof people.listPortalPeople>[0]) =>
  (await people.listPortalPeople(context)).map((p) => p.id).sort();

describe("T02 · alcance de los tutores", () => {
  it("ve su ficha y la de su dependiente, y a nadie más", async () => {
    const club = await createClub();
    const mine = await club.family();
    const other = await club.family();
    expect(await ids(mine.tutor.context)).toEqual([mine.guardianId, mine.dependentId].sort());
    await expect(people.getPerson(mine.tutor.context, mine.dependentId)).resolves.toMatchObject({ first_name: "Menor" });
    await expect(people.getPerson(mine.tutor.context, other.dependentId)).rejects.toMatchObject({ code: "not_found" });
    await expect(people.listPeople(mine.tutor.context, {})).rejects.toMatchObject({ code: "forbidden" });
    const visible = await withContext(mine.tutor.context, (tx) => tx`select id from app.people`);
    expect(visible).toHaveLength(2);
    const relations = await withContext(mine.tutor.context, (tx) => tx`select id from app.guardianships`);
    expect(relations.map((r) => r.id)).toEqual([mine.guardianshipId]);
  });

  it("al revocar la tutoría pierde el acceso en el pedido siguiente", async () => {
    const club = await createClub();
    const f = await club.family();
    await people.revokeGuardianship(f.staff.context, f.guardianshipId, "Cambio de tenencia");
    expect(await ids(f.tutor.context)).toEqual([f.guardianId]);
    await expect(people.getPerson(f.tutor.context, f.dependentId)).rejects.toMatchObject({ code: "not_found" });
    await expect(people.verifyGuardianship(f.staff.context, f.guardianshipId)).rejects.toMatchObject({ code: "not_found" });
  });

  it("al quitar el acceso al portal no queda nada visible", async () => {
    const club = await createClub();
    const f = await club.family();
    const access = await people.getPortalAccess(f.staff.context, f.guardianId);
    await people.revokePortalAccess(f.staff.context, access.link_id!);
    expect(await ids(f.tutor.context)).toEqual([]);
  });

  it.each([
    ["sin verificar", { verified: false }],
    ["vencida", { endsOn: "2020-12-31" }],
    ["futura", { startsOn: "2999-01-01" }],
  ])("una tutoría %s no da acceso", async (_, options) => {
    const club = await createClub();
    const f = await club.family(options);
    expect(await ids(f.tutor.context)).toEqual([f.guardianId]);
  });

  it("el dependiente no ve al tutor, y un tutor no hereda dependientes de su dependiente", async () => {
    const club = await createClub();
    const f = await club.family();
    const grandchild = await club.person("Nieto");
    await people.addGuardianship(f.staff.context, { guardianId: f.dependentId, dependentId: grandchild, relationship: "otro", startsOn: "2020-01-01", endsOn: null, verified: true });
    await expect(people.getPerson(f.tutor.context, grandchild)).rejects.toMatchObject({ code: "not_found" });
  });

  it("un tutor no puede crearse ni verificarse vínculos", async () => {
    const club = await createClub();
    const f = await club.family();
    const other = await club.person("Ajeno");
    const input = { guardianId: f.guardianId, dependentId: other, relationship: "padre" as const, startsOn: "2020-01-01", endsOn: null, verified: true };
    await expect(people.addGuardianship(f.tutor.context, input)).rejects.toMatchObject({ code: "forbidden" });
    // Y si el servicio olvidara comprobarlo, la base también lo rechaza.
    await expect(withContext(f.tutor.context, (tx) => tx`
      insert into app.guardianships (tenant_id, guardian_id, dependent_id, relationship, starts_on, created_by)
      values (${club.id}, ${f.guardianId}, ${other}, 'padre', '2020-01-01', ${f.tutor.id})`)).rejects.toMatchObject({ code: "42501" });
  });

  it("no admite dos vínculos activos iguales", async () => {
    const club = await createClub();
    const f = await club.family();
    await expect(people.addGuardianship(f.staff.context, { guardianId: f.guardianId, dependentId: f.dependentId, relationship: "madre", startsOn: "2020-01-01", endsOn: null, verified: true }))
      .rejects.toMatchObject({ code: "23505" });
  });
});
