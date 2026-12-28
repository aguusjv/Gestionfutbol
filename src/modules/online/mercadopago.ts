import "server-only";
import { z } from "zod";
import { env } from "@/lib/env";
import { today } from "@/lib/format";
import type { OnlineStatus } from "./schema";

/**
 * Checkout Pro con la API de Orders y autorización OAuth por club, según la documentación y el SDK oficial (consultados el 28/12/2026).
 * Sólo se probó contra el simulador local: con credenciales reales hay que volver a comprobar cada campo.
 */
export type Tokens = { account: string; isTest: boolean; access: string; refresh: string; expiresAt: Date };
export type Order = {
  id: string; reference: string; state: Exclude<OnlineStatus, "review">; amount: bigint; paid: bigint; currency: string; refunded: bigint; account: string;
  /** null: el proveedor todavía no los informó. */
  fee: bigint | null; withheld: bigint | null; paidOn: string | null; updatedAt: Date;
};
export type NewOrder = { reference: string; amount: bigint; title: string; returnUrl: string; payer: { email: string; document: { type: string; number: string } | null } };

export const toDecimal = (minor: bigint) => `${minor / 100n}.${String(minor % 100n).padStart(2, "0")}`;
/** Sin pasar por un número con decimales. Lo que no sea un importe claro es un error, no un cero. */
export function toMinor(value: string | number) {
  const match = /^(\d{1,15})(?:\.(\d{1,2})0*)?$/.exec(String(value));
  if (!match) throw new Error("El proveedor informó un importe que no se entiende.");
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

const amount = z.union([z.string(), z.number()]).transform((value, ctx) => {
  try { return toMinor(value); } catch { ctx.addIssue({ code: "custom", message: "importe" }); return z.NEVER; }
});
const id = z.union([z.string(), z.number()]).transform(String);
const tokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1), user_id: id, live_mode: z.boolean(), expires_in: z.number().positive() });
const orderSchema = z.object({
  id: z.string().min(1).max(80), user_id: id, status: z.string(), external_reference: z.string(), currency: z.string(),
  total_amount: amount, total_paid_amount: amount.nullish(), last_updated_date: z.coerce.date(),
  transactions: z.object({
    payments: z.array(z.object({ reference_id: id.nullish() })).nullish(),
    refunds: z.array(z.object({ amount, status: z.string() })).nullish(),
  }).nullish(),
});
const paymentSchema = z.object({
  date_approved: z.coerce.date().nullish(), transaction_amount: amount,
  // Si la comisión o el neto no se entienden, el pago se acredita igual y el costo queda sin asentar.
  fee_details: z.array(z.object({ amount })).nullish().catch(null),
  transaction_details: z.object({ net_received_amount: amount }).nullish().catch(null),
});

/** Traduce el estado de la orden. Uno que no conocemos se trata como en proceso: no acredita ni anula. */
export function stateOf(status: string): Order["state"] {
  switch (status) {
    case "created": return "created";
    case "processed": return "approved";
    case "refunded": return "refunded";
    // Si después se resuelve a favor del club, la orden vuelve a figurar cobrada y se acredita otra vez.
    case "charged_back": return "charged_back";
    case "failed": return "rejected";
    case "canceled": case "expired": return "cancelled";
    default: return "pending";
  }
}

export function mercadoPago() {
  const { PAYMENTS_ADAPTER, PAYMENTS_URL, PAYMENTS_CLIENT_ID, PAYMENTS_CLIENT_SECRET, PAYMENTS_WEBHOOK_SECRET, PAYMENTS_TOKEN_KEY, APP_URL } = env();
  if (PAYMENTS_ADAPTER === "none" || !PAYMENTS_URL || !PAYMENTS_CLIENT_ID || !PAYMENTS_CLIENT_SECRET || !PAYMENTS_WEBHOOK_SECRET || !PAYMENTS_TOKEN_KEY) return null;
  if (!["127.0.0.1", "localhost"].includes(new URL(PAYMENTS_URL).hostname)) throw new Error("El simulador de pagos tiene que ser local.");
  const browserUrl = env().PAYMENTS_PUBLIC_URL ?? PAYMENTS_URL;
  const redirectUri = `${APP_URL}/api/online/callback`;

  async function call(path: string, init: { method?: string; token?: string; body?: unknown; key?: string } = {}) {
    const response = await fetch(new URL(path, PAYMENTS_URL), {
      method: init.method ?? "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8_000),
      headers: { "content-type": "application/json", ...(init.token && { authorization: `Bearer ${init.token}` }), ...(init.key && { "x-idempotency-key": init.key }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    // El cuerpo de un error puede traer datos del pagador: queda sólo el código.
    if (!response.ok) throw new ProviderError(response.status);
    return response.json() as Promise<unknown>;
  }
  const tokens = async (body: Record<string, string>): Promise<Tokens> => {
    const t = tokenSchema.parse(await call("/oauth/token", { method: "POST", body: { client_id: PAYMENTS_CLIENT_ID, client_secret: PAYMENTS_CLIENT_SECRET, ...body } }));
    return { account: t.user_id, isTest: !t.live_mode, access: t.access_token, refresh: t.refresh_token, expiresAt: new Date(Date.now() + t.expires_in * 1000) };
  };

  return {
    tokenKey: PAYMENTS_TOKEN_KEY,
    webhookSecret: PAYMENTS_WEBHOOK_SECRET,
    authorizeUrl(state: string, challenge: string) {
      const url = new URL(`${browserUrl.replace(/\/$/, "")}/authorization`);
      url.search = new URLSearchParams({ client_id: PAYMENTS_CLIENT_ID, response_type: "code", platform_id: "mp", state, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256" }).toString();
      return url.toString();
    },
    exchange: (code: string, verifier: string) => tokens({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier }),
    refresh: (refreshToken: string) => tokens({ grant_type: "refresh_token", refresh_token: refreshToken }),

    async createOrder(token: string, input: NewOrder) {
      const total = toDecimal(input.amount);
      const result = z.object({ id: z.string().min(1).max(80), checkout_url: z.url().max(2000) }).parse(await call("/v1/orders", {
        method: "POST", token, key: input.reference,
        body: {
          type: "online", processing_mode: "manual", external_reference: input.reference, total_amount: total, expiration_time: "P1D", description: input.title,
          items: [{ title: input.title, quantity: 1, unit_price: total }],
          payer: { email: input.payer.email, ...(input.payer.document && { identification: input.payer.document }) },
          config: { online: { success_url: input.returnUrl, failure_url: input.returnUrl, pending_url: input.returnUrl, auto_return: "all" } },
        },
      }));
      // La familia sale hacia esta dirección: tiene que ser del proveedor.
      if (new URL(result.checkout_url).origin !== new URL(browserUrl).origin) throw new Error("El proveedor devolvió una dirección de pago ajena.");
      return { id: result.id, checkoutUrl: result.checkout_url };
    },

    async getOrder(token: string, orderId: string): Promise<Order> {
      const o = orderSchema.parse(await call(`/v1/orders/${encodeURIComponent(orderId)}`, { token }));
      const state = stateOf(o.status);
      const moved = state === "approved" || state === "refunded" || state === "charged_back";
      const reference = moved ? o.transactions?.payments?.at(-1)?.reference_id : null;
      // Comisión y retenciones están en el pago, no en la orden.
      const payment = reference ? paymentSchema.parse(await call(`/v1/payments/${encodeURIComponent(reference)}`, { token })) : null;
      const fee = payment?.fee_details ? payment.fee_details.reduce((sum, f) => sum + f.amount, 0n) : null;
      const net = payment?.transaction_details?.net_received_amount;
      const rest = fee !== null && net !== undefined && state === "approved" ? payment!.transaction_amount - net - fee : null;
      return {
        id: o.id, reference: o.external_reference, state, amount: o.total_amount, paid: o.total_paid_amount ?? 0n, currency: o.currency, account: o.user_id, updatedAt: o.last_updated_date,
        refunded: (o.transactions?.refunds ?? []).filter((r) => r.status === "processed").reduce((sum, r) => sum + r.amount, 0n),
        fee, withheld: state === "approved" ? (rest !== null && rest >= 0n ? rest : null) : fee === null ? null : 0n,
        paidOn: moved ? today(payment?.date_approved ?? o.last_updated_date) : null,
      };
    },

    /** Devolución total. La misma clave en cada intento: repetirla no devuelve dos veces. */
    async refund(token: string, orderId: string, key: string) {
      try {
        await call(`/v1/orders/${encodeURIComponent(orderId)}/refund`, { method: "POST", token, key });
      } catch (error) {
        // 409: ya se había pedido. Lo que haya pasado lo dice la consulta que sigue.
        if (!(error instanceof ProviderError) || error.status !== 409) throw error;
      }
    },
  };
}
export type Provider = NonNullable<ReturnType<typeof mercadoPago>>;

export class ProviderError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`El proveedor respondió ${status}`);
    this.name = "ProviderError";
    this.status = status;
  }
}
