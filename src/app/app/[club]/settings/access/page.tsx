import type { Metadata } from "next";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { PageHeader } from "@/components/ui";
import { moneyInput } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { savePolicy } from "@/modules/gate/actions";
import { getPolicy } from "@/modules/gate/service";
import { listDocumentTypes } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Reglas de ingreso" };

export default async function AccessSettings({ params }: PageProps<"/app/[club]/settings/access">) {
  const { club, context } = await requireStaff((await params).club, "settings.manage");
  const [policy, types] = await Promise.all([getPolicy(context), listDocumentTypes(context)]);
  return (
    <>
      <PageHeader title="Reglas de ingreso" />
      <p className="mb-5 max-w-prose">Portería ve si la persona está habilitada y el motivo, nunca cuánto debe. Secretaría puede autorizar excepciones desde el carnet de cada persona.</p>
      <ActionForm action={savePolicy.bind(null, club.slug)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
        <div className="sm:col-span-2">
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="requireActive" defaultChecked={policy.require_active} className="size-4 shrink-0" /> Tiene que ser socio activo o tener una inscripción activa</label>
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="blockOnDebt" defaultChecked={policy.block_on_debt} className="size-4 shrink-0" /> No ingresa si su grupo familiar tiene cuotas vencidas</label>
        </div>
        <FormField label="Días de gracia" name="graceDays" inputMode="numeric" defaultValue={policy.grace_days} hint="Después del vencimiento, antes de frenar el ingreso." />
        <FormField label="Deuda vencida tolerada" name="maxDebt" inputMode="decimal" defaultValue={moneyInput(policy.max_debt_minor)} hint="Hasta este importe ingresa igual." />
        <FormSelect label="Documentación exigida" name="documentTypeId" defaultValue={policy.document_type_id ?? ""} placeholder="Ninguna"
          hint="Si falta o venció, portería ve «Requiere revisión»." options={types.filter((t) => t.is_active).map((t) => ({ value: t.id, label: t.name }))} />
        <div className="sm:col-span-2"><Submit>Guardar cambios</Submit></div>
      </ActionForm>
    </>
  );
}
