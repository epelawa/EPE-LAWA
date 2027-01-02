import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { nextDeploymentId } from "../../deployment-id";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdf-lib"],
  // Keep HTML, RSC and static asset requests associated with their deployment.
  // The host must still retain/route older deployments; this is not asset retention.
  deploymentId: nextDeploymentId(),
  // Admin app is mounted under /admin
  basePath: "/admin",
  // Stop the default `x-powered-by: Next.js` fingerprint on every response.
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_ADMIN_BASE_PATH: "/admin",
    NEXT_PUBLIC_STANDALONE_ADMIN: "true",
  },
  allowedDevOrigins: ["*.e2b.app"],
  transpilePackages: ["@epelawa/ui", "@epelawa/image-optimizer"],
  // Broadcast pictures and business logos are sent through server actions; the
  // browser-compressed picture (about 700 KB, ~1 MB as base64) needs more than
  // Next's 1 MB default.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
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
  },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Cache-Control", value: "private, no-store, max-age=0, must-revalidate" },
      { key: "Pragma", value: "no-cache" },
      { key: "Expires", value: "0" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Strict-Transport-Security", value: "max-age=63072000" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
    ] }];
  },
};

const sentryConfigured = Boolean(process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_AUTH_TOKEN);
export default sentryConfigured ? withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: true,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN, deleteSourcemapsAfterUpload: true },
  telemetry: false,
}) : nextConfig;
