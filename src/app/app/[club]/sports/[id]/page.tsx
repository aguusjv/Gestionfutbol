import type { Metadata } from "next";
import Link from "next/link";
import { FormField } from "@/components/action-form";
import { ChoosePersonForm } from "@/components/choose-person-form";
import { EnrollmentActions } from "@/components/enrollment-actions";
import { EnrollmentBadge } from "@/components/status";
import { Badge, buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { ageOn, formatDate, today } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { searchPeople } from "@/modules/people/actions";
import { enroll } from "@/modules/sports/actions";
import { getCategory, getRoster, type RosterRow } from "@/modules/sports/service";

export const metadata: Metadata = { title: "Categoría" };

export default async function CategoryPage({ params }: PageProps<"/app/[club]/sports/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaff(slug);
  const c = await loadOr404(id, (valid) => getCategory(context, valid));
  const roster = await getRoster(context, id);
  const base = `/app/${club.slug}`;
  const now = today();
  const open = c.is_active && c.season_open;
  const birth = c.born_from && c.born_to ? `del ${formatDate(c.born_from)} al ${formatDate(c.born_to)}`
    : c.born_from ? `desde el ${formatDate(c.born_from)}` : c.born_to ? `hasta el ${formatDate(c.born_to)}` : null;
  const byArrival = (a: RosterRow, b: RosterRow) => a.created_at.getTime() - b.created_at.getTime();
  const groups = [
    { title: "Pedidos de las familias", rows: roster.filter((r) => r.status === "requested").sort(byArrival) },
    { title: "Lista de espera", rows: roster.filter((r) => r.status === "waitlisted").sort(byArrival) },
    { title: "Inscriptos", rows: roster.filter((r) => r.status === "active" || r.status === "suspended"), always: true },
  ];

  return (
    <>
      <PageHeader title={`${c.sport} ${c.name}`} back={{ href: `${base}/sports`, label: "Categorías" }}>
        {c.can_edit && <Link href={`${base}/sports/${id}/edit`} className={buttonClass("secondary")}>Editar categoría</Link>}
      </PageHeader>
      <p className="mb-6 max-w-prose">
        {c.season}. {c.capacity === null ? "Sin límite de lugares" : `${c.taken} de ${c.capacity} lugares ocupados`}.{" "}
        {birth && `Nacidos ${birth}. `}{[c.schedule, c.branch, c.responsible && `a cargo de ${c.responsible}`].filter(Boolean).join(", ")}{" "}
        {!open && <Badge>Cerrada</Badge>}
      </p>

      {groups.map((group) => (group.rows.length > 0 || group.always) && (
        <Section key={group.title} title={`${group.title} (${group.rows.length})`}>
          {group.rows.length === 0 ? <Empty title="Todavía no hay inscriptos." /> : (
            <ul className="divide-y divide-line">
              {group.rows.map((r) => (
                <li key={r.enrollment_id} className="py-1">
                  <div className="flex min-h-10 flex-wrap items-center gap-x-3">
                    {can("people.read") ? <Link href={`${base}/members/${r.person_id}/club`} className="font-semibold text-brand-text underline underline-offset-4">{r.last_name}, {r.first_name}</Link>
                      : <span className="font-semibold">{r.last_name}, {r.first_name}</span>}
                    {r.birth_date && <span className="text-muted">{ageOn(r.birth_date, now)} años</span>}
                    {r.status === "suspended" && <EnrollmentBadge status={r.status} />}
                    {r.exception_reason && <span className="text-sm text-muted">Excepción: {r.exception_reason}</span>}
                  </div>
                  {c.can_enroll && <EnrollmentActions slug={slug} id={r.enrollment_id} status={r.status} person={`${r.first_name} ${r.last_name}`} />}
                </li>
              ))}
            </ul>
          )}
        </Section>
      ))}

      {c.can_enroll && can("people.read") && open && (
        <Section title="Inscribir a alguien">
          <ChoosePersonForm action={enroll.bind(null, slug)} search={searchPeople.bind(null, slug)}
            exclude={roster.map((r) => r.person_id)} submitLabel="Inscribir">
            <input type="hidden" name="categoryId" value={id} />
            <FormField label="Desde" name="startsOn" type="date" defaultValue={now} />
            <FormField label="Motivo de excepción (opcional)" name="exceptionReason" maxLength={300} hint="Sólo si la edad no corresponde a la categoría." />
          </ChoosePersonForm>
        </Section>
      )}
    </>
  );
}
