import { z } from "zod";
import { calendarDate, optionalUuid, text, uuid } from "@/lib/fields";
import { money, percent } from "@/lib/money";
import { optionalPeriod, period } from "@/lib/period";

export const billingSettingsSchema = z.object({
  dueDay: z.coerce.number({ error: "Usá un día del 1 al 28." }).int().min(1, "Usá un día del 1 al 28.").max(28, "Usá un día del 1 al 28."),
  siblingPercent: percent,
  siblingMin: z.coerce.number().int().min(2).max(10),
  siblingScope: z.enum(["all", "sports"]),
});
export type BillingSettingsInput = z.output<typeof billingSettingsSchema>;

export const feeSchema = z.object({
  name: text(2, 80, "Ingresá un nombre."),
  target: z.string({ error: "Elegí a quién se cobra." }).regex(/^(membership|sport|category):[0-9a-f-]{36}$/, "Elegí a quién se cobra.")
    .transform((v) => { const [kind, id] = v.split(":"); return { kind: kind as "membership" | "sport" | "category", id: id! }; }),
  amount: money,
  validFrom: period,
  perFamily: z.literal("on").optional().transform(Boolean),
}).refine((v) => !v.perFamily || v.target.kind === "membership", { path: ["perFamily"], message: "Sólo la cuota social puede cobrarse una vez por grupo." });
export type FeeInput = z.output<typeof feeSchema>;
export const feeAmountSchema = z.object({ id: uuid, amount: money, validFrom: period });

export const benefitScopes = { all: "Todas las cuotas", membership: "Sólo la cuota social", sports: "Sólo las cuotas deportivas" } as const;
export const benefitSchema = z.object({
  personId: uuid,
  familyId: optionalUuid,
  scope: z.enum(["all", "membership", "sports"]),
  value: z.string({ error: "Ingresá cuánto se descuenta." }).trim().min(1, "Ingresá cuánto se descuenta."),
  validFrom: period,
  validTo: optionalPeriod,
  reason: text(3, 300, "Indicá el motivo."),
}).transform(({ value, ...rest }, ctx) => {
  // "50%" es porcentaje; "5.000" es un importe fijo por cuota.
  const parsed = value.endsWith("%") ? percent.safeParse(value) : money.safeParse(value);
  if (!parsed.success || parsed.data === 0) {
    ctx.addIssue({ code: "custom", path: ["value"], message: "Escribí un porcentaje, como 50%, o un importe, como 5.000." });
    return z.NEVER;
  }
  return { ...rest, percentBp: typeof parsed.data === "number" ? parsed.data : null, amount: typeof parsed.data === "bigint" ? parsed.data : null };
}).refine((v) => !v.validTo || v.validTo >= v.validFrom, { path: ["validTo"], message: "Tiene que ser posterior al primer mes." });
export type BenefitInput = z.output<typeof benefitSchema>;

export const chargeSchema = z.object({
  personId: uuid, description: text(2, 200, "Indicá el concepto."), amount: money, dueOn: calendarDate, key: uuid,
});
export type ChargeInput = z.output<typeof chargeSchema>;
