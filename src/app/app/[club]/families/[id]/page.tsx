import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { ChoosePersonForm } from "@/components/choose-person-form";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { ageOn, today } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { addFamilyMember, removeFamilyMember, updateFamily } from "@/modules/members/actions";
import { getFamily } from "@/modules/members/service";
import { searchPeople } from "@/modules/people/actions";

export const metadata: Metadata = { title: "Grupo familiar" };

export default async function FamilyPage({ params }: PageProps<"/app/[club]/families/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaff(slug, "people.read");
  const family = await loadOr404(id, (valid) => getFamily(context, valid));
  const manage = can("families.manage");
  const now = today();
  return (
    <>
      <PageHeader title={family.name} back={{ href: `/app/${club.slug}/families`, label: "Familias" }} />
      <Section title="Integrantes" description="Pertenecer al grupo no da acceso a los datos de los demás. Eso lo define la tutoría de cada ficha.">
        {family.members.length === 0 ? <Empty title="El grupo no tiene integrantes." /> : (
          <ul className="divide-y divide-line">
            {family.members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-x-4 py-1">
                <span className="flex min-h-11 flex-wrap items-center gap-x-3">
                  <Link href={`/app/${club.slug}/members/${m.person_id}`} className="font-semibold text-brand-text underline underline-offset-4">{m.last_name}, {m.first_name}</Link>
                  {m.birth_date && <span className="text-muted">{ageOn(m.birth_date, now)} años</span>}
                  {m.person_id === family.payer_id && <Badge tone="ok">Responsable de pago</Badge>}
                </span>
                {manage && m.person_id !== family.payer_id && (
                  <ConfirmAction action={removeFamilyMember.bind(null, slug)} fields={{ id: m.id }} label="Quitar del grupo"
                    question="Deja de contar para los pagos del grupo. Su ficha no cambia." confirmLabel="Quitar" />
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {manage && (
        <>
          <Section title="Sumar a alguien">
            <ChoosePersonForm action={addFamilyMember.bind(null, slug, id)} search={searchPeople.bind(null, slug)}
              exclude={family.members.map((m) => m.person_id)} submitLabel="Sumar al grupo" />
          </Section>
          <Section title="Datos del grupo">
            <ActionForm action={updateFamily.bind(null, slug, id)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
              <FormField label="Nombre del grupo" name="name" defaultValue={family.name} maxLength={80} />
              <FormSelect label="Responsable de pago" name="payerId" defaultValue={family.payer_id ?? ""} placeholder="Sin definir"
                options={family.members.map((m) => ({ value: m.person_id, label: `${m.last_name}, ${m.first_name}` }))} />
              <Submit className="justify-self-start">Guardar cambios</Submit>
            </ActionForm>
          </Section>
        </>
      )}
    </>
  );
}
