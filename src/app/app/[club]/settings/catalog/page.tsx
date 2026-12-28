import type { Metadata } from "next";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { addBranch, addSport, setCatalogActive } from "@/modules/tenants/actions";
import { type CatalogItem, listBranches, listSports } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Sedes y disciplinas" };

export default async function CatalogPage({ params }: PageProps<"/app/[club]/settings/catalog">) {
  const { club, context } = await requireStaff((await params).club, "settings.manage");
  const [branches, sports] = await Promise.all([listBranches(context), listSports(context)]);
  return (
    <>
      <PageHeader title="Sedes y disciplinas" />
      <Section title="Sedes">
        <Items kind="branch" items={branches} slug={club.slug} empty="Todavía no hay sedes." />
        <ActionForm action={addBranch.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-2xl items-start gap-3 sm:grid-cols-2">
          <FormField label="Nombre de la sede" name="name" id="branch-name" maxLength={80} />
          <FormField label="Dirección (opcional)" name="address" maxLength={200} />
          <Submit variant="secondary" className="justify-self-start">Agregar sede</Submit>
        </ActionForm>
      </Section>
      <Section title="Disciplinas">
        <Items kind="sport" items={sports} slug={club.slug} empty="Todavía no hay disciplinas." />
        <ActionForm action={addSport.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-sm gap-3">
          <FormField label="Nombre de la disciplina" name="name" id="sport-name" maxLength={60} />
          <Submit variant="secondary" className="justify-self-start">Agregar disciplina</Submit>
        </ActionForm>
      </Section>
    </>
  );
}

function Items({ kind, items, slug, empty }: { kind: "branch" | "sport"; items: CatalogItem[]; slug: string; empty: string }) {
  if (items.length === 0) return <Empty title={empty} />;
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <li key={item.id} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4">
          <span><strong>{item.name}</strong> {item.address && <span className="text-muted">{item.address}</span>} {!item.is_active && <Badge>Inactiva</Badge>}</span>
          <ActionForm action={setCatalogActive.bind(null, slug)}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={item.id} />
            <input type="hidden" name="active" value={String(!item.is_active)} />
            <Submit variant="ghost">{item.is_active ? "Desactivar" : "Activar"}<span className="sr-only"> {item.name}</span></Submit>
          </ActionForm>
        </li>
      ))}
    </ul>
  );
}
