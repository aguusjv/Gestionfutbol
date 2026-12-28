import type { Metadata } from "next";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Section } from "@/components/ui";
import { moneyInput } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { saveSettings } from "@/modules/expenses/actions";
import { getExpenseSettings } from "@/modules/expenses/service";

export const metadata: Metadata = { title: "Reglas de gastos" };

export default async function RulesPage({ params }: PageProps<"/app/[club]/expenses/rules">) {
  const { club, context } = await requireStaff((await params).club, "settings.manage");
  const settings = await getExpenseSettings(context);
  return (
    <Section title="Reglas de aprobación" description="Aprueba quien tiene el permiso «Aprobar, observar o rechazar gastos». Al principio lo tiene sólo la comisión directiva.">
      <ActionForm action={saveSettings.bind(null, club.slug)} className="grid max-w-md gap-4">
        <FormField label="Desde este importe aprueban dos personas" name="secondFrom" inputMode="decimal" autoComplete="off"
          defaultValue={settings.second_approval_minor === null ? "" : moneyInput(settings.second_approval_minor)} hint="Vacío: siempre alcanza con una." />
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="allowSelf" defaultChecked={settings.allow_self_approval} className="size-4 shrink-0" /> Permitir que alguien apruebe lo que pidió o rindió</label>
        <p className="text-sm text-muted">Conviene dejarlo sin marcar. Sirve para clubes donde una sola persona hace todo.</p>
        <Submit className="justify-self-start">Guardar cambios</Submit>
      </ActionForm>
    </Section>
  );
}
