/**
 * "Imprimir al cobrar" es una preferencia de ESTE dispositivo (la impresora está conectada a la
 * caja, no a los demás equipos), por eso vive en el navegador y no en la configuración general.
 */
const KEY = 'dogui.caja.imprimirAlCobrar';

export function getAutoPrint(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setAutoPrint(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento: se usa el botón Imprimir */
  }
}

/**
 * Abre el comprobante listo para imprimir; la pestaña se cierra sola después de imprimir.
 * Devuelve false si el navegador bloqueó la ventana (hay que permitir ventanas emergentes).
 */
export function openReceiptToPrint(invoiceId: string): boolean {
  const w = window.open(`/comprobante/${invoiceId}?imprimir=1&cerrar=1`, '_blank');
  return w !== null;
}
