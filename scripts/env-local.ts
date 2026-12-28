/** Crea .env.local con las claves del Supabase local y habilita el rol app_server. */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import postgres from "postgres";

const status = JSON.parse(
  execFileSync("pnpm", ["--silent", "supabase", "status", "-o", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }),
) as Record<string, string>;
const adminUrl = status.DB_URL!;
if (!["127.0.0.1", "localhost"].includes(new URL(adminUrl).hostname)) {
  throw new Error("Este script sólo funciona contra una base local.");
}

const previous = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const password = /app_server:([0-9a-f]{48})@/.exec(previous)?.[1] ?? randomBytes(24).toString("hex");

/** En un entorno con puertos reenviados, el navegador entra por otra dirección que el servidor. */
const publicUrl = (port: number) => process.env.DEMO_URL?.replace("{port}", String(port));
const demo = process.env.DEMO_URL ? `APP_INTERNAL_URL=http://localhost:3000
SUPABASE_PUBLIC_URL=${publicUrl(54321)}
PAYMENTS_PUBLIC_URL=${publicUrl(4010)}
DEMO_ORIGINS=localhost:3000,${new URL(publicUrl(3000)!).host}
` : "";

const kept = (name: string, bytes: number) => new RegExp(`${name}=([0-9a-f]{${bytes * 2}})`).exec(previous)?.[1] ?? randomBytes(bytes).toString("hex");

const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
// ALTER ROLE no admite parámetros; la contraseña es hexadecimal generada acá.
await sql.unsafe(`alter role app_server login password '${password}'`);
await sql.end();

const appUrl = new URL(adminUrl);
appUrl.username = "app_server";
appUrl.password = password;

writeFileSync(
  ".env.local",
  `APP_URL=${publicUrl(3000) ?? "http://localhost:3000"}
DATABASE_URL=${appUrl}
SUPABASE_URL=${status.API_URL}
SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}
SUPABASE_SECRET_KEY=${status.SECRET_KEY}
ADMIN_DATABASE_URL=${adminUrl}
MAIL_ADAPTER=mailpit
MAIL_URL=http://127.0.0.1:54324
JOBS_SECRET=${kept("JOBS_SECRET", 24)}
BACKUP_KEY=${kept("BACKUP_KEY", 32)}
PAYMENTS_ADAPTER=simulated
PAYMENTS_URL=http://localhost:4010
PAYMENTS_CLIENT_ID=simulador
PAYMENTS_CLIENT_SECRET=${kept("PAYMENTS_CLIENT_SECRET", 24)}
PAYMENTS_WEBHOOK_SECRET=${kept("PAYMENTS_WEBHOOK_SECRET", 24)}
PAYMENTS_TOKEN_KEY=${kept("PAYMENTS_TOKEN_KEY", 32)}
TRUSTED_PROXY_HOPS=0
${demo}`,
  { mode: 0o600 },
);
console.log("Listo: .env.local actualizado y rol app_server habilitado.");
