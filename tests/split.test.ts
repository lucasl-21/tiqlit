import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitBill } from '../shared/split.ts';
import type { Item, Person } from '../shared/types.ts';

const people = (n: number): Person[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}` }));
const item = (cents: number, claims: [number, number][] = [], extra: Partial<Item> = {}): Item => ({
  id: 1, name: 'Plato', qty: 1, cents, shared: false,
  claims: claims.map(([personId, weight]) => ({ personId, weight })), ...extra,
});
const values = (items: Item[], n: number) => {
  const s = splitBill(items, people(n));
  return [[...s.totals.values()], s.pending];
};

test('10 € entre tres suma exactamente 10 €', () => {
  assert.deepEqual(values([item(1000, [[1, 1], [2, 1], [3, 1]])], 3), [[334, 333, 333], 0]);
});

test('redondea una sola vez: tres platos de 10 € entre tres son 10 € por cabeza', () => {
  const plate = item(1000, [], { shared: true });
  assert.deepEqual(values([plate, plate, plate], 3), [[1000, 1000, 1000], 0]);
});

test('las unidades sin apuntar quedan pendientes', () => {
  assert.deepEqual(values([item(750, [[1, 1]], { qty: 3 })], 2), [[250, 0], 500]);
});

test('si se apuntan más partes que unidades, se reparte entre las partes', () => {
  assert.deepEqual(values([item(900, [[1, 1], [2, 1], [3, 1]], { qty: 2 })], 3), [[300, 300, 300], 0]);
});

test('partes desiguales', () => {
  assert.deepEqual(values([item(900, [[1, 2], [2, 1]])], 2), [[600, 300], 0]);
});

test('sin personas, todo queda pendiente', () => {
  assert.deepEqual(values([item(500, [], { shared: true })], 0), [[], 500]);
});

test('cuentas aleatorias: siempre cuadra y nadie se desvía un céntimo o más', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 1000; round++) {
    const n = 1 + rnd(9);
    const exact = new Array<number>(n).fill(0);
    const items = Array.from({ length: 1 + rnd(12) }, () => {
      const qty = 1 + rnd(4);
      const cents = rnd(5000) - 300;
      const shared = rnd(4) === 0;
      const claims: [number, number][] = [];
      for (let p = 1; p <= n; p++) if (rnd(2)) claims.push([p, 1 + rnd(3)]);
      const denominator = shared ? n : Math.max(qty, claims.reduce((s, c) => s + c[1], 0));
      const effective = shared ? exact.map((_, i) => [i + 1, 1] as const) : claims;
      for (const [p, w] of effective) exact[p - 1]! += (cents * w) / denominator;
      return item(cents, claims, { qty, shared });
    });
    const s = splitBill(items, people(n));
    const sum = [...s.totals.values()].reduce((a, b) => a + b, 0);
    assert.equal(sum + s.pending, s.total);
    exact.forEach((e, i) => assert.ok(Math.abs(e - s.totals.get(i + 1)!) < 1.000001));
  }
});
