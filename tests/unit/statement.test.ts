import { describe, expect, it } from "vitest";
import { parseBankAmount, readStatement } from "@/modules/treasury/statement";

describe("extracto bancario", () => {
  it("lee los formatos de importe habituales y rechaza lo ambiguo", () => {
    const cases: [string, bigint | undefined][] = [
      ["1.234,56", 123456n], ["-1.234,56", -123456n], ["1,234.56", 123456n], ["1234.5", 123450n], ["-1234.50", -123450n], ["$ 10.000", 1_000_000n],
      ["(500)", -50_000n], ["500-", -50_000n], ["1.234.567,8", 123456780n], ["1.234", 123400n], ["", 0n], ["0,00", 0n],
      ["1.234.56", undefined], ["12,34,56", undefined], ["abc", undefined], ["1.23,456", undefined],
    ];
    for (const [text, expected] of cases) expect(parseBankAmount(text), text).toBe(expected);
  });

  it("saltea el encabezado del banco, une débito y crédito e informa lo que no entiende", () => {
    const { lines, problems } = readStatement([
      ["Banco Ficticio", ""], ["Cuenta", "123"], ["Fecha", "Descripción", "Nro. Comprobante", "Débito", "Crédito", "Saldo"],
      ["01/12/2026", "Transferencia recibida", "A1", "", "10.000,00", "10.000,00"], ["02/12/26 10:30", "Luz", "", "-4.000,50", "", "5.999,50"],
      ["mal", "Raro", "", "1", "", ""], ["03/12/2026", "Sin importe", "", "", "", ""], ["", "Saldo final", "", "", "", "5.999,50"],
    ]);
    expect(lines).toEqual([
      { row: 4, occurredOn: "2026-12-01", description: "Transferencia recibida", reference: "A1", amount: 1_000_000n },
      { row: 5, occurredOn: "2026-12-02", description: "Luz", reference: null, amount: -400_050n },
    ]);
    expect(problems).toEqual([6, 7]);
    expect(() => readStatement([["Nombre", "Edad"], ["Ana", "3"]])).toThrow("No encontramos los títulos");
  });
});
