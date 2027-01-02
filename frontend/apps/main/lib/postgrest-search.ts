const IDENTIFIER = /^[a-z_][a-z0-9_]*$/i;
const MAX_SEARCH_TERM_LENGTH = 200;

function cleanSearchTerm(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SEARCH_TERM_LENGTH);
}

/** Escape PostgreSQL LIKE wildcards so a search term is matched literally. */
export function escapePostgrestLikeTerm(value: string): string {
  return cleanSearchTerm(value).replace(/[\\%_*]/g, "\\$&");
}

/** Build a PostgREST OR expression with fixed column identifiers and quoted values. */
export function buildOrTimestampWindow(column: string, timestamp: string): string {
  if (!IDENTIFIER.test(column) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(timestamp) || !Number.isFinite(Date.parse(timestamp))) {
    throw new TypeError("PostgREST timestamp windows require a fixed column and ISO timestamp.");
  }
  return `${column}.is.null,${column}.gt.${timestamp}`;
}

export function buildOrIlikeContains(columns: readonly string[], rawTerm: string): string {
  const term = cleanSearchTerm(rawTerm);
  if (!term || columns.length === 0) return "";
  if (columns.some((column) => !IDENTIFIER.test(column))) {
    throw new TypeError("PostgREST search columns must be fixed identifiers.");
  }

  const pattern = `%${escapePostgrestLikeTerm(term)}%`;
  const quoted = `"${pattern.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
  return columns.map((column) => `${column}.ilike.${quoted}`).join(",");
}

export function isMissingPostgrestSchema(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) return false;
  const code = String((error as { code?: unknown }).code ?? "");
  return code === "42P01" || code === "42703" || code === "PGRST204" || code === "PGRST205";
}
