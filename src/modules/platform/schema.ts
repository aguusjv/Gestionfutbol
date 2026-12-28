import { z } from "zod";
import { email, optionalUuid, text, uuid } from "@/lib/fields";

/** Módulos que un plan puede incluir. Personas, socios, inscripciones, documentación, cuotas y tesorería están siempre. */
export const features = {
  teams: "Agenda deportiva: planteles, entrenamientos y partidos",
  facilities: "Espacios y reservas",
  announcements: "Comunicados",
  expenses: "Presupuestos y gastos con rendición",
  gate: "Portería y carnet",
  online_payments: "Pago en línea",
} as const;
export type Feature = keyof typeof features;
const keys = Object.keys(features) as [Feature, ...Feature[]];

const limit = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number({ error: "Escribí un número o dejalo vacío." }).int("Escribí un número entero.").min(1, "Tiene que ser 1 o más.").max(1_000_000, "Es demasiado alto.").nullable());
export const planSchema = z.object({
  id: optionalUuid, name: text(2, 60, "Ingresá un nombre."),
  features: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.enum(keys))),
  maxMembers: limit, maxBranches: limit, active: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
});
export type PlanInput = z.output<typeof planSchema>;

export const clubSchema = z.object({
  name: text(2, 120, "Ingresá el nombre del club."),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, "Usá entre 3 y 50 letras minúsculas, números o guiones."),
  adminEmail: email, planId: uuid,
});
export const clubPlanSchema = z.object({ tenantId: uuid, planId: uuid, reason: text(3, 300, "Indicá el motivo.") });
