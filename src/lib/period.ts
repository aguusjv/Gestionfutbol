import { z } from "zod";

/** Un período es el primer día del mes, "AAAA-MM-01". */
const month = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
export const formatPeriod = (period: string) => month.format(new Date(`${period}T00:00:00Z`)).replace(" de ", " ");

export const periodOf = (date: string) => `${date.slice(0, 7)}-01`;

export function addMonths(period: string, months: number) {
  const [y, m] = period.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/** Opciones para un selector, alrededor del mes de `date`. */
export const periodOptions = (date: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => addMonths(periodOf(date), from + i))
    .map((value) => ({ value, label: formatPeriod(value) }));

export const period = z.string({ error: "Elegí un mes." }).regex(/^20\d{2}-(0[1-9]|1[0-2])-01$/, "Elegí un mes.");
export const optionalPeriod = z.preprocess((v) => (v === "" ? undefined : v), period.optional()).transform((v) => v ?? null);
