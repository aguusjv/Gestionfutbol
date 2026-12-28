import { z } from "zod";
import { text, uuid } from "@/lib/fields";

export const topics = { announcements: "Comunicados del club", schedule: "Cambios de entrenamientos y partidos", reservations: "Reservas de espacios", billing: "Cuotas por vencer y pagos en línea", expenses: "Gastos para aprobar y sus respuestas" } as const;
export type Topic = keyof typeof topics;
export const audiences = ["club", "staff", "branch", "sport", "category", "family"] as const;
export type Audience = (typeof audiences)[number];

/** "club", "staff" o "sport:<id>". */
const audience = z.string({ error: "Elegí a quién va dirigido." }).transform((value, ctx) => {
  const [kind, id] = value.split(":");
  const general = kind === "club" || kind === "staff";
  if (!audiences.includes(kind as Audience) || (general ? id !== undefined : !uuid.safeParse(id).success)) {
    ctx.addIssue({ code: "custom", message: "Elegí a quién va dirigido." });
    return z.NEVER;
  }
  return { kind: kind as Audience, id: id ?? null };
});
export const announcementSchema = z.object({
  id: uuid, title: text(3, 120, "Escribí un título."), body: text(3, 4000, "Escribí el mensaje."), audience,
  byEmail: z.preprocess((v) => v === "on", z.boolean()),
});
export type AnnouncementInput = z.output<typeof announcementSchema>;
