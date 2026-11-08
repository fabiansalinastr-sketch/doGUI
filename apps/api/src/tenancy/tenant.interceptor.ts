import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { type AuthenticatedRequest } from '../auth/auth.types';
import { runWithTenant } from './tenant-context';

/**
 * Ejecuta el handler dentro del contexto del restaurante del usuario autenticado
 * (lo pone el JwtAuthGuard en `request.user`). Las rutas públicas pasan sin contexto.
 */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) return next.handle();

    const ctx = {
      restaurantId: user.restaurantId,
      userId: user.id,
      role: user.role,
      deviceId: user.deviceId,
    };
    return new Observable((subscriber) =>
      runWithTenant(ctx, () => next.handle().subscribe(subscriber)),
    );
  }
}
