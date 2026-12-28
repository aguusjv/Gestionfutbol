import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import * as billing from "@/modules/billing/service";
import * as facilities from "@/modules/facilities/service";
import * as gate from "@/modules/gate/service";
import * as identity from "@/modules/identity/service";
import * as members from "@/modules/members/service";
import * as online from "@/modules/online/service";
import * as platform from "@/modules/platform/service";
import type { Feature } from "@/modules/platform/schema";
import * as tenants from "@/modules/tenants/service";
import { setupSteps } from "@/modules/tenants/setup";
import { admin, createClub, createUser } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));

async function setup(plan: { features?: Feature[]; maxMembers?: number; maxBranches?: number }) {
  const [club, operator] = await Promise.all([createClub(), createUser("Operador")]);
  await admin()`insert into app.platform_admins (user_id) values (${operator.id})`;
  const name = `Plan ${randomUUID().slice(0, 8)}`;
  const input = { id: null, name, features: plan.features ?? [], maxMembers: plan.maxMembers ?? null, maxBranches: plan.maxBranches ?? null, active: true };
  await platform.savePlan(operator.id, input);
  const created = (await platform.listPlans(operator.id)).find((p) => p.name === name)!;
  const assign = () => platform.setPlan(operator.id, club.id, created.id, "Prueba de plan");
  return { club, operator, plan: created, input: { ...input, id: created.id }, assign };
}
const features = (context: { userId: string; tenantId: string }) => withContext(context, async (tx) => (await tx<{ f: string }[]>`select app.my_features() as f`).map((r) => r.f));

describe("módulos por plan", () => {
  it("apagar un módulo quita sus permisos en servicio y en SQL, sin borrar datos, y prenderlo los devuelve", async () => {
    const s = await setup({});
    const { context } = await s.club.member("admin");
    await admin()`insert into app.budgets (tenant_id, name, starts_on, ends_on, authorized_minor, created_by) values (${s.club.id}, 'Obras', '2026-01-01', '2026-12-31', 1000, ${context.userId})`;
    const budgets = () => withContext(context, (tx) => tx`select id from app.budgets`);
    expect(await budgets()).toHaveLength(1);
    await s.assign();
    expect(await features(context)).toEqual([]);
    expect(await budgets()).toHaveLength(0);
    expect(await code(gate.searchGate(context, "ana"))).toBe("forbidden");
    expect(await code(online.startConnection(context))).toBe("forbidden");
    // Lo básico sigue.
    expect(await code(billing.listFees(context))).toBe("ok");
    await platform.savePlan(s.operator.id, { ...s.input, features: ["expenses"] });
    expect(await budgets()).toHaveLength(1);
    expect((await tenants.listAudit(context, 1)).map((e) => e.action)).toEqual(expect.arrayContaining(["platform.plan_changed", "platform.plan_edited"]));
  });

  it("también corta a quien tiene el permiso en una sola disciplina y a la familia", async () => {
    const s = await setup({});
    const sportId = await s.club.sport();
    const [coach, family] = [await s.club.member("coach", { sportId }), await s.club.family()];
    const scoped = () => withContext(coach.context, async (tx) => (await tx<{ p: string }[]>`select app.my_scoped_permissions() as p`).map((r) => r.p));
    expect(await scoped()).toContain("teams.own");
    await s.assign();
    expect(await scoped()).not.toContain("teams.own");
    expect(await scoped()).toContain("enrollments.read");
    expect(await code(gate.getCredential(family.tutor.context, family.dependentId))).toBe("feature_off");
  });

  it("una familia no reserva si el club no tiene el módulo", async () => {
    const s = await setup({});
    const family = await s.club.family();
    const [branch] = await admin()`insert into app.branches (tenant_id, name) values (${s.club.id}, 'Sede') returning id`;
    const [space] = await admin()`insert into app.resources (tenant_id, branch_id, name, kind, is_rentable, in_portal, slot_minutes, max_slots, member_price_minor, guest_price_minor)
      values (${s.club.id}, ${branch!.id}, 'Cancha', 'court', true, true, 60, 1, 0, 0) returning id`;
    await admin()`insert into app.resource_hours (tenant_id, resource_id, weekday, opens, closes) select ${s.club.id}, ${space!.id}, d, '00:00', '24:00' from generate_series(0, 6) d`;
    const book = (hours: number) => code(withContext(family.tutor.context, (tx) => tx`select app.book(${randomUUID()}, ${space!.id}, ${family.guardianId}, date_trunc('hour', now()) + make_interval(hours => ${hours}), 1, 0, null, null)`));
    expect(await book(5)).toBe("ok");
    await s.assign();
    expect(await book(7)).toBe("feature_off");
    // La que ya tenía la ve y la puede cancelar.
    expect(await facilities.listMyReservations(family.tutor.context)).toHaveLength(1);
  });
});

describe("límites por plan", () => {
  const enroll = async (club: Awaited<ReturnType<typeof createClub>>, context: { userId: string; tenantId: string }) =>
    members.createMembership(context, { personId: await club.person(), typeId: await club.typeId("membership_types", "Activo"), startsOn: "2026-01-01", memberNumber: null });

  it("el tope de socios vale también con altas simultáneas, reactivaciones e importaciones", async () => {
    const s = await setup({ maxMembers: 3 });
    await s.assign();
    const { context } = await s.club.member("secretary");
    const results = await Promise.all(Array.from({ length: 6 }, () => code(enroll(s.club, context))));
    expect(results.filter((r) => r === "ok")).toHaveLength(3);
    expect(results.filter((r) => r === "limit_members")).toHaveLength(3);
    // Suspender libera un lugar; volver a activar con el cupo ocupado, no.
    const [one] = await admin()`select id from app.memberships where tenant_id = ${s.club.id} limit 1`;
    const status = (to: string) => code(withContext(context, (tx) => tx`update app.memberships set status = ${to} where id = ${one!.id}`));
    expect(await status("suspended")).toBe("ok");
    expect(await code(enroll(s.club, context))).toBe("ok");
    expect(await status("active")).toBe("limit_members");
    // Una carga masiva entra entera o no entra.
    await platform.savePlan(s.operator.id, { ...s.input, maxMembers: 5 });
    const people = await Promise.all([1, 2, 3].map(() => s.club.person()));
    const typeId = await s.club.typeId("membership_types", "Activo");
    expect(await code(withContext(context, (tx) => tx`insert into app.memberships (tenant_id, person_id, membership_type_id, member_number, starts_on, created_by)
      select ${s.club.id}, p, ${typeId}, 900 + n, '2026-01-01', ${context.userId} from unnest(${people}::uuid[]) with ordinality x(p, n)`))).toBe("limit_members");
    expect((await admin()`select 1 from app.memberships where tenant_id = ${s.club.id} and status = 'active'`)).toHaveLength(3);
  });

  it("quien ya supera el tope conserva todo y no suma más", async () => {
    const s = await setup({ maxMembers: 1, maxBranches: 1 });
    const { context } = await s.club.member("admin");
    for (let i = 0; i < 3; i++) await enroll(s.club, context);
    await tenants.addBranch(context, { name: "Central", address: null });
    await s.assign();
    expect(await tenants.getPlan(context)).toMatchObject({ members: 3, max_members: 1, branches: 1, max_branches: 1 });
    expect(await code(enroll(s.club, context))).toBe("limit_members");
    expect(await code(tenants.addBranch(context, { name: "Anexo", address: null }))).toBe("limit_branches");
  });

  it("un club no elige su plan ni toca los planes", async () => {
    const s = await setup({});
    const { id, context } = await s.club.member("admin");
    expect(await code(platform.setPlan(id, s.club.id, s.plan.id, "Porque sí"))).toBe("not_found");
    expect(await code(platform.savePlan(id, s.input))).toBe("not_found");
    expect(await code(platform.listPlans(id))).toBe("not_found");
    await expect(withContext(context, (tx) => tx`update app.tenants set plan_id = ${s.plan.id}`)).rejects.toMatchObject({ code: "42501" });
    await expect(withContext(context, (tx) => tx`select * from app.plans`)).rejects.toMatchObject({ code: "42501" });
  });

  it("no se da de baja un plan en uso ni se repite un nombre", async () => {
    const s = await setup({});
    await s.assign();
    expect(await code(platform.savePlan(s.operator.id, { ...s.input, active: false }))).toBe("plan_in_use");
    expect(await code(platform.savePlan(s.operator.id, { ...s.input, id: null }))).toBe("duplicate_plan");
  });
});

describe("puesta en marcha", () => {
  it("cada paso se marca con lo que se carga y se retoma donde quedó", async () => {
    const club = await createClub();
    const { context } = await club.member("admin");
    const done = async () => setupSteps(await tenants.getOverview(context)).filter((x) => x.done).map((x) => x.key);
    expect(await done()).toEqual([]);
    await tenants.addSports(context, ["Fútbol", "Vóley"]);
    expect(await tenants.addSports(context, ["fútbol", "Hockey"])).toBe(1);
    await tenants.addBranch(context, { name: "Central", address: null });
    await identity.inviteStaff(context, { email: `x-${randomUUID()}@pruebas.test`, roleId: await club.roleId("secretary"), sportId: null, branchId: null });
    expect(await done()).toEqual(["branch", "sports", "team"]);
    expect(await code(tenants.finishSetup((await club.member("secretary")).context))).toBe("forbidden");
    await tenants.finishSetup(context);
    expect((await tenants.getOverview(context)).setup_finished).toBe(true);
    expect(await code(tenants.finishSetup(context))).toBe("invalid_transition");
  });
});
