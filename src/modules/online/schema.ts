import { z } from "zod";
import { text, uuid } from "@/lib/fields";
import { money } from "@/lib/money";

export type OnlineStatus = "created" | "pending" | "review" | "approved" | "rejected" | "cancelled" | "refunded" | "charged_back";
type Label = { label: string; tone: "ok" | "warn" | "danger" | "neutral" };
export const onlineStatuses: Record<OnlineStatus, Label> = {
  created: { label: "Sin pagar", tone: "neutral" },
  pending: { label: "En proceso", tone: "warn" },
  review: { label: "En revisión", tone: "warn" },
  approved: { label: "Acreditado", tone: "ok" },
  rejected: { label: "Rechazado", tone: "danger" },
  cancelled: { label: "Vencido o cancelado", tone: "neutral" },
  refunded: { label: "Devuelto", tone: "danger" },
  charged_back: { label: "Contracargo", tone: "danger" },
};
export const issues = {
  amount: "Mercado Pago informó otro importe u otra moneda. No se acreditó.",
  partial_refund: "Se devolvió una parte desde Mercado Pago. Acá sigue acreditado entero: hay que ajustarlo a mano.",
} as const;

const list = z.preprocess((v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v]), z.array(uuid).min(1, "Elegí al menos una cuota.").max(200));
export const payOnlineSchema = z.object({
  chargeIds: list,
  /** Vacío: el total de lo elegido. */
  amount: z.preprocess((v) => (v === "" ? undefined : v), money.optional()).transform((v) => v ?? null),
});
export type PayOnlineInput = z.output<typeof payOnlineSchema>;
export const reasonSchema = z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo.") });
