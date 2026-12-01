import {
  formatCents,
  type MeResponse,
  planCharge,
  PRIVACY_CONTACT_EMAIL,
  subscriptionOf,
  TIMEZONE,
} from '@dogui/shared';
import { CalendarClock } from 'lucide-react';

/**
 * Aviso al dueño sobre su suscripción a doGui: días de prueba que le quedan, o que su plan vence
 * pronto (≤ 5 días). Los días se recalculan aquí porque la sesión puede venir de la caché.
 */
export function SubscriptionNotice({ me }: { me: MeResponse }) {
  const sub = me.subscription;
  if (!sub?.plan || !sub.paidUntil) return null;
  const now = subscriptionOf(sub.plan, sub.paidUntil);
  if (now.status !== 'PRUEBA' && now.status !== 'POR_VENCER') return null;
  const days = now.daysLeft ?? 0;
  const until = new Intl.DateTimeFormat('es-EC', {
    day: 'numeric',
    month: 'long',
    timeZone: TIMEZONE,
  }).format(new Date(sub.paidUntil));
  const left = days === 1 ? '1 día' : `${days} días`;
  const trial = now.status === 'PRUEBA';
  const price = planCharge('MENSUAL');
  return (
    <div
      role="status"
      className={`flex items-start gap-3 px-4 py-2.5 text-sm ${
        trial ? 'bg-sky-500/15 text-sky-100' : 'bg-amber-500/15 text-amber-100'
      }`}
    >
      <CalendarClock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <p>
        {trial ? (
          <>
            <b>Prueba gratis de doGui:</b> te quedan {left} (hasta el {until}). Para seguir
            usándolo, el plan cuesta {formatCents(price.baseCents)} + IVA al mes.
          </>
        ) : (
          <>
            <b>Tu plan de doGui vence en {left}</b> ({until}). Renueva antes para que el sistema no
            se pause.
          </>
        )}{' '}
        Escríbenos a{' '}
        <a className="font-semibold underline" href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>
          {PRIVACY_CONTACT_EMAIL}
        </a>
        .
      </p>
    </div>
  );
}
