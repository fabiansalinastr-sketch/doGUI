import { useEffect } from 'react';
import { useAuth } from '@/auth/useAuth';
import { applyAppTheme } from '@/lib/appTheme';

/** Aplica el estilo de pantallas del negocio con sesión (y lo actualiza si el dueño lo cambia). */
export function AppThemeSync() {
  const { me } = useAuth();
  const theme = me?.restaurant.appTheme;
  const brand = me?.restaurant.brandColor ?? null;
  useEffect(() => {
    if (theme) applyAppTheme(theme, brand);
  }, [theme, brand]);
  return null;
}
