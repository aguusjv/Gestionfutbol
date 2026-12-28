import type { Metadata } from "next";
import Link from "next/link";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { methods } from "@/modules/payments/schema";
import { listPayments } from "@/modules/payments/service";

export const metadata: Metadata = { title: "Pagos" };

export default async function PaymentsPage({ params, searchParams }: PageProps<"/app/[club]/billing/payments">) {
  const { club, context } = await requireStaff((await params).club, "charges.read");
  const page = Math.min(10_000, Math.max(1, Number.parseInt(String((await searchParams).page ?? "1"), 10) || 1));
  const payments = await listPayments(context, page);
  const base = `/app/${club.slug}`;
  return (
    <>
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
