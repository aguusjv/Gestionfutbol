import { z } from "zod";
import { normalizeCode } from "./codes";
import { email, optionalUuid, password, text, uuid } from "@/lib/fields";

/** Seis dígitos, como los muestra la aplicación: con o sin espacio. */
const totpCode = z.string({ error: "Escribí el código." }).transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{6}$/, "Son 6 números."));

export const loginSchema = z.object({ email, password: z.string().min(1, "Ingresá tu contraseña.").max(200), next: z.string().optional() });
export const recoverSchema = z.object({ email });
export const resetSchema = z.object({
  token: z.string().min(10).max(500), password,
  code: z.preprocess((v) => (v === "" ? undefined : v), totpCode.optional()),
});
export const signupSchema = z.object({ fullName: text(2, 120, "Ingresá tu nombre y apellido."), password });
export const inviteStaffSchema = z.object({ email, roleId: uuid, sportId: optionalUuid });
export const invitePortalSchema = z.object({ email, personId: uuid });
export const assignRoleSchema = z.object({ userId: uuid, roleId: uuid, sportId: optionalUuid });

export const verifySchema = z.object({ code: totpCode, next: z.string().optional() });
export const setupSchema = z.object({ code: totpCode, factorId: uuid });
export const recoveryCodeSchema = z.object({ code: z.string({ error: "Escribí el código." }).transform(normalizeCode).pipe(z.string().regex(/^[a-z2-9]{10}$/, "Son 10 letras y números.")) });
export const resetMfaSchema = z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo.") });
