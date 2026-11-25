import { DOMParser, type Element } from '@xmldom/xmldom';
import bwipjs from 'bwip-js';
import PDFDocument from 'pdfkit';

/**
 * RIDE (Representación Impresa del Documento Electrónico) en PDF, armado desde el XML firmado:
 * así lo impreso siempre coincide con lo que recibió el SRI.
 */

export interface RideInput {
  signedXml: string;
  status: string;
  authorizationNumber: string | null;
  authorizedAt: Date | null;
  timeZone: string;
}

const FORMA_PAGO: Record<string, string> = {
  '01': 'Sin utilización del sistema financiero',
  '15': 'Compensación de deudas',
  '16': 'Tarjeta de débito',
  '17': 'Dinero electrónico',
  '18': 'Tarjeta prepago',
  '19': 'Tarjeta de crédito',
  '20': 'Otros con utilización del sistema financiero',
  '21': 'Endoso de títulos',
};

const TARIFA: Record<string, string> = {
  '0': '0%',
  '2': '12%',
  '3': '14%',
  '4': '15%',
  '5': '5%',
  '6': 'No objeto de IVA',
  '7': 'Exento de IVA',
  '8': '8%',
  '10': '13%',
};

function child(el: Element | null | undefined, name: string): Element | null {
  if (!el) return null;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).localName === name) return n as Element;
  }
  return null;
}

function children(el: Element | null | undefined, name: string): Element[] {
  const out: Element[] = [];
  if (!el) return out;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).localName === name) out.push(n as Element);
  }
  return out;
}

const text = (el: Element | null | undefined, name: string): string =>
  child(el, name)?.textContent?.trim() ?? '';

/** Precio unitario con 2 a 4 decimales (el XML lleva hasta 6). */
const unitPrice = (s: string) => {
  const f = Number(s || 0).toFixed(4);
  if (f.endsWith('00')) return f.slice(0, -2);
  return f.endsWith('0') ? f.slice(0, -1) : f;
};

const num = (s: string) => (s ? Number(s).toFixed(2) : '0.00');

export async function ridePdf(input: RideInput): Promise<Buffer> {
  const xml = new DOMParser().parseFromString(input.signedXml, 'text/xml');
  const root = xml.documentElement as Element | null;
  if (!root) throw new Error('XML inválido');
  const esFactura = root.localName === 'factura';
  const it = child(root, 'infoTributaria');
  const info = child(root, esFactura ? 'infoFactura' : 'infoNotaCredito');
  const clave = text(it, 'claveAcceso');
  const ambiente = text(it, 'ambiente') === '2' ? 'PRODUCCIÓN' : 'PRUEBAS';

  const barcode = await bwipjs.toBuffer({
    bcid: 'code128',
    text: clave,
    scale: 2,
    height: 10,
    includetext: false,
  });

  const doc = new PDFDocument({ size: 'A4', margin: 36 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(chunks))),
  );

  const L = 36;
  const W = doc.page.width - 72;
  const half = (W - 10) / 2;
  const R = L + half + 10;
  const top = 36;

  // ── Emisor (izquierda) ──
  const nombre = text(it, 'nombreComercial') || text(it, 'razonSocial');
  doc
    .font('Helvetica-Bold')
    .fontSize(15)
    .text(nombre, L + 8, top + 8, { width: half - 16 });
  doc.moveDown(0.4).font('Helvetica').fontSize(8.5);
  const emisor: [string, string][] = [
    ['Razón social', text(it, 'razonSocial')],
    ['Dirección matriz', text(it, 'dirMatriz')],
    ['Dirección sucursal', text(info, 'dirEstablecimiento')],
  ];
  const especial = text(info, 'contribuyenteEspecial');
  if (especial) emisor.push(['Contribuyente especial Nº', especial]);
  emisor.push(['Obligado a llevar contabilidad', text(info, 'obligadoContabilidad') || 'NO']);
  for (const [k, v] of emisor) {
    if (!v) continue;
    doc.font('Helvetica-Bold').text(`${k}: `, { continued: true, width: half - 16 });
    doc.font('Helvetica').text(v, { width: half - 16 });
  }
  const rimpe = text(it, 'contribuyenteRimpe');
  if (rimpe)
    doc
      .moveDown(0.3)
      .font('Helvetica-Bold')
      .text(rimpe, { width: half - 16 });
  const leftBottom = doc.y + 8;

  // ── Comprobante (derecha) ──
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .text(`R.U.C.: ${text(it, 'ruc')}`, R + 8, top + 8);
  doc.fontSize(13).text(esFactura ? 'FACTURA' : 'NOTA DE CRÉDITO', R + 8, doc.y + 4);
  doc
    .fontSize(10)
    .text(`No. ${text(it, 'estab')}-${text(it, 'ptoEmi')}-${text(it, 'secuencial')}`, R + 8);
  doc
    .moveDown(0.4)
    .fontSize(8.5)
    .text('NÚMERO DE AUTORIZACIÓN', R + 8);
  doc
    .font('Helvetica')
    .fontSize(8)
    .text(input.authorizationNumber ?? clave, R + 8, doc.y, {
      width: half - 16,
    });
  doc
    .moveDown(0.3)
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text('FECHA Y HORA DE AUTORIZACIÓN', R + 8);
  doc
    .font('Helvetica')
    .text(
      input.authorizedAt
        ? input.authorizedAt.toLocaleString('es-EC', { timeZone: input.timeZone })
        : 'En trámite',
      R + 8,
    );
  doc
    .moveDown(0.3)
    .font('Helvetica-Bold')
    .text(`AMBIENTE: `, R + 8, doc.y, { continued: true });
  doc.font('Helvetica').text(ambiente);
  doc.font('Helvetica-Bold').text('EMISIÓN: ', R + 8, doc.y, { continued: true });
  doc.font('Helvetica').text('NORMAL');
  doc
    .moveDown(0.3)
    .font('Helvetica-Bold')
    .text('CLAVE DE ACCESO', R + 8);
  doc.image(barcode, R + 8, doc.y + 2, { width: half - 16, height: 34 });
  doc.y += 38;
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .text(clave, R + 8, doc.y, { width: half - 16, align: 'center' });
  const rightBottom = doc.y + 8;

  const headBottom = Math.max(leftBottom, rightBottom);
  doc.roundedRect(L, top, half, headBottom - top, 6).stroke();
  doc.roundedRect(R, top, half, headBottom - top, 6).stroke();

  // ── Comprador ──
  let y = headBottom + 10;
  doc.fontSize(8.5);
  const comprador: [string, string][] = [
    ['Razón social / Nombres y apellidos', text(info, 'razonSocialComprador')],
    ['Identificación', text(info, 'identificacionComprador')],
    ['Fecha de emisión', text(info, 'fechaEmision')],
  ];
  if (!esFactura) {
    comprador.push(
      ['Comprobante que se modifica', `FACTURA ${text(info, 'numDocModificado')}`],
      ['Fecha de emisión (comprobante a modificar)', text(info, 'fechaEmisionDocSustento')],
      ['Razón de modificación', text(info, 'motivo')],
    );
  }
  const dir = text(info, 'direccionComprador');
  if (dir) comprador.push(['Dirección', dir]);
  doc.x = L + 8;
  doc.y = y + 8;
  for (const [k, v] of comprador) {
    doc.font('Helvetica-Bold').text(`${k}: `, L + 8, doc.y, { continued: true, width: W - 16 });
    doc.font('Helvetica').text(v || '—', { width: W - 16 });
  }
  doc.rect(L, y, W, doc.y + 6 - y).stroke();
  y = doc.y + 16;

  // ── Detalle ──
  const cols = [
    { h: 'Cód. principal', w: 70, a: 'left' as const },
    { h: 'Cant.', w: 45, a: 'right' as const },
    { h: 'Descripción', w: W - 70 - 45 - 70 - 60 - 70, a: 'left' as const },
    { h: 'Precio unitario', w: 70, a: 'right' as const },
    { h: 'Descuento', w: 60, a: 'right' as const },
    { h: 'Precio total', w: 70, a: 'right' as const },
  ];
  const row = (vals: string[], bold: boolean) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    const hs = vals.map((v, i) => doc.heightOfString(v, { width: cols[i]!.w - 8 }));
    const h = Math.max(...hs) + 8;
    if (y + h > doc.page.height - 200) {
      doc.addPage();
      y = 36;
    }
    let x = L;
    vals.forEach((v, i) => {
      doc.rect(x, y, cols[i]!.w, h).stroke();
      doc.text(v, x + 4, y + 4, { width: cols[i]!.w - 8, align: cols[i]!.a });
      x += cols[i]!.w;
    });
    y += h;
  };
  row(
    cols.map((c) => c.h),
    true,
  );
  for (const d of children(child(root, 'detalles'), 'detalle')) {
    row(
      [
        text(d, 'codigoPrincipal') || text(d, 'codigoInterno'),
        Number(text(d, 'cantidad')).toString(),
        text(d, 'descripcion'),
        unitPrice(text(d, 'precioUnitario')),
        num(text(d, 'descuento')),
        num(text(d, 'precioTotalSinImpuesto')),
      ],
      false,
    );
  }

  // ── Totales (derecha) ──
  y += 10;
  if (y > doc.page.height - 220) {
    doc.addPage();
    y = 36;
  }
  const totY = y;
  const totals: [string, string][] = [];
  const impuestos = children(child(info, 'totalConImpuestos'), 'totalImpuesto');
  let iva = 0;
  for (const t of impuestos) {
    const label = TARIFA[text(t, 'codigoPorcentaje')] ?? `${text(t, 'tarifa')}%`;
    totals.push([`SUBTOTAL ${label}`, num(text(t, 'baseImponible'))]);
    iva += Number(text(t, 'valor') || 0);
  }
  totals.push(['SUBTOTAL SIN IMPUESTOS', num(text(info, 'totalSinImpuestos'))]);
  if (esFactura) totals.push(['TOTAL DESCUENTO', num(text(info, 'totalDescuento'))]);
  const ivaLabel = impuestos
    .map((t) => TARIFA[text(t, 'codigoPorcentaje')])
    .filter((l) => l && l !== '0%')
    .join(' / ');
  totals.push([`IVA ${ivaLabel || ''}`.trim(), iva.toFixed(2)]);
  if (esFactura) {
    totals.push(['PROPINA / SERVICIO', num(text(info, 'propina'))]);
    totals.push(['VALOR TOTAL', num(text(info, 'importeTotal'))]);
  } else {
    totals.push(['VALOR TOTAL', num(text(info, 'valorModificacion'))]);
  }
  const tw = 230;
  const tx = L + W - tw;
  for (const [i, [k, v]] of totals.entries()) {
    const last = i === totals.length - 1;
    doc.rect(tx, y, tw - 80, 16).stroke();
    doc.rect(tx + tw - 80, y, 80, 16).stroke();
    doc.font(last ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    doc.text(k, tx + 4, y + 4, { width: tw - 88 });
    doc.text(`$ ${v}`, tx + tw - 76, y + 4, { width: 72, align: 'right' });
    y += 16;
  }

  // ── Información adicional y forma de pago (izquierda) ──
  let ly = totY;
  const lw = W - tw - 12;
  const adicional = children(child(root, 'infoAdicional'), 'campoAdicional');
  if (adicional.length) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text('Información adicional', L + 6, ly + 6);
    doc.font('Helvetica').fontSize(8);
    for (const c of adicional) {
      doc.text(`${c.getAttribute('nombre')}: ${c.textContent ?? ''}`, L + 6, doc.y + 2, {
        width: lw - 12,
      });
    }
    doc.rect(L, ly, lw, doc.y + 6 - ly).stroke();
    ly = doc.y + 14;
  }
  const pagos = children(child(info, 'pagos'), 'pago');
  if (pagos.length) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text('Forma de pago', L + 6, ly);
    ly = doc.y + 4;
    for (const p of pagos) {
      doc.font('Helvetica').fontSize(8);
      const label = FORMA_PAGO[text(p, 'formaPago')] ?? text(p, 'formaPago');
      doc.text(label, L + 6, ly, { width: lw - 90 });
      doc.text(`$ ${num(text(p, 'total'))}`, L + lw - 80, ly, { width: 74, align: 'right' });
      ly = doc.y + 3;
    }
  }

  if (ambiente === 'PRUEBAS') {
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#b45309')
      .text(
        'AMBIENTE DE PRUEBAS: este documento no tiene validez tributaria.',
        L,
        Math.max(y, ly) + 16,
        { width: W, align: 'center' },
      )
      .fillColor('black');
  }
  if (input.status !== 'AUTORIZADO') {
    doc
      .font('Helvetica')
      .fontSize(8)
      .text('Comprobante pendiente de autorización del SRI.', L, doc.y + 6, {
        width: W,
        align: 'center',
      });
  }

  doc.end();
  return done;
}
