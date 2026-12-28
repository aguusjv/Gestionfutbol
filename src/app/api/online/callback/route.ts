import { env } from "@/lib/env";
import { getAccount } from "@/lib/session";
import { finishConnection } from "@/modules/online/service";

export const dynamic = "force-dynamic";
const go = (path: string) => new Response(null, { status: 303, headers: { location: new URL(path, env().APP_URL).toString(), "referrer-policy": "no-referrer" } });

/** Vuelta de la autorización de Mercado Pago. */
export async function GET(request: Request) {
  const account = await getAccount();
  if (!account || account.pending) return go("/login");
  const { searchParams } = new URL(request.url);
  const state = searchParams.get("state");
  if (!state || state.length > 200) return go("/clubs");
  const { slug, error } = await finishConnection(account.userId, state, searchParams.get("code"));
  return go(slug ? `/app/${slug}/billing/online${error ? `?error=${error}` : "?ok=1"}` : "/clubs");
}
