import { AppShell } from '@/components/AppShell';
import { DeliveryPage } from '../tienda/DeliveryPage';

/** Pestaña Delivery del restaurante: la misma vista que la de la tienda, con sus pedidos online. */
export function DeliveryRestaurantePage() {
  return (
    <AppShell title="Delivery">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <DeliveryPage kind="RESTAURANTE" />
      </div>
    </AppShell>
  );
}
