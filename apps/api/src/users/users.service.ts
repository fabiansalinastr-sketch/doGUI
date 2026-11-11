import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type AuthUser, type DeleteResult, type UserDto } from '@dogui/shared';
import { Prisma, type User } from '@prisma/client';
import { hashSecret, pinLookup } from '../auth/crypto';
import { TokensService } from '../auth/tokens.service';
import { type Env } from '../config/env';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { type CreateUserDto, type UpdateUserDto } from './users.dto';

export function toUserDto(u: User): UserDto {
  return {
    id: u.id,
    name: u.name,
    role: u.role,
    email: u.email,
    active: u.active,
    hasPin: u.pinHash !== null,
    hasPassword: u.passwordHash !== null,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    deletedAt: u.deletedAt?.toISOString() ?? null,
  };
}

/** La base rechaza borrar algo que el historial usa (clave foránea). */
const isInUse = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003';

@Injectable()
export class UsersService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly tokens: TokensService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async list(): Promise<UserDto[]> {
    const users = await this.tp.db.user.findMany({
      orderBy: [{ active: 'desc' }, { role: 'asc' }, { name: 'asc' }],
    });
    return users.map(toUserDto);
  }

  async get(id: string): Promise<UserDto> {
    return toUserDto(await this.find(id));
  }

  async create(dto: CreateUserDto): Promise<UserDto> {
    if (dto.role === 'DUENO') {
      if (!dto.email || !dto.password) {
        throw new BadRequestException('El dueño necesita correo y contraseña para iniciar sesión.');
      }
    } else {
      if (!dto.pin) throw new BadRequestException('Asigna un PIN de 4 dígitos al empleado.');
      if (dto.email || dto.password) {
        throw new BadRequestException('Solo el dueño inicia sesión con correo y contraseña.');
      }
    }
    const restaurantId = requireRestaurantId();
    const passwordHash = dto.password ? await this.hash(dto.password) : null;
    const pin = dto.pin ? await this.pinFields(restaurantId, dto.pin) : {};
    const user = await this.save(() =>
      this.tp.db.user.create({
        data: {
          restaurantId,
          name: dto.name,
          role: dto.role,
          email: dto.email ?? null,
          passwordHash,
          ...pin,
        },
      }),
    );
    return toUserDto(user);
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser): Promise<UserDto> {
    const current = await this.find(id);
    const restaurantId = requireRestaurantId();
    const nextRole = dto.role ?? current.role;
    const nextActive = dto.active ?? current.active;

    if (id === actor.id && (dto.active === false || (dto.role && dto.role !== current.role))) {
      throw new BadRequestException('No puedes desactivarte ni cambiar tu propio rol.');
    }
    const losesOwner =
      current.role === 'DUENO' && current.active && (nextRole !== 'DUENO' || !nextActive);
    if (losesOwner) {
      const owners = await this.tp.db.user.count({ where: { role: 'DUENO', active: true } });
      if (owners <= 1) throw new ConflictException('Debe quedar al menos un dueño activo.');
    }
    if (nextRole === 'DUENO' && !(dto.email ?? current.email)) {
      throw new BadRequestException('El dueño necesita correo y contraseña para iniciar sesión.');
    }
    if (nextRole === 'DUENO' && !dto.password && !current.passwordHash) {
      throw new BadRequestException('Asigna una contraseña al dueño.');
    }
    if (nextRole !== 'DUENO' && (dto.email || dto.password)) {
      throw new BadRequestException('Solo el dueño inicia sesión con correo y contraseña.');
    }

    const data: Prisma.UserUncheckedUpdateInput = {
      name: dto.name,
      role: dto.role,
      active: dto.active,
      email: dto.email,
    };
    if (dto.password) data.passwordHash = await this.hash(dto.password);
    if (dto.pin) Object.assign(data, await this.pinFields(restaurantId, dto.pin));
    // Al dejar de ser dueño, la contraseña ya no sirve.
    if (nextRole !== 'DUENO' && current.role === 'DUENO') {
      data.email = null;
      data.passwordHash = null;
    }

    const user = await this.save(() => this.tp.db.user.update({ where: { id }, data }));

    // Cambios que invalidan las sesiones abiertas de ese usuario.
    if (
      dto.active === false ||
      dto.pin ||
      dto.password ||
      (dto.role && dto.role !== current.role)
    ) {
      await this.tokens.revokeAllForUser(id);
    }
    return toUserDto(user);
  }

  /**
   * Eliminar: si nunca tomó pedidos, cobró ni hizo nada registrado, se borra por completo. Si
   * tiene historial, se desactiva, se le quita el PIN y queda oculto (se puede recuperar).
   */
  async remove(id: string, actor: AuthUser): Promise<DeleteResult> {
    const user = await this.find(id);
    if (id === actor.id) throw new BadRequestException('No puedes eliminarte a ti mismo.');
    if (user.role === 'DUENO' && user.active && !user.deletedAt) {
      const owners = await this.tp.db.user.count({
        where: { role: 'DUENO', active: true, deletedAt: null },
      });
      if (owners <= 1) throw new ConflictException('Debe quedar al menos un dueño activo.');
    }
    await this.tokens.revokeAllForUser(id);
    try {
      await this.tp.db.$transaction([
        this.tp.db.refreshToken.deleteMany({ where: { userId: id } }),
        this.tp.db.user.delete({ where: { id } }),
      ]);
      return { result: 'BORRADO' };
    } catch (e) {
      if (!isInUse(e)) throw e;
    }
    await this.tp.db.user.update({
      where: { id },
      // Sin PIN: ese PIN queda libre para otra persona.
      data: { active: false, deletedAt: new Date(), pinHash: null, pinLookup: null },
    });
    return { result: 'OCULTO' };
  }

  /** Recuperar un usuario eliminado: vuelve inactivo y sin PIN (hay que asignarle uno). */
  async restore(id: string): Promise<UserDto> {
    await this.find(id);
    return toUserDto(await this.tp.db.user.update({ where: { id }, data: { deletedAt: null } }));
  }

  private async find(id: string): Promise<User> {
    const user = await this.tp.db.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('No se encontró el usuario.');
    return user;
  }

  private hash(secret: string) {
    return hashSecret(secret);
  }

  private async pinFields(restaurantId: string, pin: string) {
    const pepper = this.config.get('AUTH_PIN_PEPPER', { infer: true });
    return { pinHash: await this.hash(pin), pinLookup: pinLookup(pepper, restaurantId, pin) };
  }

  /** Traduce las violaciones de unicidad a mensajes claros. */
  private async save(op: () => Promise<User>): Promise<User> {
    try {
      return await op();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const target = String((e.meta as { target?: unknown } | undefined)?.target ?? '');
        if (target.includes('pinLookup')) {
          throw new ConflictException(
            'Ese PIN ya lo usa otra persona del restaurante. Elige otro.',
          );
        }
        if (target.includes('email')) throw new ConflictException('Ese correo ya está registrado.');
      }
      throw e;
    }
  }
}
