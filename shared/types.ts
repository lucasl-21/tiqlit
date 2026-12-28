export type Person = { id: number; name: string };

export type Item = {
  id: number;
  name: string;
  qty: number;
  /** Importe de la línea completa, en céntimos. */
  cents: number;
  /** Al centro: se reparte entre todas las personas de la cuenta. */
  shared: boolean;
  /** Unidades (o partes) que se ha apuntado cada persona. */
  claims: { personId: number; weight: number }[];
};

export type Bill = {
  id: string;
  /** Sube con cada cambio; permite descartar estados antiguos. */
  rev: number;
  title: string;
  payerId: number | null;
  people: Person[];
  items: Item[];
};

export type NewItem = { name: string; qty: number; cents: number };
