import type { ReactNode } from "react";
import { Badge } from "@/components/ui";
import { formatDateTime, formatDay } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { reservationStatus, type ReservationStatus } from "@/modules/facilities/schema";
import type { Reservation } from "@/modules/facilities/service";

const tones: Record<ReservationStatus, "ok" | "warn" | "danger" | "neutral"> = { pending: "warn", confirmed: "ok", completed: "neutral", cancelled: "danger", expired: "neutral", no_show: "danger" };
export const ReservationBadge = ({ status }: { status: ReservationStatus }) => <Badge tone={tones[status]}>{reservationStatus[status]}</Badge>;

/** Lo que falta para confirmarla, o lo que se debe. */
export function balanceText(r: Reservation) {
  const paid = r.paid_minor ?? 0n;
  if (r.status === "pending") return `Falta pagar ${formatMoney(r.deposit_minor > paid ? r.deposit_minor - paid : 0n)} de seña antes del ${formatDateTime(r.expires_at!)}`;
  if (r.price_minor === 0n || r.status === "cancelled" || r.status === "expired" || r.paid_minor === null) return null;
  return paid >= r.price_minor ? "Pagada" : `Resta pagar ${formatMoney(r.price_minor - paid)}`;
}

export function ReservationList({ reservations, title, children }: { reservations: Reservation[]; title: (r: Reservation) => ReactNode; children?: (r: Reservation) => ReactNode }) {
  return (
    <ul className="divide-y divide-line border-y border-line bg-surface">
      {reservations.map((r) => (
        <li key={r.id} className="grid grid-cols-[5.5rem_1fr] gap-x-3 px-4 py-3">
          <p className="tabular-nums"><strong className="block">{r.time}</strong><span className="text-sm text-muted">{formatDay(r.date)}</span></p>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">{title(r)} <ReservationBadge status={r.status} /></p>
            <p className="text-sm text-muted">{[`Hasta las ${r.end_time}`, r.price_minor > 0n && formatMoney(r.price_minor), balanceText(r)].filter(Boolean).join(". ")}</p>
            {children?.(r)}
          </div>
        </li>
      ))}
    </ul>
  );
}
