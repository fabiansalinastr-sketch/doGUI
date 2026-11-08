import { Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { HomeRedirect, RequireAuth } from './auth/RequireAuth';
import { ConnectionBanner } from './components/ConnectionBanner';
import { LoginPage } from './pages/LoginPage';
import { NoEncontradoPage } from './pages/NoEncontradoPage';
import { PanelPage } from './pages/PanelPage';
import { PinPage } from './pages/PinPage';
import { CajaPage, CocinaPage, MeseroPage } from './pages/RolePages';
import { VincularPage } from './pages/VincularPage';

export function App() {
  return (
    <AuthProvider>
      <div className="flex min-h-screen flex-col">
        <ConnectionBanner />
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/pin" element={<PinPage />} />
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
          <Route
            path="/mesero"
            element={
              <RequireAuth roles={['MESERO']}>
                <MeseroPage />
              </RequireAuth>
            }
          />
          <Route
            path="/cocina"
            element={
              <RequireAuth roles={['COCINA']}>
                <CocinaPage />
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
          <Route path="*" element={<NoEncontradoPage />} />
        </Routes>
      </div>
    </AuthProvider>
  );
}
