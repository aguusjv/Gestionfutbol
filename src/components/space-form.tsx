import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { moneyInput } from "@/lib/money";
import { saveResource } from "@/modules/facilities/actions";
import { days, resourceKinds } from "@/modules/facilities/schema";
import type { Resource } from "@/modules/facilities/service";
import { weekdays } from "@/modules/teams/schema";

const grid = "grid items-start gap-4 sm:grid-cols-2";
const Check = ({ name, label, checked }: { name: string; label: string; checked?: boolean }) => (
  <label className="flex min-h-11 items-center gap-2 sm:col-span-2"><input type="checkbox" name={name} defaultChecked={checked} className="size-4" /> {label}</label>
);

export function SpaceForm({ slug, id, space: s, branches }: { slug: string; id: string; space?: Resource; branches: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveResource.bind(null, slug)} className="grid max-w-2xl gap-6">
      <input type="hidden" name="id" value={id} />
      <div className={grid}>
        <FormField label="Nombre" name="name" maxLength={60} defaultValue={s?.name} hint="Por ejemplo: Cancha 1" />
        <FormSelect label="Tipo" name="kind" defaultValue={s?.kind ?? "court"} options={Object.entries(resourceKinds).map(([value, label]) => ({ value, label }))} />
        <FormSelect label="Sede" name="branchId" defaultValue={s?.branch_id} options={branches.map((b) => ({ value: b.id, label: b.name }))} />
        <FormField label="Capacidad de personas (opcional)" name="capacity" inputMode="numeric" defaultValue={s?.capacity ?? undefined} hint="Es informativa." />
      </div>
      <fieldset className={`${grid} border-t border-line pt-4`}>
        <legend className="float-left mb-2 w-full text-lg font-bold sm:col-span-2">Alquiler</legend>
        <Check name="rentable" label="Se puede reservar" checked={s?.is_rentable} />
        <Check name="inPortal" label="Se ofrece en el portal" checked={s?.in_portal} />
        <Check name="membersOnly" label="Sólo para socios" checked={s?.members_only} />
        <FormField label="Duración del turno, en minutos" name="slotMinutes" inputMode="numeric" defaultValue={s?.slot_minutes ?? 60} />
        <FormField label="Turnos seguidos, como máximo" name="maxSlots" inputMode="numeric" defaultValue={s?.max_slots ?? 2} />
        <FormField label="Precio del turno para socios" name="memberPrice" inputMode="decimal" defaultValue={moneyInput(s?.member_price_minor ?? 0n)} />
        <FormField label="Precio del turno para el resto" name="guestPrice" inputMode="decimal" defaultValue={moneyInput(s?.guest_price_minor ?? 0n)} hint="Las reservas ya hechas conservan su precio." />
        <FormField label="Seña, en porcentaje" name="depositPercent" inputMode="numeric" defaultValue={s?.deposit_percent ?? 0} hint="Con 0, la reserva queda confirmada en el momento." />
        <FormField label="Horas para pagar la seña" name="holdHours" inputMode="numeric" defaultValue={s?.hold_hours ?? 24} hint="Si no se paga, el horario se libera solo." />
        <FormField label="Horas antes para cancelar sin costo" name="cancelHours" inputMode="numeric" defaultValue={s?.cancel_hours ?? 24} />
        <FormField label="Se cobra si cancela más tarde, en porcentaje" name="lateFeePercent" inputMode="numeric" defaultValue={s?.late_fee_percent ?? 0} />
        <FormField label="Días de anticipación en el portal" name="daysAhead" inputMode="numeric" defaultValue={s?.days_ahead ?? 30} />
        <FormField label="Reservas abiertas por persona en el portal" name="maxOpen" inputMode="numeric" defaultValue={s?.max_open ?? 3} />
      </fieldset>
      <fieldset className="border-t border-line pt-4">
        <legend className="float-left mb-1 w-full text-lg font-bold">Horario de alquiler</legend>
        <p className="clear-both mb-3 text-sm text-muted">Dejá vacío el día que no se alquila. Para cerrar a medianoche, poné 00:00. Los entrenamientos pueden usar el espacio fuera de este horario.</p>
        <div className="grid gap-3">
          {days.map((d) => {
            const h = s?.hours.find((x) => x.weekday === d);
            return (
              <div key={d} className="grid grid-cols-2 gap-3 sm:max-w-md">
                <FormField label={`${weekdays[d]}, abre`} name={`opens${d}`} type="time" defaultValue={h?.opens} />
                <FormField label={`${weekdays[d]}, cierra`} name={`closes${d}`} type="time" defaultValue={h?.closes === "24:00" ? "00:00" : h?.closes} />
              </div>
            );
          })}
        </div>
      </fieldset>
      <Submit className="justify-self-start">Guardar espacio</Submit>
    </ActionForm>
  );
}
