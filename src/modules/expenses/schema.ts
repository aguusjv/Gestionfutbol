import { z } from "zod";
import { calendarDate, optionalDate, optionalText, optionalUuid, text, uuid } from "@/lib/fields";
import { money, moneyOrZero } from "@/lib/money";
import { pastDate } from "@/modules/payments/schema";

export const statuses = {
  draft: "Borrador", submitted: "Esperando aprobación", observed: "Con observaciones", rejected: "Rechazado", approved: "Aprobado",
  settling: "Rendición a revisar", settled: "Rendido", cancelled: "Cancelado",
} as const;
export type ExpenseStatus = keyof typeof statuses;

export const actions = {
  submit: "Pidió la aprobación", withdraw: "Retiró el pedido", first_approval: "Dio la primera aprobación", approve: "Aprobó el gasto",
  observe: "Lo devolvió con observaciones", reject: "Lo rechazó", release: "Liberó lo que no se va a gastar", settle: "Presentó la rendición",
  accept: "Aprobó la rendición", return: "Devolvió la rendición",
} as const;
export type ExpenseAction = Exclude<keyof typeof actions, "first_approval">;

export const budgetSchema = z.object({
  id: uuid, name: text(2, 80, "Ingresá el nombre."), sportId: optionalUuid, startsOn: calendarDate, endsOn: calendarDate, authorized: money,
}).refine((b) => b.endsOn > b.startsOn, { path: ["endsOn"], message: "Tiene que ser posterior al comienzo." });
export type BudgetInput = z.output<typeof budgetSchema>;

export const adjustmentSchema = z.object({
  id: uuid, budgetId: uuid, direction: z.enum(["up", "down"], { error: "Elegí una opción." }), amount: money, reason: text(3, 300, "Indicá el motivo."),
}).transform(({ direction, amount, ...rest }) => ({ ...rest, amount: direction === "up" ? amount : -amount }));
export type AdjustmentInput = z.output<typeof adjustmentSchema>;

export const expenseSchema = z.object({
  id: uuid, budgetId: uuid, categoryId: uuid, eventId: optionalUuid, title: text(3, 120, "Contá qué hace falta comprar o pagar."),
  reason: text(3, 1000, "Explicá para qué es."), supplier: optionalText(120), amount: money, neededOn: optionalDate,
});
export type ExpenseInput = z.output<typeof expenseSchema>;

export const moveSchema = z.object({
  id: uuid, action: z.enum(["submit", "withdraw", "approve", "observe", "reject", "release", "settle", "accept", "return"]),
  reason: z.string().trim().max(500, "Usá hasta 500 caracteres.").optional(),
}).refine((m) => !["observe", "reject", "release", "return"].includes(m.action) || (m.reason?.length ?? 0) >= 3, { path: ["reason"], message: "Indicá el motivo." });

export const documentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("quote"), requestId: uuid, description: text(2, 200, "Contá qué es.") }),
  z.object({ kind: z.literal("receipt"), requestId: uuid, description: text(2, 200, "Contá qué se pagó."), amount: money, issuedOn: pastDate, number: optionalText(60) }),
]);
export type DocumentInput = z.output<typeof documentSchema>;

export const paySchema = z.object({ requestId: uuid, amount: money, cashAccountId: uuid, occurredOn: pastDate, reference: optionalText(120), key: uuid });
export type PayInput = z.output<typeof paySchema>;

export const eventSchema = z.object({ id: uuid, name: text(2, 80, "Ingresá el nombre."), sportId: optionalUuid, occursOn: calendarDate });
export type EventInput = z.output<typeof eventSchema>;
export const contributionSchema = z.object({ eventId: uuid, categoryId: uuid, amount: money, dueOn: calendarDate });
export type ContributionInput = z.output<typeof contributionSchema>;

export const settingsSchema = z.object({
  secondFrom: z.preprocess((v) => (typeof v !== "string" || v.trim() === "" ? "0" : v), moneyOrZero).transform((v) => (v === 0n ? null : v)),
  allowSelf: z.preprocess((v) => v === "on", z.boolean()),
});
