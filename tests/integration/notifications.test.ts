import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import { addDays } from "@/modules/facilities/slots";
import * as notifications from "@/modules/notifications/service";
import { sendQueued } from "@/modules/notifications/worker";
import * as teams from "@/modules/teams/service";
import { admin, createClub } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
const day = (offset: number) => addDays(today(), offset);
const nobody = { userId: null, tenantId: null };

async function setup() {
  const club = await createClub();
  const sportId = await club.sport("Fútbol");
  const team = await club.category({ sportId });
  const [boss, coordinator, family, other] = await Promise.all([club.member("admin"), club.member("coordinator", { sportId }), club.family(), club.family()]);
  await admin()`insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on) values (${club.id}, ${family.dependentId}, ${team.id}, ${sportId}, 'active', ${day(-60)})`;
  const message = (kind: "club" | "staff" | "sport" | "category" | "family", id: string | null = null) => ({ id: randomUUID(), title: "Fiesta del club", body: "Los esperamos el sábado.", audience: { kind, id }, byEmail: true });
  const inbox = async (c: typeof boss.context) => (await notifications.getInbox(c)).items;
  const queue = () => admin()<{ id: string; status: string; attempts: number }[]>`select id, status, attempts from app.deliveries where tenant_id = ${club.id} order by created_at, id`;
  return { club, sportId, team, boss: boss.context, coordinator: coordinator.context, tutor: family.tutor, family, stranger: other.tutor.context, message, inbox, queue };
}
type Setup = Awaited<ReturnType<typeof setup>>;
const mine = <T extends { to: string }>(s: Setup, sent: T[]) => sent.filter((m) => m.to === s.tutor.email);
/** La cola es de todos los clubes y otras pruebas corren a la vez: se acelera y se mira sólo lo propio. */
const drain = async (send: Parameters<typeof sendQueued>[0]) => { for (let i = 0; i < 20 && Object.values(await sendQueued(send, 100)).some((n) => n > 0); i++); };

describe("comunicados", () => {
  it("llega sólo al segmento, muestra a cuántos no llega y no se duplica", async () => {
    const s = await setup();
    const lonely = await s.club.person("Sin cuenta");
    await admin()`insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on) values (${s.club.id}, ${lonely}, ${s.team.id}, ${s.sportId}, 'active', ${day(-60)})`;
    expect(await notifications.previewAudience(s.boss, { kind: "category", id: s.team.id })).toEqual({ name: "Fútbol Sub-13", accounts: 1, unreached: 1 });
    const m = s.message("category", s.team.id);
    expect(await Promise.all([notifications.publishAnnouncement(s.boss, m), notifications.publishAnnouncement(s.boss, m)])).toEqual([1, 1]);
    expect((await s.inbox(s.tutor.context)).map((n) => [n.title, n.unread, n.path])).toEqual([["Fiesta del club", true, `/portal/${s.club.slug}/inbox`]]);
    expect(await s.inbox(s.stranger)).toEqual([]);
    const { id } = (await s.inbox(s.tutor.context))[0]!;
    expect(await code(notifications.openNotification(s.stranger, id))).toBe("not_found");
    await notifications.openNotification(s.tutor.context, id);
    expect((await notifications.listAnnouncements(s.boss))[0]).toMatchObject({ recipients: 1, opened: 1, queued: 1, target_name: "Fútbol Sub-13" });
  });

  it("coordinación escribe sólo a su disciplina, y las familias a nadie", async () => {
    const s = await setup();
    const foreign = await s.club.category();
    expect(await code(notifications.publishAnnouncement(s.coordinator, s.message("club")))).toBe("forbidden");
    expect(await code(notifications.publishAnnouncement(s.coordinator, s.message("category", foreign.id)))).toBe("forbidden");
    expect(await code(notifications.publishAnnouncement(s.coordinator, s.message("sport", s.sportId)))).toBe("ok");
    expect(await code(notifications.publishAnnouncement(s.tutor.context, s.message("sport", s.sportId)))).toBe("forbidden");
    expect((await notifications.listAudiences(s.coordinator)).map((a) => a.label)).toEqual(["Disciplina: Fútbol", "Categoría: Fútbol Sub-13"]);
    await notifications.publishAnnouncement(s.boss, s.message("staff"));
    expect(await notifications.listAnnouncements(s.coordinator)).toHaveLength(1);
    expect(await code(notifications.publishAnnouncement(s.boss, s.message("category", randomUUID())))).toBe("not_found");
    expect(await code(notifications.publishAnnouncement(s.boss, s.message("category", foreign.id)))).toBe("audience_empty");
  });

  it("retirarlo lo saca de la bandeja y frena el correo que no salió", async () => {
    const s = await setup();
    const m = s.message("sport", s.sportId);
    await notifications.publishAnnouncement(s.boss, m);
    await notifications.withdrawAnnouncement(s.boss, m.id, "Fecha equivocada");
    expect(await s.inbox(s.tutor.context)).toEqual([]);
    expect(await notifications.countUnread(s.tutor.context)).toBe(0);
    expect((await s.queue()).map((d) => d.status)).toEqual(["cancelled"]);
  });
});

describe("cola de correos", () => {
  it("dos procesos a la vez no mandan el mismo correo dos veces, y se respeta la preferencia", async () => {
    const s = await setup();
    for (let i = 0; i < 5; i++) await notifications.publishAnnouncement(s.boss, s.message("sport", s.sportId));
    await notifications.savePreferences(s.tutor.context, ["schedule"]);
    await notifications.publishAnnouncement(s.boss, s.message("sport", s.sportId));
    expect(await s.queue()).toHaveLength(5);
    expect(await notifications.countUnread(s.tutor.context)).toBe(6);
    const sent: { id: string; to: string; text: string }[] = [];
    await Promise.all([1, 2, 3].map(() => drain(async (m) => { sent.push(m); })));
    expect(mine(s, sent)).toHaveLength(5);
    expect(new Set(mine(s, sent).map((m) => m.id)).size).toBe(5);
    expect((await s.queue()).every((d) => d.status === "sent" && d.attempts === 1)).toBe(true);
  });

  it("si falla reintenta más tarde y después de cinco veces lo deja como fallido", async () => {
    const s = await setup();
    await notifications.publishAnnouncement(s.boss, s.message("sport", s.sportId));
    const fail = async (m: { to: string }) => { if (m.to === s.tutor.email) throw new Error("Sin conexión"); };
    for (let i = 1; i <= 5; i++) {
      await drain(fail);
      expect((await s.queue())[0]).toMatchObject({ status: i < 5 ? "queued" : "failed", attempts: i });
      // Hasta que pase la espera no se vuelve a intentar.
      await drain(fail);
      expect((await s.queue())[0]!.attempts).toBe(i);
      await admin()`update app.deliveries set next_attempt_at = now() - interval '1 hour' where tenant_id = ${s.club.id}`;
    }
  });

  it("nadie con sesión puede vaciar la cola ni correr los procesos", async () => {
    const s = await setup();
    for (const call of ["claim_deliveries(10)", "queue_due_reminders()", "expire_all_reservations()"]) {
      expect(await code(withContext(s.boss, (tx) => tx.unsafe(`select * from app.${call}`)))).toBe("forbidden");
    }
  });
});

describe("avisos automáticos", () => {
  it("cambiar o suspender avisa una vez a la familia, sin nombres, y no a quien lo hizo", async () => {
    const s = await setup();
    const slot = { date: "2027-03-01", time: "18:00", minutes: 90, resourceId: null, place: "Cancha 1", notes: null };
    await teams.createTrainings(s.coordinator, s.team.id, { ...slot, id: randomUUID(), days: [1], until: "2027-03-29" });
    const [first, second] = await teams.listActivities(s.coordinator, { view: "upcoming" });
    await teams.updateActivity(s.coordinator, { ...slot, id: first!.id, time: "19:00", opponent: null, competition: null });
    await teams.updateActivity(s.coordinator, { ...slot, id: first!.id, time: "19:00", opponent: null, competition: null });
    await teams.cancelActivity(s.coordinator, second!.id, "Obras de la municipalidad", true);
    const items = await s.inbox(s.tutor.context);
    expect(items.map((n) => n.title).sort()).toEqual(["Cambió la agenda de Fútbol Sub-13", "Se suspendió una actividad de Fútbol Sub-13"]);
    expect(items.find((n) => n.title.startsWith("Cambió"))!.body).toContain("del 01/03 a las 18:00 pasa al 01/03 a las 19:00, en Cancha 1");
    expect(JSON.stringify(items)).not.toMatch(/Menor|Tutora/);
    expect([await s.inbox(s.stranger), await s.inbox(s.coordinator)]).toEqual([[], []]);
  });

  it("recuerda la cuota antes de vencer una sola vez, sin importes, y no si ya está paga", async () => {
    const s = await setup();
    const charge = (dueOn: string, voided = false) => admin()`insert into app.charges (tenant_id, person_id, kind, description, source_id, gross_minor, due_on, created_by, voided_at, void_reason)
      values (${s.club.id}, ${s.family.dependentId}, 'manual', 'Cuota', ${randomUUID()}, 987600, ${dueOn}, ${s.boss.userId!}, ${voided ? new Date() : null}, ${voided ? "Anulada" : null})`;
    await charge(day(3)); await charge(day(3)); await charge(day(10)); await charge(day(-1), true);
    await Promise.all([1, 2].map(() => withContext(nobody, (tx) => tx`select app.queue_due_reminders()`)));
    const items = await s.inbox(s.tutor.context);
    expect(items.map((n) => n.title)).toEqual(["Tenés una cuota por vencer"]);
    expect(items[0]!.body).not.toMatch(/9\.?876|Menor/);
  });
});
