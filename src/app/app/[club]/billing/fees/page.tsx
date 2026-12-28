import type { Metadata } from "next";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { today } from "@/lib/format";
import { formatMoney, percentInput } from "@/lib/money";
import { formatPeriod, periodOf, periodOptions } from "@/lib/period";
import { requireStaff } from "@/lib/session";
import { createFee, deactivateFee, saveBillingSettings, setFeeAmount } from "@/modules/billing/actions";
import { getBillingSettings, listFees } from "@/modules/billing/service";
import { listCategories } from "@/modules/sports/service";
import { listMembershipTypes, listSports } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Tarifas" };

export default async function FeesPage({ params }: PageProps<"/app/[club]/billing/fees">) {
  const { club, context, can } = await requireStaff((await params).club, "charges.read");
  const [fees, settings, types, sports, categories] = await Promise.all([
    listFees(context), getBillingSettings(context), listMembershipTypes(context), listSports(context), listCategories(context)]);
  const manage = can("fees.manage");
  const current = periodOf(today());
  const months = periodOptions(today(), -12, 12);
  const targets = [
    ...types.filter((t) => t.is_active).map((t) => ({ value: `membership:${t.id}`, label: `Socios ${t.name}` })),
    ...sports.filter((s) => s.is_active).map((s) => ({ value: `sport:${s.id}`, label: `${s.name}, todas las categorías` })),
    ...categories.filter((c) => c.is_active && c.season_open).map((c) => ({ value: `category:${c.id}`, label: `${c.sport} ${c.name}, ${c.season}` })),
  ];
  return (
    <>
      <Section title="Tarifas mensuales" description="La de una categoría vale más que la de su disciplina. Un aumento no cambia las cuotas ya generadas.">
        {fees.length === 0 && <Empty title="Todavía no hay tarifas." />}
        <ul className="divide-y divide-line">
          {fees.map((f) => {
            const inForce = f.versions.find((v) => v.valid_from <= current);
            const next = f.versions.filter((v) => v.valid_from > current).reverse();
            return (
              <li key={f.id} className="py-3">
                <div className="grid grid-cols-[1fr_auto] gap-x-4">
                  <div>
                    <p><strong>{f.name}</strong> {!f.is_active && <Badge>Inactiva</Badge>}</p>
                    <p className="text-sm text-muted">{f.target}{f.per_family && ". Una sola por grupo familiar"}{inForce && `. Desde ${formatPeriod(inForce.valid_from)}`}</p>
                    {next.map((v) => <p key={v.valid_from} className="text-sm">Desde {formatPeriod(v.valid_from)}: {formatMoney(BigInt(v.amount))}</p>)}
                  </div>
                  <p className="text-xl font-bold tabular-nums [font-stretch:80%]">{inForce ? formatMoney(BigInt(inForce.amount)) : "Todavía no rige"}</p>
                </div>
                {manage && f.is_active && (
                  <div className="flex flex-wrap items-start gap-x-6">
                    <details>
                      <summary className={buttonClass("ghost", "list-none [&::-webkit-details-marker]:hidden")}>Cambiar importe<span className="sr-only"> de {f.name}</span></summary>
                      <ActionForm action={setFeeAmount.bind(null, club.slug)} className="mt-1 grid max-w-md items-start gap-3 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
                        <input type="hidden" name="id" value={f.id} />
                        <FormField label="Importe nuevo" name="amount" id={`amount-${f.id}`} inputMode="decimal" autoComplete="off" />
                        <FormSelect label="Rige desde" name="validFrom" id={`from-${f.id}`} options={months} defaultValue={current} />
                        <Submit variant="secondary" className="justify-self-start">Guardar</Submit>
                      </ActionForm>
                    </details>
                    <ConfirmAction action={deactivateFee.bind(null, club.slug)} fields={{ id: f.id }} label="Desactivar"
                      question="Deja de generar cuotas. Las que ya existen no cambian." confirmLabel="Desactivar" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      {manage && (
        <Section title="Nueva tarifa">
          <ActionForm action={createFee.bind(null, club.slug)} resetOnSuccess className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
            <FormSelect label="A quién se cobra" name="target" defaultValue="" placeholder="Elegí" options={targets} />
            <FormField label="Nombre" name="name" maxLength={80} hint="Es lo que ve la familia: Cuota social." />
            <FormField label="Importe por mes" name="amount" inputMode="decimal" autoComplete="off" />
            <FormSelect label="Rige desde" name="validFrom" options={months} defaultValue={current} />
            <div className="sm:col-span-2">
              <label className="flex min-h-11 items-start gap-3 py-2"><input type="checkbox" name="perFamily" className="mt-1 size-4 shrink-0" />
                <span>Cobrar una sola vez por grupo familiar <span className="text-muted">Sólo para la cuota social. Sale a nombre del responsable de pago.</span></span></label>
            </div>
            <Submit className="justify-self-start">Crear tarifa</Submit>
          </ActionForm>
        </Section>
      )}

      <Section title="Vencimiento y descuento por hermanos">
        {manage ? (
          <ActionForm action={saveBillingSettings.bind(null, club.slug)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
            <FormField label="Día de vencimiento" name="dueDay" inputMode="numeric" defaultValue={settings.due_day} hint="Del 1 al 28 de cada mes." />
            <FormField label="Descuento por hermanos (%)" name="siblingPercent" inputMode="decimal" defaultValue={percentInput(settings.sibling_bp)} hint="0 para no aplicarlo." />
            <FormSelect label="A partir de" name="siblingMin" defaultValue={String(settings.sibling_min)} options={[2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} integrantes que hacen deporte` }))} />
            <FormSelect label="Se calcula sobre" name="siblingScope" defaultValue={settings.sibling_scope} options={[{ value: "all", label: "Todas las cuotas del grupo" }, { value: "sports", label: "Sólo las cuotas deportivas" }]} />
            <Submit className="justify-self-start">Guardar cambios</Submit>
          </ActionForm>
        ) : <p>Vencen el día {settings.due_day}. {settings.sibling_bp > 0 ? `Descuento del ${percentInput(settings.sibling_bp)} % desde ${settings.sibling_min} integrantes que hacen deporte.` : "Sin descuento por hermanos."}</p>}
      </Section>
    </>
  );
}
