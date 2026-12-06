import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngCrcTable = new Uint32Array(256);

for (let index = 0; index < pngCrcTable.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value >>> 1) ^ (-(value & 1) & 0xedb88320);
  }
  pngCrcTable[index] = value >>> 0;
}

function pngCrc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = pngCrcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function hasValidPngStructure(buffer: Buffer): boolean {
  if (
    buffer.length < pngSignature.length ||
    !buffer.subarray(0, pngSignature.length).equals(pngSignature)
  ) {
    return false;
  }

  let offset = pngSignature.length;
  let hasHeader = false;
  let hasImageData = false;
  let imageDataEnded = false;

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    if (length > buffer.length - offset - 12) return false;

    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) return false;

    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const expectedCrc = buffer.readUInt32BE(dataEnd);
    if (pngCrc32(buffer.subarray(offset + 4, dataEnd)) !== expectedCrc) {
      return false;
    }

    if (!hasHeader && type !== 'IHDR') return false;
    if (type === 'IHDR') {
      if (hasHeader || length !== 13) return false;
      hasHeader = true;
    } else if (type === 'IDAT') {
      if (imageDataEnded) return false;
      hasImageData = true;
    } else if (hasImageData) {
      imageDataEnded = true;
    }

    if (type === 'IEND') {
      return length === 0 && hasImageData && dataEnd + 4 === buffer.length;
    }

    offset = dataEnd + 4;
  }

  return false;
}

export async function validateImageBuffer(
  buffer: Buffer,
  mime: string,
): Promise<void> {
  if (mime === 'image/png' && !hasValidPngStructure(buffer)) {
    throw new BadRequestException('Image file is invalid or damaged');
  }

  try {
    await sharp(buffer, {
      failOn: 'warning',
      limitInputPixels: 16_000_000,
    })
      .raw()
      .toBuffer();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new BadRequestException('Image file is invalid or damaged', {
      cause: error,
    });
  }
}
