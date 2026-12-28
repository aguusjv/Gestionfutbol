import { z } from "zod";
import { calendarDate, optionalText, text, uuid } from "@/lib/fields";
import { moneyOrZero } from "@/lib/money";
import { addDays } from "./slots";

export const resourceKinds = { court: "Cancha", gym: "Gimnasio", room: "Salón", grill: "Quincho", other: "Otro" } as const;
export type ResourceKind = keyof typeof resourceKinds;
export const blockKinds = { maintenance: "Mantenimiento", event: "Evento del club", internal: "Uso interno" } as const;
export type BlockKind = keyof typeof blockKinds;
export const reservationStatus = { pending: "Esperando la seña", confirmed: "Confirmada", completed: "Completada", cancelled: "Cancelada", expired: "Venció sin seña", no_show: "No se presentó" } as const;
export type ReservationStatus = keyof typeof reservationStatus;
export const MAX_REPEATS = 52;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const time = z.string({ error: "Ingresá la hora." }).regex(TIME, "Ingresá la hora.");
const int = (min: number, max: number, unit: string) => z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number({ error: "Ingresá un número." }).int("Usá un número entero.")
  .min(min, `Entre ${min} y ${max} ${unit}.`).max(max, `Entre ${min} y ${max} ${unit}.`));
const optionalInt = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number({ error: "Usá sólo números." }).int("Usá un número entero.").min(1, "Tiene que ser mayor que cero.").max(100_000).nullable());
const checked = z.preprocess((v) => v === "on", z.boolean());
const emptyTime = z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, "Ingresá una hora válida.").default("");

export const days = [1, 2, 3, 4, 5, 6, 0] as const;
/** Un horario por día: `opens1`, `closes1`… Cierra "00:00" quiere decir medianoche. */
const hoursShape = Object.fromEntries(days.flatMap((d) => [[`opens${d}`, emptyTime], [`closes${d}`, emptyTime]])) as Record<`opens${number}` | `closes${number}`, typeof emptyTime>;

export const resourceSchema = z.object({
  id: uuid, branchId: uuid, name: text(2, 60, "Ingresá el nombre."), kind: z.enum(Object.keys(resourceKinds) as [ResourceKind, ...ResourceKind[]], { error: "Elegí una opción." }), capacity: optionalInt,
  rentable: checked, inPortal: checked, membersOnly: checked, slotMinutes: int(15, 480, "minutos"), maxSlots: int(1, 12, "turnos"),
  memberPrice: moneyOrZero, guestPrice: moneyOrZero, depositPercent: int(0, 100, "%"), holdHours: int(1, 168, "horas"),
  cancelHours: int(0, 720, "horas"), lateFeePercent: int(0, 100, "%"), daysAhead: int(1, 365, "días"), maxOpen: int(1, 50, "reservas"),
  ...hoursShape,
}).transform((v, ctx) => {
  const hours: { weekday: number; opens: string; closes: string }[] = [];
  const typed = v as unknown as Record<string, string>;
  for (const day of days) {
    const opens = typed[`opens${day}`]!;
    const closes = typed[`closes${day}`] === "00:00" ? "24:00" : typed[`closes${day}`]!;
    if (!opens && !closes) continue;
    if (!opens || !closes || closes <= opens) {
      ctx.addIssue({ code: "custom", path: [`closes${day}`], message: "Completá las dos horas; el cierre va después de la apertura." });
      continue;
    }
    hours.push({ weekday: day, opens, closes });
  }
  if (v.rentable && hours.length === 0 && ctx.issues.length === 0) ctx.addIssue({ code: "custom", path: ["opens1"], message: "Para alquilarlo, cargá el horario de al menos un día." });
  return { id: v.id, branchId: v.branchId, name: v.name, kind: v.kind, capacity: v.capacity, rentable: v.rentable, inPortal: v.rentable && v.inPortal, membersOnly: v.membersOnly, slotMinutes: v.slotMinutes,
    maxSlots: v.maxSlots, memberPrice: v.memberPrice, guestPrice: v.guestPrice, depositPercent: v.depositPercent, holdHours: v.holdHours, cancelHours: v.cancelHours, lateFeePercent: v.lateFeePercent,
    daysAhead: v.daysAhead, maxOpen: v.maxOpen, hours };
});
export type ResourceInput = z.output<typeof resourceSchema>;

export const reservationSchema = z.object({
  id: uuid, resourceId: uuid, personId: uuid, date: calendarDate, time, slots: int(1, 12, "turnos"), notes: optionalText(300),
  until: z.preprocess((v) => (v === "" ? undefined : v), calendarDate.optional()),
}).refine((v) => !v.until || v.until >= v.date, { path: ["until"], message: "Tiene que ser posterior a la primera fecha." })
  .refine((v) => !v.until || weeklyDates(v.date, v.until).length <= MAX_REPEATS, { path: ["until"], message: `Son más de ${MAX_REPEATS} semanas. Acortá el período.` });
export type ReservationInput = z.output<typeof reservationSchema>;

export function weeklyDates(from: string, until: string) {
  const dates: string[] = [];
  for (let d = from; d <= until && dates.length <= MAX_REPEATS; d = addDays(d, 7)) dates.push(d);
  return dates;
}

export const moveSchema = z.object({ id: uuid, resourceId: uuid, date: calendarDate, time });
export type MoveInput = z.output<typeof moveSchema>;

export const blockSchema = z.object({
  id: uuid, resourceId: uuid, kind: z.enum(Object.keys(blockKinds) as [BlockKind, ...BlockKind[]], { error: "Elegí una opción." }), title: text(3, 120, "Contá para qué se usa."),
  date: calendarDate, time, endDate: calendarDate, endTime: time,
}).refine((v) => `${v.endDate}${v.endTime}` > `${v.date}${v.time}`, { path: ["endTime"], message: "Tiene que terminar después de empezar." });
export type BlockInput = z.output<typeof blockSchema>;
