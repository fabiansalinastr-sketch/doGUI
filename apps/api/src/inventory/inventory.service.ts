import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  type BarcodeLookupDto,
  cleanAxis,
  internalBarcode,
  type InventorySummaryDto,
  type KardexDto,
  type ProductDto,
  type ProductVariantDto,
  type StockMoveDto,
  type StockMoveKind,
  variantCombos,
  variantLabel,
  weightedCost,
} from '@dogui/shared';
import { type Product, type ProductVariant } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { type TenantClient, TenantPrismaService } from '../tenancy/tenant-prisma.service';
import {
  type CreateProductDto,
  type StockAdjustDto,
  type StockEntryDto,
  type UpdateProductDto,
  type UpdateVariantDto,
} from './inventory.dto';

type Tx = Parameters<Parameters<TenantClient['$transaction']>[0]>[0];
type ProductRow = Product & {
  category: { name: string } | null;
  variants: ProductVariant[];
};

const BARCODE_TAKEN = 'Ese código de barras ya lo usa otra prenda de la tienda.';

@Injectable()
export class InventoryService {
  constructor(private readonly tp: TenantPrismaService) {}

  // ─────────────────────────── Productos ───────────────────────────

  async list(q?: string, archived = false): Promise<ProductDto[]> {
    const rows = await this.tp.db.product.findMany({
      where: { archivedAt: archived ? { not: null } : null },
      orderBy: { name: 'asc' },
      include: { category: { select: { name: true } }, variants: true },
    });
    // La búsqueda no distingue tildes ni mayúsculas («pantalon» encuentra «Pantalón»). Se filtra
    // aquí: el catálogo de una tienda cabe holgado en memoria.
    const term = searchKey(q ?? '');
    const hits = term
      ? rows.filter(
          (p) =>
            searchKey(`${p.name} ${p.brand ?? ''} ${p.category?.name ?? ''}`).includes(term) ||
            p.variants.some((v) => v.barcode === q!.trim()),
        )
      : rows;
    return hits.map(toProductDto);
  }

  async get(id: string): Promise<ProductDto> {
    return toProductDto(await this.find(id));
  }

  async create(dto: CreateProductDto): Promise<ProductDto> {
    await this.assertCategory(dto.categoryId);
    const sizes = cleanAxis(dto.sizes);
    const colors = cleanAxis(dto.colors);
    const restaurantId = requireRestaurantId();
    const id = await this.tp.db.$transaction(async (tx) => {
      const p = await tx.product.create({
        data: {
          restaurantId,
          name: dto.name,
          description: dto.description || null,
          brand: dto.brand || null,
          photoUrl: dto.photoUrl ?? null,
          extraPhotos: dto.extraPhotos ?? [],
          categoryId: dto.categoryId ?? null,
          priceCents: dto.priceCents,
          ivaRateBp: dto.ivaRateBp ?? null,
          online: dto.online ?? true,
          sizes,
          colors,
        },
      });
      await this.createVariants(tx, p.id, variantCombos(sizes, colors));
      return p.id;
    });
    return this.get(id);
  }

  async update(id: string, dto: UpdateProductDto): Promise<ProductDto> {
    const current = await this.find(id);
    if (dto.categoryId !== undefined) await this.assertCategory(dto.categoryId);
    const sizes = dto.sizes ? cleanAxis(dto.sizes) : current.sizes;
    const colors = dto.colors ? cleanAxis(dto.colors) : current.colors;
    await this.tp.db.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description === undefined ? undefined : dto.description || null,
          brand: dto.brand === undefined ? undefined : dto.brand || null,
          photoUrl: dto.photoUrl,
          extraPhotos: dto.extraPhotos,
          categoryId: dto.categoryId,
          priceCents: dto.priceCents,
          ivaRateBp: dto.ivaRateBp,
          online: dto.online,
          sizes,
          colors,
        },
      });
      if (dto.sizes || dto.colors) {
        // Las combinaciones que siguen se activan, las nuevas se crean y las que salen quedan
        // inactivas (no se borran: tienen historial de stock).
        const wanted = variantCombos(sizes, colors);
        const key = (v: { size: string; color: string }) => `${v.size}\u0000${v.color}`;
        const keep = new Set(wanted.map(key));
        const have = new Map(current.variants.map((v) => [key(v), v]));
        for (const v of current.variants) {
          const on = keep.has(key(v));
          if (v.active !== on) {
            await tx.productVariant.update({ where: { id: v.id }, data: { active: on } });
          }
        }
        await this.createVariants(
          tx,
          id,
          wanted.filter((w) => !have.has(key(w))),
        );
      }
    });
    return this.get(id);
  }

  async setArchived(id: string, archived: boolean): Promise<ProductDto> {
    await this.find(id);
    await this.tp.db.product.update({
      where: { id },
      data: { archivedAt: archived ? new Date() : null },
    });
    return this.get(id);
  }

  async updateVariant(id: string, dto: UpdateVariantDto): Promise<ProductDto> {
    const v = await this.tp.db.productVariant.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('No se encontró la prenda.');
    try {
      await this.tp.db.productVariant.update({
        where: { id },
        data: {
          barcode: dto.barcode,
          priceCents: dto.priceCents,
          minStock: dto.minStock,
          active: dto.active,
        },
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(BARCODE_TAKEN);
      throw e;
    }
    return this.get(v.productId);
  }

  // ─────────────────────────── Stock ───────────────────────────

  /** Entrada de mercadería: sube el stock y recalcula el costo promedio de cada prenda. */
  async entry(dto: StockEntryDto, actor: AuthUser): Promise<{ units: number; lines: number }> {
    const ids = [...new Set(dto.lines.map((l) => l.variantId))];
    const found = await this.tp.db.productVariant.findMany({
      where: { id: { in: ids } },
      include: { product: { select: { archivedAt: true } } },
    });
    if (found.length !== ids.length) {
      throw new BadRequestException('Alguna prenda ya no existe. Actualiza la lista.');
    }
    if (found.some((v) => v.product.archivedAt)) {
      throw new BadRequestException('Hay prendas de un producto archivado. Restáuralo primero.');
    }
    await this.tp.db.$transaction(async (tx) => {
      for (const line of dto.lines) {
        await this.move(tx, line.variantId, 'ENTRADA', line.quantity, actor, {
          unitCostCents: line.unitCostCents,
          note: dto.note,
        });
      }
    });
    return { units: dto.lines.reduce((s, l) => s + l.quantity, 0), lines: dto.lines.length };
  }

  /** Ajuste por conteo físico o corrección: deja el stock en el número indicado, con su motivo. */
  async adjust(dto: StockAdjustDto, actor: AuthUser): Promise<ProductDto> {
    const v = await this.tp.db.productVariant.findUnique({ where: { id: dto.variantId } });
    if (!v) throw new NotFoundException('No se encontró la prenda.');
    const diff = dto.newStock - v.stock;
    if (diff === 0) throw new BadRequestException('El stock ya está en ese número.');
    await this.tp.db.$transaction((tx) =>
      this.move(tx, v.id, 'AJUSTE', diff, actor, { note: dto.note }),
    );
    return this.get(v.productId);
  }

  async kardex(variantId: string): Promise<KardexDto> {
    const v = await this.tp.db.productVariant.findUnique({
      where: { id: variantId },
      include: { product: true },
    });
    if (!v) throw new NotFoundException('No se encontró la prenda.');
    const moves = await this.tp.db.stockMovement.findMany({
      where: { variantId },
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: { createdBy: { select: { name: true } } },
    });
    return {
      productName: v.product.name,
      variant: toVariantDto(v, v.product.priceCents),
      moves: moves.map((m): StockMoveDto => ({
        id: m.id,
        kind: m.kind as StockMoveKind,
        quantity: m.quantity,
        unitCostCents: m.unitCostCents,
        stockAfter: m.stockAfter,
        costAfter: m.costAfter,
        note: m.note,
        byName: m.createdBy.name,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async byBarcode(code: string): Promise<BarcodeLookupDto> {
    const v = await this.tp.db.productVariant.findFirst({
      where: { barcode: code.trim(), active: true, product: { archivedAt: null } },
      include: { product: true },
    });
    if (!v) throw new NotFoundException('No hay ninguna prenda con ese código.');
    return {
      productId: v.productId,
      productName: v.product.name,
      photoUrl: v.product.photoUrl,
      variant: toVariantDto(v, v.product.priceCents),
    };
  }

  async summary(): Promise<InventorySummaryDto> {
    const products = await this.tp.db.product.findMany({
      where: { archivedAt: null },
      select: {
        id: true,
        name: true,
        priceCents: true,
        variants: { where: { active: true } },
      },
    });
    let units = 0;
    let valueCost = 0;
    let valueSale = 0;
    const low: InventorySummaryDto['lowStock'] = [];
    for (const p of products) {
      for (const v of p.variants) {
        const stock = Math.max(v.stock, 0);
        units += stock;
        valueCost += stock * v.costCents;
        valueSale += stock * (v.priceCents ?? p.priceCents);
        if (v.minStock > 0 && v.stock <= v.minStock) {
          low.push({
            productId: p.id,
            productName: p.name,
            variantId: v.id,
            label: variantLabel(v),
            stock: v.stock,
            minStock: v.minStock,
          });
        }
      }
    }
    low.sort((a, b) => a.stock - b.stock || a.productName.localeCompare(b.productName));
    return {
      products: products.length,
      units,
      valueCostCents: valueCost,
      valueSaleCents: valueSale,
      lowStock: low.slice(0, 50),
    };
  }

  // ─────────────────────────── Auxiliares ───────────────────────────

  /**
   * Registra un movimiento del kardex y actualiza la prenda. El costo promedio solo cambia con
   * las entradas; los ajustes y ventas lo mantienen.
   */
  private async move(
    tx: Tx,
    variantId: string,
    kind: StockMoveKind,
    quantity: number,
    actor: AuthUser,
    extra: { unitCostCents?: number; note?: string | null },
  ): Promise<void> {
    const v = await tx.productVariant.findUniqueOrThrow({ where: { id: variantId } });
    const cost =
      kind === 'ENTRADA' && extra.unitCostCents !== undefined
        ? weightedCost(v.stock, v.costCents, quantity, extra.unitCostCents)
        : v.costCents;
    const updated = await tx.productVariant.update({
      where: { id: variantId },
      data: { stock: { increment: quantity }, costCents: cost },
    });
    await tx.stockMovement.create({
      data: {
        restaurantId: requireRestaurantId(),
        variantId,
        kind,
        quantity,
        unitCostCents: kind === 'ENTRADA' ? (extra.unitCostCents ?? null) : null,
        stockAfter: updated.stock,
        costAfter: cost,
        note: extra.note?.trim() || null,
        createdById: actor.id,
      },
    });
  }

  /** Crea las variantes con su código interno (EAN-13 «20…»), reservando los números de una vez. */
  private async createVariants(
    tx: Tx,
    productId: string,
    combos: { size: string; color: string }[],
  ): Promise<void> {
    if (combos.length === 0) return;
    const restaurantId = requireRestaurantId();
    const { barcodeSeq } = await tx.restaurant.update({
      where: { id: restaurantId },
      data: { barcodeSeq: { increment: combos.length } },
      select: { barcodeSeq: true },
    });
    const first = barcodeSeq - combos.length + 1;
    try {
      await tx.productVariant.createMany({
        data: combos.map((c, i) => ({
          restaurantId,
          productId,
          size: c.size,
          color: c.color,
          barcode: internalBarcode(first + i),
        })),
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(BARCODE_TAKEN);
      throw e;
    }
  }

  private async find(id: string): Promise<ProductRow> {
    const p = await this.tp.db.product.findUnique({
      where: { id },
      include: { category: { select: { name: true } }, variants: true },
    });
    if (!p) throw new NotFoundException('No se encontró el producto.');
    return p;
  }

  private async assertCategory(categoryId: string | null | undefined): Promise<void> {
    if (!categoryId) return;
    const c = await this.tp.db.category.findUnique({ where: { id: categoryId } });
    if (!c) throw new BadRequestException('La categoría elegida no existe.');
  }
}

/** Texto para comparar al buscar: sin tildes, en minúsculas y con un solo espacio. */
function searchKey(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function toVariantDto(v: ProductVariant, productPrice: number): ProductVariantDto {
  return {
    id: v.id,
    size: v.size,
    color: v.color,
    barcode: v.barcode,
    priceCents: v.priceCents ?? productPrice,
    ownPriceCents: v.priceCents,
    stock: v.stock,
    costCents: v.costCents,
    minStock: v.minStock,
    active: v.active,
  };
}

function toProductDto(p: ProductRow): ProductDto {
  // Variantes en el orden de las tallas y colores del producto (las inactivas al final).
  const si = (s: string) => (p.sizes.indexOf(s) + 1 || 999) * 1000;
  const ci = (c: string) => p.colors.indexOf(c) + 1 || 999;
  const variants = [...p.variants]
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        si(a.size) + ci(a.color) - (si(b.size) + ci(b.color)),
    )
    .map((v) => toVariantDto(v, p.priceCents));
  const active = variants.filter((v) => v.active);
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    brand: p.brand,
    photoUrl: p.photoUrl,
    extraPhotos: p.extraPhotos,
    categoryId: p.categoryId,
    categoryName: p.category?.name ?? null,
    priceCents: p.priceCents,
    ivaRateBp: p.ivaRateBp,
    sizes: p.sizes,
    colors: p.colors,
    archived: !!p.archivedAt,
    online: p.online,
    totalStock: active.reduce((s, v) => s + Math.max(v.stock, 0), 0),
    lowStock: active.filter((v) => v.minStock > 0 && v.stock <= v.minStock).length,
    variants,
  };
}
