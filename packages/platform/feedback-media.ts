// Spec: knowledge/components/platform-package.md
// The screenshots a feedback may carry (ADR-037). A file is judged by its bytes alone, never by its
// name or the type the browser sent: PNG and JPEG are walked to their last byte and rebuilt without
// their metadata (EXIF, GPS, text, comments); HEIC and HEIF are checked box by box and kept as they
// are. Anything else, an SVG, a page, a WebP, a GIF, a PDF or an archive, is refused.

export type ImageKind = "png" | "jpeg" | "heic";

export const IMAGE_TYPES: Readonly<Record<ImageKind, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
  heic: "image/heic",
};

export const MAX_SIDE = 8192;
export const MAX_PIXELS = 40_000_000;

export class MediaError extends Error {}

const refuse = (why: string): never => {
  throw new MediaError(why);
};

const u16 = (bytes: Uint8Array, at: number) => ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
const u32 = (bytes: Uint8Array, at: number) => u16(bytes, at) * 0x10000 + u16(bytes, at + 2);
const ascii = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to));

function checkSize(width: number, height: number): void {
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE)
    refuse(`An image may be ${MAX_SIDE} pixels on a side at most.`);
  if (width * height > MAX_PIXELS) refuse("An image may hold 40 million pixels at most.");
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
  "heif",
  "heim",
  "heis",
]);

/** What the bytes say they are, or undefined for anything this server keeps no screenshot of. */
export function sniffImage(bytes: Uint8Array): ImageKind | undefined {
  if (PNG_SIGNATURE.every((value, i) => bytes[i] === value)) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") return "heic";
  return undefined;
}

/** The chunks a PNG needs to be drawn; every other ancillary chunk (eXIf, tEXt, iTXt, zTXt, tIME
 *  and the rest) is left out of the rebuilt file. */
const PNG_KEPT = new Set(["IHDR", "PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "IDAT", "IEND"]);

export function sanitizePng(bytes: Uint8Array): Uint8Array {
  if (!PNG_SIGNATURE.every((value, i) => bytes[i] === value)) refuse("Not a PNG.");
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  let first = true;
  let images = 0;
  for (;;) {
    if (offset + 12 > bytes.length) refuse("The PNG ends inside a chunk.");
    const length = u32(bytes, offset);
    const type = ascii(bytes, offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (length > 0x7fffffff || end > bytes.length || !/^[A-Za-z]{4}$/.test(type))
      refuse("The PNG has a broken chunk.");
    if (first) {
      if (type !== "IHDR" || length !== 13) refuse("A PNG starts with its header.");
      checkSize(u32(bytes, offset + 8), u32(bytes, offset + 12));
      first = false;
    } else if (type === "IHDR") refuse("A PNG has one header.");
    if (type === "IDAT") images += 1;
    // An unknown critical chunk (upper-case first letter) would change how the image is read.
    const critical = type[0] === type[0]?.toUpperCase();
    if (!PNG_KEPT.has(type) && critical) refuse("The PNG is not a plain image.");
    if (PNG_KEPT.has(type)) kept.push(bytes.subarray(offset, end));
    offset = end;
    if (type === "IEND") {
      if (length !== 0 || offset !== bytes.length) refuse("Nothing may follow a PNG's end.");
      break;
    }
  }
  if (images === 0) refuse("The PNG holds no image.");
  return join(kept);
}

/** Start-of-frame markers this server reads: baseline, extended and progressive Huffman. */
const JPEG_FRAMES = new Set([0xc0, 0xc1, 0xc2]);
const JPEG_OTHER_FRAMES = new Set([0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** APP1 holds EXIF, GPS and XMP; the other APPn and COM carry nothing the picture needs but the
 *  colour profile (APP2 "ICC_PROFILE"), which stays. */
function metadataSegment(bytes: Uint8Array, offset: number, marker: number): boolean {
  if (marker === 0xfe) return true;
  if (marker < 0xe0 || marker > 0xef) return false;
  return !(marker === 0xe2 && ascii(bytes, offset + 4, offset + 16) === "ICC_PROFILE\0");
}

/** Where a scan's entropy-coded data ends: at the first marker that is not a stuffed byte
 *  (0xFF00), a restart marker or a fill byte. */
function scanEnd(bytes: Uint8Array, from: number): number {
  let offset = from;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const next = bytes[offset + 1] ?? 0;
    if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) offset += 2;
    else if (next === 0xff) offset += 1;
    else return offset;
  }
  return refuse("The JPEG has no end.");
}

export function sanitizeJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) refuse("Not a JPEG.");
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let framed = false;
  for (;;) {
    if (offset + 2 > bytes.length) refuse("The JPEG has no end.");
    if (bytes[offset] !== 0xff) refuse("The JPEG has a broken segment.");
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd9) {
      if (offset + 2 !== bytes.length) refuse("Nothing may follow a JPEG's end.");
      kept.push(bytes.subarray(offset, offset + 2));
      break;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7))
      refuse("The JPEG has a marker out of place.");
    const length = u16(bytes, offset + 2);
    const end = offset + 2 + length;
    if (length < 2 || end > bytes.length) refuse("The JPEG has a broken segment.");
    if (JPEG_FRAMES.has(marker)) {
      if (length < 8) refuse("The JPEG has a broken frame.");
      checkSize(u16(bytes, offset + 7), u16(bytes, offset + 5));
      framed = true;
    } else if (JPEG_OTHER_FRAMES.has(marker)) refuse("This kind of JPEG is not taken.");
    if (!metadataSegment(bytes, offset, marker)) kept.push(bytes.subarray(offset, end));
    offset = end;
    if (marker === 0xda) {
      const scan = offset;
      offset = scanEnd(bytes, scan);
      kept.push(bytes.subarray(scan, offset));
    }
  }
  if (!framed) refuse("The JPEG has no frame.");
  return join(kept);
}

const HOSTILE = ["<svg", "<script", "<!doctype"];

export function checkHeic(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 16 || ascii(bytes, 4, 8) !== "ftyp") refuse("Not a HEIC image.");
  const ftyp = u32(bytes, 0);
  if (ftyp < 16 || ftyp > bytes.length) refuse("The HEIC image has a broken header.");
  // The major brand must be a HEIF one; an AVIF also lists mif1 among its compatible brands.
  const compatible: string[] = [];
  for (let at = 16; at + 4 <= ftyp; at += 4) compatible.push(ascii(bytes, at, at + 4));
  if (!HEIF_BRANDS.has(ascii(bytes, 8, 12)) || compatible.some((brand) => brand.startsWith("avi")))
    refuse("Not a HEIC or HEIF image.");
  // The top-level boxes must cover the file exactly: no payload rides after them.
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) refuse("The HEIC image ends inside a box.");
    let size = u32(bytes, offset);
    if (!/^[\x20-\x7e]{4}$/.test(ascii(bytes, offset + 4, offset + 8)))
      refuse("The HEIC image has a broken box.");
    if (size === 1) {
      if (offset + 16 > bytes.length || u32(bytes, offset + 8) !== 0)
        refuse("The HEIC image has a box too large.");
      size = u32(bytes, offset + 12);
      if (size < 16) refuse("The HEIC image has a broken box.");
    }
    if (size < 8) refuse("The HEIC image has a broken box.");
    offset += size;
  }
  if (offset !== bytes.length) refuse("Nothing may follow a HEIC image's last box.");
  const text = new TextDecoder("latin1").decode(bytes).toLowerCase();
  if (HOSTILE.some((needle) => text.includes(needle))) refuse("The HEIC image carries markup.");
  return bytes;
}

/** The kind and the bytes to keep, or a MediaError saying why the file is refused. */
export function sanitizeImage(bytes: Uint8Array): { kind: ImageKind; bytes: Uint8Array } {
  const kind = sniffImage(bytes);
  if (kind === "png") return { kind, bytes: sanitizePng(bytes) };
  if (kind === "jpeg") return { kind, bytes: sanitizeJpeg(bytes) };
  if (kind === "heic") return { kind, bytes: checkHeic(bytes) };
  return refuse("Only PNG, JPEG or HEIC screenshots are taken.");
}

function join(parts: Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}
