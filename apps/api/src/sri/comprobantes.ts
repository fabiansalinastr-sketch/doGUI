import { randomInt } from 'node:crypto';
import { allocate, roundDiv } from '@dogui/shared';
import { cleanText, el, escText, tx } from './xml';

/**
 * Comprobantes electrónicos del SRI (esquema offline, ficha técnica vigente): clave de acceso y
 * XML de factura (01) y nota de crédito (04), versión 1.1.0. Funciones puras: reciben los datos
 * ya normalizados (en centavos) y devuelven el XML sin firmar, en forma canónica.
 */

export type Ambiente = 'PRUEBAS' | 'PRODUCCION';
export const AMBIENTE_CODE: Record<Ambiente, '1' | '2'> = { PRUEBAS: '1', PRODUCCION: '2' };
export type CodDoc = '01' | '04';

/** Dígito verificador módulo 11 (pesos 2..7 desde la derecha), como lo define el SRI. */
export function mod11(digits: string): number {
  let sum = 0;
  let w = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    sum += Number(digits[i]) * w;
    w = w === 7 ? 2 : w + 1;
  }
  const d = 11 - (sum % 11);
  return d === 11 ? 0 : d === 10 ? 1 : d;
}

/** Fecha local (zona del negocio) como dd/mm/aaaa. */
export function fechaLocal(d: Date, timeZone: string): string {
  const p = new Intl.DateTimeFormat('es-EC', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return `${get('day')}/${get('month')}/${get('year')}`;
}

/** Clave de acceso de 49 dígitos. */
export function claveAcceso(a: {
  fecha: Date;
  timeZone: string;
  codDoc: CodDoc;
  ruc: string;
  ambiente: Ambiente;
  estab: string;
  ptoEmi: string;
  secuencial: number;
  codigoNumerico?: string;
}): string {
  const fecha = fechaLocal(a.fecha, a.timeZone).replace(/\//g, '');
  const codigo = a.codigoNumerico ?? String(randomInt(0, 100_000_000)).padStart(8, '0');
  const base =
    fecha +
    a.codDoc +
    a.ruc +
    AMBIENTE_CODE[a.ambiente] +
    a.estab +
    a.ptoEmi +
    String(a.secuencial).padStart(9, '0') +
    codigo +
    '1';
  if (!/^\d{48}$/.test(base)) throw new Error('Datos inválidos para la clave de acceso.');
  return base + String(mod11(base));
}

// ─────────────────────────── Datos normalizados ───────────────────────────

export type Regimen = 'GENERAL' | 'RIMPE_EMPRENDEDOR' | 'RIMPE_NEGOCIO_POPULAR';

export interface Emisor {
  ruc: string;
  razonSocial: string;
  nombreComercial: string | null;
  dirMatriz: string;
  dirEstablecimiento: string;
  estab: string;
  ptoEmi: string;
  obligadoContabilidad: boolean;
  contribuyenteEspecial: string | null;
  regimen: Regimen;
}

export interface Comprador {
  /** 04 RUC · 05 cédula · 06 pasaporte · 07 consumidor final */
  tipo: '04' | '05' | '06' | '07';
  identificacion: string;
  razonSocial: string;
  direccion?: string | null;
  email?: string | null;
  telefono?: string | null;
}

export interface Linea {
  codigo: string;
  descripcion: string;
  cantidad: number;
  /** Total de la línea antes del descuento, en la misma base que los precios (con o sin IVA). */
  brutoCents: number;
  ivaRateBp: number;
}

export interface TarifaTotal {
  ivaRateBp: number;
  grossCents: number;
  baseCents: number;
  ivaCents: number;
}

export interface DatosFactura {
  ambiente: Ambiente;
  claveAcceso: string;
  secuencial: number;
  fechaEmision: Date;
  timeZone: string;
  emisor: Emisor;
  comprador: Comprador;
  lineas: Linea[];
  tarifas: TarifaTotal[];
  pricesIncludeIva: boolean;
  propinaCents: number;
  totalCents: number;
  /** formaPago SRI (01 efectivo, 16 débito, 19 crédito, 20 otros con el sistema financiero). */
  pagos: { formaPago: string; totalCents: number }[];
}

export interface DatosNotaCredito extends Omit<
  DatosFactura,
  'pagos' | 'propinaCents' | 'totalCents'
> {
  /** Comprobante que se modifica (factura). */
  numDocModificado: string;
  fechaDocSustento: Date;
  motivo: string;
}

// ─────────────────────────── Cálculo de líneas ───────────────────────────

/** Código de porcentaje del IVA según la tabla 17 de la ficha técnica. */
export function codigoPorcentaje(rateBp: number): string {
  const map: Record<number, string> = {
    0: '0',
    1200: '2',
    1400: '3',
    1500: '4',
    500: '5',
    1300: '10',
    800: '8',
  };
  const c = map[rateBp];
  if (c === undefined) throw new Error(`Tarifa de IVA ${rateBp / 100} % no reconocida por el SRI.`);
  return c;
}

export interface DetalleCalc {
  linea: Linea;
  /** Sin IVA, en centavos. */
  brutoSinIvaCents: number;
  descuentoCents: number;
  baseCents: number;
  ivaCents: number;
}

/**
 * Reparte base, descuento e IVA de cada tarifa entre sus líneas, de modo que las sumas por tarifa
 * coincidan exactamente con lo cobrado (el SRI valida que cuadren).
 */
export function detalles(
  lineas: Linea[],
  tarifas: TarifaTotal[],
  pricesIncludeIva: boolean,
): DetalleCalc[] {
  const out: DetalleCalc[] = [];
  for (const t of tarifas) {
    const ls = lineas.filter((l) => l.ivaRateBp === t.ivaRateBp);
    if (ls.length === 0) {
      if (t.grossCents === 0) continue;
      throw new Error('Las líneas no cuadran con el desglose de IVA.');
    }
    const gross = ls.reduce((a, l) => a + l.brutoCents, 0);
    if (gross !== t.grossCents) throw new Error('Las líneas no cuadran con el desglose de IVA.');
    const grossSinIva = pricesIncludeIva ? roundDiv(gross * 10_000, 10_000 + t.ivaRateBp) : gross;
    const descuento = grossSinIva - t.baseCents;
    if (descuento < 0) throw new Error('Descuento negativo en el desglose.');
    const weights = ls.map((l) => l.brutoCents);
    const brutos = allocate(grossSinIva, weights);
    const descs = allocate(descuento, weights);
    const bases = brutos.map((b, i) => b - descs[i]!);
    if (bases.some((b) => b < 0)) throw new Error('Descuento mayor que la línea.');
    const ivas = allocate(t.ivaCents, bases);
    ls.forEach((l, i) =>
      out.push({
        linea: l,
        brutoSinIvaCents: brutos[i]!,
        descuentoCents: descs[i]!,
        baseCents: bases[i]!,
        ivaCents: ivas[i]!,
      }),
    );
  }
  return out;
}

export const money = (cents: number): string => {
  const neg = cents < 0;
  const a = Math.abs(cents);
  return `${neg ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
};

/** Precio unitario con 6 decimales (centavos / cantidad). */
export function unitario(cents: number, cantidad: number): string {
  const micro = roundDiv(cents * 10_000, cantidad);
  return `${Math.floor(micro / 1_000_000)}.${String(micro % 1_000_000).padStart(6, '0')}`;
}

const tarifaTxt = (bp: number) => String(bp / 100);

// ─────────────────────────── XML ───────────────────────────

function infoTributaria(d: DatosFactura | DatosNotaCredito, codDoc: CodDoc): string {
  const e = d.emisor;
  return el(
    'infoTributaria',
    null,
    tx('ambiente', AMBIENTE_CODE[d.ambiente]),
    tx('tipoEmision', '1'),
    tx('razonSocial', cleanText(e.razonSocial)),
    e.nombreComercial ? tx('nombreComercial', cleanText(e.nombreComercial)) : null,
    tx('ruc', e.ruc),
    tx('claveAcceso', d.claveAcceso),
    tx('codDoc', codDoc),
    tx('estab', e.estab),
    tx('ptoEmi', e.ptoEmi),
    tx('secuencial', String(d.secuencial).padStart(9, '0')),
    tx('dirMatriz', cleanText(e.dirMatriz)),
    e.regimen === 'RIMPE_EMPRENDEDOR'
      ? tx('contribuyenteRimpe', 'CONTRIBUYENTE RÉGIMEN RIMPE')
      : e.regimen === 'RIMPE_NEGOCIO_POPULAR'
        ? tx('contribuyenteRimpe', 'CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE')
        : null,
  );
}

function impuestoDetalle(c: DetalleCalc): string {
  return el(
    'impuestos',
    null,
    el(
      'impuesto',
      null,
      tx('codigo', '2'),
      tx('codigoPorcentaje', codigoPorcentaje(c.linea.ivaRateBp)),
      tx('tarifa', tarifaTxt(c.linea.ivaRateBp)),
      tx('baseImponible', money(c.baseCents)),
      tx('valor', money(c.ivaCents)),
    ),
  );
}

function infoAdicional(c: Comprador): string | null {
  const campos = [
    c.email ? ['Email', c.email] : null,
    c.telefono ? ['Teléfono', c.telefono] : null,
  ].filter((x): x is string[] => !!x && !!cleanText(x[1]!));
  if (campos.length === 0) return null;
  return el(
    'infoAdicional',
    null,
    ...campos.map(([n, v]) => el('campoAdicional', { nombre: n! }, escText(cleanText(v!)))),
  );
}

export function facturaXml(d: DatosFactura): string {
  const det = detalles(d.lineas, d.tarifas, d.pricesIncludeIva);
  const base = det.reduce((a, x) => a + x.baseCents, 0);
  const iva = det.reduce((a, x) => a + x.ivaCents, 0);
  const desc = det.reduce((a, x) => a + x.descuentoCents, 0);
  if (base + iva + d.propinaCents !== d.totalCents) {
    throw new Error('El total no cuadra con la base, el IVA y el servicio.');
  }
  const pagos = d.pagos.filter((p) => p.totalCents > 0);
  if (pagos.reduce((a, p) => a + p.totalCents, 0) !== d.totalCents) {
    throw new Error('Los pagos no suman el total.');
  }
  const c = d.comprador;
  return el(
    'factura',
    { id: 'comprobante', version: '1.1.0' },
    infoTributaria(d, '01'),
    el(
      'infoFactura',
      null,
      tx('fechaEmision', fechaLocal(d.fechaEmision, d.timeZone)),
      tx('dirEstablecimiento', cleanText(d.emisor.dirEstablecimiento)),
      tx('contribuyenteEspecial', d.emisor.contribuyenteEspecial),
      tx('obligadoContabilidad', d.emisor.obligadoContabilidad ? 'SI' : 'NO'),
      tx('tipoIdentificacionComprador', c.tipo),
      tx('razonSocialComprador', cleanText(c.razonSocial)),
      tx('identificacionComprador', c.identificacion),
      c.direccion ? tx('direccionComprador', cleanText(c.direccion)) : null,
      tx('totalSinImpuestos', money(base)),
      tx('totalDescuento', money(desc)),
      el(
        'totalConImpuestos',
        null,
        ...d.tarifas
          .filter((t) => t.grossCents > 0 || t.baseCents > 0)
          .map((t) =>
            el(
              'totalImpuesto',
              null,
              tx('codigo', '2'),
              tx('codigoPorcentaje', codigoPorcentaje(t.ivaRateBp)),
              tx('baseImponible', money(t.baseCents)),
              tx('tarifa', tarifaTxt(t.ivaRateBp)),
              tx('valor', money(t.ivaCents)),
            ),
          ),
      ),
      tx('propina', money(d.propinaCents)),
      tx('importeTotal', money(d.totalCents)),
      tx('moneda', 'DOLAR'),
      el(
        'pagos',
        null,
        ...pagos.map((p) =>
          el('pago', null, tx('formaPago', p.formaPago), tx('total', money(p.totalCents))),
        ),
      ),
    ),
    el(
      'detalles',
      null,
      ...det.map((x) =>
        el(
          'detalle',
          null,
          tx('codigoPrincipal', cleanText(x.linea.codigo, 25) || 'S/C'),
          tx('descripcion', cleanText(x.linea.descripcion) || 'Producto'),
          tx('cantidad', `${x.linea.cantidad}.000000`),
          tx('precioUnitario', unitario(x.brutoSinIvaCents, x.linea.cantidad)),
          tx('descuento', money(x.descuentoCents)),
          tx('precioTotalSinImpuesto', money(x.baseCents)),
          impuestoDetalle(x),
        ),
      ),
    ),
    infoAdicional(c),
  );
}

export function notaCreditoXml(d: DatosNotaCredito): string {
  const det = detalles(d.lineas, d.tarifas, d.pricesIncludeIva);
  const base = det.reduce((a, x) => a + x.baseCents, 0);
  const iva = det.reduce((a, x) => a + x.ivaCents, 0);
  const c = d.comprador;
  return el(
    'notaCredito',
    { id: 'comprobante', version: '1.1.0' },
    infoTributaria(d, '04'),
    el(
      'infoNotaCredito',
      null,
      tx('fechaEmision', fechaLocal(d.fechaEmision, d.timeZone)),
      tx('dirEstablecimiento', cleanText(d.emisor.dirEstablecimiento)),
      tx('tipoIdentificacionComprador', c.tipo),
      tx('razonSocialComprador', cleanText(c.razonSocial)),
      tx('identificacionComprador', c.identificacion),
      tx('contribuyenteEspecial', d.emisor.contribuyenteEspecial),
      tx('obligadoContabilidad', d.emisor.obligadoContabilidad ? 'SI' : 'NO'),
      tx('codDocModificado', '01'),
      tx('numDocModificado', d.numDocModificado),
      tx('fechaEmisionDocSustento', fechaLocal(d.fechaDocSustento, d.timeZone)),
      tx('totalSinImpuestos', money(base)),
      tx('valorModificacion', money(base + iva)),
      tx('moneda', 'DOLAR'),
      el(
        'totalConImpuestos',
        null,
        ...d.tarifas
          .filter((t) => t.grossCents > 0 || t.baseCents > 0)
          .map((t) =>
            el(
              'totalImpuesto',
              null,
              tx('codigo', '2'),
              tx('codigoPorcentaje', codigoPorcentaje(t.ivaRateBp)),
              tx('baseImponible', money(t.baseCents)),
              tx('valor', money(t.ivaCents)),
            ),
          ),
      ),
      tx('motivo', cleanText(d.motivo) || 'Anulación'),
    ),
    el(
      'detalles',
      null,
      ...det.map((x) =>
        el(
          'detalle',
          null,
          tx('codigoInterno', cleanText(x.linea.codigo, 25) || 'S/C'),
          tx('descripcion', cleanText(x.linea.descripcion) || 'Producto'),
          tx('cantidad', `${x.linea.cantidad}.000000`),
          tx('precioUnitario', unitario(x.brutoSinIvaCents, x.linea.cantidad)),
          tx('descuento', money(x.descuentoCents)),
          tx('precioTotalSinImpuesto', money(x.baseCents)),
          impuestoDetalle(x),
        ),
      ),
    ),
    infoAdicional(c),
  );
}
