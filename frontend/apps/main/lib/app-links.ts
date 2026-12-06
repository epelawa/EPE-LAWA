/**
 * Android App Links / iOS Universal Links verification data.
 *
 * Android opens https://epelawa.com/... links in the app only when
 * /.well-known/assetlinks.json lists the package and the SHA-256 fingerprint
 * of every certificate that signs installed copies:
 *   - the Google Play App Signing key (Play Console → Test and release →
 *     App integrity → App signing) — what Play users install;
 *   - the upload key — what EAS internal / preview builds are signed with.
 * Fingerprints are public (they are printed in every APK), never secret.
 * They come only from the Vercel env ANDROID_CERT_SHA256 (comma-separated:
 * upload key, Play App Signing key), so a new key never needs a code change.
 * Until it is set the list is empty and links simply open the website.
 *
 * iOS needs the Apple Developer Team ID; until APPLE_TEAM_ID is set the
 * association file is not served (404) and links simply open the website.
 */
export const ANDROID_PACKAGE = "com.epelawa.mobile";
export const IOS_BUNDLE_ID = "com.epelawa.mobile";

/** Website paths the app opens natively; mirrors the Android intent filter in app.json. */
export const APP_LINK_PATHS = ["/", "/news", "/news/*", "/forum", "/forum/thread/*", "/business-directory", "/business-directory/*", "/who-is-who", "/who-is-who/*", "/events", "/live", "/radio", "/map", "/members/*", "/messages", "/messages/*"] as const;

/** Whether the app can show this website page (drives the "Open in app" banner). */
export function appHandlesPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return APP_LINK_PATHS.some((pattern) => pattern.endsWith("/*")
    ? new RegExp(`^${pattern.slice(0, -2).replace(/[-/]/g, (c) => `\\${c}`)}/[a-z0-9_-]{1,120}$`, "i").test(path)
    : path === pattern);
}

/** Chrome on Android: open this page in the app; when the app is missing, come back with #no-app. */
export function appIntentUrl(pathname: string, search: string, origin: string): string {
  const target = `epelawa.com${pathname}${search}`;
  const fallback = encodeURIComponent(`${origin}${pathname}${search}#no-app`);
  return `intent://${target}#Intent;scheme=https;package=${ANDROID_PACKAGE};S.browser_fallback_url=${fallback};end`;
}

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function androidFingerprints(env: Record<string, string | undefined> = process.env): string[] {
  const extra = (env.ANDROID_CERT_SHA256 ?? "").split(/[\s,]+/).map((value) => value.trim().toUpperCase()).filter(Boolean);
  return [...new Set(extra)].filter((value) => FINGERPRINT.test(value));
}

export function assetLinks(env: Record<string, string | undefined> = process.env) {
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: androidFingerprints(env) },
  }];
}

export function appleAssociation(env: Record<string, string | undefined> = process.env) {
  const team = (env.APPLE_TEAM_ID ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(team)) return null;
  return { applinks: { details: [{ appIDs: [`${team}.${IOS_BUNDLE_ID}`], components: APP_LINK_PATHS.map((path) => ({ "/": path })) }] } };
}
