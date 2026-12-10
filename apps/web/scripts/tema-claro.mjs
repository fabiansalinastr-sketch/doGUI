// Genera src/tema-claro.css: con el estilo de pantallas «Blanco» (html[data-tema='claro']) los
// colores de estado pensados para fondo oscuro (texto rojo-300, fondos rojo-950…) pasan a sus
// equivalentes para fondo claro. Lee las clases que usa la app; volver a correrlo al agregar
// colores nuevos:  node scripts/tema-claro.mjs
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import colors from 'tailwindcss/colors.js';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const HUES =
  'red|emerald|green|amber|yellow|sky|blue|rose|orange|lime|teal|cyan|indigo|violet|purple|pink|fuchsia';
const RE = new RegExp(
  String.raw`(?<![\w:-])(text|bg|ring)-(${HUES})-(\d{2,3})(?:/(\d{1,3}))?(?![\w-])`,
  'g',
);

const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|css)$/.test(f) && !p.endsWith('tema-claro.css')) files.push(p);
  }
})(SRC);

const found = new Map();
for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(RE)) found.set(m[0], m);

const rgb = (hex, alpha) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return alpha == null ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha / 100})`;
};
// El texto claro sobre un botón sólido de su mismo color (bg-red-700 text-red-100) se deja.
const onSolid = (hue) =>
  ['600', '700', '800']
    .map((n) => `:not([class*='bg-${hue}-${n} ']):not([class$='bg-${hue}-${n}'])`)
    .join('');

const rules = [];
for (const [cls, m] of [...found].sort(([a], [b]) => a.localeCompare(b))) {
  const [, prop, hue, n, alpha] = m;
  const shade = Number(n);
  const pal = colors[hue];
  let css = null;
  let extra = '';
  if (prop === 'text' && shade <= 500) {
    // Ámbar, amarillo, naranja y lima son claros de por sí: un tono más oscuro para leerse.
    const warm = /^(amber|yellow|orange|lime)$/.test(hue);
    css = `color: ${rgb(pal[shade <= 200 || warm ? 800 : 700], alpha && Number(alpha))}`;
    extra = onSolid(hue);
  } else if (prop === 'bg' && (shade === 950 || (shade === 900 && alpha))) {
    css = `background-color: ${rgb(pal[shade === 950 ? 50 : 100])}`;
  } else if (prop === 'ring' && shade >= 700) {
    css = `--tw-ring-color: ${rgb(pal[300], alpha && Number(alpha))}`;
  }
  if (!css) continue;
  const sel = `.${cls.replace('/', String.raw`\/`)}`;
  rules.push(`html[data-tema='claro'] ${sel}:not(.carta-page *)${extra} {\n  ${css};\n}`);
}

writeFileSync(
  join(SRC, 'tema-claro.css'),
  `/* Generado por scripts/tema-claro.mjs: no editar a mano. */\n\n${rules.join('\n')}\n`,
);
console.log(`tema-claro.css: ${rules.length} reglas de ${found.size} clases de color.`);
