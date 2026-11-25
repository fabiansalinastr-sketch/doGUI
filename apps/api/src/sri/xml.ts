/**
 * XML en forma canónica (C14N 1.0) escrito a mano: la firma XAdES calcula los resúmenes sobre el
 * texto exacto, así que todo lo que se firma se genera ya canónico (atributos ordenados, sin
 * etiquetas vacías abreviadas, sin espacios entre elementos y con el escape de C14N).
 */

export type Attrs = Record<string, string | number>;
export type Child = string | null | undefined | false;

/** Quita caracteres que XML 1.0 no admite y los controles (el SRI rechaza saltos raros). */
export function cleanText(s: string, max = 300): string {
  const out = s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return out.length > max ? out.slice(0, max).trim() : out;
}

export function escText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r/g, '&#xD;');
}

export function escAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#x9;')
    .replace(/\n/g, '&#xA;')
    .replace(/\r/g, '&#xD;');
}

/**
 * Elemento canónico. `ns` son las declaraciones de espacio de nombres (van primero, por prefijo);
 * los atributos sin prefijo van después, por nombre.
 */
export function el(name: string, attrs: Attrs | null, ...children: Child[]): string {
  return elNs(name, null, attrs, ...children);
}

export function elNs(
  name: string,
  ns: Record<string, string> | null,
  attrs: Attrs | null,
  ...children: Child[]
): string {
  const nsPart = Object.keys(ns ?? {})
    .sort()
    .map((p) => ` xmlns:${p}="${escAttr(ns![p]!)}"`)
    .join('');
  const attrPart = Object.keys(attrs ?? {})
    .sort()
    .map((k) => ` ${k}="${escAttr(String(attrs![k]))}"`)
    .join('');
  const body = children.filter((c): c is string => typeof c === 'string').join('');
  return `<${name}${nsPart}${attrPart}>${body}</${name}>`;
}

/** Elemento con texto (escapado). Sin valor no se escribe. */
export function tx(name: string, value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  return `<${name}>${escText(String(value))}</${name}>`;
}

/** Lee el texto de la primera etiqueta `name` (sin prefijo o con cualquiera). */
export function tagText(xml: string, name: string): string | null {
  const m = new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? unescapeXml(m[1]!.trim()) : null;
}

export function unescapeXml(s: string): string {
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(s);
  if (cdata) return cdata[1]!;
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}
