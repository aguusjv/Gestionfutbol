import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { runJobs } from "@/modules/notifications/worker";

export const dynamic = "force-dynamic";
const digest = (value: string) => createHash("sha256").update(value).digest();

/** Procesos de fondo. Lo llama un programador con la clave del servidor, nunca una persona. */
export async function POST(request: Request) {
  const secret = env().JOBS_SECRET;
  if (!secret || !timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) return new Response(null, { status: 404 });
  try {
    const result = await runJobs();
    return Response.json(result, { status: result.ok ? 200 : 500 });
  } catch (error) {
    logger.error("jobs_failed", error);
    return Response.json({ status: "error" }, { status: 500 });
  }
}
