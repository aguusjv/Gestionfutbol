import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormSelect, Submit } from "@/components/action-form";
import { buttonClass, Empty, Section } from "@/components/ui";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { getBillingOverview, listDebtors } from "@/modules/billing/service";
import { acceptNotice, rejectNotice } from "@/modules/payments/actions";
import { listCashAccounts, listPendingNotices } from "@/modules/payments/service";
import { listUnidentified } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Cuotas y pagos" };

export default async function BillingPage({ params }: PageProps<"/app/[club]/billing">) {
  const { club, context, can } = await requireStaff((await params).club, "charges.read");
  const [overview, debtors, notices, cash, loose] = await Promise.all([
    getBillingOverview(context), listDebtors(context), listPendingNotices(context), listCashAccounts(context), can("payments.manage") ? listUnidentified(context) : []]);
  const accounts = cash.filter((c) => c.is_active).map((c) => ({ value: c.id, label: c.name }));
  const account = (id: string) => `/app/${club.slug}/members/${id}/account`;
  return (
    <>
      <dl className="mb-8 flex flex-wrap gap-x-12 gap-y-4">
        <div><dt className="text-sm text-muted">Por cobrar</dt><dd className="text-4xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(overview.owed)}</dd></div>
        <div><dt className="text-sm text-muted">Vencido</dt><dd className="text-4xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(overview.overdue)}</dd></div>
      </dl>

      {notices.length > 0 && (
        <Section title="Transferencias para confirmar" description="Las informó una familia. Fijate que la plata haya entrado antes de confirmar.">
          <ul className="divide-y divide-line">
            {notices.map((n) => (
              <li key={n.id} className="py-3">
                <p><strong className="tabular-nums">{formatMoney(n.amount_minor)}</strong> de <Link href={account(n.person_id)} className="font-semibold text-brand-text underline underline-offset-4">{n.person}</Link></p>
                <p className="text-sm text-muted">Transferida el {formatDate(n.paid_on)}, avisada el {formatDateTime(n.created_at)}{n.reference && `, ref. ${n.reference}`}</p>
                {can("payments.manage") && (
                  <div className="mt-1 flex flex-wrap items-start gap-x-6">
                    {n.has_file && <a href={`/api/clubs/${club.slug}/notices/${n.id}`} className={buttonClass("ghost")}>Descargar comprobante</a>}
                    <details>
                      <summary className={buttonClass("ghost", "list-none [&::-webkit-details-marker]:hidden")}>Confirmar</summary>
                      <ActionForm action={acceptNotice.bind(null, club.slug)} className="mt-1 grid max-w-md gap-3">
                        <input type="hidden" name="id" value={n.id} />
                        <FormSelect label="Entró en" name="into" id={`cash-${n.id}`} defaultValue="" placeholder="Elegí"
                          options={[...loose.filter((e) => e.amount_minor === n.amount_minor).map((e) => ({ value: `entry:${e.id}`, label: `Ya está sin identificar: ${formatDate(e.occurred_on)}, ${e.account}` })), ...accounts]} />
                        <Submit variant="secondary" className="justify-self-start">Revisar el pago</Submit>
                      </ActionForm>
                    </details>
                    <ConfirmAction action={rejectNotice.bind(null, club.slug)} fields={{ id: n.id }} label="Rechazar"
                      question="La familia ve el motivo en el portal. El saldo no cambia." reason="Motivo" confirmLabel="Rechazar" />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Quiénes deben">
        {debtors.length === 0 ? <Empty title="Nadie debe nada.">{overview.periods.length === 0 && "Todavía no se generaron cuotas."}</Empty> : (
          <table className="w-full text-left">
            <thead className="border-b border-line text-sm text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">Cuenta</th>
                <th scope="col" className="hidden py-2 pr-3 font-semibold sm:table-cell">Desde</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">Vencido</th>
                <th scope="col" className="py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line tabular-nums">
              {debtors.map((d) => (
                <tr key={d.person_id}>
                  <td className="py-1 pr-3"><Link href={account(d.person_id)} className="inline-flex min-h-10 items-center font-semibold text-brand-text underline-offset-4 hover:underline">{d.name}</Link></td>
                  <td className="hidden py-1 pr-3 sm:table-cell">{formatDate(d.oldest)}</td>
                  <td className="py-1 pr-3 text-right">{d.overdue > 0n ? <span className="font-semibold text-danger">{formatMoney(d.overdue)}</span> : "Nada"}</td>
                  <td className="py-1 text-right">{formatMoney(d.owed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {debtors.length === 200 && <p className="mt-2 text-sm text-muted">Se muestran las 200 cuentas con más deuda vencida.</p>}
      </Section>

      {overview.periods.length > 0 && (
        <Section title="Emitido y cobrado" description="Cuotas mensuales de los últimos seis meses generados, sin las anuladas.">
          <ul className="grid gap-4">
            {overview.periods.map((p) => {
              const percent = p.net > 0n ? Number((p.paid * 100n) / p.net) : 100;
              return (
                <li key={p.period} className="grid gap-x-6 gap-y-1 sm:grid-cols-[10rem_1fr] sm:items-center">
                  <span className="font-semibold first-letter:uppercase">{p.label}</span>
                  <div>
                    <p className="text-sm tabular-nums">{formatMoney(p.paid)} cobrados de {formatMoney(p.net)} ({percent} %)</p>
                    <div aria-hidden className="mt-1 h-2 bg-line"><div className="h-full bg-brand" style={{ width: `${percent}%` }} /></div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </>
  );
}
