import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type AuthUser, type DeleteResult, type UserDto } from '@dogui/shared';
import { Prisma, type User } from '@prisma/client';
import { AccountsService } from '../auth/accounts.service';
import { hashSecret, pinLookup } from '../auth/crypto';
import { TokensService } from '../auth/tokens.service';
import { type Env } from '../config/env';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { type CreateUserDto, type UpdateUserDto } from './users.dto';

/** El correo y la clave son de la cuenta del dueño (Account), no del usuario del local. */
const WITH_ACCOUNT = { account: { select: { email: true, passwordHash: true } } } as const;
type UserWithAccount = User & { account: { email: string; passwordHash: string | null } | null };

export function toUserDto(u: UserWithAccount): UserDto {
  return {
    id: u.id,
    name: u.name,
    role: u.role,
    email: u.account?.email ?? null,
    active: u.active,
    hasPin: u.pinHash !== null,
    hasPassword: !!u.account?.passwordHash,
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
    private readonly accounts: AccountsService,
  ) {}

  async list(): Promise<UserDto[]> {
    const users = await this.tp.db.user.findMany({
      include: WITH_ACCOUNT,
      orderBy: [{ active: 'desc' }, { role: 'asc' }, { name: 'asc' }],
    });
    return users.map(toUserDto);
  }

  async get(id: string): Promise<UserDto> {
    return toUserDto(await this.find(id));
  }

  async create(dto: CreateUserDto): Promise<UserDto> {
    if (dto.role === 'DUENO') {
      if (!dto.email) {
        throw new BadRequestException('El dueño necesita correo y contraseña para iniciar sesión.');
      }
    } else {
      if (!dto.pin) throw new BadRequestException('Asigna un PIN de 4 dígitos al empleado.');
      if (dto.email || dto.password) {
        throw new BadRequestException('Solo el dueño inicia sesión con correo y contraseña.');
      }
    }
    const restaurantId = requireRestaurantId();
    // Si el correo ya tiene cuenta en doGui, este local se agrega a esa cuenta (su clave no cambia).
    const account = dto.email
      ? await this.accounts.forNewOwner(dto.email, dto.name, dto.password)
      : null;
    const pin = dto.pin ? await this.pinFields(restaurantId, dto.pin) : {};
    try {
      const user = await this.save(() =>
        this.tp.db.user.create({
          data: {
            restaurantId,
            name: dto.name,
            role: dto.role,
            accountId: account?.accountId ?? null,
            ...pin,
          },
          include: WITH_ACCOUNT,
        }),
      );
      return toUserDto(user);
    } catch (e) {
      if (account && !account.existing) await this.accounts.pruneIfOrphan(account.accountId);
      throw e;
    }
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
    if (nextRole !== 'DUENO' && (dto.email || dto.password)) {
      throw new BadRequestException('Solo el dueño inicia sesión con correo y contraseña.');
    }

    const data: Prisma.UserUncheckedUpdateInput = {
      name: dto.name,
      role: dto.role,
      active: dto.active,
    };
    if (dto.pin) Object.assign(data, await this.pinFields(restaurantId, dto.pin));

    // Correo y clave son de la cuenta, que puede tener otros locales.
    let accountId = current.accountId;
    const newEmail = dto.email && dto.email !== current.account?.email ? dto.email : undefined;
    let newAccount = false;
    if (nextRole === 'DUENO' && accountId) {
      if (
        (newEmail || dto.password) &&
        !(await this.accounts.canManage(accountId, restaurantId, actor.accountId))
      ) {
        throw new ForbiddenException(
          'Ese dueño también maneja otros locales: solo él puede cambiar su correo o su contraseña.',
        );
      }
    } else if (nextRole === 'DUENO') {
      if (!dto.email) {
        throw new BadRequestException('El dueño necesita correo y contraseña para iniciar sesión.');
      }
      const acc = await this.accounts.forNewOwner(
        dto.email,
        dto.name ?? current.name,
        dto.password,
      );
      accountId = acc.accountId;
      newAccount = !acc.existing;
      data.accountId = accountId;
    }
    // Al dejar de ser dueño, la cuenta ya no le da acceso a este local.
    const leavesAccount = nextRole !== 'DUENO' && current.accountId !== null;
    if (leavesAccount) data.accountId = null;

    let user: UserWithAccount;
    try {
      user = await this.save(() =>
        this.tp.db.user.update({ where: { id }, data, include: WITH_ACCOUNT }),
      );
    } catch (e) {
      if (newAccount) await this.accounts.pruneIfOrphan(accountId);
      throw e;
    }
    if (nextRole === 'DUENO' && accountId && accountId === current.accountId) {
      if (newEmail) await this.accounts.setEmail(accountId, newEmail);
      if (dto.password) {
        await this.accounts.setPassword(accountId, dto.password);
        // La clave nueva vale en todos sus locales: se cierran todas sus sesiones.
        for (const uid of await this.accounts.userIds(accountId)) {
          if (uid !== id) await this.tokens.revokeAllForUser(uid);
        }
      }
      if (newEmail || dto.password) {
        user = (await this.tp.db.user.findUnique({ where: { id }, include: WITH_ACCOUNT }))!;
      }
    }
    if (leavesAccount) await this.accounts.pruneIfOrphan(current.accountId);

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
      await this.accounts.pruneIfOrphan(user.accountId);
      return { result: 'BORRADO' };
    } catch (e) {
      if (!isInUse(e)) throw e;
    }
    await this.tp.db.user.update({
      where: { id },
      // Sin PIN: ese PIN queda libre para otra persona. Sin cuenta: su correo ya no entra aquí.
      data: {
        active: false,
        deletedAt: new Date(),
        pinHash: null,
        pinLookup: null,
        accountId: null,
      },
    });
    await this.accounts.pruneIfOrphan(user.accountId);
    return { result: 'OCULTO' };
  }

  /** Recuperar un usuario eliminado: vuelve inactivo y sin PIN (hay que asignarle uno). */
  async restore(id: string): Promise<UserDto> {
    await this.find(id);
    return toUserDto(
      await this.tp.db.user.update({
        where: { id },
        data: { deletedAt: null },
        include: WITH_ACCOUNT,
      }),
    );
  }

  private async find(id: string): Promise<UserWithAccount> {
    const user = await this.tp.db.user.findUnique({ where: { id }, include: WITH_ACCOUNT });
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
  private async save<T>(op: () => Promise<T>): Promise<T> {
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
        if (target.includes('accountId')) {
          throw new ConflictException('Ese correo ya es dueño de este local.');
        }
      }
      throw e;
    }
  }
}
