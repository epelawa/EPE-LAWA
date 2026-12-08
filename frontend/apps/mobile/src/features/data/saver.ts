/**
 * Data Saver — the switch in Account › Data usage (stored with the other app
 * preferences in features/library/prefs.ts). It is on when the person turns it
 * on, and also by itself on mobile data unless they turn that off. When on:
 *  - pictures come from the website's resizer at phone width and lower quality
 *    (images.ts) instead of the full upload;
 *  - video never autoplays, except Live on Home, which then uses the lowest
 *    quality the broadcast offers (live-quality.ts);
 *  - radio uses the low-bitrate stream when the low-data relay is set up;
 *  - fetched data is reused for longer and screens do not refetch on focus or
 *    reconnect (less background fetching);
 *  - automatic refreshing (breaking news, trending) stops;
 *  - a failed request is tried once more instead of three times.
 */
import { usePrefs } from "../library/prefs";
import { queryClient } from "../../lib/query-client";

type RetryOption = NonNullable<ReturnType<typeof queryClient.getDefaultOptions>["queries"]>["retry"];
let normalRetry: RetryOption | undefined;

function applyQueryDefaults(enabled: boolean) {
  const current = queryClient.getDefaultOptions();
  if (normalRetry === undefined) normalRetry = current.queries?.retry ?? 3;
  const retry: RetryOption = enabled
    ? (failureCount, error) => failureCount < 1 && (typeof normalRetry === "function" ? normalRetry(failureCount, error) : true)
    : normalRetry;
  queryClient.setDefaultOptions({
    ...current,
    queries: {
      ...current.queries,
      staleTime: enabled ? 15 * 60 * 1000 : 2 * 60 * 1000,
      refetchOnWindowFocus: !enabled,
      refetchOnReconnect: !enabled,
      retry,
    },
  });
}

let wired = false;
/** Keeps React Query's defaults in step with the switch (called once at launch). */
export function wireDataSaver(): void {
  if (wired) return;
  wired = true;
  applyQueryDefaults(effective(usePrefs.getState()));
  usePrefs.subscribe((state, previous) => {
    if (effective(state) !== effective(previous)) applyQueryDefaults(effective(state));
  });
}

type SaverInputs = { dataSaver: boolean; saverOnMobileData: boolean; cellular: boolean; batterySaver?: boolean; lowBattery?: boolean };

/**
 * On when switched on, or by itself on mobile data (unless that is turned off),
 * or while the battery is low (Settings → Storage & Data → "Save battery"):
 * then nothing heavy syncs in the background, pictures are smaller and nothing
 * autoplays.
 */
export function effective(state: SaverInputs): boolean {
  return state.dataSaver || (state.saverOnMobileData && state.cellular) || Boolean(state.batterySaver && state.lowBattery);
}

export function useDataSaverEnabled(): boolean {
  return usePrefs(effective);
}

export function dataSaverOn(): boolean {
  return effective(usePrefs.getState());
}
