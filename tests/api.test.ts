import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { Store } from '../server/store.ts';
import type { Bill } from '../shared/types.ts';

function setup() {
  const store = new Store(':memory:');
  const app = createApp(store);
  const call = async (method: string, path: string, data?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const create = async () =>
    (await call('POST', '/api/bills', {
      title: 'Bar', personName: 'Ana',
      items: [{ name: 'Cañas', qty: 2, cents: 500 }, { name: 'Bravas', qty: 1, cents: 700 }],
    })).body as { id: string; personId: number };
  return { store, app, call, create };
}

test('crear, unirse, apuntarse y compartir', async () => {
  const { call, create } = setup();
  const { id, personId } = await create();
  const joined = await call('POST', `/api/bills/${id}/people`, { name: 'Luis' });
  assert.equal(joined.status, 201);

  const bill = (await call('GET', `/api/bills/${id}`)).body as Bill;
  assert.equal(bill.payerId, personId);
  const [beers, bravas] = bill.items;
  await call('PUT', `/api/bills/${id}/items/${beers!.id}/claims`, { personId, weight: 2 });
  await call('PUT', `/api/bills/${id}/items/${beers!.id}/claims`, { personId: joined.body.personId, weight: 1 });
  await call('PUT', `/api/bills/${id}/items/${beers!.id}/claims`, { personId, weight: 0 });
  const last = (await call('PUT', `/api/bills/${id}/items/${bravas!.id}/shared`, { shared: true })).body as Bill;
  assert.deepEqual(last.items[0]!.claims, [{ personId: joined.body.personId, weight: 1 }]);
  assert.equal(last.items[1]!.shared, true);
  assert.ok(last.rev > bill.rev);
});

test('no se puede tocar una cuenta con datos de otra', async () => {
  const { call, create } = setup();
  const a = await create();
  const b = await create();
  const itemB = ((await call('GET', `/api/bills/${b.id}`)).body as Bill).items[0]!.id;
  assert.equal((await call('PUT', `/api/bills/${a.id}/items/${itemB}/claims`, { personId: a.personId, weight: 1 })).status, 404);
  assert.equal((await call('PUT', `/api/bills/${a.id}/payer`, { personId: b.personId })).status, 400);
});

test('rechaza datos no válidos', async () => {
  const { call, create } = setup();
  const { id } = await create();
  const bad = [
    {}, { title: 'x', personName: 'Ana', items: [] },
    { title: 'x', personName: 'Ana', items: [{ name: 'a', qty: 1, cents: 1.5 }] },
    { title: 'x', personName: ' ', items: [{ name: 'a', qty: 1, cents: 1 }] },
    { title: 'x', personName: 'Ana', items: [null] },
  ];
  for (const data of bad) assert.equal((await call('POST', '/api/bills', data)).status, 400);
  assert.equal((await call('POST', `/api/bills/${id}/people`, { name: 'ANA' })).status, 400);
  assert.equal((await call('GET', '/api/bills/no-existe')).status, 404);
});

test('las cuentas caducan', async () => {
  const { store, create } = setup();
  const { id } = await create();
  store.deleteExpired(Date.now() + 29 * 86_400_000);
  assert.ok(store.getBill(id));
  store.deleteExpired(Date.now() + 31 * 86_400_000);
  assert.equal(store.getBill(id), null);
});

test('los cambios llegan en directo', async () => {
  const { app, call, create } = setup();
  const { id } = await create();
  const abort = new AbortController();
  const res = await app.request(`/api/bills/${id}/events`, { signal: abort.signal });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await reader.read()).value!, /"title":"Bar"/);
  await call('POST', `/api/bills/${id}/people`, { name: 'Luis' });
  assert.match((await reader.read()).value!, /Luis/);
  await reader.cancel();
});
