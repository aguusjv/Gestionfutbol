import { z } from "zod";
import { clubRoute } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { openEntryFile } from "@/modules/treasury/service";

/** Autoriza y manda a un enlace que vence en 60 segundos. */
export async function GET(_: Request, { params }: RouteContext<"/api/clubs/[club]/entries/[id]">) {
  const { club, id } = await params;
  return clubRoute(club, async (context) => {
    if (!z.uuid().safeParse(id).success) throw new DomainError("not_found");
    return new Response(null, {
      status: 302,
      headers: { Location: await openEntryFile(context, id), "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
    });
  });
}
