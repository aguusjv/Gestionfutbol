import { describe, expect, it } from "vitest";
import { formatMoney, moneyInput, parseMoney, percent } from "@/lib/money";
import { addMonths, formatPeriod, periodOptions } from "@/lib/period";
import { bestDiscount, percentOf } from "@/modules/billing/price";
import { benefitSchema } from "@/modules/billing/schema";
import { allocate } from "@/modules/payments/allocate";

const spaces = (s: string) => s.replace(/\s/g, " ");

describe("importes", () => {
  it("lee el formato argentino y rechaza lo ambiguo", () => {
    expect(parseMoney("10.000")).toBe(1_000_000n);
    expect(parseMoney("$ 10000,5")).toBe(1_000_050n);
    expect(parseMoney("1.234.567,89")).toBe(123_456_789n);
    for (const bad of ["10.50", "10,000", "-5", "", "1e3", "1.00", "12,345"]) expect(parseMoney(bad), bad).toBeUndefined();
  });

  it("muestra sin perder centavos ni precisión", () => {
    expect(spaces(formatMoney(2_880_000n))).toBe("$ 28.800");
    expect(spaces(formatMoney(5n))).toBe("$ 0,05");
    expect(spaces(formatMoney(-1_000_050n))).toBe("-$ 10.000,50");
    expect(spaces(formatMoney(900_719_925_474_099_301n))).toBe("$ 9.007.199.254.740.993,01");
    expect(parseMoney(moneyInput(1_000_005n))).toBe(1_000_005n);
  });

  it("lee porcentajes", () => {
    expect(percent.parse("12,5%")).toBe(1250);
    expect(percent.safeParse("101").success).toBe(false);
  });
});

describe("descuentos", () => {
  it("Acosta: 10 % sobre 12.000, 9.000 y 11.000 son 3.200", () => {
    expect([1_200_000n, 900_000n, 1_100_000n].reduce((sum, g) => sum + percentOf(g, 1000), 0n)).toBe(320_000n);
  });
  it("redondea al centavo, vale el mayor y nunca supera la cuota", () => {
    expect(percentOf(5n, 1000)).toBe(1n);
    expect(percentOf(4n, 1000)).toBe(0n);
    const best = bestDiscount(10_000n, [{ label: "Hermanos", percentBp: 1000 }, { label: "Beca", amountMinor: 50_000n }]);
    expect(best).toMatchObject({ label: "Beca", minor: 10_000n });
    expect(bestDiscount(10_000n, [])).toBeNull();
  });
  it("una beca es porcentaje o importe, según cómo se escriba", () => {
    const base = { personId: crypto.randomUUID(), scope: "all", validFrom: "2026-12-01", reason: "Beca deportiva" };
    expect(benefitSchema.parse({ ...base, value: "50%" })).toMatchObject({ percentBp: 5000, amount: null });
    expect(benefitSchema.parse({ ...base, value: "5.000" })).toMatchObject({ percentBp: null, amount: 500_000n });
    for (const value of ["0%", "110%", "0", "mucho"]) expect(benefitSchema.safeParse({ ...base, value }).success, value).toBe(false);
  });
});

it("reparte del vencimiento más antiguo al más nuevo y deja el resto a favor", () => {
  const charges = [{ id: "b", balance: 500n, due_on: "2026-12-10" }, { id: "a", balance: 300n, due_on: "2026-11-10" }];
  expect(allocate(400n, charges)).toEqual({ allocations: [{ chargeId: "a", amount: 300n }, { chargeId: "b", amount: 100n }], credit: 0n });
  expect(allocate(1000n, charges).credit).toBe(200n);
});

it("los meses cruzan el año", () => {
  expect(addMonths("2026-12-01", 1)).toBe("2027-01-01");
  expect(addMonths("2027-01-01", -1)).toBe("2026-12-01");
  expect(formatPeriod("2026-12-01")).toBe("diciembre 2026");
  expect(periodOptions("2026-12-28", -1, 1).map((o) => o.value)).toEqual(["2026-11-01", "2026-12-01", "2027-01-01"]);
});
