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
 * Extra fingerprints come from ANDROID_CERT_SHA256 (comma-separated) so the
 * Play key can be added in Vercel without a code change.
 *
 * iOS needs the Apple Developer Team ID; until APPLE_TEAM_ID is set the
 * association file is not served (404) and links simply open the website.
 */
export const ANDROID_PACKAGE = "com.epelawa.mobile";
export const IOS_BUNDLE_ID = "com.epelawa.mobile";

/** Upload key created for EPE LAWA on 4 Dec 2026 (android-signing/, kept off git). */
export const UPLOAD_KEY_SHA256 = "5F:FA:E4:13:2E:05:48:7F:D4:42:54:40:E7:AE:9A:E7:4C:B4:01:DF:52:5E:EE:F9:A1:48:41:16:12:47:EA:DC";

/** Website paths the app opens natively; mirrors the Android intent filter in app.json. */
export const APP_LINK_PATHS = ["/news/*", "/forum/thread/*", "/business-directory/*", "/who-is-who/*", "/live", "/radio", "/map"] as const;

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function androidFingerprints(env: Record<string, string | undefined> = process.env): string[] {
  const extra = (env.ANDROID_CERT_SHA256 ?? "").split(/[\s,]+/).map((value) => value.trim().toUpperCase()).filter(Boolean);
  return [...new Set([UPLOAD_KEY_SHA256, ...extra])].filter((value) => FINGERPRINT.test(value));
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
