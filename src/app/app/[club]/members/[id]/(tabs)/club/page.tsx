import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { EnrollmentActions } from "@/components/enrollment-actions";
import { EnrollmentBadge, MembershipBadge } from "@/components/status";
import { buttonClass, Empty, Section } from "@/components/ui";
import { formatDate, formatDateTime, today } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { changeMembershipType, createFamily, createMembership, setMembershipStatus } from "@/modules/members/actions";
import { type MembershipStatus, membershipStatus } from "@/modules/members/schema";
import { getPersonFamily, listHistory, listMemberships } from "@/modules/members/service";
import { loadPerson } from "@/modules/people/load";
import { enroll } from "@/modules/sports/actions";
import { type EnrollmentStatus, enrollmentStatus } from "@/modules/sports/schema";
import { listCategories, listEnrollments } from "@/modules/sports/service";
import { listMembershipTypes } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Socio e inscripciones" };

export default async function PersonClubPage({ params }: PageProps<"/app/[club]/members/[id]/club">) {
  const { club: slug, id } = await params;
  const { club, context, can, canSomewhere } = await requireStaff(slug, "people.read");
  const person = await loadPerson(context, id);
  const [memberships, family, enrollments, history, types, categories] = await Promise.all([
    listMemberships(context, id), getPersonFamily(context, id), listEnrollments(context, id), listHistory(context, id),
    listMembershipTypes(context), listCategories(context),
  ]);
  const base = `/app/${club.slug}`;
  const now = today();
  const current = memberships.find((m) => m.status !== "ended");
  const past = memberships.filter((m) => m.status === "ended");
  const active = person.status === "active";
  const activeTypes = types.filter((t) => t.is_active).map((t) => ({ value: t.id, label: t.name }));
  const taken = new Set(enrollments.filter((e) => e.status !== "finished" && e.status !== "cancelled").map((e) => e.category_id));
  const open = categories.filter((c) => c.can_enroll && c.is_active && c.season_open && !taken.has(c.id));
  const setStatus = setMembershipStatus.bind(null, slug);

  return (
    <>
      <Section title="Condición de socio">
        {current ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="text-3xl font-bold tabular-nums [font-stretch:80%]"><span className="sr-only">Socio número </span>N.º {current.member_number}</span>
              <MembershipBadge status={current.status} /> <span>Categoría {current.type}</span>
              <span className="text-muted">Desde el {formatDate(current.starts_on)}</span>
            </p>
            {can("members.manage") && (
              <div className="mt-3 flex flex-wrap items-start gap-x-6">
                {activeTypes.some((t) => t.value !== current.membership_type_id) && (
                  <details>
                    <summary className={buttonClass("ghost", "list-none [&::-webkit-details-marker]:hidden")}>Cambiar categoría</summary>
                    <ActionForm action={changeMembershipType.bind(null, slug)} className="mt-1 grid gap-3">
                      <input type="hidden" name="id" value={current.id} />
                      <FormSelect label="Categoría nueva" name="typeId" id="change-type" options={activeTypes.filter((t) => t.value !== current.membership_type_id)} />
                      <Submit variant="secondary" className="justify-self-start">Cambiar</Submit>
                    </ActionForm>
                  </details>
                )}
                {current.status === "active" ? (
                  <ConfirmAction action={setStatus} fields={{ id: current.id, status: "suspended" }} label="Suspender"
                    question="Conserva su número. Podés reactivarla cuando quieras." reason="Motivo" confirmLabel="Suspender" />
                ) : (
                  <ConfirmAction action={setStatus} fields={{ id: current.id, status: "active" }} label="Reactivar"
                    question="Vuelve a estar activa con el mismo número." reason="Motivo" confirmLabel="Reactivar" />
                )}
                <ConfirmAction action={setStatus} fields={{ id: current.id, status: "ended" }} label="Dar de baja como socio"
                  question="Termina su condición de socio con fecha de hoy. Si vuelve, recupera el mismo número." reason="Motivo" confirmLabel="Dar de baja" />
              </div>
            )}
          </>
        ) : (
          <>
            <Empty title="No es socio actualmente.">Puede tener inscripciones deportivas igual.</Empty>
            {can("members.manage") && active && (
              <ActionForm action={createMembership.bind(null, slug)} className="mt-4 grid max-w-2xl items-start gap-4 sm:grid-cols-3 [&>div[aria-live]]:sm:col-span-3">
                <input type="hidden" name="personId" value={id} />
                <FormSelect label="Categoría de socio" name="typeId" defaultValue="" placeholder="Elegí" options={activeTypes} />
                <FormField label="Desde" name="startsOn" id="member-since" type="date" defaultValue={now} />
                <FormField label="Número (opcional)" name="memberNumber" inputMode="numeric"
                  hint={past[0] ? `Vacío: vuelve con el ${past[0].member_number}.` : "Vacío: toma el próximo libre."} />
                <Submit className="justify-self-start">Dar de alta como socio</Submit>
              </ActionForm>
            )}
          </>
        )}
        {past.length > 0 && (
          <ul className="mt-4 text-sm text-muted">
            {past.map((m) => <li key={m.id}>N.º {m.member_number}, {m.type}: del {formatDate(m.starts_on)} al {formatDate(m.ends_on)}</li>)}
          </ul>
        )}
      </Section>

      <Section title="Grupo familiar">
        {family ? <Link href={`${base}/families/${family.id}`} className="inline-flex min-h-11 items-center font-semibold text-brand-text underline underline-offset-4">{family.name}</Link>
          : (
            <>
              <p className="text-muted">No está en ningún grupo familiar.</p>
              {can("families.manage") && (
                <ActionForm action={createFamily.bind(null, slug)} className="mt-3 grid max-w-sm gap-3">
                  <input type="hidden" name="personId" value={id} />
                  <FormField label="Nombre del grupo" name="name" id="family-name" defaultValue={`Familia ${person.last_name}`} maxLength={80}
                    hint="Para sumarla a uno que ya existe, abrí ese grupo desde Familias." />
                  <Submit variant="secondary" className="justify-self-start">Crear grupo</Submit>
                </ActionForm>
              )}
            </>
          )}
      </Section>

      {canSomewhere("enrollments.read") && (
        <Section title="Inscripciones">
          {enrollments.length === 0 ? <Empty title="No tiene inscripciones." /> : (
            <ul className="divide-y divide-line">
              {enrollments.map((e) => (
                <li key={e.id} className="py-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Link href={`${base}/sports/${e.category_id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{e.sport} {e.category}</Link>
                    <span className="text-muted">{e.season}</span> <EnrollmentBadge status={e.status} />
                    <span className="text-sm text-muted">Desde {formatDate(e.starts_on)}{e.ends_on && ` hasta ${formatDate(e.ends_on)}`}</span>
                  </div>
                  {e.can_manage && <EnrollmentActions slug={slug} id={e.id} status={e.status} person={person.first_name} />}
                </li>
              ))}
            </ul>
          )}
          {active && open.length > 0 && (
            <ActionForm action={enroll.bind(null, slug)} resetOnSuccess className="mt-4 grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
              <input type="hidden" name="personId" value={id} />
              <FormSelect label="Categoría deportiva" name="categoryId" defaultValue="" placeholder="Elegí"
                options={open.map((c) => ({ value: c.id, label: `${c.sport} ${c.name}, ${c.season}${c.capacity !== null && c.taken >= c.capacity ? " (completa)" : ""}` }))} />
              <FormField label="Desde" name="startsOn" id="enroll-since" type="date" defaultValue={now} />
              <FormField label="Motivo de excepción (opcional)" name="exceptionReason" maxLength={300} hint="Sólo si la edad no corresponde a la categoría." />
              <Submit className="self-start justify-self-start sm:mt-6">Inscribir</Submit>
            </ActionForm>
          )}
        </Section>
      )}

      <Section title="Historial">
        {history.length === 0 ? <Empty title="Todavía no hay cambios de estado." /> : (
          <ol className="grid gap-3">
            {history.map((h) => (
              <li key={h.id}>
                <span className="font-semibold">{h.entity_type === "membership" ? `Socio: ${membershipStatus[h.to_status as MembershipStatus]}` : `Inscripción: ${enrollmentStatus[h.to_status as EnrollmentStatus]}`}</span>
                {h.reason && <span>. {h.reason}</span>}
                <span className="block text-sm text-muted">{formatDateTime(h.created_at)}{h.actor && ` · ${h.actor}`}</span>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
}
