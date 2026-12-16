import type { VisualSourceType } from "@brainarena/shared-types";
import { VISUAL_MAX_BYTES, VISUAL_MAX_EDGE } from "@brainarena/shared-types";

export interface ImageInspection {
  readonly contentType: VisualSourceType;
  readonly width: number;
  readonly height: number;
}

export function inspectImage(
  bytes: Buffer,
  declared: VisualSourceType,
):
  | { readonly ok: true; readonly image: ImageInspection }
  | { readonly ok: false; readonly message: string } {
  if (bytes.length === 0 || bytes.length > VISUAL_MAX_BYTES) {
    return { ok: false, message: "The image file size is not allowed." };
  }
  const detected = detectType(bytes);
  if (detected === null || detected !== declared) {
    return { ok: false, message: "The file is not the declared image type." };
  }
  const size = readSize(bytes, detected);
  if (size === null) {
    return { ok: false, message: "The image dimensions could not be read." };
  }
  if (
    size.width < 1 ||
    size.height < 1 ||
    size.width > VISUAL_MAX_EDGE ||
    size.height > VISUAL_MAX_EDGE
  ) {
    return { ok: false, message: "The image dimensions are not allowed." };
  }
  return { ok: true, image: { contentType: detected, width: size.width, height: size.height } };
}

function detectType(bytes: Buffer): VisualSourceType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function readSize(
  bytes: Buffer,
  type: VisualSourceType,
): { readonly width: number; readonly height: number } | null {
  if (type === "image/png") {
    return pngSize(bytes);
  }
  if (type === "image/jpeg") {
    return jpegSize(bytes);
  }
  return webpSize(bytes);
}

function pngSize(bytes: Buffer): { readonly width: number; readonly height: number } | null {
  if (bytes.length < 24 || bytes.toString("ascii", 12, 16) !== "IHDR") {
    return null;
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function jpegSize(bytes: Buffer): { readonly width: number; readonly height: number } | null {
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xd9 || marker === 0xda) {
      return null;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) {
      return null;
    }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

function webpSize(bytes: Buffer): { readonly width: number; readonly height: number } | null {
  const format = bytes.toString("ascii", 12, 16);
  if (format === "VP8 " && bytes.length >= 30) {
    return {
      width: bytes.readUInt16LE(26) & 0x3fff,
      height: bytes.readUInt16LE(28) & 0x3fff,
    };
  }
  if (format === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (format === "VP8X" && bytes.length >= 30) {
    return {
      width: 1 + (bytes[24] ?? 0) + ((bytes[25] ?? 0) << 8) + ((bytes[26] ?? 0) << 16),
      height: 1 + (bytes[27] ?? 0) + ((bytes[28] ?? 0) << 8) + ((bytes[29] ?? 0) << 16),
    };
  }
  return null;
}
