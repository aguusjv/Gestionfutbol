import { beforeAll, describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { assignRole, inviteStaff, revokeUser } from "@/modules/identity/service";
import * as billing from "@/modules/billing/service";
import * as documents from "@/modules/documents/service";
import * as imports from "@/modules/imports/service";
import * as expenses from "@/modules/expenses/service";
import * as facilities from "@/modules/facilities/service";
import * as notifications from "@/modules/notifications/service";
import * as gate from "@/modules/gate/service";
import * as members from "@/modules/members/service";
import * as payments from "@/modules/payments/service";
import * as reconcile from "@/modules/treasury/reconcile";
import * as treasury from "@/modules/treasury/service";
import * as sports from "@/modules/sports/service";
import * as teams from "@/modules/teams/service";
import * as people from "@/modules/people/service";
import * as tenants from "@/modules/tenants/service";
import { personSchema } from "@/modules/people/schema";
import { today } from "@/lib/format";
import { periodOf } from "@/lib/period";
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
    await tenants.addBranch(adminB.context, { name: "Sede B", address: null });
    await b.family();
    await inviteStaff(adminB.context, { email: "b@pruebas.test", roleId: await b.roleId("coach"), sportId: null, branchId: null });
    const category = await b.category();
    const typeId = await b.typeId("membership_types", "Activo");
    await members.createMembership(adminB.context, { personId: personB, typeId, startsOn: "2026-01-01", memberNumber: null });
    await members.createFamily(adminB.context, { name: "Reservada", personId: personB });
    await sports.enroll(adminB.context, { personId: personB, categoryId: category.id, startsOn: "2026-01-01", exceptionReason: null });
    const documentTypeId = await b.typeId("document_types", "Documento de identidad");
    await documents.uploadDocument(adminB.context, { personId: personB, typeId: documentTypeId, issuedOn: null, expiresOn: null }, null);
    await imports.startImport(adminB.context, "b.csv", new TextEncoder().encode("Apellido;Nombre\nReservada;Fila"));
    // Una fila en cada tabla de cuotas, pagos y portería.
    await billing.createFee(adminB.context, { name: "Cuota", target: { kind: "membership", id: typeId }, amount: 1000n, validFrom: "2026-01-01", perFamily: false });
    await billing.createBenefit(adminB.context, { personId: personB, familyId: null, scope: "all", percentBp: 1000, amount: null, validFrom: "2026-01-01", validTo: null, reason: "Beca" });
    const period = periodOf(today());
    await billing.generateRun(adminB.context, period, (await billing.previewRun(adminB.context, period)).signature);
    const [cash] = await payments.listCashAccounts(adminB.context);
    const payment = { payerId: personB, amount: 900n, method: "cash" as const, cashAccountId: cash!.id, paidOn: today(), reference: null, key: crypto.randomUUID(), chargeIds: [] };
    const plan = await payments.registerPayment(adminB.context, payment, null);
    await payments.registerPayment(adminB.context, payment, "plan" in plan ? plan.plan.signature : null);
    await admin()`insert into app.payment_notices (tenant_id, person_id, amount_minor, paid_on, created_by) values (${b.id}, ${personB}, 100, ${today()}, ${adminB.id})`;
    // Tesorería.
    const [box, bank] = await treasury.listCashBalances(adminB.context);
    await treasury.setOpening(adminB.context, { accountId: box!.id, amount: 5000n, occurredOn: "2026-01-01", key: crypto.randomUUID() });
    await treasury.createTransfer(adminB.context, { fromId: box!.id, toId: bank!.id, amount: 10n, occurredOn: "2026-01-02", reference: null, key: crypto.randomUUID() });
    const closing = { accountId: box!.id, throughOn: "2026-01-03", counted: 4990n, notes: null };
    const review = await treasury.closeAccount(adminB.context, closing, null);
    await treasury.closeAccount(adminB.context, closing, "preview" in review ? review.preview.signature : null);
    await reconcile.importStatement(adminB.context, bank!.id, "b.csv", new TextEncoder().encode("Fecha;Importe\n02/01/2026;10"));
    // Planteles, entrenamiento con asistencia y partido.
    const coachB = await b.member("coach", { sportId: category.sportId });
    const enrollment = (await teams.getTeam(adminB.context, category.id)).players[0]!;
    await teams.setCoach(adminB.context, category.id, coachB.id, true);
    await teams.saveProfile(coachB.context, { enrollmentId: enrollment.enrollment_id, shirtNumber: 1, position: null, secondPosition: null, available: true });
    const slot = { date: today(), minutes: 60, resourceId: null, place: null, notes: null };
    const [trainingId, matchId] = [crypto.randomUUID(), crypto.randomUUID()];
    await teams.createTrainings(coachB.context, category.id, { ...slot, id: trainingId, time: "10:00", days: [] });
    await teams.saveAttendance(coachB.context, trainingId, [{ personId: personB, status: "present" }]);
    await teams.createMatch(coachB.context, category.id, { ...slot, id: matchId, time: "12:00", opponent: "Rival", competition: null, side: "home" });
    await teams.saveCallUp(coachB.context, matchId, 1, [{ personId: personB, role: "starter" }]);
    // Presupuestos: pide administración y aprueba la comisión, porque nadie aprueba lo propio.
    const [budgetId, expenseId] = [crypto.randomUUID(), crypto.randomUUID()];
    await expenses.updateExpenseSettings(adminB.context, { secondFrom: null, allowSelf: false });
    await expenses.createBudget(adminB.context, { id: budgetId, name: "Presupuesto B", sportId: null, startsOn: "2026-01-01", endsOn: "2026-12-31", authorized: 5000n });
    await expenses.adjustBudget(adminB.context, { id: crypto.randomUUID(), budgetId, amount: 100n, reason: "Ampliación" });
    await expenses.createEvent(adminB.context, { id: crypto.randomUUID(), name: "Viaje B", sportId: null, occursOn: "2026-12-30" });
    const [concept] = await expenses.listExpenseCategories(adminB.context);
    await expenses.saveExpense(adminB.context, { id: expenseId, budgetId, categoryId: concept!.id, eventId: null, title: "Gasto de B", reason: "Prueba", supplier: null, amount: 100n, neededOn: null });
    await expenses.moveExpense(adminB.context, expenseId, "submit");
    await expenses.moveExpense((await b.member("board")).context, expenseId, "approve");
    await expenses.addDocument(adminB.context, { kind: "receipt", requestId: expenseId, description: "Factura", amount: 100n, issuedOn: today(), number: "1" }, null);
    // Espacios, reserva, bloqueo y avisos.
    const [branchB] = await admin()<{ id: string }[]>`select id from app.branches where tenant_id = ${b.id} limit 1`;
    const resourceId = crypto.randomUUID();
    await facilities.saveResource(adminB.context, { id: resourceId, branchId: branchB!.id, name: "Cancha B", kind: "court", capacity: null, rentable: true, inPortal: true, membersOnly: false, slotMinutes: 60, maxSlots: 1, memberPrice: 0n, guestPrice: 0n,
      depositPercent: 0, holdHours: 1, cancelHours: 0, lateFeePercent: 0, daysAhead: 30, maxOpen: 1, hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "00:00", closes: "24:00" })) });
    await facilities.createReservation(adminB.context, { id: crypto.randomUUID(), resourceId, personId: personB, date: "2027-03-01", time: "10:00", slots: 1, notes: null, until: undefined }, 0n);
    await facilities.createBlock(adminB.context, { id: crypto.randomUUID(), resourceId, kind: "maintenance", title: "Pintura", date: "2027-03-02", time: "10:00", endDate: "2027-03-02", endTime: "12:00" });
    await notifications.publishAnnouncement(adminB.context, { id: crypto.randomUUID(), title: "Aviso de B", body: "Sólo para B", audience: { kind: "staff", id: null }, byEmail: true });
    await notifications.savePreferences(adminB.context, []);
    // Pago en línea: cuenta conectada, autorización a medias, un pago empezado y un aviso.
    const [connection] = await admin()<{ id: string }[]>`insert into app.payment_connections (tenant_id, provider_user_id, is_test, access_cipher, refresh_cipher, expires_at, refresh_after, cash_account_id, connected_by)
      values (${b.id}, ${`b-${b.slug}`}, true, 'v1.x', 'v1.y', now() + interval '100 days', now() + interval '90 days', ${bank!.id}, ${adminB.id}) returning id`;
    await admin()`insert into app.online_states (state_hash, tenant_id, user_id, verifier) values (${crypto.randomUUID()}, ${b.id}, ${adminB.id}, ${"v".repeat(50)})`;
    await admin()`insert into app.online_payments (id, tenant_id, connection_id, payer_id, charge_ids, amount_minor, created_by) values (${crypto.randomUUID()}, ${b.id}, ${connection!.id}, ${personB}, ${[crypto.randomUUID()]}::uuid[], 100, ${adminB.id})`;
    await admin()`insert into app.payment_events (id, tenant_id, order_id, action) values (${(crypto.randomUUID() + crypto.randomUUID()).replaceAll("-", "")}, ${b.id}, 'ORD-B', 'order.processed')`;
    await gate.createException(adminB.context, { personId: personB, validUntil: today(), reason: "Prueba" });
    await gate.getCredential(adminB.context, personB);
    await gate.registerAccess(adminB.context, personB, "search", true);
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
    const empty: string[] = [];
    expect(tables.length).toBeGreaterThan(10);
    for (const { name } of tables.filter((t) => t.name !== "member_counters")) {
      const [row] = await admin()<{ n: number }[]>`select count(*)::int as n from ${admin()(`app.${name}`)} where tenant_id = ${b.id}`;
      if (row!.n === 0) empty.push(name);
    }
    expect(empty, "tablas sin datos de B: la prueba no diría nada").toEqual([]);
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
