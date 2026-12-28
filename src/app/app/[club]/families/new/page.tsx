import type { Metadata } from "next";
import { FormField } from "@/components/action-form";
import { ChoosePersonForm } from "@/components/choose-person-form";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { createFamily } from "@/modules/members/actions";
import { searchPeople } from "@/modules/people/actions";

export const metadata: Metadata = { title: "Nuevo grupo familiar" };

export default async function NewFamily({ params }: PageProps<"/app/[club]/families/new">) {
  const { club } = await requireStaff((await params).club, "families.manage");
  return (
    <>
      <PageHeader title="Nuevo grupo familiar" back={{ href: `/app/${club.slug}/families`, label: "Familias" }} />
      <p className="mb-4 max-w-prose text-muted">Elegí a quien se hace cargo de los pagos. Después sumás al resto.</p>
      <ChoosePersonForm action={createFamily.bind(null, club.slug)} search={searchPeople.bind(null, club.slug)} submitLabel="Crear grupo">
        <FormField label="Nombre del grupo" name="name" placeholder="Familia Acosta" maxLength={80} />
      </ChoosePersonForm>
    </>
  );
}
