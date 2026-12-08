import type { Nullable } from "../types.js";

// Decodes the DIB format used by icons inside executables (a BITMAPINFOHEADER
// without the file header, height doubled because of the AND mask after the
// pixels). Returns null for anything unsupported or malformed.

export interface RgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

export const MAX_ICON_SIZE = 512;

const BI_RGB = 0;
const BI_BITFIELDS = 3;

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function i32(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  );
}

function rowStride(width: number, bitCount: number): number {
  return ((width * bitCount + 31) >> 5) << 2;
}

export function decodeIconDib(bytes: Uint8Array): Nullable<RgbaImage> {
  if (bytes.length < 40) return null;

  const headerSize = i32(bytes, 0);
  const width = i32(bytes, 4);
  const height = Math.floor(Math.abs(i32(bytes, 8)) / 2);
  const bitCount = u16(bytes, 14);
  const compression = i32(bytes, 16);
  const colorsUsed = i32(bytes, 32);

  if (headerSize < 40 || headerSize > bytes.length) return null;
  if (width < 1 || height < 1) return null;
  if (width > MAX_ICON_SIZE || height > MAX_ICON_SIZE) return null;
  if (![1, 4, 8, 16, 24, 32].includes(bitCount)) return null;
  if (
    compression !== BI_RGB &&
    !(compression === BI_BITFIELDS && bitCount === 32)
  )
    return null;

  const paletteSize =
    bitCount <= 8 ? (colorsUsed > 0 ? colorsUsed : 1 << bitCount) : 0;
  if (paletteSize > 256) return null;

  // BI_BITFIELDS stores three masks right after the header
  const masksSize = compression === BI_BITFIELDS ? 12 : 0;
  const paletteOffset = headerSize + masksSize;
  const xorOffset = paletteOffset + paletteSize * 4;
  const xorStride = rowStride(width, bitCount);
  const andOffset = xorOffset + xorStride * height;
  const andStride = rowStride(width, 1);

  if (andOffset > bytes.length) return null;
  const hasMask = andOffset + andStride * height <= bytes.length;
  if (!hasMask && bitCount !== 32) return null;

  const rgba = new Uint8Array(width * height * 4);
  let hasAlpha = false;

  for (let y = 0; y < height; y++) {
    // Rows are stored bottom-up
    const row = xorOffset + (height - 1 - y) * xorStride;
    for (let x = 0; x < width; x++) {
      const out = (y * width + x) * 4;
      let b: number, g: number, r: number;
      let a = 255;

      if (bitCount === 32) {
        const p = row + x * 4;
        [b, g, r, a] = [bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]];
        if (a !== 0) hasAlpha = true;
      } else if (bitCount === 24) {
        const p = row + x * 3;
        [b, g, r] = [bytes[p], bytes[p + 1], bytes[p + 2]];
      } else if (bitCount === 16) {
        const v = u16(bytes, row + x * 2);
        r = (((v >> 10) & 31) * 255) / 31;
        g = (((v >> 5) & 31) * 255) / 31;
        b = ((v & 31) * 255) / 31;
      } else {
        const bit = x * bitCount;
        const byte = bytes[row + (bit >> 3)];
        const shift = 8 - bitCount - (bit & 7);
        const index = (byte >> shift) & ((1 << bitCount) - 1);
        if (index >= paletteSize) return null;
        const p = paletteOffset + index * 4;
        [b, g, r] = [bytes[p], bytes[p + 1], bytes[p + 2]];
      }

      rgba[out] = r;
      rgba[out + 1] = g;
      rgba[out + 2] = b;
      rgba[out + 3] = a;
    }
  }

  // Without a real alpha channel, transparency comes from the AND mask
  if (!hasAlpha && hasMask) {
    for (let y = 0; y < height; y++) {
      const row = andOffset + (height - 1 - y) * andStride;
      for (let x = 0; x < width; x++) {
        const transparent = (bytes[row + (x >> 3)] >> (7 - (x & 7))) & 1;
        rgba[(y * width + x) * 4 + 3] = transparent ? 0 : 255;
      }
    }
  } else if (!hasAlpha) {
    for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  }

  return { width, height, rgba };
}
