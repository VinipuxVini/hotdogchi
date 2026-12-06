import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { validateImageBuffer } from '../src/catalog/image-validation.js';

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const chunkType = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([chunkType, data])));
  return Buffer.concat([length, chunkType, data, checksum]);
}

function validPng(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0, 255]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('image validation', () => {
  it('decodes supported JPEG, PNG, and WebP images', async () => {
    const png = validPng();
    const jpeg = await sharp(png).jpeg().toBuffer();
    const webp = await sharp(png).webp().toBuffer();

    await expect(validateImageBuffer(png, 'image/png')).resolves.toBeUndefined();
    await expect(validateImageBuffer(jpeg, 'image/jpeg')).resolves.toBeUndefined();
    await expect(validateImageBuffer(webp, 'image/webp')).resolves.toBeUndefined();
  });

  it('rejects PNGs with damaged checksums, missing end chunks, or invalid pixels', async () => {
    const png = validPng();
    const damagedChecksum = Buffer.from(png);
    damagedChecksum[damagedChecksum.length - 1] ^= 1;
    const damagedPixels = Buffer.from(png);
    damagedPixels[42] ^= 255;

    await expect(
      validateImageBuffer(damagedChecksum, 'image/png'),
    ).rejects.toThrow('Image file is invalid or damaged');
    await expect(
      validateImageBuffer(png.subarray(0, png.length - 12), 'image/png'),
    ).rejects.toThrow('Image file is invalid or damaged');
    await expect(
      validateImageBuffer(damagedPixels, 'image/png'),
    ).rejects.toThrow('Image file is invalid or damaged');
  });

  it('rejects truncated JPEG and WebP images', async () => {
    const png = validPng();
    const jpeg = await sharp(png).jpeg().toBuffer();
    const webp = await sharp(png).webp().toBuffer();

    await expect(
      validateImageBuffer(jpeg.subarray(0, jpeg.length - 2), 'image/jpeg'),
    ).rejects.toThrow('Image file is invalid or damaged');
    await expect(
      validateImageBuffer(webp.subarray(0, webp.length - 2), 'image/webp'),
    ).rejects.toThrow('Image file is invalid or damaged');
  });
});
