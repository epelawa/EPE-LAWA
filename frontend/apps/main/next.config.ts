import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { nextDeploymentId } from "../../deployment-id";
import { siteUrl } from "./lib/site";

const nextConfig: NextConfig = {
  // Only the isolated public-browser runner sets this flag. Fixture mode
  // changes must not be hidden by ISR; cache semantics have separate tests.
  ...(process.env.EPE_PUBLIC_SMOKE === "1" ? {
    cacheHandler: require.resolve("../../tests/browser-smoke/no-store-cache.cjs"),
    cacheMaxMemorySize: 0,
  } : {}),
  serverExternalPackages: ["pdf-lib"],
  // Keep HTML, RSC and static asset requests associated with their deployment.
  // The host must still retain/route older deployments; this is not asset retention.
  deploymentId: nextDeploymentId(),
  // Stop the default `x-powered-by: Next.js` fingerprint on every response.
  poweredByHeader: false,
  // @epelawa/ui ships TypeScript source so the apps compile one copy of it.
  transpilePackages: ["@epelawa/ui", "@epelawa/image-optimizer"],
  // Function bundles stay small: build-time tooling and test-only packages are
  // never needed at request time, so they are kept out of the traced files.
  outputFileTracingExcludes: {
    "*": [
      "./public/**/*",
      "**/node_modules/typescript/**",
      "**/node_modules/@swc/**",
      "**/node_modules/@next/swc*/**",
      "**/node_modules/@electric-sql/pglite/**",
      "**/node_modules/playwright*/**",
      "**/node_modules/@playwright/**",
      "**/node_modules/@esbuild/**",
      "**/node_modules/@turbo/**",
    ],
    // The text-only share card renders with the built-in WASM renderer; the
    // optional native image library (about 19 MB) is not needed there.
    // Patterns resolve from this app folder; pnpm keeps packages in the
    // repository-root node_modules/.pnpm store, hence the ../../../ prefix.
    "/map/opengraph-image*": [
      "../../../node_modules/.pnpm/**/node_modules/sharp",
      "../../../node_modules/.pnpm/**/node_modules/sharp/**",
      "../../../node_modules/.pnpm/**/node_modules/@img/**",
    ],
  },
  env: { NEXT_PUBLIC_ADMIN_BASE_PATH: "/admin" },
  allowedDevOrigins: ["*.e2b.app"],
  // The Next dev badge overlaps the fixed mini-player in end-to-end checks, blocking real input.
  ...(process.env.BROWSER_SMOKE_TEST === "true" ? { devIndicators: false } : {}),
  // Public forms send one browser-compressed photo (≤ ~700 KB as base64) with the
  // text fields. Next's 1 MB default leaves too little headroom, so allow 4 MB;
  // the server still rejects decoded images over 5 MB.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // PageSpeed: the homepage waited on six render-blocking stylesheets (about 820 ms on a
    // throttled phone). Inlining them as <style> in the server HTML removes that round trip.
    // Production builds only. To undo, delete this line. Side effect: bundled CSS url() assets
    // get a "/static/media" path that 404s, so fonts live in public/fonts (see app/fonts.css).
    inlineCss: true,
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // Browsers only ever use HTTPS for this host (two years). No includeSubDomains: other
        // epelawa.com subdomains (radio streams, mail) are not all known to serve HTTPS.
        { key: "Strict-Transport-Security", value: "max-age=63072000" },
        // Own browsing-context group: another site that opens EPE LAWA cannot script it
        // (popups the site opens, e.g. share dialogs, still work).
        { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
        // geolocation=(self): the map asks for location only after an explicit tap. It must be
        // allowed site-wide because the policy is fixed per document, so a visitor who reaches
        // /map through in-app navigation keeps the policy of the page they first loaded; a
        // deny-by-default value there made the browser reject the request without a prompt.
        { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
        // Only the configured public origin; no wildcard and no credentials. Read from
        // NEXT_PUBLIC_SITE_URL so the Cloud Run domain is never hardcoded.
        { key: "Access-Control-Allow-Origin", value: siteUrl },
      ],
    }, {
      // Self-hosted fonts (app/fonts.css). Names carry a content hash, so they never change in place.
      source: "/fonts/:path*",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }, {
      source: "/admin/:path*",
      headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0, must-revalidate" }],
    }];
  },
  // Legacy public URL from before the Ìtàn Ilú Mi rename. A permanent (308)
  // redirect keeps any query string and tells search engines to replace it.
  async redirects() {
    return [
      { source: "/community-history", destination: "/itan-ilu-mi", permanent: true },
      // Turn 5: the radio archive (and song requests) were withdrawn at the owner's request.
      // Old links land on the radio page instead of a 404.
      { source: "/radio/archive", destination: "/radio", permanent: true },
      // Turn 101: the forum and direct messages became Village Square chats in the app.
      { source: "/forum/:path+", destination: "/forum", permanent: true },
      { source: "/messages/:path*", destination: "/chats", permanent: true },
      { source: "/chats/:id", destination: "/chats", permanent: false },
    ];
  },
};

// Do not instrument every route/build when monitoring is deliberately unconfigured.
// Configure DSN/source-map credentials at build time to activate the wrapper.
const sentryConfigured = Boolean(process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_AUTH_TOKEN);
export default sentryConfigured ? withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: true,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN, deleteSourcemapsAfterUpload: true },
  telemetry: false,
}) : nextConfig;
