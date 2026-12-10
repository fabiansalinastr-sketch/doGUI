/**
 * Estilo de las pantallas del personal (caja, mesero, cocina, tienda, administración). El dueño
 * elige uno en Ajustes y, si quiere, que los botones y acentos usen el color de su marca. Casi
 * todos son oscuros y cambian el tono de los grises (fondo, tarjetas, texto) sin perder contraste;
 * «Blanco» da vuelta la escala (fondo claro, tarjetas blancas, texto oscuro).
 */
import { HEX_COLOR_RE } from './cartaStyle';

export const AppTheme = {
  GRAFITO: 'GRAFITO',
  NOCHE: 'NOCHE',
  PIZARRA: 'PIZARRA',
  BOSQUE: 'BOSQUE',
  CAFE: 'CAFE',
  VINO: 'VINO',
  MORADO: 'MORADO',
  BLANCO: 'BLANCO',
} as const;
export type AppTheme = (typeof AppTheme)[keyof typeof AppTheme];

type Scale = Record<
  '50' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900' | '950',
  string
>;

export interface AppThemeInfo {
  label: string;
  description: string;
  /**
   * Grises del estilo. En los oscuros van del más claro (50) al fondo (950); en uno claro la
   * escala se da vuelta: 100 es el texto, 900 las tarjetas y 950 el fondo, igual que en los oscuros.
   */
  gray: Scale;
  /** Estilo claro (fondo blanco): la app ajusta los colores de estado y el de la marca. */
  light?: boolean;
}

const scale = (hex: string[]): Scale => {
  const keys = [
    '50',
    '100',
    '200',
    '300',
    '400',
    '500',
    '600',
    '700',
    '800',
    '900',
    '950',
  ] as const;
  return Object.fromEntries(keys.map((k, i) => [k, hex[i]!])) as Scale;
};

// Cada escala tiene la misma luminancia por paso que Grafito: el texto secundario (500) da más
// de 5:1 sobre las tarjetas (900) en todos los estilos.
export const APP_THEMES: Record<AppTheme, AppThemeInfo> = {
  GRAFITO: {
    label: 'Grafito',
    description: 'Gris cálido, sobrio. El de siempre.',
    gray: scale([
      '#f8f7f5',
      '#efedea',
      '#dedbd6',
      '#c4c0b9',
      '#a8a39b',
      '#928d85',
      '#66625c',
      '#45423e',
      '#2c2a28',
      '#1d1c1a',
      '#131211',
    ]),
  },
  NOCHE: {
    label: 'Noche',
    description: 'Azul marino profundo.',
    gray: scale([
      '#f6f7f9',
      '#eceef2',
      '#d7dce5',
      '#b9c0d2',
      '#98a4bf',
      '#7e8db2',
      '#50628b',
      '#364260',
      '#222a3f',
      '#161c2a',
      '#0e121c',
    ]),
  },
  PIZARRA: {
    label: 'Pizarra',
    description: 'Gris frío, neutro.',
    gray: scale([
      '#f6f7f8',
      '#eceeef',
      '#d9dbdf',
      '#bbc1c7',
      '#9ca5ae',
      '#838f9c',
      '#596370',
      '#3c444c',
      '#262b31',
      '#191d21',
      '#101215',
    ]),
  },
  BOSQUE: {
    label: 'Bosque',
    description: 'Verde oscuro, tranquilo.',
    gray: scale([
      '#f5f7f7',
      '#eaeeec',
      '#d3ddd9',
      '#b2c5bc',
      '#8bab9c',
      '#6c9783',
      '#496a5a',
      '#30483d',
      '#1e2e26',
      '#141e19',
      '#0c1410',
    ]),
  },
  CAFE: {
    label: 'Café',
    description: 'Marrón tostado, cálido.',
    gray: scale([
      '#f8f7f5',
      '#f0edea',
      '#e1dad5',
      '#cbbeb4',
      '#b4a090',
      '#a48974',
      '#765e4b',
      '#503f32',
      '#33281f',
      '#221b14',
      '#17110d',
    ]),
  },
  VINO: {
    label: 'Vino',
    description: 'Burdeos oscuro, elegante.',
    gray: scale([
      '#f9f6f7',
      '#f1eced',
      '#e3d9db',
      '#cfbcc0',
      '#ba9ca4',
      '#ab838d',
      '#825661',
      '#593a41',
      '#39242a',
      '#26181c',
      '#190f12',
    ]),
  },
  MORADO: {
    label: 'Morado',
    description: 'Violeta profundo, moderno.',
    gray: scale([
      '#f7f7f9',
      '#eeecf2',
      '#dedae5',
      '#c5bed2',
      '#aa9fbf',
      '#9687b0',
      '#6c598c',
      '#493c61',
      '#2f263f',
      '#1f192a',
      '#14101c',
    ]),
  },
  BLANCO: {
    label: 'Blanco',
    description: 'Claro, tarjetas blancas. Ideal con mucha luz.',
    light: true,
    // Escala al revés: texto secundario (500) a más de 5:1 sobre las tarjetas (900) y el fondo.
    gray: scale([
      '#141311',
      '#1d1c1a',
      '#2c2a28',
      '#45423e',
      '#57534d',
      '#68635c',
      '#a8a39b',
      '#d3cfc8',
      '#e8e5e0',
      '#ffffff',
      '#f3f2ef',
    ]),
  },
};

export function appThemeKey(theme: string | null | undefined): AppTheme {
  return theme && theme in APP_THEMES ? (theme as AppTheme) : 'GRAFITO';
}

/** Naranja de doGui (cuando no se usa el color de la marca). */
export const DOGUI_BRAND: Record<string, string> = {
  '50': '#fdf3ec',
  '100': '#fbe3d2',
  '200': '#f8cba9',
  '300': '#f4b383',
  '400': '#f19a5b',
  '500': '#e5823f',
  '600': '#d4692b',
  '700': '#b9521b',
  '800': '#9a4416',
  '900': '#7c3714',
};

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
  [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Rgb;

function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** Mezcla el color hacia `to` lo justo para alcanzar el contraste pedido contra `against`. */
function reach(base: Rgb, to: Rgb, against: Rgb, ratio: number): Rgb {
  for (let t = 0; t <= 1; t += 0.02) {
    const c = mix(base, to, t);
    if (contrast(c, against) >= ratio) return c;
  }
  return to;
}

/**
 * Tonos 50–900 a partir del color de la marca, con contraste asegurado: 700 lleva texto blanco
 * (4,6:1) en los botones; 400–200 se leen sobre las tarjetas oscuras; 800–900 más profundos.
 */
export function brandShades(hex: string, card = '#1d1c1a', light = false): Record<string, string> {
  const base = toRgb(hex);
  const bg = toRgb(card);
  if (light) {
    // Estilo claro: la app usa los tonos 50–500 como texto o borde (pensados para fondo oscuro),
    // así que aquí se oscurecen hasta leerse sobre las tarjetas blancas.
    const s700 = reach(base, BLACK, WHITE, 4.6);
    return {
      '50': toHex(reach(base, BLACK, bg, 13)),
      '100': toHex(reach(base, BLACK, bg, 11.5)),
      '200': toHex(reach(base, BLACK, bg, 10)),
      '300': toHex(reach(base, BLACK, bg, 7.5)),
      '400': toHex(reach(base, BLACK, bg, 5.5)),
      '500': toHex(reach(base, BLACK, bg, 4.5)),
      '600': toHex(reach(base, BLACK, WHITE, 3.6)),
      '700': toHex(s700),
      '800': toHex(mix(s700, BLACK, 0.18)),
      '900': toHex(mix(s700, BLACK, 0.34)),
    };
  }
  const s700 = reach(base, BLACK, WHITE, 4.6);
  const s600 = reach(base, BLACK, WHITE, 3.6);
  const s500 = reach(base, WHITE, bg, 5);
  const s400 = reach(base, WHITE, bg, 6.5);
  const s300 = reach(base, WHITE, bg, 9);
  return {
    '50': toHex(mix(base, WHITE, 0.92)),
    '100': toHex(mix(base, WHITE, 0.82)),
    '200': toHex(reach(base, WHITE, bg, 11.5)),
    '300': toHex(s300),
    '400': toHex(s400),
    '500': toHex(s500),
    '600': toHex(s600),
    '700': toHex(s700),
    '800': toHex(mix(s700, BLACK, 0.18)),
    '900': toHex(mix(s700, BLACK, 0.34)),
  };
}

const triplet = (hex: string) => toRgb(hex).join(' ');

/**
 * Variables CSS (--gray-*, --brand-*) del estilo de pantallas y, si se pide, del color de la
 * marca. Los valores van como «R G B» para que Tailwind les aplique opacidad.
 */
export function appThemeVars(
  theme: string | null | undefined,
  brandColor?: string | null,
): Record<string, string> {
  const t = APP_THEMES[appThemeKey(theme)];
  const brand =
    brandColor && HEX_COLOR_RE.test(brandColor)
      ? brandShades(brandColor, t.gray['900'], t.light)
      : t.light
        ? brandShades(DOGUI_BRAND['500']!, t.gray['900'], true)
        : DOGUI_BRAND;
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(t.gray)) vars[`--gray-${k}`] = triplet(v);
  for (const [k, v] of Object.entries(brand)) vars[`--brand-${k}`] = triplet(v);
  return vars;
}
