import "server-only";

type Fields = Record<string, string | number | boolean | undefined>;
type ErrorSink = (event: string, kind: string, place: string, code?: string) => Promise<unknown>;

/** Next carga este módulo más de una vez: el destino se comparte por el proceso. */
const shared = globalThis as unknown as { errorSink?: ErrorSink };
export const setErrorSink = (sink: ErrorSink) => { shared.errorSink = sink; };

/** Log estructurado. No pasar nombres, correos, documentos ni tokens. */
function write(level: "info" | "warn" | "error", event: string, fields: Fields = {}) {
  console[level](JSON.stringify({ level, event, at: new Date().toISOString(), ...fields }));
}

export const logger = {
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  /** Sólo clase y código del error: el mensaje de PostgreSQL puede incluir datos personales. */
  error: (event: string, error: unknown, fields?: Fields) => {
    const e = error as { name?: string; code?: string; stack?: string };
    const frames = e?.stack?.split("\n").filter((line) => line.trim().startsWith("at ")).slice(0, 5).join(" | ");
    write("error", event, { ...fields, errorName: e?.name, errorCode: e?.code, frames });
    const kind = [e?.name ?? "Error", e?.code].filter(Boolean).join(" ");
    // Si la base no responde, queda el registro de arriba.
    shared.errorSink?.(event, kind, String(fields?.place ?? "-"), fields?.correlationId?.toString()).catch(() => {});
  },
};
