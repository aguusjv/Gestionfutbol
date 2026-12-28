import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import * as identity from "@/modules/identity/service";
import * as platform from "@/modules/platform/service";
import * as people from "@/modules/people/service";
import { admin, createClub, createUser } from "./fixtures";

const staffInvite = async (club: Awaited<ReturnType<typeof createClub>>, email: string, role: "secretary" | "treasurer" = "secretary") => {
  const owner = await club.member("admin");
  const token = await identity.inviteStaff(owner.context, { email, roleId: await club.roleId(role), sportId: null, branchId: null });
  return { owner, token };
};

describe("invitaciones", () => {
  it("se aceptan una sola vez y dan sólo el rol invitado", async () => {
    const club = await createClub();
    const guest = await createUser();
    const { token } = await staffInvite(club, guest.email);
    expect(await identity.peekInvitation(token)).toMatchObject({ state: "pending", email: guest.email, has_account: true });
    await expect(identity.acceptInvitation(guest.id, token)).resolves.toEqual({ slug: club.slug, kind: "staff" });
    await expect(identity.acceptInvitation(guest.id, token)).rejects.toThrow("invitation_used");
    const context = { userId: guest.id, tenantId: club.id };
    await expect(people.listPeople(context, {})).resolves.toMatchObject({ total: 0 });
    await expect(identity.listUsers(context)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("dos aceptaciones simultáneas: una gana", async () => {
    const club = await createClub();
    const guest = await createUser();
    const { token } = await staffInvite(club, guest.email);
    const results = await Promise.allSettled([1, 2, 3].map(() => identity.acceptInvitation(guest.id, token)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("no sirve para otro correo, vencida, anulada ni inventada", async () => {
    const club = await createClub();
    const [guest, stranger] = await Promise.all([createUser(), createUser()]);
    const { owner, token } = await staffInvite(club, guest.email);
    await expect(identity.acceptInvitation(stranger.id, token)).rejects.toThrow("invitation_other_email");
    await expect(identity.acceptInvitation(guest.id, "x".repeat(43))).rejects.toThrow("invitation_invalid");

    const second = await identity.inviteStaff(owner.context, { email: guest.email, roleId: await club.roleId("secretary"), sportId: null, branchId: null });
    const pending = await identity.listStaffInvitations(owner.context);
    await identity.revokeInvitation(owner.context, pending[0]!.id);
    await expect(identity.acceptInvitation(guest.id, second)).rejects.toThrow("invitation_invalid");

    await admin()`update app.invitations set created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
      where tenant_id = ${club.id} and revoked_at is null`;
    await expect(identity.acceptInvitation(guest.id, token)).rejects.toThrow("invitation_expired");
  });

  it("volver a invitar a alguien revocado no le devuelve sus roles anteriores", async () => {
    const club = await createClub();
    const [owner, member] = await Promise.all([club.member("admin"), club.member("admin")]);
    await identity.revokeUser(owner.context, member.id);
    const token = await identity.inviteStaff(owner.context, { email: member.email, roleId: await club.roleId("treasurer"), sportId: null, branchId: null });
    await identity.acceptInvitation(member.id, token);
    await expect(identity.listUsers(member.context)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("secretaría invita al portal pero no puede sumar personal", async () => {
    const club = await createClub();
    const secretary = await club.member("secretary");
    const guest = await createUser();
    const personId = await club.person("Socia");
    await expect(identity.inviteStaff(secretary.context, { email: guest.email, roleId: await club.roleId("admin"), sportId: null, branchId: null }))
      .rejects.toMatchObject({ code: "forbidden" });
    const first = await identity.invitePortal(secretary.context, { email: guest.email, personId });
    const second = await identity.invitePortal(secretary.context, { email: guest.email, personId });
    await expect(identity.acceptInvitation(guest.id, first)).rejects.toThrow("invitation_invalid");
    await identity.acceptInvitation(guest.id, second);
    const context = { userId: guest.id, tenantId: club.id };
    expect((await people.listPortalPeople(context)).map((p) => p.id)).toEqual([personId]);
    await expect(people.listPeople(context, {})).rejects.toMatchObject({ code: "forbidden" });
  });

  it("el hash del token no se puede leer con el rol de la aplicación", async () => {
    const club = await createClub();
    const { owner } = await staffInvite(club, "alguien@pruebas.test");
    await expect(withContext(owner.context, (tx) => tx`select token_hash from app.invitations`)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("operador de la plataforma", () => {
  const operator = async () => {
    const user = await createUser("Operador");
    await admin()`insert into app.platform_admins (user_id) values (${user.id})`;
    return user;
  };

  it("crea un club con su invitación y no ve datos de ninguno", async () => {
    const [op, guest] = await Promise.all([operator(), createUser()]);
    const slug = `n-${randomUUID().slice(0, 12)}`;
    const token = await platform.createClub(op.id, { name: "Club Nuevo", slug, adminEmail: guest.email, planId: (await platform.listPlans(op.id)).find((p) => p.is_default)!.id });
    const club = (await platform.listClubs(op.id)).find((c) => c.slug === slug)!;
    expect(club).toMatchObject({ has_admin: false, pending_admin_invite: true });
    await identity.acceptInvitation(guest.id, token);
    await expect(identity.listUsers({ userId: guest.id, tenantId: club.id })).resolves.toHaveLength(1);
    await expect(people.listPeople({ userId: op.id, tenantId: club.id }, {})).rejects.toMatchObject({ code: "forbidden" });
    const rows = await withContext({ userId: op.id, tenantId: club.id }, (tx) => tx`select 1 from app.people`);
    expect(rows).toHaveLength(0);
    await expect(platform.inviteClubAdmin(op.id, club.id, "otro@pruebas.test")).rejects.toThrow("club_has_admin");
  });

  it("no puede invitarse a sí mismo ni aceptar una invitación", async () => {
    const op = await operator();
    await expect(platform.createClub(op.id, { name: "Propio", slug: `n-${randomUUID().slice(0, 12)}`, adminEmail: op.email, planId: (await platform.listPlans(op.id)).find((p) => p.is_default)!.id }))
      .rejects.toThrow("operator_cannot_join");
    const club = await createClub();
    const { token } = await staffInvite(club, op.email);
    await expect(identity.acceptInvitation(op.id, token)).rejects.toThrow("operator_cannot_join");
  });

  it("un administrador de club no accede a funciones de plataforma", async () => {
    const club = await createClub();
    const user = await club.member("admin");
    await expect(platform.listClubs(user.id)).rejects.toThrow("not_found");
    await expect(platform.setClubStatus(user.id, club.id, "suspended", "prueba")).rejects.toThrow("not_found");
  });
});
