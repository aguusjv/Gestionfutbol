/**
 * Simulador local de Mercado Pago: reproduce la forma de las respuestas que usa la aplicación, según su documentación.
 * No es el servicio real, no mueve dinero y sólo escucha en esta máquina. Los descuentos que informa son inventados.
 */
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

type State = "created" | "action_required" | "processed" | "failed" | "canceled" | "refunded" | "charged_back";
type Order = {
  id: string; seller: string; reference: string; amount: bigint; currency: string; title: string; back: string; status: State; detail: string;
  paid: bigint; refunded: bigint; payment: string | null; approvedAt: string | null; updated: string; key: string; fee: bigint; withheld: bigint;
};
export type SimulatorOptions = { port?: number; publicUrl?: string; webhookUrl: string; clientId: string; clientSecret: string; webhookSecret: string };
export type Action = "approve" | "reject" | "pend" | "expire" | "refund" | "refund_half" | "chargeback" | "win";

const decimal = (minor: bigint) => `${minor / 100n}.${String(minor % 100n).padStart(2, "0")}`;
const minor = (value: unknown) => { const [a, b = ""] = String(value).split("."); return BigInt(a!) * 100n + BigInt(b.padEnd(2, "0")); };
const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pesos = (value: bigint) => `$ ${(value / 100n).toLocaleString("es-AR")}${value % 100n ? `,${String(value % 100n).padStart(2, "0")}` : ""}`;

export async function startSimulator(options: SimulatorOptions) {
  const orders = new Map<string, Order>();
  const codes = new Map<string, { seller: string; challenge: string; redirect: string }>();
  // Se derivan de la clave: siguen valiendo aunque el simulador se reinicie.
  const tokenFor = (seller: string, kind: string) => `TEST-${kind}-${seller}-${createHmac("sha256", options.clientSecret).update(`${kind}:${seller}`).digest("hex").slice(0, 24)}`;
  const sellerOf = (token: string | undefined, kind = "access") => {
    const seller = token?.split("-")[2];
    return seller && token === tokenFor(seller, kind) ? seller : null;
  };
  let clock = 0;
  const stamp = () => { clock = Math.max(clock + 1, Date.now()); return new Date(clock).toISOString(); };
  const settings = { notify: true, down: false };

  /** Envía una notificación firmada. `body` y `secret` permiten armar las inválidas de las pruebas. */
  async function notify(order: Pick<Order, "id" | "seller" | "status">, extra: { eventId?: string; secret?: string; body?: Record<string, unknown> } = {}) {
    const ts = String(Date.now()), requestId = randomUUID();
    const v1 = createHmac("sha256", extra.secret ?? options.webhookSecret).update(`id:${order.id};request-id:${requestId};ts:${ts};`).digest("hex");
    const url = new URL(options.webhookUrl);
    url.search = new URLSearchParams({ "data.id": order.id, type: "order" }).toString();
    const response = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json", "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": requestId },
      body: JSON.stringify({ id: extra.eventId ?? randomUUID(), action: `order.${order.status}`, api_version: "v1", type: "order", live_mode: false, user_id: order.seller, date_created: new Date().toISOString(),
        data: { id: order.id, status: order.status }, ...extra.body }),
    });
    return response.status;
  }

  function change(order: Order, action: Action) {
    const unpaid = ["created", "action_required", "failed"].includes(order.status);
    if (action === "approve" && unpaid) {
      Object.assign(order, { status: "processed", detail: "accredited", paid: order.amount, payment: order.payment ?? String(Math.floor(Math.random() * 9e9) + 1e9), approvedAt: new Date().toISOString(), fee: order.amount * 4n / 100n, withheld: order.amount / 100n });
    } else if (action === "reject" && unpaid) Object.assign(order, { status: "failed", detail: "rejected_by_issuer" });
    else if (action === "pend" && order.status === "created") Object.assign(order, { status: "action_required", detail: "waiting_payment" });
    else if (action === "expire" && unpaid) Object.assign(order, { status: "canceled", detail: "expired" });
    else if (action === "refund" && order.status === "processed") Object.assign(order, { status: "refunded", detail: "refunded", refunded: order.amount, fee: 0n, withheld: 0n });
    else if (action === "refund_half" && order.status === "processed" && order.refunded === 0n) Object.assign(order, { detail: "partially_refunded", refunded: order.amount / 2n });
    else if (action === "chargeback" && order.status === "processed") Object.assign(order, { status: "charged_back", detail: "settled" });
    else if (action === "win" && order.status === "charged_back") Object.assign(order, { status: "processed", detail: "accredited" });
    else return false;
    order.updated = stamp();
    return true;
  }
  /** Lo que haría la persona que paga o el proveedor. */
  async function act(id: string, action: Action) {
    const order = orders.get(id);
    if (!order || !change(order, action)) return false;
    if (settings.notify) await notify(order).catch(() => {});
    return true;
  }

  const view = (o: Order) => ({
    id: o.id, type: "online", processing_mode: "manual", user_id: o.seller, external_reference: o.reference, status: o.status, status_detail: o.detail, currency: o.currency,
    total_amount: decimal(o.amount), total_paid_amount: decimal(o.paid), last_updated_date: o.updated,
    transactions: {
      payments: o.payment ? [{ id: `PAY${o.id}`, reference_id: o.payment, amount: decimal(o.amount), paid_amount: decimal(o.paid), status: o.status, status_detail: o.detail }] : [],
      refunds: o.refunded ? [{ id: `REF${o.id}`, amount: decimal(o.refunded), status: "processed" }] : [],
      chargebacks: o.status === "charged_back" ? [{ id: `CBK${o.id}`, status: "settled" }] : [],
    },
  });

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => { console.error("[simulador]", error); response.writeHead(500).end(); });
  });

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url!, base);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString();
    const json = (status: number, body: unknown) => { response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); };
    const go = (to: string) => { response.writeHead(303, { location: to }).end(); };
    const page = (title: string, body: string) => { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(layout(title, body)); };
    const [, first, second, third, fourth] = url.pathname.split("/");
    const route = `${request.method} /${first ?? ""}`;
    const isApi = first === "v1" || first === "oauth";
    if (isApi && settings.down) return json(503, { message: "unavailable" });

    if (route === "GET /health") return json(200, { ok: true });
    if (route === "GET /authorization") {
      const q = url.searchParams;
      if (q.get("client_id") !== options.clientId || q.get("code_challenge_method") !== "S256") return json(400, { message: "invalid client" });
      const hidden = ["state", "redirect_uri", "code_challenge"].map((k) => `<input type="hidden" name="${k}" value="${escape(q.get(k) ?? "")}">`).join("");
      return page("Autorizar el cobro", `<p>La plataforma pide permiso para cobrar en nombre de una cuenta.</p><form method="post" action="${root}/authorization">${hidden}
        <label>Número de cuenta de prueba<input name="seller" value="${1000 + Math.floor(Math.random() * 9000)}" inputmode="numeric" pattern="[0-9]+" required></label>
        <button name="answer" value="yes">Autorizar</button><button name="answer" value="no" class="plain">Cancelar</button></form>`);
    }
    if (route === "POST /authorization") {
      const form = new URLSearchParams(raw);
      const back = new URL(form.get("redirect_uri")!);
      back.searchParams.set("state", form.get("state")!);
      if (form.get("answer") !== "yes") { back.searchParams.set("error", "access_denied"); return go(back.toString()); }
      const code = `TG-${randomBytes(16).toString("hex")}`;
      codes.set(code, { seller: form.get("seller")!.replace(/\D/g, "") || "1000", challenge: form.get("code_challenge")!, redirect: form.get("redirect_uri")! });
      back.searchParams.set("code", code);
      return go(back.toString());
    }
    if (route === "POST /oauth") {
      const body = JSON.parse(raw) as Record<string, string>;
      if (body.client_id !== options.clientId || body.client_secret !== options.clientSecret) return json(401, { message: "invalid_client" });
      let seller: string | null = null;
      if (body.grant_type === "refresh_token") seller = sellerOf(body.refresh_token, "refresh");
      else {
        const grant = codes.get(body.code!);
        codes.delete(body.code!);
        if (grant && grant.redirect === body.redirect_uri && createHash("sha256").update(body.code_verifier ?? "").digest("base64url") === grant.challenge) seller = grant.seller;
      }
      if (!seller) return json(400, { message: "invalid_grant" });
      return json(200, { access_token: tokenFor(seller, "access"), refresh_token: tokenFor(seller, "refresh"), token_type: "bearer", expires_in: 15_552_000, scope: "offline_access read write", user_id: Number(seller), live_mode: false });
    }
    if (first === "v1") {
      const seller = sellerOf(request.headers.authorization?.replace("Bearer ", ""));
      if (!seller) return json(401, { message: "unauthorized" });
      if (request.method === "POST" && second === "orders" && !third) {
        const body = JSON.parse(raw);
        const key = request.headers["x-idempotency-key"];
        if (typeof key !== "string") return json(400, { message: "missing idempotency key" });
        if ([...orders.values()].some((o) => o.seller === seller && o.key === key)) return json(409, { message: "idempotency_key_already_used" });
        const sum = (body.items as { quantity: number; unit_price: string }[]).reduce((t, i) => t + minor(i.unit_price) * BigInt(i.quantity), 0n);
        if (sum !== minor(body.total_amount)) return json(400, { message: "order_items_total_amount_mismatch" });
        const id = `ORD${randomBytes(13).toString("hex").toUpperCase()}`;
        orders.set(id, { id, seller, reference: body.external_reference, amount: sum, currency: "ARS", title: body.description ?? "", back: body.config.online.success_url, status: "created", detail: "created", paid: 0n, refunded: 0n, payment: null, approvedAt: null, updated: stamp(), key, fee: 0n, withheld: 0n });
        return json(201, { ...view(orders.get(id)!), checkout_url: `${base}/checkout/${id}` });
      }
      if (second === "payments" && third) {
        const o = [...orders.values()].find((x) => x.seller === seller && x.payment === third);
        if (!o) return json(404, { message: "not_found" });
        return json(200, { id: Number(third), date_approved: o.approvedAt, transaction_amount: Number(decimal(o.amount)), fee_details: o.fee ? [{ type: "mercadopago_fee", amount: Number(decimal(o.fee)) }] : [],
          transaction_details: { net_received_amount: Number(decimal(o.amount - o.fee - o.withheld)) } });
      }
      const o = orders.get(third ?? "");
      if (second !== "orders" || !o || o.seller !== seller) return json(404, { message: "not_found" });
      if (request.method === "GET" && !fourth) return json(200, view(o));
      if (request.method === "POST" && fourth === "refund") {
        if (!change(o, "refund")) return json(409, { message: "cannot_refund_order" });
        if (settings.notify) void notify(o).catch(() => {});
        return json(200, view(o));
      }
      return json(404, { message: "not_found" });
    }
    if (route === "GET /checkout") {
      const o = orders.get(second ?? "");
      if (!o) return page("Pago no encontrado", "<p>El simulador se reinició y perdió esta orden. Volvé al portal y empezá otro pago.</p>");
      if (!["created", "action_required", "failed"].includes(o.status)) return page("Este pago ya terminó", `<p><a href="${escape(o.back)}">Volver al club</a></p>`);
      const button = (action: string, label: string, plain = true) => `<button name="action" value="${action}"${plain ? ' class="plain"' : ""}>${label}</button>`;
      return page("Pagar", `<p>${escape(o.title)}</p><p class="total">${pesos(o.amount)}</p><form method="post" action="${root}/checkout/${o.id}">${button("approve", "Pagar", false)}${button("reject", "Pagar con una tarjeta rechazada")}
        ${button("pend", "Pagar en efectivo, queda en proceso")}${button("leave", "Volver sin pagar")}</form>`);
    }
    if (route === "POST /checkout" || route === "POST /panel") {
      const o = orders.get(second ?? "");
      if (!o) return json(404, { message: "not_found" });
      const action = new URLSearchParams(raw).get("action")!;
      if (action === "repeat") await notify(o).catch(() => {});
      else if (action !== "leave") await act(o.id, action as Action);
      return go(first === "panel" ? `${root}/` : o.back);
    }
    if (route === "POST /settings") { settings.notify = new URLSearchParams(raw).get("notify") === "yes"; return go(`${root}/`); }
    if (route === "GET /") {
      const rows = [...orders.values()].reverse().map((o) => {
        const actions: [string, string][] = o.status === "processed" ? [["refund", "Devolver todo"], ["refund_half", "Devolver la mitad"], ["chargeback", "Contracargo"], ["repeat", "Repetir aviso"]]
          : o.status === "charged_back" ? [["win", "Resolver a favor del club"], ["repeat", "Repetir aviso"]] : ["created", "action_required", "failed"].includes(o.status) ? [["approve", "Acreditar"], ["expire", "Vencer"]] : [["repeat", "Repetir aviso"]];
        return `<li><strong>${pesos(o.amount)}</strong> ${escape(o.title)}<br><small>Cuenta ${o.seller}, ${o.status}, ${o.detail}</small><form method="post" action="${root}/panel/${o.id}">${actions.map(([v, l]) => `<button name="action" value="${v}" class="plain">${l}</button>`).join("")}</form></li>`;
      }).join("");
      return page("Panel del simulador", `<form method="post" action="${root}/settings"><p>Las notificaciones a la aplicación están <strong>${settings.notify ? "activas" : "cortadas"}</strong>.</p><button name="notify" value="${settings.notify ? "no" : "yes"}" class="plain">${settings.notify ? "Cortar las notificaciones" : "Volver a enviarlas"}</button></form><ul>${rows || "<li>Todavía no hay órdenes.</li>"}</ul>`);
    }
    return json(404, { message: "not_found" });
  }

  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.port ?? 0, "127.0.0.1", resolve); });
  const port = (server.address() as { port: number }).port;
  const base = options.publicUrl ?? `http://localhost:${port}`;
  // Detrás de la demo publicada cuelga de una ruta.
  const root = new URL(base).pathname.replace(/\/$/, "");
  return { url: base, orders, settings, act, notify, tokenFor, codes, close: () => new Promise((resolve) => server.close(resolve)) };
}
export type Simulator = Awaited<ReturnType<typeof startSimulator>>;

const layout = (title: string, body: string) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} · Simulador</title><style>
  body{font:16px/1.5 system-ui,sans-serif;max-width:30rem;margin:0 auto;padding:1rem;color:#1b1b1b;background:#fff}
  .note{border:2px dashed #8a5300;background:#fff6e5;padding:.75rem 1rem}h1{font-size:1.6rem}.total{font-size:2.2rem;font-weight:700;margin:.5rem 0}
  form{display:grid;gap:.6rem;margin:1rem 0}button{font:inherit;font-weight:600;min-height:44px;border:1px solid #1b1b1b;border-radius:6px;background:#1b1b1b;color:#fff;cursor:pointer}
  button.plain{background:#fff;color:#1b1b1b}label{display:grid;gap:.3rem;font-weight:600}input{font:inherit;min-height:44px;padding:0 .6rem;border:1px solid #555;border-radius:6px}ul{padding:0;list-style:none}li{border-top:1px solid #ccc;padding:.75rem 0}
</style></head><body><p class="note"><strong>Simulador local.</strong> No es Mercado Pago y no se mueve dinero.</p><h1>${title}</h1>${body}</body></html>`;
