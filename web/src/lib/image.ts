/** Cover images are stored on Dash Platform in pieces of this many bytes. */
export const CHUNK_BYTES = 4000;
export const MAX_CHUNKS = 12;
export const MAX_IMAGE_BYTES = CHUNK_BYTES * MAX_CHUNKS;
const WIDTH = 1200;
const HEIGHT = 675;
const QUALITIES = [0.82, 0.72, 0.62, 0.52, 0.42, 0.32, 0.24];
const SCALES = [1, 0.8, 0.64];

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
}

/**
 * Crops a picture to 16:9 and compresses it as WebP until it fits `MAX_IMAGE_BYTES`, lowering
 * quality first and size second. Drawing it on a canvas also drops its metadata (location,
 * camera, author). Throws when the file is not a picture a browser can read.
 */
export async function compressCover(file: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('That file is not a picture this browser can read.');
  const ratio = WIDTH / HEIGHT;
  const sourceWidth = Math.min(bitmap.width, bitmap.height * ratio);
  const sourceHeight = sourceWidth / ratio;
  const sourceX = (bitmap.width - sourceWidth) / 2;
  const sourceY = (bitmap.height - sourceHeight) / 2;
  try {
    for (const scale of SCALES) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(Math.min(WIDTH, sourceWidth) * scale);
      canvas.height = Math.round(canvas.width / ratio);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser cannot prepare pictures.');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
      for (const quality of QUALITIES) {
        const blob = await toBlob(canvas, quality);
        if (blob && blob.type === 'image/webp' && blob.size <= MAX_IMAGE_BYTES) return new Uint8Array(await blob.arrayBuffer());
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error('That picture could not be made small enough. Try a simpler one.');
}

export function splitChunks(bytes: Uint8Array): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) chunks.push(bytes.slice(offset, offset + CHUNK_BYTES));
  return chunks;
}

/** True for the bytes of a WebP file: what a cover must be to be shown. */
export function isWebp(bytes: Uint8Array): boolean {
  const ascii = (offset: number, text: string) => [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  return bytes.length > 12 && ascii(0, 'RIFF') && ascii(8, 'WEBP');
}
