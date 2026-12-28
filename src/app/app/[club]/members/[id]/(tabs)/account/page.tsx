import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { BalanceSummary, ChargeList, NoticeList, PaymentList } from "@/components/account-view";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { buttonClass, Section } from "@/components/ui";
import { today } from "@/lib/format";
import { formatMoney, percentInput } from "@/lib/money";
import { formatPeriod, periodOptions } from "@/lib/period";
import { requireStaff } from "@/lib/session";
import { createBenefit, createCharge, revokeBenefit } from "@/modules/billing/actions";
import { benefitScopes } from "@/modules/billing/schema";
import { listBenefits } from "@/modules/billing/service";
import { applyCredit, registerPayment } from "@/modules/payments/actions";
import { manualMethods } from "@/modules/payments/schema";
import { getAccount, listCashAccounts } from "@/modules/payments/service";
import { loadPerson } from "@/modules/people/load";

export const metadata: Metadata = { title: "Cuenta" };

const wide = "grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2";
const summary = buttonClass("secondary", "list-none [&::-webkit-details-marker]:hidden");

export default async function AccountPage({ params }: PageProps<"/app/[club]/members/[id]/account">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaff(slug, "charges.read");
  await loadPerson(context, id);
  const [account, benefits, cash] = await Promise.all([getAccount(context, id), listBenefits(context, id), listCashAccounts(context)]);
  const now = today();
  const people = account.people.map((p) => ({ value: p.id, label: p.name }));
  const open = account.charges.filter((c) => !c.voided && c.balance_minor > 0n).reverse();
  const history = account.charges.filter((c) => c.voided || c.balance_minor === 0n);
  const canPay = can("payments.manage");

  return (
    <>
      <Section title={account.family ? `Cuenta de ${account.family.name}` : "Cuenta"} description={account.family ? "Reúne a todo el grupo familiar." : undefined}>
        <BalanceSummary account={account} />
        {account.family && <Link href={`/app/${club.slug}/families/${account.family.id}`} className="mt-2 inline-flex min-h-11 items-center text-brand-text underline underline-offset-4">Ver el grupo</Link>}
        {canPay && account.credit > 0n && open.length > 0 && (
          <ActionForm action={applyCredit.bind(null, slug)} className="mt-3 grid justify-items-start gap-2">
            <input type="hidden" name="personId" value={id} />
            <Submit variant="secondary">Usar el saldo a favor</Submit>
          </ActionForm>
        )}
      </Section>

      <Section title="Pendiente de pago">
        <ChargeList charges={open} slug={slug} canVoid={can("charges.manage")} empty="No debe nada." />
      </Section>

      {canPay && (
        <Section title="Registrar un pago">
          <ActionForm action={registerPayment.bind(null, slug)} resetOnSuccess className={wide}>
            <input type="hidden" name="key" value={randomUUID()} />
            <FormSelect label="Quién paga" name="payerId" defaultValue={account.family?.payer_id ?? id} options={people} />
            <FormField label="Importe" name="amount" inputMode="decimal" autoComplete="off" hint="Por ejemplo: 10.000" />
            <FormSelect label="Medio" name="method" defaultValue="" placeholder="Elegí" options={Object.entries(manualMethods).map(([value, label]) => ({ value, label }))} />
            <FormSelect label="Entra en" name="cashAccountId" defaultValue="" placeholder="Elegí" options={cash.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }))} />
            <FormField label="Fecha" name="paidOn" id="paid-on" type="date" defaultValue={now} max={now} />
            <FormField label="Referencia (opcional)" name="reference" maxLength={120} hint="Número de operación o de recibo en papel." />
            {open.length > 1 && (
              <details className="sm:col-span-2">
                <summary className="inline-flex min-h-11 items-center font-semibold text-brand-text underline underline-offset-4">Elegir qué cuotas paga</summary>
                <fieldset className="mt-1">
                  <legend className="mb-1 text-sm text-muted">Si no elegís ninguna, se paga primero lo más antiguo.</legend>
                  {open.map((c) => (
                    <label key={c.id} className="flex min-h-11 items-center gap-3">
                      <input type="checkbox" name="chargeIds" value={c.id} className="size-4 shrink-0" />
                      <span>{c.first_name}: {c.description}{c.period && `, ${formatPeriod(c.period)}`} ({formatMoney(c.balance_minor)})</span>
                    </label>
                  ))}
                </fieldset>
              </details>
            )}
            <Submit className="justify-self-start">Revisar el pago</Submit>
          </ActionForm>
        </Section>
      )}

      <Section title="Pagos">
        <PaymentList payments={account.payments} slug={slug} canReverse={canPay} empty="Todavía no hay pagos." />
      </Section>
      {account.notices.some((n) => n.status !== "accepted") && (
        <Section title="Transferencias informadas"><NoticeList notices={account.notices.filter((n) => n.status !== "accepted")} /></Section>
      )}

      <Section title="Becas y bonificaciones" description="No se suman entre sí ni al descuento por hermanos: en cada cuota se aplica la mayor.">
        {benefits.length === 0 ? <p className="text-muted">No tiene.</p> : (
          <ul className="divide-y divide-line">
            {benefits.map((b) => (
              <li key={b.id} className="py-2">
                <p><strong>{b.percent_bp !== null ? `${percentInput(b.percent_bp)} %` : `${formatMoney(b.amount_minor!)} por cuota`}</strong> para {b.for_name}. {benefitScopes[b.scope]}</p>
                <p className="text-sm text-muted">Desde {formatPeriod(b.valid_from)}{b.valid_to ? ` hasta ${formatPeriod(b.valid_to)}` : ", sin fecha de fin"}. {b.reason}</p>
                {can("fees.manage") && <ConfirmAction action={revokeBenefit.bind(null, slug)} fields={{ id: b.id }} label="Quitar"
                  question="Deja de aplicarse a las cuotas nuevas. Las ya generadas no cambian." confirmLabel="Quitar" />}
              </li>
            ))}
          </ul>
        )}
        {can("fees.manage") && (
          <details className="mt-4">
            <summary className={summary}>Otorgar una beca</summary>
            <ActionForm action={createBenefit.bind(null, slug)} resetOnSuccess className={`mt-4 ${wide}`}>
              <input type="hidden" name="personId" value={id} />
              {account.family && <FormSelect label="Para" name="familyId" placeholder="Sólo esta persona" options={[{ value: account.family.id, label: `Todo el grupo, ${account.family.name}` }]} />}
              <FormField label="Descuento" name="value" hint="50% o un importe fijo, como 5.000." />
              <FormSelect label="Se aplica a" name="scope" options={Object.entries(benefitScopes).map(([value, label]) => ({ value, label }))} />
              <FormSelect label="Desde" name="validFrom" id="benefit-from" options={periodOptions(now, -1, 12)} defaultValue={periodOptions(now, 0, 0)[0]!.value} />
              <FormSelect label="Hasta" name="validTo" placeholder="Sin fecha de fin" options={periodOptions(now, 0, 24)} />
              <FormField label="Motivo" name="reason" id="benefit-reason" maxLength={300} />
              <Submit className="justify-self-start">Otorgar</Submit>
            </ActionForm>
          </details>
        )}
      </Section>

      {can("charges.manage") && (
        <Section title="Otros cargos" description="Matrícula, seguro, indumentaria, viajes o cualquier cobro que no sea mensual.">
          <details>
            <summary className={summary}>Agregar un cargo</summary>
            <ActionForm action={createCharge.bind(null, slug)} resetOnSuccess className={`mt-4 ${wide}`}>
              <input type="hidden" name="key" value={randomUUID()} />
              <FormSelect label="A nombre de" name="personId" id="charge-person" defaultValue={id} options={people} />
              <FormField label="Concepto" name="description" maxLength={200} />
              <FormField label="Importe" name="amount" id="charge-amount" inputMode="decimal" autoComplete="off" />
              <FormField label="Vence el" name="dueOn" type="date" defaultValue={now} />
              <Submit className="justify-self-start">Agregar cargo</Submit>
            </ActionForm>
          </details>
        </Section>
      )}

      {history.length > 0 && (
        <Section title="Cuotas pagadas y anuladas"><ChargeList charges={history} slug={slug} canVoid={can("charges.manage")} empty="" /></Section>
      )}
    </>
  );
}
