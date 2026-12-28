import type { ReactNode } from "react";
import type { ActionState } from "@/lib/action";
import type { Category } from "@/modules/sports/service";
import { ActionForm, FormField, FormSelect, Submit } from "./action-form";

type Option = { value: string; label: string };

export function CategoryForm({ action, branches, documentTypes, category, children }: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>; branches: Option[]; documentTypes: Option[]; category?: Category; children?: ReactNode;
}) {
  return (
    <ActionForm action={action} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
      {children}
      <FormField label="Nombre" name="name" defaultValue={category?.name} maxLength={60} hint="Por ejemplo: Sub-13 o Primera" />
      <FormSelect label="Sede" name="branchId" defaultValue={category?.branch_id ?? ""} placeholder="Sin definir" options={branches} />
      <FormField label="Nacidos desde (opcional)" name="bornFrom" type="date" defaultValue={category?.born_from ?? ""} />
      <FormField label="Nacidos hasta (opcional)" name="bornTo" type="date" defaultValue={category?.born_to ?? ""} />
      <FormField label="Cupo (opcional)" name="capacity" inputMode="numeric" defaultValue={category?.capacity ?? ""} hint="Vacío: sin límite." />
      <FormField label="Horario (opcional)" name="schedule" defaultValue={category?.schedule ?? ""} maxLength={200} />
      <FormField label="Responsable (opcional)" name="responsible" defaultValue={category?.responsible ?? ""} maxLength={120} />
      <FormSelect label="Documento para jugar (opcional)" name="matchDocumentId" defaultValue={category?.match_document_id ?? ""} placeholder="Ninguno" options={documentTypes}
        hint="Al convocar, avisa si falta o está vencido." />
      <div className="sm:col-span-2">
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" name="acceptsRequests" defaultChecked={category?.accepts_requests} className="size-4 shrink-0" /> Las familias pueden pedir lugar desde el portal
        </label>
        {category && (
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" name="isActive" defaultChecked={category.is_active} className="size-4 shrink-0" /> Abierta a inscripciones nuevas
          </label>
        )}
      </div>
      <Submit className="justify-self-start">{category ? "Guardar cambios" : "Crear categoría"}</Submit>
    </ActionForm>
  );
}
