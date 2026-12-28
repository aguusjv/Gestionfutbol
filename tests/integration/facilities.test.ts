import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type Context, withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import * as facilities from "@/modules/facilities/service";
import type { ResourceInput } from "@/modules/facilities/schema";
import { addDays, instant } from "@/modules/facilities/slots";
import * as payments from "@/modules/payments/service";
import * as teams from "@/modules/teams/service";
import { admin, createClub } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
const day = (offset: number) => addDays(today(), offset);
const allDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "08:00", closes: "24:00" }));

async function setup(options: Partial<ResourceInput> = {}) {
  const club = await createClub();
  const [branch] = await admin()<{ id: string }[]>`insert into app.branches (tenant_id, name) values (${club.id}, 'Sede') returning id`;
  const [{ context: boss }, { context: secretary }, family] = await Promise.all([club.member("admin"), club.member("secretary"), club.family()]);
  const typeId = await club.typeId("membership_types", "Activo");
  const join = (personId: string, n: number) => admin()`insert into app.memberships (tenant_id, person_id, membership_type_id, member_number, starts_on, created_by) values (${club.id}, ${personId}, ${typeId}, ${n}, '2026-01-01', ${boss.userId!})`;
  await join(family.guardianId, 1);
  const space = async (name: string, extra: Partial<ResourceInput> = {}) => {
    const input: ResourceInput = { id: randomUUID(), branchId: branch!.id, name, kind: "court", capacity: null, rentable: true, inPortal: true, membersOnly: false, slotMinutes: 60, maxSlots: 3, memberPrice: 10_001n, guestPrice: 20_000n,
      depositPercent: 0, holdHours: 24, cancelHours: 24, lateFeePercent: 50, daysAhead: 30, maxOpen: 3, hours: allDay, ...options, ...extra };
    await facilities.saveResource(boss, input);
    return input.id;
  };
  const court = await space("Cancha 1");
  const request = (date = day(3), time = "18:00", extra = {}) => ({ id: randomUUID(), resourceId: court, personId: family.guardianId, date, time, slots: 1, notes: null, until: undefined as string | undefined, ...extra });
  const book = async (context: Context, r = request()) => {
    const quote = await facilities.quoteReservation(context, r);
    await facilities.createReservation(context, r, quote.price_minor);
    return r.id;
  };
  const row = async (id: string) => (await admin()<{ status: string; charge_id: string | null; fee_charge_id: string | null }[]>`select status, charge_id, fee_charge_id from app.reservations where id = ${id}`)[0]!;
  const pay = async (amount: bigint) => {
    const [cash] = await payments.listCashAccounts(boss);
    const input = { payerId: family.guardianId, amount, method: "cash" as const, cashAccountId: cash!.id, paidOn: today(), reference: null, key: randomUUID(), chargeIds: [] };
    const plan = await payments.registerPayment(boss, input, null);
    return payments.registerPayment(boss, input, "plan" in plan ? plan.plan.signature : null);
  };
  const account = async () => { const a = await payments.getAccount(boss, family.guardianId); return [a.balance, a.credit]; };
  const team = await club.category();
  const training = (date: string, time: string, extra = {}) => ({ id: randomUUID(), date, time, minutes: 90, resourceId: court, place: null, notes: null, days: [] as number[], ...extra });
  return { club, boss, secretary, tutor: family.tutor.context, me: family.guardianId, child: family.dependentId, court, space, request, book, row, pay, account, team, training, join };
}

describe("T15 · un espacio no se ocupa dos veces", () => {
  it("de varias reservas simultáneas entra una sola", async () => {
    const s = await setup();
    const results = await Promise.all([s.tutor, s.secretary, s.boss, s.secretary].map((c) => code(s.book(c))));
    expect(results.sort()).toEqual(["ok", "slot_taken", "slot_taken", "slot_taken"]);
    const [n] = await admin()`select (select count(*)::int from app.occupancies where resource_id = ${s.court}) as busy, (select count(*)::int from app.charges where tenant_id = ${s.club.id}) as charges`;
    // La que perdió tampoco dejó un cargo.
    expect(n).toEqual({ busy: 1, charges: 1 });
  });

  it("el mismo envío repetido no reserva ni cobra dos veces", async () => {
    const s = await setup();
    const r = s.request();
    expect(await Promise.all([code(s.book(s.secretary, r)), code(s.book(s.secretary, r))])).toEqual(["ok", "ok"]);
    expect(await admin()`select 1 from app.charges where tenant_id = ${s.club.id}`).toHaveLength(1);
  });

  it("entrenamientos, partidos, bloqueos y reservas compiten por el mismo lugar, y tocar el borde se permite", async () => {
    const s = await setup();
    await teams.createTrainings(s.boss, s.team.id, s.training(day(3), "18:00"));
    expect(await code(s.book(s.tutor, s.request(day(3), "19:00")))).toBe("slot_taken");
    expect(await code(s.book(s.secretary, s.request(day(3), "19:30")))).toBe("ok");
    expect(await code(s.book(s.tutor, s.request(day(3), "17:00")))).toBe("ok");
    const other = await s.club.category();
    expect(await code(teams.createMatch(s.boss, other.id, { ...s.training(day(3), "20:00"), opponent: "Rival", competition: null, side: "home" }))).toBe("slot_taken");
    // De visitante no usa el espacio propio.
    expect(await code(teams.createMatch(s.boss, other.id, { ...s.training(day(3), "20:00"), opponent: "Rival", competition: null, side: "away" }))).toBe("ok");
    const block = { id: randomUUID(), resourceId: s.court, kind: "maintenance" as const, title: "Resembrado", date: day(3), time: "08:00", endDate: day(5), endTime: "12:00" };
    expect(await code(facilities.createBlock(s.boss, block))).toBe("slot_taken");
    await facilities.createBlock(s.boss, { ...block, date: day(4) });
    expect(await code(s.book(s.tutor, s.request(day(4), "18:00")))).toBe("slot_taken");
    await facilities.removeBlock(s.boss, (await facilities.getResource(s.boss, s.court)).blocks[0]!.id);
    expect(await code(s.book(s.tutor, s.request(day(4), "18:00")))).toBe("ok");
  });

  it("una serie saltea sólo los días ocupados; suspender o mover libera el lugar", async () => {
    const s = await setup();
    await s.book(s.secretary, s.request("2027-03-08", "18:00", {}));
    const series = s.training("2027-03-01", "18:00", { days: [1], until: "2027-03-15" });
    expect(await teams.createTrainings(s.boss, s.team.id, series)).toEqual({ created: 2, skipped: 0, taken: ["2027-03-08"] });
    const [first] = await teams.listActivities(s.boss, { view: "upcoming", categoryId: s.team.id });
    expect(first).toMatchObject({ place: "Cancha 1", rescheduled: false });
    expect(await code(s.book(s.secretary, s.request("2027-03-01", "18:00")))).toBe("slot_taken");
    await teams.updateActivity(s.boss, { ...s.training("2027-03-01", "20:00"), id: first!.id, opponent: null, competition: null });
    expect(await code(s.book(s.secretary, s.request("2027-03-01", "18:00")))).toBe("ok");
    await teams.cancelActivity(s.boss, first!.id, "Lluvia", false);
    expect(await code(s.book(s.secretary, s.request("2027-03-01", "20:00")))).toBe("ok");
    const weekly = await facilities.createReservation(s.secretary, s.request("2027-03-01", "18:00", { until: "2027-03-22" }), 10_001n);
    expect(weekly).toEqual({ status: "confirmed", created: 1, taken: ["2027-03-01", "2027-03-08", "2027-03-15"] });
  });

  it("si está ocupado, explica y propone otra hora u otro espacio", async () => {
    const s = await setup();
    await s.space("Cancha 2");
    await s.space("Salón", { kind: "room" });
    const r = s.request();
    await s.book(s.secretary, r);
    const error = await facilities.withAlternatives(s.tutor, { ...r, minutes: 60 }, () => s.book(s.tutor, s.request()), true).catch((e: Error) => e.message);
    expect(error).toBe("Cancha 1 ya está ocupado en ese horario. Ese día tiene libre a las 16:00, 17:00, 19:00. A esa hora está libre: Cancha 2.");
  });
});

describe("condiciones, seña y cancelación", () => {
  it("cobra según sea socio y rechaza un precio que cambió", async () => {
    const s = await setup({ depositPercent: 50 });
    const q = await facilities.quoteReservation(s.tutor, s.request(undefined, undefined, { slots: 3 }));
    // 30.003 centavos: la mitad se redondea sin perder centavos.
    expect(q).toMatchObject({ is_member: true, price_minor: 30_003n, deposit_minor: 15_002n, late_fee_minor: 15_002n });
    const guest = await s.club.person("Invitada");
    expect(await facilities.quoteReservation(s.secretary, s.request(undefined, undefined, { personId: guest }))).toMatchObject({ is_member: false, price_minor: 20_000n });
    expect(await code(facilities.createReservation(s.tutor, s.request(), 1n))).toBe("price_changed");
  });

  it("el portal respeta horario, grilla, anticipación, socios y máximo; y sólo reserva a nombre propio", async () => {
    const s = await setup({ maxOpen: 1 });
    expect(await code(s.book(s.tutor, s.request(day(3), "07:00")))).toBe("outside_hours");
    expect(await code(s.book(s.tutor, s.request(day(3), "18:30")))).toBe("outside_hours");
    expect(await code(s.book(s.tutor, s.request(day(3), "23:00", { slots: 2 })))).toBe("outside_hours");
    expect(await code(s.book(s.tutor, s.request(day(31))))).toBe("too_far_ahead");
    expect(await code(s.book(s.tutor, s.request(day(-1))))).toBe("slot_past");
    expect(await code(s.book(s.tutor, s.request(day(3), "18:00", { slots: 4 })))).toBe("slots_invalid");
    expect(await code(s.book(s.tutor, s.request(day(3), "18:00", { personId: s.child })))).toBe("forbidden");
    // Dos a la vez en horarios distintos: el máximo también se respeta.
    const both = await Promise.all(["10:00", "12:00"].map((t) => code(s.book(s.tutor, s.request(day(3), t)))));
    expect(both.sort()).toEqual(["ok", "too_many_open"]);
    const private_ = await s.space("Quincho", { membersOnly: true });
    expect(await code(s.book(s.secretary, s.request(day(3), "18:00", { resourceId: private_, personId: s.child })))).toBe("members_only");
    const internal = await s.space("Gimnasio", { inPortal: false });
    expect(await code(s.book(s.tutor, s.request(day(3), "18:00", { resourceId: internal })))).toBe("resource_inactive");
  });

  it("queda pendiente hasta cubrir la seña, y un pago menor no alcanza", async () => {
    const s = await setup({ depositPercent: 50 });
    const id = await s.book(s.tutor);
    expect((await s.row(id)).status).toBe("pending");
    await s.pay(5_000n);
    expect((await s.row(id)).status).toBe("pending");
    await s.pay(1n);
    expect((await s.row(id)).status).toBe("confirmed");
    expect(await s.account()).toEqual([5_000n, 0n]);
  });

  it("sin seña a tiempo vence sola: libera el horario y lo pagado queda a favor", async () => {
    const s = await setup({ depositPercent: 50 });
    const r = s.request();
    await s.book(s.tutor, r);
    await s.pay(1_000n);
    await admin()`update app.reservations set expires_at = now() - interval '1 minute' where id = ${r.id}`;
    expect(await code(facilities.cancelReservation(s.tutor, r.id, null))).toBe("reservation_expired");
    // Otra persona la toma sin que nadie haya corrido un proceso.
    const results = await Promise.all([s.secretary, s.boss].map((c) => code(s.book(c))));
    expect(results.sort()).toEqual(["ok", "slot_taken"]);
    expect((await s.row(r.id)).status).toBe("expired");
    const [, credit] = await s.account();
    expect(credit).toBe(1_000n);
    // El pago que llega tarde no recupera el lugar vendido.
    await s.pay(9_000n);
    expect((await s.row(r.id)).status).toBe("expired");
  });

  it("en plazo cancela sin costo; fuera de plazo cobra lo pactado con lo ya pagado", async () => {
    const s = await setup();
    const early = await s.book(s.tutor, s.request(day(3)));
    await s.pay(10_001n);
    expect(await facilities.cancelReservation(s.tutor, early, null)).toBe(0n);
    expect(await s.account()).toEqual([0n, 10_001n]);
    expect(await code(facilities.cancelReservation(s.tutor, early, null))).toBe("invalid_transition");
    const late = await s.book(s.tutor, s.request(day(1), "00:00", { time: "08:00" }));
    await admin()`update app.reservations set cancel_until = now() - interval '1 hour' where id = ${late}`;
    await payments.applyCredit(s.boss, s.me);
    expect(await facilities.cancelReservation(s.tutor, late, null)).toBe(5_001n);
    expect(await s.account()).toEqual([0n, 5_000n]);
    expect((await s.row(late)).fee_charge_id).not.toBeNull();
    const waived = await s.book(s.secretary, s.request(day(1), "10:00"));
    await admin()`update app.reservations set cancel_until = now() - interval '1 hour' where id = ${waived}`;
    expect(await code(facilities.cancelReservation(s.secretary, waived, null, true))).toBe("reason_required");
    expect(await facilities.cancelReservation(s.secretary, waived, "Se cortó la luz", true)).toBe(0n);
  });

  it("dos cancelaciones a la vez cobran una sola vez", async () => {
    const s = await setup();
    const id = await s.book(s.tutor);
    await admin()`update app.reservations set cancel_until = now() - interval '1 hour' where id = ${id}`;
    const results = await Promise.all([code(facilities.cancelReservation(s.tutor, id, null)), code(facilities.cancelReservation(s.secretary, id, "Avisó por teléfono"))]);
    expect(results.sort()).toEqual(["invalid_transition", "ok"]);
    expect((await s.account())[0]).toBe(5_001n);
  });

  it("reprogramar conserva precio y libera el horario; la ausencia no devuelve el cargo", async () => {
    const s = await setup();
    const id = await s.book(s.tutor);
    await s.book(s.secretary, s.request(day(4), "18:00"));
    const move = (time: string, date = day(4)) => facilities.moveReservation(s.secretary, { id, resourceId: s.court, date, time });
    expect(await code(move("18:00"))).toBe("slot_taken");
    expect(await code(move("23:30"))).toBe("outside_hours");
    await move("19:00");
    expect(await facilities.getReservation(s.secretary, id)).toMatchObject({ date: day(4), time: "19:00", end_time: "20:00", price_minor: 10_001n, status: "confirmed" });
    expect(await code(s.book(s.secretary, s.request()))).toBe("ok");
    expect(await code(facilities.markNoShow(s.secretary, id))).toBe("invalid_transition");
    await admin()`update app.reservations set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = ${id}`;
    expect((await facilities.getReservation(s.secretary, id)).status).toBe("completed");
    await facilities.markNoShow(s.secretary, id);
    expect((await s.account())[0]).toBe(30_003n);
  });
});

describe("quién ve y quién hace", () => {
  it("la familia ve lo suyo y sólo horarios ocupados del resto", async () => {
    const s = await setup();
    await s.book(s.secretary, s.request(day(3), "18:00", { personId: s.child }));
    const stranger = await s.club.person("Ajena");
    await s.book(s.secretary, s.request(day(3), "20:00", { personId: stranger }));
    await s.book(s.tutor, s.request(day(3), "10:00"));
    expect((await facilities.listMyReservations(s.tutor)).map((r) => r.time)).toEqual(["10:00"]);
    const own = await withContext(s.tutor, (tx) => tx<{ person_id: string }[]>`select person_id from app.reservations`);
    expect(new Set(own.map((r) => r.person_id))).toEqual(new Set([s.me, s.child]));
    expect(await facilities.getCalendar(s.tutor, day(3), day(3))).toEqual([]);
    const free = (await facilities.getAvailability(s.tutor, day(3)))[0]!.free;
    expect(free).not.toContain("20:00");
    expect(free).toContain("21:00");
    const [mine] = await facilities.listMyReservations(s.tutor);
    for (const act of [() => facilities.confirmReservation(s.tutor, mine!.id, "Porque sí"), () => facilities.markNoShow(s.tutor, mine!.id), () => facilities.listReservations(s.tutor, "upcoming")]) {
      expect(await code(act())).toMatch(/forbidden|not_found/);
    }
  });

  it("quien entrena ve el calendario sin nombres, y no configura ni reserva", async () => {
    const s = await setup();
    const { context: coach } = await s.club.member("coach", { sportId: s.team.sportId });
    await s.book(s.tutor);
    expect((await facilities.getCalendar(coach, day(3), day(3))).map((i) => i.title)).toEqual(["Reserva"]);
    expect((await facilities.getCalendar(s.secretary, day(3), day(3))).map((i) => i.title)).toEqual(["Prueba, Tutora"]);
    expect(await code(s.book(coach, s.request(day(5))))).toBe("forbidden");
    expect(await code(facilities.setResourceActive(coach, s.court, false))).toBe("forbidden");
    const direct = withContext(coach, (tx) => tx`insert into app.occupancies (tenant_id, resource_id, kind, source_id, starts_at, ends_at) values (${s.club.id}, ${s.court}, 'block', ${randomUUID()}, ${instant(day(6), "10:00")}, ${instant(day(6), "11:00")})`);
    expect(await code(direct)).toBe("forbidden");
    const price = withContext(s.secretary, (tx) => tx`update app.reservations set price_minor = 0`);
    expect(await code(price)).toBe("forbidden");
  });

  it("otro club no ve, no reserva ni ocupa espacios ajenos", async () => {
    const [a, b] = await Promise.all([setup(), setup()]);
    const id = await b.book(b.tutor);
    expect(await code(a.book(a.secretary, a.request(day(3), "10:00", { resourceId: b.court })))).toBe("not_found");
    expect(await code(facilities.getReservation(a.boss, id))).toBe("not_found");
    expect(await code(facilities.cancelReservation(a.boss, id, "Ajena"))).toBe("not_found");
    expect(await code(teams.createTrainings(a.boss, a.team.id, { ...a.training(day(3), "10:00"), resourceId: b.court }))).toBe("resource_inactive");
    expect(await code(a.book(a.secretary, { ...a.request(), id }))).toBe("stale");
    expect((await facilities.listResources(a.boss)).map((r) => r.id)).toEqual([a.court]);
  });
});
