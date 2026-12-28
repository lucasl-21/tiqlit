import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { streamSSE } from 'hono/streaming';
import type { Bill, NewItem } from '../shared/types.ts';
import { LIMITS, Store } from './store.ts';

const fail = (status: 400 | 404, message: string): never => {
  throw new HTTPException(status, { message });
};

function text(value: unknown, max: number, label: string): string {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!clean) fail(400, `Falta ${label}.`);
  return clean.slice(0, max);
}

function integer(value: unknown, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) fail(400, `${label} no es válido.`);
  return value as number;
}

function parseItems(value: unknown): NewItem[] {
  if (!Array.isArray(value) || value.length === 0) return fail(400, 'Añade al menos un plato.');
  if (value.length > LIMITS.items) return fail(400, `Como mucho ${LIMITS.items} platos por cuenta.`);
  return value.map((raw) => ({
    name: text(raw?.name, 80, 'el nombre de un plato'),
    qty: integer(raw?.qty, 1, 99, 'La cantidad'),
    cents: integer(raw?.cents, -1_000_000, 1_000_000, 'El importe'),
  }));
}

export function createApp(store: Store) {
  const app = new Hono();
  const listeners = new Map<string, Set<(bill: Bill) => void>>();

  app.use(
    secureHeaders({
      referrerPolicy: 'no-referrer',
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'blob:', 'data:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    }),
  );
  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024 }));
  app.onError((e, c) => {
    if (e instanceof HTTPException) return c.json({ error: e.message || 'Petición no válida.' }, e.status);
    console.error(e);
    return c.json({ error: 'Algo ha fallado en el servidor.' }, 500);
  });

  const find = (c: Context): Bill =>
    store.getBill(c.req.param('id') ?? '') ?? fail(404, 'Esta cuenta no existe o ya ha caducado.');
  const body = async (c: Context): Promise<Record<string, unknown>> => {
    const data = await c.req.json().catch(() => null);
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : fail(400, 'Petición no válida.');
  };
  const personIn = (bill: Bill, id: unknown) =>
    bill.people.find((p) => p.id === id)?.id ?? fail(400, 'Esa persona no está en la cuenta.');
  const itemIn = (bill: Bill, id: string | undefined) =>
    bill.items.find((i) => i.id === Number(id))?.id ?? fail(404, 'Ese plato no está en la cuenta.');
  const publish = (id: string) => {
    const bill = store.getBill(id)!;
    listeners.get(id)?.forEach((send) => send(bill));
    return bill;
  };

  app.post('/api/bills', async (c) => {
    const data = await body(c);
    const items = parseItems(data.items);
    return c.json(store.createBill(text(data.title, 60, 'el nombre del sitio'), items, text(data.personName, 30, 'tu nombre')), 201);
  });

  app.get('/api/bills/:id', (c) => c.json(find(c)));

  app.post('/api/bills/:id/people', async (c) => {
    const data = await body(c);
    const bill = find(c);
    const name = text(data.name, 30, 'el nombre');
    if (bill.people.length >= LIMITS.people) fail(400, `Como mucho ${LIMITS.people} personas por cuenta.`);
    if (bill.people.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      fail(400, `Ya hay alguien que se llama ${name}. Añade una inicial.`);
    }
    const personId = store.addPerson(bill.id, name);
    return c.json({ personId, bill: publish(bill.id) }, 201);
  });

  app.put('/api/bills/:id/payer', async (c) => {
    const data = await body(c);
    const bill = find(c);
    store.setPayer(bill.id, personIn(bill, data.personId));
    return c.json(publish(bill.id));
  });

  app.put('/api/bills/:id/items/:itemId/shared', async (c) => {
    const data = await body(c);
    const bill = find(c);
    if (typeof data.shared !== 'boolean') fail(400, 'Petición no válida.');
    store.setShared(bill.id, itemIn(bill, c.req.param('itemId')), data.shared as boolean);
    return c.json(publish(bill.id));
  });

  app.put('/api/bills/:id/items/:itemId/claims', async (c) => {
    const data = await body(c);
    const bill = find(c);
    const weight = integer(data.weight, 0, 99, 'La cantidad');
    store.setClaim(bill.id, itemIn(bill, c.req.param('itemId')), personIn(bill, data.personId), weight);
    return c.json(publish(bill.id));
  });

  app.get('/api/bills/:id/events', (c) => {
    const { id } = find(c);
    c.header('X-Accel-Buffering', 'no');
    return streamSSE(c, async (stream) => {
      const send = (bill: Bill) => void stream.writeSSE({ data: JSON.stringify(bill) });
      const group = listeners.get(id) ?? new Set();
      listeners.set(id, group.add(send));
      stream.onAbort(() => {
        group.delete(send);
        if (group.size === 0 && listeners.get(id) === group) listeners.delete(id);
      });
      // Estado completo al conectar: una reconexión nunca se queda atrás.
      const now = store.getBill(id);
      if (now) send(now);
      while (!stream.aborted) {
        await stream.sleep(25_000);
        await stream.writeSSE({ event: 'ping', data: '' });
      }
    });
  });

  app.all('/api/*', (c) => c.json({ error: 'No encontrado.' }, 404));
  return app;
}
