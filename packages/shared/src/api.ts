/** Contratos HTTP comunes. */

export interface HealthResponse {
  status: 'ok';
  service: 'dogui-api';
  version: string;
  db: 'ok';
  time: string;
}

/** Formato único de error que devuelve la API (mensajes siempre en español). */
export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  /** Detalle por campo cuando falla la validación. */
  details?: Record<string, string[]>;
  path: string;
  timestamp: string;
}
