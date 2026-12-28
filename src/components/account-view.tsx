import { formatDate, formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { formatPeriod } from "@/lib/period";
import { voidCharge } from "@/modules/billing/actions";
import { reversePayment } from "@/modules/payments/actions";
import { methods } from "@/modules/payments/schema";
import type { Account, AccountCharge, AccountPayment, Notice } from "@/modules/payments/service";
import { ConfirmAction } from "./action-form";
import { Badge, buttonClass, Empty } from "./ui";

export function BalanceSummary({ account }: { account: Pick<Account, "balance" | "overdue" | "credit"> }) {
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-4">
      <div>
        <dt className="text-sm text-muted">Debe en total</dt>
        <dd className="text-4xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(account.balance)}</dd>
      </div>
      {account.overdue > 0n && (
        <div><dt className="text-sm text-muted">Vencido</dt><dd className="text-4xl font-bold tabular-nums text-danger [font-stretch:80%]">{formatMoney(account.overdue)}</dd></div>
      )}
      {account.credit > 0n && (
        <div><dt className="text-sm text-muted">A favor, sin usar</dt><dd className="text-4xl font-bold tabular-nums text-ok [font-stretch:80%]">{formatMoney(account.credit)}</dd></div>
      )}
    </dl>
  );
}

export function ChargeBadge({ charge: c }: { charge: AccountCharge }) {
  if (c.voided) return <Badge>Anulado</Badge>;
  if (c.balance_minor === 0n) return <Badge tone="ok">Pagado</Badge>;
  if (c.overdue) return <Badge tone="danger">Vencido</Badge>;
  return c.paid_minor > 0n ? <Badge tone="warn">Pago parcial</Badge> : <Badge tone="warn">Pendiente</Badge>;
}

const titleOf = (c: AccountCharge) => `${c.description}${c.period ? `, ${formatPeriod(c.period)}` : ""}`;

export function ChargeList({ charges, slug, canVoid, empty }: { charges: AccountCharge[]; slug: string; canVoid?: boolean; empty: string }) {
  if (charges.length === 0) return <Empty title={empty} />;
  return (
    <ul className="divide-y divide-line">
      {charges.map((c) => (
        <li key={c.id} className="py-3">
          <div className="grid grid-cols-[1fr_auto] items-start gap-x-4">
            <div className="min-w-0">
              <p><strong>{titleOf(c)}</strong> <ChargeBadge charge={c} /></p>
              <p className="text-sm text-muted">{c.first_name} {c.last_name}. Vence el {formatDate(c.due_on)}</p>
              {c.discount_minor > 0n && <p className="text-sm text-muted">{formatMoney(c.gross_minor)} menos {formatMoney(c.discount_minor)}, {c.rule.discount?.replace(/^./, (l) => l.toLowerCase())}</p>}
              {c.void_reason && <p className="text-sm text-muted">Motivo: {c.void_reason}</p>}
            </div>
            <div className="text-right tabular-nums">
              <p className={c.voided ? "line-through" : "font-semibold"}>{formatMoney(c.net_minor)}</p>
              {!c.voided && c.paid_minor > 0n && c.balance_minor > 0n && <p className="text-sm">Resta {formatMoney(c.balance_minor)}</p>}
            </div>
          </div>
          {canVoid && !c.voided && (
            <ConfirmAction action={voidCharge.bind(null, slug)} fields={{ id: c.id }} label="Anular"
              question={c.paid_minor > 0n ? "Deja de contar como deuda. Lo que ya se pagó queda como saldo a favor." : "Deja de contar como deuda. Queda en el historial."}
              reason="Motivo" confirmLabel="Anular cargo" />
          )}
        </li>
      ))}
    </ul>
  );
}

export function PaymentList({ payments, slug, canReverse, empty }: { payments: AccountPayment[]; slug: string; canReverse?: boolean; empty: string }) {
  if (payments.length === 0) return <Empty title={empty} />;
  return (
    <ul className="divide-y divide-line">
      {payments.map((p) => (
        <li key={p.id} className="py-2">
          <div className="grid grid-cols-[1fr_auto] items-start gap-x-4">
            <div className="min-w-0">
              <p><strong>Recibo N.º {p.receipt_number}</strong> {p.reversed && <Badge tone="danger">Revertido</Badge>}</p>
              <p className="text-sm text-muted">{formatDate(p.paid_on)}, {p.payer}. {methods[p.method]}{p.reference && `, ref. ${p.reference}`}</p>
              {p.credit_minor > 0n && <p className="text-sm text-ok">Tiene {formatMoney(p.credit_minor)} sin usar</p>}
              {p.reverse_reason && <p className="text-sm text-muted">Motivo: {p.reverse_reason}</p>}
            </div>
            <p className={`tabular-nums ${p.reversed ? "line-through" : "font-semibold"}`}>{formatMoney(p.amount_minor)}</p>
          </div>
          <div className="flex flex-wrap items-start gap-x-5">
            <a href={`/api/clubs/${slug}/receipts/${p.id}`} className={buttonClass("ghost")}>Descargar recibo<span className="sr-only"> {p.receipt_number}</span></a>
            {canReverse && !p.reversed && p.method !== "online" && (
              <ConfirmAction action={reversePayment.bind(null, slug)} fields={{ id: p.id }} label="Revertir"
                question="La caja registra la salida del mismo importe y las cuotas vuelven a deberse. No se puede deshacer." reason="Motivo" confirmLabel="Revertir pago" />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function NoticeList({ notices }: { notices: Notice[] }) {
  return (
    <ul className="divide-y divide-line">
      {notices.map((n) => (
        <li key={n.id} className="py-2">
          <p><strong className="tabular-nums">{formatMoney(n.amount_minor)}</strong>{" "}
            {n.status === "pending" ? <Badge tone="warn">En revisión</Badge> : n.status === "accepted" ? <Badge tone="ok">Confirmada</Badge> : <Badge tone="danger">Rechazada</Badge>}</p>
          <p className="text-sm text-muted">Transferida el {formatDate(n.paid_on)}, avisada el {formatDateTime(n.created_at)}{n.reference && `, ref. ${n.reference}`}</p>
          {n.reject_reason && <p>Motivo: {n.reject_reason}</p>}
        </li>
      ))}
    </ul>
  );
}
