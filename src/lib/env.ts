import "server-only";
import { z } from "zod";

const schema = z.object({
  APP_URL: z.url(),
  DATABASE_URL: z.string().startsWith("postgres"),
  SUPABASE_URL: z.url(),
  /** Dirección de los archivos para el navegador, si no es la misma que usa el servidor. */
  SUPABASE_PUBLIC_URL: z.url().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(10),
  SUPABASE_SECRET_KEY: z.string().min(10),
  /** Sin adaptador, los correos quedan en la cola y no sale nada. */
  MAIL_ADAPTER: z.enum(["none", "mailpit"]).default("none"),
  MAIL_URL: z.url().optional(),
  /** Habilita POST /api/jobs. Sin valor, esa ruta no existe. */
  JOBS_SECRET: z.string().min(32).optional(),
  /** Pago en línea. "simulated" habla con un simulador local de Mercado Pago; todavía no hay un modo real. */
  PAYMENTS_ADAPTER: z.enum(["none", "simulated"]).default("none"),
  PAYMENTS_URL: z.url().optional(),
  /** Dirección del simulador para el navegador, si no es la misma que usa el servidor. */
  PAYMENTS_PUBLIC_URL: z.url().optional(),
  PAYMENTS_CLIENT_ID: z.string().min(1).optional(),
  PAYMENTS_CLIENT_SECRET: z.string().min(16).optional(),
  PAYMENTS_WEBHOOK_SECRET: z.string().min(16).optional(),
  /** Cifra las autorizaciones de los clubes. 64 caracteres hexadecimales. */
  PAYMENTS_TOKEN_KEY: z.string().regex(/^[0-9a-f]{64}$/).optional(),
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
