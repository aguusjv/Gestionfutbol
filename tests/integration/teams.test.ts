import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type Context, withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import type { MatchRole } from "@/modules/teams/schema";
import * as teams from "@/modules/teams/service";
import { admin, createClub } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
const day = (offset: number) => new Date(Date.parse(`${today()}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

async function setup() {
  const club = await createClub();
  const sportId = await club.sport("Fútbol");
  const [team, other] = [await club.category({ sportId }), await club.category({ sportId })];
  const [{ context: coordinator }, coach, second, { context: secretary }] = await Promise.all([
    club.member("coordinator", { sportId }), club.member("coach", { sportId }), club.member("coach", { sportId }), club.member("secretary")]);
  await teams.setCoach(coordinator, team.id, coach.id, true);
  await teams.setCoach(coordinator, team.id, second.id, true);
  const enroll = async (personId: string, categoryId = team.id) =>
    (await admin()<{ id: string }[]>`insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on)
      values (${club.id}, ${personId}, ${categoryId}, ${sportId}, 'active', ${day(-60)}) returning id`)[0]!.id;
  const [ana, beto, cata] = [await club.person("Ana"), await club.person("Beto"), await club.person("Cata")];
  const enrollments = { ana: await enroll(ana), beto: await enroll(beto), cata: await enroll(cata) };
  const slot = (date: string, extra = {}) => ({ id: randomUUID(), date, time: "18:00", minutes: 90, resourceId: null as string | null, place: "Cancha 1", notes: null, ...extra });
  const training = async (date = day(-1), extra = {}, context: Context = coach.context, categoryId = team.id) => {
    const input = { ...slot(date, extra), days: [] };
    await teams.createTrainings(context, categoryId, input);
    return input.id;
  };
  const match = async (date = day(-1), extra = {}) => {
    const input = { ...slot(date), opponent: "Club del Parque", competition: "Amistoso", side: "home" as const, ...extra };
    await teams.createMatch(coach.context, team.id, input);
    return input.id;
  };
  const role = (personId: string, r: MatchRole = "called") => ({ personId, role: r });
  const stats = (personId: string, goals: number) => ({ personId, goals, minutes: 90, yellow: 0, red: 0 });
  return { club, team, other, coordinator, coach: coach.context, second: second.context, secretary, ana, beto, cata, enroll, enrollments, slot, training, match, role, stats, sportId };
}

describe("quién organiza cada categoría (T16)", () => {
  it("quien entrena opera la suya y ninguna otra, ni escribiendo directo en la tabla", async () => {
    const s = await setup();
    const id = await s.training();
    expect(await teams.saveAttendance(s.coach, id, [{ personId: s.ana, status: "present" }])).toBe(1);
    const foreign = await s.training(day(-1), {}, s.coordinator, s.other.id);
    expect(await code(s.training(day(1), {}, s.coach, s.other.id))).toBe("forbidden");
    expect(await code(teams.saveAttendance(s.coach, foreign, [{ personId: s.ana, status: "present" }]))).toBe("forbidden");
    expect(await code(teams.cancelActivity(s.coach, foreign, "Porque sí", false))).toBe("forbidden");
    const direct = await withContext(s.coach, (tx) => tx`update app.activities set place = 'Otra' where id = ${foreign}`);
    expect(direct.count).toBe(0);
    const insert = withContext(s.coach, (tx) => tx`insert into app.attendance (tenant_id, activity_id, person_id, status) values (${s.club.id}, ${foreign}, ${s.ana}, 'present')`);
    expect(await insert.then(() => "ok", (e: { code?: string }) => e.code)).toMatch(/42501|P0001/);
  });

  it("al sacarlo del cargo deja de poder, y sólo coordinación asigna", async () => {
    const s = await setup();
    const id = await s.training();
    expect(await code(teams.setCoach(s.coach, s.other.id, s.coach.userId!, true))).toBe("forbidden");
    await teams.setCoach(s.coordinator, s.team.id, s.coach.userId!, false);
    expect(await code(teams.saveAttendance(s.coach, id, [{ personId: s.ana, status: "present" }]))).toBe("forbidden");
    // Secretaría ve la agenda, pero no organiza ni puede quedar a cargo.
    expect((await teams.getActivity(s.secretary, id)).can_manage).toBe(false);
    expect(await code(s.training(day(2), {}, s.secretary))).toBe("forbidden");
    expect(await code(teams.setCoach(s.coordinator, s.team.id, s.secretary.userId!, true))).toBe("not_found");
  });

  it("quien entrena otra disciplina no ve nada", async () => {
    const s = await setup();
    const { context } = await s.club.member("coach", { sportId: await s.club.sport("Vóley") });
    const id = await s.training();
    expect(await code(teams.getActivity(context, id))).toBe("not_found");
    expect(await teams.listActivities(context, { view: "past" })).toEqual([]);
    expect((await teams.getTeam(context, s.team.id)).players).toEqual([]);
  });
});

describe("entrenamientos y asistencia", () => {
  it("la serie crea una por fecha, saltea horarios ocupados y no se duplica al repetir o en paralelo", async () => {
    const s = await setup();
    const from = "2027-03-01"; // lunes
    await s.training("2027-03-03");
    const series = { ...s.slot(from), days: [1, 3], until: "2027-03-14" };
    expect(await teams.createTrainings(s.coach, s.team.id, series)).toEqual({ created: 3, skipped: 1, taken: [] });
    expect(await teams.createTrainings(s.coach, s.team.id, series)).toEqual({ created: 0, skipped: 0, taken: [] });
    const both = await Promise.all([s.coach, s.second].map((c) => code(teams.createTrainings(c, s.team.id, { ...s.slot("2027-04-01"), days: [1, 3], until: "2027-04-30" }))));
    expect(both.sort()).toEqual(["activity_exists", "ok"]);
    expect(await code(s.training("2027-03-03"))).toBe("activity_exists");
    const [first] = await admin()<{ local: string }[]>`select to_char(starts_at at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD HH24:MI') as local
      from app.activities where series_id = ${series.id} order by starts_at limit 1`;
    expect(first!.local).toBe("2027-03-01 18:00");
  });

  it("suspender las que siguen respeta las anteriores y libera el horario", async () => {
    const s = await setup();
    const series = { ...s.slot("2027-03-01"), days: [1], until: "2027-03-29" };
    await teams.createTrainings(s.coach, s.team.id, series);
    const all = (await teams.listActivities(s.coach, { view: "upcoming", categoryId: s.team.id }));
    expect(all).toHaveLength(5);
    expect(await teams.cancelActivity(s.coach, all[2]!.id, "Obras en la cancha", true)).toBe(3);
    const after = await teams.listActivities(s.coach, { view: "upcoming", categoryId: s.team.id });
    expect(after.map((a) => a.status)).toEqual(["scheduled", "scheduled", "cancelled", "cancelled", "cancelled"]);
    expect(await code(s.training("2027-03-15"))).toBe("ok");
    expect(await code(teams.cancelActivity(s.coach, all[2]!.id, "Otra vez", false))).toBe("invalid_transition");
  });

  it("no se pasa lista antes de la fecha ni a quien no está inscripto, y el porcentaje cuenta lo registrado", async () => {
    const s = await setup();
    expect(await code(teams.saveAttendance(s.coach, await s.training(day(1)), [{ personId: s.ana, status: "present" }]))).toBe("activity_not_started");
    const id = await s.training();
    expect(await code(teams.saveAttendance(s.coach, id, [{ personId: await s.club.person("Ajena"), status: "present" }]))).toBe("player_not_eligible");
    const older = await s.training(day(-3));
    await teams.saveAttendance(s.coach, older, [{ personId: s.ana, status: "present" }, { personId: s.beto, status: "justified" }]);
    await teams.saveAttendance(s.coach, id, [{ personId: s.ana, status: "absent" }]);
    const { players } = await teams.getTeam(s.coach, s.team.id);
    expect(players.map((p) => [p.first_name, p.present, p.justified, p.sessions])).toEqual([["Ana", 1, 0, 2], ["Beto", 0, 1, 1], ["Cata", 0, 0, 0]]);
    const edit = { ...s.slot(day(-2)), id, opponent: null, competition: null };
    expect(await code(teams.updateActivity(s.coach, edit))).toBe("activity_recorded");
  });

  it("dos personas pasan lista a la vez sin borrarse, y se corrige a quien ya dejó la categoría", async () => {
    const s = await setup();
    const id = await s.training();
    await Promise.all([
      teams.saveAttendance(s.coach, id, [{ personId: s.ana, status: "present" }, { personId: s.beto, status: "present" }]),
      teams.saveAttendance(s.second, id, [{ personId: s.cata, status: "absent" }, { personId: s.beto, status: "present" }]),
    ]);
    expect((await teams.getActivity(s.coach, id)).people.map((p) => p.attendance)).toEqual(["present", "present", "absent"]);
    await admin()`update app.enrollments set status = 'cancelled', status_reason = 'Se mudó', ends_on = ${today()} where id = ${s.enrollments.ana}`;
    expect(await code(teams.saveAttendance(s.coach, id, [{ personId: s.ana, status: "justified" }]))).toBe("ok");
  });

  it("lo pendiente es lo que ya pasó sin asistencia o resultado, sólo de las categorías a cargo", async () => {
    const s = await setup();
    const id = await s.training();
    await s.training(day(1));
    await s.training(day(-1), {}, s.coordinator, s.other.id);
    expect((await teams.listActivities(s.coach, { view: "pending" })).map((a) => a.id)).toEqual([id]);
    await teams.saveAttendance(s.coach, id, [{ personId: s.ana, status: "present" }]);
    expect(await teams.listActivities(s.coach, { view: "pending" })).toEqual([]);
  });
});

describe("plantel y partidos", () => {
  it("un número de camiseta es de una sola persona, también a la vez, y se libera con la baja", async () => {
    const s = await setup();
    const profile = (enrollmentId: string, shirtNumber = 10) => ({ enrollmentId, shirtNumber, position: "Arquera", secondPosition: null, available: true });
    const results = await Promise.all([code(teams.saveProfile(s.coach, profile(s.enrollments.ana))), code(teams.saveProfile(s.second, profile(s.enrollments.beto)))]);
    expect(results.sort()).toEqual(["ok", "shirt_taken"]);
    const owner = (await teams.getTeam(s.coach, s.team.id)).players.find((p) => p.shirt_number === 10)!;
    await admin()`update app.enrollments set status = 'finished', status_reason = 'Baja', ends_on = ${today()} where id = ${owner.enrollment_id}`;
    expect(await code(teams.saveProfile(s.coach, profile(s.enrollments.cata)))).toBe("ok");
  });

  it("no se convoca a suspendidos ni a no disponibles, y un guardado viejo no pisa al nuevo", async () => {
    const s = await setup();
    const id = await s.match(day(3));
    await admin()`update app.enrollments set status = 'suspended', status_reason = 'Sanción' where id = ${s.enrollments.beto}`;
    await teams.saveProfile(s.coach, { enrollmentId: s.enrollments.cata, shirtNumber: null, position: null, secondPosition: null, available: false });
    expect(await code(teams.saveCallUp(s.coach, id, 1, [s.role(s.beto)]))).toBe("player_not_eligible");
    expect(await code(teams.saveCallUp(s.coach, id, 1, [s.role(s.cata)]))).toBe("player_not_eligible");
    const results = await Promise.all([s.coach, s.second].map((c) => code(teams.saveCallUp(c, id, 1, [s.role(s.ana, "starter")]))));
    expect(results.sort()).toEqual(["ok", "stale"]);
    await teams.saveCallUp(s.coach, id, 2, []);
    expect((await teams.getActivity(s.coach, id)).called).toBe(0);
  });

  it("avisa si falta el documento que pide la categoría, sin decir más y sin impedirlo", async () => {
    const s = await setup();
    const typeId = await s.club.typeId("document_types", "Apto médico");
    await admin()`update app.categories set match_document_id = ${typeId} where id = ${s.team.id}`;
    await admin()`insert into app.person_documents (tenant_id, person_id, document_type_id, status, issued_on, expires_on, uploaded_by, reviewed_by, reviewed_at)
      values (${s.club.id}, ${s.ana}, ${typeId}, 'approved', ${day(-300)}, ${day(2)}, ${s.secretary.userId!}, ${s.secretary.userId!}, now())`;
    const soon = await s.match(day(1));
    expect(await teams.saveCallUp(s.coach, soon, 1, [s.role(s.ana)])).toEqual({ called: 1 });
    // Vence antes del partido siguiente.
    const later = await s.match(day(5));
    expect(await teams.saveCallUp(s.coach, later, 1, [s.role(s.ana)])).toEqual({ warning: { names: ["Prueba, Ana"] } });
    expect(await teams.saveCallUp(s.coach, later, 1, [s.role(s.ana)], true)).toEqual({ called: 1 });
  });

  it("el resultado suma a la campaña, se corrige con rastro y no se carga antes de jugar", async () => {
    const s = await setup();
    const id = await s.match();
    await teams.saveCallUp(s.coach, id, 1, [s.role(s.ana, "starter"), s.role(s.beto, "substitute")]);
    const result = { id, version: 2, goalsFor: 2, goalsAgainst: 1 };
    expect(await code(teams.saveResult(s.coach, result, [s.stats(s.ana, 2), s.stats(s.beto, 1)]))).toBe("invalid_input");
    await teams.saveResult(s.coach, result, [s.stats(s.ana, 2)]);
    await teams.saveResult(s.coach, { ...result, version: 3, goalsAgainst: 2 }, [s.stats(s.ana, 1)]);
    const team = await teams.getTeam(s.coach, s.team.id);
    expect(team.record).toEqual({ played: 1, won: 0, drawn: 1, lost: 0, goals_for: 2, goals_against: 2 });
    expect(team.players[0]).toMatchObject({ matches: 1, goals: 1 });
    const [audit] = await admin()`select changes from app.audit_events where tenant_id = ${s.club.id} and action = 'match.result_corrected'`;
    expect(audit!.changes).toEqual({ before: "2-1", after: "2-2" });
    expect(await code(teams.cancelActivity(s.coach, id, "Se borra", false))).toBe("invalid_transition");
    const future = await s.match(day(4));
    expect(await code(teams.saveResult(s.coach, { id: future, version: 1, goalsFor: 1, goalsAgainst: 0 }, []))).toBe("activity_not_started");
  });

  it("descargar el plantel con documentos pide el permiso de exportar", async () => {
    const s = await setup();
    expect(await code(teams.exportSquad(s.coach, s.team.id))).toBe("forbidden");
    const { context } = await s.club.member("admin");
    expect(await teams.exportSquad(context, s.team.id)).toHaveLength(3);
  });
});

describe("portal", () => {
  it("la familia ve la agenda de los suyos y nada de otros chicos", async () => {
    const s = await setup();
    const family = await s.club.family();
    await s.enroll(family.dependentId);
    const past = await s.training();
    await teams.saveAttendance(s.coach, past, [{ personId: s.ana, status: "absent" }, { personId: family.dependentId, status: "present" }]);
    const next = await s.match(day(3));
    await teams.saveCallUp(s.coach, next, 1, [s.role(s.ana), s.role(family.dependentId, "starter")]);
    await s.training(day(3), { time: "09:00" }, s.coordinator, s.other.id);
    const tutor = family.tutor.context;
    const agenda = await teams.listFamilyAgenda(tutor);
    expect(agenda.map((a) => [a.id, a.person_id, a.attendance, a.role])).toEqual([[past, family.dependentId, "present", null], [next, family.dependentId, null, "starter"]]);
    expect(await teams.getAttendanceSummary(tutor, family.dependentId)).toMatchObject([{ present: 1, absent: 0, justified: 0 }]);
    for (const table of ["attendance", "match_players"]) {
      const rows = await withContext(tutor, (tx) => tx<{ person_id: string }[]>`select person_id from ${tx(`app.${table}`)}`);
      expect(rows.map((r) => r.person_id)).toEqual([family.dependentId]);
    }
    await teams.updateActivity(s.coach, { ...s.slot(day(4)), id: next, opponent: "Club del Parque", competition: null, side: "home" });
    expect((await teams.listFamilyAgenda(tutor)).at(-1)).toMatchObject({ date: day(4), rescheduled: true });
    await admin()`update app.guardianships set revoked_at = now(), revoked_by = ${family.staff.id} where id = ${family.guardianshipId}`;
    expect(await teams.listFamilyAgenda(tutor)).toEqual([]);
  });
});
