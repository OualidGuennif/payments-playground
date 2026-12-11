// Spec: knowledge/components/platform-package.md
import { expect, test } from "bun:test";
import {
  checkHeic,
  MediaError,
  sanitizeImage,
  sanitizeJpeg,
  sanitizePng,
  sniffImage,
} from "./feedback-media.ts";

const bytes = (...parts: (number[] | string | Uint8Array)[]) => {
  const flat: number[] = [];
  for (const part of parts) {
    if (typeof part === "string") for (const char of part) flat.push(char.charCodeAt(0));
    else flat.push(...part);
  }
  return new Uint8Array(flat);
};
const be32 = (value: number) => [
  value >>> 24,
  (value >>> 16) & 255,
  (value >>> 8) & 255,
  value & 255,
];
const be16 = (value: number) => [value >>> 8, value & 255];

// PNG chunks carry a CRC the sanitizer copies but does not read, so zeros stand in for it.
const chunk = (type: string, data: number[] = []) =>
  bytes(be32(data.length), type, data, [0, 0, 0, 0]);
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ihdr = (width = 2, height = 2) =>
  chunk("IHDR", [...be32(width), ...be32(height), 8, 2, 0, 0, 0]);
const IDAT = chunk("IDAT", [1, 2, 3, 4]);
const IEND = chunk("IEND");
const png = (...chunks: Uint8Array[]) => bytes(SIGNATURE, ...chunks);

const refused = (run: () => unknown) => expect(run).toThrow(MediaError);

test("a PNG keeps its picture and loses its text and EXIF chunks", () => {
  const clean = png(ihdr(), chunk("sRGB", [0]), IDAT, IEND);
  const tagged = png(
    ihdr(),
    chunk("tEXt", [...bytes("Author\0someone")]),
    chunk("sRGB", [0]),
    chunk("eXIf", [1, 2, 3]),
    chunk("iTXt", [0]),
    chunk("zTXt", [0]),
    IDAT,
    chunk("tIME", [0, 0, 0, 0, 0, 0, 0]),
    IEND,
  );
  expect(sanitizePng(tagged)).toEqual(clean);
  expect(sanitizePng(clean)).toEqual(clean);
  expect(sniffImage(clean)).toBe("png");
});

test("a PNG is refused when it breaks its own structure", () => {
  refused(() => sanitizePng(bytes(png(ihdr(), IDAT, IEND), [0])));
  refused(() => sanitizePng(png(chunk("sRGB", [0]), ihdr(), IDAT, IEND)));
  refused(() => sanitizePng(png(ihdr(), ihdr(), IDAT, IEND)));
  refused(() => sanitizePng(png(ihdr(), IEND)));
  refused(() => sanitizePng(png(ihdr(), IDAT)));
  refused(() => sanitizePng(png(ihdr(), chunk("ABCD", [0]), IDAT, IEND)));
  refused(() => sanitizePng(png(ihdr(), IDAT, chunk("IEND", [0]))));
  refused(() => sanitizePng(png(ihdr(), IDAT, IEND).subarray(0, 40)));
});

test("a PNG is refused past 8192 pixels a side or 40 million pixels", () => {
  expect(() => sanitizePng(png(ihdr(8192, 4882), IDAT, IEND))).not.toThrow();
  refused(() => sanitizePng(png(ihdr(8193, 1), IDAT, IEND)));
  refused(() => sanitizePng(png(ihdr(8192, 8192), IDAT, IEND)));
  refused(() => sanitizePng(png(ihdr(0, 10), IDAT, IEND)));
});

const segment = (marker: number, data: number[]) =>
  bytes([0xff, marker], be16(data.length + 2), data);
const sof = (marker: number, width: number, height: number) =>
  segment(marker, [8, ...be16(height), ...be16(width), 1, 1, 0x11, 0]);
const JFIF = segment(0xe0, [...bytes("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const EXIF = segment(0xe1, [...bytes("Exif\0\0"), 0x4d, 0x4d, 0, 42, 0, 0, 0, 8]);
const ICC = segment(0xe2, [...bytes("ICC_PROFILE\0"), 1, 1, 9, 9]);
const COMMENT = segment(0xfe, [...bytes("shot on a phone")]);
const DQT = segment(0xdb, [0, ...new Array(64).fill(1)]);
const DHT = segment(0xc4, [0, ...new Array(16).fill(0)]);
const SOS = segment(0xda, [1, 1, 0, 0, 63, 0]);
// Entropy-coded data with a stuffed 0xFF00, a restart marker and a fill byte before the end.
const SCAN = bytes([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff]);
const EOI = bytes([0xff, 0xd9]);
const SOI = bytes([0xff, 0xd8]);

test("a JPEG keeps its frame, scan and colour profile and loses EXIF, JFIF and comments", () => {
  const frame = sof(0xc0, 640, 480);
  const tagged = bytes(SOI, JFIF, EXIF, ICC, COMMENT, DQT, frame, DHT, SOS, SCAN, EOI);
  expect(sanitizeJpeg(tagged)).toEqual(bytes(SOI, ICC, DQT, frame, DHT, SOS, SCAN, EOI));
  expect(sniffImage(tagged)).toBe("jpeg");
  const progressive = bytes(SOI, sof(0xc2, 10, 10), DHT, SOS, SCAN, SOS, SCAN, EOI);
  expect(sanitizeJpeg(progressive)).toEqual(progressive);
});

test("a JPEG is refused when it breaks its own structure or its size", () => {
  const frame = sof(0xc0, 640, 480);
  refused(() => sanitizeJpeg(bytes(SOI, frame, SOS, SCAN, EOI, [0])));
  refused(() => sanitizeJpeg(bytes(SOI, frame, SOS, SCAN)));
  refused(() => sanitizeJpeg(bytes(SOI, DQT, SOS, SCAN, EOI)));
  refused(() => sanitizeJpeg(bytes(SOI, sof(0xc3, 10, 10), SOS, SCAN, EOI)));
  refused(() => sanitizeJpeg(bytes(SOI, sof(0xc0, 8193, 10), SOS, SCAN, EOI)));
  refused(() => sanitizeJpeg(bytes(SOI, sof(0xc0, 8000, 8000), SOS, SCAN, EOI)));
  refused(() => sanitizeJpeg(bytes(SOI, [0xff, 0xc0, 0, 4, 8, 0], SOS, SCAN, EOI)));
  refused(() => sanitizeJpeg(bytes(SOI, SOI, frame, SOS, SCAN, EOI)));
  refused(() => sanitizeJpeg(bytes(SOI, [0xff, 0xdb, 0x40, 0], EOI)));
});

const box = (type: string, data: number[] | Uint8Array = []) =>
  bytes(be32(8 + data.length), type, data);
const ftyp = (major: string, ...compatible: string[]) =>
  box("ftyp", [...bytes(major, [0, 0, 0, 0], ...compatible)]);
const META = box("meta", [0, 0, 0, 0, 1, 2, 3, 4]);
const MDAT = box("mdat", [9, 8, 7, 6, 5]);

test("a HEIC image is kept as it is when its boxes cover the file", () => {
  const heic = bytes(ftyp("heic", "mif1", "heic"), META, MDAT);
  expect(checkHeic(heic)).toEqual(heic);
  expect(sniffImage(heic)).toBe("heic");
  expect(sanitizeImage(heic).kind).toBe("heic");
  const heif = bytes(ftyp("mif1", "heic"), META, MDAT);
  expect(checkHeic(heif)).toEqual(heif);
  const large = bytes(be32(1), "mdat", be32(0), be32(20), [1, 2, 3, 4]);
  expect(checkHeic(bytes(ftyp("heic"), large))).toBeDefined();
});

test("a HEIC image is refused for a foreign brand, trailing bytes, broken boxes or markup", () => {
  refused(() => checkHeic(bytes(ftyp("avif", "mif1"), META, MDAT)));
  refused(() => checkHeic(bytes(ftyp("mif1", "avif"), META, MDAT)));
  refused(() => checkHeic(bytes(ftyp("isom", "mp41"), META, MDAT)));
  refused(() => checkHeic(bytes(ftyp("heic"), META, MDAT, [0, 0])));
  refused(() => checkHeic(bytes(ftyp("heic"), bytes(be32(0), "mdat", [1, 2]))));
  refused(() => checkHeic(bytes(ftyp("heic"), bytes(be32(4), "mdat"))));
  refused(() => checkHeic(bytes(ftyp("heic"), bytes(be32(1), "mdat", be32(1), be32(0)))));
  refused(() => checkHeic(bytes(ftyp("heic"), box("mdat", bytes("x<SVG onload=1>")))));
  refused(() => checkHeic(bytes(ftyp("heic"), box("mdat", bytes("<!DOCTYPE html><script>")))));
});

test("every other kind of file is refused whatever its name or type said", () => {
  const others = [
    bytes("GIF89a", [1, 0, 1, 0, 0, 0, 0]),
    bytes("RIFF", be32(20), "WEBPVP8 ", [0, 0, 0, 0]),
    bytes("%PDF-1.7\n%"),
    bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    bytes("<!doctype html><p>hi</p>"),
    bytes("PK", [3, 4, 20, 0, 0, 0]),
    bytes([0xef, 0xbb, 0xbf], "<svg/>"),
    new Uint8Array(),
  ];
  for (const file of others) {
    expect(sniffImage(file)).toBeUndefined();
    refused(() => sanitizeImage(file));
  }
});
