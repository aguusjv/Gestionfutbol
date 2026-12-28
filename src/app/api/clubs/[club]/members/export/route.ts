import { clubRoute } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { today } from "@/lib/format";
import { exportPeople } from "@/modules/people/service";

export async function GET(request: Request, { params }: RouteContext<"/api/clubs/[club]/members/export">) {
  const { club: slug } = await params;
  return clubRoute(slug, async (context) => {
    const query = new URL(request.url).searchParams;
    const status = query.get("status");
    const rows = await exportPeople(context, {
      q: query.get("q") ?? undefined,
      status: status === "active" || status === "inactive" ? status : undefined,
    });
    const csv = toCsv(
      ["Apellido", "Nombre", "Tipo de documento", "Documento", "Nacimiento", "Correo", "Teléfono", "Estado"],
      rows.map((p) => [p.last_name, p.first_name, p.document_type, p.document_number, p.birth_date, p.email, p.phone,
        p.status === "active" ? "Activa" : "Inactiva"]),
    );
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="padron-${slug}-${today()}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
}
