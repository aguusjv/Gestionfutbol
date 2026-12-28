import "server-only";
import { z } from "zod";

const schema = z.object({
  APP_URL: z.url(),
  DATABASE_URL: z.string().startsWith("postgres"),
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(10),
  SUPABASE_SECRET_KEY: z.string().min(10),
  /** Sin adaptador, los correos quedan en la cola y no sale nada. */
  MAIL_ADAPTER: z.enum(["none", "mailpit"]).default("none"),
  MAIL_URL: z.url().optional(),
  /** Habilita POST /api/jobs. Sin valor, esa ruta no existe. */
  JOBS_SECRET: z.string().min(32).optional(),
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
});

let cached: z.infer<typeof schema> | undefined;

/** Se valida al primer uso para que `next build` no necesite secretos. */
export function env() {
  if (!cached) {
    const result = schema.safeParse(process.env);
    if (!result.success) {
      const names = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
      throw new Error(`Variables de entorno inválidas o ausentes: ${names}`);
    }
    cached = result.data;
  }
  return cached;
}
