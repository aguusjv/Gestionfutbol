import type { Instrumentation } from "next";

/** Los errores del registro quedan también en la base, agrupados, para la pantalla de estado y las alertas. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ setErrorSink }, { recordError }] = await Promise.all([import("@/lib/logger"), import("@/modules/operations/service")]);
  setErrorSink(recordError);
}

/** Errores al armar una página o en una ruta, que ningún servicio atrapó. */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logger } = await import("@/lib/logger");
  // La ruta es la plantilla, sin identificadores. El digest es el código que ve la persona.
  logger.error("request_failed", error, { place: context.routePath, correlationId: (error as { digest?: string }).digest });
};
