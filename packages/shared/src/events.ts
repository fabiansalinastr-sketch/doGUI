/**
 * Tipos de eventos de dominio que se registran en la tabla DomainEvent.
 * Son la materia prima para una futura capa de análisis; no disparan lógica por sí mismos.
 */
export const DomainEventType = {
  PEDIDO_CREADO: 'pedido.creado',
  RONDA_ENVIADA: 'pedido.ronda_enviada',
  PEDIDO_MOVIDO: 'pedido.movido',
  CUENTA_SOLICITADA: 'pedido.cuenta_solicitada',
  ITEM_EN_PREPARACION: 'item.en_preparacion',
  ITEM_LISTO: 'item.listo',
  ITEM_ENTREGADO: 'item.entregado',
  ITEM_CANCELADO: 'item.cancelado',
  PLATO_DISPONIBILIDAD: 'menu.disponibilidad',
  DESCUENTO_APLICADO: 'caja.descuento_aplicado',
  PAGO_REGISTRADO: 'caja.pago_registrado',
  COMPROBANTE_EMITIDO: 'caja.comprobante_emitido',
  CAJA_ABIERTA: 'caja.abierta',
  CAJA_CERRADA: 'caja.cerrada',
  COMPROBANTE_ANULADO: 'caja.comprobante_anulado',
  RESTAURANTE_CREADO: 'plataforma.restaurante_creado',
  RESTAURANTE_SUSPENDIDO: 'plataforma.restaurante_suspendido',
  RESTAURANTE_REACTIVADO: 'plataforma.restaurante_reactivado',
  RESTAURANTE_ARCHIVADO: 'plataforma.restaurante_archivado',
  RESTAURANTE_RESTAURADO: 'plataforma.restaurante_restaurado',
  CLAVE_RESTABLECIDA: 'plataforma.clave_restablecida',
  /** El administrador de la plataforma entró al negocio como su dueño (soporte). */
  ACCESO_COMO_DUENO: 'plataforma.acceso_como_dueno',
  /** Pago de la suscripción a doGui registrado (extiende el vencimiento). */
  SUSCRIPCION_PAGADA: 'plataforma.suscripcion_pagada',
  /** Vencimiento de la suscripción cambiado a mano, o plan quitado. */
  SUSCRIPCION_AJUSTADA: 'plataforma.suscripcion_ajustada',
  /** Se cambió el vendedor a cuyo nombre está el negocio. */
  VENDEDOR_ASIGNADO: 'plataforma.vendedor_asignado',
  CLIENTE_ANONIMIZADO: 'privacidad.cliente_anonimizado',
} as const;
export type DomainEventType = (typeof DomainEventType)[keyof typeof DomainEventType];
