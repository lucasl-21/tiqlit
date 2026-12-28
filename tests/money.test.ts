import assert from 'node:assert/strict';
import { test } from 'node:test';
import { centsToInput, parseCents } from '../shared/money.ts';

test('lee importes escritos a la española', () => {
  const cases: [string, number | null][] = [
    ['12', 1200], ['12,5', 1250], ['12.50', 1250], ['12,', 1200], ['1.234,50', 123450],
    ['0,29', 29], ['-3,00 €', -300], ['', null], ['abc', null], ['1,2,3', null],
  ];
  for (const [text, cents] of cases) assert.equal(parseCents(text), cents, text);
});

test('ida y vuelta sin perder céntimos', () => {
  for (let c = -250; c < 5000; c++) assert.equal(parseCents(centsToInput(c)), c);
});
