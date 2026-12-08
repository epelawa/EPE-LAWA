/**
 * "My stickers": kept only on this phone (app documents folder), never uploaded
 * until one is sent. Three ways in:
 *  - From a photo: cropped square and saved as a 512 × 512 WebP, the same format
 *    WhatsApp uses, so it looks the same everywhere.
 *  - From a video: a short clip (up to 10 seconds) that plays silently on a loop.
 *  - Import: WhatsApp stickers (.webp, including animated ones), GIFs and PNGs,
 *    copied exactly as they are so animation and transparency are kept.
 * A sticker someone sent you can be saved with "Add to my stickers".
 */
import { create } from "zustand";
import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { getRandomBytes } from "expo-crypto";
import { readJson, writeJson } from "../../lib/storage";
import type { MediaRef } from "./api";
import { localMediaUri } from "./media";

export type Sticker = {
  id: string;
  /** File name inside the stickers folder. */
  file: string;
  mime: string;
  video: boolean;
  animated: boolean;
  w: number;
  h: number;
  source: "photo" | "video" | "import" | "saved";
  at: number;
};

export const MAX_STICKERS = 300;
export const STICKER_SIZE = 512;
export const MAX_VIDEO_SECONDS = 10;
export const MAX_STICKER_MB = 8;
const INDEX = "stickers.v1";

/** Image types a sticker file may be (WhatsApp stickers are WebP). */
export const STICKER_IMPORT_TYPES = ["image/webp", "image/png", "image/gif", "image/jpeg"];

function folder(): Directory {
  const d = new Directory(Paths.document, "stickers");
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

export function stickerFile(sticker: Pick<Sticker, "file">): File {
  return new File(folder(), sticker.file);
}

function newId(): string {
  let out = "";
  for (const b of getRandomBytes(8)) out += b.toString(16).padStart(2, "0");
  return out;
}

const EXT: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/gif": "gif", "image/jpeg": "jpg", "video/mp4": "mp4", "video/quicktime": "mov" };

export function stickerMime(name: string | undefined, mime: string | undefined): string | null {
  const ext = name?.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  if (mime && EXT[mime]) return mime;
  if (ext === "webp") return "image/webp";
  if (ext === "png") return "image/png";
  if (ext === "gif") return "image/gif";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return null;
}

/**
 * Is this WebP animated? A WebP with an extended header ("VP8X") says so in a
 * flag bit; WhatsApp's animated stickers are made this way. GIFs count as animated.
 */
export function isAnimatedImage(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/gif") return true;
  if (mime !== "image/webp" || bytes.length < 21) return false;
  const tag = (at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
  if (tag(0) !== "RIFF" || tag(8) !== "WEBP" || tag(12) !== "VP8X") return false;
  return (bytes[20]! & 0x02) !== 0;
}

type Store = {
  stickers: Sticker[];
  loaded: boolean;
  load: () => Promise<void>;
  add: (sticker: Sticker) => void;
  remove: (id: string) => void;
};

export const useStickers = create<Store>((set, get) => {
  const persist = () => void writeJson(INDEX, get().stickers);
  return {
    stickers: [],
    loaded: false,
    load: async () => {
      if (get().loaded) return;
      const stored = await readJson<Sticker[]>(INDEX, []);
      const list = Array.isArray(stored) ? stored.filter((s) => s && typeof s.file === "string" && stickerFile(s).exists) : [];
      set({ stickers: list.slice(0, MAX_STICKERS), loaded: true });
    },
    add: (sticker) => {
      set({ stickers: [sticker, ...get().stickers.filter((s) => s.id !== sticker.id)].slice(0, MAX_STICKERS) });
      persist();
    },
    remove: (id) => {
      const gone = get().stickers.find((s) => s.id === id);
      if (gone) {
        try {
          const file = stickerFile(gone);
          if (file.exists) file.delete();
        } catch {
          // Already gone.
        }
      }
      set({ stickers: get().stickers.filter((s) => s.id !== id) });
      persist();
    },
  };
});

function keep(source: File, mime: string, meta: Omit<Sticker, "id" | "file" | "mime" | "at">): Sticker {
  const id = newId();
  const file = `${id}.${EXT[mime] ?? "bin"}`;
  const target = new File(folder(), file);
  if (target.exists) target.delete();
  source.copySync(target);
  const sticker: Sticker = { id, file, mime, at: Date.now(), ...meta };
  useStickers.getState().add(sticker);
  return sticker;
}

export class StickerProblem extends Error {}

/** Photo → square 512 px WebP sticker. Returns null when the person cancels. */
export async function stickerFromPhoto(): Promise<Sticker | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1 });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  if (asset.mimeType === "image/gif") return importOne(asset.uri, asset.fileName ?? "sticker.gif", asset.mimeType, asset.fileSize ?? null);
  const out = await manipulateAsync(asset.uri, [{ resize: { width: STICKER_SIZE, height: STICKER_SIZE } }], { compress: 0.85, format: SaveFormat.WEBP });
  return keep(new File(out.uri), "image/webp", { video: false, animated: false, w: out.width, h: out.height, source: "photo" });
}

/** Short video → looping silent video sticker. */
export async function stickerFromVideo(): Promise<Sticker | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["videos"], allowsEditing: true, videoMaxDuration: MAX_VIDEO_SECONDS, quality: 0.7,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
  });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  if (asset.duration && asset.duration / 1000 > MAX_VIDEO_SECONDS + 0.5) throw new StickerProblem(`Pick a clip of ${MAX_VIDEO_SECONDS} seconds or less.`);
  if (asset.fileSize && asset.fileSize > MAX_STICKER_MB * 1048576) throw new StickerProblem(`Video stickers can be up to ${MAX_STICKER_MB} MB. Try a shorter clip.`);
  const mime = asset.mimeType === "video/quicktime" ? "video/quicktime" : "video/mp4";
  return keep(new File(asset.uri), mime, { video: true, animated: true, w: asset.width || STICKER_SIZE, h: asset.height || STICKER_SIZE, source: "video" });
}

async function importOne(uri: string, name: string, mimeHint: string | undefined, size: number | null): Promise<Sticker | null> {
  const mime = stickerMime(name, mimeHint);
  if (!mime) return null;
  if (size != null && size > MAX_STICKER_MB * 1048576) return null;
  const source = new File(uri);
  const head = source.exists ? (await source.bytes()).slice(0, 32) : new Uint8Array();
  return keep(source, mime, { video: false, animated: isAnimatedImage(head, mime), w: STICKER_SIZE, h: STICKER_SIZE, source: "import" });
}

/**
 * WhatsApp stickers, GIFs and PNGs. On Android, WhatsApp keeps received stickers
 * in Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Stickers; the file
 * picker can open that folder. Returns how many were added and skipped.
 */
export async function importStickers(): Promise<{ added: number; skipped: number } | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: STICKER_IMPORT_TYPES, multiple: true, copyToCacheDirectory: true });
  if (result.canceled) return null;
  let added = 0;
  let skipped = 0;
  for (const asset of result.assets.slice(0, 60)) {
    const sticker = await importOne(asset.uri, asset.name, asset.mimeType, asset.size ?? null).catch(() => null);
    if (sticker) added += 1;
    else skipped += 1;
  }
  return { added, skipped };
}

/** "Add to my stickers" on a sticker someone sent. */
export async function saveReceivedSticker(media: MediaRef, meta: { video?: boolean; animated?: boolean } | undefined): Promise<Sticker> {
  const uri = await localMediaUri(media);
  const mime = media.mime && EXT[media.mime] ? media.mime : meta?.video ? "video/mp4" : "image/webp";
  return keep(new File(uri), mime, { video: Boolean(meta?.video), animated: Boolean(meta?.animated ?? meta?.video), w: media.w ?? STICKER_SIZE, h: media.h ?? STICKER_SIZE, source: "saved" });
}
