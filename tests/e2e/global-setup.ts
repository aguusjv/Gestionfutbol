import { existsSync } from "node:fs";
import postgres from "postgres";

/** Las pruebas ingresan muchas veces con las mismas cuentas: arranca con los contadores en cero. */
export default async function setup() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const url = process.env.ADMIN_DATABASE_URL!;
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("E2E sólo en local.");
  const sql = postgres(url, { max: 1 });
  await sql`delete from app.rate_limits`;
  await sql.end();
}
