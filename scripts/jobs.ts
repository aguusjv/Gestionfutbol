/** Ejecuta los procesos de fondo contra la aplicación local. Con --watch, cada 30 segundos. */
import { loadEnvFile } from "node:process";

loadEnvFile(".env.local");
const watch = process.argv.includes("--watch");
do {
  const response = await fetch(new URL("/api/jobs", process.env.APP_INTERNAL_URL ?? process.env.APP_URL), { method: "POST", headers: { authorization: `Bearer ${process.env.JOBS_SECRET}` } });
  console.log(new Date().toLocaleTimeString("es-AR"), response.status, await response.text());
  if (!response.ok) process.exitCode = 1;
  if (watch) await new Promise((resolve) => setTimeout(resolve, 30_000));
} while (watch);
