import { existsSync } from "node:fs";
import { afterAll } from "vitest";
import { closeDb } from "@/lib/db";
import { admin } from "./fixtures";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (!["127.0.0.1", "localhost"].includes(new URL(process.env.ADMIN_DATABASE_URL!).hostname)) {
  throw new Error("Las pruebas de integración sólo corren en local.");
}

afterAll(async () => {
  await closeDb();
  await admin().end();
});
