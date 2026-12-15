import { Bike, ChefHat, NotebookPen, Settings2, Wallet } from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { CashHistory } from './panel/CashHistory';
import { ConsolidatedSection } from './panel/ConsolidatedSection';
import { KitchenSection } from './panel/KitchenSection';
import { LiveSection } from './panel/LiveSection';
import { PeriodSection } from './panel/PeriodSection';
import { localesOf } from '@/auth/locales';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { DevicesSection } from '@/components/DevicesSection';
import { KitchenLowAlert } from '@/components/KitchenLowAlert';

const VIEWS = [
  { to: '/admin', label: 'Administrar', Icon: Settings2 },
  { to: '/mesero', label: 'Mesero', Icon: NotebookPen },
  { to: '/cocina', label: 'Cocina', Icon: ChefHat },
  { to: '/caja', label: 'Caja', Icon: Wallet },
  { to: '/delivery', label: 'Delivery', Icon: Bike },
];

const TABS = [
  { id: 'ventas', label: 'Ventas' },
  { id: 'cocina', label: 'Cocina' },
  { id: 'caja', label: 'Cierres de caja' },
  { id: 'dispositivos', label: 'Dispositivos' },
  { id: 'locales', label: 'Mis locales' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function PanelPage() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  // El panel de restaurante no aplica a una tienda: su inicio es /tienda.
  if (me?.restaurant.businessType === 'TIENDA') return <Navigate to="/tienda" replace />;
  // «Mis locales» (consolidado) solo aparece si la cuenta tiene más de un local.
  const tabs = TABS.filter((t) => t.id !== 'locales' || localesOf(me).length > 1);
  const tab: TabId = tabs.find((t) => t.id === params.get('vista'))?.id ?? 'ventas';
  return (
    <AppShell title="Panel del dueño">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <nav className="grid grid-cols-5 gap-2 sm:flex sm:flex-wrap" aria-label="Vistas por rol">
          {VIEWS.map(({ to, label, Icon }) => (
            <Link
              key={to}
              to={to}
              className="btn-secondary h-16 flex-col gap-1 px-1 text-[13px] tracking-tight sm:h-auto sm:flex-row sm:gap-2 sm:px-4 sm:text-base"
            >
              <Icon className="h-5 w-5 shrink-0 text-slate-300" aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <KitchenLowAlert />
        <div
          role="tablist"
          aria-label="Secciones del panel"
          className="flex gap-1 overflow-x-auto border-b border-slate-800"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === tab}
              onClick={() => setParams(t.id === 'ventas' ? {} : { vista: t.id }, { replace: true })}
              className={`-mb-px min-h-touch whitespace-nowrap border-b-2 px-3 text-base font-semibold transition-colors sm:px-4 ${
                t.id === tab
                  ? 'border-brand-500 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'ventas' && (
          <>
            <LiveSection />
            <PeriodSection />
          </>
        )}
        {tab === 'cocina' && <KitchenSection />}
        {tab === 'caja' && <CashHistory />}
        {tab === 'dispositivos' && <DevicesSection />}
        {tab === 'locales' && <ConsolidatedSection />}
      </div>
    </AppShell>
  );
}
