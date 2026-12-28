import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReceipt } from '../shared/parse-receipt.ts';

test('ticket con cantidad, precio unitario e importe', () => {
  const r = parseReceipt(`
BAR EJEMPLO
Fecha 28.12.26   Hora 21.45
CANT  DESCRIPCION   PRECIO  IMPORTE
3 Cañas            2,50   7,50
1 Croquetas de jamón  9,80 9,80
2 x Pulpo a la gallega 18,00 36,00 €
SUBTOTAL 48,45
IVA 10% 4,85
TOTAL (IVA incl.) 53,30 €
Efectivo 60,00
Cambio 6,70`);
  assert.deepEqual(r, {
    items: [
      { name: 'Cañas', qty: 3, cents: 750 },
      { name: 'Croquetas de jamón', qty: 1, cents: 980 },
      { name: 'Pulpo a la gallega', qty: 2, cents: 3600 },
    ],
    total: 5330,
  });
});

test('ticket con un solo precio y puntos de relleno', () => {
  const r = parseReceipt('Tortilla ........ 8.50\nCafé con leche — 1,60\nDescuento socio -2,00\nTotal: 8,10');
  assert.deepEqual(r.items.map((i) => [i.name, i.cents]), [
    ['Tortilla', 850], ['Café con leche', 160], ['Descuento socio', -200],
  ]);
  assert.equal(r.total, 810);
});

test('corrige confusiones típicas del OCR', () => {
  const r = parseReceipt('| 2 Agua 1,5O 3,OO €\n7 Tarta queso 5 ,50 11,00\nT0TAL 14,00');
  assert.deepEqual(r.items, [
    { name: 'Agua', qty: 2, cents: 300 },
    { name: 'Tarta queso', qty: 2, cents: 1100 },
  ]);
  assert.equal(r.total, 1400);
});

test('cantidad detrás del nombre', () => {
  assert.deepEqual(parseReceipt('Coca-Cola 2 2,40 4,80').items, [{ name: 'Coca-Cola', qty: 2, cents: 480 }]);
});

test('texto sin precios', () => {
  assert.deepEqual(parseReceipt('hola\n\nMesa 4'), { items: [], total: null });
});

test('una cifra inventada en el total se corrige solo si la suma lo confirma', () => {
  assert.equal(parseReceipt('Menú 90,00\nVino 6,00\nTOTAL 926,00').total, 9600);
  assert.equal(parseReceipt('Menú 90,00\nVino 5,00\nTOTAL 926,00').total, 92600);
});
