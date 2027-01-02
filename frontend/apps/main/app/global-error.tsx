"use client";

import { useEffect } from "react";
import { captureException } from "@sentry/nextjs";
import { isChunkLoadError, retryPage } from "../lib/page-recovery";

/**
 * Last-resort page when the root layout itself fails (app/error.tsx can't render
 * then). It brings its own <html>, uses inline styles only and reports the error
 * anonymously, like app/error.tsx. No private error details are shown.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const staleAsset = isChunkLoadError(error);
  useEffect(() => {
    captureException(error);
    const body = JSON.stringify({ reports: [{ at: Date.now(), eventId: globalThis.crypto?.randomUUID?.(), platform: "web", version: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "web", place: "root", message: `${error.name}: ${error.message}${error.digest ? ` (${error.digest})` : ""}`, stack: error.stack?.slice(0, 2000) ?? null, screen: typeof location === "undefined" ? null : location.pathname }] });
    void fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#F1F4FA", color: "#0A1023", fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" }}>
        <main style={{ maxWidth: 480, padding: 24, textAlign: "center" }}>
          <p style={{ margin: "0 0 8px", color: "#294B91", fontSize: 13, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase" }}>EPE LAWA</p>
          <h1 style={{ margin: "0 0 12px", fontSize: 30, lineHeight: 1.15 }}>Something went wrong.</h1>
          <p style={{ margin: "0 0 24px", color: "#3B4A66", lineHeight: 1.6 }}>{staleAsset ? "Part of the website could not be downloaded. Check your connection and reload the current page. Unsaved changes may be lost; saved data and sign-in are not cleared." : "The page couldn’t be shown. Please try again, or go back to the homepage."}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
            <button type="button" onClick={() => retryPage(error, reset, () => window.location.reload())} style={{ minHeight: 44, padding: "0 20px", border: 0, borderRadius: 10, background: "#294B91", color: "#fff", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>{staleAsset ? "Reload page" : "Try again"}</button>
            {/* A plain link: the app's router may be what failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 20px", border: "1px solid #A6B2C5", borderRadius: 10, color: "#17264A", fontSize: 15, fontWeight: 700, textDecoration: "none" }}>Go to the homepage</a>
          </div>
        </main>
      </body>
    </html>
  );
}
