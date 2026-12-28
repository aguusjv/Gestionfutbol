import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/action-form";
import { Badge, buttonClass, Empty, Field, Select } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { listCashAccounts } from "@/modules/payments/service";
import { listSports } from "@/modules/tenants/service";
import { reverseMovement } from "@/modules/treasury/actions";
import { filterSchema } from "@/modules/treasury/schema";
import { listFinancialCategories, listLedger } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Movimientos" };

export default async function MovementsPage({ params, searchParams }: PageProps<"/app/[club]/treasury/movements">) {
  const { club, context, can } = await requireStaff((await params).club, "cash.read");
  const query = await searchParams;
  const filter = filterSchema.parse(query);
  const page = Math.min(10_000, Math.max(1, Number.parseInt(String(query.page ?? "1"), 10) || 1));
  const [ledger, accounts, categories, sports] = await Promise.all([
    listLedger(context, filter, page), listCashAccounts(context), listFinancialCategories(context), listSports(context)]);
  const active = Object.entries(filter).filter((e): e is [string, string] => e[1] !== null);
  const search = new URLSearchParams(active);
  const link = (n: number) => `/app/${club.slug}/treasury/movements?${new URLSearchParams([...active, ["page", String(n)]])}`;
  return (
    <>
      <form className="mb-6 grid items-end gap-3 sm:grid-cols-3" role="search">
        <Select label="Caja" name="account" defaultValue={filter.account ?? ""} placeholder="Todas" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        <Select label="Concepto" name="concept" defaultValue={filter.concept ?? ""} placeholder="Todos" options={[
          { value: "payments", label: "Cuotas y cargos" }, { value: "unidentified", label: "Cobro sin identificar" },
          ...categories.map((c) => ({ value: c.id, label: `${c.name} (${c.kind === "income" ? "ingreso" : "gasto"})` })),
          { value: "transfer", label: "Transferencia entre cajas" }, { value: "adjustment", label: "Ajuste de cierre" }, { value: "opening", label: "Saldo inicial" }]} />
        <Select label="Disciplina" name="sport" defaultValue={filter.sport ?? ""} placeholder="Todas" options={sports.map((s) => ({ value: s.id, label: s.name }))} />
        <Field label="Desde" name="from" type="date" defaultValue={filter.from ?? ""} />
        <Field label="Hasta" name="to" type="date" defaultValue={filter.to ?? ""} />
        <div className="flex flex-wrap gap-x-4">
          <button className={buttonClass("secondary")}>Filtrar</button>
          {active.length > 0 && <Link href={`/app/${club.slug}/treasury/movements`} className={buttonClass("ghost")}>Quitar filtros</Link>}
        </div>
      </form>
      {ledger.total === 0 ? <Empty title={active.length ? "No hay movimientos con esos filtros." : "Todavía no hay movimientos."} /> : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 border-b-2 border-ink pb-3">
            <p className="tabular-nums">{ledger.total === 1 ? "1 movimiento" : `${ledger.total.toLocaleString("es-AR")} movimientos`}. Entran <strong>{formatMoney(ledger.incoming)}</strong> y salen <strong>{formatMoney(ledger.outgoing)}</strong></p>
            <a href={`/api/clubs/${club.slug}/ledger?${search}`} className={buttonClass("ghost")}>Descargar CSV</a>
          </div>
          <ul className="divide-y divide-line">
            {ledger.rows.map((m) => {
              const canReverse = can("cash.manage") && !m.reversed && !m.is_reversal && !m.identified && (m.entry_id || m.transfer_id);
              return (
                <li key={m.id} className="py-2">
                  <div className="grid grid-cols-[1fr_auto] items-start gap-x-4">
                    <div className="min-w-0">
                      <p><strong>{m.concept}</strong>{m.sport && `, ${m.sport}`} {m.is_reversal ? <Badge>Reversión</Badge> : m.reversed && <Badge tone="danger">Revertido</Badge>}</p>
                      <p className="break-words">{[m.detail, m.receipt_number && `Recibo N.º ${m.receipt_number}`].filter(Boolean).join(". ")}</p>
                      <p className="text-sm text-muted">{formatDate(m.occurred_on)}, {m.account}
                        {m.counterpart && <>. {m.payer_id && can("people.read") ? <Link href={`/app/${club.slug}/members/${m.payer_id}/account`} className="text-brand-text underline underline-offset-4">{m.counterpart}</Link> : m.counterpart}</>}
                        {m.reference && `. Ref. ${m.reference}`}</p>
                    </div>
                    <p className={`whitespace-nowrap font-semibold tabular-nums ${m.amount_minor > 0n ? "text-ok" : ""}`}>{m.amount_minor > 0n && "+"}{formatMoney(m.amount_minor)}</p>
                  </div>
                  <div className="flex flex-wrap items-start gap-x-5">
                    {m.has_file && !m.is_reversal && <a href={`/api/clubs/${club.slug}/entries/${m.entry_id}`} className={buttonClass("ghost")}>Descargar comprobante</a>}
                    {canReverse && <ConfirmAction action={reverseMovement.bind(null, club.slug)} fields={{ id: (m.entry_id ?? m.transfer_id)!, origin: m.entry_id ? "entry" : "transfer" }}
                      label="Revertir" question="Se registra hoy un movimiento contrario por el mismo importe. El original queda a la vista." reason="Motivo" confirmLabel="Revertir movimiento" />}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {ledger.pages > 1 && (
        <nav aria-label="Páginas" className="mt-4 flex items-center justify-between gap-3">
          {page > 1 ? <Link href={link(page - 1)} className={buttonClass("secondary")}>Más nuevos</Link> : <span />}
          <span className="text-sm text-muted">Página {page} de {ledger.pages}</span>
          {page < ledger.pages ? <Link href={link(page + 1)} className={buttonClass("secondary")}>Más viejos</Link> : <span />}
        </nav>
      )}
    </>
  );
}
