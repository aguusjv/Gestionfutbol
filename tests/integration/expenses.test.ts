import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type Context, withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import * as expenses from "@/modules/expenses/service";
import type { ExpenseAction } from "@/modules/expenses/schema";
import * as payments from "@/modules/payments/service";
import * as treasury from "@/modules/treasury/service";
import { admin, createClub } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
const pesos = (n: number) => BigInt(n) * 100n;

/** Caso B del brief: caja con 350.000 y presupuesto de vóley por 400.000. */
async function setup() {
  const club = await createClub();
  const [volley, football] = [await club.sport("Vóley"), await club.sport("Fútbol")];
  const [{ context: t }, { context: board }, { context: board2 }, { context: director }, { context: volleyTeam }, { context: footballTeam }] = await Promise.all([
    club.member("treasurer"), club.member("board"), club.member("board"), club.member("admin"),
    club.member("committee", { sportId: volley }), club.member("committee", { sportId: football })]);
  const cash = (await treasury.listCashBalances(t)).find((a) => a.name === "Caja")!.id;
  await treasury.setOpening(t, { accountId: cash, amount: pesos(350_000), occurredOn: today(), key: randomUUID() });
  const newBudget = async (amount: number, sportId: string | null = volley) => {
    const id = randomUUID();
    await expenses.createBudget(board, { id, name: `Presupuesto ${id.slice(0, 6)}`, sportId, startsOn: "2026-01-01", endsOn: "2026-12-31", authorized: pesos(amount) });
    return id;
  };
  const budget = await newBudget(400_000);
  const categoryId = (await expenses.listExpenseCategories(volleyTeam))[0]!.id;
  const draft = async (amount: number, extra: { eventId?: string; budgetId?: string; id?: string } = {}, context: Context = volleyTeam) => {
    const id = extra.id ?? randomUUID();
    await expenses.saveExpense(context, { id, budgetId: extra.budgetId ?? budget, eventId: extra.eventId ?? null, categoryId, title: "Micro a Mendoza", reason: "Torneo provincial", supplier: null, amount: pesos(amount), neededOn: null });
    return id;
  };
  const move = (context: Context, id: string, action: ExpenseAction, note: string | null = null) => expenses.moveExpense(context, id, action, note);
  const approved = async (amount: number, extra = {}) => {
    const id = await draft(amount, extra);
    await move(volleyTeam, id, "submit");
    await move(board, id, "approve");
    return id;
  };
  const pay = (id: string, amount: number, key: string = randomUUID(), context: Context = t) =>
    expenses.payExpense(context, { requestId: id, amount: pesos(amount), cashAccountId: cash, occurredOn: today(), reference: null, key }, null);
  const receipt = (id: string, amount: number, context: Context = volleyTeam) =>
    expenses.addDocument(context, { kind: "receipt", requestId: id, description: "Factura del micro", amount: pesos(amount), issuedOn: today(), number: "0001-00000012" }, null);
  const figures = async () => {
    const b = await expenses.getBudget(board, budget);
    return { cash: (await treasury.getCashAccount(t, cash)).balance / 100n, available: b.available_minor / 100n, committed: b.committed_minor / 100n, executed: b.executed_minor / 100n };
  };
  return { club, volley, football, t, board, board2, director, volleyTeam, footballTeam, cash, budget, newBudget, draft, move, approved, pay, receipt, figures, categoryId };
}

describe("circuito del gasto (caso B)", () => {
  it("aprobar reserva, pagar mueve la caja, el aporte no agranda el presupuesto y rendir no mueve nada (T10 a T14)", async () => {
    const s = await setup();
    const eventId = randomUUID();
    await expenses.createEvent(s.volleyTeam, { id: eventId, name: "Viaje a Mendoza", sportId: s.volley, occursOn: "2026-12-30" });
    const id = await s.draft(280_000, { eventId });
    await s.move(s.volleyTeam, id, "submit");
    expect(await s.figures()).toEqual({ cash: 350_000n, available: 400_000n, committed: 0n, executed: 0n });
    await s.move(s.board, id, "approve");
    expect(await s.figures()).toEqual({ cash: 350_000n, available: 120_000n, committed: 280_000n, executed: 0n });
    expect(await expenses.getLiquidity(s.t)).toEqual({ cash: pesos(350_000), committed: pesos(280_000) });

    await s.pay(id, 100_000);
    expect(await s.figures()).toEqual({ cash: 250_000n, available: 120_000n, committed: 180_000n, executed: 100_000n });
    expect(await code(s.move(s.volleyTeam, id, "settle"))).toBe("expense_unpaid");
    await s.pay(id, 180_000);
    expect(await s.figures()).toEqual({ cash: 70_000n, available: 120_000n, committed: 0n, executed: 280_000n });
    // El egreso toma concepto y disciplina de la solicitud.
    const paid = await admin()`select sport_id, category_id from app.cash_entries where expense_request_id = ${id}`;
    expect(paid.every((e) => e.sport_id === s.volley && e.category_id === s.categoryId)).toBe(true);

    const [income] = await treasury.listFinancialCategories(s.t).then((all) => all.filter((c) => c.kind === "income"));
    await treasury.createEntry(s.t, { kind: "income", categoryId: income!.id, sportId: s.volley, cashAccountId: s.cash, amount: pesos(15_000), occurredOn: today(), description: "Aporte de una familia", counterpart: null, reference: null, key: randomUUID() }, null);
    expect(await s.figures()).toEqual({ cash: 85_000n, available: 120_000n, committed: 0n, executed: 280_000n });

    expect(await code(s.move(s.volleyTeam, id, "settle"))).toBe("settlement_empty");
    await s.receipt(id, 270_000);
    expect(await code(s.move(s.volleyTeam, id, "settle"))).toBe("settlement_short");
    expect(await s.move(s.volleyTeam, id, "settle", "Se perdió el ticket del peaje")).toBe("settling");
    expect(await s.move(s.t, id, "accept")).toBe("settled");
    expect(await s.figures()).toEqual({ cash: 85_000n, available: 120_000n, committed: 0n, executed: 280_000n });
    const [count] = await admin()<{ n: number }[]>`select count(*)::int as n from app.cash_movements where tenant_id = ${s.club.id}`;
    expect(count!.n).toBe(4);
    const { history } = await expenses.getExpense(s.volleyTeam, id);
    expect(history.map((h) => h.action)).toEqual(["submit", "approve", "settle", "accept"]);
  });

  it("liberar devuelve todo si no se pagó, y sólo lo pendiente si se pagó una parte", async () => {
    const s = await setup();
    const first = await s.approved(280_000);
    expect(await s.move(s.board, first, "release", "Se suspendió el viaje")).toBe("cancelled");
    expect((await s.figures()).available).toBe(400_000n);
    const second = await s.approved(280_000);
    await s.pay(second, 100_000);
    expect(await s.move(s.board, second, "release", "Salió más barato")).toBe("approved");
    expect(await s.figures()).toMatchObject({ available: 300_000n, committed: 0n, executed: 100_000n });
    expect(await code(s.pay(second, 1))).toBe("expense_overpaid");
  });

  it("revertir un pago devuelve plata a la caja y compromiso al presupuesto, salvo que ya esté en rendición", async () => {
    const s = await setup();
    const id = await s.approved(50_000);
    const paid = await s.pay(id, 50_000);
    if (!("id" in paid)) throw new Error("pidió confirmar");
    await s.receipt(id, 50_000);
    await s.move(s.volleyTeam, id, "settle");
    expect(await code(treasury.reverseEntry(s.t, paid.id, "Mal cargado"))).toBe("expense_in_settlement");
    await s.move(s.t, id, "return", "El pago está mal");
    await treasury.reverseEntry(s.t, paid.id, "Mal cargado");
    expect(await s.figures()).toEqual({ cash: 350_000n, available: 350_000n, committed: 50_000n, executed: 0n });
  });

  it("observar permite corregir y reenviar; rechazar cierra", async () => {
    const s = await setup();
    const id = await s.draft(100_000);
    await s.move(s.volleyTeam, id, "submit");
    expect(await code(s.draft(1, { id }))).toBe("invalid_transition");
    expect(await code(s.move(s.board, id, "observe"))).toBe("reason_required");
    await s.move(s.board, id, "observe", "Falta el presupuesto del proveedor");
    await s.draft(90_000, { id });
    await s.move(s.volleyTeam, id, "submit");
    await s.move(s.board, id, "reject", "No es prioridad");
    expect(await code(s.move(s.volleyTeam, id, "submit"))).toBe("invalid_transition");
    expect((await expenses.getExpense(s.board, id)).amount_minor).toBe(pesos(90_000));
  });
});

describe("simultaneidad", () => {
  it("dos aprobaciones a la vez no superan el presupuesto", async () => {
    const s = await setup();
    const ids = await Promise.all([s.draft(280_000), s.draft(280_000)]);
    for (const id of ids) await s.move(s.volleyTeam, id, "submit");
    const results = await Promise.all([code(s.move(s.board, ids[0]!, "approve")), code(s.move(s.board2, ids[1]!, "approve"))]);
    expect(results.sort()).toEqual(["budget_exceeded", "ok"]);
    expect((await s.figures()).available).toBe(120_000n);
  });

  it("dos personas aprobando el mismo gasto lo comprometen una vez", async () => {
    const s = await setup();
    const id = await s.draft(100_000);
    await s.move(s.volleyTeam, id, "submit");
    const results = await Promise.all([s.board, s.board2].map((c) => code(s.move(c, id, "approve"))));
    expect(results.sort()).toEqual(["invalid_transition", "ok"]);
    expect((await s.figures()).available).toBe(300_000n);
  });

  it("dos pagos a la vez no superan lo aprobado, y reintentar no paga de nuevo", async () => {
    const s = await setup();
    const id = await s.approved(100_000);
    const results = await Promise.all([code(s.pay(id, 60_000)), code(s.pay(id, 60_000))]);
    expect(results.sort()).toEqual(["expense_overpaid", "ok"]);
    const key = randomUUID();
    await s.pay(id, 40_000, key);
    await code(s.pay(id, 40_000, key));
    expect(await s.figures()).toMatchObject({ cash: 250_000n, committed: 0n, executed: 100_000n });
  });

  it("un recorte y una aprobación a la vez no dejan el presupuesto en negativo", async () => {
    const s = await setup();
    const id = await s.draft(300_000);
    await s.move(s.volleyTeam, id, "submit");
    const cut = expenses.adjustBudget(s.board, { id: randomUUID(), budgetId: s.budget, amount: -pesos(200_000), reason: "Menos ingresos" });
    const results = await Promise.all([code(cut), code(s.move(s.board, id, "approve"))]);
    expect(results.sort()).toEqual(["budget_exceeded", "ok"]);
    expect((await s.figures()).available).toBeGreaterThanOrEqual(0n);
  });
});

describe("quién puede qué", () => {
  it("nadie aprueba lo que pidió, salvo que el club lo permita", async () => {
    const s = await setup();
    // Alguien de la comisión que además integra la subcomisión.
    await admin()`insert into app.role_assignments (tenant_id, user_id, role_id, sport_id) values (${s.club.id}, ${s.board.userId}, ${await s.club.roleId("committee")}, ${s.volley})`;
    const id = await s.draft(10_000, {}, s.board);
    await s.move(s.board, id, "submit");
    expect(await code(s.move(s.board, id, "approve"))).toBe("self_approval");
    expect((await expenses.getExpense(s.board, id)).can.approve).toBe(false);
    await expenses.updateExpenseSettings(s.director, { secondFrom: null, allowSelf: true });
    expect(await s.move(s.board, id, "approve")).toBe("approved");
  });

  it("desde el importe configurado hacen falta dos personas distintas, y reenviar empieza de nuevo", async () => {
    const s = await setup();
    await expenses.updateExpenseSettings(s.director, { secondFrom: pesos(100_000), allowSelf: false });
    const id = await s.draft(100_000);
    await s.move(s.volleyTeam, id, "submit");
    expect(await s.move(s.board, id, "approve")).toBe("submitted");
    expect((await s.figures()).committed).toBe(0n);
    expect(await code(s.move(s.board, id, "approve"))).toBe("invalid_transition");
    await s.move(s.board2, id, "observe", "Falta detalle");
    await s.move(s.volleyTeam, id, "submit");
    expect(await s.move(s.board2, id, "approve")).toBe("submitted");
    expect(await s.move(s.board, id, "approve")).toBe("approved");
    expect(await s.approved(99_999)).toBeTruthy();
  });

  it("la subcomisión sólo ve y pide sobre su disciplina", async () => {
    const s = await setup();
    const id = await s.approved(20_000);
    const general = await s.newBudget(50_000, null);
    expect(await expenses.listBudgets(s.footballTeam)).toEqual([]);
    expect(await expenses.listExpenses(s.footballTeam)).toEqual([]);
    expect(await code(expenses.getExpense(s.footballTeam, id))).toBe("not_found");
    expect(await code(s.move(s.footballTeam, id, "settle"))).toBe("not_found");
    expect(await code(s.draft(1_000, {}, s.footballTeam))).toBe("forbidden");
    expect(await code(expenses.getBudget(s.volleyTeam, general))).toBe("not_found");
    expect(await code(s.draft(1_000, { budgetId: general }))).toBe("forbidden");
  });

  it("administración y tesorería no aprueban; la subcomisión no aprueba, no paga ni ajusta", async () => {
    const s = await setup();
    const id = await s.draft(10_000);
    await s.move(s.volleyTeam, id, "submit");
    for (const context of [s.director, s.t, s.volleyTeam]) expect(await code(s.move(context, id, "approve"))).toBe("forbidden");
    await s.move(s.board, id, "approve");
    expect(await code(s.pay(id, 1_000, randomUUID(), s.volleyTeam))).toBe("forbidden");
    expect(await code(expenses.adjustBudget(s.volleyTeam, { id: randomUUID(), budgetId: s.budget, amount: 1n, reason: "Quiero más" }))).toBe("forbidden");
    // Tampoco escribiendo directo en la tabla.
    const direct = withContext(s.volleyTeam, (tx) => tx`update app.expense_requests set status = 'settled' where id = ${id}`);
    expect(await direct.then(() => "ok", (e: { code?: string }) => e.code)).toBe("42501");
  });

  it("sin aprobar no se paga, y quien rinde no se aprueba la rendición", async () => {
    const s = await setup();
    const pending = await s.draft(10_000);
    expect(await code(s.pay(pending, 10_000))).toBe("invalid_transition");
    const id = await s.approved(10_000);
    await s.pay(id, 10_000);
    await s.receipt(id, 10_000, s.t);
    await s.move(s.t, id, "settle");
    expect(await code(s.move(s.t, id, "accept"))).toBe("self_approval");
    expect(await s.move(s.board, id, "accept")).toBe("settled");
    expect(await code(s.receipt(id, 1))).toBe("invalid_transition");
  });
});

describe("aportes para un evento", () => {
  it("cobra una vez a cada inscripto, no toca el presupuesto y no muestra deudas a la subcomisión", async () => {
    const s = await setup();
    const category = await s.club.category({ sportId: s.volley });
    const people = await Promise.all(["Ana", "Beto", "Cata"].map((name) => s.club.person(name)));
    for (const personId of people) await admin()`insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on) values (${s.club.id}, ${personId}, ${category.id}, ${s.volley}, 'active', '2026-03-01')`;
    const eventId = randomUUID();
    await expenses.createEvent(s.volleyTeam, { id: eventId, name: "Viaje a Mendoza", sportId: s.volley, occursOn: "2026-12-30" });
    const input = { eventId, categoryId: category.id, amount: pesos(15_000), dueOn: today() };
    expect(await code(expenses.requestContributions(s.volleyTeam, input, null))).toBe("forbidden");
    const first = await expenses.requestContributions(s.t, input, null);
    if (!("plan" in first)) throw new Error("no mostró el plan");
    expect(first.plan).toMatchObject({ already: 0, total: pesos(45_000) });
    const results = await Promise.all([1, 2].map(() => code(expenses.requestContributions(s.t, input, first.plan.signature))));
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(await expenses.getEvent(s.volleyTeam, eventId)).toMatchObject({ people: 3, expected: pesos(45_000), collected: 0n });
    expect((await s.figures()).available).toBe(400_000n);
    expect(await code(expenses.listContributions(s.volleyTeam, eventId))).toBe("forbidden");
    expect(await expenses.listContributions(s.t, eventId)).toHaveLength(3);
    // T14: la familia paga su aporte. Baja la deuda, sube la caja y el presupuesto queda igual.
    const before = await s.figures();
    const payment = { payerId: people[0]!, amount: pesos(15_000), method: "cash" as const, cashAccountId: s.cash, paidOn: today(), reference: null, key: randomUUID(), chargeIds: [] };
    const plan = await payments.registerPayment(s.t, payment, null);
    await payments.registerPayment(s.t, payment, "plan" in plan ? plan.plan.signature : null);
    expect(await s.figures()).toEqual({ ...before, cash: before.cash + 15_000n });
    expect(await expenses.getEvent(s.volleyTeam, eventId)).toMatchObject({ expected: pesos(45_000), collected: pesos(15_000) });
    const [paid] = (await expenses.listContributions(s.t, eventId)).filter((c) => c.person_id === people[0]);
    expect(paid!.paid_minor).toBe(paid!.net_minor);
    const hidden = await withContext(s.footballTeam, (tx) => tx`select * from app.event_contributions(${eventId})`);
    expect(hidden[0]).toMatchObject({ people: 0 });
  });
});
