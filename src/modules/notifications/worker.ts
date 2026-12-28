import "server-only";
import { type Context, withContext } from "@/lib/db";
import { env } from "@/lib/env";
import { mailer, type SendMail } from "@/lib/mail";
import { logger } from "@/lib/logger";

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

export async function runJobs() {
  const expired = await withContext(background, async (tx) => (await tx<{ n: number }[]>`select app.expire_all_reservations() as n`)[0]!.n);
  const reminders = await withContext(background, async (tx) => (await tx<{ n: number }[]>`select app.queue_due_reminders() as n`)[0]!.n);
  return { expired, reminders, ...(await sendQueued()) };
}
