import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, buttonClass, PageHeader } from "@/components/ui";
import { DomainError } from "@/lib/errors";
import { uuid } from "@/lib/fields";
import { formatMoney } from "@/lib/money";
import { requireClub } from "@/lib/session";
import { rateLimit } from "@/modules/identity/service";
import { onlineStatuses, type OnlineStatus } from "@/modules/online/schema";
import { checkOnlinePayment } from "@/modules/online/service";

export const metadata: Metadata = { title: "Tu pago" };

const messages: Record<OnlineStatus, string> = {
  created: "No registramos ningún pago. Si acabás de pagar, puede demorar unos minutos en aparecer.",
  pending: "Mercado Pago todavía no confirmó el pago. Te avisamos cuando se acredite: no hace falta que pagues de nuevo.",
  review: "Hay una diferencia con este pago y el club la está revisando. No pagues de nuevo: consultá en tesorería.",
  approved: "El pago se acreditó y tus cuotas ya están actualizadas.",
  rejected: "Mercado Pago rechazó el pago y no se cobró nada. Podés probar con otro medio.",
  cancelled: "Este pago venció o se canceló. No se cobró nada.",
  refunded: "El pago se devolvió. Las cuotas que cubría figuran pendientes.",
  charged_back: "El pago se anuló porque se desconoció la compra. Las cuotas que cubría figuran pendientes.",
};

/** Regreso desde Mercado Pago. Muestra lo que responde la consulta del servidor, no lo que diga la dirección. */
export default async function OnlineResult({ params }: PageProps<"/portal/[club]/account/online/[id]">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireClub(slug);
  if (!uuid.safeParse(id).success) notFound();
  await rateLimit("online-check", context.userId, 60, 10);
  const payment = await checkOnlinePayment(context, id).catch((error) => {
    if (error instanceof DomainError && error.code === "not_found") notFound();
    throw error;
  });
  const status = onlineStatuses[payment.status];
  const base = `/portal/${club.slug}/account`;
  return (
    <>
      <PageHeader title="Tu pago" back={{ href: base, label: "Cuotas y pagos" }} />
      <p className="text-4xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(payment.amount_minor)}</p>
      <p className="mt-1"><Badge tone={status.tone}>{status.label}</Badge></p>
      <p className="my-4 max-w-prose">{messages[payment.status]}</p>
      <div className="flex flex-wrap gap-3">
        {payment.payment_id && payment.status === "approved" && <a href={`/api/clubs/${club.slug}/receipts/${payment.payment_id}`} className={buttonClass()}>Descargar recibo</a>}
        {["created", "pending"].includes(payment.status) && <a href={`${base}/online/${id}`} className={buttonClass()}>Actualizar</a>}
        {payment.status === "created" && payment.checkout_url && <a href={payment.checkout_url} className={buttonClass("secondary")}>Volver a la página de pago</a>}
        <Link href={base} className={buttonClass("secondary")}>Ver mis cuotas</Link>
      </div>
    </>
  );
}
