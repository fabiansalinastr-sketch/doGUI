import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  type AuthUser,
  averageCents,
  type ConsolidatedReportDto,
  type DateRange,
  daysInRange,
  eachDay,
  localDateKey,
  type PayMethod,
  TIMEZONE,
  validateRange,
} from '@dogui/shared';
import { Prisma } from '@prisma/client';
import { AccountsService } from '../auth/accounts.service';
import { PrismaService } from '../prisma/prisma.service';

const TZ = TIMEZONE;
const n = (v: bigint | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);
const emptyMethods = (): Record<PayMethod, number> => ({
  EFECTIVO: 0,
  TARJETA: 0,
  TRANSFERENCIA: 0,
});

/**
 * Reporte consolidado de todos los locales de la cuenta del dueño.
 *
 * Es la ÚNICA lectura de la API que cruza restaurantes, por eso no usa TenantPrismaService:
 * - Los locales salen de la base a partir de la cuenta del token (nunca del cliente) y solo si el
 *   usuario de la petición sigue unido a esa cuenta.
 * - Cada tabla del FROM/JOIN filtra con `restaurantId = ANY(<esos locales>)`.
 * - Solo totales de ventas: nada de clientes, platos ni personal de otros locales.
 */
@Injectable()
export class ConsolidatedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async report(auth: AuthUser, range: DateRange): Promise<ConsolidatedReportDto> {
    const error = validateRange(range, localDateKey(new Date(), TZ));
    if (error) throw new BadRequestException(error);

    const accountId = auth.accountId;
    const me = accountId
      ? await this.prisma.user.findFirst({
          where: { id: auth.id, restaurantId: auth.restaurantId, accountId, active: true },
          select: { id: true },
        })
      : null;
    if (!accountId || !me) {
      throw new ForbiddenException(
        'Para ver el consolidado de tus locales entra con tu correo y contraseña.',
      );
    }
    const locales = await this.accounts.locales(accountId);
    const ids = locales.map((l) => l.id);

    const start = Prisma.sql`(${range.from}::date::timestamp AT TIME ZONE ${TZ})`;
    const end = Prisma.sql`((${range.to}::date + 1)::timestamp AT TIME ZONE ${TZ})`;

    const [daily, methods] = await Promise.all([
      this.prisma.$queryRaw<
        { restaurantId: string; date: string; sales: bigint | null; orders: bigint }[]
      >(Prisma.sql`
        SELECT b."restaurantId"::text AS "restaurantId",
               to_char(b."paidAt" AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS date,
               SUM(b."totalCents") AS sales,
               COUNT(DISTINCT b."orderId") AS orders
        FROM bills b
        WHERE b."restaurantId" = ANY(${ids}::uuid[])
          AND b.status = 'PAGADA'
          AND b."paidAt" >= ${start} AND b."paidAt" < ${end}
        GROUP BY 1, 2
        UNION ALL
        SELECT s."restaurantId"::text,
               to_char(s."createdAt" AT TIME ZONE ${TZ}, 'YYYY-MM-DD'),
               SUM(s."totalCents"),
               COUNT(*)
        FROM sales s
        WHERE s."restaurantId" = ANY(${ids}::uuid[])
          AND s.status = 'VENDIDA'
          AND s."createdAt" >= ${start} AND s."createdAt" < ${end}
        GROUP BY 1, 2`),
      this.prisma.$queryRaw<{ restaurantId: string; method: PayMethod; cents: bigint | null }[]>(
        Prisma.sql`
        SELECT p."restaurantId"::text AS "restaurantId", p.method::text AS method,
               SUM(p."amountCents") AS cents
        FROM payments p
        WHERE p."restaurantId" = ANY(${ids}::uuid[])
          AND p."createdAt" >= ${start} AND p."createdAt" < ${end}
        GROUP BY 1, 2
        UNION ALL
        SELECT sp."restaurantId"::text, sp.method::text, SUM(sp."amountCents")
        FROM sale_payments sp
        JOIN sales s ON s.id = sp."saleId" AND s."restaurantId" = ANY(${ids}::uuid[])
        WHERE sp."restaurantId" = ANY(${ids}::uuid[])
          AND s.status = 'VENDIDA'
          AND sp."createdAt" >= ${start} AND sp."createdAt" < ${end}
        GROUP BY 1, 2`,
      ),
    ]);

    const rows = locales.map((l) => {
      const mine = daily.filter((d) => d.restaurantId === l.id);
      const salesCents = mine.reduce((t, d) => t + n(d.sales), 0);
      const orders = mine.reduce((t, d) => t + n(d.orders), 0);
      const byMethod = emptyMethods();
      for (const m of methods) if (m.restaurantId === l.id) byMethod[m.method] += n(m.cents);
      return {
        ...l,
        salesCents,
        orders,
        avgTicketCents: averageCents(salesCents, orders),
        byMethod,
      };
    });

    const totalSales = rows.reduce((t, r) => t + r.salesCents, 0);
    const totalOrders = rows.reduce((t, r) => t + r.orders, 0);
    const byMethod = emptyMethods();
    for (const r of rows)
      for (const k of Object.keys(byMethod) as PayMethod[]) byMethod[k] += r.byMethod[k];

    return {
      from: range.from,
      to: range.to,
      days: daysInRange(range),
      totals: {
        salesCents: totalSales,
        orders: totalOrders,
        avgTicketCents: averageCents(totalSales, totalOrders),
      },
      byMethod,
      locales: rows,
      daily: eachDay(range).map((date) => {
        const byLocal: Record<string, number> = {};
        for (const l of locales) byLocal[l.id] = 0;
        for (const d of daily) if (d.date === date) byLocal[d.restaurantId]! += n(d.sales);
        return { date, salesCents: Object.values(byLocal).reduce((t, v) => t + v, 0), byLocal };
      }),
    };
  }
}
