import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { type AuthUser, Rooms, type SocketAck, SocketCommands, SocketEvents } from '@dogui/shared';
import { type Server, type Socket } from 'socket.io';
import { type JwtPayload } from '../auth/auth.types';
import { runWithTenant } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

export interface SocketData {
  user?: AuthUser;
  /** Se resuelve cuando terminó la autenticación (el cliente puede enviar mensajes antes). */
  ready?: Promise<AuthUser | null>;
}

/**
 * Conexiones en tiempo real. Se autentican con el mismo JWT de acceso (en `auth.token`) y se
 * unen automáticamente a las salas de su restaurante y rol. Las pantallas de cocina se suscriben
 * además a una estación con `station.join`.
 */
@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly tp: TenantPrismaService,
  ) {}

  handleConnection(client: Socket): Promise<AuthUser | null> {
    const data = client.data as SocketData;
    data.ready = this.authenticate(client);
    return data.ready;
  }

  private async authenticate(client: Socket): Promise<AuthUser | null> {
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
      return null;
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
    if (user.role === 'DUENO' || user.role === 'CAJERO') {
      rooms.push(Rooms.cashier(user.restaurantId));
    }
    if (user.role === 'MESERO' || user.role === 'DUENO') rooms.push(Rooms.waiter(user.id));
    await client.join(rooms);
    this.logger.debug(`Socket ${client.id} → ${rooms.join(', ')}`);
    return user;
  }

  /** La pantalla de cocina se suscribe a UNA estación de su restaurante. */
  @SubscribeMessage(SocketCommands.STATION_JOIN)
  async joinStation(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { stationId?: unknown },
  ): Promise<SocketAck> {
    const user = await (client.data as SocketData).ready;
    if (!user) return { ok: false, message: 'Debes iniciar sesión.' };
    if (user.role !== 'COCINA' && user.role !== 'DUENO') {
      return { ok: false, message: 'Solo cocina puede abrir la pantalla de una estación.' };
    }
    const stationId = typeof body?.stationId === 'string' ? body.stationId : '';
    const ctx = {
      restaurantId: user.restaurantId,
      userId: user.id,
      role: user.role,
      deviceId: user.deviceId,
    };
    const station = /^[0-9a-f-]{36}$/i.test(stationId)
      ? await runWithTenant(ctx, () => this.tp.db.station.findUnique({ where: { id: stationId } }))
      : null;
    if (!station || !station.active) return { ok: false, message: 'La estación no existe.' };

    // Una pantalla muestra una sola estación a la vez.
    for (const room of client.rooms) {
      if (room.startsWith('station:')) await client.leave(room);
    }
    await client.join(Rooms.station(station.id));
    return { ok: true };
  }
}
