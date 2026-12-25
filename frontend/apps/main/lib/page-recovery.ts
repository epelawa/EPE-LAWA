/** Recognise stale/failed JS assets without exposing their URL to visitors. */
export function isChunkLoadError(error: { name?: unknown; message?: unknown } | null | undefined): boolean {
  if (!error) return false;
  const name = typeof error.name === "string" ? error.name.slice(0, 100) : "";
  const message = typeof error.message === "string" ? error.message.slice(0, 2000) : "";
  return name === "ChunkLoadError" || /loading (?:css )?chunk\b[\s\S]*?failed|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(message);
}

/**
 * Only invoked by an explicit user click, never automatically on mount/error.
 * reset() cannot replace a missing build asset in an already-open document.
 * A full reload fetches the current document; no cache/storage/session is erased.
 */
export function retryPage(error: { name?: unknown; message?: unknown }, reset: () => void, reload: () => void): void {
  if (isChunkLoadError(error)) reload();
  else reset();
}
