import "server-only";
import { randomUUID } from "node:crypto";
import { type Context, withContext } from "@/lib/db";
import { DomainError, toDomainError } from "@/lib/errors";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { assertCan } from "@/modules/identity/service";
import { open, pkce, seal, sha256, validSignature } from "./crypto";
import { mercadoPago, type Provider } from "./mercadopago";
import type { issues, OnlineStatus, PayOnlineInput } from "./schema";

const background: Context = { userId: null, tenantId: null };

function provider(): Provider {
  const adapter = mercadoPago();
  if (!adapter) throw new DomainError("online_unavailable");
  return adapter;
}

/** Lo que falle afuera se registra y se explica; nunca se da por cobrado ni por devuelto. */
async function outside<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    logger.error("online_failed", error, { place: "mercadopago" });
    throw new DomainError("online_failed");
  }
}

// ───────── Cuenta del club

export type Connection = { provider_user_id: string; is_test: boolean; is_paused: boolean; expires_at: Date; connected_at: Date; connected_by: string; cash: string };
export const getConnection = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "payments.online");
    const [row] = await tx<Connection[]>`
      select k.provider_user_id, k.is_test, k.is_paused, k.expires_at, k.connected_at, u.full_name as connected_by, a.name as cash
      from app.payment_connections k join app.cash_accounts a on a.id = k.cash_account_id left join app.users u on u.id = k.connected_by where k.disconnected_at is null`;
    return row ?? null;
  });

/** Devuelve adónde ir a autorizar. */
export async function startConnection(context: Context) {
  const { state, verifier, challenge } = pkce();
  const url = provider().authorizeUrl(state, challenge);
  await withContext(context, (tx) => tx`select app.start_connection(${sha256(state)}, ${verifier})`);
  return url;
}

/** Vuelta de la autorización. El club sale de lo que inició esta misma cuenta, no de la dirección. */
export async function finishConnection(userId: string, state: string, code: string | null) {
  const adapter = provider();
  const [started] = await withContext({ userId, tenantId: null }, (tx) =>
    tx<{ tenant_id: string; slug: string; verifier: string }[]>`select * from app.take_connection_state(${sha256(state)})`);
  if (!started) return { slug: null, error: "connection_invalid" as const };
  if (!code) return { slug: started.slug, error: "connection_invalid" as const };
  try {
    const t = await outside(() => adapter.exchange(code, started.verifier));
    await withContext({ userId, tenantId: started.tenant_id }, (tx) =>
      tx`select app.save_connection(${t.account}, ${t.isTest}, ${seal(t.access, adapter.tokenKey)}, ${seal(t.refresh, adapter.tokenKey)}, ${t.expiresAt})`);
    return { slug: started.slug, error: null };
  } catch (error) {
    const domain = toDomainError(error);
    if (!domain) throw error;
    return { slug: started.slug, error: domain.code };
  }
}

export const pauseOnline = (context: Context, paused: boolean) => withContext(context, (tx) => tx`select app.pause_online(${paused})`);
export const disconnectOnline = (context: Context) => withContext(context, (tx) => tx`select app.disconnect_online()`);

// ───────── Pagar

export const isOnlineAvailable = (context: Context) =>
  mercadoPago() === null ? Promise.resolve(false) : withContext(context, async (tx) => (await tx<{ ok: boolean }[]>`select app.online_available() as ok`)[0]!.ok);

/** Crea la orden en la cuenta del club y devuelve la página de pago del proveedor. */
export async function startOnlinePayment(context: Context, club: { name: string; slug: string }, input: PayOnlineInput) {
  const adapter = provider();
  const started = await withContext(context, async (tx) => {
    const [row] = await tx<{ id: string; checkout_url: string | null; amount_minor: bigint; access_cipher: string }[]>`
      select * from app.start_online_payment(${randomUUID()}::uuid, ${input.chargeIds}::uuid[], ${input.amount})`;
    const [payer] = await tx<{ email: string; document_type: string | null; document_number: string | null }[]>`
      select u.email, p.document_type, p.document_number from app.users u join app.online_payments o on o.id = ${row!.id} join app.people p on p.id = o.payer_id where u.id = ${context.userId}`;
    return { ...row!, payer: payer! };
  });
  if (started.checkout_url) return started.checkout_url;
  const { email, document_type, document_number } = started.payer;
  const order = await outside(() => adapter.createOrder(open(started.access_cipher, adapter.tokenKey), {
    // Sin nombres de las personas a cargo: el detalle queda en el portal.
    reference: started.id, amount: started.amount_minor, title: `Cuotas de ${club.name}`, returnUrl: `${env().APP_URL}/portal/${club.slug}/account/online/${started.id}`,
    payer: { email, document: document_type && document_number ? { type: document_type, number: document_number } : null },
  }));
  await withContext(context, (tx) => tx`select app.set_online_order(${started.id}, ${order.id}, ${order.checkoutUrl})`);
  return order.checkoutUrl;
}

// ───────── Asentar

/**
 * Único camino para acreditar, devolver o anular: consulta la orden con la autorización del club que cobró y pasa el resultado a la base.
 * Lo usan la notificación, el regreso del pagador, la devolución y el control periódico.
 */
async function settle(adapter: Provider, orderId: string, cipher: string) {
  const asked = new Date();
  const order = await adapter.getOrder(open(cipher, adapter.tokenKey), orderId);
  const reference = /^[0-9a-f-]{36}$/.test(order.reference) ? order.reference : null;
  return withContext(background, async (tx) => {
    const outcome = reference && order.id === orderId ? (await tx<{ outcome: string }[]>`
      select app.apply_online_order(${order.account}, ${reference}::uuid, ${order.id}, ${order.state}, ${order.amount}, ${order.paid}, ${order.currency}, ${order.refunded},
        ${order.fee}, ${order.withheld}, ${order.paidOn}, ${order.updatedAt}) as outcome`)[0]!.outcome : "unknown_order";
    await tx`select app.close_online_events(${orderId}, ${outcome}, ${asked})`;
    return outcome;
  });
}

export type WebhookInput = { signature: string | null; requestId: string | null; dataId: string | null; body: string };
/** Devuelve el código HTTP. 200 sólo cuando el aviso quedó registrado: si no, Mercado Pago lo repite. */
export async function receiveWebhook(input: WebhookInput): Promise<200 | 400 | 401 | 404> {
  const adapter = mercadoPago();
  if (!adapter) return 404;
  // Lo firmado es el identificador de la dirección. El resto del cuerpo sólo sirve para saber a qué cuenta preguntarle.
  if (!input.dataId || !validSignature(input.signature, input.dataId, input.requestId, adapter.webhookSecret)) return 401;
  let body: { type?: unknown; action?: unknown; id?: unknown; user_id?: unknown; date_created?: unknown };
  try { body = JSON.parse(input.body); } catch { return 400; }
  if (!body || typeof body !== "object" || (typeof body.user_id !== "string" && typeof body.user_id !== "number")) return 400;
  if (body.type !== "order" || input.dataId.length > 80) return 200;
  const action = String(body.action ?? "order");
  const orderId = input.dataId;
  const eventId = sha256(JSON.stringify([body.id ?? null, orderId, action, body.date_created ?? null]));
  const [event] = await withContext(background, (tx) =>
    tx<{ access_cipher: string; seen: boolean }[]>`select * from app.record_online_event(${eventId}, ${String(body.user_id)}, ${orderId}, ${action})`);
  if (!event || event.seen) return 200;
  try {
    await settle(adapter, orderId, event.access_cipher);
  } catch (error) {
    // Ya está registrado: el control periódico lo retoma.
    logger.error("online_failed", error, { place: "webhook" });
  }
  return 200;
}

/** Al volver de pagar se consulta al proveedor. La dirección de regreso no prueba nada. */
export async function checkOnlinePayment(context: Context, id: string) {
  const adapter = mercadoPago();
  const read = () => withContext(context, async (tx) =>
    (await tx<{ status: OnlineStatus; amount_minor: bigint; payment_id: string | null; checkout_url: string | null }[]>`
      select status, amount_minor, payment_id, checkout_url from app.online_payments where id = ${id} and created_by = ${context.userId}`)[0]);
  const current = await read();
  if (!current) throw new DomainError("not_found");
  if (!adapter || !["created", "pending"].includes(current.status)) return current;
  const [access] = await withContext(context, (tx) => tx<{ order_id: string; access_cipher: string }[]>`select * from app.online_order_access(${id})`);
  if (!access) return current;
  try {
    await settle(adapter, access.order_id, access.access_cipher);
  } catch (error) {
    logger.error("online_failed", error, { place: "return" });
  }
  return (await read())!;
}

/** Pide la devolución total y asienta lo que el proveedor confirme. */
export async function refundOnlinePayment(context: Context, id: string, reason: string) {
  const adapter = provider();
  const [access] = await withContext(context, (tx) => tx<{ order_id: string; access_cipher: string }[]>`select * from app.request_online_refund(${id}, ${reason})`);
  return outside(async () => {
    await adapter.refund(open(access!.access_cipher, adapter.tokenKey), access!.order_id, `refund-${id}`);
    return settle(adapter, access!.order_id, access!.access_cipher);
  });
}

export const resolveIssue = (context: Context, id: string, note: string) => withContext(context, (tx) => tx`select app.resolve_online_issue(${id}, ${note})`);

export type OnlineRow = {
  id: string; payer: string; payer_id: string; amount_minor: bigint; fee_minor: bigint; withheld_minor: bigint; refunded_minor: bigint; status: OnlineStatus; order_id: string | null;
  receipt_number: number | null; created_at: Date; credited_at: Date | null; issue: keyof typeof issues | null; issue_note: string | null; open_issue: boolean;
};
export const listOnlinePayments = (context: Context, page = 1, size = 30) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "payments.online");
    const rows = await tx<(OnlineRow & { total: number })[]>`
      select o.id, p.last_name || ', ' || p.first_name as payer, o.payer_id, o.amount_minor, o.fee_minor, o.withheld_minor, o.refunded_minor, o.status, o.order_id, y.receipt_number, o.created_at, o.credited_at,
        o.issue, o.issue_note, o.issue is not null and o.issue_resolved_at is null as open_issue, count(*) over()::int as total
      from app.online_payments o join app.people p on p.id = o.payer_id left join app.payments y on y.id = o.payment_id
      order by (o.issue is not null and o.issue_resolved_at is null) desc, o.created_at desc, o.id limit ${size} offset ${(page - 1) * size}`;
    return { rows: [...rows], pages: Math.max(1, Math.ceil((rows[0]?.total ?? 0) / size)) };
  });

/** Pagos propios que todavía no se definieron, para mostrarlos en el portal. */
export const listMyOpenOnline = (context: Context) =>
  withContext(context, (tx) => tx<{ id: string; amount_minor: bigint; status: OnlineStatus; created_at: Date }[]>`
    select id, amount_minor, status, created_at from app.online_payments where created_by = ${context.userId} and status in ('pending', 'review') and issue_resolved_at is null order by created_at desc limit 5`);

// ───────── Proceso de fondo

/** Recupera avisos perdidos, vence lo que nadie pagó y renueva autorizaciones. Una falla no frena a las demás. */
export async function runOnlineChecks(limit = 50) {
  const adapter = mercadoPago();
  if (!adapter) return { checked: 0, failed: 0, renewed: 0 };
  let checked = 0, failed = 0, renewed = 0;
  const each = async (run: () => Promise<unknown>, done: () => void) => {
    try { await run(); done(); } catch (error) { failed++; logger.error("online_failed", error, { place: "job" }); }
  };
  for (const row of await withContext(background, (tx) => tx<{ order_id: string; access_cipher: string }[]>`select * from app.claim_online_checks(${limit})`)) {
    await each(() => settle(adapter, row.order_id, row.access_cipher), () => checked++);
  }
  for (const row of await withContext(background, (tx) => tx<{ id: string; refresh_cipher: string }[]>`select * from app.claim_token_refresh()`)) {
    await each(async () => {
      const t = await adapter.refresh(open(row.refresh_cipher, adapter.tokenKey));
      await withContext(background, (tx) => tx`select app.save_token(${row.id}::uuid, ${seal(t.access, adapter.tokenKey)}, ${seal(t.refresh, adapter.tokenKey)}, ${t.expiresAt})`);
    }, () => renewed++);
  }
  return { checked, failed, renewed };
}
