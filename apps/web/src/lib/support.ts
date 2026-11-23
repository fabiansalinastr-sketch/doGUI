/**
 * Modo soporte: el administrador de la plataforma entró a un negocio como su dueño. Se recuerda
 * solo en esta pestaña (sessionStorage) para mostrar el aviso y el botón de volver; la sesión en
 * sí es una sesión de dueño normal (y queda registrada en el servidor).
 */
const KEY = 'dogui.soporte';

export interface SupportInfo {
  adminName: string;
  business: string;
}

export function getSupport(): SupportInfo | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SupportInfo) : null;
  } catch {
    return null;
  }
}

export function setSupport(info: SupportInfo | null): void {
  try {
    if (info) sessionStorage.setItem(KEY, JSON.stringify(info));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento: no se muestra el aviso */
  }
}
