import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CartaPage } from './pages/carta/CartaPage';
import { PrivacidadPage } from './pages/PrivacidadPage';
import { AdminCustomersPage } from './pages/admin/AdminCustomersPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminMenuPage } from './pages/admin/AdminMenuPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminSriPage } from './pages/admin/AdminSriPage';
import { AdminCocinaPage } from './pages/admin/AdminCocinaPage';
import { AdminStationsPage } from './pages/admin/AdminStationsPage';
import { AdminTablesPage } from './pages/admin/AdminTablesPage';
import { QrPostersPage } from './pages/admin/QrPostersPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AuthProvider } from './auth/AuthProvider';
import { AutoLock } from './auth/AutoLock';
import { HomeRedirect, RequireAuth } from './auth/RequireAuth';
import { useAuth } from './auth/useAuth';
import { ConnectionBanner } from './components/ConnectionBanner';
import { ReadyNotifier } from './components/ReadyNotifier';
import { LoginPage } from './pages/LoginPage';
import { NoEncontradoPage } from './pages/NoEncontradoPage';
import { PanelPage } from './pages/PanelPage';
import { PinPage } from './pages/PinPage';
import { PlatformLoginPage, PlatformPage } from './pages/plataforma/PlatformPages';
import { OrderComposerPage } from './pages/mesero/OrderComposerPage';
import { PendingPage } from './pages/mesero/PendingPage';
import { TablePage } from './pages/mesero/TablePage';
import { TablesPage } from './pages/mesero/TablesPage';
import { KdsPage } from './pages/cocina/KdsPage';
import { BillPage } from './pages/caja/BillPage';
import { CajaPage } from './pages/caja/CajaPage';
import { CashClosePage, CashOpenPage } from './pages/caja/CashSessionPages';
import { InvoicePrintPage } from './pages/caja/InvoicePrintPage';
import { InvoiceListPage } from './pages/caja/InvoiceListPage';
import { MenuPage } from './pages/RolePages';
import { VincularPage } from './pages/VincularPage';
import { EntradaPage } from './pages/tienda/EntradaPage';
import { EtiquetasPage } from './pages/tienda/EtiquetasPage';
import { ProductoPage } from './pages/tienda/ProductoPage';
import { ProductosPage } from './pages/tienda/ProductosPage';
import { TiendaLayout } from './pages/tienda/TiendaLayout';
import { TiendaResumenPage } from './pages/tienda/TiendaResumenPage';
import { PedidosWebPage } from './pages/tienda/PedidosWebPage';
import { DeliveryPage } from './pages/tienda/DeliveryPage';
import { ApartadosPage } from './pages/tienda/ApartadosPage';
import { RepartoPage } from './pages/reparto/RepartoPage';
import { DevicesSection } from './components/DevicesSection';
import { PedidosOnlinePage } from './pages/pedidos-web/PedidosOnlinePage';
import { DeliveryRestaurantePage } from './pages/pedidos-web/DeliveryRestaurantePage';
import { PedirPage } from './pages/carta/PedirPage';
import { PedidoWebPage } from './pages/carta/PedidoWebPage';
import { TiendaOnlinePage } from './pages/tienda/TiendaOnlinePage';
import { VenderPage } from './pages/tienda/VenderPage';
import { VentaPage } from './pages/tienda/VentaPage';
import { VentasPage } from './pages/tienda/VentasPage';
import { PedidoPublicoPage } from './pages/tienda-online/PedidoPublicoPage';
import { TiendaPublicaPage } from './pages/tienda-online/TiendaPublicaPage';

export function App() {
  const { pathname } = useLocation();
  // Carta QR del cliente: sin sesión, sin avisos del personal ni bloqueo por inactividad.
  if (pathname.startsWith('/m/')) {
    return (
      <Routes>
        <Route path="/privacidad" element={<PrivacidadPage />} />
        <Route path="/m/:token" element={<CartaPage />} />
      </Routes>
    );
  }
  // Tienda online del cliente (QR de la tienda): tampoco usa sesión.
  if (pathname.startsWith('/t/') || pathname.startsWith('/pedir/')) {
    return (
      <Routes>
        <Route path="/t/:slug" element={<TiendaPublicaPage />} />
        <Route path="/t/:slug/pedido/:token" element={<PedidoPublicoPage />} />
        <Route path="/pedir/:slug" element={<PedirPage />} />
        <Route path="/pedir/:slug/pedido/:token" element={<PedidoWebPage />} />
      </Routes>
    );
  }
  return (
    <AuthProvider>
      <div className="flex min-h-screen flex-col">
        <ConnectionBanner />
        <WaiterAlerts />
        <AutoLock />
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/pin" element={<PinPage />} />
          {/* Administración de doGui: sesión aparte, no depende de un restaurante. */}
          <Route path="/plataforma/login" element={<PlatformLoginPage />} />
          <Route path="/plataforma" element={<PlatformPage />} />
          <Route
            path="/vincular"
            element={
              <RequireAuth roles={['DUENO']}>
                <VincularPage />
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
            <Route index element={<Navigate to="menu" replace />} />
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
              <RequireAuth roles={['REPARTIDOR']}>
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
      </div>
    </AuthProvider>
  );
}

/** Avisos de "plato listo" para meseros (y el dueño), en cualquier pantalla. */
function WaiterAlerts() {
  const { me } = useAuth();
  const role = me?.user.role;
  return role === 'MESERO' || role === 'DUENO' || role === 'SUPERVISOR' ? <ReadyNotifier /> : null;
}
