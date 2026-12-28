import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormSelect } from "@/components/action-form";
import { CategoryForm } from "@/components/category-form";
import { Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { createCategory } from "@/modules/sports/actions";
import { listManagedSports } from "@/modules/sports/service";
import { listBranches, listDocumentTypes, listSeasons } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Nueva categoría" };

export default async function NewCategory({ params }: PageProps<"/app/[club]/sports/new">) {
  const { club, context, can, canSomewhere } = await requireStaff((await params).club);
  if (!canSomewhere("sports.manage")) notFound();
  const [sports, seasons, branches, types] = await Promise.all([listManagedSports(context), listSeasons(context), listBranches(context), listDocumentTypes(context)]);
  const options = (list: { id: string; name: string }[]) => list.map((x) => ({ value: x.id, label: x.name }));
  const open = seasons.filter((s) => s.is_active);
  return (
    <>
      <PageHeader title="Nueva categoría" back={{ href: `/app/${club.slug}/sports`, label: "Categorías" }} />
      {sports.length === 0 || open.length === 0 ? (
        <Empty title={open.length === 0 ? "Primero hace falta una temporada activa." : "Primero hace falta una disciplina."}>
          {can("settings.manage") ? <Link href={`/app/${club.slug}/settings/catalog`} className="text-brand-text underline">Ir a sedes y disciplinas</Link> : "Pedile a quien administra el club que la cargue."}
        </Empty>
      ) : (
        <CategoryForm action={createCategory.bind(null, club.slug)} branches={options(branches.filter((b) => b.is_active))} documentTypes={options(types.filter((t) => t.is_active))}>
          <FormSelect label="Temporada" name="seasonId" options={options(open)} />
          <FormSelect label="Disciplina" name="sportId" options={options(sports)} />
        </CategoryForm>
      )}
    </>
  );
}
