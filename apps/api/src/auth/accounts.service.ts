import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { type LocalSummary } from '@dogui/shared';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { hashSecret } from './crypto';

/**
 * Cuentas de dueño (correo y contraseña) que pueden tener varios locales.
 *
 * La cuenta NO es un dato de un restaurante: el cliente con filtro (`tp.db`) la rechaza y todo
 * acceso pasa por aquí, con PrismaService y una comprobación explícita. Regla de oro: desde un
 * local solo se puede cambiar el correo o la clave de una cuenta si es la propia o si esa cuenta
 * no tiene locales fuera de este (si no, un dueño podría tomar los otros locales de su socio).
 */
@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Locales en los que la cuenta tiene un dueño activo, en orden de alta. */
  async locales(accountId: string): Promise<LocalSummary[]> {
    const users = await this.prisma.user.findMany({
      // Los locales archivados por la plataforma ya no aparecen.
      where: {
        accountId,
        role: 'DUENO',
        active: true,
        deletedAt: null,
        restaurant: { archivedAt: null },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        restaurant: { select: { id: true, name: true, businessType: true, suspendedAt: true } },
      },
    });
    return users.map(({ restaurant: r }) => ({
      id: r.id,
      name: r.name,
      businessType: r.businessType === 'TIENDA' ? 'TIENDA' : 'RESTAURANTE',
      suspended: r.suspendedAt !== null,
    }));
  }

  /** Correo y si tiene clave, para mostrar al dueño en «Usuarios». */
  async summary(accountId: string | null): Promise<{ email: string; hasPassword: boolean } | null> {
    if (!accountId) return null;
    const a = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: { email: true, passwordHash: true },
    });
    return a ? { email: a.email, hasPassword: a.passwordHash !== null } : null;
  }

  async findByEmail(email: string) {
    return this.prisma.account.findUnique({ where: { email } });
  }

  /**
   * Cuenta para un dueño nuevo de un local: si el correo ya tiene cuenta, se usa esa (el local se
   * agrega a ella y su clave NO cambia); si no, se crea con la clave indicada.
   */
  async forNewOwner(
    email: string,
    name: string,
    password: string | undefined,
  ): Promise<{ accountId: string; existing: boolean }> {
    const found = await this.findByEmail(email);
    if (found) return { accountId: found.id, existing: true };
    if (!password) throw new BadRequestException('Asigna una contraseña al dueño.');
    try {
      const created = await this.prisma.account.create({
        data: { email, name, passwordHash: await hashSecret(password) },
      });
      return { accountId: created.id, existing: false };
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('Ese correo ya está registrado.');
      throw e;
    }
  }

  /**
   * ¿Puede el dueño `actorAccountId`, desde `restaurantId`, cambiar correo o clave de la cuenta?
   * Sí si es su propia cuenta o si la cuenta no tiene usuarios en otros locales.
   */
  async canManage(
    accountId: string,
    restaurantId: string,
    actorAccountId: string | null | undefined,
  ): Promise<boolean> {
    if (actorAccountId && actorAccountId === accountId) return true;
    const elsewhere = await this.prisma.user.count({
      where: { accountId, restaurantId: { not: restaurantId } },
    });
    return elsewhere === 0;
  }

  async setEmail(accountId: string, email: string): Promise<void> {
    try {
      await this.prisma.account.update({ where: { id: accountId }, data: { email } });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('Ese correo ya está registrado.');
      throw e;
    }
  }

  async setPassword(accountId: string, password: string): Promise<void> {
    await this.prisma.account.update({
      where: { id: accountId },
      data: { passwordHash: await hashSecret(password) },
    });
  }

  /** Usuarios de la cuenta (en todos sus locales), para cerrar sus sesiones. */
  async userIds(accountId: string): Promise<string[]> {
    const users = await this.prisma.user.findMany({ where: { accountId }, select: { id: true } });
    return users.map((u) => u.id);
  }

  /** Borra la cuenta si ya no tiene ningún usuario (dejó de ser dueño o se eliminó). */
  async pruneIfOrphan(accountId: string | null): Promise<void> {
    if (!accountId) return;
    await this.prisma.account.deleteMany({ where: { id: accountId, users: { none: {} } } });
  }
}

const isUnique = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
