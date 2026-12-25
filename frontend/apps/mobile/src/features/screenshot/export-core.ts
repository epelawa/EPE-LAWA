/** Pure screenshot geometry and export naming; no native modules. */
export function screenshotSize(width: number, height: number, availableWidth: number) {
  if (![width, height, availableWidth].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error("Screenshot dimensions are unavailable");
  }
  // Preserve every pixel of content at the source aspect ratio; never cap tall
  // phones at a different ratio or centre-crop them into a decorative template.
  const displayWidth = Math.min(availableWidth, width);
  return { width: displayWidth, height: displayWidth * height / width };
}

export function screenshotFilename(at: Date): string {
  if (!Number.isFinite(at.getTime())) throw new Error("Invalid screenshot date");
  const pad = (value: number, digits = 2) => String(value).padStart(digits, "0");
  // Local save date/time, filesystem-safe, with milliseconds for quick repeats.
  return `EpeLawa_${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}_${pad(at.getHours())}-${pad(at.getMinutes())}-${pad(at.getSeconds())}-${pad(at.getMilliseconds(), 3)}.png`;
}

/** Explicit proportional export dimensions, independent of preview pixel density. */
export function screenshotExportSize(width: number, height: number) {
  if (![width, height].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error("Screenshot layout is not ready");
  }
  const outputWidth = 1080;
  const outputHeight = Math.round(outputWidth * height / width);
  // Refuse an unexpectedly huge/malformed capture instead of exhausting memory.
  if (outputHeight < 1 || outputWidth * outputHeight > 16_000_000) {
    throw new Error("Screenshot exceeds the safe export size");
  }
  return { width: outputWidth, height: outputHeight };
}
