/**
 * Estilos de la carta QR (lo que ve el cliente). El dueño elige uno en Ajustes y puede cambiar
 * el color principal por el de su marca. Los colores van como «R G B» para usarlos con opacidad.
 */

export const CartaStyle = {
  NOCHE: 'NOCHE',
  CLARO: 'CLARO',
  RUSTICO: 'RUSTICO',
  ELEGANTE: 'ELEGANTE',
  DORADO: 'DORADO',
  MARMOL: 'MARMOL',
  COBRE: 'COBRE',
} as const;
export type CartaStyle = (typeof CartaStyle)[keyof typeof CartaStyle];

export interface CartaStyleInfo {
  label: string;
  description: string;
  /** La misma idea, pensada para una tienda (tienda online por QR). */
  storeDescription: string;
  /** Tonos del estilo (fondo, panel, tarjeta, foto vacía, texto, suave, apagado, tenue, líneas). */
  bg: string;
  sheet: string;
  card: string;
  photo: string;
  text: string;
  soft: string;
  muted: string;
  faint: string;
  /** Color de las líneas y superficies translúcidas (blanco en estilos oscuros). */
  line: string;
  /** Color principal por defecto y el texto que va encima. */
  accent: string;
  onAccent: string;
  /** Títulos en mayúsculas espaciadas (Elegante) o normales. */
  headingCase: 'normal' | 'upper';
  /** Estilo claro: el texto con el color principal no se aclara. */
  light?: boolean;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

export const CARTA_STYLES: Record<CartaStyle, CartaStyleInfo> = {
  NOCHE: {
    label: 'Noche',
    description: 'Azul marino y naranja. Bares, hamburgueserías, lugares nocturnos.',
    storeDescription: 'Azul marino y naranja. Tecnología, deportes, tiendas juveniles.',
    bg: rgb('#0b1020'),
    sheet: rgb('#111829'),
    card: rgb('#121a2e'),
    photo: rgb('#1a2440'),
    text: rgb('#f4f1ea'),
    soft: rgb('#c6cbe0'),
    muted: rgb('#a9b1c7'),
    faint: rgb('#7d86a0'),
    line: rgb('#ffffff'),
    accent: '#d4692b',
    onAccent: rgb('#ffffff'),
    headingCase: 'normal',
  },
  CLARO: {
    label: 'Claro',
    description: 'Blanco y crema, limpio. Cafeterías, almuerzos, comida saludable.',
    storeDescription: 'Blanco y crema, limpio. Ropa, calzado, minimarkets.',
    bg: rgb('#faf7f2'),
    sheet: rgb('#ffffff'),
    card: rgb('#ffffff'),
    photo: rgb('#efe9df'),
    text: rgb('#1f1b16'),
    soft: rgb('#3d362d'),
    muted: rgb('#6b6156'),
    faint: rgb('#8f8578'),
    line: rgb('#1f1b16'),
    accent: '#c2410c',
    onAccent: rgb('#ffffff'),
    headingCase: 'normal',
    light: true,
  },
  RUSTICO: {
    label: 'Rústico',
    description: 'Madera y terracota. Asaderos, comida típica, parrilladas.',
    storeDescription: 'Madera y terracota. Artesanías, cuero, productos naturales.',
    bg: rgb('#1e1510'),
    sheet: rgb('#271b14'),
    card: rgb('#2c1f17'),
    photo: rgb('#3a2a1f'),
    text: rgb('#f6ead8'),
    soft: rgb('#e3cfb4'),
    muted: rgb('#c4ab8c'),
    faint: rgb('#9b836a'),
    line: rgb('#f6ead8'),
    accent: '#b45309',
    onAccent: rgb('#fff7ed'),
    headingCase: 'normal',
  },
  ELEGANTE: {
    label: 'Elegante',
    description: 'Negro y dorado, letras espaciadas. Restaurantes de mantel, mariscos, cócteles.',
    storeDescription: 'Negro y dorado, letras espaciadas. Joyería, perfumes, ropa de gala.',
    bg: rgb('#0a0a0a'),
    sheet: rgb('#121212'),
    card: rgb('#141414'),
    photo: rgb('#1f1f1f'),
    text: rgb('#f5f1e8'),
    soft: rgb('#d6d0c4'),
    muted: rgb('#a8a294'),
    faint: rgb('#7a7568'),
    line: rgb('#f5f1e8'),
    accent: '#c9a45c',
    onAccent: rgb('#141414'),
    headingCase: 'upper',
  },
  // Los tres estilos «premium» además cambian la forma (tarjetas, fotos, botones): ver los
  // selectores [data-carta-style] en apps/web/src/index.css.
  DORADO: {
    label: 'Dorado',
    description: 'Gris carbón y oro, tarjetas con filo y fotos redondas. Restaurantes de autor.',
    storeDescription: 'Gris carbón y oro, tarjetas con filo y fotos redondas. Boutiques de autor.',
    bg: rgb('#2a2824'),
    sheet: rgb('#33302b'),
    card: rgb('#2a2824'),
    photo: rgb('#1c2230'),
    text: rgb('#ecd5a0'),
    soft: rgb('#dcc48e'),
    muted: rgb('#bba574'),
    faint: rgb('#94835c'),
    line: rgb('#d4af6a'),
    accent: '#d4af6a',
    onAccent: rgb('#1c1a17'),
    headingCase: 'upper',
  },
  MARMOL: {
    label: 'Mármol',
    description: 'Mármol crema y cobre, tarjetas suaves. Café de especialidad, parrillas finas.',
    storeDescription: 'Mármol crema y cobre, tarjetas suaves. Cosméticos, decoración, regalos.',
    bg: rgb('#f1e7d6'),
    sheet: rgb('#fbf6ec'),
    card: rgb('#fbf6ec'),
    photo: rgb('#e8dcc6'),
    text: rgb('#2b1d14'),
    soft: rgb('#4a3829'),
    muted: rgb('#6f553f'),
    faint: rgb('#8f7660'),
    line: rgb('#8a5a36'),
    accent: '#9a5a2e',
    onAccent: rgb('#fff7ee'),
    headingCase: 'normal',
    light: true,
  },
  COBRE: {
    label: 'Cobre',
    description: 'Negro profundo y cobre, tarjetas de cristal. Parrilladas, bares, cenas.',
    storeDescription:
      'Negro profundo y cobre, tarjetas de cristal. Calzado, accesorios, moda urbana.',
    bg: rgb('#0e0e10'),
    sheet: rgb('#1a1715'),
    card: rgb('#1b1816'),
    photo: rgb('#1a2236'),
    text: rgb('#f3e6d3'),
    soft: rgb('#e2cdb0'),
    muted: rgb('#bfa585'),
    faint: rgb('#8f7a62'),
    line: rgb('#d49a5a'),
    accent: '#b8622c',
    onAccent: rgb('#fff4e6'),
    headingCase: 'normal',
  },
};

/** Nombre del estilo a poner en data-carta-style (cualquier valor raro cae en NOCHE). */
export function cartaStyleKey(style: string | null | undefined): CartaStyle {
  return style && style in CARTA_STYLES ? (style as CartaStyle) : 'NOCHE';
}

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Luminancia relativa (0 negro – 1 blanco) para decidir si el texto encima va claro u oscuro. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * Variables CSS de la carta para un estilo y, opcionalmente, el color de la marca. Con un color
 * propio, el texto encima se elige solo (claro u oscuro) para que siempre se lea.
 */
export function cartaStyleVars(
  style: CartaStyle | string | null | undefined,
  brandColor?: string | null,
): Record<string, string> {
  const s = CARTA_STYLES[(style as CartaStyle) in CARTA_STYLES ? (style as CartaStyle) : 'NOCHE'];
  const accent = brandColor && HEX_COLOR_RE.test(brandColor) ? brandColor : s.accent;
  const onAccent =
    accent === s.accent ? s.onAccent : luminance(accent) > 0.45 ? rgb('#141414') : rgb('#ffffff');
  // Texto con el color principal sobre el fondo: en estilos claros, el color tal cual; en oscuros
  // se aclara un poco mezclándolo con el texto para que no se pierda.
  const light = s.light === true;
  return {
    '--carta-bg': s.bg,
    '--carta-sheet': s.sheet,
    '--carta-card': s.card,
    '--carta-photo': s.photo,
    '--carta-text': s.text,
    '--carta-soft': s.soft,
    '--carta-muted': s.muted,
    '--carta-faint': s.faint,
    '--carta-line': s.line,
    '--carta-accent': rgb(accent),
    '--carta-on-accent': onAccent,
    '--carta-accent-text': light ? rgb(accent) : mix(accent, '#ffffff', 0.35),
    '--carta-heading-transform': s.headingCase === 'upper' ? 'uppercase' : 'none',
    '--carta-heading-spacing': s.headingCase === 'upper' ? '0.08em' : '0',
  };
}

function mix(a: string, b: string, t: number): string {
  return [1, 3, 5]
    .map((i) => {
      const x = parseInt(a.slice(i, i + 2), 16);
      const y = parseInt(b.slice(i, i + 2), 16);
      return Math.round(x + (y - x) * t);
    })
    .join(' ');
}
