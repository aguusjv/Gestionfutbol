import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormField, Submit } from "@/components/action-form";
import { GuardianForm } from "@/components/guardian-form";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { ageOn, formatDate, formatDateTime, today } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { invitePortal, revokeInvitation } from "@/modules/identity/actions";
import { addGuardianship, revokeGuardianship, revokePortalAccess, searchPeople, setPersonStatus, verifyGuardianship } from "@/modules/people/actions";
import { loadPerson } from "@/modules/people/load";
import { relationships } from "@/modules/people/schema";
import { getPortalAccess, listGuardianships, type Guardianship } from "@/modules/people/service";

export const metadata: Metadata = { title: "Ficha" };

export default async function PersonPage({ params }: PageProps<"/app/[club]/members/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, can, has } = await requireStaff(slug, "people.read");
  const person = await loadPerson(context, id);
  const [relations, access] = await Promise.all([listGuardianships(context, id), getPortalAccess(context, id)]);
  const base = `/app/${club.slug}/members`;
  const now = today();
  const age = person.birth_date ? ageOn(person.birth_date, now) : null;
  const guardians = relations.filter((r) => r.role === "guardian");
  const dependents = relations.filter((r) => r.role === "dependent");
  const adultWithGuardian = age !== null && age >= 18 && guardians.some((g) => g.in_force);

  return (
    <>
      <Section title="Datos">
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Datum label="Estado">{person.status === "active" ? <Badge tone="ok">Activa</Badge> : <Badge>Inactiva</Badge>}</Datum>
          <Datum label="Documento">{person.document_number ? `${person.document_type} ${person.document_number}` : "Sin cargar"}</Datum>
          <Datum label="Nacimiento">{person.birth_date ? `${formatDate(person.birth_date)} (${age} años)` : "Sin cargar"}</Datum>
          <Datum label="Correo">{person.email ?? "Sin cargar"}</Datum>
          <Datum label="Teléfono">{person.phone ?? "Sin cargar"}</Datum>
          <Datum label="Domicilio">{person.address ?? "Sin cargar"}</Datum>
        </dl>
        {can("people.write") && (
          <div className="mt-4 flex flex-wrap items-start gap-x-6 gap-y-2">
            <Link href={`${base}/${id}/edit`} className={buttonClass("secondary")}>Editar datos</Link>
            {has("gate") && person.status === "active" && <Link href={`${base}/${id}/card`} className={buttonClass("secondary")}>Carnet</Link>}
            {person.status === "active" ? (
              <ConfirmAction action={setPersonStatus.bind(null, slug)} fields={{ id, status: "inactive" }} label="Dar de baja"
                question="Deja de figurar entre las personas activas. Antes hay que cerrar su condición de socio y sus inscripciones. La ficha y su historial se conservan." confirmLabel="Dar de baja" />
            ) : (
              <ActionForm action={setPersonStatus.bind(null, slug)}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="active" />
                <Submit variant="ghost">Reactivar</Submit>
              </ActionForm>
            )}
          </div>
        )}
      </Section>

      <Section title="Tutores y personas a cargo">
        {adultWithGuardian && (
          <p className="mb-4 rounded-md bg-warn-soft px-3 py-2 text-warn">Ya es mayor de edad y tiene tutores con acceso a sus datos. Revisá si corresponde mantenerlo.</p>
        )}
        {relations.length === 0 && <Empty title="No tiene vínculos cargados." />}
        <Relations title="Está a cargo de" list={guardians} base={base} slug={slug} manage={can("guardians.manage")} />
        <Relations title="Tiene a cargo a" list={dependents} base={base} slug={slug} manage={can("guardians.manage")} />
        {can("guardians.manage") && (
          <details className="mt-4">
            <summary className={buttonClass("secondary", "list-none")}>Agregar un vínculo</summary>
            <div className="mt-4"><GuardianForm personId={id} today={now} action={addGuardianship.bind(null, slug)} search={searchPeople.bind(null, slug)} /></div>
          </details>
        )}
      </Section>

      <Section title="Acceso al portal" description="Con su cuenta ve su propia ficha y la de las personas que tiene a cargo.">
        {access.link_id ? (
          <div className="grid justify-items-start gap-2">
            <Badge tone="ok">Tiene acceso</Badge>
            {can("portal.manage") && (
              <ConfirmAction action={revokePortalAccess.bind(null, slug)} fields={{ id: access.link_id }} label="Quitar acceso"
                question="Deja de ver sus datos y los de las personas a cargo en el acto. Podés volver a invitarla." confirmLabel="Quitar acceso" />
            )}
          </div>
        ) : (
          <div className="grid gap-4">
            {access.invitation_id && access.expires_at && (
              <div>
                <p><Badge tone="warn">Invitación pendiente</Badge> <span className="text-muted">Vence el {formatDateTime(access.expires_at)}</span></p>
                {can("portal.manage") && (
                  <ConfirmAction action={revokeInvitation.bind(null, slug)} fields={{ id: access.invitation_id }} label="Anular invitación"
                    question="El enlace enviado deja de funcionar." confirmLabel="Anular invitación" />
                )}
              </div>
            )}
            {!access.invitation_id && !can("portal.manage") && <p>Todavía no tiene acceso.</p>}
            {can("portal.manage") && (
              <ActionForm action={invitePortal.bind(null, slug)} className="grid max-w-md gap-3">
                <input type="hidden" name="personId" value={id} />
                <FormField label="Correo" name="email" id="portal-email" type="email" defaultValue={person.email ?? ""}
                  hint={access.invitation_id ? "Un enlace nuevo reemplaza al anterior." : "La cuenta queda asociada a este correo."} />
                <Submit variant="secondary" className="justify-self-start">Crear enlace de invitación</Submit>
              </ActionForm>
            )}
          </div>
        )}
      </Section>
    </>
  );
}

function Datum({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-sm text-muted">{label}</dt><dd className="break-words">{children}</dd></div>;
}

function Relations({ title, list, base, slug, manage }: {
  title: string; list: Guardianship[]; base: string; slug: string; manage: boolean;
}) {
  if (list.length === 0) return null;
  return (
    <div className="mb-4">
      <h3 className="text-base">{title}</h3>
      <ul className="divide-y divide-line">
        {list.map((g) => (
          <li key={g.id} className="py-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link href={`${base}/${g.other_id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{g.other_name}</Link>
              <span className="text-muted">{relationships[g.relationship as keyof typeof relationships]}</span>
              {g.revoked ? <Badge>Revocada</Badge> : !g.verified ? <Badge tone="warn">Sin verificar</Badge>
                : g.in_force ? <Badge tone="ok">Vigente</Badge> : <Badge>Fuera de fecha</Badge>}
              <span className="text-sm text-muted">Desde {formatDate(g.starts_on)}{g.ends_on && ` hasta ${formatDate(g.ends_on)}`}{g.revoke_reason && ` · Motivo: ${g.revoke_reason}`}</span>
            </div>
            {manage && !g.revoked && (
              <div className="flex flex-wrap items-start gap-x-5">
                {!g.verified && (
                  <ConfirmAction action={verifyGuardianship.bind(null, slug)} fields={{ id: g.id }} label="Verificar"
                    question="Confirmá que viste la documentación que acredita el vínculo. Desde ahora el tutor ve los datos en el portal." confirmLabel="Vi la documentación" />
                )}
                <ConfirmAction action={revokeGuardianship.bind(null, slug)} fields={{ id: g.id }} label="Revocar vínculo"
                  question="El tutor deja de ver los datos en el acto. Queda en el historial." reason="Motivo" confirmLabel="Revocar" />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
