/** Cuentas de horarios, sin base ni red. Las horas son las del club; Argentina usa UTC-3 todo el año. */
const OFFSET = "-03:00";
const MINUTE = 60_000;

export const instant = (date: string, time: string) => new Date(Date.parse(`${date}T00:00:00${OFFSET}`) + toMinutes(time) * MINUTE);
export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
/** Lunes de esa semana. */
export const weekStart = (date: string) => addDays(date, -((weekday(date) + 6) % 7));

export type Busy = { resource_id: string; starts_at: Date; ends_at: Date };
/** Intervalos semiabiertos: tocar el borde no es pisarse. */
export const overlaps = (busy: Busy[], start: Date, end: Date) => busy.some((b) => b.starts_at < end && b.ends_at > start);

/** Comienzos libres de una duración, cada `step` minutos desde la apertura. */
export function freeStarts({ date, opens, closes, step, minutes, busy, now }: { date: string; opens: string; closes: string; step: number; minutes: number; busy: Busy[]; now: Date }) {
  const free: string[] = [];
  for (let t = toMinutes(opens); t + minutes <= toMinutes(closes); t += step) {
    const start = instant(date, toTime(t));
    if (start > now && !overlaps(busy, start, new Date(start.getTime() + minutes * MINUTE))) free.push(toTime(t));
  }
  return free;
}

/** Los más cercanos a la hora pedida, en orden. */
export const nearest = (times: string[], wanted: string, count: number) =>
  times.toSorted((a, b) => Math.abs(toMinutes(a) - toMinutes(wanted)) - Math.abs(toMinutes(b) - toMinutes(wanted))).slice(0, count).toSorted();
