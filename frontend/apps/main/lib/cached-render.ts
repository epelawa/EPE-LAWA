/**
 * Public pages are cached and rebuilt in the background. If a rebuild cannot read
 * the database, it must not finish with an "unavailable" panel: that panel would
 * replace the good cached page until the next refresh. Throwing instead makes
 * Next.js keep serving the last good version and try again on a later visit.
 *
 * During `next build` there is no earlier version to keep (and CI builds have no
 * database at all), so the page renders its own fallback and the build goes on.
 */
export function failCachedRender(what: string): void {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  throw new Error(`${what} unavailable`);
}
