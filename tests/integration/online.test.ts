import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import { POST } from "@/app/api/webhooks/mercadopago/route";
import * as online from "@/modules/online/service";
import * as payments from "@/modules/payments/service";
import * as treasury from "@/modules/treasury/service";
import { startSimulator } from "../../scripts/lib/mercadopago-simulator";
import { admin, createClub } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
const pesos = (n: number) => BigInt(n) * 100n;

// La ruta real de notificaciones, detrás de un servidor propio de esta prueba.
const app = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const result = await POST(new Request(new URL(request.url!, "http://localhost"), { method: "POST", headers: request.headers as Record<string, string>, body: Buffer.concat(chunks) }));
  response.writeHead(result.status).end();
});
await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
const sim = await startSimulator({
  webhookUrl: `http://127.0.0.1:${(app.address() as { port: number }).port}/api/webhooks/mercadopago`,
  clientId: process.env.PAYMENTS_CLIENT_ID!, clientSecret: process.env.PAYMENTS_CLIENT_SECRET!, webhookSecret: process.env.PAYMENTS_WEBHOOK_SECRET!,
});
process.env.PAYMENTS_URL = sim.url;
afterAll(async () => { await sim.close(); app.close(); });
beforeEach(() => { sim.settings.notify = true; sim.settings.down = false; });

const newSeller = () => String(Math.floor(Math.random() * 9e11) + 1e11);

/** Recorre la autorización como lo haría el navegador. */
async function connect(context: { userId: string; tenantId: string }, seller = newSeller()) {
  const url = new URL(await online.startConnection(context));
  const form = new URLSearchParams({ state: url.searchParams.get("state")!, redirect_uri: url.searchParams.get("redirect_uri")!, code_challenge: url.searchParams.get("code_challenge")!, seller, answer: "yes" });
  const back = new URL((await fetch(`${sim.url}/authorization`, { method: "POST", body: form, redirect: "manual" })).headers.get("location")!);
  return { seller, state: back.searchParams.get("state")!, code: back.searchParams.get("code")! };
}

async function scenario(amounts = [10_000, 5_000]) {
  const club = await createClub();
  const [{ context: treasurer }, family] = await Promise.all([club.member("treasurer"), club.family()]);
  const charges: string[] = [];
  for (const [i, amount] of amounts.entries()) {
    const [row] = await admin()<{ id: string }[]>`insert into app.charges (tenant_id, person_id, kind, description, source_id, gross_minor, due_on, created_by)
      values (${club.id}, ${i ? family.guardianId : family.dependentId}, 'manual', ${`Cuota ${i}`}, ${randomUUID()}, ${amount * 100}, ${`2026-0${i + 1}-10`}, ${treasurer.userId}) returning id`;
    charges.push(row!.id);
  }
  const c = await connect(treasurer);
  expect(await online.finishConnection(treasurer.userId, c.state, c.code)).toEqual({ slug: club.slug, error: null });
  const parent = family.tutor.context;
  const start = async (chargeIds = charges, amount: bigint | null = null) => {
    const url = await online.startOnlinePayment(parent, { name: "Club", slug: club.slug }, { chargeIds, amount });
    return url.split("/").at(-1)!;
  };
  const account = () => payments.getPortalAccount(parent);
  const wallet = async () => (await treasury.listCashBalances(treasurer)).find((x) => x.name === "Mercado Pago")!.balance;
  const row = async (order: string) => (await online.listOnlinePayments(treasurer)).rows.find((r) => r.order_id === order)!;
  return { club, treasurer, family, parent, charges, seller: c.seller, start, account, wallet, row };
}

describe("conectar la cuenta del club", () => {
  it("la autorización vale una vez, para quien la pidió, y no se puede leer desde la aplicación", async () => {
    const club = await createClub();
    const [a, b] = await Promise.all([club.member("treasurer"), club.member("admin")]);
    const c = await connect(a.context);
    expect(await online.finishConnection(b.id, c.state, c.code)).toMatchObject({ slug: null, error: "connection_invalid" });
    expect(await online.finishConnection(a.id, c.state, c.code)).toMatchObject({ error: null });
    expect(await online.finishConnection(a.id, c.state, c.code)).toMatchObject({ slug: null, error: "connection_invalid" });
    await expect(withContext(a.context, (tx) => tx`select access_cipher from app.payment_connections`)).rejects.toMatchObject({ code: "42501" });
    const [stored] = await admin()`select access_cipher, refresh_cipher from app.payment_connections where tenant_id = ${club.id}`;
    expect(JSON.stringify(stored)).not.toContain(sim.tokenFor(c.seller, "access"));
  });

  it("un código robado no sirve sin la clave de quien empezó el pedido", async () => {
    const club = await createClub();
    const { context } = await club.member("admin");
    const victim = await connect(context), mine = await connect(context);
    expect(await online.finishConnection(context.userId, mine.state, victim.code)).toMatchObject({ error: "online_failed" });
    expect(await online.getConnection(context)).toBeNull();
  });

  it("una misma cuenta no puede cobrar para dos clubes", async () => {
    const s = await scenario();
    const other = await createClub();
    const { context } = await other.member("admin");
    const c = await connect(context, s.seller);
    expect(await online.finishConnection(context.userId, c.state, c.code)).toMatchObject({ error: "account_in_use" });
  });

  it("secretaría no conecta, no pausa y no devuelve", async () => {
    const s = await scenario();
    const { context } = await s.club.member("secretary");
    const order = await s.start();
    await sim.act(order, "approve");
    const { id } = await s.row(order);
    for (const run of [() => online.startConnection(context), () => online.pauseOnline(context, true), () => online.disconnectOnline(context), () => online.refundOnlinePayment(context, id, "Prueba"), () => online.getConnection(context)]) {
      expect(await code(run())).toBe("forbidden");
    }
    expect(sim.orders.get(order)!.status).toBe("processed");
  });

  it("pausada no admite pagos nuevos, y con pagos sin definir no se desconecta", async () => {
    const s = await scenario();
    const order = await s.start();
    expect(await code(online.disconnectOnline(s.treasurer))).toBe("online_open");
    await online.pauseOnline(s.treasurer, true);
    expect(await online.isOnlineAvailable(s.parent)).toBe(false);
    expect(await code(s.start([s.charges[0]!]))).toBe("online_unavailable");
    // Lo que ya estaba empezado se acredita igual.
    await sim.act(order, "approve");
    expect((await s.account()).balance).toBe(0n);
    await online.disconnectOnline(s.treasurer);
    const [row] = await admin()`select access_cipher, refresh_cipher from app.payment_connections where tenant_id = ${s.club.id}`;
    expect(row).toEqual({ access_cipher: null, refresh_cipher: null });
  });
});

describe("T18 · notificaciones", () => {
  it("un pago aprobado cancela la deuda una vez, con comisión y retención aparte", async () => {
    const s = await scenario();
    const order = await s.start();
    expect((await s.account()).balance).toBe(pesos(15_000));
    await sim.act(order, "approve");
    const account = await s.account();
    expect(account.balance).toBe(0n);
    expect(account.payments).toMatchObject([{ amount_minor: pesos(15_000), method: "online", reference: order, reversed: false }]);
    // 15.000 menos 4 % de comisión y 1 % de retención, los del simulador.
    expect(await s.wallet()).toBe(pesos(14_250));
    expect(await s.row(order)).toMatchObject({ status: "approved", fee_minor: pesos(600), withheld_minor: pesos(150), open_issue: false });
    const [inbox] = await admin()`select count(*)::int as n from app.notifications where tenant_id = ${s.club.id} and user_id = ${s.parent.userId} and title = 'Se acreditó tu pago'`;
    expect(inbox!.n).toBe(1);
  });

  it("diez avisos a la vez, iguales y distintos, acreditan una sola vez", async () => {
    const s = await scenario();
    const order = await s.start();
    sim.settings.notify = false;
    await sim.act(order, "approve");
    const o = sim.orders.get(order)!;
    const eventId = randomUUID();
    const statuses = await Promise.all(Array.from({ length: 10 }, (_, i) => sim.notify(o, i % 2 ? { eventId } : {})));
    expect(statuses).toEqual(Array(10).fill(200));
    const account = await s.account();
    expect(account.payments).toHaveLength(1);
    expect([account.balance, account.credit]).toEqual([0n, 0n]);
    expect(await s.wallet()).toBe(pesos(14_250));
  });

  it("sin firma válida responde 401 y no cambia nada", async () => {
    const s = await scenario();
    const order = await s.start();
    sim.settings.notify = false;
    await sim.act(order, "approve");
    const o = sim.orders.get(order)!;
    expect(await sim.notify(o, { secret: "otra-clave-cualquiera" })).toBe(401);
    const route = (headers: Record<string, string>, body = "{}", id = order) => POST(new Request(`http://localhost/api/webhooks/mercadopago?data.id=${id}`, { method: "POST", headers, body })).then((r) => r.status);
    expect(await route({})).toBe(401);
    expect(await route({ "x-signature": `ts=1,v1=${"0".repeat(64)}` })).toBe(401);
    expect(await route({ "x-signature": "ts=1,v1=corto" })).toBe(401);
    expect(await route({ "content-length": "999999" }, "x".repeat(70_000))).toBe(413);
    expect((await s.account()).balance).toBe(pesos(15_000));
    expect(await admin()`select 1 from app.payment_events where order_id = ${order}`).toHaveLength(0);
  });

  it("un aviso que dice «pagado» no alcanza si la orden sigue sin pagar", async () => {
    const s = await scenario();
    const order = await s.start();
    expect(await sim.notify({ ...sim.orders.get(order)!, status: "processed" })).toBe(200);
    expect((await s.account()).balance).toBe(pesos(15_000));
    // Tampoco volver a mano a la página de regreso.
    const { id } = await s.row(order);
    expect((await online.checkOnlinePayment(s.parent, id)).status).toBe("created");
  });

  it("otro importe u otra moneda quedan para revisar y no acreditan", async () => {
    for (const change of [{ amount: pesos(1) }, { currency: "USD" }, { paid: pesos(1) }]) {
      const s = await scenario();
      const order = await s.start();
      sim.settings.notify = false;
      await sim.act(order, "approve");
      Object.assign(sim.orders.get(order)!, change);
      await sim.notify(sim.orders.get(order)!);
      await sim.notify(sim.orders.get(order)!);
      expect((await s.account()).balance).toBe(pesos(15_000));
      expect(await s.row(order)).toMatchObject({ status: "review", issue: "amount", open_issue: true });
      // Mientras se revisa no se paga de nuevo; al cerrarlo, sí.
      expect(await code(s.start())).toBe("online_in_progress");
      await online.resolveIssue(s.treasurer, (await s.row(order)).id, "Se devolvió por fuera");
      expect(await code(s.start())).toBe("ok");
      const [n] = await admin()`select count(*)::int as n from app.notifications where tenant_id = ${s.club.id} and title like 'Un pago en línea no coincide%'`;
      expect(n!.n).toBe(1);
    }
  });

  it("una orden de otra cuenta con la referencia de este club no acredita", async () => {
    const [mine, other] = [await scenario(), await scenario()];
    const target = await mine.start();
    const attack = await other.start();
    sim.settings.notify = false;
    await sim.act(attack, "approve");
    sim.orders.get(attack)!.reference = (await mine.row(target)).id;
    await sim.notify(sim.orders.get(attack)!);
    // Y con el cuerpo diciendo que la cuenta es la del otro club.
    await sim.notify(sim.orders.get(attack)!, { body: { user_id: mine.seller } });
    expect((await mine.account()).balance).toBe(pesos(15_000));
    expect((await other.account()).balance).toBe(pesos(15_000));
  });

  it("otra orden de la misma cuenta con la referencia de un pago pendiente tampoco", async () => {
    const s = await scenario();
    const target = await s.start();
    const id = `ORDCOPIA${randomUUID().slice(0, 8)}`;
    const copy = { ...sim.orders.get(target)!, id, status: "processed" as const, paid: pesos(15_000) };
    sim.orders.set(id, copy);
    expect(await sim.notify(copy)).toBe(200);
    expect((await s.account()).balance).toBe(pesos(15_000));
    expect(await s.row(target)).toMatchObject({ status: "created" });
  });

  it("los estados viejos que llegan tarde no deshacen un pago", async () => {
    const s = await scenario();
    const order = await s.start();
    await sim.act(order, "pend");
    expect(await s.row(order)).toMatchObject({ status: "pending" });
    const old = { ...sim.orders.get(order)! };
    await sim.act(order, "approve");
    const current = sim.orders.get(order)!;
    sim.orders.set(order, old);
    await sim.notify(old);
    // Aunque el proveedor le pusiera una fecha nueva.
    sim.orders.set(order, { ...old, updated: new Date(Date.now() + 60_000).toISOString() });
    await sim.notify(old);
    sim.orders.set(order, current);
    expect(await s.row(order)).toMatchObject({ status: "approved" });
    expect((await s.account()).balance).toBe(0n);
  });

  it("rechazado no cobra y se puede volver a intentar en la misma orden", async () => {
    const s = await scenario();
    const order = await s.start();
    await sim.act(order, "reject");
    expect(await s.row(order)).toMatchObject({ status: "rejected" });
    expect((await s.account()).balance).toBe(pesos(15_000));
    await sim.act(order, "approve");
    expect((await s.account()).balance).toBe(0n);
  });

  it("si el proveedor no responde, el aviso queda registrado y el control periódico lo recupera", async () => {
    const s = await scenario();
    const order = await s.start();
    sim.settings.notify = false;
    await sim.act(order, "approve");
    sim.settings.down = true;
    expect(await sim.notify(sim.orders.get(order)!)).toBe(200);
    expect((await s.account()).balance).toBe(pesos(15_000));
    sim.settings.down = false;
    await Promise.all([online.runOnlineChecks(100), online.runOnlineChecks(100)]);
    expect((await s.account()).payments).toHaveLength(1);
    const [event] = await admin()`select outcome, processed_at is not null as done from app.payment_events where order_id = ${order}`;
    expect(event).toEqual({ outcome: "approved", done: true });
  });

  it("si el aviso nunca llega, lo encuentra igual", async () => {
    const s = await scenario();
    const order = await s.start();
    sim.settings.notify = false;
    await sim.act(order, "approve");
    await admin()`update app.online_payments set next_check_at = now() where order_id = ${order}`;
    await online.runOnlineChecks(100);
    expect((await s.account()).balance).toBe(0n);
  });
});

describe("devolución y contracargo", () => {
  it("la devolución revierte el pago, la comisión y vuelve la deuda, una sola vez", async () => {
    const s = await scenario();
    const order = await s.start();
    await sim.act(order, "approve");
    const { id } = await s.row(order);
    const paymentId = (await s.account()).payments[0]!.id;
    expect(await code(payments.reversePayment(s.treasurer, paymentId, "A mano"))).toBe("online_refund_only");
    const results = await Promise.all([1, 2, 3].map(() => code(online.refundOnlinePayment(s.treasurer, id, "Pagó dos veces"))));
    expect(results).toContain("ok");
    const account = await s.account();
    expect(account.balance).toBe(pesos(15_000));
    expect(account.payments).toMatchObject([{ reversed: true, reverse_reason: "Se devolvió en Mercado Pago" }]);
    expect(await s.wallet()).toBe(0n);
    expect(await s.row(order)).toMatchObject({ status: "refunded" });
    expect(await code(online.refundOnlinePayment(s.treasurer, id, "Otra vez"))).toBe("invalid_transition");
  });

  it("un contracargo anula el pago y, si se resuelve a favor, se acredita de nuevo", async () => {
    const s = await scenario();
    const order = await s.start();
    await sim.act(order, "approve");
    await sim.act(order, "chargeback");
    expect(await s.row(order)).toMatchObject({ status: "charged_back" });
    expect((await s.account()).balance).toBe(pesos(15_000));
    await sim.act(order, "win");
    const account = await s.account();
    expect(account.balance).toBe(0n);
    expect(account.payments.map((p) => p.reversed).sort()).toEqual([false, true]);
  });

  it("una devolución parcial hecha por fuera queda para revisar", async () => {
    const s = await scenario();
    const order = await s.start();
    await sim.act(order, "approve");
    await sim.act(order, "refund_half");
    expect(await s.row(order)).toMatchObject({ status: "approved", issue: "partial_refund", refunded_minor: pesos(7_500), open_issue: true });
    await online.resolveIssue(s.treasurer, (await s.row(order)).id, "Cargado como gasto");
    await sim.notify(sim.orders.get(order)!);
    expect(await s.row(order)).toMatchObject({ open_issue: false, issue_note: "Cargado como gasto" });
  });
});

describe("empezar un pago", () => {
  it("el importe sale de la base, admite una parte y repetir lleva a la misma orden", async () => {
    const s = await scenario();
    const [first, again] = [await s.start(), await s.start()];
    expect(again).toBe(first);
    const part = await s.start([s.charges[0]!], pesos(4_000));
    await sim.act(part, "approve");
    expect((await s.account()).balance).toBe(pesos(11_000));
    expect(await code(s.start([s.charges[1]!], pesos(5_001)))).toBe("online_amount");
  });

  it("si mientras tanto se pagó en el club, lo del pago en línea queda a favor", async () => {
    const s = await scenario();
    const order = await s.start();
    const [cash] = await payments.listCashAccounts(s.treasurer);
    const input = { payerId: s.family.guardianId, amount: pesos(5_000), method: "cash" as const, cashAccountId: cash!.id, paidOn: today(), reference: null, key: randomUUID(), chargeIds: [s.charges[1]!] };
    const plan = await payments.registerPayment(s.treasurer, input, null);
    await payments.registerPayment(s.treasurer, input, "plan" in plan ? plan.plan.signature : null);
    await sim.act(order, "approve");
    const account = await s.account();
    expect([account.balance, account.credit]).toEqual([0n, pesos(5_000)]);
  });

  it("no se pagan cargos ajenos, ya pagados ni de otro club, ni se mira el pago de otra familia", async () => {
    const [s, other] = [await scenario(), await scenario()];
    const stranger = await s.club.family();
    const club = { name: "Club", slug: s.club.slug };
    expect(await code(online.startOnlinePayment(stranger.tutor.context, club, { chargeIds: s.charges, amount: null }))).toBe("over_allocated");
    expect(await code(online.startOnlinePayment(s.parent, club, { chargeIds: other.charges, amount: null }))).toBe("over_allocated");
    const order = await s.start();
    const { id } = await s.row(order);
    expect(await code(online.checkOnlinePayment(stranger.tutor.context, id))).toBe("not_found");
    expect(await code(online.checkOnlinePayment(other.parent, id))).toBe("not_found");
    await sim.act(order, "approve");
    expect(await code(s.start())).toBe("over_allocated");
  });

  it("con un pago en proceso no se empieza otro por la misma cuota", async () => {
    const s = await scenario();
    await sim.act(await s.start(), "pend");
    expect(await code(s.start([s.charges[0]!]))).toBe("online_in_progress");
  });

  it("si el proveedor falla al empezar no queda nada cobrado, y lo abandonado se cierra solo", async () => {
    const s = await scenario();
    sim.settings.down = true;
    expect(await code(s.start())).toBe("online_failed");
    sim.settings.down = false;
    await admin()`update app.online_payments set created_at = now() - interval '2 hours' where tenant_id = ${s.club.id}`;
    await online.runOnlineChecks(100);
    expect(await admin()`select status from app.online_payments where tenant_id = ${s.club.id}`).toEqual([{ status: "cancelled" }]);
    const order = await s.start();
    await sim.act(order, "expire");
    expect(await s.row(order)).toMatchObject({ status: "cancelled" });
  });

  it("nadie asienta un pago en línea a mano ni llama a las funciones de fondo", async () => {
    const s = await scenario();
    const [cash] = await payments.listCashAccounts(s.treasurer);
    await expect(withContext(s.treasurer, (tx) => tx`insert into app.payments (tenant_id, receipt_number, payer_id, amount_minor, method, cash_account_id, paid_on, idempotency_key, created_by)
      values (${s.club.id}, 0, ${s.family.guardianId}, 100, 'online', ${cash!.id}, app.today(), ${randomUUID()}, ${s.treasurer.userId})`)).rejects.toMatchObject({ code: "42501" });
    for (const context of [s.treasurer, s.parent]) {
      expect(await code(withContext(context, (tx) => tx`select * from app.record_online_event(${"a".repeat(64)}, ${s.seller}, 'x', 'y')`))).toBe("forbidden");
      expect(await code(withContext(context, (tx) => tx`select * from app.claim_online_checks(1)`))).toBe("forbidden");
    }
    await expect(withContext(s.parent, (tx) => tx`update app.online_payments set status = 'approved'`)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("mantenimiento", () => {
  it("renueva la autorización antes de que venza", async () => {
    const s = await scenario();
    await admin()`update app.payment_connections set expires_at = now() + interval '10 days', refresh_after = now() where tenant_id = ${s.club.id}`;
    await online.runOnlineChecks(100);
    const [row] = await admin()`select expires_at > now() + interval '170 days' as renewed from app.payment_connections where tenant_id = ${s.club.id}`;
    expect(row!.renewed).toBe(true);
    await sim.act(await s.start(), "approve");
    expect((await s.account()).balance).toBe(0n);
  });
});
