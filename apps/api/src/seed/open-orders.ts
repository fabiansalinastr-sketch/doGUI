import { DomainEventType } from '@dogui/shared';
import { type ItemStatus, type OrderStatus, type Prisma, type PrismaClient } from '@prisma/client';
import { type HistoryContext } from './history';
import { type Rng } from './random';
import { addMinutes } from './time';

/**
 * Pedidos abiertos "ahora mismo", para que al entrar haya mesas ocupadas, una por cobrar y
 * platos en distintos estados en las pantallas de cocina.
 */
interface Line {
  dish: string;
  qty: number;
  status: ItemStatus;
  notes?: string;
}

interface OpenOrderSpec {
  table: number;
  waiter: 'mesero1' | 'mesero2';
  guests: number;
  openedMinAgo: number;
  status: OrderStatus;
  rounds: { sentMinAgo: number; lines: Line[] }[];
}

const SPECS: OpenOrderSpec[] = [
  {
    table: 2,
    waiter: 'mesero1',
    guests: 2,
    openedMinAgo: 25,
    status: 'ABIERTO',
    rounds: [
      {
        sentMinAgo: 22,
        lines: [
          { dish: 'Encebollado', qty: 2, status: 'ENTREGADO' },
          { dish: 'Jugo natural', qty: 2, status: 'ENTREGADO', notes: 'De mora' },
        ],
      },
      {
        sentMinAgo: 6,
        lines: [
          { dish: 'Churrasco', qty: 1, status: 'EN_PREPARACION', notes: 'Término medio' },
          {
            dish: 'Bolón de verde',
            qty: 1,
            status: 'PENDIENTE',
            notes: 'Mixto, queso y chicharrón',
          },
        ],
      },
    ],
  },
  {
    table: 5,
    waiter: 'mesero2',
    guests: 4,
    openedMinAgo: 18,
    status: 'ABIERTO',
    rounds: [
      {
        sentMinAgo: 16,
        lines: [
          { dish: 'Seco de pollo', qty: 2, status: 'LISTO' },
          { dish: 'Parrillada para dos', qty: 1, status: 'EN_PREPARACION' },
          { dish: 'Ceviche de camarón', qty: 1, status: 'PENDIENTE', notes: 'Sin cebolla' },
          { dish: 'Limonada', qty: 4, status: 'LISTO' },
        ],
      },
    ],
  },
  {
    table: 7,
    waiter: 'mesero1',
    guests: 3,
    openedMinAgo: 70,
    status: 'POR_COBRAR',
    rounds: [
      {
        sentMinAgo: 66,
        lines: [
          { dish: 'Bandera', qty: 1, status: 'ENTREGADO' },
          { dish: 'Fritada', qty: 2, status: 'ENTREGADO' },
          { dish: 'Jugo natural', qty: 3, status: 'ENTREGADO' },
        ],
      },
    ],
  },
  {
    table: 9,
    waiter: 'mesero2',
    guests: 2,
    openedMinAgo: 4,
    status: 'ABIERTO',
    rounds: [
      {
        sentMinAgo: 2,
        lines: [
          { dish: 'Llapingachos', qty: 2, status: 'PENDIENTE' },
          { dish: 'Locro de papa', qty: 1, status: 'PENDIENTE', notes: 'Sin aguacate' },
        ],
      },
    ],
  },
];

export async function createOpenOrders(
  prisma: PrismaClient,
  rng: Rng,
  ctx: {
    restaurantId: string;
    users: HistoryContext['users'];
    dishes: HistoryContext['dishes'];
    tableIds: string[];
    startNumber: number;
    now: Date;
  },
): Promise<number> {
  const { restaurantId, users, now } = ctx;
  const ago = (min: number) => addMinutes(now, -min);
  let number = ctx.startNumber;

  for (const spec of SPECS) {
    number += 1;
    const waiterId = users[spec.waiter];
    const orderId = rng.uuid();
    const openedAt = ago(spec.openedMinAgo);
    await prisma.order.create({
      data: {
        id: orderId,
        restaurantId,
        clientId: rng.uuid(),
        number,
        tableId: ctx.tableIds[spec.table - 1]!,
        waiterId,
        guests: spec.guests,
        status: spec.status,
        openedAt,
        createdAt: openedAt,
        billRequestedAt: spec.status === 'POR_COBRAR' ? ago(3) : null,
      },
    });

    for (const [ri, round] of spec.rounds.entries()) {
      const roundId = rng.uuid();
      const sentAt = ago(round.sentMinAgo);
      await prisma.orderRound.create({
        data: {
          id: roundId,
          restaurantId,
          orderId,
          clientId: rng.uuid(),
          number: ri + 1,
          sentAt,
          sentById: waiterId,
        },
      });
      const items: Prisma.OrderItemCreateManyInput[] = round.lines.map((l, li) => {
        const dish = ctx.dishes.find((d) => d.name === l.dish);
        if (!dish) throw new Error(`Plato de ejemplo inexistente: ${l.dish}`);
        const cook = dish.stationKey === 'parrilla' ? users.parrilla : users.cocina;
        const started = l.status !== 'PENDIENTE';
        const ready = l.status === 'LISTO' || l.status === 'ENTREGADO';
        const preparingAt = addMinutes(sentAt, 1);
        const readyAt = addMinutes(sentAt, Math.max(2, round.sentMinAgo - 3));
        return {
          restaurantId,
          orderId,
          roundId,
          clientId: rng.uuid(),
          dishId: dish.id,
          stationId: dish.stationId,
          dishName: dish.name,
          unitPriceCents: dish.priceCents,
          quantity: l.qty,
          notes: l.notes ?? null,
          status: l.status,
          createdAt: new Date(sentAt.getTime() + li),
          createdById: waiterId,
          preparingAt: started ? preparingAt : null,
          preparingById: started ? cook : null,
          readyAt: ready ? readyAt : null,
          readyById: ready ? cook : null,
          deliveredAt: l.status === 'ENTREGADO' ? addMinutes(readyAt, 1) : null,
          deliveredById: l.status === 'ENTREGADO' ? waiterId : null,
        };
      });
      await prisma.orderItem.createMany({ data: items });
    }

    await prisma.domainEvent.create({
      data: {
        restaurantId,
        type: DomainEventType.PEDIDO_CREADO,
        actorId: waiterId,
        createdAt: openedAt,
        payload: { orderId, number, tableId: ctx.tableIds[spec.table - 1]!, guests: spec.guests },
      },
    });
  }
  return number;
}
