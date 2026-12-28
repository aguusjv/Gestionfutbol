import type { Metadata } from "next";
import { PersonForm } from "@/components/person-form";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { updatePerson } from "@/modules/people/actions";
import { loadPerson } from "@/modules/people/load";

export const metadata: Metadata = { title: "Editar persona" };

export default async function EditPerson({ params }: PageProps<"/app/[club]/members/[id]/edit">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaff(slug, "people.write");
  const person = await loadPerson(context, id);
  const page = `/app/${club.slug}/members/${id}`;
  return (
    <>
      <PageHeader title="Editar datos" back={{ href: page, label: `${person.last_name}, ${person.first_name}` }} />
      <PersonForm action={updatePerson.bind(null, club.slug, id)} person={person} cancelHref={page} />
    </>
  );
}
