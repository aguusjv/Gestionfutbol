import { z } from "zod";
import { email, optionalUuid, password, text, uuid } from "@/lib/fields";

export const loginSchema = z.object({ email, password: z.string().min(1, "Ingresá tu contraseña.").max(200), next: z.string().optional() });
export const recoverSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(10).max(500), password });
export const signupSchema = z.object({ fullName: text(2, 120, "Ingresá tu nombre y apellido."), password });
export const inviteStaffSchema = z.object({ email, roleId: uuid, sportId: optionalUuid });
export const invitePortalSchema = z.object({ email, personId: uuid });
export const assignRoleSchema = z.object({ userId: uuid, roleId: uuid, sportId: optionalUuid });

/** Sólo rutas internas: evita redirecciones a otros sitios. */
export const safeNext = (value: string | undefined) => (value && /^\/(?![/\\])[\w\-/]*$/.test(value) ? value : "/clubs");
