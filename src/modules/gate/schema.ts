import { z } from "zod";
import { calendarDate, optionalUuid, text, uuid } from "@/lib/fields";
import { today } from "@/lib/format";
import { moneyOrZero } from "@/lib/money";

export type GateResult = "allowed" | "review" | "denied";
export const gateResults: Record<GateResult, string> = { allowed: "Habilitado", review: "Requiere revisión", denied: "No habilitado" };
/** Motivo operativo para portería: nunca importes ni datos sensibles. */
export const gateReasons: Record<string, string> = {
  ok: "Puede ingresar.",
  exception: "Tiene una excepción autorizada.",
  inactive: "La ficha está dada de baja. Derivar a secretaría.",
  no_membership: "No tiene membresía ni inscripción activa. Derivar a secretaría.",
  account: "Tiene la cuenta pendiente. Derivar a secretaría.",
  document: "Falta documentación vigente. Avisar a secretaría.",
};

const checkbox = z.literal("on").optional().transform(Boolean);
export const policySchema = z.object({
  requireActive: checkbox, blockOnDebt: checkbox,
  graceDays: z.coerce.number({ error: "Usá sólo números." }).int().min(0, "Usá cero o más.").max(365, "Usá hasta 365 días."),
  maxDebt: moneyOrZero, documentTypeId: optionalUuid,
});
export type PolicyInput = z.output<typeof policySchema>;

export const exceptionSchema = z.object({
  personId: uuid, validUntil: calendarDate.refine((d) => d >= today(), "Elegí hoy o una fecha posterior."), reason: text(3, 300, "Indicá el motivo."),
});
export type ExceptionInput = z.output<typeof exceptionSchema>;
