import sharp from "sharp";

export const MAX_COMPRESSED_IMAGE_BYTES = 900 * 1024;
export const MAX_IMAGE_INPUT_BYTES = 26_214_400;

export type OptimizedImage = {
  bytes: Buffer;
  mimeType: "image/webp";
  extension: ".webp";
  width: number;
  height: number;
};

const ACCEPTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);
const DECODED_FORMATS = new Set(["jpeg", "png", "webp", "heif"]);
const ENCODE_STEPS = [
  { maxSide: 2048, quality: 78 },
  { maxSide: 2048, quality: 66 },
  { maxSide: 1600, quality: 62 },
  { maxSide: 1280, quality: 56 },
  { maxSide: 960, quality: 50 },
] as const;

/** Copy a byte view into a precisely-sized ArrayBuffer, excluding pooled Buffer slack. */
export function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const exact = new Uint8Array(bytes.byteLength);
  exact.set(bytes);
  return exact.buffer;
}

/** Largest side an upload may have to be stored without re-encoding (matches the first encode step). */
export const MAX_STORED_SIDE = 2048;

export type WebpHeader = { width: number; height: number; animated: boolean; metadata: boolean; alpha: boolean };

/**
 * Read a WebP file's header without decoding it: RIFF/WEBP signature, the
 * declared length (must match the bytes received), and the canvas size from the
 * VP8 / VP8L / VP8X chunk. Returns null for anything that is not a well-formed
 * single-image WebP header.
 */
export function readWebpHeader(bytes: Uint8Array): WebpHeader | null {
  if (bytes.byteLength < 30) return null;
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  const u32 = (offset: number) => (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
  const u24 = (offset: number) => bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") return null;
  // The RIFF size counts everything after the first 8 bytes; a padded odd size is allowed.
  const riffSize = u32(4);
  if (riffSize + 8 !== bytes.byteLength && riffSize + 9 !== bytes.byteLength) return null;
  const chunk = ascii(12, 4);
  // The simple formats hold exactly one image chunk: nothing may follow it.
  const single = () => { const size = u32(16); return 20 + size + (size & 1) === bytes.byteLength; };
  if ((chunk === "VP8 " || chunk === "VP8L") && !single()) return null;
  if (chunk === "VP8 ") {
    // Lossy: frame tag (3 bytes), start code 9d 01 2a, then 14-bit width and height.
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
    const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
    return width && height ? { width, height, animated: false, metadata: false, alpha: false } : null;
  }
  if (chunk === "VP8L") {
    // Lossless: signature 0x2f, then 14-bit width-1 and height-1.
    if (bytes[20] !== 0x2f) return null;
    const bits = u32(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return { width, height, animated: false, metadata: false, alpha: Boolean((bits >>> 28) & 1) };
  }
  if (chunk === "VP8X") {
    const flags = bytes[20];
    const width = u24(24) + 1;
    const height = u24(27) + 1;
    let animated = Boolean(flags & 0x02);
    let metadata = Boolean(flags & 0x0c);
    // The flags only announce what follows, so read every chunk: they must tile the file
    // exactly, and anything but alpha plus one image chunk (EXIF, XMP, ICC profile,
    // animation frames, unknown chunks) counts as extra data and is never kept as is.
    let offset = 12;
    let images = 0;
    while (offset < bytes.byteLength) {
      if (offset + 8 > bytes.byteLength) return null;
      const id = ascii(offset, 4);
      const size = u32(offset + 4);
      const next = offset + 8 + size + (size & 1);
      // Odd-sized chunks carry a padding byte; a file that ends before it is truncated.
      if (next > bytes.byteLength) return null;
      if (id === "VP8 " || id === "VP8L") images += 1;
      else if (id === "ANIM" || id === "ANMF") animated = true;
      else if (id !== "VP8X" && id !== "ALPH") metadata = true;
      offset = next;
    }
    if (images !== 1) metadata = true;
    return { width, height, animated, metadata, alpha: Boolean(flags & 0x10) };
  }
  return null;
}

/**
 * A browser-compressed WebP that already meets the storage limits is kept
 * byte-for-byte: no sharp decode or re-encode, which is most of an upload's
 * server time. Anything animated, carrying EXIF/XMP data (which could hold a
 * location or rotation), oversized or malformed takes the full path below.
 */
export function storableWebpAsIs(bytes: Uint8Array): OptimizedImage | null {
  if (bytes.byteLength < 64 || bytes.byteLength > MAX_COMPRESSED_IMAGE_BYTES) return null;
  const header = readWebpHeader(bytes);
  if (!header || header.animated || header.metadata) return null;
  if (header.width > MAX_STORED_SIDE || header.height > MAX_STORED_SIDE) return null;
  return { bytes: Buffer.from(bytes), mimeType: "image/webp", extension: ".webp", width: header.width, height: header.height };
}

/**
 * Validate and re-encode a raster image for R2. Output is WebP, auto-oriented,
 * dimension-capped, stripped of source metadata, and at most 900 KiB. This is
 * server-side so every upload path receives the same storage guarantee even
 * when a browser bypasses optional client-side preview compression.
 */
export async function optimizeUploadedImage(
  input: ArrayBuffer | Uint8Array,
  sourceMime: string,
): Promise<OptimizedImage> {
  const mime = sourceMime.trim().toLowerCase();
  if (!ACCEPTED_MIME_TYPES.has(mime)) throw new Error("unsupported_image_type");

  const source = Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
  if (source.byteLength < 64 || source.byteLength > MAX_IMAGE_INPUT_BYTES) {
    throw new Error("invalid_image_size");
  }

  if (mime === "image/webp") {
    const asIs = storableWebpAsIs(source);
    if (asIs) return asIs;
  }

  const base = sharp(source, { failOn: "error", limitInputPixels: 50_000_000 });
  const metadata = await base.metadata();
  if (
    !metadata.width || !metadata.height ||
    metadata.width * metadata.height > 50_000_000 ||
    !metadata.format || !DECODED_FORMATS.has(metadata.format) ||
    (metadata.pages ?? 1) > 1
  ) {
    throw new Error("invalid_image_data");
  }

  for (const step of ENCODE_STEPS) {
    const { data, info } = await sharp(source, { failOn: "error", limitInputPixels: 50_000_000 })
      .rotate()
      .resize({
        width: step.maxSide,
        height: step.maxSide,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: step.quality, effort: 4, smartSubsample: true })
      .toBuffer({ resolveWithObject: true });

    if (data.byteLength <= MAX_COMPRESSED_IMAGE_BYTES) {
      return {
        bytes: data,
        mimeType: "image/webp",
        extension: ".webp",
        width: info.width,
        height: info.height,
      };
    }
  }

  throw new Error("image_cannot_be_compressed_below_limit");
}

export type MaximumCompression = {
  bytes: Buffer;
  mimeType: "image/webp";
  width: number;
  height: number;
};

/** Longest side kept by "Compress everything": wide enough for a full-width cover on a large phone or laptop. */
export const MAXIMUM_COMPRESSION_SIDE = 1600;
/** Logos, avatars and portraits are shown small, so they keep fewer pixels. */
export const MAXIMUM_COMPRESSION_SMALL_SIDE = 1024;
export const MAXIMUM_COMPRESSION_QUALITY = 55;
/** WebP encoder effort for one-off storage compression (slowest, smallest). */
export const MAXIMUM_COMPRESSION_EFFORT = 6;
/**
 * WebP encoder effort for pictures resized on request (GET /api/media/thumb). Each
 * effort step costs encoder CPU on a billed function; see docs/performance/LOAD_TEST_REPORT.md
 * for the measured CPU and byte difference that chose this value.
 */
export const THUMBNAIL_WEBP_EFFORT = 4;

/**
 * Re-encode an already-stored raster image as small as it will go while it
 * still looks clean on the site: WebP at quality 55 with the slowest (best)
 * encoder effort, metadata stripped, longest side capped. Returns null for
 * anything that is not a single-frame JPEG/PNG/WebP/AVIF image, so callers
 * leave unknown files untouched.
 */
export async function compressImageToMaximum(
  input: ArrayBuffer | Uint8Array,
  options: { maxSide?: number; quality?: number; effort?: number } = {},
): Promise<MaximumCompression | null> {
  const source = Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
  if (source.byteLength < 64 || source.byteLength > MAX_IMAGE_INPUT_BYTES) return null;
  const maxSide = Math.max(256, Math.min(4096, Math.round(options.maxSide ?? MAXIMUM_COMPRESSION_SIDE)));
  const quality = Math.max(30, Math.min(90, Math.round(options.quality ?? MAXIMUM_COMPRESSION_QUALITY)));
  // 6 = slowest/smallest (one-off storage compression). On-the-fly callers such as the
  // thumbnail route pass THUMBNAIL_WEBP_EFFORT: several times less CPU for a few % more bytes.
  const effort = Math.max(0, Math.min(6, Math.round(options.effort ?? MAXIMUM_COMPRESSION_EFFORT)));
  try {
    const metadata = await sharp(source, { failOn: "error", limitInputPixels: 50_000_000 }).metadata();
    if (
      !metadata.width || !metadata.height ||
      !metadata.format || !DECODED_FORMATS.has(metadata.format) ||
      (metadata.pages ?? 1) > 1
    ) {
      return null;
    }
    const { data, info } = await sharp(source, { failOn: "error", limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .webp({ quality, effort, smartSubsample: true })
      .toBuffer({ resolveWithObject: true });
    return { bytes: data, mimeType: "image/webp", width: info.width, height: info.height };
  } catch {
    return null;
  }
}
