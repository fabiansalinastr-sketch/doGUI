import { appThemeKey, appThemeVars, APP_THEMES } from '@dogui/shared';

const KEY = 'dogui.estiloPantallas';

interface Saved {
  theme: string;
  brand: string | null;
}

/**
 * Pone en <html> los tonos del estilo de pantallas (y del color de la marca). Se guarda en el
 * equipo para que el ingreso con PIN ya salga con el estilo del negocio.
 */
export function applyAppTheme(theme: string | null | undefined, brand: string | null): void {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(appThemeVars(theme, brand))) root.style.setProperty(k, v);
  const info = APP_THEMES[appThemeKey(theme)];
  const bg = info.gray['950'];
  // Estilo claro: tema-claro.css ajusta los colores de estado y los controles nativos.
  root.dataset.tema = info.light ? 'claro' : 'oscuro';
  root.style.colorScheme = info.light ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  try {
    localStorage.setItem(KEY, JSON.stringify({ theme: appThemeKey(theme), brand } satisfies Saved));
  } catch {
    /* sin almacenamiento: se aplica igual mientras la página esté abierta */
  }
}

/** Al abrir la app: el último estilo usado en este equipo (si hay). */
export function applySavedAppTheme(): void {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const s = JSON.parse(raw) as Saved;
    applyAppTheme(s.theme, s.brand);
  } catch {
    /* nada guardado o dañado: queda el estilo por defecto */
  }
}
