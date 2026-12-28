import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { addCashAccount, setCashAccountActive } from "@/modules/payments/actions";
import { methods } from "@/modules/payments/schema";
import { listCashBalances, listPayments } from "@/modules/payments/service";

export const metadata: Metadata = { title: "Pagos" };

export default async function PaymentsPage({ params, searchParams }: PageProps<"/app/[club]/billing/payments">) {
  const { club, context, can } = await requireStaff((await params).club, "charges.read");
  const page = Math.min(10_000, Math.max(1, Number.parseInt(String((await searchParams).page ?? "1"), 10) || 1));
  const [payments, cash] = await Promise.all([listPayments(context, page), can("cash.read") ? listCashBalances(context) : null]);
  const base = `/app/${club.slug}`;
  return (
    <>
      {cash && (
        <Section title="Cajas" description="Por ahora suman los cobros y restan las reversiones. Los gastos y el cierre de caja llegan en la próxima etapa.">
          <ul className="divide-y divide-line">
            {cash.map((c) => (
              <li key={c.id} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4">
                <span><strong>{c.name}</strong> {!c.is_active && <Badge>Inactiva</Badge>}</span>
                <span className="flex items-center gap-5">
                  <span className="text-xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(c.balance)}</span>
                  {can("fees.manage") && (
                    <ActionForm action={setCashAccountActive.bind(null, club.slug)}>
                      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={String(!c.is_active)} />
                      <Submit variant="ghost">{c.is_active ? "Desactivar" : "Activar"}<span className="sr-only"> {c.name}</span></Submit>
                    </ActionForm>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {can("fees.manage") && (
            <details className="mt-3">
              <summary className={buttonClass("secondary", "list-none [&::-webkit-details-marker]:hidden")}>Agregar una caja</summary>
              <ActionForm action={addCashAccount.bind(null, club.slug)} resetOnSuccess className="mt-3 grid max-w-xl items-start gap-3 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
                <FormField label="Nombre" name="name" maxLength={60} />
                <FormSelect label="Tipo" name="kind" options={[{ value: "cash", label: "Efectivo" }, { value: "bank", label: "Cuenta bancaria" }, { value: "wallet", label: "Billetera virtual" }]} />
                <Submit variant="secondary" className="justify-self-start">Agregar</Submit>
              </ActionForm>
            </details>
          )}
        </Section>
      )}
      <Section title="Pagos recibidos">
        {payments.rows.length === 0 ? <Empty title="Todavía no hay pagos.">Se registran desde la cuenta de cada persona.</Empty> : (
          <ul className="divide-y divide-line">
            {payments.rows.map((p) => (
              <li key={p.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 py-2">
                <div>
                  <Link href={`${base}/members/${p.person_id}/account`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{p.payer}</Link>{" "}
                  {p.reversed && <Badge tone="danger">Revertido</Badge>}
                  <p className="text-sm text-muted">Recibo N.º {p.receipt_number}, {formatDate(p.paid_on)}. {methods[p.method]} en {p.account}</p>
                </div>
                <span className={`tabular-nums ${p.reversed ? "line-through" : "font-semibold"}`}>{formatMoney(p.amount_minor)}</span>
              </li>
            ))}
          </ul>
        )}
        {payments.pages > 1 && (
          <nav aria-label="Páginas" className="mt-4 flex items-center justify-between gap-3">
            {page > 1 ? <Link href={`${base}/billing/payments?page=${page - 1}`} className={buttonClass("secondary")}>Más nuevos</Link> : <span />}
            <span className="text-sm text-muted">Página {page} de {payments.pages}</span>
            {page < payments.pages ? <Link href={`${base}/billing/payments?page=${page + 1}`} className={buttonClass("secondary")}>Más viejos</Link> : <span />}
          </nav>
        )}
      </Section>
    </>
  );
}
