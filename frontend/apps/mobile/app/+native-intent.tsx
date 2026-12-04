/**
 * Every link that opens the app passes through here first (Expo Router):
 * Android App Links / iOS Universal Links (https://epelawa.com/...), the
 * epelawa:// scheme and notification taps.
 *
 * Website paths are mapped onto app screens with the same allowlist pushes use
 * (src/lib/deep-links.ts). Anything else on epelawa.com that the app cannot
 * show lands on Home — the Android intent filter only claims paths the app
 * handles, so other website pages keep opening in the browser. Auth callbacks
 * (epelawa://auth/callback?code=…) pass through untouched.
 */
import { resolveDeepLink } from "../src/lib/deep-links";

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (/auth\/callback/.test(path)) return path;
    const route = resolveDeepLink(path);
    if (route) return route;
    if (/^https?:\/\//i.test(path)) return "/";
    return path;
  } catch {
    return "/";
  }
}
