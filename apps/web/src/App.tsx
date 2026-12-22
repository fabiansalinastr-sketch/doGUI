import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { AppThemeSync } from './components/AppThemeSync';
import { AutoLock } from './auth/AutoLock';
import { HomeRedirect, RequireAuth } from './auth/RequireAuth';
import { useAuth } from './auth/useAuth';
import { ConnectionBanner } from './components/ConnectionBanner';
import { ReadyNotifier } from './components/ReadyNotifier';
import { enablePush } from './lib/push';
import { LoginPage } from './pages/LoginPage';
import { NoEncontradoPage } from './pages/NoEncontradoPage';
import { PinPage } from './pages/PinPage';
import { LocalesPage } from './pages/LocalesPage';
import { DevicesSection } from './components/DevicesSection';

// Cada pantalla se descarga cuando se abre (el cliente de la carta no baja la caja ni el panel).
const CartaPage = lazy(() =>
  import('./pages/carta/CartaPage').then((m) => ({ default: m.CartaPage })),
);
const PrivacidadPage = lazy(() =>
  import('./pages/PrivacidadPage').then((m) => ({ default: m.PrivacidadPage })),
);
const AdminCustomersPage = lazy(() =>
  import('./pages/admin/AdminCustomersPage').then((m) => ({ default: m.AdminCustomersPage })),
);
const AdminLayout = lazy(() =>
  import('./pages/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })),
);
const AdminHome = lazy(() =>
  import('./pages/admin/AdminLayout').then((m) => ({ default: m.AdminHome })),
);
const AdminMenuPage = lazy(() =>
  import('./pages/admin/AdminMenuPage').then((m) => ({ default: m.AdminMenuPage })),
);
const AdminSettingsPage = lazy(() =>
  import('./pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })),
);
const AdminSriPage = lazy(() =>
  import('./pages/admin/AdminSriPage').then((m) => ({ default: m.AdminSriPage })),
);
const AdminCocinaPage = lazy(() =>
  import('./pages/admin/AdminCocinaPage').then((m) => ({ default: m.AdminCocinaPage })),
);
const AdminStationsPage = lazy(() =>
  import('./pages/admin/AdminStationsPage').then((m) => ({ default: m.AdminStationsPage })),
);
const AdminTablesPage = lazy(() =>
  import('./pages/admin/AdminTablesPage').then((m) => ({ default: m.AdminTablesPage })),
);
const QrPostersPage = lazy(() =>
  import('./pages/admin/QrPostersPage').then((m) => ({ default: m.QrPostersPage })),
);
const AdminUsersPage = lazy(() =>
  import('./pages/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })),
);
const PanelPage = lazy(() => import('./pages/PanelPage').then((m) => ({ default: m.PanelPage })));
const PlatformLoginPage = lazy(() =>
  import('./pages/plataforma/PlatformPages').then((m) => ({ default: m.PlatformLoginPage })),
);
const PlatformPage = lazy(() =>
  import('./pages/plataforma/PlatformPages').then((m) => ({ default: m.PlatformPage })),
);
const TelemetriaPage = lazy(() =>
  import('./pages/plataforma/TelemetriaPage').then((m) => ({ default: m.TelemetriaPage })),
);
const OrderComposerPage = lazy(() =>
  import('./pages/mesero/OrderComposerPage').then((m) => ({ default: m.OrderComposerPage })),
);
const PendingPage = lazy(() =>
  import('./pages/mesero/PendingPage').then((m) => ({ default: m.PendingPage })),
);
const TablePage = lazy(() =>
  import('./pages/mesero/TablePage').then((m) => ({ default: m.TablePage })),
);
const TablesPage = lazy(() =>
  import('./pages/mesero/TablesPage').then((m) => ({ default: m.TablesPage })),
);
const KdsPage = lazy(() => import('./pages/cocina/KdsPage').then((m) => ({ default: m.KdsPage })));
const BillPage = lazy(() => import('./pages/caja/BillPage').then((m) => ({ default: m.BillPage })));
const CajaPage = lazy(() => import('./pages/caja/CajaPage').then((m) => ({ default: m.CajaPage })));
const CashClosePage = lazy(() =>
  import('./pages/caja/CashSessionPages').then((m) => ({ default: m.CashClosePage })),
);
const CashOpenPage = lazy(() =>
  import('./pages/caja/CashSessionPages').then((m) => ({ default: m.CashOpenPage })),
);
const InvoicePrintPage = lazy(() =>
  import('./pages/caja/InvoicePrintPage').then((m) => ({ default: m.InvoicePrintPage })),
);
const InvoiceListPage = lazy(() =>
  import('./pages/caja/InvoiceListPage').then((m) => ({ default: m.InvoiceListPage })),
);
const MenuPage = lazy(() => import('./pages/RolePages').then((m) => ({ default: m.MenuPage })));
const VincularPage = lazy(() =>
  import('./pages/VincularPage').then((m) => ({ default: m.VincularPage })),
);
const EntradaPage = lazy(() =>
  import('./pages/tienda/EntradaPage').then((m) => ({ default: m.EntradaPage })),
);
const EtiquetasPage = lazy(() =>
  import('./pages/tienda/EtiquetasPage').then((m) => ({ default: m.EtiquetasPage })),
);
const ProductoPage = lazy(() =>
  import('./pages/tienda/ProductoPage').then((m) => ({ default: m.ProductoPage })),
);
const ProductosPage = lazy(() =>
  import('./pages/tienda/ProductosPage').then((m) => ({ default: m.ProductosPage })),
);
const TiendaLayout = lazy(() =>
  import('./pages/tienda/TiendaLayout').then((m) => ({ default: m.TiendaLayout })),
);
const TiendaResumenPage = lazy(() =>
  import('./pages/tienda/TiendaResumenPage').then((m) => ({ default: m.TiendaResumenPage })),
);
const PedidosWebPage = lazy(() =>
  import('./pages/tienda/PedidosWebPage').then((m) => ({ default: m.PedidosWebPage })),
);
const DeliveryPage = lazy(() =>
  import('./pages/tienda/DeliveryPage').then((m) => ({ default: m.DeliveryPage })),
);
const ApartadosPage = lazy(() =>
  import('./pages/tienda/ApartadosPage').then((m) => ({ default: m.ApartadosPage })),
);
const RepartoPage = lazy(() =>
  import('./pages/reparto/RepartoPage').then((m) => ({ default: m.RepartoPage })),
);
const PedidosOnlinePage = lazy(() =>
  import('./pages/pedidos-web/PedidosOnlinePage').then((m) => ({ default: m.PedidosOnlinePage })),
);
const DeliveryRestaurantePage = lazy(() =>
  import('./pages/pedidos-web/DeliveryRestaurantePage').then((m) => ({
    default: m.DeliveryRestaurantePage,
  })),
);
const PedirPage = lazy(() =>
  import('./pages/carta/PedirPage').then((m) => ({ default: m.PedirPage })),
);
const PedidoWebPage = lazy(() =>
  import('./pages/carta/PedidoWebPage').then((m) => ({ default: m.PedidoWebPage })),
);
const TiendaOnlinePage = lazy(() =>
  import('./pages/tienda/TiendaOnlinePage').then((m) => ({ default: m.TiendaOnlinePage })),
);
const VenderPage = lazy(() =>
  import('./pages/tienda/VenderPage').then((m) => ({ default: m.VenderPage })),
);
const VentaPage = lazy(() =>
  import('./pages/tienda/VentaPage').then((m) => ({ default: m.VentaPage })),
);
const VentasPage = lazy(() =>
  import('./pages/tienda/VentasPage').then((m) => ({ default: m.VentasPage })),
);
const PedidoPublicoPage = lazy(() =>
  import('./pages/tienda-online/PedidoPublicoPage').then((m) => ({ default: m.PedidoPublicoPage })),
);
const ApartadoPublicoPage = lazy(() =>
  import('./pages/tienda-online/ApartadoPublicoPage').then((m) => ({
    default: m.ApartadoPublicoPage,
  })),
);
const TiendaPublicaPage = lazy(() =>
  import('./pages/tienda-online/TiendaPublicaPage').then((m) => ({ default: m.TiendaPublicaPage })),
);

export function App() {
  const { pathname } = useLocation();
  // Carta QR del cliente y aviso de privacidad (lo abre el cliente desde cualquier pedido online):
  // sin sesión, sin avisos del personal ni bloqueo por inactividad.
  if (pathname.startsWith('/m/') || pathname === '/privacidad') {
    return (
      <Suspense
        fallback={<Cargando text={pathname.startsWith('/m/') ? 'Abriendo la carta…' : undefined} />}
      >
        <Routes>
          <Route path="/privacidad" element={<PrivacidadPage />} />
          <Route path="/m/:token" element={<CartaPage />} />
        </Routes>
      </Suspense>
    );
  }
  // Tienda online del cliente (QR de la tienda): tampoco usa sesión.
  if (pathname.startsWith('/t/') || pathname.startsWith('/pedir/')) {
    return (
      <Suspense
        fallback={
          <Cargando
            text={pathname.startsWith('/t/') ? 'Cargando la tienda…' : 'Abriendo la carta…'}
          />
        }
      >
        <Routes>
          <Route path="/t/:slug" element={<TiendaPublicaPage />} />
          <Route path="/t/:slug/pedido/:token" element={<PedidoPublicoPage />} />
          <Route path="/t/:slug/apartado/:token" element={<ApartadoPublicoPage />} />
          <Route path="/pedir/:slug" element={<PedirPage />} />
          <Route path="/pedir/:slug/pedido/:token" element={<PedidoWebPage />} />
        </Routes>
      </Suspense>
    );
  }
  return (
    <AuthProvider>
      <AppThemeSync />
      <div className="flex min-h-dvh flex-col">
        <ConnectionBanner />
        <WaiterAlerts />
        <AutoLock />
        <Suspense fallback={<Cargando />}>
          <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/pin" element={<PinPage />} />
            {/* Administración de doGui: sesión aparte, no depende de un restaurante. */}
            <Route path="/plataforma/login" element={<PlatformLoginPage />} />
            <Route path="/plataforma" element={<PlatformPage />} />
            <Route path="/plataforma/trafo" element={<TelemetriaPage />} />
            <Route
              path="/vincular"
              element={
                <RequireAuth roles={['DUENO']}>
                  <VincularPage />
                </RequireAuth>
              }
            />
            <Route
              path="/locales"
              element={
                <RequireAuth roles={['DUENO']}>
                  <LocalesPage />
                </RequireAuth>
              }
            />
            <Route
              path="/panel"
              element={
                <RequireAuth roles={['DUENO']}>
                  <PanelPage />
                </RequireAuth>
              }
            />
            {/* Tienda: inventario y productos (negocios de tipo TIENDA). */}
            <Route
              path="/tienda/etiquetas"
              element={
                <RequireAuth roles={['DUENO']}>
                  <EtiquetasPage />
                </RequireAuth>
              }
            />
            <Route
              path="/tienda/venta/:id"
              element={
                <RequireAuth roles={['CAJERO']}>
                  <VentaPage />
                </RequireAuth>
              }
            />
            <Route
              path="/tienda"
              element={
                <RequireAuth roles={['CAJERO', 'VENDEDOR']}>
                  <TiendaLayout />
                </RequireAuth>
              }
            >
              <Route
                path="vendedor"
                element={
                  <RequireAuth roles={['VENDEDOR']}>
                    <VenderPage seller />
                  </RequireAuth>
                }
              />
              {/* Caja y dueño (el vendedor va a su pantalla). */}
              <Route
                path="vender"
                element={
                  <RequireAuth roles={['CAJERO']}>
                    <VenderPage />
                  </RequireAuth>
                }
              />
              <Route
                path="ventas"
                element={
                  <RequireAuth roles={['CAJERO']}>
                    <VentasPage />
                  </RequireAuth>
                }
              />
              <Route
                path="pedidos"
                element={
                  <RequireAuth roles={['CAJERO']}>
                    <PedidosWebPage />
                  </RequireAuth>
                }
              />
              <Route
                path="delivery"
                element={
                  <RequireAuth roles={['CAJERO']}>
                    <DeliveryPage />
                  </RequireAuth>
                }
              />
              <Route
                path="apartados"
                element={
                  <RequireAuth roles={['CAJERO']}>
                    <ApartadosPage />
                  </RequireAuth>
                }
              />
              <Route
                path="online"
                element={
                  <RequireAuth roles={['DUENO']}>
                    <TiendaOnlinePage />
                  </RequireAuth>
                }
              />
              {/* Solo el dueño: inventario y resumen. */}
              <Route
                index
                element={
                  <RequireAuth roles={['DUENO']}>
                    <TiendaResumenPage />
                  </RequireAuth>
                }
              />
              <Route
                path="productos"
                element={
                  <RequireAuth roles={['DUENO']}>
                    <ProductosPage />
                  </RequireAuth>
                }
              />
              <Route
                path="productos/:id"
                element={
                  <RequireAuth roles={['DUENO']}>
                    <ProductoPage />
                  </RequireAuth>
                }
              />
              <Route
                path="entrada"
                element={
                  <RequireAuth roles={['DUENO']}>
                    <EntradaPage />
                  </RequireAuth>
                }
              />
            </Route>
            <Route
              path="/admin/carteles-qr"
              element={
                <RequireAuth roles={['DUENO']}>
                  <QrPostersPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireAuth roles={['DUENO']}>
                  <AdminLayout />
                </RequireAuth>
              }
            >
              <Route index element={<AdminHome />} />
              <Route path="menu" element={<AdminMenuPage />} />
              <Route path="estaciones" element={<AdminStationsPage />} />
              <Route path="mesas" element={<AdminTablesPage />} />
              <Route path="usuarios" element={<AdminUsersPage />} />
              <Route path="dispositivos" element={<DevicesSection />} />
              <Route path="clientes" element={<AdminCustomersPage />} />
              <Route path="ajustes" element={<AdminSettingsPage />} />
              <Route path="sri" element={<AdminSriPage />} />
              <Route path="cocina" element={<AdminCocinaPage />} />
              <Route path="pedidos-online" element={<TiendaOnlinePage kind="RESTAURANTE" />} />
            </Route>
            <Route
              path="/mesero"
              element={
                <RequireAuth roles={['MESERO']}>
                  <TablesPage />
                </RequireAuth>
              }
            />
            <Route
              path="/mesero/menu"
              element={
                <RequireAuth roles={['MESERO']}>
                  <MenuPage />
                </RequireAuth>
              }
            />
            <Route
              path="/mesero/pendientes"
              element={
                <RequireAuth roles={['MESERO']}>
                  <PendingPage />
                </RequireAuth>
              }
            />
            <Route
              path="/mesero/mesa/:tableId"
              element={
                <RequireAuth roles={['MESERO']}>
                  <TablePage />
                </RequireAuth>
              }
            />
            <Route
              path="/mesero/mesa/:tableId/agregar"
              element={
                <RequireAuth roles={['MESERO']}>
                  <OrderComposerPage />
                </RequireAuth>
              }
            />
            <Route
              path="/delivery"
              element={
                <RequireAuth roles={['CAJERO', 'MESERO']}>
                  <DeliveryRestaurantePage />
                </RequireAuth>
              }
            />
            <Route
              path="/pedidos-web"
              element={
                <RequireAuth roles={['CAJERO', 'MESERO']}>
                  <PedidosOnlinePage />
                </RequireAuth>
              }
            />
            <Route
              path="/reparto"
              element={
                <RequireAuth roles={['REPARTIDOR', 'CAJERO', 'MESERO']}>
                  <RepartoPage />
                </RequireAuth>
              }
            />
            <Route
              path="/cocina"
              element={
                <RequireAuth roles={['COCINA']}>
                  <KdsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/caja"
              element={
                <RequireAuth roles={['CAJERO']}>
                  <CajaPage />
                </RequireAuth>
              }
            />
            <Route
              path="/caja/apertura"
              element={
                <RequireAuth roles={['CAJERO']}>
                  <CashOpenPage />
                </RequireAuth>
              }
            />
            <Route
              path="/caja/cierre"
              element={
                <RequireAuth roles={['CAJERO']}>
                  <CashClosePage />
                </RequireAuth>
              }
            />
            <Route
              path="/caja/cuenta/:orderId"
              element={
                <RequireAuth roles={['CAJERO']}>
                  <BillPage />
                </RequireAuth>
              }
            />
            <Route
              path="/caja/comprobantes"
              element={
                <RequireAuth roles={['CAJERO']}>
                  <InvoiceListPage />
                </RequireAuth>
              }
            />
            <Route
              path="/comprobante/:id"
              element={
                <RequireAuth roles={['CAJERO']}>
                  <InvoicePrintPage />
                </RequireAuth>
              }
            />
            <Route path="*" element={<NoEncontradoPage />} />
          </Routes>
        </Suspense>
      </div>
    </AuthProvider>
  );
}

/**
 * Avisos de "plato listo" para meseros (y el dueño), en cualquier pantalla, y registro de los
 * avisos al celular de quien tenga la sesión abierta.
 */
function WaiterAlerts() {
  const { me } = useAuth();
  const userId = me?.user.id;
  // Avisos al celular: si este navegador ya dio permiso, queda a nombre de quien entró.
  useEffect(() => {
    if (userId) void enablePush().catch(() => undefined);
  }, [userId]);
  const role = me?.user.role;
  return role === 'MESERO' || role === 'DUENO' || role === 'SUPERVISOR' ? <ReadyNotifier /> : null;
}

/** Mientras se descarga una pantalla (normalmente un instante). */
function Cargando({ text = 'Cargando…' }: { text?: string }) {
  return <p className="p-6 text-center text-slate-400">{text}</p>;
}
