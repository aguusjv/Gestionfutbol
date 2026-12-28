import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { FormField, FormSelect } from "@/components/action-form";
import { ChoosePersonForm } from "@/components/choose-person-form";
import { Empty, PageHeader } from "@/components/ui";
import { today } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { bookFromClub } from "@/modules/facilities/actions";
import { listResources } from "@/modules/facilities/service";
import { searchPeople } from "@/modules/people/actions";

export const metadata: Metadata = { title: "Reservar" };

export default async function NewReservation({ params, searchParams }: PageProps<"/app/[club]/reservations/new">) {
  const { club, context, can } = await requireStaff((await params).club, "reservations.manage");
  const { date } = await searchParams;
  const spaces = (await listResources(context)).filter((s) => s.is_active && s.is_rentable);
  const day = z.iso.date().safeParse(date);
  const base = `/app/${club.slug}`;
  return (
    <>
      <PageHeader title="Reservar" back={{ href: `${base}/reservations`, label: "Reservas" }} />
      {spaces.length === 0 ? <Empty title="No hay espacios que se puedan reservar.">{can("facilities.manage") && <>Se configuran en <Link href={`${base}/spaces`} className="text-brand-text underline">Espacios</Link>.</>}</Empty> : (
        <>
          <p className="mb-4 max-w-prose text-muted">Elegí quién reserva. Si no es del club, primero <Link href={`${base}/members/new`} className="text-brand-text underline">cargá a la persona</Link>: no hace falta que sea socia.</p>
          <ChoosePersonForm action={bookFromClub.bind(null, club.slug)} search={searchPeople.bind(null, club.slug)} submitLabel="Ver precio y condiciones">
            <input type="hidden" name="id" value={randomUUID()} />
            <FormSelect label="Espacio" name="resourceId" options={spaces.map((s) => ({ value: s.id, label: `${s.name}, turnos de ${s.slot_minutes} minutos` }))} />
            <div className="grid items-start gap-4 sm:grid-cols-3">
              <FormField label="Fecha" name="date" type="date" defaultValue={day.success ? day.data : today()} />
              <FormField label="Hora" name="time" type="time" />
              <FormField label="Turnos seguidos" name="slots" inputMode="numeric" defaultValue={1} />
            </div>
            <FormField label="Repetir cada semana hasta el (opcional)" name="until" type="date" hint="Las semanas ocupadas se saltean y te avisamos cuáles son." />
            <FormField label="Observaciones (opcional)" name="notes" maxLength={300} hint="También las ve quien reserva." />
          </ChoosePersonForm>
        </>
      )}
    </>
  );
}
