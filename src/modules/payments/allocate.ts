export type OpenCharge = { id: string; balance: bigint; due_on: string };
export type Allocation = { chargeId: string; amount: bigint };

/** Reparte un importe entre los cargos, del vencimiento más antiguo al más nuevo. Lo que sobra es saldo a favor. */
export function allocate(amount: bigint, charges: OpenCharge[]) {
  let left = amount;
  const allocations: Allocation[] = [];
  const ordered = [...charges].sort((a, b) => a.due_on.localeCompare(b.due_on) || a.id.localeCompare(b.id));
  for (const charge of ordered) {
    if (left === 0n) break;
    const part = charge.balance < left ? charge.balance : left;
    if (part <= 0n) continue;
    allocations.push({ chargeId: charge.id, amount: part });
    left -= part;
  }
  return { allocations, credit: left };
}
