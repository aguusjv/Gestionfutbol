/** Reglas de descuento. Funciones puras: el mismo dato da siempre el mismo importe. */
export type Discount = { label: string; percentBp?: number; amountMinor?: bigint };
export type AppliedDiscount = Discount & { minor: bigint };

/** Porcentaje redondeado al centavo más cercano, sobre cada cuota. */
export const percentOf = (gross: bigint, bp: number) => (gross * BigInt(bp) + 5000n) / 10_000n;

const valueOf = (gross: bigint, d: Discount) => {
  const minor = d.percentBp !== undefined ? percentOf(gross, d.percentBp) : (d.amountMinor ?? 0n);
  return minor > gross ? gross : minor;
};

/** Los descuentos no se acumulan: vale el mayor. En un empate, el primero de la lista. */
export function bestDiscount(gross: bigint, options: Discount[]): AppliedDiscount | null {
  let best: AppliedDiscount | null = null;
  for (const option of options) {
    const minor = valueOf(gross, option);
    if (minor > (best?.minor ?? 0n)) best = { ...option, minor };
  }
  return best;
}
