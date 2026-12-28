import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmAction, FormSelect, Submit } from "@/components/action-form";
import { DocumentForm } from "@/components/document-form";
import { DocumentList } from "@/components/document-list";
import { FamilyAgenda } from "@/components/family-agenda";
import { EnrollmentBadge, MembershipBadge } from "@/components/status";
import { buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { requireClub } from "@/lib/session";
import { uploadFromPortal } from "@/modules/documents/actions";
import { listDocuments } from "@/modules/documents/service";
import { listMemberships } from "@/modules/members/service";
import { loadPerson } from "@/modules/people/load";
import { listPortalPeople } from "@/modules/people/service";
import { requestEnrollment, withdrawRequest } from "@/modules/sports/actions";
import { listEnrollments, listOpenCategories } from "@/modules/sports/service";
import { getAttendanceSummary, listFamilyAgenda } from "@/modules/teams/service";
import { listDocumentTypes } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Ficha" };

export default async function PortalPersonPage({ params }: PageProps<"/portal/[club]/people/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, has } = await requireClub(slug);
  // En el portal sólo cuenta el vínculo familiar, aunque la cuenta también sea del equipo.
  if (!(await listPortalPeople(context)).some((p) => p.id === id)) notFound();
  const [p, memberships, enrollments, open, documents, types, agenda, attendance] = await Promise.all([
    loadPerson(context, id), listMemberships(context, id), listEnrollments(context, id), listOpenCategories(context, id),
    listDocuments(context, id), listDocumentTypes(context), listFamilyAgenda(context, id), getAttendanceSummary(context, id),
  ]);
  const coming = agenda.filter((a) => !a.is_past);
  const past = agenda.filter((a) => a.is_past).reverse();
  const member = memberships.find((m) => m.status !== "ended");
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
      {member && (
        <p className="mb-6 flex flex-wrap items-baseline gap-x-3">
          <span className="text-2xl font-bold tabular-nums [font-stretch:80%]">Socio N.º {member.member_number}</span> <MembershipBadge status={member.status} /> <span>Categoría {member.type}</span>
        </p>
      )}

      {has("gate") && p.status === "active" && <Link href={`/portal/${club.slug}/people/${id}/card`} className={buttonClass("primary", "mb-8")}>Ver el carnet</Link>}

      <Section title="Deportes">
        {enrollments.length === 0 ? <Empty title="No tiene inscripciones." /> : (
          <ul className="divide-y divide-line">
            {enrollments.map((e) => (
              <li key={e.id} className="py-2">
                <p className="flex flex-wrap items-center gap-x-3"><strong>{e.sport} {e.category}</strong> <span className="text-muted">{e.season}</span> <EnrollmentBadge status={e.status} /></p>
                {e.schedule && <p className="text-sm text-muted">{e.schedule}</p>}
                {e.status === "requested" && (
                  <ConfirmAction action={withdrawRequest.bind(null, club.slug)} fields={{ id: e.id }} label="Retirar el pedido"
                    question="El club deja de verlo como pendiente. Podés volver a pedirlo." confirmLabel="Retirar" />
                )}
              </li>
            ))}
          </ul>
        )}
        {open.length > 0 && (
          <ActionForm action={requestEnrollment.bind(null, club.slug, id)} className="mt-4 grid gap-3">
            <FormSelect label="Pedir lugar en" name="categoryId" defaultValue="" placeholder="Elegí" hint="Se muestran las que corresponden a su edad. El club confirma cada pedido."
              options={open.map((c) => ({ value: c.id, label: `${c.sport} ${c.name}, ${c.season}${c.schedule ? `, ${c.schedule}` : ""}${c.is_full ? " (completa, con lista de espera)" : ""}` }))} />
            <Submit className="justify-self-start">Enviar pedido</Submit>
          </ActionForm>
        )}
      </Section>

      {has("teams") && (agenda.length > 0 || attendance.length > 0) && (
        <Section title="Agenda">
          {coming.length > 0 ? <FamilyAgenda activities={coming} /> : <p className="text-muted">No hay nada programado para los próximos 30 días.</p>}
          {past.length > 0 && <><h3 className="mb-2 mt-6 font-semibold">Últimas dos semanas</h3><FamilyAgenda activities={past} /></>}
          {attendance.map((t) => (
            <p key={`${t.sport}-${t.category}`} className="mt-4">Asistencia en {t.sport} {t.category}: fue a <strong>{t.present} de {t.present + t.absent + t.justified}</strong> entrenamientos con lista tomada{t.justified > 0 && ` (${t.justified} con justificación)`}.</p>
          ))}
        </Section>
      )}

      <Section title="Documentación">
        <DocumentList documents={documents} slug={club.slug} canOpen empty="Todavía no hay documentación cargada." />
        <details className="mt-4">
          <summary className={buttonClass("secondary", "list-none [&::-webkit-details-marker]:hidden")}>Subir documentación</summary>
          <div className="mt-4"><DocumentForm action={uploadFromPortal.bind(null, club.slug)} personId={id} types={types} fileRequired /></div>
        </details>
      </Section>

      <Section title="Datos">
      <dl className="divide-y divide-line border-y border-line bg-surface">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-x-4 px-4 py-3 sm:grid-cols-[10rem_1fr]"><dt className="text-sm text-muted">{label}</dt><dd className="break-words">{value}</dd></div>
        ))}
      </dl>
      <p className="mt-4 text-muted">Si algún dato está mal, avisale a la secretaría del club para que lo corrija.</p>
      </Section>
    </>
  );
}
