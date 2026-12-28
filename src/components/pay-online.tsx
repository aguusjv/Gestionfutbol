import { formatMoney } from "@/lib/money";
import { formatPeriod } from "@/lib/period";
import { payOnline } from "@/modules/online/actions";
import type { AccountCharge } from "@/modules/payments/service";
import { ActionForm, FormField, Submit } from "./action-form";
import { buttonClass } from "./ui";

/** El importe lo vuelve a calcular la base al empezar el pago. */
export function PayOnline({ slug, charges, total }: { slug: string; charges: AccountCharge[]; total: bigint }) {
  const action = payOnline.bind(null, slug);
  return (
    <div className="mt-5">
      <ActionForm action={action} className="grid gap-3 sm:justify-items-start">
        {charges.map((c) => <input key={c.id} type="hidden" name="chargeIds" value={c.id} />)}
        <Submit className="w-full sm:w-auto">Pagar {formatMoney(total)} con Mercado Pago</Submit>
      </ActionForm>
      <details className="mt-1">
        <summary className={buttonClass("ghost", "list-none [&::-webkit-details-marker]:hidden")}>Pagar sólo una parte</summary>
        <ActionForm action={action} className="mt-1 grid gap-4 border-l-4 border-line pl-4">
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">Qué querés pagar</legend>
            {charges.map((c) => (
              <label key={c.id} className="flex min-h-11 items-start gap-3 py-2"><input type="checkbox" name="chargeIds" value={c.id} className="mt-1 size-4 shrink-0" />
                <span>{c.first_name}: {c.description}{c.period && `, ${formatPeriod(c.period)}`}. <strong className="tabular-nums">{formatMoney(c.balance_minor)}</strong></span></label>
            ))}
          </fieldset>
          <FormField label="Importe (opcional)" name="amount" id="online-amount" inputMode="decimal" autoComplete="off" hint="Para una seña o un pago parcial. Vacío: el total de lo que marcaste." />
          <Submit variant="secondary" className="justify-self-start">Ir a pagar</Submit>
        </ActionForm>
      </details>
    </div>
  );
}
