import colors from 'tailwindcss/colors';

/** @type {import('tailwindcss').Config} */
export default {
  // En pantallas táctiles el :hover se queda "pegado" tras tocar: solo se aplica con mouse.
  future: { hoverOnlyWhenSupported: true },
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Grafito cálido en lugar del gris azulado: más sobrio junto al naranja de la marca. El 500
        // (texto secundario) da 5:1 sobre las tarjetas (900) y 5,5:1 sobre el fondo (950).
        // Los tonos salen de variables CSS: el dueño elige el estilo de las pantallas en Ajustes
        // (packages/shared/src/appTheme.ts). Los valores por defecto están en index.css.
        slate: Object.fromEntries(
          [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((k) => [
            k,
            `rgb(var(--gray-${k}) / <alpha-value>)`,
          ]),
        ),
        // Verde de «Listo»/«Entregado» con texto blanco: 600 más profundo para llegar a 5,5:1.
        emerald: { ...colors.emerald, 600: '#047857', 700: '#065f46' },
        // Carta QR del cliente: colores del estilo elegido por el restaurante (variables CSS).
        carta: {
          bg: 'rgb(var(--carta-bg) / <alpha-value>)',
          sheet: 'rgb(var(--carta-sheet) / <alpha-value>)',
          card: 'rgb(var(--carta-card) / <alpha-value>)',
          photo: 'rgb(var(--carta-photo) / <alpha-value>)',
          text: 'rgb(var(--carta-text) / <alpha-value>)',
          soft: 'rgb(var(--carta-soft) / <alpha-value>)',
          muted: 'rgb(var(--carta-muted) / <alpha-value>)',
          faint: 'rgb(var(--carta-faint) / <alpha-value>)',
          line: 'rgb(var(--carta-line) / <alpha-value>)',
          accent: 'rgb(var(--carta-accent) / <alpha-value>)',
          'on-accent': 'rgb(var(--carta-on-accent) / <alpha-value>)',
          'accent-text': 'rgb(var(--carta-accent-text) / <alpha-value>)',
        },
        // Naranja del logo. 600 = cuerpo del logo; 700 = fondo de botones (blanco 4,9:1);
        // 500/400 = texto y acentos sobre fondo oscuro.
        // Con «Usar el color de mi marca» estos tonos se calculan desde ese color.
        brand: Object.fromEntries(
          [50, 100, 200, 300, 400, 500, 600, 700, 800, 900].map((k) => [
            k,
            `rgb(var(--brand-${k}) / <alpha-value>)`,
          ]),
        ),
      },
      keyframes: {
        'pulse-once': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(229,130,63,0)' },
          '50%': { boxShadow: '0 0 0 8px rgba(229,130,63,0.6)' },
        },
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%, 60%': { transform: 'translateX(-10px)' },
          '40%, 80%': { transform: 'translateX(10px)' },
        },
      },
      animation: { 'pulse-once': 'pulse-once 1.2s ease-in-out 4' },
      // Curvas fuertes: la respuesta empieza rápido (ease-out) y los paneles entran como en iOS.
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.23, 1, 0.32, 1)',
        out: 'cubic-bezier(0.23, 1, 0.32, 1)',
        drawer: 'cubic-bezier(0.32, 0.72, 0, 1)',
      },
      minHeight: { touch: '48px' },
      fontFamily: {
        // Geist en la app: sobria y muy legible en tablet y caja. Nunito solo en el logo.
        sans: ['Geist', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        brand: ['Nunito', 'system-ui', 'sans-serif'],
      },
      // Pesos un escalón más livianos que los de Tailwind: la app usaba negritas en casi todo.
      // Así «semibold» (botones, etiquetas) es 500, «bold» (nombres, totales) 600 y
      // «extrabold» (cifras grandes, mesas en cocina) 650. Geist es variable: acepta cualquiera.
      fontWeight: {
        light: '300',
        normal: '400',
        medium: '500',
        semibold: '500',
        bold: '600',
        extrabold: '650',
        black: '700',
      },
      minWidth: { touch: '48px' },
    },
  },
  plugins: [],
};
