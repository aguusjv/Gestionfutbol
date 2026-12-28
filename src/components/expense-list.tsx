import Link from "next/link";
import { Badge } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { type ExpenseStatus, statuses } from "@/modules/expenses/schema";
import type { Expense } from "@/modules/expenses/service";

const tones: Record<ExpenseStatus, "ok" | "warn" | "danger" | "neutral"> = {
  draft: "neutral", submitted: "warn", observed: "danger", rejected: "neutral", approved: "ok", settling: "warn", settled: "ok", cancelled: "neutral",
};
export const StatusBadge = ({ status }: { status: ExpenseStatus }) => <Badge tone={tones[status]}>{statuses[status]}</Badge>;

export function ExpenseList({ base, expenses }: { base: string; expenses: Expense[] }) {
  return (
    <ul className="divide-y divide-line">
      {expenses.map((e) => (
        <li key={e.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
          <div className="min-w-0">
            <p><Link href={`${base}/${e.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{e.title}</Link></p>
            <p className="text-sm text-muted">N.º {e.number}. {e.budget}{e.event && `. ${e.event}`}. Pidió {e.requester}</p>
          </div>
          <div className="text-right">
            <p className="font-bold tabular-nums">{formatMoney(e.amount_minor)}</p>
            <p><StatusBadge status={e.status} /></p>
            {e.status === "approved" && <p className="text-sm text-muted">{e.pending_minor > 0n ? `Falta pagar ${formatMoney(e.pending_minor)}` : "Falta rendir"}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
