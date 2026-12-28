import type { Bill, NewItem } from '../shared/types.ts';

async function request<T>(method: string, path: string, data?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/bills${path}`, {
      method,
      headers: data ? { 'content-type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new Error('No hay conexión. Inténtalo otra vez.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? 'Algo ha fallado. Inténtalo otra vez.');
  return body as T;
}

export const api = {
  create: (data: { title: string; personName: string; items: NewItem[] }) =>
    request<{ id: string; personId: number }>('POST', '', data),
  get: (id: string) => request<Bill>('GET', `/${id}`),
  addPerson: (id: string, name: string) => request<{ personId: number; bill: Bill }>('POST', `/${id}/people`, { name }),
  setPayer: (id: string, personId: number) => request<Bill>('PUT', `/${id}/payer`, { personId }),
  setShared: (id: string, itemId: number, shared: boolean) =>
    request<Bill>('PUT', `/${id}/items/${itemId}/shared`, { shared }),
  setClaim: (id: string, itemId: number, personId: number, weight: number) =>
    request<Bill>('PUT', `/${id}/items/${itemId}/claims`, { personId, weight }),
};

const key = (billId: string) => `tiqlit:${billId}`;

export const identity = {
  get: (billId: string) => {
    try { return Number(localStorage.getItem(key(billId))) || null; } catch { return null; }
  },
  set: (billId: string, personId: number) => {
    try { localStorage.setItem(key(billId), String(personId)); } catch { /* modo privado: se pregunta de nuevo */ }
  },
};
