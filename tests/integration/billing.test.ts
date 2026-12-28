import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import { addMonths, periodOf } from "@/lib/period";
import * as billing from "@/modules/billing/service";
import * as gate from "@/modules/gate/service";
import * as members from "@/modules/members/service";
import * as payments from "@/modules/payments/service";
import type { PaymentInput } from "@/modules/payments/schema";
import * as sports from "@/modules/sports/service";
import * as treasury from "@/modules/treasury/service";
import { admin, createClub } from "./fixtures";

const code = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code ?? String(e));
/** Mes pasado: su vencimiento ya pasó, cualquiera sea el día en que corre la prueba. */
const PERIOD = addMonths(periodOf(today()), -1);
const pesos = (n: number) => BigInt(n) * 100n;

/** Familia Acosta: cuota social familiar 12.000, fútbol 9.000, vóley 11.000 y 10 % por hermanos. */
async function acosta() {
  const club = await createClub();
  const [{ context: secretary }, { context: treasurer }, tutor] = await Promise.all([club.member("secretary"), club.member("treasurer"), club.member()]);
  const [carolina, mateo, lucia] = [await club.person("Carolina", "Acosta"), await club.person("Mateo", "Acosta"), await club.person("Lucía", "Acosta")];
  await admin()`insert into app.person_user_links (tenant_id, person_id, user_id) values (${club.id}, ${carolina}, ${tutor.id})`;
  for (const child of [mateo, lucia]) {
    await admin()`insert into app.guardianships (tenant_id, guardian_id, dependent_id, relationship, starts_on, verified_at, verified_by)
      values (${club.id}, ${carolina}, ${child}, 'madre', '2020-01-01', now(), ${secretary.userId})`;
  }
  const typeId = await club.typeId("membership_types", "Activo");
  const start = addMonths(PERIOD, -2);
  for (const personId of [carolina, mateo, lucia]) await members.createMembership(secretary, { personId, typeId, startsOn: start, memberNumber: null });
  const familyId = await members.createFamily(secretary, { name: "Familia Acosta", personId: carolina });
  for (const child of [mateo, lucia]) await members.addFamilyMember(secretary, familyId, child);
  const [football, volley] = [await club.category(), await club.category()];
  await sports.enroll(secretary, { personId: mateo, categoryId: football.id, startsOn: start, exceptionReason: null });
  await sports.enroll(secretary, { personId: lucia, categoryId: volley.id, startsOn: start, exceptionReason: null });
  await billing.updateBillingSettings(treasurer, { dueDay: 10, siblingPercent: 1000, siblingMin: 2, siblingScope: "all" });
  const social = await billing.createFee(treasurer, { name: "Cuota social familiar", target: { kind: "membership", id: typeId }, amount: pesos(12_000), validFrom: start, perFamily: true });
  await billing.createFee(treasurer, { name: "Fútbol", target: { kind: "sport", id: football.sportId }, amount: pesos(9_000), validFrom: start, perFamily: false });
  await billing.createFee(treasurer, { name: "Vóley", target: { kind: "category", id: volley.id }, amount: pesos(11_000), validFrom: start, perFamily: false });
  const [cash] = await payments.listCashAccounts(treasurer);
  const generate = async (period = PERIOD) => billing.generateRun(treasurer, period, (await billing.previewRun(treasurer, period)).signature);
  const pay = async (amount: bigint, extra: Partial<PaymentInput> = {}) => {
    const input: PaymentInput = { payerId: carolina, amount, method: "cash", cashAccountId: cash!.id, paidOn: today(), reference: null, key: randomUUID(), chargeIds: [], ...extra };
    const plan = await payments.registerPayment(treasurer, input, null);
    return { input, plan, run: () => payments.registerPayment(treasurer, input, "plan" in plan ? plan.plan.signature : null) };
  };
  const cashTotal = async () => (await treasury.listCashBalances(treasurer)).reduce((sum, c) => sum + c.balance, 0n);
  return { club, secretary, treasurer, tutor, carolina, mateo, lucia, familyId, typeId, social, football, volley, cash: cash!, generate, pay, cashTotal };
}

describe("T04 y T05 · generación de cuotas", () => {
  it("la familia Acosta debe 28.800, con desglose y regla guardados", async () => {
    const s = await acosta();
    const plan = await billing.previewRun(s.treasurer, PERIOD);
    expect([plan.gross, plan.discount, plan.net]).toEqual([pesos(32_000), pesos(3_200), pesos(28_800)]);
    expect((await payments.getAccount(s.treasurer, s.mateo)).charges).toHaveLength(0);
    await billing.generateRun(s.treasurer, PERIOD, plan.signature);
    for (const person of [s.carolina, s.mateo, s.lucia]) {
      const account = await payments.getAccount(s.treasurer, person);
      expect(account.balance).toBe(pesos(28_800));
      expect(account.charges.map((c) => c.net_minor).sort()).toEqual([pesos(10_800), pesos(8_100), pesos(9_900)].sort());
      expect(account.charges.every((c) => c.rule.discount === "Descuento por hermanos")).toBe(true);
    }
  });

  it("repetir la generación no duplica, tampoco a la vez ni con una tarifa más específica", async () => {
    const s = await acosta();
    const { signature } = await billing.previewRun(s.treasurer, PERIOD);
    const results = await Promise.all(Array.from({ length: 4 }, () => code(billing.generateRun(s.treasurer, PERIOD, signature))));
    expect(results.sort()).toEqual(["ok", "plan_changed", "plan_changed", "plan_changed"]);
    await billing.createFee(s.treasurer, { name: "Fútbol sub-13", target: { kind: "category", id: s.football.id }, amount: pesos(20_000), validFrom: addMonths(PERIOD, -1), perFamily: false });
    const again = await billing.previewRun(s.treasurer, PERIOD);
    expect(again.lines).toHaveLength(0);
    expect(again.existing).toBe(5);
    expect((await payments.getAccount(s.treasurer, s.mateo)).charges).toHaveLength(3);
  });

  it("la base rechaza una segunda cuota del mismo origen y mes aunque se escriba directo", async () => {
    const s = await acosta();
    await s.generate();
    const copy = () => admin()`insert into app.charges (tenant_id, person_id, kind, description, source_id, period, gross_minor, due_on, created_by)
      select tenant_id, person_id, kind, description, source_id, period, gross_minor, due_on, created_by from app.charges
      where tenant_id = ${s.club.id} and person_id = ${s.mateo}`;
    await expect(copy()).rejects.toMatchObject({ code: "23505", constraint_name: "charges_recurring_key" });
  });

  it("una tarifa nueva rige desde su mes y no toca lo generado", async () => {
    const s = await acosta();
    await s.generate();
    await billing.setFeeAmount(s.treasurer, s.social, pesos(15_000), addMonths(PERIOD, 1));
    expect((await payments.getAccount(s.treasurer, s.carolina)).charges.find((c) => c.kind === "membership")!.gross_minor).toBe(pesos(12_000));
    const next = await billing.previewRun(s.treasurer, addMonths(PERIOD, 1));
    expect(next.lines.find((l) => l.kind === "membership")!.gross).toBe(pesos(15_000));
  });

  it("quien se suma al grupo después no paga otra cuota familiar; suspendidos y bajas no se cobran", async () => {
    const s = await acosta();
    await s.generate();
    const baby = await s.club.person("Beto", "Acosta");
    await members.createMembership(s.secretary, { personId: baby, typeId: s.typeId, startsOn: PERIOD, memberNumber: null });
    await members.addFamilyMember(s.secretary, s.familyId, baby);
    expect((await billing.previewRun(s.treasurer, PERIOD)).lines).toHaveLength(0);
    const [enrollment] = await sports.listEnrollments(s.secretary, s.mateo);
    await sports.setEnrollmentStatus(s.secretary, enrollment!.id, "suspended", "Lesión");
    const next = await billing.previewRun(s.treasurer, addMonths(PERIOD, 1));
    // Con un solo inscripto activo tampoco corresponde el descuento por hermanos.
    expect(next.lines.map((l) => [l.kind, l.discount])).toEqual([["membership", 0n], ["enrollment", 0n]]);
  });

  it("avisa lo que no tiene tarifa y no lo cobra", async () => {
    const s = await acosta();
    const other = await s.club.category();
    const personId = await s.club.person("Sin", "Tarifa");
    await sports.enroll(s.secretary, { personId, categoryId: other.id, startsOn: PERIOD, exceptionReason: null });
    const plan = await billing.previewRun(s.treasurer, PERIOD);
    expect(plan.missing).toHaveLength(1);
    expect(plan.lines.some((l) => l.personId === personId)).toBe(false);
  });

  it("una beca no se suma al descuento: vale el mayor y sólo en su vigencia", async () => {
    const s = await acosta();
    await billing.createBenefit(s.treasurer, { personId: s.mateo, familyId: null, scope: "sports", percentBp: 5000, amount: null, validFrom: PERIOD, validTo: PERIOD, reason: "Beca deportiva" });
    const line = async (period: string) => (await billing.previewRun(s.treasurer, period)).lines.find((l) => l.personId === s.mateo)!;
    expect(await line(PERIOD)).toMatchObject({ discount: pesos(4_500), discountLabel: "Beca: Beca deportiva" });
    expect((await line(addMonths(PERIOD, 1))).discount).toBe(pesos(900));
  });

  it("no genera si cambió algo desde la vista previa, ni meses lejanos", async () => {
    const s = await acosta();
    const { signature } = await billing.previewRun(s.treasurer, PERIOD);
    await billing.setFeeAmount(s.treasurer, s.social, pesos(13_000), PERIOD);
    expect(await code(billing.generateRun(s.treasurer, PERIOD, signature))).toBe("plan_changed");
    expect(await code(billing.previewRun(s.treasurer, addMonths(PERIOD, 24)))).toBe("invalid_input");
  });

  it("genera para 3.000 socios en pocos segundos", async () => {
    const s = await acosta();
    await admin()`with p as (insert into app.people (tenant_id, first_name, last_name) select ${s.club.id}, 'Socio', 'N' || g from generate_series(1, 3000) g returning id)
      insert into app.memberships (tenant_id, person_id, membership_type_id, member_number, status, starts_on)
      select ${s.club.id}, id, ${s.typeId}, 10000 + row_number() over (), 'active', ${PERIOD} from p`;
    const started = Date.now();
    expect((await s.generate()).charges).toBe(3003);
    expect(Date.now() - started).toBeLessThan(6000);
  });
});

describe("T06 y T07 · pagos", () => {
  it("10.000 y luego 18.800: saldo 18.800 y después cero; caja +28.800 una sola vez", async () => {
    const s = await acosta();
    await s.generate();
    const first = await s.pay(pesos(10_000));
    expect("plan" in first.plan && first.plan.plan.credit).toBe(0n);
    expect(await s.cashTotal()).toBe(0n);
    await first.run();
    expect((await payments.getAccount(s.treasurer, s.lucia)).balance).toBe(pesos(18_800));
    expect(await s.cashTotal()).toBe(pesos(10_000));
    await (await s.pay(pesos(18_800))).run();
    const account = await payments.getAccount(s.treasurer, s.lucia);
    expect([account.balance, account.credit]).toEqual([0n, 0n]);
    expect(await s.cashTotal()).toBe(pesos(28_800));
  });

  it("el mismo envío repetido a la vez asienta un solo pago; con otro importe se rechaza", async () => {
    const s = await acosta();
    await s.generate();
    const { input, run } = await s.pay(pesos(10_000));
    const results = await Promise.all([run(), run(), run()]);
    expect(new Set(results.map((r) => "receipt" in r && r.receipt)).size).toBe(1);
    expect(await s.cashTotal()).toBe(pesos(10_000));
    expect(await code(payments.registerPayment(s.treasurer, { ...input, amount: pesos(1) }, null))).toBe("payment_repeated");
  });

  it("dos pagos simultáneos por el total: uno cancela, el otro tiene que revisarse", async () => {
    const s = await acosta();
    await s.generate();
    const [a, b] = [await s.pay(pesos(28_800)), await s.pay(pesos(28_800))];
    const results = await Promise.all([a.run(), b.run()]);
    expect(results.filter((r) => "receipt" in r)).toHaveLength(1);
    expect(results.find((r) => "plan" in r)).toMatchObject({ plan: { credit: pesos(28_800) } });
    expect((await payments.getAccount(s.treasurer, s.carolina)).balance).toBe(0n);
  });

  it("la base rechaza sobreimputar aunque se escriba directo, también en paralelo", async () => {
    const s = await acosta();
    await s.generate();
    const [charge] = (await payments.getAccount(s.treasurer, s.carolina)).charges;
    const ids = await Promise.all([1, 2].map(async () => {
      const [row] = await admin()<{ id: string }[]>`insert into app.payments (tenant_id, receipt_number, payer_id, amount_minor, method, cash_account_id, paid_on, idempotency_key, created_by)
        values (${s.club.id}, 0, ${s.carolina}, 5000000, 'cash', ${s.cash.id}, ${today()}, ${randomUUID()}, ${s.treasurer.userId}) returning id`;
      return row!.id;
    }));
    const allocate = (paymentId: string, amount: bigint) => withContext(s.treasurer, (tx) => tx`insert into app.payment_allocations
      (tenant_id, payment_id, charge_id, amount_minor, created_by) values (${s.club.id}, ${paymentId}, ${charge!.id}, ${amount}, ${s.treasurer.userId})`);
    const results = await Promise.all(ids.map((id) => code(allocate(id, charge!.net_minor))));
    expect(results.sort()).toEqual(["ok", "over_allocated"]);
    expect(await code(allocate(ids[0]!, 0n))).toBe("invalid_input");
    expect(await code(allocate(ids[0]!, -5n))).toBe("invalid_input");
  });

  it("revertir deja contrapartida exacta, devuelve la deuda y no se repite", async () => {
    const s = await acosta();
    await s.generate();
    const result = await (await s.pay(pesos(28_800))).run();
    const id = "paymentId" in result ? result.paymentId : "";
    const results = await Promise.all([1, 2].map(() => code(payments.reversePayment(s.treasurer, id, "Se cargó dos veces"))));
    expect(results.sort()).toEqual(["invalid_transition", "ok"]);
    expect(await s.cashTotal()).toBe(0n);
    expect((await payments.getAccount(s.treasurer, s.mateo)).balance).toBe(pesos(28_800));
    const movements = await admin()`select kind, amount_minor::text from app.cash_movements where payment_id = ${id} order by kind`;
    expect(movements.map((m) => m.amount_minor)).toEqual(["2880000", "-2880000"]);
    expect((await payments.getReceipt(s.treasurer, id))).toMatchObject({ reversed: true, credit: 0n });
    await expect(admin()`update app.payments set amount_minor = 1 where id = ${id}`).rejects.toThrow("invalid_transition");
    await expect(admin()`delete from app.cash_movements where payment_id = ${id}`).rejects.toThrow("append_only");
  });

  it("lo que sobra queda a favor y anular un cargo pagado también; después se aplica sin mover caja", async () => {
    const s = await acosta();
    await s.generate();
    await (await s.pay(pesos(30_000))).run();
    expect((await payments.getAccount(s.treasurer, s.mateo)).credit).toBe(pesos(1_200));
    const charge = (await payments.getAccount(s.treasurer, s.mateo)).charges.find((c) => c.person_id === s.mateo)!;
    await billing.voidCharge(s.treasurer, charge.id, "No asistió ese mes");
    expect(await payments.getAccount(s.treasurer, s.mateo)).toMatchObject({ balance: 0n, credit: pesos(9_300) });
    const key = randomUUID();
    const manual = { personId: s.lucia, description: "Camiseta", amount: pesos(10_000), dueOn: today(), key };
    await Promise.all([billing.createCharge(s.treasurer, manual), billing.createCharge(s.treasurer, manual)]);
    await payments.applyCredit(s.treasurer, s.mateo);
    expect(await payments.getAccount(s.treasurer, s.mateo)).toMatchObject({ balance: pesos(700), credit: 0n });
    expect(await s.cashTotal()).toBe(pesos(30_000));
    expect(await code(payments.applyCredit(s.treasurer, s.mateo))).toBe("invalid_transition");
  });

  it("los recibos se numeran sin huecos ni repetidos", async () => {
    const s = await acosta();
    const pending = await Promise.all(Array.from({ length: 6 }, () => s.pay(pesos(100))));
    await Promise.all(pending.map((p) => p.run()));
    const numbers = (await payments.listPayments(s.treasurer)).rows.map((p) => p.receipt_number);
    expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("T09 · permisos y portal", () => {
  it("la tutora ve la misma cuenta; otra familia, nada", async () => {
    const s = await acosta();
    await s.generate();
    const result = await (await s.pay(pesos(10_000))).run();
    const mine = await payments.getPortalAccount(s.tutor.context);
    expect([mine.balance, mine.charges.length, mine.payments.length]).toEqual([pesos(18_800), 3, 1]);
    const id = "paymentId" in result ? result.paymentId : "";
    expect((await payments.getReceipt(s.tutor.context, id)).lines.length).toBeGreaterThan(0);
    const other = await s.club.family();
    const theirs = await payments.getPortalAccount(other.tutor.context);
    expect([theirs.balance, theirs.charges.length, theirs.payments.length]).toEqual([0n, 0, 0]);
    expect(await code(payments.getReceipt(other.tutor.context, id))).toBe("not_found");
    await admin()`update app.guardianships set revoked_at = now(), revoked_by = ${s.secretary.userId}, revoke_reason = 'Cambio' where dependent_id = ${s.mateo}`;
    expect((await payments.getPortalAccount(s.tutor.context)).charges.some((c) => c.person_id === s.mateo)).toBe(false);
  });

  it("secretaría ve pero no cobra; el entrenador no ve nada; la tutora no opera", async () => {
    const s = await acosta();
    await s.generate();
    expect((await payments.getAccount(s.secretary, s.mateo)).balance).toBe(pesos(28_800));
    const { input } = await s.pay(pesos(100));
    const coach = await s.club.member("coach", { sportId: s.football.sportId });
    const [charge] = (await payments.getAccount(s.treasurer, s.mateo)).charges;
    for (const context of [s.secretary, coach.context, s.tutor.context]) {
      expect(await code(payments.registerPayment(context, input, null))).toBe("forbidden");
      expect(await code(billing.voidCharge(context, charge!.id, "No corresponde"))).toBe("forbidden");
      expect(await code(billing.previewRun(context, PERIOD))).toBe("forbidden");
    }
    expect(await code(payments.getAccount(coach.context, s.mateo))).toBe("forbidden");
    expect(await code(treasury.listCashBalances(s.secretary))).toBe("forbidden");
    // Tampoco escribiendo directo en la base.
    expect(await code(withContext(s.secretary, (tx) => tx`insert into app.payments (tenant_id, receipt_number, payer_id, amount_minor, method, cash_account_id, paid_on, idempotency_key, created_by)
      values (${s.club.id}, 0, ${s.carolina}, 100, 'cash', ${s.cash.id}, ${today()}, ${randomUUID()}, ${s.secretary.userId})`))).toBe("forbidden");
  });

  it("una transferencia informada no acredita hasta confirmarla, y una sola vez", async () => {
    const s = await acosta();
    await s.generate();
    const notice = { personId: s.carolina, amount: pesos(10_000), paidOn: today(), reference: "Op. 123" };
    const id = await payments.createNotice(s.tutor.context, notice, null);
    expect((await payments.getPortalAccount(s.tutor.context)).balance).toBe(pesos(28_800));
    expect(await code(payments.acceptNotice(s.tutor.context, id, s.cash.id, null))).toBe("forbidden");
    const plan = await payments.acceptNotice(s.treasurer, id, s.cash.id, null);
    const signature = "plan" in plan ? plan.plan.signature : "";
    const results = await Promise.all([1, 2].map(() => code(payments.acceptNotice(s.treasurer, id, s.cash.id, signature))));
    expect(results.sort()).toEqual(["invalid_transition", "ok"]);
    expect((await payments.getPortalAccount(s.tutor.context)).balance).toBe(pesos(18_800));
    expect(await s.cashTotal()).toBe(pesos(10_000));
    const other = await s.club.family();
    expect(await code(payments.createNotice(other.tutor.context, notice, null))).toBe("forbidden");
    const second = await payments.createNotice(s.tutor.context, notice, null);
    await payments.rejectNotice(s.treasurer, second, "No figura en el banco");
    expect((await payments.getPortalAccount(s.tutor.context)).notices[0]).toMatchObject({ status: "rejected", reject_reason: "No figura en el banco" });
  });
});

describe("T08 · portería", () => {
  it("cambia con el pago, sin mostrar importes, y registra el ingreso", async () => {
    const s = await acosta();
    await s.generate();
    const { context: keeper } = await s.club.member("gatekeeper");
    const token = (await gate.getCredential(s.tutor.context, s.mateo))!;
    expect(token).toMatch(/^[0-9a-f]{40}$/);
    const before = await gate.checkGate(keeper, { token });
    expect(before).toMatchObject({ first_name: "Mateo", result: "denied", reason: "account" });
    expect(Object.keys(before).sort()).toEqual(["birth_year", "first_name", "last_name", "member_number", "person_id", "reason", "result"]);
    expect(await code(gate.registerAccess(keeper, s.mateo, "qr", true))).toBe("gate_denied");
    await gate.registerAccess(keeper, s.mateo, "qr", false);
    await (await s.pay(pesos(28_800))).run();
    expect(await gate.checkGate(keeper, { token })).toMatchObject({ result: "allowed", reason: "ok" });
    await Promise.all([gate.registerAccess(keeper, s.mateo, "qr", true), gate.registerAccess(keeper, s.mateo, "qr", true)]);
    expect((await gate.listGateLog(keeper)).map((e) => [e.result, e.entered])).toEqual([["allowed", true], ["denied", false]]);
  });

  it("la excepción habilita sólo con permiso, con motivo y mientras dura", async () => {
    const s = await acosta();
    await s.generate();
    const { context: keeper } = await s.club.member("gatekeeper");
    const exception = { personId: s.lucia, validUntil: today(), reason: "Paga el lunes" };
    expect(await code(gate.createException(keeper, exception))).toBe("forbidden");
    await gate.createException(s.secretary, exception);
    expect(await gate.checkGate(keeper, { personId: s.lucia })).toMatchObject({ result: "allowed", reason: "exception" });
    await gate.revokeException(s.secretary, (await gate.listExceptions(s.secretary, s.lucia))[0]!.id);
    expect(await gate.checkGate(keeper, { personId: s.lucia })).toMatchObject({ result: "denied" });
  });

  it("respeta la política: tolerancia, documentación y sin control de deuda", async () => {
    const s = await acosta();
    await s.generate();
    const { context: administrator } = await s.club.member("admin");
    const base = { requireActive: true, blockOnDebt: true, graceDays: 0, maxDebt: 0n, documentTypeId: null };
    const result = async (policy: Partial<Parameters<typeof gate.updatePolicy>[1]>) => {
      await gate.updatePolicy(administrator, { ...base, ...policy });
      const { result, reason } = await gate.checkGate(administrator, { personId: s.mateo });
      return `${result}:${reason}`;
    };
    expect(await result({ maxDebt: pesos(28_799) })).toBe("denied:account");
    expect(await result({ maxDebt: pesos(28_800) })).toBe("allowed:ok");
    expect(await result({ graceDays: 60 })).toBe("allowed:ok");
    expect(await result({ blockOnDebt: false, documentTypeId: await s.club.typeId("document_types", "Apto médico") })).toBe("review:document");
    const stranger = await s.club.person("Sin", "Membresía");
    expect(await gate.checkGate(administrator, { personId: stranger })).toMatchObject({ result: "denied", reason: "no_membership" });
  });

  it("un carnet anulado o de otro club no sirve; la búsqueda no muestra el documento", async () => {
    const [s, other] = await Promise.all([acosta(), createClub()]);
    const { context: keeper } = await s.club.member("gatekeeper");
    const token = (await gate.getCredential(s.secretary, s.mateo))!;
    const { context: foreign } = await other.member("gatekeeper");
    expect(await code(gate.checkGate(foreign, { token }))).toBe("credential_invalid");
    expect(await code(gate.checkGate(foreign, { personId: s.mateo }))).toBe("not_found");
    await gate.renewCredential(s.secretary, s.mateo);
    expect(await code(gate.checkGate(keeper, { token }))).toBe("credential_invalid");
    expect(await gate.getCredential(s.secretary, s.mateo)).not.toBe(token);
    expect(await code(gate.getCredential(keeper, s.mateo))).toBe("not_found");
    await admin()`update app.people set document_type = 'DNI', document_number = '53111222' where id = ${s.mateo}`;
    expect(await gate.searchGate(keeper, "mateo aco")).toMatchObject([{ first_name: "Mateo", document_tail: "222" }]);
    expect(await gate.searchGate(keeper, "%%%")).toHaveLength(0);
    expect(await code(gate.searchGate(s.tutor.context, "mateo"))).toBe("forbidden");
  });
});
