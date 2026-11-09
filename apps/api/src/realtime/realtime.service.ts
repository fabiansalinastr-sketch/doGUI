import { Injectable } from '@nestjs/common';
import { Rooms, type SocketEvent, SocketEvents } from '@dogui/shared';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { RealtimeGateway } from './realtime.gateway';

/**
 * Emisión de eventos a las salas. Los métodos sin restaurantId explícito usan el del usuario
 * en contexto, así un módulo nunca puede avisar a otro restaurante por error.
 */
@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}

  /**
   * Plataforma: cierra las conexiones en vivo de un restaurante suspendido (con aviso). Es el
   * único método que recibe el restaurante explícito, porque lo usa el administrador de doGui.
   */
  disconnectRestaurant(restaurantId: string, message: string): void {
    const room = this.gateway.server?.in(Rooms.restaurant(restaurantId));
    room?.emit(SocketEvents.AUTH_ERROR, { message });
    room?.disconnectSockets(true);
  }

  /** Todo el personal conectado del restaurante actual. */
  toRestaurant(event: SocketEvent, payload: object = {}): void {
    this.gateway.server?.to(Rooms.restaurant(requireRestaurantId())).emit(event, payload);
  }

  toOwners(event: SocketEvent, payload: object = {}): void {
    this.gateway.server?.to(Rooms.owner(requireRestaurantId())).emit(event, payload);
  }

  toCashiers(event: SocketEvent, payload: object = {}): void {
    this.gateway.server?.to(Rooms.cashier(requireRestaurantId())).emit(event, payload);
  }

  toStation(stationId: string, event: SocketEvent, payload: object = {}): void {
    this.gateway.server?.to(Rooms.station(stationId)).emit(event, payload);
  }

  toWaiter(userId: string, event: SocketEvent, payload: object = {}): void {
    this.gateway.server?.to(Rooms.waiter(userId)).emit(event, payload);
  }
}
