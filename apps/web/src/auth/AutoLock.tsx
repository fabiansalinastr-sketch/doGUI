import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { shouldLock } from './autoLockRule';
import { useAuth } from './useAuth';

/** Eventos que cuentan como "alguien está usando la pantalla". */
const ACTIVITY = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
const CHECK_EVERY_MS = 15_000;

/**
 * En dispositivos compartidos (vinculados, con ingreso por PIN), vuelve a la pantalla de PIN
 * tras unos minutos sin uso, para que nadie siga usando la sesión de otra persona.
 * No aplica a la cocina (la pantalla queda fija en la pared) ni al dueño con correo en su PC.
 * Lo pendiente de enviar queda guardado: se envía cuando esa persona vuelva a entrar.
 */
export function AutoLock() {
  const { me, device, logout } = useAuth();
  const navigate = useNavigate();
  const last = useRef(Date.now());
  const minutes = me?.restaurant.autoLockMinutes ?? 0;
  const active = Boolean(device && me && me.user.role !== 'COCINA' && minutes > 0);

  useEffect(() => {
    if (!active) return;
    last.current = Date.now();
    const touch = () => {
      last.current = Date.now();
    };
    ACTIVITY.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(() => {
      if (!shouldLock(last.current, Date.now(), minutes)) return;
      window.clearInterval(timer);
      void logout().then(() =>
        navigate('/pin', { replace: true, state: { reason: 'inactividad' } }),
      );
    }, CHECK_EVERY_MS);
    return () => {
      ACTIVITY.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(timer);
    };
  }, [active, minutes, logout, navigate]);

  return null;
}
