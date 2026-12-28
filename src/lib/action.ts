import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { DomainError, toDomainError } from "./errors";
import { logger } from "./logger";
import { requestInfo } from "./session";

export type ActionState = {
  status: "idle" | "ok" | "error";
  message?: string;
  fields?: Record<string, string>;
  /** Dato para mostrar una sola vez, como un enlace de invitación. */
  link?: string;
  /** Alta del segundo factor: se muestra una sola vez. */
  setup?: { factorId: string; secret: string; qr: string };
  codes?: string[];
  /** El servidor pide confirmar antes de seguir (por ejemplo, posible duplicado). */
  confirm?: { label: string; items: string[]; value?: string };
};

export function parseForm<S extends z.ZodType>(schema: S, form: FormData): z.output<S> {
  const raw: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    if (key.startsWith("$")) continue;
    const values = form.getAll(key);
    raw[key] = values.length > 1 ? values : values[0];
  }
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) fields[String(issue.path[0] ?? "")] ??= issue.message;
  throw new DomainError("invalid_input", { fields });
}

/** Envuelve una acción: errores de dominio al formulario, el resto al log. */
export async function runAction(run: () => Promise<Omit<ActionState, "status"> | void>): Promise<ActionState> {
  try {
    return { status: "ok", ...(await run()) };
  } catch (error) {
    unstable_rethrow(error);
    const domain = toDomainError(error);
    if (domain) return { status: "error", message: domain.message, fields: domain.fields };
    const { correlationId } = await requestInfo();
    logger.error("action_failed", error, { correlationId });
    return { status: "error", message: `${new DomainError("unexpected").message} Código: ${correlationId?.slice(0, 8)}` };
  }
}
