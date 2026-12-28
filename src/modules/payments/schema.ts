import { z } from "zod";
import { calendarDate, optionalText, text, uuid } from "@/lib/fields";
import { today } from "@/lib/format";
import { money } from "@/lib/money";

export const methods = { cash: "Efectivo", transfer: "Transferencia", deposit: "Depósito", other: "Otro medio" } as const;
export type Method = keyof typeof methods;

const pastDate = calendarDate.refine((d) => d <= today(), "La fecha no puede ser futura.")
  .refine((d) => d >= `${Number(today().slice(0, 4)) - 2}-01-01`, "La fecha es demasiado vieja.");

export const paymentSchema = z.object({
  payerId: uuid, amount: money, method: z.enum(Object.keys(methods) as [Method, ...Method[]], { error: "Elegí el medio." }),
  cashAccountId: uuid, paidOn: pastDate, reference: optionalText(120), key: uuid,
  // Sin elegir ninguno, se imputa a lo más antiguo.
  chargeIds: z.preprocess((v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v]), z.array(uuid).max(200)),
});
export type PaymentInput = z.output<typeof paymentSchema>;

export const noticeSchema = z.object({ personId: uuid, amount: money, paidOn: pastDate, reference: optionalText(120) });
export type NoticeInput = z.output<typeof noticeSchema>;
export const reasonSchema = z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo.") });
export const cashAccountSchema = z.object({
  name: text(2, 60, "Ingresá el nombre."), kind: z.enum(["cash", "bank", "wallet"], { error: "Elegí un tipo." }),
});
