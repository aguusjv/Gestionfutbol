import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CategoryForm } from "@/components/category-form";
import { PageHeader } from "@/components/ui";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { updateCategory } from "@/modules/sports/actions";
import { getCategory } from "@/modules/sports/service";
import { listBranches, listDocumentTypes } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Editar categoría" };

export default async function EditCategory({ params }: PageProps<"/app/[club]/sports/[id]/edit">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaff(slug);
  const category = await loadOr404(id, (valid) => getCategory(context, valid));
  if (!category.can_edit) notFound();
  const [branches, types] = await Promise.all([listBranches(context), listDocumentTypes(context)]);
  const title = `${category.sport} ${category.name}`;
  return (
    <>
      <PageHeader title={`Editar ${title}`} back={{ href: `/app/${club.slug}/sports/${id}`, label: title }} />
      <CategoryForm action={updateCategory.bind(null, slug, id)} category={category}
        documentTypes={types.filter((t) => t.is_active || t.id === category.match_document_id).map((t) => ({ value: t.id, label: t.name }))}
        branches={branches.filter((b) => b.is_active || b.id === category.branch_id).map((b) => ({ value: b.id, label: b.name }))} />
    </>
  );
}
