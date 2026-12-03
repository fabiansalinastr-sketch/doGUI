import {
  BadRequestException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type MediaUploadResponse } from '@dogui/shared';
import { type Response } from 'express';
import { Public, Roles } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

/** Tamaño máximo de una foto ya achicada por la app (la foto original puede pesar más). */
export const MAX_PHOTO_BYTES = 900 * 1024;

export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

/** Interceptor para subir una foto (en memoria, un solo archivo, sin otros campos). */
export const photoUpload = () =>
  FileInterceptor('foto', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0 } });

/**
 * Guarda la foto del comprobante que sube el cliente de un pedido online (privada) y borra la
 * anterior si la reemplaza. Devuelve el id de la nueva. `db` es la base del negocio del pedido.
 */
export async function saveOrderProof(
  db: TenantPrismaService['db'],
  restaurantId: string,
  file: UploadedPhoto | undefined,
  previous: string | null,
): Promise<string> {
  if (!file?.buffer?.length) throw new BadRequestException('Elige la foto del comprobante.');
  const mimeType = sniffImage(file.buffer);
  if (!mimeType) throw new BadRequestException('La foto debe ser JPG, PNG o WebP.');
  const m = await db.mediaFile.create({
    data: { restaurantId, mimeType, size: file.size, bytes: file.buffer, kind: 'COMPROBANTE' },
    select: { id: true },
  });
  if (previous) await db.mediaFile.deleteMany({ where: { id: previous, kind: 'COMPROBANTE' } });
  return m.id;
}

/** Tipo real de la imagen según sus primeros bytes (no se confía en el nombre ni en el tipo declarado). */
export function sniffImage(b: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    b.length >= 12 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

@Injectable()
export class MediaService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly prisma: PrismaService,
  ) {}

  async upload(
    file: UploadedPhoto | undefined,
    kind: 'FOTO' | 'COMPROBANTE' = 'FOTO',
  ): Promise<MediaUploadResponse> {
    if (!file?.buffer?.length) throw new BadRequestException('Elige una foto.');
    const mimeType = sniffImage(file.buffer);
    if (!mimeType) throw new BadRequestException('La foto debe ser JPG, PNG o WebP.');
    const m = await this.tp.db.mediaFile.create({
      data: {
        restaurantId: requireRestaurantId(),
        mimeType,
        size: file.size,
        bytes: file.buffer,
        kind,
      },
      select: { id: true },
    });
    if (kind === 'COMPROBANTE') await this.purgeOrphanProofs();
    return {
      id: m.id,
      url: kind === 'FOTO' ? `/api/media/${m.id}` : `/api/media/comprobantes/${m.id}`,
    };
  }

  /**
   * Fotos de comprobante que nunca llegaron a un pago (se tomó otra, o no se cobró): son datos
   * personales sin uso, así que se borran pasado un día. Se hace al subir otra, sin tareas aparte.
   */
  private async purgeOrphanProofs(): Promise<void> {
    const old = await this.tp.db.mediaFile.findMany({
      where: { kind: 'COMPROBANTE', createdAt: { lt: new Date(Date.now() - 86_400_000) } },
      select: { id: true },
      take: 200,
    });
    if (old.length === 0) return;
    const ids = { proofMediaId: { in: old.map((m) => m.id) } };
    const select = { proofMediaId: true } as const;
    // También los que subieron los clientes en sus pedidos online.
    const used = await Promise.all([
      this.tp.db.payment.findMany({ where: ids, select }),
      this.tp.db.storeOrder.findMany({ where: ids, select }),
      this.tp.db.webOrder.findMany({ where: ids, select }),
    ]);
    const keep = new Set(used.flat().map((p) => p.proofMediaId));
    const orphans = old.map((m) => m.id).filter((id) => !keep.has(id));
    if (orphans.length) {
      await this.tp.db.mediaFile.deleteMany({
        where: { id: { in: orphans }, kind: 'COMPROBANTE' },
      });
    }
  }

  /** Comprobante de transferencia: solo con sesión de caja o dueño, del mismo restaurante. */
  async readProof(id: string) {
    const m = await this.tp.db.mediaFile.findFirst({
      where: { id, kind: 'COMPROBANTE' },
      select: { mimeType: true, bytes: true },
    });
    if (!m) throw new NotFoundException('No se encontró el comprobante.');
    return m;
  }

  /**
   * Las fotos se sirven sin sesión (las pide una etiqueta <img>). El identificador es aleatorio
   * (UUID), así que no se pueden adivinar ni listar.
   */
  async read(id: string) {
    // Solo fotos públicas (platos, logo): los comprobantes de pago nunca salen por aquí.
    const m = await this.prisma.mediaFile.findFirst({
      where: { id, kind: 'FOTO' },
      select: { mimeType: true, bytes: true },
    });
    if (!m) throw new NotFoundException('No se encontró la foto.');
    return m;
  }
}

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Roles('DUENO')
  @Post()
  @UseInterceptors(
    FileInterceptor('foto', {
      // Sin destino en disco: el archivo queda en memoria (es pequeño) y se guarda en la base.
      limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0 },
    }),
  )
  upload(@UploadedFile() file: UploadedPhoto | undefined): Promise<MediaUploadResponse> {
    return this.media.upload(file);
  }

  /** Foto del comprobante de una transferencia (privada). */
  @Roles('CAJERO')
  @Post('comprobantes')
  @UseInterceptors(
    FileInterceptor('foto', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0 } }),
  )
  uploadProof(@UploadedFile() file: UploadedPhoto | undefined): Promise<MediaUploadResponse> {
    return this.media.upload(file, 'COMPROBANTE');
  }

  @Roles('CAJERO')
  @Get('comprobantes/:id')
  async readProof(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const m = await this.media.readProof(id);
    res.set({
      'Content-Type': m.mimeType,
      // Dato sensible: no se guarda en cachés compartidas ni en el navegador.
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    });
    res.end(Buffer.from(m.bytes));
  }

  @Public()
  @Get(':id')
  async read(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const m = await this.media.read(id);
    res.set({
      'Content-Type': m.mimeType,
      // El contenido de un id nunca cambia (una foto nueva es otro id).
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    });
    res.end(Buffer.from(m.bytes));
  }
}

@Module({ controllers: [MediaController], providers: [MediaService] })
export class MediaModule {}
