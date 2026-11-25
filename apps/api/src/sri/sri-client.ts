import { Injectable } from '@nestjs/common';
import { type Ambiente } from './comprobantes';
import { tagText, unescapeXml } from './xml';

/** Servicios web «offline» del SRI: recepción y autorización de comprobantes. */

const HOST: Record<Ambiente, string> = {
  PRUEBAS: 'https://celcer.sri.gob.ec',
  PRODUCCION: 'https://cel.sri.gob.ec',
};
const PATH = '/comprobantes-electronicos-ws';

export interface SriMensaje {
  identificador: string;
  mensaje: string;
  informacionAdicional?: string;
  tipo: string;
}

export interface Recepcion {
  estado: 'RECIBIDA' | 'DEVUELTA';
  mensajes: SriMensaje[];
}

export interface Autorizacion {
  /** EN_PROCESO: el SRI aún no tiene respuesta para esa clave. */
  estado: 'AUTORIZADO' | 'NO AUTORIZADO' | 'EN_PROCESO';
  numeroAutorizacion?: string;
  fechaAutorizacion?: string;
  mensajes: SriMensaje[];
}

export abstract class SriClient {
  abstract recibir(ambiente: Ambiente, xmlFirmado: string): Promise<Recepcion>;
  abstract autorizar(ambiente: Ambiente, claveAcceso: string): Promise<Autorizacion>;
}

export function parseMensajes(xml: string): SriMensaje[] {
  const out: SriMensaje[] = [];
  const re =
    /<mensaje>\s*<identificador>([\s\S]*?)<\/identificador>\s*(?:<mensaje>([\s\S]*?)<\/mensaje>)?\s*(?:<informacionAdicional>([\s\S]*?)<\/informacionAdicional>)?\s*<tipo>([\s\S]*?)<\/tipo>\s*<\/mensaje>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    out.push({
      identificador: unescapeXml(m[1]!.trim()),
      mensaje: unescapeXml((m[2] ?? '').trim()),
      ...(m[3] ? { informacionAdicional: unescapeXml(m[3].trim()) } : {}),
      tipo: unescapeXml(m[4]!.trim()),
    });
  }
  return out;
}

export function parseRecepcion(xml: string): Recepcion {
  const estado = tagText(xml, 'estado');
  if (estado !== 'RECIBIDA' && estado !== 'DEVUELTA') {
    throw new Error(`Respuesta inesperada del SRI (recepción): ${xml.slice(0, 300)}`);
  }
  return { estado, mensajes: parseMensajes(xml) };
}

export function parseAutorizacion(xml: string): Autorizacion {
  const blocks = xml.match(/<autorizacion>[\s\S]*?<\/autorizacion>/g) ?? [];
  if (blocks.length === 0) {
    if (/numeroComprobantes>\s*0\s*</.test(xml) || /<autorizaciones\s*\/>/.test(xml)) {
      return { estado: 'EN_PROCESO', mensajes: [] };
    }
    throw new Error(`Respuesta inesperada del SRI (autorización): ${xml.slice(0, 300)}`);
  }
  // Puede haber varios intentos: manda el autorizado si existe.
  const pick = blocks.find((b) => tagText(b, 'estado') === 'AUTORIZADO') ?? blocks[0]!;
  const estado = tagText(pick, 'estado');
  const mensajes = parseMensajes(pick.replace(/<comprobante>[\s\S]*?<\/comprobante>/, ''));
  if (estado === 'AUTORIZADO') {
    return {
      estado,
      numeroAutorizacion: tagText(pick, 'numeroAutorizacion') ?? undefined,
      fechaAutorizacion: tagText(pick, 'fechaAutorizacion') ?? undefined,
      mensajes,
    };
  }
  if (estado === 'NO AUTORIZADO') return { estado, mensajes };
  return { estado: 'EN_PROCESO', mensajes };
}

@Injectable()
export class SriHttpClient extends SriClient {
  private async soap(url: string, body: string): Promise<string> {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '' },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok && !text.includes('<')) throw new Error(`SRI respondió ${res.status}`);
    return text;
  }

  async recibir(ambiente: Ambiente, xmlFirmado: string): Promise<Recepcion> {
    const b64 = Buffer.from(xmlFirmado, 'utf8').toString('base64');
    const xml = await this.soap(
      `${HOST[ambiente]}${PATH}/RecepcionComprobantesOffline`,
      '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
        'xmlns:ec="http://ec.gob.sri.ws.recepcion"><soapenv:Header/><soapenv:Body>' +
        `<ec:validarComprobante><xml>${b64}</xml></ec:validarComprobante>` +
        '</soapenv:Body></soapenv:Envelope>',
    );
    return parseRecepcion(xml);
  }

  async autorizar(ambiente: Ambiente, claveAcceso: string): Promise<Autorizacion> {
    const xml = await this.soap(
      `${HOST[ambiente]}${PATH}/AutorizacionComprobantesOffline`,
      '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
        'xmlns:ec="http://ec.gob.sri.ws.autorizacion"><soapenv:Header/><soapenv:Body>' +
        `<ec:autorizacionComprobante><claveAccesoComprobante>${claveAcceso}</claveAccesoComprobante>` +
        '</ec:autorizacionComprobante></soapenv:Body></soapenv:Envelope>',
    );
    return parseAutorizacion(xml);
  }
}
