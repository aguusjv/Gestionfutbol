import "server-only";

type Fields = Record<string, string | number | boolean | undefined>;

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
  },
};
