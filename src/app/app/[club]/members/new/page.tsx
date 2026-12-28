import type { Metadata } from "next";
import { PersonForm } from "@/components/person-form";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { createPerson } from "@/modules/people/actions";

export const metadata: Metadata = { title: "Nueva persona" };

export default async function NewPerson({ params }: PageProps<"/app/[club]/members/new">) {
  const { club } = await requireStaff((await params).club, "people.write");
  const list = `/app/${club.slug}/members`;
  return (
    <>
      <PageHeader title="Nueva persona" back={{ href: list, label: "Personas" }} />
      <PersonForm action={createPerson.bind(null, club.slug)} cancelHref={list} />
    </>
  );
}
