import type { Metadata } from "next";
import Link from "next/link";
import { Badge, buttonClass, Empty, Field, PageHeader, Select } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { listPeople } from "@/modules/people/service";

export const metadata: Metadata = { title: "Personas" };

export default async function MembersPage({ params, searchParams }: PageProps<"/app/[club]/members">) {
  const { club, context, can } = await requireStaff((await params).club, "people.read");
  const query = await searchParams;
  const q = typeof query.q === "string" ? query.q : "";
  const status = query.status === "active" || query.status === "inactive" ? query.status : undefined;
  const page = Math.min(10_000, Math.max(1, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const result = await listPeople(context, { q, status, page });
  const base = `/app/${club.slug}/members`;
  const link = (extra: Record<string, string>) =>
    new URLSearchParams({ ...(q && { q }), ...(status && { status }), ...extra }).toString();
  const filtered = Boolean(q || status);

  return (
    <>
      <PageHeader title="Personas">
        {can("people.export") && result.total > 0 && (
          <a href={`/api/clubs/${club.slug}/members/export?${link({})}`} download className={buttonClass("secondary")}>Descargar CSV</a>
        )}
        {can("people.import") && <Link href={`${base}/import`} className={buttonClass("secondary")}>Importar planilla</Link>}
        {can("people.write") && <Link href={`${base}/new`} className={buttonClass()}>Nueva persona</Link>}
      </PageHeader>

      <form role="search" className="mb-5 grid items-end gap-3 sm:grid-cols-[1fr_12rem_auto]">
        <Field label="Buscar por nombre o documento" name="q" type="search" defaultValue={q} />
        <Select label="Estado" name="status" defaultValue={status ?? ""} placeholder="Todas"
          options={[{ value: "active", label: "Activas" }, { value: "inactive", label: "Inactivas" }]} />
        <button className={buttonClass("secondary")}>Buscar</button>
      </form>

      {result.total === 0 ? (
        filtered ? <Empty title="Nadie coincide con esa búsqueda."><Link href={base} className="text-brand-text underline">Ver todas las personas</Link></Empty>
          : <Empty title="El padrón está vacío.">{can("people.write") ? "Importá tu planilla o creá la primera persona para empezar." : "Secretaría todavía no cargó personas."}</Empty>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted">{result.total.toLocaleString("es-AR")} {result.total === 1 ? "persona" : "personas"}</p>
          <table className="w-full border-t-2 border-ink text-left">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">Apellido y nombre</th>
                <th scope="col" className="hidden py-2 pr-3 font-semibold sm:table-cell">Documento</th>
                <th scope="col" className="hidden py-2 pr-3 font-semibold md:table-cell">Nacimiento</th>
                <th scope="col" className="py-2 text-right font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.rows.map((p) => (
                <tr key={p.id}>
                  <td className="py-1 pr-3">
                    <Link href={`${base}/${p.id}`} className="inline-flex min-h-10 items-center font-semibold text-brand-text underline-offset-4 hover:underline">{p.last_name}, {p.first_name}</Link>
                    <span className="block pb-1 text-sm text-muted sm:hidden">{p.document_number ? `${p.document_type} ${p.document_number}` : "Sin documento"}</span>
                  </td>
                  <td className="hidden py-1 pr-3 tabular-nums sm:table-cell">{p.document_number ? `${p.document_type} ${p.document_number}` : "—"}</td>
                  <td className="hidden py-1 pr-3 tabular-nums md:table-cell">{formatDate(p.birth_date)}</td>
                  <td className="py-1 text-right">{p.status === "active" ? <Badge tone="ok">Activa</Badge> : <Badge>Inactiva</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.pages > 1 && (
            <nav aria-label="Páginas" className="mt-4 flex items-center justify-between gap-3">
              {page > 1 ? <Link href={`${base}?${link({ page: String(page - 1) })}`} className={buttonClass("secondary")}>Anterior</Link> : <span />}
              <span className="text-sm text-muted">Página {page} de {result.pages}</span>
              {page < result.pages ? <Link href={`${base}?${link({ page: String(page + 1) })}`} className={buttonClass("secondary")}>Siguiente</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
