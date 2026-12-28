import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type Context, withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import * as payments from "@/modules/payments/service";
import * as reconcile from "@/modules/treasury/reconcile";
import { type EntryInput, filterSchema } from "@/modules/treasury/schema";
import * as treasury from "@/modules/treasury/service";
import { admin, createClub } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
const day = (offset: number) => new Date(Date.parse(`${today()}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
const local = (date: string) => date.split("-").reverse().join("/");
const pesos = (n: number) => BigInt(n) * 100n;
const all = filterSchema.parse({});
const csv = (rows: string[][]) => new TextEncoder().encode(rows.map((r) => r.join(";")).join("\n"));

async function setup() {
  const club = await createClub();
  const [{ context: t }, { context: board }, { context: secretary }, { context: director }] =
    await Promise.all([club.member("treasurer"), club.member("board"), club.member("secretary"), club.member("admin")]);
  const accounts = await treasury.listCashBalances(t);
  const [cash, bank] = [accounts.find((a) => a.name === "Caja")!.id, accounts.find((a) => a.name === "Banco")!.id];
  const categories = await treasury.listFinancialCategories(t);
  const category = (name: string) => categories.find((c) => c.name === name)!.id;
  const entry = (kind: EntryInput["kind"], amount: number, extra: Partial<Record<string, unknown>> = {}) => ({
    kind, cashAccountId: cash, amount: pesos(amount), occurredOn: today(), description: "Movimiento de prueba", counterpart: null, reference: null, key: randomUUID(),
    ...(kind === "unidentified" ? {} : { categoryId: category(kind === "income" ? "Eventos" : "Servicios"), sportId: null }), ...extra,
  }) as EntryInput;
  const add = async (...args: Parameters<typeof entry>) => {
    const result = await treasury.createEntry(t, entry(...args), null);
    if (!("id" in result)) throw new Error("pidió confirmar");
    return result.id;
  };
  const balance = async (id = cash) => (await treasury.getCashAccount(t, id)).balance;
  const close = async (throughOn: string, counted: bigint, notes: string | null = null, accountId = cash, context: Context = t) => {
    const first = await treasury.closeAccount(context, { accountId, throughOn, counted, notes }, null);
    return { preview: "preview" in first ? first.preview : null!, run: () => treasury.closeAccount(context, { accountId, throughOn, counted, notes }, "preview" in first ? first.preview.signature : null) };
  };
  await treasury.setOpening(t, { accountId: cash, amount: pesos(350_000), occurredOn: day(-20), key: randomUUID() });
  return { club, t, board, secretary, director, cash, bank, category, entry, add, balance, close };
}

describe("cajas y movimientos", () => {
  it("saldo = inicial + ingresos - gastos, y una transferencia no es ingreso ni gasto", async () => {
    const s = await setup();
    await s.add("income", 40_000);
    await s.add("expense", 15_000);
    await treasury.createTransfer(s.t, { fromId: s.cash, toId: s.bank, amount: pesos(100_000), occurredOn: today(), reference: null, key: randomUUID() });
    expect([await s.balance(), await s.balance(s.bank)]).toEqual([pesos(275_000), pesos(100_000)]);
    const report = await treasury.getReport(s.t, { from: day(-1), to: today() }, null);
    const net = (flow: string) => report.lines.filter((l) => l.flow === flow).reduce((sum, l) => sum + l.net, 0n);
    expect([report.opening, net("income"), net("expense"), net("transfer"), report.closing]).toEqual([pesos(350_000), pesos(40_000), -pesos(15_000), 0n, pesos(375_000)]);
  });

  it("revertir deja contrapartida, una sola vez, y nada se edita ni se borra", async () => {
    const s = await setup();
    const id = await s.add("expense", 9_000);
    const results = await Promise.all([1, 2].map(() => code(treasury.reverseEntry(s.t, id, "Cargado dos veces"))));
    expect(results.sort()).toEqual(["invalid_transition", "ok"]);
    expect(await s.balance()).toBe(pesos(350_000));
    expect(await admin()`select amount_minor::text from app.cash_movements where entry_id = ${id} order by 1`).toEqual([{ amount_minor: "-900000" }, { amount_minor: "900000" }]);
    await expect(admin()`update app.cash_entries set amount_minor = 1 where id = ${id}`).rejects.toThrow("invalid_transition");
    await expect(admin()`delete from app.cash_movements where entry_id = ${id}`).rejects.toThrow("append_only");
    const transfer = { fromId: s.cash, toId: s.bank, amount: pesos(1_000), occurredOn: today(), reference: null, key: randomUUID() };
    const moved = await treasury.createTransfer(s.t, transfer);
    await treasury.reverseTransfer(s.t, "id" in moved ? moved.id : "", "Era otra caja");
    expect([await s.balance(), await s.balance(s.bank)]).toEqual([pesos(350_000), 0n]);
  });

  it("repetir el envío a la vez no duplica; con otros datos se rechaza", async () => {
    const s = await setup();
    const input = s.entry("expense", 5_000);
    const results = await Promise.all([1, 2, 3].map(() => treasury.createEntry(s.t, input, null)));
    expect(new Set(results.map((r) => "id" in r && r.id)).size).toBe(1);
    expect(await s.balance()).toBe(pesos(345_000));
    expect(await code(treasury.createEntry(s.t, { ...input, amount: 1n }, null))).toBe("payment_repeated");
  });

  it("avisa si la caja queda en negativo, exige el tipo de concepto correcto y no desactiva con saldo", async () => {
    const s = await setup();
    const big = s.entry("expense", 400_000);
    expect(await treasury.createEntry(s.t, big, null)).toEqual({ overdraft: -pesos(50_000) });
    expect(await s.balance()).toBe(pesos(350_000));
    expect(await treasury.createEntry(s.t, big, null, true)).toHaveProperty("id");
    expect(await code(treasury.createEntry(s.t, s.entry("expense", 10, { categoryId: s.category("Eventos") }), null, true))).toBe("invalid_input");
    expect(await code(treasury.setCashAccountActive(s.t, s.cash, false))).toBe("account_has_balance");
    expect(await code(treasury.setCashAccountActive(s.t, s.bank, false))).toBe("ok");
    expect(await code(treasury.createEntry(s.t, s.entry("income", 10, { cashAccountId: s.bank }), null))).toBe("cash_account_closed");
    expect(await code(treasury.setOpening(s.t, { accountId: s.cash, amount: 1n, occurredOn: today(), key: randomUUID() }))).toBe("duplicate");
  });
});

describe("cierres (T19)", () => {
  it("congela el período, asienta la diferencia y el próximo parte de lo contado", async () => {
    const s = await setup();
    await s.add("expense", 10_000, { occurredOn: day(-5) });
    await s.add("income", 3_000, { occurredOn: day(-1) });
    expect(await code(s.close(day(-3), pesos(339_000)))).toBe("difference_needs_note");
    const closing = await s.close(day(-3), pesos(339_000), "Faltan 1.000, se revisó con secretaría");
    expect(closing.preview).toMatchObject({ expected: pesos(340_000), difference: -pesos(1_000), later: 1 });
    expect(await s.balance()).toBe(pesos(343_000));
    await closing.run();
    expect(await s.balance()).toBe(pesos(342_000));
    for (const occurredOn of [day(-3), day(-10)]) expect(await code(s.add("expense", 1, { occurredOn }))).toBe("period_closed");
    expect(await code(treasury.createTransfer(s.t, { fromId: s.bank, toId: s.cash, amount: 1n, occurredOn: day(-4), reference: null, key: randomUUID() }, true))).toBe("period_closed");
    await s.add("expense", 2_000, { occurredOn: day(-2) });
    expect((await s.close(day(-1), pesos(340_000))).preview).toMatchObject({ expected: pesos(340_000), difference: 0n });
    expect(await code(s.close(day(-3), 0n, "Repetido"))).toBe("closing_order");
    // Un pago de cuotas tampoco puede entrar con fecha cerrada.
    const payerId = await s.club.person();
    const pay = { payerId, amount: 100n, method: "cash" as const, cashAccountId: s.cash, paidOn: day(-4), reference: null, key: randomUUID(), chargeIds: [] };
    const plan = await payments.registerPayment(s.t, pay, null);
    expect(await code(payments.registerPayment(s.t, pay, "plan" in plan ? plan.plan.signature : null))).toBe("period_closed");
  });

  it("reabrir es excepcional: con permiso, con motivo, desde el último y devolviendo el ajuste", async () => {
    const s = await setup();
    await (await s.close(day(-10), pesos(349_000), "Falta plata")).run();
    await (await s.close(day(-5), pesos(349_000))).run();
    const [last, first] = await treasury.listClosings(s.t, s.cash);
    expect([last!.is_last, first!.is_last]).toEqual([true, false]);
    expect(await code(treasury.reopenClosing(s.t, last!.id, "Quiero cambiarlo"))).toBe("forbidden");
    expect(await code(treasury.reopenClosing(s.director, first!.id, "Quiero cambiarlo"))).toBe("closing_order");
    await treasury.reopenClosing(s.director, last!.id, "Apareció un comprobante");
    await treasury.reopenClosing(s.director, first!.id, "Apareció un comprobante");
    expect(await s.balance()).toBe(pesos(350_000));
    await s.add("expense", 1_000, { occurredOn: day(-12) });
    expect((await s.close(day(-10), pesos(349_000))).preview.difference).toBe(0n);
  });

  it("un cierre y varios gastos a la vez: cada gasto quedó contado o rechazado, nunca perdido", async () => {
    const s = await setup();
    const { run } = await s.close(day(-1), pesos(350_000));
    const spend = () => Array.from({ length: 6 }, () => code(s.add("expense", 1_000, { occurredOn: day(-1) })));
    const results = await Promise.all([...spend(), code(run()), ...spend()]);
    const closings = await treasury.listClosings(s.t, s.cash);
    const [row] = await admin()<{ total: bigint }[]>`select sum(amount_minor)::text as total from app.cash_movements where cash_account_id = ${s.cash} and occurred_on <= ${day(-1)}`;
    if (closings.length) expect(BigInt(row!.total)).toBe(closings[0]!.counted_minor);
    else expect(["plan_changed", "difference_needs_note"]).toContain(results[6]);
    expect(BigInt(row!.total)).toBe(pesos(350_000) - pesos(1_000) * BigInt(results.filter((r, i) => i !== 6 && r === "ok").length));
  });
});

describe("cobros sin identificar", () => {
  it("asignarlo a quien pagó no vuelve a sumar en la caja; revertir lo deja otra vez sin identificar", async () => {
    const s = await setup();
    const personId = await s.club.person("Juana", "Pagadora");
    const entryId = await s.add("unidentified", 12_000, { cashAccountId: s.bank, reference: "OP-1" });
    const plan = await payments.identifyEntry(s.t, { entryId, personId, key: randomUUID() }, null);
    const signature = "plan" in plan ? plan.plan.signature : "";
    const results = await Promise.all([1, 2].map(() => code(payments.identifyEntry(s.t, { entryId, personId, key: randomUUID() }, signature))));
    expect(results.sort()).toEqual(["invalid_transition", "ok"]);
    expect(await s.balance(s.bank)).toBe(pesos(12_000));
    expect(await treasury.listUnidentified(s.t)).toHaveLength(0);
    const { rows } = await treasury.listLedger(s.t, { ...all, account: s.bank });
    expect(rows).toMatchObject([{ concept: "Cuotas y cargos", counterpart: "Pagadora, Juana", identified: true }]);
    expect(await code(treasury.reverseEntry(s.t, entryId, "No corresponde"))).toBe("entry_identified");
    const [payment] = (await payments.getAccount(s.t, personId)).payments;
    expect(payment!.credit_minor).toBe(pesos(12_000));
    await payments.reversePayment(s.t, payment!.id, "Era de otra familia");
    expect(await s.balance(s.bank)).toBe(pesos(12_000));
    expect(await treasury.listUnidentified(s.t)).toHaveLength(1);
  });

  it("un aviso de la familia se confirma contra ese cobro, y si se carga aparte avisa del posible duplicado", async () => {
    const s = await setup();
    const personId = await s.club.person();
    const entryId = await s.add("unidentified", 7_000, { cashAccountId: s.bank });
    const [notice] = await admin()<{ id: string }[]>`insert into app.payment_notices (tenant_id, person_id, amount_minor, paid_on, created_by)
      values (${s.club.id}, ${personId}, 700000, ${day(-1)}, ${s.t.userId}) returning id`;
    const separate = await payments.acceptNotice(s.t, notice!.id, s.bank, null);
    expect("plan" in separate && separate.plan.warning).toContain("sin identificar");
    const plan = await payments.acceptNotice(s.t, notice!.id, `entry:${entryId}`, null);
    expect("plan" in plan && plan.plan.warning).toBeUndefined();
    await payments.acceptNotice(s.t, notice!.id, `entry:${entryId}`, "plan" in plan ? plan.plan.signature : null);
    expect(await s.balance(s.bank)).toBe(pesos(7_000));
  });

  it("la base no acepta asignarlo por otro importe, aunque se escriba directo", async () => {
    const s = await setup();
    const personId = await s.club.person();
    const entryId = await s.add("unidentified", 7_000);
    const insert = (amount: bigint) => withContext(s.t, (tx) => tx`insert into app.payments (tenant_id, receipt_number, payer_id, amount_minor, method, cash_account_id, paid_on, idempotency_key, entry_id, created_by)
      values (${s.club.id}, 0, ${personId}, ${amount}, 'cash', ${s.cash}, ${today()}, ${randomUUID()}, ${entryId}, ${s.t.userId})`);
    expect(await code(insert(pesos(9_000)))).toBe("invalid_transition");
    expect(await code(insert(pesos(7_000)))).toBe("ok");
  });
});

describe("conciliación", () => {
  const header = ["Fecha", "Concepto", "Importe", "Referencia"];

  it("importa sin repetir renglones, concilia lo inequívoco y registra lo que faltaba", async () => {
    const s = await setup();
    await s.add("income", 20_000, { cashAccountId: s.bank, occurredOn: day(-4) });
    for (const occurredOn of [day(-3), day(-2)]) await s.add("income", 5_000, { cashAccountId: s.bank, occurredOn });
    const first = [header, [local(day(-3)), "Depósito", "20.000,00", ""], [local(day(-3)), "Transferencia", "5.000,00", ""], [local(day(-2)), "Comisión", "-350,50", "C1"],
      [local(day(-2)), "Impuesto", "-10", ""], [local(day(-2)), "Impuesto", "-10", ""]];
    expect(await reconcile.importStatement(s.t, s.bank, "a.csv", csv(first))).toEqual({ added: 5, repeated: 0, problems: [] });
    expect(await reconcile.importStatement(s.t, s.bank, "a.csv", csv(first))).toEqual({ added: 0, repeated: 5, problems: [] });
    expect(await reconcile.importStatement(s.t, s.bank, "b.csv", csv([...first, [local(day(-1)), "Transferencia de alguien", "8.000", "OP-9"]]))).toMatchObject({ added: 1, repeated: 5 });

    // Hay dos movimientos de 5.000 posibles: eso lo decide una persona.
    expect(await reconcile.matchExact(s.t, s.bank)).toBe(1);
    let view = await reconcile.getReconciliation(s.t, s.bank);
    expect(view.total).toBe(5);
    const line = (text: string) => view.pending.find((l) => l.description === text)!;
    expect(line("Transferencia").candidates).toHaveLength(2);
    await reconcile.matchLine(s.t, line("Transferencia").id, line("Transferencia").candidates[0]!.id);
    await reconcile.recordLine(s.t, { lineId: line("Comisión").id, categoryId: s.category("Gastos bancarios"), sportId: null, description: "Comisión" });
    expect(await code(reconcile.recordLine(s.t, { lineId: line("Impuesto").id, categoryId: null, sportId: null, description: "Impuesto" }))).toBe("invalid_input");
    await reconcile.recordLine(s.t, { lineId: line("Transferencia de alguien").id, categoryId: null, sportId: null, description: "Transferencia de alguien" });
    await reconcile.ignoreLine(s.t, line("Impuesto").id, "Lo devolvió el banco");
    view = await reconcile.getReconciliation(s.t, s.bank);
    expect([view.total, view.loose.length]).toEqual([1, 1]);
    expect(await s.balance(s.bank)).toBe(pesos(38_000) - 35_050n);
    expect(await treasury.listUnidentified(s.t)).toMatchObject([{ amount_minor: pesos(8_000), reference: "OP-9" }]);
    expect(await code(reconcile.removeStatement(s.t, view.statements[1]!.id))).toBe("invalid_transition");
    await reconcile.releaseLine(s.t, view.resolved.find((l) => l.ignore_reason)!.id);
    expect((await reconcile.getReconciliation(s.t, s.bank)).total).toBe(2);
  });

  it("un movimiento se concilia una sola vez y sólo por su importe", async () => {
    const s = await setup();
    await s.add("income", 100, { cashAccountId: s.bank });
    await reconcile.importStatement(s.t, s.bank, "a.csv", csv([header, [local(today()), "Uno", "100", ""], [local(today()), "Dos", "100", ""], [local(today()), "Tres", "90", ""]]));
    const { pending } = await reconcile.getReconciliation(s.t, s.bank);
    const line = (text: string) => pending.find((l) => l.description === text)!;
    const movement = line("Uno").candidates[0]!.id;
    expect((await Promise.all([line("Uno").id, line("Dos").id].map((id) => code(reconcile.matchLine(s.t, id, movement))))).sort()).toEqual(["invalid_transition", "ok"]);
    expect(await code(reconcile.matchLine(s.t, line("Tres").id, movement))).toBe("line_mismatch");
  });
});

describe("permisos y exportación (T19)", () => {
  it("la exportación coincide con los movimientos y respeta los filtros", async () => {
    const s = await setup();
    await s.add("income", 40_000);
    await s.add("expense", 1_500, { description: "=HYPERLINK(\"mal\")" });
    await s.add("expense", 500, { occurredOn: day(-9) });
    const sum = (rows: { amount_minor: bigint }[]) => rows.reduce((total, r) => total + r.amount_minor, 0n);
    expect(sum(await treasury.exportLedger(s.board, all))).toBe(await s.balance());
    const filter = filterSchema.parse({ from: day(-1), concept: s.category("Servicios"), account: "cualquier cosa" });
    const rows = await treasury.exportLedger(s.t, filter);
    expect([rows.length, sum(rows)]).toEqual([1, -pesos(1_500)]);
    expect(await treasury.listLedger(s.t, filter)).toMatchObject({ total: 1, outgoing: pesos(1_500), incoming: 0n });
  });

  it("comisión ve pero no opera; secretaría no ve; el importe suma aunque no se vea a la persona", async () => {
    const s = await setup();
    const input = s.entry("expense", 1);
    for (const context of [s.board, s.secretary]) {
      expect(await code(treasury.createEntry(context, input, null))).toBe("forbidden");
      expect(await code(treasury.closeAccount(context, { accountId: s.cash, throughOn: day(-1), counted: 0n, notes: "No" }, null))).toBe("forbidden");
      expect(await code(withContext(context, (tx) => tx`insert into app.cash_entries (tenant_id, kind, cash_account_id, amount_minor, occurred_on, description, idempotency_key, created_by)
        values (${s.club.id}, 'opening', ${s.bank}, 100, ${today()}, 'Directo', ${randomUUID()}, ${context.userId})`))).toBe("forbidden");
    }
    const reads = [treasury.listLedger(s.secretary, all), treasury.exportLedger(s.secretary, all), treasury.getReport(s.secretary, { from: day(-1), to: today() }, null),
      reconcile.getReconciliation(s.secretary, s.bank)].map(code);
    expect(new Set(await Promise.all(reads))).toEqual(new Set(["forbidden"]));
    // Nadie escribe movimientos a mano.
    expect(await code(withContext(s.t, (tx) => tx`insert into app.cash_movements (tenant_id, cash_account_id, kind, amount_minor, occurred_on) values (${s.club.id}, ${s.cash}, 'entry', 1, ${today()})`))).toBe("forbidden");
    await admin()`delete from app.role_permissions where tenant_id = ${s.club.id} and permission_key in ('charges.read', 'people.read') and role_id = ${await s.club.roleId("board")}`;
    const payerId = await s.club.person();
    const pay = { payerId, amount: 100n, method: "cash" as const, cashAccountId: s.cash, paidOn: today(), reference: null, key: randomUUID(), chargeIds: [] };
    const plan = await payments.registerPayment(s.t, pay, null);
    await payments.registerPayment(s.t, pay, "plan" in plan ? plan.plan.signature : null);
    const { rows } = await treasury.listLedger(s.board, { ...all, concept: "payments" });
    expect(rows).toMatchObject([{ amount_minor: 100n, counterpart: null }]);
  });
});
