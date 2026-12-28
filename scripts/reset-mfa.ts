/**
 * Último recurso: quita el segundo factor de una cuenta cuando nadie de su club puede hacerlo.
 * Uso: pnpm mfa:reset correo@ejemplo.test "motivo". Antes hay que confirmar quién lo pide.
 */
import postgres from "postgres";
import { localAdminUrl } from "./lib/local";

const [email, reason] = process.argv.slice(2);
if (!email || !reason?.trim()) throw new Error('Uso: pnpm mfa:reset correo@ejemplo.test "motivo"');
const sql = postgres(localAdminUrl(), { max: 1, onnotice: () => {} });
await sql.begin(async (tx) => {
  const [user] = await tx<{ id: string }[]>`select id from app.users where lower(email) = lower(${email})`;
  if (!user) throw new Error("No hay una cuenta con ese correo.");
  await tx`select app.clear_mfa(${user.id}::uuid, null)`;
  await tx`insert into app.audit_events (action, entity_type, entity_id, reason) values ('mfa.reset', 'user', ${user.id}, ${reason})`;
}).finally(() => sql.end());
console.log("Listo. Se cerraron sus sesiones y configura el segundo factor al volver a entrar.");
