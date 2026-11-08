import { ROLE_HOME, type Role } from '@dogui/shared';
import { type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Splash } from '@/components/Splash';
import { useAuth } from './useAuth';

/**
 * Protege una pantalla. Sin sesión → PIN (si el dispositivo está vinculado) o login.
 * Con un rol no permitido → la pantalla de inicio de su rol. El dueño puede ver todas.
 */
export function RequireAuth({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { status, me, device } = useAuth();
  const location = useLocation();

  if (status === 'cargando') return <Splash />;
  if (status === 'anonimo' || !me) {
    return <Navigate to={device ? '/pin' : '/login'} replace state={{ from: location.pathname }} />;
  }
  const role = me.user.role;
  if (roles && role !== 'DUENO' && !roles.includes(role)) {
    return <Navigate to={ROLE_HOME[role]} replace />;
  }
  return <>{children}</>;
}

/** "/" lleva a donde corresponda según la sesión. */
export function HomeRedirect() {
  const { status, me, device } = useAuth();
  if (status === 'cargando') return <Splash />;
  if (me) return <Navigate to={ROLE_HOME[me.user.role]} replace />;
  return <Navigate to={device ? '/pin' : '/login'} replace />;
}
