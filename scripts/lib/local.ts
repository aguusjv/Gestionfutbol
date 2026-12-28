import { execFileSync } from "node:child_process";

/** Dirección de la base local con el usuario dueño. Estos scripts se niegan a correr contra otra. */
export function localAdminUrl() {
  process.loadEnvFile(".env.local");
  const { ADMIN_DATABASE_URL, SUPABASE_URL } = process.env;
  for (const url of [ADMIN_DATABASE_URL!, SUPABASE_URL!]) {
    if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Este script sólo corre en local.");
  }
  return ADMIN_DATABASE_URL!;
}

/** Contenedor y versión exacta del Postgres de este proyecto. */
export function databaseContainer() {
  const line = execFileSync("docker", ["ps", "--filter", "name=^supabase_db_gestion-clubes$", "--format", "{{.Names}} {{.Image}}"], { encoding: "utf8" }).trim();
  const [name, image] = line.split(" ");
  if (!name || !image) throw new Error("No encontré la base local. Corré `pnpm supabase start`.");
  return { name, image };
}
