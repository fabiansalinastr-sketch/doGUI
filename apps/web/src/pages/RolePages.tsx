import { AppShell, ComingSoon } from '@/components/AppShell';

export function MeseroPage() {
  return (
    <AppShell title="Mesas">
      <ComingSoon what="Mesas y pedidos" stage={5} />
    </AppShell>
  );
}

export function CocinaPage() {
  return (
    <AppShell title="Cocina">
      <ComingSoon what="Pantalla de cocina por estación" stage={6} />
    </AppShell>
  );
}

export function CajaPage() {
  return (
    <AppShell title="Caja">
      <ComingSoon what="Cobros, apertura y cierre de caja" stage={8} />
    </AppShell>
  );
}
