import {
  plural,
  formatCents,
  homeFor,
  type PlatformCreateRestaurantRequest,
  type PlatformCreateRestaurantResponse,
  type PlatformEnterResponse,
  type PlatformOverviewDto,
  type PlatformOwnerDto,
  type PlatformResetPasswordResponse,
  type PlatformRestaurantDto,
  type SellerDto,
  ROLE_LABELS,
  type Role,
  SUSPENSION_POR_PAGO,
  TIMEZONE,
} from '@dogui/shared';
import {
  Archive,
  ArchiveRestore,
  Ban,
  BadgeDollarSign,
  Boxes,
  CalendarClock,
  ChefHat,
  Check,
  Copy,
  DatabaseBackup,
  Activity,
  KeyRound,
  LogIn,
  LogOut,
  Monitor,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LogoMark, Wordmark } from '@/components/Brand';
import { StatTile } from '@/components/charts';
import { ErrorText, Field, Modal, Select, TextArea, TextInput } from '@/components/ui';
import { errorMessage, useAction } from '@/hooks/useApi';
import { setSession, writeCachedMe } from '@/auth/session';
import { ApiError } from '@/lib/api';
import { setSupport } from '@/lib/support';
import { normalize } from '@/lib/text';
import {
  clearPlatformSession,
  platformFetch,
  platformLogin,
  readPlatformSession,
} from './platformApi';
import { BillingIssuerCard } from './BillingIssuerCard';
import { CommissionsSection } from './CommissionsSection';
import { SellersSection } from './SellersSection';
import { SubscriptionLine, SubscriptionModal } from './SubscriptionModal';

const ROLES: Role[] = ['DUENO', 'MESERO', 'COCINA', 'CAJERO'];

function when(iso: string | null): string {
  if (!iso) return 'nunca';
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: TIMEZONE,
  }).format(new Date(iso));
}

function day(iso: string): string {
  return new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: TIMEZONE }).format(
    new Date(iso),
  );
}

// ─────────────────────────── Ingreso ───────────────────────────

export function PlatformLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();
  // Si venías de otra página de la plataforma (p. ej. /plataforma/trafo), vuelves a ella.
  const volver = (location.state as { volver?: string } | null)?.volver ?? '/plataforma';

  if (readPlatformSession()) return <Navigate to={volver} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => platformLogin(email.trim().toLowerCase(), password));
    if (ok) navigate(volver, { replace: true });
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-4 py-10">
      <header className="flex flex-col items-center gap-6 text-center">
        <Wordmark />
        <h1 className="text-xl font-semibold text-slate-300">Administración de la plataforma</h1>
      </header>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Correo">
          {(id) => (
            <TextInput
              id={id}
              type="email"
              inputMode="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field label="Contraseña">
          {(id) => (
            <TextInput
              id={id}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <p className="min-h-[1.5rem] font-semibold text-red-400" role="alert">
          {action.error}
        </p>
        <button type="submit" className="btn-primary" disabled={action.busy || !email || !password}>
          {action.busy ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        Esta cuenta es solo para quien administra doGui. Los restaurantes entran por la pantalla de
        inicio normal.
      </p>
    </main>
  );
}

// ─────────────────────────── Panel ───────────────────────────

export function PlatformPage() {
  const navigate = useNavigate();
  const session = readPlatformSession();
  const [data, setData] = useState<PlatformOverviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // Tres pestañas: restaurantes (cocina, mesas), tiendas (inventario) y vendedores.
  const [kind, setKind] = useState<'RESTAURANTE' | 'TIENDA' | 'VENDEDORES'>(() => {
    const tipo = new URLSearchParams(window.location.search).get('tipo');
    return tipo === 'tiendas' ? 'TIENDA' : tipo === 'vendedores' ? 'VENDEDORES' : 'RESTAURANTE';
  });
  const [sellers, setSellers] = useState<SellerDto[]>([]);
  // Cada recarga del panel también recarga las comisiones (p. ej. tras registrar un pago).
  const [loads, setLoads] = useState(0);
  const [creating, setCreating] = useState(false);
  const [suspending, setSuspending] = useState<PlatformRestaurantDto | null>(null);
  const [deleting, setDeleting] = useState<PlatformRestaurantDto | null>(null);
  // Negocios que ya no funcionan: se ven aparte, con «Archivados».
  const [archived, setArchived] = useState(false);
  const [resetDone, setResetDone] = useState<PlatformResetPasswordResponse | null>(null);
  const [billing, setBilling] = useState<PlatformRestaurantDto | null>(null);

  const load = useCallback(async () => {
    try {
      const [overview, list] = await Promise.all([
        platformFetch<PlatformOverviewDto>('/resumen'),
        platformFetch<SellerDto[]>('/vendedores'),
      ]);
      setData(overview);
      setSellers(list);
      setLoads((n) => n + 1);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401)
        navigate('/plataforma/login', { replace: true });
      else setError(errorMessage(e));
    }
  }, [navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = normalize(query.trim());
    if (!data) return [];
    const ofKind = data.restaurants.filter(
      (r) => r.businessType === kind && (r.archivedAt !== null) === archived,
    );
    if (!q) return ofKind;
    return ofKind.filter((r) =>
      normalize(
        [r.name, r.slug, r.ruc ?? '', ...r.owners.flatMap((o) => [o.name, o.email ?? ''])].join(
          ' ',
        ),
      ).includes(q),
    );
  }, [data, query, kind, archived]);

  const archivedCount =
    data?.restaurants.filter((r) => r.businessType === kind && r.archivedAt).length ?? 0;

  if (!session) return <Navigate to="/plataforma/login" replace />;

  function logout() {
    clearPlatformSession();
    navigate('/plataforma/login', { replace: true });
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-slate-800 bg-slate-950/95 px-4 py-2 backdrop-blur">
        <LogoMark className="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold leading-tight">Plataforma doGui</h1>
          <p className="truncate text-sm leading-tight text-slate-400">{session.admin.name}</p>
        </div>
        <Link to="/plataforma/trafo" className="btn-secondary px-4 text-base">
          <Activity className="h-5 w-5" aria-hidden />
          Trafo
        </Link>
        <button type="button" onClick={logout} className="btn-secondary px-4 text-base">
          <LogOut className="h-5 w-5" aria-hidden />
          Salir
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <ErrorText>{error}</ErrorText>
        {!data ? (
          <p className="text-slate-400">{error ? '' : 'Cargando…'}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <StatTile label="Ingreso mensual" value={formatCents(data.totals.mrrCents)}>
                <p className="text-sm text-slate-400">
                  planes pagados, sin IVA
                  {data.totals.trial > 0 && ` · ${data.totals.trial} en prueba`}
                  {data.totals.dueSoon > 0 && ` · ${data.totals.dueSoon} por vencer`}
                  {data.totals.expired > 0 && ` · ${data.totals.expired} vencidos`}
                </p>
              </StatTile>
              <StatTile label="Negocios" value={data.totals.restaurants}>
                <p className="text-sm text-slate-400">
                  {data.totals.active} activos
                  {data.totals.suspended > 0 && ` · ${data.totals.suspended} suspendidos`}
                  {data.totals.archived > 0 && ` · ${data.totals.archived} archivados`}
                </p>
              </StatTile>
              <StatTile label="Usuarios activos" value={data.totals.users}>
                <p className="text-sm text-slate-400">en todos los negocios</p>
              </StatTile>
              <StatTile label="Dueños" value={data.totals.owners}>
                <p className="text-sm text-slate-400">
                  {data.totals.ownersWithPin} con PIN ·{' '}
                  {data.totals.owners - data.totals.ownersWithPin} sin PIN
                </p>
              </StatTile>
              <StatTile label="Ventas del mes" value={formatCents(data.totals.salesMonthCents)}>
                <p className="text-sm text-slate-400">todos los negocios · {data.month}</p>
              </StatTile>
            </div>

            <BackupStatus last={data.lastBackup} />
            <BillingIssuerCard restaurants={data.restaurants} />

            <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Sección">
              {(
                [
                  ['RESTAURANTE', 'Restaurantes', 'Cocina, mesas, carta QR y caja', ChefHat],
                  ['TIENDA', 'Tiendas', 'Inventario, ventas y etiquetas', Boxes],
                  ['VENDEDORES', 'Vendedores', 'Códigos y negocios vendidos', BadgeDollarSign],
                ] as const
              ).map(([value, label, hint, Icon]) => {
                const on = kind === value;
                const count =
                  value === 'VENDEDORES'
                    ? sellers.filter((x) => x.active).length
                    : data.restaurants.filter((r) => r.businessType === value && !r.archivedAt)
                        .length;
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => {
                      setKind(value);
                      window.history.replaceState(
                        null,
                        '',
                        value === 'TIENDA'
                          ? '?tipo=tiendas'
                          : value === 'VENDEDORES'
                            ? '?tipo=vendedores'
                            : '?',
                      );
                    }}
                    className={`flex flex-col items-start gap-2 rounded-2xl p-2.5 text-left ring-2 transition-colors sm:flex-row sm:items-center sm:gap-3 sm:p-4 ${
                      on
                        ? 'bg-brand-500/15 ring-brand-500'
                        : 'bg-slate-900 ring-slate-800 hover:ring-slate-600'
                    }`}
                  >
                    <Icon className="h-7 w-7 shrink-0 text-brand-400 sm:h-8 sm:w-8" aria-hidden />
                    <span className="w-full min-w-0">
                      {/* En celular: nombre y número en dos líneas, sin la descripción. */}
                      <span className="block truncate text-[13px] font-bold sm:text-lg">
                        {label} <span className="block text-slate-400 sm:inline">({count})</span>
                      </span>
                      <span className="hidden truncate text-sm text-slate-400 sm:block">
                        {hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {kind === 'VENDEDORES' ? (
              <>
                <SellersSection sellers={sellers} onChanged={load} />
                <CommissionsSection refreshKey={loads} />
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="mr-auto text-xl font-bold">
                    {archived ? 'Archivados: ' : ''}
                    {kind === 'TIENDA' ? 'Tiendas' : 'Restaurantes'}
                  </h2>
                  {(archivedCount > 0 || archived) && (
                    <button
                      type="button"
                      className="btn-secondary px-4 text-base"
                      aria-pressed={archived}
                      onClick={() => setArchived((v) => !v)}
                    >
                      {archived ? (
                        <>
                          <ArchiveRestore className="h-5 w-5" aria-hidden />
                          Ver en uso
                        </>
                      ) : (
                        <>
                          <Archive className="h-5 w-5" aria-hidden />
                          Archivados ({archivedCount})
                        </>
                      )}
                    </button>
                  )}
                  <label className="relative min-w-[16rem] flex-1 sm:flex-none">
                    <span className="sr-only">Buscar restaurante, dueño o correo</span>
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500"
                      aria-hidden
                    />
                    <TextInput
                      value={query}
                      placeholder="Buscar restaurante, dueño o correo…"
                      onChange={(e) => setQuery(e.target.value)}
                      className="pl-10"
                    />
                  </label>
                  <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
                    <Plus className="h-5 w-5" aria-hidden />
                    Nuevo negocio
                  </button>
                </div>

                {shown.length === 0 ? (
                  <p className="rounded-2xl bg-slate-900 p-5 text-slate-400">
                    {query
                      ? 'Ningún negocio coincide con la búsqueda.'
                      : archived
                        ? 'No hay negocios archivados.'
                        : kind === 'TIENDA'
                          ? 'Aún no hay tiendas. Créala con «Nuevo negocio» → Tienda.'
                          : 'Aún no hay restaurantes.'}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {shown.map((r) => (
                      <RestaurantCard
                        key={r.id}
                        r={r}
                        adminName={session.admin.name}
                        onSuspend={() => setSuspending(r)}
                        onDelete={() => setDeleting(r)}
                        onBilling={() => setBilling(r)}
                        onReactivated={load}
                        onPasswordReset={setResetDone}
                      />
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
      </main>

      <CreateRestaurantModal
        open={creating}
        sellers={sellers.filter((x) => x.active)}
        defaultType={kind === 'TIENDA' ? 'TIENDA' : 'RESTAURANTE'}
        onClose={() => setCreating(false)}
        onCreated={load}
      />
      <ResetPasswordModal result={resetDone} onClose={() => setResetDone(null)} />
      <SubscriptionModal
        // El negocio actualizado tras cada cambio (la lista se recarga).
        restaurant={billing && (data?.restaurants.find((x) => x.id === billing.id) ?? billing)}
        sellers={sellers}
        onClose={() => setBilling(null)}
        onChanged={load}
      />
      <DeleteModal
        restaurant={deleting}
        onClose={() => setDeleting(null)}
        onDone={async () => {
          setDeleting(null);
          await load();
        }}
      />
      <SuspendModal
        restaurant={suspending}
        onClose={() => setSuspending(null)}
        onDone={async () => {
          setSuspending(null);
          await load();
        }}
      />
    </div>
  );
}

function RestaurantCard({
  r,
  adminName,
  onSuspend,
  onDelete,
  onBilling,
  onReactivated,
  onPasswordReset,
}: {
  r: PlatformRestaurantDto;
  adminName: string;
  onSuspend(): void;
  onDelete(): void;
  onBilling(): void;
  onReactivated(): Promise<void>;
  onPasswordReset(r: PlatformResetPasswordResponse): void;
}) {
  const action = useAction();
  const archived = r.archivedAt !== null;
  const suspended = r.suspendedAt !== null && !archived;
  // Suspendido por plan vencido: se reactiva registrando el pago, no con «Reactivar».
  const unpaid = suspended && r.suspendedReason === SUSPENSION_POR_PAGO;
  const totalUsers = ROLES.reduce((s, role) => s + r.users[role], 0);

  async function resetPassword(o: PlatformOwnerDto) {
    if (
      !window.confirm(
        `¿Restablecer la contraseña de ${o.name} (${o.email})?\n\nSe generará una nueva y se cerrarán sus sesiones abiertas. La actual deja de funcionar.`,
      )
    ) {
      return;
    }
    const res = await action.run(() =>
      platformFetch<PlatformResetPasswordResponse>(`/duenos/${o.id}/restablecer-clave`, {
        method: 'POST',
      }),
    );
    if (res) onPasswordReset(res);
  }

  /** Soporte: entra al negocio como su dueño (queda registrado en el negocio). */
  async function enter() {
    const res = await action.run(() =>
      platformFetch<PlatformEnterResponse>(`/restaurantes/${r.id}/entrar`, { method: 'POST' }),
    );
    if (!res) return;
    writeCachedMe(null);
    setSession(res);
    setSupport({ adminName, business: res.restaurantName });
    // Recarga completa: la app arranca con la sesión del dueño de este negocio.
    window.location.assign(homeFor('DUENO', res.businessType));
  }

  async function reactivate() {
    if (!window.confirm(`¿Reactivar «${r.name}»? Su personal podrá volver a entrar.`)) return;
    const ok = await action.run(() =>
      // La API responde 204 (sin cuerpo): se devuelve true para distinguirlo de un error.
      platformFetch(`/restaurantes/${r.id}/reactivar`, { method: 'POST' }).then(() => true),
    );
    if (ok) await onReactivated();
  }

  /** Ya no funciona: sin acceso y fuera de la lista (se puede restaurar). */
  async function archive() {
    if (
      !window.confirm(
        `¿Archivar «${r.name}»?\n\nNadie podrá entrar, sus pantallas se cerrarán y su carta y tienda online dejarán de atender. Sus datos se conservan y puedes restaurarlo cuando quieras.`,
      )
    ) {
      return;
    }
    const ok = await action.run(() =>
      platformFetch(`/restaurantes/${r.id}/archivar`, { method: 'POST' }).then(() => true),
    );
    if (ok) await onReactivated();
  }

  async function restore() {
    if (!window.confirm(`¿Restaurar «${r.name}»? Vuelve a la lista y su personal podrá entrar.`))
      return;
    const ok = await action.run(() =>
      platformFetch(`/restaurantes/${r.id}/restaurar`, { method: 'POST' }).then(() => true),
    );
    if (ok) await onReactivated();
  }

  return (
    <li
      className={`flex flex-col gap-4 rounded-2xl bg-slate-900 p-4 ${suspended ? 'ring-1 ring-red-500/40' : ''} ${archived ? 'opacity-90 ring-1 ring-slate-700' : ''}`}
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold">
            {r.name}
            {r.businessType === 'TIENDA' && (
              <span className="ml-2 rounded-full bg-sky-500/15 px-2 py-0.5 align-middle text-sm font-semibold text-sky-300">
                Tienda
              </span>
            )}
          </p>
          <p className="text-sm text-slate-400">
            {r.slug}
            {r.ruc && ` · RUC ${r.ruc}`} · desde {day(r.createdAt)}
          </p>
        </div>
        {archived ? (
          <span className="rounded-full bg-slate-700/60 px-2.5 py-0.5 text-sm font-semibold text-slate-200">
            <Archive className="mr-1 inline h-4 w-4 align-[-0.15em]" aria-hidden />
            Archivado
          </span>
        ) : suspended ? (
          <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-sm font-semibold text-[var(--viz-critical)]">
            <Ban className="mr-1 inline h-4 w-4 align-[-0.15em]" aria-hidden />
            Suspendido
          </span>
        ) : (
          <span className="rounded-full bg-green-500/15 px-2.5 py-0.5 text-sm font-semibold text-[var(--viz-good)]">
            <Check className="mr-1 inline h-4 w-4 align-[-0.15em]" aria-hidden />
            Activo
          </span>
        )}
      </div>

      <SubscriptionLine sub={r.subscription} />
      <p className="flex items-center gap-2 text-sm text-slate-400">
        <BadgeDollarSign className="h-4 w-4" aria-hidden />
        {r.seller ? (
          <span>
            Vendido por <span className="font-semibold text-slate-200">{r.seller.name}</span> (
            {r.seller.code})
          </span>
        ) : (
          'Sin vendedor'
        )}
      </p>

      {archived && (
        <p className="text-sm text-slate-300">
          Archivado el {when(r.archivedAt)} ·{' '}
          {r.subscriptionPayments > 0
            ? 'Pagó la suscripción: se conserva archivado para tu contabilidad y las comisiones.'
            : 'Nunca pagó la suscripción: puedes eliminarlo del todo.'}
        </p>
      )}

      {suspended && (
        <p className="text-sm text-red-200">
          Suspendido el {when(r.suspendedAt)}
          {r.suspendedReason && `: «${r.suspendedReason}»`}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto]">
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-semibold text-slate-300">
            Usuarios activos ({totalUsers})
            {r.inactiveUsers > 0 && (
              <span className="font-normal text-slate-500"> · {r.inactiveUsers} inactivos</span>
            )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ROLES.map((role) => (
              <span
                key={role}
                className="rounded-lg bg-slate-800 px-2 py-0.5 text-sm tabular-nums text-slate-200"
              >
                {ROLE_LABELS[role]}: {r.users[role]}
              </span>
            ))}
          </div>
          <p className="flex items-center gap-1.5 text-sm text-slate-400">
            <Monitor className="h-4 w-4" aria-hidden />
            {plural(r.devices, 'dispositivo vinculado', 'dispositivos vinculados')}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-semibold text-slate-300">Dueños</p>
          <ul className="flex flex-col gap-1.5">
            {r.owners.map((o) => (
              <li key={o.id} className="text-sm">
                <p className={`font-medium ${o.active ? '' : 'text-slate-500 line-through'}`}>
                  {o.name}
                </p>
                <p className="text-slate-400">
                  {o.email ?? 'sin correo'} ·{' '}
                  <span className={o.hasPin ? 'text-slate-200' : 'text-amber-300'}>
                    <KeyRound className="mr-0.5 inline h-3.5 w-3.5 align-[-0.1em]" aria-hidden />
                    {o.hasPin ? 'Con PIN' : 'Sin PIN'}
                  </span>{' '}
                  · último ingreso: {when(o.lastLoginAt)}
                </p>
                {o.email && (
                  <button
                    type="button"
                    className="mt-1 inline-flex min-h-touch items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-400 hover:bg-slate-800"
                    disabled={action.busy}
                    onClick={() => void resetPassword(o)}
                  >
                    <KeyRound className="h-4 w-4" aria-hidden />
                    Restablecer contraseña
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-1 md:text-right">
          <p className="text-sm font-semibold text-slate-300">Este mes</p>
          <p className="text-xl font-bold tabular-nums">
            {formatCents(r.activity.salesMonthCents)}
          </p>
          <p className="text-sm text-slate-400">{r.activity.ordersMonth} pedidos cobrados</p>
          <p className="text-sm text-slate-400">Último uso: {when(r.activity.lastActivityAt)}</p>
        </div>
      </div>

      <ErrorText>{action.error}</ErrorText>
      {archived ? (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn-secondary mr-auto px-4 text-base"
            disabled={action.busy}
            onClick={() => void restore()}
          >
            <ArchiveRestore className="h-5 w-5" aria-hidden />
            Restaurar
          </button>
          <button type="button" className="btn-secondary px-4 text-base" onClick={onBilling}>
            <CalendarClock className="h-5 w-5" aria-hidden />
            Suscripción
          </button>
          {r.subscriptionPayments === 0 && (
            <button
              type="button"
              className="btn px-4 text-base text-red-300 hover:bg-red-950"
              onClick={onDelete}
            >
              <Trash2 className="h-5 w-5" aria-hidden />
              Eliminar
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          {!suspended && r.owners.length > 0 && (
            <button
              type="button"
              className="btn-primary mr-auto px-4 text-base"
              disabled={action.busy}
              onClick={() => void enter()}
            >
              <LogIn className="h-5 w-5" aria-hidden />
              Entrar como dueño
            </button>
          )}
          <button
            type="button"
            className={`${unpaid ? 'btn-primary' : 'btn-secondary'} px-4 text-base`}
            onClick={onBilling}
          >
            <CalendarClock className="h-5 w-5" aria-hidden />
            {unpaid ? 'Registrar pago' : 'Suscripción'}
          </button>
          {unpaid ? null : suspended ? (
            <button
              type="button"
              className="btn-secondary px-4 text-base"
              disabled={action.busy}
              onClick={() => void reactivate()}
            >
              <RotateCcw className="h-5 w-5" aria-hidden />
              Reactivar
            </button>
          ) : (
            <button
              type="button"
              className="btn px-4 text-base text-red-300 hover:bg-red-950"
              onClick={onSuspend}
            >
              <Ban className="h-5 w-5" aria-hidden />
              Suspender
            </button>
          )}
          <button
            type="button"
            className="btn-secondary px-4 text-base"
            disabled={action.busy}
            onClick={() => void archive()}
          >
            <Archive className="h-5 w-5" aria-hidden />
            Archivar
          </button>
        </div>
      )}
    </li>
  );
}

/** Borra para siempre un negocio archivado: hay que escribir su nombre para confirmar. */
function DeleteModal({
  restaurant,
  onClose,
  onDone,
}: {
  restaurant: PlatformRestaurantDto | null;
  onClose(): void;
  onDone(): Promise<void>;
}) {
  const [name, setName] = useState('');
  const action = useAction();
  useEffect(() => {
    setName('');
    action.setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id]);
  const matches = restaurant !== null && name.trim() === restaurant.name.trim();

  async function confirm() {
    if (!restaurant) return;
    const ok = await action.run(() =>
      platformFetch(`/restaurantes/${restaurant.id}/eliminar`, {
        method: 'POST',
        body: { confirmName: name },
      }).then(() => true),
    );
    if (ok) await onDone();
  }

  return (
    <Modal
      open={restaurant !== null}
      title={`Eliminar «${restaurant?.name ?? ''}»`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary flex-1" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn flex-1 bg-red-700 text-white hover:bg-red-800"
            disabled={action.busy || !matches}
            onClick={() => void confirm()}
          >
            <Trash2 className="h-5 w-5" aria-hidden />
            Eliminar para siempre
          </button>
        </>
      }
    >
      <p className="text-slate-300">
        Se borran para siempre sus pedidos, ventas, carta, productos, fotos, usuarios y
        dispositivos. <span className="font-semibold text-red-200">No se puede deshacer.</span> Si
        el dueño tiene otros locales, su cuenta sigue funcionando para ellos.
      </p>
      <Field label="Escribe el nombre del negocio para confirmar" hint={restaurant?.name}>
        {(id) => (
          <TextInput
            id={id}
            value={name}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <ErrorText>{action.error}</ErrorText>
    </Modal>
  );
}

function SuspendModal({
  restaurant,
  onClose,
  onDone,
}: {
  restaurant: PlatformRestaurantDto | null;
  onClose(): void;
  onDone(): Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const action = useAction();
  useEffect(() => {
    setReason('');
    action.setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id]);

  async function confirm() {
    if (!restaurant) return;
    const ok = await action.run(() =>
      platformFetch(`/restaurantes/${restaurant.id}/suspender`, {
        method: 'POST',
        body: { reason: reason.trim() },
      }).then(() => true),
    );
    if (ok) await onDone();
  }

  return (
    <Modal
      open={restaurant !== null}
      title={`Suspender «${restaurant?.name ?? ''}»`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary flex-1" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn flex-1 bg-red-700 text-white hover:bg-red-800"
            disabled={action.busy || reason.trim().length < 3}
            onClick={() => void confirm()}
          >
            Suspender
          </button>
        </>
      }
    >
      <p className="text-slate-300">
        Nadie de este restaurante podrá entrar y sus pantallas abiertas se cerrarán. Sus datos se
        conservan y puedes reactivarlo cuando quieras.
      </p>
      <Field label="Motivo" hint="Lo verás en el panel. Ej.: falta de pago de noviembre.">
        {(id) => (
          <TextArea
            id={id}
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <ErrorText>{action.error}</ErrorText>
    </Modal>
  );
}

const EMPTY: PlatformCreateRestaurantRequest = {
  name: '',
  legalName: '',
  ruc: '',
  address: '',
  phone: '',
  ownerName: '',
  ownerEmail: '',
  ownerPin: '',
  businessType: 'RESTAURANTE',
  sellerId: '',
};

function CreateRestaurantModal({
  open,
  sellers,
  defaultType,
  onClose,
  onCreated,
}: {
  open: boolean;
  sellers: SellerDto[];
  defaultType: 'RESTAURANTE' | 'TIENDA';
  onClose(): void;
  onCreated(): Promise<void>;
}) {
  const [form, setForm] = useState(EMPTY);
  // Al abrir desde la pestaña Tiendas, el tipo ya viene elegido.
  useEffect(() => {
    if (open) setForm((f) => ({ ...f, businessType: defaultType }));
  }, [open, defaultType]);
  const [result, setResult] = useState<PlatformCreateRestaurantResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const action = useAction();

  function close() {
    setForm(EMPTY);
    setResult(null);
    setCopied(false);
    action.setError(null);
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = (v?: string) => v?.trim() || undefined;
    const res = await action.run(() =>
      platformFetch<PlatformCreateRestaurantResponse>('/restaurantes', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          legalName: clean(form.legalName),
          ruc: clean(form.ruc),
          address: clean(form.address),
          phone: clean(form.phone),
          ownerName: form.ownerName.trim(),
          ownerEmail: form.ownerEmail.trim(),
          ownerPin: clean(form.ownerPin),
          businessType: form.businessType,
          sellerId: form.sellerId || undefined,
        },
      }),
    );
    if (res) {
      setResult(res);
      await onCreated();
    }
  }

  const set = (k: keyof PlatformCreateRestaurantRequest) => (v: string) =>
    setForm({ ...form, [k]: v });

  if (result) {
    return (
      <Modal
        open={open}
        title="Restaurante creado"
        onClose={close}
        footer={
          <button type="button" className="btn-primary flex-1" onClick={close}>
            Listo
          </button>
        }
      >
        <p className="text-slate-300">
          {result.joinedExistingAccount
            ? 'Ese correo ya tenía cuenta en doGui: el local se agregó a ella. El dueño entra con su contraseña de siempre y elige el local.'
            : 'Entrega estos datos al dueño. La contraseña no se vuelve a mostrar.'}
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl bg-slate-950 p-4">
          <dt className="text-slate-400">Correo</dt>
          <dd className="break-all font-semibold">{result.ownerEmail}</dd>
          {result.generatedPassword && (
            <>
              <dt className="text-slate-400">Contraseña</dt>
              <dd className="flex items-center gap-2">
                <code className="text-lg font-bold tracking-wide">{result.generatedPassword}</code>
                <button
                  type="button"
                  className="btn-secondary min-h-11 px-3 text-sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(result.generatedPassword!).then(
                      () => setCopied(true),
                      () => undefined,
                    );
                  }}
                >
                  {copied ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                  {copied ? 'Copiada' : 'Copiar'}
                </button>
              </dd>
            </>
          )}
          <dt className="text-slate-400">Identificador</dt>
          <dd>{result.slug}</dd>
        </dl>
        <p className="text-sm text-slate-400">
          El dueño entra con su correo, cambia la contraseña en Administrar → Usuarios y arma su
          menú, mesas y empleados.
        </p>
      </Modal>
    );
  }

  return (
    <Modal open={open} title="Nuevo negocio" onClose={close}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="font-semibold">Tipo de negocio</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['RESTAURANTE', 'Restaurante', 'Mesas, cocina, carta QR y caja'],
                ['TIENDA', 'Tienda', 'Inventario, tallas y colores, etiquetas'],
              ] as const
            ).map(([value, label, hint]) => (
              <button
                key={value}
                type="button"
                aria-pressed={form.businessType === value}
                onClick={() => setForm({ ...form, businessType: value })}
                className={`flex flex-col items-start rounded-xl p-3 text-left ring-2 ${
                  form.businessType === value ? 'ring-brand-500' : 'ring-slate-700'
                }`}
              >
                <span className="font-bold">{label}</span>
                <span className="text-sm text-slate-400">{hint}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <Field
          label={form.businessType === 'TIENDA' ? 'Nombre de la tienda' : 'Nombre del restaurante'}
        >
          {(id) => (
            <TextInput id={id} value={form.name} onChange={(e) => set('name')(e.target.value)} />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="RUC (opcional)">
            {(id) => (
              <TextInput
                id={id}
                inputMode="numeric"
                value={form.ruc}
                onChange={(e) => set('ruc')(e.target.value)}
              />
            )}
          </Field>
          <Field label="Teléfono (opcional)">
            {(id) => (
              <TextInput
                id={id}
                inputMode="tel"
                value={form.phone}
                onChange={(e) => set('phone')(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Razón social (opcional)" hint="Si se deja vacía, se usa el nombre.">
          {(id) => (
            <TextInput
              id={id}
              value={form.legalName}
              onChange={(e) => set('legalName')(e.target.value)}
            />
          )}
        </Field>
        <Field label="Dirección (opcional)">
          {(id) => (
            <TextInput
              id={id}
              value={form.address}
              onChange={(e) => set('address')(e.target.value)}
            />
          )}
        </Field>
        <hr className="border-slate-800" />
        <Field label="Nombre del dueño">
          {(id) => (
            <TextInput
              id={id}
              value={form.ownerName}
              onChange={(e) => set('ownerName')(e.target.value)}
            />
          )}
        </Field>
        <Field label="Correo del dueño" hint="Con este correo inicia sesión.">
          {(id) => (
            <TextInput
              id={id}
              type="email"
              inputMode="email"
              value={form.ownerEmail}
              onChange={(e) => set('ownerEmail')(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="PIN del dueño (opcional)"
          hint="4 dígitos, para entrar rápido en dispositivos vinculados."
        >
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              maxLength={4}
              value={form.ownerPin}
              onChange={(e) => set('ownerPin')(e.target.value.replace(/\D/g, ''))}
            />
          )}
        </Field>
        <Field
          label="Vendedor (opcional)"
          hint="Quien hizo la venta: el negocio queda a su nombre para su comisión."
        >
          {(id) => (
            <Select
              id={id}
              value={form.sellerId}
              onChange={(e) => setForm({ ...form, sellerId: e.target.value })}
            >
              <option value="">Sin vendedor</option>
              {sellers.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.code})
                </option>
              ))}
            </Select>
          )}
        </Field>
        <p className="text-sm text-slate-400">
          Se generará una contraseña temporal para el dueño. Empieza con 15 días de prueba gratis.
        </p>
        <ErrorText>{action.error}</ErrorText>
        <div className="flex gap-3">
          <button type="button" className="btn-secondary flex-1" onClick={close}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn-primary flex-1"
            disabled={
              action.busy || !form.name.trim() || !form.ownerName.trim() || !form.ownerEmail.trim()
            }
          >
            Crear negocio
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ResetPasswordModal({
  result,
  onClose,
}: {
  result: PlatformResetPasswordResponse | null;
  onClose(): void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [result]);
  return (
    <Modal
      open={result !== null}
      title="Contraseña restablecida"
      onClose={onClose}
      footer={
        <button type="button" className="btn-primary flex-1" onClick={onClose}>
          Listo
        </button>
      }
    >
      {result && (
        <>
          <p className="text-slate-300">
            Entrega esta contraseña a {result.ownerName} ({result.restaurantName}). No se vuelve a
            mostrar.
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl bg-slate-950 p-4">
            <dt className="text-slate-400">Correo</dt>
            <dd className="break-all font-semibold">{result.email}</dd>
            <dt className="text-slate-400">Contraseña</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <code className="text-lg font-bold tracking-wide">{result.generatedPassword}</code>
              <button
                type="button"
                className="btn-secondary min-h-11 px-3 text-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(result.generatedPassword).then(
                    () => setCopied(true),
                    () => undefined,
                  );
                }}
              >
                {copied ? (
                  <Check className="h-4 w-4" aria-hidden />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden />
                )}
                {copied ? 'Copiada' : 'Copiar'}
              </button>
            </dd>
          </dl>
          <p className="text-sm text-slate-400">
            {result.sessionsClosed > 0
              ? result.sessionsClosed === 1
                ? 'Se cerró 1 sesión abierta. '
                : `Se cerraron ${result.sessionsClosed} sesiones abiertas. `
              : ''}
            El dueño puede cambiarla en Administrar → Usuarios.
          </p>
        </>
      )}
    </Modal>
  );
}

/** Último respaldo de la base de datos, con alerta si pasó más de un día. */
function BackupStatus({ last }: { last: PlatformOverviewDto['lastBackup'] }) {
  const ageHours = last ? (Date.now() - new Date(last.at).getTime()) / 3_600_000 : null;
  const stale = ageHours === null || ageHours > 26;
  return (
    <div
      role={stale ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-2xl p-4 ${
        stale ? 'bg-amber-500/10 ring-1 ring-amber-500/40' : 'bg-slate-900'
      }`}
    >
      <DatabaseBackup
        className={`mt-0.5 h-5 w-5 shrink-0 ${stale ? 'text-amber-300' : 'text-[var(--viz-good)]'}`}
        aria-hidden
      />
      <div className="text-sm">
        {last ? (
          <p className={stale ? 'font-semibold text-amber-200' : 'text-slate-200'}>
            Último respaldo: {when(last.at)} · {(last.sizeBytes / 1024 / 1024).toFixed(1)} MB
            {stale && ' — hace más de un día'}
          </p>
        ) : (
          <p className="font-semibold text-amber-200">Aún no hay respaldos registrados.</p>
        )}
        {stale && (
          <p className="text-slate-300">
            El servidor saca un respaldo cada día a las 3:00. Si este aviso sigue, revisa en el
            servidor <code>/var/log/dogui-respaldo.log</code>.
          </p>
        )}
      </div>
    </div>
  );
}
