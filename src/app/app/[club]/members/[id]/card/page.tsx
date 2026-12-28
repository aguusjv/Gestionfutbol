import type { Metadata } from "next";
import { ActionForm, ConfirmAction, FormField, Submit } from "@/components/action-form";
import { MemberCard } from "@/components/member-card";
import { Empty, PageHeader, Section } from "@/components/ui";
import { formatDate, today } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { createException, renewCredential, revokeException } from "@/modules/gate/actions";
import { getCredential, listExceptions } from "@/modules/gate/service";
import { listMemberships } from "@/modules/members/service";
import { loadPerson } from "@/modules/people/load";

export const metadata: Metadata = { title: "Carnet" };

export default async function StaffCardPage({ params }: PageProps<"/app/[club]/members/[id]/card">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaff(slug, "people.write");
  const person = await loadPerson(context, id);
  const override = can("gate.override");
  const [token, memberships, exceptions] = await Promise.all([getCredential(context, id), listMemberships(context, id), override ? listExceptions(context, id) : []]);
  const name = `${person.first_name} ${person.last_name}`;
  return (
    <>
      <PageHeader title={`Carnet de ${name}`} back={{ href: `/app/${club.slug}/members/${id}`, label: `${person.last_name}, ${person.first_name}` }} />
      {token ? (
        <div className="mb-8">
          <MemberCard club={club} name={name} number={memberships.find((m) => m.status !== "ended")?.member_number ?? null} token={token} />
          <ConfirmAction action={renewCredential.bind(null, slug)} fields={{ personId: id }} label="Anular y emitir otro" className="mt-3 max-w-sm"
            question="El código actual deja de funcionar en portería. El nuevo aparece acá y en el portal." confirmLabel="Emitir otro" />
        </div>
      ) : <Empty title="No tiene carnet.">La ficha está dada de baja.</Empty>}
      {override && (
        <Section title="Excepciones de ingreso" description="Mientras dure, portería la ve habilitada aunque no cumpla las reglas.">
          <ul className="divide-y divide-line">
            {exceptions.map((e) => (
              <li key={e.id} className="py-2">Hasta el {formatDate(e.valid_until)}. {e.reason}
                <ConfirmAction action={revokeException.bind(null, slug)} fields={{ id: e.id }} label="Quitar" question="Vuelven a valer las reglas del club." confirmLabel="Quitar" /></li>
            ))}
          </ul>
          <ActionForm action={createException.bind(null, slug)} resetOnSuccess className="mt-3 grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
            <input type="hidden" name="personId" value={id} />
            <FormField label="Hasta" name="validUntil" type="date" defaultValue={today()} min={today()} />
            <FormField label="Motivo" name="reason" maxLength={300} />
            <Submit variant="secondary" className="justify-self-start">Autorizar</Submit>
          </ActionForm>
        </Section>
      )}
    </>
  );
}
