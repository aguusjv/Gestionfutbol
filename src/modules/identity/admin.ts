import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";

/**
 * Único uso de la clave secreta: crear la cuenta de una persona con invitación
 * vigente. El registro público está deshabilitado en Supabase Auth.
 */
export async function createInvitedAccount(email: string, password: string) {
  const client = createClient(env().SUPABASE_URL, env().SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.admin.createUser({ email, password, email_confirm: true });
  if (error?.code === "email_exists") throw new DomainError("duplicate", { message: "Ya tenés una cuenta. Ingresá para aceptar la invitación." });
  if (error?.code === "weak_password") throw new DomainError("invalid_input", { fields: { password: "Elegí una contraseña más difícil de adivinar." } });
  if (error) throw error;
  return data.user.id;
}
