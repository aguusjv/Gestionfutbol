import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import * as members from "@/modules/members/service";
import { createClub } from "./fixtures";

const rejected = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code);

describe("socios", () => {
  it("altas simultáneas reciben números distintos y correlativos", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const typeId = await club.typeId("membership_types", "Activo");
    const persons = await Promise.all(Array.from({ length: 8 }, () => club.person()));
    const numbers = await Promise.all(persons.map((personId) => members.createMembership(context, { personId, typeId, startsOn: "2026-01-01", memberNumber: null })));
    expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("quien vuelve recupera su número y nadie más lo puede usar", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const typeId = await club.typeId("membership_types", "Activo");
    const [ana, eva] = [await club.person("Ana"), await club.person("Eva")];
    const add = (personId: string, memberNumber: number | null) => members.createMembership(context, { personId, typeId, startsOn: "2026-01-01", memberNumber });
    expect(await add(ana, 120)).toBe(120);
    expect(await rejected(add(ana, null))).toBe("already_member");
    const [current] = await members.listMemberships(context, ana);
    await members.setMembershipStatus(context, current!.id, "ended", "Se mudó");
    expect(await rejected(add(eva, 120))).toBe("number_taken");
    expect(await add(eva, null)).toBe(121);
    expect(await add(ana, null)).toBe(120);
    expect(await members.listMemberships(context, ana)).toHaveLength(2);
    expect(await rejected(members.setMembershipStatus(context, current!.id, "active", "Reabrir"))).toBe("invalid_transition");
  });
});

describe("familias", () => {
  it("una persona integra un solo grupo y quien paga no puede salir", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const [ana, leo, eva] = [await club.person("Ana"), await club.person("Leo"), await club.person("Eva")];
    const first = await members.createFamily(context, { name: "Paz", personId: ana });
    await members.addFamilyMember(context, first, leo);
    const second = await members.createFamily(context, { name: "Luz", personId: eva });
    expect(await rejected(members.addFamilyMember(context, second, leo))).toBe("in_other_family");
    const family = await members.getFamily(context, first);
    const payer = family.members.find((m) => m.person_id === ana)!;
    expect(await rejected(members.removeFamilyMember(context, payer.id))).toBe("payer_not_member");
    expect(await rejected(members.updateFamily(context, first, { name: "Paz", payerId: eva }))).toBe("payer_not_member");
    await members.updateFamily(context, first, { name: "Paz", payerId: leo });
    await members.removeFamilyMember(context, payer.id);
    expect((await members.getFamily(context, first)).members.map((m) => m.person_id)).toEqual([leo]);
    await members.addFamilyMember(context, second, ana);
  });

  it("integrar el grupo familiar no da acceso a las fichas", async () => {
    const club = await createClub();
    const f = await club.family({ verified: false });
    const family = await members.createFamily(f.staff.context, { name: "Grupo", personId: f.guardianId });
    await members.addFamilyMember(f.staff.context, family, f.dependentId);
    const visible = await withContext(f.tutor.context, (tx) => tx`select id from app.people`);
    expect(visible.map((p) => p.id)).toEqual([f.guardianId]);
    expect(await withContext(f.tutor.context, (tx) => tx`select id from app.families`)).toHaveLength(0);
  });
});
