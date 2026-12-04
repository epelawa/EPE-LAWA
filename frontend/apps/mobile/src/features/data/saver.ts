/**
 * Data Saver — the one switch in Account › Data usage (stored with the other
 * app preferences in features/library/prefs.ts). When on:
 *  - pictures come from the website's resizer at phone width and lower quality
 *    (images.ts) instead of the full upload;
 *  - video never autoplays, except Live on Home, which then uses the lowest
 *    quality the broadcast offers (live-quality.ts);
 *  - radio uses the low-bitrate stream when the low-data relay is set up;
 *  - fetched data is reused for longer and screens do not refetch on focus or
 *    reconnect (less background fetching).
 */
import { usePrefs } from "../library/prefs";
import { queryClient } from "../../lib/query-client";

function applyQueryDefaults(enabled: boolean) {
  const current = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({
    ...current,
    queries: {
      ...current.queries,
      staleTime: enabled ? 15 * 60 * 1000 : 2 * 60 * 1000,
      refetchOnWindowFocus: !enabled,
      refetchOnReconnect: !enabled,
    },
  });
}

let wired = false;
/** Keeps React Query's defaults in step with the switch (called once at launch). */
export function wireDataSaver(): void {
  if (wired) return;
  wired = true;
  applyQueryDefaults(usePrefs.getState().dataSaver);
  usePrefs.subscribe((state, previous) => {
    if (state.dataSaver !== previous.dataSaver) applyQueryDefaults(state.dataSaver);
  });
}

export function useDataSaverEnabled(): boolean {
  return usePrefs((s) => s.dataSaver);
}

export function dataSaverOn(): boolean {
  return usePrefs.getState().dataSaver;
}
