import { logger } from "@/lib/logger";
import { lateness } from "@/modules/operations/service";

export const dynamic = "force-dynamic";

/** Para un control externo: avisa si se frenaron los procesos de fondo o las copias. */
export async function GET() {
  try {
    const late = await lateness();
    const word = (isLate: boolean) => (isLate ? "late" : "ok");
    return Response.json({ jobs: word(late.jobs), backup: word(late.backup) }, { status: late.jobs || late.backup ? 503 : 200 });
  } catch (error) {
    logger.error("health_failed", error);
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
