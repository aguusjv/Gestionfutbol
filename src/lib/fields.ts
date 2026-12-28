import { z } from "zod";

/** Piezas de validación compartidas. Los mensajes se muestran tal cual. */
export const text = (min: number, max: number, message: string) =>
  z.string({ error: message }).trim().min(min, message).max(max, `Usá hasta ${max} caracteres.`);

export const optionalText = (max: number) =>
  z.string().trim().max(max, `Usá hasta ${max} caracteres.`).optional().transform((v) => v || null);

export const email = z
  .string({ error: "Ingresá un correo." }).trim().toLowerCase().max(254)
  .pipe(z.email("Ingresá un correo válido."));

export const optionalEmail = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  email.optional(),
).transform((v) => v ?? null);

export const uuid = z.uuid("Elegí una opción.");
export const optionalUuid = z.preprocess((v) => (v === "" ? undefined : v), uuid.optional())
  .transform((v) => v ?? null);

export const password = z
  .string({ error: "Ingresá una contraseña." })
  .min(10, "Usá al menos 10 caracteres.")
  .max(72, "Usá hasta 72 caracteres.");

export const calendarDate = z.iso.date("Ingresá una fecha válida.");
export const optionalDate = z.preprocess((v) => (v === "" ? undefined : v), calendarDate.optional())
  .transform((v) => v ?? null);

/** Sólo rutas internas: evita redirecciones a otros sitios. */
export const safeNext = (value: string | undefined) => (value && /^\/(?![/\\])[\w\-/]*$/.test(value) ? value : "/clubs");
