import { z } from "zod";

/** Dinero en centavos, siempre bigint. Nunca pasa por un número con decimales. */
const whole = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });

export function formatMoney(minor: bigint) {
  const digits = String(minor < 0n ? -minor : minor).padStart(3, "0");
  const decimal = `${minor < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}` as `${number}`;
  return (minor % 100n === 0n ? whole : cents).format(decimal);
}

/** "10.000", "10000" o "10.000,50" a centavos. Undefined si no es claro: "10.50" se rechaza. */
export function parseMoney(value: string) {
  const text = value.trim().replace(/^\$\s*/, "");
  const match = /^(\d{1,3}(?:\.\d{3})+|\d{1,12})(?:,(\d{1,2}))?$/.exec(text);
  if (!match) return undefined;
  return BigInt(match[1]!.replaceAll(".", "")) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

/** Para volver a mostrar un importe en un campo de texto. */
export const moneyInput = (minor: bigint) => {
  const rest = minor % 100n;
  return `${minor / 100n}${rest ? `,${String(rest).padStart(2, "0")}` : ""}`;
};

export const MAX_MINOR = 100_000_000_000n;
const amountOf = (min: bigint, message: string) => z.string({ error: message }).transform((value, ctx) => {
  const minor = parseMoney(value);
  if (minor === undefined || minor < min || minor > MAX_MINOR) {
    ctx.addIssue({ code: "custom", message: minor === undefined ? "Escribilo como 10.000 o 10.000,50." : message });
    return z.NEVER;
  }
  return minor;
});
export const money = amountOf(1n, "Ingresá un importe mayor que cero.");
export const moneyOrZero = amountOf(0n, "Ingresá un importe.");

/** "10" o "12,5" a puntos básicos. */
export const percent = z.string({ error: "Ingresá un porcentaje." }).transform((value, ctx) => {
  const match = /^(\d{1,3})(?:,(\d{1,2}))?$/.exec(value.trim().replace(/\s*%$/, ""));
  const bp = match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : -1;
  if (bp < 0 || bp > 10_000) {
    ctx.addIssue({ code: "custom", message: "Ingresá un porcentaje entre 0 y 100." });
    return z.NEVER;
  }
  return bp;
});
export const percentInput = (bp: number) => String(bp / 100).replace(".", ",");
