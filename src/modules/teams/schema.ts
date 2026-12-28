import { z } from "zod";
import { calendarDate, optionalUuid, optionalText, text, uuid } from "@/lib/fields";

export const attendanceStatus = { present: "Presente", absent: "Ausente", justified: "Justificado" } as const;
export type AttendanceStatus = keyof typeof attendanceStatus;
export const matchRoles = { called: "Convocado", starter: "Titular", substitute: "Suplente" } as const;
export type MatchRole = keyof typeof matchRoles;
export const weekdays = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"] as const;
export const MAX_SERIES = 120;

const time = z.string({ error: "Ingresá la hora." }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ingresá la hora.");
const minutes = z.coerce.number({ error: "Usá sólo números." }).int("Usá un número entero.").min(10, "Como mínimo, 10 minutos.").max(600, "Como máximo, 600 minutos.");
const optionalInt = (max: number) => z.preprocess((v) => (v === "" || v === undefined ? null : v),
  z.coerce.number({ error: "Usá sólo números." }).int("Usá un número entero.").min(0, "No puede ser negativo.").max(max, `Como máximo, ${max}.`).nullable());

/** El espacio del club y un lugar escrito se contradicen: no se elige por la persona. De visitante, el espacio no cuenta. */
const onePlace = (v: { resourceId: string | null; place: string | null; side?: string }) => !(v.resourceId && v.place && v.side !== "away");
const twoPlaces = { path: ["place"], message: "Ya elegiste un espacio del club. Para usar otro lugar, cambiá el espacio a «Otro lugar»." };

export const trainingSchema = z.object({
  id: uuid, date: calendarDate, time, minutes, resourceId: optionalUuid, place: optionalText(120), notes: optionalText(500),
  until: z.preprocess((v) => (v === "" ? undefined : v), calendarDate.optional()),
  // Un solo día marcado llega como texto suelto.
  days: z.preprocess((v) => (v === undefined ? [] : [v].flat()), z.array(z.coerce.number().int().min(0).max(6))),
}).refine(onePlace, twoPlaces).refine((v) => !v.until || v.until >= v.date, { path: ["until"], message: "Tiene que ser posterior a la primera fecha." })
  .refine((v) => !v.until || v.days.length > 0, { path: ["days"], message: "Elegí al menos un día." })
  .refine((v) => !v.until || seriesDates(v.date, v.until, v.days).length > 0, { path: ["until"], message: "En ese período no cae ninguno de esos días." })
  .refine((v) => !v.until || seriesDates(v.date, v.until, v.days).length <= MAX_SERIES, { path: ["until"], message: `Son más de ${MAX_SERIES} entrenamientos. Acortá el período.` });
export type TrainingInput = z.output<typeof trainingSchema>;

/** Fechas de calendario que caen en esos días de la semana, con tope para no recorrer años. */
export function seriesDates(from: string, until: string, days: number[]) {
  const dates: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${until}T00:00:00Z`); t <= end && dates.length <= MAX_SERIES; t += 86_400_000) {
    const date = new Date(t);
    if (days.includes(date.getUTCDay())) dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

const matchFields = {
  id: uuid, date: calendarDate, time, minutes, resourceId: optionalUuid, place: optionalText(120), notes: optionalText(500),
  opponent: text(2, 80, "Ingresá el rival."), competition: optionalText(80), side: z.enum(["home", "away"], { error: "Elegí una opción." }),
};
export const matchSchema = z.object(matchFields).refine(onePlace, twoPlaces);
export type MatchInput = z.output<typeof matchSchema>;
export const activityEditSchema = z.object({ ...matchFields, opponent: optionalText(80), side: z.enum(["home", "away"]).optional() }).refine(onePlace, twoPlaces);
export type ActivityEdit = z.output<typeof activityEditSchema>;

export const profileSchema = z.object({
  enrollmentId: uuid, shirtNumber: optionalInt(999), position: optionalText(60), secondPosition: optionalText(60),
  available: z.preprocess((v) => v === "on", z.boolean()),
});
export type ProfileInput = z.output<typeof profileSchema>;

const counter = (max: number) => optionalInt(max).transform((v) => v ?? 0);
export const resultSchema = z.object({
  id: uuid, version: z.coerce.number().int(),
  goalsFor: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number({ error: "Ingresá el resultado." }).int("Usá un número entero.").min(0).max(999)),
  goalsAgainst: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number({ error: "Ingresá el resultado." }).int("Usá un número entero.").min(0).max(999)),
});
export type ResultInput = z.output<typeof resultSchema>;
export const playerStatsSchema = z.object({ minutes: optionalInt(300), goals: counter(999), yellow: counter(2), red: counter(1) });
export type PlayerStats = z.output<typeof playerStatsSchema>;
