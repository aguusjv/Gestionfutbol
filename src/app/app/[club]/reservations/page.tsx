import type { Metadata } from "next";
import Link from "next/link";
import { ReservationList } from "@/components/reservation-list";
import { buttonClass, Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { listReservations, type ReservationView, reservationViews } from "@/modules/facilities/service";

export const metadata: Metadata = { title: "Reservas" };
const empty = { upcoming: "No hay reservas próximas.", pending: "No hay reservas esperando la seña.", past: "Todavía no hay reservas anteriores." };

export default async function ReservationsPage({ params, searchParams }: PageProps<"/app/[club]/reservations">) {
  const { club, context, can } = await requireStaff((await params).club, "reservations.read");
  const { view: raw } = await searchParams;
  const view: ReservationView = raw === "pending" || raw === "past" ? raw : "upcoming";
  const rows = await listReservations(context, view);
  const base = `/app/${club.slug}/reservations`;
  return (
    <>
      <PageHeader title="Reservas">{can("reservations.manage") && <Link href={`${base}/new`} className={buttonClass()}>Reservar</Link>}</PageHeader>
      <nav aria-label="Qué mostrar" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(reservationViews) as ReservationView[]).map((v) => (
          <Link key={v} href={v === "upcoming" ? base : `${base}?view=${v}`} aria-current={v === view ? "page" : undefined} className={buttonClass(v === view ? "primary" : "secondary")}>{reservationViews[v]}</Link>
        ))}
      </nav>
      {rows.length === 0 ? <Empty title={empty[view]} /> : (
        <ReservationList reservations={[...rows]} title={(r) => <Link href={`${base}/${r.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{r.resource}: {r.person}</Link>} />
      )}
      {rows.length === 200 && <p className="mt-3 text-sm text-muted">Se muestran 200. Para ver otras fechas usá el calendario.</p>}
    </>
  );
}
