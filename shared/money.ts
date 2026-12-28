const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

export const formatCents = (cents: number) => euros.format(cents / 100);

export const centsToInput = (cents: number) => {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
};

/** Lee "12", "12,5", "12.50" o "1.234,50" sin pasar por decimales binarios. */
export function parseCents(text: string): number | null {
  const clean = text.replace(/[\s€]/g, '').replace(/[.,](?=\d{3}(?:[.,]|$))/g, '');
  const m = /^(-?)(\d{1,6})(?:[.,](\d{1,2})?)?$/.exec(clean);
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] && cents ? -cents : cents;
}
