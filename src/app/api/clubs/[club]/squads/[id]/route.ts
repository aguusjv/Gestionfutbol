import { z } from "zod";
import { clubRoute } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { DomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import { exportSquad } from "@/modules/teams/service";

export async function GET(_: Request, { params }: RouteContext<"/api/clubs/[club]/squads/[id]">) {
  const { club, id } = await params;
  return clubRoute(club, async (context) => {
    if (!z.uuid().safeParse(id).success) throw new DomainError("not_found");
    const rows = await exportSquad(context, id);
    const csv = toCsv(["Camiseta", "Apellido", "Nombre", "Tipo de documento", "Documento", "Nacimiento", "Posición"],
      rows.map((p) => [p.shirt_number === null ? null : String(p.shirt_number), p.last_name, p.first_name, p.document_type, p.document_number, p.birth_date, p.position]));
    return new Response(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="plantel-${today()}.csv"`, "Cache-Control": "private, no-store" },
    });
  });
}
