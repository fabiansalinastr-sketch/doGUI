/**
 * Prepara una foto de plato en el propio dispositivo antes de subirla: recorte cuadrado al
 * centro, 800 × 800 px como máximo y WebP (o JPEG donde el navegador no sepa hacer WebP).
 * Una foto de celular de 3–5 MB queda en unos 100–250 KB.
 */
const SIZE = 800;
const MAX_BYTES = 850 * 1024;

export async function prepareDishPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Elige una imagen.');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('No se pudo leer la foto. Prueba con otra.');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const out = Math.min(SIZE, side);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este dispositivo no puede procesar la foto.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    out,
    out,
  );
  bitmap.close();

  for (const quality of [0.82, 0.7, 0.55]) {
    let blob = await toBlob(canvas, 'image/webp', quality);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality);
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error('La foto es demasiado pesada. Prueba con otra.');
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Foto del comprobante de una transferencia: se conserva la imagen completa (sin recortar) para
 * que se lea el texto, con el lado mayor de 1600 px como máximo, en JPEG.
 */
export async function prepareProofPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Elige una imagen.');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('No se pudo leer la foto. Prueba de nuevo.');
  });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este dispositivo no puede procesar la foto.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.8, 0.65, 0.5, 0.4]) {
    const blob = await toBlob(canvas, 'image/jpeg', quality);
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error('La foto es demasiado pesada. Toma otra con menos detalle.');
}
