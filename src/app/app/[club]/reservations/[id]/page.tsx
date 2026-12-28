import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { balanceText, ReservationBadge } from "@/components/reservation-list";
import { PageHeader, Section } from "@/components/ui";
import { formatDateTime, formatDay } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { cancelReservation, confirmReservation, markNoShow, moveReservation } from "@/modules/facilities/actions";
import { getReservation, listResources } from "@/modules/facilities/service";

export const metadata: Metadata = { title: "Reserva" };
const grid = "grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2";

export default async function ReservationPage({ params }: PageProps<"/app/[club]/reservations/[id]">) {
  const { club: slug, id } = await params;
  const { context, can } = await requireStaff(slug, "reservations.read");
  const r = await loadOr404(id, (valid) => getReservation(context, valid));
  const spaces = (await listResources(context)).filter((s) => (s.is_active && s.is_rentable) || s.id === r.resource_id);
  const open = (r.status === "pending" || r.status === "confirmed") && !r.is_over;
  const manages = can("reservations.manage");
  const hidden = <input type="hidden" name="id" value={id} />;
  return (
    <>
      <PageHeader title={r.resource} back={{ href: `/app/${slug}/reservations`, label: "Reservas" }} />
      <div className="mb-8 grid gap-1">
        <p className="text-xl font-semibold first-letter:uppercase">{formatDay(r.date)}, {r.time} a {r.end_time}</p>
        <p><ReservationBadge status={r.status} /></p>
        <p>{can("charges.read") ? <Link href={`/app/${slug}/members/${r.person_id}/account`} className="inline-flex min-h-8 items-center text-brand-text underline underline-offset-4">{r.person}</Link> : r.person}</p>
        <p className="text-muted">{[r.price_minor > 0n ? formatMoney(r.price_minor) : "Sin costo", balanceText(r)].filter(Boolean).join(". ")}</p>
        {open && r.price_minor > 0n && <p className="text-sm text-muted">{r.is_late ? "Ya pasó el plazo para cancelar sin costo." : `Se cancela sin costo hasta el ${formatDateTime(r.cancel_until)}.`}</p>}
        {r.notes && <p>{r.notes}</p>}
        {r.status_reason && <p>Motivo: {r.status_reason}</p>}
        <p className="text-sm text-muted">Hecha {r.from_portal ? "desde el portal" : "por el club"} el {formatDateTime(r.created_at)}</p>
      </div>
      {manages && r.status === "pending" && (
        <Section title="Confirmar sin la seña" description="Al registrar el pago de la seña se confirma sola. Usá esto sólo si el club decide esperar.">
          <ActionForm action={confirmReservation.bind(null, slug)} className="grid max-w-xl gap-4">{hidden}<FormField label="Motivo" name="reason" id="confirm-reason" maxLength={300} /><Submit variant="secondary" className="justify-self-start">Confirmar reserva</Submit></ActionForm>
        </Section>
      )}
      {manages && open && (
        <>
          <Section title="Reprogramar" description="Conserva la duración, el precio y lo pagado.">
            <ActionForm action={moveReservation.bind(null, slug)} className={grid}>
              {hidden}
              <div className="sm:col-span-2"><FormSelect label="Espacio" name="resourceId" defaultValue={r.resource_id} options={spaces.map((s) => ({ value: s.id, label: s.name }))} /></div>
              <FormField label="Fecha" name="date" type="date" defaultValue={r.date} />
              <FormField label="Hora" name="time" type="time" defaultValue={r.time} />
              <div className="sm:col-span-2"><Submit variant="secondary">Reprogramar</Submit></div>
            </ActionForm>
          </Section>
          <Section title="Cancelar" description={r.status === "confirmed" && r.is_late && r.late_fee_minor > 0n ? `Está fuera de plazo: se cobran ${formatMoney(r.late_fee_minor)}, salvo que lo perdones.` : "No tiene costo: lo que se haya pagado queda como saldo a favor."}>
            <ActionForm action={cancelReservation.bind(null, slug)} className="grid max-w-xl gap-4">
              {hidden}<FormField label="Motivo" name="reason" id="cancel-reason" maxLength={300} hint="Lo ve quien reservó." />
              {r.status === "confirmed" && r.is_late && r.late_fee_minor > 0n && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="waive" className="size-4" /> No cobrar la cancelación tardía</label>}
              <Submit variant="danger" className="justify-self-start">Cancelar reserva</Submit>
            </ActionForm>
          </Section>
        </>
      )}
      {manages && r.has_started && (r.status === "confirmed" || r.status === "completed") && (
        <Section title="¿No se presentó?" description="Queda registrado y el importe se sigue cobrando.">
          <ActionForm action={markNoShow.bind(null, slug)}>{hidden}<Submit variant="secondary">Marcar ausencia</Submit></ActionForm>
        </Section>
      )}
    </>
  );
}
