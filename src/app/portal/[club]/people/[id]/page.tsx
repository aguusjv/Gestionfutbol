import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { requireClub } from "@/lib/session";
import { loadPerson } from "@/modules/people/load";
import { listPortalPeople } from "@/modules/people/service";

export const metadata: Metadata = { title: "Ficha" };

export default async function PortalPersonPage({ params }: PageProps<"/portal/[club]/people/[id]">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireClub(slug);
  // En el portal sólo cuenta el vínculo familiar, aunque la cuenta también sea del equipo.
  if (!(await listPortalPeople(context)).some((p) => p.id === id)) notFound();
  const p = await loadPerson(context, id);
  const rows = [
    ["Documento", p.document_number ? `${p.document_type} ${p.document_number}` : "Sin cargar"],
    ["Nacimiento", p.birth_date ? formatDate(p.birth_date) : "Sin cargar"],
    ["Correo", p.email ?? "Sin cargar"],
    ["Teléfono", p.phone ?? "Sin cargar"],
    ["Domicilio", p.address ?? "Sin cargar"],
  ] as const;
  return (
    <>
      <PageHeader title={`${p.first_name} ${p.last_name}`} back={{ href: `/portal/${club.slug}`, label: "Mi familia" }} />
      <dl className="divide-y divide-line border-y border-line bg-surface">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-x-4 px-4 py-3 sm:grid-cols-[10rem_1fr]"><dt className="text-sm text-muted">{label}</dt><dd className="break-words">{value}</dd></div>
        ))}
      </dl>
      <p className="mt-4 text-muted">Si algún dato está mal, avisale a la secretaría del club para que lo corrija.</p>
    </>
  );
}
