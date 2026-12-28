import type { ActionState } from "@/lib/action";
import type { DocumentType } from "@/modules/tenants/service";
import { ActionForm, FormField, FormSelect, Submit } from "./action-form";

export function DocumentForm({ action, personId, types, fileRequired }: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>; personId: string; types: DocumentType[]; fileRequired?: boolean;
}) {
  return (
    <ActionForm action={action} resetOnSuccess className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
      <input type="hidden" name="personId" value={personId} />
      <FormSelect label="Documentación" name="typeId" defaultValue="" placeholder="Elegí"
        options={types.filter((t) => t.is_active).map((t) => ({ value: t.id, label: t.name + (t.requires_expiry ? " (con vencimiento)" : "") }))} />
      <FormField label={fileRequired ? "Archivo" : "Archivo (opcional)"} name="file" type="file" accept="application/pdf,image/jpeg,image/png"
        hint="PDF, JPG o PNG de hasta 4 MB." className="py-2" />
      <FormField label="Fecha de emisión (opcional)" name="issuedOn" type="date" />
      <FormField label="Vence el" name="expiresOn" type="date" hint="Obligatorio si la documentación vence." />
      <Submit className="justify-self-start">Cargar documentación</Submit>
    </ActionForm>
  );
}
