/**
 * Browser-side image preparation shared by every upload field (public site and
 * staff workspace). Phone photos are often 4–12 MB (and sometimes HEIC on iOS,
 * which Safari converts on pick), so any image the browser can decode up to
 * 25 MB is accepted and re-encoded small, as WebP where the browser supports
 * it. The server still checks every upload; a WebP that already meets its
 * limits (see optimize.ts) is stored as-is instead of being re-encoded.
 */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

async function decode(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { width: bitmap.width, height: bitmap.height, draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h), close: () => bitmap.close() };
    } catch {
      // Fall through to <img>, which decodes some formats createImageBitmap rejects.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight, draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

let webpSupport: boolean | null = null;
/** Whether this browser can encode WebP from a canvas (Chrome, Edge, Firefox, Android; older Safari cannot). */
export function canEncodeWebp(): boolean {
  if (webpSupport === null) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      webpSupport = canvas.toDataURL("image/webp").startsWith("data:image/webp");
    } catch {
      webpSupport = false;
    }
  }
  return webpSupport;
}

/**
 * Resize to fit `maxSide` and encode as WebP (JPEG where the browser cannot
 * encode WebP), stepping quality down to stay under `maxBytes`. A WebP that
 * already meets the server's limits is stored without being re-encoded there.
 */
export async function prepareImage(file: File, maxSide: number, maxBytes = 700 * 1024): Promise<string> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("not_image");
  if (file.size > MAX_SOURCE_BYTES) throw new Error("too_large");
  const source = await decode(file);
  try {
    if (!source.width || !source.height) throw new Error("invalid");
    let side = maxSide;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const scale = Math.min(1, side / Math.max(source.width, source.height));
      const width = Math.max(1, Math.round(source.width * scale));
      const height = Math.max(1, Math.round(source.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      source.draw(context, width, height);
      const quality = [0.82, 0.74, 0.68, 0.62, 0.56][attempt];
      const type = canEncodeWebp() ? "image/webp" : "image/jpeg";
      const dataUrl = canvas.toDataURL(type, quality);
      // base64 is ~4/3 of the binary size
      if (dataUrl.length * 0.75 <= maxBytes || attempt === 4) return dataUrl;
      side = Math.round(side * 0.82);
    }
    throw new Error("encode");
  } finally {
    source.close();
  }
}

export function imageErrorMessage(error: unknown, noun = "image"): string {
  const code = error instanceof Error ? error.message : "";
  if (code === "too_large") return `That ${noun} is larger than 25 MB. Choose a smaller photo.`;
  if (code === "not_image") return `That file is not an image. Choose a JPEG, PNG, WebP or phone photo.`;
  return `This ${noun} could not be read on this device. Try a JPEG or PNG version.`;
}

/** Server limits that let an upload skip re-encoding (kept in step with optimize.ts). */
export const UPLOAD_MAX_SIDE = 2048;
export const UPLOAD_MAX_BYTES = 900 * 1024;

function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, data] = dataUrl.split(",", 2);
  const type = /^data:([^;]+);base64$/.exec(meta)?.[1] ?? "application/octet-stream";
  const binary = atob(data ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

/**
 * Shrink the photo picked in a file input before its form is sent: the chosen
 * file is replaced by a WebP (or JPEG) within the upload limits. Anything that
 * is not a photo, or cannot be read on this device, is left untouched for the
 * server to check. Returns the file that will be sent.
 */
export async function compressFileInput(input: HTMLInputElement, maxSide = UPLOAD_MAX_SIDE, maxBytes = UPLOAD_MAX_BYTES): Promise<File | null> {
  // Returns null (and changes nothing) when the person picked another file while this one was
  // still being compressed, so a slow earlier photo never replaces a newer choice.
  const file = input.files?.[0] ?? null;
  if (!file || !/^image\/(?:jpeg|png|webp|avif|heic|heif)$/i.test(file.type)) return file;
  // Already small enough: let the server decide (a compliant WebP is kept as-is).
  if (file.type === "image/webp" && file.size <= maxBytes) return file;
  if (typeof DataTransfer === "undefined") return file;
  try {
    const blob = dataUrlToBlob(await prepareImage(file, maxSide, maxBytes));
    if (blob.size >= file.size) return file;
    const extension = blob.type === "image/webp" ? ".webp" : ".jpg";
    const name = `${file.name.replace(/\.[^.]+$/, "") || "photo"}${extension}`;
    const smaller = new File([blob], name, { type: blob.type, lastModified: Date.now() });
    if (input.files?.[0] !== file) return null;
    const transfer = new DataTransfer();
    transfer.items.add(smaller);
    input.files = transfer.files;
    return smaller;
  } catch {
    return input.files?.[0] === file ? file : null;
  }
}

const pendingByForm = new WeakMap<HTMLFormElement, Set<Promise<unknown>>>();

/**
 * Hold the input's form until `work` is done. Pressing Save while a photo is
 * still being prepared would otherwise send the original (often too large)
 * file. The press is kept and the form is sent automatically, with the
 * prepared photo, as soon as the work finishes.
 */
export function holdFormUntil<T>(input: HTMLInputElement, work: Promise<T>): Promise<T> {
  const form = input.form;
  if (!form) return work;
  let pending = pendingByForm.get(form);
  if (!pending) {
    const set = new Set<Promise<unknown>>();
    pending = set;
    pendingByForm.set(form, set);
    // One replay per form: further Save presses while it waits are dropped, so a
    // double press can never send the form (and create the record) twice.
    let replayScheduled = false;
    // Capture phase on the form itself: runs before React's form handling and,
    // when stopped, never reaches it.
    form.addEventListener("submit", (event) => {
      if (set.size === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (replayScheduled) return;
      replayScheduled = true;
      const submitter = (event as SubmitEvent).submitter ?? null;
      const settled = async () => { while (set.size > 0) await Promise.allSettled([...set]); };
      void settled().then(() => {
        replayScheduled = false;
        if (!form.isConnected) return;
        if (typeof form.requestSubmit === "function") form.requestSubmit(submitter instanceof HTMLElement && submitter.isConnected ? submitter : undefined);
        else form.submit();
      });
    }, true);
  }
  const tracked = pending;
  tracked.add(work);
  void work.finally(() => tracked.delete(work)).catch(() => undefined);
  return work;
}

/** Compress the picked photo and hold its form until that is done (see holdFormUntil). */
export function compressFileInputBeforeSubmit(input: HTMLInputElement, maxSide = UPLOAD_MAX_SIDE, maxBytes = UPLOAD_MAX_BYTES): Promise<File | null> {
  return holdFormUntil(input, compressFileInput(input, maxSide, maxBytes));
}
