import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { type AuthUser, Rooms, SocketEvents } from '@dogui/shared';
import { type Server, type Socket } from 'socket.io';
import { type JwtPayload } from '../auth/auth.types';

export interface SocketData {
  user: AuthUser;
}

/**
 * Conexiones en tiempo real. Se autentican con el mismo JWT de acceso (en `auth.token`) y se
 * unen automáticamente a las salas de su restaurante y rol. La sala de estación (KDS) se agrega
 * en la etapa 6.
 */
@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(private readonly jwt: JwtService) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = (client.handshake.auth as { token?: unknown } | undefined)?.token;
    let p: JwtPayload;
    try {
      if (typeof token !== 'string') throw new Error('sin token');
      p = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      client.emit(SocketEvents.AUTH_ERROR, {
        message: 'Tu sesión expiró. Vuelve a iniciar sesión.',
      });
      client.disconnect(true);
      return;
    }

    const user: AuthUser = {
      id: p.sub,
      restaurantId: p.rid,
      role: p.role,
      name: p.name,
      deviceId: p.did,
    };
    (client.data as SocketData).user = user;

    const rooms = [Rooms.restaurant(user.restaurantId)];
    if (user.role === 'DUENO') rooms.push(Rooms.owner(user.restaurantId));
    if (user.role === 'DUENO' || user.role === 'CAJERO')
      rooms.push(Rooms.cashier(user.restaurantId));
    if (user.role === 'MESERO' || user.role === 'DUENO') rooms.push(Rooms.waiter(user.id));
    await client.join(rooms);
    this.logger.debug(`Socket ${client.id} → ${rooms.join(', ')}`);
  }
}
