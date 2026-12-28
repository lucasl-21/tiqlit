import { useEffect, useRef, useState } from 'react';
import { centsToInput, formatCents, parseCents } from '../shared/money.ts';
import { api, identity } from './api.ts';
import { readReceipt, sampleReceipt } from './ocr.ts';

type Line = { key: number; name: string; qty: string; price: string };
type Draft = { lines: Line[]; ticketTotal: number | null; photo: string | null; notice: string | null };

let nextKey = 0;
const blank = (): Line => ({ key: nextKey++, name: '', qty: '1', price: '' });

export function NewBill() {
  const [progress, setProgress] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  async function read(getPhoto: () => Promise<Blob>) {
    setProgress(0);
    let photo: string | null = null;
    try {
      const blob = await getPhoto();
      photo = URL.createObjectURL(blob);
      const { items, total } = await readReceipt(blob, setProgress);
      setDraft({
        lines: items.length
          ? items.map((i) => ({ key: nextKey++, name: i.name, qty: String(i.qty), price: centsToInput(i.cents) }))
          : [blank()],
        ticketTotal: total,
        photo,
        notice: items.length ? null : 'No he encontrado platos en la foto. Prueba con otra más cerca y con luz, o escríbelos aquí.',
      });
    } catch (e) {
      console.error(e);
      setDraft({
        lines: [blank()], ticketTotal: null, photo,
        notice: 'No he podido leer esa imagen. Prueba con otra foto o escribe los platos aquí.',
      });
    } finally {
      setProgress(null);
    }
  }

  if (draft) {
    return <Review draft={draft} onBack={() => { if (draft.photo) URL.revokeObjectURL(draft.photo); setDraft(null); }} />;
  }

  if (progress !== null) {
    return (
      <section className="reading" aria-live="polite">
        <div className="paper reading-paper" aria-hidden="true">
          {[72, 54, 86, 61, 78].map((w, i) => (
            <span key={i} style={{ width: `${w}%`, '--on': progress > i / 5 ? 1 : 0 } as React.CSSProperties} />
          ))}
        </div>
        <h1>Leyendo el ticket…</h1>
        <p>{progress > 0 ? `${Math.round(progress * 100)} %` : 'La primera vez tarda un poco más.'}</p>
      </section>
    );
  }

  return (
    <section className="start">
      <h1>Cada uno paga lo que ha pedido</h1>
      <p className="lead">Haz una foto a la cuenta, pasa el enlace y que cada uno marque lo suyo.</p>
      <PhotoButton label="Hacer foto del ticket" capture className="button primary" onPick={(f) => read(async () => f)} />
      <PhotoButton label="Elegir una imagen" className="button" onPick={(f) => read(async () => f)} />
      <div className="start-more">
        <button className="link" onClick={() => read(sampleReceipt)}>Probar con un ticket de ejemplo</button>
        <button className="link" onClick={() => setDraft({ lines: [blank()], ticketTotal: null, photo: null, notice: null })}>
          Escribirlo a mano
        </button>
      </div>
      <p className="fine">La foto se lee en tu dispositivo y no se sube a ningún sitio.</p>
    </section>
  );
}

function PhotoButton(props: { label: string; capture?: boolean; className: string; onPick: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={props.className} onClick={() => input.current!.click()}>{props.label}</button>
      <input
        ref={input} type="file" accept="image/*" hidden aria-label={props.label}
        {...(props.capture ? { capture: 'environment' as const } : {})}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) props.onPick(file);
        }}
      />
    </>
  );
}

function Review({ draft, onBack }: { draft: Draft; onBack: () => void }) {
  const [lines, setLines] = useState(draft.lines);
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); window.scrollTo(0, 0); }, []);

  const update = (key: number, change: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const sum = lines.reduce((s, l) => s + (parseCents(l.price) ?? 0), 0);
  const diff = draft.ticketTotal === null ? null : draft.ticketTotal - sum;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const used = lines.filter((l) => l.name.trim() || l.price.trim());
    const items = [];
    for (const l of used) {
      const cents = parseCents(l.price);
      const qty = Number(l.qty);
      if (!l.name.trim()) return setError('Hay un importe sin nombre de plato.');
      if (cents === null) return setError(`Revisa el importe de «${l.name}».`);
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) return setError(`Revisa la cantidad de «${l.name}».`);
      items.push({ name: l.name, qty, cents });
    }
    if (!items.length) return setError('Añade al menos un plato con su importe.');
    setSaving(true);
    setError(null);
    try {
      const { id, personId } = await api.create({ title: title.trim() || 'La cuenta', personName: name, items });
      identity.set(id, personId);
      location.assign(`/t/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <form className="review" onSubmit={submit}>
      <button type="button" className="link back" onClick={onBack}>Empezar de nuevo</button>
      <h1 ref={heading} tabIndex={-1}>Repasa los platos</h1>
      <p className="lead">{draft.notice ?? 'Corrige lo que no se haya leído bien antes de compartirla.'}</p>

      {draft.photo && (
        <details className="photo">
          <summary>Ver la foto</summary>
          <img src={draft.photo} alt="Foto del ticket" />
        </details>
      )}

      <div className="paper">
        <div className="edit-row edit-head" aria-hidden="true"><span>Ud.</span><span>Plato</span><span>Importe</span><span /></div>
        {lines.map((l, i) => (
          <div className="edit-row" key={l.key}>
            <input aria-label={`Unidades, línea ${i + 1}`} inputMode="numeric" value={l.qty} maxLength={2}
              onChange={(e) => update(l.key, { qty: e.target.value })} />
            <textarea aria-label={`Plato, línea ${i + 1}`} rows={1} value={l.name} maxLength={80} placeholder="Plato"
              onChange={(e) => update(l.key, { name: e.target.value.replace(/\n/g, ' ') })} />
            <input aria-label={`Importe total, línea ${i + 1}`} inputMode="decimal" value={l.price} placeholder="0,00"
              aria-invalid={l.price !== '' && parseCents(l.price) === null}
              onChange={(e) => update(l.key, { price: e.target.value })} />
            <button type="button" className="remove" aria-label={`Quitar ${l.name || `línea ${i + 1}`}`}
              onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>×</button>
          </div>
        ))}
        <button type="button" className="link add-line" onClick={() => setLines((all) => [...all, blank()])}>Añadir plato</button>
        <div className="sum"><span>Suma</span><strong>{formatCents(sum)}</strong></div>
        {diff !== null && (
          <p className={diff === 0 ? 'check ok' : 'check warn'}>
            {diff === 0
              ? 'Cuadra con el total del ticket.'
              : `El ticket dice ${formatCents(draft.ticketTotal!)}: ${diff > 0 ? 'faltan' : 'sobran'} ${formatCents(Math.abs(diff))}.`}
          </p>
        )}
      </div>

      <div className="fields">
        <label>Tu nombre<input required value={name} maxLength={30} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label>
        <label>Sitio (opcional)<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={saving}>{saving ? 'Creando…' : 'Crear la cuenta'}</button>
    </form>
  );
}
