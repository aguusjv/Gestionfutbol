import { z } from "zod";
import { calendarDate, optionalEmail, optionalText, text } from "@/lib/fields";

export const crestPatterns = {
  plain: "Liso", halves: "Mitades", stripes: "Bastones", hoops: "Franjas", sash: "Banda",
} as const;
export type CrestPattern = keyof typeof crestPatterns;

const color = z.string().toLowerCase().regex(/^#[0-9a-f]{6}$/, "Elegí un color.");

export const clubSettingsSchema = z.object({
  name: text(2, 120, "Ingresá el nombre del club."),
  contactEmail: optionalEmail,
  contactPhone: optionalText(40),
  primaryColor: color,
  secondaryColor: color,
  crestPattern: z.enum(Object.keys(crestPatterns) as [CrestPattern, ...CrestPattern[]], { error: "Elegí un diseño." }),
});
export type ClubSettingsInput = z.output<typeof clubSettingsSchema>;

export const branchSchema = z.object({ name: text(2, 80, "Ingresá el nombre de la sede."), address: optionalText(200) });
export const sportSchema = z.object({ name: text(2, 60, "Ingresá el nombre de la disciplina.") });
/** Las sugeridas más una propia, sin repetir. */
export const sportsSchema = z.object({
  names: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().trim().min(2).max(60)).max(30)), other: optionalText(60),
}).transform((v, ctx) => {
  const all = [...new Map([...v.names, ...(v.other ? [v.other] : [])].map((n) => [n.toLowerCase(), n])).values()];
  if (all.length === 0 || (v.other && v.other.length < 2)) { ctx.addIssue({ code: "custom", path: ["other"], message: "Marcá al menos una o escribí la que falta." }); return z.NEVER; }
  return all;
});
export const membershipTypeSchema = z.object({ name: text(2, 60, "Ingresá el nombre.") });
export const documentTypeSchema = z.object({
  name: text(2, 60, "Ingresá el nombre."), requiresExpiry: z.literal("on").optional().transform(Boolean),
});
export const seasonSchema = z.object({ name: text(2, 60, "Ingresá el nombre de la temporada."), startsOn: calendarDate, endsOn: calendarDate })
  .refine((v) => v.endsOn > v.startsOn, { path: ["endsOn"], message: "Tiene que ser posterior al inicio." });
