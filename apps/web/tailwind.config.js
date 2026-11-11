/** @type {import('tailwindcss').Config} */
export default {
  // En pantallas táctiles el :hover se queda "pegado" tras tocar: solo se aplica con mouse.
  future: { hoverOnlyWhenSupported: true },
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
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
        brand: {
          50: '#fdf3ec',
          100: '#fbe3d2',
          300: '#f4b383',
          400: '#f19a5b',
          500: '#e5823f',
          600: '#d4692b',
          700: '#b9521b',
          800: '#9a4416',
          900: '#7c3714',
        },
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
        // Nunito en toda la app (la letra del logo); respaldo: la del sistema.
        sans: ['Nunito', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        brand: ['Nunito', 'system-ui', 'sans-serif'],
      },
      minWidth: { touch: '48px' },
    },
  },
  plugins: [],
};
