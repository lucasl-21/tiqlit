import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCents } from '../shared/money.ts';
import { splitBill } from '../shared/split.ts';
import type { Bill, Item, Person } from '../shared/types.ts';
import { api, identity } from './api.ts';

const INKS = ['#ffe04a', '#ff9fc6', '#8edb72', '#86cdfb', '#ffb566', '#c8b0ff', '#6fe0c8', '#e6c79c'];

export function BillPage({ id }: { id: string }) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [meId, setMeId] = useState(() => identity.get(id));
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // Las respuestas y los avisos en directo pueden llegar cruzados: gana la revisión más alta.
  const receive = useCallback((next: Bill) => setBill((cur) => (cur && cur.rev > next.rev ? cur : next)), []);

  useEffect(() => {
    let events: EventSource | null = null;
    let closed = false;
    api.get(id).then((first) => {
      if (closed) return;
      receive(first);
      events = new EventSource(`/api/bills/${id}/events`);
      events.onmessage = (e) => { setOnline(true); receive(JSON.parse(e.data) as Bill); };
      events.onopen = () => setOnline(true);
      events.onerror = () => setOnline(false);
    }, (e: Error) => { if (!closed) setError(e.message); });
    return () => { closed = true; events?.close(); };
  }, [id, receive]);

  useEffect(() => { if (bill) document.title = `${bill.title} · tiqlit`; }, [bill?.title]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const split = useMemo(() => (bill ? splitBill(bill.items, bill.people) : null), [bill]);

  if (!bill || !split) {
    return error
      ? <section className="start"><h1>No encuentro esta cuenta</h1><p className="lead">{error}</p><a className="button primary" href="/">Dividir otra cuenta</a></section>
      : <p className="lead" aria-live="polite">Abriendo la cuenta…</p>;
  }

  const run = async (action: Promise<Bill>) => {
    try { receive(await action); setError(null); } catch (e) { setError((e as Error).message); }
  };
  const choose = (personId: number) => { identity.set(id, personId); setMeId(personId); };
  const add = async (name: string) => {
    try {
      const res = await api.addPerson(id, name);
      receive(res.bill);
      choose(res.personId);
      setError(null);
      return true;
    } catch (e) { setError((e as Error).message); return false; }
  };
  const share = async (text: string, url?: string) => {
    if (navigator.share) {
      try { await navigator.share({ text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url ? `${text} ${url}` : text);
      setToast('Copiado');
    } catch { window.prompt('Copia este texto:', url ? `${text} ${url}` : text); }
  };
  const shareLink = () => share(`Marca lo que has pedido en «${bill.title}»:`, location.href);

  const ink = new Map(bill.people.map((p, i) => [p.id, INKS[i % INKS.length]!]));
  const me = bill.people.find((p) => p.id === meId);
  const alert = error && <p className="error" role="alert">{error}</p>;

  if (!me) {
    return (
      <section className="join">
        <h1>{bill.title}</h1>
        <p className="lead">{formatCents(split.total)} a repartir. ¿Quién eres?</p>
        <div className="people">
          {bill.people.map((p) => (
            <button key={p.id} className="person" style={{ '--ink': ink.get(p.id) } as React.CSSProperties} onClick={() => choose(p.id)}>{p.name}</button>
          ))}
        </div>
        <AddPerson label="No estoy en la lista" button="Entrar" onAdd={add} />
        {alert}
      </section>
    );
  }

  const payer = bill.people.find((p) => p.id === bill.payerId);
  const debts = bill.people.filter((p) => p.id !== payer?.id && split.totals.get(p.id)! > 0);
  const summary = [
    `${bill.title}: ${formatCents(split.total)}`,
    payer ? `Bizum a ${payer.name}:` : 'Cada uno:',
    ...debts.map((p) => `• ${p.name}: ${formatCents(split.totals.get(p.id)!)}`),
    ...(split.pending ? [`Faltan por marcar ${formatCents(split.pending)}`] : []),
  ].join('\n');

  return (
    <>
      <div className="bill-head">
        <h1>{bill.title}</h1>
        <button className="button small" onClick={shareLink}>Pasar el enlace</button>
      </div>
      {!online && <p className="check warn" role="status">Sin conexión en directo. Reconectando…</p>}

      <section className="who" aria-labelledby="who">
        <h2 id="who">Marcas como</h2>
        <div className="people">
          {bill.people.map((p) => (
            <button key={p.id} className="person" aria-pressed={p.id === me.id}
              style={{ '--ink': ink.get(p.id) } as React.CSSProperties} onClick={() => choose(p.id)}>{p.name}</button>
          ))}
        </div>
        <details className="add-person">
          <summary>Añadir a alguien sin móvil</summary>
          <AddPerson label="Nombre" button="Añadir" onAdd={add} />
        </details>
      </section>

      <section className="paper" aria-label="Platos">
        <p className="hint">Toca lo que has pedido.</p>
        <ul className="lines">
          {bill.items.map((item) => (
            <Line key={item.id} item={item} people={bill.people} me={me} ink={ink}
              onClaim={(w) => run(api.setClaim(id, item.id, me.id, w))}
              onShared={(s) => run(api.setShared(id, item.id, s))} />
          ))}
        </ul>
        <div className="sum"><span>Total</span><strong>{formatCents(split.total)}</strong></div>
      </section>

      <section className="accounts" aria-labelledby="accounts">
        <h2 id="accounts">Quién debe cuánto</h2>
        <label className="payer">Ha pagado
          <select value={payer?.id ?? ''} onChange={(e) => run(api.setPayer(id, Number(e.target.value)))}>
            {bill.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <ul>
          {bill.people.map((p) => (
            <li key={p.id}>
              <span className="swatch" style={{ background: ink.get(p.id) }} />
              <span>{p.name}{p.id === payer?.id && <small> ya ha pagado</small>}</span>
              <strong>{formatCents(split.totals.get(p.id)!)}</strong>
            </li>
          ))}
          {split.pending !== 0 && (
            <li className="pending"><span className="swatch" /><span>Sin marcar</span><strong>{formatCents(split.pending)}</strong></li>
          )}
        </ul>
        {debts.length > 0 && <button className="button" onClick={() => share(summary)}>Enviar el resumen para el Bizum</button>}
        <p className="fine">Quien tenga el enlace puede ver y cambiar esta cuenta. Se borra sola a los 30 días.</p>
      </section>

      <div className="bar">
        {alert}
        <div>
          <span>{me.id === payer?.id ? `Lo tuyo, ${me.name}` : `${me.name} debe a ${payer?.name ?? 'quien pagó'}`}</span>
          <strong aria-live="polite">{formatCents(split.totals.get(me.id)!)}</strong>
        </div>
      </div>
      {toast && <p className="toast" role="status">{toast}</p>}
    </>
  );
}

function AddPerson({ label, button, onAdd }: { label: string; button: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  return (
    <form className="add-form" onSubmit={async (e) => { e.preventDefault(); if (await onAdd(name)) setName(''); }}>
      <label>{label}<input required value={name} maxLength={30} placeholder="Nombre" onChange={(e) => setName(e.target.value)} /></label>
      <button className="button">{button}</button>
    </form>
  );
}

function Line(props: {
  item: Item; people: Person[]; me: Person; ink: Map<number, string>;
  onClaim: (weight: number) => void; onShared: (shared: boolean) => void;
}) {
  const { item, people, me, ink } = props;
  const mine = item.claims.find((c) => c.personId === me.id)?.weight ?? 0;
  const claimed = item.claims.reduce((s, c) => s + c.weight, 0);
  const marks = item.shared ? people.map((p) => ({ personId: p.id, weight: 1 })) : item.claims;
  const width = item.shared ? 1 : Math.min(1, claimed / item.qty);
  const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? '';

  // Un trazo de subrayador por persona, proporcional a lo que se lleva.
  const parts = marks.reduce((s, m) => s + m.weight, 0);
  let at = 0;
  const stops = marks.map((m) => {
    const from = (at / parts) * 100;
    at += m.weight;
    return `${ink.get(m.personId)} ${from}% ${(at / parts) * 100}%`;
  });

  const status = item.shared
    ? `Al centro, entre ${people.length}`
    : item.claims.length
      ? item.claims.map((c) => nameOf(c.personId) + (c.weight > 1 || item.qty > 1 ? ` ×${c.weight}` : '')).join(', ')
      : 'Sin marcar';
  const free = !item.shared && claimed > 0 && claimed < item.qty ? ` · ${item.qty - claimed} sin marcar` : '';

  return (
    <li>
      <button className="line" aria-pressed={item.shared || mine > 0} disabled={item.shared} onClick={() => props.onClaim(mine ? 0 : 1)}>
        <span className="qty">{item.qty}</span>
        <span className="dish">
          <span className="marker" style={{
            backgroundImage: stops.length ? `linear-gradient(90deg, ${stops.join(', ')})` : 'none',
            backgroundSize: `${width * 100}% 100%`,
          }}>{item.name}</span>
        </span>
        <span className="price">{formatCents(item.cents)}</span>
      </button>
      <div className="line-foot">
        <span className="status">{status}{free}</span>
        {!item.shared && mine > 0 && (
          <span className="stepper">
            <button aria-label={`Una menos de ${item.name}`} onClick={() => props.onClaim(mine - 1)}>−</button>
            <output aria-label={`Tus partes de ${item.name}`}>{mine}</output>
            <button aria-label={`Una más de ${item.name}`} disabled={mine >= 99} onClick={() => props.onClaim(mine + 1)}>+</button>
          </span>
        )}
        <button className="center" aria-pressed={item.shared} aria-label={`${item.name} al centro`} onClick={() => props.onShared(!item.shared)}>Al centro</button>
      </div>
    </li>
  );
}
