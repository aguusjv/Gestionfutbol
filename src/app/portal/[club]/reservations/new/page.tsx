import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm, FormSelect, Submit } from "@/components/action-form";
import { buttonClass, Empty, Field, PageHeader, Section, Select } from "@/components/ui";
import { formatDay, today } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireClub } from "@/lib/session";
import { bookFromPortal } from "@/modules/facilities/actions";
import { resourceKinds } from "@/modules/facilities/schema";
import { getAvailability, getOwnPerson } from "@/modules/facilities/service";
import { addDays } from "@/modules/facilities/slots";

export const metadata: Metadata = { title: "Reservar" };

export default async function PortalBooking({ params, searchParams }: PageProps<"/portal/[club]/reservations/new">) {
  const { club, context, has } = await requireClub((await params).club);
  if (!has("facilities")) notFound();
  const { date: rawDate, kind } = await searchParams;
  const parsed = z.iso.date().safeParse(rawDate);
  const date = parsed.success && parsed.data >= today() ? parsed.data : today();
  const [me, all] = await Promise.all([getOwnPerson(context), getAvailability(context, date)]);
  const spaces = all.filter((s) => (kind ? s.kind === kind : true) && (!s.members_only || me?.is_member));
  const kinds = [...new Set(all.map((s) => s.kind))];
  return (
    <>
      <PageHeader title="Reservar" back={{ href: `/portal/${club.slug}/reservations`, label: "Mis reservas" }} />
      <form className="mb-6 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Field label="Día" name="date" type="date" defaultValue={date} min={today()} max={addDays(today(), 365)} />
        <Select label="Qué buscás" name="kind" defaultValue={typeof kind === "string" ? kind : ""} placeholder="Todo" options={kinds.map((k) => ({ value: k, label: resourceKinds[k] }))} />
        <button className={buttonClass("secondary")}>Ver horarios</button>
      </form>
      <h2 className="mb-4 text-xl first-letter:uppercase">{formatDay(date)}</h2>
      {!me || spaces.length === 0 ? <Empty title="El club no ofrece espacios para reservar por acá.">Consultá en secretaría.</Empty> : spaces.map((s) => {
        const price = me.is_member ? s.member_price_minor : s.guest_price_minor;
        const far = date > addDays(today(), s.days_ahead);
        return (
          <Section key={s.id} title={s.name} description={`${s.branch}. Turno de ${s.slot_minutes} minutos: ${price > 0n ? formatMoney(price) : "sin costo"}.`}>
            {far ? <p className="text-muted">Se puede reservar hasta con {s.days_ahead} días de anticipación.</p> : s.free.length === 0 ? <p className="text-muted">No quedan horarios libres ese día.</p> : (
              // Con otra fecha es otro formulario: no se arrastra la hora elegida.
              <ActionForm key={date} action={bookFromPortal.bind(null, club.slug)} className="grid gap-4">
                <input type="hidden" name="id" value={randomUUID()} /><input type="hidden" name="resourceId" value={s.id} /><input type="hidden" name="personId" value={me.id} /><input type="hidden" name="date" value={date} />
                <fieldset>
                  <legend className="mb-1 text-sm font-semibold">Horarios libres</legend>
                  <div className="flex flex-wrap gap-2">
                    {s.free.map((t) => (
                      <label key={t} className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-field bg-surface px-3 tabular-nums has-checked:border-brand has-checked:bg-brand has-checked:font-bold has-checked:text-on-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand">
                        <input type="radio" name="time" value={t} className="sr-only" />{t}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {s.max_slots > 1 ? <div className="max-w-xs"><FormSelect label="Duración" name="slots" id={`slots-${s.id}`} options={Array.from({ length: s.max_slots }, (_, i) => ({ value: String(i + 1), label: `${(i + 1) * s.slot_minutes} minutos` }))} /></div> : <input type="hidden" name="slots" value="1" />}
                <Submit className="justify-self-start">Ver precio y condiciones</Submit>
              </ActionForm>
            )}
          </Section>
        );
      })}
    </>
  );
}
