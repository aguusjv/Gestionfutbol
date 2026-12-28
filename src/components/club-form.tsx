import { saveSettings } from "@/modules/tenants/actions";
import type { ClubSettings } from "@/modules/tenants/service";
import { ActionForm, FormField, Submit } from "./action-form";
import { CrestEditor } from "./crest-editor";

export function ClubForm({ slug, settings: s }: { slug: string; settings: ClubSettings }) {
  return (
    <ActionForm action={saveSettings.bind(null, slug)} className="grid max-w-2xl gap-5 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
      <div className="sm:col-span-2"><FormField label="Nombre del club" name="name" defaultValue={s.name} maxLength={120} /></div>
      <FormField label="Correo de contacto" name="contactEmail" type="email" defaultValue={s.contact_email ?? ""} />
      <FormField label="Teléfono" name="contactPhone" type="tel" defaultValue={s.contact_phone ?? ""} maxLength={40} />
      <CrestEditor name={s.name} primary={s.primary_color} secondary={s.secondary_color} pattern={s.crest_pattern} />
      <Submit className="justify-self-start">Guardar cambios</Submit>
    </ActionForm>
  );
}
