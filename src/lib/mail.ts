import "server-only";
import { env } from "./env";

export type Mail = { id: string; to: string; subject: string; text: string };
export type SendMail = (mail: Mail) => Promise<void>;

/**
 * Único punto de salida de correo. Hoy sólo existe el buzón de prueba local: un proveedor real
 * se agrega acá, y necesita la autorización del dueño del producto (costo y dominio).
 */
export function mailer(): SendMail | null {
  const { MAIL_ADAPTER, MAIL_URL } = env();
  if (MAIL_ADAPTER === "none" || !MAIL_URL) return null;
  if (!["127.0.0.1", "localhost"].includes(new URL(MAIL_URL).hostname)) throw new Error("El buzón de prueba tiene que ser local.");
  return async (mail) => {
    const response = await fetch(`${MAIL_URL.replace(/\/$/, "")}/api/v1/send`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ From: { Email: "avisos@plataforma.test", Name: "Avisos del club" }, To: [{ Email: mail.to }], Subject: mail.subject, Text: mail.text,
        // Mismo identificador en cada reintento, para reconocer un duplicado.
        Headers: { "X-Delivery-Id": mail.id } }),
    });
    if (!response.ok) throw new Error(`El buzón respondió ${response.status}`);
  };
}
