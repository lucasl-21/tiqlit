import type { NewItem } from './types.ts';

export type ParsedReceipt = { items: NewItem[]; total: number | null };

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// El OCR confunde a menudo 0/O y 1/l/I dentro de los precios.
const PRICE_AT_END = /(?:^|\s)(-?\s?[\dOoIl|]{1,4}\s?[.,]\s?[\dOo]{2})\s*(?:€|eur|euros|e|c)?[^\p{L}\d]*$/iu;

const TOTAL = /^\W*(?:importe\s+)?t[o0]ta[l1i|]\b(?!\s*(?:iva|i\.v\.a|base|cuota|neto|imp))|\ba pagar\b/;
const NOT_A_DISH =
  /sub\W?t[o0]ta[l1i|]|\biva\b|\bi\.v\.a|^\W*(?:base|cuota|neto|total|importe|imp\.)\b|\b(?:efectivo|tarjeta|cambio|entregado|visa|mastercard|bizum|fecha|hora|tel|telefono|cif|nif|factura)\b/;

function priceToCents(raw: string): number {
  const digits = raw.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
  const cents = Number(digits.replace(/\D/g, ''));
  return digits.trim().startsWith('-') ? -cents : cents;
}

function takePrices(line: string) {
  const prices: number[] = [];
  let rest = line;
  while (prices.length < 2) {
    const m = PRICE_AT_END.exec(rest);
    if (!m || !/\d/.test(m[1]!)) break;
    prices.unshift(priceToCents(m[1]!));
    rest = rest.slice(0, m.index);
  }
  return { rest: rest.trim(), prices };
}

function parseItem(rest: string, prices: number[]): NewItem | null {
  const cents = prices.at(-1)!;
  const unit = prices.length === 2 ? prices[0]! : null;
  let name = rest.replace(/^[^\p{L}\d]+/u, '');
  let qty = 1;

  const leading = /^(\d{1,2})\s*(?:x|uds?\.?|\*)?\s+(?=\S*\p{L})(.+)$/iu.exec(name);
  const trailing = /^(.*\p{L}.*?)\s+(?:x\s*)?(\d{1,2})\s*x?$/iu.exec(name);
  if (leading) {
    qty = Number(leading[1]);
    name = leading[2]!;
  } else if (trailing && unit !== null && unit * Number(trailing[2]) === cents) {
    qty = Number(trailing[2]);
    name = trailing[1]!;
  }
  // Precio unitario × cantidad manda sobre una cantidad mal leída.
  if (unit && cents % unit === 0 && cents / unit >= 1 && cents / unit <= 99) qty = cents / unit;

  name = name.replace(/[\s.·_:;,\-–—|*]+$/u, '').replace(/\s+/g, ' ').slice(0, 80);
  if ((name.match(/\p{L}/gu) ?? []).length < 2 || cents === 0) return null;
  return { name, qty: Math.max(1, qty), cents };
}

/** El OCR a veces inventa una cifra (96,00 → 926,00). ¿Sale `expected` al quitar una? */
const hasExtraDigit = (read: number, expected: number) => {
  const digits = String(read);
  return [...digits].some((_, i) => digits.slice(0, i) + digits.slice(i + 1) === String(expected));
};

export function parseReceipt(text: string): ParsedReceipt {
  const items: NewItem[] = [];
  let total: number | null = null;

  for (const line of text.split('\n')) {
    const { rest, prices } = takePrices(line);
    if (prices.length === 0) continue;
    const label = plain(rest);
    if (TOTAL.test(label)) {
      total = Math.max(total ?? 0, prices.at(-1)!);
      continue;
    }
    // Tras el total solo quedan impuestos y formas de pago.
    if (total !== null || NOT_A_DISH.test(label)) continue;
    const item = parseItem(rest, prices);
    if (item) items.push(item);
  }
  const sum = items.reduce((s, i) => s + i.cents, 0);
  if (total !== null && total !== sum && hasExtraDigit(total, sum)) total = sum;
  return { items, total };
}
