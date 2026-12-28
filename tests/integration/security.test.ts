import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import * as identity from "@/modules/identity/service";
import { sendAlerts } from "@/modules/notifications/worker";
import * as operations from "@/modules/operations/service";
import { admin, createClub, createUser, type RoleKey } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
const state = async (userId: string, session: string) =>
  (await withContext({ userId, tenantId: null }, (tx) => tx`select * from app.my_session(${session}::uuid)`))[0];
const openSession = async (userId: string, aal: "aal1" | "aal2" = "aal1") => {
  const id = randomUUID();
  await admin()`insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (${id}, ${userId}, now(), now(), ${aal})`;
  return id;
};
const addFactor = (userId: string) => admin()`insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  values (${randomUUID()}, ${userId}, 'Teléfono', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXP')`;

describe("segundo factor", () => {
  it("lo necesitan los roles que manejan datos o dinero, y quien opera la plataforma", async () => {
    const club = await createClub();
    const needs = async (role?: RoleKey) => { const { id } = await club.member(role); return (await state(id, await openSession(id)))!.required; };
    for (const role of ["admin", "secretary", "treasurer", "board", "auditor"] as const) expect(await needs(role), role).toBe(true);
    for (const role of ["coach", "gatekeeper", "committee", undefined] as const) expect(await needs(role), role).toBe(false);
    const operator = await createUser();
    await admin()`insert into app.platform_admins (user_id) values (${operator.id})`;
    expect((await state(operator.id, await openSession(operator.id)))!.required).toBe(true);
    await admin()`delete from app.platform_admins where user_id = ${operator.id}`;
    // Sin acceso al club, el rol viejo ya no obliga.
    const former = await club.member("treasurer");
    await admin()`update app.tenant_users set status = 'revoked' where user_id = ${former.id}`;
    expect((await state(former.id, await openSession(former.id)))!.required).toBe(false);
  });

  it("una sesión cerrada, vencida o ajena no vale aunque el JWT siga vigente", async () => {
    const [user, other] = await Promise.all([createUser(), createUser()]);
    const session = await openSession(user.id, "aal2");
    expect(await state(user.id, session)).toMatchObject({ verified: true, enrolled: false });
    expect(await state(other.id, session)).toBeUndefined();
    await admin()`update auth.sessions set not_after = now() - interval '1 minute' where id = ${session}`;
    expect(await state(user.id, session)).toBeUndefined();
    await admin()`delete from auth.sessions where id = ${session}`;
    expect(await state(user.id, session)).toBeUndefined();
  });

  it("un código de respaldo sirve una vez, sólo a su dueño, y cierra las otras sesiones", async () => {
    const [user, other] = await Promise.all([createUser(), createUser()]);
    expect(await code(identity.renewRecoveryCodes(user.id))).toBe("invalid_transition");
    await addFactor(user.id);
    const [mine, stolen] = await Promise.all([openSession(user.id), openSession(user.id, "aal2")]);
    const old = await identity.renewRecoveryCodes(user.id);
    const codes = await identity.renewRecoveryCodes(user.id);
    expect(await identity.countRecoveryCodes(user.id)).toBe(10);
    expect(await identity.redeemRecoveryCode(user.id, mine, old[0]!)).toBe(false);
    expect(await identity.redeemRecoveryCode(other.id, mine, codes[0]!)).toBe(false);
    const tries = await Promise.all([1, 2, 3].map(() => identity.redeemRecoveryCode(user.id, mine, codes[0]!)));
    expect(tries.filter(Boolean)).toHaveLength(1);
    expect(await state(user.id, mine)).toMatchObject({ enrolled: false });
    expect(await state(user.id, stolen)).toBeUndefined();
    expect(await identity.countRecoveryCodes(user.id)).toBe(0);
    // La base no guarda los códigos.
    expect(await code(withContext({ userId: user.id, tenantId: null }, (tx) => tx`select * from app.mfa_recovery_codes`))).toBe("forbidden");
  });

  it("para quitarlo hace falta la sesión verificada propia", async () => {
    const [user, other] = await Promise.all([createUser(), createUser()]);
    await addFactor(user.id);
    const [weak, strong, foreign] = await Promise.all([openSession(user.id), openSession(user.id, "aal2"), openSession(other.id, "aal2")]);
    expect(await code(identity.removeOwnMfa(user.id, weak))).toBe("forbidden");
    expect(await code(identity.removeOwnMfa(user.id, foreign))).toBe("forbidden");
    expect(await code(identity.removeOwnMfa(user.id, strong))).toBe("ok");
    expect(await state(user.id, strong)).toMatchObject({ enrolled: false });
  });

  it("quien administra lo quita con motivo, nunca a sí mismo ni a alguien de otro club", async () => {
    const [club, second] = await Promise.all([createClub(), createClub()]);
    const [boss, clerk, target, shared, foreign] = await Promise.all([club.member("admin"), club.member("secretary"), club.member("treasurer"), club.member("board"), second.member("admin")]);
    await admin()`insert into app.tenant_users (tenant_id, user_id) values (${second.id}, ${shared.id})`;
    await Promise.all([boss, target, shared, foreign].map((u) => addFactor(u.id)));
    const session = await openSession(target.id, "aal2");
    const reset = (who: typeof boss, id: string, reason = "Perdió el teléfono") => code(identity.resetMfa(who.context, id, reason));
    expect(await reset(clerk, target.id)).toBe("forbidden");
    expect(await reset(boss, boss.id)).toBe("own_access");
    expect(await reset(boss, foreign.id)).toBe("not_found");
    expect(await reset(boss, shared.id)).toBe("mfa_other_club");
    expect(await reset(boss, target.id, " ")).toBe("reason_required");
    expect((await identity.listUsers(boss.context)).find((u) => u.user_id === target.id)).toMatchObject({ needs_mfa: true, has_mfa: true });
    expect(await reset(boss, target.id)).toBe("ok");
    expect(await state(target.id, session)).toBeUndefined();
    expect((await identity.listUsers(boss.context)).find((u) => u.user_id === target.id)).toMatchObject({ has_mfa: false });
    const [log] = await admin()`select action, reason from app.audit_events where tenant_id = ${club.id} and entity_id = ${target.id}`;
    expect(log).toMatchObject({ action: "mfa.reset", reason: "Perdió el teléfono" });
  });
});

/** Las alertas son una sola lista para toda la plataforma: estas pruebas van en orden. */
describe("alertas y estado", () => {
  it("agrupa los errores, abre una alerta por problema, avisa una vez y la cierra sola", async () => {
    const sql = admin();
    const place = `/prueba/${randomUUID()}`;
    const operator = await createUser("Operadora Prueba");
    await sql`insert into app.platform_admins (user_id) values (${operator.id})`;
    await sql`delete from app.alerts`;
    await operations.beat("backup", true);
    await Promise.all(Array.from({ length: 6 }, () => operations.recordError("action_failed", "TypeError", place, "abc")));
    const sent: { to: string; text: string }[] = [];
    await expect(sendAlerts(async () => { throw new Error("Sin conexión"); })).rejects.toThrow();
    // Si el aviso no salió, se reintenta; una vez avisada no se repite.
    await sendAlerts(async (m) => { sent.push(m); });
    await sendAlerts(async (m) => { sent.push(m); });
    expect(sent.filter((m) => m.to === operator.email && m.text.includes("Errores del sistema"))).toHaveLength(1);

    const status = await operations.getStatus(operator.id);
    expect(status.errors.find((e) => e.place === place)).toMatchObject({ hits: 6, kind: "TypeError", last_code: "abc" });
    expect(status.alerts.some((a) => a.summary.startsWith("Errores") && !a.resolved_at)).toBe(true);
    await sql`update app.error_log set last_at = now() - interval '2 hours'`;
    await sendAlerts(null);
    expect((await operations.getStatus(operator.id)).alerts.filter((a) => a.summary.startsWith("Errores") && !a.resolved_at)).toHaveLength(0);

    await sql`update app.heartbeats set ok_at = now() - interval '27 hours' where name = 'backup'`;
    await Promise.all([operations.checkAlerts(), operations.checkAlerts()]);
    expect(await sql`select 1 from app.alerts where key = 'backup_late' and resolved_at is null`).toHaveLength(1);
    expect((await operations.lateness()).backup).toBe(true);
    await operations.beat("backup", false);
    expect((await operations.lateness()).backup).toBe(true);
    await sql`delete from app.platform_admins where user_id = ${operator.id}`;
  });

  it("el estado es sólo para quien opera la plataforma y nadie con sesión toca los procesos", async () => {
    const club = await createClub();
    const { context } = await club.member("admin");
    expect(await code(operations.getStatus(context.userId))).toBe("not_found");
    for (const call of ["check_alerts()", "alert_recipients()", "beat('jobs', true)", `mark_alert_notified('${randomUUID()}')`]) {
      expect(await code(withContext(context, (tx) => tx.unsafe(`select * from app.${call}`))), call).toBe("forbidden");
    }
    expect(await code(withContext(context, (tx) => tx`select * from app.error_log`))).toBe("forbidden");
    expect(await code(withContext(context, (tx) => tx`select app.clear_mfa(${context.userId}::uuid, null)`))).toBe("forbidden");
  });
});
