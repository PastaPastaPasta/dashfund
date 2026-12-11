import { describe, expect, it } from 'vitest';
import { CHUNK_BYTES, isWebp, splitChunks } from './image';

describe('cover images', () => {
  it('splits bytes into ordered pieces that join back unchanged', () => {
    const bytes = Uint8Array.from({ length: CHUNK_BYTES * 2 + 17 }, (_, index) => index % 251);
    const chunks = splitChunks(bytes);
    expect(chunks.map((chunk) => chunk.length)).toEqual([CHUNK_BYTES, CHUNK_BYTES, 17]);
    expect(Uint8Array.from(chunks.flatMap((chunk) => [...chunk]))).toEqual(bytes);
  });

  it('recognises a WebP header and nothing else', () => {
    const webp = new Uint8Array(16);
    webp.set([...'RIFF'].map((char) => char.charCodeAt(0)), 0);
    webp.set([...'WEBP'].map((char) => char.charCodeAt(0)), 8);
    expect(isWebp(webp)).toBe(true);
    expect(isWebp(new TextEncoder().encode('<svg onload=alert(1)>   '))).toBe(false);
    expect(isWebp(new Uint8Array(4))).toBe(false);
  });
});
