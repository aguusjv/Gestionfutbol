import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";
import { requireStaff } from "@/lib/session";
import { loadPerson } from "@/modules/people/load";

export default async function PersonLayout({ children, params }: LayoutProps<"/app/[club]/members/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaff(slug, "people.read");
  const person = await loadPerson(context, id);
  const base = `/app/${club.slug}/members`;
  return (
    <>
      <PageHeader title={`${person.last_name}, ${person.first_name}`} back={{ href: base, label: "Personas" }} />
      <Tabs label="Ficha" items={[
        { href: `${base}/${id}`, label: "Datos" },
        { href: `${base}/${id}/club`, label: "Socio e inscripciones" },
        ...(can("charges.read") ? [{ href: `${base}/${id}/account`, label: "Cuenta" }] : []),
        ...(can("documents.read") ? [{ href: `${base}/${id}/documents`, label: "Documentación" }] : []),
      ]} />
      {children}
    </>
  );
}
