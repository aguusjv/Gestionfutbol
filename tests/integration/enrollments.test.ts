import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import * as people from "@/modules/people/service";
import * as sports from "@/modules/sports/service";
import { admin, createClub } from "./fixtures";

const code = (error: unknown) => toDomainError(error)?.code;
const rejected = (promise: Promise<unknown>) => promise.then(() => "ok", code);
const base = { startsOn: "2026-02-01", exceptionReason: null };

describe("cupo", () => {
  it("diez altas simultáneas para tres lugares: tres activas y siete en espera", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const category = await club.category({ capacity: 3 });
    const persons = await Promise.all(Array.from({ length: 10 }, (_, i) => club.person(`P${i}`)));
    const results = await Promise.all(persons.map((personId) => sports.enroll(context, { ...base, personId, categoryId: category.id })));
    expect(results.filter((r) => r === "active")).toHaveLength(3);
    expect(results.filter((r) => r === "waitlisted")).toHaveLength(7);
  });

  it("dos activaciones simultáneas del último lugar: entra una", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const category = await club.category({ capacity: 1 });
    const persons = await Promise.all([1, 2, 3].map((i) => club.person(`P${i}`)));
    for (const personId of persons) await sports.enroll(context, { ...base, personId, categoryId: category.id });
    const roster = await sports.getRoster(context, category.id);
    const active = roster.find((r) => r.status === "active")!;
    await sports.setEnrollmentStatus(context, active.enrollment_id, "finished", "Dejó de asistir");
    const results = await Promise.all(roster.filter((r) => r.status === "waitlisted")
      .map((r) => rejected(sports.setEnrollmentStatus(context, r.enrollment_id, "active", null))));
    expect(results.sort()).toEqual(["category_full", "ok"]);
  });

  it("una inscripción suspendida conserva el lugar", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const category = await club.category({ capacity: 1 });
    await sports.enroll(context, { ...base, personId: await club.person(), categoryId: category.id });
    const [row] = await sports.getRoster(context, category.id);
    await sports.setEnrollmentStatus(context, row!.enrollment_id, "suspended", "Lesión");
    expect(await sports.enroll(context, { ...base, personId: await club.person(), categoryId: category.id })).toBe("waitlisted");
  });
});

describe("requisitos", () => {
  it("controla edad con excepción auditada, categoría cerrada, baja y repetición", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const category = await club.category({ bornFrom: "2014-01-01", bornTo: "2015-12-31" });
    const [older, unknown] = await Promise.all([club.person("Mayor"), club.person("Sin fecha")]);
    await admin()`update app.people set birth_date = '2013-12-31' where id = ${older}`;
    for (const personId of [older, unknown]) {
      expect(await rejected(sports.enroll(context, { ...base, personId, categoryId: category.id }))).toBe("not_eligible");
    }
    await sports.enroll(context, { personId: older, categoryId: category.id, startsOn: "2026-02-01", exceptionReason: "Autoriza coordinación" });
    const [event] = await admin()`select reason from app.audit_events where tenant_id = ${club.id} and action = 'enrollment.exception'`;
    expect(event!.reason).toBe("Autoriza coordinación");
    expect(await rejected(sports.enroll(context, { personId: older, categoryId: category.id, startsOn: "2026-02-01", exceptionReason: "Otra vez" }))).toBe("already_enrolled");

    expect(await rejected(people.setPersonStatus(context, older, "inactive"))).toBe("person_has_open");
    const open = await club.category();
    await people.setPersonStatus(context, unknown, "inactive");
    expect(await rejected(sports.enroll(context, { ...base, personId: unknown, categoryId: open.id }))).toBe("person_inactive");
    await admin()`update app.seasons set is_active = false where id = ${open.seasonId}`;
    expect(await rejected(sports.enroll(context, { ...base, personId: older, categoryId: open.id }))).toBe("category_closed");
  });

  it("una inscripción cerrada no se reabre y el historial queda completo", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const category = await club.category();
    const personId = await club.person();
    await sports.enroll(context, { ...base, personId, categoryId: category.id });
    const [row] = await sports.getRoster(context, category.id);
    await sports.setEnrollmentStatus(context, row!.enrollment_id, "cancelled", "Error de carga");
    expect(await rejected(sports.setEnrollmentStatus(context, row!.enrollment_id, "active", null))).toBe("invalid_transition");
    await sports.enroll(context, { ...base, personId, categoryId: category.id });
    const history = await admin()`select from_status, to_status, reason from app.status_history where person_id = ${personId} order by created_at`;
    expect(history.map((h) => h.to_status)).toEqual(["active", "cancelled", "active"]);
    expect(history[1]).toMatchObject({ from_status: "active", reason: "Error de carga" });
  });
});

describe("T16 parcial · alcance por disciplina", () => {
  it("el entrenador ve sólo su disciplina, sin datos de contacto, y no inscribe", async () => {
    const club = await createClub();
    const secretary = await club.member("secretary");
    const [football, volley] = [await club.category(), await club.category()];
    const personId = await club.person("Jugador");
    for (const c of [football, volley]) await sports.enroll(secretary.context, { ...base, personId, categoryId: c.id });
    const coach = await club.member("coach", { sportId: football.sportId });

    expect((await sports.listCategories(coach.context)).map((c) => c.id)).toEqual([football.id]);
    const roster = await sports.getRoster(coach.context, football.id);
    expect(roster).toHaveLength(1);
    expect(Object.keys(roster[0]!).sort()).toEqual(["birth_date", "created_at", "enrollment_id", "exception_reason", "first_name", "last_name", "person_id", "starts_on", "status"]);
    expect(await sports.getRoster(coach.context, volley.id)).toHaveLength(0);
    expect(await rejected(sports.getCategory(coach.context, volley.id))).toBe("not_found");
    expect(await rejected(people.getPerson(coach.context, personId))).toBe("not_found");
    expect(await rejected(sports.enroll(coach.context, { ...base, personId, categoryId: football.id }))).toBe("forbidden");
  });

  it("la coordinación de una disciplina no toca otra", async () => {
    const club = await createClub();
    const [mine, other] = [await club.category(), await club.category()];
    const coordinator = await club.member("coordinator", { sportId: mine.sportId });
    const input = { seasonId: mine.seasonId, name: "Sub-17", branchId: null, bornFrom: null, bornTo: null, capacity: 5, schedule: null, responsible: null, matchDocumentId: null, acceptsRequests: false };
    await sports.createCategory(coordinator.context, { ...input, sportId: mine.sportId });
    expect(await rejected(sports.createCategory(coordinator.context, { ...input, sportId: other.sportId }))).toBe("forbidden");
    expect(await rejected(sports.updateCategory(coordinator.context, other.id, { ...input, isActive: false }))).toBe("not_found");
  });
});

describe("pedidos del portal", () => {
  it("un tutor pide para su dependiente, pero no se aprueba solo ni pide para otros", async () => {
    const club = await createClub();
    const f = await club.family();
    const category = await club.category({ acceptsRequests: true, capacity: 5 });
    const closed = await club.category();
    const stranger = await club.person("Ajeno");
    await sports.requestEnrollment(f.tutor.context, f.dependentId, category.id);
    const [request] = await sports.listEnrollments(f.tutor.context, f.dependentId);
    expect(request).toMatchObject({ status: "requested", can_manage: false });

    expect(await rejected(sports.setEnrollmentStatus(f.tutor.context, request!.id, "active", null))).toBe("forbidden");
    for (const status of ["active", "waitlisted", "suspended"]) {
      expect(await rejected(withContext(f.tutor.context, (tx) => tx`update app.enrollments set status = ${status} where id = ${request!.id}`))).toBe("forbidden");
    }
    expect(await rejected(sports.requestEnrollment(f.tutor.context, stranger, category.id))).toBe("forbidden");
    expect(await rejected(sports.requestEnrollment(f.tutor.context, f.dependentId, closed.id))).toBe("forbidden");
    expect(await rejected(withContext(f.tutor.context, (tx) => tx`
      insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on, created_by)
      values (${club.id}, ${f.guardianId}, ${category.id}, ${category.sportId}, 'active', '2026-02-01', ${f.tutor.id})`))).toBe("forbidden");

    await sports.withdrawRequest(f.tutor.context, request!.id);
    await sports.requestEnrollment(f.tutor.context, f.dependentId, category.id);
    const again = (await sports.listEnrollments(f.tutor.context, f.dependentId)).find((e) => e.status === "requested")!;
    await sports.setEnrollmentStatus(f.staff.context, again.id, "active", null);
    expect(await rejected(sports.withdrawRequest(f.tutor.context, again.id))).toBe("invalid_transition");
  });

  it("al revocar la tutoría deja de ver las inscripciones", async () => {
    const club = await createClub();
    const f = await club.family();
    const category = await club.category({ acceptsRequests: true });
    await sports.requestEnrollment(f.tutor.context, f.dependentId, category.id);
    await people.revokeGuardianship(f.staff.context, f.guardianshipId, "Prueba");
    expect(await sports.listEnrollments(f.tutor.context, f.dependentId)).toHaveLength(0);
    expect(await rejected(sports.requestEnrollment(f.tutor.context, f.dependentId, category.id))).toBe("forbidden");
  });
});
