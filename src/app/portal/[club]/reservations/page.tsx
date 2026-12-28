import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/action-form";
import { ReservationList } from "@/components/reservation-list";
import { buttonClass, Empty, PageHeader } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { requireClub } from "@/lib/session";
import { cancelMyReservation } from "@/modules/facilities/actions";
import { listMyReservations } from "@/modules/facilities/service";

export const metadata: Metadata = { title: "Mis reservas" };

export default async function MyReservations({ params }: PageProps<"/portal/[club]/reservations">) {
  const { club, context, has } = await requireClub((await params).club);
  const rows = await listMyReservations(context);
  const base = `/portal/${club.slug}`;
  return (
    <>
      <PageHeader title="Mis reservas" back={{ href: base, label: "Mi familia" }}>{has("facilities") && <Link href={`${base}/reservations/new`} className={buttonClass()}>Reservar</Link>}</PageHeader>
      {rows.length === 0 ? <Empty title="No tenés reservas.">Mirá qué espacios hay y elegí un horario libre.</Empty> : (
        <ReservationList reservations={[...rows]} title={(r) => <strong>{r.resource}</strong>}>
          {(r) => (
            <>
              {r.notes && <p className="text-sm">{r.notes}</p>}
              {r.status_reason && <p className="text-sm">{r.status_reason}</p>}
              {(r.status === "pending" || (r.status === "confirmed" && (r.paid_minor ?? 0n) < r.price_minor)) && <Link href={`${base}/account`} className="mr-6 inline-flex min-h-11 items-center text-sm font-semibold text-brand-text underline underline-offset-4">Pagar o informar el pago</Link>}
              {(r.status === "pending" || r.status === "confirmed") && !r.has_started && (
                <ConfirmAction action={cancelMyReservation.bind(null, club.slug)} fields={{ id: r.id }} label="Cancelar" confirmLabel="Cancelar reserva"
                  question={r.status === "confirmed" && r.is_late && r.late_fee_minor > 0n ? `Ya pasó el plazo para cancelar sin costo: se cobran ${formatMoney(r.late_fee_minor)}.` : "No tiene costo. Si ya pagaste algo, queda como saldo a favor."} />
              )}
            </>
          )}
        </ReservationList>
      )}
    </>
  );
}
