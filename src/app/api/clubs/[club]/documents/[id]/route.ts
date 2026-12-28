import { z } from "zod";
import { clubRoute } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { openDocument } from "@/modules/documents/service";

/** Autoriza y manda a un enlace que vence en 60 segundos. */
export async function GET(_: Request, { params }: RouteContext<"/api/clubs/[club]/documents/[id]">) {
  const { club, id } = await params;
  return clubRoute(club, async (context) => {
    if (!z.uuid().safeParse(id).success) throw new DomainError("not_found");
    return new Response(null, {
      status: 302,
      headers: { Location: await openDocument(context, id), "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
    });
  });
}
