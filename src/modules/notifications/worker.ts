import "server-only";
import { type Context, withContext } from "@/lib/db";
import { env } from "@/lib/env";
import { mailer, type SendMail } from "@/lib/mail";
import { logger } from "@/lib/logger";
import { runOnlineChecks } from "@/modules/online/service";
import * as operations from "@/modules/operations/service";

const background: Context = { userId: null, tenantId: null };
type Claimed = { id: string; email: string; club: string; title: string; body: string; path: string };

/**
 * Envía lo que haya en la cola. Cada correo se reserva antes de salir y se cierra después:
 * si el proceso se cae justo en el medio puede repetirse, nunca perderse.
 */
export async function sendQueued(send: SendMail | null = mailer(), limit = 50) {
  if (!send) return { sent: 0, failed: 0 };
  const mails = await withContext(background, (tx) => tx<Claimed[]>`select * from app.claim_deliveries(${limit})`);
  let failed = 0;
  for (const mail of mails) {
    let error: string | null = null;
    try {
      await send({ id: mail.id, to: mail.email, subject: `${mail.title} · ${mail.club}`,
        text: `${mail.body}\n\n${new URL(mail.path, env().APP_URL)}\n\nTe escribe ${mail.club}. Podés elegir qué avisos te llegan por correo desde Avisos, dentro de tu cuenta.` });
    } catch (cause) {
      failed += 1;
      error = cause instanceof Error ? cause.message : "Error desconocido";
      logger.error("mail_failed", cause, { delivery: mail.id });
    }
    await withContext(background, (tx) => tx`select app.finish_delivery(${mail.id}, ${error})`);
  }
  return { sent: mails.length - failed, failed };
}

/** Avisa cada alerta nueva a quienes operan la plataforma. Si el correo no sale, se reintenta en la próxima vuelta. */
export async function sendAlerts(send: SendMail | null = mailer()) {
  const alerts = await operations.checkAlerts();
  if (!send || alerts.length === 0) return 0;
  const recipients = await operations.alertRecipients();
  for (const alert of alerts) {
    for (const to of recipients) {
      await send({ id: alert.id, to, subject: `Alerta de la plataforma`, text: `${alert.summary}\n\nMirá el detalle: ${new URL("/platform/status", env().APP_URL)}` });
    }
    await operations.markNotified(alert.id);
  }
  return alerts.length;
}

/** Corre todos los pasos aunque alguno falle, y deja constancia de la vuelta. */
export async function runJobs() {
  const count = (call: "expire_all_reservations" | "queue_due_reminders") =>
    withContext(background, async (tx) => (await tx<{ n: number }[]>`select ${tx.unsafe(`app.${call}()`)} as n`)[0]!.n);
  const result: Record<string, number> = {};
  let ok = true;
  const step = async (name: string, run: () => Promise<Record<string, number>>) => {
    try {
      Object.assign(result, await run());
    } catch (error) {
      ok = false;
      logger.error("job_failed", error, { place: name });
    }
  };
  await step("reservations", async () => ({ expired: await count("expire_all_reservations") }));
  await step("reminders", async () => ({ reminders: await count("queue_due_reminders") }));
  // Antes que el correo, para que el aviso de un pago recuperado salga en la misma vuelta.
  await step("online", async () => { const r = await runOnlineChecks(); return { online: r.checked, onlineFailed: r.failed, renewed: r.renewed }; });
  await step("mail", () => sendQueued());
  await step("alerts", async () => ({ alerts: await sendAlerts() }));
  await operations.beat("jobs", ok, result);
  return { ok, ...result };
}
