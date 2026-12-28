import type { Metadata } from "next";
import { DocumentForm } from "@/components/document-form";
import { DocumentList } from "@/components/document-list";
import { Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { uploadDocument } from "@/modules/documents/actions";
import { listDocuments } from "@/modules/documents/service";
import { loadPerson } from "@/modules/people/load";
import { listDocumentTypes } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Documentación" };

export default async function PersonDocuments({ params }: PageProps<"/app/[club]/members/[id]/documents">) {
  const { club: slug, id } = await params;
  const { context, can } = await requireStaff(slug, "documents.read");
  await loadPerson(context, id);
  const [documents, types] = await Promise.all([listDocuments(context, id), listDocumentTypes(context)]);
  return (
    <>
      <Section title="Cargada">
        <DocumentList documents={documents} slug={slug} canOpen={can("documents.files")} canReview={can("documents.manage")}
          empty="Todavía no hay documentación de esta persona." />
      </Section>
      {can("documents.manage") && (
        <Section title="Cargar documentación" description="Los archivos quedan en un depósito privado. Cada vez que alguien abre uno, queda registrado.">
          <DocumentForm action={uploadDocument.bind(null, slug)} personId={id} types={types} />
        </Section>
      )}
    </>
  );
}
