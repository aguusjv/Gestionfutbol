import type { Metadata } from "next";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { CatalogItems } from "@/components/catalog-items";
import { PageHeader, Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { addDocumentType, addMembershipType } from "@/modules/tenants/actions";
import { listDocumentTypes, listMembershipTypes } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Tipos de socio y documentos" };

export default async function RecordsSettings({ params }: PageProps<"/app/[club]/settings/records">) {
  const { club, context } = await requireStaff((await params).club, "settings.manage");
  const [types, documents] = await Promise.all([listMembershipTypes(context), listDocumentTypes(context)]);
  return (
    <>
      <PageHeader title="Tipos de socio y documentos" />
      <Section title="Categorías de socio">
        <CatalogItems kind="membership_type" items={types} slug={club.slug} empty="Todavía no hay categorías de socio." />
        <ActionForm action={addMembershipType.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-sm gap-3">
          <FormField label="Nombre de la categoría" name="name" id="membership-name" maxLength={60} />
          <Submit variant="secondary" className="justify-self-start">Agregar categoría</Submit>
        </ActionForm>
      </Section>
      <Section title="Documentación que pide el club">
        <CatalogItems kind="document_type" slug={club.slug} empty="Todavía no hay tipos de documentación."
          items={documents.map((d) => ({ ...d, detail: d.requires_expiry ? "Con vencimiento" : null }))} />
        <ActionForm action={addDocumentType.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-sm gap-3">
          <FormField label="Nombre del documento" name="name" id="document-name" maxLength={60} />
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="requiresExpiry" className="size-4" /> Tiene fecha de vencimiento</label>
          <Submit variant="secondary" className="justify-self-start">Agregar documento</Submit>
        </ActionForm>
      </Section>
    </>
  );
}
