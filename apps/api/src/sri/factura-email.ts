import { formatCents } from '@dogui/shared';
import { type ElectronicDoc, type Prisma } from '@prisma/client';
import { type MailMessage } from './mailer';
import { ridePdf } from './ride';

type Db = Prisma.TransactionClient;

/** XML que se entrega al cliente: el autorizado (con su autorización) o el firmado. */
export function xmlParaCliente(d: ElectronicDoc): { fileName: string; xml: string } | null {
  if (!d.signedXml) return null;
  const body = d.signedXml.replace(/^<\?xml[^>]*\?>/, '');
  const xml =
    d.status === 'AUTORIZADO'
      ? '<?xml version="1.0" encoding="UTF-8"?><autorizacion>' +
        `<estado>AUTORIZADO</estado><numeroAutorizacion>${d.authorizationNumber}</numeroAutorizacion>` +
        `<fechaAutorizacion>${d.authorizedAt?.toISOString() ?? ''}</fechaAutorizacion>` +
        `<ambiente>${d.environment}</ambiente><comprobante><![CDATA[${body}]]></comprobante>` +
        '</autorizacion>'
      : d.signedXml;
  return { fileName: `${d.kind === 'FACTURA' ? 'factura' : 'nota-credito'}-${d.number}.xml`, xml };
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const validEmail = (e: string | null | undefined): e is string =>
  !!e && e.length <= 200 && EMAIL_RE.test(e.trim());

/** Datos del cliente y del monto del comprobante (factura o nota de crédito). */
export async function destinoDe(
  db: Db,
  d: ElectronicDoc,
): Promise<{ email: string | null; name: string; totalCents: number }> {
  if (d.subscriptionPaymentId) {
    const p = await db.subscriptionPayment.findUniqueOrThrow({
      where: { id: d.subscriptionPaymentId },
    });
    return { email: p.buyerEmail, name: p.buyerName ?? '', totalCents: p.totalCents };
  }
  if (d.invoiceId || d.creditNoteId) {
    const inv = d.invoiceId
      ? await db.invoice.findUniqueOrThrow({
          where: { id: d.invoiceId },
          include: { bill: { select: { totalCents: true } } },
        })
      : (
          await db.creditNote.findUniqueOrThrow({
            where: { id: d.creditNoteId! },
            include: { invoice: { include: { bill: { select: { totalCents: true } } } } },
          })
        ).invoice;
    return {
      email: inv.customerEmail,
      name: inv.aNombreDe || inv.customerName,
      totalCents: inv.bill.totalCents,
    };
  }
  const sale = await db.sale.findUniqueOrThrow({ where: { id: (d.saleId ?? d.voidSaleId)! } });
  return {
    email: sale.customerEmail,
    name: sale.aNombreDe || sale.customerName,
    totalCents: sale.totalCents,
  };
}

/** Correo con el resumen del comprobante y el XML adjunto. */
export async function correoComprobante(
  db: Db,
  d: ElectronicDoc,
  to: string,
): Promise<MailMessage> {
  const r = await db.restaurant.findUniqueOrThrow({ where: { id: d.restaurantId } });
  const dest = await destinoDe(db, d);
  const file = xmlParaCliente(d);
  const tipo = d.kind === 'FACTURA' ? 'Factura' : 'Nota de crédito';
  const fecha = d.issuedAt.toLocaleDateString('es-EC', {
    timeZone: r.timezone,
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const nombre = dest.name && dest.name !== 'CONSUMIDOR FINAL' ? dest.name : '';
  const fila = (k: string, v: string) =>
    `<tr><td style="padding:4px 12px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`;
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#111;max-width:560px">
<p>Hola${nombre ? ` ${esc(nombre)}` : ''},</p>
<p>Te enviamos tu ${tipo.toLowerCase()} electrónica de <b>${esc(r.name)}</b>.</p>
<table style="border-collapse:collapse;margin:12px 0">
${fila(`${tipo} N.º`, d.number)}
${fila('Fecha', fecha)}
${fila('Total', formatCents(dest.totalCents))}
${fila('Emisor', `${r.legalName || r.name} · RUC ${r.ruc ?? ''}`)}
${fila('Autorización SRI', d.authorizationNumber ?? d.accessKey)}
</table>
${d.environment === 'PRUEBAS' ? '<p style="color:#b45309"><b>Ambiente de pruebas: este comprobante no tiene validez tributaria.</b></p>' : ''}
<p>Adjuntamos tu comprobante en PDF y el archivo XML autorizado por el SRI. Puedes verificarlo en
<a href="https://srienlinea.sri.gob.ec">srienlinea.sri.gob.ec</a> con el número de autorización.</p>
<p style="color:#777;font-size:12px">Enviado con doGui. Si no esperabas este correo, puedes ignorarlo.</p>
</body></html>`;
  return {
    to: to.trim(),
    toName: nombre || undefined,
    fromName: r.name,
    subject: `${tipo} ${d.number} · ${r.name}`,
    html,
    attachments: [
      ...(d.signedXml
        ? [
            {
              name: file!.fileName.replace(/xml$/, 'pdf'),
              content: await ridePdf({
                signedXml: d.signedXml,
                status: d.status,
                authorizationNumber: d.authorizationNumber,
                authorizedAt: d.authorizedAt,
                timeZone: r.timezone,
              }),
            },
          ]
        : []),
      ...(file ? [{ name: file.fileName, content: Buffer.from(file.xml, 'utf8') }] : []),
    ],
  };
}
