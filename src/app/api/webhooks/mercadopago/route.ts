import { logger } from "@/lib/logger";
import { receiveWebhook } from "@/modules/online/service";

export const dynamic = "force-dynamic";
const MAX_BYTES = 64 * 1024;

/** Notificaciones de Mercado Pago. Se confía en la firma y en lo que responda la consulta, no en el cuerpo. */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response(null, { status: 413 });
  try {
    const body = await request.text();
    if (body.length > MAX_BYTES) return new Response(null, { status: 413 });
    const status = await receiveWebhook({
      signature: request.headers.get("x-signature"), requestId: request.headers.get("x-request-id"), dataId: new URL(request.url).searchParams.get("data.id"), body,
    });
    return new Response(null, { status });
  } catch (error) {
    // Sin registro del aviso: con un error, Mercado Pago lo vuelve a mandar.
    logger.error("online_failed", error, { place: "webhook" });
    return new Response(null, { status: 500 });
  }
}
