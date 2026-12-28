import { withContext } from "@/lib/db";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await withContext({ userId: null, tenantId: null }, (tx) => tx`select 1`);
    return Response.json({ status: "ok" });
  } catch (error) {
    logger.error("health_failed", error);
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
