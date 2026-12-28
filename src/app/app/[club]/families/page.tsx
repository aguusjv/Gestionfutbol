import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass, Empty, Field, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { listFamilies } from "@/modules/members/service";

export const metadata: Metadata = { title: "Familias" };

export default async function FamiliesPage({ params, searchParams }: PageProps<"/app/[club]/families">) {
  const { club, context, can } = await requireStaff((await params).club, "people.read");
  const query = (await searchParams).q;
  const q = typeof query === "string" ? query : "";
  const families = await listFamilies(context, q);
  const base = `/app/${club.slug}/families`;
  return (
    <>
      <PageHeader title="Familias">
        {can("families.manage") && <Link href={`${base}/new`} className={buttonClass()}>Nuevo grupo</Link>}
      </PageHeader>
      <form role="search" className="mb-5 grid items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="Buscar por grupo o integrante" name="q" type="search" defaultValue={q} />
        <button className={buttonClass("secondary")}>Buscar</button>
      </form>
      {families.length === 0 ? (
        q ? <Empty title="Ningún grupo coincide con esa búsqueda."><Link href={base} className="text-brand-text underline">Ver todos los grupos</Link></Empty>
          : <Empty title="Todavía no hay grupos familiares.">Agrupá a quienes pagan juntos. No da acceso a los datos: eso lo define la tutoría.</Empty>
      ) : (
        <ul className="divide-y divide-line border-t-2 border-ink">
          {families.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
              <Link href={`${base}/${f.id}`} className="inline-flex min-h-10 items-center font-semibold text-brand-text underline-offset-4 hover:underline">{f.name}</Link>
              <span className="text-sm text-muted">{f.members === 1 ? "1 integrante" : `${f.members} integrantes`}. {f.payer ? `Paga ${f.payer}` : "Sin responsable de pago"}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
