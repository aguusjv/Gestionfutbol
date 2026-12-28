import type { Metadata } from "next";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { CrestEditor } from "@/components/crest-editor";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { saveSettings } from "@/modules/tenants/actions";
import { getSettings } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Datos del club" };

export default async function SettingsPage({ params }: PageProps<"/app/[club]/settings">) {
  const { club, context } = await requireStaff((await params).club, "settings.manage");
  const s = await getSettings(context);
  return (
    <>
      <PageHeader title="Datos del club" />
      <ActionForm action={saveSettings.bind(null, club.slug)} className="grid max-w-2xl gap-5 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
        <div className="sm:col-span-2"><FormField label="Nombre del club" name="name" defaultValue={s.name} maxLength={120} /></div>
        <FormField label="Correo de contacto" name="contactEmail" type="email" defaultValue={s.contact_email ?? ""} />
        <FormField label="Teléfono" name="contactPhone" type="tel" defaultValue={s.contact_phone ?? ""} maxLength={40} />
        <CrestEditor name={s.name} primary={s.primary_color} secondary={s.secondary_color} pattern={s.crest_pattern} />
        <Submit className="justify-self-start">Guardar cambios</Submit>
      </ActionForm>
    </>
  );
}
