"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { DomainError, toDomainError } from "@/lib/errors";
import { optionalText, text, uuid } from "@/lib/fields";
import { formatDateTime, formatDay } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireClub, requireStaff } from "@/lib/session";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => {
  revalidatePath(`/app/${slug}`, "layout");
  revalidatePath(`/portal/${slug}`, "layout");
};

export async function saveResource(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.resourceSchema, form);
    try {
      await service.saveResource(context, input);
    } catch (error) {
      if (toDomainError(error)?.code === "duplicate") throw new DomainError("duplicate", { fields: { name: "Ya hay un espacio con ese nombre en la sede." } });
      throw error;
    }
    refresh(slug);
    redirect(`/app/${slug}/spaces`);
  });
}

export async function setResourceActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ id: uuid, active: z.enum(["true", "false"]) }), form);
    await service.setResourceActive(context, input.id, input.active === "true");
    refresh(slug);
  });
}

export async function createBlock(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    try {
      await service.createBlock(context, parseForm(schema.blockSchema, form));
    } catch (error) {
      if (toDomainError(error)?.code === "slot_taken") throw new DomainError("slot_taken", { message: "Hay entrenamientos, partidos o reservas en ese período. Miralos en el calendario y reprogramalos antes de bloquear." });
      throw error;
    }
    refresh(slug);
    return { message: "Espacio bloqueado." };
  });
}

export async function removeBlock(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.removeBlock(context, parseForm(z.object({ id: uuid }), form).id);
    refresh(slug);
  });
}

/** Condiciones que se aceptan al reservar. */
function terms(q: service.Quote, count: number) {
  const items = [q.price_minor === 0n ? "Sin costo." : `${q.is_member ? "Precio de socio" : "Precio general"}: ${formatMoney(q.price_minor)}${count > 1 ? " cada vez" : ""}.`];
  if (q.expires_at) items.push(`Para confirmarla hay que pagar una seña de ${formatMoney(q.deposit_minor)} antes del ${formatDateTime(q.expires_at)}. Si no, se libera.`);
  if (q.price_minor > 0n) items.push(q.late_fee_minor > 0n ? `Se puede cancelar sin costo hasta el ${formatDateTime(q.cancel_until)}. Después se cobran ${formatMoney(q.late_fee_minor)}.` : "Se puede cancelar sin costo.");
  return items;
}

async function book(area: "app" | "portal", slug: string, form: FormData): Promise<Omit<ActionState, "status">> {
  const { context } = await (area === "app" ? requireStaff(slug, "reservations.manage") : requireClub(slug));
  const input = parseForm(schema.reservationSchema, form);
  if (area === "portal") input.until = undefined;
  const quote = await service.quoteReservation(context, input);
  const dates = input.until ? schema.weeklyDates(input.date, input.until) : [input.date];
  // La firma ata la confirmación a lo que se mostró: si cambió algo del formulario, se vuelve a mostrar.
  const signature = [quote.price_minor, input.resourceId, input.personId, input.date, input.time, input.slots, input.until ?? ""].join("|");
  if (form.get("confirmed") !== signature) {
    const when = `${formatDay(input.date)}, ${input.time}, ${quote.minutes} minutos`;
    return { message: `${quote.resource}: ${when}`, confirm: { label: "Reservar", value: signature, items: [...(dates.length > 1 ? [`Se repite ${dates.length} semanas, hasta el ${formatDay(dates.at(-1)!)}.`] : []), ...terms(quote, dates.length)] } };
  }
  const result = await service.withAlternatives(context, { ...input, minutes: quote.minutes }, () => service.createReservation(context, input, quote.price_minor), area === "portal");
  refresh(slug);
  if (result.taken.length > 0) return { message: `Se hicieron ${result.created} reservas. Estas semanas ya estaban ocupadas y no se reservaron: ${result.taken.map(formatDay).join("; ")}.` };
  redirect(area === "app" ? (input.until ? `/app/${slug}/reservations` : `/app/${slug}/reservations/${input.id}`) : `/portal/${slug}/reservations`);
}

export async function bookFromClub(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(() => book("app", slug, form));
}
export async function bookFromPortal(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(() => book("portal", slug, form));
}

export async function cancelReservation(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "reservations.manage");
    const input = parseForm(z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo."), waive: z.string().optional() }), form);
    await service.cancelReservation(context, input.id, input.reason, input.waive === "on");
    refresh(slug);
  });
}

export async function cancelMyReservation(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    const input = parseForm(z.object({ id: uuid, reason: optionalText(300) }), form);
    await service.cancelReservation(context, input.id, input.reason);
    refresh(slug);
  });
}

export async function confirmReservation(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "reservations.manage");
    const input = parseForm(z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo.") }), form);
    await service.confirmReservation(context, input.id, input.reason);
    refresh(slug);
  });
}

export async function markNoShow(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "reservations.manage");
    await service.markNoShow(context, parseForm(z.object({ id: uuid }), form).id);
    refresh(slug);
  });
}

export async function moveReservation(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "reservations.manage");
    const input = parseForm(schema.moveSchema, form);
    const minutes = async () => {
      const r = await service.getReservation(context, input.id);
      const [from, to] = [r.time, r.end_time].map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))) as [number, number];
      return { ...input, minutes: (to - from + 1440) % 1440 || 1440 };
    };
    await service.withAlternatives(context, minutes, () => service.moveReservation(context, input));
    refresh(slug);
    return { message: "Reserva reprogramada." };
  });
}
