import { Check, MessageCircle, Store } from 'lucide-react';
import { formatCents, type PublicLayawayStatus, type PublicStoreLayawayDto } from '@dogui/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { errorMessage } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { Shell } from '@/pages/carta/CartaPage';

const day = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString('es-EC', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

const STEPS: { status: PublicLayawayStatus; label: string }[] = [
  { status: 'RECIBIDO', label: 'Recibido, la tienda lo revisa' },
  { status: 'APARTADO', label: 'Apartado: tus prendas te esperan' },
  { status: 'RETIRADO', label: 'Retirado' },
];

/** El cliente ve su apartado por su enlace privado: si ya se lo guardaron y hasta cuándo. */
export function ApartadoPublicoPage() {
  const { slug = '', token = '' } = useParams<{ slug: string; token: string }>();
  const [a, setA] = useState<PublicStoreLayawayDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<PublicStoreLayawayDto>(`/tienda-publica/apartado/${encodeURIComponent(token)}`, {
      auth: false,
    })
      .then((r) => {
        setA(r);
        document.title = `Tu apartado · ${r.store.name}`;
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [token]);
  const closed = a && a.status !== 'RECIBIDO' && a.status !== 'APARTADO';
  useEffect(() => {
    load();
    if (closed) return;
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [load, closed]);

  if (error)
    return (
      <Shell>
        <p className="p-8 text-center text-carta-muted">{error}</p>
      </Shell>
    );
  if (!a)
    return (
      <Shell>
        <p className="p-8 text-center text-carta-muted">Cargando tu apartado…</p>
      </Shell>
    );

  const at = STEPS.findIndex((s) => s.status === a.status);
  const balance = a.totalCents - a.paidCents;
  const waText = encodeURIComponent(
    a.number
      ? `Hola, tengo el apartado #${a.number} en ${a.store.name}.`
      : `Hola, aparté unas prendas en ${a.store.name} a nombre de ${a.customerName}.`,
  );

  return (
    <Shell carta={a.store}>
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-6">
        <header className="text-center">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-carta-accent-text">
            {a.store.name}
          </p>
          <h1 className="carta-heading text-3xl font-extrabold">
            {a.number ? `Apartado #${a.number}` : 'Tu apartado'}
          </h1>
          <p className="text-carta-muted">
            Hola, {a.customerName}. Guarda esta página para ver cómo va tu apartado.
          </p>
        </header>

        {a.status === 'RECHAZADO' || a.status === 'CANCELADO' ? (
          <section className="rounded-2xl bg-red-500/15 p-4 text-red-400 ring-1 ring-inset ring-red-500/30">
            <p className="font-extrabold">
              {a.status === 'RECHAZADO'
                ? 'La tienda no pudo apartar estas prendas'
                : 'El apartado se canceló'}
            </p>
            {a.reason && <p>{a.reason}</p>}
          </section>
        ) : (
          <ol className="carta-card flex flex-col gap-0 rounded-2xl bg-carta-card p-4 ring-1 ring-inset ring-carta-line/[0.06]">
            {STEPS.map((s, i) => (
              <li key={s.status} className="flex items-center gap-3 py-2">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-bold ${i <= at ? 'bg-carta-accent text-carta-on-accent' : 'bg-carta-line/[0.08] text-carta-faint'}`}
                >
                  {i < at || (i === at && s.status !== 'RECIBIDO') ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    i + 1
                  )}
                </span>
                <span
                  className={
                    i === at ? 'font-extrabold' : i < at ? 'text-carta-muted' : 'text-carta-faint'
                  }
                >
                  {s.label}
                </span>
              </li>
            ))}
          </ol>
        )}

        {a.status === 'RECIBIDO' && (
          <p className="rounded-2xl bg-amber-400/15 p-4 ring-1 ring-inset ring-amber-400/30">
            La tienda revisa que tenga tus prendas y te las guarda{' '}
            <strong>
              {a.holdDays} {a.holdDays === 1 ? 'día' : 'días'}
            </strong>
            . No pagas nada ahora: pagas al retirar.
          </p>
        )}
        {a.status === 'APARTADO' && (
          <p className="rounded-2xl bg-emerald-500/15 p-4 font-semibold ring-1 ring-inset ring-emerald-500/30">
            Tus prendas están separadas
            {a.dueDate ? ` hasta el ${day(a.dueDate)}` : ''}. Acércate a la tienda
            {a.store.address ? ` (${a.store.address})` : ''} y pagas {formatCents(balance)} al
            retirar.
          </p>
        )}

        <section className="carta-card flex flex-col gap-2 rounded-2xl bg-carta-card p-4 ring-1 ring-inset ring-carta-line/[0.06]">
          {a.items.map((i, k) => (
            <div key={k} className="flex justify-between gap-3">
              <span>
                {i.quantity} × {i.productName}{' '}
                <span className="text-carta-muted">{i.variantLabel}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {formatCents(i.unitPriceCents * i.quantity)}
              </span>
            </div>
          ))}
          <div className="flex justify-between border-t border-carta-line/10 pt-2 text-lg font-extrabold">
            <span>Total</span>
            <span className="tabular-nums">{formatCents(a.totalCents)}</span>
          </div>
          {a.paidCents > 0 && (
            <div className="flex justify-between text-carta-muted">
              <span>Abonado</span>
              <span className="tabular-nums">{formatCents(a.paidCents)}</span>
            </div>
          )}
        </section>

        <div className="flex flex-col gap-2">
          {a.store.whatsapp && (
            <a
              href={`https://wa.me/${a.store.whatsapp}?text=${waText}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-[#25d366] text-lg font-extrabold text-white"
            >
              <MessageCircle className="h-5 w-5" aria-hidden /> Escribir a la tienda
            </a>
          )}
          <Link
            to={`/t/${slug}`}
            className="carta-pill flex h-12 items-center justify-center gap-2 rounded-2xl bg-carta-line/[0.06] font-bold ring-1 ring-inset ring-carta-line/10"
          >
            <Store className="h-5 w-5" aria-hidden /> Seguir viendo la tienda
          </Link>
        </div>
      </main>
    </Shell>
  );
}
