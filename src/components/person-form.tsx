import Link from "next/link";
import type { ActionState } from "@/lib/action";
import { documentTypes } from "@/modules/people/schema";
import type { Person } from "@/modules/people/service";
import { ActionForm, FormField, FormSelect, Submit } from "./action-form";
import { buttonClass } from "./ui";

export function PersonForm({ action, person, cancelHref }: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>; person?: Person; cancelHref: string;
}) {
  return (
    <ActionForm action={action} className="grid max-w-2xl gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
      <FormField label="Nombre" name="firstName" defaultValue={person?.first_name} maxLength={80} />
      <FormField label="Apellido" name="lastName" defaultValue={person?.last_name} maxLength={80} />
      <FormSelect label="Tipo de documento" name="documentType" defaultValue={person?.document_type ?? "DNI"}
        options={Object.entries(documentTypes).map(([value, label]) => ({ value, label }))} />
      <FormField label="Número" name="documentNumber" defaultValue={person?.document_number ?? ""} hint="Opcional. Evita fichas repetidas." />
      <FormField label="Fecha de nacimiento" name="birthDate" type="date" defaultValue={person?.birth_date ?? ""} />
      <FormField label="Teléfono" name="phone" type="tel" defaultValue={person?.phone ?? ""} maxLength={40} />
      <FormField label="Correo" name="email" type="email" defaultValue={person?.email ?? ""} />
      <FormField label="Domicilio" name="address" defaultValue={person?.address ?? ""} maxLength={200} />
      <div className="flex gap-2 sm:col-span-2">
        <Submit>{person ? "Guardar cambios" : "Crear persona"}</Submit>
        <Link href={cancelHref} className={buttonClass("secondary")}>Cancelar</Link>
      </div>
    </ActionForm>
  );
}
