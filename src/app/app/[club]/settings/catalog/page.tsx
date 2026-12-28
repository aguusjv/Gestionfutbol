import type { Metadata } from "next";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { CatalogItems } from "@/components/catalog-items";
import { PageHeader, Section } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { addBranch, addSeason, addSport } from "@/modules/tenants/actions";
import { listBranches, listSeasons, listSports } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Sedes y disciplinas" };

export default async function CatalogPage({ params }: PageProps<"/app/[club]/settings/catalog">) {
  const { club, context } = await requireStaff((await params).club, "settings.manage");
  const [branches, sports, seasons] = await Promise.all([listBranches(context), listSports(context), listSeasons(context)]);
  return (
    <>
      <PageHeader title="Sedes y disciplinas" />
      <Section title="Sedes">
        <CatalogItems kind="branch" items={branches.map((b) => ({ ...b, detail: b.address }))} slug={club.slug} empty="Todavía no hay sedes." />
        <ActionForm action={addBranch.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-2xl items-start gap-3 sm:grid-cols-2">
          <FormField label="Nombre de la sede" name="name" id="branch-name" maxLength={80} />
          <FormField label="Dirección (opcional)" name="address" maxLength={200} />
          <Submit variant="secondary" className="justify-self-start">Agregar sede</Submit>
        </ActionForm>
      </Section>
      <Section title="Disciplinas">
        <CatalogItems kind="sport" items={sports} slug={club.slug} empty="Todavía no hay disciplinas." />
        <ActionForm action={addSport.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-sm gap-3">
          <FormField label="Nombre de la disciplina" name="name" id="sport-name" maxLength={60} />
          <Submit variant="secondary" className="justify-self-start">Agregar disciplina</Submit>
        </ActionForm>
      </Section>
      <Section title="Temporadas" description="Las categorías se arman por temporada. Al desactivar una, no admite inscripciones nuevas.">
        <CatalogItems kind="season" slug={club.slug} empty="Todavía no hay temporadas."
          items={seasons.map((s) => ({ ...s, detail: `${formatDate(s.starts_on)} al ${formatDate(s.ends_on)}` }))} />
        <ActionForm action={addSeason.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-2xl items-start gap-3 sm:grid-cols-3 [&>div[aria-live]]:sm:col-span-3">
          <FormField label="Nombre de la temporada" name="name" id="season-name" maxLength={60} />
          <FormField label="Empieza" name="startsOn" type="date" />
          <FormField label="Termina" name="endsOn" type="date" />
          <Submit variant="secondary" className="justify-self-start">Agregar temporada</Submit>
        </ActionForm>
      </Section>
    </>
  );
}
