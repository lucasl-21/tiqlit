import type { Item, Person } from './types.ts';

export type Split = {
  totals: Map<number, number>;
  /** Céntimos que nadie se ha apuntado todavía. */
  pending: number;
  total: number;
};

/** Qué fracción de una línea corresponde a cada persona: weight / denominator. */
export function lineShares(item: Item, people: Person[]) {
  if (item.shared) {
    return { denominator: people.length, claims: people.map((p) => ({ personId: p.id, weight: 1 })) };
  }
  const claimed = item.claims.reduce((sum, c) => sum + c.weight, 0);
  // Con 3 cañas y una sola apuntada, las otras 2 siguen pendientes.
  return { denominator: Math.max(item.qty, claimed), claims: item.claims };
}

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));

/**
 * Reparte la cuenta con fracciones exactas y redondea una única vez, al final.
 * Los céntimos sueltos van a los restos más altos, así que la suma de todos
 * más lo pendiente es siempre idéntica al total.
 */
export function splitBill(items: Item[], people: Person[]): Split {
  const lines = items.map((item) => ({ cents: BigInt(item.cents), ...lineShares(item, people) }));
  const lcm = lines.reduce((acc, l) => {
    const d = BigInt(l.denominator || 1);
    return (acc / gcd(acc, d)) * d;
  }, 1n);

  const total = items.reduce((sum, i) => sum + i.cents, 0);
  const exact = new Map<number, bigint>(people.map((p) => [p.id, 0n]));
  let assigned = 0n;
  for (const line of lines) {
    for (const { personId, weight } of line.claims) {
      const part = (line.cents * BigInt(weight) * lcm) / BigInt(line.denominator);
      exact.set(personId, (exact.get(personId) ?? 0n) + part);
      assigned += part;
    }
  }

  const PENDING = -1;
  const parts = [...exact, [PENDING, BigInt(total) * lcm - assigned] as [number, bigint]].map(([id, value]) => {
    const rest = ((value % lcm) + lcm) % lcm;
    return { id, rest, cents: Number((value - rest) / lcm) };
  });
  let left = total - parts.reduce((sum, p) => sum + p.cents, 0);
  for (const part of [...parts].sort((a, b) => (a.rest === b.rest ? 0 : a.rest > b.rest ? -1 : 1))) {
    if (left <= 0) break;
    part.cents += 1;
    left -= 1;
  }

  const totals = new Map(parts.map((p) => [p.id, p.cents]));
  const pending = totals.get(PENDING) ?? 0;
  totals.delete(PENDING);
  return { totals, pending, total };
}
