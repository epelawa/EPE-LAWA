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
export const APP_LINK_PATHS = ["/news/*", "/forum/thread/*", "/business-directory/*", "/who-is-who/*", "/events", "/live", "/radio", "/map"] as const;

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
