/**
 * Casilla de aceptación del aviso de privacidad para quien hace un pedido sin cuenta. El
 * servidor también la exige (privacyAccepted), así que no basta con saltarse la pantalla.
 */
export function PrivacyConsent({
  checked,
  onChange,
  className = '',
}: {
  checked: boolean;
  onChange(next: boolean): void;
  className?: string;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 text-sm leading-snug ${className}`}>
      <input
        type="checkbox"
        required
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0"
      />
      <span>
        Acepto que el restaurante use mi nombre, celular y dirección para preparar y entregar mi
        pedido. Lee el{' '}
        <a href="/privacidad" target="_blank" rel="noreferrer" className="font-bold underline">
          aviso de privacidad
        </a>
        .
      </span>
    </label>
  );
}
