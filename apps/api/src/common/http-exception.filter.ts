import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { type ApiErrorBody } from '@dogui/shared';
import { type Request, type Response } from 'express';

/** Mensajes genéricos en español cuando la excepción no trae uno propio. */
const DEFAULT_MESSAGES: Record<number, string> = {
  400: 'La solicitud no es válida.',
  401: 'Debes iniciar sesión.',
  403: 'No tienes permiso para realizar esta acción.',
  404: 'No se encontró el recurso solicitado.',
  409: 'La operación entra en conflicto con el estado actual.',
  413: 'Los datos enviados son demasiado grandes.',
  415: 'El formato de los datos no es válido.',
  422: 'No se pudo procesar la solicitud.',
  429: 'Demasiados intentos. Espera un momento e inténtalo de nuevo.',
  500: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
};

const ERROR_NAMES: Record<number, string> = {
  400: 'Solicitud inválida',
  401: 'No autenticado',
  403: 'Prohibido',
  413: 'Demasiado grande',
  415: 'Formato no soportado',
  404: 'No encontrado',
  409: 'Conflicto',
  422: 'No procesable',
  429: 'Demasiadas solicitudes',
  500: 'Error interno',
  503: 'Servicio no disponible',
};

/** Nest/Express devuelven algunos mensajes en inglés; los traducimos. */
function translate(message: string, status: number): string {
  if (/^Cannot (GET|POST|PUT|PATCH|DELETE) /.test(message)) return DEFAULT_MESSAGES[404]!;
  if (/ThrottlerException|Too Many Requests/i.test(message)) return DEFAULT_MESSAGES[429]!;
  if (/Validation failed \(uuid/i.test(message)) return 'El identificador no es válido.';
  if (/^Unexpected token|JSON/.test(message) && status === 400)
    return 'El cuerpo JSON no es válido.';
  if (
    /^(Unauthorized|Forbidden resource|Not Found|Bad Request|Internal server error)$/i.test(message)
  )
    return DEFAULT_MESSAGES[status] ?? message;
  return message;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    // Errores del lector del cuerpo de la petición (body-parser): traen su propio código 4xx
    // (413 cuerpo demasiado grande, 400 JSON roto, 415 tipo no soportado). No son fallas internas.
    const parserStatus = bodyParserStatus(exception);
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : (parserStatus ?? HttpStatus.INTERNAL_SERVER_ERROR);

    let message = DEFAULT_MESSAGES[status] ?? DEFAULT_MESSAGES[500]!;
    let details: Record<string, string[]> | undefined;

    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = translate(body, status);
      } else if (body && typeof body === 'object') {
        const b = body as { message?: unknown; details?: Record<string, string[]> };
        if (typeof b.message === 'string') message = translate(b.message, status);
        else if (Array.isArray(b.message)) message = DEFAULT_MESSAGES[400]!;
        details = b.details;
      }
    } else if (parserStatus) {
      message = DEFAULT_MESSAGES[parserStatus] ?? DEFAULT_MESSAGES[400]!;
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    const payload: ApiErrorBody = {
      statusCode: status,
      error: ERROR_NAMES[status] ?? 'Error',
      message,
      ...(details ? { details } : {}),
      path: req.url,
      timestamp: new Date().toISOString(),
    };
    res.status(status).json(payload);
  }
}

/** Código 4xx de un error de body-parser (`type: "entity.too.large"`, etc.), o null. */
function bodyParserStatus(e: unknown): number | null {
  if (!e || typeof e !== 'object') return null;
  const { type, status } = e as { type?: unknown; status?: unknown };
  if (typeof type !== 'string' || (!type.startsWith('entity.') && type !== 'charset.unsupported')) {
    return null;
  }
  return typeof status === 'number' && status >= 400 && status < 500 ? status : 400;
}
