import { z } from "zod";
import { calendarDate, optionalDate, optionalText, optionalUuid, text, uuid } from "@/lib/fields";

export const enrollmentStatus = {
  requested: "Solicitada", active: "Activa", waitlisted: "En lista de espera",
  suspended: "Suspendida", finished: "Finalizada", cancelled: "Cancelada",
} as const;
export type EnrollmentStatus = keyof typeof enrollmentStatus;

const checkbox = z.literal("on").optional().transform(Boolean);

const categoryFields = {
  name: text(1, 60, "Ingresá el nombre."),
  branchId: optionalUuid,
  bornFrom: optionalDate,
  bornTo: optionalDate,
  capacity: z.preprocess((v) => (v === "" ? undefined : v),
    z.coerce.number({ error: "Usá sólo números." }).int("Usá un número entero.").min(1, "El cupo mínimo es 1.").max(10_000, "El cupo es demasiado alto.").optional())
    .transform((v) => v ?? null),
  schedule: optionalText(200),
  responsible: optionalText(120),
  matchDocumentId: optionalUuid,
  acceptsRequests: checkbox,
};
const range = (v: { bornFrom: string | null; bornTo: string | null }) => !v.bornFrom || !v.bornTo || v.bornTo >= v.bornFrom;
const rangeError = { path: ["bornTo"], message: "Tiene que ser posterior a la primera fecha." };

export const categorySchema = z.object({ ...categoryFields, seasonId: uuid, sportId: uuid }).refine(range, rangeError);
export const categoryEditSchema = z.object({ ...categoryFields, isActive: checkbox }).refine(range, rangeError);
export type CategoryInput = z.output<typeof categorySchema>;
export type CategoryEdit = z.output<typeof categoryEditSchema>;

export const enrollSchema = z.object({
  personId: uuid, categoryId: uuid, startsOn: calendarDate,
  exceptionReason: optionalText(300),
}).refine((v) => !v.exceptionReason || v.exceptionReason.length >= 3, { path: ["exceptionReason"], message: "Explicá el motivo." });
export type EnrollInput = z.output<typeof enrollSchema>;

export const enrollmentStatusSchema = z.object({
  id: uuid, status: z.enum(["active", "waitlisted", "suspended", "finished", "cancelled"]), reason: optionalText(300),
}).refine((v) => v.status === "active" || v.status === "waitlisted" || (v.reason && v.reason.length >= 3), { path: ["reason"], message: "Indicá el motivo." });
