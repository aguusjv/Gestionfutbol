import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { type Context, withContext } from "./db";
import { env } from "./env";
import { safeNext } from "./fields";
import type { Feature } from "@/modules/platform/schema";

export async function authClient() {
  const store = await cookies();
  return createServerClient(env().SUPABASE_URL, env().SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: env().APP_URL.startsWith("https:"), path: "/" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (items) => {
        try {
          for (const { name, value, options } of items) store.set(name, value, options);
        } catch {
          // Un Server Component no puede escribir cookies; ya las renovó proxy.ts.
        }
      },
    },
  });
}

export async function requestInfo() {
  const list = await headers();
  const hops = env().TRUSTED_PROXY_HOPS;
  const forwarded = (list.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim());
  // Sólo se cree lo que agregó un proxy propio; el resto lo escribe el cliente.
  const ip = hops > 0 ? (forwarded.at(-hops) ?? "unknown") : "direct";
  return { ip, correlationId: list.get("x-correlation-id") ?? undefined };
}

export type Account = {
  userId: string; email: string; sessionId: string;
  enrolled: boolean; required: boolean;
  /** Lo que falta para operar: verificar el segundo factor, configurarlo o nada. */
  pending: "verify" | "enroll" | null;
};

/** Cuenta con JWT de firma verificada y sesión todavía abierta en la base, o null. Puede faltarle el segundo factor. */
export const getAccount = cache(async (): Promise<Account | null> => {
  const supabase = await authClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub || !claims.session_id) return null;
  const [state] = await withContext({ userId: claims.sub, tenantId: null }, (tx) =>
    tx<{ verified: boolean; enrolled: boolean; required: boolean }[]>`select * from app.my_session(${claims.session_id}::uuid)`);
  if (!state) return null;
  const { verified, enrolled, required } = state;
  return {
    userId: claims.sub, email: String(claims.email ?? ""), sessionId: claims.session_id, enrolled, required,
    pending: enrolled ? (verified ? null : "verify") : required ? "enroll" : null,
  };
});

/** Sólo para las pantallas del segundo factor: no exige haberlo completado. */
export const requireSession = cache(async () => {
  const account = await getAccount();
  if (!account) redirect("/login");
  return account;
});

/** Cuenta en condiciones de operar. Todo lo demás del sistema pasa por acá. */
export const requireAccount = cache(async () => {
  const account = await requireSession();
  if (account.pending === "enroll") redirect("/security");
  if (account.pending === "verify") {
    const path = safeNext((await headers()).get("x-path") ?? undefined);
    redirect(`/security/verify?next=${encodeURIComponent(path)}`);
  }
  return account;
});

export type Club = {
  id: string; name: string; slug: string;
  primary_color: string; secondary_color: string; crest_pattern: string;
  is_staff: boolean; has_portal: boolean;
};

export const getMyClubs = cache(async () => {
  const { userId } = await requireAccount();
  return withContext({ userId, tenantId: null }, (tx) => tx<Club[]>`select * from app.my_clubs()`);
});

export type ClubSession = {
  club: Club;
  context: Context & { userId: string; tenantId: string };
  permissions: ReadonlySet<string>;
  can: (permission: string) => boolean;
  /** Permisos que tiene en al menos una disciplina. El alcance exacto lo resuelve la base. */
  canSomewhere: (permission: string) => boolean;
  /** Si el plan del club incluye el módulo. Los permisos de un módulo apagado ya vienen descontados. */
  has: (feature: Feature) => boolean;
};

/**
 * Resuelve el club del slug entre los autorizados de la cuenta. Un club ajeno,
 * suspendido o inexistente devuelve el mismo 404.
 */
export const requireClub = cache(async (slug: string): Promise<ClubSession> => {
  const { userId } = await requireAccount();
  const club = (await getMyClubs()).find((item) => item.slug === slug);
  if (!club) notFound();
  const { correlationId } = await requestInfo();
  const context = { userId, tenantId: club.id, correlationId };
  const rows = await withContext(context, (tx) => tx<{ key: string; kind: "club" | "scoped" | "feature" }[]>`
    select app.my_permissions() as key, 'club' as kind union all select app.my_scoped_permissions(), 'scoped' union all select app.my_features(), 'feature'`);
  const keys = (...kinds: string[]) => new Set(rows.filter((row) => kinds.includes(row.kind)).map((row) => row.key));
  const permissions = keys("club"), somewhere = keys("club", "scoped"), features = keys("feature");
  return { club, context, permissions, can: (p) => permissions.has(p), canSomewhere: (p) => somewhere.has(p), has: (f) => features.has(f) };
});

export async function requireStaff(slug: string, permission?: string) {
  const session = await requireClub(slug);
  if (!session.club.is_staff || (permission && !session.can(permission))) notFound();
  return session;
}

/** Para pantallas que también sirven a quien tiene el permiso sólo en una disciplina. La base recorta lo que ve. */
export async function requireStaffSomewhere(slug: string, permission: string) {
  const session = await requireClub(slug);
  if (!session.club.is_staff || !session.canSomewhere(permission)) notFound();
  return session;
}

export const isPlatformAdmin = cache(async () => {
  const { userId } = await requireAccount();
  const rows = await withContext({ userId, tenantId: null }, (tx) =>
    tx<{ ok: boolean }[]>`select app.is_platform_admin() as ok`);
  return rows[0]?.ok === true;
});

/** Pantallas de un módulo que el plan puede no incluir. Ordena la navegación: lo que protege los datos son los permisos. */
export async function requireFeature(slug: string, feature: Feature) {
  const session = await requireClub(slug);
  if (!session.has(feature)) notFound();
  return session;
}
